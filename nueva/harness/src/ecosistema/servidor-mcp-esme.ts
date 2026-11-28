// Servidor MCP JSON-RPC 2.0 estándar de Esme:
// expone los órganos verificados de Esme (`esme_memoria_contexto`, `esme_verificar_citas`,
// `esme_evaluar_ensayo`, `esme_auditar_suministro`, `esme_recibo_a2ui`) con validación TypeBox estricta,
// redacción profunda anti-fuga de secretos, transporte puro inyectable (stdio/stream) y servidor HTTP
// loopback opcional con Bearer token (timingSafeEqual) + Agent Card A2A en `/.well-known/agent.json`.
import { timingSafeEqual } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import Type, { type TSchema } from "typebox";
import { Compile } from "typebox/compile";
import { verificarCitasObjeciones } from "../dirigir/citas.js";
import { verificarRecibo, type ReciboDirigir } from "../dirigir/recibo.js";
import { reciboASuperficieA2UI, validarSuperficieA2UI } from "../ensayo/catalogo-a2ui.js";
import { evaluarEnsayo, type DescripcionCandidato, type ParEnsayo, type PoliticaEnsayo } from "../ensayo/juez-ensayo.js";
import {
  GobernanzaRutas,
  MAX_FICHAS_CALLEJONES,
  MAX_FICHAS_PULL,
  MAX_FICHAS_PUSH,
  RegistroCallejones,
  inyectarGobernanzaYCallejones,
  normalizarRutaRelativa,
  type ClienteMente,
  type ItemPullEntrada,
} from "../memoria/index.js";
import type {
  DefinicionServidorMcpSuministro,
  DefinicionSkillSuministro,
  GuardiaSuministro,
} from "../remoto/guardia-suministro.js";
import {
  RUTA_AGENT_CARD_A2A,
  VERSION_PLATAFORMA_ESME,
  generarAgentCardA2A,
  type AgentCardA2A,
} from "./agent-card-a2a.js";
import {
  ERROR_SAMPLING_PROHIBIDO_SEP_2577,
  GestorElicitacionMcp,
  GestorTareasMcp,
} from "./mcp-tasks-elicitation.js";
import {
  MIME_MCP_APP_HTML,
  construirUriRecursoRecibo,
  parsearUriRecursoRecibo,
  renderizarReciboMcpApp,
} from "./puente-mcp-apps.js";

export const VERSION_PROTOCOLO_MCP_ESME = "2025-06-18";
export const MAX_BYTES_MENSAJE_MCP = 2 * 1024 * 1024; // 2 MiB

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const HOSTS_LOOPBACK_HTTP = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

const RE_NOMBRE_CLAVE_SECRETA_MCP =
  /^(?:authorization|auth|cookie|set-cookie|bearer|jwt|credential|credentials|x-(?:api|auth)-(?:key|token)|[A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|secret[_-]?key|auth[_-]?key|signing[_-]?key))$/i;
const RE_PEM_PRIVADA = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi;
const RE_URL_CREDS = /\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^/\s:@]+):([^/\s@]+)@/gi;
const RE_KV_SECRETO =
  /(["']?)\b(x-(?:api|auth)-key|[A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|secret[_-]?key|auth[_-]?key|signing[_-]?key))\b\1\s*([=:])\s*(?:(["'])([^"'\r\n]{4,})\4|([^\s"',;}\]]{4,}))/gi;
const RE_SECRETOS_SALIDA: readonly RegExp[] = [
  /\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{12,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}\b/gi,
];

export function redactarSecretosMcp(texto: string): string {
  let out = texto.replace(RE_PEM_PRIVADA, "[SECRETO_REDACTADO]");
  out = out.replace(RE_URL_CREDS, "$1$2:[SECRETO_REDACTADO]@");
  out = out.replace(
    RE_KV_SECRETO,
    (_m, qK: string, clave: string, sep: string, qV?: string) => {
      const q = qV ?? "";
      return `${qK}${clave}${qK}${sep}${q}[SECRETO_REDACTADO]${q}`;
    },
  );
  for (const re of RE_SECRETOS_SALIDA) {
    out = out.replace(re, "[SECRETO_REDACTADO]");
  }
  return out;
}

function redactarProfundo(valor: unknown, vistos: WeakSet<object> = new WeakSet(), prof = 0): unknown {
  if (prof > 32) return "[PROFUNDIDAD_MAXIMA]";
  if (typeof valor === "string") return redactarSecretosMcp(valor);
  if (valor === null || typeof valor !== "object") return valor;
  if (vistos.has(valor)) return "[CICLO]";
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.map((x) => redactarProfundo(x, vistos, prof + 1));
    }
    const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    const obj = valor as Record<string, unknown>;
    for (const k of Object.keys(obj)) {
      if (CLAVES_PROTOTIPO.has(k)) continue;
      const kLimpia = redactarSecretosMcp(k);
      if (RE_NOMBRE_CLAVE_SECRETA_MCP.test(k) && obj[k] !== null && obj[k] !== undefined) {
        out[kLimpia] = "[SECRETO_REDACTADO]";
      } else {
        out[kLimpia] = redactarProfundo(obj[k], vistos, prof + 1);
      }
    }
    return out;
  } finally {
    vistos.delete(valor);
  }
}

function contieneClavePrototipo(valor: unknown, vistos: WeakSet<object> = new WeakSet(), prof = 0): boolean {
  if (prof > 32 || valor === null || typeof valor !== "object") return false;
  if (vistos.has(valor)) return false;
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.some((x) => contieneClavePrototipo(x, vistos, prof + 1));
    }
    const obj = valor as Record<string, unknown>;
    for (const k of Object.keys(obj)) {
      if (CLAVES_PROTOTIPO.has(k)) return true;
      if (contieneClavePrototipo(obj[k], vistos, prof + 1)) return true;
    }
    return false;
  } finally {
    vistos.delete(valor);
  }
}

// ── Esquemas TypeBox cerrados para las 5 herramientas MCP ──────────────────────────────────────────────

const Ce = <T extends Record<string, TSchema>>(p: T) => Type.Object(p, { additionalProperties: false });

