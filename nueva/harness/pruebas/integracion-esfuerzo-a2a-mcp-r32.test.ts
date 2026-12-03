// Ronda 32 (v3.32.0) — Integración HTTP E2E de Descubrimiento A2A v1.0 (`/.well-known/agent-card.json` +
// `/.well-known/agent.json`), Servidor MCP 2025-06-18 (`/api/v3/mcp`), Dial «Esfuerzo Total» Pareto Rust #12,
// Catálogo Nube `models.dev` + BYOK 0 Fugas, RBAC Estricto, Ley Directa y Benchmark Frío 18/18.

import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import { SHA256_VECTOR_NIST_ABC } from "../src/organismo/puente-nucleo-rust.js";
import {
  VERSION_API_ESTUDIO_V3,
  crearApiEstudioVivo,
} from "../src/servidor/api-estudio-vivo.js";

const FICHA_PRUEBA_R32 = ["ficha", "prueba", "r32", "local"].join("-");

interface RespuestaJson {
  readonly status: number;
  readonly texto: string;
  readonly json: Record<string, unknown>;
  readonly headers: Headers;
}

async function llamarJson(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  opciones: {
    readonly ficha?: string;
    readonly cuerpo?: unknown;
  } = {},
): Promise<RespuestaJson> {
  const headers: Record<string, string> = {};
  if (opciones.ficha) headers.Authorization = `Bearer ${opciones.ficha}`;
  if (metodo === "POST") headers["Content-Type"] = "application/json";
  const r = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
    method: metodo,
    headers,
    ...(metodo === "POST" ? { body: JSON.stringify(opciones.cuerpo ?? {}) } : {}),
  });
  const texto = await r.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(texto) as Record<string, unknown>;
  } catch {
    json = {};
  }
  return { status: r.status, texto, json, headers: r.headers };
}

function peticionConHostCustom(
  puerto: number,
  metodo: string,
  ruta: string,
  hostHeader: string,
): Promise<{ readonly status: number; readonly body: string; readonly allow?: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: puerto,
        path: ruta,
        method: metodo,
        headers: { Host: hostHeader },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
            allow: typeof res.headers.allow === "string" ? res.headers.allow : undefined,
          });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function levantarServidorApi(
  dirBase: string,
  enLeyDirecta = false,
): Promise<{
  readonly puerto: number;
  readonly cerrar: () => Promise<void>;
}> {
  const org = crearOrganismoEsme({ raizDatos: path.join(dirBase, "org") });
  if (enLeyDirecta) {
    org.sincronizarLeyVuelo({ integridadIntacta: false });
  }
  const api = crearApiEstudioVivo({
    dirDatos: path.join(dirBase, "api"),
    organismo: org,
    tokenBearer: FICHA_PRUEBA_R32,
    intervaloLatidoMs: 30_000,
  });
  const servidor = http.createServer((req, res) => {
    void api.manejarPeticion(req, res).then((manejada) => {
      if (!manejada && !res.writableEnded) {
        res.writeHead(404).end();
      }
    });
  });
  await new Promise<void>((resolve) => servidor.listen(0, "127.0.0.1", () => resolve()));
  const dir = servidor.address();
  const puerto = typeof dir === "object" && dir ? dir.port : 0;
  return {
    puerto,
    cerrar: async () => {
      await api.cerrar();
      await new Promise<void>((resolve) => servidor.close(() => resolve()));
    },
  };
}

