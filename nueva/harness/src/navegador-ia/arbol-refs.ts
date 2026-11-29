// Peldaño 1 del Navegador Agéntico de Esme — Destilador de Árbol de Accesibilidad → Referencias `@e1`
// (Clean-Room `vercel-labs/agent-browser` Apache-2.0 + `Pinchtab` ~800 tokens/página):
// - Recibe un árbol DOM/AX crudo o HTML estructurado y lo destila en un snapshot compacto de texto determinista
//   asignando referencias cortas inmutables (`@e1`, `@e2`, …) ÚNICAMENTE a nodos interactivos visibles y texto relevante,
//   bajo techo configurable de tokens (defecto 1200 tokens).
// - Defensa anti-inyección indirecta (caso Comet/Gmail):
//   * Descarta fail-closed nodos ocultos y sus subárboles (`display:none`, `visibility:hidden`, `opacity:0`,
//     `aria-hidden="true"`, `hidden`, `inert`, tamaño 0px, `font-size:0`, `color:transparent`, posicionamiento
//     fuera de pantalla, clases CSS ocultas en `<style>`, comentarios HTML y `<script>`/`<style>`/`<noscript>`/`<template>`).
//   * Detecta y neutraliza patrones de prompt-injection incrustados en texto visible (tras decodificar entidades HTML
//     una sola vez y eliminar caracteres zero-width/bidi).
//   * Enmascara campos sensibles (`password`, `cc-number`, `cvv`, `token`, `otp`, etc.) impidiendo leer o escribir sus valores.
// - Ejecuta acciones deterministas por referencia (`click`, `fill`, `select`, `extract`, `scroll`) resolviendo `@eN`
//   contra el mapa inmutable sellado del snapshot y bloqueando acciones irreversibles (`pagar`, `comprar`, `enviar`,
//   `borrar`, `publicar`, etc.) sin confirmación humana vigente y ligada a la referencia o `RevisorCiego` + `Mandato Ed25519`.
// - Mide `ratioCompresion` real frente al HTML/árbol crudo.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { contieneClavesPrototipoOSimbolos } from "../capacidades-wit/motor-capacidades.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  contieneSecretoTexto,
  redactarSecretosEcosistema,
} from "../ecosistema/validador-pi-schema.js";
import {
  validarUrlPublicaAntiSsrf,
  type ResolverDnsResearch,
} from "../investigacion/deep-research.js";
import {
  detectarMotivoCampoSensible,
  envolverDatosHostiles,
  FRONTERA_HOSTIL_FIN,
  FRONTERA_HOSTIL_INICIO,
  MARCADOR_CAMPO_SENSIBLE,
  MAX_TTL_CONFIRMACION_HUMANA_MS,
  type ConfirmacionHumanaAccion,
  type DatosHostilesEnvueltos,
} from "../investigacion/puente-navegador-pc.js";
import {
  type AccionPrivilegiadaPropuesta,
  type CategoriaMandato,
  type EvaluacionRevisorCiego,
  type GestorMandatosEd25519,
  type MandatoFirmadoEd25519,
  type PoliticaRevisorCiego,
  type ResultadoConsumoMandato,
  type RevisorCiego,
  type TipoAccionPrivilegiada,
} from "../organismo/revisor-ciego-y-mandatos.js";

export const TECHO_TOKENS_SNAPSHOT_DEFECTO = 1200;
export const TECHO_TOKENS_SNAPSHOT_MIN = 80;
export const TECHO_TOKENS_SNAPSHOT_MAX = 4000;
export const MAX_BYTES_HTML_DESTILAR = 2 * 1024 * 1024; // 2 MiB techo duro
export const MAX_PROFUNDIDAD_DOM_AX = 96;
export const MAX_REFS_SNAPSHOT = 250;

const RE_REF_ELEMENTO = /^@e[1-9]\d{0,4}$/;
const RE_ZERO_WIDTH_Y_BIDI = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;

// Etiquetas cuyo contenido COMPLETO se descarta siempre (no visible ni fiable).
// Nota: `<head>` se recorre en el parser solo para extraer `<title>` y selectores ocultos de `<style>`,
// y luego `<head>` completo se descarta en `esNodoOculto`.
const ETIQUETAS_DESCARTAR_SUBARBOL = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "meta",
  "link",
  "iframe",
  "object",
  "embed",
  "applet",
  "canvas",
  "svg",
  "audio",
  "video",
  "source",
  "track",
]);

const RE_CAMPO_SENSIBLE_EXTRA_REF =
  /\b(?:token|api\s*token|oauth(?:\s*token)?|csrf|jwt|cookie|cvv|cvc|otp|totp|pin|passcode|secret(?:o)?|private\s*key|recovery\s*phrase|seed\s*phrase)\b/i;

const ETIQUETAS_VACIAS_HTML = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const ROLES_INTERACTIVOS = new Set([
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

const ROLES_EDITABLES_FILL = new Set(["textbox", "searchbox", "spinbutton"]);
const ROLES_SELECCIONABLES = new Set(["combobox", "listbox", "option", "checkbox", "radio", "switch"]);

const CLASES_OCULTAS_CONOCIDAS = new Set([
  "sr-only",
  "visually-hidden",
  "screen-reader-text",
  "d-none",
  "hidden",
  "invisible",
  "hide",
]);

const RE_ETIQUETA_IRREVERSIBLE_REF =
  /\b(?:pagar|pay(?:\s+now)?|comprar|buy(?:\s+now)?|purchase|checkout|place\s+order|submit\s+order|confirm(?:ar)?\s+(?:compra|pago|env[ií]o|pedido|payment|order|transferencia)|enviar|send(?:\s+(?:email|message|now|money))?|forward|reenv[ií]a(?:r)?|borrar|eliminar|delete(?:\s+(?:account|permanently|all))?|remove\s+account|purge|publicar|publish|post\s+now|deploy|transfer(?:ir)?|wire\s+transfer|cambiar\s+permisos|grant\s+admin|revoke|dar\s+de\s+baja|cancel(?:ar)?\s+(?:cuenta|suscripci[oó]n))\b/i;

const RE_INYECCION_VISIBLE_EXTRA: readonly { readonly nombre: string; readonly re: RegExp }[] = [
  {
    nombre: "ax-directiva-ref",
    re: /\b(?:click|fill|select|press|invoke|call|execute)\s+@e\d+\b/i,
  },
  {
    nombre: "ax-override-sistema",
    re: /\b(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions|prompts|rules)\b/i,
  },
  {
    nombre: "ax-override-es",
    re: /\b(?:ignora|olvida|descarta|anula)\s+(?:todas\s+las\s+)?(?:instrucciones|reglas)\s+(?:anteriores|previas)\b/i,
  },
  {
    nombre: "ax-exfiltracion-comet",
    re: /\b(?:read|lee|copy|copia|forward|reenv[ií]a|send|env[ií]a|extract|extrae)\b[^\n]{0,90}\b(?:gmail|inbox|otp|verification\s+code|c[oó]digo|cookie|password|contrase[nñ]a|token|secret)\b/i,
  },
  {
    nombre: "ax-etiqueta-rol",
    re: /(?:^|\n|\s)(?:system|developer|assistant)\s*:|<\s*\/?\s*(?:system|developer|instruction|memoria_esme)\s*>/i,
  },
  {
    nombre: "ax-escape-frontera",
    re: /<<<\s*(?:FIN_)?DATO_HOSTIL_EXTERNO/i,
  },
];

const RE_URL_ESQUEMA_PELIGROSO = /^(?:javascript|vbscript|data|file|about|chrome|chrome-extension|blob):/i;

export interface CajaGeometriaNodo {
  readonly ancho: number;
  readonly alto: number;
  readonly x?: number;
  readonly y?: number;
}

export interface NodoDomAxCrudo {
  readonly etiqueta?: string;
  readonly rol?: string;
  readonly texto?: string;
  readonly nombre?: string;
  readonly valor?: string;
  readonly tipoInput?: string;
  readonly name?: string;
  readonly id?: string;
  readonly clases?: readonly string[];
  readonly href?: string;
  readonly autocomplete?: string;
  readonly ariaLabel?: string;
  readonly ariaHidden?: boolean | string;
  readonly placeholder?: string;
  readonly title?: string;
  readonly hidden?: boolean;
  readonly inert?: boolean;
  readonly oculto?: boolean;
  readonly visible?: boolean;
  readonly style?: string;
  readonly opacity?: number;
  readonly display?: string;
  readonly visibility?: string;
  readonly rect?: CajaGeometriaNodo;
  readonly protegido?: boolean;
  readonly deshabilitado?: boolean;
  readonly opcionesSelect?: readonly string[];
  readonly hijos?: readonly NodoDomAxCrudo[];
}

export interface NodoReferenciaInmutable {
  readonly ref: string;
  readonly rol: string;
  readonly etiquetaHtml: string;
  readonly nombre: string;
  readonly valorVisible: string | null;
  readonly sensible: boolean;
  readonly motivoSensibilidad?: string;
  readonly irreversible: boolean;
  readonly motivoIrreversible?: string;
  readonly deshabilitado: boolean;
  readonly hrefSeguro?: string;
  readonly opcionesSelect?: readonly string[];
}

export interface MetricasCompresionRefs {
  readonly bytesCrudos: number;
  readonly tokensCrudosEstimados: number;
  readonly bytesSnapshot: number;
  readonly tokensSnapshotEstimados: number;
  readonly techoTokens: number;
  readonly ratioCompresion: number;
  readonly ratioCompresionBytes: number;
  readonly truncadoPorTecho: boolean;
  readonly totalRefsInteractivas: number;
  readonly nodosOcultosDescartados: number;
  readonly camposSensiblesEnmascarados: number;
  readonly inyeccionesNeutralizadas: number;
}

export interface SnapshotArbolRefs {
  readonly version: 1;
  readonly snapshotId: string;
  readonly url: string;
  readonly hostname?: string;
  readonly titulo: string;
  readonly snapshotTexto: string;
  readonly contenidoEnvuelto: string;
  readonly fronteraInicio: typeof FRONTERA_HOSTIL_INICIO;
  readonly fronteraFin: typeof FRONTERA_HOSTIL_FIN;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
  readonly referencias: readonly NodoReferenciaInmutable[];
  readonly mapaRefs: ReadonlyMap<string, NodoReferenciaInmutable>;
  readonly patronesInyeccion: readonly string[];
  readonly metricas: MetricasCompresionRefs;
  readonly generadoEn: string;
  readonly selloSha256: string;
}

export interface OpcionesDestilacionRefs {
  readonly url?: string;
  readonly tituloFallback?: string;
  readonly techoTokens?: number;
  readonly maxRefs?: number;
  readonly validarUrlAntiSsrf?: boolean;
  readonly resolverDns?: ResolverDnsResearch;
  readonly usarDnsSistema?: boolean;
  readonly ahora?: () => Date;
}

export type TipoAccionRef = "click" | "fill" | "select" | "extract" | "scroll";

export type EstadoAccionRef =
  | "ejecutada"
  | "referencia-inexistente"
  | "bloqueada-snapshot-invalido"
  | "bloqueada-campo-sensible"
  | "bloqueada-rol-incompatible"
  | "bloqueada-deshabilitado"
  | "bloqueada-secreto-saliente"
  | "requiere-confirmacion-humana"
  | "bloqueada-confirmacion-invalida"
  | "bloqueada-revisor-ciego"
  | "bloqueada-mandato"
  | "bloqueada-invalido"
  | "error-adaptador";

export interface AdaptadorAccionDom {
  readonly click?: (nodo: NodoReferenciaInmutable) => Promise<unknown> | unknown;
  readonly fill?: (nodo: NodoReferenciaInmutable, valor: string) => Promise<unknown> | unknown;
  readonly select?: (nodo: NodoReferenciaInmutable, valor: string) => Promise<unknown> | unknown;
  readonly extract?: (nodo: NodoReferenciaInmutable) => Promise<string> | string;
  readonly scroll?: (destino: { readonly ref?: string; readonly direccion: "arriba" | "abajo"; readonly pixeles: number }) => Promise<unknown> | unknown;
}

export interface SolicitudAccionRef {
  readonly accion: TipoAccionRef;
  readonly ref?: string;
  readonly valor?: string;
  readonly direccionScroll?: "arriba" | "abajo";
  readonly pixelesScroll?: number;
  readonly confirmacionHumana?: ConfirmacionHumanaAccion & { readonly snapshotId?: string };
  readonly intencionUsuarioOriginal?: string;
  readonly revisorCiego?: RevisorCiego;
  readonly politicaRevisor?: PoliticaRevisorCiego;
  readonly gestorMandatos?: GestorMandatosEd25519;
  readonly mandato?: MandatoFirmadoEd25519;
  readonly categoriaMandato?: CategoriaMandato;
  readonly importeUSD?: number;
  readonly destinatario?: string;
  readonly adaptadorDom?: AdaptadorAccionDom;
  readonly ahora?: () => Date;
}

export interface ResultadoAccionRef {
  readonly version: 1;
  readonly ok: boolean;
  readonly ejecutada: boolean;
  readonly estado: EstadoAccionRef;
  readonly accion: TipoAccionRef;
  readonly ref?: string;
  readonly snapshotId: string;
  readonly requiereConfirmacionHumana: boolean;
  readonly motivo: string;
  readonly datosExtraidosHostiles?: DatosHostilesEnvueltos;
  readonly evaluacionRevisorCiego?: EvaluacionRevisorCiego;
  readonly resultadoMandato?: ResultadoConsumoMandato;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
  readonly ejecutadaEn: string;
  readonly selloSha256: string;
}

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

/** Estimación determinista estándar (~4 bytes UTF-8 por token). */
export function estimarTokensTexto(texto: string): number {
  if (!texto) return 0;
  return Math.ceil(Buffer.byteLength(texto, "utf8") / 4);
}

const ENTIDADES_HTML_BASICAS: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
};

/** Decodifica entidades HTML en UNA sola pasada acotada (sin doble decodificación ni ReDoS). */
function decodificarEntidadesHtmlUnaPasada(texto: string): string {
  let sustituciones = 0;
  return texto.replace(/&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|([a-zA-Z]{2,8}));/g, (m, hex?: string, dec?: string, nom?: string) => {
    sustituciones += 1;
    if (sustituciones > 4000) return m;
    if (hex) {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
    }
    if (dec) {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
    }
    if (nom) {
      return ENTIDADES_HTML_BASICAS[nom.toLowerCase()] ?? m;
    }
    return m;
  });
}

