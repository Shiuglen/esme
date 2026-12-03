import { execFileSync } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  VERSION_MOTOR_SUPERACION_V3,
  ejecutarCicloSuperacion,
  evaluarEnSandboxCongelado,
  verificarReciboSuperacion,
} from "../src/organismo/motor-superacion-recursiva.js";
import {
  VERSION_AUTODIAGNOSTICO_V3,
  diagnosticarFronteraYAutocritica,
} from "../src/organismo/autodiagnostico-frontera.js";
import {
  VERSION_API_ESTUDIO_V3,
  crearApiEstudioVivo,
} from "../src/servidor/api-estudio-vivo.js";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";

const temporales: string[] = [];

function crearTmp(prefijo: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefijo));
  temporales.push(dir);
  return dir;
}

afterEach(() => {
  while (temporales.length > 0) {
    rmSync(temporales.pop()!, { recursive: true, force: true });
  }
});

async function peticionJson(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  opciones: { readonly token?: string; readonly cuerpo?: unknown } = {},
): Promise<{ readonly status: number; readonly json: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (opciones.token) headers.Authorization = `Bearer ${opciones.token}`;
  if (opciones.cuerpo !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
    method: metodo,
    headers,
    body: opciones.cuerpo !== undefined ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

describe("Ronda 22 — Oráculo de Ejecución Determinista Aislado + Artefacto A2UI", () => {
  it("evalúa cálculos/JS en node:vm congelado y bloquea intentos de escape de sandbox y bucles infinitos", () => {
    expect(VERSION_MOTOR_SUPERACION_V3).toBe("3.29.0");

    // Cálculo válido
    const okCalc = evaluarEnSandboxCongelado("const filas = [10, 20, 30]; filas.reduce((a, b) => a + b, 0)");
    expect(okCalc.ok).toBe(true);
    expect(okCalc.valorTexto).toBe("60");

    // Intentos de escape de sandbox: todos bloqueados fail-closed
    expect(evaluarEnSandboxCongelado("process.env").ok).toBe(false);
    expect(evaluarEnSandboxCongelado("this.constructor.constructor('return process')()").ok).toBe(false);
    expect(evaluarEnSandboxCongelado("({}).constructor.constructor('return 1')()").ok).toBe(false);
    expect(evaluarEnSandboxCongelado("require('node:fs')").ok).toBe(false);
    expect(evaluarEnSandboxCongelado("Function('return 1')()").ok).toBe(false);
    expect(evaluarEnSandboxCongelado("import('node:os')").ok).toBe(false);
    expect(evaluarEnSandboxCongelado("const x = '\\u0063onstructor'; x").ok).toBe(false);
    // Bypass sin palabras clave (concatenación sobre funciones/objetos del contexto): bloqueado a nivel V8
    expect(
      evaluarEnSandboxCongelado('const k = "con"+"structor"; const p = "pro"+"cess"; esArreglo[k][k]("return " + p + ".version")()').ok,
    ).toBe(false);
    expect(
      evaluarEnSandboxCongelado('const k = "con"+"structor"; const p = "pro"+"cess"; Math.abs[k][k]("return " + p + ".env")()').ok,
    ).toBe(false);
    expect(
      evaluarEnSandboxCongelado('const k = "con"+"structor"; (() => {})[k]("return 1")()').ok,
    ).toBe(false);

    // Bucle infinito -> cortado por timeout de 250 ms
    const resInfinito = evaluarEnSandboxCongelado("while (true) {}");
    expect(resInfinito.ok).toBe(false);
  });

  it("ejecutarCicloSuperacion ejecuta el Oráculo sobre tablas/código/JSON, sella recibo SHA-256 y genera artefactoA2ui con CSP estricta", async () => {
    const mensajeConTablaYCalculo = [
      "Valida esta tabla financiera y el total 1200 + 850 + 450 antes de cerrar el reporte:",
      "| Cuenta | Monto | Estado |",
      "| --- | --- | --- |",
      "| Ventas | 1200 | OK |",
      "| Servicios | 850 | OK |",
      "| Soporte | 450 | OK |",
    ].join("\n");

    const res = await ejecutarCicloSuperacion({ mensaje: mensajeConTablaYCalculo });
    expect(res.ok).toBe(true);
    expect(res.oraculoEjecucion).toBeDefined();
    expect(res.oraculoEjecucion?.ejecutado).toBe(true);
    expect(res.oraculoEjecucion?.modo).toBe("sandbox-aislado");
    expect(res.oraculoEjecucion?.pruebasCorridas).toBeGreaterThanOrEqual(4);
    expect(res.oraculoEjecucion?.pruebasPasadas).toBe(res.oraculoEjecucion?.pruebasCorridas);
    expect(verificarReciboSuperacion(res)).toBe(true);

    // Artefacto A2UI autocontenido con CSP estricta y 0 red externa
    expect(res.artefactoA2ui).toBeDefined();
    expect(res.artefactoA2ui?.id).toBe(`a2ui-${res.cicloId}`);
    expect(res.artefactoA2ui?.html).toContain("Content-Security-Policy");
    expect(res.artefactoA2ui?.html).toContain("default-src 'none'");
    expect(res.artefactoA2ui?.html).toContain("connect-src 'none'");
    expect(res.artefactoA2ui?.html).not.toMatch(/https?:\/\//i);

    // Detectar fórmula peligrosa en tabla -> el oráculo caza el fallo y el juez lo incorpora
    const mensajeTablaPeligrosa = [
      "Revisa esta tabla importada:",
      "| Cliente | Formula |",
      "| --- | --- |",
      "| ACME | =CMD('calc') |",
    ].join("\n");
    const resPeligro = await ejecutarCicloSuperacion({ mensaje: mensajeTablaPeligrosa });
    expect(resPeligro.ok).toBe(true);
    expect(resPeligro.oraculoEjecucion?.pruebasPasadas).toBeLessThan(resPeligro.oraculoEjecucion?.pruebasCorridas ?? 0);
    expect(resPeligro.criticaJuezAjeno.debilidadesCazadas.some((d) => d.includes("fórmula"))).toBe(true);
  });
});

describe("Ronda 22 — Autodiagnóstico Honesto de Frontera + CLI `bin/esme.mjs` + Endpoint v3.22.0", () => {
  it("diagnosticarFronteraYAutocritica mide RSS, activos Ed25519 reales y devuelve brechas honestas abiertas", async () => {
    expect(VERSION_AUTODIAGNOSTICO_V3).toBe("3.29.0");
    const inf = await diagnosticarFronteraYAutocritica();

    expect(inf.ok).toBe(true);
    expect(inf.version).toBe("3.29.0");
    expect(inf.medidas.rssMb).toBeGreaterThan(0);
    expect(inf.medidas.activosEd25519Verificados).toBe(90);
    expect(inf.medidas.tiendaEd25519Valida).toBe(true);
    expect(inf.medidas.oraculoEjecucion.activo).toBe(true);
    expect(inf.medidas.oraculoEjecucion.sinGeneracionDinamicaCodigo).toBe(true);
    expect(inf.fortalezasMedidas.length).toBeGreaterThanOrEqual(4);
    expect(inf.autocriticaAbierta.length).toBeGreaterThanOrEqual(4);
    for (const brecha of inf.autocriticaAbierta) {
      expect(brecha.brechaHonesta.length).toBeGreaterThan(20);
      expect(brecha.siguienteAccionTecnica.length).toBeGreaterThan(15);
      expect(brecha.promptSuperacion.length).toBeGreaterThan(15);
    }
  });

  it("CLI `bin/esme.mjs` ejecuta `autodiagnostico --json` y `superar --json` de extremo a extremo", () => {
    const outDiag = execFileSync(process.execPath, ["bin/esme.mjs", "autodiagnostico", "--json"], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 15_000,
    });
    const diagJson = JSON.parse(outDiag) as { ok: boolean; version: string; medidas: { activosEd25519Verificados: number } };
    expect(diagJson.ok).toBe(true);
    expect(diagJson.version).toBe("3.29.0");
    expect(diagJson.medidas.activosEd25519Verificados).toBe(90);

    const outSup = execFileSync(
      process.execPath,
      ["bin/esme.mjs", "superar", "Valida una tabla financiera con 12 filas y cero fugas", "--json"],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        timeout: 15_000,
      },
    );
    const supJson = JSON.parse(outSup) as {
      ok: boolean;
      oraculoEjecucion?: { ejecutado: boolean; pruebasPasadas: number };
      artefactoA2ui?: { id: string; html: string };
    };
    expect(supJson.ok).toBe(true);
    expect(supJson.oraculoEjecucion?.ejecutado).toBe(true);
    expect((supJson.oraculoEjecucion?.pruebasPasadas ?? 0)).toBeGreaterThanOrEqual(3);
    expect(supJson.artefactoA2ui?.html).toContain("Content-Security-Policy");
  });

  it("expone v3.22.0 y `GET /api/v3/organismo/autodiagnostico` con RBAC (miembro/admin 200, invitado 403)", async () => {
    const dirTmp = crearTmp("esme-r22-api-");
    const tokenAdmin = "esme-r22-token-admin-fedcba9876543210";
    const organismo = crearOrganismoEsme({
      raizDatos: path.join(dirTmp, "organismo"),
    });
    const manejador = crearApiEstudioVivo({
      organismo,
      dirDatos: path.join(dirTmp, "api"),
      tokenBearer: tokenAdmin,
      intervaloLatidoMs: 30_000,
    });
    const srv = http.createServer((req, res) => {
      void manejador.manejarPeticion(req, res).then((manejada: boolean) => {
        if (!manejada && !res.writableEnded) {
          res.writeHead(404);
          res.end();
        }
      });
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    const puerto = (srv.address() as AddressInfo).port;

    try {
      expect(VERSION_API_ESTUDIO_V3).toBe("3.35.0");
      const rEst = await peticionJson(puerto, "GET", "/api/v3/estado", { token: tokenAdmin });
      expect(rEst.status).toBe(200);
      expect(rEst.json.version).toBe("3.35.0");

      // Sin auth -> 401
      expect((await peticionJson(puerto, "GET", "/api/v3/organismo/autodiagnostico")).status).toBe(401);

      // Admin -> 200 con fortalezas y autocrítica honesta
      const rDiag = await peticionJson(puerto, "GET", "/api/v3/organismo/autodiagnostico", { token: tokenAdmin });
      expect(rDiag.status).toBe(200);
      expect(rDiag.json.ok).toBe(true);
      expect(rDiag.json.version).toBe("3.29.0");
      expect((rDiag.json.autocriticaAbierta as unknown[]).length).toBeGreaterThanOrEqual(4);

      // RBAC: invitado 403, miembro 200
      const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
        const inv = await peticionJson(puerto, "POST", "/api/v3/equipo/invitar", {
          token: tokenAdmin,
          cuerpo: { nombreSugerido: nombre, rol },
        });
        const canje = await peticionJson(puerto, "POST", "/api/v3/equipo/canjear", {
          cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
        });
        return String(canje.json.tokenSesionUsuario);
      };

      const tokInvitado = await crearUsuario("Invitado R22", "invitado");
      const tokMiembro = await crearUsuario("Miembro R22", "miembro");

      expect((await peticionJson(puerto, "GET", "/api/v3/organismo/autodiagnostico", { token: tokInvitado })).status).toBe(403);
      expect((await peticionJson(puerto, "GET", "/api/v3/organismo/autodiagnostico", { token: tokMiembro })).status).toBe(200);
    } finally {
      await manejador.cerrar();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});
