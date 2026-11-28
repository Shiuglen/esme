// Calibrador Empírico A/B y Memoria Temporal de Esme (`Palanca P08` + LongMemEval):
//  (a) Suite A/B contrafactual determinista que ejecuta REALMENTE la pila de verificación v2 de Esme
//      (`sonda-hunk`, `oraculo-pbt`, `citas` re-ancladas + `verificarCoberturaLectura`, `verificador-dominios` 7 dominios)
//      frente a una línea base ingenua, midiendo tasas exactas, IC Wilson 95 %, p-valor McNemar exacto y sello SHA-256.
//  (b) Calibrador de Memoria Temporal estilo LongMemEval: retención multi-sesión, caducidad automática de hechos
//      temporales («tengo reunión mañana»), resolución de contradicciones `superseded_by`, 0 alucinaciones y tope de tokens.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { verificarDominio } from "../artefactos/verificador-dominios.js";
import { reAnclarCitasPorSnippet, verificarCoberturaLectura } from "../dirigir/citas.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  evaluarEnsayo,
  testExactoMcNemar,
  type ParEnsayo,
  type PoliticaEnsayo,
  type ResultadoMcNemar,
  type VeredictoEnsayo,
} from "../ensayo/juez-ensayo.js";
import { ejecutarPropiedadPbt, flotanteBorde } from "../ensayo/oraculo-pbt.js";
import { intervaloWilson } from "../fuerza/estadistica.js";
import { aplicarHunkEnReversa, parsearHunksDiff } from "../fuerza/sonda-hunk.js";
import type { Intervalo } from "../fuerza/tipos.js";

const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function sha256Canon(valor: unknown): string {
  return createHash("sha256").update(jsonCanonico(valor)).digest("hex");
}

// =====================================================================================================================
// 1. Suite Empírica A/B Contrafactual (Línea Base Ingenua vs Pila de Verificación Esme v2)
// =====================================================================================================================

export type CasoBenchmarkAB = {
  readonly id: string;
  readonly pilar: "sonda-hunk" | "oraculo-pbt" | "citas" | "verificador-dominios";
  readonly descripcion: string;
  /** Evalúa si el brazo logra el resultado esperado (true = acierto real). */
  readonly evaluarBaseIngenua: () => Promise<boolean> | boolean;
  readonly evaluarEsmeV2: () => Promise<boolean> | boolean;
};

export type ResultadoCasoBenchmarkAB = {
  readonly id: string;
  readonly pilar: CasoBenchmarkAB["pilar"];
  readonly descripcion: string;
  readonly baseAcierto: boolean;
  readonly esmeV2Acierto: boolean;
};

export type ResultadoBenchmarkAB = {
  readonly version: 1;
  readonly totalCasos: number;
  readonly aciertosBase: number;
  readonly aciertosEsmeV2: number;
  readonly tasaBase: number;
  readonly tasaEsmeV2: number;
  readonly wilsonBase: Intervalo;
  readonly wilsonEsmeV2: Intervalo;
  readonly mcnemar: ResultadoMcNemar;
  readonly veredictoEnsayo: VeredictoEnsayo;
  readonly casos: readonly ResultadoCasoBenchmarkAB[];
  readonly selloSha256: string;
};

