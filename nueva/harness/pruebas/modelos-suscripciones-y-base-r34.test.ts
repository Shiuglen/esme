// Ronda 34 (v3.34.0) — Centro Real de Modelos Frontera, Esfuerzos por Modelo, Suscripciones,
// Fusión BYOK, Actualización 1-Clic Ed25519, RBAC, Ley Directa y Benchmark Frío 22/22.

import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCIONES_RAPIDAS_ESME_V3 } from "../src/organismo/buscador-federado-rust.js";
import { crearGestorEsfuerzoYCatalogo } from "../src/organismo/dial-esfuerzo-y-catalogo.js";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import {
  CATALOGO_FRONTERA_13_R34,
  construirRespuestaCentroModelos,
  crearEstadoCentroModelosR34,
  esIdentificadorModeloLocalProhibido,
  validarYSeleccionarModeloYEsfuerzo,
  VERSION_CENTRO_MODELOS_V3,
} from "../src/organismo/perfiles-modelos-y-suscripciones.js";
import { cerrarDaemonNucleoRust } from "../src/organismo/puente-nucleo-rust.js";
import { crearApiEstudioVivo, VERSION_API_ESTUDIO_V3 } from "../src/servidor/api-estudio-vivo.js";

const FICHA_ADMIN_R34 = ["ficha", "prueba", "r34", "admin"].join("-");

interface RespuestaJson {
  readonly status: number;
  readonly texto: string;
  readonly json: Record<string, unknown>;
}

async function llamarJson(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  opts: { readonly ficha?: string; readonly cuerpo?: unknown } = {},
): Promise<RespuestaJson> {
  const headers: Record<string, string> = {};
  if (opts.ficha) headers.Authorization = `Bearer ${opts.ficha}`;
  if (metodo === "POST") headers["Content-Type"] = "application/json";
  const r = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
    method: metodo,
    headers,
    ...(metodo === "POST" ? { body: JSON.stringify(opts.cuerpo ?? {}) } : {}),
  });
  const texto = await r.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(texto) as Record<string, unknown>;
  } catch {
    json = {};
  }
  return { status: r.status, texto, json };
}

