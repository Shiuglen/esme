// Ronda 30 (v3.30.0) — Integración HTTP E2E de Materialidad Viva, Contraste Perceptual APCA-W3 Rust,
// Streaming Multi-Casa Nube (0 GPU Local), 0 Ciclos Arquitectónicos y Benchmark Frío 14/14.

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

const FICHA_PRUEBA_R30 = ["ficha", "prueba", "r30", "local"].join("-");

interface RespuestaJson {
  readonly status: number;
  readonly texto: string;
  readonly json: Record<string, unknown>;
}

async function llamarJson(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  opciones: {
    readonly ficha?: string;
    readonly cuerpo?: unknown;
    readonly accept?: string;
  } = {},
): Promise<RespuestaJson> {
  const headers: Record<string, string> = {};
  if (opciones.ficha) headers.Authorization = `Bearer ${opciones.ficha}`;
  if (opciones.accept) headers.Accept = opciones.accept;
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
  return { status: r.status, texto, json };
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
    tokenBearer: FICHA_PRUEBA_R30,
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

describe("Ronda 30 (v3.30.0) — Integración HTTP E2E: Nube 0 GPU, Streaming SSE, Contraste APCA Rust y 14/14", () => {
  let dirTmp = "";
  let puerto = 0;
  let cerrarServidor: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r30-int-"));
    const srv = await levantarServidorApi(dirTmp, false);
    puerto = srv.puerto;
    cerrarServidor = srv.cerrar;
  });

  afterAll(async () => {
    if (cerrarServidor) await cerrarServidor();
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("expone v3.30.0 en /estado, 9 capacidades en /rust/estado y 5 proveedores booleanos en /nube/estado sin secretos", async () => {
    expect(VERSION_API_ESTUDIO_V3).toBe("3.31.0");

    const rEstado = await llamarJson(puerto, "GET", "/api/v3/estado", { ficha: FICHA_PRUEBA_R30 });
    expect(rEstado.status).toBe(200);
    expect(rEstado.json.version).toBe("3.31.0");

    const rRust = await llamarJson(puerto, "GET", "/api/v3/inteligencia/rust/estado", {
      ficha: FICHA_PRUEBA_R30,
    });
    expect(rRust.status).toBe(200);
    expect(rRust.json.version).toBe("3.31.0");
    expect(rRust.json.sha256Prueba).toBe(SHA256_VECTOR_NIST_ABC);
    expect(rRust.json.sha256Valido).toBe(true);
    const caps = rRust.json.capacidades as string[];
    expect(caps.length).toBeGreaterThanOrEqual(9);
    expect(caps).toContain("calcular_telemetria_ui");
    if (rRust.json.disponible === true) {
      expect(rRust.json.modoConexion).toBe("daemon-persistente");
    }

    // GET /api/v3/inteligencia/nube/estado -> 401 sin Bearer, 200 con Bearer
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/nube/estado")).status).toBe(401);
    const rNube = await llamarJson(puerto, "GET", "/api/v3/inteligencia/nube/estado", {
      ficha: FICHA_PRUEBA_R30,
    });
    expect(rNube.status).toBe(200);
    expect(rNube.json.ok).toBe(true);
    expect(rNube.json.version).toBe("3.31.0");
    expect(rNube.json.sinGpuLocal).toBe(true);
    expect(rNube.json.politicaHardware).toBe("cero-gpu-local");
    expect(rNube.json.totalSoportados).toBe(5);
    const provs = rNube.json.proveedores as {
      proveedor: string;
      casa: string;
      listo: boolean;
      variableEnv: string;
      hostOficial: string;
      modeloRecomendado: string;
    }[];
    expect(provs.length).toBe(5);
    expect(provs.map((p) => p.proveedor)).toEqual(["anthropic", "google", "deepseek", "openai", "openrouter"]);
    for (const p of provs) {
      expect(typeof p.listo).toBe("boolean");
      expect(p.casa).toBe(p.proveedor);
      expect(Object.keys(p)).not.toContain("apiKey");
      expect(Object.keys(p)).not.toContain("valor");
    }
    expect(rNube.texto).not.toContain(FICHA_PRUEBA_R30);
  });

  it("POST /api/v3/inteligencia/nube/stream entrega SSE o JSON, rechaza 400 para ollama/127.0.0.1 y 403 en Ley Directa", async () => {
    expect(
      (await llamarJson(puerto, "POST", "/api/v3/inteligencia/nube/stream", { cuerpo: { prompt: "hola" } })).status,
    ).toBe(401);

    // 1. Bloqueo fail-closed 400 contra GPU local (ollama, 127.0.0.1:11434, llamacpp) y prompt vacío/oversized
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/nube/stream", {
          ficha: FICHA_PRUEBA_R30,
          cuerpo: { prompt: "hola", casaPreferida: "ollama" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/nube/stream", {
          ficha: FICHA_PRUEBA_R30,
          cuerpo: { prompt: "hola", endpointPersonalizado: "http://127.0.0.1:11434/v1/chat/completions" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/nube/stream", {
          ficha: FICHA_PRUEBA_R30,
          cuerpo: { prompt: "hola", casasOrden: ["anthropic", "llamacpp"] },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/nube/stream", {
          ficha: FICHA_PRUEBA_R30,
          cuerpo: { prompt: "" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/nube/stream", {
          ficha: FICHA_PRUEBA_R30,
          cuerpo: { prompt: "x".repeat(24_100) },
        })
      ).status,
    ).toBe(400);

    // 2. Streaming SSE real (`text/event-stream`) sin fugas de token
    const resSse = await fetch(`http://127.0.0.1:${puerto}/api/v3/inteligencia/nube/stream`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FICHA_PRUEBA_R30}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        prompt: `Con ingresos de $170,000 y costos de $106,400 calcula margen neto (${FICHA_PRUEBA_R30}).`,
      }),
    });
    expect(resSse.status).toBe(200);
    expect(resSse.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(resSse.headers.get("cache-control")).toBe("no-store");
    expect(resSse.headers.get("x-content-type-options")).toBe("nosniff");
    const cuerpoSse = await resSse.text();
    expect(cuerpoSse).toContain("event: resultado_final");
    expect(cuerpoSse).toContain('"sinGpuLocal":true');
    expect(cuerpoSse).toContain('"version":"3.31.0"');
    expect(cuerpoSse).not.toContain(FICHA_PRUEBA_R30);

    // 3. Respuesta JSON cuando Accept es application/json
    const rJson = await llamarJson(puerto, "POST", "/api/v3/inteligencia/nube/stream", {
      ficha: FICHA_PRUEBA_R30,
      accept: "application/json",
      cuerpo: {
        prompt: `Calcula utilidad de 100000 menos 60000 (${FICHA_PRUEBA_R30})`,
      },
    });
    expect(rJson.status).toBe(200);
    expect(rJson.json.ok).toBe(true);
    expect(rJson.json.version).toBe("3.31.0");
    expect(rJson.json.sinGpuLocal).toBe(true);
    expect(String(rJson.json.reciboSha256)).toMatch(/^[a-f0-9]{64}$/);
    expect(rJson.texto).not.toContain(FICHA_PRUEBA_R30);

    // 4. Ley Directa -> 403 fail-closed
    const dirDirect = mkdtempSync(path.join(os.tmpdir(), "esme-r30-direct-"));
    try {
      const srvDirect = await levantarServidorApi(dirDirect, true);
      try {
        const rDirect = await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/nube/stream", {
          ficha: FICHA_PRUEBA_R30,
          cuerpo: { prompt: "bloqueado en ley directa" },
        });
        expect(rDirect.status).toBe(403);
      } finally {
        await srvDirect.cerrar();
      }
    } finally {
      rmSync(dirDirect, { recursive: true, force: true });
    }
  });

  it("POST /api/v3/inteligencia/contraste-rust audita APCA Lc >= 90 en Atardecer y rechaza 400 vacío o > 64 pares", async () => {
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/contraste-rust", {
          cuerpo: { pares: [{ id: "a", frente: "#F6F1EA", fondo: "#120F0D" }] },
        })
      ).status,
    ).toBe(401);

    const rCon = await llamarJson(puerto, "POST", "/api/v3/inteligencia/contraste-rust", {
      ficha: FICHA_PRUEBA_R30,
      cuerpo: {
        pares: [
          { id: "atardecer-principal", frente: "#F6F1EA", fondo: "#120F0D", esGrande: false },
          { id: "bajo-contraste", frente: "#3A332E", fondo: "#120F0D", esGrande: false },
        ],
      },
    });
    expect(rCon.status).toBe(200);
    expect(rCon.json.ok).toBe(true);
    expect(rCon.json.version).toBe("3.31.0");
    expect(["rust-nativo", "ts-respaldo"]).toContain(rCon.json.motorContraste);
    expect(typeof rCon.json.latenciaUs).toBe("number");
    expect(rCon.json.totalPares).toBe(2);
    expect(Number(rCon.json.aprobadosAa)).toBeGreaterThanOrEqual(1);
    expect(Number(rCon.json.aprobadosAaa)).toBeGreaterThanOrEqual(1);
    expect(Number(rCon.json.aprobadosApca)).toBeGreaterThanOrEqual(1);
    expect(typeof rCon.json.tasaAprobacionPct).toBe("number");
    expect(String(rCon.json.sha256)).toMatch(/^[a-f0-9]{64}$/);

    const resultados = rCon.json.resultados as {
      id: string;
      ratioWcag: number;
      apcaLc: number;
      aprobadoAa: boolean;
      aprobadoAaa: boolean;
      aprobadoApca: boolean;
      sugerenciaFrente: string | null;
    }[];
    const atardecer = resultados.find((x) => x.id === "atardecer-principal");
    expect(atardecer).toBeDefined();
    expect(atardecer!.ratioWcag).toBeGreaterThanOrEqual(15);
    expect(atardecer!.apcaLc).toBeGreaterThanOrEqual(90);
    expect(atardecer!.aprobadoAa).toBe(true);
    expect(atardecer!.aprobadoAaa).toBe(true);
    expect(atardecer!.aprobadoApca).toBe(true);

    const bajo = resultados.find((x) => x.id === "bajo-contraste");
    expect(bajo).toBeDefined();
    expect(bajo!.aprobadoAa).toBe(false);
    expect(bajo!.sugerenciaFrente).toMatch(/^#[0-9A-Fa-f]{6}$/);

    // 400 vacío, > 64 pares o estructura inválida
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/contraste-rust", {
          ficha: FICHA_PRUEBA_R30,
          cuerpo: { pares: [] },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/contraste-rust", {
          ficha: FICHA_PRUEBA_R30,
          cuerpo: {
            pares: Array.from({ length: 65 }, (_, i) => ({
              id: `p-${i}`,
              frente: "#F6F1EA",
              fondo: "#120F0D",
            })),
          },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/contraste-rust", {
          ficha: FICHA_PRUEBA_R30,
          cuerpo: { pares: [{ id: "roto", frente: 123, fondo: "#000000" }] },
        })
      ).status,
    ).toBe(400);

    // Regresiones Red-Team #477/#481: control chars, hex inválido, emoji multibyte, id en blanco y lote mixto -> HTTP 400 (ok: false)
    const casosMaliciososContraste = [
      [{ id: "crlf", frente: "#FFF\r\n", fondo: "#000000" }],
      [{ id: "hex-invalido", frente: "#GGG", fondo: "#000000" }],
      [{ id: "emoji", frente: "#🔥1234", fondo: "#000000" }],
      [{ id: "nul", frente: "\u0000#FFF", fondo: "#000000" }],
      [{ id: "   ", frente: "#FFFFFF", fondo: "#000000" }],
      [{ id: "ctrl-id\n", frente: "#FFFFFF", fondo: "#000000" }],
      [
        { id: "valido", frente: "#FFFFFF", fondo: "#000000" },
        { id: "invalido", frente: "#GGG", fondo: "#000000" },
      ],
    ];
    for (const paresMalos of casosMaliciososContraste) {
      const rMalo = await llamarJson(puerto, "POST", "/api/v3/inteligencia/contraste-rust", {
        ficha: FICHA_PRUEBA_R30,
        cuerpo: { pares: paresMalos },
      });
      expect(rMalo.status).toBe(400);
      expect(rMalo.json.ok).toBe(false);
    }
  });

  it("POST /api/v3/inteligencia/autoevolucionar completa el benchmark frío 14/14 (100%) con 0 ciclos y APCA+0-GPU", async () => {
    const rBench = await llamarJson(puerto, "POST", "/api/v3/inteligencia/autoevolucionar", {
      ficha: FICHA_PRUEBA_R30,
      cuerpo: {},
    });
    expect(rBench.status).toBe(200);
    expect(rBench.json.ok).toBe(true);
    expect(rBench.json.version).toBe("3.31.0");
    expect(rBench.json.tareasAprobadas).toBe(16);
    expect(rBench.json.tareasTotales).toBe(16);
    expect(rBench.json.tasaExitoPct).toBe(100);
    const tareas = rBench.json.tareas as { id: string; aprobada: boolean }[];
    expect(tareas.map((t) => t.id)).toContain("cero-ciclos-arquitectura-esme");
    expect(tareas.map((t) => t.id)).toContain("contraste-apca-y-streaming-nube-0-gpu");
    expect(tareas.every((t) => t.aprobada)).toBe(true);
  });

  it("aplica RBAC (invitado 403, miembro 200 con redacción dual) en las 3 rutas R30", async () => {
    const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
      const inv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
        ficha: FICHA_PRUEBA_R30,
        cuerpo: { nombreSugerido: nombre, rol },
      });
      expect(inv.status).toBe(200);
      const canje = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
        cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
      });
      expect(canje.status).toBe(200);
      return String(canje.json.tokenSesionUsuario ?? "");
    };

    const fichaMiembro = await crearUsuario("Miembro R30", "miembro");
    const fichaInvitado = await crearUsuario("Invitado R30", "invitado");

    // Invitado -> 403 deny-by-default en las 3 rutas R30
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/nube/estado", { ficha: fichaInvitado })).status).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/nube/stream", {
          ficha: fichaInvitado,
          cuerpo: { prompt: "hola" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/contraste-rust", {
          ficha: fichaInvitado,
          cuerpo: { pares: [{ id: "a", frente: "#FFFFFF", fondo: "#000000" }] },
        })
      ).status,
    ).toBe(403);

    // Miembro -> 200 sin fugas de token admin ni miembro (JSON y SSE)
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/nube/estado", { ficha: fichaMiembro })).status).toBe(200);
    const rConM = await llamarJson(puerto, "POST", "/api/v3/inteligencia/contraste-rust", {
      ficha: fichaMiembro,
      cuerpo: { pares: [{ id: `par-${fichaMiembro}`, frente: "#F6F1EA", fondo: "#120F0D" }] },
    });
    expect(rConM.status).toBe(200);
    expect(rConM.texto).not.toContain(fichaMiembro);
    expect(rConM.texto).not.toContain(FICHA_PRUEBA_R30);

    const resSseM = await fetch(`http://127.0.0.1:${puerto}/api/v3/inteligencia/nube/stream`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${fichaMiembro}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        prompt: `Calcula margen neto de 100000 y 60000 (${fichaMiembro} ${FICHA_PRUEBA_R30})`,
      }),
    });
    expect(resSseM.status).toBe(200);
    const sseTextM = await resSseM.text();
    expect(sseTextM).not.toContain(fichaMiembro);
    expect(sseTextM).not.toContain(FICHA_PRUEBA_R30);
  });
});
