// Agent Card A2A v1 (`/.well-known/agent.json`) para Esme:
// anuncia capacidades verificables, esquemas de entrada/salida y autenticación requerida,
// garantizando que jamás se filtren secretos, tokens ni rutas internas del sistema.
import Type, { type Static, type TSchema } from "typebox";
import { Compile } from "typebox/compile";

export const VERSION_A2A = "a2a/1.0";
export const RUTA_AGENT_CARD_A2A = "/.well-known/agent.json";
export const VERSION_PLATAFORMA_ESME = "2.0.0";

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

const RE_NOMBRE_CLAVE_SECRETA_CARD =
  /^(?:x-(?:api|auth)-key|[A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|secret[_-]?key|auth[_-]?key|signing[_-]?key))$/i;

// Patrones estrictos anti-fuga: jamás deben aparecer en una Agent Card pública (ni en valores ni en claves)
const RE_SECRETOS_CARD: readonly RegExp[] = [
  /\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{8,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bglpat-[A-Za-z0-9_-]{12,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}\b/i,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  /(["']?)\b(?:x-(?:api|auth)-key|[A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|secret[_-]?key|auth[_-]?key|signing[_-]?key))\b\1\s*[=:]\s*(?:(["'])[^"'\r\n]{4,}\2|[^\s"',;}\]]{4,})/i,
  /\b[a-z][a-z0-9+.-]{1,15}:\/\/[^/\s:@]+:[^/\s@]+@/i,
];

const RE_RUTAS_INTERNAS: readonly RegExp[] = [
  /(?:^|[\s"'(=:,;[{])\/(?:home|Users|root|etc|var|tmp|proc|sys|private|opt)\/[^\s"')}\]]+/,
  /(?:^|[\s"'(=:,;[{])~\/[^\s"')}\]]+/,
  /(?:^|[\s"'(=:,;[{])[A-Za-z]:\\(?:Users|Windows|Program Files|tmp)\\[^\s"')}\]]+/i,
  /\bfile:\/\//i,
];

const Ce = <T extends Record<string, TSchema>>(p: T) => Type.Object(p, { additionalProperties: false });

export const EsquemaHabilidadA2A = Ce({
  id: Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_.-]{1,63}$" }),
  name: Type.String({ minLength: 1, maxLength: 120 }),
  description: Type.String({ minLength: 1, maxLength: 600 }),
  tags: Type.Array(Type.String({ minLength: 1, maxLength: 40 }), { minItems: 1, maxItems: 16 }),
  requiresAuth: Type.Boolean(),
  inputSchema: Type.Record(Type.String(), Type.Unknown()),
  outputSchema: Type.Record(Type.String(), Type.Unknown()),
});

export const EsquemaAgentCardA2A = Ce({
  schemaVersion: Type.Literal(VERSION_A2A),
  name: Type.String({ minLength: 1, maxLength: 80 }),
  description: Type.String({ minLength: 1, maxLength: 600 }),
  version: Type.String({ minLength: 1, maxLength: 40 }),
  url: Type.String({ minLength: 8, maxLength: 256 }),
  provider: Ce({
    organization: Type.String({ minLength: 1, maxLength: 80 }),
    url: Type.String({ minLength: 8, maxLength: 256 }),
  }),
  protocol: Ce({
    mcp: Ce({
      endpoint: Type.String({ minLength: 1, maxLength: 256 }),
      transport: Type.Union([Type.Literal("stdio"), Type.Literal("streamable-http"), Type.Literal("stdio+http")]),
      version: Type.String({ minLength: 1, maxLength: 32 }),
    }),
    a2a: Ce({
      version: Type.Literal("1.0"),
      wellKnownPath: Type.Literal(RUTA_AGENT_CARD_A2A),
    }),
  }),
  capabilities: Ce({
    streaming: Type.Boolean(),
    pushNotifications: Type.Boolean(),
    stateTransitionHistory: Type.Boolean(),
    verifiableReceipts: Type.Boolean(),
    signedTemplates: Type.Boolean(),
  }),
  defaultInputModes: Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { minItems: 1, maxItems: 8 }),
  defaultOutputModes: Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { minItems: 1, maxItems: 8 }),
  securitySchemes: Ce({
    bearerAuth: Ce({
      type: Type.Literal("http"),
      scheme: Type.Literal("bearer"),
      description: Type.String({ minLength: 1, maxLength: 240 }),
    }),
  }),
  security: Type.Array(Ce({ bearerAuth: Type.Array(Type.String(), { maxItems: 8 }) }), { minItems: 1, maxItems: 4 }),
  skills: Type.Array(EsquemaHabilidadA2A, { minItems: 1, maxItems: 32 }),
});

export type HabilidadA2A = Static<typeof EsquemaHabilidadA2A>;
export type AgentCardA2A = Static<typeof EsquemaAgentCardA2A>;

const validadorAgentCard = Compile(EsquemaAgentCardA2A);

export interface OpcionesAgentCardA2A {
  /** URL base pública o local en loopback (`http://127.0.0.1:PUERTO` o `https://...`). */
  readonly urlBase: string;
  readonly version?: string;
  readonly transporteMcp?: "stdio" | "streamable-http" | "stdio+http";
  readonly versionMcp?: string;
  readonly habilidadesExtra?: readonly HabilidadA2A[];
}

export type ResultadoValidacionAgentCard =
  | { readonly valida: true; readonly card: AgentCardA2A; readonly errores: readonly [] }
  | { readonly valida: false; readonly errores: readonly string[] };

const HOSTS_LOOPBACK_CARD = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function esUrlAgentCardSegura(url: string): boolean {
  if (typeof url !== "string" || RE_CONTROL.test(url)) return false;
  try {
    const u = new URL(url.trim());
    if (u.username || u.password || u.search || u.hash) return false;
    if (u.protocol === "https:") return Boolean(u.hostname);
    if (u.protocol === "http:") return HOSTS_LOOPBACK_CARD.has(u.hostname.toLowerCase());
    return false;
  } catch {
    return false;
  }
}

function inspeccionarTextoFuga(texto: string, ruta: string, errores: string[]): void {
  if (errores.length >= 16) return;
  if (RE_CONTROL.test(texto)) {
    errores.push(`${ruta}: contiene caracteres de control no permitidos`);
    return;
  }
  for (const re of RE_SECRETOS_CARD) {
    if (re.test(texto)) {
      errores.push(`${ruta}: contiene un patrón de secreto/credencial prohibido en Agent Card`);
      return;
    }
  }
  for (const re of RE_RUTAS_INTERNAS) {
    if (re.test(texto)) {
      errores.push(`${ruta}: expone una ruta interna del sistema de archivos`);
      return;
    }
  }
}

function inspeccionarFugasEnValor(
  valor: unknown,
  ruta: string,
  errores: string[],
  vistos: WeakSet<object> = new WeakSet(),
  profundidad = 0,
): void {
  if (errores.length >= 16) return;
  if (profundidad > 24) {
    errores.push(`${ruta}: profundidad excesiva`);
    return;
  }
  if (typeof valor === "string") {
    inspeccionarTextoFuga(valor, ruta, errores);
    return;
  }
  if (valor === null || typeof valor !== "object") return;
  if (vistos.has(valor)) {
    errores.push(`${ruta}: ciclo detectado`);
    return;
  }
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      for (let i = 0; i < valor.length; i++) {
        inspeccionarFugasEnValor(valor[i], `${ruta}[${i}]`, errores, vistos, profundidad + 1);
      }
      return;
    }
    const obj = valor as Record<string, unknown>;
    for (const k of Object.keys(obj)) {
      if (CLAVES_PROTOTIPO.has(k)) {
        errores.push(`${ruta}: clave prohibida «${k}»`);
        continue;
      }
      // Inspeccionar también la propia clave del objeto contra secretos/rutas/control
      inspeccionarTextoFuga(k, `${ruta}[clave]`, errores);
      const valCampo = obj[k];
      if (RE_NOMBRE_CLAVE_SECRETA_CARD.test(k) && typeof valCampo === "string" && valCampo.trim().length >= 4) {
        errores.push(`${ruta}.${k}: par clave-valor con nombre de secreto prohibido en Agent Card`);
        continue;
      }
      inspeccionarFugasEnValor(valCampo, `${ruta}.${k}`, errores, vistos, profundidad + 1);
    }
  } finally {
    vistos.delete(valor);
  }
}

export const HABILIDADES_BASE_ESME: readonly HabilidadA2A[] = [
  {
    id: "esme_memoria_contexto",
    name: "Memoria viva gobernada por rutas",
    description:
      "Compone contexto quirúrgico en dos capas: Capa Push determinista por glob de ruta (hold/constraint <= 400 fichas), " +
      "Capa Pull semántica sin obsoletos (<= 1.100 fichas) y bloque <callejones_evitar> (<= 250 fichas).",
    tags: ["memoria", "gobernanza-rutas", "callejones", "mcp"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["consulta"],
      properties: {
        consulta: { type: "string", minLength: 1, maxLength: 2000 },
        rutas: { type: "array", items: { type: "string" }, maxItems: 64 },
        motor: { type: "string", maxLength: 64 },
        maxFichasPush: { type: "integer", minimum: 48, maximum: 400 },
        maxFichasPull: { type: "integer", minimum: 64, maximum: 1100 },
        maxFichasCallejones: { type: "integer", minimum: 48, maximum: 250 },
      },
    },
    outputSchema: {
      type: "object",
      required: ["bloqueSistema", "fichasTotales", "push", "pull", "callejones"],
      properties: {
        bloqueSistema: { type: "string" },
        fichasTotales: { type: "integer" },
        push: { type: "object" },
        pull: { type: "object" },
        callejones: { type: "object" },
      },
    },
  },
  {
    id: "esme_verificar_citas",
    name: "Verificador determinista de citas (BriefCheck)",
    description:
      "Comprueba en disco que cada archivo y línea citados por un revisor existen realmente dentro de la raíz permitida, " +
      "descartando alucinaciones sin gastar fichas de IA.",
    tags: ["verificacion", "citas", "briefcheck", "determinista"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["objeciones"],
      properties: {
        objeciones: {
          type: "array",
          maxItems: 128,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["archivo", "linea", "texto"],
            properties: {
              id: { type: "string", maxLength: 32 },
              archivo: { type: "string", minLength: 1, maxLength: 512 },
              linea: { type: "integer", minimum: 1 },
              texto: { type: "string", minLength: 1, maxLength: 1000 },
            },
          },
        },
        diff: { type: "string", maxLength: 262144 },
        subcarpeta: { type: "string", maxLength: 256 },
      },
    },
    outputSchema: {
      type: "object",
      required: ["validas", "descartadas", "detalle"],
      properties: {
        validas: { type: "array" },
        descartadas: { type: "array" },
        detalle: { type: "array" },
      },
    },
  },
  {
    id: "esme_evaluar_ensayo",
    name: "Juez contrafactual de ensayo (Wilson + McNemar)",
    description:
      "Compara un candidato frente a la línea base sobre pares emparejados con intervalos de Wilson al 95 % y test exacto " +
      "de McNemar, emitiendo un veredicto auditable (promover | rechazar-regresion | muestra-insuficiente).",
    tags: ["ensayo", "wilson", "mcnemar", "evolucion"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["candidato", "pares"],
      properties: {
        candidato: { type: "object" },
        pares: { type: "array", maxItems: 500 },
        politica: { type: "object" },
      },
    },
    outputSchema: {
      type: "object",
      required: ["veredicto", "resumen", "mcnemar", "huella"],
      properties: {
        veredicto: { type: "string", enum: ["promover", "rechazar-regresion", "muestra-insuficiente"] },
        resumen: { type: "object" },
        mcnemar: { type: "object" },
        huella: { type: "object" },
      },
    },
  },
  {
    id: "esme_auditar_suministro",
    name: "Guardia Supply-Chain de MCP y Skills",
    description:
      "Verifica huellas SHA-256 de definiciones MCP y archivos SKILL.md aprobados, detectando y bloqueando en seco " +
      "cualquier rug-pull o mutación silenciosa de descripciones o JSON Schemas.",
    tags: ["seguridad", "supply-chain", "mcp", "skills"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["tipo", "definicion"],
      properties: {
        tipo: { type: "string", enum: ["servidor-mcp", "skill"] },
        definicion: { type: "object" },
      },
    },
    outputSchema: {
      type: "object",
      required: ["permitido", "bloqueado", "tipoEntidad", "entidad", "mutaciones"],
      properties: {
        permitido: { type: "boolean" },
        bloqueado: { type: "boolean" },
        tipoEntidad: { type: "string" },
        entidad: { type: "string" },
        mutaciones: { type: "array" },
      },
    },
  },
  {
    id: "esme_recibo_a2ui",
    name: "Generador de superficies cerradas A2UI desde ReciboDirigir",
    description:
      "Verifica la huella SHA-256 de un ReciboDirigir y genera una superficie interactiva A2UI validada contra el catálogo " +
      "cerrado de 7 componentes (sin URLs externas ni XSS).",
    tags: ["a2ui", "recibo", "verificacion", "interfaz"],
    requiresAuth: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["recibo"],
      properties: {
        recibo: { type: "object" },
      },
    },
    outputSchema: {
      type: "object",
      required: ["superficie", "huellaRecibo"],
      properties: {
        superficie: { type: "object" },
        huellaRecibo: { type: "string" },
      },
    },
  },
];

/** Valida una Agent Card A2A v1 contra el esquema cerrado TypeBox + garantías anti-fuga de secretos y rutas internas. */
export function validarAgentCardA2A(entrada: unknown): ResultadoValidacionAgentCard {
  const errores: string[] = [];
  inspeccionarFugasEnValor(entrada, "$", errores);
  if (!validadorAgentCard.Check(entrada)) {
    for (const err of validadorAgentCard.Errors(entrada)) {
      if (errores.length >= 16) break;
      errores.push(`${err.instancePath || "/"}: ${err.message}`);
    }
  }
  if (errores.length > 0) {
    return { valida: false, errores };
  }
  const card = entrada as AgentCardA2A;
  if (!esUrlAgentCardSegura(card.url)) {
    errores.push("url: debe ser https:// o http:// en loopback sin credenciales ni query");
  }
  if (!esUrlAgentCardSegura(card.provider.url)) {
    errores.push("provider.url: debe ser https:// o http:// en loopback sin credenciales");
  }
  const ep = card.protocol.mcp.endpoint;
  if (!ep.startsWith("/") && !esUrlAgentCardSegura(ep)) {
    errores.push("protocol.mcp.endpoint: debe ser ruta relativa (/mcp) o URL segura");
  }
  const ids = new Set<string>();
  for (const s of card.skills) {
    if (ids.has(s.id)) errores.push(`skills: id duplicado «${s.id}»`);
    ids.add(s.id);
  }
  if (errores.length > 0) {
    return { valida: false, errores };
  }
  return { valida: true, card, errores: [] };
}

/** Genera y valida la Agent Card A2A v1 de Esme lista para servirse en `/.well-known/agent.json`. */
export function generarAgentCardA2A(opciones: OpcionesAgentCardA2A): AgentCardA2A {
  if (!esUrlAgentCardSegura(opciones.urlBase)) {
    throw new Error(`urlBase insegura para Agent Card A2A: ${opciones.urlBase}`);
  }
  const base = opciones.urlBase.trim().replace(/\/+$/, "");
  const card: AgentCardA2A = {
    schemaVersion: VERSION_A2A,
    name: "Esme",
    description:
      "Plataforma local verificable de ingeniería multi-IA: memoria gobernada por rutas, verificación determinista " +
      "de citas, juez contrafactual Wilson+McNemar, guardia supply-chain y superficies A2UI cerradas.",
    version: opciones.version ?? VERSION_PLATAFORMA_ESME,
    url: `${base}/`,
    provider: {
      organization: "Esme",
      url: "https://github.com/Shiuglen/esme",
    },
    protocol: {
      mcp: {
        endpoint: `${base}/mcp`,
        transport: opciones.transporteMcp ?? "stdio+http",
        version: opciones.versionMcp ?? "2025-06-18",
      },
      a2a: {
        version: "1.0",
        wellKnownPath: RUTA_AGENT_CARD_A2A,
      },
    },
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
      verifiableReceipts: true,
      signedTemplates: true,
    },
    defaultInputModes: ["application/json", "text/plain"],
    defaultOutputModes: ["application/json", "text/plain"],
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        description: "Token Bearer local del servidor Esme (cabecera Authorization).",
      },
    },
    security: [{ bearerAuth: [] }],
    skills: [...HABILIDADES_BASE_ESME, ...(opciones.habilidadesExtra ?? [])],
  };

  const v = validarAgentCardA2A(card);
  if (!v.valida) {
    throw new Error(`Agent Card A2A inválida: ${v.errores.join("; ")}`);
  }
  return v.card;
}