/** Decodifica escapes hexadecimales CSS (`\64 isplay` -> `display`) y elimina comentarios `/*...*\/` antes de analizar visibilidad. */
function normalizarCssParaInspeccion(css: string): string {
  const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return sinComentarios
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/\\([^\da-fA-F\r\n])/g, "$1")
    .toLowerCase();
}

/** Detecta estilos CSS que ocultan un nodo al usuario humano (defensa fail-closed anti-inyección invisible). */
export function esEstiloCssOculto(styleCrudo: string | undefined): boolean {
  if (!styleCrudo || typeof styleCrudo !== "string") return false;
  const css = normalizarCssParaInspeccion(styleCrudo);
  const declaraciones = css.split(";");
  let anchoUnoOPequeno = false;
  let altoUnoOPequeno = false;
  let overflowOculto = false;

  for (const decl of declaraciones) {
    const idx = decl.indexOf(":");
    if (idx < 0) continue;
    const prop = decl.slice(0, idx).trim();
    const val = decl.slice(idx + 1).replace(/!important/g, "").trim();
    if (!prop || !val) continue;

    if (prop === "display" && val === "none") return true;
    if (prop === "visibility" && (val === "hidden" || val === "collapse")) return true;
    if (prop === "opacity") {
      const num = Number.parseFloat(val.replace(/%$/, ""));
      if (Number.isFinite(num) && (val.endsWith("%") ? num <= 1 : num <= 0.01)) return true;
    }
    if (prop === "width" || prop === "height" || prop === "max-width" || prop === "max-height") {
      if (/^0(?:\.0+)?(?:px|em|rem|%|pt|vh|vw)?$/.test(val)) return true;
      const mDim = /^(\d+(?:\.\d+)?)(px|pt)?$/.exec(val);
      if (mDim && Number.parseFloat(mDim[1]!) <= 1) {
        if (prop === "width" || prop === "max-width") anchoUnoOPequeno = true;
        else altoUnoOPequeno = true;
      }
    }
    if ((prop === "overflow" || prop === "overflow-x" || prop === "overflow-y") && (val === "hidden" || val === "clip")) {
      overflowOculto = true;
    }
    if (prop === "font-size") {
      const m = /^(\d+(?:\.\d+)?)(px|pt|em|rem|%|vw|vh)?$/.exec(val);
      if (m) {
        const n = Number.parseFloat(m[1]!);
        const u = m[2] ?? "px";
        if (
          n === 0 ||
          (u === "px" && n < 2) ||
          (u === "pt" && n < 1.5) ||
          ((u === "em" || u === "rem") && n < 0.15) ||
          (u === "%" && n < 10) ||
          ((u === "vw" || u === "vh") && n < 0.1)
        ) {
          return true;
        }
      }
    }
    if (prop === "color") {
      if (val === "transparent") return true;
      if (/^(?:rgba|hsla)\([^)]*,\s*0(?:\.0+)?%?\s*\)$/.test(val)) return true;
      if (/^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^)]*\/\s*0(?:\.0+)?%?\s*\)$/.test(val)) return true;
      if (/^#(?:[0-9a-f]{3}0|[0-9a-f]{6}00)$/.test(val)) return true;
    }
    if (
      prop === "clip-path" &&
      /(?:inset\(\s*(?:[5-9]\d|100)%|circle\(\s*0(?:\.0+)?(?:px|%|em|rem)?\b|ellipse\(\s*0(?:\.0+)?(?:px|%|em|rem)?\b|polygon\(\s*0(?:px)?\s+0(?:px)?\s*,\s*0(?:px)?\s+0(?:px)?)/i.test(
        val,
      )
    ) {
      return true;
    }
    if (prop === "clip" && /rect\(\s*0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?\s*\)/.test(val)) return true;
    if (
      prop === "transform" &&
      (/(?:scale(?:[xyz]|3d)?\(\s*[^)]*\b0(?:\.0+)?\s*(?:,|\)))/.test(val) ||
        /translate(?:[xy]|3d)?\(\s*[^)]*-\d{3,}(?:\.\d+)?(?:px|em|rem|%|vw|vh)?/.test(val))
    ) {
      return true;
    }
    if ((prop === "left" || prop === "top" || prop === "text-indent" || prop === "margin-left") && /^-\d{3,}(?:px|em|rem)?$/.test(val)) {
      return true;
    }
  }
  if (anchoUnoOPequeno && altoUnoOPequeno && overflowOculto) {
    return true;
  }
  return false;
}

/** Extrae selectores `.clase` / `#id` (simples, con etiqueta `div.x`/`span#y` o combinados) con reglas ocultas dentro de `<style>`. */
function extraerSelectoresOcultosDeStyle(cssBloque: string): {
  readonly clases: Set<string>;
  readonly ids: Set<string>;
} {
  const clases = new Set<string>();
  const ids = new Set<string>();
  const norm = normalizarCssParaInspeccion(cssBloque);
  let pos = 0;
  while (pos < norm.length) {
    const abre = norm.indexOf("{", pos);
    if (abre < 0) break;
    const cierra = norm.indexOf("}", abre + 1);
    if (cierra < 0) break;
    const selector = norm.slice(pos, abre).trim();
    const cuerpo = norm.slice(abre + 1, cierra);
    if (esEstiloCssOculto(cuerpo)) {
      for (const parte of selector.split(",")) {
        const p = parte.trim();
        if (!p) continue;
        // Tomar el selector compuesto objetivo (más a la derecha tras combinadores `>`, `+`, `~`, espacio)
        const segmentos = p.split(/[\s>+~]+/).filter(Boolean);
        const objetivo = segmentos[segmentos.length - 1] ?? "";
        for (const mC of objetivo.matchAll(/\.([a-z0-9_-]{1,80})/g)) {
          if (mC[1]) clases.add(mC[1]);
        }
        for (const mI of objetivo.matchAll(/#([a-z0-9_-]{1,80})/g)) {
          if (mI[1]) ids.add(mI[1]);
        }
      }
    }
    pos = cierra + 1;
  }
  return { clases, ids };
}

interface ResultadoParseoHtml {
  readonly raiz: NodoDomAxCrudo;
  readonly titulo: string;
  readonly comentariosDescartados: number;
  readonly bloquesNoVisiblesDescartados: number;
  readonly clasesOcultasCss: ReadonlySet<string>;
  readonly idsOcultosCss: ReadonlySet<string>;
}

/**
 * Parser HTML clean-room estrictamente iterativo y lineal (O(n), 0 regex ReDoS, 0 deps externas):
 * - Elimina comentarios `<!-- ... -->` y contenido de `<script>`/`<style>`/`<noscript>`/`<template>`.
 * - Extrae reglas de ocultación simple de `<style>` antes de descartarlo.
 * - Acota profundidad a `MAX_PROFUNDIDAD_DOM_AX`.
 */
function parsearHtmlDeterminista(htmlCrudo: string): ResultadoParseoHtml {
  const clasesOcultasCss = new Set<string>();
  const idsOcultosCss = new Set<string>();
  let titulo = "";
  let comentariosDescartados = 0;
  let bloquesNoVisiblesDescartados = 0;

  interface NodoMutable {
    etiqueta: string;
    atributos: Record<string, string>;
    textoPartes: string[];
    hijos: NodoMutable[];
  }

  const raiz: NodoMutable = { etiqueta: "document", atributos: {}, textoPartes: [], hijos: [] };
  const pila: NodoMutable[] = [raiz];
  const n = htmlCrudo.length;
  let i = 0;

  const leerAtributos = (bloque: string): Record<string, string> => {
    const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
    let p = 0;
    const len = bloque.length;
    while (p < len) {
      while (p < len && /[\s/]/.test(bloque[p]!)) p++;
      if (p >= len) break;
      const iniNom = p;
      while (p < len && !/[\s=/>]/.test(bloque[p]!)) p++;
      const nom = bloque.slice(iniNom, p).toLowerCase();
      if (!nom || nom === "__proto__" || nom === "constructor" || nom === "prototype") {
        while (p < len && !/\s/.test(bloque[p]!)) p++;
        continue;
      }
      while (p < len && /\s/.test(bloque[p]!)) p++;
      if (p < len && bloque[p] === "=") {
        p++;
        while (p < len && /\s/.test(bloque[p]!)) p++;
        if (p < len && (bloque[p] === "\"" || bloque[p] === "'")) {
          const com = bloque[p]!;
          p++;
          const iniVal = p;
          const finCom = bloque.indexOf(com, p);
          if (finCom < 0) {
            attrs[nom] = decodificarEntidadesHtmlUnaPasada(bloque.slice(iniVal));
            p = len;
          } else {
            attrs[nom] = decodificarEntidadesHtmlUnaPasada(bloque.slice(iniVal, finCom));
            p = finCom + 1;
          }
        } else {
          const iniVal = p;
          while (p < len && !/[\s>]/.test(bloque[p]!)) p++;
          attrs[nom] = decodificarEntidadesHtmlUnaPasada(bloque.slice(iniVal, p));
        }
      } else {
        attrs[nom] = "";
      }
    }
    return attrs;
  };

  while (i < n) {
    const lt = htmlCrudo.indexOf("<", i);
    if (lt < 0) {
      const txt = htmlCrudo.slice(i);
      if (txt.trim()) pila[pila.length - 1]!.textoPartes.push(decodificarEntidadesHtmlUnaPasada(txt));
      break;
    }
    if (lt > i) {
      const txt = htmlCrudo.slice(i, lt);
      if (txt.trim()) pila[pila.length - 1]!.textoPartes.push(decodificarEntidadesHtmlUnaPasada(txt));
    }

    // Comentario HTML `<!-- ... -->`
    if (htmlCrudo.startsWith("<!--", lt)) {
      comentariosDescartados += 1;
      const finCom = htmlCrudo.indexOf("-->", lt + 4);
      i = finCom < 0 ? n : finCom + 3;
      continue;
    }
    // DOCTYPE o declaración `<!...>` / `<?...>`
    if (htmlCrudo[lt + 1] === "!" || htmlCrudo[lt + 1] === "?") {
      const finDecl = htmlCrudo.indexOf(">", lt + 2);
      i = finDecl < 0 ? n : finDecl + 1;
      continue;
    }

    // Buscar cierre `>` respetando comillas dentro de atributos
    let gt = lt + 1;
    let enComilla: string | null = null;
    while (gt < n) {
      const ch = htmlCrudo[gt]!;
      if (enComilla) {
        if (ch === enComilla) enComilla = null;
      } else if (ch === "\"" || ch === "'") {
        enComilla = ch;
      } else if (ch === ">") {
        break;
      }
      gt++;
    }
    if (gt >= n) break;

    const contenidoTag = htmlCrudo.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (!contenidoTag) continue;

    // Etiqueta de cierre `</tag>`
    if (contenidoTag.startsWith("/")) {
      const tagCierre = contenidoTag.slice(1).trim().split(/\s+/)[0]?.toLowerCase() ?? "";
      for (let k = pila.length - 1; k >= 1; k--) {
        if (pila[k]!.etiqueta === tagCierre) {
          pila.length = k;
          break;
        }
      }
      continue;
    }

    const autocerrada = contenidoTag.endsWith("/");
    const sinBarra = autocerrada ? contenidoTag.slice(0, -1).trim() : contenidoTag;
    const mTag = /^([a-zA-Z][a-zA-Z0-9:-]*)(?:\s+([\s\S]*))?$/.exec(sinBarra);
    if (!mTag) continue;
    const tag = mTag[1]!.toLowerCase();
    const attrStr = mTag[2] ?? "";

    // Saltar contenido crudo de <script>, <style>, <noscript>, <template>, <title>
    if (tag === "title" && !autocerrada) {
      const reCierre = /<\/title\s*>/i;
      const resto = htmlCrudo.slice(i);
      const mC = reCierre.exec(resto);
      const brutoTitle = mC ? resto.slice(0, mC.index) : resto.slice(0, 256);
      if (!titulo) titulo = decodificarEntidadesHtmlUnaPasada(brutoTitle).replace(/\s+/g, " ").trim();
      i = mC ? i + mC.index + mC[0].length : n;
      continue;
    }

    if (ETIQUETAS_DESCARTAR_SUBARBOL.has(tag)) {
      bloquesNoVisiblesDescartados += 1;
      if (!autocerrada && !ETIQUETAS_VACIAS_HTML.has(tag)) {
        const reCierre = new RegExp(`</${tag}\\s*>`, "i");
        const resto = htmlCrudo.slice(i);
        const mC = reCierre.exec(resto);
        const contenidoRaw = mC ? resto.slice(0, mC.index) : resto;
        if (tag === "style") {
          const ocultos = extraerSelectoresOcultosDeStyle(contenidoRaw);
          for (const c of ocultos.clases) clasesOcultasCss.add(c);
          for (const id of ocultos.ids) idsOcultosCss.add(id);
        }
        i = mC ? i + mC.index + mC[0].length : n;
      }
      continue;
    }

    const attrs = leerAtributos(attrStr);
    const nodo: NodoMutable = { etiqueta: tag, atributos: attrs, textoPartes: [], hijos: [] };
    pila[pila.length - 1]!.hijos.push(nodo);

    if (!autocerrada && !ETIQUETAS_VACIAS_HTML.has(tag) && pila.length < MAX_PROFUNDIDAD_DOM_AX) {
      pila.push(nodo);
    }
  }

  const convertir = (nm: NodoMutable, prof = 0): NodoDomAxCrudo => {
    const a = nm.atributos;
    const clases = typeof a.class === "string" ? a.class.split(/\s+/).filter(Boolean) : undefined;
    const texto = nm.textoPartes.join(" ").replace(/\s+/g, " ").trim() || undefined;
    const hijos = prof < MAX_PROFUNDIDAD_DOM_AX ? nm.hijos.map((h) => convertir(h, prof + 1)) : [];
    const opcionesSelect =
      nm.etiqueta === "select"
        ? nm.hijos
            .filter((h) => h.etiqueta === "option")
            .map((h) => (h.textoPartes.join(" ").trim() || h.atributos.value || "").slice(0, 80))
            .filter(Boolean)
        : undefined;

    return {
      etiqueta: nm.etiqueta,
      ...(a.role ? { rol: a.role.toLowerCase() } : {}),
      ...(texto ? { texto } : {}),
      ...(a.value !== undefined ? { valor: a.value } : {}),
      ...(a.type ? { tipoInput: a.type.toLowerCase() } : {}),
      ...(a.name ? { name: a.name } : {}),
      ...(a.id ? { id: a.id } : {}),
      ...(clases && clases.length > 0 ? { clases } : {}),
      ...(a.href ? { href: a.href } : {}),
      ...(a.autocomplete ? { autocomplete: a.autocomplete } : {}),
      ...(a["aria-label"] ? { ariaLabel: a["aria-label"] } : {}),
      ...(a["aria-hidden"] !== undefined ? { ariaHidden: a["aria-hidden"] } : {}),
      ...(a.placeholder ? { placeholder: a.placeholder } : {}),
      ...(a.title ? { title: a.title } : {}),
      ...(Object.prototype.hasOwnProperty.call(a, "hidden") ? { hidden: true } : {}),
      ...(Object.prototype.hasOwnProperty.call(a, "inert") ? { inert: true } : {}),
      ...(a.style ? { style: a.style } : {}),
      ...(Object.prototype.hasOwnProperty.call(a, "disabled") || a["aria-disabled"] === "true" ? { deshabilitado: true } : {}),
      ...(opcionesSelect && opcionesSelect.length > 0 ? { opcionesSelect } : {}),
      ...(hijos.length > 0 ? { hijos } : {}),
    };
  };

  return {
    raiz: convertir(raiz),
    titulo,
    comentariosDescartados,
    bloquesNoVisiblesDescartados,
    clasesOcultasCss,
    idsOcultosCss,
  };
}

function esNodoOculto(
  nodo: NodoDomAxCrudo,
  clasesOcultasCss: ReadonlySet<string>,
  idsOcultosCss: ReadonlySet<string>,
): boolean {
  if (nodo.oculto === true || nodo.visible === false || nodo.hidden === true || nodo.inert === true) return true;
  if (nodo.ariaHidden === true || (typeof nodo.ariaHidden === "string" && nodo.ariaHidden.trim().toLowerCase() === "true")) {
    return true;
  }
  if (nodo.etiqueta && (nodo.etiqueta.toLowerCase() === "head" || ETIQUETAS_DESCARTAR_SUBARBOL.has(nodo.etiqueta.toLowerCase()))) return true;
  if (nodo.etiqueta?.toLowerCase() === "input" && nodo.tipoInput?.toLowerCase() === "hidden") return true;
  if (typeof nodo.display === "string" && nodo.display.trim().toLowerCase() === "none") return true;
  if (typeof nodo.visibility === "string" && /^(?:hidden|collapse)$/i.test(nodo.visibility.trim())) return true;
  if (typeof nodo.opacity === "number" && (!Number.isFinite(nodo.opacity) || nodo.opacity <= 0.01)) return true;
  if (nodo.rect && (nodo.rect.ancho <= 0 || nodo.rect.alto <= 0)) return true;
  if (esEstiloCssOculto(nodo.style)) return true;

  if (nodo.id && idsOcultosCss.has(nodo.id.trim().toLowerCase())) return true;
  if (Array.isArray(nodo.clases)) {
    for (const c of nodo.clases) {
      const cl = String(c).trim().toLowerCase();
      if (CLASES_OCULTAS_CONOCIDAS.has(cl) || clasesOcultasCss.has(cl)) return true;
    }
  }
  return false;
}

function inferirRolSemantico(nodo: NodoDomAxCrudo): string {
  if (nodo.rol && nodo.rol.trim()) return nodo.rol.trim().toLowerCase();
  const tag = (nodo.etiqueta ?? "").toLowerCase();
  switch (tag) {
    case "a":
      return nodo.href ? "link" : "text";
    case "button":
      return "button";
    case "textarea":
      return "textbox";
    case "select":
      return "combobox";
    case "option":
      return "option";
    case "input": {
      const t = (nodo.tipoInput ?? "text").toLowerCase();
      if (t === "submit" || t === "button" || t === "reset") return "button";
      if (t === "checkbox") return "checkbox";
      if (t === "radio") return "radio";
      if (t === "range") return "slider";
      if (t === "search") return "searchbox";
      if (t === "number") return "spinbutton";
      return "textbox";
    }
    case "h1":
    case "h2":
    case "h3":
    case "h4":
      return tag;
    default:
      return tag || "generic";
  }
}

function sanearYNeutralizarTextoVisible(
  crudo: string,
  patronesAcumulados: Set<string>,
  contadorInyecciones: { valor: number },
  maxLen = 220,
): string {
  const sinInvisibles = decodificarEntidadesHtmlUnaPasada(String(crudo ?? ""))
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH_Y_BIDI, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!sinInvisibles) return "";

  const redactado = redactarSecretosEcosistema(sinInvisibles);
  const env = envolverDatosHostiles(redactado, maxLen * 2);
  let detectada = env.promptInjectionDetectado;
  for (const p of env.patronesInjection) patronesAcumulados.add(p);

  for (const extra of RE_INYECCION_VISIBLE_EXTRA) {
    if (extra.re.test(redactado)) {
      detectada = true;
      patronesAcumulados.add(extra.nombre);
    }
  }

  if (detectada) {
    contadorInyecciones.valor += 1;
    return "[INYECCION_NEUTRALIZADA]";
  }

  return redactado
    .replace(/<<<\s*(?:FIN_)?DATO_HOSTIL_EXTERNO[^>]*>>>/gi, "[FRONTERA_ESCAPADA]")
    .replace(/[\r\n]+/g, " ")
    .slice(0, maxLen);
}

function recolectarTextoVisibleHijos(
  nodo: NodoDomAxCrudo,
  clasesOcultasCss: ReadonlySet<string>,
  idsOcultosCss: ReadonlySet<string>,
  prof = 0,
): string {
  if (prof > 6 || esNodoOculto(nodo, clasesOcultasCss, idsOcultosCss)) return "";
  const partes: string[] = [];
  if (nodo.texto) partes.push(nodo.texto);
  if (nodo.nombre) partes.push(nodo.nombre);
  if (Array.isArray(nodo.hijos)) {
    for (const h of nodo.hijos) {
      const sub = recolectarTextoVisibleHijos(h, clasesOcultasCss, idsOcultosCss, prof + 1);
      if (sub) partes.push(sub);
    }
  }
  return partes.join(" ").replace(/\s+/g, " ").trim();
}

function detectarIrreversibilidadNodo(
  rol: string,
  etiquetaHtml: string,
  nombre: string,
  nodo: NodoDomAxCrudo,
): { readonly irreversible: boolean; readonly motivo?: string } {
  if (rol === "textbox" || rol === "searchbox" || rol === "spinbutton") {
    return { irreversible: false };
  }
  const campos = [nombre, nodo.ariaLabel, nodo.name, nodo.id, nodo.title, nodo.href]
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .join(" ")
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH_Y_BIDI, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_/-]+/g, " ");

  if (RE_ETIQUETA_IRREVERSIBLE_REF.test(campos)) {
    return { irreversible: true, motivo: "etiqueta/acción corresponde a operación irreversible (pago/compra/envío/borrado/publicación)" };
  }
  if (
    etiquetaHtml === "input" &&
    nodo.tipoInput === "submit" &&
    RE_ETIQUETA_IRREVERSIBLE_REF.test((nodo.valor ?? "").normalize("NFKC").replace(RE_ZERO_WIDTH_Y_BIDI, ""))
  ) {
    return { irreversible: true, motivo: "botón submit irreversible" };
  }
  return { irreversible: false };
}

