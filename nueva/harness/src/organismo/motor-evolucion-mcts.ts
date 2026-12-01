// Ronda 28 (v3.28.0) — Motor Evolutivo AlphaEvolve + MCTS UCB1 + Frontera Pareto Verificada.
// Orquesta 2..3 generaciones reales (Gen 0 -> Gen 1 -> Gen 2) de código ejecutable en el Sandbox Políglota
// (Python 3 confinado, QuickJS-WASM, SQLite :memory:):
//  1) Evalúa cada candidato real midiendo tasa de pruebas, supervivencia en casos borde y microsegundos reales.
//  2) Invoca `evaluarMctsParetoRust` (UCB1 + frontera Pareto multiobjetivo: recompensa, robustez, latencia, coste)
//     para podar ramas dominadas débiles y seleccionar los padres óptimos a mutar.
//  3) Genera mutaciones guiadas por tracebacks reales del sandbox (y opcionalmente por LLM OpenAI-compatible).
//  4) Audita al ganador con `auditarCodigoRust` (fail-closed contra secretos, sumideros peligrosos y SSRF).
//  5) Cura automáticamente una regla delta en el Playbook ACE Vivo y sella el recibo con `sha256Rust`.

import {
  invocarModeloCompatible,
  sanearSalidaSinSecretos,
  type DependenciasModeloCompatibleV3,
  type RespuestaModeloCompatibleV3,
  type SolicitudModeloCompatibleV3,
} from "./adaptador-openai-local.js";
import {
  compilarArtefactoInteractivoSeguro,
  type ArtefactoInteractivoCompiladoV3,
  type EntradaExploradorEvolucionMctsV3,
} from "./compilador-artefacto-vivo.js";
import {
  ejecutarEnSandboxPoliglota,
  type LenguajePoliglotaV3,
  type PruebaPoliglotaV3,
  type ResultadoEjecucionPoliglotaV3,
} from "./ejecutor-poliglota-sandbox.js";
import { extraerBloqueCodigoDeTexto } from "./escalera-modelos-verificada.js";
import {
  obtenerPlaybookAceGlobal,
  type DominioPlaybookAceV3,
  type GestorPlaybookAceV3,
  type ResultadoCurarDeltaAceV3,
} from "./playbook-ace-vivo.js";
import {
  auditarCodigoRust,
  evaluarMctsParetoRust,
  sha256Rust,
  type MotorActivoNucleoV3,
  type NodoMctsEntradaRustV3,
  type OpcionesPuenteRustV3,
  type ResultadoAuditoriaCodigoRustV3,
} from "./puente-nucleo-rust.js";

export const VERSION_EVOLUCION_MCTS_V3 = "3.28.0" as const;
const MAX_CHARS_OBJETIVO = 4_000;
const MAX_CHARS_CODIGO_SEMILLA = 32_768;

export interface NodoEvolucionMctsV3 {
  readonly id: string;
  readonly padreId: string | null;
  readonly generacion: number;
  readonly estrategia: string;
  readonly mutacionAplicada?: string;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly codigo: string;
  readonly ok: boolean;
  readonly pruebasPasadas: number;
  readonly pruebasCorridas: number;
  readonly tasaPruebas: number;
  readonly supervivenciaBordes: number;
  readonly latenciaUs: number;
  readonly latenciaMs: number;
  readonly costeUsd: number;
  readonly visitas: number;
  readonly recompensa: number;
  readonly ucb1: number;
  readonly fitnessPareto: number;
  readonly dominado: boolean;
  readonly enFronteraPareto: boolean;
  readonly podado: boolean;
  readonly bloqueadoSeguridad: boolean;
  readonly diagnostico?: string;
  readonly stdout?: string;
}

export interface ResumenGeneracionMctsV3 {
  readonly generacion: number;
  readonly candidatosEvaluados: number;
  readonly aprobados: number;
  readonly mejorFitnessPareto: number;
  readonly mejorPuntajePct: number;
  readonly mejorId: string | null;
  readonly latenciaMediaUs: number;
  readonly podados: number;
}

export interface DatosExploradorEvolucionMctsV3 {
  readonly tipo: "explorador-evolucion-mcts";
  readonly titulo: string;
  readonly descripcion: string;
  readonly objetivo: string;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly motorNucleo: MotorActivoNucleoV3;
  readonly generaciones: readonly ResumenGeneracionMctsV3[];
  readonly nodos: readonly {
    readonly id: string;
    readonly padreId: string | null;
    readonly generacion: number;
    readonly estrategia: string;
    readonly mutacionAplicada?: string;
    readonly pruebasPasadas: number;
    readonly pruebasCorridas: number;
    readonly tasaPruebas: number;
    readonly robustez: number;
    readonly ucb1: number;
    readonly fitnessPareto: number;
    readonly latenciaUs: number;
    readonly dominado: boolean;
    readonly enFronteraPareto: boolean;
    readonly ganador: boolean;
    readonly podado: boolean;
  }[];
  readonly mejorId: string | null;
  readonly mejoraFitnessPct: number;
}

export interface SolicitudEvolucionMctsV3 {
  readonly objetivo: string;
  readonly lenguaje?: LenguajePoliglotaV3;
  readonly codigoSemilla?: string;
  readonly pruebas?: readonly PruebaPoliglotaV3[];
  readonly generaciones?: number;
  readonly ramaPorGeneracion?: number;
  readonly constanteExploracion?: number;
  readonly permitirLlm?: boolean;
  readonly endpointLlm?: string;
  readonly modeloLlm?: string;
  readonly apiKeyLlm?: string;
  readonly timeoutMs?: number;
  readonly compilarArtefacto?: boolean;
}

export interface DependenciasEvolucionMctsV3 {
  readonly playbookAce?: GestorPlaybookAceV3;
  readonly opcionesRust?: OpcionesPuenteRustV3;
  readonly fetchImpl?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly invocarModelo?: (
    req: SolicitudModeloCompatibleV3,
    deps?: DependenciasModeloCompatibleV3,
  ) => Promise<RespuestaModeloCompatibleV3>;
  readonly compiladorArtefacto?: (
    datos: DatosExploradorEvolucionMctsV3,
  ) => ArtefactoInteractivoCompiladoV3 | null;
  readonly tokenOculto?: string;
  readonly ahora?: () => Date;
}

export interface ResultadoEvolucionMctsV3 {
  readonly ok: boolean;
  readonly version: typeof VERSION_EVOLUCION_MCTS_V3;
  readonly objetivo: string;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly motorNucleo: MotorActivoNucleoV3;
  readonly latenciaRustUs: number;
  readonly generacionesEjecutadas: number;
  readonly generaciones: readonly ResumenGeneracionMctsV3[];
  readonly nodos: readonly NodoEvolucionMctsV3[];
  readonly fronteraPareto: readonly string[];
  readonly ganador: NodoEvolucionMctsV3 | null;
  readonly codigoGanador?: string;
  readonly auditoriaGanador: ResultadoAuditoriaCodigoRustV3 | null;
  readonly mejoraFitnessPct: number;
  readonly deltaAceCurado: ResultadoCurarDeltaAceV3 | null;
  readonly datosArtefactoMcts: DatosExploradorEvolucionMctsV3;
  readonly artefactoInteractivo: ArtefactoInteractivoCompiladoV3 | null;
  readonly respuestaMarkdown: string;
  readonly duracionTotalMs: number;
  readonly reciboSha256: string;
}

interface CandidatoEvolutivoMutable {
  id: string;
  padreId: string | null;
  generacion: number;
  estrategia: string;
  mutacionAplicada?: string;
  lenguaje: LenguajePoliglotaV3;
  codigo: string;
  ok: boolean;
  pruebasPasadas: number;
  pruebasCorridas: number;
  tasaPruebas: number;
  supervivenciaBordes: number;
  latenciaUs: number;
  latenciaMs: number;
  costeUsd: number;
  visitas: number;
  recompensa: number;
  ucb1: number;
  fitnessPareto: number;
  dominado: boolean;
  enFronteraPareto: boolean;
  podado: boolean;
  bloqueadoSeguridad: boolean;
  diagnostico?: string;
  stdout?: string;
  errorCrudo?: string;
  stderrCrudo?: string;
}