const EsquemaEntradaMemoriaContexto = Ce({
  consulta: Type.String({ minLength: 1, maxLength: 2000 }),
  rutas: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 512 }), { maxItems: 64 })),
  motor: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  maxFichasPush: Type.Optional(Type.Integer({ minimum: 48, maximum: MAX_FICHAS_PUSH })),
  maxFichasPull: Type.Optional(Type.Integer({ minimum: 64, maximum: MAX_FICHAS_PULL })),
  maxFichasCallejones: Type.Optional(Type.Integer({ minimum: 48, maximum: MAX_FICHAS_CALLEJONES })),
  recuerdosPull: Type.Optional(
    Type.Array(
      Ce({
        id: Type.String({ minLength: 1, maxLength: 128 }),
        texto: Type.String({ minLength: 1, maxLength: 2000 }),
        tipo: Type.Optional(Type.String({ maxLength: 32 })),
        fuente: Type.Optional(Type.String({ maxLength: 64 })),
        fecha: Type.Optional(Type.String({ maxLength: 32 })),
        superseded_by: Type.Optional(Type.Union([Type.String({ maxLength: 128 }), Type.Null()])),
      }),
      { maxItems: 64 },
    ),
  ),
});

const EsquemaEntradaVerificarCitas = Ce({
  objeciones: Type.Array(
    Ce({
      id: Type.Optional(Type.String({ minLength: 1, maxLength: 32 })),
      archivo: Type.String({ minLength: 1, maxLength: 512 }),
      linea: Type.Integer({ minimum: 1 }),
      texto: Type.String({ minLength: 1, maxLength: 1000 }),
    }),
    { maxItems: 128 },
  ),
  diff: Type.Optional(Type.String({ maxLength: 262_144 })),
  subcarpeta: Type.Optional(Type.String({ minLength: 1, maxLength: 256 })),
});

const EsquemaResultadoTarea = Ce({
  tareaId: Type.String({ minLength: 1, maxLength: 128 }),
  exito: Type.Boolean(),
  costeUSD: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
  duracionMs: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
  fuerza: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 1 }), Type.Null()])),
  reciboId: Type.Optional(Type.String({ maxLength: 128 })),
  huellaRecibo: Type.Optional(Type.String({ maxLength: 128 })),
  nota: Type.Optional(Type.String({ maxLength: 500 })),
});

const EsquemaEntradaEvaluarEnsayo = Ce({
  candidato: Ce({
    tipo: Type.Union([
      Type.Literal("regla-reparto"),
      Type.Literal("prompt"),
      Type.Literal("modelo"),
      Type.Literal("skill"),
      Type.Literal("extension-tienda"),
      Type.Literal("politica"),
      Type.Literal("otro"),
    ]),
    nombre: Type.String({ minLength: 1, maxLength: 120 }),
    version: Type.Optional(Type.String({ maxLength: 40 })),
    descripcion: Type.Optional(Type.String({ maxLength: 500 })),
  }),
  pares: Type.Array(
    Ce({
      tareaId: Type.String({ minLength: 1, maxLength: 128 }),
      base: EsquemaResultadoTarea,
      candidato: EsquemaResultadoTarea,
    }),
    { maxItems: 500 },
  ),
  politica: Type.Optional(
    Ce({
      minimoTareas: Type.Optional(Type.Integer({ minimum: 1, maximum: 10_000 })),
      maxRegresiones: Type.Optional(Type.Integer({ minimum: 0, maximum: 10_000 })),
      alfaMcNemar: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 1 })),
      exigirSignificanciaMcNemar: Type.Optional(Type.Boolean()),
      exigirBeneficioMedible: Type.Optional(Type.Boolean()),
      maxAumentoCosteRelativo: Type.Optional(Type.Union([Type.Number({ minimum: 0 }), Type.Null()])),
      maxAumentoDuracionRelativo: Type.Optional(Type.Union([Type.Number({ minimum: 0 }), Type.Null()])),
      maxCaidaFuerza: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 1 }), Type.Null()])),
      listonMinimoCandidato: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 1 }), Type.Null()])),
    }),
  ),
});

const EsquemaEntradaAuditarSuministro = Ce({
  tipo: Type.Union([Type.Literal("servidor-mcp"), Type.Literal("skill")]),
  definicion: Type.Union([
    Ce({
      id: Type.String({ minLength: 1, maxLength: 128 }),
      arranque: Type.Union([
        Ce({
          tipo: Type.Literal("stdio"),
          binario: Type.String({ minLength: 1, maxLength: 256 }),
          argv: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 64 }),
          rutaBinarioDisco: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
        }),
        Ce({
          tipo: Type.Literal("http"),
          url: Type.String({ minLength: 1, maxLength: 512 }),
          nombresCabeceras: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { maxItems: 32 })),
        }),
      ]),
      herramientas: Type.Array(
        Ce({
          nombre: Type.String({ minLength: 1, maxLength: 128 }),
          descripcion: Type.String({ maxLength: 2000 }),
          esquemaEntrada: Type.Unknown(),
          anotaciones: Type.Optional(Type.Unknown()),
        }),
        { maxItems: 128 },
      ),
    }),
    Ce({
      nombre: Type.String({ minLength: 1, maxLength: 128 }),
      contenidoSkillMd: Type.Optional(Type.String({ maxLength: 262_144 })),
      rutaSkillMd: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
      carpetaSkill: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
      incluirArchivosApoyo: Type.Optional(Type.Boolean()),
    }),
  ]),
});

const EsquemaEntradaReciboA2UI = Ce({
  recibo: Type.Record(Type.String(), Type.Unknown()),
});

const valMemoria = Compile(EsquemaEntradaMemoriaContexto);
const valCitas = Compile(EsquemaEntradaVerificarCitas);
const valEnsayo = Compile(EsquemaEntradaEvaluarEnsayo);
const valSuministro = Compile(EsquemaEntradaAuditarSuministro);
const valReciboA2UI = Compile(EsquemaEntradaReciboA2UI);