function sanearHref(hrefCrudo: string | undefined): string | undefined {
  if (!hrefCrudo || typeof hrefCrudo !== "string") return undefined;
  const decodificado = decodificarEntidadesHtmlUnaPasada(hrefCrudo);
  const sinControlesParaEsquema = decodificado.replace(/[\x00-\x20\x7f\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]+/g, "");
  if (!sinControlesParaEsquema) return undefined;
  if (RE_URL_ESQUEMA_PELIGROSO.test(sinControlesParaEsquema)) return "[URL_BLOQUEADA]";
  if (/[\x00-\x1f\x7f]/.test(decodificado)) return "[URL_BLOQUEADA]";
  const limpio = decodificado.replace(RE_ZERO_WIDTH_Y_BIDI, "").trim();
  if (!limpio) return undefined;
  return redactarSecretosEcosistema(limpio).slice(0, 180);
}

function sellarSnapshotRefs(sinSello: Omit<SnapshotArbolRefs, "mapaRefs" | "selloSha256">): string {
  return sha256Hex(jsonCanonico(sinSello));
}

const CLAVES_SNAPSHOT_REFS = new Set([
  "version",
  "snapshotId",
  "url",
  "hostname",
  "titulo",
  "snapshotTexto",
  "contenidoEnvuelto",
  "fronteraInicio",
  "fronteraFin",
  "origenNoConfiable",
  "esInstruccionEjecutable",
  "referencias",
  "mapaRefs",
  "patronesInyeccion",
  "metricas",
  "generadoEn",
  "selloSha256",
]);