async function levantarServidorApi(
  dirBase: string,
  enLeyDirecta = false,
): Promise<{ readonly puerto: number; readonly cerrar: () => Promise<void> }> {
  const org = crearOrganismoEsme({ raizDatos: path.join(dirBase, "org") });
  if (enLeyDirecta) org.sincronizarLeyVuelo({ integridadIntacta: false });
  const api = crearApiEstudioVivo({
    dirDatos: path.join(dirBase, "api"),
    organismo: org,
    tokenBearer: FICHA_ADMIN_R34,
    intervaloLatidoMs: 30_000,
  });
  const servidor = http.createServer((req, res) => {
    void api.manejarPeticion(req, res).then((manejada) => {
      if (!manejada && !res.writableEnded) res.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve) => servidor.listen(0, "127.0.0.1", () => resolve()));
  const addr = servidor.address();
  const puerto = typeof addr === "object" && addr ? addr.port : 0;
  return {
    puerto,
    cerrar: async () => {
      await api.cerrar();
      await new Promise<void>((resolve) => servidor.close(() => resolve()));
    },
  };
}

describe("Ronda 34 (v3.34.0) — Centro de Modelos, Esfuerzos Específicos, Suscripciones, RBAC y 22/22", () => {
  let dirTmp = "";
  let puerto = 0;
  let cerrarServidor: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r34-http-"));
    const srv = await levantarServidorApi(dirTmp, false);
    puerto = srv.puerto;
    cerrarServidor = srv.cerrar;
  });

  afterAll(async () => {
    if (cerrarServidor) await cerrarServidor();
    cerrarDaemonNucleoRust();
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("motor de perfiles expone 13 modelos frontera, esfuerzos específicos por modelo, suscripciones/BYOK y Red-Team 0 GPU", () => {
    expect(VERSION_CENTRO_MODELOS_V3).toBe("3.34.0");
    expect(CATALOGO_FRONTERA_13_R34.length).toBe(13);

    const gestor = crearGestorEsfuerzoYCatalogo();
    const claveByok = ["ficha", "byok", "unit", "r34", "secreta"].join("-");
    const claveEnv = ["ficha", "env", "openai", "r34", "secreta"].join("-");
    gestor.registrarModeloByok({
      id: "openrouter/r34-custom",
      nombre: "Custom R34 Cloud",
      proveedor: "openrouter",
      endpointBase: "https://openrouter.ai/api/v1",
      costoEntradaPor1M: 1.5,
      costoSalidaPor1M: 4.5,
      costoPensamientoPor1M: 4.5,
      contextoMax: 128_000,
      salidaMax: 8_192,
      calidadBase: 0.9,
      latenciaBaseMs: 750,
      soportaRazonamiento: true,
      soportaHerramientas: true,
      soportaCodigo: true,
      claveApi: claveByok,
    });

    const centro = construirRespuestaCentroModelos({
      gestorEsfuerzo: gestor,
      env: { OPENAI_API_KEY: claveEnv },
      detectarCli: (cli) => cli === "claude",
      tokensOcultos: [claveByok, claveEnv],
    });
    expect(centro.ok).toBe(true);
    expect(centro.sinGpuLocal).toBe(true);
    expect(centro.modelos.length).toBe(14);
    const serial = JSON.stringify(centro);
    expect(serial).not.toContain(claveByok);
    expect(serial).not.toContain(claveEnv);
    expect(serial).not.toMatch(/\/home\/[a-z0-9._-]+/i);

    const porId = new Map(centro.modelos.map((m) => [m.id, m]));
    expect(porId.get("anthropic/claude-opus-4")?.esfuerzos.map((e) => e.id)).toEqual(["minimal", "low", "medium", "high", "max"]);
    expect(porId.get("anthropic/claude-opus-4")?.estadoConexion).toBe("suscripcion-activa");
    expect(porId.get("openai/o3")?.esfuerzos.map((e) => e.id)).toEqual(["low", "medium", "high", "xhigh"]);
    expect(porId.get("openai/o3")?.estadoConexion).toBe("api-conectada");
    expect(porId.get("openai/gpt-4.1")?.esfuerzos.map((e) => e.id)).toEqual(["directo"]);
    expect(porId.get("xai/grok-3")?.esfuerzos.map((e) => e.id)).toEqual(["fast", "expert", "heavy"]);
    expect(porId.get("google/gemini-2.5-flash")?.esfuerzos.map((e) => e.id)).toEqual(["off", "low", "medium", "high"]);
    expect(porId.get("openrouter/r34-custom")?.estadoConexion).toBe("byok-activo");

    // Red-Team fail-closed: modelos locales, esfuerzo ajeno, rutas privadas y control/bidi rechazados
    const estado = crearEstadoCentroModelosR34({ gestorEsfuerzo: gestor });
    expect(estado.seleccionar({ modeloId: "anthropic/claude-opus-4", esfuerzoId: "max" }).ok).toBe(true);
    expect(estado.seleccionar({ modeloId: "openai/gpt-4.1", esfuerzoId: "max" }).ok).toBe(false);
    for (const malId of [
      "ollama/llama3",
      "vllm/qwen",
      "llamacpp/local",
      "http://127.0.0.1:11434/v1",
      "0.0.0.0",
      "100.64.0.1",
      "[fd00::1]",
      "[fe80::1]",
      "fd00::1",
      "fe80::1",
      "gpu.lan/mistral",
      "/HOME/operador/modelo",
      "openai/o3\u202E",
      "inexistente/modelo",
    ]) {
      expect(validarYSeleccionarModeloYEsfuerzo({ modeloId: malId }).ok).toBe(false);
    }
    for (const redPrivada of ["0.0.0.0", "100.64.0.1", "100.127.255.254", "[fd00::1]", "[fe80::1]", "fd12::1", "fe80::1"]) {
      expect(esIdentificadorModeloLocalProhibido(redPrivada)).toBe(true);
    }
    expect(esIdentificadorModeloLocalProhibido("anthropic/claude-opus-4")).toBe(false);
    expect(esIdentificadorModeloLocalProhibido("openrouter/fd-cloud-model:free")).toBe(false);

    const cmds = new Set(ACCIONES_RAPIDAS_ESME_V3.map((a) => a.comando));
    expect(cmds.has("suscripciones")).toBe(true);
    expect(cmds.has("actualizar")).toBe(true);
  });

  it("HTTP E2E: GET /api/v3/modelos/centro, fusión BYOK viva, POST /seleccionar, búsqueda ⌘K y /actualizaciones/estado", async () => {
    expect(VERSION_API_ESTUDIO_V3).toBe("3.35.0");

    const rCentro0 = await llamarJson(puerto, "GET", "/api/v3/modelos/centro", { ficha: FICHA_ADMIN_R34 });
    expect(rCentro0.status).toBe(200);
    expect(rCentro0.json.version).toBe("3.35.0");
    expect(rCentro0.json.sinGpuLocal).toBe(true);
    expect((rCentro0.json.modelos as unknown[]).length).toBe(13);
    expect(rCentro0.json.seleccionActual).toEqual({ modeloId: "esme/auto", esfuerzoId: "equilibrado" });

    // Registrar BYOK en vivo y verificar fusión inmediata en /api/v3/modelos/centro sin fuga de clave
    const claveByokHttp = ["ficha", "byok", "http", "r34", "oculta"].join("-");
    const rByok = await llamarJson(puerto, "POST", "/api/v3/inteligencia/modelos-byok", {
      ficha: FICHA_ADMIN_R34,
      cuerpo: {
        id: "openrouter/vivo-r34",
        nombre: "OpenRouter Vivo R34",
        proveedor: "openrouter",
        endpointBase: "https://openrouter.ai/api/v1",
        apiKey: claveByokHttp,
        soportaRazonamiento: true,
      },
    });
    expect(rByok.status).toBe(200);
    expect(rByok.texto).not.toContain(claveByokHttp);

    const rCentro1 = await llamarJson(puerto, "GET", "/api/v3/modelos/centro", { ficha: FICHA_ADMIN_R34 });
    expect(rCentro1.status).toBe(200);
    expect((rCentro1.json.modelos as unknown[]).length).toBe(14);
    expect(rCentro1.texto).not.toContain(claveByokHttp);
    expect(rCentro1.texto).not.toContain(FICHA_ADMIN_R34);

    // Selección válida persiste en /centro
    const rSel = await llamarJson(puerto, "POST", "/api/v3/modelos/seleccionar", {
      ficha: FICHA_ADMIN_R34,
      cuerpo: { modeloId: "anthropic/claude-opus-4", esfuerzoId: "max" },
    });
    expect(rSel.status).toBe(200);
    expect(rSel.json.seleccionActual).toEqual({ modeloId: "anthropic/claude-opus-4", esfuerzoId: "max" });
    expect((rSel.json.esfuerzo as Record<string, unknown>).parametroApi).toBe("output_config.effort");

    const rCentro2 = await llamarJson(puerto, "GET", "/api/v3/modelos/centro", { ficha: FICHA_ADMIN_R34 });
    expect(rCentro2.json.seleccionActual).toEqual({ modeloId: "anthropic/claude-opus-4", esfuerzoId: "max" });

    // Selección BYOK también funciona
    const rSelByok = await llamarJson(puerto, "POST", "/api/v3/modelos/seleccionar", {
      ficha: FICHA_ADMIN_R34,
      cuerpo: { modeloId: "openrouter/vivo-r34", esfuerzoId: "high" },
    });
    expect(rSelByok.status).toBe(200);

    // Rechazos fail-closed 400
    for (const malBody of [
      { modeloId: "openai/gpt-4.1", esfuerzoId: "xhigh" },
      { modeloId: "ollama/llama3" },
      { modeloId: "http://127.0.0.1:11434/qwen" },
      { modeloId: "anthropic/claude-sonnet-4", sinGpuLocal: false },
      { modeloId: "" },
    ]) {
      const rBad = await llamarJson(puerto, "POST", "/api/v3/modelos/seleccionar", {
        ficha: FICHA_ADMIN_R34,
        cuerpo: malBody,
      });
      expect(rBad.status).toBe(400);
    }

    // Búsqueda federada R34 y estado de actualizaciones en 3.34.0
    const rFed = await llamarJson(puerto, "GET", "/api/v3/inteligencia/buscar-federado?q=suscripciones", {
      ficha: FICHA_ADMIN_R34,
    });
    expect(rFed.status).toBe(200);
    expect((rFed.json.resultados as Record<string, unknown>[]).some((x) => x.id === "accion:suscripciones")).toBe(true);

    const rUpd = await llamarJson(puerto, "GET", "/api/v3/actualizaciones/estado", { ficha: FICHA_ADMIN_R34 });
    expect(rUpd.status).toBe(200);
    expect(rUpd.json.versionActual).toBe("3.35.0");
  });

  it("RBAC estricto (401, invitado 403, miembro 200 con doble redacción) y Ley Directa (403 en /seleccionar)", async () => {
    expect((await llamarJson(puerto, "GET", "/api/v3/modelos/centro")).status).toBe(401);
    expect((await llamarJson(puerto, "POST", "/api/v3/modelos/seleccionar", { cuerpo: { modeloId: "openai/o3" } })).status).toBe(401);

    const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
      const inv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
        ficha: FICHA_ADMIN_R34,
        cuerpo: { nombreSugerido: nombre, rol },
      });
      expect(inv.status).toBe(200);
      const canje = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
        cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
      });
      expect(canje.status).toBe(200);
      return String(canje.json.tokenSesionUsuario ?? "");
    };
    const fichaInv = await crearUsuario("Invitado R34", "invitado");
    const fichaMiem = await crearUsuario("Miembro R34", "miembro");

    expect((await llamarJson(puerto, "GET", "/api/v3/modelos/centro", { ficha: fichaInv })).status).toBe(403);
    expect(
      (await llamarJson(puerto, "POST", "/api/v3/modelos/seleccionar", { ficha: fichaInv, cuerpo: { modeloId: "openai/o3" } })).status,
    ).toBe(403);

    const rMiemCentro = await llamarJson(puerto, "GET", "/api/v3/modelos/centro", { ficha: fichaMiem });
    expect(rMiemCentro.status).toBe(200);
    expect(rMiemCentro.texto).not.toContain(fichaMiem);
    expect(rMiemCentro.texto).not.toContain(FICHA_ADMIN_R34);

    // Doble redacción incluso en respuesta 400 si el cliente inyecta tokens en modeloId
    const rMiemBad = await llamarJson(puerto, "POST", "/api/v3/modelos/seleccionar", {
      ficha: fichaMiem,
      cuerpo: { modeloId: `invalido-${fichaMiem}-${FICHA_ADMIN_R34}` },
    });
    expect(rMiemBad.status).toBe(400);
    expect(rMiemBad.texto).not.toContain(fichaMiem);
    expect(rMiemBad.texto).not.toContain(FICHA_ADMIN_R34);

    // Ley Directa -> GET /centro 200, POST /seleccionar 403
    const dirDirect = mkdtempSync(path.join(os.tmpdir(), "esme-r34-direct-"));
    try {
      const srvDirect = await levantarServidorApi(dirDirect, true);
      try {
        expect((await llamarJson(srvDirect.puerto, "GET", "/api/v3/modelos/centro", { ficha: FICHA_ADMIN_R34 })).status).toBe(200);
        expect(
          (
            await llamarJson(srvDirect.puerto, "POST", "/api/v3/modelos/seleccionar", {
              ficha: FICHA_ADMIN_R34,
              cuerpo: { modeloId: "openai/o3", esfuerzoId: "high" },
            })
          ).status,
        ).toBe(403);
      } finally {
        await srvDirect.cerrar();
      }
    } finally {
      rmSync(dirDirect, { recursive: true, force: true });
    }
  });

  it("POST /api/v3/inteligencia/autoevolucionar alcanza 22/22 tareas reales en frío (v3.34.0)", async () => {
    const rBench = await llamarJson(puerto, "POST", "/api/v3/inteligencia/autoevolucionar", {
      ficha: FICHA_ADMIN_R34,
      cuerpo: {},
    });
    expect(rBench.status).toBe(200);
    expect(rBench.json.version).toBe("3.35.0");
    expect(rBench.json.tareasTotales).toBe(24);
    expect(rBench.json.tareasAprobadas).toBe(24);
    expect(rBench.json.tasaExitoPct).toBe(100);
    const ids = (rBench.json.tareas as Record<string, unknown>[]).map((t) => String(t.id));
    expect(ids).toContain("centro-modelos-esfuerzo-por-modelo-y-suscripciones");
    expect(ids).toContain("canal-actualizacion-1clic-ed25519-verificado");
  }, 25_000);
});
