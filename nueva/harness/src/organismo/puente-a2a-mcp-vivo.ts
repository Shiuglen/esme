// Ronda 32 (v3.32.0) — Puente A2A v1.0 + Servidor MCP `2025-06-18` JSON-RPC 2.0 sobre el Organismo Vivo de Esme.
// Reutiliza `agent-card-a2a.ts` y expone:
//  - Agent Card A2A v1.0 (`/.well-known/agent-card.json` y `/.well-known/agent.json`) con `supportedInterfaces`
//    (`JSONRPC` y `HTTP+JSON` en `protocolVersion: "1.0"`), las 12 capacidades Rust nativas, memoria ACE,
//    búsqueda federada, verificador independiente y política estricta `sinGpuLocal: true`.
//  - Despachador MCP `2025-06-18` (`despacharJsonRpcMcpVivo`): `initialize`, `ping`, `tools/list`, `tools/call`,
//    `resources/list`, `resources/read` sobre 7 herramientas reales del organismo y 3 recursos vivos,
//    con validación estricta JSON-RPC 2.0, `sinGpuLocal: true` y redacción profunda de secretos/rutas `/home/`.

import { createHash } from "node:crypto";
import os from "node:os";
import {
  esUrlAgentCardSegura,
  generarAgentCardA2A,
  HABILIDADES_BASE_ESME,
  VERSION_A2A,
  type HabilidadA2A,
} from "../ecosistema/agent-card-a2a.js";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import type { AlmacenCognitivoAceV3 } from "./almacen-ace-persistente.js";
import { buscarFederadoRust } from "./buscador-federado-rust.js";
import {
  ejecutarCadenaRecibos,
  generarBriefingAlDiaCeroTokens,
  type AlertaDerivaNubeV3,
  type ElementoPendienteBriefingV3,
  type ReciboCadenaRust,
} from "./centinela-y-al-dia.js";
import {
  crearGestorEsfuerzoYCatalogo,
  esEndpointNubeSeguro,
  type GestorEsfuerzoYCatalogoV3,
  type NivelEsfuerzoTotal,
} from "./dial-esfuerzo-y-catalogo.js";
import { ejecutarAutomejoraRecursivaEsme } from "./motor-automejora-recursiva.js";
import { validarDestinoNubeSinGpuLocal } from "./motor-streaming-nube.js";
import type { GestorPlaybookAceV3 } from "./playbook-ace-vivo.js";
import {
  auditarContrasteUiRust,
  comprimirContextoCodigoRust,
  planificarDagParaleloRust,
  verificarNucleoRust,
  type OpcionesPuenteRustV3,
  type SolicitudComprimirContextoRustV3,
  type SolicitudPlanificarDagRustV3,
} from "./puente-nucleo-rust.js";
import { estructurarTurnoVoz, type IdiomaVozR35 } from "./voz-y-artefactos-emergentes.js";

export const VERSION_PUENTE_A2A_MCP_V3 = "3.35.0" as const;
export const VERSION_PROTOCOLO_MCP_VIVO = "2025-06-18" as const;
export const VERSION_PROTOCOLO_A2A_VIVO = "1.0" as const;
export const RUTA_AGENT_CARD_WELL_KNOWN_V1 = "/.well-known/agent-card.json" as const;
export const RUTA_AGENT_CARD_LEGACY = "/.well-known/agent.json" as const;

export const CAPACIDADES_RUST_A2A_R32: readonly string[] = [
  "sha256",
  "buscar_hibrido",
  "mcts_evolucionar",
  "grafo_fuerzas",
  "auditar_codigo",
  "analizar_grafo_codigo",
  "aplicar_y_verificar_parche",
  "torneo_verificado",
  "calcular_telemetria_ui",
  "planificar_dag_paralelo",
  "comprimir_contexto_codigo",
  "calcular_esfuerzo_pareto_nube",
  "verificar_cadena_recibos_y_presupuesto",
  "purificar_intencion_voz",
];

export const CAPACIDADES_RUST_A2A_R33: readonly string[] = CAPACIDADES_RUST_A2A_R32;
export const CAPACIDADES_RUST_A2A_R35: readonly string[] = CAPACIDADES_RUST_A2A_R32;

export interface InterfazSoportadaA2aV1 {
  readonly url: string;
  readonly protocolBinding: "JSONRPC" | "HTTP+JSON";
  readonly protocolVersion: typeof VERSION_PROTOCOLO_A2A_VIVO;
  readonly transport: "streamable-http" | "http-rest";
  readonly mcpProtocolVersion?: typeof VERSION_PROTOCOLO_MCP_VIVO;
}

export interface AgentCardA2aVivoV1 {
  readonly schemaVersion: typeof VERSION_A2A;
  readonly protocolVersion: typeof VERSION_PROTOCOLO_A2A_VIVO;
  readonly name: string;
  readonly description: string;
  readonly version: typeof VERSION_PUENTE_A2A_MCP_V3;
  readonly url: string;
  readonly sinGpuLocal: true;
  readonly politicaHardware: "cero-gpu-local";
  readonly provider: {
    readonly organization: string;
    readonly url: string;
  };
  readonly supportedInterfaces: readonly InterfazSoportadaA2aV1[];
  readonly protocol: {
    readonly mcp: {
      readonly endpoint: string;
      readonly transport: "streamable-http";
      readonly version: typeof VERSION_PROTOCOLO_MCP_VIVO;
    };
    readonly a2a: {
      readonly version: typeof VERSION_PROTOCOLO_A2A_VIVO;
      readonly wellKnownPath: typeof RUTA_AGENT_CARD_WELL_KNOWN_V1;
      readonly legacyPath: typeof RUTA_AGENT_CARD_LEGACY;
    };
  };
  readonly capabilities: {
    readonly streaming: true;
    readonly pushNotifications: false;
    readonly stateTransitionHistory: true;
    readonly verifiableReceipts: true;
    readonly signedTemplates: true;
    readonly sinGpuLocal: true;
    readonly nucleoRustCapacidades: number;
  };
  readonly defaultInputModes: readonly string[];
  readonly defaultOutputModes: readonly string[];
  readonly securitySchemes: {
    readonly bearerAuth: {
      readonly type: "http";
      readonly scheme: "bearer";
      readonly description: string;
    };
  };
  readonly security: readonly { readonly bearerAuth: readonly string[] }[];
  readonly capacidadesRust: readonly string[];
  readonly skills: readonly HabilidadA2A[];
  readonly sha256: string;
}

