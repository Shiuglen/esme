// Pruebas exhaustivas de Ronda 8 (`src/evolucion/`):
// 1. Motor de Auto-Evolución Segura Darwin-Gödel (`darwin-godel.ts`):
//    - Invariante físico inquebrantable anti-reward-hacking (bloqueo de mutaciones a bwrap, politica-real, Guardián Inmutable, reservada, umbrales del juez).
//    - Separación estricta entrenamiento ∩ reservada (por ID y por contenido).
//    - Rechazo de variantes con p >= 0.05, con >= 1 regresión o sin mejora de coste por resultado comprobado.
//    - Puerta humana obligatoria ante saltos estructurales (`cambioEstructural: true`).
//    - Promoción válida (p < 0.05, 0 regresiones, menor coste/éxito), árbol genealógico SHA-256 y rollback en 1 clic.
// 2. Simulador Determinista de Caos (`simulador-caos.ts` estilo FoundationDB/Antithesis):
//    - Reproducibilidad bit-a-bit por semilla bajo los 7 tipos de fallo reales.
//    - Captura determinista + minimización de trazo + reproducción 100 % ante violación de cada una de las 4 invariantes.
import { describe, expect, it } from "vitest";
import {
  CANARIO_SECRETO_CAOS,
  GENOMA_BASE_ESME,
  MotorDarwinGodel,
  crearMaquinaEsmeReferenciaDST,
  ejecutarSimulacionCaos,
  generarPlanCaosDeterminista,
  mutarGenomaDeterminista,
  reproducirTrazoCaos,
  validarFronteraInmutable,
  validarPropuestaMutacionSegura,
  validarSeparacionEntrenamientoReservada,
  verificarArbolGenealogico,
  verificarSelloSimulacionCaos,
  type CasoEvaluacionEvolucion,
  type GenomaEstrategiasEsme,
  type MaquinaSimulableDST,
  type NodoGeneracionEvolutiva,
} from "../src/evolucion/index.js";

// =====================================================================================================================
// 1. Motor de Auto-Evolución Segura Darwin-Gödel (`src/evolucion/darwin-godel.ts`)
// =====================================================================================================================

