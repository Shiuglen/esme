// Ronda 31 (v3.31.0) — Pruebas del Planificador DAG Paralelo CPM + Compresor AST en Rust (`esme-nucleo-rs v3.31.0`),
// Orquestador DAG Paralelo Real (`sinGpuLocal: true`, `Promise.all`, `AbortSignal`, redacción profunda)
// y Cirugía de Hotspot (`puente-nucleo-rust.ts` <= 70 % líneas, 0 ciclos AST en `organismo`).

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  ejecutarPlanDagParalelo,
  VERSION_ORQUESTADOR_DAG_V3,
  type EventoOrquestadorDagV3,
} from "../src/organismo/orquestador-dag-paralelo.js";
import {
  analizarGrafoCodigoRust,
  cerrarDaemonNucleoRust,
  comprimirContextoCodigoRust,
  limpiarCacheNucleoRust,
  planificarDagParaleloRust,
  verificarNucleoRust,
  VERSION_PUENTE_RUST_V3,
} from "../src/organismo/puente-nucleo-rust.js";

const DIR_PRUEBAS = path.dirname(fileURLToPath(import.meta.url));
const DIR_ORGANISMO = path.resolve(DIR_PRUEBAS, "../src/organismo");

describe("Ronda 31 (v3.31.0) — Orquestador DAG Paralelo Real, Compresor Contexto AST Rust y Cirugía Hotspot 0 Ciclos", () => {
  afterAll(() => {
    cerrarDaemonNucleoRust();
    limpiarCacheNucleoRust();
  });

  it("Prueba 1: DAG 3 oleadas / 5 nodos en Rust daemon + respaldo TS y ejecución paralela real sobre motores Esme", async () => {
    cerrarDaemonNucleoRust();
    limpiarCacheNucleoRust();
    expect(VERSION_PUENTE_RUST_V3).toBe("3.32.0");
    expect(VERSION_ORQUESTADOR_DAG_V3).toBe("3.31.0");

    const estado = await verificarNucleoRust({ forzarRefresco: true, usarDaemon: true });
    expect(estado.ok).toBe(true);
    if (estado.disponibleRust) {
      expect(estado.modoConexion).toBe("daemon-persistente");
      expect(estado.capacidades).toContain("planificar_dag_paralelo");
      expect(estado.capacidades).toContain("comprimir_contexto_codigo");
      expect(estado.capacidades.length).toBeGreaterThanOrEqual(11);
    }

    const planEntrada = {
      tareas: [
        { id: "n1", nombre: "Auditar", dependencias: [], archivosEscritura: ["src/a.ts"], duracionEstimadaMs: 120 },
        { id: "n2", nombre: "APCA", dependencias: [], archivosEscritura: ["src/b.ts"], duracionEstimadaMs: 80 },
        { id: "n3", nombre: "Buscar", dependencias: [], archivosEscritura: ["src/c.ts"], duracionEstimadaMs: 60 },
        { id: "n4", nombre: "Sandbox", dependencias: ["n1", "n2"], archivosEscritura: ["src/d.ts"], duracionEstimadaMs: 150 },
        { id: "n5", nombre: "Comprimir", dependencias: ["n3", "n4"], archivosEscritura: ["src/e.ts"], duracionEstimadaMs: 90 },
      ],
      permitirAutoSerializarConflictos: false,
    };

    const planRust = await planificarDagParaleloRust(planEntrada);
    const planTs = await planificarDagParaleloRust(planEntrada, { forzarRespaldoTs: true });

    for (const p of [planRust, planTs]) {
      expect(p.ok).toBe(true);
      expect(p.oleadas).toEqual([["n1", "n2", "n3"], ["n4"], ["n5"]]);
      expect(p.rutaCritica).toEqual(["n1", "n4", "n5"]);
      expect(p.duracionCriticaMs).toBe(360);
      expect(p.duracionSecuencialMs).toBe(500);
      expect(p.factorAceleracion).toBeGreaterThan(1.35);
      expect(p.conflictosEscritura).toEqual([]);
      expect(p.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
    if (estado.disponibleRust) {
      expect(planRust.motorActivo).toBe("rust-nativo");
      expect(planRust.modoConexion).toBe("daemon-persistente");
    }
    expect(planTs.motorActivo).toBe("ts-respaldo");

    // 1B. Ejecución end-to-end sobre 5 motores REALES de Esme en 3 oleadas paralelas
    const eventosReales: EventoOrquestadorDagV3[] = [];
    const resReal = await ejecutarPlanDagParalelo(
      {
        titulo: "Pipeline R31 Real 3 Oleadas",
        tareas: [
          {
            id: "n1",
            nombre: "Auditoría estática Rust",
            motor: "auditoria-rust",
            archivosEscritura: ["reporte/audit.json"],
            duracionEstimadaMs: 120,
            entrada: { codigo: "export function suma(a: number, b: number) { return a + b; }", lenguaje: "typescript" },
          },
          {
            id: "n2",
            nombre: "Contraste APCA AAA",
            motor: "apca-ui",
            archivosEscritura: ["reporte/apca.json"],
            duracionEstimadaMs: 80,
            entrada: {
              pares: [{ id: "marfil-obsidiana", frente: "#F6F1EA", fondo: "#120F0D", esGrande: false }],
            },
          },
          {
            id: "n3",
            nombre: "Búsqueda híbrida BM25F",
            motor: "busqueda-hibrida",
            archivosEscritura: ["reporte/busq.json"],
            duracionEstimadaMs: 60,
            entrada: {
              consulta: "planificador dag paralelo ruta critica",
              documentos: [
                { id: "d1", texto: "Planificador DAG paralelo CPM por oleadas en Rust" },
                { id: "d2", texto: "Estilos CSS tipografía editorial" },
              ],
            },
          },
          {
            id: "n4",
            nombre: "Verificación Sandbox JS",
            motor: "sandbox",
            dependencias: ["n1", "n2"],
            archivosEscritura: ["reporte/sandbox.json"],
            duracionEstimadaMs: 150,
            entrada: {
              lenguaje: "javascript",
              archivos: { "index.js": "globalThis.doble = function(n) { return n * 2; }; console.log(globalThis.doble(21));" },
              pruebas: [{ nombre: "doble-21", codigo: "globalThis.doble(21) === 42" }],
            },
          },
          {
            id: "n5",
            nombre: "Compresión de contexto AST",
            motor: "compresor-contexto",
            dependencias: ["n3", "n4"],
            archivosEscritura: ["reporte/contexto.txt"],
            duracionEstimadaMs: 90,
            entrada: {
              consulta: "doble suma verificada",
              presupuestoTokens: 256,
              archivos: [
                {
                  ruta: "src/math.ts",
                  contenido: [
                    "export function doble(n: number): number {",
                    "  const paso = n * 2;",
                    "  return paso;",
                    "}",
                  ].join("\n"),
                },
              ],
            },
          },
        ],
      },
      { onEvento: (ev) => eventosReales.push(ev) },
    );

    expect(resReal.ok).toBe(true);
    expect(resReal.sinGpuLocal).toBe(true);
    expect(resReal.oleadasEjecutadas).toBe(3);
    expect(resReal.nodosExitosos).toBe(5);
    expect(resReal.nodosFallidos).toBe(0);
    expect(resReal.abortado).toBe(false);
    expect(resReal.reciboSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(eventosReales.some((e) => e.tipo === "inicio_plan")).toBe(true);
    expect(eventosReales.filter((e) => e.tipo === "inicio_oleada")).toHaveLength(3);
    expect(eventosReales.filter((e) => e.tipo === "nodo_fin" && e.ok === true)).toHaveLength(5);
    expect(eventosReales.some((e) => e.tipo === "fin_plan" && e.ok === true)).toBe(true);

    // 1C. Prueba de concurrencia real por oleadas (`Promise.all`): 3 nodos simultáneos en oleada 0
    let enVuelo = 0;
    let maxEnVuelo = 0;
    const resConcurrencia = await ejecutarPlanDagParalelo(
      {
        titulo: "Concurrencia Real Oleada 0",
        tareas: [
          { id: "p1", motor: "auditoria-rust", archivosEscritura: ["f1.ts"], duracionEstimadaMs: 50 },
          { id: "p2", motor: "apca-ui", archivosEscritura: ["f2.ts"], duracionEstimadaMs: 50 },
          { id: "p3", motor: "busqueda-hibrida", archivosEscritura: ["f3.ts"], duracionEstimadaMs: 50 },
          { id: "p4", motor: "sandbox", dependencias: ["p1", "p2", "p3"], archivosEscritura: ["f4.ts"], duracionEstimadaMs: 30 },
        ],
      },
      {
        ejecutorPersonalizado: async (nodo, ctx) => {
          enVuelo += 1;
          if (enVuelo > maxEnVuelo) maxEnVuelo = enVuelo;
          await new Promise((r) => setTimeout(r, nodo.id === "p4" ? 25 : 55));
          enVuelo -= 1;
          if (nodo.id === "p4") {
            expect(Object.keys(ctx.resultadosPrevios).sort()).toEqual(["p1", "p2", "p3"]);
          }
          return { ok: true, resumen: `OK ${nodo.id}` };
        },
      },
    );

    expect(resConcurrencia.ok).toBe(true);
    expect(maxEnVuelo).toBe(3);
    expect(resConcurrencia.factorAceleracionReal).toBeGreaterThan(1.4);
  });

  it("Prueba 2: rechazo fail-closed de ciclos y colisiones de escritura (exacta y prefijo de directorio) + auto-serialización opcional sin downgrade silencioso", async () => {
    const estado = await verificarNucleoRust({ usarDaemon: true });

    // 2A. Ciclo A -> B -> C -> A rechazado fail-closed (0 nodos ejecutados, sin downgrade a TS)
    let nodosEjecutados = 0;
    const reqCiclo = {
      tareas: [
        { id: "A", motor: "auditoria-rust", dependencias: ["C"], archivosEscritura: ["a.ts"] },
        { id: "B", motor: "apca-ui", dependencias: ["A"], archivosEscritura: ["b.ts"] },
        { id: "C", motor: "sandbox", dependencias: ["B"], archivosEscritura: ["c.ts"] },
      ],
    };
    const resCiclo = await ejecutarPlanDagParalelo(reqCiclo, {
      ejecutorPersonalizado: async () => {
        nodosEjecutados += 1;
        return { ok: true, resumen: "jamás debe ejecutarse" };
      },
    });
    expect(resCiclo.ok).toBe(false);
    expect(resCiclo.oleadasEjecutadas).toBe(0);
    expect(nodosEjecutados).toBe(0);
    expect(resCiclo.plan.ok).toBe(false);
    expect(resCiclo.plan.nodosEnCiclo?.length).toBeGreaterThanOrEqual(3);
    if (estado.disponibleRust) {
      expect(resCiclo.motorPlanificador).toBe("rust-nativo");
    }

    // 2B. Colisión exacta (`src/compartido.ts`) -> bloqueada fail-closed por defecto
    const tareasColisionExacta = [
      { id: "t1", motor: "auditoria-rust", archivosEscritura: ["src/compartido.ts"], duracionEstimadaMs: 80 },
      { id: "t2", motor: "apca-ui", archivosEscritura: ["./src/compartido.ts"], duracionEstimadaMs: 80 },
    ];
    const resColExacta = await ejecutarPlanDagParalelo(
      { tareas: tareasColisionExacta, permitirAutoSerializarConflictos: false },
      {
        ejecutorPersonalizado: async () => {
          nodosEjecutados += 1;
          return { ok: true, resumen: "no ejecutar" };
        },
      },
    );
    expect(resColExacta.ok).toBe(false);
    expect(nodosEjecutados).toBe(0);
    expect(resColExacta.plan.conflictosEscritura.length).toBeGreaterThanOrEqual(1);
    if (estado.disponibleRust) {
      expect(resColExacta.motorPlanificador).toBe("rust-nativo");
    }

    // 2C. Colisión por prefijo de directorio (`src/organismo` vs `src/organismo/puente.ts`) -> bloqueada y luego auto-serializada
    const tareasColisionPrefijo = [
      { id: "dir", motor: "auditoria-rust", archivosEscritura: ["src/organismo"], duracionEstimadaMs: 60 },
      { id: "hijo", motor: "apca-ui", archivosEscritura: ["src/organismo/puente.ts"], duracionEstimadaMs: 60 },
    ];
    const resPrefijoBloq = await planificarDagParaleloRust({
      tareas: tareasColisionPrefijo,
      permitirAutoSerializarConflictos: false,
    });
    expect(resPrefijoBloq.ok).toBe(false);
    expect(resPrefijoBloq.conflictosEscritura).toHaveLength(1);
    expect(resPrefijoBloq.conflictosEscritura[0]?.rutaConflicto).toBe("src/organismo");
    if (estado.disponibleRust) {
      expect(resPrefijoBloq.motorActivo).toBe("rust-nativo");
    }

    const resPrefijoAuto = await planificarDagParaleloRust({
      tareas: tareasColisionPrefijo,
      permitirAutoSerializarConflictos: true,
    });
    expect(resPrefijoAuto.ok).toBe(true);
    expect(resPrefijoAuto.conflictosEscritura).toEqual([]);
    expect(resPrefijoAuto.conflictosResueltos.length).toBeGreaterThanOrEqual(1);
    expect(resPrefijoAuto.oleadas).toHaveLength(2);
    expect(resPrefijoAuto.duracionCriticaMs).toBe(120);

    // Paridad exacta en TS respaldo
    const resPrefijoAutoTs = await planificarDagParaleloRust(
      { tareas: tareasColisionPrefijo, permitirAutoSerializarConflictos: true },
      { forzarRespaldoTs: true },
    );
    expect(resPrefijoAutoTs.ok).toBe(true);
    expect(resPrefijoAutoTs.oleadas).toHaveLength(2);

    // 2D. Caracteres de control en id o dependencia inexistente -> fail-closed sin downgrade silencioso
    const resCtrl = await planificarDagParaleloRust({
      tareas: [{ id: "bad\r\nid", dependencias: [] }],
    });
    expect(resCtrl.ok).toBe(false);
    if (estado.disponibleRust) {
      expect(resCtrl.motorActivo).toBe("rust-nativo");
    }
  });

  it("Prueba 3 (Red-Team): AbortSignal detiene oleadas posteriores, bloqueo 0 GPU local y redacción profunda de tokensOcultos y rutas", async () => {
    // 3A. AbortSignal cancela durante oleada 0 -> oleada 1 nunca arranca
    const ctrl = new AbortController();
    let oleada1Ejecutada = false;
    const resAbort = await ejecutarPlanDagParalelo(
      {
        titulo: "Cancelación limpia AbortSignal",
        signal: ctrl.signal,
        tareas: [
          { id: "w0", motor: "auditoria-rust", archivosEscritura: ["x.ts"] },
          { id: "w1", motor: "sandbox", dependencias: ["w0"], archivosEscritura: ["y.ts"] },
        ],
      },
      {
        ejecutorPersonalizado: async (nodo) => {
          if (nodo.id === "w0") {
            setTimeout(() => ctrl.abort(), 15);
            await new Promise((r) => setTimeout(r, 150));
            return { ok: true, resumen: "tarde" };
          }
          oleada1Ejecutada = true;
          return { ok: true, resumen: "no debía correr" };
        },
      },
    );
    expect(resAbort.ok).toBe(false);
    expect(resAbort.abortado).toBe(true);
    expect(oleada1Ejecutada).toBe(false);

    // 3B. Política 0 GPU local bloquea fail-closed `ollama`, `127.0.0.1:11434`, `casaPreferida`, `baseUrl` y arreglos (`casasOrden`/`proveedores`/`endpoints`)
    const entradasProhibidasGpu: readonly { readonly casa?: string; readonly entrada?: Record<string, unknown> }[] = [
      { casa: "ollama" },
      { entrada: { endpoint: "http://127.0.0.1:11434/v1/chat/completions" } },
      { casa: "lmstudio" },
      { entrada: { casaPreferida: "ollama", casasOrden: ["http://127.0.0.1:11434"] } },
      { entrada: { baseUrl: "http://localhost:8080/v1" } },
      { entrada: { proveedores: ["anthropic", "lmstudio"] } },
      { entrada: { endpoints: ["http://127.0.0.1:1234/v1/chat/completions"] } },
    ];
    for (const cfg of entradasProhibidasGpu) {
      const rGpu = await ejecutarPlanDagParalelo({
        tareas: [{ id: "g1", motor: "torneo-nube", ...cfg }],
      });
      expect(rGpu.ok).toBe(false);
      expect(rGpu.sinGpuLocal).toBe(true);
      expect(rGpu.oleadasEjecutadas).toBe(0);
    }

    // 3C. Redacción profunda de `tokensOcultos`, llaves API y rutas de usuario local en resultados, eventos, `nodo.id` y ciclos
    const tokA = ["ficha", "dag", "admin", "r31", "771199"].join("-");
    const tokB = ["ficha", "dag", "miembro", "r31", "882200"].join("-");
    const claveFalsa = ["sk", "ant", "api03", "CanarioDagR31NoFiltrar9988"].join("-");
    const rutaPrivada = ["", "home", "persona", "proyecto", "secreto.ts"].join("/");
    const eventosRed: EventoOrquestadorDagV3[] = [];

    const rRed = await ejecutarPlanDagParalelo(
      {
        titulo: `Ejecución con ${tokA}`,
        tokensOcultos: [tokA, tokB],
        tareas: [{ id: `n-${tokB}`, motor: "auditoria-rust", archivosEscritura: ["safe.ts"] }],
      },
      {
        onEvento: (ev) => eventosRed.push(ev),
        ejecutorPersonalizado: async () => ({
          ok: true,
          resumen: `Hallado ${tokB} y ${claveFalsa} en ${rutaPrivada}`,
          salida: { detalle: `${tokA} | ${tokB} | ${claveFalsa} | ${rutaPrivada}` },
        }),
      },
    );

    expect(rRed.ok).toBe(true);
    const volcado = JSON.stringify({ rRed, eventosRed });
    expect(volcado).not.toContain(tokA);
    expect(volcado).not.toContain(tokB);
    expect(volcado).not.toContain(claveFalsa);
    expect(volcado).not.toContain(rutaPrivada);

    // 3D. Regresión #498: `tokensOcultos` dentro de IDs de ciclo (`plan.nodosEnCiclo`, `plan.error`, eventos)
    const eventosCicloRed: EventoOrquestadorDagV3[] = [];
    const rCicloRed = await ejecutarPlanDagParalelo(
      {
        tokensOcultos: [tokA, tokB],
        tareas: [
          { id: `c1-${tokA}`, motor: "auditoria-rust", dependencias: [`c2-${tokB}`] },
          { id: `c2-${tokB}`, motor: "apca-ui", dependencias: [`c1-${tokA}`] },
        ],
      },
      { onEvento: (ev) => eventosCicloRed.push(ev) },
    );
    expect(rCicloRed.ok).toBe(false);
    const volcadoCiclo = JSON.stringify({ rCicloRed, eventosCicloRed });
    expect(volcadoCiclo).not.toContain(tokA);
    expect(volcadoCiclo).not.toContain(tokB);
  });

  it("Prueba 4: compresor de contexto AST Rust ahorra >= 50 % tokens respetando presupuestoTokens estricto y falla cerrado ante entradas inválidas", async () => {
    const estado = await verificarNucleoRust({ usarDaemon: true });

    const nombresMuestra = [
      "puente-nucleo-rust.ts",
      "orquestador-dag-paralelo.ts",
      "motor-streaming-nube.ts",
      "adaptador-openai-local.ts",
      "escalera-modelos-verificada.ts",
      "agente-swe-autonomo.ts",
      "torneo-multimodelo-nube.ts",
      "motor-evolucion-mcts.ts",
      "playbook-ace-vivo.ts",
      "almacen-ace-persistente.ts",
    ];
    const archivosReales = nombresMuestra.map((nombre) => ({
      ruta: `src/organismo/${nombre}`,
      contenido: readFileSync(path.join(DIR_ORGANISMO, nombre), "utf8"),
    }));

    const presupuesto = 2_000;
    const compRust = await comprimirContextoCodigoRust({
      consulta: "planificarDagParaleloRust colisiones oleadas CPM ejecutarPlanDagParalelo",
      presupuestoTokens: presupuesto,
      archivos: archivosReales,
    });
    const compTs = await comprimirContextoCodigoRust(
      {
        consulta: "planificarDagParaleloRust colisiones oleadas CPM ejecutarPlanDagParalelo",
        presupuestoTokens: presupuesto,
        archivos: archivosReales,
      },
      { forzarRespaldoTs: true },
    );

    for (const c of [compRust, compTs]) {
      expect(c.ok).toBe(true);
      expect(c.tokensAntes).toBeGreaterThan(8_000);
      expect(c.tokensDespues).toBeLessThanOrEqual(presupuesto);
      expect(c.ahorroTokensPct).toBeGreaterThanOrEqual(50);
      expect(c.archivosIncluidos.length).toBeGreaterThanOrEqual(1);
      expect(c.simbolosTotalesPreservados).toBeGreaterThan(0);
      expect(c.contextoComprimido).toContain("lineas omitidas");
      expect(c.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
    if (estado.disponibleRust) {
      expect(compRust.motorActivo).toBe("rust-nativo");
      expect(compRust.modoConexion).toBe("daemon-persistente");
    }
    expect(compTs.motorActivo).toBe("ts-respaldo");

    // Validación fail-closed (presupuesto fuera de rango, control chars, traversal `..`, absolutas, Windows, `/home/`, `.env`) sin downgrade silencioso
    const rutaHomeCanario = ["", "home", "u", ".ssh", "id_rsa"].join("/");
    const casosInvalidos = [
      { consulta: "x", presupuestoTokens: 64, archivos: [{ ruta: "a.ts", contenido: "const a = 1;" }] },
      { consulta: "x", presupuestoTokens: 99_999, archivos: [{ ruta: "a.ts", contenido: "const a = 1;" }] },
      { consulta: "x", presupuestoTokens: 512, archivos: [] },
      { consulta: "x", presupuestoTokens: 512, archivos: [{ ruta: "a.ts\r\n", contenido: "const a = 1;" }] },
      { consulta: "x", presupuestoTokens: 512, archivos: [{ ruta: "../etc/passwd", contenido: "root:x:0:0" }] },
      { consulta: "x", presupuestoTokens: 512, archivos: [{ ruta: "/etc/passwd", contenido: "root:x:0:0" }] },
      { consulta: "x", presupuestoTokens: 512, archivos: [{ ruta: rutaHomeCanario, contenido: "clave" }] },
      { consulta: "x", presupuestoTokens: 512, archivos: [{ ruta: "C:\\Windows\\win.ini", contenido: "[fonts]" }] },
      { consulta: "x", presupuestoTokens: 512, archivos: [{ ruta: "src//a.ts", contenido: "const a = 1;" }] },
      { consulta: "x", presupuestoTokens: 512, archivos: [{ ruta: "src/.env", contenido: "A=1" }] },
    ];
    for (const caso of casosInvalidos) {
      const rInv = await comprimirContextoCodigoRust(caso);
      expect(rInv.ok).toBe(false);
      expect(rInv.error).toBeTruthy();
      if (estado.disponibleRust) {
        expect(rInv.motorActivo).toBe("rust-nativo");
      }
      const rInvTs = await comprimirContextoCodigoRust(caso, { forzarRespaldoTs: true });
      expect(rInvTs.ok).toBe(false);
      expect(rInvTs.motorActivo).toBe("ts-respaldo");
    }

    // Regresión #498: bypass vía DAG `motor: "compresor-contexto"` con `../etc/passwd` también falla cerrado
    const rDagTrav = await ejecutarPlanDagParalelo({
      tareas: [
        {
          id: "c-trav",
          motor: "compresor-contexto",
          entrada: {
            consulta: "passwd",
            presupuestoTokens: 256,
            archivos: [{ ruta: "../etc/passwd", contenido: "root:x:0:0" }],
          },
        },
      ],
    });
    expect(rDagTrav.ok).toBe(false);
    expect(rDagTrav.resultadosPorNodo[0]?.ok).toBe(false);
  });

  it("Prueba 5 (Regresión Arquitectónica): cirugía hotspot `puente-nucleo-rust.ts` (>= 30 % reducción) y 0 ciclos AST en todo `organismo`", async () => {
    const nombres = readdirSync(DIR_ORGANISMO)
      .filter((n) => n.endsWith(".ts"))
      .sort();
    expect(nombres).toContain("rust-respaldos-ts.ts");
    expect(nombres).toContain("puente-nucleo-rust.ts");
    expect(nombres).toContain("orquestador-dag-paralelo.ts");

    const lineasPuente = readFileSync(path.join(DIR_ORGANISMO, "puente-nucleo-rust.ts"), "utf8").split("\n").length;
    // Original R30: 3 420 líneas -> reducción >= 30 % exige <= 2 394 líneas
    expect(lineasPuente).toBeLessThanOrEqual(2_394);

    const archivos = nombres.map((nombre) => ({
      ruta: nombre,
      contenido: readFileSync(path.join(DIR_ORGANISMO, nombre), "utf8"),
    }));
    const grafo = await analizarGrafoCodigoRust({ archivos });
    expect(grafo.ok).toBe(true);
    expect(grafo.ciclos).toEqual([]);
    // `rust-respaldos-ts.ts` es hoja acíclica pura (0 aristas salientes dentro de `organismo`)
    expect(grafo.aristas.filter((a) => a.origen === "rust-respaldos-ts.ts")).toEqual([]);
  });
});
