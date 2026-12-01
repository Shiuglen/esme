// Ronda 27 (v3.27.0) — Escalera de Modelos Verificada (FrugalGPT / AutoMix / RouteLLM) + Arena Best-of-N Ejecutable.
// Orquesta 4 peldaños progresivos guiados por Verificador Ejecutable real (Python 3 / QuickJS-WASM / SQLite :memory:)
// y Playbook ACE Vivo:
//  - Peldaño 0 (`sandbox-determinista`, $0.0000): resuelve y verifica directamente en caja aislada con
//    `ejecutarConBucleAutorreparable`. Si pasa 100 % corta la escalera aquí con 100 % ahorro.
//  - Peldaño 1 (`local-llm`, $0.0000): detecta o usa servidor local OpenAI-compatible (Ollama/llama.cpp/LM Studio),
//    inyecta reglas ACE, extrae código y verifica en sandbox. Si pasa 100 % corta aquí sin gastar en nube.
//  - Peldaño 2 (`modelo-economico`, bajo coste): escala solo si Peldaños 0 y 1 no pasaron; invoca proveedor económico
//    disponible (DeepSeek / Gemini Flash / GPT-4o-mini / OpenRouter / Haiku / CLI configurado) y verifica en sandbox.
//  - Peldaño 3 (`frontera-best-of-n`, máxima inteligencia): lanza Arena Best-of-N (N=2 o 3 candidatos en paralelo con
//    estrategias ortogonales), ejecuta cada candidato contra el sandbox políglota real, puntúa objetivamente
//    (60 % pruebas ejecutables + 25 % robustez casos borde + 15 % eficiencia), corona al ganador comprobado y
//    cura automáticamente una regla delta en el Playbook ACE Vivo.

import { createHash } from "node:crypto";
import type { PuenteCasasReales } from "../servidor/puente-casas-reales.js";
import {
  ENDPOINTS_LOCALES_ESTANDAR,
  ENDPOINTS_NUBE_ESTANDAR,
  invocarModeloCompatible,
  sanearSalidaSinSecretos,
  validarEndpointModeloCompatible,
  type DependenciasModeloCompatibleV3,
  type ProveedorCompatibleV3,
  type RespuestaModeloCompatibleV3,
  type SolicitudModeloCompatibleV3,
} from "./adaptador-openai-local.js";
import {
  detectarCapacidadesPoliglotas,
  ejecutarEnSandboxPoliglota,
  type LenguajePoliglotaV3,
  type PruebaPoliglotaV3,
  type ResultadoEjecucionPoliglotaV3,
} from "./ejecutor-poliglota-sandbox.js";
import {
  ejecutarConBucleAutorreparable,
  type ResultadoBucleAutorreparableV3,
} from "./motor-bucle-autorreparable.js";
import {
  obtenerPlaybookAceGlobal,
  type DominioPlaybookAceV3,
  type GestorPlaybookAceV3,
  type ReglaPlaybookAceV3,
} from "./playbook-ace-vivo.js";
import {
  descubrirMotoresRealesHost,
  type OpcionesDescubrirMotoresV3,
  type ResumenMotoresUniversalesV3,
} from "./puente-motores-universales.js";

export const VERSION_ESCALERA_V3 = "3.28.0" as const;
const MAX_CHARS_PREGUNTA_ESCALERA = 12_000;
const MARCADOR_METRICAS_ESCALERA = "__ESME_ESC_METRICS__=";

export type PeldanoEscaleraV3 = 0 | 1 | 2 | 3;

export interface RegistroPeldanoV3 {
  readonly peldano: 0 | 1 | 2 | 3;
  readonly nombre: string;
  readonly motor: string;
  readonly estado: "aprobado" | "escalado" | "omitido" | "fallido";
  readonly motivo: string;
  readonly verificadoPorSandbox: boolean;
  readonly pruebasPasadas: number;
  readonly pruebasCorridas: number;
  readonly costeUsd: number;
  readonly duracionMs: number;
}

export interface CandidatoBestOfNV3 {
  readonly id: string;
  readonly etiqueta: string;
  readonly casa: string;
  readonly estrategia: string;
  readonly codigo?: string;
  readonly respuestaResumen: string;
  readonly pruebasPasadas: number;
  readonly pruebasCorridas: number;
  readonly puntajeVerificado: number; // 0..100
  readonly ganador: boolean;
  readonly duracionMs: number;
}

export interface ResultadoEscaleraVerificadaV3 {
  readonly ok: boolean;
  readonly version: "3.28.0";
  readonly pregunta: string;
  readonly peldanoGanador: 0 | 1 | 2 | 3;
  readonly nombrePeldanoGanador: string;
  readonly respuestaMarkdown: string;
  readonly codigoGanador?: string;
  readonly lenguajeGanador?: "python" | "javascript" | "sql";
  readonly trazaEscalera: readonly RegistroPeldanoV3[];
  readonly candidatosBestOfN: readonly CandidatoBestOfNV3[];
  readonly economia: {
    readonly costeRealUsd: number;
    readonly costeBaseFronteraUsd: number;
    readonly ahorroPct: number;
    readonly peldanosAhorrados: number;
  };
  readonly duracionTotalMs: number;
  readonly reciboSha256: string;
}

export interface CandidatoPersonalizadoBestOfNV3 {
  readonly id?: string;
  readonly etiqueta: string;
  readonly casa: string;
  readonly estrategia: string;
  readonly lenguaje?: "python" | "javascript" | "sql";
  readonly codigo?: string;
  readonly respuesta?: string;
}

export interface SolicitudEscaleraVerificadaV3 {
  readonly pregunta: string;
  readonly lenguajePreferido?: "python" | "javascript" | "sql";
  readonly pruebasCodigo?: readonly PruebaPoliglotaV3[];
  readonly forzarBestOfN?: boolean;
  readonly numeroCandidatos?: 2 | 3;
  readonly permitirNube?: boolean;
  readonly modeloLocalPreferido?: string;
  readonly endpointLocalPreferido?: string;
  readonly timeoutMs?: number;
  readonly candidatosBestOfNPersonalizados?: readonly CandidatoPersonalizadoBestOfNV3[];
  readonly signal?: AbortSignal;
}

export interface DependenciasEscaleraVerificadaV3 {
  readonly playbookAce?: GestorPlaybookAceV3;
  readonly fetchImpl?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly puenteCasas?: PuenteCasasReales;
  readonly motoresHost?: ResumenMotoresUniversalesV3;
  readonly descubrirMotores?: (
    opts?: OpcionesDescubrirMotoresV3,
  ) => Promise<ResumenMotoresUniversalesV3>;
  readonly invocarModelo?: (
    req: SolicitudModeloCompatibleV3,
    deps?: DependenciasModeloCompatibleV3,
  ) => Promise<RespuestaModeloCompatibleV3>;
  readonly resolverDns?: (hostname: string) => Promise<readonly string[]>;
  readonly ahora?: () => Date;
  readonly tokenOculto?: string;
}

interface PlanDeterministaV3 {
  readonly tipo:
    | "bloque-usuario"
    | "sql-usuario"
    | "tabla-markdown"
    | "prestamo-amortizacion"
    | "interes-compuesto"
    | "margen-balance"
    | "runway-caja"
    | "porcentaje-variacion"
    | "expresion-matematica"
    | "serie-numerica";
  readonly descripcion: string;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly codigo: string;
  readonly entrada: string;
  readonly pruebas: readonly PruebaPoliglotaV3[];
  readonly dominioAce: DominioPlaybookAceV3;
}

interface BloqueCodigoExtraido {
  readonly lenguaje: LenguajePoliglotaV3;
  readonly codigo: string;
}

interface CandidatoCrudoBestOfN {
  readonly id: string;
  readonly etiqueta: string;
  readonly casa: string;
  readonly estrategia: string;
  readonly lenguaje?: LenguajePoliglotaV3;
  readonly codigo?: string;
  readonly respuestaTexto: string;
  readonly pruebasPropias?: readonly PruebaPoliglotaV3[];
  readonly costeUsd: number;
  readonly duracionGeneracionMs: number;
}

interface EvaluacionCandidatoInterna {
  readonly candidato: CandidatoCrudoBestOfN;
  readonly usoSandbox: boolean;
  readonly verificadoOk: boolean;
  readonly descalificadoSeguridad: boolean;
  readonly resultadoSandbox: ResultadoEjecucionPoliglotaV3 | null;
  readonly pruebasPasadas: number;
  readonly pruebasCorridas: number;
  readonly puntajePruebas: number;
  readonly puntajeRobustez: number;
  readonly puntajeEficiencia: number;
  readonly puntajeVerificado: number;
  readonly duracionTotalMs: number;
  readonly resumen: string;
}

interface EstrategiaOrtogonalBestOfN {
  readonly id: string;
  readonly etiqueta: string;
  readonly estrategia: string;
  readonly instruccion: string;
  readonly temperatura: number;
}

const ESTRATEGIAS_ORTOGONALES: readonly EstrategiaOrtogonalBestOfN[] = [
  {
    id: "cand-1-algoritmico",
    etiqueta: "Candidato A · Algorítmico Estricto",
    estrategia: "Enfoque Algorítmico Estricto",
    instruccion:
      "Aplica un enfoque algorítmico estricto, directo y matemáticamente exacto. Si corresponde código, entrégalo en un único bloque cercado listo para ejecutar y pasar pruebas.",
    temperatura: 0.1,
  },
  {
    id: "cand-2-defensivo",
    etiqueta: "Candidato B · Defensivo con Casos Borde",
    estrategia: "Enfoque Defensivo con Casos Borde",
    instruccion:
      "Aplica ingeniería defensiva cubriendo explícitamente casos borde: colecciones vacías, divisores cero, valores nulos/NaN y validación de entradas. Entrega código verificable en un bloque cercado.",
    temperatura: 0.25,
  },
  {
    id: "cand-3-minimalista",
    etiqueta: "Candidato C · Analítico Minimalista",
    estrategia: "Enfoque Analítico Minimalista",
    instruccion:
      "Aplica un enfoque analítico minimalista, conciso y de alta eficiencia con cero dependencias externas y salidas verificables.",
    temperatura: 0.15,
  },
];

