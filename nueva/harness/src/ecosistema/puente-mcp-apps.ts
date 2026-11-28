// Puente Bidireccional Seguro `A2UI ↔ MCP Apps (SEP-1865)`:
// 1. SALIDA (`ui://esme/recibo/<id>`):
//    - Verifica el ReciboDirigir (SHA-256 + esquema) o la SuperficieA2UI cerrada (7 componentes).
//    - Emite un documento HTML5 auto-contenido (`text/html;profile=mcp-app`) con CSP hermética
//      (`default-src 'none'; script-src 'none'; connect-src 'none'`), 0 red externa, 0 scripts,
//      0 animaciones en reposo (0 % CPU idle), escape HTML total anti-XSS y redacción de secretos.
// 2. ENTRADA (MCP Apps externas de la Tienda / terceros):
//    - Exige verificación previa en `GuardiaSuministro` (hash SHA-256 del servidor MCP + hash SHA-256
//      del HTML aprobado con comparación en tiempo constante `timingSafeEqual`).
//    - Emite configuración de iframe estricta: `sandbox="allow-scripts"` SIN `allow-same-origin`
//      (bloqueo explícito de escaladas de sandbox), CSP `connect-src 'none'`, `referrerPolicy: "no-referrer"`
//      y prohibición total de acceso al Bearer token (`accesoBearerToken: false`).
//    - Canal `postMessage` validado con `validador-pi-schema.ts` (zero-eval, origen opaco `"null"`,
//      rechazo de `sampling/createMessage`, rechazo de extracción de tokens y límite de 64 KiB).
import { createHash, timingSafeEqual } from "node:crypto";
import type { JsonSchema } from "@earendil-works/pi-schema";
import { verificarRecibo, type ReciboDirigir } from "../dirigir/recibo.js";
import {
  reciboASuperficieA2UI,
  validarSuperficieA2UI,
  type ComponenteA2UI,
  type SuperficieA2UI,
} from "../ensayo/catalogo-a2ui.js";
import type {
  DefinicionServidorMcpSuministro,
  GuardiaSuministro,
} from "../remoto/guardia-suministro.js";
import {
  compilarValidadorPiSchema,
  contieneSecretoTexto,
  redactarObjetoEcosistema,
  redactarSecretosEcosistema,
  type ValidadorPiSchema,
} from "./validador-pi-schema.js";

export const PREFIJO_URI_RECIBO_MCP_APP = "ui://esme/recibo/";
export const MIME_MCP_APP_HTML = "text/html;profile=mcp-app";
export const MAX_BYTES_HTML_MCP_APP = 512 * 1024; // 512 KiB
export const MAX_BYTES_POSTMESSAGE_MCP_APP = 64 * 1024; // 64 KiB

export const CSP_RECIBO_SALIDA_MCP_APP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

export const SANDBOX_IFRAME_MCP_APP_ESTRICTO = "allow-scripts" as const;
export const CSP_IFRAME_MCP_APP_EXTERNA =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

const RE_ID_RECIBO_URI = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const RE_SHA256_HEX = /^[0-9a-f]{64}$/i;

const TOKENS_SANDBOX_PROHIBIDOS = new Set([
  "allow-same-origin",
  "allow-top-navigation",
  "allow-top-navigation-by-user-activation",
  "allow-top-navigation-to-custom-protocols",
  "allow-popups",
  "allow-popups-to-escape-sandbox",
  "allow-modals",
  "allow-pointer-lock",
  "allow-downloads",
  "allow-forms",
  "allow-storage-access-by-user-activation",
  "allow-presentation",
]);

const METODOS_POSTMESSAGE_BLOQUEADOS = new Set([
  "sampling/createMessage",
  "auth/getToken",
  "esme/getBearerToken",
  "esme/setBearerToken",
  "system/eval",
  "system/exec",
]);

const METODOS_POSTMESSAGE_PERMITIDOS_BASE = new Set([
  "ui/initialize",
  "ui/size-change",
  "ui/message",
  "tools/call",
  "esme/decision",
]);

function escaparHtml(texto: unknown): string {
  const saneado = redactarSecretosEcosistema(String(texto ?? ""));
  return saneado
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/\//g, "&#x2F;");
}

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf-8").digest("hex");
}