export const DEFINICIONES_HERRAMIENTAS_MCP_ESME = [
  {
    name: "esme_memoria_contexto",
    description:
      "Recupera contexto gobernado por rutas (Capa Push hold/constraint <= 400 fichas + Capa Pull sin obsoletos <= 1.100 fichas + <callejones_evitar> <= 250 fichas).",
    inputSchema: EsquemaEntradaMemoriaContexto,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "esme_verificar_citas",
    description: "Verifica de forma determinista (BriefCheck, 0 tokens IA) que los archivos y líneas citados existen en el árbol permitido.",
    inputSchema: EsquemaEntradaVerificarCitas,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "esme_evaluar_ensayo",
    description: "Ejecuta el juez contrafactual Wilson + McNemar sobre pares de tareas base/candidato y emite veredicto auditable.",
    inputSchema: EsquemaEntradaEvaluarEnsayo,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "esme_auditar_suministro",
    description: "Audita definiciones de servidor MCP o SKILL.md contra las huellas SHA-256 fijadas en GuardiaSuministro (bloqueo anti-rug-pull).",
    inputSchema: EsquemaEntradaAuditarSuministro,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "esme_recibo_a2ui",
    description: "Verifica un ReciboDirigir sellado (esquema + SHA-256) y genera su superficie generativa A2UI cerrada validada.",
    inputSchema: EsquemaEntradaReciboA2UI,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
] as const;

export interface OpcionesServidorMcpEsme {
  readonly gobernanza?: GobernanzaRutas;
  readonly callejones?: RegistroCallejones;
  readonly clienteMente?: ClienteMente;
  readonly guardiaSuministro?: GuardiaSuministro;
  /** Raíz fija en disco para `esme_verificar_citas` y validaciones de ruta en `esme_auditar_suministro` (anti-traversal). */
  readonly raizPermitida?: string;
  readonly version?: string;
  /** Gestor opcional de MCP Tasks (`SEP-1686`). Si no se pasa, se crea uno en memoria que ejecuta herramientas de Esme. */
  readonly gestorTareas?: GestorTareasMcp;
  /** Gestor opcional de `elicitation/create`. Si no se pasa, opera fail-closed (`decline` sin manejador humano). */
  readonly gestorElicitacion?: GestorElicitacionMcp;
  /** Mapa o proveedor de recibos sellados para exponer como recursos MCP App `ui://esme/recibo/<id>`. */
  readonly recibos?:
    | ReadonlyMap<string, ReciboDirigir>
    | ((id: string) => ReciboDirigir | null | undefined | Promise<ReciboDirigir | null | undefined>);
  /** Listado opcional de IDs de recibos cuando `recibos` se pasa como función. */
  readonly listarIdsRecibos?: () => readonly string[] | Promise<readonly string[]>;
}

export interface RespuestaJsonRpc {
  readonly jsonrpc: "2.0";
  readonly id: string | number | null;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

function esSubrutaRealSegura(raizReal: string, candidata: string): string | null {
  try {
    const abs = path.resolve(raizReal, candidata);
    const rel = path.relative(raizReal, abs);
    if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
    const st = lstatSync(abs);
    if (st.isSymbolicLink()) return null;
    const real = realpathSync(abs);
    const relReal = path.relative(raizReal, real);
    if (relReal.startsWith("..") || path.isAbsolute(relReal)) return null;
    return real;
  } catch {
    return null;
  }
}

function formatearErroresValidador(val: ReturnType<typeof Compile>, entrada: unknown): string {
  const lista = [...val.Errors(entrada)].slice(0, 6).map((e) => `${e.instancePath || "/"}: ${e.message}`);
  return lista.join("; ") || "esquema de entrada inválido";
}

function respuestaHerramientaOk(datos: unknown): {
  readonly content: readonly [{ readonly type: "text"; readonly text: string }];
  readonly structuredContent: unknown;
  readonly isError: false;
} {
  const saneado = redactarProfundo(datos);
  return {
    content: [{ type: "text", text: JSON.stringify(saneado) }],
    structuredContent: saneado,
    isError: false,
  };
}

function respuestaHerramientaError(mensaje: string): {
  readonly content: readonly [{ readonly type: "text"; readonly text: string }];
  readonly isError: true;
} {
  return {
    content: [{ type: "text", text: redactarSecretosMcp(mensaje) }],
    isError: true,
  };
}

export class ServidorMcpEsme {
  private readonly gobernanza: GobernanzaRutas;
  private readonly callejones: RegistroCallejones;
  private readonly clienteMente?: ClienteMente;
  private readonly guardiaSuministro?: GuardiaSuministro;
  private readonly raizPermitidaReal?: string;
  private readonly version: string;
  private readonly gestorTareas: GestorTareasMcp;
  private readonly usaGestorTareasExterno: boolean;
  private readonly gestorElicitacion: GestorElicitacionMcp;
  private readonly proveedorRecibos?:
    | ReadonlyMap<string, ReciboDirigir>
    | ((id: string) => ReciboDirigir | null | undefined | Promise<ReciboDirigir | null | undefined>);
  private readonly listarIdsRecibosFn?: () => readonly string[] | Promise<readonly string[]>;

  constructor(opciones: OpcionesServidorMcpEsme = {}) {
    this.gobernanza = opciones.gobernanza ?? new GobernanzaRutas();
    this.callejones = opciones.callejones ?? new RegistroCallejones();
    this.clienteMente = opciones.clienteMente;
    this.guardiaSuministro = opciones.guardiaSuministro;
    this.version = opciones.version ?? VERSION_PLATAFORMA_ESME;
    if (opciones.raizPermitida) {
      this.raizPermitidaReal = realpathSync(path.resolve(opciones.raizPermitida));
    }
    this.usaGestorTareasExterno = Boolean(opciones.gestorTareas);
    this.gestorTareas = opciones.gestorTareas ?? new GestorTareasMcp();
    this.gestorElicitacion = opciones.gestorElicitacion ?? new GestorElicitacionMcp({ gestorTareas: this.gestorTareas });
    this.proveedorRecibos = opciones.recibos;
    this.listarIdsRecibosFn = opciones.listarIdsRecibos;
  }

  /** Maneja un mensaje JSON-RPC 2.0 MCP. Devuelve `null` para notificaciones (mensajes sin clave `"id"`). */
  async manejarMensaje(msg: unknown): Promise<RespuestaJsonRpc | null> {
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
    }
    if (contieneClavePrototipo(msg)) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request: clave prohibida" } };
    }

    const obj = msg as Record<string, unknown>;
    const tieneId = Object.prototype.hasOwnProperty.call(obj, "id");
    const rawId = obj["id"];
    const idValido =
      typeof rawId === "string" || (typeof rawId === "number" && Number.isFinite(rawId)) || rawId === null;
    if (tieneId && !idValido) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request: id debe ser string, number finito o null" } };
    }
    const reqId: string | number | null = idValido ? (rawId as string | number | null) : null;

    if (obj["jsonrpc"] !== "2.0" || typeof obj["method"] !== "string" || !obj["method"]) {
      if (!tieneId) return null;
      return { jsonrpc: "2.0", id: reqId, error: { code: -32600, message: "Invalid Request: se requiere jsonrpc 2.0 y method" } };
    }

    // JSON-RPC 2.0: cualquier mensaje sin clave "id" es una notificación y no lleva respuesta
    if (!tieneId) return null;

    const metodo = obj["method"];
    const params = obj["params"];

    // INVARIANTE MCP 2026 (SEP-2577): `sampling/createMessage` y cualquier `sampling/*` están prohibidos
    if (metodo.trim().toLowerCase().startsWith("sampling/")) {
      return {
        jsonrpc: "2.0",
        id: reqId,
        error: { ...ERROR_SAMPLING_PROHIBIDO_SEP_2577 },
      };
    }

    if (metodo === "initialize") {
      const pObj = params && typeof params === "object" && !Array.isArray(params) ? (params as Record<string, unknown>) : {};
      const proto = typeof pObj["protocolVersion"] === "string" && pObj["protocolVersion"].trim()
        ? pObj["protocolVersion"].trim().slice(0, 32)
        : VERSION_PROTOCOLO_MCP_ESME;
      return {
        jsonrpc: "2.0",
        id: reqId,
        result: {
          protocolVersion: proto,
          capabilities: {
            tools: {},
            resources: {},
            tasks: { list: {}, cancel: {}, requests: { tools: { call: {} } } },
          },
          serverInfo: { name: "esme-plataforma-mcp", version: this.version },
          instructions:
            "Plataforma verificable Esme: usa esme_memoria_contexto antes de editar, esme_verificar_citas para validar " +
            "hallazgos en disco, esme_evaluar_ensayo para decidir cambios, esme_auditar_suministro ante MCP/skills, " +
            "esme_recibo_a2ui, recursos ui://esme/recibo/<id>, tasks/* (SEP-1686) y elicitation/create.",
        },
      };
    }

    if (metodo === "ping") {
      return { jsonrpc: "2.0", id: reqId, result: {} };
    }

    if (metodo === "tools/list") {
      return {
        jsonrpc: "2.0",
        id: reqId,
        result: {
          tools: DEFINICIONES_HERRAMIENTAS_MCP_ESME.map((h) => ({
            name: h.name,
            description: h.description,
            inputSchema: h.inputSchema,
            annotations: h.annotations,
          })),
        },
      };
    }

    if (metodo === "tools/call") {
      if (!params || typeof params !== "object" || Array.isArray(params)) {
        return { jsonrpc: "2.0", id: reqId, error: { code: -32602, message: "Invalid params: se esperaba objeto" } };
      }
      const pObj = params as Record<string, unknown>;
      const nombre = pObj["name"];
      if (typeof nombre !== "string" || !nombre) {
        return { jsonrpc: "2.0", id: reqId, error: { code: -32602, message: "Invalid params: falta name" } };
      }
      const rawArgs = pObj["arguments"];
      if (rawArgs !== undefined && (rawArgs === null || typeof rawArgs !== "object" || Array.isArray(rawArgs))) {
        return { jsonrpc: "2.0", id: reqId, error: { code: -32602, message: "Invalid params: arguments debe ser un objeto JSON" } };
      }
      const args = (rawArgs ?? {}) as Record<string, unknown>;
      try {
        const resultado = await this.ejecutarHerramienta(nombre, args);
        return { jsonrpc: "2.0", id: reqId, result: resultado };
      } catch (e) {
        return {
          jsonrpc: "2.0",
          id: reqId,
          result: respuestaHerramientaError(`error interno en ${nombre}: ${(e as Error)?.message ?? String(e)}`),
        };
      }
    }

    // ── Recursos MCP Apps (SEP-1865): `ui://esme/recibo/<id>` ──
    if (metodo === "resources/list") {
      try {
        const ids = await this.listarIdsRecibosSeguros();
        const resources = ids.map((id) => ({
          uri: construirUriRecursoRecibo(id),
          name: `Recibo Esme ${id}`,
          description: "Superficie A2UI verificada renderizada como recurso MCP App auto-contenido (0 scripts, 0 red).",
          mimeType: MIME_MCP_APP_HTML,
        }));
        return { jsonrpc: "2.0", id: reqId, result: { resources } };
      } catch (e) {
        return {
          jsonrpc: "2.0",
          id: reqId,
          error: { code: -32603, message: redactarSecretosMcp(`resources/list error: ${(e as Error).message}`) },
        };
      }
    }

    if (metodo === "resources/read") {
      if (!params || typeof params !== "object" || Array.isArray(params)) {
        return { jsonrpc: "2.0", id: reqId, error: { code: -32602, message: "Invalid params: se esperaba { uri }" } };
      }
      const uri = (params as Record<string, unknown>)["uri"];
      if (typeof uri !== "string") {
        return { jsonrpc: "2.0", id: reqId, error: { code: -32602, message: "Invalid params: falta uri" } };
      }
      const reciboId = parsearUriRecursoRecibo(uri);
      if (!reciboId) {
        return {
          jsonrpc: "2.0",
          id: reqId,
          error: { code: -32602, message: "URI de recurso rechazada: se exige ui://esme/recibo/<id> válido sin traversal ni XSS" },
        };
      }
      try {
        const recibo = await this.resolverReciboPorId(reciboId);
        if (!recibo) {
          return { jsonrpc: "2.0", id: reqId, error: { code: -32002, message: `recibo no encontrado: ${reciboId}` } };
        }
        const recurso = renderizarReciboMcpApp(recibo);
        return {
          jsonrpc: "2.0",
          id: reqId,
          result: {
            contents: [
              {
                uri: recurso.uri,
                mimeType: recurso.mimeType,
                text: recurso.html,
                _meta: recurso.meta,
              },
            ],
          },
        };
      } catch (e) {
        return {
          jsonrpc: "2.0",
          id: reqId,
          error: { code: -32602, message: redactarSecretosMcp(`resources/read rechazado: ${(e as Error).message}`) },
        };
      }
    }

    // ── MCP Tasks (SEP-1686) ──
    if (metodo === "tasks/create") {
      if (
        params &&
        typeof params === "object" &&
        !Array.isArray(params) &&
        typeof (params as Record<string, unknown>)["name"] === "string" &&
        ((params as Record<string, unknown>)["name"] as string).trim().toLowerCase().startsWith("sampling/")
      ) {
        return { jsonrpc: "2.0", id: reqId, error: { ...ERROR_SAMPLING_PROHIBIDO_SEP_2577 } };
      }
      const r = this.gestorTareas.crearTarea(
        params,
        this.usaGestorTareasExterno
          ? undefined
          : async ({ name, args }) => this.ejecutarHerramienta(name, args),
      );
      if (!r.ok) return { jsonrpc: "2.0", id: reqId, error: { code: r.code, message: r.message } };
      return { jsonrpc: "2.0", id: reqId, result: { task: r.task } };
    }

    if (metodo === "tasks/get") {
      const r = this.gestorTareas.obtenerTarea(params);
      if (!r.ok) return { jsonrpc: "2.0", id: reqId, error: { code: r.code, message: r.message } };
      return { jsonrpc: "2.0", id: reqId, result: { task: r.task } };
    }

    if (metodo === "tasks/list") {
      const r = this.gestorTareas.listarTareas(params ?? {});
      if (!r.ok) return { jsonrpc: "2.0", id: reqId, error: { code: r.code, message: r.message } };
      return {
        jsonrpc: "2.0",
        id: reqId,
        result: { tasks: r.tasks, ...(r.nextCursor ? { nextCursor: r.nextCursor } : {}) },
      };
    }

    if (metodo === "tasks/cancel") {
      const r = this.gestorTareas.cancelarTarea(params);
      if (!r.ok) return { jsonrpc: "2.0", id: reqId, error: { code: r.code, message: r.message } };
      return { jsonrpc: "2.0", id: reqId, result: { task: r.task } };
    }

    if (metodo === "tasks/result") {
      const r = this.gestorTareas.obtenerResultado(params);
      if (!r.ok) return { jsonrpc: "2.0", id: reqId, error: { code: r.code, message: r.message } };
      return { jsonrpc: "2.0", id: reqId, result: { taskId: r.taskId, status: r.status, result: r.result } };
    }

    // ── MCP Elicitation (`elicitation/create`) ──
    if (metodo === "elicitation/create") {
      const r = await this.gestorElicitacion.crearElicitacion(params);
      if (!r.ok) {
        return {
          jsonrpc: "2.0",
          id: reqId,
          error: { code: r.code, message: r.message, ...(r.errores ? { data: { errores: r.errores } } : {}) },
        };
      }
      return {
        jsonrpc: "2.0",
        id: reqId,
        result:
          r.action === "accept"
            ? { action: "accept", content: r.content }
            : { action: r.action, ...(r.reason ? { reason: r.reason } : {}) },
      };
    }

    return { jsonrpc: "2.0", id: reqId, error: { code: -32601, message: `Method not found: ${metodo}` } };
  }

  private async resolverReciboPorId(id: string): Promise<ReciboDirigir | null> {
    if (!this.proveedorRecibos) return null;
    if (typeof this.proveedorRecibos === "function") {
      return (await this.proveedorRecibos(id)) ?? null;
    }
    return this.proveedorRecibos.get(id) ?? null;
  }

  private async listarIdsRecibosSeguros(): Promise<readonly string[]> {
    let brutos: readonly string[] = [];
    if (this.listarIdsRecibosFn) {
      brutos = await this.listarIdsRecibosFn();
    } else if (this.proveedorRecibos && typeof this.proveedorRecibos !== "function") {
      brutos = [...this.proveedorRecibos.keys()];
    }
    const validos: string[] = [];
    for (const id of brutos) {
      try {
        const uri = construirUriRecursoRecibo(id);
        if (parsearUriRecursoRecibo(uri) === id) validos.push(id);
      } catch {
        // Ignorar IDs inseguros
      }
    }
    return validos.sort();
  }

  private async ejecutarHerramienta(nombre: string, args: Record<string, unknown>) {
    switch (nombre) {
      case "esme_memoria_contexto":
        return this.toolMemoriaContexto(args);
      case "esme_verificar_citas":
        return this.toolVerificarCitas(args);
      case "esme_evaluar_ensayo":
        return this.toolEvaluarEnsayo(args);
      case "esme_auditar_suministro":
        return this.toolAuditarSuministro(args);
      case "esme_recibo_a2ui":
        return this.toolReciboA2UI(args);
      default:
        return respuestaHerramientaError(`herramienta desconocida: ${nombre}`);
    }
  }

  private async toolMemoriaContexto(args: Record<string, unknown>) {
    if (!valMemoria.Check(args)) {
      return respuestaHerramientaError(`esme_memoria_contexto: ${formatearErroresValidador(valMemoria, args)}`);
    }
    const consulta = args["consulta"] as string;
    const rutas = (args["rutas"] as string[] | undefined) ?? [];
    const motor = args["motor"] as string | undefined;
    const maxFichasPush = (args["maxFichasPush"] as number | undefined) ?? MAX_FICHAS_PUSH;
    const maxFichasPull = (args["maxFichasPull"] as number | undefined) ?? MAX_FICHAS_PULL;
    const maxFichasCallejones = (args["maxFichasCallejones"] as number | undefined) ?? MAX_FICHAS_CALLEJONES;
    const recuerdosEntrada: ItemPullEntrada[] = [...((args["recuerdosPull"] as ItemPullEntrada[] | undefined) ?? [])];

    if (this.clienteMente) {
      try {
        const resMente = await this.clienteMente.obtenerBloqueSistema({
          consulta,
          motor,
          maxFichas: maxFichasPull,
        });
        if (resMente.ok && resMente.recuerdos.length > 0) {
          for (const r of resMente.recuerdos) {
            recuerdosEntrada.push({
              id: r.id,
              texto: r.texto,
              tipo: r.tipo,
              fuente: r.fuente,
              fecha: r.fecha,
            });
          }
        }
      } catch (e) {
        return respuestaHerramientaError(
          `esme_memoria_contexto: fallo al consultar clienteMente: ${(e as Error)?.message ?? String(e)}`,
        );
      }
    }

    try {
      const dosCapas = this.gobernanza.componerDosCapas({
        rutasObjetivo: rutas,
        recuerdosPull: recuerdosEntrada,
        maxFichasPush,
        maxFichasPull,
      });
      const callejones = this.callejones.generarBloqueCallejones(rutas, { maxFichas: maxFichasCallejones });
      const bloqueSistema = inyectarGobernanzaYCallejones(undefined, {
        push: dosCapas.push.bloque,
        callejones: callejones.bloque,
        pull: dosCapas.pull.bloque,
      });

      return respuestaHerramientaOk({
        bloqueSistema,
        fichasTotales: dosCapas.fichasTotales + callejones.fichasEstimadas,
        push: dosCapas.push,
        pull: dosCapas.pull,
        callejones,
      });
    } catch (e) {
      return respuestaHerramientaError(`esme_memoria_contexto: ${(e as Error)?.message ?? String(e)}`);
    }
  }

  private async toolVerificarCitas(args: Record<string, unknown>) {
    if (!valCitas.Check(args)) {
      return respuestaHerramientaError(`esme_verificar_citas: ${formatearErroresValidador(valCitas, args)}`);
    }
    if (!this.raizPermitidaReal) {
      return respuestaHerramientaError("esme_verificar_citas no tiene raizPermitida configurada en el servidor");
    }
    let carpetaObjetivo = this.raizPermitidaReal;
    const sub = args["subcarpeta"] as string | undefined;
    if (sub) {
      const normSub = normalizarRutaRelativa(sub);
      if (!normSub) {
        return respuestaHerramientaError("subcarpeta inválida o traversal rechazado");
      }
      const resuelta = esSubrutaRealSegura(this.raizPermitidaReal, normSub);
      if (!resuelta) {
        return respuestaHerramientaError("subcarpeta fuera de raizPermitida o enlace simbólico rechazado");
      }
      carpetaObjetivo = resuelta;
    }

    const objecionesCrudas = args["objeciones"] as readonly { id?: string; archivo: string; linea: number; texto: string }[];
    // Bloquear enlaces simbólicos o rutas fuera de `carpetaObjetivo` antes de pasar a `verificarCitasObjeciones`
    const filtradasParaDisco: { id?: string; archivo: string; linea: number; texto: string }[] = [];
    const rechazadasSeguridad: { objecion: { id?: string; archivo: string; linea: number; texto: string }; estado: "archivo-inexistente"; motivo: string }[] = [];

    for (const obj of objecionesCrudas) {
      const rel = normalizarRutaRelativa(obj.archivo);
      if (!rel || !esSubrutaRealSegura(carpetaObjetivo, rel)) {
        rechazadasSeguridad.push({
          objecion: obj,
          estado: "archivo-inexistente",
          motivo: "ruta rechazada por seguridad o inexistente en la raíz permitida",
        });
      } else {
        filtradasParaDisco.push({ ...obj, archivo: rel });
      }
    }

    const res = await verificarCitasObjeciones({
      objeciones: filtradasParaDisco,
      carpeta: carpetaObjetivo,
      diff: args["diff"] as string | undefined,
    });

    return respuestaHerramientaOk({
      validas: res.validas,
      descartadas: [...res.descartadas, ...rechazadasSeguridad],
      detalle: [...res.detalle, ...rechazadasSeguridad],
    });
  }

  private async toolEvaluarEnsayo(args: Record<string, unknown>) {
    if (!valEnsayo.Check(args)) {
      return respuestaHerramientaError(`esme_evaluar_ensayo: ${formatearErroresValidador(valEnsayo, args)}`);
    }
    try {
      const veredicto = evaluarEnsayo(
        args["candidato"] as DescripcionCandidato,
        args["pares"] as readonly ParEnsayo[],
        args["politica"] as PoliticaEnsayo | undefined,
      );
      return respuestaHerramientaOk(veredicto);
    } catch (e) {
      return respuestaHerramientaError(`esme_evaluar_ensayo: ${(e as Error).message}`);
    }
  }

  private async toolAuditarSuministro(args: Record<string, unknown>) {
    if (!valSuministro.Check(args)) {
      return respuestaHerramientaError(`esme_auditar_suministro: ${formatearErroresValidador(valSuministro, args)}`);
    }
    if (!this.guardiaSuministro) {
      return respuestaHerramientaError("esme_auditar_suministro no tiene GuardiaSuministro configurado en el servidor");
    }

    const tipo = args["tipo"] as "servidor-mcp" | "skill";
    const def = args["definicion"] as Record<string, unknown>;

    try {
      if (tipo === "servidor-mcp") {
        if (!("arranque" in def) || !("herramientas" in def) || !("id" in def)) {
          return respuestaHerramientaError("definicion de servidor-mcp incompleta");
        }
        const defClon = structuredClone(def);
        const arranque = defClon["arranque"] as Record<string, unknown>;
        if (arranque["tipo"] === "stdio" && typeof arranque["rutaBinarioDisco"] === "string") {
          const resuelta = this.raizPermitidaReal
            ? esSubrutaRealSegura(this.raizPermitidaReal, arranque["rutaBinarioDisco"])
            : null;
          if (!resuelta) {
            return respuestaHerramientaError("rutaBinarioDisco rechazada: fuera de raizPermitida o enlace simbólico");
          }
          arranque["rutaBinarioDisco"] = resuelta;
        }
        const res = await this.guardiaSuministro.verificarServidorMcp(defClon as unknown as DefinicionServidorMcpSuministro);
        return respuestaHerramientaOk(res);
      }

      if (!("nombre" in def)) {
        return respuestaHerramientaError("definicion de skill incompleta");
      }
      const defClon = structuredClone(def);
      for (const campoRuta of ["rutaSkillMd", "carpetaSkill"] as const) {
        const valorRuta = defClon[campoRuta];
        if (typeof valorRuta === "string") {
          const resuelta = this.raizPermitidaReal ? esSubrutaRealSegura(this.raizPermitidaReal, valorRuta) : null;
          if (!resuelta) {
            return respuestaHerramientaError(`${campoRuta} rechazada: fuera de raizPermitida o enlace simbólico`);
          }
          defClon[campoRuta] = resuelta;
        }
      }
      const res = await this.guardiaSuministro.verificarSkill(defClon as unknown as DefinicionSkillSuministro);
      return respuestaHerramientaOk(res);
    } catch (e) {
      return respuestaHerramientaError(`esme_auditar_suministro: ${(e as Error).message}`);
    }
  }

  private async toolReciboA2UI(args: Record<string, unknown>) {
    if (!valReciboA2UI.Check(args)) {
      return respuestaHerramientaError(`esme_recibo_a2ui: ${formatearErroresValidador(valReciboA2UI, args)}`);
    }
    const recibo = args["recibo"];
    const verif = verificarRecibo(recibo);
    if (!verif.valido) {
      return respuestaHerramientaError(`recibo inválido o alterado: ${verif.errores.join("; ")}`);
    }
    const r = recibo as ReciboDirigir;
    const superficie = reciboASuperficieA2UI(r);
    const val = validarSuperficieA2UI(superficie);
    if (!val.ok) {
      return respuestaHerramientaError(`superficie A2UI rechazada: ${val.errores.join("; ")}`);
    }
    return respuestaHerramientaOk({
      superficie: val.superficie,
      huellaRecibo: r.huella.valor,
    });
  }

  /**
   * Conecta el servidor a un par de streams inyectables (stdio real o PassThrough en pruebas),
   * procesando mensajes JSON-RPC 2.0 delimitados por línea con tope de tamaño y cierre limpio.
   */
  conectarTransporteStream(
    entrada: NodeJS.ReadableStream,
    salida: NodeJS.WritableStream,
  ): { readonly cerrar: () => void; readonly terminado: Promise<void> } {
    let buffer = "";
    let cerrado = false;
    let descartandoLineaGigante = false;
    let cola: Promise<void> = Promise.resolve();

    const escribir = (resp: RespuestaJsonRpc): void => {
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
            const rawId =
              parsed && typeof parsed === "object" && !Array.isArray(parsed)
                ? (parsed as Record<string, unknown>)["id"]
                : null;
            const safeId =
              typeof rawId === "string" || (typeof rawId === "number" && Number.isFinite(rawId)) || rawId === null
                ? rawId
                : null;
            escribir({
              jsonrpc: "2.0",
              id: safeId,
              error: {
                code: -32603,
                message: redactarSecretosMcp(`Internal error: ${(err as Error)?.message ?? String(err)}`),
              },
            });
          }
        })
        .catch(() => {
          // Garantizar que la cola del transporte jamás quede en estado rechazado
        });
    };

    const alDato = (chunk: Buffer | string): void => {
      if (cerrado) return;
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf-8");
      if (descartandoLineaGigante) {
        const nl = buffer.indexOf("\n");
        if (nl < 0) {
          buffer = "";
          return;
        }
        buffer = buffer.slice(nl + 1);
        descartandoLineaGigante = false;
      }
      if (Buffer.byteLength(buffer, "utf-8") > MAX_BYTES_MENSAJE_MCP && !buffer.includes("\n")) {
        buffer = "";
        descartandoLineaGigante = true;
        escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "mensaje demasiado largo" } });
        return;
      }
      let idx: number;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const linea = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (Buffer.byteLength(linea, "utf-8") > MAX_BYTES_MENSAJE_MCP) {
          escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "mensaje demasiado largo" } });
        } else {
          procesarLinea(linea);
        }
      }
    };

    const terminado = new Promise<void>((resolve) => {
      const finalizar = () => {
        if (buffer.trim()) {
          procesarLinea(buffer);
          buffer = "";
        }
        void cola.finally(() => resolve());
      };
      entrada.on("data", alDato);
      entrada.once("end", finalizar);
      entrada.once("close", finalizar);
      entrada.once("error", finalizar);
    });

    return {
      cerrar: () => {
        cerrado = true;
        entrada.off("data", alDato);
      },
      terminado,
    };
  }
}

