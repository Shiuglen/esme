// Servidor MCP 2025/2026 Propio del Navegador Agéntico 4-Peldaños de Esme (`esme-navegador-mcp`):
// - Transporte newline-delimited JSON-RPC 2.0 sobre `stdio` (o streams inyectables en pruebas).
// - Protocolo MCP estándar (`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`)
//   con rechazo explícito `-32601` de `sampling/createMessage` (SEP-2577).
// - Validación zero-eval (`validador-pi-schema.ts`), límite estricto de tamaño de frame (`512 KiB`),
//   sanitización anti-prototype-pollution (`Object.getOwnPropertyNames`), redacción profunda de secretos
//   y cierre determinista de cualquier proceso Chrome Headless y perfil `/tmp/esme-cdp-*`.
// - Expone las 10 herramientas compartibles entre Antigravity, Claude Code, Codex, Gemini CLI y Esme:
//   `navegador_estado`, `navegador_navegar`, `navegador_arbol_refs`, `navegador_webmcp`,
//   `navegador_click`, `navegador_escribir`, `navegador_captura`, `navegador_absorber_video`,
//   `navegador_traspasar_humano`, `navegador_cerrar`.

import type { JsonSchema } from "@earendil-works/pi-schema";
import { contieneClavesPrototipoOSimbolos } from "../capacidades-wit/motor-capacidades.js";
import { ERROR_SAMPLING_PROHIBIDO_SEP_2577 } from "../ecosistema/mcp-tasks-elicitation.js";
import {
  compilarValidadorPiSchema,
  redactarObjetoEcosistema,
  redactarSecretosEcosistema,
  type ValidadorPiSchema,
} from "../ecosistema/validador-pi-schema.js";
import { type ResolverDnsResearch } from "../investigacion/deep-research.js";
import {
  GestorMandatosEd25519,
  RevisorCiego,
  type MandatoFirmadoEd25519,
} from "../organismo/revisor-ciego-y-mandatos.js";
import { type BandejaTeNecesita } from "../rutinas/bandeja-decisiones.js";
import {
  MOTIVOS_TRASPASO_HUMANO,
  type MotivoTraspasoHumano,
} from "./gestor-motores-pestanas.js";
import {
  descubrirEndpointsCdpLoopback,
  detectarBinariosNavegadorLocales,
  SesionCdpReal,
  type OpcionesSesionCdpReal,
} from "./motor-cdp-real.js";
import {
  calcularDiffAxIncremental,
  CompiladorSkillsWeb,
  esperarEstabilidadCdp,
  generarSetOfMarkCdp,
  obtenerTelemetriaPagina,
  PoolPestanasCdp,
  type PasoSkillWebCrudo,
} from "./motor-avanzado.js";
import {
  absorberTranscripcionVideo,
  type OpcionesAbsorberVideo,
} from "./video-y-vision.js";
import {
  absorberWebPaginado,
  type DestinoMenteVivaAbsorcion,
} from "./perfil-y-absorbedor.js";
import { absorberVideoYoutubeProfundo } from "./absorbedor-video-profundo.js";

export const VERSION_PROTOCOLO_MCP_NAVEGADOR = "2025-06-18";
export const NOMBRE_SERVIDOR_MCP_NAVEGADOR = "esme-navegador-mcp";
export const VERSION_SERVIDOR_MCP_NAVEGADOR = "1.0.0";
export const MAX_BYTES_FRAME_MCP_NAVEGADOR = 512 * 1024; // 512 KiB

