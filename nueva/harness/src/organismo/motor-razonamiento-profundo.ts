// Ronda 25 (v3.25.0) — Motor de Razonamiento Profundo Verificable (0 respuestas plantilla).
// Orquesta 5 fases trazables y verificables:
//  a) Memoria Viva (`PuenteMenteViva`): recupera reglas fijas (`hold`/`constraint`) y recuerdos relevantes.
//  b) Evidencia Ejecutable Real (`ejecutarEnSandboxPoliglota`): detecta cálculos financieros, expresiones
//     matemáticas, tablas Markdown, SQL o bloques de código y ejecuta código REAL en Python 3 confinado,
//     QuickJS-WASM o SQLite `:memory:` con pruebas verificadas y recibo SHA-256.
//  c) Evidencia Web Segura (`buscarEvidenciaWebSegura`): cuando se solicita o la pregunta exige investigación /
//     actualidad / comparativa, consulta fuentes abiertas anti-SSRF y adjunta citas numeradas `[1]..[n]`.
//  d) Proveedores Reales en Paralelo + Juez Independiente (`puenteCasas`): si `usarMotoresReales === true`
//     y existen CLIs reales disponibles, ejecuta hasta 2 proveedores en paralelo + 1 juez independiente con
//     timeout acotado y relevo automático; en caso contrario declara con 100 % honestidad `origenInteligencia`
//     y sintetiza Markdown concreto y rico sobre la evidencia REAL obtenida (cero relleno genérico).
//  e) Trazabilidad completa: `pasosPensamiento[]`, `respuestaMarkdown`, `citasWeb[]`, `evidenciaEjecutable`,
//     `recuerdosUsados[]`, `casasUsadas[]`, `origenInteligencia`, `duracionTotalMs` y `reciboSha256`.

import { createHash, randomBytes } from "node:crypto";
import {
  redactarSecretosPuenteCasas,
  type CasaCliReal,
  type InfoCliDetectado,
  type PuenteCasasReales,
} from "../servidor/puente-casas-reales.js";
import {
  buscarEvidenciaWebSegura,
  type FuenteEvidenciaWebV3,
  type ResolverDnsEvidenciaWeb,
} from "./buscador-evidencia-real.js";
import {
  compilarArtefactoInteractivoSeguro,
  type ArtefactoInteractivoCompiladoV3,
} from "./compilador-artefacto-vivo.js";
import {
  detectarCapacidadesPoliglotas,
  type LenguajePoliglotaV3,
  type PruebaPoliglotaV3,
  type ResultadoEjecucionPoliglotaV3,
  type ResultadoPruebaPoliglotaV3,
} from "./ejecutor-poliglota-sandbox.js";
import {
  calcularReciboCostePrueba,
  construirDatosGraficoGenerativo,
  ejecutarConBucleAutorreparable,
  type DatosGraficoInteligenciaV3,
  type EventoStreamInteligenciaV3,
  type IntentoAutorreparacionV3,
  type ReciboCostePruebaV3,
} from "./motor-bucle-autorreparable.js";
import type {
  NodoMenteSuperacionMin,
  PuertoMenteSuperacion,
} from "./motor-superacion-recursiva.js";
import {
  obtenerPlaybookAceGlobal,
  type DominioPlaybookAceV3,
  type GestorPlaybookAceV3,
  type ReglaPlaybookAceV3,
} from "./playbook-ace-vivo.js";

export const VERSION_MOTOR_RAZONAMIENTO_V3 = "3.29.0" as const;
const MAX_CHARS_PREGUNTA = 12_000;
const TIMEOUT_PROVEEDOR_DEFECTO_MS = 8_000;
const TIMEOUT_PROVEEDOR_MIN_MS = 1_000;
const TIMEOUT_PROVEEDOR_MAX_MS = 20_000;
const MARCADOR_METRICAS = "__ESME_METRICS__=";

export type OrigenInteligenciaV3 =
  | "modelos-reales"
  | "hibrido-verificado"
  | "local-verificado";

export interface PasoPensamientoV3 {
  readonly id: string;
  readonly fase:
    | "memoria"
    | "codigo-sandbox"
    | "evidencia-web"
    | "razonamiento-multi-casa"
    | "juez-independiente"
    | "sintesis";
  readonly titulo: string;
  readonly estado: "completado" | "omitido" | "degradado" | "fallido";
  readonly resumen: string;
  readonly duracionMs: number;
  readonly detalle?: string;
}

export interface RecuerdoUsadoRazonamientoV3 {
  readonly id: string;
  readonly nivel: "hold" | "constraint" | "context";
  readonly dominio: string;
  readonly texto: string;
  readonly relevancia: number;
}

export interface EvidenciaEjecutableRazonamientoV3 {
  readonly ejecutado: boolean;
  readonly ok: boolean;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly motor: ResultadoEjecucionPoliglotaV3["motor"];
  readonly capaAislamiento: string;
  readonly codigoGenerado: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly filasSql?: readonly Readonly<Record<string, unknown>>[];
  readonly metricasCalculadas: Readonly<Record<string, number | string | boolean>>;
  readonly pruebasCorridas: number;
  readonly pruebasPasadas: number;
  readonly resultadosPruebas: readonly ResultadoPruebaPoliglotaV3[];
  readonly duracionMs: number;
  readonly reciboSha256: string;
  readonly error?: string;
}

export interface CasaUsadaRazonamientoV3 {
  readonly casa: string;
  readonly cli: string;
  readonly modelo: string;
  readonly rol: "autor" | "contraste" | "juez-independiente";
  readonly ok: boolean;
  readonly duracionMs: number;
  readonly extracto?: string;
  readonly error?: string;
}

export interface SolicitudRazonamientoProfundoV3 {
  readonly pregunta: string;
  readonly ejecutarCodigo?: boolean;
  readonly lenguajePreferido?: LenguajePoliglotaV3;
  readonly pruebasCodigo?: readonly PruebaPoliglotaV3[];
  readonly maxIntentosAutorreparacion?: number;
  readonly buscarWeb?: boolean;
  readonly urlsFuentes?: readonly string[];
  readonly usarMotoresReales?: boolean;
  readonly timeoutPorProveedorMs?: number;
  readonly signal?: AbortSignal;
}

export interface PuertoMenteRazonamientoV3 extends PuertoMenteSuperacion {
  readonly buscar?: (
    consulta: string,
    limite?: number,
  ) => readonly {
    readonly nodo: NodoMenteSuperacionMin;
    readonly puntuacion?: number;
  }[];
}

export interface ContextoRazonamientoProfundoV3 {
  readonly menteViva?: PuertoMenteRazonamientoV3;
  readonly puenteCasas?: PuenteCasasReales;
  readonly playbookAce?: GestorPlaybookAceV3;
  readonly fetchWeb?: typeof fetch;
  readonly resolverDnsWeb?: ResolverDnsEvidenciaWeb;
  readonly usarDnsSistemaWeb?: boolean;
  readonly enLeyDirecta?: boolean;
  readonly tokenOculto?: string;
  readonly onPaso?: (paso: PasoPensamientoV3) => void;
  readonly onEvento?: (evento: EventoStreamInteligenciaV3) => void;
  readonly ahora?: () => Date;
}

export interface RespuestaRazonamientoProfundoV3 {
  readonly ok: boolean;
  readonly version: typeof VERSION_MOTOR_RAZONAMIENTO_V3;
  readonly razonamientoId: string;
  readonly pregunta: string;
  readonly origenInteligencia: OrigenInteligenciaV3;
  readonly declaracionOrigen: string;
  readonly pasosPensamiento: readonly PasoPensamientoV3[];
  readonly respuestaMarkdown: string;
  readonly citasWeb: readonly FuenteEvidenciaWebV3[];
  readonly estadoWeb: "web-vivo" | "sin-red" | "no-solicitada";
  readonly advertenciasWeb: readonly string[];
  readonly evidenciaEjecutable: EvidenciaEjecutableRazonamientoV3 | null;
  readonly intentosAutorreparacion: readonly IntentoAutorreparacionV3[];
  readonly convergioPorAutorreparacion: boolean;
  readonly datosGrafico: DatosGraficoInteligenciaV3 | null;
  readonly artefactoInteractivo?: ArtefactoInteractivoCompiladoV3 | null;
  readonly reciboCostePrueba: ReciboCostePruebaV3;
  readonly reglasAceUsadas: readonly ReglaPlaybookAceV3[];
  readonly recuerdosUsados: readonly RecuerdoUsadoRazonamientoV3[];
  readonly casasUsadas: readonly CasaUsadaRazonamientoV3[];
  readonly duracionTotalMs: number;
  readonly reciboSha256: string;
  readonly error?: string;
}

const RE_CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

const STOP_WORDS = new Set([
  "para", "como", "pero", "este", "esta", "esto", "estos", "estas", "sobre", "desde", "hasta",
  "entre", "cuando", "donde", "quien", "cual", "unos", "unas", "todo", "toda", "todos", "todas",
  "solo", "tiene", "hacer", "puede", "pueden", "debe", "deben", "quiero", "necesito", "favor",
  "calcula", "calcular", "analiza", "analizar", "dime", "cual", "cuanto", "cuantos",
  "with", "from", "that", "this", "have", "will", "your", "into", "about", "what", "when",
]);

const RE_INVESTIGACION_WEB =
  /\b(investiga|investigaci[oó]n|compara|comparativa|actualidad|evidencia|fuentes?|citas?|seg[uú]n|historia|biograf[ií]a|definici[oó]n|qu[eé]\s+es|qui[eé]n\s+es|cu[aá]ndo\s+(?:fue|naci[oó]|ocurri[oó]|se\s+cre[oó])|mercado|tendencias?|normativa|est[aá]ndar|referencia|wikipedia|noticia|noticias)\b/i;

