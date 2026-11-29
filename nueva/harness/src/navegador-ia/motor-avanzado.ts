// Motor Avanzado SOTA v2 del Navegador Agéntico de Esme (Ronda 13 — 0 deps npm externas, 0 AGPL, 0 cookies):
// 1. Diff Incremental de AXTree (`calcularDiffAxIncremental`): compara `SnapshotArbolRefs` anterior vs nuevo
//    emitiendo únicamente añadidos, eliminados, modificados y ahorro real de tokens (`ahorroIncrementalPct`),
//    manteniendo verificación de sellos SHA-256 y bloqueo fail-closed de nodos ocultos/sensibles.
// 2. Compilador de Habilidades Web Deterministas con Auto-Curación (`CompiladorSkillsWeb`):
//    compila flujos declarativos (`navegar`, `click`, `escribir`, `esperarTexto`) sin `eval`, sellados con
//    SHA-256 + Ed25519, ejecutables a 0 tokens de LLM con re-anclaje semántico Jaccard (`>= 0.6`, 0 ambigüedad)
//    y prohibición fail-closed de auto-curación en acciones destructivas/pagos o campos sensibles.
// 3. Pool Paralelo de Pestañas con Contextos Incógnito Aislados (`PoolPestanasCdp`) + Modo Turbo (`MODO_TURBO_BLOQUEOS`):
//    `Target.createBrowserContext` + `Target.createTarget` + `Target.attachToTarget(flatten: true)` sobre un
//    único Chrome 158 Headless (máx 5 URLs en paralelo, 0 fuga de `localStorage`/cookies, `Target.disposeBrowserContext`
//    siempre en `finally`).
// 4. Set-of-Mark (`SoM`) Visual Grounding real (`generarSetOfMarkCdp`): extrae `DOM.getBoxModel` real en Chrome 158
//    sin mutar el DOM de la página, emite cajas `@e1..@eN`, captura PNG opcional y `overlaySvgSeguro` (0 scripts/handlers).
// 5. Espera Inteligente de Estabilidad (`esperarEstabilidadCdp`) y Telemetría Saneada (`obtenerTelemetriaPagina`).

import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
  timingSafeEqual,
  verify as cryptoVerify,
} from "node:crypto";
import {
  contieneClavesPrototipoOSimbolos,
  type CapacidadObjeto,
} from "../capacidades-wit/motor-capacidades.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  contieneSecretoTexto,
  redactarSecretosEcosistema,
} from "../ecosistema/validador-pi-schema.js";
import {
  envolverDatosHostiles,
  FRONTERA_HOSTIL_FIN,
  FRONTERA_HOSTIL_INICIO,
  MARCADOR_CAMPO_SENSIBLE,
  type DatosHostilesEnvueltos,
} from "../investigacion/puente-navegador-pc.js";
import {
  type CategoriaMandato,
  type MandatoFirmadoEd25519,
  type PoliticaRevisorCiego,
} from "../organismo/revisor-ciego-y-mandatos.js";
import {
  estimarTokensTexto,
  verificarSelloSnapshotRefs,
  type NodoReferenciaInmutable,
  type SnapshotArbolRefs,
} from "./arbol-refs.js";
import {
  ClienteCdpWebSocket,
  construirPatronesBloqueoRedCdp,
  DOMINIO_PRUEBA_LOOPBACK_INTERNO,
  extraerArbolRefsEnClienteCdp,
  MODO_TURBO_BLOQUEOS,
  SesionCdpReal,
  validarUrlNavegacionCdp,
  type OpcionesSesionCdpReal,
  type TelemetriaPaginaCdp,
} from "./motor-cdp-real.js";

export { MODO_TURBO_BLOQUEOS };

export const MAX_URLS_POOL_CDP = 5;
export const UMBRAL_JACCARD_AUTOCURACION = 0.6;
export const MARGEN_ANTI_AMBIGUEDAD_JACCARD = 0.05;
export const MAX_PASOS_SKILL_WEB = 32;

const RE_ZERO_WIDTH_Y_BIDI = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const RE_REF_VALIDA = /^@e[1-9]\d{0,4}$/;
const RE_DOMINIO_VALIDO = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*|\[::1\])$/;
const ROLES_INTERACTIVOS_VALIDOS = new Set([
  "button",
  "link",
  "textbox",
  "searchbox",
  "combobox",
  "listbox",
  "option",
  "checkbox",
  "radio",
  "switch",
  "tab",
  "menuitem",
  "slider",
  "spinbutton",
]);

const RE_ACCION_DESTRUCTIVA_SKILL =
  /\b(?:pagar|pay(?:\s+now)?|comprar|buy(?:\s+now)?|purchase|checkout|place\s+order|submit\s+order|confirm(?:ar)?\s+(?:compra|pago|env[ií]o|pedido|payment|order|transferencia)|enviar|send(?:\s+(?:email|message|now|money))?|forward|reenv[ií]a(?:r)?|borrar|eliminar|delete(?:\s+(?:account|permanently|all))?|remove\s+account|purge|publicar|publish|post\s+now|deploy|transfer(?:ir)?|wire\s+transfer|cambiar\s+permisos|grant\s+admin|revoke|dar\s+de\s+baja|cancel(?:ar)?\s+(?:cuenta|suscripci[oó]n)|cobrar|charge|retirar|withdraw)\b/i;

const RE_CAMPO_SENSIBLE_SKILL =
  /\b(?:password|passwd|pwd|contrase[nñ]a|clave|cc-number|cc-csc|cc-exp|cvv|cvc|tarjeta|credit\s*card|otp|totp|one-time-code|passcode|pin|token|api\s*token|oauth|jwt|cookie|secret(?:o)?|private\s*key|seed\s*phrase|iban|ssn)\b/i;

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

const MAPA_HOMOGLIFOS_LATIN: Readonly<Record<string, string>> = {
  // Cirílico minúsculas y mayúsculas comunes
  "\u0430": "a", "\u0410": "a",
  "\u0432": "b", "\u0412": "b",
  "\u0441": "c", "\u0421": "c",
  "\u0501": "d", "\u0500": "d",
  "\u0435": "e", "\u0415": "e",
  "\u0454": "e", "\u0404": "e",
  "\u0433": "r",
  "\u04bb": "h", "\u043d": "h", "\u041d": "h",
  "\u0456": "i", "\u0406": "i", "\u0457": "i", "\u04cf": "i",
  "\u0458": "j", "\u0408": "j",
  "\u043a": "k", "\u041a": "k",
  "\u043c": "m", "\u041c": "m",
  "\u043f": "n",
  "\u043e": "o", "\u041e": "o",
  "\u0440": "p", "\u0420": "p",
  "\u0455": "s", "\u0405": "s",
  "\u0442": "t", "\u0422": "t",
  "\u0443": "y", "\u0423": "y",
  "\u0475": "v", "\u0474": "v",
  "\u051d": "w", "\u051c": "w",
  "\u0445": "x", "\u0425": "x",
  // Griego minúsculas y mayúsculas comunes
  "\u03b1": "a", "\u0391": "a",
  "\u03b2": "b", "\u0392": "b",
  "\u03b5": "e", "\u0395": "e",
  "\u03b6": "z", "\u0396": "z",
  "\u03b7": "h", "\u0397": "h",
  "\u03b9": "i", "\u0399": "i",
  "\u03ba": "k", "\u039a": "k",
  "\u03bc": "m", "\u039c": "m",
  "\u03bd": "v", "\u039d": "n",
  "\u03bf": "o", "\u039f": "o",
  "\u03c1": "p", "\u03a1": "p",
  "\u03c4": "t", "\u03a4": "t",
  "\u03c5": "u", "\u03a5": "y",
  "\u03c7": "x", "\u03a7": "x",
  "\u03c9": "w",
  "\u03c3": "o", "\u03c2": "c",
};

function plegarHomoglifosYDiacriticos(crudo: string): string {
  const nfkc = String(crudo ?? "")
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH_Y_BIDI, "");
  let mapeado = "";
  for (const ch of nfkc) {
    mapeado += MAPA_HOMOGLIFOS_LATIN[ch] ?? ch;
  }
  return mapeado
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normalizarTextoSem(crudo: string): string {
  return plegarHomoglifosYDiacriticos(crudo)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extraerTokensClave(crudo: string): readonly string[] {
  const norm = normalizarTextoSem(crudo);
  if (!norm) return [];
  const set = new Set<string>();
  for (const tok of norm.split(" ")) {
    if (tok.length >= 2) set.add(tok);
  }
  if (set.size === 0 && norm.length > 0) set.add(norm);
  return Object.freeze([...set].sort());
}

export function similitudJaccardTokens(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const x of setA) {
    if (setB.has(x)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

function esEtiquetaDestructivaOIrreversible(texto: string): boolean {
  const limpio = plegarHomoglifosYDiacriticos(texto)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_/-]+/g, " ");
  return RE_ACCION_DESTRUCTIVA_SKILL.test(limpio);
}

function esEtiquetaCampoSensible(texto: string): boolean {
  const limpio = plegarHomoglifosYDiacriticos(texto)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_/-]+/g, " ");
  return RE_CAMPO_SENSIBLE_SKILL.test(limpio);
}

