// Enjambre Nativo de Subagentes Multi-Casa de Esme (Ronda 15 — 0 deps npm externas, 0 eval, 0 secretos en tablero):
// - Descompone una misión en 2..4 subagentes especializados (`arquitecto`, `investigador`, `constructor`, `verificador`)
//   con propiedad exclusiva estrictamente disjunta (`verificarDisjuncionPropiedad`).
// - Garantiza heterogeneidad multi-casa inviolable (`validarHeterogeneidadMultiCasa`):
//   `casaVerificador !== casa` de CUALQUIER agente constructor/autor (ningún modelo se aprueba a sí mismo).
// - Ejecuta los agentes constructores en paralelo con `AbortController` real, presupuesto de tokens y timeout que
//   aborta realmente a los ejecutores en vuelo (`cancelarMision` + timeout).
// - Emite eventos en streaming (`enjambre-inicio`, `enjambre-agente`, `enjambre-mensaje`, `enjambre-verificacion`,
//   `enjambre-fin`) a un tablero secuencial `#1..#N` con redacción obligatoria de secretos.
// - Soporta a lo sumo 1 ronda acotada de corrección `[fix] -> reintento -> re-verificación` antes de sellar
//   `reciboSha256` verificable con `verificarReciboMisionEnjambre`.
// - Bloqueo fail-closed en `Direct Law` y aislamiento estricto por `propietarioId` (`admin` ve todo; resto solo lo propio).

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { contieneClavesPrototipoOSimbolos } from "../capacidades-wit/motor-capacidades.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";

export type CasaEnjambre = "anthropic" | "google" | "deepseek" | "qwen";
export type RolAgenteEnjambre = "arquitecto" | "constructor" | "investigador" | "verificador";
export type EstadoMisionEnjambre = "ejecutando" | "verificando" | "completada" | "cancelada" | "fallida";
export type EstadoAgenteEnjambre =
  | "pendiente"
  | "trabajando"
  | "verificando"
  | "aprobado"
  | "requiere-fix"
  | "cancelado"
  | "fallido";
export type TipoMensajeEnjambre = "plan" | "avance" | "entrega" | "fix" | "aprobado" | "cancelacion" | "error";
export type TipoEventoEnjambre =
  | "enjambre-inicio"
  | "enjambre-agente"
  | "enjambre-mensaje"
  | "enjambre-verificacion"
  | "enjambre-fin";

export const CASAS_ENJAMBRE_PERMITIDAS: readonly CasaEnjambre[] = Object.freeze([
  "anthropic",
  "google",
  "deepseek",
  "qwen",
]);
const SET_CASAS_PERMITIDAS = new Set<string>(CASAS_ENJAMBRE_PERMITIDAS);
const SET_ROLES_PERMITIDOS = new Set<string>(["arquitecto", "constructor", "investigador", "verificador"]);

export const MAX_RONDAS_CORRECCION_ENJAMBRE = 1;
export const PRESUPUESTO_TOKENS_ENJAMBRE_DEFECTO = 16_000;
export const TIMEOUT_MISION_ENJAMBRE_DEFECTO_MS = 30_000;
export const MAX_MISIONES_HISTORIAL_ENJAMBRE = 128;
export const MAX_MISIONES_CONCURRENTES_ENJAMBRE = 16;

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_PROPIETARIO_ENJAMBRE = /^[A-Za-z0-9._:-]{1,64}$/;
const RE_CONTROL_Y_ZERO_WIDTH = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/;
const RE_RUTA_SENSIBLE_PROHIBIDA =
  /(?:^|\/)(?:\.\.|\.ssh|\.gnupg|\.claude|\.docker|\.npmrc|\.netrc|\.git-credentials|\.env(?:\.[^/]+)?|claves\.env|mente_v2|rea|credentials\.json|id_rsa|id_ed25519)(?:\/|$)|\.config\/esme\/mente(?:\/|$)|\.(?:pem|key|p12|pfx|secret|jks|kdbx)$/i;
const RE_SECRETOS_ENJAMBRE =
  /(?:npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|pypi-AgEI[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|\bya29\.[A-Za-z0-9._-]{20,}|esme_usr_[A-Za-z0-9._-]{12,}|Bearer\s+[A-Za-z0-9._~+/=-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----)/gi;

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

/** Redacta cualquier credencial/secreto antes de escribir en el tablero, eventos SSE o recibo final. */
export function redactarTextoEnjambre(texto: string): string {
  const paso1 = redactarSecretosEcosistema(String(texto ?? ""));
  return paso1.replace(RE_SECRETOS_ENJAMBRE, "[SECRETO_REDACTADO]");
}

function estimarTokensTexto(texto: string): number {
  if (!texto) return 0;
  return Math.max(1, Math.ceil(Buffer.byteLength(texto, "utf8") / 4));
}

// =====================================================================================================================
// 1. Validación de Propiedad Exclusiva Disjunta (`verificarDisjuncionPropiedad`) y Multi-Casa
// =====================================================================================================================

export interface EspecificacionAgenteEnjambre {
  readonly id: string;
  readonly rol: RolAgenteEnjambre;
  readonly casa: CasaEnjambre;
  readonly propiedadExclusiva: readonly string[];
}

export interface ResultadoDisjuncionPropiedad {
  readonly valido: boolean;
  readonly colisiones: readonly string[];
  readonly rutasNormalizadasPorAgente: Readonly<Record<string, readonly string[]>>;
  readonly motivo?: string;
}

function normalizarRutaPropiedad(rutaCruda: string): { readonly ok: boolean; readonly normalizada?: string; readonly motivo?: string } {
  if (typeof rutaCruda !== "string") return { ok: false, motivo: "ruta de propiedad no es una cadena" };
  const limpia = rutaCruda.normalize("NFKC").trim();
  if (!limpia || limpia.length > 240) {
    return { ok: false, motivo: "ruta de propiedad vacía o > 240 caracteres" };
  }
  if (RE_CONTROL_Y_ZERO_WIDTH.test(limpia) || /[:\u2215\u2044\uff0f\uff3c]/.test(limpia)) {
    return { ok: false, motivo: "ruta de propiedad contiene caracteres de control, invisibles o separadores prohibidos" };
  }
  if (limpia.startsWith("/") || limpia.startsWith("\\") || limpia.startsWith("~") || /^[A-Za-z]:/.test(limpia)) {
    return { ok: false, motivo: `ruta absoluta o de usuario prohibida en propiedad exclusiva: «${limpia}»` };
  }
  const segmentosCrudos = limpia
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/\/\*\*$/, "")
    .replace(/\/\*$/, "")
    .split("/");
  const segmentos: string[] = [];
  for (const seg of segmentosCrudos) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      return { ok: false, motivo: `path traversal prohibido en propiedad exclusiva: «${rutaCruda}»` };
    }
    segmentos.push(seg);
  }
  const norm = segmentos.join("/");

  if (!norm || norm === "." || norm === "*" || norm === "**") {
    return { ok: false, motivo: `comodín global o raíz demasiado amplia prohibida: «${rutaCruda}»` };
  }
  if (norm.includes("*") || norm.includes("?")) {
    return { ok: false, motivo: `comodín intermedio no permitido en propiedad exclusiva: «${rutaCruda}»` };
  }
  if (RE_RUTA_SENSIBLE_PROHIBIDA.test(norm)) {
    return { ok: false, motivo: `ruta sensible o traversal prohibido en propiedad exclusiva: «${rutaCruda}»` };
  }
  return { ok: true, normalizada: norm.toLowerCase() };
}