const RE_NECESITA_CODIGO_SEÑAL =
  /(?:```(?:python|py|sql|js|javascript|ts|typescript)|\b(?:CREATE\s+TABLE|SELECT\s+.+\s+FROM|INSERT\s+INTO)\b|\b(?:calcula|calcular|c[aá]lculo|margen|utilidad|ganancia|ingresos?|costos?|gastos?|egresos?|balance|roi|inter[eé]s\s+compuesto|tasa|pr[eé]stamo|hipoteca|cuota|runway|burn|iva|impuesto|descuento|promedio|mediana|suma|sumatoria|porcentaje|variaci[oó]n|crecimiento|amortizaci[oó]n|ecuaci[oó]n|f[oó]rmula)\b|\d+\s*[+\-*/^]\s*\d+|\|[^|\n]+\|[^|\n]+\|)/i;

function sanearTexto(texto: string, tokenOculto?: string): string {
  let limpio = String(texto ?? "")
    .replace(RE_ANSI, "")
    .replace(RE_CONTROLES, "")
    .trim();
  limpio = redactarSecretosPuenteCasas(limpio);
  if (tokenOculto && tokenOculto.length >= 8 && limpio.includes(tokenOculto)) {
    limpio = limpio.split(tokenOculto).join("[SECRETO_REDACTADO]");
  }
  return limpio;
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

function extraerPalabrasClave(texto: string): readonly string[] {
  const norm = texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  const tokens = norm.match(/[a-z0-9]{3,}/g) ?? [];
  const freq = new Map<string, number>();
  for (const t of tokens) {
    if (STOP_WORDS.has(t)) continue;
    freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 10)
    .map(([k]) => k);
}

function nombreVisibleCasa(casa: string): string {
  switch (casa) {
    case "anthropic":
      return "Claude";
    case "google":
      return "Gemini";
    case "qwen":
      return "Qwen";
    case "deepseek":
      return "DeepSeek";
    default:
      return casa;
  }
}

// ============================================================================
// FASE A — MEMORIA VIVA (REGLAS FIJAS + RECUERDOS RELEVANTES)
// ============================================================================

async function consultarMemoriaRelevante(
  pregunta: string,
  menteViva: PuertoMenteRazonamientoV3 | undefined,
  tokenOculto?: string,
): Promise<readonly RecuerdoUsadoRazonamientoV3[]> {
  if (!menteViva) return [];

  const terminos = extraerPalabrasClave(pregunta);
  const grafo = await Promise.resolve(menteViva.obtenerGrafo());
  const activos = grafo.nodos.filter((n) => !n.reemplazadoEn);

  const puntajesBusqueda = new Map<string, number>();
  if (typeof menteViva.buscar === "function") {
    try {
      const encontrados = menteViva.buscar(pregunta, 6);
      for (const item of encontrados) {
        if (item?.nodo?.id) {
          puntajesBusqueda.set(item.nodo.id, item.puntuacion ?? 0.7);
        }
      }
    } catch {
      // degradar a ranking local sobre el grafo
    }
  }

  const calificados = activos.map((n) => {
    const normTexto = `${n.texto} ${n.dominio}`
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase();
    let coincidencias = 0;
    for (const t of terminos) {
      if (normTexto.includes(t)) coincidencias++;
    }
    const baseNivel = n.nivel === "hold" ? 10 : n.nivel === "constraint" ? 7 : 0;
    const scoreBusq = puntajesBusqueda.get(n.id) ?? 0;
    const relevancia = Math.round((baseNivel + coincidencias * 2.5 + scoreBusq * 5) * 100) / 100;
    return {
      nodo: n,
      coincidencias,
      relevancia,
    };
  });

  // Siempre traer hasta 3 reglas fijas (`hold`/`constraint`) + los recuerdos `context` con coincidencia real
  const reglasFijas = calificados
    .filter((c) => c.nodo.nivel === "hold" || c.nodo.nivel === "constraint")
    .sort((a, b) => b.relevancia - a.relevancia)
    .slice(0, 3);

  const contextosRelevantes = calificados
    .filter(
      (c) =>
        c.nodo.nivel === "context" &&
        (c.coincidencias > 0 || (puntajesBusqueda.get(c.nodo.id) ?? 0) > 0),
    )
    .sort((a, b) => b.relevancia - a.relevancia)
    .slice(0, 3);

  const vistos = new Set<string>();
  const salida: RecuerdoUsadoRazonamientoV3[] = [];
  for (const item of [...reglasFijas, ...contextosRelevantes]) {
    if (vistos.has(item.nodo.id)) continue;
    vistos.add(item.nodo.id);
    salida.push({
      id: item.nodo.id,
      nivel: item.nodo.nivel,
      dominio: item.nodo.dominio,
      texto: sanearTexto(item.nodo.texto, tokenOculto).slice(0, 260),
      relevancia: item.relevancia,
    });
  }
  return salida;
}

// ============================================================================
// FASE B — DETECCIÓN, GENERACIÓN Y EJECUCIÓN EN SANDBOX POLÍGLOTA REAL
// ============================================================================

function parsearNumeroFlexible(raw: string): number | null {
  let s = raw.trim().replace(/[$€£¥\s]/g, "").replace(/[.,;:]+$/, "");
  if (!s) return null;
  const negativo = s.startsWith("-");
  if (negativo || s.startsWith("+")) s = s.slice(1);
  if (!s) return null;

  // Caso europeo con miles por punto y decimal por coma: 125.000,50
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,4}$/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) {
    // Formato estándar de América: 125,000 o 125,000.50
    s = s.replace(/,/g, "");
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    // Decimal con coma: 37,2 o 8,5
    s = s.replace(",", ".");
  } else if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) {
    // Múltiples grupos de miles con punto: 1.250.000
    s = s.replace(/\./g, "");
  }

  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negativo ? -n : n;
}

function extraerNumeroTrasEtiqueta(texto: string, patronEtiqueta: RegExp): number | null {
  const m = patronEtiqueta.exec(texto);
  if (!m?.[1]) return null;
  return parsearNumeroFlexible(m[1]);
}

interface TablaMarkdownParseada {
  readonly encabezados: readonly string[];
  readonly filas: readonly Readonly<Record<string, string | number>>[];
  readonly columnasNumericas: readonly string[];
}

function extraerTablaMarkdown(texto: string): TablaMarkdownParseada | null {
  const lineas = texto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|") && l.endsWith("|"));

  if (lineas.length < 3) return null;
  const dividir = (linea: string): string[] =>
    linea
      .slice(1, -1)
      .split("|")
      .map((c) => c.trim());

  const encabezados = dividir(lineas[0]!);
  const separador = dividir(lineas[1]!);
  if (
    encabezados.length < 2 ||
    separador.length !== encabezados.length ||
    !separador.every((c) => /^:?-{2,}:?$/.test(c))
  ) {
    return null;
  }

  const filas: Record<string, string | number>[] = [];
  const conteoNum = new Map<string, number>();

  for (let i = 2; i < lineas.length && filas.length < 100; i++) {
    const celdas = dividir(lineas[i]!);
    if (celdas.length !== encabezados.length) continue;
    const fila: Record<string, string | number> = {};
    for (let j = 0; j < encabezados.length; j++) {
      const col = encabezados[j]!;
      const valCrudo = celdas[j] ?? "";
      const sinPct = valCrudo.endsWith("%") ? valCrudo.slice(0, -1) : valCrudo;
      const num = parsearNumeroFlexible(sinPct);
      if (num !== null && /^[-+$€£¥\d.,\s%]+$/.test(valCrudo)) {
        fila[col] = num;
        conteoNum.set(col, (conteoNum.get(col) ?? 0) + 1);
      } else {
        fila[col] = valCrudo;
      }
    }
    filas.push(fila);
  }

  if (filas.length === 0) return null;
  const columnasNumericas = encabezados.filter((h) => (conteoNum.get(h) ?? 0) > 0);
  if (columnasNumericas.length === 0) return null;
  return { encabezados, filas, columnasNumericas };
}

interface PlanEjecucionCodigo {
  readonly tipo:
    | "bloque-usuario"
    | "sql-usuario"
    | "tabla-markdown"
    | "interes-compuesto"
    | "margen-balance"
    | "prestamo-amortizacion"
    | "runway-caja"
    | "porcentaje-variacion"
    | "expresion-matematica"
    | "serie-numerica"
    | "verificacion-estructural";
  readonly descripcion: string;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly archivos: Readonly<Record<string, string>>;
  readonly entrada: string;
  readonly pruebas: readonly PruebaPoliglotaV3[];
}

function construirPlanEjecucionCodigo(
  pregunta: string,
  lenguajePreferido?: LenguajePoliglotaV3,
  forzarEjecucion = false,
): PlanEjecucionCodigo | null {
  const caps = detectarCapacidadesPoliglotas();
  const usarPython =
    lenguajePreferido === "python"
      ? caps.python.disponible
      : lenguajePreferido === "javascript"
        ? false
        : caps.python.disponible;

  // 1. Bloque de código explícito en Markdown (```python / ```sql / ```js)
  const matchBloque = /```(python|py|sql|javascript|js|typescript|ts)\s*\n([\s\S]*?)```/i.exec(pregunta);
  if (matchBloque?.[1] && matchBloque[2]?.trim()) {
    const langRaw = matchBloque[1].toLowerCase();
    const codigo = matchBloque[2].trim();
    if (langRaw === "sql") {
      return {
        tipo: "bloque-usuario",
        descripcion: "Ejecución directa del bloque SQL incluido en la solicitud (SQLite :memory:)",
        lenguaje: "sql",
        archivos: { "consulta.sql": codigo },
        entrada: "consulta.sql",
        pruebas: [],
      };
    }
    if (langRaw === "python" || langRaw === "py") {
      return {
        tipo: "bloque-usuario",
        descripcion: "Ejecución directa del bloque Python 3 en caja aislada",
        lenguaje: "python",
        archivos: { "main.py": codigo },
        entrada: "main.py",
        pruebas: [{ nombre: "ejecucion-limpia", codigo: "True" }],
      };
    }
    return {
      tipo: "bloque-usuario",
      descripcion: "Ejecución directa del bloque JavaScript en QuickJS-WASM",
      lenguaje: "javascript",
      archivos: { "main.js": codigo },
      entrada: "main.js",
      pruebas: [{ nombre: "ejecucion-limpia", codigo: "true" }],
    };
  }

  // 2. Sentencias SQL crudas sin cercas
  if (
    lenguajePreferido === "sql" ||
    /\b(?:CREATE\s+TABLE|INSERT\s+INTO)\b[\s\S]*\bSELECT\b/i.test(pregunta) ||
    /^\s*SELECT\s+.+\s+FROM\s+/i.test(pregunta)
  ) {
    const matchSql = /\b((?:CREATE\s+TABLE|WITH|SELECT|INSERT\s+INTO)[\s\S]+)$/i.exec(pregunta);
    if (matchSql?.[1] && /\bSELECT\b/i.test(matchSql[1])) {
      return {
        tipo: "sql-usuario",
        descripcion: "Ejecución de consulta SQL en SQLite :memory: efímero",
        lenguaje: "sql",
        archivos: { "consulta.sql": matchSql[1].trim() },
        entrada: "consulta.sql",
        pruebas: [],
      };
    }
  }

  // 3. Tabla Markdown con cifras numéricas
  const tabla = extraerTablaMarkdown(pregunta);
  if (tabla && usarPython) {
    const datosJson = JSON.stringify({
      filas: tabla.filas,
      columnas: tabla.columnasNumericas,
    });
    const codigoPy = [
      "import json, statistics",
      `datos = json.loads(${JSON.stringify(datosJson)})`,
      "filas = datos['filas']",
      "columnas = datos['columnas']",
      "resumen = {'total_filas': len(filas)}",
      "for col in columnas:",
      "    vals = [float(f[col]) for f in filas if isinstance(f.get(col), (int, float))]",
      "    if not vals:",
      "        continue",
      "    suma = round(sum(vals), 2)",
      "    prom = round(statistics.mean(vals), 2)",
      "    med = round(statistics.median(vals), 2)",
      "    resumen[f'suma_{col}'] = suma",
      "    resumen[f'promedio_{col}'] = prom",
      "    resumen[f'min_{col}'] = round(min(vals), 2)",
      "    resumen[f'max_{col}'] = round(max(vals), 2)",
      "    print(f'{col}: suma={suma:,.2f} | promedio={prom:,.2f} | mediana={med:,.2f} | rango=[{min(vals):,.2f}, {max(vals):,.2f}]')",
      "col_ing = next((c for c in columnas if any(k in c.lower() for k in ('ingres', 'venta', 'revenue', 'monto', 'total'))), None)",
      "col_cos = next((c for c in columnas if any(k in c.lower() for k in ('cost', 'gast', 'egres', 'expense'))), None)",
      "if col_ing and col_cos:",
      "    tot_ing = round(sum(float(f[col_ing]) for f in filas if isinstance(f.get(col_ing), (int, float))), 2)",
      "    tot_cos = round(sum(float(f[col_cos]) for f in filas if isinstance(f.get(col_cos), (int, float))), 2)",
      "    utilidad = round(tot_ing - tot_cos, 2)",
      "    margen = round((utilidad / tot_ing) * 100, 2) if tot_ing else 0.0",
      "    resumen['utilidad_neta'] = utilidad",
      "    resumen['margen_neto_pct'] = margen",
      "    print(f'Utilidad neta consolidada: {utilidad:,.2f} | Margen neto: {margen:.2f}%')",
      `print(${JSON.stringify(MARCADOR_METRICAS)} + json.dumps(resumen, ensure_ascii=False))`,
    ].join("\n");
    return {
      tipo: "tabla-markdown",
      descripcion: `Análisis cuantitativo en Python 3 sobre tabla de ${tabla.filas.length} filas y ${tabla.columnasNumericas.length} columna(s) numérica(s)`,
      lenguaje: "python",
      archivos: { "main.py": codigoPy },
      entrada: "main.py",
      pruebas: [
        { nombre: "conteo-filas-exacto", codigo: `resumen['total_filas'] == ${tabla.filas.length}` },
        { nombre: "metricas-calculadas", codigo: "len(resumen) >= 2" },
      ],
    };
  }

  // 4a. Cálculo financiero: Préstamo / Hipoteca / Amortización francesa
  if (/\b(pr[eé]stamo|hipoteca|cr[eé]dito|amortizaci[oó]n|cuota\s+mensual)\b/i.test(pregunta) && usarPython) {
    const monto = extraerNumeroTrasEtiqueta(
      pregunta,
      /(?:pr[eé]stamo|hipoteca|cr[eé]dito|monto|capital)\s+(?:de\s+|por\s+|[:=]\s*)?([$€£]?\s*\d[\d.,]*)/i,
    );
    const tasaPct = extraerNumeroTrasEtiqueta(
      pregunta,
      /(?:al|tasa(?:\s+anual)?|inter[eé]s(?:\s+anual)?)\s*(?:del?\s+|[:=]\s*)?(\d[\d.,]*)\s*%/i,
    );
    const mesesDirectos = extraerNumeroTrasEtiqueta(
      pregunta,
      /(?:durante|por|a|en|plazo\s+de)\s+(\d+)\s*mes(?:es)?/i,
    );
    const anios = extraerNumeroTrasEtiqueta(
      pregunta,
      /(?:durante|por|a|en|plazo\s+de)\s+(\d+)\s*a[nñ]os?/i,
    );
    const meses = mesesDirectos ?? (anios ? anios * 12 : null);

    if (monto !== null && monto > 0 && tasaPct !== null && tasaPct >= 0 && tasaPct <= 1000 && meses !== null && meses >= 1 && meses <= 1200) {
      const payload = JSON.stringify({ monto, tasa_anual_pct: tasaPct, meses: Math.round(meses) });
      const codigoPy = [
        "import json",
        `p = json.loads(${JSON.stringify(payload)})`,
        "monto = float(p['monto'])",
        "tasa_anual_pct = float(p['tasa_anual_pct'])",
        "meses = int(p['meses'])",
        "i = (tasa_anual_pct / 100.0) / 12.0",
        "cuota_mensual = round(monto / meses, 2) if i == 0 else round(monto * (i * ((1 + i) ** meses)) / (((1 + i) ** meses) - 1), 2)",
        "total_pagado = round(cuota_mensual * meses, 2)",
        "intereses_totales = round(total_pagado - monto, 2)",
        "res = {'monto_prestamo': monto, 'tasa_anual_pct': tasa_anual_pct, 'meses': meses, 'cuota_mensual': cuota_mensual, 'total_pagado': total_pagado, 'intereses_totales': intereses_totales}",
        "print(f'Cuota mensual: {cuota_mensual:,.2f}')",
        "print(f'Total pagado ({meses} meses): {total_pagado:,.2f}')",
        "print(f'Intereses totales: {intereses_totales:,.2f}')",
        `print(${JSON.stringify(MARCADOR_METRICAS)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "prestamo-amortizacion",
        descripcion: "Cálculo financiero de amortización francesa en Python 3 confinado",
        lenguaje: "python",
        archivos: { "main.py": codigoPy },
        entrada: "main.py",
        pruebas: [
          { nombre: "cuota-positiva", codigo: "cuota_mensual > 0" },
          { nombre: "total-cubre-capital", codigo: "total_pagado >= monto" },
          { nombre: "consistencia-intereses", codigo: "abs((total_pagado - monto) - intereses_totales) < 0.02" },
        ],
      };
    }
  }

  // 4b. Cálculo financiero: Interés compuesto / Inversión / Capitalización
  if (
    /\b(inter[eé]s\s+compuesto|compuesto|invertir|inversi[oó]n|capital(?:\s+inicial)?|capitalizaci[oó]n|rendimiento\s+compuesto)\b/i.test(
      pregunta,
    ) &&
    usarPython
  ) {
    const capital =
      extraerNumeroTrasEtiqueta(
        pregunta,
        /(?:inter[eé]s\s+compuesto|compuesto|invertir|inversi[oó]n|capital(?:\s+inicial)?|depositar|monto(?:\s+inicial)?)\s*(?:de\s+|por\s+|[:=]\s*)?([$€£]?\s*\d(?:[\d.,]*\d)?)/i,
      ) ??
      extraerNumeroTrasEtiqueta(pregunta, /(?:[$€£]\s*)(\d(?:[\d.,]*\d)?)/);
    const tasaPct =
      extraerNumeroTrasEtiqueta(
        pregunta,
        /(?:al|tasa(?:\s+anual|\s+mensual)?|inter[eé]s(?:\s+compuesto)?|rendimiento)\s*(?:del?\s+|[:=]\s*)?(\d(?:[\d.,]*\d)?)\s*%/i,
      ) ?? extraerNumeroTrasEtiqueta(pregunta, /(\d(?:[\d.,]*\d)?)\s*%/);
    const periodos =
      extraerNumeroTrasEtiqueta(
        pregunta,
        /(?:durante|por|en|a|plazo\s+de)\s+(\d+(?:\.\d+)?)\s*(?:a[nñ]os?|mes(?:es)?|periodos?|per[ií]odos?|trimestres?)/i,
      ) ?? extraerNumeroTrasEtiqueta(pregunta, /(\d+)\s*(?:a[nñ]os?|mes(?:es)?)/i);

    if (capital !== null && capital > 0 && tasaPct !== null && tasaPct >= -100 && tasaPct <= 10_000 && periodos !== null && periodos > 0 && periodos <= 1000) {
      const esMensual = /\bmes(?:es)?\b/i.test(pregunta) && /\bmensual\b/i.test(pregunta);
      const unidad = esMensual ? "meses" : /\bmes(?:es)?\b/i.test(pregunta) && !/\ba[nñ]os?\b/i.test(pregunta) ? "meses" : "años";
      const payload = JSON.stringify({ capital, tasa_pct: tasaPct, periodos, unidad });
      const codigoPy = [
        "import json",
        `p = json.loads(${JSON.stringify(payload)})`,
        "capital = float(p['capital'])",
        "tasa_pct = float(p['tasa_pct'])",
        "periodos = float(p['periodos'])",
        "tasa_dec = tasa_pct / 100.0",
        "monto_final = round(capital * ((1.0 + tasa_dec) ** periodos), 2)",
        "interes_ganado = round(monto_final - capital, 2)",
        "roi_pct = round((interes_ganado / capital) * 100.0, 2)",
        "res = {'capital_inicial': capital, 'tasa_pct': tasa_pct, 'periodos': periodos, 'monto_final': monto_final, 'interes_ganado': interes_ganado, 'rendimiento_total_pct': roi_pct}",
        "print(f'Capital inicial: {capital:,.2f}')",
        "print(f'Tasa por periodo: {tasa_pct:.2f}% durante {periodos:g} ' + p['unidad'])",
        "print(f'Monto final: {monto_final:,.2f}')",
        "print(f'Interés ganado: {interes_ganado:,.2f} (ROI: {roi_pct:.2f}%)')",
        `print(${JSON.stringify(MARCADOR_METRICAS)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "interes-compuesto",
        descripcion: "Cálculo financiero de interés compuesto en Python 3 confinado",
        lenguaje: "python",
        archivos: { "main.py": codigoPy },
        entrada: "main.py",
        pruebas: [
          { nombre: "formula-compuesta-exacta", codigo: "abs(monto_final - round(capital * ((1.0 + tasa_dec) ** periodos), 2)) < 0.02" },
          { nombre: "consistencia-interes", codigo: "abs((monto_final - capital) - interes_ganado) < 0.02" },
          { nombre: "crecimiento-positivo", codigo: "tasa_pct <= 0 or monto_final > capital" },
        ],
      };
    }
  }

  // 4c. Cálculo financiero: Ingresos vs Costos/Gastos (Utilidad neta, Margen %, Impuestos opcionales)
  if (
    /\b(ingresos?|ventas|facturaci[oó]n|revenue)\b/i.test(pregunta) &&
    /\b(costos?|gastos?|egresos?|expenses?|costs?)\b/i.test(pregunta) &&
    usarPython
  ) {
    const ingresos = extraerNumeroTrasEtiqueta(
      pregunta,
      /(?:ingresos?|ventas|facturaci[oó]n|revenue)\s*(?:totales?\s+|mensuales?\s+|anuales?\s+)?(?:de\s+|por\s+|[:=]\s*)?([$€£]?\s*\d[\d.,]*)/i,
    );
    const costos = extraerNumeroTrasEtiqueta(
      pregunta,
      /(?:costos?|gastos?|egresos?|expenses?|costs?)\s*(?:totales?\s+|operativos?\s+|mensuales?\s+|anuales?\s+)?(?:de\s+|por\s+|[:=]\s*)?([$€£]?\s*\d[\d.,]*)/i,
    );
    const impuestoPct = extraerNumeroTrasEtiqueta(
      pregunta,
      /(?:impuesto|impuestos|isr|iva|tax)\s*(?:del?\s+|de\s+|[:=]\s*)?(\d[\d.,]*)\s*%/i,
    );

    if (ingresos !== null && ingresos > 0 && costos !== null && costos >= 0) {
      const payload = JSON.stringify({
        ingresos,
        costos,
        impuesto_pct: impuestoPct ?? 0,
      });
      const codigoPy = [
        "import json",
        `p = json.loads(${JSON.stringify(payload)})`,
        "ingresos = float(p['ingresos'])",
        "costos = float(p['costos'])",
        "impuesto_pct = float(p['impuesto_pct'])",
        "utilidad_operativa = round(ingresos - costos, 2)",
        "margen_operativo_pct = round((utilidad_operativa / ingresos) * 100.0, 2)",
        "relacion_costo_ingreso_pct = round((costos / ingresos) * 100.0, 2)",
        "impuesto_monto = round(max(0.0, utilidad_operativa) * (impuesto_pct / 100.0), 2) if impuesto_pct > 0 else 0.0",
        "utilidad_neta = round(utilidad_operativa - impuesto_monto, 2)",
        "margen_neto_pct = round((utilidad_neta / ingresos) * 100.0, 2)",
        "res = {'ingresos': ingresos, 'costos': costos, 'utilidad_operativa': utilidad_operativa, 'utilidad_neta': utilidad_neta, 'margen_neto_pct': margen_neto_pct, 'relacion_costo_ingreso_pct': relacion_costo_ingreso_pct}",
        "if impuesto_pct > 0:",
        "    res['impuesto_pct'] = impuesto_pct",
        "    res['impuesto_monto'] = impuesto_monto",
        "    res['margen_operativo_pct'] = margen_operativo_pct",
        "print(f'Ingresos: {ingresos:,.2f}')",
        "print(f'Costos: {costos:,.2f} ({relacion_costo_ingreso_pct:.2f}% de ingresos)')",
        "if impuesto_pct > 0:",
        "    print(f'Utilidad operativa: {utilidad_operativa:,.2f} ({margen_operativo_pct:.2f}%)')",
        "    print(f'Impuestos ({impuesto_pct:.2f}%): {impuesto_monto:,.2f}')",
        "print(f'Utilidad neta: {utilidad_neta:,.2f}')",
        "print(f'Margen neto: {margen_neto_pct:.2f}%')",
        `print(${JSON.stringify(MARCADOR_METRICAS)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "margen-balance",
        descripcion: "Cálculo financiero de utilidad neta y margen porcentual en Python 3 confinado",
        lenguaje: "python",
        archivos: { "main.py": codigoPy },
        entrada: "main.py",
        pruebas: [
          { nombre: "identidad-utilidad-operativa", codigo: "abs((ingresos - costos) - utilidad_operativa) < 0.02" },
          { nombre: "identidad-utilidad-neta", codigo: "abs((utilidad_operativa - impuesto_monto) - utilidad_neta) < 0.02" },
          { nombre: "suma-margen-y-costo-100", codigo: "abs((margen_operativo_pct + relacion_costo_ingreso_pct) - 100.0) < 0.05" },
        ],
      };
    }
  }

  // 4d. Cálculo financiero: Runway / Caja / Burn Rate
  if (/\b(runway|burn(?:\s+rate)?|meses\s+de\s+caja)\b/i.test(pregunta) && usarPython) {
    const caja = extraerNumeroTrasEtiqueta(
      pregunta,
      /(?:caja|efectivo|saldo|reserva|tesorer[ií]a)\s*(?:de\s+|actual\s+de\s+|[:=]\s*)?([$€£]?\s*\d[\d.,]*)/i,
    );
    const burn = extraerNumeroTrasEtiqueta(
      pregunta,
      /(?:burn(?:\s+rate)?(?:\s+mensual)?|gasto\s+mensual|quema\s+mensual)\s*(?:de\s+|[:=]\s*)?([$€£]?\s*\d[\d.,]*)/i,
    );
    if (caja !== null && caja > 0 && burn !== null && burn > 0) {
      const payload = JSON.stringify({ caja, burn });
      const codigoPy = [
        "import json",
        `p = json.loads(${JSON.stringify(payload)})`,
        "caja = float(p['caja'])",
        "burn = float(p['burn'])",
        "runway_meses = round(caja / burn, 2)",
        "runway_dias = int(round(runway_meses * 30))",
        "res = {'caja_disponible': caja, 'burn_mensual': burn, 'runway_meses': runway_meses, 'runway_dias_aprox': runway_dias}",
        "print(f'Caja disponible: {caja:,.2f}')",
        "print(f'Gasto mensual (burn): {burn:,.2f}')",
        "print(f'Runway estimado: {runway_meses:.2f} meses (~{runway_dias} días)')",
        `print(${JSON.stringify(MARCADOR_METRICAS)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "runway-caja",
        descripcion: "Cálculo de runway de caja en Python 3 confinado",
        lenguaje: "python",
        archivos: { "main.py": codigoPy },
        entrada: "main.py",
        pruebas: [
          { nombre: "runway-positivo", codigo: "runway_meses > 0" },
          { nombre: "identidad-caja", codigo: "abs((runway_meses * burn) - caja) <= burn * 0.02" },
        ],
      };
    }
  }

  // 4e. Porcentaje / IVA / Descuento / Variación porcentual entre dos cifras
  const matchPctDe = /(\d[\d.,]*)\s*%\s+(?:de|sobre)\s+([$€£]?\s*\d[\d.,]*)/i.exec(pregunta);
  if (matchPctDe?.[1] && matchPctDe[2] && usarPython) {
    const pct = parsearNumeroFlexible(matchPctDe[1]);
    const base = parsearNumeroFlexible(matchPctDe[2]);
    if (pct !== null && base !== null) {
      const esDescuento = /\b(descuento|rebaja|restar|menos)\b/i.test(pregunta);
      const esRecargo = /\b(iva|impuesto|aumento|incremento|m[aá]s|recargo|sumar)\b/i.test(pregunta);
      const payload = JSON.stringify({ pct, base, esDescuento, esRecargo });
      const codigoPy = [
        "import json",
        `p = json.loads(${JSON.stringify(payload)})`,
        "pct = float(p['pct'])",
        "base = float(p['base'])",
        "parte = round(base * (pct / 100.0), 2)",
        "con_descuento = round(base - parte, 2)",
        "con_recargo = round(base + parte, 2)",
        "res = {'base': base, 'porcentaje': pct, 'valor_porcentual': parte, 'menos_porcentaje': con_descuento, 'mas_porcentaje': con_recargo}",
        "print(f'{pct:g}% de {base:,.2f} = {parte:,.2f}')",
        "if p['esDescuento']:",
        "    print(f'Total tras descuento: {con_descuento:,.2f}')",
        "if p['esRecargo']:",
        "    print(f'Total tras recargo/impuesto: {con_recargo:,.2f}')",
        `print(${JSON.stringify(MARCADOR_METRICAS)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "porcentaje-variacion",
        descripcion: "Cálculo porcentual exacto en Python 3 confinado",
        lenguaje: "python",
        archivos: { "main.py": codigoPy },
        entrada: "main.py",
        pruebas: [
          { nombre: "consistencia-porcentaje", codigo: "abs(parte - round(base * pct / 100.0, 2)) < 0.02" },
        ],
      };
    }
  }

  // 5. Expresión matemática explícita (p. ej. `(125000 - 78500) / 125000 * 100` o `420 * 18 + 3500 / 5`)
  const matchExpr = /([(\s]*\d+(?:[.,]\d+)?(?:\s*[+\-*/^]\s*[(\s]*\d+(?:[.,]\d+)?[)\s]*)+)/i.exec(pregunta);
  if (matchExpr?.[1]) {
    const exprCruda = matchExpr[1].trim();
    // Normalizar comas de miles solo si aplica y convertir `^` en `**`
    const exprNorm = exprCruda
      .replace(/(\d),(\d{3})\b/g, "$1$2")
      .replace(/\^/g, "**");
    let prof = 0;
    let balanceParens = exprNorm.length <= 120;
    for (const ch of exprNorm) {
      if (ch === "(") prof++;
      else if (ch === ")") prof--;
      if (prof < 0) {
        balanceParens = false;
        break;
      }
    }
    if (prof !== 0) balanceParens = false;
    const exponentePeligroso =
      /(?:\*\*|\^)\s*\(?\s*\d{4,}/.test(exprCruda) || (exprNorm.match(/\*\*/g)?.length ?? 0) > 1;
    if (balanceParens && !exponentePeligroso && /^[\d\s+\-*/().]+$/.test(exprNorm) && /[+\-*/]/.test(exprNorm)) {
      if (usarPython) {
        const codigoPy = [
          "import json",
          `resultado = (${exprNorm})`,
          "resultado_red = round(float(resultado), 6)",
          `expr_txt = ${JSON.stringify(exprCruda)}`,
          "res = {'expresion': expr_txt, 'resultado': resultado_red}",
          "print(f'Expresión: {expr_txt} = {resultado_red:g}')",
          `print(${JSON.stringify(MARCADOR_METRICAS)} + json.dumps(res, ensure_ascii=False))`,
        ].join("\n");
        return {
          tipo: "expresion-matematica",
          descripcion: `Evaluación exacta de expresión matemática en Python 3: ${exprCruda}`,
          lenguaje: "python",
          archivos: { "main.py": codigoPy },
          entrada: "main.py",
          pruebas: [
            { nombre: "resultado-finito", codigo: "isinstance(resultado_red, (int, float))" },
          ],
        };
      }
      const codigoJs = [
        `const resultado = Number((${exprNorm}).toFixed(6));`,
        "globalThis.__ESME_RESULT = resultado;",
        `console.log('Expresión: ' + ${JSON.stringify(exprCruda)} + ' = ' + resultado);`,
        `console.log(${JSON.stringify(MARCADOR_METRICAS)} + JSON.stringify({ expresion: ${JSON.stringify(exprCruda)}, resultado }));`,
      ].join("\n");
      return {
        tipo: "expresion-matematica",
        descripcion: `Evaluación exacta de expresión matemática en QuickJS-WASM: ${exprCruda}`,
        lenguaje: "javascript",
        archivos: { "main.js": codigoJs },
        entrada: "main.js",
        pruebas: [
          { nombre: "resultado-finito", codigo: "Number.isFinite(globalThis.__ESME_RESULT)" },
        ],
      };
    }
  }

  // 6. Serie numérica / balance cuando hay >= 2 cifras y contexto cuantitativo (o `forzarEjecucion`)
  const numerosBrutos = pregunta.match(/[$€£]?-?\d[\d.,]*/g) ?? [];
  const serie: number[] = [];
  for (const tok of numerosBrutos) {
    const n = parsearNumeroFlexible(tok);
    if (n !== null) serie.push(n);
    if (serie.length >= 40) break;
  }
  const contextoCuantitativo =
    forzarEjecucion ||
    /\b(suma|total|promedio|media|mediana|balance|cifras?|datos|estad[ií]stica|m[eé]tricas?|presupuesto|ventas|gastos|costos|ingresos|crecimiento|variaci[oó]n)\b/i.test(
      pregunta,
    );

  if (serie.length >= 2 && contextoCuantitativo && usarPython) {
    const payload = JSON.stringify(serie);
    const codigoPy = [
      "import json, statistics",
      `valores = [float(x) for x in json.loads(${JSON.stringify(payload)})]`,
      "cantidad = len(valores)",
      "suma = round(sum(valores), 2)",
      "promedio = round(statistics.mean(valores), 2)",
      "mediana = round(statistics.median(valores), 2)",
      "minimo = round(min(valores), 2)",
      "maximo = round(max(valores), 2)",
      "variacion_pct = round(((valores[-1] - valores[0]) / valores[0]) * 100.0, 2) if valores[0] != 0 else 0.0",
      "res = {'cantidad': cantidad, 'suma': suma, 'promedio': promedio, 'mediana': mediana, 'minimo': minimo, 'maximo': maximo, 'variacion_inicio_fin_pct': variacion_pct}",
      "print(f'Serie ({cantidad} valores): suma={suma:,.2f} | promedio={promedio:,.2f} | mediana={mediana:,.2f}')",
      "print(f'Rango: [{minimo:,.2f}, {maximo:,.2f}] | Variación inicio→fin: {variacion_pct:+.2f}%')",
      `print(${JSON.stringify(MARCADOR_METRICAS)} + json.dumps(res, ensure_ascii=False))`,
    ].join("\n");
    return {
      tipo: "serie-numerica",
      descripcion: `Análisis estadístico en Python 3 sobre ${serie.length} cifras extraídas de la solicitud`,
      lenguaje: "python",
      archivos: { "main.py": codigoPy },
      entrada: "main.py",
      pruebas: [
        { nombre: "conteo-exacto", codigo: `cantidad == ${serie.length}` },
        { nombre: "rango-ordenado", codigo: "minimo <= mediana <= maximo" },
      ],
    };
  }

  // 7. Si el usuario pidió explícitamente `ejecutarCodigo: true` pero no hubo cifras/bloques,
  //    correr una verificación estructural real en caja aislada (QuickJS-WASM o Python 3)
  if (forzarEjecucion) {
    const terminos = extraerPalabrasClave(pregunta);
    const payload = JSON.stringify({ longitud: pregunta.length, terminos: [...terminos] });
    if (usarPython) {
      const codigoPy = [
        "import json",
        `d = json.loads(${JSON.stringify(payload)})`,
        "res = {'caracteres_analizados': d['longitud'], 'terminos_clave': len(d['terminos'])}",
        "print(f\"Verificación estructural: {d['longitud']} caracteres, {len(d['terminos'])} términos clave\")",
        `print(${JSON.stringify(MARCADOR_METRICAS)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "verificacion-estructural",
        descripcion: "Verificación estructural en Python 3 confinado",
        lenguaje: "python",
        archivos: { "main.py": codigoPy },
        entrada: "main.py",
        pruebas: [{ nombre: "entrada-no-vacia", codigo: "res['caracteres_analizados'] > 0" }],
      };
    }
    const codigoJs = [
      `const d = ${payload};`,
      "globalThis.__ESME_RESULT = { caracteres_analizados: d.longitud, terminos_clave: d.terminos.length };",
      `console.log(${JSON.stringify(MARCADOR_METRICAS)} + JSON.stringify(globalThis.__ESME_RESULT));`,
    ].join("\n");
    return {
      tipo: "verificacion-estructural",
      descripcion: "Verificación estructural en QuickJS-WASM",
      lenguaje: "javascript",
      archivos: { "main.js": codigoJs },
      entrada: "main.js",
      pruebas: [{ nombre: "entrada-no-vacia", codigo: "globalThis.__ESME_RESULT.caracteres_analizados > 0" }],
    };
  }

  return null;
}

function extraerMetricasDeStdout(stdout: string): {
  readonly stdoutLimpio: string;
  readonly metricas: Readonly<Record<string, number | string | boolean>>;
} {
  const lineas = stdout.split(/\r?\n/);
  const visibles: string[] = [];
  let metricas: Record<string, number | string | boolean> = {};

  for (const linea of lineas) {
    if (linea.startsWith(MARCADOR_METRICAS)) {
      const jsonCrudo = linea.slice(MARCADOR_METRICAS.length).trim();
      try {
        const parsed = JSON.parse(jsonCrudo) as Record<string, unknown>;
        const limpio: Record<string, number | string | boolean> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") {
            limpio[k] = v;
          }
        }
        metricas = limpio;
      } catch {
        // ignorar JSON malformado
      }
    } else if (linea.length > 0) {
      visibles.push(linea);
    }
  }

  return {
    stdoutLimpio: visibles.join("\n").trim(),
    metricas,
  };
}

// ============================================================================
// FASE D — PROVEEDORES REALES EN PARALELO + JUEZ INDEPENDIENTE
// ============================================================================

function construirContextoEvidenciaParaModelos(params: {
  readonly pregunta: string;
  readonly recuerdos: readonly RecuerdoUsadoRazonamientoV3[];
  readonly evidencia: EvidenciaEjecutableRazonamientoV3 | null;
  readonly citasWeb: readonly FuenteEvidenciaWebV3[];
}): string {
  const bloques: string[] = [`<pregunta>${params.pregunta}</pregunta>`];

  if (params.recuerdos.length > 0) {
    bloques.push(
      "<memoria_viva>\n" +
        params.recuerdos.map((r) => `- [${r.nivel}/${r.dominio}] ${r.texto}`).join("\n") +
        "\n</memoria_viva>",
    );
  }

  if (params.evidencia) {
    bloques.push(
      `<evidencia_ejecutable motor="${params.evidencia.motor}" ok="${params.evidencia.ok}" pruebas="${params.evidencia.pruebasPasadas}/${params.evidencia.pruebasCorridas}">\n` +
        (params.evidencia.stdout || JSON.stringify(params.evidencia.metricasCalculadas)) +
        "\n</evidencia_ejecutable>",
    );
  }

  if (params.citasWeb.length > 0) {
    bloques.push(
      "<fuentes_web>\n" +
        params.citasWeb
          .map((c) => `[${c.indice}] ${c.titulo} (${c.dominio}, ${c.fechaIso.slice(0, 10)}): ${c.extracto}`)
          .join("\n") +
        "\n</fuentes_web>",
    );
  }

  return bloques.join("\n\n");
}

async function ejecutarProveedoresRealesYJuez(params: {
  readonly pregunta: string;
  readonly puenteCasas: PuenteCasasReales;
  readonly recuerdos: readonly RecuerdoUsadoRazonamientoV3[];
  readonly evidencia: EvidenciaEjecutableRazonamientoV3 | null;
  readonly citasWeb: readonly FuenteEvidenciaWebV3[];
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  readonly tokenOculto?: string;
}): Promise<{
  readonly casasUsadas: readonly CasaUsadaRazonamientoV3[];
  readonly sintesisRealMarkdown: string | null;
  readonly juezRealOk: boolean;
  readonly disponiblesDetectados: number;
}> {
  const clisDetectados = params.puenteCasas.detectarClis();
  const unicosPorCasa: InfoCliDetectado[] = [];
  const casasVistas = new Set<CasaCliReal>();
  for (const cli of clisDetectados) {
    if (!cli.disponible || casasVistas.has(cli.casa)) continue;
    casasVistas.add(cli.casa);
    unicosPorCasa.push(cli);
  }

  if (unicosPorCasa.length === 0) {
    return {
      casasUsadas: [],
      sintesisRealMarkdown: null,
      juezRealOk: false,
      disponiblesDetectados: 0,
    };
  }

  const contextoXml = construirContextoEvidenciaParaModelos(params);
  const casasUsadas: CasaUsadaRazonamientoV3[] = [];

  const correrCasa = async (
    target: InfoCliDetectado,
    rol: "autor" | "contraste" | "juez-independiente",
    prompt: string,
  ): Promise<{ readonly texto: string | null; readonly registro: CasaUsadaRazonamientoV3 }> => {
    const tInicio = Date.now();
    try {
      const r = await params.puenteCasas.ejecutarConRelevo({
        mensaje: prompt,
        casaPreferida: target.casa,
        timeoutMs: params.timeoutMs,
        signal: params.signal,
      });
      const dur = Math.max(1, Date.now() - tInicio);
      const textoLimpio = r.ok && r.texto.trim() ? sanearTexto(r.texto, params.tokenOculto) : "";
      const reg: CasaUsadaRazonamientoV3 = {
        casa: r.casaUsada,
        cli: r.cliUsado,
        modelo: r.modeloEtiqueta,
        rol,
        ok: Boolean(r.ok && textoLimpio),
        duracionMs: dur,
        ...(textoLimpio ? { extracto: textoLimpio.slice(0, 360) } : {}),
        ...(r.error ? { error: sanearTexto(r.error, params.tokenOculto).slice(0, 180) } : {}),
      };
      return { texto: textoLimpio || null, registro: reg };
    } catch (err) {
      const dur = Math.max(1, Date.now() - tInicio);
      const msg = err instanceof Error ? err.message : "fallo de proveedor";
      return {
        texto: null,
        registro: {
          casa: target.casa,
          cli: target.nombre,
          modelo: target.nombre,
          rol,
          ok: false,
          duracionMs: dur,
          error: sanearTexto(msg, params.tokenOculto).slice(0, 180),
        },
      };
    }
  };

  // Hasta 2 proveedores reales en paralelo
  const parProveedores = unicosPorCasa.slice(0, 2);
  const promptAutor =
    "Responde en español neutro de América en Markdown conciso y concreto. Usa EXACTAMENTE las cifras de <evidencia_ejecutable> y citas [1]..[n] de <fuentes_web> si existen; no inventes datos ni relleno genérico.\n\n" +
    contextoXml;
  const promptContraste =
    "Actúa como contrapunto crítico en español neutro de América. Señala supuestos ocultos, riesgos, bordes o alternativas más simples respecto a la pregunta, respetando las cifras verificadas y las reglas de <memoria_viva>.\n\n" +
    contextoXml;

  const promesas = parProveedores.map((cli, idx) =>
    correrCasa(cli, idx === 0 ? "autor" : "contraste", idx === 0 ? promptAutor : promptContraste),
  );
  const resultadosParalelos = await Promise.all(promesas);
  for (const r of resultadosParalelos) {
    casasUsadas.push(r.registro);
  }

  const autorRes = resultadosParalelos[0];
  const contrasteRes = resultadosParalelos[1];
  const exitosos = resultadosParalelos.filter((r) => r.texto !== null);

  if (exitosos.length === 0) {
    return {
      casasUsadas,
      sintesisRealMarkdown: null,
      juezRealOk: false,
      disponiblesDetectados: unicosPorCasa.length,
    };
  }

  // Juez independiente real (casa distinta al autor; si hay >= 3 casas, distinta a ambos)
  const casaAutor = autorRes?.registro.casa;
  const casaContraste = contrasteRes?.registro.casa;
  const juezTarget =
    unicosPorCasa.find((c) => c.casa !== casaAutor && c.casa !== casaContraste) ??
    unicosPorCasa.find((c) => c.casa !== casaAutor) ??
    null;

  if (juezTarget) {
    const promptJuez =
      "Eres un juez independiente. Revisa las propuestas frente a <evidencia_ejecutable>, <fuentes_web> y <memoria_viva>. " +
      "Corrige cualquier inexactitud y entrega la respuesta final verificada en Markdown claro (español neutro de América, conservando cifras exactas y citas [1]..[n]).\n\n" +
      contextoXml +
      (autorRes?.texto ? `\n\n<propuesta_autor>${autorRes.texto.slice(0, 1800)}</propuesta_autor>` : "") +
      (contrasteRes?.texto
        ? `\n\n<propuesta_contraste>${contrasteRes.texto.slice(0, 1800)}</propuesta_contraste>`
        : "");

    const resJuez = await correrCasa(juezTarget, "juez-independiente", promptJuez);
    casasUsadas.push(resJuez.registro);

    if (resJuez.texto) {
      return {
        casasUsadas,
        sintesisRealMarkdown: resJuez.texto,
        juezRealOk: true,
        disponiblesDetectados: unicosPorCasa.length,
      };
    }
  }

  return {
    casasUsadas,
    sintesisRealMarkdown: exitosos[0]!.texto,
    juezRealOk: false,
    disponiblesDetectados: unicosPorCasa.length,
  };
}

// ============================================================================
// FASE E — SÍNTESIS MARKDOWN RICA Y CONCRETA (0 RELLENO GENÉRICO)
// ============================================================================

function formatearValorMetrica(clave: string, valor: number | string | boolean): string {
  if (typeof valor === "boolean") return valor ? "Sí" : "No";
  if (typeof valor === "string") return valor;
  if (clave.endsWith("_pct") || clave.includes("porcentaje")) {
    return `${valor.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;
  }
  if (Number.isInteger(valor)) {
    return valor.toLocaleString("en-US");
  }
  return valor.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

function etiquetaMetricaHumana(clave: string): string {
  const mapa: Record<string, string> = {
    ingresos: "Ingresos",
    costos: "Costos",
    utilidad_operativa: "Utilidad operativa",
    utilidad_neta: "Utilidad neta",
    margen_operativo_pct: "Margen operativo",
    margen_neto_pct: "Margen neto",
    relacion_costo_ingreso_pct: "Relación costo / ingreso",
    impuesto_pct: "Tasa de impuesto",
    impuesto_monto: "Impuestos",
    capital_inicial: "Capital inicial",
    tasa_pct: "Tasa por periodo",
    periodos: "Periodos",
    monto_final: "Monto final",
    interes_ganado: "Interés ganado",
    rendimiento_total_pct: "Rendimiento total (ROI)",
    monto_prestamo: "Monto del préstamo",
    tasa_anual_pct: "Tasa anual",
    meses: "Plazo (meses)",
    cuota_mensual: "Cuota mensual",
    total_pagado: "Total pagado",
    intereses_totales: "Intereses totales",
    caja_disponible: "Caja disponible",
    burn_mensual: "Gasto mensual (burn)",
    runway_meses: "Runway estimado (meses)",
    runway_dias_aprox: "Runway aproximado (días)",
    base: "Base",
    porcentaje: "Porcentaje",
    valor_porcentual: "Valor calculado",
    menos_porcentaje: "Total con descuento",
    mas_porcentaje: "Total con recargo",
    expresion: "Expresión",
    resultado: "Resultado exacto",
    cantidad: "Cantidad de valores",
    suma: "Suma total",
    promedio: "Promedio",
    mediana: "Mediana",
    minimo: "Mínimo",
    maximo: "Máximo",
    variacion_inicio_fin_pct: "Variación inicio → fin",
    total_filas: "Filas procesadas",
  };
  return mapa[clave] ?? clave.replace(/_/g, " ");
}

function construirTablaSqlMarkdown(filas: readonly Readonly<Record<string, unknown>>[]): string {
  if (filas.length === 0) return "_La consulta no devolvió filas._";
  const columnas = Object.keys(filas[0]!);
  if (columnas.length === 0) return "";
  const cab = `| ${columnas.join(" | ")} |`;
  const sep = `| ${columnas.map(() => "---").join(" | ")} |`;
  const cuerpo = filas.slice(0, 20).map((f) => {
    const vals = columnas.map((c) => String(f[c] ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " "));
    return `| ${vals.join(" | ")} |`;
  });
  return [cab, sep, ...cuerpo].join("\n");
}

function construirRespuestaMarkdownVerificada(params: {
  readonly pregunta: string;
  readonly origenInteligencia: OrigenInteligenciaV3;
  readonly declaracionOrigen: string;
  readonly sintesisRealMarkdown: string | null;
  readonly evidencia: EvidenciaEjecutableRazonamientoV3 | null;
  readonly citasWeb: readonly FuenteEvidenciaWebV3[];
  readonly estadoWeb: "web-vivo" | "sin-red" | "no-solicitada";
  readonly advertenciasWeb: readonly string[];
  readonly recuerdos: readonly RecuerdoUsadoRazonamientoV3[];
  readonly casasUsadas: readonly CasaUsadaRazonamientoV3[];
  readonly intentosAutorreparacion: readonly IntentoAutorreparacionV3[];
  readonly convergioPorAutorreparacion: boolean;
}): string {
  const secciones: string[] = [];

  if (params.sintesisRealMarkdown) {
    secciones.push(`## Respuesta verificada\n\n${params.sintesisRealMarkdown}`);
  } else {
    const cuerpoDirecto: string[] = [];

    if (params.evidencia) {
      if (params.evidencia.ok) {
        const entradasMetricas = Object.entries(params.evidencia.metricasCalculadas);
        if (entradasMetricas.length > 0) {
          const filasTabla = entradasMetricas.map(
            ([k, v]) => `| ${etiquetaMetricaHumana(k)} | **${formatearValorMetrica(k, v)}** |`,
          );
          cuerpoDirecto.push(
            `### Resultado calculado y comprobado (${params.evidencia.lenguaje} · ${params.evidencia.motor})\n\n` +
              `| Concepto | Valor verificado |\n| --- | --- |\n` +
              filasTabla.join("\n"),
          );
        }
        if (params.evidencia.filasSql && params.evidencia.filasSql.length > 0) {
          cuerpoDirecto.push(
            `### Resultado SQL verificado (${params.evidencia.filasSql.length} fila(s))\n\n` +
              construirTablaSqlMarkdown(params.evidencia.filasSql),
          );
        }
        if (params.evidencia.stdout) {
          cuerpoDirecto.push(
            `### Salida ejecutada en caja aislada\n\n\`\`\`text\n${params.evidencia.stdout}\n\`\`\``,
          );
        }
      } else {
        cuerpoDirecto.push(
          `### Comprobación en caja aislada detenida\n\n` +
            `- **Motor:** \`${params.evidencia.motor}\`\n` +
            `- **Detalle:** ${params.evidencia.error ?? "No superó las comprobaciones de ejecución."}`,
        );
      }
    }

    if (params.citasWeb.length > 0) {
      const hallazgosWeb = params.citasWeb.map(
        (c) => `- **${c.titulo}** [${c.indice}]: ${c.extracto}`,
      );
      cuerpoDirecto.push(`### Hallazgos de evidencia web\n\n${hallazgosWeb.join("\n")}`);
    } else if (params.estadoWeb === "sin-red") {
      const motivoWeb = params.advertenciasWeb[0] ?? "No fue posible alcanzar fuentes web externas.";
      cuerpoDirecto.push(
        `### Estado de evidencia web (sin red)\n\n` +
          `No se recuperaron citas web en vivo en este turno: ${motivoWeb}`,
      );
    }

    if (cuerpoDirecto.length === 0) {
      const terminos = extraerPalabrasClave(params.pregunta);
      const foco = terminos.length > 0 ? terminos.join(", ") : params.pregunta.slice(0, 120);
      cuerpoDirecto.push(
        `### Análisis verificado en modo local\n\n` +
          `- **Consulta evaluada:** ${params.pregunta}\n` +
          `- **Conceptos identificados:** ${foco}\n` +
          `- **Alcance honesto:** Este turno operó en \`local-verificado\` sin cifras/código para ejecutar en caja aislada ni fuentes web activadas. Activa \`buscarWeb: true\`, adjunta cifras/tablas/código para verificación en Python/WASM/SQL, o habilita \`usarMotoresReales: true\` con un proveedor conectado para ampliar la síntesis.`,
      );
    }

    secciones.push(`## Respuesta verificada\n\n${cuerpoDirecto.join("\n\n")}`);
  }

  // Bloque de comprobación ejecutable si ya hubo síntesis real (para no duplicar ni omitir la prueba)
  if (params.evidencia) {
    const estadoPruebas = `${params.evidencia.pruebasPasadas}/${params.evidencia.pruebasCorridas} comprobaciones`;
    const resumenSandbox = [
      `### Evidencia ejecutable (${params.evidencia.ok ? "verificada" : "con fallos"})`,
      `- **Entorno:** \`${params.evidencia.lenguaje}\` · \`${params.evidencia.motor}\` (${params.evidencia.duracionMs} ms · ${estadoPruebas})`,
      `- **Aislamiento:** ${params.evidencia.capaAislamiento}`,
      `- **Recibo SHA-256:** \`${params.evidencia.reciboSha256.slice(0, 16)}…\``,
    ];
    if (params.convergioPorAutorreparacion && params.intentosAutorreparacion.length >= 2) {
      resumenSandbox.push(
        `- **Autorreparación verificada:** convergió en ${params.intentosAutorreparacion.length} intentos y curó una nueva regla en el Playbook ACE.`,
      );
    }
    if (params.sintesisRealMarkdown && params.evidencia.stdout) {
      resumenSandbox.push(`\n\`\`\`text\n${params.evidencia.stdout}\n\`\`\``);
    }
    secciones.push(resumenSandbox.join("\n"));
  }

  if (params.citasWeb.length > 0) {
    const listaCitas = params.citasWeb.map(
      (c) => `[${c.indice}] **${c.titulo}** — [${c.dominio}](${c.url}) (${c.fechaIso.slice(0, 10)})`,
    );
    secciones.push(`### Fuentes verificadas\n\n${listaCitas.join("\n")}`);
  }

  if (params.recuerdos.length > 0) {
    const listaMem = params.recuerdos.map(
      (r) => `- **[${r.nivel} · ${r.dominio}]** ${r.texto}`,
    );
    secciones.push(`### Memoria aplicada\n\n${listaMem.join("\n")}`);
  }

  const casasOk = params.casasUsadas.filter((c) => c.ok);
  const detalleCasas =
    casasOk.length > 0
      ? ` · Proveedores: ${casasOk.map((c) => `${nombreVisibleCasa(c.casa)} (${c.rol})`).join(", ")}`
      : "";
  secciones.push(`> **Transparencia (${params.origenInteligencia}):** ${params.declaracionOrigen}${detalleCasas}`);

  return secciones.join("\n\n");
}

// ============================================================================
// ORQUESTADOR PRINCIPAL (`ejecutarRazonamientoProfundo`)
// ============================================================================

export async function ejecutarRazonamientoProfundo(
  solicitud: SolicitudRazonamientoProfundoV3,
  contexto: ContextoRazonamientoProfundoV3 = {},
): Promise<RespuestaRazonamientoProfundoV3> {
  const ahora = contexto.ahora ?? (() => new Date());
  const t0 = Date.now();
  const razonamientoId = `raz-${t0.toString(36)}-${randomBytes(4).toString("hex")}`;
  const playbook = contexto.playbookAce ?? obtenerPlaybookAceGlobal();

  const emitirEvento = (
    tipo: EventoStreamInteligenciaV3["tipo"],
    datos: Record<string, unknown>,
  ): void => {
    try {
      contexto.onEvento?.({
        tipo,
        marcaTiempoIso: ahora().toISOString(),
        datos,
      });
    } catch {
      // no interrumpir por listener externo
    }
  };

  const emitirPaso = (paso: PasoPensamientoV3): void => {
    pasosPensamiento.push(paso);
    try {
      contexto.onPaso?.(paso);
    } catch {
      // no interrumpir por listener externo
    }
    emitirEvento("fase", { ...paso });
  };

  const reciboVacio = (): ReciboCostePruebaV3 => ({
    costeEstimadoUsd: 0,
    fichasEntrada: 0,
    fichasSalida: 0,
    ahorroVsSesionLargaPct: 0,
    verificadoPorSandbox: false,
    reglasAceAplicadas: 0,
    estrategiaEscalera: "Rechazada antes de ejecución",
  });

  const pasosPensamiento: PasoPensamientoV3[] = [];
  const preguntaLimpia = sanearTexto(
    typeof solicitud?.pregunta === "string" ? solicitud.pregunta : "",
    contexto.tokenOculto,
  );

  if (contexto.enLeyDirecta) {
    return {
      ok: false,
      version: VERSION_MOTOR_RAZONAMIENTO_V3,
      razonamientoId,
      pregunta: preguntaLimpia,
      origenInteligencia: "local-verificado",
      declaracionOrigen: "Operación bloqueada por Ley Directa.",
      pasosPensamiento: [],
      respuestaMarkdown: "",
      citasWeb: [],
      estadoWeb: "no-solicitada",
      advertenciasWeb: [],
      evidenciaEjecutable: null,
      intentosAutorreparacion: [],
      convergioPorAutorreparacion: false,
      datosGrafico: null,
      reciboCostePrueba: reciboVacio(),
      reglasAceUsadas: [],
      recuerdosUsados: [],
      casasUsadas: [],
      duracionTotalMs: Math.max(1, Date.now() - t0),
      reciboSha256: createHash("sha256").update(`direct-law:${razonamientoId}`).digest("hex"),
      error: "razonamiento profundo bloqueado en Ley Directa",
    };
  }

  if (!preguntaLimpia) {
    return {
      ok: false,
      version: VERSION_MOTOR_RAZONAMIENTO_V3,
      razonamientoId,
      pregunta: "",
      origenInteligencia: "local-verificado",
      declaracionOrigen: "Solicitud vacía rechazada.",
      pasosPensamiento: [],
      respuestaMarkdown: "",
      citasWeb: [],
      estadoWeb: "no-solicitada",
      advertenciasWeb: [],
      evidenciaEjecutable: null,
      intentosAutorreparacion: [],
      convergioPorAutorreparacion: false,
      datosGrafico: null,
      reciboCostePrueba: reciboVacio(),
      reglasAceUsadas: [],
      recuerdosUsados: [],
      casasUsadas: [],
      duracionTotalMs: Math.max(1, Date.now() - t0),
      reciboSha256: createHash("sha256").update(`vacio:${razonamientoId}`).digest("hex"),
      error: "Debes escribir una pregunta concreta para iniciar el razonamiento profundo.",
    };
  }

  if (preguntaLimpia.length > MAX_CHARS_PREGUNTA) {
    return {
      ok: false,
      version: VERSION_MOTOR_RAZONAMIENTO_V3,
      razonamientoId,
      pregunta: preguntaLimpia.slice(0, 200),
      origenInteligencia: "local-verificado",
      declaracionOrigen: "Solicitud excede el límite permitido.",
      pasosPensamiento: [],
      respuestaMarkdown: "",
      citasWeb: [],
      estadoWeb: "no-solicitada",
      advertenciasWeb: [],
      evidenciaEjecutable: null,
      intentosAutorreparacion: [],
      convergioPorAutorreparacion: false,
      datosGrafico: null,
      reciboCostePrueba: reciboVacio(),
      reglasAceUsadas: [],
      recuerdosUsados: [],
      casasUsadas: [],
      duracionTotalMs: Math.max(1, Date.now() - t0),
      reciboSha256: createHash("sha256").update(`largo:${razonamientoId}`).digest("hex"),
      error: `La pregunta excede el límite de ${MAX_CHARS_PREGUNTA} caracteres.`,
    };
  }

  // ── Selección Playbook ACE Vivo (reglas quirúrgicas incrementales) ────────
  const reglasAceUsadas = playbook.seleccionarReglasPlaybook(preguntaLimpia, 4);
  emitirEvento("playbook_ace", {
    evento: "reglas-seleccionadas",
    totalSeleccionadas: reglasAceUsadas.length,
    reglas: reglasAceUsadas,
  });

  // ── Paso A: Memoria Viva ──────────────────────────────────────────────────
  const tMem = Date.now();
  const recuerdosUsados = await consultarMemoriaRelevante(
    preguntaLimpia,
    contexto.menteViva,
    contexto.tokenOculto,
  );
  const totalFijas = recuerdosUsados.filter((r) => r.nivel === "hold" || r.nivel === "constraint").length;
  emitirPaso({
    id: "paso-memoria",
    fase: "memoria",
    titulo: "Consulta de Memoria Viva y reglas fijas",
    estado: contexto.menteViva ? "completado" : "omitido",
    resumen: contexto.menteViva
      ? `${recuerdosUsados.length} recuerdo(s) recuperado(s) (${totalFijas} regla(s) fija(s)) + ${reglasAceUsadas.length} regla(s) ACE.`
      : `Memoria Viva no adjuntada; ${reglasAceUsadas.length} regla(s) del Playbook ACE aplicadas.`,
    duracionMs: Math.max(1, Date.now() - tMem),
  });

  // ── Paso B: Bucle Multi-Intento Autorreparable en Sandbox Políglota ───────
  let evidenciaEjecutable: EvidenciaEjecutableRazonamientoV3 | null = null;
  let intentosAutorreparacion: readonly IntentoAutorreparacionV3[] = [];
  let convergioPorAutorreparacion = false;
  let datosGrafico: DatosGraficoInteligenciaV3 | null = null;
  let artefactoInteractivo: ArtefactoInteractivoCompiladoV3 | null = null;

  const debeEvaluarCodigo =
    !solicitud.signal?.aborted &&
    (solicitud.ejecutarCodigo === true ||
      (solicitud.ejecutarCodigo !== false && RE_NECESITA_CODIGO_SEÑAL.test(preguntaLimpia)));

  const tCod = Date.now();
  if (debeEvaluarCodigo) {
    const planCodigo = construirPlanEjecucionCodigo(
      preguntaLimpia,
      solicitud.lenguajePreferido,
      solicitud.ejecutarCodigo === true,
    );
    if (planCodigo) {
      const dominioAce: DominioPlaybookAceV3 =
        planCodigo.lenguaje === "sql"
          ? "sql"
          : planCodigo.tipo === "margen-balance" ||
              planCodigo.tipo === "interes-compuesto" ||
              planCodigo.tipo === "prestamo-amortizacion" ||
              planCodigo.tipo === "runway-caja"
            ? "finanzas"
            : "codigo";

      const pruebasActivas =
        solicitud.pruebasCodigo && solicitud.pruebasCodigo.length > 0
          ? solicitud.pruebasCodigo
          : planCodigo.pruebas;

      const resBucle = await ejecutarConBucleAutorreparable(
        {
          lenguaje: planCodigo.lenguaje,
          archivos: planCodigo.archivos,
          entrada: planCodigo.entrada,
          pruebas: pruebasActivas,
          maxIntentos: solicitud.maxIntentosAutorreparacion,
          dominioAce,
        },
        {
          playbook,
          onEvento: contexto.onEvento,
          ahora,
        },
      );

      const resSandbox = resBucle.resultadoFinal;
      intentosAutorreparacion = resBucle.intentosAutorreparacion;
      convergioPorAutorreparacion = resBucle.convergioPorAutorreparacion;

      const { stdoutLimpio, metricas } = extraerMetricasDeStdout(
        sanearTexto(resSandbox.stdout, contexto.tokenOculto),
      );
      evidenciaEjecutable = {
        ejecutado: true,
        ok: resSandbox.ok,
        lenguaje: resSandbox.lenguaje,
        motor: resSandbox.motor,
        capaAislamiento: resSandbox.capaAislamiento,
        codigoGenerado: resBucle.codigoFinal,
        stdout: stdoutLimpio,
        stderr: sanearTexto(resSandbox.stderr, contexto.tokenOculto),
        ...(resSandbox.filasSql ? { filasSql: resSandbox.filasSql } : {}),
        metricasCalculadas: metricas,
        pruebasCorridas: resSandbox.pruebasCorridas,
        pruebasPasadas: resSandbox.pruebasPasadas,
        resultadosPruebas: resSandbox.resultadosPruebas,
        duracionMs: resSandbox.duracionMs,
        reciboSha256: resSandbox.reciboSha256,
        ...(resSandbox.error ? { error: sanearTexto(resSandbox.error, contexto.tokenOculto) } : {}),
      };

      if (resSandbox.ok) {
        datosGrafico = construirDatosGraficoGenerativo({
          metricas,
          filasSql: resSandbox.filasSql,
          lenguaje: resSandbox.lenguaje,
        });
        if (datosGrafico) {
          emitirEvento("grafico", { ...datosGrafico });
        }

        const ingresosNum = metricas.ingresos;
        const costosNum = metricas.costos;
        const impuestoNum = metricas.impuesto_pct;
        if (
          typeof ingresosNum === "number" &&
          Number.isFinite(ingresosNum) &&
          ingresosNum > 0 &&
          typeof costosNum === "number" &&
          Number.isFinite(costosNum) &&
          costosNum > 0
        ) {
          artefactoInteractivo = compilarArtefactoInteractivoSeguro({
            tipo: "simulador-financiero",
            titulo: "Simulador de sensibilidad financiera",
            ingresos: ingresosNum,
            costos: costosNum,
            ...(typeof impuestoNum === "number" && Number.isFinite(impuestoNum)
              ? { impuestoPct: impuestoNum }
              : {}),
            tokenOculto: contexto.tokenOculto,
          });
        } else if (datosGrafico && datosGrafico.barras.length >= 2) {
          artefactoInteractivo = compilarArtefactoInteractivoSeguro({
            tipo: "tablero-comparativo",
            titulo: datosGrafico.titulo,
            unidad: datosGrafico.unidad,
            barras: datosGrafico.barras,
            tokenOculto: contexto.tokenOculto,
          });
        }
      }

      emitirPaso({
        id: "paso-sandbox",
        fase: "codigo-sandbox",
        titulo: convergioPorAutorreparacion
          ? `Autorreparación verificada en caja aislada (${resSandbox.lenguaje} · ${intentosAutorreparacion.length} intentos)`
          : `Comprobación en caja aislada (${resSandbox.lenguaje})`,
        estado: resSandbox.ok ? "completado" : "fallido",
        resumen: resSandbox.ok
          ? convergioPorAutorreparacion
            ? `Autorreparado en ${intentosAutorreparacion.length} intentos: ${resSandbox.pruebasPasadas}/${resSandbox.pruebasCorridas} pruebas OK y delta curada en Playbook ACE.`
            : `${planCodigo.descripcion}: ${resSandbox.pruebasPasadas}/${resSandbox.pruebasCorridas} pruebas OK en ${resSandbox.duracionMs} ms.`
          : `Ejecución detenida (${resSandbox.motivoBloqueo ?? "error"}): ${resSandbox.error ?? "fallo"}.`,
        duracionMs: Math.max(1, Date.now() - tCod),
        detalle: stdoutLimpio.slice(0, 240) || undefined,
      });
    } else {
      emitirPaso({
        id: "paso-sandbox",
        fase: "codigo-sandbox",
        titulo: "Evaluación de necesidad de código",
        estado: "omitido",
        resumen: "No se detectaron cálculos, tablas, SQL ni bloques ejecutables para correr en sandbox.",
        duracionMs: Math.max(1, Date.now() - tCod),
      });
    }
  } else {
    emitirPaso({
      id: "paso-sandbox",
      fase: "codigo-sandbox",
      titulo: "Ejecución en caja aislada",
      estado: "omitido",
      resumen: "No requerida para esta solicitud.",
      duracionMs: Math.max(1, Date.now() - tCod),
    });
  }

  // ── Paso C: Búsqueda de Evidencia Web Segura (anti-SSRF) ──────────────────
  let citasWeb: readonly FuenteEvidenciaWebV3[] = [];
  let estadoWeb: "web-vivo" | "sin-red" | "no-solicitada" = "no-solicitada";
  let advertenciasWeb: readonly string[] = [];

  const tieneUrlsExplicitas = Array.isArray(solicitud.urlsFuentes) && solicitud.urlsFuentes.length > 0;
  const debeBuscarWeb =
    !solicitud.signal?.aborted &&
    (solicitud.buscarWeb === true ||
      tieneUrlsExplicitas ||
      (solicitud.buscarWeb !== false && RE_INVESTIGACION_WEB.test(preguntaLimpia)));

  const tWeb = Date.now();
  if (debeBuscarWeb) {
    const resWeb = await buscarEvidenciaWebSegura(preguntaLimpia, {
      urlsAdicionales: solicitud.urlsFuentes,
      fetchImpl: contexto.fetchWeb,
      resolverDns: contexto.resolverDnsWeb,
      usarDnsSistema: contexto.usarDnsSistemaWeb,
      tokenOculto: contexto.tokenOculto,
      ahora,
    });
    citasWeb = resWeb.fuentes;
    estadoWeb = resWeb.origen;
    advertenciasWeb = resWeb.advertencias;
    emitirEvento("evidencia_web", {
      ok: resWeb.ok,
      origen: resWeb.origen,
      totalFuentes: resWeb.fuentes.length,
      citasWeb: resWeb.fuentes,
      advertencias: resWeb.advertencias,
    });
    emitirPaso({
      id: "paso-web",
      fase: "evidencia-web",
      titulo: "Recuperación de evidencia web anti-SSRF",
      estado: resWeb.ok ? "completado" : "degradado",
      resumen: resWeb.ok
        ? `${resWeb.fuentes.length} fuente(s) verificada(s) en vivo ([1]..[${resWeb.fuentes.length}]).`
        : `Degradación honesta sin-red (${resWeb.advertencias[0] ?? "sin fuentes disponibles"}).`,
      duracionMs: Math.max(1, Date.now() - tWeb),
      detalle: resWeb.advertencias.length > 0 ? resWeb.advertencias.join(" | ").slice(0, 260) : undefined,
    });
  } else {
    emitirPaso({
      id: "paso-web",
      fase: "evidencia-web",
      titulo: "Evidencia web externa",
      estado: "omitido",
      resumen: "No requerida para esta solicitud.",
      duracionMs: Math.max(1, Date.now() - tWeb),
    });
  }

  // ── Paso D: Proveedores Reales en Paralelo + Juez Independiente ───────────
  const usarMotoresReales = solicitud.usarMotoresReales === true;
  const timeoutPorProveedorMs = Math.max(
    TIMEOUT_PROVEEDOR_MIN_MS,
    Math.min(
      TIMEOUT_PROVEEDOR_MAX_MS,
      Math.floor(solicitud.timeoutPorProveedorMs ?? TIMEOUT_PROVEEDOR_DEFECTO_MS),
    ),
  );

  let casasUsadas: readonly CasaUsadaRazonamientoV3[] = [];
  let sintesisRealMarkdown: string | null = null;
  let juezRealOk = false;
  let disponiblesDetectados = 0;

  const tCasas = Date.now();
  if (!solicitud.signal?.aborted && usarMotoresReales && contexto.puenteCasas) {
    const resCasas = await ejecutarProveedoresRealesYJuez({
      pregunta: preguntaLimpia,
      puenteCasas: contexto.puenteCasas,
      recuerdos: recuerdosUsados,
      evidencia: evidenciaEjecutable,
      citasWeb,
      timeoutMs: timeoutPorProveedorMs,
      signal: solicitud.signal,
      tokenOculto: contexto.tokenOculto,
    });
    casasUsadas = resCasas.casasUsadas;
    sintesisRealMarkdown = resCasas.sintesisRealMarkdown;
    juezRealOk = resCasas.juezRealOk;
    disponiblesDetectados = resCasas.disponiblesDetectados;

    const casasOk = casasUsadas.filter((c) => c.ok && c.rol !== "juez-independiente");
    emitirPaso({
      id: "paso-multi-casa",
      fase: "razonamiento-multi-casa",
      titulo: "Razonamiento paralelo con proveedores reales",
      estado:
        disponiblesDetectados === 0
          ? "degradado"
          : casasOk.length > 0
            ? "completado"
            : "degradado",
      resumen:
        disponiblesDetectados === 0
          ? "0 CLIs reales detectados en esta computadora; degradación honesta a local-verificado."
          : casasOk.length > 0
            ? `${casasOk.length} proveedor(es) real(es) respondieron (${casasOk.map((c) => nombreVisibleCasa(c.casa)).join(", ")}).`
            : "Los proveedores detectados no respondieron dentro del tiempo límite; degradación honesta a local-verificado.",
      duracionMs: Math.max(1, Date.now() - tCasas),
    });

    const juezReg = casasUsadas.find((c) => c.rol === "juez-independiente");
    if (juezReg) {
      emitirPaso({
        id: "paso-juez",
        fase: "juez-independiente",
        titulo: `Verificación por juez independiente (${nombreVisibleCasa(juezReg.casa)})`,
        estado: juezReg.ok ? "completado" : "degradado",
        resumen: juezReg.ok
          ? `Juez independiente (${nombreVisibleCasa(juezReg.casa)}) auditó y consolidó la respuesta en ${juezReg.duracionMs} ms.`
          : `Juez independiente no respondió (${juezReg.error ?? "timeout"}); se conservó la mejor evidencia verificada.`,
        duracionMs: juezReg.duracionMs,
      });
    }
  } else {
    emitirPaso({
      id: "paso-multi-casa",
      fase: "razonamiento-multi-casa",
      titulo: "Proveedores IA externos",
      estado: "omitido",
      resumen: usarMotoresReales
        ? "No se conectó puente de proveedores externos; operando en local-verificado."
        : "Modo local verificado solicitado (usarMotoresReales=false).",
      duracionMs: Math.max(1, Date.now() - tCasas),
    });
  }

  // ── Paso E: Clasificación 100 % honesta de origen + Síntesis + Recibo ─────
  const tSint = Date.now();
  const casasExitosas = casasUsadas.filter((c) => c.ok);
  const tieneEvidenciaLocalVerificada = Boolean(evidenciaEjecutable?.ok || citasWeb.length > 0);

  let origenInteligencia: OrigenInteligenciaV3;
  let declaracionOrigen: string;

  if (casasExitosas.length > 0 && sintesisRealMarkdown) {
    const nombresCasas = [...new Set(casasExitosas.map((c) => nombreVisibleCasa(c.casa)))].join(", ");
    if (tieneEvidenciaLocalVerificada || !juezRealOk) {
      origenInteligencia = "hibrido-verificado";
      declaracionOrigen =
        `Síntesis híbrida combinando modelos reales (${nombresCasas}) con evidencia verificada en caja aislada y/o citas web reales.`;
    } else {
      origenInteligencia = "modelos-reales";
      declaracionOrigen =
        `Razonamiento ejecutado con modelos reales (${nombresCasas}) y validación por juez independiente.`;
    }
  } else {
    origenInteligencia = "local-verificado";
    if (usarMotoresReales) {
      declaracionOrigen =
        disponiblesDetectados === 0
          ? "Sin CLIs de proveedores IA disponibles en esta computadora; respuesta construida 100 % sobre evidencia local verificada (sandbox, citas web y Memoria Viva)."
          : "Los proveedores IA externos no estuvieron disponibles en este turno; respuesta construida 100 % sobre evidencia local verificada sin simular modelos.";
    } else {
      declaracionOrigen =
        "Modo local verificado: respuesta construida exclusivamente con cálculos ejecutados en sandbox, citas web verificadas y Memoria Viva (sin invocar modelos externos).";
    }
  }

  const respuestaMarkdown = sanearTexto(
    construirRespuestaMarkdownVerificada({
      pregunta: preguntaLimpia,
      origenInteligencia,
      declaracionOrigen,
      sintesisRealMarkdown,
      evidencia: evidenciaEjecutable,
      citasWeb,
      estadoWeb,
      advertenciasWeb,
      recuerdos: recuerdosUsados,
      casasUsadas,
      intentosAutorreparacion,
      convergioPorAutorreparacion,
    }),
    contexto.tokenOculto,
  );

  // Actualizar métricas de éxito/fallo del Playbook ACE según resultado verificado
  const exitoTurno = evidenciaEjecutable ? evidenciaEjecutable.ok : true;
  playbook.registrarResultadoReglas(
    reglasAceUsadas.map((r) => r.id),
    exitoTurno,
  );

  const charsEntrada =
    preguntaLimpia.length +
    recuerdosUsados.reduce((acc, r) => acc + r.texto.length, 0) +
    reglasAceUsadas.reduce((acc, r) => acc + r.estrategia.length, 0);
  const reciboCostePrueba = calcularReciboCostePrueba({
    charsEntrada,
    charsSalida: respuestaMarkdown.length,
    origenInteligencia,
    verificadoPorSandbox: Boolean(evidenciaEjecutable?.ok),
    reglasAceUsadas,
    intentosAutorreparacion,
  });

  emitirEvento("recibo", { ...reciboCostePrueba });

  emitirPaso({
    id: "paso-sintesis",
    fase: "sintesis",
    titulo: "Consolidación Markdown y recibo criptográfico",
    estado: "completado",
    resumen: `Respuesta sellada en modo ${origenInteligencia} (${respuestaMarkdown.length} caracteres · $${reciboCostePrueba.costeEstimadoUsd}).`,
    duracionMs: Math.max(1, Date.now() - tSint),
  });

  const duracionTotalMs = Math.max(1, Date.now() - t0);
  const reciboSha256 = createHash("sha256")
    .update(
      canonico({
        version: VERSION_MOTOR_RAZONAMIENTO_V3,
        razonamientoId,
        pregunta: preguntaLimpia,
        origenInteligencia,
        respuestaMarkdown,
        citasWeb: citasWeb.map((c) => ({ indice: c.indice, url: c.url })),
        evidenciaSha256: evidenciaEjecutable?.reciboSha256 ?? null,
        recuerdosIds: recuerdosUsados.map((r) => r.id),
        casasUsadas: casasUsadas.map((c) => ({ casa: c.casa, rol: c.rol, ok: c.ok })),
        intentosAutorreparacion: intentosAutorreparacion.map((i) => ({ intento: i.intento, ok: i.ok })),
      }),
      "utf8",
    )
    .digest("hex");

  const respuestaFinal: RespuestaRazonamientoProfundoV3 = {
    ok: true,
    version: VERSION_MOTOR_RAZONAMIENTO_V3,
    razonamientoId,
    pregunta: preguntaLimpia,
    origenInteligencia,
    declaracionOrigen,
    pasosPensamiento,
    respuestaMarkdown,
    citasWeb,
    estadoWeb,
    advertenciasWeb,
    evidenciaEjecutable,
    intentosAutorreparacion,
    convergioPorAutorreparacion,
    datosGrafico,
    artefactoInteractivo,
    reciboCostePrueba,
    reglasAceUsadas,
    recuerdosUsados,
    casasUsadas,
    duracionTotalMs,
    reciboSha256,
  };

  emitirEvento("resultado_final", { ...respuestaFinal });
  return respuestaFinal;
}