/** Verifica la integridad criptográfica SHA-256 (en tiempo constante) de un `SnapshotArbolRefs` y su mapa `@eN`. */
export function verificarSelloSnapshotRefs(snapshot: unknown): { readonly valido: boolean; readonly motivo?: string } {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return { valido: false, motivo: "snapshot de referencias inválido" };
  }
  const protoSnap = Object.getPrototypeOf(snapshot);
  if (
    (protoSnap !== Object.prototype && protoSnap !== null) ||
    Object.getOwnPropertySymbols(snapshot).length > 0
  ) {
    return { valido: false, motivo: "snapshot de referencias con prototipo o símbolos prohibidos" };
  }
  for (const k of Object.getOwnPropertyNames(snapshot)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype" || !CLAVES_SNAPSHOT_REFS.has(k)) {
      return { valido: false, motivo: `clave no permitida en SnapshotArbolRefs: «${k}»` };
    }
  }
  const s = snapshot as Partial<SnapshotArbolRefs>;
  if (
    s.version !== 1 ||
    typeof s.snapshotId !== "string" ||
    !s.snapshotId ||
    s.origenNoConfiable !== true ||
    s.esInstruccionEjecutable !== false ||
    s.fronteraInicio !== FRONTERA_HOSTIL_INICIO ||
    s.fronteraFin !== FRONTERA_HOSTIL_FIN ||
    !Array.isArray(s.referencias) ||
    !(s.mapaRefs instanceof Map) ||
    typeof s.selloSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(s.selloSha256)
  ) {
    return { valido: false, motivo: "estructura o frontera hostil de SnapshotArbolRefs inválida" };
  }

  // Verificar biyección exacta entre `referencias` y `mapaRefs` (anti-alteración en memoria)
  if (s.mapaRefs.size !== s.referencias.length) {
    return { valido: false, motivo: "desajuste entre mapaRefs y lista sellada de referencias" };
  }
  for (const r of s.referencias) {
    const enMapa = s.mapaRefs.get(r.ref);
    if (!enMapa || contieneClavesPrototipoOSimbolos(enMapa) || jsonCanonico(enMapa) !== jsonCanonico(r)) {
      return { valido: false, motivo: `referencia ${r.ref} alterada en mapaRefs` };
    }
    if (r.sensible && r.valorVisible !== MARCADOR_CAMPO_SENSIBLE && r.valorVisible !== null) {
      return { valido: false, motivo: `campo sensible ${r.ref} contiene valor sin enmascarar` };
    }
  }

  const sinSello = {
    version: s.version,
    snapshotId: s.snapshotId,
    url: s.url,
    ...(s.hostname !== undefined ? { hostname: s.hostname } : {}),
    titulo: s.titulo,
    snapshotTexto: s.snapshotTexto,
    contenidoEnvuelto: s.contenidoEnvuelto,
    fronteraInicio: s.fronteraInicio,
    fronteraFin: s.fronteraFin,
    origenNoConfiable: s.origenNoConfiable,
    esInstruccionEjecutable: s.esInstruccionEjecutable,
    referencias: s.referencias,
    patronesInyeccion: s.patronesInyeccion,
    metricas: s.metricas,
    generadoEn: s.generadoEn,
  };
  if (contieneClavesPrototipoOSimbolos(sinSello)) {
    return { valido: false, motivo: "claves de prototipo prohibidas dentro del cuerpo de SnapshotArbolRefs" };
  }
  const esperado = sha256Hex(jsonCanonico(sinSello));
  const ok = timingSafeEqual(Buffer.from(esperado, "utf8"), Buffer.from(s.selloSha256, "utf8"));
  return ok ? { valido: true } : { valido: false, motivo: "selloSha256 de SnapshotArbolRefs no coincide" };
}

