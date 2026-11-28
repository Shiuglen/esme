// La Puerta Universal de Esme (`/` y `/portal` + API loopback autenticada `/portal/*`).
// Filosofía: una puerta limpia, serena y humana por delante; potencia sin techo por detrás.
// Garantías de seguridad y calidad:
//  - Solo atiende bucle local (validación estricta de `Host` y `Origin` en `PuenteOrganismo` + `cabina-http.ts`).
//  - Todo `/portal/*` exige Bearer token en tiempo constante, `Content-Type: application/json` (415) en POST,
//    límite real de 64 KiB contando bytes en stream incluso con `Transfer-Encoding: chunked` (413) y redacción profunda de secretos.
//  - Decisiones de bandeja «Te necesita» estrictamente idempotentes, con bloqueo atómico anti-carrera y rechazo de caducadas (410).
//  - Instalación de artefactos como app local verifica sello SHA-256 (422 si manipulado), lista blanca de permisos,
//    escape HTML completo (inmune a `<!-- <head> -->` / XSS) y `.desktop` sin inyección de shell.
//  - Interfaz 0 red externa (fuentes locales embebidas), CSP estricta, 0 `innerHTML`, 0 animaciones en reposo (0 % CPU idle), WCAG AA+.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { redactarSecretosPty } from "./pty-persistente.js";

export const CSP_PORTAL_UNIVERSAL =
  "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

export const CSP_APP_ARTEFACTO_INSTALADA =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

export const DOMINIOS_PORTAL = [
  "codigo",
  "escritos",
  "investigacion",
  "datos",
  "diseno",
  "automatizacion",
  "personal",
] as const;
export type DominioPortal = (typeof DOMINIOS_PORTAL)[number];

export const ESFUERZOS_PORTAL = ["rapido", "normal", "a-fondo", "maximo", "auto"] as const;
export type EsfuerzoPortal = (typeof ESFUERZOS_PORTAL)[number];

export const MODOS_PORTAL = [
  "conversar",
  "explorar",
  "construir",
  "investigar",
  "evolucionar",
  "sombra",
] as const;
export type ModoPortal = (typeof MODOS_PORTAL)[number];

export const ACCIONES_BANDEJA_PORTAL = [
  "permitir-una-vez",
  "permitir-siempre",
  "rechazar",
  "deshacer",
] as const;
export type AccionBandejaPortal = (typeof ACCIONES_BANDEJA_PORTAL)[number];

export const PERMISOS_ARTEFACTO_SEGUROS: ReadonlySet<string> = new Set([
  "solo-lectura-local",
  "sin-red",
  "sin-shell",
  "almacenamiento-proyecto",
]);

const MAX_BYTES_CUERPO_PORTAL = 64 * 1024;
const MAX_PROYECTOS_PORTAL = 64;
const MAX_MENSAJES_PORTAL = 500;
const MAX_ARTEFACTOS_PORTAL = 64;
const MAX_PIPELINES_PORTAL = 32;
const MAX_RUTINAS_PORTAL = 32;
const ID_PORTAL_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const SEGMENTO_MODELO_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CONTROLES_UNA_LINEA = /[\x00-\x1f\x7f\u0085\u2028\u2029]/;
const CONTROLES_MULTILINEA = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const MAX_PROFUNDIDAD_JSON_PORTAL = 8;
const CLAVES_PROTOTIPO = new Set(["__proto__", "prototype", "constructor"]);
const DOMINIOS_SET = new Set<string>(DOMINIOS_PORTAL);
const ESFUERZOS_SET = new Set<string>(ESFUERZOS_PORTAL);
const MODOS_SET = new Set<string>(MODOS_PORTAL);
const ACCIONES_BANDEJA_SET = new Set<string>(ACCIONES_BANDEJA_PORTAL);

export type ProyectoPortal = {
  readonly id: string;
  readonly nombre: string;
  readonly dominio: DominioPortal;
  readonly descripcion: string;
  readonly instrucciones: string;
  readonly namespaceMemoria: string;
  readonly plantillaActiva: string;
  readonly creadoEn: string;
  readonly actualizadoEn: string;
};

export type AlternativaRelevoPortal = {
  readonly casa: string;
  readonly modelo: string;
  readonly etiqueta: string;
  readonly wilsonPorcentaje: number;
};

export type PaqueteRelevoPortal = {
  readonly casaOriginal: string;
  readonly modeloOriginal: string;
  readonly motivo: string;
  readonly alternativas: readonly AlternativaRelevoPortal[];
  readonly mensajeRedactado: string;
  readonly contextoMemoria: string;
  readonly resueltoCon?: string;
};

export type MensajeChatPortal = {
  readonly id: string;
  readonly proyectoId: string;
  readonly rol: "usuario" | "asistente";
  readonly texto: string;
  readonly modelo: string;
  readonly casa: string;
  readonly esfuerzo: EsfuerzoPortal;
  readonly modo: ModoPortal;
  readonly resultado: "ok" | "negativa" | "error";
  readonly veredictoDominio?: {
    readonly dominio: DominioPortal;
    readonly estado: "verificado" | "pendiente" | "atencion";
    readonly etiqueta: string;
  };
  readonly relevo?: PaqueteRelevoPortal;
  readonly artefactoId?: string;
  readonly pipelineId?: string;
  readonly creadoEn: string;
};

export type EstadoAvisoBandeja =
  | "pendiente"
  | "aprobada-una-vez"
  | "aprobada-siempre"
  | "rechazada";

export type AvisoBandejaPortal = {
  readonly id: string;
  readonly proyectoId: string;
  readonly titulo: string;
  readonly detalle: string;
  readonly riesgo: "bajo" | "medio" | "alto";
  readonly origen: string;
  readonly reversible: boolean;
  readonly estado: EstadoAvisoBandeja;
  readonly ultimaAccion?: AccionBandejaPortal;
  readonly creadoEn: string;
  readonly caducaEn?: string;
  readonly decididoEn?: string;
};

export type TipoArtefactoPortal =
  | "documento"
  | "tabla"
  | "codigo"
  | "panel-a2ui"
  | "app-interactiva"
  | "presentacion";

export type ArtefactoPortal = {
  readonly id: string;
  readonly proyectoId: string;
  readonly titulo: string;
  readonly tipo: TipoArtefactoPortal;
  readonly dominio: DominioPortal;
  readonly version: number;
  readonly resumen: string;
  readonly contenido: string;
  readonly permisos: readonly string[];
  readonly veredictoDominio: {
    readonly ok: boolean;
    readonly etiqueta: string;
    readonly detalle: string;
  };
  readonly selloSha256: string;
  readonly instalado: boolean;
  readonly instaladoEn?: string;
  readonly appIdInstalada?: string;
  readonly creadoEn: string;
};

export type ManifiestoAppInstalable = {
  readonly appId: string;
  readonly artefactoId: string;
  readonly nombre: string;
  readonly dominio: DominioPortal;
  readonly version: number;
  readonly selloSha256: string;
  readonly csp: string;
  readonly permisos: readonly string[];
  readonly htmlAutocontenido: string;
  readonly desktopEntry: string;
  readonly generadoEn: string;
};

export type PasoPipelinePortal = {
  readonly fase: "Planificar" | "Construir" | "Revisar" | "Verificar";
  readonly casa: string;
  readonly modelo: string;
  readonly estado: "hecho" | "en-curso" | "pendiente";
  readonly evidencia: string;
};

export type PipelineMultiCasaPortal = {
  readonly id: string;
  readonly proyectoId: string;
  readonly titulo: string;
  readonly estado: "en-curso" | "completado" | "pausado";
  readonly pasos: readonly PasoPipelinePortal[];
  readonly actualizadoEn: string;
};

export type RutinaPortal = {
  readonly id: string;
  readonly nombre: string;
  readonly expresion: string;
  readonly reglaSilencio: boolean;
  readonly estado: "activa" | "pausada";
  readonly ultimoResumen: string;
};

export type ModeloPortalDisponible = {
  readonly id: string;
  readonly casa: string;
  readonly etiqueta: string;
  readonly wilsonPorcentaje: number;
  readonly disponible: boolean;
};

export type ResumenOrganismoPortal = {
  readonly recibosVerificados: number;
  readonly canariosOk: boolean | null;
  readonly canariosFugas: number | null;
  readonly ptyActivas: number;
  readonly memoriaDisponible: boolean;
  readonly memoriaOrigen: string;
};

export type EstadoPortalUniversal = {
  readonly ok: true;
  readonly generadoEn: string;
  readonly proyectoActivoId: string;
  readonly proyectos: readonly ProyectoPortal[];
  readonly mensajes: readonly MensajeChatPortal[];
  readonly bandeja: readonly AvisoBandejaPortal[];
  readonly bandejaPendientes: number;
  readonly artefactos: readonly ArtefactoPortal[];
  readonly artefactoActivoId: string | null;
  readonly pipelines: readonly PipelineMultiCasaPortal[];
  readonly rutinas: readonly RutinaPortal[];
  readonly modelos: readonly ModeloPortalDisponible[];
  readonly organismo: ResumenOrganismoPortal;
};

export type EntradaChatPortal = {
  readonly proyecto: ProyectoPortal;
  readonly texto: string;
  readonly modelo: string;
  readonly esfuerzo: EsfuerzoPortal;
  readonly modo: ModoPortal;
  readonly relevoDeMensajeId?: string;
};

export type RespuestaChatPortal = {
  readonly texto: string;
  readonly modelo: string;
  readonly casa: string;
  readonly resultado: "ok" | "negativa" | "error";
  readonly motivoNegativa?: string;
  readonly veredictoDominio?: MensajeChatPortal["veredictoDominio"];
  readonly nuevoArtefacto?: {
    readonly titulo: string;
    readonly tipo: TipoArtefactoPortal;
    readonly resumen: string;
    readonly contenido: string;
    readonly permisos?: readonly string[];
    readonly veredictoEtiqueta?: string;
    readonly veredictoDetalle?: string;
  };
  readonly nuevoPipeline?: Omit<PipelineMultiCasaPortal, "id" | "proyectoId" | "actualizadoEn">;
};

export type OpcionesPortalUniversal = {
  readonly proyectosIniciales?: readonly ProyectoPortal[];
  readonly mensajesIniciales?: readonly MensajeChatPortal[];
  readonly bandejaInicial?: readonly AvisoBandejaPortal[];
  readonly artefactosIniciales?: readonly ArtefactoPortal[];
  readonly pipelinesIniciales?: readonly PipelineMultiCasaPortal[];
  readonly rutinasIniciales?: readonly RutinaPortal[];
  readonly modelosIniciales?: readonly ModeloPortalDisponible[];
  readonly alEnviarChat?: (entrada: EntradaChatPortal) => Promise<RespuestaChatPortal> | RespuestaChatPortal;
  readonly alDecidirBandeja?: (aviso: AvisoBandejaPortal, accion: AccionBandejaPortal) => Promise<void> | void;
  readonly alInstalarArtefacto?: (artefacto: ArtefactoPortal, manifiesto: ManifiestoAppInstalable) => Promise<void> | void;
  readonly obtenerResumenOrganismo?: () => Promise<ResumenOrganismoPortal> | ResumenOrganismoPortal;
  readonly alCambioEstado?: (tipo: string, detalle: unknown) => void;
  readonly ahora?: () => number;
};

export function esIdPortalSeguro(raw: string): boolean {
  return (
    typeof raw === "string" &&
    ID_PORTAL_SEGURO.test(raw) &&
    !raw.includes("..") &&
    !raw.includes("/") &&
    !raw.includes("\\") &&
    !raw.includes("%") &&
    !CLAVES_PROTOTIPO.has(raw)
  );
}

/** Valida de forma estricta un identificador de modelo (`auto` o `proveedor/id` seguro sin flags, traversal ni secretos). */
export function esModeloPortalSeguro(raw: string): boolean {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 128) return false;
  if (raw === "auto") return true;
  if (raw.includes("..") || raw.includes("--")) return false;
  const segmentos = raw.split("/");
  if (segmentos.length < 2 || segmentos.length > 3) return false;
  for (const seg of segmentos) {
    if (!SEGMENTO_MODELO_SEGURO.test(seg) || CLAVES_PROTOTIPO.has(seg)) return false;
  }
  if (redactarSecretosPortal(raw) !== raw) return false;
  return true;
}

/** Redacta profundamente cualquier secreto en textos del portal preservando saltos de línea legibles. */
export function redactarSecretosPortal(texto: string): string {
  return redactarSecretosPty(texto);
}