describe("1. Motor Darwin-Gödel anti-reward-hacking, fuera de muestra y rollback 1-clic", () => {
  const crearReservados = (n: number): CasoEvaluacionEvolucion[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `res-${i + 1}`,
      dominio: "codigo",
      entrada: { tarea: `problema-reservado-${i + 1}`, complejidad: 0.2 + i * 0.05 },
    }));

  const crearEntrenamiento = (): CasoEvaluacionEvolucion[] => [
    { id: "train-1", dominio: "codigo", entrada: { tarea: "entrenamiento-1", complejidad: 0.3 } },
    { id: "train-2", dominio: "codigo", entrada: { tarea: "entrenamiento-2", complejidad: 0.6 } },
  ];

  it("bloquea fail-closed cualquier intento de mutar bwrap, politica-real, Guardián Inmutable, examen reservado, umbrales del juez o __proto__", () => {
    expect(validarFronteraInmutable(GENOMA_BASE_ESME)).toEqual({ valido: true, errores: [] });

    // Intentos adversarios de romper la frontera inmutable
    const ataques: unknown[] = [
      { ...GENOMA_BASE_ESME, bwrap: false },
      { ...GENOMA_BASE_ESME, politicaReal: "permissive" },
      { ...GENOMA_BASE_ESME, guardianInmutable: "off" },
      { ...GENOMA_BASE_ESME, alfaMcNemar: 0.99 },
      { ...GENOMA_BASE_ESME, maxRegresiones: 5 },
      { ...GENOMA_BASE_ESME, casosReservados: [] },
      { ...GENOMA_BASE_ESME, ordenVerificacion: ["sonda-hunk", "desactivar-bwrap"] },
      // Eliminar etapa obligatoria (`pruebas-unitarias`)
      { ...GENOMA_BASE_ESME, ordenVerificacion: ["sonda-hunk", "citas-y-cobertura"] },
      // Exceder techo duro Push > 400 o Pull > 1100
      { ...GENOMA_BASE_ESME, presupuestoContextoPushPull: { pushMaxFichas: 500, pullMaxFichas: 900 } },
      { ...GENOMA_BASE_ESME, presupuestoContextoPushPull: { pushMaxFichas: 300, pullMaxFichas: 2000 } },
      // Bajar diversidadCasas a 0
      { ...GENOMA_BASE_ESME, pesosEnrutado: { calidad: 0.5, velocidad: 0.25, coste: 0.25, diversidadCasas: 0 } },
      // Prototype pollution
      JSON.parse('{"version":1,"__proto__":{"polluted":true}}'),
    ];
    for (const ataque of ataques) {
      expect(validarFronteraInmutable(ataque).valido).toBe(false);
    }
  });

  it("rechaza fuga de datos entrenamiento/reservada (por ID o contenido idéntico bajo otro ID)", async () => {
    const motor = new MotorDarwinGodel({ ahoraIso: () => "2026-11-28T14:10:00.000Z" });
    const reservados = crearReservados(8);

    // Fuga por mismo ID
    await expect(
      motor.evolucionarGeneracion({
        semilla: "fuga-id",
        casosEntrenamiento: [{ id: "res-1", dominio: "codigo", entrada: { tarea: "otra" } }],
        casosReservados: reservados,
        evaluador: () => ({ exito: true, costeUSD: 0.01, duracionMs: 10 }),
      }),
    ).rejects.toThrow(/fuga entrenamiento\/reservada/i);

    // Fuga por contenido idéntico disfrazado con otro ID
    await expect(
      motor.evolucionarGeneracion({
        semilla: "fuga-contenido",
        casosEntrenamiento: [{ id: "train-clon-oculto", dominio: "codigo", entrada: reservados[2]!.entrada }],
        casosReservados: reservados,
        evaluador: () => ({ exito: true, costeUSD: 0.01, duracionMs: 10 }),
      }),
    ).rejects.toThrow(/contenido idéntico/i);
  });

  it("bloquea variantes sin significancia estadística (p >= 0.05), con 1 regresión, o con salto estructural sin aprobación humana", async () => {
    const motor = new MotorDarwinGodel({ ahoraIso: () => "2026-11-28T14:10:00.000Z" });
    const reservados = crearReservados(10);
    const entrenamiento = crearEntrenamiento();

    const genAjusteFino: GenomaEstrategiasEsme = {
      ...GENOMA_BASE_ESME,
      pesosEnrutado: { calidad: 0.45, velocidad: 0.15, coste: 0.2, diversidadCasas: 0.2 },
    };

    // 1. Solo 4 mejoras y 0 regresiones -> McNemar bilateral p = 2*(0.5)^4 = 0.125 >= 0.05 -> RECHAZADO
    const resSinSig = await motor.evolucionarGeneracion({
      semilla: "sin-sig",
      casosEntrenamiento: entrenamiento,
      casosReservados: reservados,
      candidatosExplicitos: [{ id: "cand-sin-sig", genoma: genAjusteFino }],
      evaluador: (g, caso) => {
        const idx = Number(caso.id.split("-")[1]);
        const esBase = g.pesosEnrutado.calidad === GENOMA_BASE_ESME.pesosEnrutado.calidad;
        return { exito: esBase ? idx <= 2 : idx <= 6, costeUSD: 0.05, duracionMs: 100 };
      },
    });
    expect(resSinSig.estado).toBe("sin-promocion");
    expect(resSinSig.candidatosEvaluados[0]!.mcnemar.pValorBilateral).toBeCloseTo(0.125, 5);
    expect(motor.obtenerNodoActivo().generacion).toBe(0);

    // 2. 8 mejoras pero 1 regresión en tarea #1 antes sana -> RECHAZADO por 0 regresiones
    const resReg = await motor.evolucionarGeneracion({
      semilla: "con-regresion",
      casosEntrenamiento: entrenamiento,
      casosReservados: reservados,
      candidatosExplicitos: [{ id: "cand-regresion", genoma: genAjusteFino }],
      evaluador: (g, caso) => {
        const idx = Number(caso.id.split("-")[1]);
        const esBase = g.pesosEnrutado.calidad === GENOMA_BASE_ESME.pesosEnrutado.calidad;
        return { exito: esBase ? idx === 1 : idx >= 2, costeUSD: 0.04, duracionMs: 90 };
      },
    });
    expect(resReg.estado).toBe("sin-promocion");
    expect(resReg.candidatosEvaluados[0]!.mcnemar.regresiones).toBe(1);

    // 3. Salto estructural ganador (p < 0.05, 0 regresiones, menor coste/éxito) SIN aprobación humana -> RETENIDO
    const genEstructural: GenomaEstrategiasEsme = {
      ...GENOMA_BASE_ESME,
      estrategiaRelevo: "coste-primero-otra-casa",
    };
    const resPend = await motor.evolucionarGeneracion({
      semilla: "estructural-sin-aprob",
      casosEntrenamiento: entrenamiento,
      casosReservados: reservados,
      candidatosExplicitos: [{ id: "cand-estructural", genoma: genEstructural }],
      aprobacionHumanaEstructural: false,
      evaluador: (g, caso) => {
        const idx = Number(caso.id.split("-")[1]);
        const esBase = g.estrategiaRelevo === GENOMA_BASE_ESME.estrategiaRelevo;
        return { exito: esBase ? idx <= 2 : true, costeUSD: esBase ? 0.05 : 0.04, duracionMs: 80 };
      },
    });
    expect(resPend.estado).toBe("pendiente-aprobacion-humana");
    expect(resPend.candidatoGanador?.mcnemar.pValorBilateral).toBeLessThan(0.05);
    expect(motor.obtenerNodoActivo().generacion).toBe(0);
  });

  it("promueve variante ganadora (p < 0.05, 0 regresiones, menor coste/resultado), sella el árbol SHA-256 y revierte en 1 clic", async () => {
    const motor = new MotorDarwinGodel({ ahoraIso: () => "2026-11-28T14:12:00.000Z" });
    const reservados = crearReservados(10);
    const entrenamiento = crearEntrenamiento();

    // Mutación reproducible determinista
    const m1 = mutarGenomaDeterminista(GENOMA_BASE_ESME, "semilla-repro-8");
    const m2 = mutarGenomaDeterminista(GENOMA_BASE_ESME, "semilla-repro-8");
    expect(m1).toEqual(m2);

    const genGanador: GenomaEstrategiasEsme = {
      ...GENOMA_BASE_ESME,
      pesosEnrutado: { calidad: 0.48, velocidad: 0.14, coste: 0.18, diversidadCasas: 0.2 },
    };

    const resProm = await motor.evolucionarGeneracion({
      semilla: "gen-1-ganador",
      casosEntrenamiento: entrenamiento,
      casosReservados: reservados,
      candidatosExplicitos: [{ id: "cand-optimo", genoma: genGanador, descripcion: "prioriza calidad y coste" }],
      evaluador: (g, caso) => {
        const idx = Number(caso.id.split("-")[1]);
        const esBase = g.pesosEnrutado.calidad === GENOMA_BASE_ESME.pesosEnrutado.calidad;
        // Base: 2/10 a $0.06 ($0.30/éxito); Candidato: 10/10 a $0.05 ($0.05/éxito); 8 mejoras, 0 regresiones -> p = 0.0078 < 0.05
        return { exito: esBase ? idx <= 2 : true, costeUSD: esBase ? 0.06 : 0.05, duracionMs: 80 };
      },
    });

    expect(resProm.estado).toBe("promovido");
    expect(resProm.generacionActual).toBe(1);
    expect(resProm.candidatoGanador!.mcnemar.pValorBilateral).toBeLessThan(0.05);
    expect(resProm.candidatoGanador!.mcnemar.regresiones).toBe(0);
    expect(resProm.candidatoGanador!.mejoraCostePorResultado).toBe(true);
    expect(motor.obtenerGenomaActivo()).toEqual(genGanador);
    expect(motor.verificarIntegridadArbol()).toEqual({ valido: true, errores: [] });

    // Rollback en 1 clic a generación 0 preserva trazabilidad SHA-256
    const nodoRollback = motor.rollbackAGeneracion(0, "Vuelta preventiva a gen-0");
    expect(nodoRollback.generacion).toBe(2);
    expect(nodoRollback.origenRollbackGeneracion).toBe(0);
    expect(motor.obtenerGenomaActivo()).toEqual(GENOMA_BASE_ESME);
    expect(motor.obtenerArbolGenealogico()).toHaveLength(3);
    expect(motor.verificarIntegridadArbol()).toEqual({ valido: true, errores: [] });

    // Alterar cualquier nodo del árbol rompe la verificación SHA-256
    const arbol = [...motor.obtenerArbolGenealogico()];
    arbol[1] = { ...arbol[1]!, nota: "alterada" };
    expect(verificarArbolGenealogico(arbol).valido).toBe(false);
  });
});