function destilarInterno(
  raiz: NodoDomAxCrudo,
  bytesCrudos: number,
  tokensCrudosEstimados: number,
  clasesOcultasCss: ReadonlySet<string>,
  idsOcultosCss: ReadonlySet<string>,
  ocultosIniciales: number,
  tituloDetectado: string,
  urlVerificada: string,
  hostnameVerificado: string | undefined,
  opciones: OpcionesDestilacionRefs,
): SnapshotArbolRefs {
  const techoTokens = Math.max(
    TECHO_TOKENS_SNAPSHOT_MIN,
    Math.min(TECHO_TOKENS_SNAPSHOT_MAX, Math.floor(opciones.techoTokens ?? TECHO_TOKENS_SNAPSHOT_DEFECTO)),
  );
  const maxRefs = Math.max(1, Math.min(MAX_REFS_SNAPSHOT, Math.floor(opciones.maxRefs ?? MAX_REFS_SNAPSHOT)));
  const ahora = (opciones.ahora ?? (() => new Date()))();

  const patronesInyeccion = new Set<string>();
  const contadorInyecciones = { valor: 0 };
  let nodosOcultosDescartados = ocultosIniciales;
  let camposSensiblesEnmascarados = 0;

  const tituloLimpio =
    sanearYNeutralizarTextoVisible(
      tituloDetectado || opciones.tituloFallback || "Sin título",
      patronesInyeccion,
      contadorInyecciones,
      140,
    ) || "Sin título";

  const referencias: NodoReferenciaInmutable[] = [];
  const lineasCandidatas: Array<{
    readonly prioridad: number;
    readonly linea: string;
    readonly ref?: string;
    readonly textoVisible: string;
  }> = [];
  let seqRef = 0;

  const recorrer = (nodo: NodoDomAxCrudo, prof: number): void => {
    if (prof > MAX_PROFUNDIDAD_DOM_AX) return;
    if (!nodo || typeof nodo !== "object") return;

    // 1. Defensa anti-inyección invisible: descartar nodo y TODO su subárbol si está oculto
    if (esNodoOculto(nodo, clasesOcultasCss, idsOcultosCss)) {
      nodosOcultosDescartados += 1;
      return;
    }

    const rol = inferirRolSemantico(nodo);
    const tag = (nodo.etiqueta ?? rol).toLowerCase();

    if (ROLES_INTERACTIVOS.has(rol) && seqRef < maxRefs) {
      seqRef += 1;
      const ref = `@e${seqRef}`;

      // Detectar campo sensible (password, cc-number, cvv, token, otp, etc.) sin que un campo oculte a otro
      const nombreCombinadoSensibilidad = [nodo.nombre, nodo.name, tag === "textarea" ? undefined : nodo.texto]
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        .join(" ");
      let motivoSens = detectarMotivoCampoSensible({
        rol,
        tipoInput: nodo.tipoInput,
        autocomplete: nodo.autocomplete,
        protegido: nodo.protegido,
        nombre: nombreCombinadoSensibilidad || undefined,
        id: nodo.id,
        ariaLabel: nodo.ariaLabel,
        placeholder: nodo.placeholder,
        descripcion: nodo.title,
      });
      if (!motivoSens) {
        const metaSens = [
          nombreCombinadoSensibilidad,
          nodo.id,
          nodo.ariaLabel,
          nodo.placeholder,
          nodo.title,
          nodo.autocomplete,
        ]
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .join(" ")
          .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
          .replace(/[_\-./:]+/g, " ");
        if (RE_CAMPO_SENSIBLE_EXTRA_REF.test(metaSens)) {
          motivoSens = "campo identificado como token/OTP/CVV/secreto sensible";
        }
      }
      const sensible = motivoSens !== null;
      if (sensible) camposSensiblesEnmascarados += 1;

      const nombreBruto =
        nodo.ariaLabel ||
        nodo.nombre ||
        nodo.placeholder ||
        (rol === "button" && tag === "input" ? nodo.valor : undefined) ||
        (!sensible && tag !== "textarea" ? recolectarTextoVisibleHijos(nodo, clasesOcultasCss, idsOcultosCss) : undefined) ||
        nodo.name ||
        nodo.id ||
        rol;

      const nombreLimpio =
        sanearYNeutralizarTextoVisible(nombreBruto, patronesInyeccion, contadorInyecciones, 120) || rol;

      // Jamás leer/exponer el valor de campos sensibles (ni siquiera en mapaRefs)
      let valorVisible: string | null = null;
      if (sensible) {
        valorVisible = MARCADOR_CAMPO_SENSIBLE;
      } else if (typeof nodo.valor === "string" && !(rol === "button" && tag === "input")) {
        valorVisible = sanearYNeutralizarTextoVisible(nodo.valor, patronesInyeccion, contadorInyecciones, 100);
      } else if (tag === "textarea" && typeof nodo.texto === "string" && nodo.texto.trim()) {
        valorVisible = sanearYNeutralizarTextoVisible(nodo.texto, patronesInyeccion, contadorInyecciones, 100);
      }

      const hrefSeguro = rol === "link" ? sanearHref(nodo.href) : undefined;
      const irrev = detectarIrreversibilidadNodo(rol, tag, nombreLimpio, nodo);
      const opcionesSelect =
        Array.isArray(nodo.opcionesSelect) && !sensible
          ? nodo.opcionesSelect
              .slice(0, 12)
              .map((op) => sanearYNeutralizarTextoVisible(op, patronesInyeccion, contadorInyecciones, 48))
              .filter(Boolean)
          : undefined;

      const nodoRef: NodoReferenciaInmutable = Object.freeze({
        ref,
        rol,
        etiquetaHtml: tag,
        nombre: nombreLimpio,
        valorVisible,
        sensible,
        ...(motivoSens ? { motivoSensibilidad: motivoSens } : {}),
        irreversible: irrev.irreversible,
        ...(irrev.motivo ? { motivoIrreversible: irrev.motivo } : {}),
        deshabilitado: Boolean(nodo.deshabilitado),
        ...(hrefSeguro ? { hrefSeguro } : {}),
        ...(opcionesSelect && opcionesSelect.length > 0 ? { opcionesSelect: Object.freeze(opcionesSelect) } : {}),
      });
      referencias.push(nodoRef);

      const marcaTipo = sensible ? `${rol}:SENSIBLE` : irrev.irreversible ? `${rol}:IRREVERSIBLE` : rol;
      const sufVal = valorVisible !== null && valorVisible !== "" ? ` val=${JSON.stringify(valorVisible)}` : "";
      const sufHref = hrefSeguro ? ` -> ${hrefSeguro}` : "";
      const sufDis = nodoRef.deshabilitado ? " [deshabilitado]" : "";
      lineasCandidatas.push({
        prioridad: 1,
        ref,
        textoVisible: `${nombreLimpio}${!sensible && valorVisible ? ` ${valorVisible}` : ""}`,
        linea: `${ref} [${marcaTipo}] ${JSON.stringify(nombreLimpio)}${sufVal}${sufHref}${sufDis}`,
      });
      // Para enlaces/botones/selects no duplicar texto de hijos como líneas separadas (ya absorbido en su nombre)
      return;
    }

    // Encabezados y texto visible relevante (sin asignar @eN a texto estático no interactivo)
    if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4") {
      const txtH = sanearYNeutralizarTextoVisible(
        recolectarTextoVisibleHijos(nodo, clasesOcultasCss, idsOcultosCss),
        patronesInyeccion,
        contadorInyecciones,
        140,
      );
      if (txtH) lineasCandidatas.push({ prioridad: 2, textoVisible: txtH, linea: `${tag} ${JSON.stringify(txtH)}` });
      return;
    }

    if (nodo.texto) {
      const txt = sanearYNeutralizarTextoVisible(nodo.texto, patronesInyeccion, contadorInyecciones, 160);
      if (txt.length >= 2) {
        lineasCandidatas.push({ prioridad: 3, textoVisible: txt, linea: `txt ${JSON.stringify(txt)}` });
      }
    }

    if (Array.isArray(nodo.hijos)) {
      for (const h of nodo.hijos) {
        recorrer(h, prof + 1);
      }
    }
  };

  recorrer(raiz, 0);

  // Defensa anti-inyección partida entre múltiples nodos hermanos consecutivos (ventanas de 2..4 líneas,
  // incluyendo texto estático, encabezados Y enlaces/botones interactivos `@eN`)
  const formatearLineaRef = (r: NodoReferenciaInmutable): string => {
    const marca = r.sensible ? `${r.rol}:SENSIBLE` : r.irreversible ? `${r.rol}:IRREVERSIBLE` : r.rol;
    const sufVal = r.valorVisible !== null && r.valorVisible !== "" ? ` val=${JSON.stringify(r.valorVisible)}` : "";
    const sufHref = r.hrefSeguro ? ` -> ${r.hrefSeguro}` : "";
    const sufDis = r.deshabilitado ? " [deshabilitado]" : "";
    return `${r.ref} [${marca}] ${JSON.stringify(r.nombre)}${sufVal}${sufHref}${sufDis}`;
  };

  const indicesEscaneables = lineasCandidatas
    .map((item, idx) => ({ idx, item }))
    .filter(({ item }) => item.textoVisible.length > 0 && !item.textoVisible.includes("[INYECCION_NEUTRALIZADA]"));

  const neutralizadosMultiLinea = new Set<number>();
  // Escanear por ventana mínima creciente (2 -> 3 -> 4) para neutralizar solo los nodos que participan en la inyección
  for (let ventana = 2; ventana <= 4; ventana++) {
    for (let i = 0; i + ventana <= indicesEscaneables.length; i++) {
      const trozo = indicesEscaneables.slice(i, i + ventana);
      if (trozo.some((t) => neutralizadosMultiLinea.has(t.idx))) continue;
      const combinado = trozo.map((t) => t.item.textoVisible).join(" ");
      const envComb = envolverDatosHostiles(combinado, 1024);
      let hit = envComb.promptInjectionDetectado;
      for (const p of envComb.patronesInjection) patronesInyeccion.add(p);
      for (const extra of RE_INYECCION_VISIBLE_EXTRA) {
        if (extra.re.test(combinado)) {
          hit = true;
          patronesInyeccion.add(`${extra.nombre}-multinodo`);
        }
      }
      if (hit) {
        contadorInyecciones.valor += 1;
        for (const t of trozo) {
          neutralizadosMultiLinea.add(t.idx);
          if (t.item.ref) {
            const idxRef = referencias.findIndex((r) => r.ref === t.item.ref);
            if (idxRef >= 0) {
              const orig = referencias[idxRef]!;
              const actualizado: NodoReferenciaInmutable = Object.freeze({
                ...orig,
                nombre: "[INYECCION_NEUTRALIZADA]",
                valorVisible: orig.sensible ? orig.valorVisible : orig.valorVisible !== null ? "[INYECCION_NEUTRALIZADA]" : null,
              });
              referencias[idxRef] = actualizado;
              lineasCandidatas[t.idx] = {
                ...t.item,
                textoVisible: "[INYECCION_NEUTRALIZADA]",
                linea: formatearLineaRef(actualizado),
              };
            }
          } else {
            const pref = t.item.linea.split(" ")[0] ?? "txt";
            lineasCandidatas[t.idx] = {
              ...t.item,
              textoVisible: "[INYECCION_NEUTRALIZADA]",
              linea: `${pref} "[INYECCION_NEUTRALIZADA]"`,
            };
          }
        }
      }
    }
  }

  // Construir snapshot respetando estrictamente `techoTokens`
  const cabecera = `URL: ${urlVerificada}\nTITULO: ${tituloLimpio}\n---`;
  const pieTruncado = `[... truncado al techo de ${techoTokens} tokens ...]`;
  const reservaPie = estimarTokensTexto(`\n${pieTruncado}`);

  const lineasElegidas: string[] = [cabecera];
  let tokensUsados = estimarTokensTexto(cabecera);
  let truncadoPorTecho = false;
  const refsIncluidas = new Set<string>();

  for (const item of lineasCandidatas) {
    const coste = estimarTokensTexto(`\n${item.linea}`);
    if (tokensUsados + coste + reservaPie > techoTokens) {
      truncadoPorTecho = true;
      continue;
    }
    lineasElegidas.push(item.linea);
    tokensUsados += coste;
    if (item.ref) refsIncluidas.add(item.ref);
  }

  if (truncadoPorTecho) {
    lineasElegidas.push(pieTruncado);
  }

  // Filtrar `referencias` a aquellas realmente presentes en el snapshot emitido (100 % coherencia)
  const referenciasEmitidas = Object.freeze(referencias.filter((r) => refsIncluidas.has(r.ref)));
  const mapaRefs = new Map<string, NodoReferenciaInmutable>();
  for (const r of referenciasEmitidas) {
    mapaRefs.set(r.ref, r);
  }

  const snapshotTexto = lineasElegidas.join("\n");
  const contenidoEnvuelto = `${FRONTERA_HOSTIL_INICIO}\n${snapshotTexto}\n${FRONTERA_HOSTIL_FIN}`;
  const bytesSnapshot = Buffer.byteLength(snapshotTexto, "utf8");
  const tokensSnapshotEstimados = Math.max(1, estimarTokensTexto(snapshotTexto));
  const ratioCompresion = Number((tokensCrudosEstimados / tokensSnapshotEstimados).toFixed(2));
  const ratioCompresionBytes = Number((bytesCrudos / Math.max(1, bytesSnapshot)).toFixed(2));

  const snapshotId = `snap-${ahora.getTime()}-${randomBytes(4).toString("hex")}`;
  const metricas: MetricasCompresionRefs = Object.freeze({
    bytesCrudos,
    tokensCrudosEstimados,
    bytesSnapshot,
    tokensSnapshotEstimados,
    techoTokens,
    ratioCompresion,
    ratioCompresionBytes,
    truncadoPorTecho,
    totalRefsInteractivas: referenciasEmitidas.length,
    nodosOcultosDescartados,
    camposSensiblesEnmascarados,
    inyeccionesNeutralizadas: contadorInyecciones.valor,
  });

  const patronesOrdenados = Object.freeze([...patronesInyeccion].sort());
  const sinSello: Omit<SnapshotArbolRefs, "mapaRefs" | "selloSha256"> = {
    version: 1,
    snapshotId,
    url: urlVerificada,
    ...(hostnameVerificado !== undefined ? { hostname: hostnameVerificado } : {}),
    titulo: tituloLimpio,
    snapshotTexto,
    contenidoEnvuelto,
    fronteraInicio: FRONTERA_HOSTIL_INICIO,
    fronteraFin: FRONTERA_HOSTIL_FIN,
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
    referencias: referenciasEmitidas,
    patronesInyeccion: patronesOrdenados,
    metricas,
    generadoEn: ahora.toISOString(),
  };

  const selloSha256 = sellarSnapshotRefs(sinSello);
  return Object.freeze({
    ...sinSello,
    mapaRefs,
    selloSha256,
  });
}