/**
 * Verifica fail-closed que ningún par de agentes comparta la misma ruta ni un prefijo de directorio
 * (p. ej. `src/flota` y `src/flota/a.ts` se rechazan como colisión).
 */
export function verificarDisjuncionPropiedad(
  agentes: readonly Pick<EspecificacionAgenteEnjambre, "id" | "rol" | "propiedadExclusiva">[],
): ResultadoDisjuncionPropiedad {
  if (!Array.isArray(agentes) || agentes.length < 2) {
    return {
      valido: false,
      colisiones: [],
      rutasNormalizadasPorAgente: {},
      motivo: "se requieren al menos 2 agentes para validar propiedad exclusiva",
    };
  }

  const idsVistos = new Set<string>();
  const rutasNorm: Record<string, readonly string[]> = Object.create(null) as Record<string, readonly string[]>;
  const listaNormalizada: Array<{ readonly agenteId: string; readonly ruta: string }> = [];

  for (const ag of agentes) {
    if (
      !ag ||
      typeof ag.id !== "string" ||
      !/^[a-z0-9][a-z0-9_-]{1,31}$/.test(ag.id) ||
      CLAVES_PROTOTIPO_PROHIBIDAS.has(ag.id)
    ) {
      return {
        valido: false,
        colisiones: [],
        rutasNormalizadasPorAgente: {},
        motivo: `identificador de agente inválido: «${String(ag?.id)}»`,
      };
    }
    if (idsVistos.has(ag.id)) {
      return {
        valido: false,
        colisiones: [`id-duplicado:${ag.id}`],
        rutasNormalizadasPorAgente: {},
        motivo: `identificador de agente duplicado: «${ag.id}»`,
      };
    }
    idsVistos.add(ag.id);

    const propias = Array.isArray(ag.propiedadExclusiva) ? ag.propiedadExclusiva : [];
    if (ag.rol !== "verificador" && propias.length === 0) {
      return {
        valido: false,
        colisiones: [],
        rutasNormalizadasPorAgente: {},
        motivo: `agente constructor «${ag.id}» debe declarar al menos una ruta de propiedadExclusiva`,
      };
    }

    const propiasNorm: string[] = [];
    for (const r of propias) {
      const val = normalizarRutaPropiedad(r);
      if (!val.ok || !val.normalizada) {
        return {
          valido: false,
          colisiones: [],
          rutasNormalizadasPorAgente: {},
          motivo: val.motivo ?? `ruta inválida en agente ${ag.id}`,
        };
      }
      propiasNorm.push(val.normalizada);
      listaNormalizada.push({ agenteId: ag.id, ruta: val.normalizada });
    }
    rutasNorm[ag.id] = Object.freeze(propiasNorm);
  }

  const colisiones: string[] = [];
  for (let i = 0; i < listaNormalizada.length; i++) {
    const a = listaNormalizada[i]!;
    for (let j = i + 1; j < listaNormalizada.length; j++) {
      const b = listaNormalizada[j]!;
      if (a.agenteId === b.agenteId) continue;
      const solapa =
        a.ruta === b.ruta ||
        a.ruta.startsWith(`${b.ruta}/`) ||
        b.ruta.startsWith(`${a.ruta}/`);
      if (solapa) {
        colisiones.push(`${a.agenteId}:${a.ruta} <-> ${b.agenteId}:${b.ruta}`);
      }
    }
  }

  if (colisiones.length > 0) {
    return {
      valido: false,
      colisiones,
      rutasNormalizadasPorAgente: rutasNorm,
      motivo: `colisión de propiedad exclusiva detectada: ${colisiones.join("; ")}`,
    };
  }
  return { valido: true, colisiones: [], rutasNormalizadasPorAgente: rutasNorm };
}

/**
 * Valida el invariante duro multi-casa:
 * debe existir exactamente 1 `verificador` y `casaVerificador !== casa` de CUALQUIER agente autor/constructor.
 */
export function validarHeterogeneidadMultiCasa(
  agentes: readonly Pick<EspecificacionAgenteEnjambre, "id" | "rol" | "casa">[],
): { readonly valido: boolean; readonly casaVerificador?: CasaEnjambre; readonly motivo?: string } {
  if (!Array.isArray(agentes) || agentes.length < 2 || agentes.length > 4) {
    return { valido: false, motivo: "una misión de enjambre exige entre 2 y 4 agentes" };
  }
  for (const ag of agentes) {
    if (!SET_ROLES_PERMITIDOS.has(ag.rol)) {
      return { valido: false, motivo: `rol de agente no permitido: «${String(ag.rol)}»` };
    }
    if (!SET_CASAS_PERMITIDAS.has(ag.casa)) {
      return { valido: false, motivo: `casa IA no permitida: «${String(ag.casa)}»` };
    }
  }
  const verificadores = agentes.filter((a) => a.rol === "verificador");
  if (verificadores.length !== 1) {
    return { valido: false, motivo: `se exige exactamente 1 agente verificador (recibidos: ${verificadores.length})` };
  }
  const autores = agentes.filter((a) => a.rol !== "verificador");
  if (autores.length === 0) {
    return { valido: false, motivo: "se exige al menos 1 agente constructor/autor además del verificador" };
  }
  const ver = verificadores[0]!;
  for (const autor of autores) {
    if (autor.casa === ver.casa) {
      return {
        valido: false,
        motivo: `violación del invariante multi-casa: verificador «${ver.id}» (${ver.casa}) comparte casa con autor «${autor.id}» (${autor.casa})`,
      };
    }
  }
  return { valido: true, casaVerificador: ver.casa };
}