describe("Ronda 32 (v3.32.0) — Integración HTTP E2E: A2A v1.0, MCP 2025-06-18, Esfuerzo Total Pareto, BYOK y 18/18", () => {
  let dirTmp = "";
  let puerto = 0;
  let cerrarServidor: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r32-int-"));
    const srv = await levantarServidorApi(dirTmp, false);
    puerto = srv.puerto;
    cerrarServidor = srv.cerrar;
  });

  afterAll(async () => {
    if (cerrarServidor) await cerrarServidor();
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("sirve /.well-known/agent-card.json y /.well-known/agent.json sin Bearer con defensa Host-rebinding 403 y 405 Allow: GET", async () => {
    expect(VERSION_API_ESTUDIO_V3).toBe("3.35.0");

    // 1. /.well-known/agent-card.json y /.well-known/agent.json públicos en loopback
    for (const ruta of ["/.well-known/agent-card.json", "/.well-known/agent.json"]) {
      const rCard = await llamarJson(puerto, "GET", ruta);
      expect(rCard.status).toBe(200);
      expect(rCard.json.protocolVersion).toBe("1.0");
      expect(rCard.json.version).toBe("3.35.0");
      expect(rCard.json.sinGpuLocal).toBe(true);
      expect((rCard.json.capacidadesRust as string[]).length).toBe(14);
      expect(rCard.texto).not.toContain(FICHA_PRUEBA_R32);
      expect(rCard.texto).not.toMatch(/\/home\/[a-z0-9._-]+/i);
    }

    // 2. Host-rebinding -> 403 fail-closed
    const rRebind = await peticionConHostCustom(puerto, "GET", "/.well-known/agent-card.json", "evil.example:80");
    expect(rRebind.status).toBe(403);

    // 3. POST sobre well-known -> 405 con Allow: GET
    const rPost = await peticionConHostCustom(puerto, "POST", "/.well-known/agent-card.json", `127.0.0.1:${puerto}`);
    expect(rPost.status).toBe(405);
    expect(rPost.allow).toBe("GET");

    // 4. /estado (3.32.0), /rust/estado (12 capacidades) y /ecosistema/agent-card autenticado
    const rEst = await llamarJson(puerto, "GET", "/api/v3/estado", { ficha: FICHA_PRUEBA_R32 });
    expect(rEst.status).toBe(200);
    expect(rEst.json.version).toBe("3.35.0");

    const rRust = await llamarJson(puerto, "GET", "/api/v3/inteligencia/rust/estado", { ficha: FICHA_PRUEBA_R32 });
    expect(rRust.status).toBe(200);
    expect(rRust.json.version).toBe("3.35.0");
    expect(rRust.json.sha256Prueba).toBe(SHA256_VECTOR_NIST_ABC);
    expect(rRust.json.sha256Valido).toBe(true);
    const caps = rRust.json.capacidades as string[];
    expect(caps.length).toBe(14);
    expect(caps).toContain("calcular_esfuerzo_pareto_nube");

    expect((await llamarJson(puerto, "GET", "/api/v3/ecosistema/agent-card")).status).toBe(401);
    const rAuthCard = await llamarJson(puerto, "GET", "/api/v3/ecosistema/agent-card", { ficha: FICHA_PRUEBA_R32 });
    expect(rAuthCard.status).toBe(200);
    expect(rAuthCard.json.ok).toBe(true);
    expect(rAuthCard.json.protocolVersion).toBe("1.0");
  });

  it("GET /modelos-catalogo, POST /modelos-byok (0 fuga de clave, rechazo local 400 y Ley Directa 403) y POST /esfuerzo", async () => {
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/modelos-catalogo")).status).toBe(401);

    const rCat = await llamarJson(puerto, "GET", "/api/v3/inteligencia/modelos-catalogo", { ficha: FICHA_PRUEBA_R32 });
    expect(rCat.status).toBe(200);
    expect(rCat.json.ok).toBe(true);
    expect(rCat.json.version).toBe("3.35.0");
    expect(rCat.json.sinGpuLocal).toBe(true);
    expect(Number(rCat.json.totalModelos)).toBeGreaterThanOrEqual(8);

    // Registro BYOK nube con claveApi sintética -> 200 y 0 fuga de clave
    const claveByok = ["clave", "byok", "http", "r32", "oculta"].join("-");
    const rByok = await llamarJson(puerto, "POST", "/api/v3/inteligencia/modelos-byok", {
      ficha: FICHA_PRUEBA_R32,
      cuerpo: {
        id: "byok-http-r32",
        nombre: "Modelo BYOK HTTP R32",
        proveedor: "openrouter",
        endpointBase: "https://openrouter.ai/api/v1",
        costoEntradaPor1M: 0.9,
        costoSalidaPor1M: 3.6,
        contextoMax: 256_000,
        salidaMax: 16_384,
        calidadBase: 0.91,
        latenciaBaseMs: 700,
        apiKey: claveByok,
      },
    });
    expect(rByok.status).toBe(200);
    expect(rByok.json.ok).toBe(true);
    expect(rByok.texto).not.toContain(claveByok);
    expect(rByok.texto).not.toContain(FICHA_PRUEBA_R32);
    const modeloReg = rByok.json.modelo as Record<string, unknown>;
    expect(modeloReg.tieneClaveConfigurada).toBe(true);
    expect(modeloReg.etiquetaClaveRedactada).toBe("[SECRET_REDACTED]");

    // BYOK local / HTTP -> 400 fail-closed y 0 fuga de clave incluso en error
    const claveError = ["clave", "byok", "error", "r32", "oculta"].join("-");
    const rByokLocal = await llamarJson(puerto, "POST", "/api/v3/inteligencia/modelos-byok", {
      ficha: FICHA_PRUEBA_R32,
      cuerpo: {
        id: "ollama-local-http",
        nombre: `Ollama ${claveError}`,
        proveedor: "ollama",
        endpointBase: "http://127.0.0.1:11434/v1",
        esLocal: true,
        claveApi: claveError,
      },
    });
    expect(rByokLocal.status).toBe(400);
    expect(rByokLocal.json.ok).toBe(false);
    expect(rByokLocal.texto).not.toContain(claveError);

    // POST /api/v3/inteligencia/esfuerzo -> 200 en nivel profundo y 400 en soloNube=false / local
    const rEsf = await llamarJson(puerto, "POST", "/api/v3/inteligencia/esfuerzo", {
      ficha: FICHA_PRUEBA_R32,
      cuerpo: { nivelEsfuerzo: "profundo", tokensEntrada: 8_000, requiereCodigo: true },
    });
    expect(rEsf.status).toBe(200);
    expect(rEsf.json.ok).toBe(true);
    expect(rEsf.json.version).toBe("3.35.0");
    expect(rEsf.json.sinGpuLocal).toBe(true);
    expect(rEsf.json.ganador).toBeTruthy();
    expect((rEsf.json.fronteraPareto as unknown[]).length).toBeGreaterThanOrEqual(1);
    expect(String(rEsf.json.sha256)).toMatch(/^[a-f0-9]{64}$/);

    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/esfuerzo", {
          ficha: FICHA_PRUEBA_R32,
          cuerpo: { nivelEsfuerzo: "equilibrado", tokensEntrada: 4_000, soloNube: false },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/esfuerzo", {
          ficha: FICHA_PRUEBA_R32,
          cuerpo: { nivelEsfuerzo: "invalido", tokensEntrada: 4_000 },
        })
      ).status,
    ).toBe(400);

    // Ley Directa -> 403 fail-closed en /modelos-byok
    const dirDirect = mkdtempSync(path.join(os.tmpdir(), "esme-r32-direct-"));
    try {
      const srvDirect = await levantarServidorApi(dirDirect, true);
      try {
        const rDirectByok = await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/modelos-byok", {
          ficha: FICHA_PRUEBA_R32,
          cuerpo: {
            id: "byok-bloqueado",
            proveedor: "openai",
            endpointBase: "https://api.openai.com/v1",
          },
        });
        expect(rDirectByok.status).toBe(403);

        // MCP en Ley Directa permite initialize (solo lectura) pero bloquea 403 herramientas restringidas
        const rDirectMcpInit = await llamarJson(srvDirect.puerto, "POST", "/api/v3/mcp", {
          ficha: FICHA_PRUEBA_R32,
          cuerpo: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
        });
        expect(rDirectMcpInit.status).toBe(200);
        const rDirectMcpAuto = await llamarJson(srvDirect.puerto, "POST", "/api/v3/mcp", {
          ficha: FICHA_PRUEBA_R32,
          cuerpo: {
            jsonrpc: "2.0",
            id: 2,
            method: "tools/call",
            params: { name: "esme_automejorar_grafo", arguments: {} },
          },
        });
        expect(rDirectMcpAuto.status).toBe(403);
      } finally {
        await srvDirect.cerrar();
      }
    } finally {
      rmSync(dirDirect, { recursive: true, force: true });
    }
  });

  it("POST /api/v3/mcp soporta initialize, tools/list, tools/call, resources/read y POST /autoevolucionar logra 18/18", async () => {
    expect((await llamarJson(puerto, "POST", "/api/v3/mcp", { cuerpo: { jsonrpc: "2.0", id: 1, method: "ping" } })).status).toBe(401);

    const rInit = await llamarJson(puerto, "POST", "/api/v3/mcp", {
      ficha: FICHA_PRUEBA_R32,
      cuerpo: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    });
    expect(rInit.status).toBe(200);
    expect((rInit.json.result as Record<string, unknown>).protocolVersion).toBe("2025-06-18");

    const rTools = await llamarJson(puerto, "POST", "/api/v3/mcp", {
      ficha: FICHA_PRUEBA_R32,
      cuerpo: { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    });
    expect(rTools.status).toBe(200);
    expect(((rTools.json.result as Record<string, unknown>).tools as unknown[]).length).toBe(10);

    const rCall = await llamarJson(puerto, "POST", "/api/v3/mcp", {
      ficha: FICHA_PRUEBA_R32,
      cuerpo: {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "esme_rust_esfuerzo_pareto",
          arguments: { nivelEsfuerzo: "equilibrado", tokensEntrada: 4000 },
        },
      },
    });
    expect(rCall.status).toBe(200);
    expect((rCall.json.result as Record<string, unknown>).isError).not.toBe(true);
    expect(rCall.texto).not.toContain(FICHA_PRUEBA_R32);

    const rResRead = await llamarJson(puerto, "POST", "/api/v3/mcp", {
      ficha: FICHA_PRUEBA_R32,
      cuerpo: {
        jsonrpc: "2.0",
        id: 4,
        method: "resources/read",
        params: { uri: "esme://rust/capacidades" },
      },
    });
    expect(rResRead.status).toBe(200);
    expect(rResRead.texto).toContain("calcular_esfuerzo_pareto_nube");
    expect(rResRead.texto).not.toContain(FICHA_PRUEBA_R32);

    // Benchmark frío 18/18 (100%)
    const rBench = await llamarJson(puerto, "POST", "/api/v3/inteligencia/autoevolucionar", {
      ficha: FICHA_PRUEBA_R32,
      cuerpo: {},
    });
    expect(rBench.status).toBe(200);
    expect(rBench.json.ok).toBe(true);
    expect(rBench.json.version).toBe("3.35.0");
    expect(rBench.json.tareasAprobadas).toBe(24);
    expect(rBench.json.tareasTotales).toBe(24);
    expect(rBench.json.tasaExitoPct).toBe(100);
    const tareas = rBench.json.tareas as { id: string; aprobada: boolean }[];
    expect(tareas.map((t) => t.id)).toContain("esfuerzo-pareto-nube-y-byok");
    expect(tareas.map((t) => t.id)).toContain("protocolos-a2a-v1-y-mcp-2025");
    expect(tareas.every((t) => t.aprobada)).toBe(true);
  });

  it("aplica RBAC (invitado 403 en las 5 rutas R32, miembro 200 con redacción dual de tokens)", async () => {
    const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
      const inv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
        ficha: FICHA_PRUEBA_R32,
        cuerpo: { nombreSugerido: nombre, rol },
      });
      expect(inv.status).toBe(200);
      const canje = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
        cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
      });
      expect(canje.status).toBe(200);
      return String(canje.json.tokenSesionUsuario ?? "");
    };

    const fichaMiembro = await crearUsuario("Miembro R32", "miembro");
    const fichaInvitado = await crearUsuario("Invitado R32", "invitado");

    // Invitado -> 403 deny-by-default en las 5 rutas R32
    expect((await llamarJson(puerto, "GET", "/api/v3/ecosistema/agent-card", { ficha: fichaInvitado })).status).toBe(403);
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/modelos-catalogo", { ficha: fichaInvitado })).status).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/esfuerzo", {
          ficha: fichaInvitado,
          cuerpo: { nivelEsfuerzo: "rapido", tokensEntrada: 2_000 },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/modelos-byok", {
          ficha: fichaInvitado,
          cuerpo: { id: "x", proveedor: "openai", endpointBase: "https://api.openai.com/v1" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/mcp", {
          ficha: fichaInvitado,
          cuerpo: { jsonrpc: "2.0", id: 1, method: "ping" },
        })
      ).status,
    ).toBe(403);

    // Miembro -> 200 sin fugas de token admin ni miembro
    expect((await llamarJson(puerto, "GET", "/api/v3/ecosistema/agent-card", { ficha: fichaMiembro })).status).toBe(200);
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/modelos-catalogo", { ficha: fichaMiembro })).status).toBe(200);
    const rEsfM = await llamarJson(puerto, "POST", "/api/v3/inteligencia/esfuerzo", {
      ficha: fichaMiembro,
      cuerpo: { nivelEsfuerzo: "equilibrado", tokensEntrada: 3_000 },
    });
    expect(rEsfM.status).toBe(200);
    expect(rEsfM.texto).not.toContain(fichaMiembro);
    expect(rEsfM.texto).not.toContain(FICHA_PRUEBA_R32);

    const rMcpM = await llamarJson(puerto, "POST", "/api/v3/mcp", {
      ficha: fichaMiembro,
      cuerpo: {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "esme_buscar_federado",
          arguments: { consulta: `esfuerzo ${fichaMiembro} ${FICHA_PRUEBA_R32}` },
        },
      },
    });
    expect(rMcpM.status).toBe(200);
    expect(rMcpM.texto).not.toContain(fichaMiembro);
    expect(rMcpM.texto).not.toContain(FICHA_PRUEBA_R32);
  });
});