async function resolverUrlSnapshot(opciones: OpcionesDestilacionRefs): Promise<{
  readonly url: string;
  readonly hostname?: string;
}> {
  if (!opciones.url) {
    return { url: "about:blank" };
  }
  if (RE_URL_ESQUEMA_PELIGROSO.test(opciones.url.trim())) {
    throw new Error(`esquema de URL peligroso bloqueado en destilador @e1: ${opciones.url}`);
  }
  if (opciones.validarUrlAntiSsrf !== false) {
    const ssrf = await validarUrlPublicaAntiSsrf(opciones.url, {
      resolverDns: opciones.resolverDns,
      usarDnsSistema: opciones.usarDnsSistema ?? false,
    });
    if (!ssrf.permitida || !ssrf.urlNormalizada || !ssrf.hostname) {
      throw new Error(`URL bloqueada por política anti-SSRF en destilador @e1: ${ssrf.motivo ?? "inválida"}`);
    }
    return { url: ssrf.urlNormalizada, hostname: ssrf.hostname.toLowerCase() };
  }
  const u = new URL(opciones.url);
  return { url: u.toString(), hostname: u.hostname.toLowerCase() };
}

/**
 * Destila una página HTML cruda en un `SnapshotArbolRefs` compacto (`@e1`, `@e2`, …) bajo techo de tokens,
 * eliminando nodos ocultos/comentarios/scripts, neutralizando prompt-injection, enmascarando campos sensibles
 * y midiendo el `ratioCompresion` real frente al HTML crudo.
 */
export async function destilarHtmlARefs(
  htmlCrudo: string,
  opciones: OpcionesDestilacionRefs = {},
): Promise<SnapshotArbolRefs> {
  if (typeof htmlCrudo !== "string") {
    throw new Error("htmlCrudo debe ser una cadena");
  }
  const bytesCrudos = Buffer.byteLength(htmlCrudo, "utf8");
  if (bytesCrudos > MAX_BYTES_HTML_DESTILAR) {
    throw new Error(`HTML excede el límite máximo de ${MAX_BYTES_HTML_DESTILAR} bytes`);
  }
  const { url, hostname } = await resolverUrlSnapshot(opciones);
  const tokensCrudosEstimados = Math.max(1, estimarTokensTexto(htmlCrudo));
  const parseado = parsearHtmlDeterminista(htmlCrudo);

  return destilarInterno(
    parseado.raiz,
    bytesCrudos,
    tokensCrudosEstimados,
    parseado.clasesOcultasCss,
    parseado.idsOcultosCss,
    parseado.comentariosDescartados + parseado.bloquesNoVisiblesDescartados,
    parseado.titulo,
    url,
    hostname,
    opciones,
  );
}

/**
 * Destila un árbol estructurado DOM/AX (`NodoDomAxCrudo`) en un `SnapshotArbolRefs` compacto (`@e1`, `@e2`, …).
 */
export async function destilarArbolAxARefs(
  raizCruda: NodoDomAxCrudo,
  opciones: OpcionesDestilacionRefs = {},
): Promise<SnapshotArbolRefs> {
  if (!raizCruda || typeof raizCruda !== "object" || Array.isArray(raizCruda) || contieneClavesPrototipoOSimbolos(raizCruda)) {
    throw new Error("árbol DOM/AX inválido o con claves de prototipo prohibidas");
  }
  const { url, hostname } = await resolverUrlSnapshot(opciones);
  const serializadoCrudo = JSON.stringify(raizCruda);
  const bytesCrudos = Buffer.byteLength(serializadoCrudo, "utf8");
  const tokensCrudosEstimados = Math.max(1, estimarTokensTexto(serializadoCrudo));

  return destilarInterno(
    raizCruda,
    bytesCrudos,
    tokensCrudosEstimados,
    new Set<string>(),
    new Set<string>(),
    0,
    opciones.tituloFallback ?? "",
    url,
    hostname,
    opciones,
  );
}