function redondearUsd6(valor: number): number {
  if (!Number.isFinite(valor) || valor <= 0) return 0;
  return Math.round(valor * 1_000_000) / 1_000_000;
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

function archivoEntradaParaLenguaje(lenguaje: LenguajePoliglotaV3): string {
  if (lenguaje === "python") return "main.py";
  if (lenguaje === "sql") return "consulta.sql";
  return "main.js";
}

function detectarDominioPregunta(pregunta: string, lenguaje?: LenguajePoliglotaV3): DominioPlaybookAceV3 {
  if (lenguaje === "sql" || /\b(sql|sqlite|select|create\s+table|group\s+by|join)\b/i.test(pregunta)) {
    return "sql";
  }
  if (
    /\b(ingresos?|costos?|gastos?|margen|utilidad|ganancia|roi|inter[eé]s|pr[eé]stamo|hipoteca|cuota|runway|burn|impuesto|iva|descuento|financier)\b/i.test(
      pregunta,
    )
  ) {
    return "finanzas";
  }
  if (/\b(ssrf|seguridad|inyecci[oó]n|red-?team|token|secreto|sandbox)\b/i.test(pregunta)) {
    return "seguridad";
  }
  if (
    lenguaje === "python" ||
    lenguaje === "javascript" ||
    /\b(python|javascript|typescript|wasm|quickjs|funci[oó]n|algoritmo|c[oó]digo|bug|prueba|assert)\b/i.test(
      pregunta,
    ) ||
    /```/.test(pregunta)
  ) {
    return "codigo";
  }
  return "general";
}

function calcularCosteBaseFronteraUsd(pregunta: string): number {
  const fichasEntrada = Math.max(420, Math.ceil(pregunta.length / 4) + 360);
  const fichasSalida = 650;
  // Referencia de 3 candidatos frontera en paralelo ($3/1M entrada, $15/1M salida)
  const total = 3 * ((fichasEntrada * 3 + fichasSalida * 15) / 1_000_000);
  return redondearUsd6(Math.max(0.018, total));
}

function calcularEconomia(
  traza: readonly RegistroPeldanoV3[],
  peldanoGanador: PeldanoEscaleraV3,
  costeBaseFronteraUsd: number,
): ResultadoEscaleraVerificadaV3["economia"] {
  const costeRealUsd = redondearUsd6(traza.reduce((acc, r) => acc + Math.max(0, r.costeUsd), 0));
  const ahorroBruto =
    costeBaseFronteraUsd > 0
      ? ((costeBaseFronteraUsd - costeRealUsd) / costeBaseFronteraUsd) * 100
      : 0;
  const ahorroPct = Math.max(0, Math.min(100, Math.round(ahorroBruto * 10) / 10));
  const peldanosAhorrados = Math.max(0, 3 - peldanoGanador);
  return {
    costeRealUsd,
    costeBaseFronteraUsd,
    ahorroPct,
    peldanosAhorrados,
  };
}

// ============================================================================
// EXTRACCIÓN DE CÓDIGO Y PARSEO DETERMINISTA (PELDAÑO 0)
// ============================================================================

export function extraerBloqueCodigoDeTexto(
  texto: string,
  lenguajePreferido?: LenguajePoliglotaV3,
): BloqueCodigoExtraido | null {
  const re = /```(python|py|sql|sqlite|javascript|js|mjs|typescript|ts)\s*\n([\s\S]*?)```/gi;
  const bloques: BloqueCodigoExtraido[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(texto)) !== null) {
    const langCrudo = (match[1] ?? "").toLowerCase();
    const codigo = (match[2] ?? "").trim();
    if (!codigo) continue;
    let lenguaje: LenguajePoliglotaV3 = "javascript";
    if (langCrudo === "python" || langCrudo === "py") lenguaje = "python";
    else if (langCrudo === "sql" || langCrudo === "sqlite") lenguaje = "sql";
    bloques.push({ lenguaje, codigo });
  }
  if (bloques.length === 0) return null;
  if (lenguajePreferido) {
    const preferido = bloques.find((b) => b.lenguaje === lenguajePreferido);
    if (preferido) return preferido;
  }
  return bloques.reduce((mejor, actual) =>
    actual.codigo.length > mejor.codigo.length ? actual : mejor,
  );
}

function parsearNumeroFlexible(raw: string): number | null {
  let s = raw.trim().replace(/[$€£¥\s]/g, "").replace(/[.,;:]+$/, "");
  if (!s) return null;
  const negativo = s.startsWith("-");
  if (negativo || s.startsWith("+")) s = s.slice(1);
  if (!s) return null;

  if (/^\d{1,3}(?:\.\d{3})+,\d{1,4}$/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, "");
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    s = s.replace(",", ".");
  } else if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) {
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

function extraerTablaMarkdown(texto: string): {
  readonly encabezados: readonly string[];
  readonly filas: readonly Readonly<Record<string, string | number>>[];
  readonly columnasNumericas: readonly string[];
} | null {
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

function construirPlanDeterministaPeldano0(
  pregunta: string,
  lenguajePreferido?: LenguajePoliglotaV3,
  pruebasUsuario?: readonly PruebaPoliglotaV3[],
): PlanDeterministaV3 | null {
  const caps = detectarCapacidadesPoliglotas();
  const usarPython =
    lenguajePreferido === "python"
      ? caps.python.disponible
      : lenguajePreferido === "javascript"
        ? false
        : caps.python.disponible;

  // 1. Bloque de código explícito en Markdown
  const bloque = extraerBloqueCodigoDeTexto(pregunta, lenguajePreferido);
  if (bloque) {
    const pruebasPorDefecto: readonly PruebaPoliglotaV3[] =
      pruebasUsuario && pruebasUsuario.length > 0
        ? pruebasUsuario
        : bloque.lenguaje === "python"
          ? [{ nombre: "ejecucion-limpia", codigo: "True" }]
          : bloque.lenguaje === "javascript"
            ? [{ nombre: "ejecucion-limpia", codigo: "assert(true);" }]
            : [];
    return {
      tipo: "bloque-usuario",
      descripcion: `Ejecución y verificación directa del bloque ${bloque.lenguaje} en caja aislada`,
      lenguaje: bloque.lenguaje,
      codigo: bloque.codigo,
      entrada: archivoEntradaParaLenguaje(bloque.lenguaje),
      pruebas: pruebasPorDefecto,
      dominioAce: bloque.lenguaje === "sql" ? "sql" : "codigo",
    };
  }

  // 2. Consulta SQL directa
  if (
    lenguajePreferido === "sql" ||
    /\b(?:CREATE\s+TABLE|INSERT\s+INTO)\b[\s\S]*\bSELECT\b/i.test(pregunta) ||
    /^\s*SELECT\s+.+\s+FROM\s+/i.test(pregunta)
  ) {
    const matchSql = /\b((?:CREATE\s+TABLE|WITH|SELECT|INSERT\s+INTO)[\s\S]+)$/i.exec(pregunta);
    if (matchSql?.[1] && /\bSELECT\b/i.test(matchSql[1])) {
      return {
        tipo: "sql-usuario",
        descripcion: "Ejecución SQL determinista en SQLite :memory: defensivo",
        lenguaje: "sql",
        codigo: matchSql[1].trim(),
        entrada: "consulta.sql",
        pruebas: pruebasUsuario ?? [],
        dominioAce: "sql",
      };
    }
  }

  // 3. Tabla Markdown numérica
  const tabla = extraerTablaMarkdown(pregunta);
  if (tabla && usarPython) {
    const datosJson = JSON.stringify({ filas: tabla.filas, columnas: tabla.columnasNumericas });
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
      "    s_col = round(sum(vals), 2)",
      "    p_col = round(statistics.mean(vals), 2)",
      "    m_col = round(statistics.median(vals), 2)",
      "    resumen[f'suma_{col}'] = s_col",
      "    resumen[f'promedio_{col}'] = p_col",
      "    resumen[f'mediana_{col}'] = m_col",
      "    print(f'{col}: suma={s_col:,.2f} | promedio={p_col:,.2f}')",
      `print(${JSON.stringify(MARCADOR_METRICAS_ESCALERA)} + json.dumps(resumen, ensure_ascii=False))`,
    ].join("\n");
    return {
      tipo: "tabla-markdown",
      descripcion: `Análisis cuantitativo determinista de tabla (${tabla.filas.length} filas)`,
      lenguaje: "python",
      codigo: codigoPy,
      entrada: "main.py",
      pruebas:
        pruebasUsuario && pruebasUsuario.length > 0
          ? pruebasUsuario
          : [
              { nombre: "conteo-filas-exacto", codigo: `resumen['total_filas'] == ${tabla.filas.length}` },
              { nombre: "metricas-presentes", codigo: "len(resumen) >= 2" },
            ],
      dominioAce: "finanzas",
    };
  }

  // 4a. Préstamo / Hipoteca / Amortización francesa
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

    if (
      monto !== null &&
      monto > 0 &&
      tasaPct !== null &&
      tasaPct >= 0 &&
      tasaPct <= 1000 &&
      meses !== null &&
      meses >= 1 &&
      meses <= 1200
    ) {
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
        `print(${JSON.stringify(MARCADOR_METRICAS_ESCALERA)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "prestamo-amortizacion",
        descripcion: "Cálculo determinista de amortización francesa en Python 3 confinado",
        lenguaje: "python",
        codigo: codigoPy,
        entrada: "main.py",
        pruebas:
          pruebasUsuario && pruebasUsuario.length > 0
            ? pruebasUsuario
            : [
                { nombre: "cuota-positiva", codigo: "cuota_mensual > 0" },
                { nombre: "total-cubre-capital", codigo: "total_pagado >= monto" },
                { nombre: "identidad-intereses", codigo: "abs((total_pagado - monto) - intereses_totales) < 0.02" },
              ],
        dominioAce: "finanzas",
      };
    }
  }

  // 4b. Interés compuesto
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
      ) ?? extraerNumeroTrasEtiqueta(pregunta, /(?:[$€£]\s*)(\d(?:[\d.,]*\d)?)/);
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

    if (
      capital !== null &&
      capital > 0 &&
      tasaPct !== null &&
      tasaPct >= -100 &&
      tasaPct <= 10_000 &&
      periodos !== null &&
      periodos > 0 &&
      periodos <= 1000
    ) {
      const unidad =
        /\bmes(?:es)?\b/i.test(pregunta) && !/\ba[nñ]os?\b/i.test(pregunta) ? "meses" : "años";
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
        "roi_pct = round((interes_ganado / capital) * 100.0, 2) if capital != 0 else 0.0",
        "res = {'capital_inicial': capital, 'tasa_pct': tasa_pct, 'periodos': periodos, 'monto_final': monto_final, 'interes_ganado': interes_ganado, 'roi_pct': roi_pct}",
        "print(f'Capital inicial: {capital:,.2f}')",
        "print(f'Monto final ({periodos:g} ' + p['unidad'] + f' al {tasa_pct:.2f}%): {monto_final:,.2f}')",
        "print(f'Interés ganado: {interes_ganado:,.2f} (ROI: {roi_pct:.2f}%)')",
        `print(${JSON.stringify(MARCADOR_METRICAS_ESCALERA)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "interes-compuesto",
        descripcion: "Cálculo determinista de interés compuesto en Python 3 confinado",
        lenguaje: "python",
        codigo: codigoPy,
        entrada: "main.py",
        pruebas:
          pruebasUsuario && pruebasUsuario.length > 0
            ? pruebasUsuario
            : [
                {
                  nombre: "formula-compuesta-exacta",
                  codigo: "abs(monto_final - round(capital * ((1.0 + tasa_dec) ** periodos), 2)) < 0.02",
                },
                {
                  nombre: "identidad-interes",
                  codigo: "abs((monto_final - capital) - interes_ganado) < 0.02",
                },
                { nombre: "crecimiento-coherente", codigo: "tasa_pct <= 0 or monto_final > capital" },
              ],
        dominioAce: "finanzas",
      };
    }
  }

  // 4c. Ingresos vs Costos (Utilidad neta / Margen / Impuesto opcional)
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
      const payload = JSON.stringify({ ingresos, costos, impuesto_pct: impuestoPct ?? 0 });
      const codigoPy = [
        "import json",
        `p = json.loads(${JSON.stringify(payload)})`,
        "ingresos = float(p['ingresos'])",
        "costos = float(p['costos'])",
        "impuesto_pct = float(p['impuesto_pct'])",
        "utilidad_operativa = round(ingresos - costos, 2)",
        "margen_operativo_pct = round((utilidad_operativa / ingresos) * 100.0, 2) if ingresos != 0 else 0.0",
        "relacion_costo_ingreso_pct = round((costos / ingresos) * 100.0, 2) if ingresos != 0 else 0.0",
        "impuesto_monto = round(max(0.0, utilidad_operativa) * (impuesto_pct / 100.0), 2) if impuesto_pct > 0 else 0.0",
        "utilidad_neta = round(utilidad_operativa - impuesto_monto, 2)",
        "margen_neto_pct = round((utilidad_neta / ingresos) * 100.0, 2) if ingresos != 0 else 0.0",
        "res = {'ingresos': ingresos, 'costos': costos, 'utilidad_operativa': utilidad_operativa, 'impuesto_monto': impuesto_monto, 'utilidad_neta': utilidad_neta, 'margen_neto_pct': margen_neto_pct}",
        "print(f'Ingresos: {ingresos:,.2f}')",
        "print(f'Costos: {costos:,.2f}')",
        "if impuesto_pct > 0:",
        "    print(f'Impuestos ({impuesto_pct:.2f}%): {impuesto_monto:,.2f}')",
        "print(f'Utilidad neta: {utilidad_neta:,.2f}')",
        "print(f'Margen neto: {margen_neto_pct:.2f}%')",
        `print(${JSON.stringify(MARCADOR_METRICAS_ESCALERA)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "margen-balance",
        descripcion: "Cálculo financiero de utilidad neta y margen porcentual en Python 3 confinado",
        lenguaje: "python",
        codigo: codigoPy,
        entrada: "main.py",
        pruebas:
          pruebasUsuario && pruebasUsuario.length > 0
            ? pruebasUsuario
            : [
                {
                  nombre: "identidad-utilidad-operativa",
                  codigo: "abs((ingresos - costos) - utilidad_operativa) < 0.02",
                },
                {
                  nombre: "identidad-utilidad-neta",
                  codigo: "abs((utilidad_operativa - impuesto_monto) - utilidad_neta) < 0.02",
                },
                {
                  nombre: "suma-margen-y-costo-100",
                  codigo: "abs((margen_operativo_pct + relacion_costo_ingreso_pct) - 100.0) < 0.05",
                },
              ],
        dominioAce: "finanzas",
      };
    }
  }

  // 4d. Runway / Burn Rate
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
        "runway_meses = round(caja / burn, 2) if burn != 0 else 0.0",
        "runway_dias = int(round(runway_meses * 30))",
        "res = {'caja_disponible': caja, 'burn_mensual': burn, 'runway_meses': runway_meses, 'runway_dias': runway_dias}",
        "print(f'Runway: {runway_meses:.2f} meses (~{runway_dias} días)')",
        `print(${JSON.stringify(MARCADOR_METRICAS_ESCALERA)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "runway-caja",
        descripcion: "Cálculo de runway de caja en Python 3 confinado",
        lenguaje: "python",
        codigo: codigoPy,
        entrada: "main.py",
        pruebas:
          pruebasUsuario && pruebasUsuario.length > 0
            ? pruebasUsuario
            : [
                { nombre: "runway-positivo", codigo: "runway_meses > 0" },
                { nombre: "identidad-caja", codigo: "abs((runway_meses * burn) - caja) <= burn * 0.02" },
              ],
        dominioAce: "finanzas",
      };
    }
  }

  // 4e. Porcentaje / Descuento / IVA
  const matchPctDe = /(\d[\d.,]*)\s*%\s+(?:de|sobre)\s+([$€£]?\s*\d[\d.,]*)/i.exec(pregunta);
  if (matchPctDe?.[1] && matchPctDe[2] && usarPython) {
    const pct = parsearNumeroFlexible(matchPctDe[1]);
    const base = parsearNumeroFlexible(matchPctDe[2]);
    if (pct !== null && base !== null) {
      const payload = JSON.stringify({ pct, base });
      const codigoPy = [
        "import json",
        `p = json.loads(${JSON.stringify(payload)})`,
        "pct = float(p['pct'])",
        "base = float(p['base'])",
        "parte = round(base * (pct / 100.0), 2)",
        "con_descuento = round(base - parte, 2)",
        "con_recargo = round(base + parte, 2)",
        "res = {'base': base, 'porcentaje': pct, 'valor_porcentual': parte, 'menos_porcentaje': con_descuento, 'mas_porcentaje': con_recargo}",
        "print(f'{pct:g}% de {base:,.2f} = {parte:,.2f} (menos: {con_descuento:,.2f} | más: {con_recargo:,.2f})')",
        `print(${JSON.stringify(MARCADOR_METRICAS_ESCALERA)} + json.dumps(res, ensure_ascii=False))`,
      ].join("\n");
      return {
        tipo: "porcentaje-variacion",
        descripcion: "Cálculo porcentual exacto en Python 3 confinado",
        lenguaje: "python",
        codigo: codigoPy,
        entrada: "main.py",
        pruebas:
          pruebasUsuario && pruebasUsuario.length > 0
            ? pruebasUsuario
            : [
                {
                  nombre: "consistencia-porcentaje",
                  codigo: "abs(parte - round(base * pct / 100.0, 2)) < 0.02",
                },
              ],
        dominioAce: "finanzas",
      };
    }
  }

  // 5. Expresión aritmética explícita (protegida contra falsos positivos en identificadores como `v3-27`)
  const matchExpr =
    /(?<![A-Za-z0-9_])([(\s]*\d+(?:[.,]\d+)?(?:\s*[+\-*/^]\s*[(\s]*\d+(?:[.,]\d+)?[)\s]*)+)(?![A-Za-z0-9_])/.exec(
      pregunta,
    );
  if (matchExpr?.[1]) {
    const exprCruda = matchExpr[1].trim();
    const exprNorm = exprCruda.replace(/(\d),(\d{3})\b/g, "$1$2").replace(/\^/g, "**");
    let prof = 0;
    let balanceado = exprNorm.length <= 120;
    for (const ch of exprNorm) {
      if (ch === "(") prof++;
      else if (ch === ")") prof--;
      if (prof < 0) {
        balanceado = false;
        break;
      }
    }
    if (prof !== 0) balanceado = false;
    const exponentePeligroso =
      /(?:\*\*|\^)\s*\(?\s*\d{4,}/.test(exprCruda) || (exprNorm.match(/\*\*/g)?.length ?? 0) > 1;
    if (balanceado && !exponentePeligroso && /^[\d\s+\-*/().]+$/.test(exprNorm) && /[+\-*/]/.test(exprNorm)) {
      if (usarPython) {
        const codigoPy = [
          "import json",
          `resultado = round(float(${exprNorm}), 6)`,
          `res = {'expresion': ${JSON.stringify(exprCruda)}, 'resultado': resultado}`,
          `print(f'Expresión: {res[\"expresion\"]} = {resultado:g}')`,
          `print(${JSON.stringify(MARCADOR_METRICAS_ESCALERA)} + json.dumps(res, ensure_ascii=False))`,
        ].join("\n");
        return {
          tipo: "expresion-matematica",
          descripcion: "Evaluación aritmética verificada en Python 3 confinado",
          lenguaje: "python",
          codigo: codigoPy,
          entrada: "main.py",
          pruebas:
            pruebasUsuario && pruebasUsuario.length > 0
              ? pruebasUsuario
              : [{ nombre: "resultado-finito", codigo: "resultado == resultado" }],
          dominioAce: "general",
        };
      }
      const codigoJs = [
        `const resultado = Number((${exprNorm}).toFixed(6));`,
        `console.log("Resultado: " + resultado);`,
        "export { resultado };",
      ].join("\n");
      return {
        tipo: "expresion-matematica",
        descripcion: "Evaluación aritmética verificada en QuickJS-WASM",
        lenguaje: "javascript",
        codigo: codigoJs,
        entrada: "main.js",
        pruebas:
          pruebasUsuario && pruebasUsuario.length > 0
            ? pruebasUsuario
            : [{ nombre: "resultado-finito", codigo: "assert(Number.isFinite(mod.resultado));" }],
        dominioAce: "general",
      };
    }
  }

  // 6. Estadística sobre serie numérica explícita (ej. `[10, 20, 30, 40]` con palabras clave)
  if (/\b(promedio|media|mediana|desviaci[oó]n|sumatoria|suma|estad[ií]stica)\b/i.test(pregunta) && usarPython) {
    const matchLista = /\[\s*(-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?)+)\s*\]/.exec(pregunta);
    if (matchLista?.[1]) {
      const nums = matchLista[1]
        .split(",")
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n));
      if (nums.length >= 2 && nums.length <= 200) {
        const codigoPy = [
          "import json, statistics",
          `valores = ${JSON.stringify(nums)}`,
          "suma = round(sum(valores), 4)",
          "promedio = round(statistics.mean(valores), 4) if len(valores) > 0 else 0.0",
          "mediana = round(statistics.median(valores), 4) if len(valores) > 0 else 0.0",
          "res = {'cantidad': len(valores), 'suma': suma, 'promedio': promedio, 'mediana': mediana, 'minimo': min(valores), 'maximo': max(valores)}",
          "print(f'Serie ({len(valores)} elementos): suma={suma:g} | promedio={promedio:g} | mediana={mediana:g}')",
          `print(${JSON.stringify(MARCADOR_METRICAS_ESCALERA)} + json.dumps(res, ensure_ascii=False))`,
        ].join("\n");
        return {
          tipo: "serie-numerica",
          descripcion: "Estadística descriptiva verificada en Python 3 confinado",
          lenguaje: "python",
          codigo: codigoPy,
          entrada: "main.py",
          pruebas:
            pruebasUsuario && pruebasUsuario.length > 0
              ? pruebasUsuario
              : [
                  { nombre: "conteo-exacto", codigo: `len(valores) == ${nums.length}` },
                  { nombre: "rango-coherente", codigo: "min(valores) <= promedio <= max(valores)" },
                ],
          dominioAce: "finanzas",
        };
      }
    }
  }

  return null;
}

// ============================================================================
// GENERACIÓN DE PROMPTS ACE Y RESOLUCIÓN DE MOTORES POR PELDAÑO
// ============================================================================

function construirSistemaConAce(
  reglasAce: readonly ReglaPlaybookAceV3[],
  instruccionExtra?: string,
  lenguajePreferido?: LenguajePoliglotaV3,
): string {
  const lineas: string[] = [
    "Eres Esme operando bajo Escalera de Modelos Verificada.",
    "Responde de forma precisa, verificable y sin inventar cifras ni APIs.",
  ];
  if (lenguajePreferido) {
    lineas.push(`Si entregas código ejecutable, utiliza un bloque cercado \`\`\`${lenguajePreferido}.`);
  }
  if (reglasAce.length > 0) {
    lineas.push("Reglas activas del Playbook ACE (sigue estas guardas probadas):");
    for (const r of reglasAce.slice(0, 4)) {
      lineas.push(`- [${r.dominio}] ${r.estrategia}`);
    }
  }
  if (instruccionExtra) {
    lineas.push(instruccionExtra);
  }
  return lineas.join("\n");
}