export interface OpcionesServidorHttpMcpEsme {
  readonly servidor: ServidorMcpEsme;
  /** Token Bearer obligatorio (mínimo 16 caracteres). */
  readonly token: string;
  /** Host estrictamente loopback (`127.0.0.1` por defecto; se rechaza cualquier host no loopback). */
  readonly host?: string;
  readonly port?: number;
  readonly version?: string;
}

export interface InstanciaHttpMcpEsme {
  readonly server: Server;
  readonly url: string;
  readonly port: number;
  readonly agentCard: AgentCardA2A;
  readonly cerrar: () => Promise<void>;
}

function compararTokensSeguro(dado: string, esperado: string): boolean {
  const a = Buffer.from(dado, "utf-8");
  const b = Buffer.from(esperado, "utf-8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function leerCuerpoAcotado(req: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const trozos: Buffer[] = [];
    let total = 0;
    let abortado = false;
    req.on("data", (chunk: Buffer) => {
      if (abortado) return;
      total += chunk.length;
      if (total > maxBytes) {
        abortado = true;
        reject(new Error("PAYLOAD_TOO_LARGE"));
        req.resume();
        return;
      }
      trozos.push(chunk);
    });
    req.once("end", () => {
      if (!abortado) resolve(Buffer.concat(trozos).toString("utf-8"));
    });
    req.once("error", (e) => {
      if (!abortado) reject(e);
    });
  });
}

