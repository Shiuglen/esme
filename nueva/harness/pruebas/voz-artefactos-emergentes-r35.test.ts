// Ronda 35 (v3.35.0) — Experiencia Universal: Voz Natural Inteligente (Rust #14 + VAD),
// Artefactos Emergentes Per-Nonce CSP, Memoria Implícita en Chat, MCP Tool #10, RBAC, Ley Directa y 24/24.

import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAlmacenCognitivoAce } from "../src/organismo/almacen-ace-persistente.js";
import { ACCIONES_RAPIDAS_ESME_V3 } from "../src/organismo/buscador-federado-rust.js";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import {
  CAPACIDADES_RUST_A2A_R35,
  despacharJsonRpcMcpVivo,
  generarAgentCardA2aVivo,
  HERRAMIENTAS_MCP_VIVO_ESME,
  VERSION_PUENTE_A2A_MCP_V3,
} from "../src/organismo/puente-a2a-mcp-vivo.js";
import {
  CAPACIDADES_NUCLEO_RUST,
  cerrarDaemonNucleoRust,
  purificarIntencionVozRust,
  purificarIntencionVozTs,
  verificarNucleoRust,
  VERSION_PUENTE_RUST_V3,
} from "../src/organismo/puente-nucleo-rust.js";
import {
  detectarYGuardarMemoriaImplicita,
  estructurarTurnoVoz,
} from "../src/organismo/voz-y-artefactos-emergentes.js";
import { crearApiEstudioVivo, VERSION_API_ESTUDIO_V3 } from "../src/servidor/api-estudio-vivo.js";

const FICHA_ADMIN_R35 = ["ficha", "prueba", "r35", "admin"].join("-");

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
  return { status: r.status, texto, json, headers: r.headers };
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
    tokenBearer: FICHA_ADMIN_R35,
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