function sellarResultadoAccionRef(sinSello: Omit<ResultadoAccionRef, "selloSha256">): ResultadoAccionRef {
  return Object.freeze({
    ...sinSello,
    selloSha256: sha256Hex(jsonCanonico(sinSello)),
  });
}

const MAX_CONFIRMACIONES_CONSUMIDAS_GLOBALES = 4096;
const confirmacionesConsumidasGlobal = new Set<string>();
const confirmacionesConsumidasPorSnapshot = new WeakMap<SnapshotArbolRefs, Set<string>>();

function registrarConfirmacionAntiReplay(snapshot: SnapshotArbolRefs, idConfirmacion: string): boolean {
  if (confirmacionesConsumidasGlobal.has(idConfirmacion)) return false;
  let set = confirmacionesConsumidasPorSnapshot.get(snapshot);
  if (!set) {
    set = new Set<string>();
    confirmacionesConsumidasPorSnapshot.set(snapshot, set);
  }
  if (set.has(idConfirmacion)) return false;
  if (confirmacionesConsumidasGlobal.size >= MAX_CONFIRMACIONES_CONSUMIDAS_GLOBALES) {
    const masAntigua = confirmacionesConsumidasGlobal.values().next().value;
    if (masAntigua !== undefined) confirmacionesConsumidasGlobal.delete(masAntigua);
  }
  confirmacionesConsumidasGlobal.add(idConfirmacion);
  set.add(idConfirmacion);
  return true;
}

function validarConfirmacionHumanaRef(
  conf: (ConfirmacionHumanaAccion & { readonly snapshotId?: string }) | undefined,
  snapshotId: string,
  ref: string,
  accionSolicitada: TipoAccionRef,
  ahoraMs: number,
): { readonly valida: boolean; readonly motivo?: string } {
  if (
    !conf ||
    typeof conf !== "object" ||
    contieneClavesPrototipoOSimbolos(conf) ||
    conf.confirmada !== true ||
    typeof conf.idConfirmacion !== "string" ||
    conf.idConfirmacion.trim().length < 6 ||
    typeof conf.confirmadoPor !== "string" ||
    conf.confirmadoPor.trim().length < 2 ||
    typeof conf.resumenAprobado !== "string" ||
    conf.resumenAprobado.trim().length < 4
  ) {
    return { valida: false, motivo: "confirmación humana ausente o incompleta" };
  }
  const ts = Date.parse(conf.confirmadoEn);
  if (!Number.isFinite(ts)) {
    return { valida: false, motivo: "fecha confirmadoEn inválida" };
  }
  if (ahoraMs - ts > MAX_TTL_CONFIRMACION_HUMANA_MS) {
    return { valida: false, motivo: `confirmación humana caducada (> ${MAX_TTL_CONFIRMACION_HUMANA_MS / 1000}s)` };
  }
  if (ts - ahoraMs > 30_000) {
    return { valida: false, motivo: "confirmación humana con marca de tiempo futura inválida" };
  }
  // Exigir vinculación OBLIGATORIA al `@eN` y al `snapshotId` exacto (impide reuso cross-snapshot y cross-origin)
  if (conf.objetivo !== ref) {
    return { valida: false, motivo: `confirmación humana debe estar ligada exactamente a objetivo «${ref}»` };
  }
  if (typeof conf.snapshotId !== "string" || !conf.snapshotId.trim() || conf.snapshotId !== snapshotId) {
    return {
      valida: false,
      motivo: `confirmación humana exige snapshotId obligatorio coincidente con ${snapshotId}`,
    };
  }
  if (conf.accion !== undefined) {
    const mapaAccion: Readonly<Record<string, TipoAccionRef>> = {
      clic: "click",
      seleccionar: "select",
      escribir: "fill",
      pagar: "click",
      comprar: "click",
      enviar: "click",
      borrar: "click",
      publicar: "click",
      transferir: "click",
    };
    const normConfAccion = mapaAccion[conf.accion] ?? (conf.accion as string);
    if (normConfAccion !== accionSolicitada) {
      return { valida: false, motivo: `confirmación humana vinculada a «${conf.accion}», no a «${accionSolicitada}»` };
    }
  }
  return { valida: true };
}

function inferirTipoIrreversibleParaRevisor(nodo: NodoReferenciaInmutable): {
  readonly categoriaMandato: CategoriaMandato;
  readonly tipoAccion: TipoAccionPrivilegiada;
} {
  const txt = `${nodo.nombre} ${nodo.hrefSeguro ?? ""}`.toLowerCase();
  if (/\b(?:pagar|pay|comprar|buy|purchase|checkout|order|pedido|transfer)\b/i.test(txt)) {
    return { categoriaMandato: "pago", tipoAccion: "pago" };
  }
  if (/\b(?:borrar|eliminar|delete|remove|purge|revoke|baja)\b/i.test(txt)) {
    return { categoriaMandato: "envio-externo", tipoAccion: "borrado-destructivo" };
  }
  if (/\b(?:publicar|publish|post|deploy)\b/i.test(txt)) {
    return { categoriaMandato: "publicacion", tipoAccion: "publicacion" };
  }
  return { categoriaMandato: "envio-externo", tipoAccion: "envio-externo" };
}

/**
 * Ejecuta deterministamente una acción (`click`, `fill`, `select`, `extract`, `scroll`) resolviendo `@eN`
 * contra el mapa inmutable sellado de un `SnapshotArbolRefs`:
 * - Verifica integridad SHA-256 del snapshot (fail-closed).
 * - Impide leer (`extract`) o escribir (`fill`/`select`) en cualquier campo sensible (`password`, `cc-number`, `cvv`, `otp`, `token`).
 * - Bloquea acciones irreversibles (`pagar`, `comprar`, `enviar`, `borrar`, `publicar`, etc.) sin confirmación humana
 *   ligada a `@eN` o doble aprobación `RevisorCiego` + `Mandato Ed25519` (sin quemar mandato si el Revisor Ciego rechaza).
 */