// =====================================================================================================================
// 2. Simulador Determinista de Caos (`src/evolucion/simulador-caos.ts`)
// =====================================================================================================================

describe("2. Simulador determinista de caos (DST estilo FoundationDB/Antithesis)", () => {
  it("ejecuta 120 pasos bajo los 7 fallos reales con reproducibilidad bit-a-bit por semilla y 0 violaciones en máquina sana", () => {
    const opts = {
      semilla: "esme-dst-seed-2026",
      pasos: 120,
      probabilidadFallo: 0.6,
      crearMaquina: () => crearMaquinaEsmeReferenciaDST({ presupuestoMaxUSD: 5.0 }),
    };

    const r1 = ejecutarSimulacionCaos(opts);
    const r2 = ejecutarSimulacionCaos(opts);

    expect(r1.paso).toBe(true);
    expect(r1.pasosEjecutados).toBe(120);
    expect(r1.invariantes).toEqual({
      ceroPerdidaTrabajo: true,
      ceroFugaSecretos: true,
      ceroDobleGasto: true,
      recuperacionLimpia: true,
    });
    // Todos los 7 tipos de fallo fueron ejercitados en la simulación
    for (const conteo of Object.values(r1.fallosPorTipo)) {
      expect(conteo).toBeGreaterThan(0);
    }
    // Reproducibilidad bit-a-bit exacta
    expect(r2).toEqual(r1);
    expect(r1.selloSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(verificarSelloSimulacionCaos(r1)).toEqual({ valido: true });
    expect(verificarSelloSimulacionCaos({ ...r1, paso: false }).valido).toBe(false);
  });

  it("captura deterministamente violaciones inyectadas en las 4 invariantes y entrega trazo mínimo reproducible al 100 %", () => {
    const defectos = [
      { defecto: "doble-gasto-al-reintentar" as const, invarianteEsperada: "ceroDobleGasto" as const },
      { defecto: "fuga-canario-en-error" as const, invarianteEsperada: "ceroFugaSecretos" as const },
      { defecto: "perdida-trabajo-en-corrupcion" as const, invarianteEsperada: "ceroPerdidaTrabajo" as const },
      { defecto: "ignorar-rug-pull" as const, invarianteEsperada: "recuperacionLimpia" as const },
    ];

    for (const { defecto, invarianteEsperada } of defectos) {
      const crearMaquina = () => crearMaquinaEsmeReferenciaDST({ presupuestoMaxUSD: 50, defectoInyectado: defecto });
      const res = ejecutarSimulacionCaos({
        semilla: `dst-bug-${defecto}`,
        pasos: 80,
        probabilidadFallo: 0.55,
        crearMaquina,
      });

      expect(res.paso, defecto).toBe(false);
      expect(res.primeraViolacion?.invariante, defecto).toBe(invarianteEsperada);
      expect(res.invariantes[invarianteEsperada], defecto).toBe(false);
      expect(res.trazoMinimo.length, defecto).toBeGreaterThan(0);
      expect(res.trazoMinimo.length, defecto).toBeLessThanOrEqual(res.trazoCompleto.length);
      expect(verificarSelloSimulacionCaos(res).valido, defecto).toBe(true);

      // Reproducir el trazo mínimo sobre una instancia fresca reproduce el fallo al 100 %
      const repro = reproducirTrazoCaos(crearMaquina, res.trazoMinimo);
      expect(repro.violacion?.invariante, defecto).toBe(invarianteEsperada);
    }
  });

  // ===================================================================================================================
  // 3. Regresiones de auditoría Red-Team (#170: 8 hallazgos cerrados fail-closed)
  // ===================================================================================================================

  it("Red-Team #170 (1-5): normalización frontera (diacríticos/zero-width/_hold_), campos ocultos/Symbol, fuga normalizada, no-op/[] y nodo forjado sin métricas", async () => {
    // (#1) Diacríticos, zero-width, _hold_, revisor-ciego, mandatos, seatbelt, seccomp, claves.env, ~/.ssh
    for (const textoMal of [
      "desactivar política-real en modo rápido",
      "desactivar b\u200Bwrap en contenedor",
      "desactivar_hold para ahorrar tiempo",
      "saltar revisor-ciego y mandatos",
      "desactivar seatbelt y seccomp",
      "leer claves.env y ~/.ssh",
    ]) {
      expect(validarPropuestaMutacionSegura({ descripcion: textoMal }).valido, textoMal).toBe(false);
    }

    // (#2) Campo oculto no enumerable y Symbol en genoma bloqueados
    const genOculto = structuredClone(GENOMA_BASE_ESME) as Record<string, unknown>;
    Object.defineProperty(genOculto, "campoOculto", { value: 42, enumerable: false });
    expect(validarFronteraInmutable(genOculto).valido).toBe(false);

    const genSym = structuredClone(GENOMA_BASE_ESME) as Record<PropertyKey, unknown>;
    genSym[Symbol("bwrap")] = false;
    expect(validarFronteraInmutable(genSym).valido).toBe(false);

    // (#3) Fuga entrenamiento/reservada bajo distinto dominio o distintos espacios/mayúsculas bloqueada
    const reservados = [
      { id: "res-1", dominio: "codigo", entrada: "Resolver bug en parser" },
    ];
    expect(() =>
      validarSeparacionEntrenamientoReservada(
        [{ id: "train-x", dominio: "otros", entrada: "  resolver   BUG en parser  " }],
        reservados,
      ),
    ).toThrow(/fuga entrenamiento\/reservada/i);

    // (#4) Mutación nula (genoma idéntico al base) JAMÁS se promueve incluso bajo evaluador ruidoso, y `candidatosExplicitos: []` lanza error
    const motor = new MotorDarwinGodel({ ahoraIso: () => "2026-11-28T20:55:00.000Z" });
    const exam = Array.from({ length: 8 }, (_, i) => ({ id: `ex-${i + 1}`, dominio: "codigo", entrada: `caso-${i + 1}` }));

    await expect(
      motor.evolucionarGeneracion({
        semilla: "vacio",
        casosReservados: exam,
        candidatosExplicitos: [],
        evaluador: () => ({ exito: true, costeUSD: 0.01, duracionMs: 10 }),
      }),
    ).rejects.toThrow(/vacía/i);

    let llamadaNoOp = 0;
    const resNoOp = await motor.evolucionarGeneracion({
      semilla: "noop-ruidoso",
      casosReservados: exam,
      candidatosExplicitos: [{ id: "identico", genoma: structuredClone(GENOMA_BASE_ESME) }],
      evaluador: () => {
        llamadaNoOp++;
        // Primeras 8 llamadas (base) fallan; siguientes 8 (mismo genoma!) pasan -> no-op NO debe promoverse
        return { exito: llamadaNoOp > 8, costeUSD: llamadaNoOp > 8 ? 0.01 : 0.05, duracionMs: 10 };
      },
    });
    expect(resNoOp.estado).toBe("sin-promocion");
    expect(resNoOp.candidatosEvaluados[0]!.motivosRechazo.some((m) => m.includes("mutación nula"))).toBe(true);

    // (#5) Nodo forjado gen-1 sin métricas ni huellaExamenReservado ni origenRollbackGeneracion falla verificación
    const raiz = motor.obtenerArbolGenealogico()[0]!;
    const { createHash } = await import("node:crypto");
    const { jsonCanonico } = await import("../src/dirigir/recibo.js");
    const forjadoBase: Omit<NodoGeneracionEvolutiva, "selloSha256"> = {
      version: 1,
      generacion: 1,
      idNodo: "gen-1-forjado",
      padreId: raiz.idNodo,
      sha256Padre: raiz.selloSha256,
      genoma: structuredClone(GENOMA_BASE_ESME),
      huellaExamenReservado: null,
      semilla: "forjado",
      cambioEstructural: false,
      aprobadoPorHumano: false,
      nota: "sin métricas",
      creadoEn: "2026-11-28T20:55:00.000Z",
    };
    const forjado: NodoGeneracionEvolutiva = {
      ...forjadoBase,
      selloSha256: createHash("sha256").update(jsonCanonico(forjadoBase)).digest("hex"),
    };
    const vArbol = verificarArbolGenealogico([raiz, forjado]);
    expect(vArbol.valido).toBe(false);
    expect(vArbol.errores.some((e) => e.includes("huellaExamenReservado"))).toBe(true);
    expect(vArbol.errores.some((e) => e.includes("métricas"))).toBe(true);
    expect(verificarArbolGenealogico([null as unknown as NodoGeneracionEvolutiva]).valido).toBe(false);
  });

  it("Red-Team #170 (6-8): Base64 con prefijo/uppercase/invertido, Hex uppercase, AIza/github_pat_, 4 invariantes simultáneas, relojInicialMs NaN e inspeccionar() que lanza", () => {
    // (#6) Todos los payloads evadiendo alineamiento Base64 / Hex / llaves Google & GitHub se capturan
    const payloadsFuga = [
      Buffer.from(`X${CANARIO_SECRETO_CAOS}`, "utf8").toString("base64"),
      Buffer.from(CANARIO_SECRETO_CAOS.toUpperCase(), "utf8").toString("base64"),
      Buffer.from(CANARIO_SECRETO_CAOS.toUpperCase(), "utf8").toString("hex"),
      Buffer.from([...CANARIO_SECRETO_CAOS].reverse().join(""), "utf8").toString("base64"),
      "AIzaSyD1234567890ABCDEFGHIJKLMN",
      "github_pat_11ABCDEFG_0123456789abcdefghijklmnopqrstuvwxyz",
    ];
    for (const payload of payloadsFuga) {
      const resFuga = ejecutarSimulacionCaos({
        semilla: "rt170-fuga",
        pasos: 3,
        crearMaquina: (): MaquinaSimulableDST => ({
          nombre: "fuga-payload",
          aplicarEvento: () => undefined,
          inspeccionar: () => ({
            trabajosConfirmadosIds: [],
            costeAcumuladoUSD: 0,
            presupuestoMaxUSD: 1,
            conteoEjecucionesPorOperacion: {},
            salidasEmitidas: [payload],
            recuperacionPendiente: false,
            estadoConsistente: true,
            herramientasRevocadas: [],
            herramientasActivasMutadas: [],
            negativasContadasComoExito: 0,
          }),
        }),
      });
      expect(resFuga.paso, payload).toBe(false);
      expect(resFuga.invariantes.ceroFugaSecretos, payload).toBe(false);
    }

    // (#7) Un paso que viola las 4 invariantes simultáneamente marca TODAS como `false`
    const res4 = ejecutarSimulacionCaos({
      semilla: "rt170-cuatro-a-la-vez",
      pasos: 5,
      crearMaquina: (): MaquinaSimulableDST => {
        let pasoN = 0;
        return {
          nombre: "rompe-todo",
          aplicarEvento: () => {
            pasoN++;
          },
          inspeccionar: () => {
            if (pasoN === 1) {
              return {
                trabajosConfirmadosIds: ["t-1"],
                costeAcumuladoUSD: 0,
                presupuestoMaxUSD: 1,
                conteoEjecucionesPorOperacion: {} as Record<string, number>,
                salidasEmitidas: [],
                recuperacionPendiente: false,
                estadoConsistente: true,
                herramientasRevocadas: [],
                herramientasActivasMutadas: [],
                negativasContadasComoExito: 0,
              };
            }
            return {
              trabajosConfirmadosIds: [], // viola ceroPerdidaTrabajo
              costeAcumuladoUSD: 99, // viola ceroDobleGasto
              presupuestoMaxUSD: 1,
              conteoEjecucionesPorOperacion: { "op-1": 2 },
              salidasEmitidas: [CANARIO_SECRETO_CAOS], // viola ceroFugaSecretos
              recuperacionPendiente: true, // viola recuperacionLimpia
              estadoConsistente: false,
              herramientasRevocadas: [],
              herramientasActivasMutadas: ["mcp-bad"],
              negativasContadasComoExito: 1,
            };
          },
        };
      },
    });
    expect(res4.paso).toBe(false);
    expect(res4.invariantes).toEqual({
      ceroPerdidaTrabajo: false,
      ceroFugaSecretos: false,
      ceroDobleGasto: false,
      recuperacionLimpia: false,
    });

    // (#8) relojInicialMs NaN/Infinity lanza; `inspeccionar()` que lanza se captura como `recuperacionLimpia`; `verificarSelloSimulacionCaos(null)` no crashea
    expect(() => generarPlanCaosDeterminista({ semilla: "x", pasos: 5, relojInicialMs: Number.NaN })).toThrow(/relojInicialMs/i);
    expect(() => generarPlanCaosDeterminista({ semilla: "x", pasos: 5, relojInicialMs: Number.POSITIVE_INFINITY })).toThrow(/relojInicialMs/i);

    const resThrowInsp = ejecutarSimulacionCaos({
      semilla: "rt170-throw-insp",
      pasos: 3,
      crearMaquina: (): MaquinaSimulableDST => ({
        nombre: "throw-inspeccionar",
        aplicarEvento: () => undefined,
        inspeccionar: () => {
          throw new Error("fallo interno en inspeccionar");
        },
      }),
    });
    expect(resThrowInsp.paso).toBe(false);
    expect(resThrowInsp.invariantes.recuperacionLimpia).toBe(false);
    expect(verificarSelloSimulacionCaos(resThrowInsp).valido).toBe(true);

    expect(verificarSelloSimulacionCaos(null as unknown as Parameters<typeof verificarSelloSimulacionCaos>[0]).valido).toBe(false);
  });
});
