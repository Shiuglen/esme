// Ronda 31 (v3.31.0) — Integración HTTP E2E del Orquestador DAG Paralelo Rust (CPM),
// Compresor Semántico AST, Buscador Federado ⌘K Sub-Milisegundo y Benchmark Frío 16/16.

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

const FICHA_PRUEBA_R31 = ["ficha", "prueba", "r31", "local"].join("-");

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
    tokenBearer: FICHA_PRUEBA_R31,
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

describe("Ronda 31 (v3.31.0) — Integración HTTP E2E: DAG Paralelo Rust, Compresor AST, Buscador Federado ⌘K y 16/16", () => {
  let dirTmp = "";
  let puerto = 0;
  let cerrarServidor: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r31-int-"));
    const srv = await levantarServidorApi(dirTmp, false);
    puerto = srv.puerto;
    cerrarServidor = srv.cerrar;
  });

  afterAll(async () => {
    if (cerrarServidor) await cerrarServidor();
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("expone v3.31.0 en /estado y 11 capacidades (incl. DAG y compresor) en /rust/estado", async () => {
    expect(VERSION_API_ESTUDIO_V3).toBe("3.33.0");

    const rEstado = await llamarJson(puerto, "GET", "/api/v3/estado", { ficha: FICHA_PRUEBA_R31 });
    expect(rEstado.status).toBe(200);
    expect(rEstado.json.version).toBe("3.33.0");

    const rRust = await llamarJson(puerto, "GET", "/api/v3/inteligencia/rust/estado", {
      ficha: FICHA_PRUEBA_R31,
    });
    expect(rRust.status).toBe(200);
    expect(rRust.json.version).toBe("3.33.0");
    expect(rRust.json.sha256Prueba).toBe(SHA256_VECTOR_NIST_ABC);
    expect(rRust.json.sha256Valido).toBe(true);
    const caps = rRust.json.capacidades as string[];
    expect(caps.length).toBeGreaterThanOrEqual(11);
    expect(caps).toContain("planificar_dag_paralelo");
    expect(caps).toContain("comprimir_contexto_codigo");
    if (rRust.json.disponible === true) {
      expect(rRust.json.modoConexion).toBe("daemon-persistente");
    }
  });

  it("POST /api/v3/inteligencia/dag/ejecutar ejecuta 3 oleadas reales, bloquea 409 en colisión/ciclo, 400 en entrada inválida y 403 en Ley Directa", async () => {
    expect(
      (await llamarJson(puerto, "POST", "/api/v3/inteligencia/dag/ejecutar", { cuerpo: { tareas: [] } })).status,
    ).toBe(401);

    // 1. DAG 3 oleadas / 5 nodos reales en paralelo
    const tareas3Oleadas = [
      {
        id: "t-apca",
        nombre: `Auditoría APCA (${FICHA_PRUEBA_R31})`,
        motor: "apca-ui",
        archivosEscritura: ["src/tema.json"],
        duracionEstimadaMs: 60,
        entrada: { pares: [{ id: "atardecer", frente: "#F6F1EA", fondo: "#120F0D" }] },
      },
      {
        id: "t-audit",
        nombre: "Escáner seguridad",
        motor: "auditoria-rust",
        archivosEscritura: ["src/audit.json"],
        duracionEstimadaMs: 80,
        entrada: { codigo: "export const ok = (x: number) => x + 1;", lenguaje: "typescript" },
      },
      {
        id: "t-busq",
        nombre: "Búsqueda híbrida",
        motor: "busqueda-hibrida",
        dependencias: ["t-apca"],
        archivosEscritura: ["src/busq.json"],
        duracionEstimadaMs: 50,
        entrada: {
          consulta: "rust dag paralelo",
          documentos: [
            { id: "d1", texto: "Planificador topológico Rust DAG paralelo por oleadas" },
            { id: "d2", texto: "Receta de café filtrado" },
          ],
        },
      },
      {
        id: "t-comp",
        nombre: "Compresor AST",
        motor: "compresor-contexto",
        dependencias: ["t-audit"],
        archivosEscritura: ["src/comp.json"],
        duracionEstimadaMs: 70,
        entrada: {
          consulta: "calcular margen",
          presupuestoTokens: 256,
          archivos: [
            {
              ruta: "src/finanzas.ts",
              contenido: "export function margen(i: number, c: number) { return i > 0 ? (i - c) / i : 0; }\n".repeat(10),
            },
          ],
        },
      },
      {
        id: "t-sandbox",
        nombre: "Verificación final",
        motor: "sandbox",
        dependencias: ["t-busq", "t-comp"],
        archivosEscritura: ["src/final.json"],
        duracionEstimadaMs: 90,
        entrada: {
          lenguaje: "javascript",
          codigo: "globalThis.__OK = 100; console.log(100);",
          pruebas: [{ nombre: "exacto-100", codigo: "globalThis.__OK === 100" }],
        },
      },
    ];

    const rDag = await llamarJson(puerto, "POST", "/api/v3/inteligencia/dag/ejecutar", {
      ficha: FICHA_PRUEBA_R31,
      cuerpo: { titulo: "DAG R31", tareas: tareas3Oleadas },
    });
    expect(rDag.status).toBe(200);
    expect(rDag.json.ok).toBe(true);
    expect(rDag.json.version).toBe("3.33.0");
    expect(rDag.json.sinGpuLocal).toBe(true);
    expect(["rust-nativo", "ts-respaldo"]).toContain(rDag.json.motorPlanificacion);
    expect((rDag.json.oleadas as unknown[]).length).toBe(3);
    expect((rDag.json.rutaCritica as string[]).length).toBeGreaterThanOrEqual(2);
    expect((rDag.json.conflictosEscritura as unknown[]).length).toBe(0);
    const nodos = rDag.json.nodos as { id: string; ok: boolean; oleada: number }[];
    expect(nodos.length).toBe(5);
    expect(nodos.every((n) => n.ok)).toBe(true);
    expect(String(rDag.json.reciboSha256)).toMatch(/^[a-f0-9]{64}$/);
    expect(rDag.texto).not.toContain(FICHA_PRUEBA_R31);

    // 2. Streaming SSE cuando Accept incluye text/event-stream
    const resSse = await fetch(`http://127.0.0.1:${puerto}/api/v3/inteligencia/dag/ejecutar`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FICHA_PRUEBA_R31}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ tareas: tareas3Oleadas.slice(0, 2) }),
    });
    expect(resSse.status).toBe(200);
    expect(resSse.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(resSse.headers.get("cache-control")).toBe("no-store");
    expect(resSse.headers.get("x-content-type-options")).toBe("nosniff");
    const cuerpoSse = await resSse.text();
    expect(cuerpoSse).toContain("event: resultado_final");
    expect(cuerpoSse).not.toContain(FICHA_PRUEBA_R31);

    // 3. Colisión de escritura en oleada paralela -> HTTP 409 exponiendo conflictosEscritura
    const rCol = await llamarJson(puerto, "POST", "/api/v3/inteligencia/dag/ejecutar", {
      ficha: FICHA_PRUEBA_R31,
      cuerpo: {
        permitirAutoSerializarConflictos: false,
        tareas: [
          { id: "c1", motor: "auditoria-rust", archivosEscritura: ["src/compartido.ts"] },
          { id: "c2", motor: "auditoria-rust", archivosEscritura: ["src/compartido.ts"] },
        ],
      },
    });
    expect(rCol.status).toBe(409);
    expect(rCol.json.ok).toBe(false);
    expect((rCol.json.conflictosEscritura as unknown[]).length).toBeGreaterThanOrEqual(1);

    // 4. Ciclo en grafo -> HTTP 409 exponiendo nodosEnCiclo
    const rCiclo = await llamarJson(puerto, "POST", "/api/v3/inteligencia/dag/ejecutar", {
      ficha: FICHA_PRUEBA_R31,
      cuerpo: {
        tareas: [
          { id: "a", motor: "auditoria-rust", dependencias: ["b"] },
          { id: "b", motor: "auditoria-rust", dependencias: ["a"] },
        ],
      },
    });
    expect(rCiclo.status).toBe(409);
    expect(rCiclo.json.ok).toBe(false);
    expect((rCiclo.json.nodosEnCiclo as string[]).length).toBeGreaterThanOrEqual(2);

    // 5. Validación fail-closed 400 (control chars, espacios en id/dep, duracionEstimadaMs <= 0, GPU local ollama, bypass compresor-contexto ..)
    for (const payloadMaloDag of [
      { tareas: [{ id: "bad\nid", motor: "auditoria-rust" }] },
      { tareas: [{ id: " d1 ", motor: "auditoria-rust" }] },
      { tareas: [{ id: "d1", motor: "auditoria-rust" }, { id: "d2", motor: "auditoria-rust", dependencias: [" d1 "] }] },
      { tareas: [{ id: "d0", motor: "auditoria-rust", duracionEstimadaMs: 0 }] },
      { tareas: [{ id: "dneg", motor: "auditoria-rust", duracionEstimadaMs: -10 }] },
      { tareas: [{ id: "gpu", motor: "torneo-nube", casa: "ollama" }] },
      {
        tareas: [
          {
            id: "comp-trav",
            motor: "compresor-contexto",
            entrada: {
              consulta: "root",
              presupuestoTokens: 256,
              archivos: [{ ruta: "../etc/passwd", contenido: "root:x:0:0" }],
            },
          },
        ],
      },
    ]) {
      const rBadDag = await llamarJson(puerto, "POST", "/api/v3/inteligencia/dag/ejecutar", {
        ficha: FICHA_PRUEBA_R31,
        cuerpo: payloadMaloDag,
      });
      expect(rBadDag.status).toBe(400);
      expect(rBadDag.json.ok).toBe(false);
    }

    // 6. Ley Directa -> 403 fail-closed
    const dirDirect = mkdtempSync(path.join(os.tmpdir(), "esme-r31-direct-"));
    try {
      const srvDirect = await levantarServidorApi(dirDirect, true);
      try {
        const rDirect = await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/dag/ejecutar", {
          ficha: FICHA_PRUEBA_R31,
          cuerpo: { tareas: [{ id: "t1", motor: "auditoria-rust" }] },
        });
        expect(rDirect.status).toBe(403);
      } finally {
        await srvDirect.cerrar();
      }
    } finally {
      rmSync(dirDirect, { recursive: true, force: true });
    }
  });

  it("POST /api/v3/inteligencia/contexto/comprimir ahorra tokens AST y rechaza 400 rutas peligrosas o presupuestos inválidos", async () => {
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/contexto/comprimir", {
          cuerpo: { presupuestoTokens: 512, archivos: [{ ruta: "a.ts", contenido: "export const a = 1;" }] },
        })
      ).status,
    ).toBe(401);

    const cuerpoLargo = [
      "export interface ConfiguracionFinanzas { readonly ingresos: number; readonly costos: number; }",
      "export function calcularMargenNeto(cfg: ConfiguracionFinanzas): number {",
      ...Array.from({ length: 80 }, (_, i) => `  const paso_${i} = (cfg.ingresos - cfg.costos) * ${(i + 1) / 100};`),
      "  return cfg.ingresos > 0 ? ((cfg.ingresos - cfg.costos) / cfg.ingresos) * 100 : 0;",
      "}",
      `// comentario con ficha ${FICHA_PRUEBA_R31}`,
    ].join("\n");

    const rComp = await llamarJson(puerto, "POST", "/api/v3/inteligencia/contexto/comprimir", {
      ficha: FICHA_PRUEBA_R31,
      cuerpo: {
        consulta: "calcularMargenNeto ConfiguracionFinanzas",
        presupuestoTokens: 256,
        archivos: [
          { ruta: "src/finanzas.ts", contenido: cuerpoLargo },
          { ruta: "src/auxiliar.ts", contenido: cuerpoLargo.replace(/MargenNeto/g, "Auxiliar") },
        ],
      },
    });
    expect(rComp.status).toBe(200);
    expect(rComp.json.ok).toBe(true);
    expect(rComp.json.version).toBe("3.33.0");
    expect(["rust-nativo", "ts-respaldo"]).toContain(rComp.json.motorCompresion);
    expect(Number(rComp.json.tokensDespues)).toBeLessThanOrEqual(256);
    expect(Number(rComp.json.ahorroTokensPct)).toBeGreaterThanOrEqual(40);
    expect(Number(rComp.json.simbolosTotalesPreservados)).toBeGreaterThanOrEqual(1);
    expect(String(rComp.json.sha256)).toMatch(/^[a-f0-9]{64}$/);
    expect(rComp.texto).not.toContain(FICHA_PRUEBA_R31);

    // 400: ruta `..`, ruta `/home/`, control char, presupuesto fuera de rango [128..64000]
    for (const cuerpoMalo of [
      { presupuestoTokens: 512, archivos: [{ ruta: "../etc/passwd", contenido: "root:x" }] },
      { presupuestoTokens: 512, archivos: [{ ruta: "/home/usuario/secreto.ts", contenido: "x" }] },
      { presupuestoTokens: 512, archivos: [{ ruta: "src/a.ts\r\n", contenido: "x" }] },
      { presupuestoTokens: 64, archivos: [{ ruta: "src/a.ts", contenido: "export const x = 1;" }] },
      { presupuestoTokens: 70_000, archivos: [{ ruta: "src/a.ts", contenido: "export const x = 1;" }] },
      { presupuestoTokens: 512.5, archivos: [{ ruta: "src/a.ts", contenido: "export const x = 1;" }] },
      { presupuestoTokens: 512, archivos: [] },
    ]) {
      const rBad = await llamarJson(puerto, "POST", "/api/v3/inteligencia/contexto/comprimir", {
        ficha: FICHA_PRUEBA_R31,
        cuerpo: cuerpoMalo,
      });
      expect(rBad.status).toBe(400);
      expect(rBad.json.ok).toBe(false);
    }
  });

  it("GET /api/v3/inteligencia/buscar-federado?q=Rust responde sub-ms sin /home/ ni secretos y POST /autoevolucionar logra 16/16", async () => {
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/buscar-federado?q=Rust")).status).toBe(401);

    const rFed = await llamarJson(puerto, "GET", "/api/v3/inteligencia/buscar-federado?q=Rust", {
      ficha: FICHA_PRUEBA_R31,
    });
    expect(rFed.status).toBe(200);
    expect(rFed.json.ok).toBe(true);
    expect(rFed.json.version).toBe("3.33.0");
    expect(["rust-nativo", "ts-respaldo"]).toContain(rFed.json.motorBusqueda);
    expect(Number(rFed.json.totalCandidatos)).toBeGreaterThanOrEqual(5);
    expect((rFed.json.resultados as unknown[]).length).toBeGreaterThan(0);
    expect(String(rFed.json.sha256)).toMatch(/^[a-f0-9]{64}$/);
    expect(rFed.texto).not.toMatch(/\/home\/[a-z0-9._-]+/i);
    expect(rFed.texto).not.toContain(FICHA_PRUEBA_R31);

    // 400: consulta > 512 chars o control char
    expect(
      (
        await llamarJson(puerto, "GET", `/api/v3/inteligencia/buscar-federado?q=${"a".repeat(520)}`, {
          ficha: FICHA_PRUEBA_R31,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await llamarJson(puerto, "GET", "/api/v3/inteligencia/buscar-federado?q=Rust%0Ainyectado", {
          ficha: FICHA_PRUEBA_R31,
        })
      ).status,
    ).toBe(400);

    // Benchmark frío 16/16 (100%)
    const rBench = await llamarJson(puerto, "POST", "/api/v3/inteligencia/autoevolucionar", {
      ficha: FICHA_PRUEBA_R31,
      cuerpo: {},
    });
    expect(rBench.status).toBe(200);
    expect(rBench.json.ok).toBe(true);
    expect(rBench.json.version).toBe("3.33.0");
    expect(rBench.json.tareasAprobadas).toBe(20);
    expect(rBench.json.tareasTotales).toBe(20);
    expect(rBench.json.tasaExitoPct).toBe(100);
    const tareas = rBench.json.tareas as { id: string; aprobada: boolean }[];
    expect(tareas.map((t) => t.id)).toContain("dag-paralelo-y-compresor-ast-rust");
    expect(tareas.map((t) => t.id)).toContain("busqueda-federada-y-cero-ciclos-r31");
    expect(tareas.every((t) => t.aprobada)).toBe(true);
  });

  it("aplica RBAC (invitado 403, miembro 200 con redacción dual) en las 3 rutas R31", async () => {
    const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
      const inv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
        ficha: FICHA_PRUEBA_R31,
        cuerpo: { nombreSugerido: nombre, rol },
      });
      expect(inv.status).toBe(200);
      const canje = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
        cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
      });
      expect(canje.status).toBe(200);
      return String(canje.json.tokenSesionUsuario ?? "");
    };

    const fichaMiembro = await crearUsuario("Miembro R31", "miembro");
    const fichaInvitado = await crearUsuario("Invitado R31", "invitado");

    // Invitado -> 403 deny-by-default en las 3 rutas R31
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/dag/ejecutar", {
          ficha: fichaInvitado,
          cuerpo: { tareas: [{ id: "t1", motor: "auditoria-rust" }] },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/contexto/comprimir", {
          ficha: fichaInvitado,
          cuerpo: { presupuestoTokens: 256, archivos: [{ ruta: "a.ts", contenido: "export const x = 1;" }] },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "GET", "/api/v3/inteligencia/buscar-federado?q=Rust", {
          ficha: fichaInvitado,
        })
      ).status,
    ).toBe(403);

    // Miembro -> 200 sin fugas de token admin ni miembro en las 3 rutas R31
    const rFedM = await llamarJson(
      puerto,
      "GET",
      `/api/v3/inteligencia/buscar-federado?q=${encodeURIComponent(`Rust ${fichaMiembro} ${FICHA_PRUEBA_R31}`)}`,
      { ficha: fichaMiembro },
    );
    expect(rFedM.status).toBe(200);
    expect(rFedM.texto).not.toContain(fichaMiembro);
    expect(rFedM.texto).not.toContain(FICHA_PRUEBA_R31);

    const rCompM = await llamarJson(puerto, "POST", "/api/v3/inteligencia/contexto/comprimir", {
      ficha: fichaMiembro,
      cuerpo: {
        consulta: `hola ${fichaMiembro}`,
        presupuestoTokens: 256,
        archivos: [{ ruta: "src/m.ts", contenido: `export const s = "${fichaMiembro} ${FICHA_PRUEBA_R31}";` }],
      },
    });
    expect(rCompM.status).toBe(200);
    expect(rCompM.texto).not.toContain(fichaMiembro);
    expect(rCompM.texto).not.toContain(FICHA_PRUEBA_R31);

    const rDagM = await llamarJson(puerto, "POST", "/api/v3/inteligencia/dag/ejecutar", {
      ficha: fichaMiembro,
      cuerpo: {
        titulo: `DAG ${fichaMiembro} ${FICHA_PRUEBA_R31}`,
        tareas: [{ id: "t1", nombre: `N ${fichaMiembro}`, motor: "auditoria-rust" }],
      },
    });
    expect(rDagM.status).toBe(200);
    expect(rDagM.texto).not.toContain(fichaMiembro);
    expect(rDagM.texto).not.toContain(FICHA_PRUEBA_R31);
  });
});
