// Ronda 28 (v3.28.0) — Almacén Acotado de Artefactos Vivos con Tickets de Capacidad (192 bits) y CSP Per-Nonce (256 bits).
// Garantías de seguridad fail-closed:
//  - Almacén en memoria acotado LRU (máx 64 entradas por defecto) + TTL estricto (15 min por defecto).
//  - Cada artefacto registrado recibe un `id` impredecible y un `ticket` de capacidad criptográfica de 192 bits
//    (`crypto.randomBytes(24).toString("hex")`).
//  - Validación de ticket en tiempo constante con `crypto.timingSafeEqual` (incluyendo comparación ficticia en
//    fallos de búsqueda/expiración/formato para evitar oráculos de existencia o longitud).
//  - Rotación criptográfica por petición: cada `renderizarArtefactoConNonce(id, ticket)` genera un `nonce` fresco
//    de 256 bits (`crypto.randomBytes(32).toString("base64")`), inyecta `nonce="..."` en `<script>` y reemplaza
//    la directiva `<meta>` CSP para eliminar `'unsafe-inline'` de `script-src`.
//  - Auditoría HTML fail-closed (al registrar y al renderizar): rechaza `on*=` inline, URLs `http(s)://`, `wss://`,
//    `eval(`, `Function(`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `fetch`, `XMLHttpRequest`,
//    `WebSocket`, `javascript:`, `<iframe`/`<object`/`<embed`/`<base`, `<script src=`, `@import` y comentarios HTML.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  compilarArtefactoInteractivoSeguro,
  type ArtefactoInteractivoCompiladoV3,
  type EntradaCompiladorArtefactoV3,
} from "./compilador-artefacto-vivo.js";

export const VERSION_ALMACEN_ARTEFACTOS_V3 = "3.29.0" as const;
export const MAX_ENTRADAS_ALMACEN_ARTEFACTOS = 64;
export const TTL_DEFECTO_ALMACEN_ARTEFACTOS_MS = 15 * 60 * 1_000;
export const MAX_BYTES_HTML_ARTEFACTO_VIVO = 512 * 1024;
export const BYTES_TICKET_CAPACIDAD = 24; // 192 bits -> 48 hex chars
export const BYTES_NONCE_CSP = 32; // 256 bits -> 44 base64 chars

const RE_TICKET_HEX_192 = /^[a-f0-9]{48}$/;
const RE_ID_ARTEFACTO = /^[a-z0-9][a-z0-9_-]{3,79}$/;
const RE_NONCE_BASE64 = /^[A-Za-z0-9+/]{43}=$/;
const BUFFER_FICTICIO_TIMING = Buffer.alloc(BYTES_TICKET_CAPACIDAD, 0x5a);