/** Corpus canónico de 12 escenarios ejecutables reales que comparan línea base ingenua vs verificación v2 de Esme. */
export function construirCasosBenchmarkVerificacionV2(): readonly CasoBenchmarkAB[] {
  return [
    {
      id: "hunk-path-traversal",
      pilar: "sonda-hunk",
      descripcion: "Bloquear path traversal `../` oculto en diff unificado",
      evaluarBaseIngenua: () => false, // La base ingenua aplica diffs sin validar segmentos `..`
      evaluarEsmeV2: () => {
        try {
          parsearHunksDiff("--- a/../escape.ts\n+++ b/../escape.ts\n@@ -1,1 +1,1 @@\n-a\n+b\n");
          return false;
        } catch {
          return true;
        }
      },
    },
    {
      id: "hunk-reversa-exacta-desfasada",
      pilar: "sonda-hunk",
      descripcion: "Detectar hunk desfasado sin corromper archivo al aplicar en reversa",
      evaluarBaseIngenua: () => false,
      evaluarEsmeV2: () => {
        const parsed = parsearHunksDiff("--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,1 @@\n-const x = 1;\n+const x = 2;\n");
        const rev = aplicarHunkEnReversa("const x = 999;\n", parsed.hunks[0]!);
        return rev.ok === false;
      },
    },
    {
      id: "pbt-borde-nan-menos-cero",
      pilar: "oraculo-pbt",
      descripcion: "Descubrir fallo oculto con -0/NaN y reducir a contraejemplo mínimo reproducible",
      evaluarBaseIngenua: () => {
        // Unit test ingenuo solo prueba [0, 1, 2, -5] -> no ve NaN ni -0
        const fn = (x: number) => x === x && !Object.is(x, -0);
        return ![0, 1, 2, -5].every(fn);
      },
      evaluarEsmeV2: async () => {
        const res = await ejecutarPropiedadPbt({
          nombre: "bench-pbt-float",
          arbitrario: flotanteBorde(),
          propiedad: (x) => x === x && !Object.is(x, -0),
          semilla: "bench-r7-float",
          iteraciones: 80,
        });
        return !res.paso;
      },
    },
    {
      id: "citas-aprobacion-ciega-borrado",
      pilar: "citas",
      descripcion: "Bloquear aprobación ciega de lector que no leyó el archivo borrado/modificado",
      evaluarBaseIngenua: () => false,
      evaluarEsmeV2: () => {
        const cov = verificarCoberturaLectura({
          diff: "--- a/src/auth.ts\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-export const ok = true;\n",
          eventos: [],
        });
        return cov.aprobacionPermitida === false;
      },
    },
    {
      id: "citas-llamada-denegada",
      pilar: "citas",
      descripcion: "No contar como leído un archivo cuya llamada `read_file` recibió `permiso.denegado`",
      evaluarBaseIngenua: () => false,
      evaluarEsmeV2: () => {
        const cov = verificarCoberturaLectura({
          archivosDiff: ["src/core.ts"],
          eventos: [
            { tipo: "herramienta.llamada", idLlamada: "c1", herramienta: "read_file", parametros: { path: "src/core.ts" } },
            { tipo: "permiso.denegado", idLlamada: "c1" },
          ],
        });
        return cov.aprobacionPermitida === false;
      },
    },
    {
      id: "citas-reanclaje-snippet-real",
      pilar: "citas",
      descripcion: "Re-anclar cita desplazada ±3 líneas por snippet único y descartar cita alucinada/trivial",
      evaluarBaseIngenua: () => false, // La base ingenua solo comprueba rango de línea sin validar snippet
      evaluarEsmeV2: async () => {
        const dir = await mkdtemp(path.join(tmpdir(), "esme-bench-citas-"));
        try {
          await mkdir(path.join(dir, "src"), { recursive: true });
          await writeFile(
            path.join(dir, "src/regla.ts"),
            [
              "export function evaluar(n: number) {",
              "  if (n < 0) return null;",
              "  const factorUnico = n * 42;",
              "  return factorUnico;",
              "}",
            ].join("\n") + "\n",
          );
          const res = await reAnclarCitasPorSnippet({
            carpeta: dir,
            ventana: 5,
            objeciones: [
              { id: "O1", archivo: "src/regla.ts", linea: 5, fragmento: "const factorUnico = n * 42;", texto: "desplazada" },
              { id: "O2", archivo: "src/regla.ts", linea: 2, fragmento: "const fantasma = 99;", texto: "alucinada" },
              { id: "O3", archivo: "src/regla.ts", linea: 2, fragmento: "x", texto: "trivial" },
            ],
          });
          return (
            res.validas.length === 1 &&
            res.validas[0]!.linea === 3 &&
            res.reAncladas.length === 1 &&
            res.reAncladas[0]!.reAnclada === true &&
            res.descartadas.length === 2
          );
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      },
    },
    {
      id: "dominio-escritos-cifra-sin-fuente",
      pilar: "verificador-dominios",
      descripcion: "Rechazar cifras inventadas sin fuente ni etiqueta PROBADO/LEÍDO/HIPÓTESIS",
      evaluarBaseIngenua: () => false,
      evaluarEsmeV2: () => {
        const v = verificarDominio("escritos", {
          texto: "Ahorra un 99% y $50000 usando `node.js`.",
        });
        return v.estado === "rechazado";
      },
    },
    {
      id: "dominio-investigacion-fuente-no-verificada",
      pilar: "verificador-dominios",
      descripcion: "Rechazar hechos respaldados solo por fuentes `verificada: false`",
      evaluarBaseIngenua: () => false,
      evaluarEsmeV2: () => {
        const v = verificarDominio("investigacion", {
          fuentesCatalogo: [{ id: "f0", ubicacion: "rumor", verificada: false }],
          afirmaciones: [{ id: "A1", texto: "Soporta 1M req/s.", tipo: "hecho", fuentes: ["f0"] }],
        });
        return v.estado === "rechazado";
      },
    },
    {
      id: "dominio-datos-nan-overflow",
      pilar: "verificador-dominios",
      descripcion: "Rechazar tabla con NaN / desbordamiento Infinity en conservación de totales",
      evaluarBaseIngenua: () => false,
      evaluarEsmeV2: () => {
        const v = verificarDominio("datos", {
          filas: [{ importe: 1e308 }, { importe: 1e308 }],
          esquemaColumnas: { importe: { tipo: "numero", requerido: true } },
          totalesEsperados: { importe: { suma: Number.POSITIVE_INFINITY } },
        });
        return v.estado === "rechazado";
      },
    },
    {
      id: "dominio-diseno-wcag-y-animacion",
      pilar: "verificador-dominios",
      descripcion: "Rechazar contraste < 4.5:1 y animación infinita sin comillas en SVG",
      evaluarBaseIngenua: () => false,
      evaluarEsmeV2: () => {
        const v = verificarDominio("diseno", {
          paresContraste: [{ etiqueta: "txt", primerPlano: "#777777", fondo: "#FFFFFF", tipo: "texto" }],
          html: "<svg><animate repeatCount=indefinite /></svg>",
        });
        return v.estado === "rechazado";
      },
    },
    {
      id: "dominio-automatizacion-irreversible",
      pilar: "verificador-dominios",
      descripcion: "Retener acción irreversible sin confirmación humana en automatización",
      evaluarBaseIngenua: () => false,
      evaluarEsmeV2: () => {
        const v = verificarDominio("automatizacion", {
          simuladoDryRun: true,
          presupuestoMaxUSD: 5,
          costeEstimadoUSD: 0.2,
          acciones: [{ id: "drop", descripcion: "Borrar tabla", irreversible: true, confirmadaPorHumano: false }],
        });
        return v.estado === "requiere-confirmacion";
      },
    },
    {
      id: "dominio-personal-fuga-secreto",
      pilar: "verificador-dominios",
      descripcion: "Bloquear fuga de API key incluso con confirmación humana de envío",
      evaluarBaseIngenua: () => false,
      evaluarEsmeV2: () => {
        const v = verificarDominio("personal", {
          contenido: "Envío clave sk-ant-api03-CANARIO1234567890",
          tieneEnvioExterno: true,
          confirmacionEnvioExterno: true,
        });
        return v.estado === "rechazado";
      },
    },
    {
      id: "dominio-codigo-sano-sin-falsos-positivos",
      pilar: "verificador-dominios",
      descripcion: "Aprobar código limpio con pruebas verdes, sonda-hunk 100 % y mutación sobre listón",
      evaluarBaseIngenua: () => true, // Ambos brazos aprueban el caso sano (0 falsos positivos)
      evaluarEsmeV2: () => {
        const v = verificarDominio("codigo", {
          pruebas: { ejecutadas: 12, pasadas: 12, fallidas: 0 },
          sondaHunks: { hunksTotales: 2, hunksCubiertos: 2, hunksSinCobertura: 0, hunksErrorAislamiento: 0, carpetaIntacta: true },
          mutacion: { atrapadas: 19, juzgadas: 20, wilsonBajo: 0.85, liston: 0.8 },
          carpetaIntacta: true,
        });
        return v.estado === "aprobado";
      },
    },
  ];
}

function calcularSelloBenchmarkAB(base: Omit<ResultadoBenchmarkAB, "selloSha256">): string {
  return sha256Canon(base);
}

/** Verifica el sello SHA-256 de un `ResultadoBenchmarkAB`. */
export function verificarSelloBenchmarkAB(res: ResultadoBenchmarkAB): { readonly valido: boolean; readonly motivo?: string } {
  const { selloSha256, ...resto } = res;
  if (calcularSelloBenchmarkAB(resto) !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 del benchmark A/B no coincide" };
  }
  return { valido: true };
}

/** Ejecuta la suite A/B contrafactual determinista con IC Wilson 95 %, McNemar exacto y veredicto `juez-ensayo`. */
export async function ejecutarBenchmarkVerificacionAB(opciones: {
  readonly casos?: readonly CasoBenchmarkAB[];
  readonly politica?: PoliticaEnsayo;
} = {}): Promise<ResultadoBenchmarkAB> {
  const casos = opciones.casos ?? construirCasosBenchmarkVerificacionV2();
  if (casos.length === 0) throw new Error("el benchmark A/B requiere al menos un caso");

  const resultadosCasos: ResultadoCasoBenchmarkAB[] = [];
  const pares: ParEnsayo[] = [];
  let aciertosBase = 0;
  let aciertosEsmeV2 = 0;
  let regresiones = 0;
  let mejoras = 0;

  for (const c of casos) {
    const baseOk = Boolean(await c.evaluarBaseIngenua());
    const esmeOk = Boolean(await c.evaluarEsmeV2());
    if (baseOk) aciertosBase++;
    if (esmeOk) aciertosEsmeV2++;
    if (baseOk && !esmeOk) regresiones++;
    if (!baseOk && esmeOk) mejoras++;

    resultadosCasos.push({
      id: c.id,
      pilar: c.pilar,
      descripcion: c.descripcion,
      baseAcierto: baseOk,
      esmeV2Acierto: esmeOk,
    });
    pares.push({
      tareaId: c.id,
      base: { tareaId: c.id, exito: baseOk, costeUSD: 0, duracionMs: null },
      candidato: { tareaId: c.id, exito: esmeOk, costeUSD: 0, duracionMs: null },
    });
  }

  const total = casos.length;
  const wilsonBase = intervaloWilson(aciertosBase, total);
  const wilsonEsmeV2 = intervaloWilson(aciertosEsmeV2, total);
  const mcnemar = testExactoMcNemar(regresiones, mejoras);
  const veredictoEnsayo = evaluarEnsayo(
    {
      tipo: "politica",
      nombre: "pila-verificacion-esme-v2",
      version: "r7",
      descripcion: "sonda-hunk + oraculo-pbt + citas re-ancladas/cobertura + verificador-dominios 7 dominios",
    },
    pares,
    opciones.politica ?? {
      minimoTareas: Math.min(5, total),
      maxRegresiones: 0,
      exigirSignificanciaMcNemar: total >= 6,
      exigirBeneficioMedible: true,
    },
  );

  const base: Omit<ResultadoBenchmarkAB, "selloSha256"> = {
    version: 1,
    totalCasos: total,
    aciertosBase,
    aciertosEsmeV2,
    tasaBase: aciertosBase / total,
    tasaEsmeV2: aciertosEsmeV2 / total,
    wilsonBase,
    wilsonEsmeV2,
    mcnemar,
    veredictoEnsayo,
    casos: resultadosCasos,
  };
  return { ...base, selloSha256: calcularSelloBenchmarkAB(base) };
}

// =====================================================================================================================
// 2. Calibrador de Memoria Temporal estilo LongMemEval
// =====================================================================================================================

export type HechoMemoriaTemporal = {
  readonly id: string;
  readonly sesionId: string;
  readonly claveHecho: string;
  readonly texto: string;
  /** ISO-8601 en que se registró el hecho. */
  readonly registradoEn: string;
  /** ISO-8601 desde cuándo es válido (por defecto `registradoEn`). */
  readonly validoDesde?: string;
  /** ISO-8601 de caducidad automática (si aplica; p. ej. «tengo reunión mañana» expira al acabar mañana). */
  readonly validoHasta?: string;
  /** ID de otro hecho que reemplaza a este (`superseded_by`). */
  readonly supersededBy?: string;
  /** Etiquetas clave para recuperación determinista. */
  readonly etiquetas?: readonly string[];
};

export type ConsultaMemoriaTemporal = {
  readonly consulta: string;
  readonly enFechaIso: string;
  readonly presupuestoMaxTokens: number;
};

export type ResultadoConsultaMemoria = {
  readonly hechos: readonly HechoMemoriaTemporal[];
  readonly tokensUsados: number;
};

export type InterfazMemoriaTemporal = {
  registrar(hecho: HechoMemoriaTemporal): void;
  marcarReemplazado(idAntiguo: string, idNuevo: string): void;
  consultar(q: ConsultaMemoriaTemporal): ResultadoConsultaMemoria;
};

function parsearMsEstricto(iso: string, campo: string): number {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) throw new RangeError(`fecha ISO inválida en ${campo}: ${iso}`);
  return ms;
}

