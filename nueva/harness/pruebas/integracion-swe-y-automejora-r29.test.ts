// Ronda 29 (v3.29.0) — Integración HTTP E2E del Daemon Persistente Rust, Agente SWE Autónomo Multiarchivo,
// Automejora Recursiva Solo-Lectura, Torneo Nube (0 GPU local) y Benchmark Frío 12/12.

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

const FICHA_PRUEBA_R29 = ["ficha", "prueba", "r29", "local"].join("-");

interface RespuestaJson {
  readonly status: number;
  readonly texto: string;
  readonly json: Record<string, unknown>;
}

async function llamarJson(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  opciones: { readonly ficha?: string; readonly cuerpo?: unknown } = {},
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
  return { status: r.status, texto, json };
}

function extraerNonceDeCsp(csp: string): string {
  const m = /script-src\s+'nonce-([^']+)'/.exec(csp);
  return m?.[1] ?? "";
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
    tokenBearer: FICHA_PRUEBA_R29,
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

describe("Ronda 29 (v3.29.0) — Integración HTTP E2E: Daemon Rust, SWE Autónomo, Automejora, Torneo 0 GPU y 12/12", () => {
  let dirTmp = "";
  let puerto = 0;
  let cerrarServidor: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r29-int-"));
    const srv = await levantarServidorApi(dirTmp, false);
    puerto = srv.puerto;
    cerrarServidor = srv.cerrar;
  });

  afterAll(async () => {
    if (cerrarServidor) await cerrarServidor();
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("expone v3.29.0 en /estado y /rust/estado con modoConexion daemon-persistente y 8 capacidades", async () => {
    expect(VERSION_API_ESTUDIO_V3).toBe("3.34.0");

    const rEstado = await llamarJson(puerto, "GET", "/api/v3/estado", { ficha: FICHA_PRUEBA_R29 });
    expect(rEstado.status).toBe(200);
    expect(rEstado.json.version).toBe("3.34.0");

    const rRust = await llamarJson(puerto, "GET", "/api/v3/inteligencia/rust/estado", {
      ficha: FICHA_PRUEBA_R29,
    });
    expect(rRust.status).toBe(200);
    expect(rRust.json.ok).toBe(true);
    expect(rRust.json.version).toBe("3.34.0");
    expect(rRust.json.sha256Prueba).toBe(SHA256_VECTOR_NIST_ABC);
    expect(rRust.json.sha256Valido).toBe(true);
    expect(["daemon-persistente", "one-shot", "ts-respaldo"]).toContain(rRust.json.modoConexion);
    if (rRust.json.disponible === true) {
      expect(rRust.json.modoConexion).toBe("daemon-persistente");
    }
    const capacidades = rRust.json.capacidades as string[];
    expect(capacidades.length).toBeGreaterThanOrEqual(8);
    expect(capacidades).toEqual(
      expect.arrayContaining([
        "sha256",
        "buscar_hibrido",
        "mcts_evolucionar",
        "grafo_fuerzas",
        "auditar_codigo",
        "analizar_grafo_codigo",
        "aplicar_y_verificar_parche",
        "torneo_verificado",
      ]),
    );
    expect(rRust.texto).not.toContain(FICHA_PRUEBA_R29);
  });

  it("POST /api/v3/inteligencia/swe-autonomo repara ANTES→DESPUÉS y sirve artefacto per-nonce rotatorio SIN Bearer", async () => {
    expect(
      (await llamarJson(puerto, "POST", "/api/v3/inteligencia/swe-autonomo", { cuerpo: { tarea: "x" } })).status,
    ).toBe(401);

    const rSwe = await llamarJson(puerto, "POST", "/api/v3/inteligencia/swe-autonomo", {
      ficha: FICHA_PRUEBA_R29,
      cuerpo: {
        tarea: `Repara promedio_seguro y el reporte de margen multiarchivo en Python (${FICHA_PRUEBA_R29})`,
        lenguaje: "python",
      },
    });
    expect(rSwe.status).toBe(200);
    expect(rSwe.json.ok).toBe(true);
    expect(rSwe.json.version).toBe("3.34.0");
    expect(rSwe.json.sinGpuLocal).toBe(true);
    expect(rSwe.json.copiaEfimeraAislada).toBe(true);
    expect(rSwe.texto).not.toContain(FICHA_PRUEBA_R29);

    const antes = rSwe.json.pruebasAntes as { pasadas: number; totales: number; resumen: string };
    const despues = rSwe.json.pruebasDespues as { pasadas: number; totales: number; resumen: string };
    expect(antes.totales).toBeGreaterThanOrEqual(1);
    expect(antes.pasadas).toBeLessThan(antes.totales);
    expect(despues.totales).toBeGreaterThanOrEqual(1);
    expect(despues.pasadas).toBe(despues.totales);

    const parches = rSwe.json.parches as { ruta: string; diffUnificado: string }[];
    expect(Array.isArray(parches)).toBe(true);
    expect(parches.length).toBeGreaterThanOrEqual(1);
    expect(parches[0]?.diffUnificado).toContain("---");

    const auditoria = rSwe.json.auditoriaSeguridad as { seguro: boolean; hallazgosCount: number };
    expect(auditoria.seguro).toBe(true);
    expect(auditoria.hallazgosCount).toBe(0);
    expect(String(rSwe.json.manifiestoSha256)).toMatch(/^[a-f0-9]{64}$/);

    const art = rSwe.json.artefactoInteractivo as Record<string, unknown>;
    expect(art).toBeTruthy();
    expect(art.tipo).toBe("explorador-swe-diff");
    const vistaUrl = String(art.vistaUrl ?? "");
    expect(vistaUrl).toMatch(/^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9_-]+\/vista\?t=[a-f0-9]{48}$/);

    // GET <vistaUrl> SIN Bearer -> 200 HTML con nonce CSP rotatorio
    const resV1 = await fetch(`http://127.0.0.1:${puerto}${vistaUrl}`);
    expect(resV1.status).toBe(200);
    expect(resV1.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const csp1 = resV1.headers.get("content-security-policy") ?? "";
    expect(csp1).toContain("default-src 'none'");
    expect(csp1).not.toContain("script-src 'unsafe-inline'");
    const nonce1 = extraerNonceDeCsp(csp1);
    expect(nonce1).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    const html1 = await resV1.text();
    expect(html1).toContain(`<script nonce="${nonce1}">`);
    expect(html1).not.toContain(FICHA_PRUEBA_R29);

    const resV2 = await fetch(`http://127.0.0.1:${puerto}${vistaUrl}`);
    expect(resV2.status).toBe(200);
    const nonce2 = extraerNonceDeCsp(resV2.headers.get("content-security-policy") ?? "");
    expect(nonce2).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(nonce2).not.toBe(nonce1);

    // Ticket mutado o ausente -> 403 fail-closed
    const rutaBase = vistaUrl.split("?")[0] ?? "";
    expect((await fetch(`http://127.0.0.1:${puerto}${rutaBase}`)).status).toBe(403);
    expect((await fetch(`http://127.0.0.1:${puerto}${rutaBase}?t=${"b".repeat(48)}`)).status).toBe(403);

    // Anti-DoS: tarea > 4000 chars y archivos > 16 -> 400
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/swe-autonomo", {
          ficha: FICHA_PRUEBA_R29,
          cuerpo: { tarea: "z".repeat(4_050) },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/swe-autonomo", {
          ficha: FICHA_PRUEBA_R29,
          cuerpo: {
            tarea: "prueba limite archivos",
            archivos: Array.from({ length: 17 }, (_, i) => ({ ruta: `f${i}.py`, contenido: "x = 1" })),
          },
        })
      ).status,
    ).toBe(400);
  });

  it("POST /api/v3/inteligencia/automejorar audita el repo en solo-lectura con hotspots normalizados [0..1] y 0 /home/", async () => {
    expect((await llamarJson(puerto, "POST", "/api/v3/inteligencia/automejorar", { cuerpo: {} })).status).toBe(401);

    const rAutoMej = await llamarJson(puerto, "POST", "/api/v3/inteligencia/automejorar", {
      ficha: FICHA_PRUEBA_R29,
      cuerpo: {},
    });
    expect(rAutoMej.status).toBe(200);
    expect(rAutoMej.json.ok).toBe(true);
    expect(rAutoMej.json.version).toBe("3.34.0");
    expect(rAutoMej.json.soloLecturaRepo).toBe(true);
    expect(Number(rAutoMej.json.archivosAuditados)).toBeGreaterThanOrEqual(10);
    expect(String(rAutoMej.json.selloSha256)).toMatch(/^[a-f0-9]{64}$/);
    expect(rAutoMej.texto).not.toMatch(/\/home\/[a-z0-9._-]+/i);
    expect(rAutoMej.texto).not.toContain(FICHA_PRUEBA_R29);

    const hotspots = rAutoMej.json.hotspotsCodigo as { ruta: string; puntajeRiesgo: number; motivo: string }[];
    expect(Array.isArray(hotspots)).toBe(true);
    expect(hotspots.length).toBeGreaterThanOrEqual(1);
    for (const h of hotspots) {
      expect(h.puntajeRiesgo).toBeGreaterThanOrEqual(0);
      expect(h.puntajeRiesgo).toBeLessThanOrEqual(1);
      expect(h.ruta).not.toMatch(/\/home\//i);
    }

    expect(Array.isArray(rAutoMej.json.reglasSintetizadas)).toBe(true);
    expect(Array.isArray(rAutoMej.json.propuestasPrioritarias)).toBe(true);
  });

  it("POST /api/v3/inteligencia/torneo (0 GPU local) y POST /autoevolucionar completan 12/12 (100%)", async () => {
    const rTorneo = await llamarJson(puerto, "POST", "/api/v3/inteligencia/torneo", {
      ficha: FICHA_PRUEBA_R29,
      cuerpo: {
        pregunta: `Con ingresos de $170,000 y costos de $106,400 calcula utilidad neta y margen neto (${FICHA_PRUEBA_R29}).`,
        lenguaje: "python",
      },
    });
    expect(rTorneo.status).toBe(200);
    expect(rTorneo.json.ok).toBe(true);
    expect(rTorneo.json.version).toBe("3.34.0");
    expect(rTorneo.json.sinGpuLocal).toBe(true);
    expect(String(rTorneo.json.ganadorId).length).toBeGreaterThan(0);
    expect(["rust-nativo", "ts-respaldo"]).toContain(rTorneo.json.motorElo);
    expect(String(rTorneo.json.sha256)).toMatch(/^[a-f0-9]{64}$/);
    expect(rTorneo.texto).not.toContain(FICHA_PRUEBA_R29);

    const ranking = rTorneo.json.ranking as { id: string; elo: number; enFronteraPareto: boolean }[];
    expect(Array.isArray(ranking)).toBe(true);
    expect(ranking.length).toBeGreaterThanOrEqual(2);
    expect(ranking.some((r) => r.enFronteraPareto)).toBe(true);

    const artComp = rTorneo.json.artefactoComparativo as { vistaUrl?: string } | null;
    expect(artComp?.vistaUrl).toMatch(/^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9_-]+\/vista\?t=[a-f0-9]{48}$/);
    expect((await fetch(`http://127.0.0.1:${puerto}${artComp?.vistaUrl ?? ""}`)).status).toBe(200);

    // Benchmark frío 12/12 (100%)
    const rBench = await llamarJson(puerto, "POST", "/api/v3/inteligencia/autoevolucionar", {
      ficha: FICHA_PRUEBA_R29,
      cuerpo: {},
    });
    expect(rBench.status).toBe(200);
    expect(rBench.json.ok).toBe(true);
    expect(rBench.json.version).toBe("3.34.0");
    expect(rBench.json.tareasAprobadas).toBe(22);
    expect(rBench.json.tareasTotales).toBe(22);
    expect(rBench.json.tasaExitoPct).toBe(100);
    const tareas = rBench.json.tareas as { id: string; aprobada: boolean }[];
    expect(tareas.map((t) => t.id)).toContain("swe-autonomo-multiarchivo");
    expect(tareas.map((t) => t.id)).toContain("automejora-y-torneo-nube");
    expect(tareas.every((t) => t.aprobada)).toBe(true);
  });

  it("aplica RBAC (invitado 403, miembro 200 con redacción dual) y Ley Directa 403 en las 3 rutas R29", async () => {
    const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
      const inv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
        ficha: FICHA_PRUEBA_R29,
        cuerpo: { nombreSugerido: nombre, rol },
      });
      expect(inv.status).toBe(200);
      const canje = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
        cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
      });
      expect(canje.status).toBe(200);
      return String(canje.json.tokenSesionUsuario ?? "");
    };

    const fichaMiembro = await crearUsuario("Miembro R29", "miembro");
    const fichaInvitado = await crearUsuario("Invitado R29", "invitado");

    // Invitado -> 403 deny-by-default en las 3 rutas POST R29
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/swe-autonomo", {
          ficha: fichaInvitado,
          cuerpo: { tarea: "prueba invitado" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/automejorar", {
          ficha: fichaInvitado,
          cuerpo: {},
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/torneo", {
          ficha: fichaInvitado,
          cuerpo: { pregunta: "prueba invitado" },
        })
      ).status,
    ).toBe(403);

    // Miembro -> 200 sin fugas de ninguno de los 2 tokens (admin ni miembro)
    const rSweM = await llamarJson(puerto, "POST", "/api/v3/inteligencia/swe-autonomo", {
      ficha: fichaMiembro,
      cuerpo: {
        tarea: `Repara promedio_seguro en Python (${fichaMiembro} ${FICHA_PRUEBA_R29})`,
        lenguaje: "python",
      },
    });
    expect(rSweM.status).toBe(200);
    expect(rSweM.texto).not.toContain(fichaMiembro);
    expect(rSweM.texto).not.toContain(FICHA_PRUEBA_R29);

    const rAutoM = await llamarJson(puerto, "POST", "/api/v3/inteligencia/automejorar", {
      ficha: fichaMiembro,
      cuerpo: {},
    });
    expect(rAutoM.status).toBe(200);
    expect(rAutoM.texto).not.toContain(fichaMiembro);
    expect(rAutoM.texto).not.toContain(FICHA_PRUEBA_R29);

    const rTorM = await llamarJson(puerto, "POST", "/api/v3/inteligencia/torneo", {
      ficha: fichaMiembro,
      cuerpo: {
        pregunta: `Calcula utilidad de 100000 y 60000 (${fichaMiembro} ${FICHA_PRUEBA_R29})`,
        lenguaje: "python",
      },
    });
    expect(rTorM.status).toBe(200);
    expect(rTorM.texto).not.toContain(fichaMiembro);
    expect(rTorM.texto).not.toContain(FICHA_PRUEBA_R29);

    // Ley Directa -> 403 fail-closed en las 3 rutas POST R29
    const dirDirect = mkdtempSync(path.join(os.tmpdir(), "esme-r29-direct-"));
    try {
      const srvDirect = await levantarServidorApi(dirDirect, true);
      try {
        expect(
          (
            await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/swe-autonomo", {
              ficha: FICHA_PRUEBA_R29,
              cuerpo: { tarea: "repara codigo" },
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/automejorar", {
              ficha: FICHA_PRUEBA_R29,
              cuerpo: {},
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/torneo", {
              ficha: FICHA_PRUEBA_R29,
              cuerpo: { pregunta: "compara soluciones" },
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

  it("Red-Team R29: redacción dual en HTML per-nonce (/swe-autonomo y /torneo), grafo 250-ciclo sin stack-overflow, parches con secreto redactado y pesos negativos ignorados en torneo", async () => {
    const puente = await import("../src/organismo/puente-nucleo-rust.js");

    // 1. Redacción dual de admin + miembro en HTML per-nonce de /swe-autonomo y /torneo
    const inv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
      ficha: FICHA_PRUEBA_R29,
      cuerpo: { nombreSugerido: "Auditor Dual R29", rol: "miembro" },
    });
    expect(inv.status).toBe(200);
    const canje = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
      cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre: "Auditor Dual R29" },
    });
    expect(canje.status).toBe(200);
    const fichaMiembro = String(canje.json.tokenSesionUsuario ?? "");

    const rSwe = await llamarJson(puerto, "POST", "/api/v3/inteligencia/swe-autonomo", {
      ficha: fichaMiembro,
      cuerpo: {
        tarea: `Repara finanzas multiarchivo (${FICHA_PRUEBA_R29} y ${fichaMiembro})`,
        lenguaje: "python",
      },
    });
    expect(rSwe.status).toBe(200);
    const vistaSwe = String((rSwe.json.artefactoInteractivo as Record<string, unknown> | undefined)?.vistaUrl ?? "");
    expect(vistaSwe).toMatch(/^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9_-]+\/vista\?t=[a-f0-9]{48}$/);
    const htmlSwe = await (await fetch(`http://127.0.0.1:${puerto}${vistaSwe}`)).text();
    expect(htmlSwe).not.toContain(FICHA_PRUEBA_R29);
    expect(htmlSwe).not.toContain(fichaMiembro);

    const rTor = await llamarJson(puerto, "POST", "/api/v3/inteligencia/torneo", {
      ficha: fichaMiembro,
      cuerpo: {
        pregunta: `Calcula margen neto 120000 y 70000 (${FICHA_PRUEBA_R29} ${fichaMiembro})`,
        lenguaje: "python",
      },
    });
    expect(rTor.status).toBe(200);
    const vistaTor = String((rTor.json.artefactoComparativo as Record<string, unknown> | undefined)?.vistaUrl ?? "");
    expect(vistaTor).toMatch(/^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9_-]+\/vista\?t=[a-f0-9]{48}$/);
    const htmlTor = await (await fetch(`http://127.0.0.1:${puerto}${vistaTor}`)).text();
    expect(htmlTor).not.toContain(FICHA_PRUEBA_R29);
    expect(htmlTor).not.toContain(fichaMiembro);

    // 2. Grafo de código: ciclo profundo de 250 archivos (Tarjan iterativo sin stack-overflow) + imports adyacentes + UTF-8 multibyte
    const archivosCiclo = Array.from({ length: 250 }, (_, i) => {
      const sig = (i + 1) % 250;
      return {
        ruta: `src/módulo_${i}.ts`,
        contenido: `import { f${sig} } from "./módulo_${sig}.js";\nexport function f${i}() { return f${sig}(); }\n`,
      };
    });
    const resCiclo = await puente.analizarGrafoCodigoRust({ archivos: archivosCiclo });
    expect(resCiclo.motorActivo).toBe("rust-nativo");
    expect(resCiclo.archivos).toHaveLength(250);
    expect(resCiclo.ciclos.length).toBe(1);
    expect(resCiclo.ciclos[0]?.length).toBe(250);

    const resAdy = await puente.analizarGrafoCodigoRust({
      archivos: [
        { ruta: "a.js", contenido: 'require("./b.js")import("./c.js");' },
        { ruta: "b.js", contenido: "export const b = 1;" },
        { ruta: "c.js", contenido: "export const c = 2;" },
      ],
    });
    expect(resAdy.aristas).toHaveLength(2);

    // 3. Parche Rust: redacta secreto en diffUnificado y rechaza \n / .npmrc / .git. / mem.db
    const secretoSint = ["sk", "ant", "r29parche", "0011223344556677"].join("-");
    const resParcheSec = await puente.aplicarYVerificarParcheRust({
      archivos: [
        {
          ruta: "src/app.py",
          contenidoOriginal: "KEY = ''\n",
          contenidoNuevo: `KEY = '${secretoSint}'\n`,
        },
      ],
    });
    expect(resParcheSec.seguro).toBe(false);
    expect(JSON.stringify(resParcheSec)).not.toContain(secretoSint);

    for (const rutaMala of ["src/a.py\n", "src/.npmrc", "src/.git./config", "data/mem.db"]) {
      const rp = await puente.aplicarYVerificarParcheRust({
        archivos: [{ ruta: rutaMala, contenidoOriginal: "", contenidoNuevo: "x = 1\n" }],
      });
      expect(rp.seguro, `debió rechazar ruta ${JSON.stringify(rutaMala)}`).toBe(false);
    }

    // 4. Torneo Rust + TS fallback: ignora pesos negativos/cero/NaN y descalifica ID duplicado si alguna copia es insegura
    for (const forzarRespaldoTs of [false, true]) {
      const rt = await puente.evaluarTorneoVerificadoRust(
        {
          participantes: [
            { id: "debil", casa: "a", pruebasPasadas: 1, pruebasTotales: 10, calidad: 0.2, latenciaMs: 400, costeUsd: 0.02, seguro: true },
            { id: "fuerte", casa: "b", pruebasPasadas: 10, pruebasTotales: 10, calidad: 0.95, latenciaMs: 100, costeUsd: 0.001, seguro: true },
            { id: "duplicado", casa: "c", pruebasPasadas: 10, pruebasTotales: 10, calidad: 1.0, latenciaMs: 1, costeUsd: 0, seguro: true },
            { id: "duplicado", casa: "c", pruebasPasadas: 10, pruebasTotales: 10, calidad: 1.0, latenciaMs: 1, costeUsd: 0, seguro: false },
          ],
          comparaciones: [
            { ganadorId: "debil", perdedorId: "fuerte", peso: -50 },
            { ganadorId: "debil", perdedorId: "fuerte", peso: 0 },
            { ganadorId: "debil", perdedorId: "fuerte", peso: Number.NaN },
          ],
        },
        { forzarRespaldoTs },
      );
      expect(rt.ganadorId).toBe("fuerte");
      const dups = rt.ranking.filter((r) => r.id === "duplicado");
      expect(dups.length).toBeGreaterThanOrEqual(1);
      expect(dups.every((d) => d.descalificado)).toBe(true);
    }
  });
});