function compararSha256Seguro(a: string, b: string): boolean {
  const ba = Buffer.from(a.toLowerCase(), "utf-8");
  const bb = Buffer.from(b.toLowerCase(), "utf-8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/** Valida y extrae el `<id>` seguro de una URI `ui://esme/recibo/<id>` (rechaza traversal, XSS y sufijos). */
export function parsearUriRecursoRecibo(uri: string): string | null {
  if (typeof uri !== "string" || !uri.startsWith(PREFIJO_URI_RECIBO_MCP_APP)) return null;
  const id = uri.slice(PREFIJO_URI_RECIBO_MCP_APP.length);
  if (!id || id.includes("..") || id.includes("/") || id.includes("\\")) return null;
  if (!RE_ID_RECIBO_URI.test(id)) return null;
  return id;
}

export function construirUriRecursoRecibo(id: string): string {
  if (typeof id !== "string" || id.includes("..") || !RE_ID_RECIBO_URI.test(id)) {
    throw new Error(`id de recibo inválido para URI MCP App: ${String(id)}`);
  }
  return `${PREFIJO_URI_RECIBO_MCP_APP}${id}`;
}

function renderizarComponenteHtml(comp: ComponenteA2UI): string {
  switch (comp.tipo) {
    case "FichaVeredicto": {
      const razones = comp.razones
        .map(
          (r) =>
            `<li><strong>[${escaparHtml(r.criterio)}]</strong> ${
              r.cumple === true ? "OK" : r.cumple === false ? "FALLO" : "N/A"
            } — ${escaparHtml(r.texto)}</li>`,
        )
        .join("");
      const resumen = comp.resumen.map((l) => `<p>${escaparHtml(l)}</p>`).join("");
      return `<section class="card" data-componente="FichaVeredicto" data-nivel="${escaparHtml(comp.nivel)}">
<h2>${escaparHtml(comp.titulo)}</h2>
<p class="meta">Nivel: <strong>${escaparHtml(comp.nivel)}</strong> · Margen: ${escaparHtml(comp.margen)} · Duración: ${escaparHtml(comp.duracionMs)} ms · Coste: ${escaparHtml(comp.costePagadoUSD ?? 0)} USD</p>
${resumen}
<ul>${razones}</ul>
</section>`;
    }
    case "LineaTiempoMultiIA": {
      const pasos = comp.pasos
        .map(
          (p) =>
            `<li>#${escaparHtml(p.n)} [${escaparHtml(p.rol)}] ${escaparHtml(p.modelo)} (${escaparHtml(p.casa)}) — ${escaparHtml(p.estado)} · ${escaparHtml(p.duracionMs)} ms${p.nota ? ` · ${escaparHtml(p.nota)}` : ""}</li>`,
        )
        .join("");
      return `<section class="card" data-componente="LineaTiempoMultiIA">
<h3>${escaparHtml(comp.titulo)}</h3>
<ol>${pasos}</ol>
</section>`;
    }
    case "ComparadorCasas": {
      const filas = comp.casas
        .map(
          (c) =>
            `<tr><td>${escaparHtml(c.casa)}</td><td>${escaparHtml(c.modelos.join(", "))}</td><td>${escaparHtml(c.intentos)}</td><td>${escaparHtml(c.duracionMs)} ms</td></tr>`,
        )
        .join("");
      return `<section class="card" data-componente="ComparadorCasas">
<h3>${escaparHtml(comp.titulo)}</h3>
<p>Elegida: <strong>${escaparHtml(comp.elegida ?? "ninguna")}</strong> — ${escaparHtml(comp.motivoEleccion)}</p>
<table><thead><tr><th>Casa</th><th>Modelos</th><th>Intentos</th><th>Duración</th></tr></thead><tbody>${filas}</tbody></table>
</section>`;
    }
    case "MapaRoturasDiff": {
      const archivos = comp.archivos
        .map(
          (a) =>
            `<li><code>${escaparHtml(a.ruta)}</code> (${escaparHtml(a.tipoCambio)}, +${escaparHtml(a.anadidas)}/-${escaparHtml(a.quitadas)})${a.porcentaje !== null ? ` · fuerza ${(a.porcentaje * 100).toFixed(1)}%` : ""}</li>`,
        )
        .join("");
      return `<section class="card" data-componente="MapaRoturasDiff">
<h3>${escaparHtml(comp.titulo)}</h3>
<p>Listón: ${(comp.liston * 100).toFixed(0)} % · Roturas vivas: ${escaparHtml(comp.roturasVivas.length)}</p>
<ul>${archivos}</ul>
</section>`;
    }
    case "SaludNodoRemoto":
      return `<section class="card" data-componente="SaludNodoRemoto">
<h3>${escaparHtml(comp.etiqueta)} (${escaparHtml(comp.nodoId)})</h3>
<p>Estado: <strong>${escaparHtml(comp.estado)}</strong> · Aislamiento: ${escaparHtml(comp.aislamiento)} · Tareas activas: ${escaparHtml(comp.tareasActivas)}</p>
</section>`;
    case "RecuerdoConProcedencia":
      return `<section class="card" data-componente="RecuerdoConProcedencia">
<p>${escaparHtml(comp.resumen)}</p>
<p class="meta">Fuente: ${escaparHtml(comp.fuente)} · Fecha: ${escaparHtml(comp.fecha)} · Confianza: ${escaparHtml(comp.confianza)}</p>
</section>`;
    case "BotonDecisionRecibo":
      return `<div class="accion" data-componente="BotonDecisionRecibo" data-disponible="${comp.disponible ? "true" : "false"}" data-accion="${escaparHtml(comp.accion.tipo)}">
<strong>${escaparHtml(comp.etiqueta)}</strong> — ${escaparHtml(comp.detalle)}
</div>`;
  }
}

export interface RecursoMcpAppRecibo {
  readonly uri: string;
  readonly reciboId: string;
  readonly mimeType: typeof MIME_MCP_APP_HTML;
  readonly csp: typeof CSP_RECIBO_SALIDA_MCP_APP;
  readonly html: string;
  readonly sha256Html: string;
  readonly superficie: SuperficieA2UI;
  readonly meta: {
    readonly ui: {
      readonly csp: {
        readonly connectDomains: readonly [];
        readonly resourceDomains: readonly [];
        readonly frameDomains: readonly [];
      };
      readonly prefersBorder: true;
    };
  };
}

/**
 * SALIDA (`A2UI → MCP App SEP-1865`): genera un recurso HTML auto-contenido `ui://esme/recibo/<id>`
 * desde una `SuperficieA2UI` validada (0 red externa, CSP sin scripts, 0 animaciones en reposo, anti-XSS).
 */
export function renderizarSuperficieAMcpApp(
  reciboId: string,
  superficieEntrada: SuperficieA2UI | unknown,
): RecursoMcpAppRecibo {
  const uri = construirUriRecursoRecibo(reciboId);
  const val = validarSuperficieA2UI(superficieEntrada);
  if (!val.ok) {
    throw new Error(`superficie A2UI rechazada antes de exportar a MCP App: ${val.errores.join("; ")}`);
  }
  const sup = val.superficie;
  const cuerpo = sup.componentes.map(renderizarComponenteHtml).join("\n");
  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP_RECIBO_SALIDA_MCP_APP}">
<meta name="referrer" content="no-referrer">
<title>${escaparHtml(sup.titulo)}</title>
<style>
:root{color-scheme:dark;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
body{margin:0;padding:16px;background:#0d1117;color:#e6edf3;line-height:1.45}
header{border-bottom:1px solid #30363d;padding-bottom:8px;margin-bottom:12px}
.card{background:#161b22;border:1px solid #30363d;border-radius:8px;padding:12px;margin-bottom:10px}
.meta{color:#8b949e;font-size:0.9em}
.accion{background:#1f2937;border:1px solid #374151;border-radius:6px;padding:8px 10px;margin-bottom:6px}
table{width:100%;border-collapse:collapse;font-size:0.9em}
th,td{border:1px solid #30363d;padding:4px 8px;text-align:left}
</style>
</head>
<body>
<header>
<h1>${escaparHtml(sup.titulo)}</h1>
<p class="meta">Recurso verificable Esme · ${escaparHtml(uri)}</p>
</header>
<main>
${cuerpo}
</main>
</body>
</html>
`;

  if (Buffer.byteLength(html, "utf-8") > MAX_BYTES_HTML_MCP_APP) {
    throw new Error(`HTML de MCP App excede el límite seguro (${MAX_BYTES_HTML_MCP_APP} bytes)`);
  }

  return {
    uri,
    reciboId,
    mimeType: MIME_MCP_APP_HTML,
    csp: CSP_RECIBO_SALIDA_MCP_APP,
    html,
    sha256Html: sha256Hex(html),
    superficie: sup,
    meta: {
      ui: {
        csp: {
          connectDomains: [],
          resourceDomains: [],
          frameDomains: [],
        },
        prefersBorder: true,
      },
    },
  };
}

/**
 * SALIDA (`ReciboDirigir → A2UI → MCP App SEP-1865`): verifica esquema + huella SHA-256 del recibo
 * y produce el recurso HTML auto-contenido `ui://esme/recibo/<id>`.
 */
export function renderizarReciboMcpApp(reciboEntrada: ReciboDirigir | unknown): RecursoMcpAppRecibo {
  const verif = verificarRecibo(reciboEntrada);
  if (!verif.valido) {
    throw new Error(`recibo inválido o alterado: ${verif.errores.join("; ")}`);
  }
  const recibo = reciboEntrada as ReciboDirigir;
  const superficie = reciboASuperficieA2UI(recibo);
  return renderizarSuperficieAMcpApp(recibo.id, superficie);
}

// ── ENTRADA: Validación y Encapsulado Seguro de MCP Apps Externas (SEP-1865) ──────────────────────────

/** Valida que una cadena `sandbox` de iframe jamás incluya `allow-same-origin` ni otros escapes. */
export function validarSandboxMcpApp(sandbox: string): { readonly ok: boolean; readonly motivo?: string } {
  if (typeof sandbox !== "string") {
    return { ok: false, motivo: "atributo sandbox ausente" };
  }
  const tokens = sandbox
    .trim()
    .split(/\s+/)
    .map((t) => t.toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) {
    return { ok: false, motivo: "atributo sandbox vacío" };
  }
  for (const tok of tokens) {
    if (TOKENS_SANDBOX_PROHIBIDOS.has(tok) || tok !== SANDBOX_IFRAME_MCP_APP_ESTRICTO) {
      return {
        ok: false,
        motivo: `token de sandbox prohibido en MCP App externa: «${tok}» (solo se permite «allow-scripts», jamás «allow-same-origin»)`,
      };
    }
  }
  return { ok: true };
}

export interface SolicitudEncapsuladoMcpAppExterna {
  readonly appId: string;
  readonly uri: string;
  readonly html: string;
  readonly sha256HtmlAprobado: string;
  readonly definicionServidorMcp: DefinicionServidorMcpSuministro;
  readonly guardiaSuministro: GuardiaSuministro;
  /** Esquema JSON Schema (Draft 2020-12 / 7) para los parámetros `params` del canal `postMessage`. */
  readonly esquemaMensajes?: JsonSchema;
  /** Si el solicitante intenta pedir tokens extra de sandbox, se valida y rechaza fail-closed. */
  readonly sandboxSolicitado?: string;
  /** Herramientas explícitamente permitidas para `tools/call` desde el iframe (por defecto ninguna). */
  readonly herramientasPermitidas?: readonly string[];
}

export interface ConfiguracionIframeMcpApp {
  readonly appId: string;
  readonly servidorMcpId: string;
  readonly uri: string;
  readonly sandbox: typeof SANDBOX_IFRAME_MCP_APP_ESTRICTO;
  readonly csp: typeof CSP_IFRAME_MCP_APP_EXTERNA;
  readonly referrerPolicy: "no-referrer";
  readonly allow: "";
  readonly accesoBearerToken: false;
  readonly sha256Html: string;
  readonly srcDoc: string;
}

export interface MensajeBridgeMcpApp {
  readonly jsonrpc: "2.0";
  readonly id?: string | number;
  readonly method: string;
  readonly params?: Record<string, unknown>;
}

export interface ResultadoValidacionPostMessage {
  readonly ok: boolean;
  readonly mensaje?: MensajeBridgeMcpApp;
  readonly motivo?: string;
}

export interface CanalPostMessageMcpApp {
  readonly validarMensajeEntrante: (
    mensajeCrudo: unknown,
    origenEvento: string,
  ) => ResultadoValidacionPostMessage;
  readonly prepararMensajeSaliente: (carga: unknown) => { readonly ok: boolean; readonly carga?: unknown; readonly motivo?: string };
}

export interface ResultadoEncapsuladoMcpApp {
  readonly ok: true;
  readonly iframe: ConfiguracionIframeMcpApp;
  readonly canal: CanalPostMessageMcpApp;
}

export interface ErrorEncapsuladoMcpApp {
  readonly ok: false;
  readonly bloqueado: true;
  readonly motivo: string;
}

const ESQUEMA_MENSAJE_BRIDGE_BASE: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["jsonrpc", "method"],
  properties: {
    jsonrpc: { const: "2.0" },
    id: { anyOf: [{ type: "string", minLength: 1, maxLength: 64 }, { type: "integer" }] },
    method: { type: "string", minLength: 1, maxLength: 64 },
    params: { type: "object" },
  },
};

const ESQUEMA_PARAMS_POR_DEFECTO: JsonSchema = {
  type: "object",
  additionalProperties: true,
};

function inyectarMetaCspFueraDeComentariosYScripts(html: string, metaCsp: string): string {
  // Recorre el inicio del documento saltando únicamente BOM, espacios, comentarios HTML cerrados,
  // `<!doctype ...>`, `<html ...>` y un `<head ...>` real (siempre antes de cualquier `<script>`/`<base>`).
  let i = html.startsWith("\uFEFF") ? 1 : 0;
  const n = html.length;
  let vioHtml = false;

  const saltarEspaciosYComentarios = (): boolean => {
    while (i < n) {
      while (i < n && /\s/.test(html[i]!)) i++;
      if (html.startsWith("<!--", i)) {
        const fin = html.indexOf("-->", i + 4);
        if (fin < 0) return false; // comentario sin cerrar: inyectar antes del comentario
        i = fin + 3;
        continue;
      }
      break;
    }
    return true;
  };

  if (!saltarEspaciosYComentarios()) {
    return `<!doctype html><head>${metaCsp}</head>\n${html}`;
  }

  // Saltar `<!doctype ...>` si existe al principio
  if (html.slice(i, i + 9).toLowerCase() === "<!doctype") {
    const gt = html.indexOf(">", i);
    if (gt < 0) return `<head>${metaCsp}</head>\n${html}`;
    i = gt + 1;
    if (!saltarEspaciosYComentarios()) {
      return `${html.slice(0, gt + 1)}<head>${metaCsp}</head>${html.slice(gt + 1)}`;
    }
  }

  // Saltar `<html ...>` si aparece aquí
  const mHtml = /^<html(?:\s[^>]*)?>/i.exec(html.slice(i));
  if (mHtml) {
    i += mHtml[0].length;
    vioHtml = true;
    const posDespuesHtml = i;
    if (!saltarEspaciosYComentarios()) {
      return `${html.slice(0, posDespuesHtml)}<head>${metaCsp}</head>${html.slice(posDespuesHtml)}`;
    }
  }

  // Solo si el siguiente elemento REAL (fuera de comentarios y antes de cualquier `<script>`) es `<head ...>`
  const mHead = /^<head(?:\s[^>]*)?>/i.exec(html.slice(i));
  if (mHead) {
    const posInsercion = i + mHead[0].length;
    return `${html.slice(0, posInsercion)}${metaCsp}${html.slice(posInsercion)}`;
  }

  // Si no hay `<head>` inmediato (p. ej. `<script>` primero o cuerpo directo), inyectar `<head><meta CSP></head>` antes
  if (vioHtml) {
    return `${html.slice(0, i)}<head>${metaCsp}</head>${html.slice(i)}`;
  }
  return `${html.slice(0, i)}<head>${metaCsp}</head>\n${html.slice(i)}`;
}

function validarCspSinRedExterna(csp: string): boolean {
  const norm = csp.toLowerCase();
  return norm.includes("connect-src 'none'") && norm.includes("default-src 'none'");
}

/**
 * ENTRADA (`MCP App externa → Esme`): exige aprobación verificada en `GuardiaSuministro` (hash SHA-256
 * del servidor MCP + hash SHA-256 del HTML), impone iframe `sandbox="allow-scripts"` SIN `allow-same-origin`,
 * CSP `connect-src 'none'`, 0 acceso a Bearer token y canal `postMessage` validado con `pi-schema` zero-eval.
 */
export async function encapsularMcpAppExterna(
  solicitud: SolicitudEncapsuladoMcpAppExterna,
): Promise<ResultadoEncapsuladoMcpApp | ErrorEncapsuladoMcpApp> {
  // 1. Validar GuardiaSuministro obligatorio (fail-closed)
  if (!solicitud.guardiaSuministro || typeof solicitud.guardiaSuministro.verificarServidorMcp !== "function") {
    return { ok: false, bloqueado: true, motivo: "GuardiaSuministro obligatorio ausente: MCP App externa rechazada" };
  }
  if (!solicitud.appId || !RE_ID_RECIBO_URI.test(solicitud.appId)) {
    return { ok: false, bloqueado: true, motivo: "appId inválido para MCP App externa" };
  }
  if (typeof solicitud.uri !== "string" || !solicitud.uri.startsWith("ui://") || solicitud.uri.includes("..")) {
    return { ok: false, bloqueado: true, motivo: "URI de MCP App externa debe usar esquema ui:// sin traversal" };
  }

  // 2. Validar sandbox solicitado (jamás allow-same-origin)
  const sandboxCheck = validarSandboxMcpApp(solicitud.sandboxSolicitado ?? SANDBOX_IFRAME_MCP_APP_ESTRICTO);
  if (!sandboxCheck.ok) {
    return { ok: false, bloqueado: true, motivo: sandboxCheck.motivo ?? "sandbox inseguro" };
  }

  // 3. Verificar tamaño y hash SHA-256 del HTML (anti-rug-pull de widget)
  if (typeof solicitud.html !== "string" || solicitud.html.length === 0) {
    return { ok: false, bloqueado: true, motivo: "HTML de MCP App externa vacío" };
  }
  if (Buffer.byteLength(solicitud.html, "utf-8") > MAX_BYTES_HTML_MCP_APP) {
    return { ok: false, bloqueado: true, motivo: `HTML excede el límite seguro (${MAX_BYTES_HTML_MCP_APP} bytes)` };
  }
  if (!RE_SHA256_HEX.test(solicitud.sha256HtmlAprobado)) {
    return { ok: false, bloqueado: true, motivo: "sha256HtmlAprobado debe ser un digest SHA-256 hex de 64 caracteres" };
  }
  const shaActual = sha256Hex(solicitud.html);
  if (!compararSha256Seguro(shaActual, solicitud.sha256HtmlAprobado)) {
    return {
      ok: false,
      bloqueado: true,
      motivo: "huella SHA-256 del HTML no coincide con la versión aprobada (posible rug-pull)",
    };
  }
  if (contieneSecretoTexto(solicitud.html)) {
    return { ok: false, bloqueado: true, motivo: "el HTML de la MCP App externa contiene patrones de secretos/tokens prohibidos" };
  }

  // 4. Verificar definición del servidor MCP en GuardiaSuministro
  let resGuardia;
  try {
    resGuardia = await solicitud.guardiaSuministro.verificarServidorMcp(solicitud.definicionServidorMcp);
  } catch (e) {
    return { ok: false, bloqueado: true, motivo: `error en GuardiaSuministro: ${(e as Error).message}` };
  }
  if (!resGuardia.permitido || resGuardia.bloqueado) {
    const detalle = resGuardia.mutaciones.map((m) => m.detalle).join("; ") || "servidor no aprobado";
    return { ok: false, bloqueado: true, motivo: `bloqueado por GuardiaSuministro: ${detalle}` };
  }

  // 5. Compilar validadores zero-eval con pi-schema para el canal postMessage
  let valSobre: ValidadorPiSchema<MensajeBridgeMcpApp>;
  let valParams: ValidadorPiSchema<Record<string, unknown>>;
  try {
    valSobre = compilarValidadorPiSchema<MensajeBridgeMcpApp>(ESQUEMA_MENSAJE_BRIDGE_BASE, {
      draft: "2020-12",
      unresolvedRefs: "reject",
    });
    valParams = compilarValidadorPiSchema<Record<string, unknown>>(
      solicitud.esquemaMensajes ?? ESQUEMA_PARAMS_POR_DEFECTO,
      { draft: "2020-12", unresolvedRefs: "reject" },
    );
  } catch (e) {
    return { ok: false, bloqueado: true, motivo: `esquema postMessage rechazado por pi-schema: ${(e as Error).message}` };
  }

  if (!validarCspSinRedExterna(CSP_IFRAME_MCP_APP_EXTERNA)) {
    return { ok: false, bloqueado: true, motivo: "CSP inválida" };
  }

  const herramientasOk = new Set(solicitud.herramientasPermitidas ?? []);

  const canal: CanalPostMessageMcpApp = {
    validarMensajeEntrante(mensajeCrudo: unknown, origenEvento: string): ResultadoValidacionPostMessage {
      // Con `sandbox="allow-scripts"` SIN `allow-same-origin`, el origen real del iframe siempre es opaco ("null")
      if (origenEvento !== "null") {
        return {
          ok: false,
          motivo: `origen postMessage rechazado («${origenEvento}»): un iframe sin allow-same-origin debe emitir origen opaco «null»`,
        };
      }
      let serializado: string;
      try {
        serializado = JSON.stringify(mensajeCrudo);
      } catch {
        return { ok: false, motivo: "mensaje postMessage no serializable" };
      }
      if (!serializado || Buffer.byteLength(serializado, "utf-8") > MAX_BYTES_POSTMESSAGE_MCP_APP) {
        return { ok: false, motivo: `mensaje postMessage excede límite (${MAX_BYTES_POSTMESSAGE_MCP_APP} bytes)` };
      }
      if (contieneSecretoTexto(serializado)) {
        return { ok: false, motivo: "mensaje postMessage contiene secretos o tokens prohibidos" };
      }

      const rSobre = valSobre.validate(mensajeCrudo);
      if (!rSobre.ok) {
        return { ok: false, motivo: `sobre postMessage inválido: ${rSobre.errores.map((e) => `${e.path || "/"}: ${e.message}`).join("; ")}` };
      }
      const msg = rSobre.value;
      if (METODOS_POSTMESSAGE_BLOQUEADOS.has(msg.method) || msg.method.startsWith("sampling/")) {
        return { ok: false, motivo: `método prohibido en canal MCP App: ${msg.method}` };
      }
      if (!METODOS_POSTMESSAGE_PERMITIDOS_BASE.has(msg.method)) {
        return { ok: false, motivo: `método no autorizado en canal MCP App: ${msg.method}` };
      }
      if (msg.params !== undefined) {
        const rParams = valParams.validate(msg.params);
        if (!rParams.ok) {
          return {
            ok: false,
            motivo: `parámetros postMessage inválidos: ${rParams.errores.map((e) => `${e.path || "/"}: ${e.message}`).join("; ")}`,
          };
        }
      }
      if (msg.method === "tools/call") {
        const nombreTool = typeof msg.params?.["name"] === "string" ? msg.params["name"] : "";
        if (!nombreTool || !herramientasOk.has(nombreTool)) {
          return { ok: false, motivo: `herramienta «${nombreTool}» no autorizada para esta MCP App` };
        }
      }
      return { ok: true, mensaje: msg };
    },

    prepararMensajeSaliente(carga: unknown) {
      const saneada = redactarObjetoEcosistema(carga);
      let texto: string;
      try {
        texto = JSON.stringify(saneada);
      } catch {
        return { ok: false, motivo: "carga saliente no serializable" };
      }
      if (Buffer.byteLength(texto, "utf-8") > MAX_BYTES_POSTMESSAGE_MCP_APP) {
        return { ok: false, motivo: "carga saliente excede el tamaño máximo" };
      }
      return { ok: true, carga: saneada };
    },
  };

  // Inyectar meta CSP hermética siempre fuera de comentarios HTML y antes de cualquier `<script>`/`<base>`
  const metaCsp = `<meta http-equiv="Content-Security-Policy" content="${CSP_IFRAME_MCP_APP_EXTERNA}">`;
  const srcDoc = inyectarMetaCspFueraDeComentariosYScripts(solicitud.html, metaCsp);

  return {
    ok: true,
    iframe: {
      appId: solicitud.appId,
      servidorMcpId: solicitud.definicionServidorMcp.id,
      uri: solicitud.uri,
      sandbox: SANDBOX_IFRAME_MCP_APP_ESTRICTO,
      csp: CSP_IFRAME_MCP_APP_EXTERNA,
      referrerPolicy: "no-referrer",
      allow: "",
      accesoBearerToken: false,
      sha256Html: shaActual,
      srcDoc,
    },
    canal,
  };
}