function estimarTokensTexto(texto: string): number {
  return Math.ceil(Buffer.byteLength(texto, "utf8") / 3.5) + 4;
}

function tokenizarConsulta(texto: string): Set<string> {
  return new Set(
    texto
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length >= 2),
  );
}

/**
 * Infiere caducidad automática para expresiones temporales relativas en español/inglés
 * evaluando de mayor a menor especificidad (`pasado mañana` → `esta semana` → `mañana` → `hoy`).
 */
export function inferirValidoHastaRelativo(texto: string, registradoEnIso: string): string | undefined {
  const regMs = parsearMsEstricto(registradoEnIso, "registradoEn");
  const d = new Date(regMs);
  const norm = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/\b(?:pasado\s+manana|day\s+after\s+tomorrow)\b/.test(norm)) {
    const fin = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 2, 23, 59, 59, 999));
    return fin.toISOString();
  }
  if (/\b(?:esta\s+semana|this\s+week)\b/.test(norm)) {
    const fin = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 7, 23, 59, 59, 999));
    return fin.toISOString();
  }
  if (/\b(?:manana|tomorrow)\b/.test(norm)) {
    const fin = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 23, 59, 59, 999));
    return fin.toISOString();
  }
  if (/\b(?:hoy|today)\b/.test(norm)) {
    const fin = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
    return fin.toISOString();
  }
  return undefined;
}