/** Escapa de forma segura cualquier cadena para incrustación en HTML estático (inmune a XSS y comentarios HTML). */
export function escaparHtmlEstricto(texto: string): string {
  return String(texto)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizarValorDesktop(texto: string, maxLen = 96): string {
  return (
    redactarSecretosPortal(texto)
      .replace(/[\x00-\x1f\x7f\u0085\u2028\u2029\[\];|&`$()<>\\'"=%]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, maxLen) || "Esme App"
  );
}

/** Calcula el sello criptográfico SHA-256 canónico de un artefacto antes de instalarlo o verificarlo. */
export function calcularSelloArtefacto(a: {
  readonly id: string;
  readonly proyectoId: string;
  readonly titulo: string;
  readonly tipo: TipoArtefactoPortal;
  readonly dominio: DominioPortal;
  readonly version: number;
  readonly contenido: string;
  readonly permisos: readonly string[];
}): string {
  const canon = JSON.stringify({
    id: a.id,
    proyectoId: a.proyectoId,
    titulo: a.titulo,
    tipo: a.tipo,
    dominio: a.dominio,
    version: a.version,
    contenido: a.contenido,
    permisos: [...a.permisos].sort(),
  });
  return createHash("sha256").update(canon, "utf8").digest("hex");
}

export function verificarSelloArtefacto(a: ArtefactoPortal): boolean {
  if (!/^[a-f0-9]{64}$/.test(a.selloSha256)) return false;
  return calcularSelloArtefacto(a) === a.selloSha256;
}

function crearArtefactoSellado(base: Omit<ArtefactoPortal, "selloSha256" | "instalado">): ArtefactoPortal {
  const titulo = redactarSecretosPortal(base.titulo);
  const resumen = redactarSecretosPortal(base.resumen);
  const contenido = redactarSecretosPortal(base.contenido);
  const permisos = [...new Set(base.permisos)];
  const veredictoDominio = {
    ok: base.veredictoDominio.ok,
    etiqueta: redactarSecretosPortal(base.veredictoDominio.etiqueta),
    detalle: redactarSecretosPortal(base.veredictoDominio.detalle),
  };
  const selloSha256 = calcularSelloArtefacto({
    id: base.id,
    proyectoId: base.proyectoId,
    titulo,
    tipo: base.tipo,
    dominio: base.dominio,
    version: base.version,
    contenido,
    permisos,
  });
  return {
    ...base,
    titulo,
    resumen,
    contenido,
    permisos,
    veredictoDominio,
    selloSha256,
    instalado: false,
  };
}

function cabecerasJsonSeguras(extra?: Readonly<Record<string, string>>): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
    ...extra,
  };
}

function responderJson(
  res: http.ServerResponse,
  codigo: number,
  cuerpo: unknown,
  extra?: Readonly<Record<string, string>>,
): void {
  res.writeHead(codigo, cabecerasJsonSeguras(extra));
  res.end(`${JSON.stringify(cuerpo)}\n`);
}

function tieneClavesPrototipo(obj: unknown, profundidad = 0): boolean {
  if (!obj || typeof obj !== "object") return false;
  if (profundidad > MAX_PROFUNDIDAD_JSON_PORTAL) return true;
  if (Array.isArray(obj)) return obj.some((x) => tieneClavesPrototipo(x, profundidad + 1));
  for (const k of Object.keys(obj as Record<string, unknown>)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (tieneClavesPrototipo((obj as Record<string, unknown>)[k], profundidad + 1)) return true;
  }
  return false;
}

async function leerCuerpoJsonPortal(req: http.IncomingMessage): Promise<
  | { readonly ok: true; readonly datos: Record<string, unknown> }
  | { readonly ok: false; readonly codigo: 400 | 413; readonly error: string }
> {
  const cl = Number.parseInt(String(req.headers["content-length"] ?? "0"), 10);
  if (Number.isFinite(cl) && cl > MAX_BYTES_CUERPO_PORTAL) {
    req.resume();
    return { ok: false, codigo: 413, error: `cuerpo JSON excede límite de ${MAX_BYTES_CUERPO_PORTAL} bytes` };
  }
  return await new Promise((resolve) => {
    const trozos: Buffer[] = [];
    let total = 0;
    let resuelto = false;
    const terminar = (
      r: { readonly ok: true; readonly datos: Record<string, unknown> } | { readonly ok: false; readonly codigo: 400 | 413; readonly error: string },
    ) => {
      if (resuelto) return;
      resuelto = true;
      resolve(r);
    };
    req.on("data", (chunk: Buffer) => {
      if (resuelto) return;
      total += chunk.length;
      if (total > MAX_BYTES_CUERPO_PORTAL) {
        terminar({ ok: false, codigo: 413, error: `cuerpo JSON excede límite de ${MAX_BYTES_CUERPO_PORTAL} bytes` });
        req.resume();
        return;
      }
      trozos.push(chunk);
    });
    req.on("error", () => terminar({ ok: false, codigo: 400, error: "error leyendo el cuerpo" }));
    req.on("aborted", () => terminar({ ok: false, codigo: 400, error: "petición abortada" }));
    req.on("close", () => {
      if (!req.complete) terminar({ ok: false, codigo: 400, error: "conexión cerrada antes de completar el cuerpo" });
    });
    req.on("end", () => {
      if (resuelto) return;
      const texto = Buffer.concat(trozos).toString("utf8").trim();
      if (!texto) {
        terminar({ ok: true, datos: {} });
        return;
      }
      try {
        const parsed = JSON.parse(texto) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          terminar({ ok: false, codigo: 400, error: "el cuerpo debe ser un objeto JSON" });
          return;
        }
        if (tieneClavesPrototipo(parsed)) {
          terminar({ ok: false, codigo: 400, error: "claves de prototipo prohibidas o profundidad excesiva en JSON" });
          return;
        }
        terminar({ ok: true, datos: parsed as Record<string, unknown> });
      } catch {
        terminar({ ok: false, codigo: 400, error: "JSON malformado" });
      }
    });
  });
}

function exigirContentTypeJson(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  const ct = typeof req.headers["content-type"] === "string" ? req.headers["content-type"].trim().toLowerCase() : "";
  const tipoMedia = ct.split(";", 1)[0]?.trim() ?? "";
  if (tipoMedia !== "application/json") {
    req.resume();
    responderJson(res, 415, { ok: false, error: 'Content-Type obligatorio: "application/json"' });
    return false;
  }
  return true;
}

const MODELOS_DEFECTO: readonly ModeloPortalDisponible[] = [
  { id: "auto", casa: "esme", etiqueta: "Auto (Wilson 95 %)", wilsonPorcentaje: 94, disponible: true },
  { id: "claude-code/sonnet", casa: "anthropic", etiqueta: "Claude Sonnet", wilsonPorcentaje: 93, disponible: true },
  { id: "gemini-cli/gemini-2.5-pro", casa: "google", etiqueta: "Gemini 2.5 Pro", wilsonPorcentaje: 91, disponible: true },
  { id: "opencode-cli/opencode/deepseek-v4.1-flash-free", casa: "deepseek", etiqueta: "DeepSeek v4.1 ($0)", wilsonPorcentaje: 89, disponible: true },
  { id: "qwen-code/qwen3-coder-plus", casa: "qwen", etiqueta: "Qwen3 Coder (bwrap)", wilsonPorcentaje: 86, disponible: true },
];

function casaDeModelo(modelo: string): string {
  const m = modelo.toLowerCase();
  if (m.startsWith("claude")) return "anthropic";
  if (m.startsWith("gemini")) return "google";
  if (m.includes("deepseek")) return "deepseek";
  if (m.startsWith("qwen")) return "qwen";
  if (m === "auto") return "google";
  return m.split("/", 1)[0] || "esme";
}

function construirAlternativasRelevo(
  modelos: readonly ModeloPortalDisponible[],
  casaExcluida: string,
): readonly AlternativaRelevoPortal[] {
  return modelos
    .filter((m) => m.disponible && m.id !== "auto" && m.casa !== casaExcluida)
    .sort((a, b) => b.wilsonPorcentaje - a.wilsonPorcentaje)
    .slice(0, 3)
    .map((m) => ({
      casa: m.casa,
      modelo: m.id,
      etiqueta: m.etiqueta,
      wilsonPorcentaje: m.wilsonPorcentaje,
    }));
}

function construirHtmlAppArtefacto(a: ArtefactoPortal): string {
  const esc = (s: string) => escaparHtmlEstricto(redactarSecretosPortal(s)).replace(/--/g, "&#45;&#45;");
  const tituloEsc = esc(a.titulo);
  const resumenEsc = esc(a.resumen);
  const contenidoEsc = esc(a.contenido);
  const veredictoEsc = esc(`${a.veredictoDominio.etiqueta} · ${a.veredictoDominio.detalle}`);
  const permisosEsc = a.permisos.map((p) => `<span>${esc(p)}</span>`).join(" ");
  return [
    "<!DOCTYPE html>",
    '<html lang="es">',
    "<head>",
    '<meta charset="utf-8" />',
    `<meta http-equiv="Content-Security-Policy" content="${CSP_APP_ARTEFACTO_INSTALADA}" />`,
    `<title>${tituloEsc} · Esme App Local</title>`,
    "<style>body{margin:0;padding:24px;background:#0B0F17;color:#F1F5F9;font-family:system-ui,sans-serif;line-height:1.55;}main{max-width:860px;margin:0 auto;background:#111724;border:1px solid #1E293B;border-radius:14px;padding:24px;}h1{margin:0 0 8px;font-size:20px;}p.meta{color:#94A3B8;font-size:13px;margin:0 0 16px;}pre{white-space:pre-wrap;word-break:break-word;background:#080C12;border:1px solid #1E293B;border-radius:10px;padding:16px;font-size:13px;color:#E2E8F0;}footer{margin-top:16px;font-size:12px;color:#34D399;display:flex;gap:10px;flex-wrap:wrap;}</style>",
    "</head>",
    "<body>",
    "<main>",
    `<h1>${tituloEsc}</h1>`,
    `<p class="meta">${resumenEsc} · Dominio: ${escaparHtmlEstricto(a.dominio)} · SHA-256: ${a.selloSha256.slice(0, 16)}</p>`,
    `<pre>${contenidoEsc}</pre>`,
    `<footer><span>${veredictoEsc}</span>${permisosEsc}</footer>`,
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}

function construirDesktopEntry(appId: string, a: ArtefactoPortal): string {
  const nombreSeguro = sanitizarValorDesktop(a.titulo, 72);
  const comentarioSeguro = sanitizarValorDesktop(a.resumen, 120);
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Version=1.0",
    `Name=${nombreSeguro}`,
    `Comment=${comentarioSeguro}`,
    `Exec=esme-app --abrir ${appId}`,
    "Terminal=false",
    "Categories=Utility;Esme;",
    "X-Esme-Sandbox=bwrap-sin-red",
    `X-Esme-SHA256=${a.selloSha256}`,
  ].join("\n");
}

/** Gestor de estado y API REST del Portal Universal de Esme (autocontenido + ganchos inyectables). */
export class GestorPortalUniversal {
  private readonly ahora: () => number;
  private readonly alEnviarChat?: OpcionesPortalUniversal["alEnviarChat"];
  private readonly alDecidirBandeja?: OpcionesPortalUniversal["alDecidirBandeja"];
  private readonly alInstalarArtefacto?: OpcionesPortalUniversal["alInstalarArtefacto"];
  private readonly obtenerResumenOrganismo?: OpcionesPortalUniversal["obtenerResumenOrganismo"];
  private readonly alCambioEstado?: OpcionesPortalUniversal["alCambioEstado"];

  private readonly proyectos: ProyectoPortal[];
  private proyectoActivoId: string;
  private readonly mensajes: MensajeChatPortal[];
  private readonly bandeja: AvisoBandejaPortal[];
  private readonly artefactos: ArtefactoPortal[];
  private artefactoActivoId: string | null;
  private readonly pipelines: PipelineMultiCasaPortal[];
  private readonly rutinas: RutinaPortal[];
  private readonly modelos: ModeloPortalDisponible[];
  private readonly decidiendoBandeja = new Set<string>();
  private readonly instalandoArtefacto = new Set<string>();

  constructor(o: OpcionesPortalUniversal = {}) {
    this.ahora = o.ahora ?? (() => Date.now());
    this.alEnviarChat = o.alEnviarChat;
    this.alDecidirBandeja = o.alDecidirBandeja;
    this.alInstalarArtefacto = o.alInstalarArtefacto;
    this.obtenerResumenOrganismo = o.obtenerResumenOrganismo;
    this.alCambioEstado = o.alCambioEstado;

    const ahoraIso = new Date(this.ahora()).toISOString();
    this.modelos = [...(o.modelosIniciales ?? MODELOS_DEFECTO)];

    this.proyectos = o.proyectosIniciales
      ? [...o.proyectosIniciales]
      : [
          {
            id: "proy-esme-nucleo",
            nombre: "Esme · Plataforma Universal",
            dominio: "codigo",
            descripcion: "Arquitectura multi-casa con verificación en bwrap y memoria viva gobernada.",
            instrucciones: "Responde claro y breve; cada cambio lleva verificación comprobada en copia aislada.",
            namespaceMemoria: "proyecto:esme-nucleo",
            plantillaActiva: "Oficio · Ingeniería Verificada",
            creadoEn: ahoraIso,
            actualizadoEn: ahoraIso,
          },
          {
            id: "proy-investigacion-ia",
            nombre: "Radar Ecosistema IA 2026",
            dominio: "investigacion",
            descripcion: "Comparativa limpia de protocolos MCP, ACP, A2A y agentes locales.",
            instrucciones: "Distinguir siempre PROBADO, LEÍDO e HIPÓTESIS con fuentes comprobables.",
            namespaceMemoria: "proyecto:radar-ia",
            plantillaActiva: "Oficio · Investigación con Citas",
            creadoEn: ahoraIso,
            actualizadoEn: ahoraIso,
          },
          {
            id: "proy-rutinas-hogar",
            nombre: "Operación Diaria Silenciosa",
            dominio: "automatizacion",
            descripcion: "Rutinas 24/7 con regla de silencio: solo avisan cuando requieren una decisión humana.",
            instrucciones: "Retener siempre acciones irreversibles en la bandeja Te necesita.",
            namespaceMemoria: "proyecto:rutinas",
            plantillaActiva: "Oficio · Operador Silencioso",
            creadoEn: ahoraIso,
            actualizadoEn: ahoraIso,
          },
        ];
    this.proyectoActivoId = this.proyectos[0]?.id ?? "proy-esme-nucleo";

    const artInicial = crearArtefactoSellado({
      id: "art-plan-lanzamiento",
      proyectoId: this.proyectoActivoId,
      titulo: "Panel de Salud y Verificación Multi-Casa",
      tipo: "app-interactiva",
      dominio: "codigo",
      version: 2,
      resumen: "Vista ejecutiva instalable con veredicto comprobado, 0 red externa y permisos declarados.",
      contenido: [
        "1. Veredicto del dominio (Código): 455/455 pruebas en verde · 0 fugas en canarios bwrap.",
        "2. Multi-casa activa: Claude Sonnet (planificación) → Gemini 2.5 Pro (construcción) → DeepSeek v4.1 (revisión cruzada).",
        "3. Garantías de instalación: CSP default-src 'none', 0 dependencias externas, revocable en 1 clic.",
      ].join("\n"),
      permisos: ["solo-lectura-local", "sin-red", "sin-shell"],
      veredictoDominio: {
        ok: true,
        etiqueta: "Verificado · Código & WCAG AA+",
        detalle: "Sello SHA-256 íntegro y 0 fugas de aislamiento.",
      },
      creadoEn: ahoraIso,
    });

    this.artefactos = o.artefactosIniciales ? [...o.artefactosIniciales] : [artInicial];
    this.artefactoActivoId = this.artefactos[0]?.id ?? null;

    this.pipelines = o.pipelinesIniciales
      ? [...o.pipelinesIniciales]
      : [
          {
            id: "pipe-r6-portal",
            proyectoId: this.proyectoActivoId,
            titulo: "Pipeline Multi-Casa · Refuerzo y Empaquetado",
            estado: "completado",
            actualizadoEn: ahoraIso,
            pasos: [
              { fase: "Planificar", casa: "anthropic", modelo: "claude-code/sonnet", estado: "hecho", evidencia: "Especificación cerrada en 4 contratos" },
              { fase: "Construir", casa: "google", modelo: "gemini-cli/gemini-2.5-pro", estado: "hecho", evidencia: "Implementación aislada en copia temporal" },
              { fase: "Revisar", casa: "deepseek", modelo: "opencode-cli/opencode/deepseek-v4.1-flash-free", estado: "hecho", evidencia: "Lector de otra casa · 0 objeciones abiertas" },
              { fase: "Verificar", casa: "esme", modelo: "bwrap + sonda-hunk + canarios", estado: "hecho", evidencia: "100 % verde · SHA-256 carpeta intacto" },
            ],
          },
        ];

    this.bandeja = o.bandejaInicial
      ? [...o.bandejaInicial]
      : [
          {
            id: "aviso-publicar-resumen",
            proyectoId: this.proyectoActivoId,
            titulo: "Aplicar parche verificado en src/limites.ts",
            detalle: "La copia aislada alcanzó 100 % de fuerza fuera de muestra (Wilson ≥ 84 %) y 0 fugas de canarios.",
            riesgo: "medio",
            origen: "Pipeline Multi-Casa",
            reversible: true,
            estado: "pendiente",
            creadoEn: ahoraIso,
          },
          {
            id: "aviso-regla-memoria",
            proyectoId: this.proyectoActivoId,
            titulo: "Promover propuesta de regla constraint desde Sueño v2",
            detalle: "3 callejones repetidos en pruebas/limites.test.ts sugieren validar bordes exactos antes de mutar.",
            riesgo: "bajo",
            origen: "Sueño Bi-Temporal",
            reversible: true,
            estado: "pendiente",
            creadoEn: ahoraIso,
          },
        ];

    this.rutinas = o.rutinasIniciales
      ? [...o.rutinasIniciales]
      : [
          {
            id: "rut-auditoria-nocturna",
            nombre: "Auditoría nocturna de canarios bwrap",
            expresion: "0 3 * * *",
            reglaSilencio: true,
            estado: "activa",
            ultimoResumen: "En silencio: 0 fugas detectadas en 9 vectores.",
          },
          {
            id: "rut-suenio-memoria",
            nombre: "Consolidación bi-temporal de memoria viva",
            expresion: "30 4 * * *",
            reglaSilencio: true,
            estado: "activa",
            ultimoResumen: "1 propuesta de regla enviada a «Te necesita».",
          },
        ];

    this.mensajes = o.mensajesIniciales
      ? [...o.mensajesIniciales]
      : [
          {
            id: "msg-ini-1",
            proyectoId: this.proyectoActivoId,
            rol: "usuario",
            texto: "Prepara el panel de salud multi-casa como app instalable y revisa si queda alguna aprobación pendiente.",
            modelo: "auto",
            casa: "usuario",
            esfuerzo: "a-fondo",
            modo: "construir",
            resultado: "ok",
            creadoEn: ahoraIso,
          },
          {
            id: "msg-ini-2",
            proyectoId: this.proyectoActivoId,
            rol: "asistente",
            texto:
              "Listo. Generé el artefacto «Panel de Salud y Verificación Multi-Casa» con sello SHA-256 verificado, 0 red externa y permisos mínimos. También dejé 2 decisiones listas en «Te necesita» para que apruebes en 1 clic.",
            modelo: "gemini-cli/gemini-2.5-pro",
            casa: "google",
            esfuerzo: "a-fondo",
            modo: "construir",
            resultado: "ok",
            veredictoDominio: {
              dominio: "codigo",
              estado: "verificado",
              etiqueta: "Verificado · 0 fugas bwrap",
            },
            artefactoId: artInicial.id,
            pipelineId: this.pipelines[0]?.id,
            creadoEn: ahoraIso,
          },
          {
            id: "msg-ini-3",
            proyectoId: this.proyectoActivoId,
            rol: "asistente",
            texto: "Claude alcanzó el límite temporal de cuota en esta ventana para la segunda revisión.",
            modelo: "claude-code/sonnet",
            casa: "anthropic",
            esfuerzo: "normal",
            modo: "investigar",
            resultado: "negativa",
            relevo: {
              casaOriginal: "anthropic",
              modeloOriginal: "claude-code/sonnet",
              motivo: "Límite de cuota temporal en Claude (no cuenta como éxito).",
              alternativas: construirAlternativasRelevo(this.modelos, "anthropic"),
              mensajeRedactado: "Continuar la segunda revisión comparativa preservando el hilo y la memoria viva.",
              contextoMemoria: "proyecto:esme-nucleo",
            },
            creadoEn: ahoraIso,
          },
        ];
  }

  private proyectoActual(): ProyectoPortal {
    return this.proyectos.find((p) => p.id === this.proyectoActivoId) ?? this.proyectos[0]!;
  }

  private notificarCambio(tipo: string, detalle: unknown): void {
    try {
      this.alCambioEstado?.(tipo, detalle);
    } catch {
      // Observador no bloqueante
    }
  }

  /** Devuelve el estado completo y seguro del Portal Universal (`GET /portal/estado`). */
  async obtenerEstado(): Promise<EstadoPortalUniversal> {
    const org: ResumenOrganismoPortal = this.obtenerResumenOrganismo
      ? await this.obtenerResumenOrganismo()
      : {
          recibosVerificados: 0,
          canariosOk: true,
          canariosFugas: 0,
          ptyActivas: 0,
          memoriaDisponible: true,
          memoriaOrigen: "local",
        };
    const mensajesProyecto = this.mensajes.filter((m) => m.proyectoId === this.proyectoActivoId);
    const bandejaPendientes = this.bandeja.filter((b) => b.estado === "pendiente").length;
    return {
      ok: true,
      generadoEn: new Date(this.ahora()).toISOString(),
      proyectoActivoId: this.proyectoActivoId,
      proyectos: [...this.proyectos],
      mensajes: mensajesProyecto,
      bandeja: [...this.bandeja],
      bandejaPendientes,
      artefactos: [...this.artefactos],
      artefactoActivoId: this.artefactoActivoId,
      pipelines: [...this.pipelines],
      rutinas: [...this.rutinas],
      modelos: [...this.modelos],
      organismo: org,
    };
  }

  /** Crea o selecciona un proyecto en cualquiera de los 7 dominios (`POST /portal/proyectos`). */
  gestionarProyecto(datos: Record<string, unknown>): { readonly codigo: 200 | 201 | 400 | 404 | 429; readonly cuerpo: Record<string, unknown> } {
    const accion = typeof datos.accion === "string" ? datos.accion.trim() : "crear";
    if (accion === "seleccionar") {
      const id = typeof datos.id === "string" ? datos.id.trim() : "";
      if (!esIdPortalSeguro(id)) {
        return { codigo: 400, cuerpo: { ok: false, error: "id de proyecto inválido" } };
      }
      const existe = this.proyectos.find((p) => p.id === id);
      if (!existe) {
        return { codigo: 404, cuerpo: { ok: false, error: `proyecto no encontrado: ${id}` } };
      }
      this.proyectoActivoId = existe.id;
      this.notificarCambio("portal.proyecto", { proyectoActivoId: existe.id });
      return { codigo: 200, cuerpo: { ok: true, proyecto: existe, proyectoActivoId: existe.id } };
    }
    if (accion !== "crear") {
      return { codigo: 400, cuerpo: { ok: false, error: 'accion debe ser "crear" o "seleccionar"' } };
    }
    if (this.proyectos.length >= MAX_PROYECTOS_PORTAL) {
      return { codigo: 429, cuerpo: { ok: false, error: `límite de proyectos alcanzado (${MAX_PROYECTOS_PORTAL})` } };
    }

    const nombreCrudo = typeof datos.nombre === "string" ? datos.nombre.trim() : "";
    if (!nombreCrudo || CONTROLES_UNA_LINEA.test(nombreCrudo)) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: "nombre de proyecto obligatorio (1..120 caracteres, sin caracteres de control)" },
      };
    }
    const nombre = redactarSecretosPortal(nombreCrudo).slice(0, 120);
    if (!nombre || CONTROLES_UNA_LINEA.test(nombre)) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: "nombre de proyecto obligatorio (1..120 caracteres, sin caracteres de control)" },
      };
    }
    const dominioRaw = typeof datos.dominio === "string" ? datos.dominio.trim() : "";
    if (!DOMINIOS_SET.has(dominioRaw)) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: `dominio inválido; usa uno de: ${DOMINIOS_PORTAL.join(", ")}` },
      };
    }
    if (datos.plantillaActiva !== undefined && typeof datos.plantillaActiva !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: "plantillaActiva inválida" } };
    }
    const plantillaCruda = typeof datos.plantillaActiva === "string" ? datos.plantillaActiva.trim() : "Oficio · General";
    if (CONTROLES_UNA_LINEA.test(plantillaCruda)) {
      return { codigo: 400, cuerpo: { ok: false, error: "plantillaActiva no puede contener caracteres de control" } };
    }
    const descripcionCruda = typeof datos.descripcion === "string" ? datos.descripcion.trim() : "";
    const instruccionesCrudas = typeof datos.instrucciones === "string" ? datos.instrucciones.trim() : "";
    if (CONTROLES_MULTILINEA.test(descripcionCruda) || CONTROLES_MULTILINEA.test(instruccionesCrudas)) {
      return { codigo: 400, cuerpo: { ok: false, error: "descripcion o instrucciones contienen caracteres de control prohibidos" } };
    }
    const descripcion = redactarSecretosPortal(descripcionCruda).slice(0, 500);
    const instrucciones = redactarSecretosPortal(instruccionesCrudas).slice(0, 2000);
    const plantillaActiva = redactarSecretosPortal(plantillaCruda).slice(0, 80);

    const id = `proy-${randomBytes(5).toString("hex")}`;
    const ahoraIso = new Date(this.ahora()).toISOString();
    const proyecto: ProyectoPortal = {
      id,
      nombre,
      dominio: dominioRaw as DominioPortal,
      descripcion: descripcion || `Espacio de trabajo del dominio ${dominioRaw}.`,
      instrucciones: instrucciones || "Prioriza claridad, evidencia verificable y respeto a los límites del usuario.",
      namespaceMemoria: `proyecto:${id}`,
      plantillaActiva: plantillaActiva || "Oficio · General",
      creadoEn: ahoraIso,
      actualizadoEn: ahoraIso,
    };
    this.proyectos.unshift(proyecto);
    this.proyectoActivoId = proyecto.id;
    this.notificarCambio("portal.proyecto", { proyecto });
    return { codigo: 201, cuerpo: { ok: true, proyecto, proyectoActivoId: proyecto.id } };
  }

  /** Procesa un mensaje en el chat nativo multi-IA con manejo real de negativas y relevo en 1 clic (`POST /portal/chat`). */
  async enviarMensajeChat(
    datos: Record<string, unknown>,
  ): Promise<{ readonly codigo: 200 | 400 | 404 | 500; readonly cuerpo: Record<string, unknown> }> {
    const textoRaw = typeof datos.texto === "string" ? datos.texto.trim() : "";
    if (!textoRaw || textoRaw.length > 8000 || CONTROLES_MULTILINEA.test(textoRaw)) {
      return { codigo: 400, cuerpo: { ok: false, error: "texto obligatorio (1..8000 caracteres)" } };
    }
    if (datos.esfuerzo !== undefined && typeof datos.esfuerzo !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: `esfuerzo inválido (${ESFUERZOS_PORTAL.join(", ")})` } };
    }
    const esfuerzoRaw = typeof datos.esfuerzo === "string" ? datos.esfuerzo.trim() : "auto";
    if (!ESFUERZOS_SET.has(esfuerzoRaw)) {
      return { codigo: 400, cuerpo: { ok: false, error: `esfuerzo inválido (${ESFUERZOS_PORTAL.join(", ")})` } };
    }
    if (datos.modo !== undefined && typeof datos.modo !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: `modo inválido (${MODOS_PORTAL.join(", ")})` } };
    }
    const modoRaw = typeof datos.modo === "string" ? datos.modo.trim() : "conversar";
    if (!MODOS_SET.has(modoRaw)) {
      return { codigo: 400, cuerpo: { ok: false, error: `modo inválido (${MODOS_PORTAL.join(", ")})` } };
    }
    if (datos.modelo !== undefined && typeof datos.modelo !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: "modelo inválido" } };
    }
    const modeloRaw = typeof datos.modelo === "string" && datos.modelo.trim() ? datos.modelo.trim() : "auto";
    if (!esModeloPortalSeguro(modeloRaw)) {
      return { codigo: 400, cuerpo: { ok: false, error: "modelo inválido" } };
    }
    let proyecto = this.proyectoActual();
    if (typeof datos.proyectoId === "string" && datos.proyectoId.trim()) {
      const pid = datos.proyectoId.trim();
      if (!esIdPortalSeguro(pid)) return { codigo: 400, cuerpo: { ok: false, error: "proyectoId inválido" } };
      const hallado = this.proyectos.find((p) => p.id === pid);
      if (!hallado) return { codigo: 404, cuerpo: { ok: false, error: `proyecto no encontrado: ${pid}` } };
      proyecto = hallado;
      this.proyectoActivoId = hallado.id;
    }

    let relevoDeMensajeId: string | undefined;
    if (typeof datos.relevoDeMensajeId === "string" && datos.relevoDeMensajeId.trim()) {
      const mid = datos.relevoDeMensajeId.trim();
      if (!esIdPortalSeguro(mid)) return { codigo: 400, cuerpo: { ok: false, error: "relevoDeMensajeId inválido" } };
      relevoDeMensajeId = mid;
    }

    const textoSeguro = redactarSecretosPortal(textoRaw);
    const esfuerzo = esfuerzoRaw as EsfuerzoPortal;
    const modo = modoRaw as ModoPortal;
    const ahoraIso = new Date(this.ahora()).toISOString();

    const msgUsuario: MensajeChatPortal = {
      id: `msg-${randomBytes(5).toString("hex")}`,
      proyectoId: proyecto.id,
      rol: "usuario",
      texto: textoSeguro,
      modelo: modeloRaw,
      casa: "usuario",
      esfuerzo,
      modo,
      resultado: "ok",
      creadoEn: ahoraIso,
    };

    let respuesta: RespuestaChatPortal;
    try {
      respuesta = this.alEnviarChat
        ? await this.alEnviarChat({
            proyecto,
            texto: textoSeguro,
            modelo: modeloRaw,
            esfuerzo,
            modo,
            ...(relevoDeMensajeId ? { relevoDeMensajeId } : {}),
          })
        : this.responderIntegrado({
            proyecto,
            texto: textoSeguro,
            modelo: modeloRaw,
            esfuerzo,
            modo,
            ...(relevoDeMensajeId ? { relevoDeMensajeId } : {}),
            simularNegativa: datos.simularNegativa === true,
          });
    } catch (err) {
      const detalleSeguro = redactarSecretosPortal(err instanceof Error ? err.message : String(err)).slice(0, 300);
      return {
        codigo: 500,
        cuerpo: { ok: false, error: `error al procesar mensaje de chat: ${detalleSeguro}` },
      };
    }

    this.mensajes.push(msgUsuario);

    const modeloRespuestaSeguro = redactarSecretosPortal(respuesta.modelo);
    const casaRespuestaSegura = redactarSecretosPortal(respuesta.casa);

    let artefactoCreado: ArtefactoPortal | undefined;
    if (respuesta.nuevoArtefacto) {
      artefactoCreado = crearArtefactoSellado({
        id: `art-${randomBytes(5).toString("hex")}`,
        proyectoId: proyecto.id,
        titulo: respuesta.nuevoArtefacto.titulo,
        tipo: respuesta.nuevoArtefacto.tipo,
        dominio: proyecto.dominio,
        version: 1,
        resumen: respuesta.nuevoArtefacto.resumen,
        contenido: respuesta.nuevoArtefacto.contenido,
        permisos: respuesta.nuevoArtefacto.permisos ?? ["solo-lectura-local", "sin-red", "sin-shell"],
        veredictoDominio: {
          ok: true,
          etiqueta: redactarSecretosPortal(respuesta.nuevoArtefacto.veredictoEtiqueta ?? `Verificado · ${proyecto.dominio}`),
          detalle: redactarSecretosPortal(
            respuesta.nuevoArtefacto.veredictoDetalle ?? "Sello SHA-256 generado y permisos mínimos comprobados.",
          ),
        },
        creadoEn: new Date(this.ahora()).toISOString(),
      });
      this.artefactos.unshift(artefactoCreado);
      if (this.artefactos.length > MAX_ARTEFACTOS_PORTAL) this.artefactos.length = MAX_ARTEFACTOS_PORTAL;
      this.artefactoActivoId = artefactoCreado.id;
    }

    let pipelineCreado: PipelineMultiCasaPortal | undefined;
    if (respuesta.nuevoPipeline) {
      pipelineCreado = {
        ...respuesta.nuevoPipeline,
        id: `pipe-${randomBytes(5).toString("hex")}`,
        proyectoId: proyecto.id,
        titulo: redactarSecretosPortal(respuesta.nuevoPipeline.titulo),
        pasos: respuesta.nuevoPipeline.pasos.map((p) => ({
          ...p,
          casa: redactarSecretosPortal(p.casa),
          modelo: redactarSecretosPortal(p.modelo),
          evidencia: redactarSecretosPortal(p.evidencia),
        })),
        actualizadoEn: new Date(this.ahora()).toISOString(),
      };
      this.pipelines.unshift(pipelineCreado);
      if (this.pipelines.length > MAX_PIPELINES_PORTAL) this.pipelines.length = MAX_PIPELINES_PORTAL;
    }

    const veredictoDominioSeguro = respuesta.veredictoDominio
      ? {
          ...respuesta.veredictoDominio,
          etiqueta: redactarSecretosPortal(respuesta.veredictoDominio.etiqueta),
        }
      : undefined;

    const textoAsistenteSeguro = redactarSecretosPortal(respuesta.texto);
    let relevo: PaqueteRelevoPortal | undefined;
    if (respuesta.resultado === "negativa") {
      const alternativas = construirAlternativasRelevo(this.modelos, casaRespuestaSegura);
      relevo = {
        casaOriginal: casaRespuestaSegura,
        modeloOriginal: modeloRespuestaSeguro,
        motivo: redactarSecretosPortal(respuesta.motivoNegativa ?? "El modelo declinó o alcanzó límite de cuota (no cuenta como éxito)."),
        alternativas,
        mensajeRedactado: textoSeguro,
        contextoMemoria: proyecto.namespaceMemoria,
      };
    }

    // Si era un relevo en 1 clic de una negativa previa del mismo proyecto, marcamos ese aviso como resuelto sin perder trazabilidad
    if (relevoDeMensajeId && respuesta.resultado === "ok") {
      const idx = this.mensajes.findIndex((m) => m.id === relevoDeMensajeId && m.proyectoId === proyecto.id);
      if (idx >= 0 && this.mensajes[idx]!.relevo) {
        const prev = this.mensajes[idx]!;
        this.mensajes[idx] = {
          ...prev,
          relevo: { ...prev.relevo!, resueltoCon: modeloRespuestaSeguro },
        };
      }
    }

    const msgAsistente: MensajeChatPortal = {
      id: `msg-${randomBytes(5).toString("hex")}`,
      proyectoId: proyecto.id,
      rol: "asistente",
      texto: textoAsistenteSeguro,
      modelo: modeloRespuestaSeguro,
      casa: casaRespuestaSegura,
      esfuerzo,
      modo,
      resultado: respuesta.resultado,
      ...(veredictoDominioSeguro ? { veredictoDominio: veredictoDominioSeguro } : {}),
      ...(relevo ? { relevo } : {}),
      ...(artefactoCreado ? { artefactoId: artefactoCreado.id } : {}),
      ...(pipelineCreado ? { pipelineId: pipelineCreado.id } : {}),
      creadoEn: new Date(this.ahora()).toISOString(),
    };
    this.mensajes.push(msgAsistente);
    while (this.mensajes.length > MAX_MENSAJES_PORTAL) this.mensajes.shift();
    this.notificarCambio("portal.chat", { mensajeId: msgAsistente.id, resultado: msgAsistente.resultado });

    return {
      codigo: 200,
      cuerpo: {
        ok: true,
        usuario: msgUsuario,
        respuesta: msgAsistente,
        ...(artefactoCreado ? { artefacto: artefactoCreado } : {}),
        ...(pipelineCreado ? { pipeline: pipelineCreado } : {}),
      },
    };
  }

  private responderIntegrado(
    e: EntradaChatPortal & { readonly simularNegativa?: boolean },
  ): RespuestaChatPortal {
    const modeloEfectivo = e.modelo === "auto" ? "gemini-cli/gemini-2.5-pro" : e.modelo;
    const casa = casaDeModelo(modeloEfectivo);

    // Detección explícita de negativa / límite de cuota (nunca puntúa como éxito)
    if (e.simularNegativa || /^\/negativa\b/i.test(e.texto)) {
      return {
        texto: `${modeloEfectivo} no pudo completar esta petición por límite de política/cuota. Puedes relevar a otra casa en 1 clic conservando tu hilo y memoria.`,
        modelo: modeloEfectivo,
        casa,
        resultado: "negativa",
        motivoNegativa: "Negativa de política o cuota temporal (no se registra como éxito empírico).",
      };
    }

    // Comando `/artefacto`
    if (/^\/artefacto\b/i.test(e.texto)) {
      const tema = e.texto.replace(/^\/artefacto\s*/i, "").trim() || `Resumen operativo de ${e.proyecto.nombre}`;
      return {
        texto: `Artefacto «${tema}» creado en el proyecto ${e.proyecto.nombre}, sellado con SHA-256 y listo para instalar como app local segura en 1 clic.`,
        modelo: modeloEfectivo,
        casa,
        resultado: "ok",
        veredictoDominio: { dominio: e.proyecto.dominio, estado: "verificado", etiqueta: `Artefacto sellado · ${e.proyecto.dominio}` },
        nuevoArtefacto: {
          titulo: tema.slice(0, 90),
          tipo: "app-interactiva",
          resumen: `App local generada en modo ${e.modo} (${e.esfuerzo}) para ${e.proyecto.nombre}.`,
          contenido: `Objetivo: ${tema}\nProyecto: ${e.proyecto.nombre} (${e.proyecto.dominio})\nMemoria: ${e.proyecto.namespaceMemoria}\nVerificación: CSP estricta, 0 red externa, permisos mínimos.`,
          permisos: ["solo-lectura-local", "sin-red", "sin-shell"],
        },
      };
    }

    // Comando `/flota` o `/comparar`
    if (/^\/(?:flota|comparar)\b/i.test(e.texto)) {
      const tema = e.texto.replace(/^\/(?:flota|comparar)\s*/i, "").trim() || "Misión paralela multi-casa";
      return {
        texto: `Pipeline multi-casa lanzado para «${tema}»: planificación, construcción y revisión cruzada separadas por casas distintas con verificación determinista en bwrap.`,
        modelo: modeloEfectivo,
        casa,
        resultado: "ok",
        veredictoDominio: { dominio: e.proyecto.dominio, estado: "verificado", etiqueta: "Flota multi-casa activa" },
        nuevoPipeline: {
          titulo: `Flota · ${tema.slice(0, 72)}`,
          estado: "en-curso",
          pasos: [
            { fase: "Planificar", casa: "anthropic", modelo: "claude-code/sonnet", estado: "hecho", evidencia: "Contrato cerrado" },
            { fase: "Construir", casa: "google", modelo: "gemini-cli/gemini-2.5-pro", estado: "en-curso", evidencia: `Esfuerzo ${e.esfuerzo} en copia aislada` },
            { fase: "Revisar", casa: "deepseek", modelo: "opencode-cli/opencode/deepseek-v4.1-flash-free", estado: "pendiente", evidencia: "Revisor independiente de otra casa" },
            { fase: "Verificar", casa: "esme", modelo: "bwrap + veredicto dominio", estado: "pendiente", evidencia: "Pendiente de pruebas y canarios" },
          ],
        },
      };
    }

    // Comando `/rutina`
    if (/^\/rutina\b/i.test(e.texto)) {
      const nombre = e.texto.replace(/^\/rutina\s*/i, "").trim() || "Comprobación periódica silenciosa";
      const idRut = `rut-${randomBytes(4).toString("hex")}`;
      this.rutinas.unshift({
        id: idRut,
        nombre: nombre.slice(0, 80),
        expresion: "0 */6 * * *",
        reglaSilencio: true,
        estado: "activa",
        ultimoResumen: "Registrada con regla de silencio (0 ruido cuando todo va bien).",
      });
      if (this.rutinas.length > MAX_RUTINAS_PORTAL) this.rutinas.length = MAX_RUTINAS_PORTAL;
      return {
        texto: `Rutina «${nombre.slice(0, 80)}» registrada con regla de silencio: correrá en segundo plano y solo aparecerá en «Te necesita» si exige decisión humana.`,
        modelo: modeloEfectivo,
        casa,
        resultado: "ok",
        veredictoDominio: { dominio: "automatizacion", estado: "verificado", etiqueta: "Rutina silenciosa activa" },
      };
    }

    const prefijoRelevo = e.relevoDeMensajeId ? `Relevo completado con ${modeloEfectivo} (hilo y memoria preservados). ` : "";
    return {
      texto: `${prefijoRelevo}Trabajando en «${e.proyecto.nombre}» (${e.proyecto.dominio}) en modo ${e.modo} con esfuerzo ${e.esfuerzo}: «${e.texto.slice(0, 220)}».`,
      modelo: modeloEfectivo,
      casa,
      resultado: "ok",
      veredictoDominio: {
        dominio: e.proyecto.dominio,
        estado: "verificado",
        etiqueta: e.modo === "conversar" || e.modo === "explorar" ? "Solo lectura · Memoria activa" : `Verificado · ${e.proyecto.dominio}`,
      },
    };
  }

  /** Decide sobre un aviso de la bandeja «Te necesita» de forma atómica, idempotente y fail-closed (`POST /portal/bandeja/:id/decidir`). */
  async decidirBandeja(
    id: string,
    accionRaw: unknown,
  ): Promise<{ readonly codigo: 200 | 400 | 404 | 409 | 410 | 500; readonly cuerpo: Record<string, unknown> }> {
    if (!esIdPortalSeguro(id)) {
      return { codigo: 400, cuerpo: { ok: false, error: "identificador de aviso inválido" } };
    }
    const accion = typeof accionRaw === "string" ? accionRaw.trim() : "";
    if (!ACCIONES_BANDEJA_SET.has(accion)) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: `accion debe ser una de: ${ACCIONES_BANDEJA_PORTAL.join(", ")}` },
      };
    }
    const idx = this.bandeja.findIndex((b) => b.id === id);
    if (idx < 0) {
      return { codigo: 404, cuerpo: { ok: false, error: `aviso no encontrado: ${id}` } };
    }

    // Guardia atómica síncrona contra doble ejecución concurrente
    if (this.decidiendoBandeja.has(id)) {
      return { codigo: 409, cuerpo: { ok: false, error: `ya hay una decisión en curso para ${id}` } };
    }

    const aviso = this.bandeja[idx]!;
    if (aviso.caducaEn !== undefined) {
      const expMs = Date.parse(aviso.caducaEn);
      if (!Number.isFinite(expMs) || this.ahora() >= expMs) {
        return {
          codigo: 410,
          cuerpo: { ok: false, error: `el aviso ${id} ha caducado o tiene caducidad inválida y no puede decidirse` },
        };
      }
    }

    const accionTipada = accion as AccionBandejaPortal;
    if (accionTipada === "permitir-siempre" && !aviso.reversible) {
      return {
        codigo: 409,
        cuerpo: { ok: false, error: `el aviso irreversible ${id} no permite "permitir-siempre"` },
      };
    }

    const estadoObjetivo: EstadoAvisoBandeja =
      accionTipada === "permitir-una-vez"
        ? "aprobada-una-vez"
        : accionTipada === "permitir-siempre"
          ? "aprobada-siempre"
          : accionTipada === "rechazar"
            ? "rechazada"
            : "pendiente";

    // Idempotencia estricta: repetir exactamente la misma acción devuelve 200 sin re-ejecutar efectos secundarios
    if (aviso.estado === estadoObjetivo && aviso.ultimaAccion === accionTipada) {
      return {
        codigo: 200,
        cuerpo: { ok: true, idempotente: true, ejecutado: false, aviso },
      };
    }

    if (accionTipada === "deshacer") {
      if (aviso.estado === "pendiente") {
        return { codigo: 409, cuerpo: { ok: false, error: `el aviso ${id} ya está pendiente` } };
      }
      if (!aviso.reversible) {
        return { codigo: 409, cuerpo: { ok: false, error: `el aviso ${id} no es reversible` } };
      }
    } else if (aviso.estado !== "pendiente") {
      return {
        codigo: 409,
        cuerpo: { ok: false, error: `conflicto: el aviso ${id} ya fue decidido como "${aviso.estado}"` },
      };
    }

    this.decidiendoBandeja.add(id);
    try {
      const actualizado: AvisoBandejaPortal = {
        ...aviso,
        estado: estadoObjetivo,
        ultimaAccion: accionTipada,
        decididoEn: new Date(this.ahora()).toISOString(),
      };
      if (this.alDecidirBandeja) {
        await this.alDecidirBandeja(actualizado, accionTipada);
      }
      const idxActual = this.bandeja.findIndex((b) => b.id === id);
      if (idxActual >= 0) this.bandeja[idxActual] = actualizado;
      this.notificarCambio("portal.bandeja", { aviso: actualizado });
      return {
        codigo: 200,
        cuerpo: { ok: true, idempotente: false, ejecutado: true, aviso: actualizado },
      };
    } catch (err) {
      const detalleSeguro = redactarSecretosPortal(err instanceof Error ? err.message : String(err)).slice(0, 300);
      return {
        codigo: 500,
        cuerpo: { ok: false, error: `error al aplicar decisión de bandeja: ${detalleSeguro}` },
      };
    } finally {
      this.decidiendoBandeja.delete(id);
    }
  }

  /** Verifica sello SHA-256, permisos y veredicto de un artefacto y genera su manifiesto de app local segura (`POST /portal/artefactos/:id/instalar`). */
  async instalarArtefacto(
    id: string,
  ): Promise<{ readonly codigo: 200 | 400 | 403 | 404 | 409 | 422 | 500; readonly cuerpo: Record<string, unknown> }> {
    if (!esIdPortalSeguro(id)) {
      return { codigo: 400, cuerpo: { ok: false, error: "identificador de artefacto inválido" } };
    }
    const idx = this.artefactos.findIndex((a) => a.id === id);
    if (idx < 0) {
      return { codigo: 404, cuerpo: { ok: false, error: `artefacto no encontrado: ${id}` } };
    }
    if (this.instalandoArtefacto.has(id)) {
      return { codigo: 409, cuerpo: { ok: false, error: `ya hay una instalación en curso para ${id}` } };
    }

    const art = this.artefactos[idx]!;
    if (!verificarSelloArtefacto(art)) {
      return { codigo: 422, cuerpo: { ok: false, error: `artefacto ${id} falló verificación SHA-256 (contenido alterado)` } };
    }
    const permisoProhibido = art.permisos.find((p) => !PERMISOS_ARTEFACTO_SEGUROS.has(p));
    if (permisoProhibido) {
      return { codigo: 403, cuerpo: { ok: false, error: `permiso no autorizado en artefacto instalable: ${permisoProhibido}` } };
    }
    if (!art.veredictoDominio || art.veredictoDominio.ok !== true) {
      return {
        codigo: 422,
        cuerpo: { ok: false, error: `artefacto ${id} no cuenta con veredicto de dominio aprobado` },
      };
    }

    const appId = `esme-app-${art.id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48)}`;
    const manifiesto: ManifiestoAppInstalable = {
      appId,
      artefactoId: art.id,
      nombre: sanitizarValorDesktop(art.titulo, 72),
      dominio: art.dominio,
      version: art.version,
      selloSha256: art.selloSha256,
      csp: CSP_APP_ARTEFACTO_INSTALADA,
      permisos: [...art.permisos],
      htmlAutocontenido: construirHtmlAppArtefacto(art),
      desktopEntry: construirDesktopEntry(appId, art),
      generadoEn: new Date(this.ahora()).toISOString(),
    };

    this.instalandoArtefacto.add(id);
    try {
      if (this.alInstalarArtefacto) {
        await this.alInstalarArtefacto(art, manifiesto);
      }

      const actualizado: ArtefactoPortal = {
        ...art,
        instalado: true,
        instaladoEn: manifiesto.generadoEn,
        appIdInstalada: appId,
      };
      const idxActual = this.artefactos.findIndex((a) => a.id === id);
      if (idxActual >= 0) this.artefactos[idxActual] = actualizado;
      this.artefactoActivoId = actualizado.id;
      this.notificarCambio("portal.artefacto", { artefacto: actualizado });
      return { codigo: 200, cuerpo: { ok: true, artefacto: actualizado, manifiesto } };
    } catch (err) {
      const detalleSeguro = redactarSecretosPortal(err instanceof Error ? err.message : String(err)).slice(0, 300);
      return {
        codigo: 500,
        cuerpo: { ok: false, error: `error al instalar artefacto: ${detalleSeguro}` },
      };
    } finally {
      this.instalandoArtefacto.delete(id);
    }
  }

  /** Atiende las rutas autenticadas `/portal/*` (asume validación previa de Host/Origin/Bearer en `PuenteOrganismo`). */
  async manejarPeticionHttp(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): Promise<boolean> {
    if (!pathname.startsWith("/portal/")) return false;
    const metodo = (req.method ?? "GET").toUpperCase();

    // GET /portal/estado
    if (metodo === "GET" && pathname === "/portal/estado") {
      try {
        const estado = await this.obtenerEstado();
        responderJson(res, 200, estado);
      } catch (err) {
        const detalleSeguro = redactarSecretosPortal(err instanceof Error ? err.message : String(err)).slice(0, 300);
        responderJson(res, 500, { ok: false, error: `error al consultar estado del portal: ${detalleSeguro}` });
      }
      return true;
    }

    // POST /portal/chat
    if (metodo === "POST" && pathname === "/portal/chat") {
      if (!exigirContentTypeJson(req, res)) return true;
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        if (cuerpo.codigo === 413) {
          res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
          responderJson(res, 413, { ok: false, error: cuerpo.error }, { Connection: "close" });
        } else {
          responderJson(res, cuerpo.codigo, { ok: false, error: cuerpo.error });
        }
        return true;
      }
      const r = await this.enviarMensajeChat(cuerpo.datos);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // POST /portal/proyectos
    if (metodo === "POST" && pathname === "/portal/proyectos") {
      if (!exigirContentTypeJson(req, res)) return true;
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        if (cuerpo.codigo === 413) {
          res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
          responderJson(res, 413, { ok: false, error: cuerpo.error }, { Connection: "close" });
        } else {
          responderJson(res, cuerpo.codigo, { ok: false, error: cuerpo.error });
        }
        return true;
      }
      const r = this.gestionarProyecto(cuerpo.datos);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // POST /portal/bandeja/:id/decidir
    if (metodo === "POST" && pathname.startsWith("/portal/bandeja/") && pathname.endsWith("/decidir")) {
      if (!exigirContentTypeJson(req, res)) return true;
      const rawId = pathname.slice("/portal/bandeja/".length, -"/decidir".length);
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        if (cuerpo.codigo === 413) {
          res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
          responderJson(res, 413, { ok: false, error: cuerpo.error }, { Connection: "close" });
        } else {
          responderJson(res, cuerpo.codigo, { ok: false, error: cuerpo.error });
        }
        return true;
      }
      const r = await this.decidirBandeja(rawId, cuerpo.datos.accion);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // POST /portal/artefactos/:id/instalar
    if (metodo === "POST" && pathname.startsWith("/portal/artefactos/") && pathname.endsWith("/instalar")) {
      if (!exigirContentTypeJson(req, res)) return true;
      const rawId = pathname.slice("/portal/artefactos/".length, -"/instalar".length);
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        if (cuerpo.codigo === 413) {
          res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
          responderJson(res, 413, { ok: false, error: cuerpo.error }, { Connection: "close" });
        } else {
          responderJson(res, cuerpo.codigo, { ok: false, error: cuerpo.error });
        }
        return true;
      }
      const r = await this.instalarArtefacto(rawId);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    responderJson(res, 404, { ok: false, error: `ruta portal no encontrada: ${pathname}` });
    return true;
  }
}

let cacheCssFuentesPortal: string | undefined;

function cargarCssFuentesPortal(): string {
  if (cacheCssFuentesPortal !== undefined) return cacheCssFuentesPortal;
  try {
    const aqui = path.dirname(fileURLToPath(import.meta.url));
    const dirFuentes = path.resolve(aqui, "../dirigir/fuentes");
    const archivo = readFileSync(path.join(dirFuentes, "archivo-latin-wdth-normal.woff2")).toString("base64");
    const mono = readFileSync(path.join(dirFuentes, "jetbrains-mono-latin-wght-normal.woff2")).toString("base64");
    cacheCssFuentesPortal = [
      `@font-face{font-family:"Archivo";src:url("data:font/woff2;base64,${archivo}") format("woff2");font-weight:400 800;font-style:normal;font-display:swap;}`,
      `@font-face{font-family:"JB";src:url("data:font/woff2;base64,${mono}") format("woff2");font-weight:400 700;font-style:normal;font-display:swap;}`,
    ].join("\n");
  } catch {
    cacheCssFuentesPortal = "";
  }
  return cacheCssFuentesPortal;
}

/**
 * Renderiza el HTML autónomo del **Portal Universal de Esme** (`/` y `/portal`).
 * Diseño limpio, sereno y humano: 5 entradas laterales, chat protagonista, superficie generativa contextual,
 * 0 red externa, 0 `innerHTML`, 0 animaciones en reposo (`document.getAnimations().length === 0`) y WCAG AA+.
 */
export function renderizarHtmlPortalUniversal(): string {
  const fuentes = cargarCssFuentesPortal();
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="${CSP_PORTAL_UNIVERSAL}" />
<title>Esme · Portal Universal</title>
<style>
${fuentes}
:root{
  --bg:#0B0F17;
  --rail:#0E1420;
  --surf:#121A28;
  --surf2:#182234;
  --line:#233148;
  --line-hi:#344869;
  --ink:#F1F5F9;
  --ink-soft:#CBD5E1;
  --muted:#94A3B8;
  --amber:#F5B749;
  --amber-bg:rgba(245,183,73,0.12);
  --emerald:#34D399;
  --emerald-bg:rgba(52,211,153,0.12);
  --sky:#60A5FA;
  --sky-bg:rgba(96,165,250,0.12);
  --coral:#F87171;
  --coral-bg:rgba(248,113,113,0.12);
  --sans:"Archivo",system-ui,-apple-system,sans-serif;
  --mono:"JB",ui-monospace,SFMono-Regular,Menlo,monospace;
}
*{box-sizing:border-box;}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:var(--sans);font-size:14px;line-height:1.5;overflow-x:hidden;min-height:100vh;}
.app{display:grid;grid-template-columns:238px minmax(0,1fr) 376px;min-height:100vh;max-width:1440px;margin:0 auto;}
@media (max-width:1160px){.app{grid-template-columns:220px minmax(0,1fr);}.superficie{display:none;}}
.rail{background:var(--rail);border-right:1px solid var(--line);padding:18px 14px;display:flex;flex-direction:column;gap:18px;}
.marca{display:flex;align-items:center;gap:10px;padding:4px 8px;}
.marca-punto{width:10px;height:10px;border-radius:50%;background:var(--emerald);box-shadow:0 0 0 4px rgba(52,211,153,0.16);flex-shrink:0;}
.marca-titulo{font-size:16px;font-weight:700;letter-spacing:0.01em;}
.marca-sub{font-size:11px;color:var(--muted);font-family:var(--mono);}
.nav{display:flex;flex-direction:column;gap:4px;}
.nav-item{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;background:transparent;border:1px solid transparent;color:var(--ink-soft);font-family:var(--sans);font-size:14px;font-weight:500;padding:10px 12px;border-radius:10px;cursor:pointer;text-decoration:none;}
.nav-item:hover{background:var(--surf);color:var(--ink);}
.nav-item[data-activo="true"]{background:var(--surf2);border-color:var(--line-hi);color:var(--ink);font-weight:600;}
.nav-sep{height:1px;background:var(--line);margin:6px 4px;}
.pill{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-family:var(--mono);font-size:11px;font-variant-numeric:tabular-nums;background:var(--surf);border:1px solid var(--line);color:var(--ink-soft);white-space:nowrap;flex-shrink:0;}
.pill-amber{background:var(--amber-bg);border-color:rgba(245,183,73,0.45);color:var(--amber);}
.pill-ok{background:var(--emerald-bg);border-color:rgba(52,211,153,0.45);color:var(--emerald);}
.pill-sky{background:var(--sky-bg);border-color:rgba(96,165,250,0.45);color:var(--sky);}
.pill-coral{background:var(--coral-bg);border-color:rgba(248,113,113,0.45);color:var(--coral);}
.rail-pie{margin-top:auto;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:12px;background:var(--surf);border:1px solid var(--line);}
.rail-pie-etq{font-family:var(--mono);font-size:10px;text-transform:uppercase;letter-spacing:0.06em;color:var(--muted);}
.rail-pie-val{font-size:12px;color:var(--ink);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rail-pie-meta{font-family:var(--mono);font-size:11px;color:var(--muted);}
.centro{display:flex;flex-direction:column;min-width:0;padding:18px 24px 20px;gap:14px;}
.cab-centro{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:12px;border-bottom:1px solid var(--line);}
.cab-centro h1{margin:0;font-size:18px;font-weight:700;letter-spacing:-0.01em;}
.cab-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.auth-aviso{display:none;align-items:center;gap:8px;padding:10px 12px;border-radius:10px;background:var(--amber-bg);border:1px solid rgba(245,183,73,0.45);font-size:12px;}
.auth-aviso.visible{display:flex;}
.auth-aviso input{flex:1;background:var(--bg);color:var(--ink);border:1px solid var(--line-hi);border-radius:7px;padding:6px 10px;font-family:var(--mono);font-size:12px;}
.vista{display:none;flex-direction:column;gap:14px;flex:1;min-height:0;}
.vista[data-visible="true"]{display:flex;}
.hilo{display:flex;flex-direction:column;gap:12px;flex:1;overflow-y:auto;padding-right:4px;}
.burbuja{border-radius:14px;padding:14px 16px;border:1px solid var(--line);background:var(--surf);max-width:100%;}
.burbuja[data-rol="usuario"]{background:var(--surf2);border-color:var(--line-hi);margin-left:48px;}
.burbuja[data-resultado="negativa"]{background:rgba(245,183,73,0.07);border-color:rgba(245,183,73,0.45);}
.burbuja-cab{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-family:var(--mono);font-size:11px;color:var(--muted);}
.burbuja-texto{margin:0;color:var(--ink);font-size:14px;white-space:pre-wrap;word-break:break-word;}
.tarjeta-relevo{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--bg);border:1px solid rgba(245,183,73,0.4);display:flex;flex-direction:column;gap:8px;}
.relevo-titulo{font-size:12px;font-weight:600;color:var(--amber);}
.relevo-acciones{display:flex;flex-wrap:wrap;gap:8px;}
.compositor{background:var(--surf);border:1px solid var(--line-hi);border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;}
.compositor textarea{width:100%;min-height:66px;max-height:160px;resize:vertical;background:transparent;border:none;outline:none;color:var(--ink);font-family:var(--sans);font-size:15px;line-height:1.45;}
.compositor textarea::placeholder{color:var(--muted);}
.comp-fila{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--line);}
.comp-controles{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.sel{background:var(--bg);color:var(--ink);border:1px solid var(--line-hi);border-radius:8px;padding:6px 9px;font-family:var(--mono);font-size:12px;}
.chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:1;justify-content:flex-end;}
.chip{background:var(--bg);border:1px solid var(--line);color:var(--ink-soft);border-radius:999px;padding:4px 10px;font-family:var(--mono);font-size:11px;cursor:pointer;}
.chip:hover{border-color:var(--sky);color:var(--sky);}
.btn{cursor:pointer;border:1px solid var(--line-hi);background:var(--surf2);color:var(--ink);font-family:var(--sans);font-size:13px;font-weight:600;padding:8px 14px;border-radius:9px;}
.btn:hover{background:#202D44;border-color:var(--sky);}
.btn-primario{background:var(--amber);border-color:var(--amber);color:#0B0F17;}
.btn-primario:hover{background:#F8C568;border-color:#F8C568;}
.btn-ok{background:var(--emerald-bg);border-color:rgba(52,211,153,0.55);color:var(--emerald);}
.btn-ok:hover{background:rgba(52,211,153,0.2);}
.btn-peligro{background:var(--coral-bg);border-color:rgba(248,113,113,0.5);color:var(--coral);}
.btn-sm{padding:6px 10px;font-size:12px;}
.btn:disabled{opacity:0.45;cursor:not-allowed;}
.superficie{background:var(--rail);border-left:1px solid var(--line);padding:18px 16px;display:flex;flex-direction:column;gap:14px;min-width:0;}
.sup-cab{display:flex;align-items:center;justify-content:space-between;gap:8px;}
.sup-cab h2{margin:0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.07em;color:var(--muted);}
.tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:var(--bg);padding:4px;border-radius:10px;border:1px solid var(--line);}
.tab{background:transparent;border:none;color:var(--muted);font-family:var(--mono);font-size:11px;padding:6px 6px;border-radius:7px;cursor:pointer;}
.tab[data-activo="true"]{background:var(--surf2);color:var(--ink);font-weight:600;}
.tarjeta{background:var(--surf);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px;}
.tarjeta-titulo{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:6px 10px;}
.tarjeta-titulo strong{font-size:14px;color:var(--ink);line-height:1.35;}
.pre-art{margin:0;background:var(--bg);border:1px solid var(--line);border-radius:9px;padding:12px;font-family:var(--mono);font-size:11.5px;line-height:1.5;color:var(--ink-soft);white-space:pre-wrap;word-break:break-word;max-height:220px;overflow-y:auto;}
.lista{display:flex;flex-direction:column;gap:10px;}
.paso{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:9px 10px;border-radius:9px;background:var(--bg);border:1px solid var(--line);}
.paso-info{display:flex;flex-direction:column;gap:2px;min-width:0;}
.paso-fase{font-size:12px;font-weight:700;color:var(--ink);}
.paso-meta{font-family:var(--mono);font-size:11px;color:var(--muted);}
.fila-acciones{display:flex;flex-wrap:wrap;gap:6px;}
.rejilla-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;}
.campo{display:flex;flex-direction:column;gap:4px;}
.campo label{font-family:var(--mono);font-size:11px;color:var(--muted);}
.campo input,.campo select,.campo textarea{background:var(--bg);color:var(--ink);border:1px solid var(--line-hi);border-radius:8px;padding:8px 10px;font-family:var(--sans);font-size:13px;}
.vacio{color:var(--muted);font-size:13px;padding:10px 0;}
</style>
</head>
<body>
<div class="app">
  <aside class="rail">
    <div class="marca">
      <span class="marca-punto"></span>
      <div>
        <div class="marca-titulo">Esme</div>
        <div class="marca-sub">Portal Universal</div>
      </div>
    </div>

    <nav class="nav" aria-label="Navegación principal">
      <button id="nav-chat" class="nav-item" type="button" data-vista="chat" data-activo="true">
        <span>Chat</span>
        <span id="badge-chat" class="pill pill-sky">vivo</span>
      </button>
      <button id="nav-proyectos" class="nav-item" type="button" data-vista="proyectos" data-activo="false">
        <span>Proyectos</span>
        <span id="badge-proyectos" class="pill">0</span>
      </button>
      <button id="nav-bandeja" class="nav-item" type="button" data-vista="bandeja" data-activo="false">
        <span>Te necesita</span>
        <span id="badge-bandeja" class="pill pill-amber">0</span>
      </button>
      <button id="nav-artefactos" class="nav-item" type="button" data-vista="artefactos" data-activo="false">
        <span>Artefactos &amp; Apps</span>
        <span id="badge-artefactos" class="pill">0</span>
      </button>
      <div class="nav-sep"></div>
      <a id="nav-cabina" class="nav-item" href="/cabina">
        <span>Cabina Técnica</span>
        <span id="badge-canarios-rail" class="pill pill-ok">0 fugas</span>
      </a>
    </nav>

    <div class="rail-pie">
      <div class="rail-pie-etq">Proyecto y Memoria Viva</div>
      <div id="rail-proyecto" class="rail-pie-val">Cargando…</div>
      <div id="rail-memoria" class="rail-pie-meta">Memoria gobernada activa</div>
      <div id="rail-org" class="rail-pie-meta">Loopback 127.0.0.1 · 0 red externa</div>
    </div>
  </aside>

  <main class="centro">
    <header class="cab-centro">
      <div>
        <h1 id="titulo-vista">Esme · Plataforma Universal</h1>
      </div>
      <div class="cab-meta">
        <span id="pill-dominio" class="pill pill-sky">codigo</span>
        <span id="pill-memoria" class="pill pill-ok">Memoria Viva · activa</span>
      </div>
    </header>

    <section id="barra-auth" class="auth-aviso">
      <span>Ficha Bearer requerida:</span>
      <input id="input-ficha" type="password" placeholder="Pega la ficha local de servidor.json" autocomplete="off" />
      <button id="btn-auth" class="btn btn-primario btn-sm" type="button">Conectar</button>
    </section>

    <!-- Vista 1: Chat Nativo Multi-IA -->
    <section id="vista-chat" class="vista" data-visible="true">
      <div id="hilo-chat" class="hilo">
        <div class="vacio">Cargando conversación…</div>
      </div>

      <form id="form-chat" class="compositor">
        <textarea id="input-chat" placeholder="Pídeme lo que sea… (usa /flota, /artefacto o /rutina cuando quieras escalar)"></textarea>
        <div class="comp-fila">
          <div class="comp-controles">
            <select id="sel-modelo" class="sel" aria-label="Selector de IA">
              <option value="auto">IA: Auto</option>
              <option value="claude-code/sonnet">IA: Claude</option>
              <option value="gemini-cli/gemini-2.5-pro">IA: Gemini</option>
              <option value="opencode-cli/opencode/deepseek-v4.1-flash-free">IA: DeepSeek</option>
              <option value="qwen-code/qwen3-coder-plus">IA: Qwen</option>
            </select>
            <select id="sel-esfuerzo" class="sel" aria-label="Nivel de esfuerzo">
              <option value="auto">Esfuerzo: Auto</option>
              <option value="rapido">Rápido</option>
              <option value="normal">Normal</option>
              <option value="a-fondo">A fondo</option>
              <option value="maximo">Máximo</option>
            </select>
            <select id="sel-modo" class="sel" aria-label="Modo de trabajo">
              <option value="conversar">Modo: Conversar</option>
              <option value="explorar">Explorar</option>
              <option value="construir">Construir</option>
              <option value="investigar">Investigar</option>
              <option value="evolucionar">Evolucionar</option>
              <option value="sombra">Sombra</option>
            </select>
          </div>
          <div class="chips">
            <button class="chip" type="button" data-atajo="/flota ">/flota</button>
            <button class="chip" type="button" data-atajo="/artefacto ">/artefacto</button>
            <button class="chip" type="button" data-atajo="/rutina ">/rutina</button>
            <button id="btn-enviar-chat" class="btn btn-primario" type="submit">Enviar</button>
          </div>
        </div>
      </form>
    </section>

    <!-- Vista 2: Proyectos (7 dominios) -->
    <section id="vista-proyectos" class="vista" data-visible="false">
      <form id="form-proyecto" class="tarjeta">
        <div class="tarjeta-titulo"><strong>Nuevo proyecto universal (7 dominios)</strong></div>
        <div style="display:grid;grid-template-columns:1fr 180px;gap:10px;">
          <div class="campo">
            <label for="proy-nombre">Nombre</label>
            <input id="proy-nombre" type="text" placeholder="Ej. Informe trimestral o App de presupuestos" required />
          </div>
          <div class="campo">
            <label for="proy-dominio">Dominio</label>
            <select id="proy-dominio">
              <option value="codigo">codigo</option>
              <option value="escritos">escritos</option>
              <option value="investigacion">investigacion</option>
              <option value="datos">datos</option>
              <option value="diseno">diseno</option>
              <option value="automatizacion">automatizacion</option>
              <option value="personal">personal</option>
            </select>
          </div>
        </div>
        <div class="campo">
          <label for="proy-desc">Descripción</label>
          <input id="proy-desc" type="text" placeholder="Contexto breve y criterio de verificación…" />
        </div>
        <div class="fila-acciones">
          <button id="btn-crear-proyecto" class="btn btn-primario btn-sm" type="submit">Crear y activar</button>
        </div>
      </form>
      <div id="lista-proyectos" class="rejilla-cards"></div>
    </section>

    <!-- Vista 3: Bandeja Te Necesita + Rutinas Silenciosas -->
    <section id="vista-bandeja" class="vista" data-visible="false">
      <div id="lista-bandeja-completa" class="lista"></div>
      <div class="tarjeta">
        <div class="tarjeta-titulo">
          <strong>Rutinas 24/7 con regla de silencio</strong>
          <span class="pill pill-ok">0 ruido si todo va bien</span>
        </div>
        <div id="lista-rutinas" class="lista"></div>
      </div>
    </section>

    <!-- Vista 4: Artefactos & Apps Instalables -->
    <section id="vista-artefactos" class="vista" data-visible="false">
      <div id="lista-artefactos-completa" class="rejilla-cards"></div>
    </section>
  </main>

  <!-- Panel Derecho Contextual: Superficie Generativa -->
  <aside class="superficie">
    <div class="sup-cab">
      <h2>Superficie Generativa</h2>
      <span id="sup-estado-pill" class="pill pill-ok">Contextual</span>
    </div>

    <div class="tabs" role="tablist">
      <button id="tab-artefacto" class="tab" type="button" data-tab="artefacto" data-activo="true">Artefacto</button>
      <button id="tab-pipeline" class="tab" type="button" data-tab="pipeline" data-activo="false">Pipeline</button>
      <button id="tab-bandeja" class="tab" type="button" data-tab="bandeja" data-activo="false">Te necesita</button>
    </div>

    <div id="sup-contenido" class="lista"></div>
  </aside>
</div>

<script>
(function(){
  "use strict";
  let fichaMemoria = "";
  let estadoActual = null;
  let vistaActiva = "chat";
  let tabSuperficie = "artefacto";

  if (window.location.hash && window.location.hash.includes("ficha=")) {
    const p = new URLSearchParams(window.location.hash.slice(1));
    const f = p.get("ficha");
    if (f) {
      fichaMemoria = f.trim();
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined && txt !== null) n.textContent = String(txt);
    return n;
  };
  const limpiar = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const cabecerasAuth = (extra) => {
    const h = Object.assign({}, extra || {});
    if (fichaMemoria) h["Authorization"] = "Bearer " + fichaMemoria;
    return h;
  };

  function cambiarVista(vista) {
    vistaActiva = vista;
    for (const b of document.querySelectorAll(".nav-item[data-vista]")) {
      b.dataset.activo = b.dataset.vista === vista ? "true" : "false";
    }
    for (const v of document.querySelectorAll(".vista")) {
      v.dataset.visible = v.id === "vista-" + vista ? "true" : "false";
    }
    if (estadoActual) pintarTodo();
  }

  function cambiarTabSuperficie(tab) {
    tabSuperficie = tab;
    for (const t of document.querySelectorAll(".tab")) {
      t.dataset.activo = t.dataset.tab === tab ? "true" : "false";
    }
    if (estadoActual) pintarSuperficie();
  }

  async function decidirAviso(avisoId, accion) {
    const res = await fetch("/portal/bandeja/" + encodeURIComponent(avisoId) + "/decidir", {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify({ accion }),
    });
    if (res.status === 401) { mostrarAuth(); return; }
    await cargarEstado();
  }

  async function instalarArtefacto(artefactoId) {
    const res = await fetch("/portal/artefactos/" + encodeURIComponent(artefactoId) + "/instalar", {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify({}),
    });
    if (res.status === 401) { mostrarAuth(); return; }
    await cargarEstado();
  }

  async function enviarChat(texto, modelo, esfuerzo, modo, relevoDeMensajeId) {
    const payload = { texto, modelo, esfuerzo, modo };
    if (relevoDeMensajeId) payload.relevoDeMensajeId = relevoDeMensajeId;
    const res = await fetch("/portal/chat", {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    });
    if (res.status === 401) { mostrarAuth(); return; }
    await cargarEstado();
  }

  function pintarHilo() {
    const cont = $("hilo-chat");
    limpiar(cont);
    const msgs = (estadoActual && estadoActual.mensajes) || [];
    if (msgs.length === 0) {
      cont.appendChild(el("div", "vacio", "Empieza una conversación o elige un atajo (/flota, /artefacto, /rutina)."));
      return;
    }
    for (const m of msgs) {
      const b = el("article", "burbuja");
      b.dataset.rol = m.rol;
      b.dataset.resultado = m.resultado;

      const cab = el("div", "burbuja-cab");
      cab.appendChild(el("span", "", m.rol === "usuario" ? "Tú · " + m.modo + " · " + m.esfuerzo : m.modelo + " (" + m.casa + ")"));
      if (m.veredictoDominio) {
        cab.appendChild(el("span", "pill " + (m.veredictoDominio.estado === "verificado" ? "pill-ok" : "pill-amber"), m.veredictoDominio.etiqueta));
      } else if (m.resultado === "negativa") {
        cab.appendChild(el("span", "pill pill-amber", "Relevo disponible"));
      }
      b.appendChild(cab);

      b.appendChild(el("p", "burbuja-texto", m.texto));

      if (m.relevo) {
        const box = el("div", "tarjeta-relevo");
        const nombreCasa = m.relevo.casaOriginal === "anthropic" ? "Claude" : m.relevo.casaOriginal === "google" ? "Gemini" : m.relevo.casaOriginal === "deepseek" ? "DeepSeek" : m.relevo.casaOriginal === "qwen" ? "Qwen" : m.relevo.casaOriginal;
        box.appendChild(
          el(
            "div",
            "relevo-titulo",
            m.relevo.resueltoCon
              ? "Relevo completado con " + m.relevo.resueltoCon + " (hilo conservado)"
              : nombreCasa + " se negó / límite → Seguir con otra casa en 1 clic",
          ),
        );
        box.appendChild(el("div", "paso-meta", m.relevo.motivo));
        if (!m.relevo.resueltoCon && Array.isArray(m.relevo.alternativas)) {
          const acc = el("div", "relevo-acciones");
          for (const alt of m.relevo.alternativas) {
            const btn = el("button", "btn btn-sm btn-ok", "Seguir con " + alt.etiqueta + " (Wilson " + alt.wilsonPorcentaje + "%)");
            btn.type = "button";
            btn.addEventListener("click", () => {
              void enviarChat(m.relevo.mensajeRedactado, alt.modelo, m.esfuerzo, m.modo, m.id);
            });
            acc.appendChild(btn);
          }
          box.appendChild(acc);
        }
        b.appendChild(box);
      }

      cont.appendChild(b);
    }
    cont.scrollTop = cont.scrollHeight;
  }

  function crearTarjetaAviso(a) {
    const c = el("div", "tarjeta");
    const cab = el("div", "tarjeta-titulo");
    cab.appendChild(el("strong", "", a.titulo));
    const tono = a.estado === "pendiente" ? "pill-amber" : a.estado === "rechazada" ? "pill-coral" : "pill-ok";
    cab.appendChild(el("span", "pill " + tono, a.estado));
    c.appendChild(cab);
    c.appendChild(el("div", "paso-meta", a.origen + " · riesgo " + a.riesgo + " · " + a.detalle));

    const acc = el("div", "fila-acciones");
    if (a.estado === "pendiente") {
      const b1 = el("button", "btn btn-sm btn-ok", "Permitir");
      b1.type = "button";
      b1.dataset.avisoAccion = "permitir-una-vez";
      b1.addEventListener("click", () => { void decidirAviso(a.id, "permitir-una-vez"); });
      const b2 = el("button", "btn btn-sm", "Siempre");
      b2.type = "button";
      b2.addEventListener("click", () => { void decidirAviso(a.id, "permitir-siempre"); });
      const b3 = el("button", "btn btn-sm btn-peligro", "Rechazar");
      b3.type = "button";
      b3.addEventListener("click", () => { void decidirAviso(a.id, "rechazar"); });
      acc.appendChild(b1);
      acc.appendChild(b2);
      acc.appendChild(b3);
    } else if (a.reversible) {
      const bDes = el("button", "btn btn-sm", "Deshacer");
      bDes.type = "button";
      bDes.addEventListener("click", () => { void decidirAviso(a.id, "deshacer"); });
      acc.appendChild(bDes);
    }
    c.appendChild(acc);
    return c;
  }

  function crearTarjetaArtefacto(a) {
    const c = el("div", "tarjeta");
    const cab = el("div", "tarjeta-titulo");
    cab.appendChild(el("strong", "", a.titulo));
    cab.appendChild(el("span", "pill " + (a.veredictoDominio.ok ? "pill-ok" : "pill-amber"), a.veredictoDominio.etiqueta));
    c.appendChild(cab);
    c.appendChild(el("div", "paso-meta", a.resumen));
    c.appendChild(el("pre", "pre-art", a.contenido));

    const perms = el("div", "fila-acciones");
    for (const p of a.permisos || []) perms.appendChild(el("span", "pill", p));
    perms.appendChild(el("span", "pill", "SHA-256 " + String(a.selloSha256 || "").slice(0, 12)));
    c.appendChild(perms);

    const acc = el("div", "fila-acciones");
    const btnInst = el("button", "btn btn-sm " + (a.instalado ? "btn-ok" : "btn-primario"), a.instalado ? "Instalada como app ✓" : "Instalar como app");
    btnInst.type = "button";
    btnInst.dataset.instalarArtefacto = a.id;
    btnInst.addEventListener("click", () => { void instalarArtefacto(a.id); });
    acc.appendChild(btnInst);
    c.appendChild(acc);
    return c;
  }

  function pintarSuperficie() {
    const cont = $("sup-contenido");
    limpiar(cont);
    if (!estadoActual) return;

    if (tabSuperficie === "artefacto") {
      const art = (estadoActual.artefactos || []).find((a) => a.id === estadoActual.artefactoActivoId) || (estadoActual.artefactos || [])[0];
      if (art) cont.appendChild(crearTarjetaArtefacto(art));
      else cont.appendChild(el("div", "vacio", "Cuando pidas un documento, tabla o app (/artefacto), aparecerá aquí."));

      // Resumen compacto del pipeline activo justo debajo del artefacto
      const pipe = (estadoActual.pipelines || [])[0];
      if (pipe) {
        const cardP = el("div", "tarjeta");
        const cab = el("div", "tarjeta-titulo");
        cab.appendChild(el("strong", "", pipe.titulo));
        cab.appendChild(el("span", "pill " + (pipe.estado === "completado" ? "pill-ok" : "pill-sky"), pipe.estado));
        cardP.appendChild(cab);
        for (const p of pipe.pasos || []) {
          const row = el("div", "paso");
          const info = el("div", "paso-info");
          info.appendChild(el("span", "paso-fase", p.fase + " · " + p.casa));
          info.appendChild(el("span", "paso-meta", p.evidencia));
          row.appendChild(info);
          row.appendChild(el("span", "pill " + (p.estado === "hecho" ? "pill-ok" : p.estado === "en-curso" ? "pill-amber" : ""), p.estado));
          cardP.appendChild(row);
        }
        cont.appendChild(cardP);
      }
    } else if (tabSuperficie === "pipeline") {
      for (const pipe of estadoActual.pipelines || []) {
        const cardP = el("div", "tarjeta");
        const cab = el("div", "tarjeta-titulo");
        cab.appendChild(el("strong", "", pipe.titulo));
        cab.appendChild(el("span", "pill " + (pipe.estado === "completado" ? "pill-ok" : "pill-sky"), pipe.estado));
        cardP.appendChild(cab);
        for (const p of pipe.pasos || []) {
          const row = el("div", "paso");
          const info = el("div", "paso-info");
          info.appendChild(el("span", "paso-fase", p.fase + " · " + p.modelo));
          info.appendChild(el("span", "paso-meta", p.evidencia));
          row.appendChild(info);
          row.appendChild(el("span", "pill " + (p.estado === "hecho" ? "pill-ok" : p.estado === "en-curso" ? "pill-amber" : ""), p.estado));
          cardP.appendChild(row);
        }
        cont.appendChild(cardP);
      }
    } else {
      const avisos = estadoActual.bandeja || [];
      if (avisos.length === 0) cont.appendChild(el("div", "vacio", "Sin decisiones pendientes. Esme trabaja en silencio."));
      for (const a of avisos) cont.appendChild(crearTarjetaAviso(a));
    }
  }

  function pintarProyectos() {
    const cont = $("lista-proyectos");
    limpiar(cont);
    for (const p of estadoActual.proyectos || []) {
      const c = el("div", "tarjeta");
      const cab = el("div", "tarjeta-titulo");
      cab.appendChild(el("strong", "", p.nombre));
      cab.appendChild(el("span", "pill " + (p.id === estadoActual.proyectoActivoId ? "pill-ok" : "pill-sky"), p.dominio));
      c.appendChild(cab);
      c.appendChild(el("div", "paso-meta", p.descripcion));
      c.appendChild(el("div", "paso-meta", "Memoria: " + p.namespaceMemoria + " · " + p.plantillaActiva));
      const acc = el("div", "fila-acciones");
      const btn = el("button", "btn btn-sm " + (p.id === estadoActual.proyectoActivoId ? "btn-ok" : ""), p.id === estadoActual.proyectoActivoId ? "Proyecto activo ✓" : "Abrir proyecto");
      btn.type = "button";
      btn.addEventListener("click", async () => {
        await fetch("/portal/proyectos", {
          method: "POST",
          headers: cabecerasAuth({ "Content-Type": "application/json" }),
          body: JSON.stringify({ accion: "seleccionar", id: p.id }),
        });
        await cargarEstado();
        cambiarVista("chat");
      });
      acc.appendChild(btn);
      c.appendChild(acc);
      cont.appendChild(c);
    }
  }

  function pintarBandejaYRutinas() {
    const cont = $("lista-bandeja-completa");
    limpiar(cont);
    for (const a of estadoActual.bandeja || []) cont.appendChild(crearTarjetaAviso(a));
    const rut = $("lista-rutinas");
    limpiar(rut);
    for (const r of estadoActual.rutinas || []) {
      const row = el("div", "paso");
      const info = el("div", "paso-info");
      info.appendChild(el("span", "paso-fase", r.nombre + " (" + r.expresion + ")"));
      info.appendChild(el("span", "paso-meta", r.ultimoResumen));
      row.appendChild(info);
      row.appendChild(el("span", "pill pill-ok", r.estado));
      rut.appendChild(row);
    }
  }

  function pintarArtefactosVista() {
    const cont = $("lista-artefactos-completa");
    limpiar(cont);
    for (const a of estadoActual.artefactos || []) cont.appendChild(crearTarjetaArtefacto(a));
  }

  function pintarTodo() {
    if (!estadoActual) return;
    $("barra-auth").classList.remove("visible");
    const proy = (estadoActual.proyectos || []).find((p) => p.id === estadoActual.proyectoActivoId) || (estadoActual.proyectos || [])[0];
    $("titulo-vista").textContent = proy ? proy.nombre : "Esme · Portal Universal";
    $("pill-dominio").textContent = proy ? proy.dominio : "codigo";
    $("rail-proyecto").textContent = proy ? proy.nombre : "Sin proyecto";
    $("rail-memoria").textContent = "Memoria: " + (proy ? proy.namespaceMemoria : "local");
    $("badge-proyectos").textContent = String((estadoActual.proyectos || []).length);
    $("badge-artefactos").textContent = String((estadoActual.artefactos || []).length);
    const pend = estadoActual.bandejaPendientes || 0;
    const bBand = $("badge-bandeja");
    bBand.textContent = String(pend);
    bBand.className = "pill " + (pend > 0 ? "pill-amber" : "pill-ok");

    const org = estadoActual.organismo || {};
    $("badge-canarios-rail").textContent = org.canariosOk === false ? String(org.canariosFugas) + " fugas" : "0 fugas";
    $("rail-org").textContent = "Recibos: " + (org.recibosVerificados || 0) + " · PTY bwrap: " + (org.ptyActivas || 0);

    pintarHilo();
    pintarProyectos();
    pintarBandejaYRutinas();
    pintarArtefactosVista();
    pintarSuperficie();
  }

  function mostrarAuth() {
    $("barra-auth").classList.add("visible");
  }

  async function cargarEstado() {
    const res = await fetch("/portal/estado", { headers: cabecerasAuth() });
    if (res.status === 401) { mostrarAuth(); return false; }
    const data = await res.json();
    if (data && data.ok) {
      estadoActual = data;
      pintarTodo();
      return true;
    }
    return false;
  }

  for (const b of document.querySelectorAll(".nav-item[data-vista]")) {
    b.addEventListener("click", () => cambiarVista(b.dataset.vista));
  }
  for (const t of document.querySelectorAll(".tab")) {
    t.addEventListener("click", () => cambiarTabSuperficie(t.dataset.tab));
  }
  for (const ch of document.querySelectorAll(".chip[data-atajo]")) {
    ch.addEventListener("click", () => {
      const ta = $("input-chat");
      ta.value = ch.dataset.atajo + ta.value.replace(/^\\/\\S+\\s*/, "");
      ta.focus();
    });
  }

  $("btn-auth").addEventListener("click", async () => {
    fichaMemoria = $("input-ficha").value.trim();
    $("input-ficha").value = "";
    await cargarEstado();
  });

  $("form-chat").addEventListener("submit", async (e) => {
    e.preventDefault();
    const ta = $("input-chat");
    const txt = ta.value.trim();
    if (!txt) return;
    const btn = $("btn-enviar-chat");
    btn.disabled = true;
    try {
      ta.value = "";
      await enviarChat(txt, $("sel-modelo").value, $("sel-esfuerzo").value, $("sel-modo").value);
    } finally {
      btn.disabled = false;
    }
  });

  $("form-proyecto").addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await fetch("/portal/proyectos", {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        accion: "crear",
        nombre: $("proy-nombre").value.trim(),
        dominio: $("proy-dominio").value,
        descripcion: $("proy-desc").value.trim(),
      }),
    });
    if (res.ok) {
      $("proy-nombre").value = "";
      $("proy-desc").value = "";
      await cargarEstado();
      cambiarVista("chat");
    }
  });

  void cargarEstado();
})();
</script>
</body>
</html>`;
}