describe("Ronda 35 (v3.35.0) — Voz Rust #14, Artefactos Emergentes Per-Nonce, Memoria Pill, RBAC y 24/24", () => {
  let dirTmp = "";
  let puerto = 0;
  let cerrarServidor: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r35-http-"));
    const srv = await levantarServidorApi(dirTmp, false);
    puerto = srv.puerto;
    cerrarServidor = srv.cerrar;
  });

  afterAll(async () => {
    if (cerrarServidor) await cerrarServidor();
    cerrarDaemonNucleoRust();
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("Rust #14 paridad SHA-256 Rust===TS, autocorrección ES/EN, freno irreversible, MCP #10 y Red-Team fail-closed", async () => {
    expect(VERSION_PUENTE_RUST_V3).toBe("3.35.0");
    expect(VERSION_PUENTE_A2A_MCP_V3).toBe("3.35.0");
    expect(CAPACIDADES_NUCLEO_RUST.length).toBe(14);
    expect(CAPACIDADES_RUST_A2A_R35.length).toBe(14);
    expect(HERRAMIENTAS_MCP_VIVO_ESME.length).toBe(10);

    const estado = await verificarNucleoRust();
    expect(estado.ok).toBe(true);
    expect(estado.capacidades.length).toBe(14);
    expect(estado.capacidades).toContain("purificar_intencion_voz");

    const casos = [
      { texto: "ehh haz una tabla de 3 columnas, no espera, mejor de 5 columnas", esperado: "Haz una tabla de 5 columnas." },
      { texto: "créame un dashboard azul, perdón, verde esmeralda", esperado: "Créame un dashboard verde esmeralda." },
    ];
    for (const c of casos) {
      const rRust = await purificarIntencionVozRust({ transcripcionCruda: c.texto, idioma: "es" });
      const rTs = purificarIntencionVozTs({ transcripcionCruda: c.texto, idioma: "es" });
      expect(rRust.ok).toBe(true);
      expect(rRust.motor).toBe("rust-nativo");
      expect(rRust.textoLimpio).toBe(c.esperado);
      expect(rRust.sha256).toBe(rTs.sha256);
    }

    // Red-Team R35 #4: paridad SHA-256 bit-a-bit con no-ASCII (Ç/Ô) + variantes irreversibles
    for (const textoParidad of ["ÇA ça crea una tabla", "ÔMEGA ômega resumen"]) {
      const rRust = await purificarIntencionVozRust({ transcripcionCruda: textoParidad, idioma: "es" });
      const rTs = purificarIntencionVozTs({ transcripcionCruda: textoParidad, idioma: "es" });
      expect(rRust.ok).toBe(true);
      expect(rRust.motor).toBe("rust-nativo");
      expect(rRust.sha256).toBe(rTs.sha256);
      expect(rRust.textoLimpio).toBe(rTs.textoLimpio);
      expect(rRust.muletillasEliminadas).toBe(rTs.muletillasEliminadas);
    }

    for (const irrev of [
      "borrar base de datos de producción ahora",
      "ejecuta rm -fr /var/data",
      "git push -f origin main",
      "borra la produccion ahora",
      "haz una transferencia bancaria",
    ]) {
      const rRust = await purificarIntencionVozRust({ transcripcionCruda: irrev, idioma: "es" });
      const rTs = purificarIntencionVozTs({ transcripcionCruda: irrev, idioma: "es" });
      expect(rRust.ok).toBe(true);
      expect(rRust.accionIrreversibleDetectada).toBe(true);
      expect(rRust.requiereConfirmacionHumana).toBe(true);
      expect(rRust.sha256).toBe(rTs.sha256);
    }

    const rSeguro = await estructurarTurnoVoz({ transcripcionCruda: "apagar la luz de la oficina", idioma: "es" });
    expect(rSeguro.ok).toBe(true);
    expect(rSeguro.accionIrreversibleDetectada).toBe(false);

    // Fail-closed: vacío, rutas privadas (incl. /home y /root sin / final), bidi, exceso bytes, energiaRms fuera de rango
    for (const bad of [
      { transcripcionCruda: "   " },
      { transcripcionCruda: "lee /HOME/operador/.ssh/id_ed25519" },
      { transcripcionCruda: "lee /home" },
      { transcripcionCruda: "lee /root" },
      { transcripcionCruda: "hola\u202Emundo" },
      { transcripcionCruda: "a".repeat(16_400) },
      { transcripcionCruda: "hola", energiaRms: 1.5 },
    ]) {
      expect((await estructurarTurnoVoz(bad)).ok).toBe(false);
    }

    const card = generarAgentCardA2aVivo({ urlBase: "http://127.0.0.1:3840" });
    expect(card.version).toBe("3.35.0");
    expect(card.capacidadesRust.length).toBe(14);
    const rMcp = await despacharJsonRpcMcpVivo({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "esme_rust_purificar_voz", arguments: { transcripcionCruda: "ehh crea un resumen corto", idioma: "es" } },
    });
    expect("result" in rMcp && rMcp.result.isError).toBe(false);

    const cmds = new Set(ACCIONES_RAPIDAS_ESME_V3.map((a) => a.comando));
    expect(cmds.has("voz")).toBe(true);
    expect(cmds.has("artefactos")).toBe(true);
    expect(cmds.has("skins")).toBe(true);
  });

  it("HTTP E2E: /voz/estructurar, /artefactos/emerger + vistaUrl per-nonce CSP, /chat enriquecido y búsqueda ⌘K", async () => {
    expect(VERSION_API_ESTUDIO_V3).toBe("3.35.0");

    const rVoz = await llamarJson(puerto, "POST", "/api/v3/voz/estructurar", {
      ficha: FICHA_ADMIN_R35,
      cuerpo: {
        transcripcionCruda: "ehh haz una tabla de 3 columnas, no espera, mejor de 5 columnas",
        idioma: "es",
        energiaRms: 0.09,
        silencioMs: 1_600,
      },
    });
    expect(rVoz.status).toBe(200);
    expect(rVoz.json.version).toBe("3.35.0");
    expect(rVoz.json.motor).toBe("rust-nativo");
    expect(rVoz.json.textoLimpio).toBe("Haz una tabla de 5 columnas.");
    expect((rVoz.json.vad as Record<string, unknown>).finDeTurnoSugerido).toBe(true);

    // 400 fail-closed en /voz/estructurar
    for (const malVoz of [
      { transcripcionCruda: "ver /HOME/operador/wallet.dat" },
      { transcripcionCruda: "hola", sinGpuLocal: false },
      { transcripcionCruda: "" },
    ]) {
      expect((await llamarJson(puerto, "POST", "/api/v3/voz/estructurar", { ficha: FICHA_ADMIN_R35, cuerpo: malVoz })).status).toBe(400);
    }

    // Artefacto emergente HTML + memoria implícita + GET vistaUrl per-nonce CSP
    const rArt = await llamarJson(puerto, "POST", "/api/v3/artefactos/emerger", {
      ficha: FICHA_ADMIN_R35,
      cuerpo: { prompt: "Crea una calculadora de ROI para mi equipo. Prefiero resúmenes directos con tablas." },
    });
    expect(rArt.status).toBe(200);
    expect(rArt.json.version).toBe("3.35.0");
    const art = rArt.json.artefacto as Record<string, unknown>;
    expect(art.tipo).toBe("html-interactivo");
    expect(typeof art.vistaUrl).toBe("string");
    const mem = rArt.json.memoriaActualizada as Record<string, unknown>;
    expect(mem.guardada).toBe(true);
    expect(typeof mem.hechoId).toBe("string");

    const rVista = await llamarJson(puerto, "GET", String(art.vistaUrl));
    expect(rVista.status).toBe(200);
    expect(rVista.headers.get("content-security-policy") ?? "").toContain("nonce-");
    expect(rVista.texto).toContain("Simulador interactivo de ROI");
    expect(rVista.texto).toContain("$33,600");

    // Versión 2 SVG + edición v2 con codigoActual devolviendo vistaUrl per-nonce real
    const rSvg = await llamarJson(puerto, "POST", "/api/v3/artefactos/emerger", {
      ficha: FICHA_ADMIN_R35,
      cuerpo: { prompt: "Diseña un diagrama SVG de flujo operativo", versionBase: 1 },
    });
    expect(rSvg.status).toBe(200);
    expect((rSvg.json.artefacto as Record<string, unknown>).tipo).toBe("svg-diagrama");
    expect((rSvg.json.artefacto as Record<string, unknown>).version).toBe(2);

    const rEditV2 = await llamarJson(puerto, "POST", "/api/v3/artefactos/emerger", {
      ficha: FICHA_ADMIN_R35,
      cuerpo: {
        prompt: "Actualiza título del simulador",
        tituloActual: "Simulador ROI Editado v2",
        tipoActual: "html-interactivo",
        versionBase: 1,
        codigoActual:
          "<!doctype html><html><body><h1>Simulador ROI Editado v2</h1><script>document.body.dataset.ok='1';</script></body></html>",
      },
    });
    expect(rEditV2.status).toBe(200);
    const artV2 = rEditV2.json.artefacto as Record<string, unknown>;
    expect(artV2.version).toBe(2);
    expect(artV2.tipo).toBe("html-interactivo");
    expect(typeof artV2.vistaUrl).toBe("string");
    const rVistaV2 = await llamarJson(puerto, "GET", String(artV2.vistaUrl));
    expect(rVistaV2.status).toBe(200);
    expect(rVistaV2.headers.get("content-security-policy") ?? "").toContain("nonce-");
    expect(rVistaV2.texto).toContain("Simulador ROI Editado v2");

    // Red-Team R35 #2b: bloqueo GPU/LAN local en prompt, codigoActual y tituloActual + tipoActual inválido
    for (const malArt of [
      { prompt: "Crea una app conectada a ollama en http://127.0.0.1:11434" },
      { prompt: "Crea una calculadora", codigoActual: "fetch('http://127.0.0.1:11434/api/generate'); // ollama" },
      { prompt: "Crea una calculadora", codigoActual: "const ep = '127.0.0.1:11434';" },
      { prompt: "Crea una calculadora", codigoActual: "const h = 'gpu.lan';" },
      { prompt: "Crea una calculadora", codigoActual: "const f = 'modelo.gguf';" },
      { prompt: "Crea una calculadora", codigoActual: "const ip = '10.0.0.5';" },
      { prompt: "Crea una calculadora", codigoActual: "const ip = '192.168.1.50';" },
      { prompt: "Crea una calculadora", codigoActual: "const ip = '172.16.0.1';" },
      { prompt: "Crea una calculadora", codigoActual: "const ip = '100.64.0.1';" },
      { prompt: "Crea una calculadora", codigoActual: "const ip = '[::1]:8000';" },
      { prompt: "Crea una calculadora", codigoActual: "const r = 'mlx';" },
      { prompt: "Crea una calculadora", tituloActual: "Tablero gpu.lan" },
      { prompt: "Crea una calculadora", tipoActual: "desconocido" },
      { prompt: "Crea un tablero", sinGpuLocal: false },
      { prompt: "Crea un tablero", versionBase: 0 },
    ]) {
      expect((await llamarJson(puerto, "POST", "/api/v3/artefactos/emerger", { ficha: FICHA_ADMIN_R35, cuerpo: malArt })).status).toBe(400);
    }

    // Red-Team R35 #2a: secreto en mayúsculas bloqueado en ACE (0 escrituras en SQLite)
    const secretoMayus = ["SK", "ant", "api03", "FakeUpperSecret1234567890"].join("-");
    const aceRedTeam = crearAlmacenCognitivoAce({ rutaArchivo: path.join(dirTmp, "ace-r35-redteam.db") });
    try {
      const memBloq = detectarYGuardarMemoriaImplicita(`Recuerda que mi clave es ${secretoMayus}`, aceRedTeam);
      expect(memBloq).toBeNull();
      expect(aceRedTeam.listarHechosSemanticos().length).toBe(0);
    } finally {
      aceRedTeam.cerrar();
    }
    const rArtSec = await llamarJson(puerto, "POST", "/api/v3/artefactos/emerger", {
      ficha: FICHA_ADMIN_R35,
      cuerpo: { prompt: `Crea una tabla resumen. Recuerda que mi clave es ${secretoMayus}` },
    });
    expect(rArtSec.status).toBe(200);
    expect(rArtSec.json.memoriaActualizada).toBeNull();
    expect(rArtSec.texto).not.toContain(secretoMayus);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/artefactos/emerger", {
          ficha: FICHA_ADMIN_R35,
          cuerpo: { prompt: "Edita v2", codigoActual: `<p>${secretoMayus}</p>` },
        })
      ).status,
    ).toBe(400);

    const rChatSec = await llamarJson(puerto, "POST", "/api/v3/chat", {
      ficha: FICHA_ADMIN_R35,
      cuerpo: { mensaje: `Recuerda que mi clave es ${secretoMayus}` },
    });
    expect(rChatSec.status).toBe(200);
    expect(rChatSec.json.memoriaActualizada).toBeUndefined();

    // POST /api/v3/chat enriquecido con artefacto emergente per-nonce + memoria implícita
    const rChatArt = await llamarJson(puerto, "POST", "/api/v3/chat", {
      ficha: FICHA_ADMIN_R35,
      cuerpo: { mensaje: "Crea un dashboard de métricas trimestrales. Recuerda que nuestro estándar es TypeScript estricto." },
    });
    expect(rChatArt.status).toBe(200);
    expect(typeof (rChatArt.json.artefacto as Record<string, unknown>)?.vistaUrl).toBe("string");
    expect((rChatArt.json.memoriaActualizada as Record<string, unknown>)?.guardada).toBe(true);

    const rFed = await llamarJson(puerto, "GET", "/api/v3/inteligencia/buscar-federado?q=artefactos", { ficha: FICHA_ADMIN_R35 });
    expect(rFed.status).toBe(200);
    expect((rFed.json.resultados as Record<string, unknown>[]).some((x) => x.id === "accion:artefactos")).toBe(true);
  });

  it("RBAC estricto (401, invitado 403, miembro 200 con doble redacción) y Ley Directa (403 en mutaciones)", async () => {
    expect((await llamarJson(puerto, "POST", "/api/v3/voz/estructurar", { cuerpo: { transcripcionCruda: "hola" } })).status).toBe(401);
    expect((await llamarJson(puerto, "POST", "/api/v3/artefactos/emerger", { cuerpo: { prompt: "crea una tabla" } })).status).toBe(401);

    const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
      const inv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
        ficha: FICHA_ADMIN_R35,
        cuerpo: { nombreSugerido: nombre, rol },
      });
      expect(inv.status).toBe(200);
      const canje = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
        cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
      });
      expect(canje.status).toBe(200);
      return String(canje.json.tokenSesionUsuario ?? "");
    };
    const fichaInv = await crearUsuario("Invitado R35", "invitado");
    const fichaMiem = await crearUsuario("Miembro R35", "miembro");

    expect((await llamarJson(puerto, "POST", "/api/v3/voz/estructurar", { ficha: fichaInv, cuerpo: { transcripcionCruda: "hola" } })).status).toBe(403);
    expect((await llamarJson(puerto, "POST", "/api/v3/artefactos/emerger", { ficha: fichaInv, cuerpo: { prompt: "crea una tabla" } })).status).toBe(403);

    const rMiemVoz = await llamarJson(puerto, "POST", "/api/v3/voz/estructurar", {
      ficha: fichaMiem,
      cuerpo: { transcripcionCruda: `ehh resume esto con ${fichaMiem} y ${FICHA_ADMIN_R35}` },
    });
    expect(rMiemVoz.status).toBe(200);
    expect(rMiemVoz.texto).not.toContain(fichaMiem);
    expect(rMiemVoz.texto).not.toContain(FICHA_ADMIN_R35);

    const dirDirect = mkdtempSync(path.join(os.tmpdir(), "esme-r35-direct-"));
    try {
      const srvDirect = await levantarServidorApi(dirDirect, true);
      try {
        expect(
          (await llamarJson(srvDirect.puerto, "POST", "/api/v3/voz/estructurar", { ficha: FICHA_ADMIN_R35, cuerpo: { transcripcionCruda: "ehh hola mundo" } })).status,
        ).toBe(200);
        expect(
          (await llamarJson(srvDirect.puerto, "POST", "/api/v3/artefactos/emerger", { ficha: FICHA_ADMIN_R35, cuerpo: { prompt: "crea una calculadora" } })).status,
        ).toBe(403);
        const rChatDirect = await llamarJson(srvDirect.puerto, "POST", "/api/v3/chat", {
          ficha: FICHA_ADMIN_R35,
          cuerpo: { mensaje: "Crea una calculadora de ROI. Prefiero modo estricto." },
        });
        expect(rChatDirect.status).toBe(200);
        expect(rChatDirect.json.memoriaActualizada).toBeUndefined();
      } finally {
        await srvDirect.cerrar();
      }
    } finally {
      rmSync(dirDirect, { recursive: true, force: true });
    }
  });

  it("POST /api/v3/inteligencia/autoevolucionar alcanza 24/24 tareas reales en frío (v3.35.0)", async () => {
    const rBench = await llamarJson(puerto, "POST", "/api/v3/inteligencia/autoevolucionar", {
      ficha: FICHA_ADMIN_R35,
      cuerpo: {},
    });
    expect(rBench.status).toBe(200);
    expect(rBench.json.version).toBe("3.35.0");
    expect(rBench.json.tareasTotales).toBe(24);
    expect(rBench.json.tareasAprobadas).toBe(24);
    expect(rBench.json.tasaExitoPct).toBe(100);
    const ids = (rBench.json.tareas as Record<string, unknown>[]).map((t) => String(t.id));
    expect(ids).toContain("voz-intencion-rust14-muletillas-y-autocorreccion");
    expect(ids).toContain("artefactos-emergentes-per-nonce-y-memoria-pill");
  }, 25_000);
});