interface RespuestaJsonRpcMcp {
  readonly jsonrpc: "2.0";
  readonly id: string | number | null;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

export interface DefinicionHerramientaMcpNavegador {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly annotations: {
    readonly readOnlyHint: boolean;
    readonly destructiveHint: boolean;
    readonly openWorldHint: boolean;
  };
}

const ESQUEMA_VACIO: JsonSchema = {
  type: "object",
  properties: {},
  additionalProperties: false,
};

const ESQUEMA_NAVEGAR: JsonSchema = {
  type: "object",
  properties: {
    url: { type: "string", minLength: 8, maxLength: 2048 },
    techoTokens: { type: "integer", minimum: 80, maximum: 4000 },
  },
  required: ["url"],
  additionalProperties: false,
};

const ESQUEMA_ARBOL_REFS: JsonSchema = {
  type: "object",
  properties: {
    techoTokens: { type: "integer", minimum: 80, maximum: 4000 },
  },
  additionalProperties: false,
};

const ESQUEMA_WEBMCP: JsonSchema = {
  type: "object",
  properties: {
    operacion: { type: "string", enum: ["listar", "invocar"] },
    nombre: { type: "string", minLength: 2, maxLength: 64 },
    argumentos: { type: "object" },
    intencionUsuarioOriginal: { type: "string", minLength: 3, maxLength: 1000 },
    importeUSD: { type: "number", minimum: 0, maximum: 1_000_000 },
    mandato: { type: "object" },
  },
  required: ["operacion"],
  additionalProperties: false,
};

const ESQUEMA_CLICK: JsonSchema = {
  type: "object",
  properties: {
    ref: { type: "string", pattern: "^@e[1-9]\\d{0,4}$" },
    intencionUsuarioOriginal: { type: "string", minLength: 3, maxLength: 1000 },
    importeUSD: { type: "number", minimum: 0, maximum: 1_000_000 },
    mandato: { type: "object" },
  },
  required: ["ref"],
  additionalProperties: false,
};

const ESQUEMA_ESCRIBIR: JsonSchema = {
  type: "object",
  properties: {
    ref: { type: "string", pattern: "^@e[1-9]\\d{0,4}$" },
    texto: { type: "string", maxLength: 2000 },
    intencionUsuarioOriginal: { type: "string", minLength: 3, maxLength: 1000 },
  },
  required: ["ref", "texto"],
  additionalProperties: false,
};

const ESQUEMA_CAPTURA: JsonSchema = {
  type: "object",
  properties: {
    maxBytes: { type: "integer", minimum: 65536, maximum: 4_194_304 },
  },
  additionalProperties: false,
};

const ESQUEMA_VIDEO: JsonSchema = {
  type: "object",
  properties: {
    url: { type: "string", minLength: 10, maxLength: 2048 },
    idiomas: { type: "string", minLength: 2, maxLength: 40 },
    timeoutMs: { type: "integer", minimum: 1000, maximum: 60000 },
  },
  required: ["url"],
  additionalProperties: false,
};

const ESQUEMA_TRASPASO: JsonSchema = {
  type: "object",
  properties: {
    motivo: { type: "string", enum: [...MOTIVOS_TRASPASO_HUMANO] },
    detalle: { type: "string", maxLength: 320 },
  },
  required: ["motivo"],
  additionalProperties: false,
};

const ESQUEMA_DIFF_AX: JsonSchema = {
  type: "object",
  properties: {
    techoTokens: { type: "integer", minimum: 80, maximum: 4000 },
    refrescar: { type: "boolean" },
  },
  additionalProperties: false,
};

const ESQUEMA_SET_OF_MARK: JsonSchema = {
  type: "object",
  properties: {
    incluirCaptura: { type: "boolean" },
    refrescarSnapshot: { type: "boolean" },
    modoTurbo: { type: "boolean" },
    techoTokens: { type: "integer", minimum: 80, maximum: 4000 },
  },
  additionalProperties: false,
};

const ESQUEMA_POOL_INVESTIGAR: JsonSchema = {
  type: "object",
  properties: {
    urls: {
      type: "array",
      items: { type: "string", minLength: 8, maxLength: 2048 },
      minItems: 1,
      maxItems: 5,
    },
    modoTurbo: { type: "boolean" },
    techoTokens: { type: "integer", minimum: 80, maximum: 4000 },
  },
  required: ["urls"],
  additionalProperties: false,
};

const ESQUEMA_SKILL_COMPILAR: JsonSchema = {
  type: "object",
  properties: {
    nombre: { type: "string", minLength: 2, maxLength: 80 },
    dominio: { type: "string", minLength: 3, maxLength: 160 },
    pasos: {
      type: "array",
      minItems: 1,
      maxItems: 32,
      items: {
        type: "object",
        properties: {
          tipo: { type: "string", enum: ["navegar", "click", "escribir", "esperarTexto"] },
          url: { type: "string", minLength: 8, maxLength: 2048 },
          ref: { type: "string", pattern: "^@e[1-9]\\d{0,4}$" },
          rol: { type: "string", minLength: 2, maxLength: 32 },
          nombreObjetivo: { type: "string", minLength: 1, maxLength: 160 },
          valor: { type: "string", maxLength: 2000 },
          textoEsperado: { type: "string", minLength: 1, maxLength: 200 },
          timeoutMs: { type: "integer", minimum: 100, maximum: 15000 },
        },
        required: ["tipo"],
        additionalProperties: false,
      },
    },
  },
  required: ["nombre", "dominio", "pasos"],
  additionalProperties: false,
};

const ESQUEMA_SKILL_EJECUTAR: JsonSchema = {
  type: "object",
  properties: {
    skillId: { type: "string", minLength: 4, maxLength: 96 },
    intencionUsuarioOriginal: { type: "string", minLength: 3, maxLength: 1000 },
    importeUSD: { type: "number", minimum: 0, maximum: 1_000_000 },
    mandato: { type: "object" },
  },
  required: ["skillId"],
  additionalProperties: false,
};

const ESQUEMA_TELEMETRIA_PAGINA: JsonSchema = {
  type: "object",
  properties: {
    esperarEstabilidad: { type: "boolean" },
    timeoutMs: { type: "integer", minimum: 100, maximum: 15000 },
    ventanaSilencioMs: { type: "integer", minimum: 50, maximum: 2000 },
  },
  additionalProperties: false,
};

const ESQUEMA_ABSORBER_PAGINADO: JsonSchema = {
  type: "object",
  properties: {
    url: { type: "string", minLength: 8, maxLength: 2048 },
    maxPaginas: { type: "integer", minimum: 1, maximum: 4 },
    techoTokens: { type: "integer", minimum: 80, maximum: 4000 },
  },
  required: ["url"],
  additionalProperties: false,
};

export const HERRAMIENTAS_MCP_NAVEGADOR: readonly DefinicionHerramientaMcpNavegador[] = [
  {
    name: "navegador_estado",
    description:
      "Informa el estado actual de la sesión del Navegador Agéntico 4-Peldaños, binarios locales seguros y endpoints CDP loopback detectados.",
    inputSchema: ESQUEMA_VACIO,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "navegador_navegar",
    description:
      "Navega a una URL validada anti-SSRF con Chrome aislado, descubre herramientas WebMCP (Peldaño 0) y destila el árbol accesible @e1..@eN (Peldaño 1).",
    inputSchema: ESQUEMA_NAVEGAR,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "navegador_arbol_refs",
    description:
      "Extrae el árbol de accesibilidad real de Chrome descartando trampas ocultas CSS, enmascarando campos sensibles y devolviendo referencias @e1..@eN.",
    inputSchema: ESQUEMA_ARBOL_REFS,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "navegador_webmcp",
    description:
      "Lista o invoca herramientas W3C WebMCP (`document.modelContext`) validando esquemas con pi-schema, RevisorCiego y Mandato Ed25519.",
    inputSchema: ESQUEMA_WEBMCP,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  {
    name: "navegador_click",
    description:
      "Ejecuta click determinista sobre una referencia @eN bloqueando acciones irreversibles sin RevisorCiego + Mandato Ed25519 verificado (jamás acepta auto-confirmaciones sin firma).",
    inputSchema: ESQUEMA_CLICK,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  {
    name: "navegador_escribir",
    description:
      "Escribe texto en un campo editable @eN bloqueando campos sensibles (password, tarjeta, OTP, token) y fugas de secretos.",
    inputSchema: ESQUEMA_ESCRIBIR,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "navegador_captura",
    description:
      "Captura un PNG en memoria de la página activa vía CDP Page.captureScreenshot con tope de bytes y SHA-256 (sin cookies ni credenciales).",
    inputSchema: ESQUEMA_CAPTURA,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "navegador_absorber_video",
    description:
      "Absorbe transcripción citable [MM:SS] de un vídeo público HTTPS vía /usr/bin/yt-dlp seguro (sin shell, anti-SSRF, anti-inyección).",
    inputSchema: ESQUEMA_VIDEO,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "navegador_traspasar_humano",
    description:
      "Detiene la automatización y entrega el control al humano (login, passkey, 2FA, CAPTCHA o pago) creando tarjeta en BandejaTeNecesita.",
    inputSchema: ESQUEMA_TRASPASO,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "navegador_cerrar",
    description:
      "Cierra la sesión CDP activa, termina el proceso Chrome aislado y limpia el directorio temporal efímero /tmp/esme-cdp-*.",
    inputSchema: ESQUEMA_VACIO,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "navegador_diff_ax",
    description:
      "Calcula el diff incremental de AXTree entre el snapshot anterior y el actual emitiendo solo nodos añadidos, eliminados y modificados con ahorro real en tokens.",
    inputSchema: ESQUEMA_DIFF_AX,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "navegador_set_of_mark",
    description:
      "Genera Visual Grounding Set-of-Mark (SoM) con coordenadas reales DOM.getBoxModel de Chrome, captura PNG opcional y overlay SVG saneado sin mutar el DOM.",
    inputSchema: ESQUEMA_SET_OF_MARK,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "navegador_pool_investigar",
    description:
      "Investiga hasta 5 URLs en paralelo en contextos incógnito aislados (Target.createBrowserContext) sobre un único Chrome Headless con Modo Turbo opcional y 0 fuga de cookies/storage.",
    inputSchema: ESQUEMA_POOL_INVESTIGAR,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "navegador_skill_compilar",
    description:
      "Compila una habilidad web determinista (0 eval, sellada SHA-256 + Ed25519) con anclas semánticas para re-ejecución a 0 tokens de LLM.",
    inputSchema: ESQUEMA_SKILL_COMPILAR,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "navegador_skill_ejecutar",
    description:
      "Re-ejecuta una habilidad web compilada en 0 tokens con auto-curación semántica en pasos seguros y bloqueo fail-closed en acciones destructivas/sensibles (sin auto-confirmaciones).",
    inputSchema: ESQUEMA_SKILL_EJECUTAR,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  {
    name: "navegador_telemetria_pagina",
    description:
      "Devuelve telemetría saneada de la página activa (errores de consola, excepciones y fallos HTTP >= 400 sin secretos ni headers Auth) con espera inteligente de estabilidad opcional.",
    inputSchema: ESQUEMA_TELEMETRIA_PAGINA,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "navegador_absorber_paginado",
    description:
      "Navega con anti-SSRF, realiza hasta 4 desplazamientos controlados vía CDP mouseWheel + diff incremental AXTree, descarta nodos ocultos/inyecciones, redacta secretos y devuelve ítems deduplicados por SHA-256.",
    inputSchema: ESQUEMA_ABSORBER_PAGINADO,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "navegador_absorber_video_profundo",
    description:
      "Absorbe transcripción completa con citas [MM:SS], metadatos y puntos clave de cualquier video de YouTube vía Innertube ANDROID (0 cookies, 0 HTTP 429, anti-SSRF, redacción de secretos y sello SHA-256).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["urlOId"],
      properties: {
        urlOId: { type: "string", minLength: 11, maxLength: 500 },
        idiomaPreferido: { type: "string", minLength: 2, maxLength: 5 },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  },
];

const VALIDADORES_HERRAMIENTAS = new Map<string, ValidadorPiSchema<Record<string, unknown>>>(
  HERRAMIENTAS_MCP_NAVEGADOR.map((h) => [
    h.name,
    compilarValidadorPiSchema<Record<string, unknown>>(h.inputSchema, {
      draft: "2020-12",
      coerce: false,
      unresolvedRefs: "reject",
      permitirRefsExternos: false,
    }),
  ]),
);

export interface OpcionesServidorMcpNavegador {
  readonly opcionesCdp?: OpcionesSesionCdpReal;
  readonly revisorCiego?: RevisorCiego;
  readonly gestorMandatos?: GestorMandatosEd25519;
  readonly bandeja?: BandejaTeNecesita;
  readonly resolverDns?: ResolverDnsResearch;
  readonly ejecutorYtDlp?: OpcionesAbsorberVideo["ejecutorYtDlp"];
  readonly sesionPreexistente?: SesionCdpReal;
  readonly puenteMenteViva?: DestinoMenteVivaAbsorcion;
  readonly ahora?: () => Date;
}

function respuestaToolOk(payload: unknown): {
  readonly content: readonly [{ readonly type: "text"; readonly text: string }];
  readonly structuredContent: unknown;
  readonly isError: false;
} {
  const saneado = redactarObjetoEcosistema(payload);
  return {
    content: [{ type: "text", text: JSON.stringify(saneado) }],
    structuredContent: saneado,
    isError: false,
  };
}

function respuestaToolError(mensaje: string, detalle?: unknown): {
  readonly content: readonly [{ readonly type: "text"; readonly text: string }];
  readonly structuredContent: unknown;
  readonly isError: true;
} {
  const saneado = redactarObjetoEcosistema({
    ok: false,
    error: redactarSecretosEcosistema(mensaje),
    ...(detalle !== undefined ? { detalle } : {}),
  });
  return {
    content: [{ type: "text", text: JSON.stringify(saneado) }],
    structuredContent: saneado,
    isError: true,
  };
}

function contieneClavePrototipoEstrictoMcp(v: unknown, prof = 0): boolean {
  if (prof > 24) return true;
  if (v === null || typeof v !== "object") return false;
  if (Object.getOwnPropertySymbols(v).length > 0) return true;
  if (Array.isArray(v)) return v.some((x) => contieneClavePrototipoEstrictoMcp(x, prof + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return true;
  const obj = v as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") return true;
    if (contieneClavePrototipoEstrictoMcp(obj[k], prof + 1)) return true;
  }
  return false;
}

export class ServidorMcpNavegador {
  private readonly opciones: OpcionesServidorMcpNavegador;
  private readonly revisorCiego: RevisorCiego;
  private readonly gestorMandatos: GestorMandatosEd25519;
  private readonly compiladorSkills: CompiladorSkillsWeb;
  private readonly poolPestanas: PoolPestanasCdp;
  private readonly ahora: () => Date;
  private sesion: SesionCdpReal | null;
  private sesionIniciando: Promise<SesionCdpReal> | null = null;
  private cerrando = false;
  private inicializado = false;

  constructor(opciones: OpcionesServidorMcpNavegador = {}) {
    this.opciones = opciones;
    this.ahora = opciones.ahora ?? (() => new Date());
    this.revisorCiego = opciones.revisorCiego ?? new RevisorCiego({ ahora: this.ahora });
    this.gestorMandatos = opciones.gestorMandatos ?? new GestorMandatosEd25519({ ahora: this.ahora });
    this.compiladorSkills = new CompiladorSkillsWeb({ ahora: this.ahora });
    this.poolPestanas = new PoolPestanasCdp({
      ...(opciones.opcionesCdp ?? {}),
      resolverDns: opciones.opcionesCdp?.resolverDns ?? opciones.resolverDns,
      ahora: this.ahora,
    });
    this.sesion = opciones.sesionPreexistente ?? null;
  }

  private async asegurarSesion(): Promise<SesionCdpReal> {
    if (this.cerrando) throw new Error("servidor MCP navegador en cierre");
    if (this.sesion && this.sesion.estado().activa) return this.sesion;
    if (this.sesionIniciando) return await this.sesionIniciando;
    // Permite conectar al navegador real del usuario en bucle local SOLO con aprobación explícita en entorno
    // (si el endpoint loopback no responde, degrada limpiamente a Chrome 158 aislado propio).
    let endpointAuto: string | undefined = this.opciones.opcionesCdp?.endpointCdpExistente;
    let aprobacionAuto: boolean | undefined = this.opciones.opcionesCdp?.aprobacionUsuarioNavegadorReal;
    if (!endpointAuto && process.env.ESME_NAVEGADOR_APROBACION_REAL === "1" && process.env.ESME_NAVEGADOR_CDP_REAL) {
      const candidato = process.env.ESME_NAVEGADOR_CDP_REAL.trim();
      try {
        const u = new URL(candidato);
        if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]")) {
          const eps = await descubrirEndpointsCdpLoopback({ puertos: [Number(u.port || 9222)] });
          if (eps.some((e) => e.endpointHttp === u.origin)) {
            endpointAuto = u.origin;
            aprobacionAuto = true;
          }
        }
      } catch {
        // fail-closed: URL inválida -> Chrome aislado propio
      }
    }
    const p = SesionCdpReal.iniciar({
      ...(this.opciones.opcionesCdp ?? {}),
      ...(endpointAuto ? { endpointCdpExistente: endpointAuto, aprobacionUsuarioNavegadorReal: Boolean(aprobacionAuto) } : {}),
      revisorCiego: this.opciones.opcionesCdp?.revisorCiego ?? this.revisorCiego,
      gestorMandatos: this.opciones.opcionesCdp?.gestorMandatos ?? this.gestorMandatos,
      bandeja: this.opciones.opcionesCdp?.bandeja ?? this.opciones.bandeja,
      resolverDns: this.opciones.opcionesCdp?.resolverDns ?? this.opciones.resolverDns,
      ahora: this.ahora,
    }).then(async (s) => {
      if (this.cerrando) {
        await s.cerrar();
        throw new Error("servidor MCP navegador cerrado durante el arranque CDP");
      }
      this.sesion = s;
      return s;
    }).finally(() => {
      if (this.sesionIniciando === p) this.sesionIniciando = null;
    });
    this.sesionIniciando = p;
    return await p;
  }

  async cerrar(): Promise<void> {
    this.cerrando = true;
    if (this.sesionIniciando) {
      await this.sesionIniciando.catch(() => {});
    }
    if (this.sesion) {
      const s = this.sesion;
      this.sesion = null;
      await s.cerrar();
    }
    this.cerrando = false;
  }

  /** Procesa un mensaje JSON-RPC 2.0 MCP. Devuelve `null` para notificaciones sin `id`. */
  async manejarMensaje(msgCrudo: unknown): Promise<RespuestaJsonRpcMcp | null> {
    if (!msgCrudo || typeof msgCrudo !== "object" || Array.isArray(msgCrudo)) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
    }
    if (contieneClavePrototipoEstrictoMcp(msgCrudo) || contieneClavesPrototipoOSimbolos(msgCrudo)) {
      return {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "claves de prototipo prohibidas en mensaje JSON-RPC" },
      };
    }

    const msg = msgCrudo as Record<string, unknown>;
    const tieneId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined;
    const rawId = msg.id;
    const id: string | number | null =
      typeof rawId === "string" || (typeof rawId === "number" && Number.isFinite(rawId)) || rawId === null
        ? rawId
        : null;

    if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string" || !msg.method.trim()) {
      return tieneId
        ? { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request: falta jsonrpc 2.0 o method" } }
        : null;
    }

    const metodo = msg.method.trim();

    // Rechazo explícito SEP-2577 (`sampling/createMessage` prohibido)
    if (metodo === "sampling/createMessage") {
      return tieneId ? { jsonrpc: "2.0", id, error: ERROR_SAMPLING_PROHIBIDO_SEP_2577 } : null;
    }

    // Notificaciones sin respuesta
    if (metodo === "notifications/initialized" || metodo === "notifications/cancelled") {
      if (metodo === "notifications/initialized") this.inicializado = true;
      return null;
    }

    if (metodo === "initialize") {
      this.inicializado = true;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: VERSION_PROTOCOLO_MCP_NAVEGADOR,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: NOMBRE_SERVIDOR_MCP_NAVEGADOR,
            version: VERSION_SERVIDOR_MCP_NAVEGADOR,
          },
          instructions:
            "Navegador Agéntico 4-Peldaños de Esme (WebMCP → @e1 AXTree anti-inyección → Chrome CDP aislado con CapacidadObjeto y traspaso humano → Visión + yt-dlp). Nunca evade CAPTCHAs ni lee cookies.",
        },
      };
    }