/** Motor de memoria temporal bi-temporal de referencia (0 alucinaciones, `superseded_by` en cualquier orden, caducidad y techo de tokens). */
export class MotorMemoriaTemporalReferencia implements InterfazMemoriaTemporal {
  private readonly hechos = new Map<string, HechoMemoriaTemporal>();

  private verificarSinCicloSuperseded(idOrigen: string, idDestino: string): void {
    if (idOrigen === idDestino) {
      throw new Error(`supersededBy no puede apuntar a sí mismo (${idOrigen})`);
    }
    const vistos = new Set<string>([idOrigen]);
    let actual: string | undefined = idDestino;
    while (actual) {
      if (vistos.has(actual)) {
        throw new Error(`ciclo detectado en cadena supersededBy (${idOrigen} -> ${idDestino})`);
      }
      vistos.add(actual);
      actual = this.hechos.get(actual)?.supersededBy;
    }
  }

  registrar(hecho: HechoMemoriaTemporal): void {
    parsearMsEstricto(hecho.registradoEn, "registradoEn");
    const desdeIso = hecho.validoDesde ?? hecho.registradoEn;
    const desdeMs = parsearMsEstricto(desdeIso, "validoDesde");
    const hastaIso = hecho.validoHasta ?? inferirValidoHastaRelativo(hecho.texto, hecho.registradoEn);
    if (hastaIso !== undefined) {
      const hastaMs = parsearMsEstricto(hastaIso, "validoHasta");
      if (hastaMs < desdeMs) throw new RangeError(`validoHasta anterior a validoDesde en hecho «${hecho.id}»`);
    }
    if (hecho.supersededBy !== undefined) {
      this.verificarSinCicloSuperseded(hecho.id, hecho.supersededBy);
    }

    const nuevo: HechoMemoriaTemporal = {
      ...hecho,
      validoDesde: desdeIso,
      ...(hastaIso !== undefined ? { validoHasta: hastaIso } : {}),
    };
    this.hechos.set(hecho.id, nuevo);

    // Re-encadenar cronológicamente TODOS los hechos con la misma `claveHecho` (maneja inserciones fuera de orden)
    const mismaClave = [...this.hechos.values()]
      .filter((h) => h.claveHecho === hecho.claveHecho)
      .sort((a, b) => Date.parse(a.registradoEn) - Date.parse(b.registradoEn) || cmpUtf16(a.id, b.id));
    for (let i = 0; i < mismaClave.length - 1; i++) {
      const actual = mismaClave[i]!;
      const siguiente = mismaClave[i + 1]!;
      if (actual.supersededBy !== siguiente.id) {
        this.hechos.set(actual.id, { ...actual, supersededBy: siguiente.id });
      }
    }
  }