/** Construye una plantilla determinista heterogénea con ámbitos disjuntos para 2, 3 o 4 agentes. */
export function descomponerMisionEnAgentes(numAgentes: 2 | 3 | 4 = 3): readonly EspecificacionAgenteEnjambre[] {
  if (numAgentes === 2) {
    return Object.freeze([
      {
        id: "autor-codigo",
        rol: "constructor",
        casa: "anthropic",
        propiedadExclusiva: Object.freeze(["src/nucleo", "pruebas/nucleo"]),
      },
      {
        id: "verificador",
        rol: "verificador",
        casa: "google",
        propiedadExclusiva: Object.freeze(["auditoria/verificacion"]),
      },
    ]);
  }
  if (numAgentes === 3) {
    return Object.freeze([
      {
        id: "arquitecto",
        rol: "arquitecto",
        casa: "deepseek",
        propiedadExclusiva: Object.freeze(["docs/arquitectura"]),
      },
      {
        id: "autor-codigo",
        rol: "constructor",
        casa: "anthropic",
        propiedadExclusiva: Object.freeze(["src/nucleo", "pruebas/nucleo"]),
      },
      {
        id: "verificador",
        rol: "verificador",
        casa: "google",
        propiedadExclusiva: Object.freeze(["auditoria/verificacion"]),
      },
    ]);
  }
  return Object.freeze([
    {
      id: "arquitecto",
      rol: "arquitecto",
      casa: "deepseek",
      propiedadExclusiva: Object.freeze(["docs/arquitectura"]),
    },
    {
      id: "investigador",
      rol: "investigador",
      casa: "qwen",
      propiedadExclusiva: Object.freeze(["investigacion/fuentes"]),
    },
    {
      id: "autor-codigo",
      rol: "constructor",
      casa: "anthropic",
      propiedadExclusiva: Object.freeze(["src/nucleo", "pruebas/nucleo"]),
    },
    {
      id: "verificador",
      rol: "verificador",
      casa: "google",
      propiedadExclusiva: Object.freeze(["auditoria/verificacion"]),
    },
  ]);
}

// =====================================================================================================================
// 2. Interfaces de Misión, Eventos, Ejecutor Inyectable y Recibo Sellado
// =====================================================================================================================

export interface AgenteMisionEnjambre {
  readonly id: string;
  readonly rol: RolAgenteEnjambre;
  readonly casa: CasaEnjambre;
  readonly estado: EstadoAgenteEnjambre;
  readonly propiedadExclusiva: readonly string[];
  readonly duracionMs: number;
  readonly tokens: number;
  readonly resumenSalida?: string;
}

export interface MensajeTableroEnjambre {
  readonly seq: number;
  readonly agente: string;
  readonly tipo: TipoMensajeEnjambre;
  readonly texto: string;
  readonly en: string;
}

export interface VerificacionCruzadaEnjambre {
  readonly casaVerificador: CasaEnjambre;
  readonly aprobada: boolean;
  readonly ronda: number;
  readonly hallazgos: readonly string[];
}

export interface MisionEnjambreEstudio {
  readonly version: 1;
  readonly id: string;
  readonly objetivo: string;
  readonly propietarioId: string;
  readonly estado: EstadoMisionEnjambre;
  readonly usarMotoresReales: boolean;
  readonly agentes: readonly AgenteMisionEnjambre[];
  readonly mensajes: readonly MensajeTableroEnjambre[];
  readonly rondasCorreccion: number;
  readonly verificacionCruzada?: VerificacionCruzadaEnjambre;
  readonly tokensTotales: number;
  readonly presupuestoTokens: number;
  readonly reciboSha256?: string;
  readonly iniciadaEn: string;
  readonly finalizadaEn?: string;
  readonly motivoCierre?: string;
}

export interface EventoEnjambreEstudio {
  readonly tipo: TipoEventoEnjambre;
  readonly misionId: string;
  readonly propietarioId: string;
  readonly en: string;
  readonly datos: Readonly<Record<string, unknown>>;
}

export interface ContextoEjecucionAgenteEnjambre {
  readonly misionId: string;
  readonly objetivo: string;
  readonly agente: EspecificacionAgenteEnjambre;
  readonly ronda: number;
  readonly usarMotoresReales: boolean;
  readonly hallazgosFix: readonly string[];
  readonly entregasPrevias: readonly { readonly agenteId: string; readonly rol: RolAgenteEnjambre; readonly casa: CasaEnjambre; readonly resumen: string }[];
  readonly signal: AbortSignal;
}

export interface ResultadoEjecucionAgenteEnjambre {
  readonly ok: boolean;
  readonly resumen: string;
  readonly tokens?: number;
  /** Solo para el agente `verificador`: `true` aprueba, `false` emite `[fix]` con `hallazgos`. */
  readonly aprobada?: boolean;
  readonly hallazgos?: readonly string[];
}

export type EjecutorAgenteEnjambre = (
  ctx: ContextoEjecucionAgenteEnjambre,
) => Promise<ResultadoEjecucionAgenteEnjambre> | ResultadoEjecucionAgenteEnjambre;

export interface ActorEnjambre {
  readonly id: string;
  readonly rol: "admin" | "miembro" | "invitado";
}

export interface SolicitudMisionEnjambre {
  readonly objetivo: string;
  readonly propietarioId: string;
  readonly numAgentes?: 2 | 3 | 4;
  readonly usarMotoresReales?: boolean;
  readonly asignacionPersonalizada?: readonly EspecificacionAgenteEnjambre[];
  readonly presupuestoTokens?: number;
  readonly timeoutMs?: number;
  readonly maxRondasCorreccion?: 0 | 1;
  readonly signal?: AbortSignal;
}

export interface OpcionesOrquestadorEnjambre {
  readonly ejecutorAgente?: EjecutorAgenteEnjambre;
  readonly estaDirectLawActiva?: () => boolean;
  readonly onEvento?: (evento: EventoEnjambreEstudio) => void;
  readonly ahora?: () => Date;
  readonly maxMisionesHistorial?: number;
}

function calcularSelloReciboMision(mision: Omit<MisionEnjambreEstudio, "reciboSha256">): string {
  return sha256Hex(jsonCanonico(mision));
}