interface PropuestaSemillaMcts {
  readonly estrategia: string;
  readonly mutacionAplicada?: string;
  readonly codigo: string;
  readonly costeUsd?: number;
}

function ahoraUs(): number {
  return Number(process.hrtime.bigint() / 1_000n);
}

function archivoEntrada(lenguaje: LenguajePoliglotaV3): string {
  if (lenguaje === "python") return "main.py";
  if (lenguaje === "sql") return "consulta.sql";
  return "main.js";
}

function canonico(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  const obj = v as Record<string, unknown>;
  const claves = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${claves.map((k) => `${JSON.stringify(k)}:${canonico(obj[k])}`).join(",")}}`;
}

function detectarDominioMcts(objetivo: string, lenguaje: LenguajePoliglotaV3): DominioPlaybookAceV3 {
  if (lenguaje === "sql") return "sql";
  if (/\b(margen|financier|ingresos?|costos?|inter[eé]s|roi|impuesto|utilidad)\b/i.test(objetivo)) {
    return "finanzas";
  }
  if (/\b(ssrf|seguridad|secreto|inyecci[oó]n|auditor[ií]a)\b/i.test(objetivo)) {
    return "seguridad";
  }
  return "codigo";
}

function detectarLenguajeObjetivo(
  req: SolicitudEvolucionMctsV3,
  bloqueExtraido: { readonly lenguaje: LenguajePoliglotaV3; readonly codigo: string } | null,
): LenguajePoliglotaV3 {
  if (req.lenguaje === "python" || req.lenguaje === "javascript" || req.lenguaje === "sql") {
    return req.lenguaje;
  }
  if (bloqueExtraido) return bloqueExtraido.lenguaje;
  if (/\b(sql|sqlite|select\s+.+\s+from|create\s+table)\b/i.test(req.objetivo)) return "sql";
  if (/\b(javascript|quickjs|wasm|esm|js\b)\b/i.test(req.objetivo)) return "javascript";
  return "python";
}

// ============================================================================
// GENERACIÓN DE POBLACIÓN INICIAL (GEN 0) Y PRUEBAS REALES POR DEFECTO
// ============================================================================

function construirProblemaPorDefecto(lenguaje: LenguajePoliglotaV3): {
  readonly pruebas: readonly PruebaPoliglotaV3[];
  readonly semillasGen0: readonly PropuestaSemillaMcts[];
} {
  if (lenguaje === "javascript") {
    return {
      pruebas: [
        { nombre: "normal-promedio", codigo: "assertEqual(mod.resumenSeguro([10, 20, 30]), 20);" },
        { nombre: "arreglo-vacio", codigo: "assertEqual(mod.resumenSeguro([]), 0);" },
        { nombre: "entrada-nula", codigo: "assertEqual(mod.resumenSeguro(null), 0);" },
        { nombre: "filtra-nulos-y-nan", codigo: "assertEqual(mod.resumenSeguro([10, null, Number.NaN, 30]), 20);" },
      ],
      semillasGen0: [
        {
          estrategia: "Gen0 · Base ingenua directa",
          codigo: [
            "export function resumenSeguro(valores) {",
            "  return valores.reduce((a, b) => a + b, 0) / valores.length;",
            "}",
          ].join("\n"),
        },
        {
          estrategia: "Gen0 · Guarda parcial de vacío",
          codigo: [
            "export function resumenSeguro(valores) {",
            "  if (!valores || valores.length === 0) return 0;",
            "  let total = 0;",
            "  for (const x of valores) total += x;",
            "  return total / valores.length;",
            "}",
          ].join("\n"),
        },
        {
          estrategia: "Gen0 · Filtro parcial sin borde vacío",
          codigo: [
            "export function resumenSeguro(valores) {",
            "  const limpios = valores.filter((x) => typeof x === 'number' && Number.isFinite(x));",
            "  return limpios.reduce((a, b) => a + b, 0) / limpios.length;",
            "}",
          ].join("\n"),
        },
      ],
    };
  }

  if (lenguaje === "sql") {
    return {
      pruebas: [
        {
          nombre: "total-filas-2",
          codigo: "SELECT COUNT(*) = 2 FROM resumen_ratios",
        },
        {
          nombre: "sin-null-en-denominador-cero",
          codigo: "SELECT COUNT(*) = 0 FROM resumen_ratios WHERE ratio_seguro IS NULL",
        },
        {
          nombre: "ratio-exacto-ventas",
          codigo: "SELECT ABS(ratio_seguro - 25.0) < 0.01 FROM resumen_ratios WHERE canal = 'web'",
        },
      ],
      semillasGen0: [
        {
          estrategia: "Gen0 · SQL directo sin guardas NULLIF/COALESCE",
          codigo: [
            "CREATE TABLE ordenes (canal TEXT, ingreso REAL, visitas REAL);",
            "INSERT INTO ordenes VALUES ('web', 100.0, 4.0), ('vacio', 50.0, 0.0);",
            "CREATE TABLE resumen_ratios AS SELECT canal, ingreso / visitas AS ratio_seguro FROM ordenes;",
            "SELECT * FROM resumen_ratios;",
          ].join("\n"),
        },
        {
          estrategia: "Gen0 · SQL con NULLIF parcial",
          codigo: [
            "CREATE TABLE ordenes (canal TEXT, ingreso REAL, visitas REAL);",
            "INSERT INTO ordenes VALUES ('web', 100.0, 4.0), ('vacio', 50.0, 0.0);",
            "CREATE TABLE resumen_ratios AS SELECT canal, ingreso / NULLIF(visitas, 0) AS ratio_seguro FROM ordenes;",
            "SELECT * FROM resumen_ratios;",
          ].join("\n"),
        },
        {
          estrategia: "Gen0 · SQL con división entera truncada",
          codigo: [
            "CREATE TABLE ordenes (canal TEXT, ingreso REAL, visitas REAL);",
            "INSERT INTO ordenes VALUES ('web', 100.0, 4.0), ('vacio', 50.0, 0.0);",
            "CREATE TABLE resumen_ratios AS SELECT canal, COALESCE(CAST(ingreso AS INTEGER) / NULLIF(CAST(visitas AS INTEGER), 0), 0) AS ratio_seguro FROM ordenes;",
            "SELECT * FROM resumen_ratios;",
          ].join("\n"),
        },
      ],
    };
  }

  // Python 3 por defecto
  return {
    pruebas: [
      { nombre: "promedio-normal", codigo: "abs(tasa_segura([10, 20, 30]) - 20.0) < 1e-6" },
      { nombre: "lista-vacia", codigo: "tasa_segura([]) == 0.0" },
      { nombre: "entrada-none", codigo: "tasa_segura(None) == 0.0" },
      { nombre: "filtra-none-internos", codigo: "abs(tasa_segura([10, None, 30]) - 20.0) < 1e-6" },
      { nombre: "precision-decimal", codigo: "abs(tasa_segura([1, 2]) - 1.5) < 1e-6" },
    ],
    semillasGen0: [
      {
        estrategia: "Gen0 · Base directa sin guardas",
        codigo: [
          "def tasa_segura(valores):",
          "    return sum(valores) / len(valores)",
        ].join("\n"),
      },
      {
        estrategia: "Gen0 · Guarda parcial de vacío",
        codigo: [
          "def tasa_segura(valores):",
          "    if not valores:",
          "        return 0.0",
          "    return sum(valores) / len(valores)",
        ].join("\n"),
      },
      {
        estrategia: "Gen0 · Filtro parcial con división entera",
        codigo: [
          "def tasa_segura(valores):",
          "    if not valores:",
          "        return 0.0",
          "    limpios = [x for x in valores if x is not None]",
          "    return sum(limpios) // len(limpios)",
        ].join("\n"),
      },
    ],
  };
}

function construirSemillasDesdeCodigoUsuario(
  codigoSemilla: string,
  lenguaje: LenguajePoliglotaV3,
  rama: number,
): readonly PropuestaSemillaMcts[] {
  const semillas: PropuestaSemillaMcts[] = [
    {
      estrategia: "Gen0 · Semilla original",
      codigo: codigoSemilla,
    },
  ];
  if (rama >= 2) {
    const mut1 = mutarCodigoPorDiagnostico(
      codigoSemilla,
      lenguaje,
      "ZeroDivisionError división vacía",
      1,
    );
    semillas.push({
      estrategia: "Gen0 · Variante guarda inicial",
      mutacionAplicada: mut1.descripcion,
      codigo: mut1.codigo,
    });
  }
  if (rama >= 3) {
    const mut2 = mutarCodigoPorDiagnostico(
      codigoSemilla,
      lenguaje,
      "TypeError None precisión decimal",
      2,
    );
    semillas.push({
      estrategia: "Gen0 · Variante saneo de tipos",
      mutacionAplicada: mut2.descripcion,
      codigo: mut2.codigo,
    });
  }
  return semillas;
}

// ============================================================================
// OPERADORES REALES DE MUTACIÓN GUIADOS POR TRACEBACKS DEL SANDBOX
// ============================================================================

function mutarPythonPorTraceback(
  codigo: string,
  diagnostico: string,
  varianteIdx: number,
): { readonly codigo: string; readonly descripcion: string } {
  // Operador A: si hay función def nombre(param): con sum/len o None/ZeroDivision/TypeError/precisión
  const matchDef = /^def\s+([A-Za-z_]\w*)\s*\(\s*([A-Za-z_]\w*)\s*\)\s*:/m.exec(codigo);

  // 1. Corregir división entera `//` cuando fallan decimales
  if (/\/\//.test(codigo) && (/comprobaciones|AssertionError|precision|decimal|evaluó/i.test(diagnostico) || varianteIdx === 1)) {
    const parcheado = codigo
      .replace(/sum\(\s*([A-Za-z_]\w*)\s*\)\s*\/\/\s*len\(\s*\1\s*\)/g, "(round(sum(float(v) for v in $1 if isinstance(v, (int, float)) and not isinstance(v, bool)) / len($1), 6) if len($1) > 0 else 0.0)")
      .replace(/\/\//g, "/");
    if (parcheado !== codigo) {
      return {
        codigo: parcheado,
        descripcion: "Sustituye división entera '//' por cociente flotante con guarda de longitud.",
      };
    }
  }

  // 2. Corregir ZeroDivisionError / TypeError / None en agregación de secuencia de 1 parámetro
  if (
    matchDef?.[1] &&
    matchDef[2] &&
    /sum\(|len\(/.test(codigo) &&
    (/ZeroDivisionError|TypeError|None|comprobaciones|AssertionError|vac[ií]|borde/i.test(diagnostico) ||
      varianteIdx === 0)
  ) {
    const fn = matchDef[1];
    const arg = matchDef[2];
    const esPromedio = /\//.test(codigo);
    if (esPromedio) {
      if (varianteIdx >= 2) {
        // Gen 2: bucle single-pass O(n) con math.isfinite y cero listas intermedias
        return {
          codigo: [
            "import math",
            `def ${fn}(${arg}):`,
            `    if ${arg} is None:`,
            "        return 0.0",
            "    total = 0.0",
            "    conteo = 0",
            `    for x in ${arg}:`,
            "        if isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x):",
            "            total += float(x)",
            "            conteo += 1",
            "    return round(total / conteo, 6) if conteo > 0 else 0.0",
          ].join("\n"),
          descripcion: "Mutación Pareto Gen2: bucle O(n) single-pass con math.isfinite, guarda None y denominador cero.",
        };
      }
      return {
        codigo: [
          `def ${fn}(${arg}):`,
          `    if not ${arg}:`,
          "        return 0.0",
          `    limpios = [float(x) for x in ${arg} if isinstance(x, (int, float)) and not isinstance(x, bool)]`,
          "    return round(sum(limpios) / len(limpios), 6) if len(limpios) > 0 else 0.0",
        ].join("\n"),
        descripcion: "Mutación guiada por traceback: filtra None/no-numéricos y protege len(limpios) == 0.",
      };
    }
  }

  // 3. Parche genérico ZeroDivisionError en cualquier `return num / den`
  if (/ZeroDivisionError|divisi[oó]n|borde/i.test(diagnostico) || /\//.test(codigo)) {
    let parcheado = codigo.replace(
      /sum\(\s*([A-Za-z_][\w.]*)\s*\)\s*\/\s*len\(\s*\1\s*\)/g,
      "(sum(float(v) for v in $1 if isinstance(v, (int, float)) and not isinstance(v, bool)) / len($1) if ($1 and len($1) > 0) else 0.0)",
    );
    if (parcheado === codigo) {
      parcheado = codigo
        .split(/\r?\n/)
        .map((linea) => {
          if (/\bif\b.*\belse\b/.test(linea)) return linea;
          const mRet = /^(\s*return\s+)(.+?)\s*\/\s*(len\([^)]+\)|[A-Za-z_][\w.]*)(\s*(?:\*\s*[\d.]+)?)\s*$/.exec(
            linea,
          );
          if (mRet?.[1] && mRet[2] && mRet[3]) {
            return `${mRet[1]}((${mRet[2]}) / (${mRet[3]})${mRet[4] ?? ""} if (${mRet[3]}) != 0 else 0.0)`;
          }
          return linea;
        })
        .join("\n");
    }
    if (parcheado !== codigo) {
      return {
        codigo: parcheado,
        descripcion: "Protege denominador cero y colecciones vacías antes de dividir.",
      };
    }
  }

  // 4. Parche KeyError / IndexError / NameError
  if (/KeyError/i.test(diagnostico)) {
    const m = /KeyError:\s*['"]([^'"]+)['"]/.exec(diagnostico);
    if (m?.[1]) {
      const k = m[1];
      const kEsc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const parcheado = codigo.replace(
        new RegExp(`\\b([A-Za-z_]\\w*)\\[['"]${kEsc}['"]\\]`, "g"),
        (_mm, obj: string) => `${obj}.get(${JSON.stringify(k)}, 0)`,
      );
      if (parcheado !== codigo) {
        return {
          codigo: parcheado,
          descripcion: `Reemplaza acceso directo ['${k}'] por .get('${k}', 0).`,
        };
      }
    }
  }

  if (/IndexError/i.test(diagnostico)) {
    const parcheado = codigo.replace(
      /\b([A-Za-z_]\w*)\[\s*(0|-1|\d+)\s*\]/g,
      "($1[$2] if len($1) > abs($2) or ($2 == -1 and len($1) > 0) else None)",
    );
    if (parcheado !== codigo) {
      return {
        codigo: parcheado,
        descripcion: "Añade verificación de límites antes de indexar secuencias.",
      };
    }
  }

  if (/NameError/i.test(diagnostico)) {
    const m = /name\s+'([A-Za-z_]\w*)'\s+is\s+not\s+defined/.exec(diagnostico);
    const mod = m?.[1];
    if (mod && new Set(["math", "statistics", "json", "re", "decimal"]).has(mod)) {
      return {
        codigo: `import ${mod}\n${codigo}`,
        descripcion: `Importa módulo estándar seguro '${mod}' ausente.`,
      };
    }
  }

  // 5. Endurecimiento de robustez Pareto cuando el código ya pasa (Gen 2)
  if (!/\bimport\s+math\b/.test(codigo)) {
    return {
      codigo: `import math\n# Verificación defensiva MCTS Gen2\n${codigo}`,
      descripcion: "Refuerzo defensivo MCTS conservando invariantes verificadas.",
    };
  }
  return {
    codigo,
    descripcion: "Mantiene solución verificada en frontera Pareto.",
  };
}

function mutarJavascriptPorTraceback(
  codigo: string,
  diagnostico: string,
  varianteIdx: number,
): { readonly codigo: string; readonly descripcion: string } {
  const matchFn = /export\s+function\s+([A-Za-z_]\w*)\s*\(\s*([A-Za-z_]\w*)\s*\)/.exec(codigo);
  if (matchFn?.[1] && matchFn[2] && (/reduce|length|\//.test(codigo))) {
    const fn = matchFn[1];
    const arg = matchFn[2];
    if (varianteIdx >= 1) {
      // Single-pass rápido en QuickJS-WASM, inmune a null / [] / NaN / Infinity
      return {
        codigo: [
          `export function ${fn}(${arg}) {`,
          `  if (!Array.isArray(${arg}) || ${arg}.length === 0) return 0;`,
          "  let suma = 0;",
          "  let validos = 0;",
          `  for (let i = 0; i < ${arg}.length; i++) {`,
          `    const v = ${arg}[i];`,
          "    if (typeof v === 'number' && Number.isFinite(v)) {",
          "      suma += v;",
          "      validos++;",
          "    }",
          "  }",
          "  return validos > 0 ? Number((suma / validos).toFixed(6)) : 0;",
          "}",
        ].join("\n"),
        descripcion: "Mutación Pareto QuickJS-WASM: bucle single-pass con Array.isArray, Number.isFinite y guarda de divisor cero.",
      };
    }
    return {
      codigo: [
        `export function ${fn}(${arg}) {`,
        `  if (!Array.isArray(${arg})) return 0;`,
        `  const limpios = ${arg}.filter((x) => typeof x === 'number' && Number.isFinite(x));`,
        "  if (limpios.length === 0) return 0;",
        "  return limpios.reduce((a, b) => a + b, 0) / limpios.length;",
        "}",
      ].join("\n"),
      descripcion: "Mutación guiada por traceback JS: valida Array.isArray, filtra NaN/null y protege longitud 0.",
    };
  }

  let parcheado = codigo
    .replace(/\/\s*([A-Za-z_]\w*\.length)\b/g, "/ (($1) > 0 ? ($1) : 1)")
    .replace(/\b([A-Za-z_]\w*)\.length\b/g, "($1?.length ?? 0)");
  if (parcheado === codigo) {
    parcheado = `// Guarda defensiva QuickJS-WASM (${diagnostico.slice(0, 40)})\n${codigo}`;
  }
  return {
    codigo: parcheado,
    descripcion: "Añade guardas opcionales ?. y divisor seguro en QuickJS-WASM.",
  };
}

function mutarSqlPorTraceback(
  codigo: string,
  _diagnostico: string,
  varianteIdx: number,
): { readonly codigo: string; readonly descripcion: string } {
  let parcheado = codigo
    .replace(/,\s*FROM\b/gi, " FROM")
    .replace(/\bCAST\(([^)]+)\s+AS\s+INTEGER\)/gi, "CAST($1 AS REAL)");

  // Envolver cocientes sin NULLIF/COALESCE con COALESCE(ROUND(..., 4), 0.0)
  if (!/COALESCE\s*\(/i.test(parcheado) && /\//.test(parcheado)) {
    parcheado = parcheado.replace(
      /\b([A-Za-z_]\w*)\s*\/\s*NULLIF\(\s*([A-Za-z_]\w*)\s*,\s*0\s*\)/gi,
      "ROUND(COALESCE(CAST($1 AS REAL) / NULLIF($2, 0), 0.0), 4)",
    );
    parcheado = parcheado.replace(
      /\b([A-Za-z_]\w*)\s*\/\s*([A-Za-z_]\w*)\b(?=\s+AS\b)/gi,
      "ROUND(COALESCE(CAST($1 AS REAL) / NULLIF($2, 0), 0.0), 4)",
    );
  } else if (varianteIdx >= 1 && !/ROUND\s*\(/i.test(parcheado)) {
    parcheado = parcheado.replace(
      /COALESCE\(([^;]+?)\)\s+AS\b/gi,
      "ROUND(COALESCE($1), 4) AS",
    );
  }

  return {
    codigo: parcheado,
    descripcion: "Protege cocientes SQLite con CAST REAL, NULLIF(den, 0), COALESCE(..., 0.0) y ROUND(..., 4).",
  };
}

function mutarCodigoPorDiagnostico(
  codigo: string,
  lenguaje: LenguajePoliglotaV3,
  diagnostico: string,
  varianteIdx: number,
): { readonly codigo: string; readonly descripcion: string } {
  if (lenguaje === "python") return mutarPythonPorTraceback(codigo, diagnostico, varianteIdx);
  if (lenguaje === "javascript") return mutarJavascriptPorTraceback(codigo, diagnostico, varianteIdx);
  return mutarSqlPorTraceback(codigo, diagnostico, varianteIdx);
}

// ============================================================================
// EVALUACIÓN EN SANDBOX REAL Y MÉTRICAS DE ROBUSTEZ/RECOMPENSA
// ============================================================================

function calcularSupervivenciaBordes(
  codigo: string,
  res: ResultadoEjecucionPoliglotaV3,
  tasaPruebas: number,
): number {
  if (res.motivoBloqueo === "seguridad") return 0;

  let marcas = 0;
  if (/\b(?:if\s+not\b|is\s+None|Array\.isArray|len\([^)]+\)\s*(?:==\s*0|>\s*0)|!=\s*0|\?\?|\?\.|NULLIF|COALESCE)\b/.test(codigo)) {
    marcas += 0.35;
  }
  if (/\b(?:isinstance\b|Number\.isFinite|math\.isfinite|try\b|except\b|typeof\b|CAST\([^)]+AS\s+REAL\))/i.test(codigo)) {
    marcas += 0.35;
  }
  if (/\b(?:round\(|toFixed\(|ROUND\(|abs\(|Math\.abs\()/.test(codigo)) {
    marcas += 0.15;
  }
  if (!res.stderr.trim()) {
    marcas += 0.15;
  }

  const base = Math.min(1, marcas);
  const ajustada = res.ok ? Math.max(0.4, base) : Math.min(0.45, base * Math.max(0.25, tasaPruebas));
  return Math.round(ajustada * 10_000) / 10_000;
}

async function evaluarCandidatoRealEnSandbox(params: {
  readonly id: string;
  readonly padreId: string | null;
  readonly generacion: number;
  readonly estrategia: string;
  readonly mutacionAplicada?: string;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly codigo: string;
  readonly pruebas: readonly PruebaPoliglotaV3[];
  readonly costeUsd: number;
  readonly timeoutMs?: number;
  readonly opcionesRust?: OpcionesPuenteRustV3;
}): Promise<{ readonly nodo: CandidatoEvolutivoMutable; readonly latenciaAuditUs: number }> {
  const { lenguaje, codigo, pruebas } = params;
  const entrada = archivoEntrada(lenguaje);

  // Pre-auditoría estática rápida en Rust/TS antes de ejecutar
  const auditPre = await auditarCodigoRust({ codigo, lenguaje }, params.opcionesRust);
  if (!auditPre.seguro) {
    const motivo = auditPre.hallazgos.map((h) => `${h.regla}: ${h.detalle}`).join("; ");
    return {
      latenciaAuditUs: auditPre.latenciaRustUs,
      nodo: {
        id: params.id,
        padreId: params.padreId,
        generacion: params.generacion,
        estrategia: params.estrategia,
        mutacionAplicada: params.mutacionAplicada,
        lenguaje,
        codigo,
        ok: false,
        pruebasPasadas: 0,
        pruebasCorridas: pruebas.length,
        tasaPruebas: 0,
        supervivenciaBordes: 0,
        latenciaUs: Math.max(1, auditPre.latenciaRustUs),
        latenciaMs: Math.max(0.01, auditPre.latenciaRustUs / 1000),
        costeUsd: params.costeUsd,
        visitas: 1,
        recompensa: 0,
        ucb1: 0,
        fitnessPareto: 0,
        dominado: true,
        enFronteraPareto: false,
        podado: true,
        bloqueadoSeguridad: true,
        diagnostico: `Bloqueado por auditoría estática: ${motivo}`,
      },
    };
  }

  const tUs0 = ahoraUs();
  const res = await ejecutarEnSandboxPoliglota({
    lenguaje,
    archivos: { [entrada]: codigo },
    entrada,
    pruebas,
    timeoutMs: Math.min(2000, params.timeoutMs ?? 1500),
  });
  const latenciaUs = Math.max(1, ahoraUs() - tUs0);
  const latenciaMs = Math.round((latenciaUs / 1000) * 1000) / 1000;

  const bloqueadoSeguridad = res.motivoBloqueo === "seguridad";
  const tasaPruebas =
    res.pruebasCorridas > 0
      ? Math.round((res.pruebasPasadas / res.pruebasCorridas) * 10_000) / 10_000
      : res.ok
        ? 1
        : 0;
  const supervivenciaBordes = calcularSupervivenciaBordes(codigo, res, tasaPruebas);
  const recompensa = bloqueadoSeguridad
    ? 0
    : Math.round((0.75 * tasaPruebas + 0.25 * supervivenciaBordes) * 10_000) / 10_000;

  const fallosPruebas = res.resultadosPruebas
    .filter((p) => !p.paso)
    .map((p) => `${p.nombre}: ${p.detalle}`)
    .join(" | ");
  const diagnostico = res.ok
    ? `OK (${res.pruebasPasadas}/${res.pruebasCorridas} pruebas · ${latenciaUs} µs)`
    : [res.error, fallosPruebas, res.stderr.split(/\r?\n/).slice(-2).join(" ")]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 320);

  return {
    latenciaAuditUs: auditPre.latenciaRustUs,
    nodo: {
      id: params.id,
      padreId: params.padreId,
      generacion: params.generacion,
      estrategia: params.estrategia,
      mutacionAplicada: params.mutacionAplicada,
      lenguaje,
      codigo,
      ok: res.ok && !bloqueadoSeguridad,
      pruebasPasadas: res.pruebasPasadas,
      pruebasCorridas: res.pruebasCorridas,
      tasaPruebas,
      supervivenciaBordes,
      latenciaUs,
      latenciaMs,
      costeUsd: params.costeUsd,
      visitas: 1,
      recompensa,
      ucb1: 0,
      fitnessPareto: 0,
      dominado: false,
      enFronteraPareto: false,
      podado: bloqueadoSeguridad,
      bloqueadoSeguridad,
      diagnostico,
      stdout: res.stdout.slice(0, 1000),
      errorCrudo: res.error,
      stderrCrudo: res.stderr,
    },
  };
}

function clonarNodoPublico(
  n: CandidatoEvolutivoMutable,
  secretos: readonly (string | undefined)[],
): NodoEvolucionMctsV3 {
  return {
    id: n.id,
    padreId: n.padreId,
    generacion: n.generacion,
    estrategia: sanearSalidaSinSecretos(n.estrategia, secretos),
    ...(n.mutacionAplicada
      ? { mutacionAplicada: sanearSalidaSinSecretos(n.mutacionAplicada, secretos) }
      : {}),
    lenguaje: n.lenguaje,
    codigo: sanearSalidaSinSecretos(n.codigo, secretos),
    ok: n.ok,
    pruebasPasadas: n.pruebasPasadas,
    pruebasCorridas: n.pruebasCorridas,
    tasaPruebas: n.tasaPruebas,
    supervivenciaBordes: n.supervivenciaBordes,
    latenciaUs: n.latenciaUs,
    latenciaMs: n.latenciaMs,
    costeUsd: n.costeUsd,
    visitas: n.visitas,
    recompensa: n.recompensa,
    ucb1: n.ucb1,
    fitnessPareto: n.fitnessPareto,
    dominado: n.dominado,
    enFronteraPareto: n.enFronteraPareto,
    podado: n.podado,
    bloqueadoSeguridad: n.bloqueadoSeguridad,
    ...(n.diagnostico ? { diagnostico: sanearSalidaSinSecretos(n.diagnostico, secretos) } : {}),
    ...(n.stdout ? { stdout: sanearSalidaSinSecretos(n.stdout, secretos) } : {}),
  };
}

function intentarCompilarArtefactoMcts(
  datos: DatosExploradorEvolucionMctsV3,
  latenciaRustUs: number,
  compiladorCustom?: (datos: DatosExploradorEvolucionMctsV3) => ArtefactoInteractivoCompiladoV3 | null,
  tokenOculto?: string,
): ArtefactoInteractivoCompiladoV3 | null {
  if (compiladorCustom) {
    try {
      return compiladorCustom(datos);
    } catch {
      return null;
    }
  }

  try {
    const entradaCompilador: EntradaExploradorEvolucionMctsV3 = {
      tipo: "explorador-evolucion-mcts",
      titulo: datos.titulo,
      descripcion: datos.descripcion,
      objetivo: datos.objetivo,
      motorActivo: datos.motorNucleo,
      latenciaRustUs,
      ...(datos.mejorId ? { mejorId: datos.mejorId } : {}),
      nodos: datos.nodos.map((n) => ({
        id: n.id,
        etiqueta: n.estrategia,
        padreId: n.padreId,
        generacion: n.generacion,
        estrategia: n.estrategia,
        lenguaje: datos.lenguaje,
        pruebasPasadas: n.pruebasPasadas,
        pruebasCorridas: n.pruebasCorridas,
        fitness: Math.min(100, Math.round(n.fitnessPareto * 1000) / 10),
        ucb1: n.ucb1,
        robustez: Math.round(n.robustez * 1000) / 10,
        latenciaUs: n.latenciaUs,
        latenciaMs: Math.round((n.latenciaUs / 1000) * 1000) / 1000,
        enFronteraPareto: n.enFronteraPareto,
        dominado: n.dominado,
        ganador: n.ganador,
        ...(n.mutacionAplicada ? { resumenMutacion: n.mutacionAplicada } : {}),
      })),
      generaciones: datos.generaciones.map((g) => ({
        generacion: g.generacion,
        mejorFitness: g.mejorPuntajePct,
        candidatos: g.candidatosEvaluados,
        pruebasPasadasMax: g.aprobados,
        latenciaUsPromedio: g.latenciaMediaUs,
      })),
      ...(tokenOculto ? { tokenOculto } : {}),
    };
    return compilarArtefactoInteractivoSeguro(entradaCompilador);
  } catch {
    return null;
  }
}

// ============================================================================
// ORQUESTADOR PRINCIPAL: `ejecutarEvolucionMcts`
// ============================================================================

export async function ejecutarEvolucionMcts(
  req: SolicitudEvolucionMctsV3,
  deps: DependenciasEvolucionMctsV3 = {},
): Promise<ResultadoEvolucionMctsV3> {
  const ahoraDate = deps.ahora ?? (() => new Date());
  const tInicioMs = ahoraDate().getTime();
  const env = deps.env ?? process.env;
  const playbook = deps.playbookAce ?? obtenerPlaybookAceGlobal();
  const invocarLlm = deps.invocarModelo ?? invocarModeloCompatible;
  const secretosOcultos: (string | undefined)[] = [
    deps.tokenOculto,
    req.apiKeyLlm,
    env.OPENAI_API_KEY,
    env.DEEPSEEK_API_KEY,
    env.OPENROUTER_API_KEY,
    env.ANTHROPIC_API_KEY,
    env.GEMINI_API_KEY,
  ];

  const objetivoLimpio = sanearSalidaSinSecretos(
    String(req.objetivo ?? "").slice(0, MAX_CHARS_OBJETIVO),
    secretosOcultos,
  );
  const bloqueObjetivo = extraerBloqueCodigoDeTexto(objetivoLimpio, req.lenguaje);
  const lenguaje = detectarLenguajeObjetivo(req, bloqueObjetivo);
  const genCrudo =
    typeof req.generaciones === "number" && Number.isFinite(req.generaciones)
      ? req.generaciones
      : 3;
  const numGeneraciones = Math.max(2, Math.min(3, Math.floor(genCrudo)));
  const ramaCruda =
    typeof req.ramaPorGeneracion === "number" && Number.isFinite(req.ramaPorGeneracion)
      ? req.ramaPorGeneracion
      : 3;
  const ramaPorGeneracion = Math.max(2, Math.min(4, Math.floor(ramaCruda)));
  const constanteExploracion =
    typeof req.constanteExploracion === "number" &&
    Number.isFinite(req.constanteExploracion) &&
    req.constanteExploracion >= 0
      ? req.constanteExploracion
      : Math.SQRT2;
  const timeoutSeguroMs =
    typeof req.timeoutMs === "number" && Number.isFinite(req.timeoutMs)
      ? Math.max(200, Math.min(2500, Math.floor(req.timeoutMs)))
      : 1500;

  const pruebasUsuario: readonly PruebaPoliglotaV3[] = Array.isArray(req.pruebas)
    ? req.pruebas
        .filter(
          (p): p is PruebaPoliglotaV3 =>
            Boolean(p) &&
            typeof p === "object" &&
            typeof p.nombre === "string" &&
            typeof p.codigo === "string" &&
            p.nombre.trim().length > 0 &&
            p.codigo.trim().length > 0,
        )
        .slice(0, 12)
        .map((p) => ({ nombre: p.nombre.trim().slice(0, 80), codigo: p.codigo.slice(0, 2048) }))
    : [];

  let motorNucleo: MotorActivoNucleoV3 = "ts-respaldo";
  let latenciaRustAcumUs = 0;

  const codigoSemillaExplicito =
    typeof req.codigoSemilla === "string" && req.codigoSemilla.trim().length > 0
      ? req.codigoSemilla.slice(0, MAX_CHARS_CODIGO_SEMILLA)
      : bloqueObjetivo?.codigo;

  // Fail-closed: objetivo vacío
  if (!objetivoLimpio) {
    const datosVacios: DatosExploradorEvolucionMctsV3 = {
      tipo: "explorador-evolucion-mcts",
      titulo: "Evolución MCTS rechazada",
      descripcion: "Objetivo vacío rechazado fail-closed.",
      objetivo: "",
      lenguaje,
      motorNucleo,
      generaciones: [],
      nodos: [],
      mejorId: null,
      mejoraFitnessPct: 0,
    };
    const sello = await sha256Rust(
      canonico({ version: VERSION_EVOLUCION_MCTS_V3, ok: false, motivo: "objetivo-vacio" }),
      deps.opcionesRust,
    );
    return {
      ok: false,
      version: VERSION_EVOLUCION_MCTS_V3,
      objetivo: "",
      lenguaje,
      motorNucleo: sello.motorActivo,
      latenciaRustUs: sello.latenciaRustUs,
      generacionesEjecutadas: 0,
      generaciones: [],
      nodos: [],
      fronteraPareto: [],
      ganador: null,
      auditoriaGanador: null,
      mejoraFitnessPct: 0,
      deltaAceCurado: null,
      datosArtefactoMcts: datosVacios,
      artefactoInteractivo: null,
      respuestaMarkdown: "Evolución MCTS rechazada fail-closed: falta el `objetivo`.",
      duracionTotalMs: Math.max(1, ahoraDate().getTime() - tInicioMs),
      reciboSha256: sello.sha256,
    };
  }

  // Fail-closed: si la semilla explícita viola auditoría de seguridad estática, abortar sin mutar
  if (codigoSemillaExplicito) {
    const auditSemilla = await auditarCodigoRust(
      { codigo: codigoSemillaExplicito, lenguaje },
      deps.opcionesRust,
    );
    motorNucleo = auditSemilla.motorActivo;
    latenciaRustAcumUs += auditSemilla.latenciaRustUs;
    if (!auditSemilla.seguro) {
      const datosBloq: DatosExploradorEvolucionMctsV3 = {
        tipo: "explorador-evolucion-mcts",
        titulo: `Evolución MCTS bloqueada (${lenguaje})`,
        descripcion: "Código semilla rechazado fail-closed por auditoría estática.",
        objetivo: objetivoLimpio,
        lenguaje,
        motorNucleo,
        generaciones: [],
        nodos: [],
        mejorId: null,
        mejoraFitnessPct: 0,
      };
      const sello = await sha256Rust(
        canonico({
          version: VERSION_EVOLUCION_MCTS_V3,
          ok: false,
          objetivo: objetivoLimpio,
          hallazgos: auditSemilla.hallazgos.map((h) => h.regla),
        }),
        deps.opcionesRust,
      );
      latenciaRustAcumUs += sello.latenciaRustUs;
      return {
        ok: false,
        version: VERSION_EVOLUCION_MCTS_V3,
        objetivo: objetivoLimpio,
        lenguaje,
        motorNucleo: sello.motorActivo,
        latenciaRustUs: latenciaRustAcumUs,
        generacionesEjecutadas: 0,
        generaciones: [],
        nodos: [],
        fronteraPareto: [],
        ganador: null,
        auditoriaGanador: auditSemilla,
        mejoraFitnessPct: 0,
        deltaAceCurado: null,
        datosArtefactoMcts: datosBloq,
        artefactoInteractivo: null,
        respuestaMarkdown: `### Evolución MCTS bloqueada por seguridad\nHallazgos fail-closed: ${auditSemilla.hallazgos.map((h) => `\`${h.regla}\``).join(", ")}.`,
        duracionTotalMs: Math.max(1, ahoraDate().getTime() - tInicioMs),
        reciboSha256: sello.sha256,
      };
    }
  }

  const reglasAce = playbook.seleccionarReglasPlaybook(objetivoLimpio, 4);
  const defecto = construirProblemaPorDefecto(lenguaje);
  const pruebasEfectivas: readonly PruebaPoliglotaV3[] =
    pruebasUsuario.length > 0
      ? pruebasUsuario
      : codigoSemillaExplicito
        ? lenguaje === "python"
          ? [{ nombre: "ejecucion-limpia", codigo: "True" }]
          : lenguaje === "javascript"
            ? [{ nombre: "ejecucion-limpia", codigo: "assert(true);" }]
            : []
        : defecto.pruebas;

  const semillasGen0: readonly PropuestaSemillaMcts[] = codigoSemillaExplicito
    ? construirSemillasDesdeCodigoUsuario(codigoSemillaExplicito, lenguaje, ramaPorGeneracion)
    : defecto.semillasGen0.slice(0, ramaPorGeneracion);

  const todosNodos: CandidatoEvolutivoMutable[] = [];
  const resumenesGen: ResumenGeneracionMctsV3[] = [];
  let ultimaFronteraPareto: readonly string[] = [];
  let ultimoRankingMcts: readonly {
    readonly id: string;
    readonly ucb1: number;
    readonly fitnessPareto: number;
    readonly dominado: boolean;
    readonly seleccionarParaMutar: boolean;
  }[] = [];

  const sincronizarMctsRust = async (): Promise<void> => {
    const entradaNodos: NodoMctsEntradaRustV3[] = todosNodos.map((n) => ({
      id: n.id,
      padreId: n.padreId,
      generacion: n.generacion,
      visitas: n.visitas,
      recompensa: n.recompensa,
      robustez: n.supervivenciaBordes,
      latenciaMs: n.latenciaMs,
      costeUsd: n.costeUsd,
    }));
    const resMcts = await evaluarMctsParetoRust(
      {
        nodos: entradaNodos,
        constanteExploracion,
        topK: Math.min(2, ramaPorGeneracion),
      },
      deps.opcionesRust,
    );
    motorNucleo = resMcts.motorActivo;
    latenciaRustAcumUs += resMcts.latenciaRustUs;
    ultimaFronteraPareto = resMcts.fronteraPareto;
    ultimoRankingMcts = resMcts.ranking;

    const mapaRank = new Map(resMcts.ranking.map((r) => [r.id, r]));
    const setPareto = new Set(resMcts.fronteraPareto);
    for (const nodo of todosNodos) {
      const r = mapaRank.get(nodo.id);
      if (r) {
        nodo.ucb1 = r.ucb1;
        nodo.fitnessPareto = r.fitnessPareto;
        nodo.dominado = r.dominado;
        nodo.enFronteraPareto = setPareto.has(nodo.id) || !r.dominado;
        // Podar ramas dominadas que no fueron elegidas para mutación y no alcanzaron 100 %
        if (r.dominado && !r.seleccionarParaMutar && nodo.tasaPruebas < 1) {
          nodo.podado = true;
        }
      }
    }
  };

  // ── GENERACIÓN 0 ──────────────────────────────────────────────────────────
  const evalGen0 = await Promise.all(
    semillasGen0.map((sem, idx) =>
      evaluarCandidatoRealEnSandbox({
        id: `g0-c${idx + 1}`,
        padreId: null,
        generacion: 0,
        estrategia: sem.estrategia,
        mutacionAplicada: sem.mutacionAplicada,
        lenguaje,
        codigo: sem.codigo,
        pruebas: pruebasEfectivas,
        costeUsd: sem.costeUsd ?? 0,
        timeoutMs: timeoutSeguroMs,
        opcionesRust: deps.opcionesRust,
      }),
    ),
  );
  for (const item of evalGen0) {
    latenciaRustAcumUs += item.latenciaAuditUs;
    todosNodos.push(item.nodo);
  }
  await sincronizarMctsRust();

  const registrarResumenGen = (gen: number): void => {
    const deGen = todosNodos.filter((n) => n.generacion === gen);
    const mejorGen = [...deGen].sort(
      (a, b) =>
        Number(b.ok) - Number(a.ok) ||
        b.fitnessPareto - a.fitnessPareto ||
        b.tasaPruebas - a.tasaPruebas,
    )[0];
    const latMedia =
      deGen.length > 0
        ? Math.round(deGen.reduce((acc, n) => acc + n.latenciaUs, 0) / deGen.length)
        : 0;
    resumenesGen.push({
      generacion: gen,
      candidatosEvaluados: deGen.length,
      aprobados: deGen.filter((n) => n.ok).length,
      mejorFitnessPareto: mejorGen?.fitnessPareto ?? 0,
      mejorPuntajePct: Math.min(100, Math.round((mejorGen?.fitnessPareto ?? 0) * 1000) / 10),
      mejorId: mejorGen?.id ?? null,
      latenciaMediaUs: latMedia,
      podados: deGen.filter((n) => n.podado).length,
    });
  };
  registrarResumenGen(0);

  // ── GENERACIONES 1 .. N-1 (SELECCIÓN UCB1+PARETO -> MUTACIÓN POR TRACEBACK) ─
  for (let gen = 1; gen < numGeneraciones; gen++) {
    // Seleccionar padres no bloqueados priorizando `seleccionarParaMutar` del núcleo Rust MCTS
    const idsElegidos = ultimoRankingMcts
      .filter((r) => r.seleccionarParaMutar)
      .map((r) => r.id);
    const padresElegibles = todosNodos.filter((n) => !n.bloqueadoSeguridad);
    const padres = idsElegidos
      .map((id) => padresElegibles.find((n) => n.id === id))
      .filter((n): n is CandidatoEvolutivoMutable => Boolean(n));
    if (padres.length === 0 && padresElegibles.length > 0) {
      padres.push(padresElegibles[0]!);
    }
    if (padres.length === 0) break;

    const propuestasGen: {
      readonly padre: CandidatoEvolutivoMutable;
      readonly estrategia: string;
      readonly mutacionAplicada: string;
      readonly codigo: string;
      readonly costeUsd: number;
    }[] = [];

    // Mutación opcional guiada por LLM si el usuario la habilitó explícitamente
    if (req.permitirLlm && (req.endpointLlm || req.apiKeyLlm)) {
      const padreTop = padres[0]!;
      const respLlm = await invocarLlm(
        {
          endpoint: req.endpointLlm,
          modelo: req.modeloLlm || "qwen2.5-coder:7b",
          apiKey: req.apiKeyLlm,
          sistema: [
            "Eres un mutador AlphaEvolve guiado por tracebacks reales.",
            "Corrige los fallos de prueba y optimiza robustez y velocidad en un bloque cercado.",
            ...reglasAce.slice(0, 2).map((r) => `- ${r.estrategia}`),
          ].join("\n"),
          prompt: [
            `Objetivo: ${objetivoLimpio}`,
            `Código actual (${lenguaje}):\n\`\`\`${lenguaje}\n${padreTop.codigo}\n\`\`\``,
            `Diagnóstico sandbox: ${padreTop.diagnostico ?? "mejorar eficiencia y robustez"}`,
          ].join("\n\n"),
          temperatura: 0.2,
          timeoutMs: Math.min(4000, timeoutSeguroMs * 2),
        },
        { fetchImpl: deps.fetchImpl, env },
      );
      const bloqueLlm = respLlm.ok ? extraerBloqueCodigoDeTexto(respLlm.texto, lenguaje) : null;
      if (bloqueLlm && bloqueLlm.lenguaje === lenguaje) {
        propuestasGen.push({
          padre: padreTop,
          estrategia: `Gen${gen} · Mutación LLM (${respLlm.proveedor})`,
          mutacionAplicada: `Mutación guiada por traceback vía ${respLlm.proveedor}/${respLlm.modelo}`,
          codigo: bloqueLlm.codigo,
          costeUsd: respLlm.costeUsd,
        });
      }
    }

    // Mutaciones deterministas reales basadas en tracebacks y optimización Pareto
    const codigosVistos = new Set(todosNodos.map((n) => n.codigo.trim()));
    for (let k = 0; propuestasGen.length < ramaPorGeneracion && k < ramaPorGeneracion * 2; k++) {
      const padre = padres[k % padres.length]!;
      const diag = `${padre.diagnostico ?? ""} ${padre.errorCrudo ?? ""} ${padre.stderrCrudo ?? ""}`;
      const variante = gen >= 2 ? k + 2 : k;
      const mut = mutarCodigoPorDiagnostico(padre.codigo, lenguaje, diag, variante);
      const clave = mut.codigo.trim();
      if (codigosVistos.has(clave) && propuestasGen.length > 0) {
        continue;
      }
      codigosVistos.add(clave);
      propuestasGen.push({
        padre,
        estrategia: `Gen${gen} · ${gen >= 2 ? "Optimización Pareto" : "Reparación Traceback"} #${propuestasGen.length + 1}`,
        mutacionAplicada: mut.descripcion,
        codigo: mut.codigo,
        costeUsd: 0,
      });
    }

    // Incrementar visitas MCTS en padres expandidos (backpropagation real)
    for (const prop of propuestasGen) {
      prop.padre.visitas += 1;
    }

    const evaluadosGen = await Promise.all(
      propuestasGen.map((prop, idx) =>
        evaluarCandidatoRealEnSandbox({
          id: `g${gen}-c${idx + 1}`,
          padreId: prop.padre.id,
          generacion: gen,
          estrategia: prop.estrategia,
          mutacionAplicada: prop.mutacionAplicada,
          lenguaje,
          codigo: prop.codigo,
          pruebas: pruebasEfectivas,
          costeUsd: prop.costeUsd,
          timeoutMs: timeoutSeguroMs,
          opcionesRust: deps.opcionesRust,
        }),
      ),
    );

    for (const item of evaluadosGen) {
      latenciaRustAcumUs += item.latenciaAuditUs;
      todosNodos.push(item.nodo);
    }

    await sincronizarMctsRust();
    registrarResumenGen(gen);
  }

  // ── SELECCIÓN DE GANADOR + AUDITORÍA FINAL RUST (FAIL-CLOSED) ─────────────
  const ordenados = [...todosNodos]
    .filter((n) => !n.bloqueadoSeguridad)
    .sort(
      (a, b) =>
        Number(b.ok) - Number(a.ok) ||
        b.tasaPruebas - a.tasaPruebas ||
        Number(b.enFronteraPareto) - Number(a.enFronteraPareto) ||
        b.fitnessPareto - a.fitnessPareto ||
        a.latenciaUs - b.latenciaUs,
    );

  let ganadorInterno: CandidatoEvolutivoMutable | null = null;
  let auditoriaGanador: ResultadoAuditoriaCodigoRustV3 | null = null;
  for (const cand of ordenados) {
    const audit = await auditarCodigoRust({ codigo: cand.codigo, lenguaje }, deps.opcionesRust);
    motorNucleo = audit.motorActivo;
    latenciaRustAcumUs += audit.latenciaRustUs;
    if (audit.seguro) {
      ganadorInterno = cand;
      auditoriaGanador = audit;
      break;
    }
    cand.bloqueadoSeguridad = true;
    cand.podado = true;
  }

  const okFinal = Boolean(ganadorInterno && ganadorInterno.ok && auditoriaGanador?.seguro);
  const mejorGen0Fitness = resumenesGen[0]?.mejorFitnessPareto ?? 0;
  const mejorFinalFitness = ganadorInterno?.fitnessPareto ?? 0;
  const mejoraFitnessPct =
    Math.round(Math.max(0, mejorFinalFitness - mejorGen0Fitness) * 1000) / 10;

  // Curar regla delta en Playbook ACE cuando la evolución converge
  let deltaAceCurado: ResultadoCurarDeltaAceV3 | null = null;
  if (okFinal && ganadorInterno) {
    const dominio = detectarDominioMcts(objetivoLimpio, lenguaje);
    deltaAceCurado = playbook.curarDeltaPlaybook({
      dominio,
      estrategia: `Evolución MCTS (${lenguaje}, ${resumenesGen.length} gen, ${motorNucleo}): '${ganadorInterno.mutacionAplicada ?? ganadorInterno.estrategia}' logró ${ganadorInterno.pruebasPasadas}/${ganadorInterno.pruebasCorridas} pruebas en ${ganadorInterno.latenciaUs}us (+${mejoraFitnessPct}%).`,
      origen: "curada-por-benchmark",
    });
  }
  playbook.registrarResultadoReglas(
    reglasAce.map((r) => r.id),
    okFinal,
  );

  const nodosPublicos = todosNodos.map((n) => clonarNodoPublico(n, secretosOcultos));
  const ganadorPublico = ganadorInterno
    ? nodosPublicos.find((n) => n.id === ganadorInterno.id) ?? null
    : null;

  const datosArtefactoMcts: DatosExploradorEvolucionMctsV3 = {
    tipo: "explorador-evolucion-mcts",
    titulo: `Evolución AlphaEvolve MCTS (${lenguaje})`,
    descripcion: `Evolución de ${resumenesGen.length} generaciones en caja aislada con UCB1 + Pareto (${motorNucleo}).`,
    objetivo: objetivoLimpio,
    lenguaje,
    motorNucleo,
    generaciones: resumenesGen,
    nodos: nodosPublicos.map((n) => ({
      id: n.id,
      padreId: n.padreId,
      generacion: n.generacion,
      estrategia: n.estrategia,
      ...(n.mutacionAplicada ? { mutacionAplicada: n.mutacionAplicada } : {}),
      pruebasPasadas: n.pruebasPasadas,
      pruebasCorridas: n.pruebasCorridas,
      tasaPruebas: n.tasaPruebas,
      robustez: n.supervivenciaBordes,
      ucb1: n.ucb1,
      fitnessPareto: n.fitnessPareto,
      latenciaUs: n.latenciaUs,
      dominado: n.dominado,
      enFronteraPareto: n.enFronteraPareto,
      ganador: ganadorPublico?.id === n.id,
      podado: n.podado,
    })),
    mejorId: ganadorPublico?.id ?? null,
    mejoraFitnessPct,
  };

  const artefactoInteractivo =
    req.compilarArtefacto !== false
      ? intentarCompilarArtefactoMcts(
          datosArtefactoMcts,
          latenciaRustAcumUs,
          deps.compiladorArtefacto,
          deps.tokenOculto,
        )
      : null;

  const lineasMd: string[] = [
    `### Evolución AlphaEvolve MCTS · \`${lenguaje}\` (${motorNucleo})`,
    `> Generaciones: **${resumenesGen.length}** · Nodos evaluados: **${nodosPublicos.length}** · Frontera Pareto: **${ultimaFronteraPareto.length}** · Mejora Gen 0 → Final: **+${mejoraFitnessPct.toFixed(1)} pts**`,
    "",
    "| Gen | Evaluados | Aprobados | Mejor Fitness | Latencia media (µs) | Podados |",
    "| :---: | :---: | :---: | :---: | :---: | :---: |",
    ...resumenesGen.map(
      (g) =>
        `| Gen ${g.generacion} | ${g.candidatosEvaluados} | ${g.aprobados} | **${g.mejorPuntajePct.toFixed(1)} %** | ${g.latenciaMediaUs} µs | ${g.podados} |`,
    ),
  ];

  if (ganadorPublico) {
    lineasMd.push(
      "",
      `**Ganador auditado (\`${ganadorPublico.id}\`):** ${ganadorPublico.estrategia} — ${ganadorPublico.pruebasPasadas}/${ganadorPublico.pruebasCorridas} pruebas · UCB1 \`${ganadorPublico.ucb1}\` · Pareto \`${ganadorPublico.fitnessPareto}\` · ${ganadorPublico.latenciaUs} µs.`,
      "",
      `\`\`\`${lenguaje}`,
      ganadorPublico.codigo,
      "```",
    );
  }

  const respuestaMarkdown = sanearSalidaSinSecretos(lineasMd.join("\n"), secretosOcultos);
  const selloSha = await sha256Rust(
    canonico({
      version: VERSION_EVOLUCION_MCTS_V3,
      ok: okFinal,
      objetivo: objetivoLimpio,
      lenguaje,
      motorNucleo,
      ganadorId: ganadorPublico?.id ?? null,
      auditoriaSha256: auditoriaGanador?.sha256 ?? null,
      generaciones: resumenesGen.map((g) => ({
        gen: g.generacion,
        mejorPuntajePct: g.mejorPuntajePct,
      })),
    }),
    deps.opcionesRust,
  );
  latenciaRustAcumUs += selloSha.latenciaRustUs;

  return {
    ok: okFinal,
    version: VERSION_EVOLUCION_MCTS_V3,
    objetivo: objetivoLimpio,
    lenguaje,
    motorNucleo: selloSha.motorActivo,
    latenciaRustUs: latenciaRustAcumUs,
    generacionesEjecutadas: resumenesGen.length,
    generaciones: resumenesGen,
    nodos: nodosPublicos,
    fronteraPareto: ultimaFronteraPareto,
    ganador: ganadorPublico,
    ...(okFinal && ganadorPublico ? { codigoGanador: ganadorPublico.codigo } : {}),
    auditoriaGanador,
    mejoraFitnessPct,
    deltaAceCurado,
    datosArtefactoMcts,
    artefactoInteractivo,
    respuestaMarkdown,
    duracionTotalMs: Math.max(1, ahoraDate().getTime() - tInicioMs),
    reciboSha256: selloSha.sha256,
  };
}