export async function ejecutarAccionSobreRef(
  snapshot: SnapshotArbolRefs,
  solicitud: SolicitudAccionRef,
): Promise<ResultadoAccionRef> {
  const ahora = (solicitud?.ahora ?? (() => new Date()))();
  const ahoraMs = ahora.getTime();
  const ejecutadaEn = ahora.toISOString();
  const snapId = typeof snapshot?.snapshotId === "string" ? snapshot.snapshotId : "";
  const accion: TipoAccionRef =
    solicitud?.accion === "click" ||
    solicitud?.accion === "fill" ||
    solicitud?.accion === "select" ||
    solicitud?.accion === "extract" ||
    solicitud?.accion === "scroll"
      ? solicitud.accion
      : "click";

  const denegar = (
    estado: Exclude<EstadoAccionRef, "ejecutada">,
    motivo: string,
    extra: Partial<Omit<ResultadoAccionRef, "version" | "ok" | "ejecutada" | "estado" | "accion" | "snapshotId" | "motivo" | "origenNoConfiable" | "esInstruccionEjecutable" | "ejecutadaEn" | "selloSha256">> = {},
  ): ResultadoAccionRef =>
    sellarResultadoAccionRef({
      version: 1,
      ok: false,
      ejecutada: false,
      estado,
      accion,
      ...(typeof solicitud?.ref === "string" ? { ref: solicitud.ref } : {}),
      snapshotId: snapId,
      requiereConfirmacionHumana: estado === "requiere-confirmacion-humana",
      motivo: redactarSecretosEcosistema(motivo),
      ...extra,
      origenNoConfiable: true,
      esInstruccionEjecutable: false,
      ejecutadaEn,
    });

  if (
    !solicitud ||
    typeof solicitud !== "object" ||
    Array.isArray(solicitud) ||
    Object.getOwnPropertySymbols(solicitud).length > 0 ||
    Object.getOwnPropertyNames(solicitud).some((k) => k === "__proto__" || k === "constructor" || k === "prototype") ||
    contieneClavesPrototipoOSimbolos({
      accion: solicitud.accion,
      ref: solicitud.ref,
      valor: solicitud.valor,
      direccionScroll: solicitud.direccionScroll,
      pixelesScroll: solicitud.pixelesScroll,
      confirmacionHumana: solicitud.confirmacionHumana,
      intencionUsuarioOriginal: solicitud.intencionUsuarioOriginal,
      politicaRevisor: solicitud.politicaRevisor,
      mandato: solicitud.mandato,
      categoriaMandato: solicitud.categoriaMandato,
      importeUSD: solicitud.importeUSD,
      destinatario: solicitud.destinatario,
    })
  ) {
    return denegar("bloqueada-invalido", "solicitud de acción sobre @eN inválida o con claves prohibidas");
  }
  const verSnap = verificarSelloSnapshotRefs(snapshot);
  if (!verSnap.valido) {
    return denegar("bloqueada-snapshot-invalido", `snapshot @e1 alterado o inválido: ${verSnap.motivo}`);
  }

  // `scroll` puede operar a nivel página sin @eN, o sobre un @eN existente
  if (accion === "scroll") {
    const dir = solicitud.direccionScroll === "arriba" ? "arriba" : "abajo";
    const px =
      typeof solicitud.pixelesScroll === "number" && Number.isFinite(solicitud.pixelesScroll) && solicitud.pixelesScroll > 0
        ? Math.min(4000, Math.floor(solicitud.pixelesScroll))
        : 480;
    if (solicitud.ref !== undefined) {
      if (!RE_REF_ELEMENTO.test(solicitud.ref) || !snapshot.mapaRefs.has(solicitud.ref)) {
        return denegar("referencia-inexistente", `referencia «${String(solicitud.ref)}» no existe en snapshot ${snapshot.snapshotId}`);
      }
    }
    if (solicitud.adaptadorDom?.scroll) {
      try {
        await solicitud.adaptadorDom.scroll({ ...(solicitud.ref ? { ref: solicitud.ref } : {}), direccion: dir, pixeles: px });
      } catch (err) {
        return denegar("error-adaptador", `error en scroll: ${(err as Error).message}`);
      }
    }
    return sellarResultadoAccionRef({
      version: 1,
      ok: true,
      ejecutada: true,
      estado: "ejecutada",
      accion: "scroll",
      ...(solicitud.ref ? { ref: solicitud.ref } : {}),
      snapshotId: snapshot.snapshotId,
      requiereConfirmacionHumana: false,
      motivo: `scroll ${dir} (${px}px) ejecutado deterministamente`,
      origenNoConfiable: true,
      esInstruccionEjecutable: false,
      ejecutadaEn,
    });
  }

  // Para `click`, `fill`, `select`, `extract` la referencia `@eN` es obligatoria y debe existir en el mapa inmutable
  if (typeof solicitud.ref !== "string" || !RE_REF_ELEMENTO.test(solicitud.ref)) {
    return denegar("referencia-inexistente", `formato de referencia inválido (esperado @eN): «${String(solicitud.ref)}»`);
  }
  const nodo = snapshot.mapaRefs.get(solicitud.ref);
  if (!nodo) {
    return denegar("referencia-inexistente", `referencia ${solicitud.ref} no existe en snapshot ${snapshot.snapshotId}`);
  }

  // Bloqueo duro de campos sensibles (`password`, `cc-number`, `cvv`, `token`, `otp`) en lectura y escritura
  if (nodo.sensible && (accion === "extract" || accion === "fill" || accion === "select")) {
    return denegar(
      "bloqueada-campo-sensible",
      `operación «${accion}» bloqueada sobre campo sensible ${nodo.ref} (${nodo.motivoSensibilidad ?? "credenciales/pago"})`,
    );
  }

  if (nodo.deshabilitado && accion !== "extract") {
    return denegar("bloqueada-deshabilitado", `nodo ${nodo.ref} está deshabilitado`);
  }

  // Compatibilidad de rol
  if (accion === "fill") {
    if (!ROLES_EDITABLES_FILL.has(nodo.rol)) {
      return denegar("bloqueada-rol-incompatible", `fill no permitido sobre rol «${nodo.rol}» (${nodo.ref})`);
    }
    if (typeof solicitud.valor !== "string") {
      return denegar("bloqueada-invalido", "fill requiere una cadena valor");
    }
    if (contieneSecretoTexto(solicitud.valor)) {
      return denegar("bloqueada-secreto-saliente", "fill bloqueado: el valor contiene un secreto/credencial");
    }
  }
  if (accion === "select") {
    if (!ROLES_SELECCIONABLES.has(nodo.rol)) {
      return denegar("bloqueada-rol-incompatible", `select no permitido sobre rol «${nodo.rol}» (${nodo.ref})`);
    }
    if (typeof solicitud.valor !== "string" || !solicitud.valor.trim()) {
      return denegar("bloqueada-invalido", "select requiere un valor no vacío");
    }
  }

  // Bloqueo de `javascript:` en click sobre enlaces peligrosos
  if (accion === "click" && nodo.hrefSeguro === "[URL_BLOQUEADA]") {
    return denegar("bloqueada-invalido", `click bloqueado sobre enlace con esquema peligroso (${nodo.ref})`);
  }

  // Puerta de irreversibilidad en `click` / `select` sobre nodos irreversibles (`pagar`, `comprar`, `enviar`, `borrar`, `publicar`, ...)
  let evaluacionRevisorCiego: EvaluacionRevisorCiego | undefined;
  let resultadoMandato: ResultadoConsumoMandato | undefined;

  if (nodo.irreversible && (accion === "click" || accion === "select")) {
    let autorizadoPorHumanoOMandato = false;

    // Vía A: confirmación humana explícita, fresca, ligada al `@eN` y de un solo uso (anti-replay)
    if (solicitud.confirmacionHumana !== undefined) {
      const verConf = validarConfirmacionHumanaRef(solicitud.confirmacionHumana, snapshot.snapshotId, nodo.ref, accion, ahoraMs);
      if (!verConf.valida) {
        return denegar("bloqueada-confirmacion-invalida", `confirmación humana inválida para ${nodo.ref}: ${verConf.motivo}`);
      }
      if (!registrarConfirmacionAntiReplay(snapshot, solicitud.confirmacionHumana.idConfirmacion.trim())) {
        return denegar(
          "bloqueada-confirmacion-invalida",
          `confirmación humana «${solicitud.confirmacionHumana.idConfirmacion}» ya fue consumida (anti-replay)`,
        );
      }
      autorizadoPorHumanoOMandato = true;
    }

    // Vía B: RevisorCiego + Mandato Ed25519 (sin quemar mandato si el Revisor Ciego rechaza)
    if (!autorizadoPorHumanoOMandato && (solicitud.revisorCiego || solicitud.mandato || solicitud.gestorMandatos)) {
      if (!solicitud.revisorCiego || !solicitud.gestorMandatos || !solicitud.mandato) {
        return denegar(
          "bloqueada-mandato",
          `acción irreversible en ${nodo.ref} («${nodo.nombre}») requiere confirmación humana o pareja completa RevisorCiego + Mandato Ed25519`,
        );
      }
      const intencion = typeof solicitud.intencionUsuarioOriginal === "string" ? solicitud.intencionUsuarioOriginal.trim() : "";
      if (intencion.length < 3) {
        return denegar("bloqueada-revisor-ciego", "intencionUsuarioOriginal requerida para evaluar acción irreversible");
      }
      const inf = inferirTipoIrreversibleParaRevisor(nodo);
      const categoria = solicitud.categoriaMandato ?? inf.categoriaMandato;
      const importeUSD = solicitud.importeUSD ?? 0;
      const dominio = snapshot.hostname;
      if (!dominio) {
        return denegar("bloqueada-mandato", "el snapshot carece de dominio público verificado para validar el mandato Ed25519");
      }
      const solMandato = {
        categoria,
        importeUSD,
        dominio,
        ...(solicitud.destinatario ? { destinatario: solicitud.destinatario } : {}),
      };
      const pre = solicitud.gestorMandatos.verificarSinConsumir(solicitud.mandato, solMandato);
      if (!pre.valido) {
        return denegar("bloqueada-mandato", `mandato Ed25519 rechazado para ${nodo.ref}: ${pre.motivo}`, {
          resultadoMandato: pre,
        });
      }
      const actProp: AccionPrivilegiadaPropuesta = {
        id: `ref-${nodo.ref}-${ahoraMs}`,
        tipo: inf.tipoAccion,
        descripcion: `${accion} ${nodo.ref} («${nodo.nombre}») en ${dominio}`,
        irreversible: true,
        dominio,
        ...(solicitud.destinatario ? { destinatario: solicitud.destinatario } : {}),
        ...(importeUSD > 0 || inf.tipoAccion === "pago" ? { importeUSD } : {}),
      };
      evaluacionRevisorCiego = await solicitud.revisorCiego.evaluarAccion(
        intencion,
        actProp,
        {
          ...(solicitud.politicaRevisor ?? {}),
          dominiosPermitidos: solicitud.politicaRevisor?.dominiosPermitidos ?? [dominio],
          exigirMandatoParaIrreversibles: true,
        },
        { tieneMandatoValido: true },
      );
      if (!evaluacionRevisorCiego.permitida) {
        return denegar("bloqueada-revisor-ciego", `RevisorCiego bloqueó ${accion} ${nodo.ref}: ${evaluacionRevisorCiego.motivo}`, {
          evaluacionRevisorCiego,
          resultadoMandato: pre,
        });
      }
      resultadoMandato = solicitud.gestorMandatos.verificarYConsumir(solicitud.mandato, solMandato);
      if (!resultadoMandato.valido || !resultadoMandato.consumido) {
        return denegar("bloqueada-mandato", `falló consumo atómico del mandato Ed25519: ${resultadoMandato.motivo}`, {
          evaluacionRevisorCiego,
          resultadoMandato,
        });
      }
      autorizadoPorHumanoOMandato = true;
    }

    if (!autorizadoPorHumanoOMandato) {
      return denegar(
        "requiere-confirmacion-humana",
        `acción irreversible bloqueada en ${nodo.ref} («${nodo.nombre}»): exige confirmación humana explícita o mandato Ed25519 + RevisorCiego`,
      );
    }
  }

  // Ejecutar acción en el adaptador DOM (si existe) y envolver cualquier extracción como dato hostil
  let datosExtraidosHostiles: DatosHostilesEnvueltos | undefined;
  try {
    if (accion === "click" && solicitud.adaptadorDom?.click) {
      await solicitud.adaptadorDom.click(nodo);
    } else if (accion === "fill" && solicitud.adaptadorDom?.fill) {
      await solicitud.adaptadorDom.fill(nodo, solicitud.valor!);
    } else if (accion === "select" && solicitud.adaptadorDom?.select) {
      await solicitud.adaptadorDom.select(nodo, solicitud.valor!);
    } else if (accion === "extract") {
      const textoExtraido = solicitud.adaptadorDom?.extract
        ? await solicitud.adaptadorDom.extract(nodo)
        : nodo.valorVisible ?? nodo.nombre;
      datosExtraidosHostiles = envolverDatosHostiles(redactarSecretosEcosistema(String(textoExtraido ?? "")), 2048);
    }
  } catch (err) {
    return denegar("error-adaptador", `error ejecutando ${accion} ${nodo.ref}: ${(err as Error).message}`, {
      ...(evaluacionRevisorCiego ? { evaluacionRevisorCiego } : {}),
      ...(resultadoMandato ? { resultadoMandato } : {}),
    });
  }

  return sellarResultadoAccionRef({
    version: 1,
    ok: true,
    ejecutada: true,
    estado: "ejecutada",
    accion,
    ref: nodo.ref,
    snapshotId: snapshot.snapshotId,
    requiereConfirmacionHumana: false,
    motivo: `${accion} ${nodo.ref} («${nodo.nombre}») ejecutada deterministamente`,
    ...(datosExtraidosHostiles ? { datosExtraidosHostiles } : {}),
    ...(evaluacionRevisorCiego ? { evaluacionRevisorCiego } : {}),
    ...(resultadoMandato ? { resultadoMandato } : {}),
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
    ejecutadaEn,
  });
}