const CLAVES_MISION_RECIBO = new Set([
  "version",
  "id",
  "objetivo",
  "propietarioId",
  "estado",
  "usarMotoresReales",
  "agentes",
  "mensajes",
  "rondasCorreccion",
  "verificacionCruzada",
  "tokensTotales",
  "presupuestoTokens",
  "reciboSha256",
  "iniciadaEn",
  "finalizadaEn",
  "motivoCierre",
]);

/** Verifica integridad SHA-256, esquema cerrado, secuencia del tablero, disjunción de ownership e invariante multi-casa de un recibo. */
export function verificarReciboMisionEnjambre(
  mision: unknown,
): { readonly valido: boolean; readonly motivo?: string } {
  if (!mision || typeof mision !== "object" || Array.isArray(mision) || contieneClavesPrototipoOSimbolos(mision)) {
    return { valido: false, motivo: "misión de enjambre inválida o con claves de prototipo" };
  }
  for (const k of Object.getOwnPropertyNames(mision)) {
    if (!CLAVES_MISION_RECIBO.has(k)) {
      return { valido: false, motivo: `campo extra no permitido en MisionEnjambreEstudio: «${k}»` };
    }
  }
  const m = mision as Partial<MisionEnjambreEstudio>;
  const recibo = m.reciboSha256;
  if (
    m.version !== 1 ||
    typeof m.id !== "string" ||
    !m.id ||
    typeof m.propietarioId !== "string" ||
    !RE_PROPIETARIO_ENJAMBRE.test(m.propietarioId) ||
    !Array.isArray(m.agentes) ||
    !Array.isArray(m.mensajes) ||
    typeof recibo !== "string" ||
    !/^[0-9a-f]{64}$/.test(recibo)
  ) {
    return { valido: false, motivo: "metadatos o reciboSha256 inválidos en MisionEnjambreEstudio" };
  }

  const het = validarHeterogeneidadMultiCasa(m.agentes);
  if (!het.valido) return { valido: false, motivo: het.motivo };
  const disj = verificarDisjuncionPropiedad(m.agentes);
  if (!disj.valido) return { valido: false, motivo: disj.motivo };

  for (let i = 0; i < m.mensajes.length; i++) {
    if (m.mensajes[i]!.seq !== i + 1) {
      return { valido: false, motivo: `secuencia de tablero rota en mensaje #${i + 1}` };
    }
  }
  if (m.estado === "completada") {
    if (!m.verificacionCruzada?.aprobada || m.verificacionCruzada.casaVerificador !== het.casaVerificador) {
      return { valido: false, motivo: "misión marcada completada sin verificación cruzada aprobada por casa independiente" };
    }
    if ((m.verificacionCruzada.hallazgos?.length ?? 0) > 0) {
      return { valido: false, motivo: "misión marcada completada con hallazgos de verificación aún abiertos" };
    }
    if ((m.rondasCorreccion ?? 0) > MAX_RONDAS_CORRECCION_ENJAMBRE) {
      return { valido: false, motivo: "rondasCorreccion excede el límite duro" };
    }
    if (
      typeof m.tokensTotales !== "number" ||
      typeof m.presupuestoTokens !== "number" ||
      m.tokensTotales > m.presupuestoTokens
    ) {
      return { valido: false, motivo: "misión marcada completada superando presupuestoTokens" };
    }
    if (m.agentes.some((a) => a.estado !== "aprobado")) {
      return { valido: false, motivo: "misión marcada completada con agentes no aprobados" };
    }
  }

  const { reciboSha256: _ign, ...sinSello } = m as MisionEnjambreEstudio;
  const esperado = calcularSelloReciboMision(sinSello);
  const ok = timingSafeEqual(Buffer.from(esperado, "hex"), Buffer.from(recibo, "hex"));
  return ok ? { valido: true } : { valido: false, motivo: "reciboSha256 de misión alterado" };
}

/** Respaldo determinista local (sin red ni cuota de API) para pruebas y modo local. */
async function ejecutorAgenteLocalDeterminista(
  ctx: ContextoEjecucionAgenteEnjambre,
): Promise<ResultadoEjecucionAgenteEnjambre> {
  if (ctx.signal.aborted) {
    return { ok: false, resumen: "cancelado por AbortSignal", tokens: 0 };
  }
  if (ctx.agente.rol === "verificador") {
    const okEntregas = ctx.entregasPrevias.length > 0;
    return {
      ok: okEntregas,
      aprobada: okEntregas,
      hallazgos: okEntregas ? [] : ["no se recibieron entregas de agentes constructores"],
      resumen: okEntregas
        ? `[approved] Verificación cruzada (${ctx.agente.casa}) en ronda ${ctx.ronda}: ${ctx.entregasPrevias.length} entregas auditadas sin hallazgos.`
        : "[fix] Sin entregas verificables.",
      tokens: 90,
    };
  }
  const ambito = ctx.agente.propiedadExclusiva.join(", ");
  const sufFix = ctx.hallazgosFix.length > 0 ? ` tras corregir ${ctx.hallazgosFix.length} hallazgo(s)` : "";
  return {
    ok: true,
    resumen: `[ready] ${ctx.agente.rol} (${ctx.agente.casa}) completó su ámbito [${ambito}] para «${ctx.objetivo.slice(0, 80)}»${sufFix}.`,
    tokens: 140,
  };
}

function correrConAbort<T>(
  fn: () => Promise<T>,
  signal: AbortSignal,
): Promise<{ readonly valor?: T; readonly abortado?: true; readonly error?: unknown }> {
  if (signal.aborted) return Promise.resolve({ abortado: true });
  return new Promise((resolve) => {
    let terminado = false;
    const fin = (r: { readonly valor?: T; readonly abortado?: true; readonly error?: unknown }) => {
      if (terminado) return;
      terminado = true;
      signal.removeEventListener("abort", alAbortar);
      resolve(r);
    };
    const alAbortar = () => fin({ abortado: true });
    signal.addEventListener("abort", alAbortar, { once: true });

    Promise.resolve()
      .then(fn)
      .then((valor) => (signal.aborted ? fin({ abortado: true }) : fin({ valor })))
      .catch((error) => (signal.aborted ? fin({ abortado: true }) : fin({ error })));
  });
}

// =====================================================================================================================
// 3. Orquestador Nativo del Enjambre (`OrquestadorEnjambreEstudio`)
// =====================================================================================================================

interface EstadoInternoMision {
  mision: MisionEnjambreEstudio;
  readonly ac: AbortController;
  motivoAborto: "cancelada-usuario" | "timeout" | "direct-law" | null;
}

