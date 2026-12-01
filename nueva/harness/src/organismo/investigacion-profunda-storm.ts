// Ronda 27 (v3.27.0) — Investigación Profunda Multi-Perspectiva (Stanford STORM / Co-STORM)
// + Detector Explícito de Contradicciones + Compilación Automática de Artefacto Interactivo Vivo.
// Garantías:
//  - Reutiliza `buscarEvidenciaWebSegura` (anti-SSRF fail-closed, 0 API keys, sanitización anti-inyección y secretos).
//  - Descompone cualquier tema/pregunta en 4 perspectivas ortogonales expertas:
//      1) Arquitectura e Ingeniería (`tecnica`)
//      2) Economía y Retorno Real (`economica`)
//      3) Seguridad, Riesgos y Límites (`riesgos`)
//      4) Experiencia Humana y Adopción (`usuario`)
//  - Extrae afirmaciones numéricas (porcentajes, años, montos, latencias, cantidades) y polaridades incompatibles
//    (gratuito vs de pago, local vs nube, open source vs propietario, viable vs inviable, ligero vs pesado) para
//    emitir `ContradiccionDetectadaV3[]` verificables con severidad y criterio de resolución.
//  - Degradación 100 % honesta `sin-red`: 0 URLs inventadas, 0 cifras fabricadas, 0 fallos en frío.
//  - Compila automáticamente un `ArtefactoInteractivoCompiladoV3` (`matriz-investigacion`) CSP-locked listo para Lienzo Vivo.

import { createHash, randomBytes } from "node:crypto";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import {
  buscarEvidenciaWebSegura,
  sanearTextoEvidenciaWeb,
  type FuenteEvidenciaWebV3,
  type ResolverDnsEvidenciaWeb,
} from "./buscador-evidencia-real.js";
import {
  compilarArtefactoInteractivoSeguro,
  type ArtefactoInteractivoCompiladoV3,
} from "./compilador-artefacto-vivo.js";

export const VERSION_INVESTIGACION_STORM_V3 = "3.27.0" as const;

export type CitaEvidenciaWebV3 = FuenteEvidenciaWebV3;

export type EnfoquePerspectivaStormV3 =
  | "tecnica"
  | "economica"
  | "riesgos"
  | "usuario";

export interface PerspectivaStormV3 {
  readonly id: string;
  readonly rol: string;
  readonly enfoque: "tecnica" | "economica" | "riesgos" | "usuario";
  readonly preguntasClave: readonly string[];
  readonly hallazgos: readonly string[];
  readonly citasIndices: readonly number[];
}

export interface ContradiccionDetectadaV3 {
  readonly id: string;
  readonly tema: string;
  readonly posturaA: string;
  readonly fuenteA: string;
  readonly posturaB: string;
  readonly fuenteB: string;
  readonly severidad: "alta" | "media";
  readonly criterioResolucion: string;
}

export interface FuenteTextoComparadoV3 {
  readonly id?: string;
  readonly titulo: string;
  readonly extracto: string;
  readonly url?: string;
  readonly dominio?: string;
}

export interface SolicitudInvestigacionStormV3 {
  readonly tema?: string;
  readonly pregunta?: string;
  readonly buscarWeb?: boolean;
  readonly idioma?: "es" | "en" | "ambos";
  readonly maxFuentes?: number;
  readonly urlsFuentes?: readonly string[];
  readonly dominiosPermitidos?: readonly string[];
  readonly textosComparados?: readonly (string | FuenteTextoComparadoV3)[];
  readonly timeoutWebMs?: number;
}

export interface DependenciasInvestigacionStormV3 {
  readonly fetchImpl?: typeof fetch;
  readonly fetchWeb?: typeof fetch;
  readonly resolverDns?: ResolverDnsEvidenciaWeb;
  readonly usarDnsSistema?: boolean;
  readonly tokenOculto?: string;
  readonly ahora?: () => Date;
}

export interface ResultadoInvestigacionStormV3 {
  readonly ok: boolean;
  readonly version: "3.27.0";
  readonly investigacionId: string;
  readonly tema: string;
  readonly estadoWeb: "web-vivo" | "sin-red" | "no-solicitada";
  readonly perspectivas: readonly PerspectivaStormV3[];
  readonly contradiccionesDetectadas: readonly ContradiccionDetectadaV3[];
  readonly citasWeb: readonly CitaEvidenciaWebV3[];
  readonly respuestaMarkdown: string;
  readonly artefactoInteractivo: ArtefactoInteractivoCompiladoV3;
  readonly duracionTotalMs: number;
  readonly reciboSha256: string;
}

interface FuenteAnalizableInterna {
  readonly id: string;
  readonly etiquetaFuente: string;
  readonly titulo: string;
  readonly extracto: string;
  readonly citaIndice: number | null;
}

type CategoriaNumerica =
  | "porcentaje"
  | "latencia"
  | "monto"
  | "anio"
  | "cantidad";

interface AfirmacionNumerica {
  readonly fuenteId: string;
  readonly fuenteEtiqueta: string;
  readonly categoria: CategoriaNumerica;
  readonly concepto: string;
  readonly etiquetaConcepto: string;
  readonly unidadCanon: string;
  readonly valorCanon: number;
  readonly valorTexto: string;
  readonly clausula: string;
  readonly tokensContexto: readonly string[];
}

interface DefinicionPerspectivaBase {
  readonly id: string;
  readonly rol: string;
  readonly enfoque: EnfoquePerspectivaStormV3;
  readonly palabrasClave: readonly string[];
}

const PERSPECTIVAS_BASE: readonly DefinicionPerspectivaBase[] = [
  {
    id: "perspectiva-tecnica",
    rol: "Arquitectura e Ingeniería",
    enfoque: "tecnica",
    palabrasClave: [
      "arquitectura", "ingenieria", "codigo", "motor", "latencia", "rendimiento", "velocidad",
      "memoria", "cpu", "gpu", "api", "protocolo", "wasm", "sandbox", "local", "nube", "cloud",
      "escala", "escalabilidad", "algoritmo", "modelo", "latencias", "ms", "milisegundos",
      "segundos", "mb", "gb", "open source", "codigo abierto", "propietario", "interoperabilidad",
      "binario", "runtime", "infraestructura", "despliegue", "version", "estandar",
    ],
  },
  {
    id: "perspectiva-economica",
    rol: "Economía y Retorno Real",
    enfoque: "economica",
    palabrasClave: [
      "margen", "costo", "coste", "precio", "retorno", "roi", "ingreso", "ingresos", "utilidad",
      "ganancia", "rentabilidad", "ahorro", "presupuesto", "inversion", "mercado", "crecimiento",
      "usd", "dolar", "dolares", "euro", "euros", "tarifa", "suscripcion", "gratuito", "gratis",
      "de pago", "comercial", "licencia", "valoracion", "facturacion", "eficiencia", "tco",
    ],
  },
  {
    id: "perspectiva-riesgos",
    rol: "Seguridad, Riesgos y Límites",
    enfoque: "riesgos",
    palabrasClave: [
      "riesgo", "riesgos", "seguridad", "limite", "limites", "vulnerabilidad", "ataque", "fallo",
      "falla", "error", "privacidad", "cumplimiento", "normativa", "dependencia", "bloqueo",
      "contradiccion", "discrepancia", "sesgo", "alucinacion", "ssrf", "xss", "inyeccion",
      "aislamiento", "auditoria", "cuello de botella", "inviable", "inseguro", "cierre",
    ],
  },
  {
    id: "perspectiva-usuario",
    rol: "Experiencia Humana y Adopción",
    enfoque: "usuario",
    palabrasClave: [
      "usuario", "usuarios", "experiencia", "adopcion", "equipo", "equipos", "productividad",
      "interfaz", "aprendizaje", "curva", "soporte", "comunidad", "accesibilidad", "flujo",
      "simplicidad", "friccion", "satisfaccion", "cliente", "clientes", "humano", "practico",
      "usabilidad", "documentacion", "onboarding", "organizacion",
    ],
  },
];