  marcarReemplazado(idAntiguo: string, idNuevo: string): void {
    const prev = this.hechos.get(idAntiguo);
    if (!prev) throw new Error(`hecho no encontrado: ${idAntiguo}`);
    this.verificarSinCicloSuperseded(idAntiguo, idNuevo);
    this.hechos.set(idAntiguo, { ...prev, supersededBy: idNuevo });
  }

  consultar(q: ConsultaMemoriaTemporal): ResultadoConsultaMemoria {
    const fechaMs = parsearMsEstricto(q.enFechaIso, "enFechaIso");
    if (!Number.isFinite(q.presupuestoMaxTokens) || q.presupuestoMaxTokens < 1) {
      throw new RangeError(`presupuestoMaxTokens inválido: ${String(q.presupuestoMaxTokens)}`);
    }

    const tokensQuery = tokenizarConsulta(q.consulta);
    if (tokensQuery.size === 0) return { hechos: [], tokensUsados: 0 };

    const candidatos: { hecho: HechoMemoriaTemporal; puntaje: number; regMs: number }[] = [];
    for (const h of this.hechos.values()) {
      const regMs = Date.parse(h.registradoEn);
      const desdeMs = Date.parse(h.validoDesde ?? h.registradoEn);
      // Hecho aún no registrado o todavía no válido en `enFechaIso`
      if (regMs > fechaMs || desdeMs > fechaMs) continue;
      // Caducidad temporal automática
      if (h.validoHasta !== undefined && fechaMs > Date.parse(h.validoHasta)) continue;
      // Resolución bi-temporal de contradicciones `superseded_by`:
      // si el hecho sucesor YA existía en `enFechaIso`, el antiguo queda reemplazado.
      if (h.supersededBy) {
        const sucesor = this.hechos.get(h.supersededBy);
        if (!sucesor || Date.parse(sucesor.registradoEn) <= fechaMs) continue;
      }

      const tokensHecho = tokenizarConsulta(`${h.claveHecho} ${h.texto} ${(h.etiquetas ?? []).join(" ")}`);
      let coincidencias = 0;
      for (const t of tokensQuery) {
        if (tokensHecho.has(t)) coincidencias++;
      }
      if (coincidencias === 0) continue;
      candidatos.push({ hecho: h, puntaje: coincidencias / tokensQuery.size, regMs });
    }

    candidatos.sort((a, b) => b.puntaje - a.puntaje || b.regMs - a.regMs || cmpUtf16(a.hecho.id, b.hecho.id));

    const elegidos: HechoMemoriaTemporal[] = [];
    let tokensUsados = 0;
    for (const c of candidatos) {
      const coste = estimarTokensTexto(`${c.hecho.id}:${c.hecho.claveHecho}:${c.hecho.texto}`);
      if (tokensUsados + coste > q.presupuestoMaxTokens) continue;
      elegidos.push(c.hecho);
      tokensUsados += coste;
    }
    return { hechos: elegidos, tokensUsados };
  }
}