export interface OpcionesAgentCardA2aVivoV1 {
  readonly urlBase?: string;
}

export interface HerramientaMcpVivoDefinicionV3 {
  readonly name:
    | "esme_estado_organismo"
    | "esme_rust_esfuerzo_pareto"
    | "esme_rust_dag_paralelo"
    | "esme_rust_comprimir_ast"
    | "esme_rust_contraste_apca"
    | "esme_buscar_federado"
    | "esme_automejorar_grafo"
    | "esme_rust_verificar_cadena"
    | "esme_al_dia_cero_tokens"
    | "esme_rust_purificar_voz";
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

export interface RecursoMcpVivoDefinicionV3 {
  readonly uri: "esme://agent-card" | "esme://rust/capacidades" | "esme://modelos/catalogo";
  readonly name: string;
  readonly description: string;
  readonly mimeType: "application/json";
}

export interface DependenciasMcpVivoV3 {
  readonly urlBase?: string;
  readonly almacenAce?: AlmacenCognitivoAceV3;
  readonly playbookAce?: GestorPlaybookAceV3;
  readonly gestorEsfuerzo?: GestorEsfuerzoYCatalogoV3;
  readonly opcionesPuenteRust?: OpcionesPuenteRustV3;
  readonly tokensOcultos?: readonly string[];
  readonly raizRepo?: string;
  readonly recibosCadena?: readonly ReciboCadenaRust[];
  readonly hashPrevioBaseCadena?: string;
  readonly obtenerHashPrevioBaseCadena?: () => string;
  readonly bandejaPendientes?: readonly ElementoPendienteBriefingV3[];
  readonly alertasDeriva?: readonly AlertaDerivaNubeV3[];
}

export interface RespuestaJsonRpcExitoMcpV3 {
  readonly jsonrpc: "2.0";
  readonly id: string | number | null;
  readonly result: Record<string, unknown>;
}

export interface RespuestaJsonRpcErrorMcpV3 {
  readonly jsonrpc: "2.0";
  readonly id: string | number | null;
  readonly error: {
    readonly code: number;
    readonly message: string;
    readonly data?: unknown;
  };
}

export type RespuestaJsonRpcMcpVivoV3 = RespuestaJsonRpcExitoMcpV3 | RespuestaJsonRpcErrorMcpV3;

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROL_STR = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_NOMBRE_CLAVE_SECRETA =
  /^(?:authorization|auth|cookie|set-cookie|bearer|jwt|credential|credentials|claveapi|apikey|x-(?:api|auth)-(?:key|token)|[A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|secret[_-]?key|auth[_-]?key|signing[_-]?key))$/i;
const RE_SECRETOS_SALIDA: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}\b/gi,
];

function sanearRutasPrivadas(texto: string): string {
  let out = texto;
  const home = os.homedir();
  if (home && home.length >= 4) {
    const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), "~");
  }
  out = out.replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+(?=\/|\b)/gi, "~");
  out = out.replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+(?=\\|\b)/gi, "~");
  out = out.replace(/\/root(?=\/|\b)/gi, "~");
  return out;
}

function sanearCadenaSalidaMcp(texto: string, tokensOcultos: readonly string[] = []): string {
  let out = texto;
  for (const tok of tokensOcultos) {
    if (typeof tok === "string" && tok.length >= 6 && out.includes(tok)) {
      out = out.split(tok).join("[SECRETO_REDACTADO]");
    }
  }
  out = redactarSecretosPuenteCasas(out);
  for (const re of RE_SECRETOS_SALIDA) {
    re.lastIndex = 0;
    out = out.replace(re, "[SECRETO_REDACTADO]");
  }
  return sanearRutasPrivadas(out);
}

function sanearProfundoMcp(
  valor: unknown,
  tokensOcultos: readonly string[] = [],
  vistos: WeakSet<object> = new WeakSet(),
  prof = 0,
): unknown {
  if (prof > 24) return "[PROFUNDIDAD_MAXIMA]";
  if (typeof valor === "string") return sanearCadenaSalidaMcp(valor, tokensOcultos);
  if (valor === null || typeof valor !== "object") return valor;
  if (vistos.has(valor)) return "[CICLO]";
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.map((x) => sanearProfundoMcp(x, tokensOcultos, vistos, prof + 1));
    }
    const obj = valor as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(obj)) {
      if (CLAVES_PROTOTIPO.has(k)) continue;
      if (RE_NOMBRE_CLAVE_SECRETA.test(k) && typeof obj[k] === "string" && obj[k].trim().length >= 4) {
        out[k] = "[SECRETO_REDACTADO]";
      } else {
        out[k] = sanearProfundoMcp(obj[k], tokensOcultos, vistos, prof + 1);
      }
    }
    return out;
  } finally {
    vistos.delete(valor);
  }
}

function contieneClavePrototipo(valor: unknown, vistos: WeakSet<object> = new WeakSet(), prof = 0): boolean {
  if (prof > 24 || valor === null || typeof valor !== "object") return false;
  if (vistos.has(valor)) return false;
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.some((x) => contieneClavePrototipo(x, vistos, prof + 1));
    }
    const obj = valor as Record<string, unknown>;
    for (const k of Object.getOwnPropertyNames(obj)) {
      if (CLAVES_PROTOTIPO.has(k)) return true;
      if (contieneClavePrototipo(obj[k], vistos, prof + 1)) return true;
    }
    return false;
  } finally {
    vistos.delete(valor);
  }
}