    if (metodo === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }

    if (metodo === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: { tools: HERRAMIENTAS_MCP_NAVEGADOR },
      };
    }

    if (metodo === "tools/call") {
      const params = msg.params;
      if (!params || typeof params !== "object" || Array.isArray(params)) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: "params inválidos en tools/call" } };
      }
      const p = params as Record<string, unknown>;
      const nombre = typeof p.name === "string" ? p.name : "";
      const validador = VALIDADORES_HERRAMIENTAS.get(nombre);
      if (!validador) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: `herramienta desconocida: ${nombre}` } };
      }
      const argsCrudos = p.arguments === undefined ? {} : p.arguments;
      const val = validador.validate(argsCrudos);
      if (!val.ok) {
        return {
          jsonrpc: "2.0",
          id,
          result: respuestaToolError(
            `argumentos inválidos para ${nombre}: ${val.errores.map((e) => `${e.path || "/"}: ${e.message}`).join("; ")}`,
          ),
        };
      }
      const resTool = await this.ejecutarHerramienta(nombre, val.value);
      return { jsonrpc: "2.0", id, result: resTool };
    }

    return tieneId
      ? { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${metodo}` } }
      : null;
  }

  private async ejecutarHerramienta(nombre: string, args: Readonly<Record<string, unknown>>) {
    try {
      switch (nombre) {
        case "navegador_estado": {
          const [binarios, endpointsCdp] = await Promise.all([
            detectarBinariosNavegadorLocales(),
            descubrirEndpointsCdpLoopback({ timeoutMs: 250 }),
          ]);
          return respuestaToolOk({
            ok: true,
            inicializado: this.inicializado,
            sesionActiva: Boolean(this.sesion && this.sesion.estado().activa),
            sesion: this.sesion ? this.sesion.estado() : null,
            binariosLocales: binarios,
            endpointsCdpLoopback: endpointsCdp,
            sep2577Bloqueado: true,
          });
        }

        case "navegador_navegar": {
          const sesion = await this.asegurarSesion();
          const res = await sesion.navegar(String(args.url), {
            ...(typeof args.techoTokens === "number" ? { techoTokens: args.techoTokens } : {}),
          });
          return res.ok ? respuestaToolOk(res) : respuestaToolError(res.motivo, res);
        }

        case "navegador_arbol_refs": {
          if (!this.sesion || !this.sesion.estado().activa) {
            return respuestaToolError("no hay sesión activa; ejecuta navegador_navegar primero");
          }
          const res = await this.sesion.extraerArbolRefs({
            ...(typeof args.techoTokens === "number" ? { techoTokens: args.techoTokens } : {}),
          });
          return res.ok ? respuestaToolOk(res) : respuestaToolError(res.motivo ?? "error extrayendo árbol", res);
        }

        case "navegador_webmcp": {
          if (!this.sesion || !this.sesion.estado().activa) {
            return respuestaToolError("no hay sesión activa; ejecuta navegador_navegar primero");
          }
          if (args.operacion === "listar") {
            const lista = await this.sesion.descubrirWebMcp();
            return respuestaToolOk({
              ok: true,
              disponible: lista.disponible,
              herramientas: lista.herramientas.map((h) => ({
                nombre: h.nombre,
                descripcion: h.descripcionEnvuelta.textoNeutralizado,
                anotacionesEfectivas: h.anotacionesEfectivas,
                requiereGobernanzaEstricta: h.requiereGobernanzaEstricta,
                origen: h.origen,
                huellaEsquemaSha256: h.huellaEsquemaSha256,
              })),
              rechazadas: lista.rechazadas,
            });
          }
          if (typeof args.nombre !== "string" || !args.nombre) {
            return respuestaToolError("operacion=invocar requiere nombre de herramienta WebMCP");
          }
          const resInv = await this.sesion.invocarWebMcp({
            nombre: args.nombre,
            argumentos: args.argumentos ?? {},
            ...(typeof args.intencionUsuarioOriginal === "string"
              ? { intencionUsuarioOriginal: args.intencionUsuarioOriginal }
              : {}),
            ...(typeof args.importeUSD === "number" ? { importeUSD: args.importeUSD } : {}),
            ...(args.mandato ? { mandato: args.mandato as MandatoFirmadoEd25519 } : {}),
          });
          return resInv.ok ? respuestaToolOk(resInv) : respuestaToolError(resInv.motivo, resInv);
        }

        case "navegador_click": {
          if (!this.sesion || !this.sesion.estado().activa) {
            return respuestaToolError("no hay sesión activa; ejecuta navegador_navegar primero");
          }
          // En el borde MCP stdio no confiable jamás se acepta `confirmacionHumana` sin firma:
          // toda acción irreversible exige `MandatoFirmadoEd25519` + `RevisorCiego`.
          const resClick = await this.sesion.clickRef(String(args.ref), {
            ...(typeof args.intencionUsuarioOriginal === "string"
              ? { intencionUsuarioOriginal: args.intencionUsuarioOriginal }
              : {}),
            ...(typeof args.importeUSD === "number" ? { importeUSD: args.importeUSD } : {}),
            ...(args.mandato ? { mandato: args.mandato as MandatoFirmadoEd25519 } : {}),
          });
          return resClick.ok ? respuestaToolOk(resClick) : respuestaToolError(resClick.motivo, resClick);
        }

        case "navegador_escribir": {
          if (!this.sesion || !this.sesion.estado().activa) {
            return respuestaToolError("no hay sesión activa; ejecuta navegador_navegar primero");
          }
          const resFill = await this.sesion.escribirRef(String(args.ref), String(args.texto), {
            ...(typeof args.intencionUsuarioOriginal === "string"
              ? { intencionUsuarioOriginal: args.intencionUsuarioOriginal }
              : {}),
          });
          return resFill.ok ? respuestaToolOk(resFill) : respuestaToolError(resFill.motivo, resFill);
        }

        case "navegador_captura": {
          if (!this.sesion || !this.sesion.estado().activa) {
            return respuestaToolError("no hay sesión activa; ejecuta navegador_navegar primero");
          }
          const cap = await this.sesion.capturarPantalla({
            ...(typeof args.maxBytes === "number" ? { maxBytes: args.maxBytes } : {}),
          });
          return cap.ok ? respuestaToolOk(cap) : respuestaToolError(cap.motivo, cap);
        }

        case "navegador_absorber_video": {
          const resVid = await absorberTranscripcionVideo({
            url: String(args.url),
            ...(typeof args.idiomas === "string" ? { idiomas: args.idiomas } : {}),
            ...(typeof args.timeoutMs === "number" ? { timeoutMs: args.timeoutMs } : {}),
            ...(this.opciones.resolverDns ? { resolverDns: this.opciones.resolverDns } : {}),
            ...(this.opciones.ejecutorYtDlp ? { ejecutorYtDlp: this.opciones.ejecutorYtDlp } : {}),
          });
          return resVid.ok ? respuestaToolOk(resVid) : respuestaToolError(resVid.motivo, resVid);
        }

        case "navegador_traspasar_humano": {
          const sesion = await this.asegurarSesion();
          const tr = sesion.traspasarAHumano(
            args.motivo as MotivoTraspasoHumano,
            typeof args.detalle === "string" ? args.detalle : undefined,
          );
          return respuestaToolOk({ ok: true, ...tr });
        }

        case "navegador_cerrar": {
          await this.cerrar();
          return respuestaToolOk({ ok: true, cerrada: true });
        }

        case "navegador_diff_ax": {
          if (!this.sesion || !this.sesion.estado().activa) {
            return respuestaToolError("no hay sesión activa; ejecuta navegador_navegar primero");
          }
          if (args.refrescar !== false) {
            const ext = await this.sesion.extraerArbolRefs({
              ...(typeof args.techoTokens === "number" ? { techoTokens: args.techoTokens } : {}),
            });
            if (!ext.ok || !ext.snapshot) {
              return respuestaToolError(ext.motivo ?? "error extrayendo árbol AX para diff", ext);
            }
          }
          const nuevo = this.sesion.obtenerUltimoSnapshot();
          if (!nuevo) {
            return respuestaToolError("no hay snapshot activo para calcular diff AX");
          }
          const diff = calcularDiffAxIncremental(this.sesion.obtenerSnapshotAnterior(), nuevo, {
            ahora: this.ahora,
          });
          return respuestaToolOk(diff);
        }

        case "navegador_set_of_mark": {
          if (!this.sesion || !this.sesion.estado().activa) {
            return respuestaToolError("no hay sesión activa; ejecuta navegador_navegar primero");
          }
          if (typeof args.modoTurbo === "boolean") {
            await this.sesion.aplicarModoTurbo(args.modoTurbo);
          }
          const som = await generarSetOfMarkCdp(this.sesion, {
            ...(typeof args.incluirCaptura === "boolean" ? { incluirCaptura: args.incluirCaptura } : {}),
            ...(typeof args.refrescarSnapshot === "boolean" ? { refrescarSnapshot: args.refrescarSnapshot } : {}),
            ...(typeof args.techoTokens === "number" ? { techoTokens: args.techoTokens } : {}),
          });
          return som.ok ? respuestaToolOk(som) : respuestaToolError(som.motivo ?? "error generando Set-of-Mark", som);
        }

        case "navegador_pool_investigar": {
          const sesion = await this.asegurarSesion();
          const resPool = await this.poolPestanas.investigarEnParalelo(args.urls as readonly string[], {
            sesionExistente: sesion,
            modoTurbo: args.modoTurbo === true,
            ...(typeof args.techoTokens === "number" ? { techoTokens: args.techoTokens } : {}),
          });
          return resPool.ok
            ? respuestaToolOk(resPool)
            : respuestaToolError(resPool.motivo ?? "ninguna URL del pool pudo investigarse", resPool);
        }

        case "navegador_skill_compilar": {
          const skill = this.compiladorSkills.compilar({
            nombre: String(args.nombre),
            dominio: String(args.dominio),
            pasos: args.pasos as readonly PasoSkillWebCrudo[],
            snapshotBase: this.sesion?.obtenerUltimoSnapshot() ?? undefined,
          });
          return respuestaToolOk({
            ok: true,
            skill: {
              id: skill.id,
              nombre: skill.nombre,
              dominio: skill.dominio,
              pasosCount: skill.pasos.length,
              sha256: skill.sha256,
              firmaEd25519: skill.firmaEd25519,
              keyId: skill.keyId,
            },
          });
        }

        case "navegador_skill_ejecutar": {
          if (!this.sesion || !this.sesion.estado().activa) {
            return respuestaToolError("no hay sesión activa; ejecuta navegador_navegar primero");
          }
          const resSkill = await this.compiladorSkills.ejecutarEnSesion(String(args.skillId), this.sesion, {
            ...(typeof args.intencionUsuarioOriginal === "string"
              ? { intencionUsuarioOriginal: args.intencionUsuarioOriginal }
              : {}),
            ...(typeof args.importeUSD === "number" ? { importeUSD: args.importeUSD } : {}),
            ...(args.mandato ? { mandato: args.mandato as MandatoFirmadoEd25519 } : {}),
          });
          return resSkill.ok ? respuestaToolOk(resSkill) : respuestaToolError(resSkill.motivo, resSkill);
        }

        case "navegador_telemetria_pagina": {
          if (!this.sesion || !this.sesion.estado().activa) {
            return respuestaToolError("no hay sesión activa; ejecuta navegador_navegar primero");
          }
          const estabilidad = args.esperarEstabilidad === true
            ? await esperarEstabilidadCdp(this.sesion, {
                ...(typeof args.timeoutMs === "number" ? { timeoutMs: args.timeoutMs } : {}),
                ...(typeof args.ventanaSilencioMs === "number" ? { ventanaSilencioMs: args.ventanaSilencioMs } : {}),
              })
            : undefined;
          const telemetria = obtenerTelemetriaPagina(this.sesion);
          return respuestaToolOk({
            ...telemetria,
            ...(estabilidad ? { estabilidad } : {}),
          });
        }

        case "navegador_absorber_paginado": {
          const sesion = await this.asegurarSesion();
          const resAbs = await absorberWebPaginado(sesion, {
            url: String(args.url),
            ...(typeof args.maxPaginas === "number" ? { maxPaginas: args.maxPaginas } : {}),
            ...(typeof args.techoTokens === "number" ? { techoTokens: args.techoTokens } : {}),
            ...(this.opciones.puenteMenteViva ? { puenteMenteViva: this.opciones.puenteMenteViva } : {}),
            ahora: this.ahora,
          });
          return resAbs.ok ? respuestaToolOk(resAbs) : respuestaToolError(resAbs.motivo, resAbs);
        }

        case "navegador_absorber_video_profundo": {
          const resVid = await absorberVideoYoutubeProfundo({
            urlOId: String(args.urlOId),
            ...(typeof args.idiomaPreferido === "string" ? { idiomaPreferido: args.idiomaPreferido } : {}),
          });
          return resVid.ok ? respuestaToolOk(resVid) : respuestaToolError(resVid.motivo, resVid);
        }

        default:
          return respuestaToolError(`herramienta no soportada: ${nombre}`);
      }
    } catch (err) {
      return respuestaToolError((err as Error)?.message ?? String(err));
    }
  }

  /** Conecta el servidor a streams newline-delimited JSON-RPC 2.0 (stdio real o PassThrough en pruebas). */
  conectarTransporteStream(
    entrada: NodeJS.ReadableStream,
    salida: NodeJS.WritableStream,
  ): { readonly cerrar: () => Promise<void>; readonly terminado: Promise<void> } {
    let buffer = "";
    let cerrado = false;
    let descartandoLineaGigante = false;
    let cola: Promise<void> = Promise.resolve();

    const escribir = (resp: RespuestaJsonRpcMcp): void => {
      if (cerrado || !salida.writable) return;
      try {
        salida.write(`${JSON.stringify(resp)}\n`);
      } catch {
        cerrado = true;
      }
    };

    const procesarLinea = (linea: string): void => {
      const limpia = linea.trim();
      if (!limpia) return;
      cola = cola
        .then(async () => {
          if (cerrado) return;
          let parsed: unknown;
          try {
            parsed = JSON.parse(limpia);
          } catch {
            escribir({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
            return;
          }
          try {
            const resp = await this.manejarMensaje(parsed);
            if (resp !== null) escribir(resp);
          } catch (err) {
            escribir({
              jsonrpc: "2.0",
              id: null,
              error: {
                code: -32603,
                message: redactarSecretosEcosistema(`Internal error: ${(err as Error)?.message ?? String(err)}`),
              },
            });
          }
        })
        .catch(() => {});
    };

    const alDato = (chunk: Buffer | string): void => {
      if (cerrado) return;
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      if (descartandoLineaGigante) {
        const nl = buffer.indexOf("\n");
        if (nl < 0) {
          buffer = "";
          return;
        }
        buffer = buffer.slice(nl + 1);
        descartandoLineaGigante = false;
      }
      if (Buffer.byteLength(buffer, "utf8") > MAX_BYTES_FRAME_MCP_NAVEGADOR && !buffer.includes("\n")) {
        buffer = "";
        descartandoLineaGigante = true;
        escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "frame JSON-RPC excede 512 KiB" } });
        return;
      }
      let idx: number;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const linea = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (Buffer.byteLength(linea, "utf8") > MAX_BYTES_FRAME_MCP_NAVEGADOR) {
          escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "frame JSON-RPC excede 512 KiB" } });
        } else {
          procesarLinea(linea);
        }
      }
      // Comprobar también el remanente tras el último `\n` (cierra bypass de frame gigante sin `\n` al final del chunk)
      if (Buffer.byteLength(buffer, "utf8") > MAX_BYTES_FRAME_MCP_NAVEGADOR) {
        buffer = "";
        descartandoLineaGigante = true;
        escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "frame JSON-RPC excede 512 KiB" } });
      }
    };

    const terminado = new Promise<void>((resolve) => {
      let finalizado = false;
      const finalizar = () => {
        if (finalizado) return;
        finalizado = true;
        if (!descartandoLineaGigante && buffer.trim()) {
          if (Buffer.byteLength(buffer, "utf8") > MAX_BYTES_FRAME_MCP_NAVEGADOR) {
            escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "frame JSON-RPC excede 512 KiB" } });
          } else {
            procesarLinea(buffer);
          }
          buffer = "";
        }
        void cola.finally(async () => {
          await this.cerrar();
          resolve();
        });
      };
      entrada.on("data", alDato);
      entrada.once("end", finalizar);
      entrada.once("close", finalizar);
      entrada.once("error", finalizar);
    });

    return {
      cerrar: async () => {
        cerrado = true;
        entrada.off("data", alDato);
        await this.cerrar();
      },
      terminado,
    };
  }
}

/** Punto de entrada CLI `stdio` invocado por `bin/esme-navegador-mcp.mjs`. */
export async function ejecutarServidorMcpNavegadorStdio(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const permitirLoopbackPruebas = argv.includes("--permitir-loopback-pruebas");
  const servidor = new ServidorMcpNavegador({
    opcionesCdp: {
      permitirLoopbackPruebas,
    },
  });
  const transporte = servidor.conectarTransporteStream(process.stdin, process.stdout);
  const apagar = () => {
    void transporte.cerrar().finally(() => {
      process.exit(0);
    });
  };
  process.once("SIGINT", apagar);
  process.once("SIGTERM", apagar);
  await transporte.terminado;
}