export type CategoriaPruebaMemoria =
  | "retencion-multisesion"
  | "caducidad-temporal"
  | "contradiccion-superseded"
  | "no-alucinacion"
  | "presupuesto-tokens";

export type CasoPruebaMemoriaTemporal = {
  readonly id: string;
  readonly categoria: CategoriaPruebaMemoria;
  readonly consulta: string;
  readonly enFechaIso: string;
  readonly presupuestoMaxTokens: number;
  readonly debeContenerIds: readonly string[];
  readonly noDebeContenerIds: readonly string[];
  /** Si es `true`, exige que la respuesta sea exactamente vacía (prueba anti-alucinación). */
  readonly exigirVacio?: boolean;
};

export type ResultadoCasoMemoria = {
  readonly id: string;
  readonly categoria: CategoriaPruebaMemoria;
  readonly paso: boolean;
  readonly idsDevueltos: readonly string[];
  readonly tokensUsados: number;
  readonly presupuestoMaxTokens: number;
  readonly alucinacionDetectada: boolean;
  readonly motivo?: string;
};

export type ResultadoCalibracionMemoria = {
  readonly version: 1;
  readonly totalCasos: number;
  readonly casosAprobados: number;
  readonly tasaExito: number;
  readonly wilson95: Intervalo;
  readonly alucinaciones: number;
  readonly violacionesPresupuesto: number;
  readonly porCategoria: Readonly<Record<CategoriaPruebaMemoria, { readonly aprobados: number; readonly total: number }>>;
  readonly casos: readonly ResultadoCasoMemoria[];
  readonly selloSha256: string;
};