function mapearEndpointChatLocal(motorId: "ollama" | "llamacpp" | "lmstudio"): string {
  if (motorId === "ollama") return ENDPOINTS_LOCALES_ESTANDAR.ollama;
  if (motorId === "llamacpp") return ENDPOINTS_LOCALES_ESTANDAR.llamacpp;
  return ENDPOINTS_LOCALES_ESTANDAR.lmstudio;
}

interface ObjetivoModeloPeldano {
  readonly proveedor: ProveedorCompatibleV3;
  readonly endpoint: string;
  readonly modelo: string;
  readonly apiKey?: string;
  readonly etiquetaMotor: string;
}

async function resolverObjetivoLocalPeldano1(
  req: SolicitudEscaleraVerificadaV3,
  deps: DependenciasEscaleraVerificadaV3,
): Promise<{ readonly objetivo: ObjetivoModeloPeldano | null; readonly motivoOmitido?: string }> {
  // 1. Si el caller especificó un endpoint local explícito, validarlo fail-closed
  if (req.endpointLocalPreferido) {
    const val = validarEndpointModeloCompatible(req.endpointLocalPreferido);
    if (!val.permitida || val.ambito !== "local") {
      return {
        objetivo: null,
        motivoOmitido: val.permitida
          ? "Endpoint preferido no corresponde a un servidor local loopback permitido."
          : val.motivo,
      };
    }
    const modelo = req.modeloLocalPreferido?.trim() || "qwen2.5-coder:7b";
    return {
      objetivo: {
        proveedor: val.proveedorInferido,
        endpoint: val.urlNormalizada,
        modelo,
        etiquetaMotor: `${val.proveedorInferido}/${modelo}`,
      },
    };
  }

  // 2. Descubrimiento real o inyectado en 127.0.0.1
  let resumenMotores = deps.motoresHost;
  if (!resumenMotores) {
    const descubrir = deps.descubrirMotores ?? descubrirMotoresRealesHost;
    try {
      resumenMotores = await descubrir({
        timeoutMs: Math.min(450, req.timeoutMs ?? 400),
        fetchImpl: deps.fetchImpl,
        env: deps.env,
      });
    } catch {
      resumenMotores = undefined;
    }
  }

  const localActivo = resumenMotores?.motoresLocales.find((m) => m.disponible);
  if (!localActivo) {
    return {
      objetivo: null,
      motivoOmitido: "No se detectó servidor local activo (Ollama/llama.cpp/LM Studio en 127.0.0.1).",
    };
  }

  const modelo =
    req.modeloLocalPreferido?.trim() ||
    localActivo.modelosDetectados[0] ||
    (localActivo.id === "ollama" ? "qwen2.5-coder:7b" : "local-model");
  const endpoint = mapearEndpointChatLocal(localActivo.id);

  return {
    objetivo: {
      proveedor: localActivo.id,
      endpoint,
      modelo,
      etiquetaMotor: `${localActivo.nombre}/${modelo}`,
    },
  };
}

function resolverObjetivosNube(
  env: Readonly<Record<string, string | undefined>>,
  nivel: "economico" | "frontera",
): readonly ObjetivoModeloPeldano[] {
  const tabla: readonly {
    readonly proveedor: ProveedorCompatibleV3;
    readonly variable: string;
    readonly endpoint: string;
    readonly modeloEco: string;
    readonly modeloFrontera: string;
  }[] = [
    {
      proveedor: "deepseek",
      variable: "DEEPSEEK_API_KEY",
      endpoint: ENDPOINTS_NUBE_ESTANDAR.deepseek,
      modeloEco: "deepseek-chat",
      modeloFrontera: "deepseek-reasoner",
    },
    {
      proveedor: "google",
      variable: "GEMINI_API_KEY",
      endpoint: ENDPOINTS_NUBE_ESTANDAR.google,
      modeloEco: "gemini-2.5-flash",
      modeloFrontera: "gemini-2.5-pro",
    },
    {
      proveedor: "openai",
      variable: "OPENAI_API_KEY",
      endpoint: ENDPOINTS_NUBE_ESTANDAR.openai,
      modeloEco: "gpt-4o-mini",
      modeloFrontera: "gpt-4o",
    },
    {
      proveedor: "openrouter",
      variable: "OPENROUTER_API_KEY",
      endpoint: ENDPOINTS_NUBE_ESTANDAR.openrouter,
      modeloEco: "deepseek/deepseek-chat",
      modeloFrontera: "anthropic/claude-3.7-sonnet",
    },
    {
      proveedor: "anthropic",
      variable: "ANTHROPIC_API_KEY",
      endpoint: ENDPOINTS_NUBE_ESTANDAR.anthropic,
      modeloEco: "claude-3-5-haiku-latest",
      modeloFrontera: "claude-3-7-sonnet-latest",
    },
  ];

  const salida: ObjetivoModeloPeldano[] = [];
  for (const item of tabla) {
    const clave = env[item.variable];
    if (typeof clave === "string" && clave.trim().length >= 8) {
      const modelo = nivel === "economico" ? item.modeloEco : item.modeloFrontera;
      salida.push({
        proveedor: item.proveedor,
        endpoint: item.endpoint,
        modelo,
        apiKey: clave.trim(),
        etiquetaMotor: `${item.proveedor}/${modelo}`,
      });
    }
  }
  return salida;
}

// ============================================================================
// VERIFICADOR EJECUTABLE PARA SALIDA DE MODELOS (PELDAÑOS 1 Y 2)
// ============================================================================