function serializarJsonCanonico(valor: unknown): string {
  if (valor === null || typeof valor !== "object") return JSON.stringify(valor);
  if (Array.isArray(valor)) return `[${valor.map((x) => serializarJsonCanonico(x)).join(",")}]`;
  const obj = valor as Record<string, unknown>;
  const claves = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${claves.map((k) => `${JSON.stringify(k)}:${serializarJsonCanonico(obj[k])}`).join(",")}}`;
}

const HABILIDADES_ORGANISMO_VIVO_R32: readonly HabilidadA2A[] = [
  {
    id: "esme_rust_12_capacidades",
    name: "Núcleo Rust Nativo (14 capacidades deterministas, 0 unsafe)",
    description:
      "Ejecuta en microsegundos sobre daemon persistente Rust std (0 crates externos): SHA-256 NIST, " +
      "búsqueda híbrida BM25F+RRF, MCTS UCB1+Pareto, física Fruchterman-Reingold, auditoría Red-Team, " +
      "grafo de código AST/Tarjan, parches LCS verificados, torneo Elo/Bradley-Terry, contraste WCAG/APCA, " +
      "planificador DAG paralelo CPM, compresor AST de contexto, dial de Esfuerzo Total Pareto en nube y cadena SHA-256 de recibos/presupuesto.",
    tags: ["rust", "pareto", "dag", "ast", "apca", "sin-gpu-local"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      required: ["capacidad"],
      properties: {
        capacidad: { type: "string", enum: [...CAPACIDADES_RUST_A2A_R32] },
        payload: { type: "object" },
      },
    },
    outputSchema: {
      type: "object",
      required: ["ok", "sha256"],
      properties: { ok: { type: "boolean" }, sha256: { type: "string" } },
    },
  },
  {
    id: "esme_memoria_ace_4_niveles",
    name: "Memoria Cognitiva ACE de 4 Niveles en SQLite WAL",
    description:
      "Unifica memoria de trabajo, playbook procedimental ACE con poda Wilson 95 %, episodios FIFO (tope 500) " +
      "y memoria semántica estilo Mem0 con resolución atómica de contradicciones y snapshots portables SHA-256.",
    tags: ["memoria", "ace", "sqlite-wal", "mem0", "wilson"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      properties: { consulta: { type: "string", maxLength: 512 } },
    },
    outputSchema: {
      type: "object",
      required: ["ok", "totales"],
      properties: { ok: { type: "boolean" }, totales: { type: "object" } },
    },
  },
  {
    id: "esme_busqueda_federada_rrf",
    name: "Búsqueda Federada Sub-Milisegundo BM25F + Coseno + RRF",
    description:
      "Indexa y ranquea en microsegundos reglas ACE, episodios, hechos Mem0, archivos relativos del proyecto " +
      "y acciones rápidas de Esme sin exponer rutas absolutas ni secretos.",
    tags: ["busqueda", "bm25f", "rrf", "paleta-comandos"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      required: ["consulta"],
      properties: { consulta: { type: "string", maxLength: 512 }, limite: { type: "integer", minimum: 1, maximum: 25 } },
    },
    outputSchema: {
      type: "object",
      required: ["ok", "resultados", "sha256"],
      properties: { ok: { type: "boolean" }, resultados: { type: "array" }, sha256: { type: "string" } },
    },
  },
  {
    id: "esme_esfuerzo_total_nube",
    name: "Dial de Esfuerzo Total Pareto + Catálogo models.dev (0 GPU local)",
    description:
      "Calcula el punto óptimo calidad/costo/latencia en frontera Pareto 3D sobre modelos nube frontera y perfiles " +
      "BYOK de sesión con política estricta cero GPU local y redacción total de claves API.",
    tags: ["esfuerzo-total", "pareto", "models-dev", "byok", "nube"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      required: ["nivelEsfuerzo", "tokensEntrada"],
      properties: {
        nivelEsfuerzo: { type: "string", enum: ["rapido", "equilibrado", "profundo", "sin_limite"] },
        tokensEntrada: { type: "integer", minimum: 1, maximum: 2000000 },
        presupuestoMaxUsd: { type: "number", minimum: 0.0001, maximum: 500 },
      },
    },
    outputSchema: {
      type: "object",
      required: ["ok", "ganador", "fronteraPareto", "sha256"],
      properties: {
        ok: { type: "boolean" },
        ganador: { type: ["object", "null"] },
        fronteraPareto: { type: "array" },
        sha256: { type: "string" },
      },
    },
  },
  {
    id: "esme_verificador_independiente",
    name: "Verificador Independiente, Sandbox Políglota y Artefactos Per-Nonce",
    description:
      "Comprueba código en Python 3, QuickJS-WASM y SQLite :memory:, audita rutas y seguridad en Rust fail-closed, " +
      "y sirve artefactos interactivos bajo CSP strict script-src nonce rotatorio por petición.",
    tags: ["verificador", "sandbox", "red-team", "csp-nonce"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      properties: { tarea: { type: "string", maxLength: 4000 } },
    },
    outputSchema: {
      type: "object",
      required: ["ok"],
      properties: { ok: { type: "boolean" } },
    },
  },
];

/**
 * Genera el documento Agent Card A2A v1.0 completo para Esme v3.32.0, validado vía `agent-card-a2a.ts`
 * y garantizado libre de secretos y rutas privadas (`/home/`).
 */
export function generarAgentCardA2aVivo(
  opciones: OpcionesAgentCardA2aVivoV1 = {},
): AgentCardA2aVivoV1 {
  const urlBaseCand = opciones.urlBase?.trim() || "http://127.0.0.1:3840";
  const urlBaseSegura = esUrlAgentCardSegura(urlBaseCand) ? urlBaseCand.replace(/\/+$/, "") : "http://127.0.0.1:3840";

  // Valida la base canónica mediante `generarAgentCardA2A` (reutilización real de `agent-card-a2a.ts`)
  const baseValidada = generarAgentCardA2A({
    urlBase: urlBaseSegura,
    version: VERSION_PUENTE_A2A_MCP_V3,
    transporteMcp: "streamable-http",
    versionMcp: VERSION_PROTOCOLO_MCP_VIVO,
    habilidadesExtra: HABILIDADES_ORGANISMO_VIVO_R32,
  });

  const payloadSinSha = {
    schemaVersion: baseValidada.schemaVersion,
    protocolVersion: VERSION_PROTOCOLO_A2A_VIVO,
    name: baseValidada.name,
    description:
      "Organismo verificable de ingeniería multi-IA: núcleo nativo Rust de 14 capacidades sin GPU local (incluyendo purificación de intención de voz), " +
      "memoria cognitiva ACE en SQLite WAL con migración Día-1 y desaprendizaje SHA-256, búsqueda federada BM25F+RRF, " +
      "orquestador DAG paralelo, Dial de Esfuerzo Total Pareto (models.dev/BYOK), briefing Al Día 0 tokens y centinela nube.",
    version: VERSION_PUENTE_A2A_MCP_V3,
    url: baseValidada.url,
    sinGpuLocal: true as const,
    politicaHardware: "cero-gpu-local" as const,
    provider: baseValidada.provider,
    supportedInterfaces: [
      {
        url: `${urlBaseSegura}/api/v3/mcp`,
        protocolBinding: "JSONRPC" as const,
        protocolVersion: VERSION_PROTOCOLO_A2A_VIVO,
        transport: "streamable-http" as const,
        mcpProtocolVersion: VERSION_PROTOCOLO_MCP_VIVO,
      },
      {
        url: `${urlBaseSegura}/api/v3`,
        protocolBinding: "HTTP+JSON" as const,
        protocolVersion: VERSION_PROTOCOLO_A2A_VIVO,
        transport: "http-rest" as const,
      },
    ],
    protocol: {
      mcp: {
        endpoint: `${urlBaseSegura}/api/v3/mcp`,
        transport: "streamable-http" as const,
        version: VERSION_PROTOCOLO_MCP_VIVO,
      },
      a2a: {
        version: VERSION_PROTOCOLO_A2A_VIVO,
        wellKnownPath: RUTA_AGENT_CARD_WELL_KNOWN_V1,
        legacyPath: RUTA_AGENT_CARD_LEGACY,
      },
    },
    capabilities: {
      streaming: true as const,
      pushNotifications: false as const,
      stateTransitionHistory: true as const,
      verifiableReceipts: true as const,
      signedTemplates: true as const,
      sinGpuLocal: true as const,
      nucleoRustCapacidades: CAPACIDADES_RUST_A2A_R32.length,
    },
    defaultInputModes: ["application/json", "text/plain"],
    defaultOutputModes: ["application/json", "text/plain", "text/event-stream"],
    securitySchemes: baseValidada.securitySchemes,
    security: baseValidada.security,
    capacidadesRust: [...CAPACIDADES_RUST_A2A_R32],
    skills: [...HABILIDADES_BASE_ESME, ...HABILIDADES_ORGANISMO_VIVO_R32],
  };

  const saneado = sanearProfundoMcp(payloadSinSha) as typeof payloadSinSha;
  const sha256 = createHash("sha256").update(serializarJsonCanonico(saneado)).digest("hex");

  return {
    ...saneado,
    sha256,
  };
}

// ============================================================================
// Catálogo MCP `2025-06-18`: 7 Herramientas Reales + 3 Recursos Vivos
// ============================================================================

export const HERRAMIENTAS_MCP_VIVO_ESME: readonly HerramientaMcpVivoDefinicionV3[] = [
  {
    name: "esme_estado_organismo",
    description:
      "Devuelve el estado vivo del organismo Esme v3.35.0: disponibilidad y 14 capacidades del núcleo Rust, " +
      "política cero GPU local, resumen de memoria cognitiva ACE y conteo de modelos nube disponibles.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "esme_rust_esfuerzo_pareto",
    description:
      "Calcula el plan óptimo de «Esfuerzo Total» en frontera Pareto 3D (calidad/costo/latencia) sobre el catálogo " +
      "nube (0 GPU local) mediante la capacidad Rust #12 `calcular_esfuerzo_pareto_nube`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["nivelEsfuerzo", "tokensEntrada"],
      properties: {
        nivelEsfuerzo: { type: "string", enum: ["rapido", "equilibrado", "profundo", "sin_limite"] },
        tokensEntrada: { type: "integer", minimum: 1, maximum: 2000000 },
        complejidad: { type: "number", minimum: 0, maximum: 1 },
        presupuestoMaxUsd: { type: "number", exclusiveMinimum: 0, maximum: 500 },
        requiereHerramientas: { type: "boolean" },
        requiereRazonamiento: { type: "boolean" },
        requiereCodigo: { type: "boolean" },
        soloNube: { type: "boolean" },
      },
    },
  },
  {
    name: "esme_rust_dag_paralelo",
    description:
      "Planifica un grafo DAG de tareas en oleadas paralelas máximas con Ruta Crítica (CPM) y detección fail-closed " +
      "de ciclos y colisiones de escritura de archivos vía Rust.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["tareas"],
      properties: {
        tareas: { type: "array", minItems: 1, maxItems: 64 },
        permitirAutoSerializarConflictos: { type: "boolean" },
      },
    },
  },
  {
    name: "esme_rust_comprimir_ast",
    description:
      "Esqueletiza archivos TS/JS/Python/Rust con ranking BM25F en Rust nativo garantizando tokensDespues <= presupuestoTokens.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["consulta", "presupuestoTokens", "archivos"],
      properties: {
        consulta: { type: "string", minLength: 1, maxLength: 512 },
        presupuestoTokens: { type: "integer", minimum: 128, maximum: 64000 },
        archivos: { type: "array", minItems: 1, maxItems: 64 },
      },
    },
  },
  {
    name: "esme_rust_contraste_apca",
    description:
      "Audita pares de color UI calculando luminancia sRGB IEC 61966-2-1, ratio WCAG 2.1 AA/AAA y contraste " +
      "perceptual APCA-W3 Lc en Rust puro.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["pares"],
      properties: {
        pares: { type: "array", minItems: 1, maxItems: 64 },
      },
    },
  },
  {
    name: "esme_buscar_federado",
    description:
      "Ejecuta búsqueda federada sub-milisegundo BM25F+RRF sobre reglas ACE, episodios, hechos Mem0, archivos " +
      "relativos del proyecto y acciones rápidas de Esme.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["consulta"],
      properties: {
        consulta: { type: "string", maxLength: 512 },
        limite: { type: "integer", minimum: 1, maximum: 25 },
      },
    },
  },
  {
    name: "esme_automejorar_grafo",
    description:
      "Audita en estricto solo-lectura el código real de Esme (hotspots, ciclos AST, seguridad) y realiza higiene " +
      "Wilson 95 % sobre el almacén cognitivo ACE si está conectado (0 GPU local).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        maxArchivos: { type: "integer", minimum: 1, maximum: 200 },
      },
    },
  },
  {
    name: "esme_rust_verificar_cadena",
    description:
      "Verifica o sella una cadena SHA-256 de recibos, certificados de desaprendizaje y control de presupuesto USD " +
      "mediante la capacidad Rust #13 `verificar_cadena_recibos_y_presupuesto` (fail-closed, 0 GPU local).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["recibos"],
      properties: {
        modo: { type: "string", enum: ["verificar", "sellar"] },
        presupuestoMaxUsd: { type: "number", exclusiveMinimum: 0, maximum: 10000 },
        hashPrevioBase: { type: "string", minLength: 64, maxLength: 64 },
        recibos: { type: "array", minItems: 0, maxItems: 256 },
      },
    },
  },
  {
    name: "esme_al_dia_cero_tokens",
    description:
      "Genera el briefing «Al Día» consumiendo estrictamente 0 tokens de IA desde la cadena de recibos SHA-256, " +
      "la bandeja de aprobaciones, alertas de deriva nube y episodios ACE, aplicando la regla de callarse.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        presupuestoMaxUsd: { type: "number", exclusiveMinimum: 0, maximum: 10000 },
        hashPrevioBase: { type: "string", minLength: 64, maxLength: 64 },
        recibos: { type: "array", minItems: 0, maxItems: 256 },
      },
    },
  },
  {
    name: "esme_rust_purificar_voz",
    description:
      "Purifica una transcripción hablada (muletillas ES/EN, tartamudeos, autocorrecciones habladas), clasifica intención, " +
      "evalúa VAD y bloquea acciones irreversibles para confirmación humana vía Rust #14 `purificar_intencion_voz`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["transcripcionCruda"],
      properties: {
        transcripcionCruda: { type: "string", minLength: 1, maxLength: 16384 },
        idioma: { type: "string", enum: ["es", "en", "auto"] },
        energiaRms: { type: "number", minimum: 0, maximum: 1 },
        silencioMs: { type: "number", minimum: 0, maximum: 120000 },
      },
    },
  },
];

export const RECURSOS_MCP_VIVO_ESME: readonly RecursoMcpVivoDefinicionV3[] = [
  {
    uri: "esme://agent-card",
    name: "Agent Card A2A v1.0 de Esme",
    description: "Documento público A2A v1.0 con interfaces JSONRPC/HTTP+JSON, 14 capacidades Rust y skills.",
    mimeType: "application/json",
  },
  {
    uri: "esme://rust/capacidades",
    name: "Estado y 14 Capacidades del Núcleo Rust",
    description: "Estado en vivo del binario esme-nucleo-rs, modo de conexión, latencia en microsegundos y vector NIST.",
    mimeType: "application/json",
  },
  {
    uri: "esme://modelos/catalogo",
    name: "Catálogo Universal de Modelos Nube (models.dev + BYOK)",
    description: "Perfiles de modelos nube frontera y BYOK de sesión con política cero GPU local y claves redactadas.",
    mimeType: "application/json",
  },
];

function sanearRpcId(
  id: string | number | null,
  tokensOcultos: readonly string[] = [],
): string | number | null {
  if (typeof id !== "string") return id;
  return sanearCadenaSalidaMcp(id, tokensOcultos);
}

function errorRpc(
  id: string | number | null,
  code: number,
  message: string,
  tokensOcultos: readonly string[] = [],
  data?: unknown,
): RespuestaJsonRpcErrorMcpV3 {
  return {
    jsonrpc: "2.0",
    id: sanearRpcId(id, tokensOcultos),
    error: {
      code,
      message: sanearCadenaSalidaMcp(message, tokensOcultos),
      ...(data !== undefined ? { data: sanearProfundoMcp(data, tokensOcultos) } : {}),
    },
  };
}

function exitoRpc(
  id: string | number | null,
  result: Record<string, unknown>,
  tokensOcultos: readonly string[] = [],
): RespuestaJsonRpcExitoMcpV3 {
  return {
    jsonrpc: "2.0",
    id: sanearRpcId(id, tokensOcultos),
    result: sanearProfundoMcp(result, tokensOcultos) as Record<string, unknown>,
  };
}

function empaquetarResultadoHerramienta(
  salida: unknown,
  isError: boolean,
  tokensOcultos: readonly string[],
): Record<string, unknown> {
  const saneada = sanearProfundoMcp(salida, tokensOcultos);
  return {
    content: [{ type: "text", text: JSON.stringify(saneada) }],
    structuredContent: saneada,
    isError,
  };
}

/**
 * Despacha una solicitud JSON-RPC 2.0 compatible con MCP `2025-06-18` sobre el organismo vivo de Esme.
 * Valida estrictamente JSON-RPC 2.0, bloquea prototype pollution, impone `sinGpuLocal: true`
 * y redacta cualquier secreto o ruta `/home/` antes de responder.
 */
export async function despacharJsonRpcMcpVivo(
  cuerpo: unknown,
  deps: DependenciasMcpVivoV3 = {},
): Promise<RespuestaJsonRpcMcpVivoV3> {
  const tokensOcultos = deps.tokensOcultos ?? [];

  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo) || contieneClavePrototipo(cuerpo)) {
    return errorRpc(null, -32600, "Solicitud JSON-RPC 2.0 inválida o con claves prohibidas.", tokensOcultos);
  }

  const req = cuerpo as Record<string, unknown>;
  let rpcId: string | number | null = null;
  if (req.id !== undefined) {
    if (req.id === null) {
      rpcId = null;
    } else if (typeof req.id === "number" && Number.isFinite(req.id)) {
      rpcId = req.id;
    } else if (typeof req.id === "string" && req.id.length <= 128 && !RE_CONTROL_STR.test(req.id)) {
      rpcId = req.id;
    } else {
      return errorRpc(null, -32600, "Campo 'id' JSON-RPC inválido.", tokensOcultos);
    }
  }

  if (req.jsonrpc !== "2.0" || typeof req.method !== "string" || req.method.length === 0 || req.method.length > 96 || RE_CONTROL_STR.test(req.method)) {
    return errorRpc(rpcId, -32600, "Encabezado JSON-RPC 2.0 o método inválido.", tokensOcultos);
  }

  const method = req.method;
  const params = req.params !== undefined && typeof req.params === "object" && req.params !== null && !Array.isArray(req.params)
    ? (req.params as Record<string, unknown>)
    : {};

  const gestorEsfuerzo = deps.gestorEsfuerzo ?? crearGestorEsfuerzoYCatalogo({ opcionesPuenteRust: deps.opcionesPuenteRust });

  switch (method) {
    case "initialize": {
      return exitoRpc(
        rpcId,
        {
          protocolVersion: VERSION_PROTOCOLO_MCP_VIVO,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: "esme-organismo-vivo",
            version: VERSION_PUENTE_A2A_MCP_V3,
          },
          sinGpuLocal: true,
          politicaHardware: "cero-gpu-local",
        },
        tokensOcultos,
      );
    }

    case "notifications/initialized":
    case "ping": {
      return exitoRpc(
        rpcId,
        {
          ok: true,
          pong: true,
          version: VERSION_PUENTE_A2A_MCP_V3,
          protocolVersion: VERSION_PROTOCOLO_MCP_VIVO,
          sinGpuLocal: true,
        },
        tokensOcultos,
      );
    }

    case "tools/list": {
      return exitoRpc(
        rpcId,
        {
          tools: HERRAMIENTAS_MCP_VIVO_ESME,
        },
        tokensOcultos,
      );
    }

    case "resources/list": {
      return exitoRpc(
        rpcId,
        {
          resources: RECURSOS_MCP_VIVO_ESME,
        },
        tokensOcultos,
      );
    }

    case "resources/read": {
      const uriRaw = typeof params.uri === "string" ? params.uri : "";
      if (!uriRaw || RE_CONTROL_STR.test(uriRaw)) {
        return errorRpc(rpcId, -32602, "Parámetro 'uri' requerido y sin caracteres de control para resources/read.", tokensOcultos);
      }
      const uri = uriRaw.trim();
      if (!uri) {
        return errorRpc(rpcId, -32602, "Parámetro 'uri' requerido para resources/read.", tokensOcultos);
      }
      if (uri === "esme://agent-card") {
        const card = generarAgentCardA2aVivo({ urlBase: deps.urlBase });
        return exitoRpc(
          rpcId,
          {
            contents: [{ uri, mimeType: "application/json", text: JSON.stringify(card) }],
          },
          tokensOcultos,
        );
      }
      if (uri === "esme://rust/capacidades") {
        const estadoRust = await verificarNucleoRust(deps.opcionesPuenteRust);
        const payload = {
          ok: true,
          version: VERSION_PUENTE_A2A_MCP_V3,
          sinGpuLocal: true,
          estadoRust,
          capacidadesDeclaradasR32: CAPACIDADES_RUST_A2A_R32,
          capacidadesDeclaradasR33: CAPACIDADES_RUST_A2A_R33,
        };
        return exitoRpc(
          rpcId,
          {
            contents: [{ uri, mimeType: "application/json", text: JSON.stringify(sanearProfundoMcp(payload, tokensOcultos)) }],
          },
          tokensOcultos,
        );
      }
      if (uri === "esme://modelos/catalogo") {
        const catalogo = gestorEsfuerzo.obtenerCatalogo();
        return exitoRpc(
          rpcId,
          {
            contents: [{ uri, mimeType: "application/json", text: JSON.stringify(sanearProfundoMcp(catalogo, tokensOcultos)) }],
          },
          tokensOcultos,
        );
      }
      return errorRpc(rpcId, -32002, `Recurso MCP no encontrado: ${uri.slice(0, 80)}`, tokensOcultos);
    }

    case "tools/call": {
      const toolName = typeof params.name === "string" ? params.name : "";
      const args =
        params.arguments !== undefined &&
        typeof params.arguments === "object" &&
        params.arguments !== null &&
        !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {};

      if (!toolName || !HERRAMIENTAS_MCP_VIVO_ESME.some((h) => h.name === toolName)) {
        return errorRpc(rpcId, -32602, `Herramienta MCP desconocida: ${toolName.slice(0, 64)}`, tokensOcultos);
      }

      try {
        if (toolName === "esme_estado_organismo") {
          const estadoRust = await verificarNucleoRust(deps.opcionesPuenteRust);
          const catalogo = gestorEsfuerzo.obtenerCatalogo();
          const memoriaResumen = deps.almacenAce ? deps.almacenAce.obtenerResumenCognitivo() : null;
          const salida = {
            ok: true,
            version: VERSION_PUENTE_A2A_MCP_V3,
            sinGpuLocal: true,
            politicaHardware: "cero-gpu-local",
            nucleoRust: {
              disponible: estadoRust.disponibleRust,
              motorActivo: estadoRust.motorActivo,
              modoConexion: estadoRust.modoConexion,
              capacidadesCount: estadoRust.capacidades.length,
              capacidades: estadoRust.capacidades,
              latenciaRustUs: estadoRust.latenciaRustUs,
            },
            catalogoNube: {
              totalModelos: catalogo.totalModelos,
              totalByok: catalogo.totalByok,
              proveedoresActivos: catalogo.proveedoresActivos,
            },
            memoriaCognitiva: memoriaResumen ? memoriaResumen.totales : null,
          };
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(salida, false, tokensOcultos), tokensOcultos);
        }

        if (toolName === "esme_rust_esfuerzo_pareto") {
          if (args.soloNube === false) {
            return exitoRpc(
              rpcId,
              empaquetarResultadoHerramienta(
                { ok: false, sinGpuLocal: true, error: "Política cero GPU local: soloNube=false prohibido fail-closed." },
                true,
                tokensOcultos,
              ),
              tokensOcultos,
            );
          }
          const nivel = args.nivelEsfuerzo as NivelEsfuerzoTotal;
          const tokensEntrada = typeof args.tokensEntrada === "number" ? args.tokensEntrada : 0;
          const res = await gestorEsfuerzo.evaluarEsfuerzo({
            nivelEsfuerzo: nivel,
            tokensEntrada,
            ...(typeof args.complejidad === "number" ? { complejidad: args.complejidad } : {}),
            ...(typeof args.presupuestoMaxUsd === "number" ? { presupuestoMaxUsd: args.presupuestoMaxUsd } : {}),
            ...(typeof args.requiereHerramientas === "boolean" ? { requiereHerramientas: args.requiereHerramientas } : {}),
            ...(typeof args.requiereRazonamiento === "boolean" ? { requiereRazonamiento: args.requiereRazonamiento } : {}),
            ...(typeof args.requiereCodigo === "boolean" ? { requiereCodigo: args.requiereCodigo } : {}),
            soloNube: true,
          });
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(res, !res.ok, tokensOcultos), tokensOcultos);
        }

        if (toolName === "esme_rust_dag_paralelo") {
          if (!Array.isArray(args.tareas) || args.tareas.length === 0 || args.tareas.length > 64) {
            return errorRpc(rpcId, -32602, "esme_rust_dag_paralelo requiere 'tareas' (1..64).", tokensOcultos);
          }
          // Política estricta 0 GPU local en cada tarea del DAG antes de invocar Rust
          for (const t of args.tareas) {
            if (!t || typeof t !== "object" || Array.isArray(t)) {
              return errorRpc(rpcId, -32602, "Cada elemento de 'tareas' debe ser un objeto válido.", tokensOcultos);
            }
            const recT = t as Record<string, unknown>;
            if (recT.esLocal === true) {
              return exitoRpc(
                rpcId,
                empaquetarResultadoHerramienta(
                  {
                    ok: false,
                    sinGpuLocal: true,
                    error: "Política cero GPU local bloqueó tarea DAG con esLocal=true.",
                  },
                  true,
                  tokensOcultos,
                ),
                tokensOcultos,
              );
            }
            for (const campoDestino of ["casa", "proveedor", "casaPreferida", "endpoint", "baseUrl"] as const) {
              const val = recT[campoDestino];
              if (val === undefined) continue;
              if (typeof val !== "string" || RE_CONTROL_STR.test(val)) {
                return errorRpc(
                  rpcId,
                  -32602,
                  `Campo '${campoDestino}' inválido en tarea DAG (debe ser texto sin caracteres de control/bidi).`,
                  tokensOcultos,
                );
              }
              if (val.trim().length > 0) {
                const chk = validarDestinoNubeSinGpuLocal(val);
                if (!chk.permitido) {
                  return exitoRpc(
                    rpcId,
                    empaquetarResultadoHerramienta(
                      {
                        ok: false,
                        sinGpuLocal: true,
                        error: `Política cero GPU local bloqueó '${campoDestino}' en tarea DAG: ${chk.motivo}`,
                      },
                      true,
                      tokensOcultos,
                    ),
                    tokensOcultos,
                  );
                }
                if (val.includes("://")) {
                  const chkEp = esEndpointNubeSeguro(val);
                  if (!chkEp.seguro) {
                    return exitoRpc(
                      rpcId,
                      empaquetarResultadoHerramienta(
                        {
                          ok: false,
                          sinGpuLocal: true,
                          error: `Política cero GPU local bloqueó '${campoDestino}' en tarea DAG: ${chkEp.motivo}`,
                        },
                        true,
                        tokensOcultos,
                      ),
                      tokensOcultos,
                    );
                  }
                }
              }
            }
          }
          const res = await planificarDagParaleloRust(
            {
              tareas: args.tareas as SolicitudPlanificarDagRustV3["tareas"],
              permitirAutoSerializarConflictos: Boolean(args.permitirAutoSerializarConflictos),
            },
            deps.opcionesPuenteRust,
          );
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(res, !res.ok, tokensOcultos), tokensOcultos);
        }

        if (toolName === "esme_rust_comprimir_ast") {
          if (
            typeof args.consulta !== "string" ||
            typeof args.presupuestoTokens !== "number" ||
            !Array.isArray(args.archivos) ||
            args.archivos.length === 0 ||
            args.archivos.length > 64
          ) {
            return errorRpc(
              rpcId,
              -32602,
              "esme_rust_comprimir_ast requiere 'consulta', 'presupuestoTokens' y 'archivos' (1..64).",
              tokensOcultos,
            );
          }
          const res = await comprimirContextoCodigoRust(
            {
              consulta: args.consulta,
              presupuestoTokens: args.presupuestoTokens,
              archivos: args.archivos as SolicitudComprimirContextoRustV3["archivos"],
            },
            deps.opcionesPuenteRust,
          );
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(res, !res.ok, tokensOcultos), tokensOcultos);
        }

        if (toolName === "esme_rust_contraste_apca") {
          if (!Array.isArray(args.pares) || args.pares.length === 0 || args.pares.length > 64) {
            return errorRpc(rpcId, -32602, "esme_rust_contraste_apca requiere 'pares' (1..64).", tokensOcultos);
          }
          const res = await auditarContrasteUiRust(
            { pares: args.pares as Parameters<typeof auditarContrasteUiRust>[0]["pares"] },
            deps.opcionesPuenteRust,
          );
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(res, !res.ok, tokensOcultos), tokensOcultos);
        }

        if (toolName === "esme_buscar_federado") {
          if (typeof args.consulta !== "string" || args.consulta.length > 512 || RE_CONTROL_STR.test(args.consulta)) {
            return errorRpc(
              rpcId,
              -32602,
              "esme_buscar_federado requiere 'consulta' (<= 512 chars y sin caracteres de control/bidi).",
              tokensOcultos,
            );
          }
          const res = await buscarFederadoRust(
            {
              consulta: args.consulta,
              almacenAce: deps.almacenAce,
              limite: typeof args.limite === "number" ? args.limite : 12,
              raizRepo: deps.raizRepo,
              tokensOcultos,
            },
            { opcionesPuenteRust: deps.opcionesPuenteRust },
          );
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(res, false, tokensOcultos), tokensOcultos);
        }

        if (toolName === "esme_automejorar_grafo") {
          if (!deps.almacenAce) {
            return exitoRpc(
              rpcId,
              empaquetarResultadoHerramienta(
                { ok: false, error: "almacenAce no conectado para ejecutar automejora persistente." },
                true,
                tokensOcultos,
              ),
              tokensOcultos,
            );
          }
          const reporte = await ejecutarAutomejoraRecursivaEsme({
            almacenAce: deps.almacenAce,
            playbookAce: deps.playbookAce,
            raizRepo: deps.raizRepo,
            maxArchivos: typeof args.maxArchivos === "number" ? Math.min(200, Math.max(1, Math.floor(args.maxArchivos))) : 120,
            registrarEnAlmacen: false,
            opcionesPuenteRust: deps.opcionesPuenteRust,
          });
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(reporte, false, tokensOcultos), tokensOcultos);
        }

        if (toolName === "esme_rust_verificar_cadena") {
          const usaCadenaViva = args.recibos === undefined && Array.isArray(deps.recibosCadena);
          const recibosObjetivo = usaCadenaViva ? deps.recibosCadena : args.recibos;
          if (!Array.isArray(recibosObjetivo) || recibosObjetivo.length > 256) {
            return errorRpc(rpcId, -32602, "esme_rust_verificar_cadena requiere 'recibos' (0..256).", tokensOcultos);
          }
          const modoRaw = args.modo === undefined ? "verificar" : args.modo;
          if (modoRaw !== "verificar" && modoRaw !== "sellar") {
            return errorRpc(rpcId, -32602, "Campo 'modo' inválido (permitidos: verificar, sellar).", tokensOcultos);
          }
          if (
            args.presupuestoMaxUsd !== undefined &&
            (typeof args.presupuestoMaxUsd !== "number" ||
              !Number.isFinite(args.presupuestoMaxUsd) ||
              args.presupuestoMaxUsd <= 0 ||
              args.presupuestoMaxUsd > 10_000)
          ) {
            return errorRpc(rpcId, -32602, "Campo 'presupuestoMaxUsd' debe ser finito en (0, 10000].", tokensOcultos);
          }
          if (args.hashPrevioBase !== undefined && (typeof args.hashPrevioBase !== "string" || RE_CONTROL_STR.test(args.hashPrevioBase))) {
            return errorRpc(rpcId, -32602, "Campo 'hashPrevioBase' inválido.", tokensOcultos);
          }
          const hashBaseEfectivo =
            typeof args.hashPrevioBase === "string"
              ? args.hashPrevioBase
              : usaCadenaViva
                ? (deps.obtenerHashPrevioBaseCadena?.() ?? deps.hashPrevioBaseCadena)
                : undefined;
          const res = await ejecutarCadenaRecibos(
            {
              modo: modoRaw,
              ...(typeof args.presupuestoMaxUsd === "number" ? { presupuestoMaxUsd: args.presupuestoMaxUsd } : {}),
              ...(hashBaseEfectivo !== undefined ? { hashPrevioBase: hashBaseEfectivo } : {}),
              recibos: recibosObjetivo as readonly ReciboCadenaRust[],
            },
            deps.opcionesPuenteRust,
          );
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(res, !res.ok, tokensOcultos), tokensOcultos);
        }

        if (toolName === "esme_al_dia_cero_tokens") {
          if (args.recibos !== undefined && (!Array.isArray(args.recibos) || args.recibos.length > 256)) {
            return errorRpc(rpcId, -32602, "esme_al_dia_cero_tokens: 'recibos' debe ser arreglo de 0..256.", tokensOcultos);
          }
          if (
            args.presupuestoMaxUsd !== undefined &&
            (typeof args.presupuestoMaxUsd !== "number" ||
              !Number.isFinite(args.presupuestoMaxUsd) ||
              args.presupuestoMaxUsd <= 0 ||
              args.presupuestoMaxUsd > 10_000)
          ) {
            return errorRpc(rpcId, -32602, "esme_al_dia_cero_tokens: 'presupuestoMaxUsd' debe ser finito en (0, 10000].", tokensOcultos);
          }
          if (args.hashPrevioBase !== undefined && (typeof args.hashPrevioBase !== "string" || !/^[a-f0-9]{64}$/.test(args.hashPrevioBase))) {
            return errorRpc(rpcId, -32602, "esme_al_dia_cero_tokens: 'hashPrevioBase' debe ser SHA-256 hex de 64 caracteres.", tokensOcultos);
          }
          const usaCadenaViva = !Array.isArray(args.recibos);
          const hashBaseEfectivo =
            typeof args.hashPrevioBase === "string"
              ? args.hashPrevioBase
              : usaCadenaViva
                ? (deps.obtenerHashPrevioBaseCadena?.() ?? deps.hashPrevioBaseCadena)
                : undefined;
          const briefing = await generarBriefingAlDiaCeroTokens({
            almacenAce: deps.almacenAce,
            recibos: Array.isArray(args.recibos)
              ? (args.recibos as readonly ReciboCadenaRust[])
              : deps.recibosCadena,
            ...(hashBaseEfectivo !== undefined ? { hashPrevioBase: hashBaseEfectivo } : {}),
            bandejaPendientes: deps.bandejaPendientes,
            alertasDeriva: deps.alertasDeriva,
            ...(typeof args.presupuestoMaxUsd === "number" ? { presupuestoMaxUsd: args.presupuestoMaxUsd } : {}),
            tokensOcultos,
            opcionesPuenteRust: deps.opcionesPuenteRust,
          });
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(briefing, false, tokensOcultos), tokensOcultos);
        }

        if (toolName === "esme_rust_purificar_voz") {
          if (typeof args.transcripcionCruda !== "string" || args.transcripcionCruda.trim().length === 0) {
            return errorRpc(rpcId, -32602, "esme_rust_purificar_voz requiere 'transcripcionCruda' no vacía.", tokensOcultos);
          }
          if (args.idioma !== undefined && args.idioma !== "es" && args.idioma !== "en" && args.idioma !== "auto") {
            return errorRpc(rpcId, -32602, "esme_rust_purificar_voz: 'idioma' inválido (es, en, auto).", tokensOcultos);
          }
          if (args.energiaRms !== undefined && (typeof args.energiaRms !== "number" || !Number.isFinite(args.energiaRms) || args.energiaRms < 0 || args.energiaRms > 1)) {
            return errorRpc(rpcId, -32602, "esme_rust_purificar_voz: 'energiaRms' debe ser finito en [0, 1].", tokensOcultos);
          }
          if (args.silencioMs !== undefined && (typeof args.silencioMs !== "number" || !Number.isFinite(args.silencioMs) || args.silencioMs < 0 || args.silencioMs > 120_000)) {
            return errorRpc(rpcId, -32602, "esme_rust_purificar_voz: 'silencioMs' debe ser finito en [0, 120000].", tokensOcultos);
          }
          const resVoz = await estructurarTurnoVoz(
            {
              transcripcionCruda: args.transcripcionCruda,
              ...(args.idioma ? { idioma: args.idioma as IdiomaVozR35 } : {}),
              ...(typeof args.energiaRms === "number" ? { energiaRms: args.energiaRms } : {}),
              ...(typeof args.silencioMs === "number" ? { silencioMs: args.silencioMs } : {}),
            },
            { opcionesPuenteRust: deps.opcionesPuenteRust, tokensOcultos },
          );
          return exitoRpc(rpcId, empaquetarResultadoHerramienta(resVoz, !resVoz.ok, tokensOcultos), tokensOcultos);
        }

        return errorRpc(rpcId, -32602, `Herramienta MCP no manejada: ${toolName}`, tokensOcultos);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Error interno ejecutando herramienta MCP.";
        return exitoRpc(
          rpcId,
          empaquetarResultadoHerramienta({ ok: false, error: sanearCadenaSalidaMcp(msg, tokensOcultos) }, true, tokensOcultos),
          tokensOcultos,
        );
      }
    }

    default:
      return errorRpc(rpcId, -32601, `Método MCP JSON-RPC no soportado: ${method}`, tokensOcultos);
  }
}