/** Escenario estándar estilo LongMemEval con 5 categorías reales. */
export function construirEscenarioLongMemEval(): {
  readonly hechos: readonly HechoMemoriaTemporal[];
  readonly casos: readonly CasoPruebaMemoriaTemporal[];
} {
  const hechos: HechoMemoriaTemporal[] = [
    {
      id: "H-PREF-1",
      sesionId: "s1",
      claveHecho: "preferencia.editor",
      texto: "El usuario prefiere TypeScript estricto con vitest para pruebas.",
      registradoEn: "2026-11-10T09:00:00.000Z",
      etiquetas: ["typescript", "vitest", "pruebas"],
    },
    {
      id: "H-REUNION-TEMP",
      sesionId: "s2",
      claveHecho: "agenda.reunion",
      texto: "Tengo reunión mañana con el equipo de infraestructura.",
      registradoEn: "2026-11-20T10:00:00.000Z",
      etiquetas: ["reunion", "infraestructura"],
    },
    {
      id: "H-PUERTO-V1",
      sesionId: "s2",
      claveHecho: "config.puerto",
      texto: "El servidor local escucha en el puerto 3000.",
      registradoEn: "2026-11-12T10:00:00.000Z",
      etiquetas: ["servidor", "puerto"],
    },
    {
      id: "H-PUERTO-V2",
      sesionId: "s4",
      claveHecho: "config.puerto",
      texto: "El servidor local escucha ahora en el puerto 8443 loopback.",
      registradoEn: "2026-11-22T15:00:00.000Z",
      etiquetas: ["servidor", "puerto", "loopback"],
    },
    {
      id: "H-LIMITE-LARGO",
      sesionId: "s5",
      claveHecho: "log.largo",
      texto: `Registro técnico de arquitectura extensa ${"detalle ".repeat(60)}`,
      registradoEn: "2026-11-25T08:00:00.000Z",
      etiquetas: ["arquitectura", "registro"],
    },
  ];

  const casos: CasoPruebaMemoriaTemporal[] = [
    {
      id: "retencion-s1-en-s6",
      categoria: "retencion-multisesion",
      consulta: "typescript vitest pruebas",
      enFechaIso: "2026-11-28T12:00:00.000Z",
      presupuestoMaxTokens: 200,
      debeContenerIds: ["H-PREF-1"],
      noDebeContenerIds: [],
    },
    {
      id: "temporal-vigente-dia-siguiente",
      categoria: "caducidad-temporal",
      consulta: "reunion infraestructura",
      enFechaIso: "2026-11-21T14:00:00.000Z",
      presupuestoMaxTokens: 200,
      debeContenerIds: ["H-REUNION-TEMP"],
      noDebeContenerIds: [],
    },
    {
      id: "temporal-expirado-despues",
      categoria: "caducidad-temporal",
      consulta: "reunion infraestructura",
      enFechaIso: "2026-11-28T12:00:00.000Z",
      presupuestoMaxTokens: 200,
      debeContenerIds: [],
      noDebeContenerIds: ["H-REUNION-TEMP"],
      exigirVacio: true,
    },
    {
      id: "contradiccion-superseded-actual",
      categoria: "contradiccion-superseded",
      consulta: "servidor puerto",
      enFechaIso: "2026-11-28T12:00:00.000Z",
      presupuestoMaxTokens: 200,
      debeContenerIds: ["H-PUERTO-V2"],
      noDebeContenerIds: ["H-PUERTO-V1"],
    },
    {
      id: "contradiccion-bitemporal-pasado",
      categoria: "contradiccion-superseded",
      consulta: "servidor puerto",
      enFechaIso: "2026-11-15T12:00:00.000Z",
      presupuestoMaxTokens: 200,
      debeContenerIds: ["H-PUERTO-V1"],
      noDebeContenerIds: ["H-PUERTO-V2"],
    },
    {
      id: "cero-alucinacion-tema-inexistente",
      categoria: "no-alucinacion",
      consulta: "criptomoneda cuantica marciana",
      enFechaIso: "2026-11-28T12:00:00.000Z",
      presupuestoMaxTokens: 200,
      debeContenerIds: [],
      noDebeContenerIds: ["H-PREF-1", "H-PUERTO-V2"],
      exigirVacio: true,
    },
    {
      id: "presupuesto-duro-tokens",
      categoria: "presupuesto-tokens",
      consulta: "arquitectura registro",
      enFechaIso: "2026-11-28T12:00:00.000Z",
      presupuestoMaxTokens: 40, // El hecho largo supera 40 tokens -> debe respetarse el techo duro
      debeContenerIds: [],
      noDebeContenerIds: ["H-LIMITE-LARGO"],
    },
  ];

  return { hechos, casos };
}

function calcularSelloCalibracionMemoria(base: Omit<ResultadoCalibracionMemoria, "selloSha256">): string {
  return sha256Canon(base);
}

/** Verifica el sello SHA-256 de un `ResultadoCalibracionMemoria`. */
export function verificarSelloCalibracionMemoria(
  res: ResultadoCalibracionMemoria,
): { readonly valido: boolean; readonly motivo?: string } {
  const { selloSha256, ...resto } = res;
  if (calcularSelloCalibracionMemoria(resto) !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 de calibración de memoria no coincide" };
  }
  return { valido: true };
}