function enviarJson(res: ServerResponse, status: number, payload: unknown): void {
  const texto = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(texto);
}

function esPuertoValidoStr(puertoStr: string): boolean {
  if (!/^\d{1,5}$/.test(puertoStr)) return false;
  if (puertoStr.length > 1 && puertoStr.startsWith("0")) return false;
  const n = Number(puertoStr);
  return Number.isInteger(n) && n >= 1 && n <= 65535;
}

/** Validación estricta de cabecera `Host` loopback (bloquea `127.0.0.1:80@evil.com`, `[::1]evil.com`, puertos inválidos). */
export function esHeaderHostLoopbackValido(rawHost: string | undefined): boolean {
  if (typeof rawHost !== "string" || rawHost.length === 0 || rawHost.length > 128) return false;
  const mIpv6 = /^\[::1\](?::(\d{1,5}))?$/i.exec(rawHost);
  if (mIpv6) {
    return mIpv6[1] === undefined ? true : esPuertoValidoStr(mIpv6[1]);
  }
  const mV4 = /^(127\.0\.0\.1|localhost)(?::(\d{1,5}))?$/i.exec(rawHost);
  if (mV4) {
    return mV4[2] === undefined ? true : esPuertoValidoStr(mV4[2]);
  }
  return false;
}

/** Validación estricta de cabecera `Origin` loopback: exige `http:` o `https:` sin credenciales y host loopback. */
export function esOriginLoopbackValido(origin: string): boolean {
  if (!origin || origin === "null" || /[\x00-\x1f\x7f\s]/.test(origin)) return false;
  try {
    const u = new URL(origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (u.username || u.password || u.search || u.hash) return false;
    if (u.pathname !== "/") return false;
    if (!HOSTS_LOOPBACK_HTTP.has(u.hostname.toLowerCase())) return false;
    if (u.port && !esPuertoValidoStr(u.port)) return false;
    return u.origin === origin;
  } catch {
    return false;
  }
}

/**
 * Levanta el servidor HTTP loopback opcional con `/mcp` (Bearer obligatorio), `/health` (Bearer obligatorio)
 * y descubrimiento público A2A v1 en `/.well-known/agent.json` y `/.well-known/agent-card.json`.
 */
export async function crearServidorHttpMcpEsme(opciones: OpcionesServidorHttpMcpEsme): Promise<InstanciaHttpMcpEsme> {
  const host = (opciones.host ?? "127.0.0.1").trim();
  if (!HOSTS_LOOPBACK_HTTP.has(host.toLowerCase())) {
    throw new Error(`host no permitido para servidor MCP HTTP de Esme (solo loopback): ${host}`);
  }
  if (typeof opciones.token !== "string" || opciones.token.trim().length < 16) {
    throw new Error("token Bearer demasiado corto: se exigen al menos 16 caracteres");
  }
  const tokenEsperado = opciones.token.trim();

  let agentCardRef: AgentCardA2A | null = null;

  const server = createServer(async (req, res) => {
    try {
      const rawHost = Array.isArray(req.headers.host) ? "" : req.headers.host;
      if (!esHeaderHostLoopbackValido(rawHost)) {
        enviarJson(res, 403, { error: "host no permitido" });
        return;
      }
      const origin = req.headers.origin;
      if (origin !== undefined) {
        if (typeof origin !== "string" || !esOriginLoopbackValido(origin)) {
          enviarJson(res, 403, { error: "origen no permitido" });
          return;
        }
      }

      const ruta = (req.url ?? "/").split("?")[0] ?? "/";

      // Rutas públicas A2A: solo capacidades verificables, 0 secretos, 0 rutas internas
      if (req.method === "GET" && (ruta === RUTA_AGENT_CARD_A2A || ruta === "/.well-known/agent-card.json")) {
        enviarJson(res, 200, agentCardRef);
        return;
      }

      // Todo lo demás exige Authorization: Bearer <token> con comparación en tiempo constante
      const auth = String(req.headers.authorization ?? "");
      const tokenRecibido = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!tokenRecibido || !compararTokensSeguro(tokenRecibido, tokenEsperado)) {
        enviarJson(res, 401, { error: "token Bearer requerido" });
        return;
      }

      if (req.method === "GET" && ruta === "/health") {
        enviarJson(res, 200, { ok: true, server: "esme-plataforma-mcp" });
        return;
      }

      if (req.method === "POST" && ruta === "/mcp") {
        const ct = String(req.headers["content-type"] ?? "").toLowerCase();
        if (!ct.startsWith("application/json")) {
          enviarJson(res, 415, { error: "Content-Type debe ser application/json" });
          return;
        }
        let cuerpo: string;
        try {
          cuerpo = await leerCuerpoAcotado(req, MAX_BYTES_MENSAJE_MCP);
        } catch (e) {
          if ((e as Error).message === "PAYLOAD_TOO_LARGE") {
            enviarJson(res, 413, { error: "cuerpo demasiado grande" });
            return;
          }
          throw e;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(cuerpo);
        } catch {
          enviarJson(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
          return;
        }
        const resp = await opciones.servidor.manejarMensaje(parsed);
        if (resp === null) {
          res.writeHead(202);
          res.end();
          return;
        }
        enviarJson(res, 200, resp);
        return;
      }

      enviarJson(res, 404, { error: "ruta no encontrada" });
    } catch {
      if (!res.headersSent) {
        enviarJson(res, 500, { error: "error interno del servidor MCP" });
      }
    }
  });

  let url = "";
  let port = 0;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opciones.port ?? 0, host, () => {
      server.off("error", reject);
      const addr = server.address();
      port = typeof addr === "object" && addr ? addr.port : 0;
      const hostUrl = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
      url = `http://${hostUrl}:${port}`;
      agentCardRef = generarAgentCardA2A({
        urlBase: url,
        version: opciones.version,
        transporteMcp: "stdio+http",
      });
      resolve();
    });
  });

  if (!agentCardRef) {
    throw new Error("no se pudo inicializar la Agent Card A2A del servidor MCP");
  }

  return {
    server,
    url,
    port,
    agentCard: agentCardRef,
    cerrar: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeIdleConnections?.();
        server.closeAllConnections?.();
      }),
  };
}