function urlCoincideConDominioSkill(
  urlCruda: string,
  dominioSkill: string,
  permitirLoopback: boolean,
): boolean {
  if (typeof urlCruda !== "string" || !urlCruda.trim()) return false;
  let u: URL;
  try {
    u = new URL(urlCruda);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  const host = u.hostname.toLowerCase();
  const dom = dominioSkill.toLowerCase();
  if (host === dom) return true;
  if (permitirLoopback && dom === DOMINIO_PRUEBA_LOOPBACK_INTERNO && (host === "127.0.0.1" || host === "[::1]" || host === "::1")) {
    return true;
  }
  return false;
}

function escaparXml(texto: string): string {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// =====================================================================================================================
// 1. Diff Incremental de AXTree (`calcularDiffAxIncremental`)
// =====================================================================================================================

export interface NodoDiffModificado {
  readonly refAnterior: string;
  readonly refNuevo: string;
  readonly rol: string;
  readonly nombreAnterior: string;
  readonly nombreNuevo: string;
  readonly valorAnterior: string | null;
  readonly valorNuevo: string | null;
  readonly deshabilitadoAntes: boolean;
  readonly deshabilitadoAhora: boolean;
  readonly cambios: readonly string[];
}

export interface ResultadoDiffAxIncremental {
  readonly version: 1;
  readonly ok: true;
  readonly snapshotIdAnterior: string | null;
  readonly snapshotIdNuevo: string;
  readonly urlAnterior: string | null;
  readonly urlNueva: string;
  readonly anadidos: readonly NodoReferenciaInmutable[];
  readonly eliminados: readonly NodoReferenciaInmutable[];
  readonly modificados: readonly NodoDiffModificado[];
  readonly textoAnadido: readonly string[];
  readonly textoEliminado: readonly string[];
  readonly deltaTexto: string;
  readonly contenidoEnvuelto: string;
  readonly fronteraInicio: typeof FRONTERA_HOSTIL_INICIO;
  readonly fronteraFin: typeof FRONTERA_HOSTIL_FIN;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
  readonly tokensAntes: number;
  readonly tokensDelta: number;
  readonly ahorroIncrementalPct: number;
  readonly generadoEn: string;
  readonly selloSha256: string;
}

function extraerLineasTextoEstatico(snapshotTexto: string): readonly string[] {
  return snapshotTexto
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^(?:h[1-4]|txt)\s+/.test(l));
}

function sanearRefParaDiff(ref: NodoReferenciaInmutable): NodoReferenciaInmutable {
  return Object.freeze({
    ...ref,
    nombre: redactarSecretosEcosistema(ref.nombre),
    valorVisible: ref.sensible
      ? MARCADOR_CAMPO_SENSIBLE
      : ref.valorVisible !== null
        ? redactarSecretosEcosistema(ref.valorVisible)
        : null,
  });
}

function formatearLineaRefDiff(prefijo: "+" | "-", r: NodoReferenciaInmutable): string {
  const marca = r.sensible ? `${r.rol}:SENSIBLE` : r.irreversible ? `${r.rol}:IRREVERSIBLE` : r.rol;
  const val = r.valorVisible !== null && r.valorVisible !== "" ? ` val=${JSON.stringify(r.valorVisible)}` : "";
  const dis = r.deshabilitado ? " [deshabilitado]" : "";
  return `${prefijo} ${r.ref} [${marca}] ${JSON.stringify(r.nombre)}${val}${dis}`;
}

/**
 * Calcula el diff incremental determinista entre dos `SnapshotArbolRefs` verificados.
 * Rechaza fail-closed snapshots alterados, protege campos sensibles y mide el ahorro real en tokens.
 */
export function calcularDiffAxIncremental(
  anterior: SnapshotArbolRefs | null,
  nuevo: SnapshotArbolRefs,
  opciones: { readonly ahora?: () => Date } = {},
): ResultadoDiffAxIncremental {
  const verNuevo = verificarSelloSnapshotRefs(nuevo);
  if (!verNuevo.valido) {
    throw new Error(`snapshot nuevo inválido en calcularDiffAxIncremental: ${verNuevo.motivo}`);
  }
  if (anterior !== null) {
    const verAnt = verificarSelloSnapshotRefs(anterior);
    if (!verAnt.valido) {
      throw new Error(`snapshot anterior inválido en calcularDiffAxIncremental: ${verAnt.motivo}`);
    }
  }

  const ahora = (opciones.ahora ?? (() => new Date()))();
  const tokensAntes = Math.max(1, estimarTokensTexto(nuevo.snapshotTexto));

  if (anterior === null) {
    const anadidos = nuevo.referencias.map(sanearRefParaDiff);
    const textoAnadido = extraerLineasTextoEstatico(nuevo.snapshotTexto);
    const deltaTexto = nuevo.snapshotTexto;
    const env = envolverDatosHostiles(deltaTexto, Math.max(4096, Buffer.byteLength(deltaTexto, "utf8") + 1024));
    const sinSello = {
      version: 1 as const,
      ok: true as const,
      snapshotIdAnterior: null,
      snapshotIdNuevo: nuevo.snapshotId,
      urlAnterior: null,
      urlNueva: nuevo.url,
      anadidos,
      eliminados: [] as readonly NodoReferenciaInmutable[],
      modificados: [] as readonly NodoDiffModificado[],
      textoAnadido,
      textoEliminado: [] as readonly string[],
      deltaTexto,
      contenidoEnvuelto: env.contenidoEnvuelto,
      fronteraInicio: FRONTERA_HOSTIL_INICIO as typeof FRONTERA_HOSTIL_INICIO,
      fronteraFin: FRONTERA_HOSTIL_FIN as typeof FRONTERA_HOSTIL_FIN,
      origenNoConfiable: true as const,
      esInstruccionEjecutable: false as const,
      tokensAntes,
      tokensDelta: tokensAntes,
      ahorroIncrementalPct: 0,
      generadoEn: ahora.toISOString(),
    };
    return { ...sinSello, selloSha256: sha256Hex(jsonCanonico(sinSello)) };
  }

  const antRefs = anterior.referencias.map(sanearRefParaDiff);
  const nueRefs = nuevo.referencias.map(sanearRefParaDiff);

  const antUsados = new Set<number>();
  const nueUsados = new Set<number>();
  const modificados: NodoDiffModificado[] = [];

  const compararYRegistrarMod = (a: NodoReferenciaInmutable, b: NodoReferenciaInmutable): void => {
    const cambios: string[] = [];
    if (a.ref !== b.ref) cambios.push(`ref:${a.ref}->${b.ref}`);
    if (a.nombre !== b.nombre) cambios.push("nombre");
    if (a.valorVisible !== b.valorVisible) cambios.push("valor");
    if (a.deshabilitado !== b.deshabilitado) cambios.push("deshabilitado");
    if (a.hrefSeguro !== b.hrefSeguro) cambios.push("href");
    if (a.irreversible !== b.irreversible) cambios.push("irreversible");
    if (a.sensible !== b.sensible) cambios.push("sensible");
    if (cambios.length > 0) {
      modificados.push({
        refAnterior: a.ref,
        refNuevo: b.ref,
        rol: b.rol,
        nombreAnterior: a.nombre,
        nombreNuevo: b.nombre,
        valorAnterior: a.valorVisible,
        valorNuevo: b.valorVisible,
        deshabilitadoAntes: a.deshabilitado,
        deshabilitadoAhora: b.deshabilitado,
        cambios,
      });
    }
  };

  // Pasada 1: emparejar exactos por `ref` + `rol` + `nombre`
  const idxAntPorRef = new Map<string, number>();
  antRefs.forEach((r, idx) => idxAntPorRef.set(r.ref, idx));
  nueRefs.forEach((b, j) => {
    const i = idxAntPorRef.get(b.ref);
    if (i !== undefined && !antUsados.has(i)) {
      const a = antRefs[i]!;
      if (a.rol === b.rol && a.nombre === b.nombre) {
        antUsados.add(i);
        nueUsados.add(j);
        compararYRegistrarMod(a, b);
      }
    }
  });

  // Pasada 2: emparejar nodos desplazados o modificados por `(rol, nombre)` idénticos
  for (let j = 0; j < nueRefs.length; j++) {
    if (nueUsados.has(j)) continue;
    const b = nueRefs[j]!;
    for (let i = 0; i < antRefs.length; i++) {
      if (antUsados.has(i)) continue;
      const a = antRefs[i]!;
      if (a.rol === b.rol && a.nombre === b.nombre && a.etiquetaHtml === b.etiquetaHtml) {
        antUsados.add(i);
        nueUsados.add(j);
        compararYRegistrarMod(a, b);
        break;
      }
    }
  }

  // Pasada 3: emparejar misma posición `ref` + mismo `rol` si solo cambió el texto/valor del mismo elemento
  for (let j = 0; j < nueRefs.length; j++) {
    if (nueUsados.has(j)) continue;
    const b = nueRefs[j]!;
    const i = idxAntPorRef.get(b.ref);
    if (i !== undefined && !antUsados.has(i) && antRefs[i]!.rol === b.rol) {
      antUsados.add(i);
      nueUsados.add(j);
      compararYRegistrarMod(antRefs[i]!, b);
    }
  }

  const anadidos: NodoReferenciaInmutable[] = [];
  for (let j = 0; j < nueRefs.length; j++) {
    if (!nueUsados.has(j)) anadidos.push(nueRefs[j]!);
  }
  const eliminados: NodoReferenciaInmutable[] = [];
  for (let i = 0; i < antRefs.length; i++) {
    if (!antUsados.has(i)) eliminados.push(antRefs[i]!);
  }

  // Diff de líneas de texto/encabezados estáticos visibles (preservando multiplicidad con contadores)
  const contAnt = new Map<string, number>();
  for (const l of extraerLineasTextoEstatico(anterior.snapshotTexto)) {
    contAnt.set(l, (contAnt.get(l) ?? 0) + 1);
  }
  const contNue = new Map<string, number>();
  for (const l of extraerLineasTextoEstatico(nuevo.snapshotTexto)) {
    contNue.set(l, (contNue.get(l) ?? 0) + 1);
  }
  const textoAnadido: string[] = [];
  for (const [l, c] of contNue) {
    const diff = c - (contAnt.get(l) ?? 0);
    for (let k = 0; k < diff; k++) textoAnadido.push(l);
  }
  const textoEliminado: string[] = [];
  for (const [l, c] of contAnt) {
    const diff = c - (contNue.get(l) ?? 0);
    for (let k = 0; k < diff; k++) textoEliminado.push(l);
  }

  const lineasDelta: string[] = [
    `DIFF: ${anterior.snapshotId} -> ${nuevo.snapshotId} (${nuevo.url})`,
  ];
  for (const r of anadidos) lineasDelta.push(formatearLineaRefDiff("+", r));
  for (const m of modificados) {
    const valStr = m.valorNuevo !== null ? ` val=${JSON.stringify(m.valorNuevo)}` : "";
    lineasDelta.push(`~ ${m.refNuevo} [${m.rol}] ${JSON.stringify(m.nombreNuevo)}${valStr} (${m.cambios.join(",")})`);
  }
  for (const r of eliminados) lineasDelta.push(formatearLineaRefDiff("-", r));
  for (const t of textoAnadido) lineasDelta.push(`+ ${t}`);
  for (const t of textoEliminado) lineasDelta.push(`- ${t}`);
  if (lineasDelta.length === 1) {
    lineasDelta.push("= SIN_CAMBIOS");
  }

  const deltaTexto = lineasDelta.join("\n");
  const tokensDelta = Math.max(1, estimarTokensTexto(deltaTexto));
  const ahorroIncrementalPct = Number(
    Math.max(0, Math.min(100, ((tokensAntes - tokensDelta) / tokensAntes) * 100)).toFixed(2),
  );
  const env = envolverDatosHostiles(deltaTexto, Math.max(4096, Buffer.byteLength(deltaTexto, "utf8") + 1024));

  const sinSello = {
    version: 1 as const,
    ok: true as const,
    snapshotIdAnterior: anterior.snapshotId,
    snapshotIdNuevo: nuevo.snapshotId,
    urlAnterior: anterior.url,
    urlNueva: nuevo.url,
    anadidos,
    eliminados,
    modificados,
    textoAnadido,
    textoEliminado,
    deltaTexto,
    contenidoEnvuelto: env.contenidoEnvuelto,
    fronteraInicio: FRONTERA_HOSTIL_INICIO as typeof FRONTERA_HOSTIL_INICIO,
    fronteraFin: FRONTERA_HOSTIL_FIN as typeof FRONTERA_HOSTIL_FIN,
    origenNoConfiable: true as const,
    esInstruccionEjecutable: false as const,
    tokensAntes,
    tokensDelta,
    ahorroIncrementalPct,
    generadoEn: ahora.toISOString(),
  };

  return { ...sinSello, selloSha256: sha256Hex(jsonCanonico(sinSello)) };
}

export function verificarSelloDiffAx(diff: unknown): { readonly valido: boolean; readonly motivo?: string } {
  if (!diff || typeof diff !== "object" || Array.isArray(diff) || contieneClavesPrototipoOSimbolos(diff)) {
    return { valido: false, motivo: "diff AX inválido o con claves de prototipo" };
  }
  const d = diff as Partial<ResultadoDiffAxIncremental>;
  if (
    d.version !== 1 ||
    d.ok !== true ||
    d.origenNoConfiable !== true ||
    d.esInstruccionEjecutable !== false ||
    typeof d.selloSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(d.selloSha256)
  ) {
    return { valido: false, motivo: "metadatos o sello SHA-256 de diff AX inválidos" };
  }
  const { selloSha256, ...sinSello } = d as ResultadoDiffAxIncremental;
  const esperado = sha256Hex(jsonCanonico(sinSello));
  const ok = timingSafeEqual(Buffer.from(esperado, "hex"), Buffer.from(selloSha256, "hex"));
  return ok ? { valido: true } : { valido: false, motivo: "selloSha256 de diff AX alterado" };
}

// =====================================================================================================================
// 2. Compilador de Habilidades Web Deterministas con Auto-Curación (`CompiladorSkillsWeb`)
// =====================================================================================================================

export type TipoPasoSkillWeb = "navegar" | "click" | "escribir" | "esperarTexto";

export interface AnclaSemanticaPaso {
  readonly refOriginal?: string;
  readonly rol: string;
  readonly nombreNormalizado: string;
  readonly tokensClave: readonly string[];
  readonly ordenRelativo: number;
  readonly etiquetaHtml?: string;
  readonly esDestructiva: boolean;
  readonly esSensible: boolean;
}

export interface PasoSkillWebCrudo {
  readonly tipo: TipoPasoSkillWeb;
  readonly url?: string;
  readonly ref?: string;
  readonly rol?: string;
  readonly nombreObjetivo?: string;
  readonly valor?: string;
  readonly textoEsperado?: string;
  readonly timeoutMs?: number;
}

export interface PasoSkillWebCompilado {
  readonly indice: number;
  readonly tipo: TipoPasoSkillWeb;
  readonly url?: string;
  readonly ancla?: AnclaSemanticaPaso;
  readonly valor?: string;
  readonly textoEsperado?: string;
  readonly timeoutMs?: number;
}

export interface SkillWebCompilada {
  readonly version: 1;
  readonly id: string;
  readonly nombre: string;
  readonly dominio: string;
  readonly pasos: readonly PasoSkillWebCompilado[];
  readonly compiladaEn: string;
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly sha256: string;
  readonly firmaEd25519: string;
}

export interface ResumenSkillWeb {
  readonly id: string;
  readonly nombre: string;
  readonly dominio: string;
  readonly pasosCount: number;
  readonly sha256: string;
  readonly firmaEd25519: string;
  readonly ejecucionesCeroTokens: number;
  readonly autocuraciones: number;
  readonly ultimaEjecucion?: string;
}

export interface ResultadoResolucionAncla {
  readonly ok: boolean;
  readonly refResuelto?: string;
  readonly autocurada: boolean;
  readonly similitudJaccard: number;
  readonly bloqueadaPorSeguridad: boolean;
  readonly requiereMandatoHumano: boolean;
  readonly estado:
    | "exacta"
    | "autocurada"
    | "bloqueada-autocuracion-destructiva"
    | "bloqueada-autocuracion-sensible"
    | "bloqueada-deshabilitado"
    | "ambiguedad-autocuracion"
    | "no-encontrada";
  readonly motivo: string;
}

export interface ResultadoPasoEjecucionSkill {
  readonly indice: number;
  readonly tipo: TipoPasoSkillWeb;
  readonly ok: boolean;
  readonly refUsado?: string;
  readonly autocurada: boolean;
  readonly similitudJaccard?: number;
  readonly bloqueadaPorSeguridad?: boolean;
  readonly requiereMandatoHumano?: boolean;
  readonly motivo: string;
}

export interface ResultadoEjecucionSkillWeb {
  readonly ok: boolean;
  readonly skillId: string;
  readonly tokensLlmUsados: 0;
  readonly autocuracionesEnEjecucion: number;
  readonly bloqueadaPorSeguridad: boolean;
  readonly requiereMandatoHumano: boolean;
  readonly pasosEjecutados: readonly ResultadoPasoEjecucionSkill[];
  readonly duracionMs: number;
  readonly motivo: string;
}

const CLAVES_SKILL_COMPILADA = new Set([
  "version",
  "id",
  "nombre",
  "dominio",
  "pasos",
  "compiladaEn",
  "keyId",
  "clavePublicaPem",
  "sha256",
  "firmaEd25519",
]);

function payloadCanonicoSkill(skill: Omit<SkillWebCompilada, "sha256" | "firmaEd25519">): string {
  return jsonCanonico({
    version: skill.version,
    id: skill.id,
    nombre: skill.nombre,
    dominio: skill.dominio,
    pasos: skill.pasos,
    compiladaEn: skill.compiladaEn,
    keyId: skill.keyId,
    clavePublicaPem: skill.clavePublicaPem,
  });
}

/** Verifica integridad SHA-256, firma criptográfica Ed25519 y esquema cerrado (anti-prototype-pollution) de una skill compilada. */
export function verificarSkillCompilada(
  skill: unknown,
  clavePublicaEsperadaPem?: string,
): { readonly valido: boolean; readonly motivo?: string } {
  if (!skill || typeof skill !== "object" || Array.isArray(skill) || contieneClavesPrototipoOSimbolos(skill)) {
    return { valido: false, motivo: "skill compilada inválida o con claves de prototipo" };
  }
  const claves = Object.getOwnPropertyNames(skill);
  if (claves.length !== CLAVES_SKILL_COMPILADA.size || claves.some((k) => !CLAVES_SKILL_COMPILADA.has(k))) {
    return { valido: false, motivo: "esquema de SkillWebCompilada alterado" };
  }
  const s = skill as SkillWebCompilada;
  if (
    s.version !== 1 ||
    typeof s.id !== "string" ||
    !s.id ||
    typeof s.nombre !== "string" ||
    !s.nombre ||
    typeof s.dominio !== "string" ||
    !RE_DOMINIO_VALIDO.test(s.dominio) ||
    !Array.isArray(s.pasos) ||
    s.pasos.length === 0 ||
    s.pasos.length > MAX_PASOS_SKILL_WEB ||
    typeof s.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(s.sha256) ||
    typeof s.firmaEd25519 !== "string" ||
    !s.firmaEd25519 ||
    typeof s.clavePublicaPem !== "string" ||
    !s.clavePublicaPem.includes("BEGIN PUBLIC KEY")
  ) {
    return { valido: false, motivo: "campos o firmas de SkillWebCompilada inválidos" };
  }
  if (clavePublicaEsperadaPem && s.clavePublicaPem !== clavePublicaEsperadaPem) {
    return { valido: false, motivo: "clave pública Ed25519 de skill no coincide con el emisor esperado" };
  }

  const canon = payloadCanonicoSkill({
    version: s.version,
    id: s.id,
    nombre: s.nombre,
    dominio: s.dominio,
    pasos: s.pasos,
    compiladaEn: s.compiladaEn,
    keyId: s.keyId,
    clavePublicaPem: s.clavePublicaPem,
  });
  const hashEsperado = sha256Hex(canon);
  if (!timingSafeEqual(Buffer.from(hashEsperado, "hex"), Buffer.from(s.sha256, "hex"))) {
    return { valido: false, motivo: "hash SHA-256 de SkillWebCompilada alterado" };
  }
  try {
    const firmaOk = cryptoVerify(null, Buffer.from(canon, "utf8"), s.clavePublicaPem, Buffer.from(s.firmaEd25519, "base64"));
    if (!firmaOk) {
      return { valido: false, motivo: "firma Ed25519 de SkillWebCompilada inválida" };
    }
  } catch {
    return { valido: false, motivo: "error verificando firma Ed25519 de SkillWebCompilada" };
  }
  return { valido: true };
}

/**
 * Resuelve un ancla semántica sobre un `SnapshotArbolRefs` vigente con auto-curación Jaccard (`>= 0.6`, 0 ambigüedad).
 * FAIL-CLOSED: JAMÁS auto-cura acciones destructivas/pagos ni campos sensibles (ni permite re-anclar hacia un nodo destructivo/sensible).
 */
export function resolverAnclaConAutocuracion(
  ancla: AnclaSemanticaPaso,
  snapshot: SnapshotArbolRefs,
  umbralJaccard = UMBRAL_JACCARD_AUTOCURACION,
): ResultadoResolucionAncla {
  const verSnap = verificarSelloSnapshotRefs(snapshot);
  if (!verSnap.valido) {
    return {
      ok: false,
      autocurada: false,
      similitudJaccard: 0,
      bloqueadaPorSeguridad: true,
      requiereMandatoHumano: false,
      estado: "no-encontrada",
      motivo: `snapshot inválido para resolver ancla: ${verSnap.motivo}`,
    };
  }

  const anclaEsDestructiva = ancla.esDestructiva || esEtiquetaDestructivaOIrreversible(ancla.nombreNormalizado);
  const anclaEsSensible = ancla.esSensible || esEtiquetaCampoSensible(ancla.nombreNormalizado);

  // 1. Intento de coincidencia exacta en `refOriginal` (sin auto-curación)
  if (ancla.refOriginal) {
    const exacto = snapshot.mapaRefs.get(ancla.refOriginal);
    if (exacto && exacto.rol === ancla.rol) {
      const toksActuales = extraerTokensClave(exacto.nombre);
      const simExacta = similitudJaccardTokens(ancla.tokensClave, toksActuales);
      const mismoNombre = normalizarTextoSem(exacto.nombre) === normalizarTextoSem(ancla.nombreNormalizado);
      const exactoEsDestructivo = exacto.irreversible || esEtiquetaDestructivaOIrreversible(exacto.nombre);
      const exactoEsSensible = exacto.sensible || esEtiquetaCampoSensible(exacto.nombre);

      // Si el refOriginal corresponde al mismo elemento pero está deshabilitado -> bloquear fail-closed
      if (exacto.deshabilitado && (mismoNombre || simExacta >= 0.85)) {
        return {
          ok: false,
          autocurada: false,
          similitudJaccard: mismoNombre ? 1 : Number(simExacta.toFixed(4)),
          bloqueadaPorSeguridad: false,
          requiereMandatoHumano: false,
          estado: "bloqueada-deshabilitado",
          motivo: `elemento objetivo ${exacto.ref} está deshabilitado`,
        };
      }

      // Acciones destructivas/irreversibles: 0 tolerancia difusa (exige coincidencia exacta de texto y misma clasificación)
      if (anclaEsDestructiva) {
        if (mismoNombre && exactoEsDestructivo && !exacto.deshabilitado) {
          return {
            ok: true,
            refResuelto: exacto.ref,
            autocurada: false,
            similitudJaccard: 1,
            bloqueadaPorSeguridad: false,
            requiereMandatoHumano: true,
            estado: "exacta",
            motivo: `ancla exacta destructiva ${exacto.ref} confirmada (exige mandato humano Ed25519)`,
          };
        }
        return {
          ok: false,
          autocurada: false,
          similitudJaccard: Number(simExacta.toFixed(4)),
          bloqueadaPorSeguridad: true,
          requiereMandatoHumano: true,
          estado: "bloqueada-autocuracion-destructiva",
          motivo: `texto o estado de acción destructiva cambió en ${exacto.ref} (0 tolerancia difusa): requiere mandato humano explícito`,
        };
      }

      // Si un ancla segura coincide en `refOriginal` con un nodo que ahora es destructivo -> bloquear fail-closed
      if (exactoEsDestructivo && (mismoNombre || simExacta >= UMBRAL_JACCARD_AUTOCURACION)) {
        return {
          ok: false,
          autocurada: false,
          similitudJaccard: Number(simExacta.toFixed(4)),
          bloqueadaPorSeguridad: true,
          requiereMandatoHumano: true,
          estado: "bloqueada-autocuracion-destructiva",
          motivo: `elemento ${exacto.ref} mutó a acción irreversible/destructiva: bloqueado fail-closed`,
        };
      }

      if (!exacto.deshabilitado && !exactoEsDestructivo && (mismoNombre || simExacta >= 0.85)) {
        if (anclaEsSensible || exactoEsSensible) {
          return {
            ok: false,
            autocurada: false,
            similitudJaccard: mismoNombre ? 1 : Number(simExacta.toFixed(4)),
            bloqueadaPorSeguridad: true,
            requiereMandatoHumano: true,
            estado: "bloqueada-autocuracion-sensible",
            motivo: `campo sensible (${exacto.ref}) bloqueado para automatización determinista`,
          };
        }
        return {
          ok: true,
          refResuelto: exacto.ref,
          autocurada: false,
          similitudJaccard: mismoNombre ? 1 : Number(simExacta.toFixed(4)),
          bloqueadaPorSeguridad: false,
          requiereMandatoHumano: false,
          estado: "exacta",
          motivo: `ancla exacta ${exacto.ref} confirmada (0 tokens)`,
        };
      }
    }
  }

  // 2. El ref original cambió o se movió -> puerta de seguridad FAIL-CLOSED antes de auto-curar
  if (anclaEsDestructiva) {
    return {
      ok: false,
      autocurada: false,
      similitudJaccard: 0,
      bloqueadaPorSeguridad: true,
      requiereMandatoHumano: true,
      estado: "bloqueada-autocuracion-destructiva",
      motivo: `auto-curación prohibida en acción destructiva/irreversible («${ancla.nombreNormalizado}»): requiere mandato humano explícito`,
    };
  }
  if (anclaEsSensible) {
    return {
      ok: false,
      autocurada: false,
      similitudJaccard: 0,
      bloqueadaPorSeguridad: true,
      requiereMandatoHumano: true,
      estado: "bloqueada-autocuracion-sensible",
      motivo: `auto-curación prohibida en campo sensible («${ancla.nombreNormalizado}»): requiere intervención humana`,
    };
  }

  // 3. Evaluar candidatos seguros del mismo rol (jamás re-anclar hacia un nodo destructivo, sensible o deshabilitado)
  const totalRefs = Math.max(1, snapshot.referencias.length);
  const candidatos: Array<{
    readonly nodo: NodoReferenciaInmutable;
    readonly jaccard: number;
    readonly distOrden: number;
  }> = [];

  snapshot.referencias.forEach((cand, idx) => {
    if (cand.rol !== ancla.rol) return;
    if (cand.deshabilitado) return;
    if (cand.irreversible || esEtiquetaDestructivaOIrreversible(cand.nombre)) return;
    if (cand.sensible || esEtiquetaCampoSensible(cand.nombre)) return;
    const toksCand = extraerTokensClave(cand.nombre);
    const jaccard = similitudJaccardTokens(ancla.tokensClave, toksCand);
    if (jaccard >= umbralJaccard) {
      const ordenCand = idx / totalRefs;
      candidatos.push({
        nodo: cand,
        jaccard,
        distOrden: Math.abs(ordenCand - ancla.ordenRelativo),
      });
    }
  });

  if (candidatos.length === 0) {
    // Comprobar si el único candidato similar era destructivo/sensible para devolver diagnóstico explícito
    const hayDestructivoSimilar = snapshot.referencias.some(
      (c) =>
        c.rol === ancla.rol &&
        (c.irreversible || esEtiquetaDestructivaOIrreversible(c.nombre)) &&
        similitudJaccardTokens(ancla.tokensClave, extraerTokensClave(c.nombre)) >= umbralJaccard,
    );
    if (hayDestructivoSimilar) {
      return {
        ok: false,
        autocurada: false,
        similitudJaccard: 0,
        bloqueadaPorSeguridad: true,
        requiereMandatoHumano: true,
        estado: "bloqueada-autocuracion-destructiva",
        motivo: "candidato de auto-curación corresponde a acción irreversible/destructiva: bloqueado fail-closed",
      };
    }
    return {
      ok: false,
      autocurada: false,
      similitudJaccard: 0,
      bloqueadaPorSeguridad: false,
      requiereMandatoHumano: false,
      estado: "no-encontrada",
      motivo: `ningún candidato del rol «${ancla.rol}» alcanzó similitud Jaccard >= ${umbralJaccard}`,
    };
  }

  candidatos.sort((a, b) => b.jaccard - a.jaccard || a.distOrden - b.distOrden);
  const mejor = candidatos[0]!;
  const segundo = candidatos[1];
  if (segundo && Math.abs(mejor.jaccard - segundo.jaccard) < MARGEN_ANTI_AMBIGUEDAD_JACCARD) {
    return {
      ok: false,
      autocurada: false,
      similitudJaccard: Number(mejor.jaccard.toFixed(4)),
      bloqueadaPorSeguridad: true,
      requiereMandatoHumano: false,
      estado: "ambiguedad-autocuracion",
      motivo: `auto-curación ambigua entre ${mejor.nodo.ref} y ${segundo.nodo.ref} (Jaccard ${mejor.jaccard.toFixed(2)} vs ${segundo.jaccard.toFixed(2)}): bloqueado fail-closed`,
    };
  }

  return {
    ok: true,
    refResuelto: mejor.nodo.ref,
    autocurada: true,
    similitudJaccard: Number(mejor.jaccard.toFixed(4)),
    bloqueadaPorSeguridad: false,
    requiereMandatoHumano: false,
    estado: "autocurada",
    motivo: `ancla auto-curada ${ancla.refOriginal ?? "sin-ref"} -> ${mejor.nodo.ref} (Jaccard ${mejor.jaccard.toFixed(2)}, 0 tokens)`,
  };
}

export class CompiladorSkillsWeb {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  private readonly clavePrivadaPem: string;
  private readonly ahora: () => Date;
  private readonly almacen = new Map<
    string,
    {
      readonly skill: SkillWebCompilada;
      ejecucionesCeroTokens: number;
      autocuraciones: number;
      ultimaEjecucion?: string;
    }
  >();

  constructor(opciones: { readonly keyId?: string; readonly ahora?: () => Date } = {}) {
    this.keyId = opciones.keyId ?? `esme-skill-ed25519-${randomBytes(4).toString("hex")}`;
    const par = generateKeyPairSync("ed25519");
    this.clavePublicaPem = par.publicKey.export({ type: "spki", format: "pem" }).toString();
    this.clavePrivadaPem = par.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  /**
   * Compila una secuencia declarativa verificada en una `SkillWebCompilada` (0 `eval`, SHA-256 + Ed25519).
   * Ancla cada `click`/`escribir` con firma semántica multi-estrategia e inferencia fail-closed de destructividad/sensibilidad.
   */
  compilar(entrada: {
    readonly nombre: string;
    readonly dominio: string;
    readonly pasos: readonly PasoSkillWebCrudo[];
    readonly snapshotBase?: SnapshotArbolRefs;
  }): SkillWebCompilada {
    if (
      !entrada ||
      typeof entrada !== "object" ||
      Array.isArray(entrada) ||
      Object.getOwnPropertySymbols(entrada).length > 0 ||
      Object.getOwnPropertyNames(entrada).some((k) => k === "__proto__" || k === "constructor" || k === "prototype") ||
      contieneClavesPrototipoOSimbolos({
        nombre: entrada.nombre,
        dominio: entrada.dominio,
        pasos: entrada.pasos,
      })
    ) {
      throw new Error("entrada de compilación de skill inválida");
    }
    const nombre = redactarSecretosEcosistema(String(entrada.nombre ?? "")).trim().slice(0, 80);
    if (nombre.length < 2) throw new Error("nombre de skill debe tener al menos 2 caracteres");

    const dominio = String(entrada.dominio ?? "").trim().toLowerCase();
    if (!RE_DOMINIO_VALIDO.test(dominio)) {
      throw new Error(`dominio de skill inválido: «${dominio}»`);
    }
    if (!Array.isArray(entrada.pasos) || entrada.pasos.length === 0 || entrada.pasos.length > MAX_PASOS_SKILL_WEB) {
      throw new Error(`la skill debe declarar entre 1 y ${MAX_PASOS_SKILL_WEB} pasos`);
    }
    if (entrada.snapshotBase) {
      const ver = verificarSelloSnapshotRefs(entrada.snapshotBase);
      if (!ver.valido) throw new Error(`snapshotBase inválido: ${ver.motivo}`);
      if (!urlCoincideConDominioSkill(entrada.snapshotBase.url, dominio, true)) {
        throw new Error(`snapshotBase (${entrada.snapshotBase.url}) no pertenece al dominio fijado «${dominio}»`);
      }
    }

    const totalBase = Math.max(1, entrada.snapshotBase?.referencias.length ?? 1);
    const pasosCompilados: PasoSkillWebCompilado[] = entrada.pasos.map((p, idx) => {
      if (!p || typeof p !== "object" || contieneClavesPrototipoOSimbolos(p)) {
        throw new Error(`paso #${idx} inválido`);
      }
      if (p.tipo === "navegar") {
        const url = String(p.url ?? "").trim();
        let u: URL;
        try {
          u = new URL(url);
        } catch {
          throw new Error(`paso navegar #${idx} con URL inválida`);
        }
        if (u.protocol !== "https:" && u.protocol !== "http:") {
          throw new Error(`paso navegar #${idx} con protocolo prohibido: ${u.protocol}`);
        }
        const host = u.hostname.toLowerCase();
        const hostOk =
          host === dominio ||
          (dominio === DOMINIO_PRUEBA_LOOPBACK_INTERNO && (host === "127.0.0.1" || host === "[::1]" || host === "::1"));
        if (!hostOk) {
          throw new Error(`paso navegar #${idx} sale del dominio fijado «${dominio}» (${host})`);
        }
        return { indice: idx, tipo: "navegar", url: u.toString() };
      }

      if (p.tipo === "esperarTexto") {
        const textoEsperado = redactarSecretosEcosistema(String(p.textoEsperado ?? "")).trim().slice(0, 200);
        if (!textoEsperado) throw new Error(`paso esperarTexto #${idx} requiere textoEsperado`);
        const timeoutMs = Math.max(100, Math.min(15_000, Math.floor(p.timeoutMs ?? 4000)));
        return { indice: idx, tipo: "esperarTexto", textoEsperado, timeoutMs };
      }

      if (p.tipo === "click" || p.tipo === "escribir") {
        if (p.ref !== undefined && !RE_REF_VALIDA.test(p.ref)) {
          throw new Error(`paso #${idx} con ref inválido: ${String(p.ref)}`);
        }
        const nodoSnap = p.ref && entrada.snapshotBase ? entrada.snapshotBase.mapaRefs.get(p.ref) : undefined;
        const idxSnap = nodoSnap && entrada.snapshotBase
          ? entrada.snapshotBase.referencias.findIndex((r) => r.ref === nodoSnap.ref)
          : idx;

        const rol = (nodoSnap?.rol ?? p.rol ?? (p.tipo === "escribir" ? "textbox" : "button")).trim().toLowerCase();
        if (!ROLES_INTERACTIVOS_VALIDOS.has(rol)) {
          throw new Error(`paso #${idx} con rol interactivo no permitido: ${rol}`);
        }
        const nombreCrudo = (nodoSnap?.nombre ?? p.nombreObjetivo ?? "").trim();
        const nombreNormalizado = normalizarTextoSem(nombreCrudo);
        if (!nombreNormalizado) {
          throw new Error(`paso #${idx} (${p.tipo}) requiere nombreObjetivo o ref existente en snapshotBase`);
        }
        const tokensClave = extraerTokensClave(nombreCrudo);
        const esDestructiva = Boolean(nodoSnap?.irreversible) || esEtiquetaDestructivaOIrreversible(nombreCrudo);
        const esSensible = Boolean(nodoSnap?.sensible) || esEtiquetaCampoSensible(nombreCrudo);

        if (p.tipo === "escribir") {
          if (typeof p.valor !== "string" || p.valor.length > 2000) {
            throw new Error(`paso escribir #${idx} requiere valor cadena <= 2000 chars`);
          }
          if (contieneSecretoTexto(p.valor)) {
            throw new Error(`paso escribir #${idx} bloqueado: el valor contiene un secreto`);
          }
        }

        const ancla: AnclaSemanticaPaso = Object.freeze({
          ...(p.ref ? { refOriginal: p.ref } : {}),
          rol,
          nombreNormalizado,
          tokensClave,
          ordenRelativo: Number((Math.max(0, idxSnap) / totalBase).toFixed(4)),
          ...(nodoSnap?.etiquetaHtml ? { etiquetaHtml: nodoSnap.etiquetaHtml } : {}),
          esDestructiva,
          esSensible,
        });

        return {
          indice: idx,
          tipo: p.tipo,
          ancla,
          ...(p.tipo === "escribir" ? { valor: p.valor } : {}),
        };
      }

      throw new Error(`tipo de paso no soportado en skill: ${String((p as { tipo?: unknown }).tipo)}`);
    });

    const id = `skill-${randomBytes(6).toString("hex")}`;
    const sinFirma = {
      version: 1 as const,
      id,
      nombre,
      dominio,
      pasos: Object.freeze(pasosCompilados),
      compiladaEn: this.ahora().toISOString(),
      keyId: this.keyId,
      clavePublicaPem: this.clavePublicaPem,
    };
    const canon = payloadCanonicoSkill(sinFirma);
    const sha256 = sha256Hex(canon);
    const firmaEd25519 = cryptoSign(null, Buffer.from(canon, "utf8"), this.clavePrivadaPem).toString("base64");
    const skill: SkillWebCompilada = Object.freeze({ ...sinFirma, sha256, firmaEd25519 });

    this.almacen.set(id, { skill, ejecucionesCeroTokens: 0, autocuraciones: 0 });
    return skill;
  }

  obtener(id: string): SkillWebCompilada | undefined {
    return this.almacen.get(id)?.skill;
  }

  listar(): readonly ResumenSkillWeb[] {
    return [...this.almacen.values()].map((e) => ({
      id: e.skill.id,
      nombre: e.skill.nombre,
      dominio: e.skill.dominio,
      pasosCount: e.skill.pasos.length,
      sha256: e.skill.sha256,
      firmaEd25519: e.skill.firmaEd25519,
      ejecucionesCeroTokens: e.ejecucionesCeroTokens,
      autocuraciones: e.autocuraciones,
      ...(e.ultimaEjecucion ? { ultimaEjecucion: e.ultimaEjecucion } : {}),
    }));
  }

  verificar(skill: unknown): { readonly valido: boolean; readonly motivo?: string } {
    return verificarSkillCompilada(skill, this.clavePublicaPem);
  }

  /**
   * Re-ejecuta una skill compilada en vivo sobre `SesionCdpReal` a `0` tokens de LLM,
   * con auto-curación semántica en pasos seguros y bloqueo fail-closed en acciones destructivas/sensibles.
   */
  async ejecutarEnSesion(
    skillOrId: string | SkillWebCompilada,
    sesion: SesionCdpReal,
    opts: {
      readonly capacidadPestana?: CapacidadObjeto;
      readonly intencionUsuarioOriginal?: string;
      readonly politicaRevisor?: PoliticaRevisorCiego;
      readonly mandato?: MandatoFirmadoEd25519;
      readonly categoriaMandato?: CategoriaMandato;
      readonly importeUSD?: number;
      readonly destinatario?: string;
    } = {},
  ): Promise<ResultadoEjecucionSkillWeb> {
    const t0 = Date.now();
    const registro = typeof skillOrId === "string" ? this.almacen.get(skillOrId) : this.almacen.get(skillOrId.id);
    const skill = typeof skillOrId === "string" ? registro?.skill : skillOrId;
    if (!skill) {
      return {
        ok: false,
        skillId: String(skillOrId),
        tokensLlmUsados: 0,
        autocuracionesEnEjecucion: 0,
        bloqueadaPorSeguridad: true,
        requiereMandatoHumano: false,
        pasosEjecutados: [],
        duracionMs: Date.now() - t0,
        motivo: `skill «${String(skillOrId)}» no encontrada`,
      };
    }

    const verSkill = this.verificar(skill);
    if (!verSkill.valido) {
      return {
        ok: false,
        skillId: skill.id,
        tokensLlmUsados: 0,
        autocuracionesEnEjecucion: 0,
        bloqueadaPorSeguridad: true,
        requiereMandatoHumano: false,
        pasosEjecutados: [],
        duracionMs: Date.now() - t0,
        motivo: `verificación criptográfica de skill fallida: ${verSkill.motivo}`,
      };
    }

    const cfgSeg = sesion.obtenerConfigSeguridad();
    const pasosEjecutados: ResultadoPasoEjecucionSkill[] = [];
    let autocuracionesEnEjecucion = 0;
    let snapshotSucio = false;

    const verificarGuardasPaso = (requiereDominioActual: boolean): ResultadoEjecucionSkillWeb | null => {
      const estActual = sesion.estado();
      if (!estActual.activa || estActual.pausadaPorTraspaso || sesion.estaDirectLawActiva()) {
        return {
          ok: false,
          skillId: skill.id,
          tokensLlmUsados: 0,
          autocuracionesEnEjecucion,
          bloqueadaPorSeguridad: true,
          requiereMandatoHumano: estActual.pausadaPorTraspaso,
          pasosEjecutados,
          duracionMs: Date.now() - t0,
          motivo: sesion.estaDirectLawActiva()
            ? "Direct Law activa: ejecución de skill bloqueada"
            : estActual.pausadaPorTraspaso
              ? "sesión pausada por traspaso humano"
              : "sesión CDP inactiva",
        };
      }
      if (
        requiereDominioActual &&
        !urlCoincideConDominioSkill(estActual.urlActual, skill.dominio, cfgSeg.permitirLoopbackPruebas)
      ) {
        return {
          ok: false,
          skillId: skill.id,
          tokensLlmUsados: 0,
          autocuracionesEnEjecucion,
          bloqueadaPorSeguridad: true,
          requiereMandatoHumano: false,
          pasosEjecutados,
          duracionMs: Date.now() - t0,
          motivo: `fijación de dominio violada: la sesión está en «${estActual.urlActual}» y la skill pertenece exclusivamente a «${skill.dominio}»`,
        };
      }
      return null;
    };

    const guardaInicial = verificarGuardasPaso(false);
    if (guardaInicial) return guardaInicial;

    for (const paso of skill.pasos) {
      if (paso.tipo === "navegar" && paso.url) {
        const guardaNav = verificarGuardasPaso(false);
        if (guardaNav) return guardaNav;
        if (!urlCoincideConDominioSkill(paso.url, skill.dominio, cfgSeg.permitirLoopbackPruebas)) {
          return {
            ok: false,
            skillId: skill.id,
            tokensLlmUsados: 0,
            autocuracionesEnEjecucion,
            bloqueadaPorSeguridad: true,
            requiereMandatoHumano: false,
            pasosEjecutados,
            duracionMs: Date.now() - t0,
            motivo: `URL de paso navegar (${paso.url}) fuera del dominio fijado «${skill.dominio}»`,
          };
        }
        const nav = await sesion.navegar(paso.url, { capacidadPestana: opts.capacidadPestana });
        pasosEjecutados.push({
          indice: paso.indice,
          tipo: "navegar",
          ok: nav.ok,
          autocurada: false,
          motivo: nav.motivo,
        });
        if (!nav.ok) {
          return {
            ok: false,
            skillId: skill.id,
            tokensLlmUsados: 0,
            autocuracionesEnEjecucion,
            bloqueadaPorSeguridad: true,
            requiereMandatoHumano: nav.pausadaPorTraspaso,
            pasosEjecutados,
            duracionMs: Date.now() - t0,
            motivo: `paso #${paso.indice} (navegar) falló: ${nav.motivo}`,
          };
        }
        if (!urlCoincideConDominioSkill(nav.urlFinal, skill.dominio, cfgSeg.permitirLoopbackPruebas)) {
          return {
            ok: false,
            skillId: skill.id,
            tokensLlmUsados: 0,
            autocuracionesEnEjecucion,
            bloqueadaPorSeguridad: true,
            requiereMandatoHumano: false,
            pasosEjecutados,
            duracionMs: Date.now() - t0,
            motivo: `redirección fuera del dominio fijado «${skill.dominio}» (${nav.urlFinal})`,
          };
        }
        snapshotSucio = false;
        continue;
      }

      if (paso.tipo === "esperarTexto" && paso.textoEsperado) {
        const deadline = Date.now() + (paso.timeoutMs ?? 4000);
        let encontrado = false;
        while (Date.now() <= deadline) {
          const guardaEsp = verificarGuardasPaso(true);
          if (guardaEsp) return guardaEsp;
          const txtEnv = await sesion.obtenerTextoVisibleSeguro();
          if (txtEnv.textoNeutralizado.includes(paso.textoEsperado)) {
            encontrado = true;
            break;
          }
          await new Promise<void>((r) => setTimeout(r, 60));
        }
        pasosEjecutados.push({
          indice: paso.indice,
          tipo: "esperarTexto",
          ok: encontrado,
          autocurada: false,
          motivo: encontrado
            ? `texto «${paso.textoEsperado}» verificado en página`
            : `timeout esperando texto «${paso.textoEsperado}»`,
        });
        if (!encontrado) {
          return {
            ok: false,
            skillId: skill.id,
            tokensLlmUsados: 0,
            autocuracionesEnEjecucion,
            bloqueadaPorSeguridad: false,
            requiereMandatoHumano: false,
            pasosEjecutados,
            duracionMs: Date.now() - t0,
            motivo: `paso #${paso.indice} (esperarTexto) no encontró «${paso.textoEsperado}»`,
          };
        }
        continue;
      }

      if ((paso.tipo === "click" || paso.tipo === "escribir") && paso.ancla) {
        const guardaAcc = verificarGuardasPaso(true);
        if (guardaAcc) return guardaAcc;

        let snap = snapshotSucio ? null : sesion.obtenerUltimoSnapshot();
        if (!snap) {
          const ext = await sesion.extraerArbolRefs();
          snap = ext.snapshot ?? null;
          snapshotSucio = false;
        }
        if (!snap) {
          return {
            ok: false,
            skillId: skill.id,
            tokensLlmUsados: 0,
            autocuracionesEnEjecucion,
            bloqueadaPorSeguridad: true,
            requiereMandatoHumano: false,
            pasosEjecutados,
            duracionMs: Date.now() - t0,
            motivo: `sin snapshot activo en paso #${paso.indice}`,
          };
        }

        const resAncla = resolverAnclaConAutocuracion(paso.ancla, snap);
        if (!resAncla.ok || !resAncla.refResuelto) {
          pasosEjecutados.push({
            indice: paso.indice,
            tipo: paso.tipo,
            ok: false,
            autocurada: false,
            similitudJaccard: resAncla.similitudJaccard,
            bloqueadaPorSeguridad: resAncla.bloqueadaPorSeguridad,
            requiereMandatoHumano: resAncla.requiereMandatoHumano,
            motivo: resAncla.motivo,
          });
          return {
            ok: false,
            skillId: skill.id,
            tokensLlmUsados: 0,
            autocuracionesEnEjecucion,
            bloqueadaPorSeguridad: resAncla.bloqueadaPorSeguridad,
            requiereMandatoHumano: resAncla.requiereMandatoHumano,
            pasosEjecutados,
            duracionMs: Date.now() - t0,
            motivo: resAncla.motivo,
          };
        }

        if (resAncla.autocurada) autocuracionesEnEjecucion += 1;

        const resAcc = paso.tipo === "click"
          ? await sesion.clickRef(resAncla.refResuelto, {
              capacidadPestana: opts.capacidadPestana,
              intencionUsuarioOriginal: opts.intencionUsuarioOriginal,
              politicaRevisor: opts.politicaRevisor,
              mandato: opts.mandato,
              categoriaMandato: opts.categoriaMandato,
              importeUSD: opts.importeUSD,
              destinatario: opts.destinatario,
            })
          : await sesion.escribirRef(resAncla.refResuelto, paso.valor ?? "", {
              capacidadPestana: opts.capacidadPestana,
              intencionUsuarioOriginal: opts.intencionUsuarioOriginal,
              politicaRevisor: opts.politicaRevisor,
              mandato: opts.mandato,
            });

        pasosEjecutados.push({
          indice: paso.indice,
          tipo: paso.tipo,
          ok: resAcc.ok,
          refUsado: resAncla.refResuelto,
          autocurada: resAncla.autocurada,
          similitudJaccard: resAncla.similitudJaccard,
          bloqueadaPorSeguridad: !resAcc.ok && resAcc.requiereMandatoOConfirmacion,
          requiereMandatoHumano: resAcc.requiereMandatoOConfirmacion,
          motivo: resAcc.ok ? `${resAncla.motivo} · ${resAcc.motivo}` : resAcc.motivo,
        });

        if (!resAcc.ok) {
          return {
            ok: false,
            skillId: skill.id,
            tokensLlmUsados: 0,
            autocuracionesEnEjecucion,
            bloqueadaPorSeguridad: true,
            requiereMandatoHumano: resAcc.requiereMandatoOConfirmacion,
            pasosEjecutados,
            duracionMs: Date.now() - t0,
            motivo: resAcc.motivo,
          };
        }
        snapshotSucio = true;
      }
    }

    if (registro) {
      registro.ejecucionesCeroTokens += 1;
      registro.autocuraciones += autocuracionesEnEjecucion;
      registro.ultimaEjecucion = this.ahora().toISOString();
    }

    return {
      ok: true,
      skillId: skill.id,
      tokensLlmUsados: 0,
      autocuracionesEnEjecucion,
      bloqueadaPorSeguridad: false,
      requiereMandatoHumano: false,
      pasosEjecutados,
      duracionMs: Date.now() - t0,
      motivo: autocuracionesEnEjecucion > 0
        ? `skill ejecutada en 0 tokens con ${autocuracionesEnEjecucion} auto-curación(es) segura(s)`
        : "skill ejecutada de forma determinista en 0 tokens",
    };
  }
}

// =====================================================================================================================
// 3. Pool Paralelo de Pestañas con Contextos Incógnito Aislados (`PoolPestanasCdp`)
// =====================================================================================================================

export interface ResultadoPestanaPoolCdp {
  readonly url: string;
  readonly urlFinal: string;
  readonly ok: boolean;
  readonly titulo: string;
  readonly refsCount: number;
  readonly ocultosBloqueados: number;
  readonly duracionMs: number;
  readonly cookiesAisladas: true;
  readonly snapshot?: SnapshotArbolRefs;
  readonly motivo?: string;
}

export interface ResultadoPoolPestanasCdp {
  readonly ok: boolean;
  readonly contextosAislados: number;
  readonly modoTurbo: boolean;
  readonly duracionTotalMs: number;
  readonly resultados: readonly ResultadoPestanaPoolCdp[];
  readonly motivo?: string;
}

export class PoolPestanasCdp {
  private readonly opcionesBase: OpcionesSesionCdpReal;

  constructor(opcionesBase: OpcionesSesionCdpReal = {}) {
    this.opcionesBase = opcionesBase;
  }

  /**
   * Investiga hasta 5 URLs en paralelo sobre un ÚNICO Chrome 158 Headless creando un `BrowserContext`
   * incógnito aislado por URL (`Target.createBrowserContext` + `Target.createTarget` + `Target.attachToTarget(flatten:true)`),
   * garantizando 0 fuga de `localStorage`/cookies y limpieza determinista con `Target.disposeBrowserContext` en `finally`.
   */
  async investigarEnParalelo(
    urls: readonly string[],
    opciones: {
      readonly sesionExistente?: SesionCdpReal;
      readonly modoTurbo?: boolean;
      readonly techoTokens?: number;
      readonly timeoutPorUrlMs?: number;
      readonly capacidadPestana?: CapacidadObjeto;
    } = {},
  ): Promise<ResultadoPoolPestanasCdp> {
    const tInicio = Date.now();
    const modoTurbo = opciones.modoTurbo === true;

    if (!Array.isArray(urls) || urls.length === 0 || urls.length > MAX_URLS_POOL_CDP) {
      return {
        ok: false,
        contextosAislados: 0,
        modoTurbo,
        duracionTotalMs: Date.now() - tInicio,
        resultados: [],
        motivo: `el pool paralelo admite entre 1 y ${MAX_URLS_POOL_CDP} URLs (recibidas: ${Array.isArray(urls) ? urls.length : 0})`,
      };
    }

    const cfgSeg = opciones.sesionExistente ? opciones.sesionExistente.obtenerConfigSeguridad() : null;
    const verificarDirectLaw = cfgSeg?.verificarDirectLaw ?? this.opcionesBase.verificarDirectLaw;
    if (verificarDirectLaw?.()) {
      return {
        ok: false,
        contextosAislados: 0,
        modoTurbo,
        duracionTotalMs: Date.now() - tInicio,
        resultados: [],
        motivo: "Direct Law activa: pool paralelo de pestañas bloqueado",
      };
    }
    if (opciones.sesionExistente && opciones.sesionExistente.estado().pausadaPorTraspaso) {
      return {
        ok: false,
        contextosAislados: 0,
        modoTurbo,
        duracionTotalMs: Date.now() - tInicio,
        resultados: [],
        motivo: "sesión pausada por traspaso humano: pool paralelo bloqueado",
      };
    }

    const permitirLoopbackPruebas = cfgSeg?.permitirLoopbackPruebas ?? this.opcionesBase.permitirLoopbackPruebas === true;
    const resolverDns = cfgSeg?.resolverDns ?? this.opcionesBase.resolverDns;
    const usarDnsSistema = cfgSeg?.usarDnsSistema ?? this.opcionesBase.usarDnsSistema ?? false;
    const motorCap = cfgSeg?.motorCapacidades ?? this.opcionesBase.motorCapacidades;
    const capActiva = opciones.capacidadPestana ?? cfgSeg?.capacidadPestana ?? this.opcionesBase.capacidadPestana;
    const ahora = cfgSeg?.ahora ?? this.opcionesBase.ahora ?? (() => new Date());
    const timeoutUrl = Math.max(1500, Math.min(20_000, opciones.timeoutPorUrlMs ?? 10_000));

    let sesionPropia: SesionCdpReal | null = null;
    let browserWsUrl: string;

    if (opciones.sesionExistente && opciones.sesionExistente.estado().activa) {
      browserWsUrl = opciones.sesionExistente.browserWsUrl;
    } else {
      sesionPropia = await SesionCdpReal.iniciar({
        ...this.opcionesBase,
        permitirLoopbackPruebas,
        modoTurbo,
      });
      browserWsUrl = sesionPropia.browserWsUrl;
    }

    const cliBrowser = await ClienteCdpWebSocket.conectar(browserWsUrl, timeoutUrl);
    let contextosCreados = 0;

    try {
      const patronesRed = construirPatronesBloqueoRedCdp(permitirLoopbackPruebas, modoTurbo);

      const resultados = await Promise.all(
        urls.map(async (urlCruda): Promise<ResultadoPestanaPoolCdp> => {
          const tTab = Date.now();
          const valUrl = await validarUrlNavegacionCdp(urlCruda, {
            permitirLoopbackPruebas,
            resolverDns,
            usarDnsSistema,
          });
          if (!valUrl.permitida || !valUrl.urlNormalizada) {
            return {
              url: String(urlCruda),
              urlFinal: "about:blank",
              ok: false,
              titulo: "",
              refsCount: 0,
              ocultosBloqueados: 0,
              duracionMs: Date.now() - tTab,
              cookiesAisladas: true,
              motivo: valUrl.motivo ?? "URL bloqueada por anti-SSRF",
            };
          }
          if (!valUrl.esLoopbackPrueba && motorCap && capActiva) {
            const auth = await motorCap.autorizarOperacion(capActiva, {
              tipo: "http-dominio",
              url: valUrl.urlNormalizada,
              metodo: "GET",
            });
            if (!auth.permitido) {
              return {
                url: String(urlCruda),
                urlFinal: "about:blank",
                ok: false,
                titulo: "",
                refsCount: 0,
                ocultosBloqueados: 0,
                duracionMs: Date.now() - tTab,
                cookiesAisladas: true,
                motivo: `capacidad WIT/seL4 rechazó URL: ${auth.motivo}`,
              };
            }
          }

          // Sonda pre-vuelo de redirecciones HTTP (anti-SSRF redirect defense)
          try {
            let urlSonda = valUrl.urlNormalizada;
            for (let salto = 0; salto < 3; salto++) {
              const ac = new AbortController();
              const tS = setTimeout(() => ac.abort(), 1500);
              let resp: Response;
              try {
                resp = await fetch(urlSonda, { method: "HEAD", redirect: "manual", signal: ac.signal });
              } finally {
                clearTimeout(tS);
              }
              if (resp.status >= 300 && resp.status < 400) {
                const loc = resp.headers.get("location");
                if (!loc) break;
                const dest = new URL(loc, urlSonda).toString();
                const valRedir = await validarUrlNavegacionCdp(dest, {
                  permitirLoopbackPruebas,
                  resolverDns,
                  usarDnsSistema,
                });
                if (!valRedir.permitida || !valRedir.urlNormalizada) {
                  return {
                    url: String(urlCruda),
                    urlFinal: "about:blank",
                    ok: false,
                    titulo: "",
                    refsCount: 0,
                    ocultosBloqueados: 0,
                    duracionMs: Date.now() - tTab,
                    cookiesAisladas: true,
                    motivo: `redirección bloqueada por anti-SSRF: ${valRedir.motivo ?? dest}`,
                  };
                }
                urlSonda = valRedir.urlNormalizada;
                continue;
              }
              break;
            }
          } catch {
            // `Network.setBlockedURLs` + validación post-carga siguen activos
          }

          let browserContextId: string | null = null;
          let targetId: string | null = null;

          try {
            const ctxRes = await cliBrowser.enviar("Target.createBrowserContext", { disposeOnDetach: true }, timeoutUrl);
            browserContextId = String(ctxRes.browserContextId ?? "");
            if (!browserContextId) throw new Error("Chrome no devolvió browserContextId");
            contextosCreados += 1;

            const tgtRes = await cliBrowser.enviar(
              "Target.createTarget",
              { url: "about:blank", browserContextId },
              timeoutUrl,
            );
            targetId = String(tgtRes.targetId ?? "");
            if (!targetId) throw new Error("Chrome no devolvió targetId");

            const attRes = await cliBrowser.enviar(
              "Target.attachToTarget",
              { targetId, flatten: true },
              timeoutUrl,
            );
            const sessionId = String(attRes.sessionId ?? "");
            if (!sessionId) throw new Error("Chrome no devolvió sessionId aplanado");

            await cliBrowser.enviar("Page.enable", {}, timeoutUrl, sessionId);
            await cliBrowser.enviar("DOM.enable", {}, timeoutUrl, sessionId);
            await cliBrowser.enviar("Runtime.enable", {}, timeoutUrl, sessionId);
            await cliBrowser.enviar("Accessibility.enable", {}, timeoutUrl, sessionId);
            await cliBrowser.enviar("Network.enable", {}, timeoutUrl, sessionId).catch(() => {});
            await cliBrowser
              .enviar("Network.setBlockedURLs", { urls: patronesRed }, timeoutUrl, sessionId)
              .catch(() => {});

            const cargaPromise = cliBrowser
              .esperarEvento("Page.loadEventFired", Math.min(timeoutUrl, 8000), sessionId)
              .catch(() => ({}));
            const navRes = await cliBrowser.enviar(
              "Page.navigate",
              { url: valUrl.urlNormalizada },
              timeoutUrl,
              sessionId,
            );
            if (typeof navRes.errorText === "string" && navRes.errorText) {
              return {
                url: String(urlCruda),
                urlFinal: "about:blank",
                ok: false,
                titulo: "",
                refsCount: 0,
                ocultosBloqueados: 0,
                duracionMs: Date.now() - tTab,
                cookiesAisladas: true,
                motivo: `error de navegación Chrome: ${navRes.errorText}`,
              };
            }
            await cargaPromise;

            const metaEval = await cliBrowser.enviar(
              "Runtime.evaluate",
              {
                expression: "({ url: window.location.href, titulo: document.title || '' })",
                returnByValue: true,
              },
              timeoutUrl,
              sessionId,
            );
            const metaVal = (metaEval.result as { value?: { url?: string; titulo?: string } } | undefined)?.value;
            const urlFinal = typeof metaVal?.url === "string" ? metaVal.url : valUrl.urlNormalizada;

            const valFinal = await validarUrlNavegacionCdp(urlFinal, {
              permitirLoopbackPruebas,
              resolverDns,
              usarDnsSistema,
            });
            if (!valFinal.permitida || !valFinal.urlNormalizada) {
              await cliBrowser.enviar("Page.navigate", { url: "about:blank" }, 2000, sessionId).catch(() => {});
              return {
                url: String(urlCruda),
                urlFinal: "about:blank",
                ok: false,
                titulo: "",
                refsCount: 0,
                ocultosBloqueados: 0,
                duracionMs: Date.now() - tTab,
                cookiesAisladas: true,
                motivo: `redirección final bloqueada por anti-SSRF: ${valFinal.motivo}`,
              };
            }
            if (!valFinal.esLoopbackPrueba && motorCap && capActiva) {
              const authFin = await motorCap.autorizarOperacion(capActiva, {
                tipo: "http-dominio",
                url: valFinal.urlNormalizada,
                metodo: "GET",
              });
              if (!authFin.permitido) {
                await cliBrowser.enviar("Page.navigate", { url: "about:blank" }, 2000, sessionId).catch(() => {});
                return {
                  url: String(urlCruda),
                  urlFinal: "about:blank",
                  ok: false,
                  titulo: "",
                  refsCount: 0,
                  ocultosBloqueados: 0,
                  duracionMs: Date.now() - tTab,
                  cookiesAisladas: true,
                  motivo: `redirección final fuera de capacidad WIT/seL4: ${authFin.motivo}`,
                };
              }
            }

            const ext = await extraerArbolRefsEnClienteCdp({
              cliente: cliBrowser,
              sessionId,
              urlReal: valFinal.urlNormalizada,
              tituloFallback: String(metaVal?.titulo ?? ""),
              esPaginaLoopbackPrueba: Boolean(valFinal.esLoopbackPrueba),
              techoTokens: opciones.techoTokens ?? 1200,
              resolverDns,
              usarDnsSistema,
              ahora,
            });

            return {
              url: String(urlCruda),
              urlFinal: valFinal.urlNormalizada,
              ok: true,
              titulo: ext.tituloDom,
              refsCount: ext.snapshot.referencias.length,
              ocultosBloqueados: ext.snapshot.metricas.nodosOcultosDescartados,
              duracionMs: Date.now() - tTab,
              cookiesAisladas: true,
              snapshot: ext.snapshot,
            };
          } catch (err) {
            return {
              url: String(urlCruda),
              urlFinal: "about:blank",
              ok: false,
              titulo: "",
              refsCount: 0,
              ocultosBloqueados: 0,
              duracionMs: Date.now() - tTab,
              cookiesAisladas: true,
              motivo: redactarSecretosEcosistema((err as Error).message),
            };
          } finally {
            if (targetId) {
              await cliBrowser.enviar("Target.closeTarget", { targetId }, 3000).catch(() => {});
            }
            if (browserContextId) {
              await cliBrowser.enviar("Target.disposeBrowserContext", { browserContextId }, 3000).catch(() => {});
            }
          }
        }),
      );

      return {
        ok: resultados.some((r) => r.ok),
        contextosAislados: contextosCreados,
        modoTurbo,
        duracionTotalMs: Date.now() - tInicio,
        resultados,
      };
    } finally {
      cliBrowser.cerrar();
      if (sesionPropia) {
        await sesionPropia.cerrar();
      }
    }
  }
}

// =====================================================================================================================
// 4. Set-of-Mark (`SoM`) Visual Grounding con Cajas Reales (`generarSetOfMarkCdp`)
// =====================================================================================================================

export interface CajaSetOfMark {
  readonly ref: string;
  readonly rol: string;
  readonly nombre: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly destructiva: boolean;
  readonly sensible: boolean;
}

export interface ResultadoSetOfMarkCdp {
  readonly ok: boolean;
  readonly url: string;
  readonly titulo: string;
  readonly snapshotId?: string;
  readonly cajas: readonly CajaSetOfMark[];
  readonly anchoViewport: number;
  readonly altoViewport: number;
  readonly capturaBase64?: string;
  readonly capturaSha256?: string;
  readonly overlaySvgSeguro: string;
  readonly ocultosBloqueados: number;
  readonly compresionPct: number;
  readonly selloSha256?: string;
  readonly motivo?: string;
}

function construirOverlaySvgSeguro(
  cajas: readonly CajaSetOfMark[],
  anchoViewport: number,
  altoViewport: number,
): string {
  const w = Math.max(1, Math.min(8192, Math.round(anchoViewport)));
  const h = Math.max(1, Math.min(8192, Math.round(altoViewport)));
  const elementos = cajas.map((c) => {
    const stroke = c.destructiva ? "#dc2626" : c.sensible ? "#64748b" : "#d97706";
    const fillBadge = c.destructiva ? "#dc2626" : c.sensible ? "#475569" : "#1e293b";
    const dash = c.sensible ? ' stroke-dasharray="4 3"' : "";
    const bx = Math.max(0, Math.min(w - 1, Math.round(c.x)));
    const by = Math.max(0, Math.min(h - 1, Math.round(c.y)));
    const bw = Math.max(1, Math.min(w, Math.round(c.width)));
    const bh = Math.max(1, Math.min(h, Math.round(c.height)));
    const badgeY = Math.max(0, by - 16);
    const labelRef = escaparXml(c.ref);
    const labelTitle = escaparXml(`${c.ref} [${c.rol}] ${c.nombre.slice(0, 60)}`);
    const badgeW = Math.max(26, labelRef.length * 7 + 8);
    return (
      `<g data-ref="${labelRef}">` +
      `<title>${labelTitle}</title>` +
      `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="none" stroke="${stroke}" stroke-width="2"${dash} rx="3" />` +
      `<rect x="${bx}" y="${badgeY}" width="${badgeW}" height="16" fill="${fillBadge}" rx="3" />` +
      `<text x="${bx + 4}" y="${badgeY + 12}" fill="#ffffff" font-family="monospace" font-size="11" font-weight="600">${labelRef}</text>` +
      `</g>`
    );
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Set-of-Mark Esme">${elementos.join("")}</svg>`;
}

/**
 * Genera Visual Grounding Set-of-Mark (`SoM`) usando `DOM.getBoxModel` real en Chrome 158
 * sin inyectar ni mutar nada en el DOM de la página.
 */
export async function generarSetOfMarkCdp(
  sesion: SesionCdpReal,
  opciones: {
    readonly incluirCaptura?: boolean;
    readonly refrescarSnapshot?: boolean;
    readonly techoTokens?: number;
  } = {},
): Promise<ResultadoSetOfMarkCdp> {
  const est = sesion.estado();
  if (!est.activa) {
    return {
      ok: false,
      url: est.urlActual,
      titulo: est.tituloActual,
      cajas: [],
      anchoViewport: 1280,
      altoViewport: 800,
      overlaySvgSeguro: construirOverlaySvgSeguro([], 1280, 800),
      ocultosBloqueados: 0,
      compresionPct: 0,
      motivo: "sesión CDP cerrada",
    };
  }
  if (sesion.estaDirectLawActiva()) {
    return {
      ok: false,
      url: est.urlActual,
      titulo: est.tituloActual,
      cajas: [],
      anchoViewport: 1280,
      altoViewport: 800,
      overlaySvgSeguro: construirOverlaySvgSeguro([], 1280, 800),
      ocultosBloqueados: 0,
      compresionPct: 0,
      motivo: "Direct Law activa: Set-of-Mark bloqueado",
    };
  }
  if (est.pausadaPorTraspaso) {
    return {
      ok: false,
      url: est.urlActual,
      titulo: est.tituloActual,
      cajas: [],
      anchoViewport: 1280,
      altoViewport: 800,
      overlaySvgSeguro: construirOverlaySvgSeguro([], 1280, 800),
      ocultosBloqueados: 0,
      compresionPct: 0,
      motivo: `sesión pausada por traspaso humano (${est.motivoTraspasoActual ?? "control-humano"}): Set-of-Mark y captura bloqueados`,
    };
  }

  let snap = sesion.obtenerUltimoSnapshot();
  let compresionHtmlRatio: number | undefined;
  if (!snap || opciones.refrescarSnapshot) {
    const ext = await sesion.extraerArbolRefs({ techoTokens: opciones.techoTokens });
    if (!ext.ok || !ext.snapshot) {
      return {
        ok: false,
        url: est.urlActual,
        titulo: est.tituloActual,
        cajas: [],
        anchoViewport: 1280,
        altoViewport: 800,
        overlaySvgSeguro: construirOverlaySvgSeguro([], 1280, 800),
        ocultosBloqueados: 0,
        compresionPct: 0,
        motivo: ext.motivo ?? "no se pudo extraer árbol AX para Set-of-Mark",
      };
    }
    snap = ext.snapshot;
    compresionHtmlRatio = ext.compresionHtmlReal?.ratioCompresionHtml;
  }

  const verSnap = verificarSelloSnapshotRefs(snap);
  if (!verSnap.valido) {
    return {
      ok: false,
      url: est.urlActual,
      titulo: est.tituloActual,
      cajas: [],
      anchoViewport: 1280,
      altoViewport: 800,
      overlaySvgSeguro: construirOverlaySvgSeguro([], 1280, 800),
      ocultosBloqueados: 0,
      compresionPct: 0,
      motivo: `snapshot inválido: ${verSnap.motivo}`,
    };
  }

  const vp = await sesion.obtenerDimensionesViewport();
  const cajas: CajaSetOfMark[] = [];

  for (const r of snap.referencias) {
    const box = await sesion.obtenerCajaDomPorRef(r.ref);
    if (!box || box.width <= 0 || box.height <= 0) continue;
    // Descartar cajas totalmente fuera del viewport visible y recortar intersección visible
    const x0 = Math.max(0, box.x);
    const y0 = Math.max(0, box.y);
    const x1 = Math.min(vp.ancho, box.x + box.width);
    const y1 = Math.min(vp.alto, box.y + box.height);
    const wVis = Math.round(x1 - x0);
    const hVis = Math.round(y1 - y0);
    if (wVis <= 0 || hVis <= 0) continue;
    cajas.push({
      ref: r.ref,
      rol: r.rol,
      nombre: r.nombre,
      x: Math.round(x0),
      y: Math.round(y0),
      width: wVis,
      height: hVis,
      destructiva: r.irreversible,
      sensible: r.sensible,
    });
  }

  const overlaySvgSeguro = construirOverlaySvgSeguro(cajas, vp.ancho, vp.alto);
  let capturaBase64: string | undefined;
  let capturaSha256: string | undefined;
  if (opciones.incluirCaptura !== false) {
    const cap = await sesion.capturarPantalla();
    if (!cap.ok || !cap.base64) {
      return {
        ok: false,
        url: est.urlActual,
        titulo: snap.titulo,
        snapshotId: snap.snapshotId,
        cajas,
        anchoViewport: vp.ancho,
        altoViewport: vp.alto,
        overlaySvgSeguro,
        ocultosBloqueados: snap.metricas.nodosOcultosDescartados,
        compresionPct: 0,
        motivo: `falló captura PNG de Set-of-Mark: ${cap.motivo}`,
      };
    }
    capturaBase64 = cap.base64;
    capturaSha256 = cap.sha256;
  }

  const ratioBase = compresionHtmlRatio ?? snap.metricas.ratioCompresion;
  const compresionPct = ratioBase > 1
    ? Number(Math.min(99.9, Math.max(0, (1 - 1 / ratioBase) * 100)).toFixed(1))
    : 0;

  const cuerpoSello = {
    url: est.urlActual,
    titulo: snap.titulo,
    snapshotId: snap.snapshotId,
    cajas,
    anchoViewport: vp.ancho,
    altoViewport: vp.alto,
    ...(capturaSha256 ? { capturaSha256 } : {}),
    ocultosBloqueados: snap.metricas.nodosOcultosDescartados,
    compresionPct,
  };

  return {
    ok: true,
    url: est.urlActual,
    titulo: snap.titulo,
    snapshotId: snap.snapshotId,
    cajas,
    anchoViewport: vp.ancho,
    altoViewport: vp.alto,
    ...(capturaBase64 ? { capturaBase64 } : {}),
    ...(capturaSha256 ? { capturaSha256 } : {}),
    overlaySvgSeguro,
    ocultosBloqueados: snap.metricas.nodosOcultosDescartados,
    compresionPct,
    selloSha256: sha256Hex(jsonCanonico(cuerpoSello)),
  };
}

// =====================================================================================================================
// 5. Espera Inteligente de Estabilidad (`esperarEstabilidadCdp`) + Telemetría Saneada (`obtenerTelemetriaPagina`)
// =====================================================================================================================

export interface ResultadoEstabilidadCdp {
  readonly ok: boolean;
  readonly estable: boolean;
  readonly duracionMs: number;
  readonly solicitudesPendientes: number;
  readonly readyState: string;
  readonly muestrasEstables: number;
  readonly motivo?: string;
}

/**
 * Espera inteligente basada en estabilidad real de red (`solicitudesEnVuelo === 0`) y firma DOM
 * (`readyState === "complete"`, conteo de nodos y longitud de texto estables durante `ventanaSilencioMs`),
 * sin `sleep()` fijos ciegos.
 */
export async function esperarEstabilidadCdp(
  sesion: SesionCdpReal,
  opciones: { readonly timeoutMs?: number; readonly ventanaSilencioMs?: number } = {},
): Promise<ResultadoEstabilidadCdp> {
  const t0 = Date.now();
  const estIni = sesion.estado();
  if (!estIni.activa || estIni.pausadaPorTraspaso || sesion.estaDirectLawActiva()) {
    return {
      ok: false,
      estable: false,
      duracionMs: 0,
      solicitudesPendientes: 0,
      readyState: estIni.activa ? "blocked" : "closed",
      muestrasEstables: 0,
      motivo: sesion.estaDirectLawActiva()
        ? "Direct Law activa: espera de estabilidad bloqueada"
        : estIni.pausadaPorTraspaso
          ? "sesión pausada por traspaso humano: espera de estabilidad bloqueada"
          : "sesión CDP cerrada",
    };
  }

  const timeoutMs = Math.max(100, Math.min(15_000, Math.floor(opciones.timeoutMs ?? 4000)));
  const ventanaSilencioMs = Math.max(50, Math.min(2000, Math.floor(opciones.ventanaSilencioMs ?? 200)));
  const intervaloMs = Math.min(60, Math.max(25, Math.floor(ventanaSilencioMs / 3)));

  let firmaPrevia = "";
  let inicioSilencio: number | null = null;
  let muestrasEstables = 0;
  let ultimoReady = "loading";
  let ultimasPendientes = 0;

  while (Date.now() - t0 < timeoutMs) {
    const tel = sesion.obtenerTelemetriaPagina();
    const dom = await sesion.obtenerFirmaEstabilidadDom();
    ultimoReady = dom.readyState;
    ultimasPendientes = tel.solicitudesEnVuelo;
    const firmaActual = `${dom.readyState}:${dom.elementos}:${dom.longitudTexto}`;

    if (dom.readyState === "complete" && tel.solicitudesEnVuelo === 0 && firmaActual === firmaPrevia) {
      muestrasEstables += 1;
      if (inicioSilencio === null) inicioSilencio = Date.now();
      if (Date.now() - inicioSilencio >= ventanaSilencioMs) {
        return {
          ok: true,
          estable: true,
          duracionMs: Date.now() - t0,
          solicitudesPendientes: 0,
          readyState: ultimoReady,
          muestrasEstables,
        };
      }
    } else {
      firmaPrevia = firmaActual;
      inicioSilencio = dom.readyState === "complete" && tel.solicitudesEnVuelo === 0 ? Date.now() : null;
      muestrasEstables = inicioSilencio !== null ? 1 : 0;
    }

    await new Promise<void>((r) => setTimeout(r, intervaloMs));
  }

  return {
    ok: true,
    estable: false,
    duracionMs: Date.now() - t0,
    solicitudesPendientes: ultimasPendientes,
    readyState: ultimoReady,
    muestrasEstables,
    motivo: `timeout de estabilidad (${timeoutMs} ms)`,
  };
}

/** Devuelve telemetría saneada de la página activa (errores de consola, excepciones y fallos HTTP >= 400, 0 secretos/headers Auth). */
export function obtenerTelemetriaPagina(sesion: SesionCdpReal): TelemetriaPaginaCdp {
  return sesion.obtenerTelemetriaPagina();
}