export class OrquestadorEnjambreEstudio {
  private readonly ejecutor: EjecutorAgenteEnjambre;
  private readonly estaDirectLawActiva: () => boolean;
  private readonly onEvento?: (evento: EventoEnjambreEstudio) => void;
  private readonly ahora: () => Date;
  private readonly maxHistorial: number;
  private readonly misiones = new Map<string, EstadoInternoMision>();

  constructor(opciones: OpcionesOrquestadorEnjambre = {}) {
    this.ejecutor = opciones.ejecutorAgente ?? ejecutorAgenteLocalDeterminista;
    this.estaDirectLawActiva = opciones.estaDirectLawActiva ?? (() => false);
    this.onEvento = opciones.onEvento;
    this.ahora = opciones.ahora ?? (() => new Date());
    this.maxHistorial = Math.max(8, Math.min(512, Math.floor(opciones.maxMisionesHistorial ?? MAX_MISIONES_HISTORIAL_ENJAMBRE)));
  }

  /**
   * Inicia una misión de enjambre en segundo plano devolviendo inmediatamente su `misionId`, estado inicial y promesa `completada`.
   * Rechaza síncronamente (fail-closed) si `Direct Law` está activa, si hay colisión de propiedad exclusiva o violación multi-casa.
   */
  iniciarMisionAsync(solicitud: SolicitudMisionEnjambre): {
    readonly misionId: string;
    readonly misionInicial: MisionEnjambreEstudio;
    readonly completada: Promise<MisionEnjambreEstudio>;
  } {
    if (
      !solicitud ||
      typeof solicitud !== "object" ||
      Array.isArray(solicitud) ||
      Object.getOwnPropertySymbols(solicitud).length > 0 ||
      Object.getOwnPropertyNames(solicitud).some((k) => CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) ||
      (solicitud.asignacionPersonalizada !== undefined && contieneClavesPrototipoOSimbolos(solicitud.asignacionPersonalizada))
    ) {
      throw new Error("solicitud de misión de enjambre inválida o con claves de prototipo");
    }

    if (this.estaDirectLawActiva()) {
      throw new Error("Direct Law activa: lanzamiento de enjambre multi-casa bloqueado");
    }

    const activasAhora = [...this.misiones.values()].filter(
      (r) => r.mision.estado === "ejecutando" || r.mision.estado === "verificando",
    ).length;
    if (activasAhora >= MAX_MISIONES_CONCURRENTES_ENJAMBRE) {
      throw new Error(`límite de misiones concurrentes alcanzado (${MAX_MISIONES_CONCURRENTES_ENJAMBRE})`);
    }

    if (typeof solicitud.propietarioId !== "string" || !RE_PROPIETARIO_ENJAMBRE.test(solicitud.propietarioId)) {
      throw new Error("propietarioId inválido (debe cumplir ^[A-Za-z0-9._:-]{1,64}$)");
    }

    const objetivo = redactarTextoEnjambre(String(solicitud.objetivo ?? ""))
      .replace(/[\r\n]+/g, " ")
      .trim()
      .slice(0, 1000);
    if (objetivo.length < 3) {
      throw new Error("objetivo de misión debe tener al menos 3 caracteres");
    }

    const numAgentes = solicitud.numAgentes ?? 3;
    if (numAgentes !== 2 && numAgentes !== 3 && numAgentes !== 4) {
      throw new Error(`numAgentes debe ser 2, 3 o 4 (recibido: ${String(numAgentes)})`);
    }

    const presupuestoTokens = solicitud.presupuestoTokens ?? PRESUPUESTO_TOKENS_ENJAMBRE_DEFECTO;
    if (!Number.isInteger(presupuestoTokens) || presupuestoTokens < 256 || presupuestoTokens > 200_000) {
      throw new Error(`presupuestoTokens inválido (256..200000): ${String(presupuestoTokens)}`);
    }

    const timeoutMs = solicitud.timeoutMs ?? TIMEOUT_MISION_ENJAMBRE_DEFECTO_MS;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 300_000) {
      throw new Error(`timeoutMs inválido (100..300000): ${String(timeoutMs)}`);
    }

    const maxRondas = solicitud.maxRondasCorreccion ?? MAX_RONDAS_CORRECCION_ENJAMBRE;
    if (maxRondas !== 0 && maxRondas !== 1) {
      throw new Error(`maxRondasCorreccion debe ser 0 o 1 (recibido: ${String(maxRondas)})`);
    }

    const specs = solicitud.asignacionPersonalizada
      ? solicitud.asignacionPersonalizada.map((a) => ({
          id: String(a.id),
          rol: a.rol,
          casa: a.casa,
          propiedadExclusiva: [...a.propiedadExclusiva],
        }))
      : [...descomponerMisionEnAgentes(numAgentes)];

    const valMulti = validarHeterogeneidadMultiCasa(specs);
    if (!valMulti.valido) {
      throw new Error(valMulti.motivo ?? "violación de heterogeneidad multi-casa");
    }
    const valDisj = verificarDisjuncionPropiedad(specs);
    if (!valDisj.valido) {
      throw new Error(valDisj.motivo ?? "colisión de propiedad exclusiva entre agentes");
    }

    const misionId = `mis-${randomBytes(6).toString("hex")}`;
    const iniciadaEn = this.ahora().toISOString();
    const ac = new AbortController();

    const agentesIniciales: AgenteMisionEnjambre[] = specs.map((s) => ({
      id: s.id,
      rol: s.rol,
      casa: s.casa,
      estado: "pendiente",
      propiedadExclusiva: Object.freeze([...s.propiedadExclusiva]),
      duracionMs: 0,
      tokens: 0,
    }));

    const misionInicial: MisionEnjambreEstudio = {
      version: 1,
      id: misionId,
      objetivo,
      propietarioId: solicitud.propietarioId,
      estado: "ejecutando",
      usarMotoresReales: solicitud.usarMotoresReales === true,
      agentes: agentesIniciales,
      mensajes: [],
      rondasCorreccion: 0,
      tokensTotales: 0,
      presupuestoTokens,
      iniciadaEn,
    };

    // Evicción FIFO de misiones finalizadas si se excede el techo de historial
    if (this.misiones.size >= this.maxHistorial) {
      for (const [k, v] of this.misiones) {
        if (v.mision.estado !== "ejecutando" && v.mision.estado !== "verificando") {
          this.misiones.delete(k);
          break;
        }
      }
    }

    const registro: EstadoInternoMision = { mision: misionInicial, ac, motivoAborto: null };
    this.misiones.set(misionId, registro);

