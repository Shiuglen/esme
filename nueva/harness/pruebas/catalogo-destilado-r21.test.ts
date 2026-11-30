import http from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CATALOGO_UNIVERSAL_DESTILADO_R21,
  INTENCIONES_CATALOGO_V3,
  MAX_BANDA_FUNCIONAN,
  MAX_BANDA_SIN_PROBAR,
  VERSION_CATALOGO_DESTILADO_V3,
  explorarCatalogoUniversalDestilado,
} from "../src/tienda/catalogo-universal-destilado.js";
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

describe("Ronda 21 — Catálogo Universal Destilado (36 piezas, 6 intenciones, 3 bandas de Pedir)", () => {
  it("expone exactamente 36 piezas únicas en las 6 intenciones humanas, en español neutro y sin jerga CLI/MCP", () => {
    expect(VERSION_CATALOGO_DESTILADO_V3).toBe("3.21.0");
    expect(CATALOGO_UNIVERSAL_DESTILADO_R21).toHaveLength(36);

    const ids = new Set(CATALOGO_UNIVERSAL_DESTILADO_R21.map((p) => p.id));
    expect(ids.size).toBe(36);

    const resTodas = explorarCatalogoUniversalDestilado();
    expect(resTodas.totalCuradas).toBe(36);
    for (const intencion of INTENCIONES_CATALOGO_V3) {
      expect(resTodas.conteoPorIntencion[intencion]).toBe(6);
    }

    // Cero jerga técnica expuesta en nombre/descripción ni palabras España (ordenador/fichero)
    const reProhibido = /\b(ordenador|fichero|mcp|cli|ed25519|sha-256|wilson|tokens)\b/i;
    for (const p of CATALOGO_UNIVERSAL_DESTILADO_R21) {
      expect(reProhibido.test(p.nombre)).toBe(false);
      expect(reProhibido.test(p.descripcion)).toBe(false);
      expect(p.sirveEn.length).toBeGreaterThan(0);
    }
  });

  it("resuelve Pedir en 3 bandas exactas: funcionan (máx. 3), sinProbar (máx. 6) y propuestaFabricar", () => {
    // Caso 1: búsqueda con piezas medidas reales
    const rDiseno = explorarCatalogoUniversalDestilado({ q: "figma interfaz" });
    expect(rDiseno.ok).toBe(true);
    expect(rDiseno.funcionan.length).toBeGreaterThanOrEqual(1);
    expect(rDiseno.funcionan.length).toBeLessThanOrEqual(MAX_BANDA_FUNCIONAN);
    expect(rDiseno.funcionan.every((p) => p.probada && p.estadoVerificacion === "medido")).toBe(true);
    expect(rDiseno.sinProbar.length).toBeLessThanOrEqual(MAX_BANDA_SIN_PROBAR);

    // Caso 2: filtro exacto por intención `tus-ias` -> 6 proveedores reales (3 medidos + 3 sin probar)
    const rIas = explorarCatalogoUniversalDestilado({ intencion: "tus-ias" });
    expect(rIas.intencion).toBe("tus-ias");
    expect(rIas.piezas).toHaveLength(6);
    expect(rIas.funcionan).toHaveLength(3);
    expect(rIas.sinProbar).toHaveLength(3);
    expect(rIas.propuestaFabricar).toBeNull();

    // Caso 3: necesidad a medida que no existe -> banda 3 `propuestaFabricar.recomendada === true`
    const rCustom = explorarCatalogoUniversalDestilado({
      q: "conciliar boletas aduaneras con alerta diaria por telegram",
    });
    expect(rCustom.funcionan).toHaveLength(0);
    expect(rCustom.propuestaFabricar).not.toBeNull();
    expect(rCustom.propuestaFabricar?.recomendada).toBe(true);
    expect(rCustom.propuestaFabricar?.tiempoEstimadoSeg).toBeGreaterThan(0);
    expect(rCustom.propuestaFabricar?.pesoEstimadoFichas).toBeGreaterThan(0);
    expect(rCustom.propuestaFabricar?.pasosPrevistos.length).toBe(3);

    // Caso 4: redacción de secretos si el usuario pega una clave en el buscador
    const falsoSecreto = ["sk", "ant", "api03", "TESTSECRET9876543210abcdef"].join("-");
    const rSec = explorarCatalogoUniversalDestilado({ q: `conectar api con ${falsoSecreto}` });
    expect(JSON.stringify(rSec)).not.toContain("TESTSECRET9876543210abcdef");
  });
});

describe("Ronda 21 — Endpoint HTTP `GET /api/v3/tienda/explorar` (v3.21.0 + RBAC)", () => {
  it("expone v3.21.0, filtra por intencion y q en 3 bandas, y exige RBAC (miembro/admin 200, invitado 403)", async () => {
    const dirTmp = crearTmp("esme-r21-api-");
    const tokenAdmin = "esme-r21-token-admin-0123456789abcdef";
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
      // 0. Versión >= 3.21.0
      expect(VERSION_API_ESTUDIO_V3).toMatch(/^3\.(2[1-9]|[3-9]\d)\./);
      const rEstado = await peticionJson(puerto, "GET", "/api/v3/estado", { token: tokenAdmin });
      expect(rEstado.status).toBe(200);
      expect(rEstado.json.version).toBe(VERSION_API_ESTUDIO_V3);

      // 1. Sin auth -> 401
      expect((await peticionJson(puerto, "GET", "/api/v3/tienda/explorar")).status).toBe(401);

      // 2. Consulta por intención y texto (admin -> 200)
      const rDocs = await peticionJson(
        puerto,
        "GET",
        "/api/v3/tienda/explorar?intencion=documentos&q=excel",
        { token: tokenAdmin },
      );
      expect(rDocs.status).toBe(200);
      expect(rDocs.json.ok).toBe(true);
      expect(rDocs.json.intencion).toBe("documentos");
      expect((rDocs.json.funcionan as { id: string }[]).some((p) => p.id === "skills:xlsx")).toBe(true);

      // 3. Consulta sin coincidencias medidas -> devuelve banda 3 `propuestaFabricar`
      const rPedir = await peticionJson(
        puerto,
        "GET",
        "/api/v3/tienda/explorar?q=automatizar+conciliacion+fiscal+mensual",
        { token: tokenAdmin },
      );
      expect(rPedir.status).toBe(200);
      expect((rPedir.json.propuestaFabricar as { recomendada: boolean } | null)?.recomendada).toBe(true);

      // 4. RBAC: invitado 403, miembro 200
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

      const tokInvitado = await crearUsuario("Invitado R21", "invitado");
      const tokMiembro = await crearUsuario("Miembro R21", "miembro");

      expect(
        (await peticionJson(puerto, "GET", "/api/v3/tienda/explorar?intencion=programar", { token: tokInvitado })).status,
      ).toBe(403);
      expect(
        (await peticionJson(puerto, "GET", "/api/v3/tienda/explorar?intencion=programar", { token: tokMiembro })).status,
      ).toBe(200);
    } finally {
      await manejador.cerrar();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});