const STOP_WORDS_CONCEPTO = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "al", "en", "con", "por",
  "para", "que", "como", "segun", "entre", "sobre", "desde", "hasta", "mas", "menos", "muy",
  "este", "esta", "estos", "estas", "ese", "esa", "pero", "sino", "cuando", "donde", "cual",
  "son", "fue", "era", "tiene", "tienen", "puede", "pueden", "solo", "reporta", "indica",
  "estima", "estima", "aproximadamente", "alrededor", "cerca", "the", "and", "for", "with",
  "from", "about", "that", "this", "are", "was", "were", "has", "have", "per", "percent",
]);

const RE_CONTROLES_Y_BIDI =
  /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RE_ANSI =
  /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const RE_RUTA_USUARIO_LOCAL = /(?:\/home|\/Users)\/[^/\s"'<>]+/g;

function normalizarBusqueda(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function sanearEntradaLibre(
  texto: unknown,
  maxChars: number,
  tokenOculto?: string,
): string {
  let limpio = String(texto ?? "")
    .replace(RE_ANSI, "")
    .replace(RE_CONTROLES_Y_BIDI, " ")
    .replace(/\s+/g, " ")
    .trim();
  limpio = redactarSecretosPuenteCasas(limpio);
  limpio = limpio.replace(RE_RUTA_USUARIO_LOCAL, "~");
  if (tokenOculto && tokenOculto.length >= 8 && limpio.includes(tokenOculto)) {
    limpio = limpio.split(tokenOculto).join("[SECRETO_REDACTADO]");
  }
  return limpio.slice(0, maxChars);
}

function escaparCeldaMarkdown(texto: string): string {
  return texto.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function extraerTokensSignificativos(texto: string): readonly string[] {
  const norm = normalizarBusqueda(texto).replace(/[^a-z0-9\s-]/g, " ");
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const tok of norm.split(/\s+/)) {
    if (tok.length >= 3 && !STOP_WORDS_CONCEPTO.has(tok) && !/^\d+$/.test(tok)) {
      if (!vistos.has(tok)) {
        vistos.add(tok);
        out.push(tok);
      }
    }
  }
  return out;
}

function parsearNumeroFlexible(crudo: string): number | null {
  const limpio = crudo.trim().replace(/\s+/g, "");
  if (!limpio) return null;

  const comas = (limpio.match(/,/g) ?? []).length;
  const puntos = (limpio.match(/\./g) ?? []).length;

  let normalizado = limpio;
  if (comas > 0 && puntos > 0) {
    // El separador más a la derecha actúa como decimal
    if (limpio.lastIndexOf(",") > limpio.lastIndexOf(".")) {
      normalizado = limpio.replace(/\./g, "").replace(",", ".");
    } else {
      normalizado = limpio.replace(/,/g, "");
    }
  } else if (comas > 1) {
    normalizado = limpio.replace(/,/g, "");
  } else if (puntos > 1) {
    normalizado = limpio.replace(/\./g, "");
  } else if (comas === 1) {
    const partes = limpio.split(",");
    const entera = partes[0] ?? "";
    const frac = partes[1] ?? "";
    if (frac.length === 3 && entera.length >= 1 && entera !== "0") {
      normalizado = `${entera}${frac}`;
    } else {
      normalizado = `${entera}.${frac}`;
    }
  }

  const n = Number(normalizado);
  return Number.isFinite(n) ? n : null;
}

interface ReglaConcepto {
  readonly clave: string;
  readonly etiqueta: string;
  readonly rx: RegExp;
}

const CONCEPTOS_PORCENTAJE: readonly ReglaConcepto[] = [
  { clave: "margen", etiqueta: "Margen (%)", rx: /\b(?:m[aá]rgenes|margen(?:\s+(?:neto|bruto|operativo|comercial|ebitda))?|margin|rentabilidad)\b/ },
  { clave: "crecimiento", etiqueta: "Tasa de crecimiento (%)", rx: /\b(?:crecimiento|growth|cagr|incremento|aumento|alza|expansion)\b/ },
  { clave: "ahorro", etiqueta: "Porcentaje de ahorro (%)", rx: /\b(?:ahorros?|reduccion(?:es)?|recortes?|descuentos?|saving)\b/ },
  { clave: "adopcion", etiqueta: "Cuota / adopción (%)", rx: /\b(?:adopcion|penetracion|cuota|participacion|share|uso)\b/ },
  { clave: "precision", etiqueta: "Precisión / tasa de éxito (%)", rx: /\b(?:precision|exactitud|acierto|accuracy|exito|efectividad|cobertura)\b/ },
  { clave: "error", etiqueta: "Tasa de error / abandono (%)", rx: /\b(?:errores?|fallos?|fallas?|churn|desercion|abandono)\b/ },
  { clave: "impuesto", etiqueta: "Tasa impositiva (%)", rx: /\b(?:impuestos?|iva|fiscal|tributos?|tax)\b/ },
  { clave: "disponibilidad", etiqueta: "Disponibilidad / SLA (%)", rx: /\b(?:disponibilidad|uptime|sla)\b/ },
  { clave: "tasa", etiqueta: "Tasa / rendimiento (%)", rx: /\b(?:tasas?|interes(?:es)?|inflacion|ipc|retorno|roi|rendimiento)\b/ },
];

const CONCEPTOS_LATENCIA: readonly ReglaConcepto[] = [
  { clave: "arranque", etiqueta: "Tiempo de arranque (ms)", rx: /\b(?:arranque|inicio|startup|boot|cold\s*start)\b/ },
  { clave: "timeout", etiqueta: "Límite de tiempo / timeout (ms)", rx: /\b(?:timeout|tope|limite\s+de\s+tiempo)\b/ },
  { clave: "latencia", etiqueta: "Latencia / tiempo de respuesta (ms)", rx: /\b(?:latencias?|respuesta|tiempos?|ejecucion|demora|p95|p99|duracion|latency)\b/ },
];

const CONCEPTOS_MONTO: readonly ReglaConcepto[] = [
  { clave: "ingreso", etiqueta: "Ingresos / facturación", rx: /\b(?:ingresos?|facturacion|ventas?|revenue)\b/ },
  { clave: "utilidad", etiqueta: "Utilidad / ganancia", rx: /\b(?:utilidad(?:es)?|ganancias?|beneficios?|ebitda|profit)\b/ },
  { clave: "inversion", etiqueta: "Inversión / presupuesto", rx: /\b(?:inversion(?:es)?|presupuestos?|financiamiento|capital|ronda|budget)\b/ },
  { clave: "costo-precio", etiqueta: "Costo / precio", rx: /\b(?:costos?|costes?|cuesta|cuestan|costar|gastos?|egresos?|tco|precios?|tarifas?|suscripcion(?:es)?|cuotas?|planes?|mensual(?:es)?|anual(?:es)?|price|cost|burn)\b/ },
];

const CONCEPTOS_ANIO: readonly ReglaConcepto[] = [
  { clave: "creacion", etiqueta: "Año de creación / lanzamiento", rx: /\b(?:cread[oa]|lanzad[oa]|fundad[oa]|publicad[oa]|introducid[oa]|estrenad[oa]|nacio|surgio|created|launched|founded|released)\b/ },
  { clave: "actualizacion", etiqueta: "Año de actualización / hito", rx: /\b(?:actualizad[oa]|version|adopto|migro|vigente|estandarizad[oa]|updated)\b/ },
  { clave: "proyeccion", etiqueta: "Horizonte / meta anual", rx: /\b(?:meta|horizonte|proyeccion|objetivo|para\s+el|hacia|forecast)\b/ },
];

const CONCEPTOS_CANTIDAD: readonly ReglaConcepto[] = [
  { clave: "memoria", etiqueta: "Consumo / límite de memoria", rx: /\b(?:memoria|ram|huella|peso|tamano|limite|tope|mb|gb|kb|tb)\b/ },
  { clave: "usuarios", etiqueta: "Base de usuarios / clientes", rx: /\b(?:usuario|usuarios|cliente|clientes|empresa|empresas|equipo|equipos)\b/ },
  { clave: "rendimiento_ops", etiqueta: "Capacidad / throughput", rx: /\b(?:req\/s|rps|ops\/s|peticiones|solicitudes|nodos|agentes|modelos|tokens|fichas)\b/ },
];

function inferirConcepto(
  ventanaNorm: string,
  reglas: readonly ReglaConcepto[],
  claveDefecto: string,
  etiquetaDefecto: string,
): { readonly clave: string; readonly etiqueta: string } {
  for (const regla of reglas) {
    if (regla.rx.test(ventanaNorm)) {
      return { clave: regla.clave, etiqueta: regla.etiqueta };
    }
  }
  const tokens = extraerTokensSignificativos(ventanaNorm);
  const primero = tokens[0];
  if (primero && primero.length >= 4) {
    return {
      clave: `${claveDefecto}:${primero}`,
      etiqueta: `${etiquetaDefecto} (${primero})`,
    };
  }
  return { clave: claveDefecto, etiqueta: etiquetaDefecto };
}

function obtenerVentanaClausula(texto: string, indice: number, longitud: number): {
  readonly ventanaNorm: string;
  readonly clausula: string;
} {
  const inicioVentana = Math.max(0, indice - 68);
  const finVentana = Math.min(texto.length, indice + longitud + 48);
  const ventanaNorm = normalizarBusqueda(texto.slice(inicioVentana, finVentana));

  // Extraer cláusula legible delimitada por signos fuertes
  let iniCl = indice;
  while (iniCl > 0 && !/[.!?\n;]/.test(texto[iniCl - 1] ?? "")) {
    iniCl--;
  }
  let finCl = indice + longitud;
  while (finCl < texto.length && !/[.!?\n;]/.test(texto[finCl] ?? "")) {
    finCl++;
  }
  const clausula = texto.slice(iniCl, finCl).trim().slice(0, 220);
  return { ventanaNorm, clausula };
}

function extraerAfirmacionesNumericas(
  fuente: FuenteAnalizableInterna,
): readonly AfirmacionNumerica[] {
  const texto = fuente.extracto;
  const out: AfirmacionNumerica[] = [];

  // 1) Porcentajes: "42 %", "18.5%", "42 por ciento"
  const rePct = /(\d+(?:[.,]\d+)?)\s*(%|por\s+ciento|pct\b)/gi;
  for (const m of texto.matchAll(rePct)) {
    const rawNum = m[1];
    const idx = m.index ?? 0;
    if (!rawNum) continue;
    const val = parsearNumeroFlexible(rawNum);
    if (val === null) continue;
    const { ventanaNorm, clausula } = obtenerVentanaClausula(texto, idx, m[0].length);
    const concepto = inferirConcepto(ventanaNorm, CONCEPTOS_PORCENTAJE, "porcentaje", "Porcentaje");
    out.push({
      fuenteId: fuente.id,
      fuenteEtiqueta: fuente.etiquetaFuente,
      categoria: "porcentaje",
      concepto: concepto.clave,
      etiquetaConcepto: concepto.etiqueta,
      unidadCanon: "%",
      valorCanon: val,
      valorTexto: `${rawNum} %`,
      clausula,
      tokensContexto: extraerTokensSignificativos(clausula),
    });
  }

  // 2) Latencias / tiempos: "12 ms", "0.5 segundos", "450 milisegundos"
  const reLat = /(\d+(?:[.,]\d+)?)\s*(ms|milisegundos?|segundos?|seg\b|s\b|us|µs)/gi;
  for (const m of texto.matchAll(reLat)) {
    const rawNum = m[1];
    const unidad = (m[2] ?? "").toLowerCase();
    const idx = m.index ?? 0;
    if (!rawNum || !unidad) continue;
    const val = parsearNumeroFlexible(rawNum);
    if (val === null) continue;
    const { ventanaNorm, clausula } = obtenerVentanaClausula(texto, idx, m[0].length);
    // Evitar confundir "s" de abreviatura no temporal si no hay pista de tiempo
    if (unidad === "s" && !/\b(?:latencia|tiempo|arranque|respuesta|demora|tarda|ejecucion|timeout|duracion)\b/.test(ventanaNorm)) {
      continue;
    }
    const valorMs =
      unidad.startsWith("seg") || unidad === "s"
        ? val * 1_000
        : unidad === "us" || unidad === "µs"
          ? val / 1_000
          : val;
    const concepto = inferirConcepto(ventanaNorm, CONCEPTOS_LATENCIA, "latencia", "Latencia (ms)");
    out.push({
      fuenteId: fuente.id,
      fuenteEtiqueta: fuente.etiquetaFuente,
      categoria: "latencia",
      concepto: concepto.clave,
      etiquetaConcepto: concepto.etiqueta,
      unidadCanon: "ms",
      valorCanon: valorMs,
      valorTexto: `${rawNum} ${unidad}`,
      clausula,
      tokensContexto: extraerTokensSignificativos(clausula),
    });
  }

  // 3) Montos monetarios: "$120", "$120 USD", "US$ 450", "1.5 millones USD", "250 dólares", "€80"
  const reMontoPrefijo =
    /(?:US\$|\$|USD|EUR|€)\s*(\d+(?:[.,]\d+)*)(?:\s*(k\b|mil\b|m\b|millones?|b\b|billones?))?(?:\s*(?:usd|eur|mxn)\b)?/gi;
  const reMontoSufijo =
    /(\d+(?:[.,]\d+)*)(?:\s*(k\b|mil\b|m\b|millones?|b\b|billones?))?\s*(usd|d[oó]lares|euros|eur|mxn|pesos)\b/gi;

  const multEscala = (escala?: string): number => {
    const e = (escala ?? "").toLowerCase();
    if (e === "k" || e === "mil") return 1_000;
    if (e === "m" || e.startsWith("millon")) return 1_000_000;
    if (e === "b" || e.startsWith("billon")) return 1_000_000_000;
    return 1;
  };

  const posicionesMonto = new Set<number>();
  for (const m of texto.matchAll(reMontoPrefijo)) {
    const rawNum = m[1];
    const escala = m[2];
    const idx = m.index ?? 0;
    if (!rawNum) continue;
    const base = parsearNumeroFlexible(rawNum);
    if (base === null) continue;
    posicionesMonto.add(idx);
    const { ventanaNorm, clausula } = obtenerVentanaClausula(texto, idx, m[0].length);
    const concepto = inferirConcepto(ventanaNorm, CONCEPTOS_MONTO, "monto", "Monto financiero");
    out.push({
      fuenteId: fuente.id,
      fuenteEtiqueta: fuente.etiquetaFuente,
      categoria: "monto",
      concepto: concepto.clave,
      etiquetaConcepto: concepto.etiqueta,
      unidadCanon: "USD",
      valorCanon: base * multEscala(escala),
      valorTexto: m[0].trim(),
      clausula,
      tokensContexto: extraerTokensSignificativos(clausula),
    });
  }

  for (const m of texto.matchAll(reMontoSufijo)) {
    const rawNum = m[1];
    const escala = m[2];
    const idx = m.index ?? 0;
    if (!rawNum) continue;
    // Evitar duplicar si ya coincidió con prefijo cercano
    if ([...posicionesMonto].some((p) => Math.abs(p - idx) <= 6)) continue;
    const base = parsearNumeroFlexible(rawNum);
    if (base === null) continue;
    const { ventanaNorm, clausula } = obtenerVentanaClausula(texto, idx, m[0].length);
    const concepto = inferirConcepto(ventanaNorm, CONCEPTOS_MONTO, "monto", "Monto financiero");
    out.push({
      fuenteId: fuente.id,
      fuenteEtiqueta: fuente.etiquetaFuente,
      categoria: "monto",
      concepto: concepto.clave,
      etiquetaConcepto: concepto.etiqueta,
      unidadCanon: "USD",
      valorCanon: base * multEscala(escala),
      valorTexto: m[0].trim(),
      clausula,
      tokensContexto: extraerTokensSignificativos(clausula),
    });
  }

  // 4) Años anclados a eventos/hitos: "creado en 2017", "lanzado en 2021", "meta 2030"
  const reAnio = /\b(19\d{2}|20\d{2})\b/g;
  for (const m of texto.matchAll(reAnio)) {
    const rawAnio = m[1];
    const idx = m.index ?? 0;
    if (!rawAnio) continue;
    // Ignorar fechas ISO completas tipo 2026-10-15T12:00:00Z
    if (texto[idx + 4] === "-" && /\d{2}/.test(texto.slice(idx + 5, idx + 7))) continue;
    const val = Number(rawAnio);
    const { ventanaNorm, clausula } = obtenerVentanaClausula(texto, idx, m[0].length);
    const reglaAnio = CONCEPTOS_ANIO.find((r) => r.rx.test(ventanaNorm));
    if (!reglaAnio) continue;
    out.push({
      fuenteId: fuente.id,
      fuenteEtiqueta: fuente.etiquetaFuente,
      categoria: "anio",
      concepto: reglaAnio.clave,
      etiquetaConcepto: reglaAnio.etiqueta,
      unidadCanon: "año",
      valorCanon: val,
      valorTexto: rawAnio,
      clausula,
      tokensContexto: extraerTokensSignificativos(clausula),
    });
  }

  // 5) Cantidades técnicas / operativas: "32 MB", "2 GB", "500 usuarios", "1200 req/s"
  const reCant =
    /(\d+(?:[.,]\d+)*)\s*(kb|mb|gb|tb|usuarios?|clientes?|nodos?|agentes?|modelos?|tokens?|fichas?|req\/s|rps|ops\/s)\b/gi;
  for (const m of texto.matchAll(reCant)) {
    const rawNum = m[1];
    const unidad = (m[2] ?? "").toLowerCase();
    const idx = m.index ?? 0;
    if (!rawNum || !unidad) continue;
    const base = parsearNumeroFlexible(rawNum);
    if (base === null) continue;
    const { ventanaNorm, clausula } = obtenerVentanaClausula(texto, idx, m[0].length);

    let valorCanon = base;
    let unidadCanon = unidad.replace(/s$/, "");
    if (unidad === "kb") {
      valorCanon = base / 1024;
      unidadCanon = "MB";
    } else if (unidad === "mb") {
      valorCanon = base;
      unidadCanon = "MB";
    } else if (unidad === "gb") {
      valorCanon = base * 1024;
      unidadCanon = "MB";
    } else if (unidad === "tb") {
      valorCanon = base * 1024 * 1024;
      unidadCanon = "MB";
    } else if (unidad === "rps" || unidad === "req/s") {
      unidadCanon = "req/s";
    }

    const concepto = inferirConcepto(ventanaNorm, CONCEPTOS_CANTIDAD, `cantidad:${unidadCanon}`, `Cantidad (${unidadCanon})`);
    out.push({
      fuenteId: fuente.id,
      fuenteEtiqueta: fuente.etiquetaFuente,
      categoria: "cantidad",
      concepto: `${concepto.clave}:${unidadCanon}`,
      etiquetaConcepto: concepto.etiqueta,
      unidadCanon,
      valorCanon,
      valorTexto: `${rawNum} ${unidad}`,
      clausula,
      tokensContexto: extraerTokensSignificativos(clausula),
    });
  }

  return out;
}

interface EjePolaridad {
  readonly id: string;
  readonly tema: string;
  readonly etiquetaA: string;
  readonly rxA: RegExp;
  readonly rxNegacionA?: RegExp;
  readonly etiquetaB: string;
  readonly rxB: RegExp;
  readonly severidad: "alta" | "media";
  readonly criterioResolucion: string;
}

const EJES_POLARIDAD: readonly EjePolaridad[] = [
  {
    id: "modelo-precio",
    tema: "Modelo de precio (gratuito vs de pago)",
    etiquetaA: "Afirma gratuidad / costo cero",
    rxA: /\b(?:gratuit[oa]|gratis|sin\s+cost[oe]|cost[oe]\s+cero|free\s+of\s+charge|\$0\b)\b/,
    rxNegacionA: /\bno\s+(?:es\s+|resulta\s+)?(?:gratuit[oa]|gratis)\b/,
    etiquetaB: "Afirma modelo de pago / licencia comercial",
    rxB: /\b(?:de\s+pago|pago\s+obligatorio|suscripci[oó]n\s+obligatoria|licencia\s+paga|comercial\s+de\s+pago|paid\s+only|no\s+(?:es\s+)?gratuit[oa])\b/,
    severidad: "alta",
    criterioResolucion:
      "Revisar tabla oficial de precios vigente y distinguir capa gratuita/comunitaria frente a licencias empresariales o de uso intensivo.",
  },
  {
    id: "licencia-codigo",
    tema: "Licencia y apertura (open source vs propietario)",
    etiquetaA: "Declara licencia open source / código abierto",
    rxA: /\b(?:open[\s-]source|codigo\s+abierto|software\s+libre|licencia\s+(?:mit|apache|gpl|bsd))\b/,
    rxNegacionA: /\bno\s+(?:es\s+)?(?:open[\s-]source|codigo\s+abierto)\b/,
    etiquetaB: "Declara software propietario / código cerrado",
    rxB: /\b(?:propietari[oa]|codigo\s+cerrado|closed[\s-]source|privativ[oa]|no\s+(?:es\s+)?(?:open[\s-]source|codigo\s+abierto))\b/,
    severidad: "alta",
    criterioResolucion:
      "Verificar el archivo LICENSE en el repositorio oficial y comprobar si existen módulos open-core con extensiones propietarias.",
  },
  {
    id: "modelo-despliegue",
    tema: "Despliegue y soberanía (local vs nube)",
    etiquetaA: "Sostiene operación local / sin nube",
    rxA: /\b(?:100\s*%\s*local|ejecucion\s+local|solo\s+local|offline|on-premise|local-first|sin\s+nube|en\s+local)\b/,
    etiquetaB: "Sostiene dependencia o operación exclusiva en la nube",
    rxB: /\b(?:solo\s+(?:en\s+la\s+)?nube|100\s*%\s*nube|cloud-only|requiere\s+(?:la\s+)?nube|dependiente\s+de\s+la\s+nube|exclusivamente\s+en\s+la\s+nube|en\s+la\s+nube)\b/,
    severidad: "alta",
    criterioResolucion:
      "Comprobar si existen despliegues híbridos o binarios autoalojados, y medir qué funciones siguen operando desconectadas de internet.",
  },
  {
    id: "postura-seguridad",
    tema: "Postura de seguridad y viabilidad",
    etiquetaA: "Califica la solución como segura / recomendable",
    rxA: /\b(?:totalmente\s+segur[oa]|sin\s+riesgos?|altamente\s+recomendable|seguridad\s+garantizada)\b/,
    etiquetaB: "Advierte vulnerabilidades críticas o inviabilidad",
    rxB: /\b(?:insegur[oa]|vulnerable|no\s+(?:es\s+)?recomendable|inviable|alto\s+riesgo\s+critico)\b/,
    severidad: "alta",
    criterioResolucion:
      "Auditar modelo de amenazas, reportes CVE recientes y controles de aislamiento verificables en entorno de pruebas.",
  },
  {
    id: "perfil-rendimiento",
    tema: "Perfil de rendimiento (ligero/rápido vs pesado/lento)",
    etiquetaA: "Describe perfil ligero / baja latencia",
    rxA: /\b(?:baja\s+latencia|ultra\s+liger[oa]|muy\s+rapid[oa]|consumo\s+minimo)\b/,
    etiquetaB: "Describe perfil pesado / alta latencia",
    rxB: /\b(?:alta\s+latencia|muy\s+pesad[oa]|muy\s+lent[oa]|alto\s+consumo|cuello\s+de\s+botella)\b/,
    severidad: "media",
    criterioResolucion:
      "Ejecutar benchmark reproducible en frío sobre hardware objetivo reportando percentiles p50/p95 y consumo de RAM.",
  },
];

function criterioResolucionNumerico(cat: CategoriaNumerica, concepto: string): string {
  switch (cat) {
    case "porcentaje":
      return `Contrastar la fórmula exacta de ${concepto}, la ventana temporal y el universo muestral en la fuente primaria auditada antes de fijar la cifra.`;
    case "latencia":
      return `Medir en un benchmark reproducible en frío (p50 y p95) bajo el mismo hardware y carga de trabajo para resolver la brecha de ${concepto}.`;
    case "monto":
      return `Verificar moneda, impuestos incluidos, fecha de vigencia y nivel de plan/volumen de ${concepto} directamente en el documento oficial.`;
    case "anio":
      return `Validar la cronología en registros oficiales o historial de lanzamientos para distinguir anuncio inicial, publicación estable y adopciones posteriores.`;
    case "cantidad":
      return `Confirmar la unidad de medida, versión evaluada y condiciones de frontera (límites por defecto vs máximos) para ${concepto}.`;
  }
}

/**
 * Detecta contradicciones numéricas y de polaridad entre fuentes web y/o textos comparados.
 * Nunca marca contradicciones falsas entre fragmentos de la misma fuente ni en diferencias despreciables.
 */
export function detectarContradiccionesFuentes(
  fuentes: readonly FuenteAnalizableInterna[],
): readonly ContradiccionDetectadaV3[] {
  if (fuentes.length < 2) return [];

  const candidatas: Omit<ContradiccionDetectadaV3, "id">[] = [];
  const llavesVistas = new Set<string>();

  // 1) Contradicciones numéricas entre fuentes distintas sobre el mismo concepto
  const afirmaciones: AfirmacionNumerica[] = [];
  for (const f of fuentes) {
    afirmaciones.push(...extraerAfirmacionesNumericas(f));
  }

  for (let i = 0; i < afirmaciones.length; i++) {
    const a = afirmaciones[i];
    if (!a) continue;
    for (let j = i + 1; j < afirmaciones.length; j++) {
      const b = afirmaciones[j];
      if (!b) continue;
      if (a.fuenteId === b.fuenteId) continue;
      if (a.categoria !== b.categoria) continue;
      if (a.unidadCanon !== b.unidadCanon) continue;

      const mismoConcepto = a.concepto === b.concepto;
      const compartenToken =
        !mismoConcepto &&
        a.concepto.includes(":") &&
        b.concepto.includes(":") &&
        a.tokensContexto.some((t) => b.tokensContexto.includes(t));

      if (!mismoConcepto && !compartenToken) continue;

      const diffAbs = Math.abs(a.valorCanon - b.valorCanon);
      const maxAbs = Math.max(Math.abs(a.valorCanon), Math.abs(b.valorCanon), 1e-9);
      const diffRel = diffAbs / maxAbs;

      // Filtrar ruido de redondeo insignificante
      if (a.categoria === "anio") {
        if (diffAbs < 1) continue;
      } else if (a.categoria === "porcentaje") {
        if (diffAbs < 2 && diffRel < 0.08) continue;
      } else {
        if (diffRel < 0.08) continue;
      }

      const parValores =
        a.valorCanon <= b.valorCanon
          ? `${a.valorCanon.toFixed(4)}|${b.valorCanon.toFixed(4)}`
          : `${b.valorCanon.toFixed(4)}|${a.valorCanon.toFixed(4)}`;
      const llave = `num:${a.categoria}:${a.concepto}:${parValores}`;
      if (llavesVistas.has(llave)) continue;
      llavesVistas.add(llave);

      const severidad: "alta" | "media" =
        a.categoria === "anio"
          ? diffAbs >= 3
            ? "alta"
            : "media"
          : a.categoria === "porcentaje"
            ? diffAbs >= 10 || diffRel >= 0.25
              ? "alta"
              : "media"
            : diffRel >= 0.25
              ? "alta"
              : "media";

      const temaContradiccion =
        a.etiquetaConcepto === b.etiquetaConcepto
          ? `${a.etiquetaConcepto} (${a.valorTexto} vs ${b.valorTexto})`
          : `Cifra de ${a.categoria} (${a.valorTexto} vs ${b.valorTexto})`;

      candidatas.push({
        tema: temaContradiccion,
        posturaA: `${a.valorTexto} — «${a.clausula}»`,
        fuenteA: a.fuenteEtiqueta,
        posturaB: `${b.valorTexto} — «${b.clausula}»`,
        fuenteB: b.fuenteEtiqueta,
        severidad,
        criterioResolucion: criterioResolucionNumerico(a.categoria, a.etiquetaConcepto),
      });
    }
  }

  // 2) Contradicciones de polaridad cualitativa entre fuentes distintas
  for (const eje of EJES_POLARIDAD) {
    let ganadorA: { readonly fuente: FuenteAnalizableInterna; readonly clausula: string } | null = null;
    let ganadorB: { readonly fuente: FuenteAnalizableInterna; readonly clausula: string } | null = null;

    for (const f of fuentes) {
      const norm = normalizarBusqueda(f.extracto);
      const tieneNegA = eje.rxNegacionA ? eje.rxNegacionA.test(norm) : false;
      const tieneA = !tieneNegA && eje.rxA.test(norm);
      const tieneB = eje.rxB.test(norm);

      // Si una sola fuente menciona ambos polos como modelo híbrido/mixto, no forzar contradicción falsa
      if (tieneA && tieneB) continue;

      if (tieneA && !ganadorA) {
        const mA = eje.rxA.exec(norm);
        const cl = mA ? obtenerVentanaClausula(f.extracto, mA.index, mA[0].length).clausula : f.extracto.slice(0, 180);
        ganadorA = { fuente: f, clausula: cl };
      } else if (tieneB && !ganadorB) {
        const mB = eje.rxB.exec(norm);
        const cl = mB ? obtenerVentanaClausula(f.extracto, mB.index, mB[0].length).clausula : f.extracto.slice(0, 180);
        ganadorB = { fuente: f, clausula: cl };
      }
    }

    if (ganadorA && ganadorB && ganadorA.fuente.id !== ganadorB.fuente.id) {
      const llave = `pol:${eje.id}`;
      if (!llavesVistas.has(llave)) {
        llavesVistas.add(llave);
        candidatas.push({
          tema: eje.tema,
          posturaA: `${eje.etiquetaA} — «${ganadorA.clausula}»`,
          fuenteA: ganadorA.fuente.etiquetaFuente,
          posturaB: `${eje.etiquetaB} — «${ganadorB.clausula}»`,
          fuenteB: ganadorB.fuente.etiquetaFuente,
          severidad: eje.severidad,
          criterioResolucion: eje.criterioResolucion,
        });
      }
    }
  }

  // Ordenar por severidad (alta primero) y acotar para mantener síntesis accionable
  candidatas.sort((x, y) => {
    if (x.severidad !== y.severidad) return x.severidad === "alta" ? -1 : 1;
    return x.tema.localeCompare(y.tema, "es");
  });

  return candidatas.slice(0, 12).map((c, idx) => ({
    id: `contr-${idx + 1}`,
    ...c,
  }));
}

function construirPreguntasPorEnfoque(
  enfoque: EnfoquePerspectivaStormV3,
  tema: string,
): readonly string[] {
  switch (enfoque) {
    case "tecnica":
      return [
        `¿Qué arquitectura, componentes críticos y restricciones técnicas definen a «${tema}»?`,
        `¿Cuáles son los compromisos medibles de latencia, escalabilidad e interoperabilidad en «${tema}»?`,
        `¿Qué pruebas reproducibles permiten verificar las afirmaciones técnicas sobre «${tema}»?`,
      ];
    case "economica":
      return [
        `¿Cuál es la estructura real de costos (TCO), márgenes y retorno económico de «${tema}»?`,
        `¿Qué supuestos financieros impulsan la sensibilidad ante variaciones de volumen o precio en «${tema}»?`,
        `¿Qué cifras económicas divergen entre fuentes y requieren verificación primaria?`,
      ];
    case "riesgos":
      return [
        `¿Qué vectores de seguridad, dependencias críticas o límites operativos afectan a «${tema}»?`,
        `¿Qué contradicciones o brechas de evidencia impiden tomar una decisión sin validación adicional?`,
        `¿Qué salvaguardas fail-closed mitigan los principales modos de falla en «${tema}»?`,
      ];
    case "usuario":
      return [
        `¿Cuál es la curva de aprendizaje, fricción operativa y ergonomía real de «${tema}» para equipos humanos?`,
        `¿Qué factores aceleran o frenan la adopción sostenida de «${tema}» en escenarios cotidianos?`,
        `¿Cómo perciben los usuarios finales el balance entre control, simplicidad y confiabilidad?`,
      ];
  }
}

function construirChecklistSinRed(
  enfoque: EnfoquePerspectivaStormV3,
  tema: string,
  estadoWeb: "sin-red" | "no-solicitada",
): readonly string[] {
  const prefijo =
    estadoWeb === "sin-red"
      ? `Estado sin-red: sin acceso externo verificable para «${tema}»; 0 URLs ni cifras inventadas.`
      : `Búsqueda web no solicitada para «${tema}»; análisis estructurado local sin inventar citas externas.`;

  switch (enfoque) {
    case "tecnica":
      return [
        prefijo,
        `Auditar arquitectura de referencia, dependencias y benchmarks reproducibles en frío para «${tema}».`,
        `Definir criterios objetivos de latencia, memoria y portabilidad antes de comprometer implementación.`,
      ];
    case "economica":
      return [
        prefijo,
        `Reunir precios vigentes, costos ocultos de operación y modelo de sensibilidad (±40 %) para «${tema}».`,
        `Validar punto de equilibrio y periodo de recuperación con cifras primarias auditables.`,
      ];
    case "riesgos":
      return [
        prefijo,
        `Evaluar superficie de ataque, bloqueo de proveedor (lock-in) y límites de cumplimiento normativo en «${tema}».`,
        `Establecer controles fail-closed y plan de degradación segura ante indisponibilidad de red o servicios.`,
      ];
    case "usuario":
      return [
        prefijo,
        `Ejecutar prueba piloto acotada con usuarios reales para medir tiempo de adopción y fricción en «${tema}».`,
        `Documentar flujos críticos, accesibilidad y soporte antes del despliegue amplio.`,
      ];
  }
}

function puntuarFuenteParaPerspectiva(
  fuente: FuenteAnalizableInterna,
  def: DefinicionPerspectivaBase,
): number {
  const norm = normalizarBusqueda(`${fuente.titulo} ${fuente.extracto}`);
  let puntaje = 0;
  for (const kw of def.palabrasClave) {
    if (norm.includes(kw)) {
      puntaje += kw.includes(" ") ? 3 : 2;
    }
  }
  return puntaje;
}

function construirPerspectivasStorm(params: {
  readonly tema: string;
  readonly estadoWeb: "web-vivo" | "sin-red" | "no-solicitada";
  readonly fuentesAnalizables: readonly FuenteAnalizableInterna[];
  readonly contradicciones: readonly ContradiccionDetectadaV3[];
}): readonly PerspectivaStormV3[] {
  const { tema, estadoWeb, fuentesAnalizables, contradicciones } = params;

  return PERSPECTIVAS_BASE.map((def) => {
    const preguntasClave = construirPreguntasPorEnfoque(def.enfoque, tema);

    if (fuentesAnalizables.length === 0) {
      return {
        id: def.id,
        rol: def.rol,
        enfoque: def.enfoque,
        preguntasClave,
        hallazgos: construirChecklistSinRed(
          def.enfoque,
          tema,
          estadoWeb === "no-solicitada" ? "no-solicitada" : "sin-red",
        ),
        citasIndices: [],
      };
    }

    // Ordenar fuentes por relevancia léxica para esta perspectiva
    const puntuadas = fuentesAnalizables
      .map((f) => ({ fuente: f, puntaje: puntuarFuenteParaPerspectiva(f, def) }))
      .sort((a, b) => b.puntaje - a.puntaje);

    const directas = puntuadas.filter((x) => x.puntaje > 0).slice(0, 3);
    const elegidas =
      directas.length > 0 ? directas : puntuadas.slice(0, Math.min(2, puntuadas.length));

    const hallazgos: string[] = [];
    const indicesUsados = new Set<number>();

    for (const item of elegidas) {
      const f = item.fuente;
      const marcaCita = f.citaIndice !== null ? ` [${f.citaIndice}]` : "";
      if (f.citaIndice !== null) indicesUsados.add(f.citaIndice);

      const extractoBreve =
        f.extracto.length > 220 ? `${f.extracto.slice(0, 217).trim()}...` : f.extracto;

      if (item.puntaje > 0) {
        hallazgos.push(`Según ${f.titulo}${marcaCita}: ${extractoBreve}`);
      } else {
        hallazgos.push(
          `Evidencia contextual en ${f.titulo}${marcaCita}: ${extractoBreve} (requiere verificación específica desde ${def.rol}).`,
        );
      }
    }

    // Resaltar contradicciones relevantes en la perspectiva de Riesgos o Economía/Técnica
    if (contradicciones.length > 0) {
      const contrRelevantes = contradicciones.filter((c) => {
        const normTema = normalizarBusqueda(c.tema);
        if (def.enfoque === "riesgos") return true;
        if (def.enfoque === "economica") {
          return /(margen|precio|costo|monto|ingreso|utilidad|gratuito|pago|porcentaje|crecimiento|ahorro)/.test(normTema);
        }
        if (def.enfoque === "tecnica") {
          return /(latencia|despliegue|local|nube|licencia|open source|memoria|rendimiento|cantidad|anio|año)/.test(normTema);
        }
        return /(adopcion|usuario|precio|gratuito|disponibilidad)/.test(normTema);
      });

      const principal = contrRelevantes[0];
      if (principal) {
        hallazgos.push(
          `Alerta de contradicción (${principal.severidad}) en ${principal.tema}: ${principal.fuenteA} frente a ${principal.fuenteB}. ${principal.criterioResolucion}`,
        );
      }
    }

    if (estadoWeb === "sin-red") {
      hallazgos.push(
        `Nota de honestidad sin-red: el análisis se apoya únicamente en textos locales provistos por el usuario (0 fuentes web externas recuperadas).`,
      );
    }

    const citasIndices = [...indicesUsados].sort((a, b) => a - b);

    return {
      id: def.id,
      rol: def.rol,
      enfoque: def.enfoque,
      preguntasClave,
      hallazgos,
      citasIndices,
    };
  });
}

function construirRespuestaMarkdownStorm(params: {
  readonly tema: string;
  readonly estadoWeb: "web-vivo" | "sin-red" | "no-solicitada";
  readonly perspectivas: readonly PerspectivaStormV3[];
  readonly contradicciones: readonly ContradiccionDetectadaV3[];
  readonly citasWeb: readonly CitaEvidenciaWebV3[];
  readonly advertenciasWeb: readonly string[];
  readonly artefacto: ArtefactoInteractivoCompiladoV3;
}): string {
  const {
    tema,
    estadoWeb,
    perspectivas,
    contradicciones,
    citasWeb,
    advertenciasWeb,
    artefacto,
  } = params;

  const lineas: string[] = [];
  const etiquetaEstado =
    estadoWeb === "web-vivo"
      ? `web-vivo (${citasWeb.length} fuentes verificadas)`
      : estadoWeb === "sin-red"
        ? "sin-red (degradación honesta · 0 URLs ni cifras inventadas)"
        : "no-solicitada (análisis local estructurado)";

  lineas.push(`# Investigación Profunda Co-STORM · ${tema}`);
  lineas.push("");
  lineas.push(
    `> **Estado de evidencia:** \`${etiquetaEstado}\` · **Perspectivas:** ${perspectivas.length} · **Contradicciones detectadas:** ${contradicciones.length} · **Artefacto interactivo:** \`${artefacto.id}\` (CSP estricta)`,
  );
  lineas.push("");

  // 1. Tabla comparativa ortogonal
  lineas.push("## 1. Matriz Comparativa Multi-Perspectiva");
  lineas.push("");
  lineas.push("| Perspectiva | Enfoque | Pregunta rectora | Hallazgo principal | Citas |");
  lineas.push("| --- | --- | --- | --- | --- |");
  for (const p of perspectivas) {
    const q0 = escaparCeldaMarkdown(p.preguntasClave[0] ?? "—");
    const h0 = escaparCeldaMarkdown((p.hallazgos[0] ?? "—").slice(0, 150));
    const citasStr =
      p.citasIndices.length > 0
        ? p.citasIndices.map((idx) => `[${idx}]`).join(", ")
        : "Sin citas externas";
    lineas.push(
      `| ${escaparCeldaMarkdown(p.rol)} | \`${p.enfoque}\` | ${q0} | ${h0} | ${citasStr} |`,
    );
  }
  lineas.push("");

  // 2. Secciones por perspectiva
  lineas.push("## 2. Análisis por Perspectiva Experta");
  lineas.push("");
  perspectivas.forEach((p, idx) => {
    lineas.push(`### 2.${idx + 1}. ${p.rol} (\`${p.enfoque}\`)`);
    lineas.push("**Preguntas clave:**");
    for (const q of p.preguntasClave) {
      lineas.push(`- ${q}`);
    }
    lineas.push("");
    lineas.push("**Hallazgos:**");
    for (const h of p.hallazgos) {
      lineas.push(`- ${h}`);
    }
    lineas.push("");
  });

  // 3. Bloque de contradicciones
  lineas.push("## 3. Contradicciones Detectadas y Criterios de Resolución");
  lineas.push("");
  if (contradicciones.length === 0) {
    lineas.push(
      estadoWeb === "sin-red"
        ? "- Sin contradicciones verificables en modo `sin-red` (no hubo fuentes externas para contrastar)."
        : "- No se detectaron contradicciones numéricas ni de polaridad incompatibles entre las fuentes analizadas.",
    );
  } else {
    lineas.push("| ID | Tema | Postura A | Postura B | Severidad | Criterio de resolución |");
    lineas.push("| --- | --- | --- | --- | --- | --- |");
    for (const c of contradicciones) {
      lineas.push(
        `| \`${c.id}\` | ${escaparCeldaMarkdown(c.tema)} | ${escaparCeldaMarkdown(`${c.fuenteA}: ${c.posturaA}`)} | ${escaparCeldaMarkdown(`${c.fuenteB}: ${c.posturaB}`)} | **${c.severidad}** | ${escaparCeldaMarkdown(c.criterioResolucion)} |`,
      );
    }
  }
  lineas.push("");

  // 4. Mapa de citas [1]..[n]
  lineas.push("## 4. Mapa de Citas Verificadas");
  lineas.push("");
  if (citasWeb.length === 0) {
    lineas.push(
      estadoWeb === "sin-red"
        ? "- **Sin acceso web (`sin-red`):** no se consultaron fuentes externas válidas; se omiten URLs para preservar 100 % de honestidad epistémica."
        : "- **Búsqueda web omitida (`no-solicitada`):** no se adjuntaron citas web externas.",
    );
  } else {
    for (const c of citasWeb) {
      lineas.push(
        `- **[${c.indice}] ${c.titulo}** (\`${c.dominio}\`, ${c.fechaIso}) — ${c.url}\n  > ${c.extracto}`,
      );
    }
  }

  if (advertenciasWeb.length > 0) {
    lineas.push("");
    lineas.push("### Avisos de seguridad y red");
    for (const adv of advertenciasWeb.slice(0, 6)) {
      lineas.push(`- ${adv}`);
    }
  }

  lineas.push("");
  lineas.push("## 5. Artefacto Interactivo Vivo (Lienzo Vivo)");
  lineas.push(
    `- **Tipo:** \`${artefacto.tipo}\` · **Veredicto:** ${artefacto.veredictoDominio} · **SHA-256:** \`${artefacto.sha256.slice(0, 16)}\``,
  );

  return lineas.join("\n");
}

function canonicoSha(valor: unknown): string {
  if (valor === null || typeof valor !== "object") return JSON.stringify(valor);
  if (Array.isArray(valor)) return `[${valor.map(canonicoSha).join(",")}]`;
  const obj = valor as Record<string, unknown>;
  const claves = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${claves.map((k) => `${JSON.stringify(k)}:${canonicoSha(obj[k])}`).join(",")}}`;
}

/**
 * Ejecuta una investigación profunda multi-perspectiva Co-STORM (4 ángulos ortogonales),
 * detecta contradicciones numéricas y cualitativas entre fuentes reales (anti-SSRF fail-closed)
 * o textos comparados, sintetiza Markdown editorial con citas `[1]..[n]` y compila un
 * artefacto HTML interactivo CSP-locked listo para el Split-Pane Lienzo Vivo.
 */
export async function ejecutarInvestigacionProfundaStorm(
  req: SolicitudInvestigacionStormV3,
  deps: DependenciasInvestigacionStormV3 = {},
): Promise<ResultadoInvestigacionStormV3> {
  const t0 = Date.now();
  const ahora = deps.ahora ?? (() => new Date());
  const investigacionId = `storm-${ahora().getTime().toString(36)}-${randomBytes(3).toString("hex")}`;
  const temaCrudo =
    typeof req.tema === "string" && req.tema.trim().length > 0
      ? req.tema
      : typeof req.pregunta === "string"
        ? req.pregunta
        : "";
  const tema = sanearEntradaLibre(temaCrudo, 400, deps.tokenOculto);

  if (!tema) {
    const perspectivasVacias = construirPerspectivasStorm({
      tema: "Consulta vacía",
      estadoWeb: "no-solicitada",
      fuentesAnalizables: [],
      contradicciones: [],
    });
    const artefactoVacio = compilarArtefactoInteractivoSeguro({
      tipo: "matriz-investigacion",
      tema: "Consulta vacía",
      estadoWeb: "no-solicitada",
      perspectivas: perspectivasVacias,
      contradicciones: [],
      citas: [],
      tokenOculto: deps.tokenOculto,
    });
    const duracionTotalMs = Math.max(1, Date.now() - t0);
    const respuestaMarkdown =
      "# Investigación Profunda Co-STORM\n\n> Proporciona un `tema` o `pregunta` concreto para descomponer las 4 perspectivas expertas y contrastar fuentes verificables.";
    const reciboSha256 = createHash("sha256")
      .update(
        canonicoSha({
          ok: false,
          version: VERSION_INVESTIGACION_STORM_V3,
          investigacionId,
          tema: "",
          estadoWeb: "no-solicitada",
          artefactoSha: artefactoVacio.sha256,
        }),
        "utf8",
      )
      .digest("hex");

    return {
      ok: false,
      version: VERSION_INVESTIGACION_STORM_V3,
      investigacionId,
      tema: "",
      estadoWeb: "no-solicitada",
      perspectivas: perspectivasVacias,
      contradiccionesDetectadas: [],
      citasWeb: [],
      respuestaMarkdown,
      artefactoInteractivo: artefactoVacio,
      duracionTotalMs,
      reciboSha256,
    };
  }

  // 1. Recopilación segura de evidencia web (anti-SSRF fail-closed vía buscador-evidencia-real)
  let estadoWeb: "web-vivo" | "sin-red" | "no-solicitada" = "no-solicitada";
  let citasWeb: readonly CitaEvidenciaWebV3[] = [];
  let advertenciasWeb: readonly string[] = [];

  const debeBuscarWeb = req.buscarWeb !== false;
  if (debeBuscarWeb) {
    const fetchEfectivo = deps.fetchImpl ?? deps.fetchWeb;
    const resWeb = await buscarEvidenciaWebSegura(tema, {
      idioma: req.idioma ?? "ambos",
      maxFuentes: req.maxFuentes ?? 6,
      timeoutMs: req.timeoutWebMs ?? 3_500,
      urlsAdicionales: req.urlsFuentes,
      dominiosPermitidos: req.dominiosPermitidos,
      fetchImpl: fetchEfectivo,
      resolverDns: deps.resolverDns,
      usarDnsSistema: deps.usarDnsSistema,
      tokenOculto: deps.tokenOculto,
      ahora,
    });
    estadoWeb = resWeb.origen;
    // Filtrado de relevancia temática en búsqueda abierta (evita ruido Wikipedia fuera de tema en consultas largas)
    const esBusquedaAbierta = !fetchEfectivo && (!req.urlsFuentes || req.urlsFuentes.length === 0);
    if (esBusquedaAbierta && resWeb.fuentes.length > 0) {
      const tokensTema = new Set(extraerTokensSignificativos(tema));
      const minimoSolape = tokensTema.size >= 4 ? 2 : 1;
      const relevantes = resWeb.fuentes.filter((f) => {
        const tokensFuente = new Set(extraerTokensSignificativos(`${f.titulo} ${f.extracto}`));
        let coincidencias = 0;
        for (const tk of tokensTema) {
          if (tokensFuente.has(tk)) coincidencias++;
        }
        return coincidencias >= minimoSolape;
      });
      citasWeb = relevantes.map((c, idx) => ({ ...c, indice: idx + 1 }));
      if (citasWeb.length === 0) {
        estadoWeb = "sin-red";
      }
    } else {
      citasWeb = resWeb.fuentes;
    }
    advertenciasWeb = resWeb.advertencias;
  }

  // 2. Unificar fuentes analizables (citas web reales + textos comparados opcionales o contraste explícito "A vs B")
  const fuentesAnalizables: FuenteAnalizableInterna[] = [];
  for (const cita of citasWeb) {
    fuentesAnalizables.push({
      id: cita.id,
      etiquetaFuente: `[${cita.indice}] ${cita.titulo}`,
      titulo: cita.titulo,
      extracto: cita.extracto,
      citaIndice: cita.indice,
    });
  }

  if ((!Array.isArray(req.textosComparados) || req.textosComparados.length === 0) && /\s+vs\.?\s+/i.test(tema)) {
    const partesVs = tema.split(/\s+vs\.?\s+/i).map((p) => p.trim()).filter(Boolean);
    if (partesVs.length >= 2) {
      fuentesAnalizables.push(
        {
          id: "contraste-tema-a",
          etiquetaFuente: "Opción A (planteamiento)",
          titulo: "Opción A",
          extracto: partesVs[0]!,
          citaIndice: null,
        },
        {
          id: "contraste-tema-b",
          etiquetaFuente: "Opción B (planteamiento)",
          titulo: "Opción B",
          extracto: partesVs.slice(1).join(" "),
          citaIndice: null,
        },
      );
    }
  }

  if (Array.isArray(req.textosComparados)) {
    req.textosComparados.slice(0, 8).forEach((entrada, idx) => {
      if (typeof entrada === "string") {
        const s = sanearEntradaLibre(
          sanearTextoEvidenciaWeb(entrada, deps.tokenOculto).texto,
          800,
          deps.tokenOculto,
        );
        if (s) {
          const tituloLocal = `Texto comparado #${idx + 1}`;
          fuentesAnalizables.push({
            id: `texto-local-${idx + 1}`,
            etiquetaFuente: tituloLocal,
            titulo: tituloLocal,
            extracto: s,
            citaIndice: null,
          });
        }
      } else if (entrada && typeof entrada === "object") {
        const tLimpio =
          sanearEntradaLibre(
            sanearTextoEvidenciaWeb(entrada.titulo, deps.tokenOculto).texto,
            120,
            deps.tokenOculto,
          ) || `Texto comparado #${idx + 1}`;
        const eLimpio = sanearEntradaLibre(
          sanearTextoEvidenciaWeb(entrada.extracto, deps.tokenOculto).texto,
          800,
          deps.tokenOculto,
        );
        if (eLimpio) {
          fuentesAnalizables.push({
            id: sanearEntradaLibre(entrada.id ?? `texto-local-${idx + 1}`, 48, deps.tokenOculto),
            etiquetaFuente: tLimpio,
            titulo: tLimpio,
            extracto: eLimpio,
            citaIndice: null,
          });
        }
      }
    });
  }

  // 3. Detección explícita de contradicciones numéricas y de polaridad
  const contradiccionesDetectadas = detectarContradiccionesFuentes(fuentesAnalizables);

  // 4. Descomposición ortogonal Co-STORM en 4 perspectivas expertas
  const perspectivas = construirPerspectivasStorm({
    tema,
    estadoWeb,
    fuentesAnalizables,
    contradicciones: contradiccionesDetectadas,
  });

  // 5. Compilación automática del artefacto interactivo CSP-locked (Explorador Co-STORM)
  const artefactoInteractivo = compilarArtefactoInteractivoSeguro({
    tipo: "matriz-investigacion",
    tema,
    estadoWeb,
    perspectivas,
    contradicciones: contradiccionesDetectadas,
    citas: citasWeb,
    tokenOculto: deps.tokenOculto,
  });

  // 6. Síntesis editorial en Markdown con tabla comparativa, secciones, contradicciones y mapa [1]..[n]
  const respuestaMarkdown = construirRespuestaMarkdownStorm({
    tema,
    estadoWeb,
    perspectivas,
    contradicciones: contradiccionesDetectadas,
    citasWeb,
    advertenciasWeb,
    artefacto: artefactoInteractivo,
  });

  const duracionTotalMs = Math.max(1, Date.now() - t0);
  const reciboSha256 = createHash("sha256")
    .update(
      canonicoSha({
        ok: true,
        version: VERSION_INVESTIGACION_STORM_V3,
        investigacionId,
        tema,
        estadoWeb,
        perspectivas,
        contradiccionesDetectadas,
        citasWeb,
        artefactoSha256: artefactoInteractivo.sha256,
      }),
      "utf8",
    )
    .digest("hex");

  return {
    ok: true,
    version: VERSION_INVESTIGACION_STORM_V3,
    investigacionId,
    tema,
    estadoWeb,
    perspectivas,
    contradiccionesDetectadas,
    citasWeb,
    respuestaMarkdown,
    artefactoInteractivo,
    duracionTotalMs,
    reciboSha256,
  };
}