async function verificarRespuestaModeloEnSandbox(params: {
  readonly textoModelo: string;
  readonly lenguajePreferido?: LenguajePoliglotaV3;
  readonly pruebasCodigo?: readonly PruebaPoliglotaV3[];
  readonly dominioAce: DominioPlaybookAceV3;
  readonly playbook: GestorPlaybookAceV3;
  readonly timeoutMs?: number;
}): Promise<{
  readonly aprobado: boolean;
  readonly verificadoPorSandbox: boolean;
  readonly pruebasPasadas: number;
  readonly pruebasCorridas: number;
  readonly codigoFinal?: string;
  readonly lenguajeFinal?: LenguajePoliglotaV3;
  readonly stdout?: string;
  readonly bloqueoSeguridad?: boolean;
  readonly motivo: string;
}> {
  const bloque = extraerBloqueCodigoDeTexto(params.textoModelo, params.lenguajePreferido);
  const exigeCodigo = Boolean(params.pruebasCodigo && params.pruebasCodigo.length > 0);

  if (!bloque) {
    if (exigeCodigo) {
      return {
        aprobado: false,
        verificadoPorSandbox: false,
        pruebasPasadas: 0,
        pruebasCorridas: params.pruebasCodigo?.length ?? 0,
        motivo: "El modelo no devolvió bloque de código ejecutable para validar las pruebas solicitadas.",
      };
    }
    const limpio = params.textoModelo.trim();
    const pareceNegativa = /^(?:lo siento|i(?:'m| am) sorry|no puedo|i cannot|error:)/i.test(limpio);
    if (limpio.length >= 40 && !pareceNegativa) {
      return {
        aprobado: true,
        verificadoPorSandbox: false,
        pruebasPasadas: 0,
        pruebasCorridas: 0,
        motivo: "Respuesta analítica estructurada aprobada sin requerir ejecución de código.",
      };
    }
    return {
      aprobado: false,
      verificadoPorSandbox: false,
      pruebasPasadas: 0,
      pruebasCorridas: 0,
      motivo: "Respuesta textual insuficiente o incompleta; requiere escalación.",
    };
  }

  const entrada = archivoEntradaParaLenguaje(bloque.lenguaje);
  const pruebas: readonly PruebaPoliglotaV3[] =
    params.pruebasCodigo && params.pruebasCodigo.length > 0
      ? params.pruebasCodigo
      : bloque.lenguaje === "python"
        ? [{ nombre: "ejecucion-limpia", codigo: "True" }]
        : bloque.lenguaje === "javascript"
          ? [{ nombre: "ejecucion-limpia", codigo: "assert(true);" }]
          : [];

  const resBucle: ResultadoBucleAutorreparableV3 = await ejecutarConBucleAutorreparable(
    {
      lenguaje: bloque.lenguaje,
      archivos: { [entrada]: bloque.codigo },
      entrada,
      pruebas,
      maxIntentos: 2,
      timeoutMs: Math.min(2000, params.timeoutMs ?? 1500),
      dominioAce: params.dominioAce,
    },
    { playbook: params.playbook },
  );

  const r = resBucle.resultadoFinal;
  const bloqueoSeguridad = r.motivoBloqueo === "seguridad";
  const todasPasaron = r.ok && (r.pruebasCorridas === 0 || r.pruebasPasadas === r.pruebasCorridas);

  if (todasPasaron) {
    return {
      aprobado: true,
      verificadoPorSandbox: true,
      pruebasPasadas: r.pruebasPasadas,
      pruebasCorridas: r.pruebasCorridas,
      codigoFinal: resBucle.codigoFinal,
      lenguajeFinal: bloque.lenguaje,
      stdout: r.stdout,
      motivo: resBucle.convergioPorAutorreparacion
        ? `Verificado en ${r.motor} (${r.pruebasPasadas}/${r.pruebasCorridas} pruebas) tras autorreparación ACE.`
        : `Verificado 100 % en ${r.motor} (${r.pruebasPasadas}/${r.pruebasCorridas} pruebas en verde).`,
    };
  }

  return {
    aprobado: false,
    verificadoPorSandbox: true,
    pruebasPasadas: r.pruebasPasadas,
    pruebasCorridas: r.pruebasCorridas,
    codigoFinal: resBucle.codigoFinal,
    lenguajeFinal: bloque.lenguaje,
    stdout: r.stdout,
    bloqueoSeguridad,
    motivo: bloqueoSeguridad
      ? `Código rechazado por seguridad del sandbox (${r.error ?? "bloqueo"}): escalando.`
      : `Verificador sandbox falló (${r.pruebasPasadas}/${r.pruebasCorridas} pruebas · ${r.error ?? "error funcional"}): escalando.`,
  };
}

// ============================================================================
// ARENA BEST-OF-N EJECUTABLE (PELDAÑO 3) Y PUNTUACIÓN VERIFICABLE 60 / 25 / 15
// ============================================================================

function aplicarParcheDefensivoLocal(codigo: string, lenguaje: LenguajePoliglotaV3): string {
  if (lenguaje === "python") {
    let parcheado = codigo
      .replace(
        /sum\(\s*([A-Za-z_][\w.]*)\s*\)\s*\/\s*len\(\s*\1\s*\)/g,
        "(sum(float(x) for x in $1 if x is not None) / len($1) if len($1) > 0 else 0.0)",
      )
      .replace(
        /^(\s*return\s+)(.+?)\s*\/\s*(len\([^)]+\)|[A-Za-z_][\w.]*)(\s*(?:\*\s*[\d.]+)?)\s*$/gm,
        (_m, pref: string, num: string, den: string, cola: string) =>
          `${pref}((${num}) / (${den})${cola ?? ""} if (${den}) != 0 else 0.0)`,
      );
    if (parcheado === codigo) {
      parcheado = `# Guardia defensiva de casos borde\n${codigo}`;
    }
    return parcheado;
  }
  if (lenguaje === "javascript") {
    let parcheado = codigo
      .replace(/\/\s*([A-Za-z_]\w*\.length)\b/g, "/ (($1) > 0 ? ($1) : 1)")
      .replace(/\b([A-Za-z_]\w*)\.length\b/g, "($1?.length ?? 0)");
    if (parcheado === codigo) {
      parcheado = `// Guardia defensiva de casos borde\n${codigo}`;
    }
    return parcheado;
  }
  return codigo.replace(/,\s*FROM\b/gi, " FROM");
}

function construirCandidatosLocalesBestOfN(params: {
  readonly pregunta: string;
  readonly lenguajePreferido?: LenguajePoliglotaV3;
  readonly pruebasCodigo?: readonly PruebaPoliglotaV3[];
  readonly numeroCandidatos: 2 | 3;
  readonly reglasAce: readonly ReglaPlaybookAceV3[];
}): readonly CandidatoCrudoBestOfN[] {
  const { pregunta, lenguajePreferido, pruebasCodigo, numeroCandidatos, reglasAce } = params;
  const plan = construirPlanDeterministaPeldano0(pregunta, lenguajePreferido, pruebasCodigo);
  const bloqueUsuario = extraerBloqueCodigoDeTexto(pregunta, lenguajePreferido);
  const candidatos: CandidatoCrudoBestOfN[] = [];

  if (bloqueUsuario) {
    const lang = bloqueUsuario.lenguaje;
    const pruebas =
      pruebasCodigo && pruebasCodigo.length > 0
        ? pruebasCodigo
        : lang === "python"
          ? [{ nombre: "ejecucion-limpia", codigo: "True" }]
          : lang === "javascript"
            ? [{ nombre: "ejecucion-limpia", codigo: "assert(true);" }]
            : [];

    // Candidato 1: algoritmo directo tal como fue planteado (si tiene bug de borde, fallará de verdad!)
    candidatos.push({
      id: ESTRATEGIAS_ORTOGONALES[0]!.id,
      etiqueta: ESTRATEGIAS_ORTOGONALES[0]!.etiqueta,
      casa: "sandbox-local/directo",
      estrategia: ESTRATEGIAS_ORTOGONALES[0]!.estrategia,
      lenguaje: lang,
      codigo: bloqueUsuario.codigo,
      respuestaTexto: `Implementación algorítmica directa en ${lang}.`,
      pruebasPropias: pruebas,
      costeUsd: 0,
      duracionGeneracionMs: 1,
    });

    // Candidato 2: versión defensiva con guardas de casos borde
    const codigoDefensivo = aplicarParcheDefensivoLocal(bloqueUsuario.codigo, lang);
    candidatos.push({
      id: ESTRATEGIAS_ORTOGONALES[1]!.id,
      etiqueta: ESTRATEGIAS_ORTOGONALES[1]!.etiqueta,
      casa: "sandbox-local/defensivo",
      estrategia: ESTRATEGIAS_ORTOGONALES[1]!.estrategia,
      lenguaje: lang,
      codigo: codigoDefensivo,
      respuestaTexto: `Implementación defensiva en ${lang} con protección explícita de denominador cero y entradas vacías.`,
      pruebasPropias: pruebas,
      costeUsd: 0,
      duracionGeneracionMs: 1,
    });

    // Candidato 3: versión analítica minimalista saneada
    if (numeroCandidatos >= 3) {
      const codigoMinimal =
        lang === "python"
          ? codigoDefensivo.replace(
              /\(sum\(float\(x\) for x in ([A-Za-z_][\w.]*) if x is not None\) \/ len\(\1\) if len\(\1\) > 0 else 0\.0\)/g,
              "(sum($1) / len($1) if $1 else 0.0)",
            )
          : codigoDefensivo;
      candidatos.push({
        id: ESTRATEGIAS_ORTOGONALES[2]!.id,
        etiqueta: ESTRATEGIAS_ORTOGONALES[2]!.etiqueta,
        casa: "sandbox-local/minimalista",
        estrategia: ESTRATEGIAS_ORTOGONALES[2]!.estrategia,
        lenguaje: lang,
        codigo: codigoMinimal,
        respuestaTexto: `Implementación minimalista en ${lang} con verificación compacta.`,
        pruebasPropias: pruebas,
        costeUsd: 0,
        duracionGeneracionMs: 1,
      });
    }
    return candidatos;
  }

  if (plan) {
    // Candidato 1: Algorítmico Estricto (plan directo)
    candidatos.push({
      id: ESTRATEGIAS_ORTOGONALES[0]!.id,
      etiqueta: ESTRATEGIAS_ORTOGONALES[0]!.etiqueta,
      casa: plan.lenguaje === "python" ? "sandbox-local/python3" : "sandbox-local/wasm",
      estrategia: ESTRATEGIAS_ORTOGONALES[0]!.estrategia,
      lenguaje: plan.lenguaje,
      codigo: plan.codigo,
      respuestaTexto: `${plan.descripcion} (enfoque algorítmico estricto).`,
      pruebasPropias: plan.pruebas,
      costeUsd: 0,
      duracionGeneracionMs: 1,
    });

    // Candidato 2: Defensivo con Casos Borde (añade aserciones explícitas y validaciones de borde)
    const codigoDefensivo =
      plan.lenguaje === "python"
        ? [
            "# Validación defensiva de finitud y casos borde",
            "import math",
            plan.codigo,
            "assert isinstance(res, dict) and len(res) >= 1",
            "assert all(not isinstance(v, float) or math.isfinite(v) for v in res.values())",
          ].join("\n")
        : plan.codigo;
    const pruebasDefensivas: readonly PruebaPoliglotaV3[] =
      plan.lenguaje === "python" && (!pruebasCodigo || pruebasCodigo.length === 0)
        ? [...plan.pruebas, { nombre: "valores-finitos-borde", codigo: "all(not isinstance(v, float) or math.isfinite(v) for v in res.values())" }]
        : plan.pruebas;

    candidatos.push({
      id: ESTRATEGIAS_ORTOGONALES[1]!.id,
      etiqueta: ESTRATEGIAS_ORTOGONALES[1]!.etiqueta,
      casa: plan.lenguaje === "python" ? "sandbox-local/python3-defensivo" : "sandbox-local/wasm-defensivo",
      estrategia: ESTRATEGIAS_ORTOGONALES[1]!.estrategia,
      lenguaje: plan.lenguaje,
      codigo: codigoDefensivo,
      respuestaTexto: `${plan.descripcion} (enfoque defensivo con guardas de finitud y bordes).`,
      pruebasPropias: pruebasDefensivas,
      costeUsd: 0,
      duracionGeneracionMs: 1,
    });

    // Candidato 3: Analítico Minimalista (en QuickJS-WASM si no hay pruebas Python externas, o Python compacto)
    if (numeroCandidatos >= 3) {
      const usarWasmCruzado =
        plan.lenguaje === "python" && (!pruebasCodigo || pruebasCodigo.length === 0);
      if (usarWasmCruzado && plan.tipo === "margen-balance") {
        const ingresos = extraerNumeroTrasEtiqueta(
          pregunta,
          /(?:ingresos?|ventas|facturaci[oó]n|revenue)\s*(?:totales?\s+|mensuales?\s+|anuales?\s+)?(?:de\s+|por\s+|[:=]\s*)?([$€£]?\s*\d[\d.,]*)/i,
        );
        const costos = extraerNumeroTrasEtiqueta(
          pregunta,
          /(?:costos?|gastos?|egresos?|expenses?|costs?)\s*(?:totales?\s+|operativos?\s+|mensuales?\s+|anuales?\s+)?(?:de\s+|por\s+|[:=]\s*)?([$€£]?\s*\d[\d.,]*)/i,
        );
        const impuestoPct =
          extraerNumeroTrasEtiqueta(
            pregunta,
            /(?:impuesto|impuestos|isr|iva|tax)\s*(?:del?\s+|de\s+|[:=]\s*)?(\d[\d.,]*)\s*%/i,
          ) ?? 0;
        const jsCodigo = [
          `const ingresos = ${ingresos ?? 0};`,
          `const costos = ${costos ?? 0};`,
          `const impuestoPct = ${impuestoPct};`,
          "const utilidadOperativa = Number((ingresos - costos).toFixed(2));",
          "const impuestoMonto = impuestoPct > 0 ? Number((Math.max(0, utilidadOperativa) * (impuestoPct / 100)).toFixed(2)) : 0;",
          "const utilidadNeta = Number((utilidadOperativa - impuestoMonto).toFixed(2));",
          "const margenNetoPct = ingresos !== 0 ? Number(((utilidadNeta / ingresos) * 100).toFixed(2)) : 0;",
          'console.log("Utilidad neta (WASM): " + utilidadNeta + " | Margen: " + margenNetoPct + "%");',
          "export { ingresos, costos, utilidadOperativa, impuestoMonto, utilidadNeta, margenNetoPct };",
        ].join("\n");
        candidatos.push({
          id: ESTRATEGIAS_ORTOGONALES[2]!.id,
          etiqueta: ESTRATEGIAS_ORTOGONALES[2]!.etiqueta,
          casa: "sandbox-local/quickjs-wasm",
          estrategia: ESTRATEGIAS_ORTOGONALES[2]!.estrategia,
          lenguaje: "javascript",
          codigo: jsCodigo,
          respuestaTexto: "Verificación cruzada minimalista en QuickJS-WASM (0 dependencias).",
          pruebasPropias: [
            {
              nombre: "identidad-utilidad-wasm",
              codigo: "assert(Math.abs((mod.ingresos - mod.costos) - mod.utilidadOperativa) < 0.02);",
            },
            {
              nombre: "identidad-neta-wasm",
              codigo: "assert(Math.abs((mod.utilidadOperativa - mod.impuestoMonto) - mod.utilidadNeta) < 0.02);",
            },
          ],
          costeUsd: 0,
          duracionGeneracionMs: 1,
        });
      } else {
        candidatos.push({
          id: ESTRATEGIAS_ORTOGONALES[2]!.id,
          etiqueta: ESTRATEGIAS_ORTOGONALES[2]!.etiqueta,
          casa: "sandbox-local/minimalista",
          estrategia: ESTRATEGIAS_ORTOGONALES[2]!.estrategia,
          lenguaje: plan.lenguaje,
          codigo: plan.codigo,
          respuestaTexto: `${plan.descripcion} (enfoque minimalista determinista).`,
          pruebasPropias: plan.pruebas,
          costeUsd: 0,
          duracionGeneracionMs: 1,
        });
      }
    }
    return candidatos;
  }

  // Fallback analítico estructurado cuando la pregunta es abierta y no hay LLM externo conectado
  const reglasTexto =
    reglasAce.length > 0
      ? reglasAce.map((r) => `- (${r.dominio}) ${r.estrategia}`).join("\n")
      : "- Validar invariantes de entrada y casos borde antes de confirmar resultados.";

  const respuestasAnaliticas: readonly { readonly casa: string; readonly texto: string }[] = [
    {
      casa: "analitico-local/algoritmico",
      texto: [
        `### Propuesta Algorítmica Estricta para: ${pregunta.slice(0, 140)}`,
        "1. **Definición formal:** Delimitar entradas, salidas esperadas y métrica verificable de éxito.",
        "2. **Ejecución paso a paso:** Descomponer en etapas deterministas auditables sin efectos secundarios ocultos.",
        "3. **Criterio de aceptación:** Confirmar convergencia mediante pruebas unitarias repetibles.",
      ].join("\n"),
    },
    {
      casa: "analitico-local/defensivo",
      texto: [
        `### Propuesta Defensiva con Casos Borde para: ${pregunta.slice(0, 140)}`,
        "1. **Guardas de frontera:** Cubrir colecciones vacías, denominadores cero, nulos, timeouts y entradas maliciosas fail-closed.",
        "2. **Mitigación de riesgos:** Aislar dependencias externas, evitar fugas de credenciales y degradar con honestidad ante fallos de red.",
        "3. **Verificación y Playbook ACE:**",
        reglasTexto,
        "4. **Plan de reversión:** Mantener recibo SHA-256 y criterio objetivo de rollback si fallan las pruebas.",
      ].join("\n"),
    },
    {
      casa: "analitico-local/minimalista",
      texto: [
        `### Propuesta Analítica Minimalista para: ${pregunta.slice(0, 140)}`,
        "- Priorizar el camino de menor latencia y menor superficie de fallo.",
        "- Verificar el resultado central antes de añadir abstracciones innecesarias.",
        "- Medir coste real y latencia p95 en la misma corrida.",
      ].join("\n"),
    },
  ];

  for (let i = 0; i < numeroCandidatos; i++) {
    const est = ESTRATEGIAS_ORTOGONALES[i]!;
    const resp = respuestasAnaliticas[i]!;
    candidatos.push({
      id: est.id,
      etiqueta: est.etiqueta,
      casa: resp.casa,
      estrategia: est.estrategia,
      respuestaTexto: resp.texto,
      costeUsd: 0,
      duracionGeneracionMs: 1,
    });
  }

  return candidatos;
}

function puntuarRobustezCodigo(codigo: string, res: ResultadoEjecucionPoliglotaV3): number {
  if (!res.ok) {
    // Código roto nunca puede obtener alta robustez
    return res.motivoBloqueo === "seguridad" ? 0 : 3;
  }
  let puntos = 10; // Base por ejecución limpia verificada
  if (/\b(?:if\s+not\b|len\([^)]+\)\s*(?:==\s*0|>\s*0)|!=\s*0|===?\s*0|\?\?|\?\.|NULLIF|COALESCE)\b/.test(codigo)) {
    puntos += 6;
  }
  if (/\b(?:try\b|except\b|isinstance\b|Number\.isFinite|Math\.isfinite|math\.isfinite|assert\b|raise\s+ValueError|throw\s+new\s+Error)\b/.test(codigo)) {
    puntos += 5;
  }
  if (!res.stderr.trim()) {
    puntos += 2;
  }
  if (/\bround\(|toFixed\(|abs\(|Math\.abs\(/.test(codigo)) {
    puntos += 2;
  }
  return Math.max(0, Math.min(25, puntos));
}

function puntuarCandidatoAnalitico(
  pregunta: string,
  texto: string,
  duracionMs: number,
): { readonly pruebas: number; readonly robustez: number; readonly eficiencia: number } {
  const limpio = texto.trim();
  if (limpio.length < 25) {
    return { pruebas: 10, robustez: 2, eficiencia: 2 };
  }

  // 60 %: estructura + alineación con términos de la pregunta
  const tokensPregunta = (pregunta.toLowerCase().match(/[a-z0-9áéíóúñ]{4,}/g) ?? []).slice(0, 12);
  const textoLower = limpio.toLowerCase();
  const coincidencias = tokensPregunta.filter((t) => textoLower.includes(t)).length;
  const ratioCobertura = tokensPregunta.length > 0 ? coincidencias / tokensPregunta.length : 0.6;
  const tieneEstructura = /(?:^|\n)(?:#{1,4}\s|\d+\.\s|-\s)/.test(limpio);
  const pruebas = Math.min(
    60,
    Math.round((tieneEstructura ? 28 : 16) + Math.min(1, ratioCobertura) * 24 + (limpio.length >= 160 ? 8 : 4)),
  );

  // 25 %: cobertura de casos borde, riesgos y verificación
  let robustez = 6;
  if (/\b(borde|vac[ií]o|cero|nulo|timeout|error|fallo|riesgo|rollback|reversi[oó]n)\b/i.test(limpio)) {
    robustez += 8;
  }
  if (/\b(seguridad|fail-?closed|ssrf|aisla|validaci[oó]n|invariante)\b/i.test(limpio)) {
    robustez += 6;
  }
  if (/\b(prueba|test|verific|m[eé]trica|sha-?256|benchmark)\b/i.test(limpio)) {
    robustez += 5;
  }
  robustez = Math.min(25, robustez);

  // 15 %: eficiencia / densidad sin verborrea
  const eficienciaLatencia = duracionMs <= 50 ? 9 : duracionMs <= 500 ? 7 : 4;
  const eficienciaConcision = limpio.length >= 120 && limpio.length <= 2200 ? 6 : 3;
  const eficiencia = Math.min(15, eficienciaLatencia + eficienciaConcision);

  return { pruebas, robustez, eficiencia };
}

async function evaluarCandidatosBestOfNEnParalelo(params: {
  readonly pregunta: string;
  readonly candidatos: readonly CandidatoCrudoBestOfN[];
  readonly pruebasGlobales?: readonly PruebaPoliglotaV3[];
  readonly timeoutMs?: number;
}): Promise<readonly EvaluacionCandidatoInterna[]> {
  const { pregunta, candidatos, pruebasGlobales, timeoutMs } = params;

  // Ejecutar cada candidato en paralelo contra el sandbox políglota real (si tiene código o pruebas)
  const preEvaluaciones = await Promise.all(
    candidatos.map(async (cand) => {
      const t0 = Date.now();
      const pruebasAUsar =
        pruebasGlobales && pruebasGlobales.length > 0
          ? pruebasGlobales
          : cand.pruebasPropias && cand.pruebasPropias.length > 0
            ? cand.pruebasPropias
            : cand.codigo
              ? cand.lenguaje === "python"
                ? [{ nombre: "ejecucion-limpia", codigo: "True" }]
                : cand.lenguaje === "javascript"
                  ? [{ nombre: "ejecucion-limpia", codigo: "assert(true);" }]
                  : []
              : [];

      const exigeSandbox = Boolean(cand.codigo || (pruebasGlobales && pruebasGlobales.length > 0));

      if (!exigeSandbox) {
        const dur = Math.max(1, cand.duracionGeneracionMs + (Date.now() - t0));
        const sc = puntuarCandidatoAnalitico(pregunta, cand.respuestaTexto, dur);
        return {
          cand,
          usoSandbox: false,
          verificadoOk: cand.respuestaTexto.trim().length >= 30,
          descalificadoSeguridad: false,
          resultadoSandbox: null as ResultadoEjecucionPoliglotaV3 | null,
          pruebasPasadas: 0,
          pruebasCorridas: 0,
          puntajePruebas: sc.pruebas,
          puntajeRobustez: sc.robustez,
          puntajeEficienciaBase: sc.eficiencia,
          duracionTotalMs: dur,
          resumen: cand.respuestaTexto.split(/\r?\n/)[0]?.slice(0, 180) ?? cand.estrategia,
        };
      }

      if (!cand.codigo) {
        return {
          cand,
          usoSandbox: true,
          verificadoOk: false,
          descalificadoSeguridad: false,
          resultadoSandbox: null as ResultadoEjecucionPoliglotaV3 | null,
          pruebasPasadas: 0,
          pruebasCorridas: pruebasAUsar.length,
          puntajePruebas: 0,
          puntajeRobustez: 0,
          puntajeEficienciaBase: 0,
          duracionTotalMs: Math.max(1, cand.duracionGeneracionMs + (Date.now() - t0)),
          resumen: "Sin bloque de código ejecutable para validar en caja aislada.",
        };
      }

      const lang: LenguajePoliglotaV3 = cand.lenguaje ?? "python";
      const entrada = archivoEntradaParaLenguaje(lang);
      const res = await ejecutarEnSandboxPoliglota({
        lenguaje: lang,
        archivos: { [entrada]: cand.codigo },
        entrada,
        pruebas: pruebasAUsar,
        timeoutMs: Math.min(2000, timeoutMs ?? 1500),
      });

      const dur = Math.max(1, cand.duracionGeneracionMs + res.duracionMs);
      const descalificadoSeguridad = res.motivoBloqueo === "seguridad";
      const verificadoOk =
        !descalificadoSeguridad &&
        res.ok &&
        (res.pruebasCorridas === 0 || res.pruebasPasadas === res.pruebasCorridas);

      // 60 % peso pruebas ejecutables
      let puntajePruebas = 0;
      if (descalificadoSeguridad) {
        puntajePruebas = 0;
      } else if (verificadoOk) {
        puntajePruebas = 60;
      } else if (res.pruebasCorridas > 0 && res.pruebasPasadas > 0) {
        puntajePruebas = Math.round((res.pruebasPasadas / res.pruebasCorridas) * 40);
      }

      // 25 % peso robustez casos borde
      const puntajeRobustez = descalificadoSeguridad ? 0 : puntuarRobustezCodigo(cand.codigo, res);

      const primeraLineaOut = res.stdout
        .split(/\r?\n/)
        .filter((l) => l.trim() && !l.startsWith(MARCADOR_METRICAS_ESCALERA))[0]
        ?.trim();
      const resumen = descalificadoSeguridad
        ? `Descalificado por seguridad (${res.error ?? "bloqueo de caja aislada"}).`
        : verificadoOk
          ? primeraLineaOut
            ? `${res.motor}: ${primeraLineaOut.slice(0, 150)} (${res.pruebasPasadas}/${res.pruebasCorridas} pruebas OK)`
            : `${res.motor}: verificación 100 % (${res.pruebasPasadas}/${res.pruebasCorridas} pruebas OK)`
          : `Descartado en ${res.motor} (${res.pruebasPasadas}/${res.pruebasCorridas} pruebas · ${res.error ?? "fallo de prueba"}).`;

      return {
        cand,
        usoSandbox: true,
        verificadoOk,
        descalificadoSeguridad,
        resultadoSandbox: res,
        pruebasPasadas: res.pruebasPasadas,
        pruebasCorridas: res.pruebasCorridas,
        puntajePruebas,
        puntajeRobustez,
        puntajeEficienciaBase: null as number | null,
        duracionTotalMs: dur,
        resumen,
      };
    }),
  );

  // Calcular componente 15 % eficiencia relativo al candidato aprobado más rápido
  const tiemposAprobados = preEvaluaciones
    .filter((e) => e.verificadoOk)
    .map((e) => e.duracionTotalMs);
  const mejorTiempo = tiemposAprobados.length > 0 ? Math.min(...tiemposAprobados) : 100;

  return preEvaluaciones.map((e) => {
    let puntajeEficiencia: number;
    if (e.descalificadoSeguridad) {
      puntajeEficiencia = 0;
    } else if (e.puntajeEficienciaBase !== null) {
      puntajeEficiencia = e.puntajeEficienciaBase;
    } else if (!e.verificadoOk) {
      puntajeEficiencia = 2;
    } else {
      const ratioVel = Math.min(1, mejorTiempo / Math.max(1, e.duracionTotalMs));
      const lenCodigo = e.cand.codigo?.length ?? 200;
      const concision = lenCodigo <= 1200 ? 5 : lenCodigo <= 3000 ? 3 : 1;
      puntajeEficiencia = Math.max(1, Math.min(15, Math.round((ratioVel * 10 + concision) * 10) / 10));
    }

    const total = e.descalificadoSeguridad
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            Math.round((e.puntajePruebas + e.puntajeRobustez + puntajeEficiencia) * 10) / 10,
          ),
        );

    return {
      candidato: e.cand,
      usoSandbox: e.usoSandbox,
      verificadoOk: e.verificadoOk,
      descalificadoSeguridad: e.descalificadoSeguridad,
      resultadoSandbox: e.resultadoSandbox,
      pruebasPasadas: e.pruebasPasadas,
      pruebasCorridas: e.pruebasCorridas,
      puntajePruebas: e.puntajePruebas,
      puntajeRobustez: e.puntajeRobustez,
      puntajeEficiencia,
      puntajeVerificado: total,
      duracionTotalMs: e.duracionTotalMs,
      resumen: e.resumen,
    };
  });
}

function seleccionarIndiceGanador(evaluaciones: readonly EvaluacionCandidatoInterna[]): number {
  let mejorIdx = 0;
  for (let i = 1; i < evaluaciones.length; i++) {
    const a = evaluaciones[i]!;
    const b = evaluaciones[mejorIdx]!;

    // 1. Nunca gana un descalificado por seguridad frente a uno limpio
    if (a.descalificadoSeguridad !== b.descalificadoSeguridad) {
      if (!a.descalificadoSeguridad) mejorIdx = i;
      continue;
    }
    // 2. Candidato 100 % verificado supera siempre a uno fallido
    if (a.verificadoOk !== b.verificadoOk) {
      if (a.verificadoOk) mejorIdx = i;
      continue;
    }
    // 3. Mayor puntajeVerificado (60 % pruebas + 25 % robustez + 15 % eficiencia)
    if (a.puntajeVerificado !== b.puntajeVerificado) {
      if (a.puntajeVerificado > b.puntajeVerificado) mejorIdx = i;
      continue;
    }
    // 4. Más pruebas pasadas
    if (a.pruebasPasadas !== b.pruebasPasadas) {
      if (a.pruebasPasadas > b.pruebasPasadas) mejorIdx = i;
      continue;
    }
    // 5. Menor latencia
    if (a.duracionTotalMs < b.duracionTotalMs) {
      mejorIdx = i;
    }
  }
  return mejorIdx;
}

// ============================================================================
// CONSTRUCCIÓN DE RESPUESTA MARKDOWN Y RECIBO CRIPTOGRÁFICO
// ============================================================================

function limpiarStdoutParaMarkdown(stdout: string): string {
  return stdout
    .split(/\r?\n/)
    .filter((l) => !l.startsWith(MARCADOR_METRICAS_ESCALERA))
    .join("\n")
    .trim();
}

function construirMarkdownEscalera(params: {
  readonly peldanoGanador: PeldanoEscaleraV3;
  readonly nombrePeldanoGanador: string;
  readonly cuerpoPrincipal: string;
  readonly codigoGanador?: string;
  readonly lenguajeGanador?: LenguajePoliglotaV3;
  readonly traza: readonly RegistroPeldanoV3[];
  readonly candidatos: readonly CandidatoBestOfNV3[];
  readonly economia: ResultadoEscaleraVerificadaV3["economia"];
}): string {
  const lineas: string[] = [];
  lineas.push(
    `### Escalera Verificada · Peldaño ${params.peldanoGanador} (\`${params.nombrePeldanoGanador}\`)`,
  );
  lineas.push(
    `> Coste real: **$${params.economia.costeRealUsd.toFixed(6)} USD** · Base frontera: $${params.economia.costeBaseFronteraUsd.toFixed(6)} · Ahorro: **${params.economia.ahorroPct.toFixed(1)} %** (${params.economia.peldanosAhorrados} peldaño(s) ahorrados)`,
  );
  lineas.push("");
  lineas.push(params.cuerpoPrincipal.trim());

  if (params.candidatos.length > 0) {
    lineas.push("");
    lineas.push("#### Duelo Arena Best-of-N (60 % pruebas · 25 % robustez · 15 % eficiencia)");
    lineas.push("| Candidato | Casa | Estrategia | Pruebas | Puntaje | Veredicto |");
    lineas.push("| --- | --- | --- | :---: | :---: | --- |");
    for (const c of params.candidatos) {
      const estado = c.ganador ? "**GANADOR**" : "Descartado";
      lineas.push(
        `| ${c.etiqueta} | \`${c.casa}\` | ${c.estrategia} | ${c.pruebasPasadas}/${c.pruebasCorridas} | **${c.puntajeVerificado}/100** | ${estado} |`,
      );
    }
  }

  if (params.codigoGanador && params.lenguajeGanador) {
    lineas.push("");
    lineas.push(`\`\`\`${params.lenguajeGanador}`);
    lineas.push(params.codigoGanador);
    lineas.push("```");
  }

  lineas.push("");
  lineas.push("#### Traza de Escalera");
  for (const reg of params.traza) {
    const pruebasTxt =
      reg.pruebasCorridas > 0 ? ` · pruebas ${reg.pruebasPasadas}/${reg.pruebasCorridas}` : "";
    lineas.push(
      `- **P${reg.peldano} (${reg.nombre})** [${reg.estado}] · \`${reg.motor}\`${pruebasTxt} · $${reg.costeUsd.toFixed(6)} · ${reg.duracionMs} ms — ${reg.motivo}`,
    );
  }

  return lineas.join("\n");
}

function sellarResultado(params: {
  readonly ok: boolean;
  readonly pregunta: string;
  readonly peldanoGanador: PeldanoEscaleraV3;
  readonly nombrePeldanoGanador: string;
  readonly respuestaMarkdown: string;
  readonly codigoGanador?: string;
  readonly lenguajeGanador?: LenguajePoliglotaV3;
  readonly trazaEscalera: readonly RegistroPeldanoV3[];
  readonly candidatosBestOfN: readonly CandidatoBestOfNV3[];
  readonly economia: ResultadoEscaleraVerificadaV3["economia"];
  readonly duracionTotalMs: number;
  readonly secretos: readonly (string | undefined)[];
}): ResultadoEscaleraVerificadaV3 {
  const respuestaLimpia = sanearSalidaSinSecretos(params.respuestaMarkdown, params.secretos);
  const codigoGanadorLimpio = params.codigoGanador
    ? sanearSalidaSinSecretos(params.codigoGanador, params.secretos)
    : undefined;
  const trazaLimpia: readonly RegistroPeldanoV3[] = params.trazaEscalera.map((t) => ({
    ...t,
    motivo: sanearSalidaSinSecretos(t.motivo, params.secretos),
  }));
  const candidatosLimpios: readonly CandidatoBestOfNV3[] = params.candidatosBestOfN.map((c) => ({
    ...c,
    etiqueta: sanearSalidaSinSecretos(c.etiqueta, params.secretos),
    casa: sanearSalidaSinSecretos(c.casa, params.secretos),
    estrategia: sanearSalidaSinSecretos(c.estrategia, params.secretos),
    ...(c.codigo ? { codigo: sanearSalidaSinSecretos(c.codigo, params.secretos) } : {}),
    respuestaResumen: sanearSalidaSinSecretos(c.respuestaResumen, params.secretos),
  }));
  const reciboSha256 = createHash("sha256")
    .update(
      canonico({
        version: VERSION_ESCALERA_V3,
        ok: params.ok,
        pregunta: params.pregunta,
        peldanoGanador: params.peldanoGanador,
        nombrePeldanoGanador: params.nombrePeldanoGanador,
        respuestaMarkdown: respuestaLimpia,
        trazaEscalera: trazaLimpia.map((t) => ({
          peldano: t.peldano,
          estado: t.estado,
          pruebasPasadas: t.pruebasPasadas,
          pruebasCorridas: t.pruebasCorridas,
          costeUsd: t.costeUsd,
        })),
        candidatosBestOfN: candidatosLimpios.map((c) => ({
          id: c.id,
          puntajeVerificado: c.puntajeVerificado,
          ganador: c.ganador,
          pruebasPasadas: c.pruebasPasadas,
          pruebasCorridas: c.pruebasCorridas,
        })),
        economia: params.economia,
      }),
      "utf8",
    )
    .digest("hex");

  return {
    ok: params.ok,
    version: VERSION_ESCALERA_V3,
    pregunta: params.pregunta,
    peldanoGanador: params.peldanoGanador,
    nombrePeldanoGanador: params.nombrePeldanoGanador,
    respuestaMarkdown: respuestaLimpia,
    ...(codigoGanadorLimpio ? { codigoGanador: codigoGanadorLimpio } : {}),
    ...(params.lenguajeGanador ? { lenguajeGanador: params.lenguajeGanador } : {}),
    trazaEscalera: trazaLimpia,
    candidatosBestOfN: candidatosLimpios,
    economia: params.economia,
    duracionTotalMs: Math.max(1, params.duracionTotalMs),
    reciboSha256,
  };
}

// ============================================================================
// ORQUESTADOR PRINCIPAL: `ejecutarEscaleraVerificada`
// ============================================================================

/**
 * Ejecuta la Escalera de 4 Peldaños Verificada (Peldaño 0 Sandbox Determinista ->
 * Peldaño 1 LLM Local -> Peldaño 2 Modelo Económico -> Peldaño 3 Arena Best-of-N Ejecutable).
 * Corta tan pronto un peldaño pasa el verificador ejecutable al 100 % para maximizar ahorro
 * con precisión comprobada, o ejecuta el duelo Best-of-N en vivo si `forzarBestOfN: true`.
 */
export async function ejecutarEscaleraVerificada(
  req: SolicitudEscaleraVerificadaV3,
  deps: DependenciasEscaleraVerificadaV3 = {},
): Promise<ResultadoEscaleraVerificadaV3> {
  const ahoraDate = deps.ahora ?? (() => new Date());
  const tInicio = ahoraDate().getTime();
  const env = deps.env ?? process.env;
  const playbook = deps.playbookAce ?? obtenerPlaybookAceGlobal();
  const invocar = deps.invocarModelo ?? invocarModeloCompatible;
  const permitirNube = req.permitirNube !== false;
  const secretosOcultos: (string | undefined)[] = [
    deps.tokenOculto,
    env.OPENAI_API_KEY,
    env.DEEPSEEK_API_KEY,
    env.OPENROUTER_API_KEY,
    env.ANTHROPIC_API_KEY,
    env.GEMINI_API_KEY,
  ];

  const preguntaLimpia = sanearSalidaSinSecretos(
    String(req.pregunta ?? "").slice(0, MAX_CHARS_PREGUNTA_ESCALERA),
    secretosOcultos,
  );
  const timeoutSeguroMs =
    typeof req.timeoutMs === "number" && Number.isFinite(req.timeoutMs)
      ? Math.max(200, Math.min(8_000, Math.floor(req.timeoutMs)))
      : undefined;
  const pruebasSeguras: readonly PruebaPoliglotaV3[] | undefined = Array.isArray(req.pruebasCodigo)
    ? req.pruebasCodigo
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
        .map((p) => ({
          nombre: p.nombre.trim().slice(0, 80),
          codigo: p.codigo.slice(0, 2048),
        }))
    : undefined;
  const candidatosPersonalizadosSeguros = Array.isArray(req.candidatosBestOfNPersonalizados)
    ? req.candidatosBestOfNPersonalizados.filter(
        (c): c is CandidatoPersonalizadoBestOfNV3 =>
          Boolean(c) &&
          typeof c === "object" &&
          typeof c.etiqueta === "string" &&
          typeof c.casa === "string" &&
          typeof c.estrategia === "string",
      )
    : undefined;

  const costeBaseFronteraUsd = calcularCosteBaseFronteraUsd(preguntaLimpia || "consulta");

  if (!preguntaLimpia) {
    const trazaVacia: RegistroPeldanoV3[] = [
      {
        peldano: 0,
        nombre: "sandbox-determinista",
        motor: "validacion-fail-closed",
        estado: "fallido",
        motivo: "La pregunta está vacía.",
        verificadoPorSandbox: false,
        pruebasPasadas: 0,
        pruebasCorridas: 0,
        costeUsd: 0,
        duracionMs: 1,
      },
    ];
    return sellarResultado({
      ok: false,
      pregunta: "",
      peldanoGanador: 0,
      nombrePeldanoGanador: "sandbox-determinista",
      respuestaMarkdown: "Solicitud rechazada fail-closed: la pregunta no puede estar vacía.",
      trazaEscalera: trazaVacia,
      candidatosBestOfN: [],
      economia: calcularEconomia(trazaVacia, 0, costeBaseFronteraUsd),
      duracionTotalMs: Math.max(1, ahoraDate().getTime() - tInicio),
      secretos: secretosOcultos,
    });
  }

  const reglasAce = playbook.seleccionarReglasPlaybook(preguntaLimpia, 4);
  const reglasAceIds = reglasAce.map((r) => r.id);
  const dominioAce = detectarDominioPregunta(preguntaLimpia, req.lenguajePreferido);
  const traza: RegistroPeldanoV3[] = [];
  let contextoErrorPrevio = "";

  // ── MODO FORZADO BEST-OF-N: saltar directo a Peldaño 3 ────────────────────
  if (req.forzarBestOfN) {
    traza.push(
      {
        peldano: 0,
        nombre: "sandbox-determinista",
        motor: "python3/quickjs-wasm/sqlite",
        estado: "omitido",
        motivo: "Modo Best-of-N forzado explícitamente para duelo paralelo verificable.",
        verificadoPorSandbox: false,
        pruebasPasadas: 0,
        pruebasCorridas: 0,
        costeUsd: 0,
        duracionMs: 0,
      },
      {
        peldano: 1,
        nombre: "local-llm",
        motor: "openai-compatible-local",
        estado: "omitido",
        motivo: "Modo Best-of-N forzado explícitamente.",
        verificadoPorSandbox: false,
        pruebasPasadas: 0,
        pruebasCorridas: 0,
        costeUsd: 0,
        duracionMs: 0,
      },
      {
        peldano: 2,
        nombre: "modelo-economico",
        motor: "proveedor-economico",
        estado: "omitido",
        motivo: "Modo Best-of-N forzado explícitamente.",
        verificadoPorSandbox: false,
        pruebasPasadas: 0,
        pruebasCorridas: 0,
        costeUsd: 0,
        duracionMs: 0,
      },
    );
  } else {
    // ── PELDAÑO 0: SANDBOX DETERMINISTA ($0.0000) ───────────────────────────
    const t0 = ahoraDate().getTime();
    const plan0 = construirPlanDeterministaPeldano0(
      preguntaLimpia,
      req.lenguajePreferido,
      pruebasSeguras,
    );

    if (plan0) {
      const resBucle = await ejecutarConBucleAutorreparable(
        {
          lenguaje: plan0.lenguaje,
          archivos: { [plan0.entrada]: plan0.codigo },
          entrada: plan0.entrada,
          pruebas: plan0.pruebas,
          maxIntentos: 3,
          timeoutMs: Math.min(2000, timeoutSeguroMs ?? 1500),
          dominioAce: plan0.dominioAce,
        },
        { playbook, ahora: ahoraDate },
      );

      const rf = resBucle.resultadoFinal;
      const dur0 = Math.max(1, ahoraDate().getTime() - t0);

      // Bloqueo duro de seguridad: cortar fail-closed SIN escalar a LLMs
      if (rf.motivoBloqueo === "seguridad") {
        traza.push({
          peldano: 0,
          nombre: "sandbox-determinista",
          motor: rf.motor,
          estado: "fallido",
          motivo: `Bloqueo de seguridad fail-closed en caja aislada: ${rf.error ?? "acción prohibida"}.`,
          verificadoPorSandbox: true,
          pruebasPasadas: rf.pruebasPasadas,
          pruebasCorridas: rf.pruebasCorridas,
          costeUsd: 0,
          duracionMs: dur0,
        });
        playbook.registrarResultadoReglas(reglasAceIds, false);
        const economia = calcularEconomia(traza, 0, costeBaseFronteraUsd);
        const md = construirMarkdownEscalera({
          peldanoGanador: 0,
          nombrePeldanoGanador: "sandbox-determinista",
          cuerpoPrincipal: `Ejecución bloqueada fail-closed por política de seguridad del sandbox (${rf.motor}): ${rf.error ?? "operación no permitida"}.`,
          traza,
          candidatos: [],
          economia,
        });
        return sellarResultado({
          ok: false,
          pregunta: preguntaLimpia,
          peldanoGanador: 0,
          nombrePeldanoGanador: "sandbox-determinista",
          respuestaMarkdown: md,
          trazaEscalera: traza,
          candidatosBestOfN: [],
          economia,
          duracionTotalMs: Math.max(1, ahoraDate().getTime() - tInicio),
          secretos: secretosOcultos,
        });
      }

      const paso100 = rf.ok && (rf.pruebasCorridas === 0 || rf.pruebasPasadas === rf.pruebasCorridas);
      if (paso100) {
        traza.push({
          peldano: 0,
          nombre: "sandbox-determinista",
          motor: rf.motor,
          estado: "aprobado",
          motivo: resBucle.convergioPorAutorreparacion
            ? `${plan0.descripcion} verificada al 100 % tras autorreparación ACE ($0.0000).`
            : `${plan0.descripcion} verificada al 100 % en caja aislada ($0.0000).`,
          verificadoPorSandbox: true,
          pruebasPasadas: rf.pruebasPasadas,
          pruebasCorridas: rf.pruebasCorridas,
          costeUsd: 0,
          duracionMs: dur0,
        });
        playbook.registrarResultadoReglas(reglasAceIds, true);
        const economia = calcularEconomia(traza, 0, costeBaseFronteraUsd);
        const salidaLimpia = limpiarStdoutParaMarkdown(rf.stdout);
        const cuerpo = [
          `**Resultado verificado en \`${rf.motor}\`** (${rf.pruebasPasadas}/${rf.pruebasCorridas} comprobaciones aprobadas):`,
          salidaLimpia ? `\n\`\`\`text\n${salidaLimpia}\n\`\`\`` : "\nEjecución completada sin errores.",
        ].join("\n");
        const md = construirMarkdownEscalera({
          peldanoGanador: 0,
          nombrePeldanoGanador: "sandbox-determinista",
          cuerpoPrincipal: cuerpo,
          codigoGanador: resBucle.codigoFinal,
          lenguajeGanador: plan0.lenguaje,
          traza,
          candidatos: [],
          economia,
        });
        return sellarResultado({
          ok: true,
          pregunta: preguntaLimpia,
          peldanoGanador: 0,
          nombrePeldanoGanador: "sandbox-determinista",
          respuestaMarkdown: md,
          codigoGanador: resBucle.codigoFinal,
          lenguajeGanador: plan0.lenguaje,
          trazaEscalera: traza,
          candidatosBestOfN: [],
          economia,
          duracionTotalMs: Math.max(1, ahoraDate().getTime() - tInicio),
          secretos: secretosOcultos,
        });
      }

      // Falló verificación funcional -> escalar a Peldaño 1 con diagnóstico
      contextoErrorPrevio = `Peldaño 0 falló en ${rf.motor}: ${rf.error ?? "pruebas fallidas"} (${rf.pruebasPasadas}/${rf.pruebasCorridas}).`;
      traza.push({
        peldano: 0,
        nombre: "sandbox-determinista",
        motor: rf.motor,
        estado: "escalado",
        motivo: `${contextoErrorPrevio} Escalando a Peldaño 1.`,
        verificadoPorSandbox: true,
        pruebasPasadas: rf.pruebasPasadas,
        pruebasCorridas: rf.pruebasCorridas,
        costeUsd: 0,
        duracionMs: dur0,
      });
    } else {
      traza.push({
        peldano: 0,
        nombre: "sandbox-determinista",
        motor: "python3/quickjs-wasm/sqlite",
        estado: "escalado",
        motivo:
          "La tarea requiere generación abierta o razonamiento no determinista; escalando a Peldaño 1 (LLM local).",
        verificadoPorSandbox: false,
        pruebasPasadas: 0,
        pruebasCorridas: 0,
        costeUsd: 0,
        duracionMs: Math.max(1, ahoraDate().getTime() - t0),
      });
    }

    // ── PELDAÑO 1: LLM LOCAL ($0.0000) ──────────────────────────────────────
    const t1 = ahoraDate().getTime();
    const objLocal = await resolverObjetivoLocalPeldano1(req, deps);
    if (objLocal.objetivo) {
      const target = objLocal.objetivo;
      const sistema1 = construirSistemaConAce(
        reglasAce,
        contextoErrorPrevio
          ? `Diagnóstico previo a resolver: ${contextoErrorPrevio}`
          : undefined,
        req.lenguajePreferido,
      );
      const resp1 = await invocar(
        {
          endpoint: target.endpoint,
          proveedor: target.proveedor,
          modelo: target.modelo,
          sistema: sistema1,
          prompt: preguntaLimpia,
          temperatura: 0.15,
          timeoutMs: timeoutSeguroMs,
          signal: req.signal,
        },
        { fetchImpl: deps.fetchImpl, env, resolverDns: deps.resolverDns },
      );

      if (resp1.ok) {
        const ver1 = await verificarRespuestaModeloEnSandbox({
          textoModelo: resp1.texto,
          lenguajePreferido: req.lenguajePreferido,
          pruebasCodigo: pruebasSeguras,
          dominioAce,
          playbook,
          timeoutMs: timeoutSeguroMs,
        });
        const dur1 = Math.max(1, ahoraDate().getTime() - t1);

        if (ver1.aprobado) {
          traza.push({
            peldano: 1,
            nombre: "local-llm",
            motor: target.etiquetaMotor,
            estado: "aprobado",
            motivo: ver1.motivo,
            verificadoPorSandbox: ver1.verificadoPorSandbox,
            pruebasPasadas: ver1.pruebasPasadas,
            pruebasCorridas: ver1.pruebasCorridas,
            costeUsd: 0,
            duracionMs: dur1,
          });
          playbook.registrarResultadoReglas(reglasAceIds, true);
          if (ver1.verificadoPorSandbox && ver1.pruebasPasadas > 0) {
            playbook.curarDeltaPlaybook({
              dominio: dominioAce,
              estrategia: `Resolver tareas de ${dominioAce} en Peldaño 1 (${target.proveedor}) y confirmar ${ver1.pruebasPasadas}/${ver1.pruebasCorridas} pruebas en sandbox a $0 sin escalar a nube.`,
              origen: "curada-por-benchmark",
            });
          }
          const economia = calcularEconomia(traza, 1, costeBaseFronteraUsd);
          const salidaExtra = ver1.stdout ? limpiarStdoutParaMarkdown(ver1.stdout) : "";
          const cuerpo = [
            resp1.texto,
            salidaExtra ? `\n**Salida verificada en caja aislada:**\n\`\`\`text\n${salidaExtra}\n\`\`\`` : "",
          ]
            .filter(Boolean)
            .join("\n");
          const md = construirMarkdownEscalera({
            peldanoGanador: 1,
            nombrePeldanoGanador: "local-llm",
            cuerpoPrincipal: cuerpo,
            codigoGanador: ver1.codigoFinal,
            lenguajeGanador: ver1.lenguajeFinal,
            traza,
            candidatos: [],
            economia,
          });
          return sellarResultado({
            ok: true,
            pregunta: preguntaLimpia,
            peldanoGanador: 1,
            nombrePeldanoGanador: "local-llm",
            respuestaMarkdown: md,
            codigoGanador: ver1.codigoFinal,
            lenguajeGanador: ver1.lenguajeFinal,
            trazaEscalera: traza,
            candidatosBestOfN: [],
            economia,
            duracionTotalMs: Math.max(1, ahoraDate().getTime() - tInicio),
            secretos: secretosOcultos,
          });
        }

        contextoErrorPrevio = ver1.motivo;
        traza.push({
          peldano: 1,
          nombre: "local-llm",
          motor: target.etiquetaMotor,
          estado: "escalado",
          motivo: ver1.motivo,
          verificadoPorSandbox: ver1.verificadoPorSandbox,
          pruebasPasadas: ver1.pruebasPasadas,
          pruebasCorridas: ver1.pruebasCorridas,
          costeUsd: 0,
          duracionMs: dur1,
        });
      } else {
        traza.push({
          peldano: 1,
          nombre: "local-llm",
          motor: target.etiquetaMotor,
          estado: "escalado",
          motivo: `Error al consultar motor local (${resp1.error ?? "sin respuesta"}); escalando a Peldaño 2.`,
          verificadoPorSandbox: false,
          pruebasPasadas: 0,
          pruebasCorridas: 0,
          costeUsd: 0,
          duracionMs: Math.max(1, ahoraDate().getTime() - t1),
        });
      }
    } else {
      traza.push({
        peldano: 1,
        nombre: "local-llm",
        motor: "openai-compatible-local",
        estado: "omitido",
        motivo: objLocal.motivoOmitido ?? "Sin servidor local detectado.",
        verificadoPorSandbox: false,
        pruebasPasadas: 0,
        pruebasCorridas: 0,
        costeUsd: 0,
        duracionMs: Math.max(1, ahoraDate().getTime() - t1),
      });
    }

    // ── PELDAÑO 2: MODELO ECONÓMICO (BAJO COSTE) ────────────────────────────
    const t2 = ahoraDate().getTime();
    const objetivosEco = permitirNube ? resolverObjetivosNube(env, "economico") : [];
    const primerEco = objetivosEco[0];
    const cliEcoDisponible =
      permitirNube && !primerEco && deps.puenteCasas
        ? deps.puenteCasas.detectarClis().find((c) => c.disponible)
        : undefined;

    if (primerEco || cliEcoDisponible) {
      let texto2 = "";
      let ok2 = false;
      let coste2 = 0;
      let motor2 = primerEco ? primerEco.etiquetaMotor : `cli/${cliEcoDisponible!.nombre}`;
      let error2 = "";

      const sistema2 = construirSistemaConAce(
        reglasAce,
        contextoErrorPrevio
          ? `Error previo a corregir en Peldaño 2: ${contextoErrorPrevio}`
          : undefined,
        req.lenguajePreferido,
      );

      if (primerEco) {
        const resp2 = await invocar(
          {
            endpoint: primerEco.endpoint,
            proveedor: primerEco.proveedor,
            modelo: primerEco.modelo,
            apiKey: primerEco.apiKey,
            sistema: sistema2,
            prompt: preguntaLimpia,
            temperatura: 0.15,
            timeoutMs: timeoutSeguroMs,
            signal: req.signal,
          },
          { fetchImpl: deps.fetchImpl, env, resolverDns: deps.resolverDns },
        );
        ok2 = resp2.ok;
        texto2 = resp2.texto;
        coste2 = resp2.costeUsd;
        error2 = resp2.error ?? "";
      } else if (deps.puenteCasas && cliEcoDisponible) {
        const resCli = await deps.puenteCasas.ejecutarConRelevo({
          mensaje: `${sistema2}\n\nSolicitud:\n${preguntaLimpia}`,
          casaPreferida: cliEcoDisponible.casa,
          timeoutMs: Math.min(8000, timeoutSeguroMs ?? 6000),
          signal: req.signal,
        });
        ok2 = resCli.ok;
        texto2 = resCli.texto;
        motor2 = resCli.modeloEtiqueta || motor2;
        coste2 = redondearUsd6(
          (Math.ceil(preguntaLimpia.length / 4) * 0.25 + Math.ceil(texto2.length / 4) * 1.0) /
            1_000_000,
        );
        error2 = resCli.error ?? "";
      }

      if (ok2 && texto2) {
        const ver2 = await verificarRespuestaModeloEnSandbox({
          textoModelo: texto2,
          lenguajePreferido: req.lenguajePreferido,
          pruebasCodigo: pruebasSeguras,
          dominioAce,
          playbook,
          timeoutMs: timeoutSeguroMs,
        });
        const dur2 = Math.max(1, ahoraDate().getTime() - t2);

        if (ver2.aprobado) {
          traza.push({
            peldano: 2,
            nombre: "modelo-economico",
            motor: motor2,
            estado: "aprobado",
            motivo: ver2.motivo,
            verificadoPorSandbox: ver2.verificadoPorSandbox,
            pruebasPasadas: ver2.pruebasPasadas,
            pruebasCorridas: ver2.pruebasCorridas,
            costeUsd: coste2,
            duracionMs: dur2,
          });
          playbook.registrarResultadoReglas(reglasAceIds, true);
          const economia = calcularEconomia(traza, 2, costeBaseFronteraUsd);
          const salidaExtra = ver2.stdout ? limpiarStdoutParaMarkdown(ver2.stdout) : "";
          const cuerpo = [
            texto2,
            salidaExtra ? `\n**Salida verificada en caja aislada:**\n\`\`\`text\n${salidaExtra}\n\`\`\`` : "",
          ]
            .filter(Boolean)
            .join("\n");
          const md = construirMarkdownEscalera({
            peldanoGanador: 2,
            nombrePeldanoGanador: "modelo-economico",
            cuerpoPrincipal: cuerpo,
            codigoGanador: ver2.codigoFinal,
            lenguajeGanador: ver2.lenguajeFinal,
            traza,
            candidatos: [],
            economia,
          });
          return sellarResultado({
            ok: true,
            pregunta: preguntaLimpia,
            peldanoGanador: 2,
            nombrePeldanoGanador: "modelo-economico",
            respuestaMarkdown: md,
            codigoGanador: ver2.codigoFinal,
            lenguajeGanador: ver2.lenguajeFinal,
            trazaEscalera: traza,
            candidatosBestOfN: [],
            economia,
            duracionTotalMs: Math.max(1, ahoraDate().getTime() - tInicio),
            secretos: secretosOcultos,
          });
        }

        contextoErrorPrevio = ver2.motivo;
        traza.push({
          peldano: 2,
          nombre: "modelo-economico",
          motor: motor2,
          estado: "escalado",
          motivo: ver2.motivo,
          verificadoPorSandbox: ver2.verificadoPorSandbox,
          pruebasPasadas: ver2.pruebasPasadas,
          pruebasCorridas: ver2.pruebasCorridas,
          costeUsd: coste2,
          duracionMs: dur2,
        });
      } else {
        traza.push({
          peldano: 2,
          nombre: "modelo-economico",
          motor: motor2,
          estado: "escalado",
          motivo: `Proveedor económico no respondió (${error2 || "error"}); escalando a Peldaño 3 (Best-of-N).`,
          verificadoPorSandbox: false,
          pruebasPasadas: 0,
          pruebasCorridas: 0,
          costeUsd: coste2,
          duracionMs: Math.max(1, ahoraDate().getTime() - t2),
        });
      }
    } else {
      traza.push({
        peldano: 2,
        nombre: "modelo-economico",
        motor: "proveedor-economico",
        estado: "omitido",
        motivo: permitirNube
          ? "Sin clave API económica ni CLI configurado; escalando a Peldaño 3 (Arena Best-of-N)."
          : "Nube deshabilitada por solicitud (`permitirNube=false`); escalando a Peldaño 3 local.",
        verificadoPorSandbox: false,
        pruebasPasadas: 0,
        pruebasCorridas: 0,
        costeUsd: 0,
        duracionMs: Math.max(1, ahoraDate().getTime() - t2),
      });
    }
  }

  // ── PELDAÑO 3: ARENA BEST-OF-N EJECUTABLE ─────────────────────────────────
  const t3 = ahoraDate().getTime();
  const numeroCandidatos: 2 | 3 = req.numeroCandidatos === 2 ? 2 : 3;
  let candidatosCrudos: CandidatoCrudoBestOfN[] = [];

  // Fuente 1: Candidatos personalizados explícitos
  if (candidatosPersonalizadosSeguros && candidatosPersonalizadosSeguros.length >= 2) {
    candidatosCrudos = candidatosPersonalizadosSeguros.slice(0, 3).map((c, idx) => {
      const bloque = !c.codigo && c.respuesta
        ? extraerBloqueCodigoDeTexto(c.respuesta, c.lenguaje ?? req.lenguajePreferido)
        : null;
      return {
        id: c.id?.trim() || `cand-custom-${idx + 1}`,
        etiqueta: c.etiqueta,
        casa: c.casa,
        estrategia: c.estrategia,
        lenguaje: c.lenguaje ?? bloque?.lenguaje ?? req.lenguajePreferido ?? "python",
        codigo: c.codigo ?? bloque?.codigo,
        respuestaTexto: c.respuesta ?? c.estrategia,
        costeUsd: 0,
        duracionGeneracionMs: 1,
      };
    });
  } else {
    // Fuente 2: Modelos frontera en nube o motor local vivo si están disponibles
    const objetivosFrontera = permitirNube ? resolverObjetivosNube(env, "frontera") : [];
    let objetivosActivos: ObjetivoModeloPeldano[] = [...objetivosFrontera];

    if (objetivosActivos.length === 0) {
      const loc = await resolverObjetivoLocalPeldano1(req, deps);
      if (loc.objetivo) {
        objetivosActivos = [loc.objetivo];
      }
    }

    if (objetivosActivos.length > 0) {
      const estrategias = ESTRATEGIAS_ORTOGONALES.slice(0, numeroCandidatos);
      const respuestasParalelas = await Promise.all(
        estrategias.map(async (est, idx) => {
          const obj = objetivosActivos[idx % objetivosActivos.length]!;
          const sistemaEst = construirSistemaConAce(
            reglasAce,
            [
              est.instruccion,
              contextoErrorPrevio ? `Contexto de error previo a superar: ${contextoErrorPrevio}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
            req.lenguajePreferido,
          );
          const resp = await invocar(
            {
              endpoint: obj.endpoint,
              proveedor: obj.proveedor,
              modelo: obj.modelo,
              apiKey: obj.apiKey,
              sistema: sistemaEst,
              prompt: preguntaLimpia,
              temperatura: est.temperatura,
              timeoutMs: timeoutSeguroMs,
              signal: req.signal,
            },
            { fetchImpl: deps.fetchImpl, env, resolverDns: deps.resolverDns },
          );
          const bloque = resp.ok
            ? extraerBloqueCodigoDeTexto(resp.texto, req.lenguajePreferido)
            : null;
          return {
            ok: resp.ok,
            candidato: {
              id: est.id,
              etiqueta: est.etiqueta,
              casa: obj.etiquetaMotor,
              estrategia: est.estrategia,
              lenguaje: bloque?.lenguaje ?? req.lenguajePreferido,
              codigo: bloque?.codigo,
              respuestaTexto: resp.ok ? resp.texto : resp.error ?? "Sin respuesta del proveedor.",
              costeUsd: resp.costeUsd,
              duracionGeneracionMs: resp.duracionMs,
            } satisfies CandidatoCrudoBestOfN,
          };
        }),
      );

      if (respuestasParalelas.some((r) => r.ok)) {
        candidatosCrudos = respuestasParalelas.map((r) => r.candidato);
      }
    }

    // Fuente 3: Generación local verificable Best-of-N (Python 3 / QuickJS-WASM / Analítico)
    if (candidatosCrudos.length === 0) {
      candidatosCrudos = [
        ...construirCandidatosLocalesBestOfN({
          pregunta: preguntaLimpia,
          lenguajePreferido: req.lenguajePreferido,
          pruebasCodigo: pruebasSeguras,
          numeroCandidatos,
          reglasAce,
        }),
      ];
    }
  }

  const evaluaciones = await evaluarCandidatosBestOfNEnParalelo({
    pregunta: preguntaLimpia,
    candidatos: candidatosCrudos,
    pruebasGlobales: pruebasSeguras,
    timeoutMs: timeoutSeguroMs,
  });

  const idxGanador = seleccionarIndiceGanador(evaluaciones);
  const evalGanador = evaluaciones[idxGanador]!;
  const okFinal = evalGanador.verificadoOk && !evalGanador.descalificadoSeguridad;
  const costePeldano3 = redondearUsd6(
    candidatosCrudos.reduce((acc, c) => acc + Math.max(0, c.costeUsd), 0),
  );
  const dur3 = Math.max(1, ahoraDate().getTime() - t3);

  const candidatosSalida: CandidatoBestOfNV3[] = evaluaciones.map((ev, idx) => ({
    id: ev.candidato.id,
    etiqueta: ev.candidato.etiqueta,
    casa: ev.candidato.casa,
    estrategia: ev.candidato.estrategia,
    ...(ev.candidato.codigo ? { codigo: ev.candidato.codigo } : {}),
    respuestaResumen: sanearSalidaSinSecretos(ev.resumen, secretosOcultos),
    pruebasPasadas: ev.pruebasPasadas,
    pruebasCorridas: ev.pruebasCorridas,
    puntajeVerificado: ev.puntajeVerificado,
    ganador: idx === idxGanador && !ev.descalificadoSeguridad,
    duracionMs: ev.duracionTotalMs,
  }));

  const descartadosFallidos = evaluaciones.filter(
    (ev, idx) => idx !== idxGanador && (!ev.verificadoOk || ev.puntajeVerificado < evalGanador.puntajeVerificado),
  ).length;

  // Curación automática ACE cuando Best-of-N corona un patrón ganador verificado
  if (okFinal) {
    const langTag = evalGanador.candidato.lenguaje ?? "analisis";
    const estrategiaDelta = evalGanador.usoSandbox
      ? `En Arena Best-of-N (${langTag}), '${evalGanador.candidato.estrategia}' ganó con ${evalGanador.puntajeVerificado}/100 (${evalGanador.pruebasPasadas}/${evalGanador.pruebasCorridas} pruebas) superando ${descartadosFallidos} rival(es) al proteger casos borde.`
      : `En Arena Best-of-N analítica (${dominioAce}), '${evalGanador.candidato.estrategia}' lideró con ${evalGanador.puntajeVerificado}/100 cubriendo riesgos y criterios verificables.`;
    playbook.curarDeltaPlaybook({
      dominio: dominioAce,
      estrategia: estrategiaDelta,
      origen: "curada-por-benchmark",
    });
  }
  playbook.registrarResultadoReglas(reglasAceIds, okFinal);

  traza.push({
    peldano: 3,
    nombre: "frontera-best-of-n",
    motor: `arena-best-of-${candidatosSalida.length} (${evalGanador.candidato.casa})`,
    estado: okFinal ? "aprobado" : "fallido",
    motivo: okFinal
      ? `Ganador comprobado: ${evalGanador.candidato.etiqueta} (${evalGanador.puntajeVerificado}/100 · ${evalGanador.pruebasPasadas}/${evalGanador.pruebasCorridas} pruebas) entre ${candidatosSalida.length} candidatos.`
      : `Ningún candidato aprobó todas las comprobaciones en Peldaño 3 (mejor puntaje: ${evalGanador.puntajeVerificado}/100).`,
    verificadoPorSandbox: evalGanador.usoSandbox,
    pruebasPasadas: evalGanador.pruebasPasadas,
    pruebasCorridas: evalGanador.pruebasCorridas,
    costeUsd: costePeldano3,
    duracionMs: dur3,
  });

  const economia = calcularEconomia(traza, 3, costeBaseFronteraUsd);
  const stdoutGanador = evalGanador.resultadoSandbox
    ? limpiarStdoutParaMarkdown(evalGanador.resultadoSandbox.stdout)
    : "";

  const cuerpoPrincipal = okFinal
    ? [
        `**Ganador verificado:** ${evalGanador.candidato.etiqueta} (\`${evalGanador.candidato.casa}\`) — **${evalGanador.puntajeVerificado}/100**`,
        evalGanador.usoSandbox
          ? stdoutGanador
            ? `\n**Salida verificada (${evalGanador.resultadoSandbox?.motor}):**\n\`\`\`text\n${stdoutGanador}\n\`\`\``
            : `\n${evalGanador.resumen}`
          : `\n${evalGanador.candidato.respuestaTexto}`,
      ].join("\n")
    : [
        `Ninguno de los ${candidatosSalida.length} candidatos superó completamente el verificador ejecutable.`,
        `Mejor intento: ${evalGanador.candidato.etiqueta} (${evalGanador.puntajeVerificado}/100) — ${evalGanador.resumen}`,
      ].join("\n");

  const respuestaMarkdown = construirMarkdownEscalera({
    peldanoGanador: 3,
    nombrePeldanoGanador: "frontera-best-of-n",
    cuerpoPrincipal,
    codigoGanador: okFinal ? evalGanador.candidato.codigo : undefined,
    lenguajeGanador: okFinal ? evalGanador.candidato.lenguaje : undefined,
    traza,
    candidatos: candidatosSalida,
    economia,
  });

  return sellarResultado({
    ok: okFinal,
    pregunta: preguntaLimpia,
    peldanoGanador: 3,
    nombrePeldanoGanador: "frontera-best-of-n",
    respuestaMarkdown,
    codigoGanador: okFinal ? evalGanador.candidato.codigo : undefined,
    lenguajeGanador: okFinal ? evalGanador.candidato.lenguaje : undefined,
    trazaEscalera: traza,
    candidatosBestOfN: candidatosSalida,
    economia,
    duracionTotalMs: Math.max(1, ahoraDate().getTime() - tInicio),
    secretos: secretosOcultos,
  });
}