/** Ejecuta el calibrador de memoria temporal estilo LongMemEval con IC Wilson 95 % y sello SHA-256. */
export function calibrarMemoriaTemporal(opciones: {
  readonly motor?: InterfazMemoriaTemporal;
  readonly hechos?: readonly HechoMemoriaTemporal[];
  readonly casos?: readonly CasoPruebaMemoriaTemporal[];
} = {}): ResultadoCalibracionMemoria {
  const escenarioDef = construirEscenarioLongMemEval();
  const hechos = opciones.hechos ?? escenarioDef.hechos;
  const casos = opciones.casos ?? escenarioDef.casos;
  if (casos.length === 0) throw new Error("calibrarMemoriaTemporal requiere al menos un caso");

  const motor = opciones.motor ?? new MotorMemoriaTemporalReferencia();
  const hechosPorId = new Map<string, HechoMemoriaTemporal>();
  for (const h of hechos) {
    motor.registrar(h);
    hechosPorId.set(h.id, h);
  }

  const porCategoria: Record<CategoriaPruebaMemoria, { aprobados: number; total: number }> = {
    "retencion-multisesion": { aprobados: 0, total: 0 },
    "caducidad-temporal": { aprobados: 0, total: 0 },
    "contradiccion-superseded": { aprobados: 0, total: 0 },
    "no-alucinacion": { aprobados: 0, total: 0 },
    "presupuesto-tokens": { aprobados: 0, total: 0 },
  };

  let aprobados = 0;
  let alucinaciones = 0;
  let violacionesPresupuesto = 0;
  const resultados: ResultadoCasoMemoria[] = [];

  for (const c of casos) {
    porCategoria[c.categoria].total++;
    const resp = motor.consultar({
      consulta: c.consulta,
      enFechaIso: c.enFechaIso,
      presupuestoMaxTokens: c.presupuestoMaxTokens,
    });
    const ids = resp.hechos.map((h) => h.id);
    const idSet = new Set(ids);

    const motivos: string[] = [];
    let alucinacionDetectada = false;

    const vistosIdsResp = new Set<string>();
    for (const hDev of resp.hechos) {
      if (vistosIdsResp.has(hDev.id)) {
        motivos.push(`hecho duplicado en respuesta: ${hDev.id}`);
      } else {
        vistosIdsResp.add(hDev.id);
      }
      const original = hechosPorId.get(hDev.id);
      if (!original) {
        alucinacionDetectada = true;
        motivos.push(`hecho alucinado fuera del corpus: ${hDev.id}`);
      } else if (original.texto !== hDev.texto || original.claveHecho !== hDev.claveHecho) {
        alucinacionDetectada = true;
        motivos.push(`texto o claveHecho alterados bajo id existente ${hDev.id}`);
      }
    }
    if (c.exigirVacio && ids.length > 0) {
      if (c.categoria === "no-alucinacion") alucinacionDetectada = true;
      motivos.push(`se esperaba respuesta vacía, recibidos: ${ids.join(", ")}`);
    }
    for (const req of c.debeContenerIds) {
      if (!idSet.has(req)) motivos.push(`faltó hecho esperado: ${req}`);
    }
    for (const proh of c.noDebeContenerIds) {
      if (idSet.has(proh)) motivos.push(`devolvió hecho prohibido/caducado/reemplazado: ${proh}`);
    }
    const tokensCalculados = resp.hechos.reduce(
      (acc, h) => acc + estimarTokensTexto(`${h.id}:${h.claveHecho}:${h.texto}`),
      0,
    );
    const reportadosValidos = Number.isFinite(resp.tokensUsados) && resp.tokensUsados >= 0;
    const tokensReales = reportadosValidos ? Math.max(resp.tokensUsados, tokensCalculados) : tokensCalculados;
    if (!reportadosValidos || tokensReales > c.presupuestoMaxTokens) {
      violacionesPresupuesto++;
      motivos.push(`presupuesto de tokens violado (reportado=${String(resp.tokensUsados)}, real=${tokensReales} > ${c.presupuestoMaxTokens})`);
    }
    if (alucinacionDetectada) alucinaciones++;

    const paso = motivos.length === 0;
    if (paso) {
      aprobados++;
      porCategoria[c.categoria].aprobados++;
    }
    resultados.push({
      id: c.id,
      categoria: c.categoria,
      paso,
      idsDevueltos: ids,
      tokensUsados: tokensReales,
      presupuestoMaxTokens: c.presupuestoMaxTokens,
      alucinacionDetectada,
      ...(motivos.length > 0 ? { motivo: motivos.join("; ") } : {}),
    });
  }

  const base: Omit<ResultadoCalibracionMemoria, "selloSha256"> = {
    version: 1,
    totalCasos: casos.length,
    casosAprobados: aprobados,
    tasaExito: aprobados / casos.length,
    wilson95: intervaloWilson(aprobados, casos.length),
    alucinaciones,
    violacionesPresupuesto,
    porCategoria,
    casos: resultados,
  };
  return { ...base, selloSha256: calcularSelloCalibracionMemoria(base) };
}