    const completada = this.ejecutarCicloMision(registro, specs, {
      timeoutMs,
      maxRondas,
      signalExterno: solicitud.signal,
    });

    return { misionId, misionInicial, completada };
  }

  /** Lanza una misión multi-casa y espera hasta su finalización y sellado `reciboSha256`. */
  async lanzarMision(solicitud: SolicitudMisionEnjambre): Promise<MisionEnjambreEstudio> {
    const { completada } = this.iniciarMisionAsync(solicitud);
    return await completada;
  }

  /** Cancela en vuelo una misión activa vía `AbortSignal` real (solo propietario o `admin`). */
  cancelarMision(
    misionId: string,
    actor: ActorEnjambre,
  ): { readonly ok: boolean; readonly mision?: MisionEnjambreEstudio; readonly motivo: string } {
    if (!actor || typeof actor.id !== "string" || !RE_PROPIETARIO_ENJAMBRE.test(actor.id)) {
      return { ok: false, motivo: "actor inválido para cancelar misión" };
    }
    const reg = this.misiones.get(misionId);
    if (!reg) {
      return { ok: false, motivo: `misión «${misionId}» no encontrada` };
    }
    if (actor.rol !== "admin" && (actor.rol === "invitado" || reg.mision.propietarioId !== actor.id)) {
      return { ok: false, motivo: "prohibido cancelar una misión ajena o con rol invitado" };
    }
    if (reg.mision.estado !== "ejecutando" && reg.mision.estado !== "verificando") {
      return { ok: true, mision: reg.mision, motivo: `la misión ya estaba finalizada (${reg.mision.estado})` };
    }
    reg.motivoAborto = "cancelada-usuario";
    if (!reg.ac.signal.aborted) {
      reg.ac.abort(new Error("cancelada-usuario"));
    }
    return { ok: true, mision: reg.mision, motivo: "señal de cancelación enviada al enjambre" };
  }

  /** Lista misiones respetando aislamiento estricto: `admin` ve todas; `miembro`/`invitado` solo las propias. */
  listarMisionesPara(actor: ActorEnjambre): readonly MisionEnjambreEstudio[] {
    if (!actor || typeof actor.id !== "string" || !RE_PROPIETARIO_ENJAMBRE.test(actor.id)) {
      return [];
    }
    const lista = [...this.misiones.values()].map((r) => r.mision);
    const filtradas = actor.rol === "admin"
      ? lista
      : lista.filter((m) => m.propietarioId === actor.id);
    return filtradas.reverse();
  }

  obtenerMisionPara(misionId: string, actor: ActorEnjambre): MisionEnjambreEstudio | null {
    if (!actor || typeof actor.id !== "string" || !RE_PROPIETARIO_ENJAMBRE.test(actor.id)) {
      return null;
    }
    const reg = this.misiones.get(misionId);
    if (!reg) return null;
    if (actor.rol === "admin" || reg.mision.propietarioId === actor.id) {
      return reg.mision;
    }
    return null;
  }

  private emitir(evento: EventoEnjambreEstudio): void {
    if (!this.onEvento) return;
    try {
      this.onEvento(evento);
    } catch {
      // Aislar fallos de consumidores SSE/UI
    }
  }

  private async ejecutarCicloMision(
    registro: EstadoInternoMision,
    specs: readonly EspecificacionAgenteEnjambre[],
    params: { readonly timeoutMs: number; readonly maxRondas: 0 | 1; readonly signalExterno?: AbortSignal },
  ): Promise<MisionEnjambreEstudio> {
    const { ac } = registro;
    const alAbortarExterno = () => {
      if (!registro.motivoAborto) registro.motivoAborto = "cancelada-usuario";
      if (!ac.signal.aborted) ac.abort(params.signalExterno?.reason ?? new Error("cancelada-externo"));
    };
    if (params.signalExterno) {
      if (params.signalExterno.aborted) {
        alAbortarExterno();
      } else {
        params.signalExterno.addEventListener("abort", alAbortarExterno, { once: true });
      }
    }
    const timerTimeout = setTimeout(() => {
      if (!registro.motivoAborto) registro.motivoAborto = "timeout";
      if (!ac.signal.aborted) ac.abort(new Error("timeout"));
    }, params.timeoutMs);

    const mensajes: MensajeTableroEnjambre[] = [];
    const estadoAgentes = new Map<string, AgenteMisionEnjambre>(
      registro.mision.agentes.map((a) => [a.id, a]),
    );
    let tokensTotales = 0;
    let rondasCorreccion = 0;
    let verificacionCruzada: VerificacionCruzadaEnjambre | undefined;

    const sincronizarSnapshot = (estado: EstadoMisionEnjambre, final?: { readonly motivoCierre: string }): MisionEnjambreEstudio => {
      const base: Omit<MisionEnjambreEstudio, "reciboSha256"> = {
        version: 1,
        id: registro.mision.id,
        objetivo: registro.mision.objetivo,
        propietarioId: registro.mision.propietarioId,
        estado,
        usarMotoresReales: registro.mision.usarMotoresReales,
        agentes: specs.map((s) => estadoAgentes.get(s.id)!),
        mensajes: [...mensajes],
        rondasCorreccion,
        ...(verificacionCruzada ? { verificacionCruzada } : {}),
        tokensTotales,
        presupuestoTokens: registro.mision.presupuestoTokens,
        iniciadaEn: registro.mision.iniciadaEn,
        ...(final ? { finalizadaEn: this.ahora().toISOString(), motivoCierre: redactarTextoEnjambre(final.motivoCierre) } : {}),
      };
      const mision: MisionEnjambreEstudio = final
        ? { ...base, reciboSha256: calcularSelloReciboMision(base) }
        : base;
      registro.mision = mision;
      return mision;
    };

    const publicarMensaje = (agente: string, tipo: TipoMensajeEnjambre, textoCrudo: string): MensajeTableroEnjambre => {
      const msg: MensajeTableroEnjambre = {
        seq: mensajes.length + 1,
        agente,
        tipo,
        texto: redactarTextoEnjambre(textoCrudo).slice(0, 600),
        en: this.ahora().toISOString(),
      };
      mensajes.push(msg);
      sincronizarSnapshot(registro.mision.estado);
      this.emitir({
        tipo: "enjambre-mensaje",
        misionId: registro.mision.id,
        propietarioId: registro.mision.propietarioId,
        en: msg.en,
        datos: { mensaje: msg },
      });
      return msg;
    };

    const actualizarAgente = (id: string, patch: Partial<AgenteMisionEnjambre>): void => {
      const prev = estadoAgentes.get(id)!;
      const next: AgenteMisionEnjambre = {
        ...prev,
        ...patch,
        ...(patch.resumenSalida !== undefined ? { resumenSalida: redactarTextoEnjambre(patch.resumenSalida).slice(0, 500) } : {}),
      };
      estadoAgentes.set(id, next);
      sincronizarSnapshot(registro.mision.estado);
      this.emitir({
        tipo: "enjambre-agente",
        misionId: registro.mision.id,
        propietarioId: registro.mision.propietarioId,
        en: this.ahora().toISOString(),
        datos: { agente: next },
      });
    };

    const finalizar = (estado: "completada" | "cancelada" | "fallida", motivoCierre: string): MisionEnjambreEstudio => {
      if (estado === "cancelada") {
        for (const s of specs) {
          const cur = estadoAgentes.get(s.id)!;
          if (cur.estado === "pendiente" || cur.estado === "trabajando" || cur.estado === "verificando") {
            actualizarAgente(s.id, { estado: "cancelado" });
          }
        }
      }
      const mFinal = sincronizarSnapshot(estado, { motivoCierre });
      this.emitir({
        tipo: "enjambre-fin",
        misionId: mFinal.id,
        propietarioId: mFinal.propietarioId,
        en: mFinal.finalizadaEn!,
        datos: {
          estado: mFinal.estado,
          reciboSha256: mFinal.reciboSha256,
          tokensTotales: mFinal.tokensTotales,
          rondasCorreccion: mFinal.rondasCorreccion,
          motivoCierre: mFinal.motivoCierre,
        },
      });
      return mFinal;
    };

    const comprobarAbortoODirectLaw = (): MisionEnjambreEstudio | null => {
      if (this.estaDirectLawActiva()) {
        registro.motivoAborto = "direct-law";
        if (!ac.signal.aborted) ac.abort(new Error("direct-law"));
        publicarMensaje("coordinador", "cancelacion", "Direct Law activada: enjambre detenido de inmediato.");
        return finalizar("cancelada", "Direct Law activa durante la ejecución del enjambre");
      }
      if (ac.signal.aborted) {
        if (registro.motivoAborto === "timeout") {
          publicarMensaje("coordinador", "error", `Timeout global alcanzado (${params.timeoutMs} ms): subagentes abortados.`);
          return finalizar("fallida", `timeout de misión agotado (${params.timeoutMs} ms)`);
        }
        publicarMensaje("coordinador", "cancelacion", "Misión cancelada vía AbortSignal; todos los subagentes detenidos.");
        return finalizar("cancelada", "misión cancelada por el operador");
      }
      return null;
    };

    try {
      const autores = specs.filter((s) => s.rol !== "verificador");
      const verificador = specs.find((s) => s.rol === "verificador")!;

      this.emitir({
        tipo: "enjambre-inicio",
        misionId: registro.mision.id,
        propietarioId: registro.mision.propietarioId,
        en: registro.mision.iniciadaEn,
        datos: {
          objetivo: registro.mision.objetivo,
          agentes: registro.mision.agentes,
          casaVerificador: verificador.casa,
        },
      });

      publicarMensaje(
        "coordinador",
        "plan",
        `Misión iniciada con ${specs.length} agentes heterogéneos (${autores.map((a) => `${a.id}:${a.casa}`).join(", ")} → verificador ${verificador.id}:${verificador.casa}).`,
      );

      let hallazgosFix: readonly string[] = [];
      let ronda = 1;

      while (true) {
        const cortePre = comprobarAbortoODirectLaw();
        if (cortePre) return cortePre;

        // 1. Ejecutar todos los agentes autores/constructores en PARALELO con propiedad exclusiva disjunta
        registro.mision = { ...registro.mision, estado: "ejecutando" };
        for (const a of autores) actualizarAgente(a.id, { estado: "trabajando" });

        const entregasRonda: Array<{
          readonly agenteId: string;
          readonly rol: RolAgenteEnjambre;
          readonly casa: CasaEnjambre;
          readonly ok: boolean;
          readonly resumen: string;
        }> = [];

        const resultadosAutores = await Promise.all(
          autores.map(async (spec) => {
            const tAg = Date.now();
            const wrap = await correrConAbort(
              async () =>
                await this.ejecutor({
                  misionId: registro.mision.id,
                  objetivo: registro.mision.objetivo,
                  agente: spec,
                  ronda,
                  usarMotoresReales: registro.mision.usarMotoresReales,
                  hallazgosFix,
                  entregasPrevias: [],
                  signal: ac.signal,
                }),
              ac.signal,
            );
            const dur = Date.now() - tAg;
            if (wrap.abortado) {
              actualizarAgente(spec.id, { estado: "cancelado", duracionMs: estadoAgentes.get(spec.id)!.duracionMs + dur });
              return { spec, ok: false, abortado: true, resumen: "cancelado", tokens: 0 };
            }
            if (wrap.error !== undefined) {
              const errTxt = redactarTextoEnjambre(wrap.error instanceof Error ? wrap.error.message : String(wrap.error));
              const toks = estimarTokensTexto(errTxt);
              tokensTotales += toks;
              actualizarAgente(spec.id, {
                estado: "fallido",
                duracionMs: estadoAgentes.get(spec.id)!.duracionMs + dur,
                tokens: estadoAgentes.get(spec.id)!.tokens + toks,
                resumenSalida: errTxt,
              });
              publicarMensaje(spec.id, "error", `Error en ronda ${ronda}: ${errTxt}`);
              return { spec, ok: false, abortado: false, resumen: errTxt, tokens: toks };
            }
            const res = wrap.valor!;
            const resumenLimpio = redactarTextoEnjambre(res.resumen);
            const toks = typeof res.tokens === "number" && Number.isFinite(res.tokens) && res.tokens >= 0
              ? Math.ceil(res.tokens)
              : estimarTokensTexto(resumenLimpio);
            tokensTotales += toks;
            actualizarAgente(spec.id, {
              estado: res.ok ? "verificando" : "fallido",
              duracionMs: estadoAgentes.get(spec.id)!.duracionMs + dur,
              tokens: estadoAgentes.get(spec.id)!.tokens + toks,
              resumenSalida: resumenLimpio,
            });
            publicarMensaje(spec.id, res.ok ? "entrega" : "error", resumenLimpio);
            return { spec, ok: res.ok, abortado: false, resumen: resumenLimpio, tokens: toks };
          }),
        );

        const cortePostAut = comprobarAbortoODirectLaw();
        if (cortePostAut) return cortePostAut;

        if (tokensTotales > registro.mision.presupuestoTokens) {
          publicarMensaje("coordinador", "error", `Presupuesto de tokens agotado (${tokensTotales}/${registro.mision.presupuestoTokens}).`);
          return finalizar("fallida", `presupuesto de tokens superado (${tokensTotales}/${registro.mision.presupuestoTokens})`);
        }

        const autorFallido = resultadosAutores.find((r) => !r.ok);
        if (autorFallido) {
          return finalizar("fallida", `agente «${autorFallido.spec.id}» falló en ronda ${ronda}: ${autorFallido.resumen}`);
        }

        for (const r of resultadosAutores) {
          entregasRonda.push({
            agenteId: r.spec.id,
            rol: r.spec.rol,
            casa: r.spec.casa,
            ok: r.ok,
            resumen: r.resumen,
          });
        }

        // 2. Verificación Cruzada Multi-Casa (`casaVerificador !== casa de cualquier constructor`)
        registro.mision = { ...registro.mision, estado: "verificando" };
        actualizarAgente(verificador.id, { estado: "verificando" });

        const tVer = Date.now();
        const wrapVer = await correrConAbort(
          async () =>
            await this.ejecutor({
              misionId: registro.mision.id,
              objetivo: registro.mision.objetivo,
              agente: verificador,
              ronda,
              usarMotoresReales: registro.mision.usarMotoresReales,
              hallazgosFix: [],
              entregasPrevias: entregasRonda.map((e) => ({
                agenteId: e.agenteId,
                rol: e.rol,
                casa: e.casa,
                resumen: e.resumen,
              })),
              signal: ac.signal,
            }),
          ac.signal,
        );
        const durVer = Date.now() - tVer;

        const cortePostVer = comprobarAbortoODirectLaw();
        if (cortePostVer) return cortePostVer;

        if (wrapVer.abortado) {
          actualizarAgente(verificador.id, { estado: "cancelado", duracionMs: estadoAgentes.get(verificador.id)!.duracionMs + durVer });
          return finalizar("cancelada", "verificación cancelada por AbortSignal");
        }
        if (wrapVer.error !== undefined) {
          const errV = redactarTextoEnjambre(wrapVer.error instanceof Error ? wrapVer.error.message : String(wrapVer.error));
          actualizarAgente(verificador.id, { estado: "fallido", duracionMs: estadoAgentes.get(verificador.id)!.duracionMs + durVer, resumenSalida: errV });
          publicarMensaje(verificador.id, "error", `Error en verificador: ${errV}`);
          return finalizar("fallida", `verificador falló: ${errV}`);
        }

        const resVer = wrapVer.valor!;
        const hallazgosLimpios = (resVer.hallazgos ?? [])
          .map((h) => redactarTextoEnjambre(String(h)).trim().slice(0, 240))
          .filter(Boolean);
        // Jamás se aprueba una misión si existen hallazgos abiertos
        const aprobada = resVer.aprobada === true && resVer.ok !== false && hallazgosLimpios.length === 0;
        const resumenVer = redactarTextoEnjambre(resVer.resumen);
        const toksVer = typeof resVer.tokens === "number" && Number.isFinite(resVer.tokens) && resVer.tokens >= 0
          ? Math.ceil(resVer.tokens)
          : estimarTokensTexto(resumenVer);
        tokensTotales += toksVer;

        verificacionCruzada = {
          casaVerificador: verificador.casa,
          aprobada,
          ronda,
          hallazgos: hallazgosLimpios,
        };

        if (tokensTotales > registro.mision.presupuestoTokens) {
          actualizarAgente(verificador.id, {
            estado: "fallido",
            duracionMs: estadoAgentes.get(verificador.id)!.duracionMs + durVer,
            tokens: estadoAgentes.get(verificador.id)!.tokens + toksVer,
            resumenSalida: resumenVer,
          });
          for (const a of autores) actualizarAgente(a.id, { estado: "fallido" });
          publicarMensaje("coordinador", "error", `Presupuesto de tokens agotado en verificación (${tokensTotales}/${registro.mision.presupuestoTokens}).`);
          return finalizar("fallida", `presupuesto de tokens superado en verificación (${tokensTotales}/${registro.mision.presupuestoTokens})`);
        }

        actualizarAgente(verificador.id, {
          estado: aprobada ? "aprobado" : "requiere-fix",
          duracionMs: estadoAgentes.get(verificador.id)!.duracionMs + durVer,
          tokens: estadoAgentes.get(verificador.id)!.tokens + toksVer,
          resumenSalida: resumenVer,
        });

        this.emitir({
          tipo: "enjambre-verificacion",
          misionId: registro.mision.id,
          propietarioId: registro.mision.propietarioId,
          en: this.ahora().toISOString(),
          datos: { verificacionCruzada },
        });

        if (aprobada) {
          for (const a of autores) actualizarAgente(a.id, { estado: "aprobado" });
          publicarMensaje(verificador.id, "aprobado", resumenVer || "[approved] Verificación cruzada multi-casa superada.");
          return finalizar("completada", `verificación cruzada multi-casa (${verificador.casa}) aprobada en ronda ${ronda}`);
        }

        for (const a of autores) actualizarAgente(a.id, { estado: "requiere-fix" });
        publicarMensaje(
          verificador.id,
          "fix",
          resumenVer || `[fix] ${hallazgosLimpios.join("; ") || "hallazgos detectados en auditoría"}`,
        );

        if (rondasCorreccion >= params.maxRondas) {
          return finalizar(
            "fallida",
            `verificación cruzada rechazó tras agotar ${params.maxRondas} ronda(s) de corrección: ${hallazgosLimpios.join("; ") || resumenVer}`,
          );
        }

        if (tokensTotales >= registro.mision.presupuestoTokens) {
          return finalizar("fallida", `presupuesto de tokens insuficiente para ronda de corrección (${tokensTotales}/${registro.mision.presupuestoTokens})`);
        }

        rondasCorreccion += 1;
        ronda += 1;
        hallazgosFix = hallazgosLimpios.length > 0 ? hallazgosLimpios : [resumenVer || "corregir hallazgos de auditoría"];
      }
    } finally {
      clearTimeout(timerTimeout);
      params.signalExterno?.removeEventListener("abort", alAbortarExterno);
    }
  }
}