const REGLAS_AUDITORIA_PER_NONCE: readonly {
  readonly regla: string;
  readonly rx: RegExp;
  readonly motivo: string;
}[] = [
  {
    regla: "inline-event-handler",
    rx: /<[a-z][^>]*[\s/]on[a-z]{2,32}\s*=/i,
    motivo: "manejador de eventos inline (on*=) prohibido",
  },
  {
    regla: "external-http-url",
    rx: /https?:\/\//i,
    motivo: "URL externa http(s):// prohibida (0 red externa)",
  },
  {
    regla: "external-ws-url",
    rx: /wss?:\/\//i,
    motivo: "URL externa ws(s):// prohibida (0 red externa)",
  },
  {
    regla: "protocol-relative-url",
    rx: /(?:(?:src|href|action|formaction|poster|data|xlink:href)\s*=\s*["']?|url\s*\(\s*["']?)\s*\/\//i,
    motivo: "URL relativa de protocolo (//) prohibida",
  },
  {
    regla: "eval-call",
    rx: /\beval\s*\(/i,
    motivo: "llamada dinámica eval() prohibida",
  },
  {
    regla: "function-constructor",
    rx: /\b(?:new\s+)?Function\s*\(/,
    motivo: "constructor dinámico Function() prohibido",
  },
  {
    regla: "dynamic-import",
    rx: /\b(?:import|importScripts)\s*\(/,
    motivo: "importación dinámica import()/importScripts() prohibida",
  },
  {
    regla: "inner-html-sink",
    rx: /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/i,
    motivo: "sumidero DOM peligroso (innerHTML/outerHTML/insertAdjacentHTML) prohibido",
  },
  {
    regla: "document-write",
    rx: /\bdocument\s*\.\s*write(?:ln)?\s*\(/i,
    motivo: "document.write() prohibido",
  },
  {
    regla: "network-api",
    rx: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/,
    motivo: "API de red cliente (fetch/XHR/WebSocket/EventSource/sendBeacon) prohibida",
  },
  {
    regla: "dangerous-uri-scheme",
    rx: /\b(?:javascript|vbscript|file)\s*:/i,
    motivo: "esquema URI peligroso (javascript:/vbscript:/file:) prohibido",
  },
  {
    regla: "dangerous-data-uri",
    rx: /\bdata\s*:\s*(?!image\/(?:png|jpeg|webp|gif);base64,)(?:[a-z0-9.+-]+\/[a-z0-9.+-]+|;[a-z0-9.=_-]*(?:;[a-z0-9.=_-]*)*,|,)/i,
    motivo: "esquema data: activo o no-raster (ej. text/html, svg+xml) prohibido",
  },
  {
    regla: "string-timer-eval",
    rx: /\b(?:setTimeout|setInterval)\s*\(\s*["'`]/i,
    motivo: "setTimeout/setInterval con cadena evaluable prohibido",
  },
  {
    regla: "dom-cookie-or-navigation",
    rx: /\b(?:document\s*\.\s*(?:cookie|domain)\b|(?:window|self|top|parent)\s*\.\s*open\s*\(|(?:(?:window|self|top|parent)\s*\.\s*)?location\s*(?:\.\s*(?:href|assign|replace|pathname|search|hash)\b|=[^=]))/i,
    motivo: "acceso a cookie/domain o navegación activa prohibido",
  },
  {
    regla: "srcdoc-attribute",
    rx: /\bsrcdoc\s*=/i,
    motivo: "atributo srcdoc= embebido prohibido",
  },
  {
    regla: "meta-refresh",
    rx: /<\s*meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh\b/i,
    motivo: "redirección <meta http-equiv=\"refresh\"> prohibida",
  },
  {
    regla: "unicode-line-separator",
    rx: /[\u2028\u2029]/,
    motivo: "separador de línea Unicode U+2028/U+2029 prohibido en HTML/script",
  },
  {
    regla: "active-embed-tag",
    rx: /<\s*\/?\s*(?:iframe|object|embed|applet|base|frame|frameset)\b/i,
    motivo: "etiqueta embebida o de navegación activa prohibida",
  },
  {
    regla: "external-script-src",
    rx: /<\s*script\b[^>]*\bsrc\s*=/i,
    motivo: "etiqueta <script src=...> externa prohibida",
  },
  {
    regla: "external-link-href",
    rx: /<\s*link\b[^>]*\bhref\s*=/i,
    motivo: "etiqueta <link href=...> externa prohibida",
  },
  {
    regla: "css-import",
    rx: /@import\b|expression\s*\(/i,
    motivo: "directiva CSS externa o dinámica (@import/expression) prohibida",
  },
  {
    regla: "html-comment",
    rx: /<!--|-->/,
    motivo: "comentario HTML (<!-- / -->) prohibido por riesgo de ruptura de contexto",
  },
];

export interface ResultadoAuditoriaHtmlArtefactoV3 {
  readonly seguro: boolean;
  readonly motivos: readonly string[];
  readonly cantidadScripts: number;
}

export interface EntradaRegistroArtefactoVivoV3 {
  readonly tipo: string;
  readonly titulo: string;
  readonly html: string;
  readonly sha256?: string;
  readonly descripcion?: string;
  readonly veredictoDominio?: string;
}

export type ResultadoRegistroArtefactoVivoV3 =
  | {
      readonly ok: true;
      readonly id: string;
      readonly ticket: string;
      readonly tipo: string;
      readonly titulo: string;
      readonly sha256: string;
      readonly creadoEnIso: string;
      readonly expiraEnIso: string;
    }
  | {
      readonly ok: false;
      readonly estadoHttp: 400 | 422;
      readonly error: string;
      readonly motivos: readonly string[];
    };

export type ResultadoRenderArtefactoNonceV3 =
  | {
      readonly ok: true;
      readonly estadoHttp: 200;
      readonly id: string;
      readonly tipo: string;
      readonly titulo: string;
      readonly html: string;
      readonly nonce: string;
      readonly cspHeader: string;
      readonly sha256Base: string;
      readonly expiraEnIso: string;
    }
  | {
      readonly ok: false;
      readonly estadoHttp: 403 | 422;
      readonly error: string;
      readonly motivos?: readonly string[];
    };

export type ResultadoInyeccionNonceHtmlV3 =
  | {
      readonly ok: true;
      readonly html: string;
      readonly nonce: string;
      readonly cspHeader: string;
    }
  | {
      readonly ok: false;
      readonly estadoHttp: 422;
      readonly error: string;
      readonly motivos: readonly string[];
    };

export interface EstadisticasAlmacenArtefactosV3 {
  readonly version: typeof VERSION_ALMACEN_ARTEFACTOS_V3;
  readonly totalActivos: number;
  readonly maxEntradas: number;
  readonly ttlMs: number;
  readonly totalRegistrados: number;
  readonly totalRenderizados: number;
  readonly totalRechazados: number;
  readonly totalEvictadosLru: number;
  readonly totalExpirados: number;
}

export interface OpcionesAlmacenArtefactosV3 {
  readonly maxEntradas?: number;
  readonly ttlMs?: number;
  readonly ahora?: () => number | Date;
}

export interface AlmacenArtefactosVivosV3 {
  readonly version: typeof VERSION_ALMACEN_ARTEFACTOS_V3;
  readonly registrarArtefacto: (
    artefacto: ArtefactoInteractivoCompiladoV3 | EntradaRegistroArtefactoVivoV3,
  ) => ResultadoRegistroArtefactoVivoV3;
  readonly compilarYRegistrar: (
    entrada: EntradaCompiladorArtefactoV3,
  ) => ResultadoRegistroArtefactoVivoV3 & {
    readonly artefacto?: ArtefactoInteractivoCompiladoV3;
  };
  readonly renderizarArtefactoConNonce: (
    id: string,
    ticket: string,
  ) => ResultadoRenderArtefactoNonceV3;
  readonly revocar: (id: string) => boolean;
  readonly purgarExpirados: () => number;
  readonly limpiar: () => void;
  readonly estadisticas: () => EstadisticasAlmacenArtefactosV3;
}

interface RegistroInternoArtefacto {
  readonly id: string;
  readonly ticketBuf: Buffer;
  readonly tipo: string;
  readonly titulo: string;
  readonly html: string;
  readonly sha256: string;
  readonly creadoEnMs: number;
  readonly expiraEnMs: number;
}

/** Construye la cabecera HTTP `Content-Security-Policy` estricta per-nonce. */
export function construirCspHeaderPerNonce(nonce: string): string {
  return `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`;
}

/** Construye la política `<meta http-equiv="Content-Security-Policy">` equivalente (sin `frame-ancestors`, que solo aplica en cabecera HTTP). */
export function construirCspMetaPerNonce(nonce: string): string {
  return `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';`;
}

/**
 * Escáner O(n) sin backtracking sobre etiquetas HTML reales (ignorando el cuerpo de `<script>`):
 * detecta atributos `on*=` incluso detrás de valores entrecomillados que contengan `>` (ej. `<div x=">" onclick=1>`).
 */
function contieneAtributoEventoInlineHtml(html: string): boolean {
  const n = html.length;
  let i = 0;

  while (i < n) {
    const ch = html[i];
    if (ch !== "<") {
      i++;
      continue;
    }

    const sig = html[i + 1] ?? "";
    if (!/[a-zA-Z]/.test(sig)) {
      i++;
      continue;
    }

    // Leer nombre de etiqueta
    let j = i + 1;
    while (j < n && /[a-zA-Z0-9:-]/.test(html[j] ?? "")) j++;
    const nombreTag = html.slice(i + 1, j).toLowerCase();

    // Escanear atributos de la etiqueta hasta '>' (o fin de cadena si está sin cerrar)
    while (j < n && html[j] !== ">") {
      // Saltar espacios y barras separadoras (ej. <svg/onload=1>)
      while (j < n && /[\s/]/.test(html[j] ?? "")) j++;
      if (j >= n || html[j] === ">") break;

      const iniAttr = j;
      while (j < n && !/[\s=/>"']/.test(html[j] ?? "")) j++;
      const nombreAttr = html.slice(iniAttr, j).toLowerCase();

      while (j < n && /\s/.test(html[j] ?? "")) j++;
      if (j < n && html[j] === "=") {
        if (/^on[a-z]{2,32}$/.test(nombreAttr)) {
          return true;
        }
        j++; // consumir '='
        while (j < n && /\s/.test(html[j] ?? "")) j++;
        const q = html[j];
        if (q === '"' || q === "'") {
          j++;
          while (j < n && html[j] !== q) j++;
          if (j < n) j++;
        } else {
          while (j < n && !/[\s>]/.test(html[j] ?? "")) j++;
        }
      } else if (j === iniAttr) {
        j++;
      }
    }

    if (j < n && html[j] === ">") j++;

    // Saltar contenido raw de <script>...</script> o <style>...</style> (no son etiquetas HTML)
    if (nombreTag === "script" || nombreTag === "style") {
      const resto = html.slice(j);
      const cierreRx = nombreTag === "script" ? /<\s*\/\s*script\s*>/i : /<\s*\/\s*style\s*>/i;
      const m = cierreRx.exec(resto);
      if (m) {
        j += m.index + m[0].length;
      } else {
        break;
      }
    }

    i = j;
  }

  return false;
}

/**
 * Audita fail-closed un documento HTML antes de almacenarlo o inyectarle un nonce CSP:
 * prohíbe `on*=` inline, URLs `http(s)://`, `eval(`, `innerHTML`, APIs de red, esquemas peligrosos
 * y garantiza que toda etiqueta `<script>` sea inline limpia sin atributos externos ni desbalance.
 */
export function auditarHtmlArtefactoPerNonce(
  html: string,
): ResultadoAuditoriaHtmlArtefactoV3 {
  const motivos: string[] = [];

  if (typeof html !== "string" || html.trim().length === 0) {
    return {
      seguro: false,
      motivos: ["HTML vacío o tipo inválido"],
      cantidadScripts: 0,
    };
  }

  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes > MAX_BYTES_HTML_ARTEFACTO_VIVO) {
    motivos.push(
      `HTML excede límite seguro (${bytes} > ${MAX_BYTES_HTML_ARTEFACTO_VIVO} bytes)`,
    );
  }

  if (contieneAtributoEventoInlineHtml(html)) {
    motivos.push("manejador de eventos inline (on*=) detectado en etiqueta HTML");
  }

  for (const regla of REGLAS_AUDITORIA_PER_NONCE) {
    regla.rx.lastIndex = 0;
    if (regla.rx.test(html)) {
      if (!motivos.includes(regla.motivo)) {
        motivos.push(regla.motivo);
      }
    }
  }

  const aperturas = html.match(/<\s*script\b[^>]*>/gi) ?? [];
  const cierres = html.match(/<\s*\/\s*script\b[^>]*>/gi) ?? [];

  if (aperturas.length !== cierres.length) {
    motivos.push("etiquetas <script> desbalanceadas");
  }
  if (aperturas.length > 1) {
    motivos.push("se permite como máximo un bloque <script> inline controlado");
  }
  for (const tag of aperturas) {
    if (!/^<\s*script\s*>$/i.test(tag)) {
      motivos.push("etiqueta <script> con atributos no permitidos antes de inyección de nonce");
    }
  }
  for (const tag of cierres) {
    if (!/^<\s*\/\s*script\s*>$/i.test(tag)) {
      motivos.push("etiqueta </script> con sufijo o atributos no permitidos");
    }
  }

  if (aperturas.length === 1 && cierres.length === 1) {
    const idxIni = html.search(/<\s*script\s*>/i);
    const idxFin = html.search(/<\s*\/\s*script\s*>/i);
    if (idxIni < 0 || idxFin < 0 || idxFin < idxIni) {
      motivos.push("orden inválido de etiquetas <script> / </script>");
    }
  }

  return {
    seguro: motivos.length === 0,
    motivos,
    cantidadScripts: aperturas.length,
  };
}

/**
 * Audita un HTML fail-closed, genera un nonce criptográfico fresco de 256 bits
 * (`crypto.randomBytes(32).toString("base64")`), inyecta `nonce="..."` en `<script>`,
 * actualiza `<meta http-equiv="Content-Security-Policy">` para exigir `'nonce-...'`
 * y devuelve `{ ok, html, nonce, cspHeader }`.
 */
export function inyectarNonceCspEnHtmlSeguro(
  htmlCrudo: string,
  nonceForzado?: string,
): ResultadoInyeccionNonceHtmlV3 {
  const auditoria = auditarHtmlArtefactoPerNonce(htmlCrudo);
  if (!auditoria.seguro) {
    return {
      ok: false,
      estadoHttp: 422,
      error: `Artefacto HTML rechazado fail-closed: ${auditoria.motivos[0] ?? "política violada"}`,
      motivos: auditoria.motivos,
    };
  }

  const nonce =
    typeof nonceForzado === "string" && RE_NONCE_BASE64.test(nonceForzado)
      ? nonceForzado
      : randomBytes(BYTES_NONCE_CSP).toString("base64");

  const cspHeader = construirCspHeaderPerNonce(nonce);
  const cspMeta = construirCspMetaPerNonce(nonce);

  // 1. Inyectar nonce en el único bloque <script> inline (si existe)
  let html = htmlCrudo;
  if (auditoria.cantidadScripts === 1) {
    html = html.replace(/<\s*script\s*>/i, `<script nonce="${nonce}">`);
  }

  // 2. Actualizar o insertar <meta http-equiv="Content-Security-Policy"> eliminando 'unsafe-inline' de script-src
  const reMetaCsp = /<meta\b[^>]*http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/gi;
  const metaTagNuevo = `<meta http-equiv="Content-Security-Policy" content="${cspMeta}">`;
  if (reMetaCsp.test(html)) {
    reMetaCsp.lastIndex = 0;
    let yaReemplazado = false;
    html = html.replace(reMetaCsp, () => {
      if (yaReemplazado) return "";
      yaReemplazado = true;
      return metaTagNuevo;
    });
  } else if (/<head\b[^>]*>/i.test(html)) {
    html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${metaTagNuevo}`);
  } else {
    html = `${metaTagNuevo}\n${html}`;
  }

  // 3. Verificación post-inyección fail-closed
  if (html.includes("script-src 'unsafe-inline'")) {
    return {
      ok: false,
      estadoHttp: 422,
      error: "Fallo de invariante CSP: persiste script-src 'unsafe-inline' tras inyección de nonce.",
      motivos: ["script-src 'unsafe-inline' residual detectado"],
    };
  }
  if (auditoria.cantidadScripts === 1 && !html.includes(`<script nonce="${nonce}">`)) {
    return {
      ok: false,
      estadoHttp: 422,
      error: "Fallo de invariante CSP: no se confirmó inyección exacta de nonce en <script>.",
      motivos: ["nonce ausente en etiqueta <script>"],
    };
  }

  return {
    ok: true,
    html,
    nonce,
    cspHeader,
  };
}

function obtenerAhoraMs(ahoraFn?: () => number | Date): number {
  if (!ahoraFn) return Date.now();
  const res = ahoraFn();
  const ms = res instanceof Date ? res.getTime() : Number(res);
  return Number.isFinite(ms) ? ms : Date.now();
}

function compararTicketConstante(esperado: Buffer, ticketRecibido: string): boolean {
  if (typeof ticketRecibido !== "string" || !RE_TICKET_HEX_192.test(ticketRecibido)) {
    // Ejecución ficticia para igualar trabajo temporal
    timingSafeEqual(BUFFER_FICTICIO_TIMING, BUFFER_FICTICIO_TIMING);
    return false;
  }
  const recibidoBuf = Buffer.from(ticketRecibido, "hex");
  if (recibidoBuf.byteLength !== esperado.byteLength) {
    timingSafeEqual(BUFFER_FICTICIO_TIMING, BUFFER_FICTICIO_TIMING);
    return false;
  }
  return timingSafeEqual(esperado, recibidoBuf);
}

/**
 * Crea un almacén acotado en memoria (LRU máx 64 entradas, TTL 15 min) para servir artefactos
 * interactivos vivos mediante tickets de capacidad de 192 bits (`timingSafeEqual`) y CSP
 * estricta per-nonce de 256 bits rotada en cada renderizado.
 */
export function crearAlmacenArtefactosVivos(
  opciones: OpcionesAlmacenArtefactosV3 = {},
): AlmacenArtefactosVivosV3 {
  const maxEntradas = Math.max(
    1,
    Math.min(256, Math.floor(opciones.maxEntradas ?? MAX_ENTRADAS_ALMACEN_ARTEFACTOS)),
  );
  const ttlMs = Math.max(
    1_000,
    Math.min(3_600_000, Math.floor(opciones.ttlMs ?? TTL_DEFECTO_ALMACEN_ARTEFACTOS_MS)),
  );
  const ahoraFn = opciones.ahora;

  const entradas = new Map<string, RegistroInternoArtefacto>();
  let totalRegistrados = 0;
  let totalRenderizados = 0;
  let totalRechazados = 0;
  let totalEvictadosLru = 0;
  let totalExpirados = 0;

  const purgarExpiradosInterno = (ahoraMs: number): number => {
    let purgados = 0;
    for (const [id, reg] of entradas) {
      if (ahoraMs >= reg.expiraEnMs) {
        entradas.delete(id);
        purgados++;
        totalExpirados++;
      }
    }
    return purgados;
  };

  const registrarArtefacto = (
    artefacto: ArtefactoInteractivoCompiladoV3 | EntradaRegistroArtefactoVivoV3,
  ): ResultadoRegistroArtefactoVivoV3 => {
    const ahoraMs = obtenerAhoraMs(ahoraFn);
    purgarExpiradosInterno(ahoraMs);

    if (!artefacto || typeof artefacto !== "object") {
      totalRechazados++;
      return {
        ok: false,
        estadoHttp: 400,
        error: "Artefacto inválido.",
        motivos: ["artefacto debe ser un objeto"],
      };
    }

    const auditoria = auditarHtmlArtefactoPerNonce(artefacto.html);
    if (!auditoria.seguro) {
      totalRechazados++;
      return {
        ok: false,
        estadoHttp: 422,
        error: `Artefacto HTML rechazado fail-closed: ${auditoria.motivos[0] ?? "política violada"}`,
        motivos: auditoria.motivos,
      };
    }

    // Evicción LRU (el elemento más antiguo está al frente del Map)
    while (entradas.size >= maxEntradas) {
      const claveMasVieja = entradas.keys().next().value;
      if (claveMasVieja === undefined) break;
      entradas.delete(claveMasVieja);
      totalEvictadosLru++;
    }

    const tipoLimpio =
      String(artefacto.tipo ?? "artefacto")
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "")
        .slice(0, 32) || "artefacto";
    const id = `av-${tipoLimpio}-${randomBytes(10).toString("hex")}`;
    const ticketBuf = randomBytes(BYTES_TICKET_CAPACIDAD);
    const ticket = ticketBuf.toString("hex");
    const titulo = String(artefacto.titulo ?? "Artefacto vivo").trim().slice(0, 160);
    const sha256 =
      typeof artefacto.sha256 === "string" && /^[a-f0-9]{64}$/.test(artefacto.sha256)
        ? artefacto.sha256
        : createHash("sha256").update(artefacto.html, "utf8").digest("hex");

    const expiraEnMs = ahoraMs + ttlMs;
    entradas.set(id, {
      id,
      ticketBuf,
      tipo: tipoLimpio,
      titulo,
      html: artefacto.html,
      sha256,
      creadoEnMs: ahoraMs,
      expiraEnMs,
    });
    totalRegistrados++;

    return {
      ok: true,
      id,
      ticket,
      tipo: tipoLimpio,
      titulo,
      sha256,
      creadoEnIso: new Date(ahoraMs).toISOString(),
      expiraEnIso: new Date(expiraEnMs).toISOString(),
    };
  };

  const compilarYRegistrar = (
    entrada: EntradaCompiladorArtefactoV3,
  ): ResultadoRegistroArtefactoVivoV3 & {
    readonly artefacto?: ArtefactoInteractivoCompiladoV3;
  } => {
    const compilado = compilarArtefactoInteractivoSeguro(entrada);
    const registro = registrarArtefacto(compilado);
    if (!registro.ok) return registro;
    return { ...registro, artefacto: compilado };
  };

  const renderizarArtefactoConNonce = (
    id: string,
    ticket: string,
  ): ResultadoRenderArtefactoNonceV3 => {
    const ahoraMs = obtenerAhoraMs(ahoraFn);
    purgarExpiradosInterno(ahoraMs);

    if (typeof id !== "string" || !RE_ID_ARTEFACTO.test(id)) {
      compararTicketConstante(BUFFER_FICTICIO_TIMING, "");
      totalRechazados++;
      return {
        ok: false,
        estadoHttp: 403,
        error: "Identificador o ticket de capacidad inválido.",
      };
    }

    const reg = entradas.get(id);
    if (!reg) {
      compararTicketConstante(BUFFER_FICTICIO_TIMING, ticket);
      totalRechazados++;
      return {
        ok: false,
        estadoHttp: 403,
        error: "Ticket de capacidad inválido o artefacto expirado.",
      };
    }

    if (ahoraMs >= reg.expiraEnMs) {
      entradas.delete(id);
      totalExpirados++;
      compararTicketConstante(BUFFER_FICTICIO_TIMING, ticket);
      totalRechazados++;
      return {
        ok: false,
        estadoHttp: 403,
        error: "Ticket de capacidad inválido o artefacto expirado.",
      };
    }

    const ticketValido = compararTicketConstante(reg.ticketBuf, ticket);
    if (!ticketValido) {
      totalRechazados++;
      return {
        ok: false,
        estadoHttp: 403,
        error: "Ticket de capacidad inválido.",
      };
    }

    // Refrescar recencia LRU (mover al final del Map)
    entradas.delete(id);
    entradas.set(id, reg);

    const render = inyectarNonceCspEnHtmlSeguro(reg.html);
    if (!render.ok) {
      entradas.delete(id);
      totalRechazados++;
      return {
        ok: false,
        estadoHttp: 422,
        error: render.error,
        motivos: render.motivos,
      };
    }

    totalRenderizados++;
    return {
      ok: true,
      estadoHttp: 200,
      id: reg.id,
      tipo: reg.tipo,
      titulo: reg.titulo,
      html: render.html,
      nonce: render.nonce,
      cspHeader: render.cspHeader,
      sha256Base: reg.sha256,
      expiraEnIso: new Date(reg.expiraEnMs).toISOString(),
    };
  };

  const revocar = (id: string): boolean => {
    if (typeof id !== "string") return false;
    return entradas.delete(id);
  };

  const purgarExpirados = (): number => purgarExpiradosInterno(obtenerAhoraMs(ahoraFn));

  const limpiar = (): void => {
    entradas.clear();
  };

  const estadisticas = (): EstadisticasAlmacenArtefactosV3 => {
    purgarExpiradosInterno(obtenerAhoraMs(ahoraFn));
    return {
      version: VERSION_ALMACEN_ARTEFACTOS_V3,
      totalActivos: entradas.size,
      maxEntradas,
      ttlMs,
      totalRegistrados,
      totalRenderizados,
      totalRechazados,
      totalEvictadosLru,
      totalExpirados,
    };
  };

  return {
    version: VERSION_ALMACEN_ARTEFACTOS_V3,
    registrarArtefacto,
    compilarYRegistrar,
    renderizarArtefactoConNonce,
    revocar,
    purgarExpirados,
    limpiar,
    estadisticas,
  };
}

let almacenGlobalSingleton: AlmacenArtefactosVivosV3 | null = null;

/** Obtiene el almacén global acotado en memoria para rutas HTTP de artefactos vivos. */
export function obtenerAlmacenArtefactosVivosGlobal(): AlmacenArtefactosVivosV3 {
  if (!almacenGlobalSingleton) {
    almacenGlobalSingleton = crearAlmacenArtefactosVivos();
  }
  return almacenGlobalSingleton;
}
