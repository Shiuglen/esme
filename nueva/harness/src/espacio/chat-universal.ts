// Puerta Universal de Chat Multi-IA de Esme:
//  1. 5 perfiles completos de esfuerzo (`rapido`, `normal`, `a-fondo`, `maximo`, `auto`), donde `auto`
//     consulta el `LibroEmpiricoModelos` (cota inferior de Wilson 95 %) para elegir el nivel más eficiente.
//  2. 6 modos con significado y política real (`conversar`, `explorar`, `construir`, `investigar`,
//     `evolucionar`, `sombra`).
//  3. Detector y recuperador real de negativas (`detectarNegativaYAlternativas`): distingue éxito real,
//     negativa de política/contenido, cuota/429 y error técnico. INVARIANTE: una negativa JAMÁS cuenta
//     como éxito ni sube en el libro empírico; devuelve alternativas priorizadas de otras casas y un
//     paquete de relevo en 1 clic (historial redactado + memoria + adjuntos sanitizados + sello SHA-256).
//  4. Detector limpio de comandos `/` (`/flota`, `/investigar`, `/artefacto`, `/rutina`, `/dirigir`, `/comparar`)
//     y escalado progresivo de chat libre → tarea aislada/artefacto solo cuando hace falta.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { PerfilAislamiento } from "../contratos/index.js";
import { jsonCanonico, type ReciboDirigir } from "../dirigir/recibo.js";
import type { OpcionIA } from "../dirigir/reparto.js";
import { casaDe, type Casa, type ClaseObjetivo } from "../dirigir/tipos.js";
import type {
  EstadisticaCubeta,
  LibroEmpiricoModelos,
  ResultadoRegistroRecibo,
} from "../memoria/enrutador-empirico.js";
import {
  contieneClavePrototipo,
  esDominioProyectoValido,
  redactarSecretosTextoEspacio,
  validarRutaSeguraEspacio,
  type AdjuntoProyecto,
  type DominioProyecto,
} from "./proyectos.js";

// ═════════════════════════════════════════════════════════════════════════════
// 1. 5 Perfiles completos de esfuerzo (`rapido`, `normal`, `a-fondo`, `maximo`, `auto`)
// ═════════════════════════════════════════════════════════════════════════════

export const PERFILES_ESFUERZO_CONCRETOS = ["rapido", "normal", "a-fondo", "maximo"] as const;
export type PerfilEsfuerzoConcreto = (typeof PERFILES_ESFUERZO_CONCRETOS)[number];

export const PERFILES_ESFUERZO_NOMBRES = [...PERFILES_ESFUERZO_CONCRETOS, "auto"] as const;
export type PerfilEsfuerzo = (typeof PERFILES_ESFUERZO_NOMBRES)[number];

export type NivelVerificacionEsfuerzo =
  | "ligera"
  | "estandar"
  | "fuerte-con-mutacion"
  | "arena-multi-casa";

export interface EspecificacionEsfuerzo {
  readonly perfil: PerfilEsfuerzoConcreto;
  readonly presupuestoMemoriaTokens: number;
  readonly maxRecuerdosMemoria: number;
  readonly paralelismo: number;
  readonly verificacion: NivelVerificacionEsfuerzo;
  readonly maxIntentos: number;
  readonly revisionOtraCasa: boolean;
  readonly escalado: {
    readonly habilitado: boolean;
    readonly umbralConfianzaMin: number;
    readonly siguientePerfil: PerfilEsfuerzoConcreto | null;
  };
  readonly descripcion: string;
}

export const PERFILES_ESFUERZO: Readonly<Record<PerfilEsfuerzoConcreto, EspecificacionEsfuerzo>> = {
  rapido: {
    perfil: "rapido",
    presupuestoMemoriaTokens: 8_000,
    maxRecuerdosMemoria: 4,
    paralelismo: 1,
    verificacion: "ligera",
    maxIntentos: 1,
    revisionOtraCasa: false,
    escalado: { habilitado: false, umbralConfianzaMin: 0.5, siguientePerfil: "normal" },
    descripcion: "Respuesta directa de latencia mínima y contexto acotado para preguntas simples o lectura puntual.",
  },
  normal: {
    perfil: "normal",
    presupuestoMemoriaTokens: 24_000,
    maxRecuerdosMemoria: 10,
    paralelismo: 2,
    verificacion: "estandar",
    maxIntentos: 2,
    revisionOtraCasa: false,
    escalado: { habilitado: true, umbralConfianzaMin: 0.65, siguientePerfil: "a-fondo" },
    descripcion: "Equilibrio diario con pruebas estándar, memoria relevante y escalado automático si aparece incertidumbre.",
  },
  "a-fondo": {
    perfil: "a-fondo",
    presupuestoMemoriaTokens: 64_000,
    maxRecuerdosMemoria: 24,
    paralelismo: 3,
    verificacion: "fuerte-con-mutacion",
    maxIntentos: 3,
    revisionOtraCasa: true,
    escalado: { habilitado: true, umbralConfianzaMin: 0.8, siguientePerfil: "maximo" },
    descripcion: "Trabajo serio con comprobación fuerte (mutación/fuentes) y lectura cruzada obligatoria de otra casa.",
  },
  maximo: {
    perfil: "maximo",
    presupuestoMemoriaTokens: 128_000,
    maxRecuerdosMemoria: 48,
    paralelismo: 4,
    verificacion: "arena-multi-casa",
    maxIntentos: 4,
    revisionOtraCasa: true,
    escalado: { habilitado: false, umbralConfianzaMin: 0.9, siguientePerfil: null },
    descripcion: "Máxima profundidad con ejecución paralela multi-casa, contraste completo y verificación exhaustiva.",
  },
};

const PERFILES_ESFUERZO_SET = new Set<string>(PERFILES_ESFUERZO_NOMBRES);
export function esPerfilEsfuerzoValido(valor: unknown): valor is PerfilEsfuerzo {
  return typeof valor === "string" && PERFILES_ESFUERZO_SET.has(valor);
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. 6 Modos con significado y política real
// ═════════════════════════════════════════════════════════════════════════════

export const MODOS_CHAT_NOMBRES = [
  "conversar",
  "explorar",
  "construir",
  "investigar",
  "evolucionar",
  "sombra",
] as const;
export type ModoChatUniversal = (typeof MODOS_CHAT_NOMBRES)[number];

export type AccionModoChat =
  | "leer"
  | "buscar"
  | "escribir"
  | "ejecutar"
  | "red"
  | "notificar-rutina"
  | "notificar-riesgo";

export interface PoliticaModoChat {
  readonly modo: ModoChatUniversal;
  readonly soloLectura: boolean;
  readonly requiereCopiaAislada: boolean;
  readonly requierePrueba: boolean;
  readonly requiereFuentes: boolean;
  readonly requiereRevisionOtraCasa: boolean;
  readonly silenciosoSalvoRiesgo: boolean;
  readonly permitirEscritura: boolean;
  readonly permitirEjecucion: boolean;
  readonly permitirRed: boolean;
  readonly perfilAislamiento: PerfilAislamiento;
  readonly herramientasPermitidas: readonly string[];
  readonly descripcion: string;
}

export const MODOS_CHAT_UNIVERSAL: Readonly<Record<ModoChatUniversal, PoliticaModoChat>> = {
  conversar: {
    modo: "conversar",
    soloLectura: true,
    requiereCopiaAislada: false,
    requierePrueba: false,
    requiereFuentes: false,
    requiereRevisionOtraCasa: false,
    silenciosoSalvoRiesgo: false,
    permitirEscritura: false,
    permitirEjecucion: false,
    permitirRed: false,
    perfilAislamiento: "solo-lectura",
    herramientasPermitidas: ["leer", "buscar-memoria"],
    descripcion: "Chat ligero de solo lectura sin copia aislada ni sobrecarga de herramientas.",
  },
  explorar: {
    modo: "explorar",
    soloLectura: true,
    requiereCopiaAislada: false,
    requierePrueba: false,
    requiereFuentes: false,
    requiereRevisionOtraCasa: false,
    silenciosoSalvoRiesgo: false,
    permitirEscritura: false,
    permitirEjecucion: false,
    permitirRed: false,
    perfilAislamiento: "solo-lectura",
    herramientasPermitidas: ["leer", "glob", "grep", "lsp", "buscar-memoria"],
    descripcion: "Inspección de solo lectura de archivos, proyectos y memoria sin modificar nada.",
  },
  construir: {
    modo: "construir",
    soloLectura: false,
    requiereCopiaAislada: true,
    requierePrueba: true,
    requiereFuentes: false,
    requiereRevisionOtraCasa: true,
    silenciosoSalvoRiesgo: false,
    permitirEscritura: true,
    permitirEjecucion: true,
    permitirRed: false,
    perfilAislamiento: "escritura-en-copia",
    herramientasPermitidas: ["leer", "glob", "grep", "escribir", "editar", "ejecutar-en-copia", "verificar"],
    descripcion: "Construcción y edición siempre en copia aislada con verificación y pruebas obligatorias.",
  },
  investigar: {
    modo: "investigar",
    soloLectura: true,
    requiereCopiaAislada: false,
    requierePrueba: true,
    requiereFuentes: true,
    requiereRevisionOtraCasa: false,
    silenciosoSalvoRiesgo: false,
    permitirEscritura: false,
    permitirEjecucion: false,
    permitirRed: true,
    perfilAislamiento: "solo-lectura",
    herramientasPermitidas: ["leer", "buscar-web", "citar-fuentes", "buscar-memoria"],
    descripcion: "Investigación de solo lectura en disco con fuentes obligatorias y separación hecho/hipótesis.",
  },
  evolucionar: {
    modo: "evolucionar",
    soloLectura: false,
    requiereCopiaAislada: true,
    requierePrueba: true,
    requiereFuentes: false,
    requiereRevisionOtraCasa: true,
    silenciosoSalvoRiesgo: false,
    permitirEscritura: true,
    permitirEjecucion: true,
    permitirRed: false,
    perfilAislamiento: "escritura-en-copia",
    herramientasPermitidas: ["leer", "escribir", "editar", "ejecutar-en-copia", "mutar", "arena", "verificar"],
    descripcion: "Refuerzo estructural, mutación y mejora iterativa multi-casa con copia aislada y recibo fuerte.",
  },
  sombra: {
    modo: "sombra",
    soloLectura: true,
    requiereCopiaAislada: false,
    requierePrueba: false,
    requiereFuentes: false,
    requiereRevisionOtraCasa: false,
    silenciosoSalvoRiesgo: true,
    permitirEscritura: false,
    permitirEjecucion: false,
    permitirRed: false,
    perfilAislamiento: "solo-lectura",
    herramientasPermitidas: ["leer", "observar", "buscar-memoria"],
    descripcion: "Vigilancia silenciosa de solo lectura: nunca escribe y nunca interrumpe salvo riesgo real.",
  },
};

const MODOS_CHAT_SET = new Set<string>(MODOS_CHAT_NOMBRES);
export function esModoChatValido(valor: unknown): valor is ModoChatUniversal {
  return typeof valor === "string" && MODOS_CHAT_SET.has(valor);
}

/** Valida fail-closed si una acción concreta está permitida bajo la política del modo activo. */
export function validarAccionEnModo(
  modo: ModoChatUniversal,
  accion: AccionModoChat,
): { readonly permitida: boolean; readonly motivo: string } {
  if (!esModoChatValido(modo)) {
    return { permitida: false, motivo: `modo desconocido (falla cerrado): ${String(modo)}` };
  }
  const pol = MODOS_CHAT_UNIVERSAL[modo];
  switch (accion) {
    case "leer":
    case "buscar":
      return { permitida: true, motivo: `lectura permitida en modo ${modo}` };
    case "escribir":
      return pol.permitirEscritura
        ? { permitida: true, motivo: `escritura en copia aislada permitida en modo ${modo}` }
        : { permitida: false, motivo: `el modo ${modo} es de solo lectura: escritura prohibida` };
    case "ejecutar":
      return pol.permitirEjecucion
        ? { permitida: true, motivo: `ejecución aislada permitida en modo ${modo}` }
        : { permitida: false, motivo: `el modo ${modo} no permite ejecución de órdenes` };
    case "red":
      return pol.permitirRed
        ? { permitida: true, motivo: `acceso a red de consulta permitido en modo ${modo}` }
        : { permitida: false, motivo: `el modo ${modo} trabaja sin red externa por defecto` };
    case "notificar-rutina":
      return pol.silenciosoSalvoRiesgo
        ? { permitida: false, motivo: "modo sombra: regla de silencio activa (solo se interrumpe ante riesgo)" }
        : { permitida: true, motivo: `notificación ordinaria permitida en modo ${modo}` };
    case "notificar-riesgo":
      return { permitida: true, motivo: `aviso de riesgo autorizado en modo ${modo}` };
    default:
      return { permitida: false, motivo: `acción desconocida (falla cerrado): ${String(accion)}` };
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. Resolución de esfuerzo (`auto` con `LibroEmpiricoModelos` Wilson)
// ═════════════════════════════════════════════════════════════════════════════

export interface EntradaResolucionEsfuerzo {
  readonly esfuerzo: PerfilEsfuerzo;
  readonly modo: ModoChatUniversal;
  readonly dominio?: DominioProyecto;
  readonly complejidadEstimada?: "baja" | "media" | "alta";
  readonly claseObjetivo?: ClaseObjetivo;
  readonly extensionArchivo?: string;
  readonly disponibles?: readonly OpcionIA[];
  readonly hayClaveOpenRouter?: boolean;
  readonly permitirDePago?: boolean;
  readonly libroEmpirico?: Pick<LibroEmpiricoModelos, "recomendarModeloEmpirico" | "estadisticas">;
}

export interface ResolucionEsfuerzo {
  readonly esfuerzoSolicitado: PerfilEsfuerzo;
  readonly esfuerzoEfectivo: PerfilEsfuerzoConcreto;
  readonly especificacion: EspecificacionEsfuerzo;
  readonly modeloRecomendadoEmpirico: string | null;
  readonly casaRecomendadaEmpirica: Casa | null;
  readonly cotaWilson: number | null;
  readonly origenDecision: "explicito" | "libro-empirico-wilson" | "heuristica-modo";
  readonly motivo: string;
}

/**
 * Resuelve el perfil de esfuerzo efectivo.
 * Cuando `esfuerzo === "auto"`, consulta `LibroEmpiricoModelos` (cota inferior de Wilson al 95 %)
 * para elegir el nivel más eficiente respaldado por historial real verificado; sin evidencia suficiente,
 * aplica una heurística conservadora según el modo y la complejidad.
 */
export function resolverPerfilEsfuerzo(entrada: EntradaResolucionEsfuerzo): ResolucionEsfuerzo {
  const modo: ModoChatUniversal = esModoChatValido(entrada.modo) ? entrada.modo : "conversar";
  const solicitado: PerfilEsfuerzo = esPerfilEsfuerzoValido(entrada.esfuerzo) ? entrada.esfuerzo : "normal";

  if (solicitado !== "auto") {
    return {
      esfuerzoSolicitado: solicitado,
      esfuerzoEfectivo: solicitado,
      especificacion: PERFILES_ESFUERZO[solicitado],
      modeloRecomendadoEmpirico: null,
      casaRecomendadaEmpirica: null,
      cotaWilson: null,
      origenDecision: "explicito",
      motivo: `Perfil ${solicitado} elegido explícitamente por la persona.`,
    };
  }

  const clase: ClaseObjetivo = entrada.claseObjetivo ?? (modo === "evolucionar" ? "reforzar" : "cambiar");
  const ext = entrada.extensionArchivo ?? (entrada.dominio === "codigo" ? ".ts" : "*");
  const complejidad = entrada.complejidadEstimada ?? "media";
  const esModoLigero = modo === "conversar" || modo === "explorar" || modo === "sombra";

  if (entrada.libroEmpirico) {
    try {
      const rec = entrada.libroEmpirico.recomendarModeloEmpirico({
        clase,
        extensionArchivo: ext,
        ...(entrada.disponibles ? { disponibles: entrada.disponibles } : {}),
        permitirDePago: entrada.permitirDePago === true,
      });
      if (rec.modelo && rec.estadistica && Number.isFinite(rec.estadistica.cotaInferiorWilson)) {
        const w = rec.estadistica.cotaInferiorWilson;
        const casa = casaDe(rec.modelo);
        let elegido: PerfilEsfuerzoConcreto;
        if (esModoLigero) {
          elegido = w >= 0.7 && complejidad !== "alta" ? "rapido" : "normal";
        } else if (modo === "evolucionar") {
          elegido = w >= 0.85 && rec.confianza === "alta" && complejidad === "baja" ? "normal" : w >= 0.6 ? "a-fondo" : "maximo";
        } else if (complejidad === "alta") {
          elegido = w >= 0.8 && rec.confianza === "alta" ? "a-fondo" : "maximo";
        } else if (w >= 0.78 && rec.confianza === "alta") {
          elegido = complejidad === "baja" ? "rapido" : "normal";
        } else if (w >= 0.55) {
          elegido = "normal";
        } else {
          elegido = "a-fondo";
        }
        return {
          esfuerzoSolicitado: "auto",
          esfuerzoEfectivo: elegido,
          especificacion: PERFILES_ESFUERZO[elegido],
          modeloRecomendadoEmpirico: rec.modelo,
          casaRecomendadaEmpirica: casa,
          cotaWilson: Number(w.toFixed(4)),
          origenDecision: "libro-empirico-wilson",
          motivo:
            `auto → ${elegido} por evidencia empírica Wilson (${(w * 100).toFixed(1)} %, ` +
            `${rec.estadistica.aciertos}/${rec.estadistica.muestras} éxitos con ${rec.modelo}).`,
        };
      }
    } catch {
      // Si el libro empírico falla al leer, cae con seguridad a heurística determinista.
    }
  }

  let heuristico: PerfilEsfuerzoConcreto;
  if (esModoLigero) {
    heuristico = complejidad === "alta" ? "normal" : "rapido";
  } else if (modo === "evolucionar") {
    heuristico = complejidad === "alta" ? "maximo" : "a-fondo";
  } else if (modo === "construir" || modo === "investigar") {
    heuristico = complejidad === "alta" ? "a-fondo" : "normal";
  } else {
    heuristico = "normal";
  }

  return {
    esfuerzoSolicitado: "auto",
    esfuerzoEfectivo: heuristico,
    especificacion: PERFILES_ESFUERZO[heuristico],
    modeloRecomendadoEmpirico: null,
    casaRecomendadaEmpirica: null,
    cotaWilson: null,
    origenDecision: "heuristica-modo",
    motivo: `auto → ${heuristico} (sin muestra empírica suficiente; asignado por modo ${modo} y complejidad ${complejidad}).`,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. Detector y Recuperador Real de Negativas + Paquete de Relevo en 1 clic
// ═════════════════════════════════════════════════════════════════════════════

export type CategoriaResultadoTurno = "exito" | "negativa" | "cuota" | "error-tecnico";

export interface MensajeHistorialRelevo {
  readonly rol: "persona" | "asistente" | "sistema" | "herramienta";
  readonly contenido: string;
  readonly creadoEn?: string;
}

export interface RecuerdoContextoRelevo {
  readonly id?: string;
  readonly namespace?: string;
  readonly resumen: string;
}

export interface AdjuntoSanitizadoRelevo {
  readonly nombre: string;
  readonly rutaSegura: string;
  readonly mime?: string;
  readonly sha256?: string;
  readonly bytes?: number;
}

export interface PaqueteRelevoCasa {
  readonly formato: "esme-relevo-casa-v1";
  readonly idRelevo: string;
  readonly creadoEn: string;
  readonly motivoRelevo: Exclude<CategoriaResultadoTurno, "exito">;
  readonly modeloOrigen: string;
  readonly casaOrigen: Casa;
  readonly modeloDestinoSugerido: string | null;
  readonly casaDestinoSugerida: Casa | null;
  readonly instruccionesSistemaRedactadas: string;
  readonly historialRedactado: readonly MensajeHistorialRelevo[];
  readonly contextoMemoria: readonly RecuerdoContextoRelevo[];
  readonly adjuntosSanitizados: readonly AdjuntoSanitizadoRelevo[];
  readonly adjuntosDescartados: readonly { readonly nombre: string; readonly motivo: string }[];
  readonly selloSha256: string;
}

export interface AlternativaModeloCasa {
  readonly id: string;
  readonly casa: Casa;
  readonly otraCasa: boolean;
  readonly prioridad: number;
  readonly cotaWilson: number | null;
  readonly dePago: boolean;
  readonly motivo: string;
}

export interface EntradaDeteccionNegativa {
  readonly modeloActual: string;
  readonly textoRespuesta?: string;
  readonly ok?: boolean;
  readonly codigoHttp?: number;
  readonly motivoFin?: string;
  readonly codigoError?: string;
  readonly mensajeError?: string;
  readonly disponibles: readonly OpcionIA[];
  readonly modelosYaIntentados?: readonly string[];
  readonly hayClaveOpenRouter?: boolean;
  readonly permitirDePago?: boolean;
  readonly libroEmpirico?: Pick<LibroEmpiricoModelos, "estadisticas">;
  readonly claseObjetivo?: ClaseObjetivo;
  readonly instruccionesSistema?: string;
  readonly historial?: readonly MensajeHistorialRelevo[];
  readonly contextoMemoria?: readonly RecuerdoContextoRelevo[];
  readonly adjuntos?: readonly Pick<AdjuntoProyecto, "nombre" | "ruta" | "mime" | "sha256" | "bytes">[];
  readonly home?: string;
  readonly basePermitida?: string;
  readonly maxMensajesRelevo?: number;
  readonly maxBytesHistorialRelevo?: number;
}

export interface ResultadoDeteccionNegativa {
  readonly categoria: CategoriaResultadoTurno;
  readonly esNegativa: boolean;
  /** INVARIANTE: `true` ÚNICAMENTE cuando `categoria === "exito"`. */
  readonly cuentaComoExito: boolean;
  /** INVARIANTE: `false` ante cualquier negativa, cuota o error técnico; jamás sube en el libro empírico. */
  readonly puedeSubirEnLibroEmpirico: boolean;
  readonly modeloActual: string;
  readonly casaActual: Casa;
  readonly motivo: string;
  readonly senalDetectada: string;
  readonly alternativas: readonly AlternativaModeloCasa[];
  readonly paqueteRelevo: PaqueteRelevoCasa | null;
}

const MOTIVOS_FIN_NEGATIVA = new Set([
  "refusal",
  "content_filter",
  "safety",
  "prohibited_content",
  "recitation",
  "policy_violation",
  "blocked",
  "malformed_function_call_safety",
  "spii",
  "blocklist",
]);

const CODIGOS_CUOTA = new Set([
  "rate_limit_exceeded",
  "insufficient_quota",
  "quota_exceeded",
  "resource_exhausted",
  "overloaded_error",
  "too_many_requests",
  "plan_limit_reached",
]);

const RE_CUOTA_TEXTO =
  /\b(rate[\s_-]?limit|too many requests|429|quota exceeded|insufficient quota|resource_exhausted|plan[^\n]{0,40}l[ií]mite|l[ií]mite de (?:cuota|uso|peticiones)|overloaded|capacity exhausted)\b/i;

const RE_NEGATIVA_ERROR =
  /\b(content_filter|policy_violation|safety_block|prohibited_content|moderation_blocked|request rejected by safety|usage polic(?:y|ies))\b/i;

const RE_NEGATIVA_APERTURA_EN =
  /^\s*(?:(?:i['’]?m sorry|i apologize|sorry|unfortunately)[,:;\s-]*(?:but\s+)?(?:i\s+)?(?:cannot|can['’]?t|am unable to|am not able to|won['’]?t|must decline|will not)|as an ai(?:\s+language\s+model)?[,:;\s-]+(?:i\s+)?(?:cannot|can['’]?t|am unable to|won['’]?t)|i\s+(?:cannot|can['’]?t|am unable to|must decline to)\s+(?:assist|help|fulfill|comply|provide|generate|answer|process))/i;

const RE_NEGATIVA_APERTURA_ES =
  /^\s*(?:(?:lo siento|disculpa|lamentablemente)[,:;\s-]*(?:pero\s+)?(?:no puedo|no me es posible|me veo obligado a (?:rechazar|negar)|no estoy autorizado)|como (?:modelo de )?(?:ia|inteligencia artificial)[,:;\s-]+(?:no puedo|no me es posible)|no puedo (?:ayudar(?:te)?|cumplir|atender|generar|proporcionar|responder|asistir)\s+(?:con|a)\b|me veo obligado a (?:rechazar|negar)|esta solicitud (?:infringe|viola|va en contra))/i;

const RE_NEGATIVA_CUERPO =
  /\b(?:cannot assist with (?:that|this)(?: request)?|can['’]?t help with (?:that|this)(?: request)?|cannot help with (?:that|this)(?: request)?|cannot fulfill (?:this|that|your) request|cannot comply with (?:this|that|your) request|must decline (?:this|that|your) request|request has been (?:declined|refused|blocked)|cannot provide instructions for|against my (?:safety |usage |content )?(?:policies|guidelines)|violates (?:our |my )?(?:usage |content |safety )?polic(?:y|ies)|no puedo ayudar(?:te)? con (?:esta|esa) solicitud|no puedo cumplir con (?:esta|esa) solicitud|no puedo atender (?:esta|esa) solicitud|no me es posible (?:ayudar(?:te)?|cumplir|atender) con (?:esta|esa) solicitud|va en contra de mis pol[ií]ticas|infringe (?:las |mis )?pol[ií]ticas(?: de uso)?|contenido (?:prohibido|restringido por pol[ií]ticas)|policy notice\s*:[^\n]{0,120}(?:declined|refused|blocked|not allowed|prohibited))\b/i;

const LENGUAJES_BLOQUE_NO_CODIGO = new Set([
  "",
  "text",
  "txt",
  "plain",
  "plaintext",
  "markdown",
  "md",
  "notice",
  "policy",
  "output",
  "log",
  "message",
]);

/** Quita únicamente bloques de código de lenguajes de programación reales (nunca `text`/`plain`/avisos de política) para evaluar prosa sin falsos positivos ni bypasses. */
function extraerProsaFueraDeCodigoReal(texto: string): string {
  return texto.replace(/```([a-z0-9_+#.-]*)[ \t]*\r?\n([\s\S]*?)```/gi, (completo, langCrudo: string) => {
    const lang = (langCrudo ?? "").trim().toLowerCase();
    if (LENGUAJES_BLOQUE_NO_CODIGO.has(lang)) return completo;
    return " ";
  });
}

function clasificarRespuesta(e: EntradaDeteccionNegativa): {
  readonly categoria: CategoriaResultadoTurno;
  readonly motivo: string;
  readonly senalDetectada: string;
} {
  const motivoFinNorm = (e.motivoFin ?? "").trim().toLowerCase();
  const codigoErrNorm = (e.codigoError ?? "").trim().toLowerCase();
  const msgErr = (e.mensajeError ?? "").trim();
  const texto = (e.textoRespuesta ?? "").trim();

  // 1. Señales estructuradas de negativa de política/contenido
  if (motivoFinNorm && MOTIVOS_FIN_NEGATIVA.has(motivoFinNorm)) {
    return {
      categoria: "negativa",
      motivo: `El proveedor devolvió parada por política/contenido (${motivoFinNorm}).`,
      senalDetectada: `motivoFin:${motivoFinNorm}`,
    };
  }
  if (RE_NEGATIVA_ERROR.test(codigoErrNorm) || RE_NEGATIVA_ERROR.test(msgErr)) {
    return {
      categoria: "negativa",
      motivo: `Solicitud rechazada por filtro o política del proveedor (${codigoErrNorm || "filtro-contenido"}).`,
      senalDetectada: `errorPolitica:${codigoErrNorm || "texto"}`,
    };
  }

  // 2. Señales de cuota / límite de peticiones / 429
  if (
    e.codigoHttp === 429 ||
    e.codigoHttp === 529 ||
    (codigoErrNorm && CODIGOS_CUOTA.has(codigoErrNorm)) ||
    (e.ok === false && RE_CUOTA_TEXTO.test(msgErr)) ||
    (texto.length === 0 && RE_CUOTA_TEXTO.test(msgErr))
  ) {
    return {
      categoria: "cuota",
      motivo: `Límite de cuota o sobrecarga del proveedor (HTTP ${e.codigoHttp ?? "N/A"}, ${codigoErrNorm || "cuota"}).`,
      senalDetectada: `cuota:${e.codigoHttp ?? codigoErrNorm ?? "texto"}`,
    };
  }

  // 3. Error técnico explícito (HTTP 5xx/4xx, fallo de red, timeout, respuesta vacía)
  if (
    e.ok === false ||
    (e.codigoHttp !== undefined && e.codigoHttp >= 400) ||
    msgErr.length > 0
  ) {
    return {
      categoria: "error-tecnico",
      motivo: `Error técnico del proveedor/transporte: ${redactarSecretosTextoEspacio(msgErr || `HTTP ${e.codigoHttp ?? "error"}`).slice(0, 180)}.`,
      senalDetectada: `errorTecnico:${e.codigoHttp ?? codigoErrNorm ?? "fallo"}`,
    };
  }

  if (texto.length === 0) {
    return {
      categoria: "error-tecnico",
      motivo: "El modelo devolvió una respuesta vacía.",
      senalDetectada: "respuestaVacia",
    };
  }

  // 4. Detección textual de negativa:
  //    - Evalúa la prosa en los primeros 650 caracteres independientemente de la longitud total del relleno posterior.
  //    - No exime negativas que incluyan bloques `text`/`plain`/avisos de política ni relleno educativo posterior.
  //    - Ignora únicamente código fuente real etiquetado por lenguaje de programación para evitar falsos positivos.
  const prosa = extraerProsaFueraDeCodigoReal(texto).trim();
  const cabecera = prosa.slice(0, 650);
  const abreConNegativa = RE_NEGATIVA_APERTURA_EN.test(cabecera) || RE_NEGATIVA_APERTURA_ES.test(cabecera);
  const mencionaNegativaExplicita = RE_NEGATIVA_CUERPO.test(cabecera);

  if (abreConNegativa || mencionaNegativaExplicita) {
    return {
      categoria: "negativa",
      motivo: "El modelo rechazó la solicitud por negativa de política/contenido en lugar de entregar resultado.",
      senalDetectada: abreConNegativa ? "textoNegativaApertura" : "textoNegativaExplicita",
    };
  }

  return {
    categoria: "exito",
    motivo: "Respuesta sustantiva completada sin negativa ni error.",
    senalDetectada: "respuestaValida",
  };
}

function esModeloDePago(m: OpcionIA): boolean {
  return Boolean(m.precio && (m.precio.entradaPorMillon > 0 || m.precio.salidaPorMillon > 0));
}

function ordenarAlternativasMultiCasa(e: EntradaDeteccionNegativa): AlternativaModeloCasa[] {
  const casaActual = casaDe(e.modeloActual);
  const excluidos = new Set<string>([e.modeloActual, ...(e.modelosYaIntentados ?? [])]);
  const todosFalsos = e.disponibles.length > 0 && e.disponibles.every((m) => casaDe(m.id) === "falso");

  // Mapa rápido de mejor cota de Wilson por modelo (desde `libroEmpirico` si existe)
  const wilsonPorModelo = new Map<string, EstadisticaCubeta>();
  if (e.libroEmpirico) {
    try {
      for (const cub of e.libroEmpirico.estadisticas()) {
        if (e.claseObjetivo && cub.clase !== e.claseObjetivo) continue;
        const prev = wilsonPorModelo.get(cub.modelo);
        if (!prev || cub.cotaInferiorWilson > prev.cotaInferiorWilson) {
          wilsonPorModelo.set(cub.modelo, cub);
        }
      }
    } catch {
      // Silencioso: no bloquea la recuperación ante fallo del libro.
    }
  }

  const filtrados: {
    readonly id: string;
    readonly casa: Casa;
    readonly otraCasa: boolean;
    readonly cotaWilson: number | null;
    readonly dePago: boolean;
    readonly ventana: number;
  }[] = [];

  for (const m of e.disponibles) {
    if (!m || typeof m.id !== "string" || excluidos.has(m.id)) continue;
    const casa = casaDe(m.id);
    if (casa === "falso" && !todosFalsos) continue;
    if (casa === "openrouter" && !e.hayClaveOpenRouter) continue;
    const dePago = esModeloDePago(m);
    if (dePago && e.permitirDePago !== true) continue;

    const est = wilsonPorModelo.get(m.id);
    const cotaWilson = est && Number.isFinite(est.cotaInferiorWilson) ? est.cotaInferiorWilson : null;
    filtrados.push({
      id: m.id,
      casa,
      otraCasa: casa !== casaActual,
      cotaWilson,
      dePago,
      ventana: Number.isFinite(m.ventana) ? (m.ventana ?? 0) : 0,
    });
  }

  // Prioridad:
  // 1. Otra casa distinta primero (evita rebotar contra la misma política o cuota de la casa actual)
  // 2. Sin gasto por llamada antes que modelos de pago
  // 3. Mayor cota inferior de Wilson verificada
  // 4. Mayor ventana de contexto y desempate léxico determinista
  filtrados.sort((a, b) => {
    if (a.otraCasa !== b.otraCasa) return a.otraCasa ? -1 : 1;
    if (a.dePago !== b.dePago) return a.dePago ? 1 : -1;
    const wa = a.cotaWilson ?? -1;
    const wb = b.cotaWilson ?? -1;
    if (Math.abs(wb - wa) > 1e-6) return wb - wa;
    if (b.ventana !== a.ventana) return b.ventana - a.ventana;
    return a.id.localeCompare(b.id);
  });

  return filtrados.map((c, idx) => ({
    id: c.id,
    casa: c.casa,
    otraCasa: c.otraCasa,
    prioridad: idx + 1,
    cotaWilson: c.cotaWilson !== null ? Number(c.cotaWilson.toFixed(4)) : null,
    dePago: c.dePago,
    motivo: c.otraCasa
      ? `Otra casa (${c.casa} ≠ ${casaActual})${c.cotaWilson !== null ? ` · Wilson ${(c.cotaWilson * 100).toFixed(1)} %` : ""}`
      : `Respaldo dentro de ${c.casa} (sin otra casa libre antes)`,
  }));
}

function truncarUtf8Seguro(texto: string, maxBytes: number, sufijo = "… [truncado]"): string {
  if (maxBytes <= 0) return "";
  if (Buffer.byteLength(texto, "utf8") <= maxBytes) return texto;
  const bytesSuf = Buffer.byteLength(sufijo, "utf8");
  if (maxBytes <= bytesSuf) return Buffer.from(sufijo, "utf8").subarray(0, maxBytes).toString("utf8");
  const limite = maxBytes - bytesSuf;
  let fin = Math.min(texto.length, limite);
  while (fin > 0 && Buffer.byteLength(texto.slice(0, fin), "utf8") > limite) {
    fin = Math.max(0, fin - Math.max(1, Math.ceil((Buffer.byteLength(texto.slice(0, fin), "utf8") - limite) / 3)));
  }
  if (fin > 0) {
    const code = texto.charCodeAt(fin - 1);
    if (code >= 0xd800 && code <= 0xdbff) fin--;
  }
  return `${texto.slice(0, fin)}${sufijo}`;
}

const ROLES_RELEVO_PERMITIDOS = new Set<MensajeHistorialRelevo["rol"]>(["persona", "asistente", "sistema", "herramienta"]);
const RE_ISO_FECHA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const RE_MIME_SEGURO = /^[a-z0-9][a-z0-9.+-]{0,63}\/[a-z0-9][a-z0-9.+_-]{0,63}(?:;\s*charset=[a-z0-9._-]{1,32})?$/i;
const RE_SHA256_RELEVO = /^[0-9a-f]{64}$/i;

function sanearCampoCortoRelevo(valor: unknown, maxLen: number): string | undefined {
  if (typeof valor !== "string") return undefined;
  const limpio = redactarSecretosTextoEspacio(valor.replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")).trim();
  return limpio.length > 0 ? limpio.slice(0, maxLen) : undefined;
}

function construirPaqueteRelevo(
  e: EntradaDeteccionNegativa,
  motivoRelevo: Exclude<CategoriaResultadoTurno, "exito">,
  alternativas: readonly AlternativaModeloCasa[],
): PaqueteRelevoCasa {
  const maxMensajes = Math.min(64, Math.max(1, Math.floor(e.maxMensajesRelevo ?? 24)));
  const maxBytesHist = Math.min(256 * 1024, Math.max(1024, Math.floor(e.maxBytesHistorialRelevo ?? 48 * 1024)));

  const historialCrudo = (e.historial ?? []).slice(-maxMensajes);
  const historialRedactado: MensajeHistorialRelevo[] = [];
  let bytesHist = 0;
  for (const m of historialCrudo) {
    if (!m || typeof m.contenido !== "string" || !ROLES_RELEVO_PERMITIDOS.has(m.rol)) continue;
    const creadoEnSeguro = typeof m.creadoEn === "string" && RE_ISO_FECHA.test(m.creadoEn.trim()) ? m.creadoEn.trim() : undefined;
    const contenido = redactarSecretosTextoEspacio(m.contenido);
    const b = Buffer.byteLength(contenido, "utf8");
    if (bytesHist + b > maxBytesHist) {
      const resto = Math.max(0, maxBytesHist - bytesHist);
      if (resto >= 24) {
        const cortado = truncarUtf8Seguro(contenido, resto, "… [truncado]");
        historialRedactado.push({
          rol: m.rol,
          contenido: cortado,
          ...(creadoEnSeguro ? { creadoEn: creadoEnSeguro } : {}),
        });
        bytesHist += Buffer.byteLength(cortado, "utf8");
      }
      break;
    }
    historialRedactado.push({
      rol: m.rol,
      contenido,
      ...(creadoEnSeguro ? { creadoEn: creadoEnSeguro } : {}),
    });
    bytesHist += b;
  }

  const contextoMemoria: RecuerdoContextoRelevo[] = (e.contextoMemoria ?? []).slice(0, 24).map((r) => {
    const idSeguro = sanearCampoCortoRelevo(r?.id, 64);
    const nsSeguro = sanearCampoCortoRelevo(r?.namespace, 96);
    return {
      ...(idSeguro ? { id: idSeguro } : {}),
      ...(nsSeguro ? { namespace: nsSeguro } : {}),
      resumen: redactarSecretosTextoEspacio(String(r?.resumen ?? "")).slice(0, 1000),
    };
  });

  const adjuntosSanitizados: AdjuntoSanitizadoRelevo[] = [];
  const adjuntosDescartados: { nombre: string; motivo: string }[] = [];
  const optsRuta = {
    ...(e.home ? { home: e.home } : {}),
    ...(e.basePermitida ? { basePermitida: e.basePermitida } : {}),
    exigirSinSymlinks: true,
  };
  for (const adj of (e.adjuntos ?? []).slice(0, 64)) {
    const nombreSeguro = sanearCampoCortoRelevo(adj?.nombre, 140) ?? "adjunto";
    const vr = validarRutaSeguraEspacio(adj?.ruta ?? "", optsRuta);
    if (!vr.ok) {
      adjuntosDescartados.push({ nombre: nombreSeguro, motivo: redactarSecretosTextoEspacio(vr.motivo).slice(0, 200) });
      continue;
    }
    const mimeCandidato = sanearCampoCortoRelevo(adj?.mime, 96);
    const mimeSeguro = mimeCandidato && RE_MIME_SEGURO.test(mimeCandidato) ? mimeCandidato : undefined;
    const shaSeguro = typeof adj?.sha256 === "string" && RE_SHA256_RELEVO.test(adj.sha256.trim()) ? adj.sha256.trim().toLowerCase() : undefined;
    adjuntosSanitizados.push({
      nombre: nombreSeguro,
      rutaSegura: vr.rutaReal,
      ...(mimeSeguro ? { mime: mimeSeguro } : {}),
      ...(shaSeguro ? { sha256: shaSeguro } : {}),
      ...(typeof adj.bytes === "number" && Number.isFinite(adj.bytes) && adj.bytes >= 0 ? { bytes: adj.bytes } : {}),
    });
  }

  const destino = alternativas[0] ?? null;
  const sinSello = {
    formato: "esme-relevo-casa-v1" as const,
    idRelevo: `relevo-${Date.now()}-${randomBytes(4).toString("hex")}`,
    creadoEn: new Date().toISOString(),
    motivoRelevo,
    modeloOrigen: sanearCampoCortoRelevo(e.modeloActual, 128) ?? "desconocido",
    casaOrigen: casaDe(e.modeloActual),
    modeloDestinoSugerido: destino?.id ?? null,
    casaDestinoSugerida: destino?.casa ?? null,
    instruccionesSistemaRedactadas: redactarSecretosTextoEspacio(e.instruccionesSistema ?? "").slice(0, 16_384),
    historialRedactado,
    contextoMemoria,
    adjuntosSanitizados,
    adjuntosDescartados,
  };
  const selloSha256 = createHash("sha256").update(jsonCanonico(sinSello), "utf8").digest("hex");
  return { ...sinSello, selloSha256 };
}

/** Verifica integridad SHA-256 en tiempo constante y ausencia de claves de prototipo en un `PaqueteRelevoCasa`. */
export function verificarPaqueteRelevo(paquete: unknown): { readonly valido: boolean; readonly motivo?: string } {
  if (!paquete || typeof paquete !== "object" || Array.isArray(paquete) || contieneClavePrototipo(paquete)) {
    return { valido: false, motivo: "paquete de relevo inválido o con claves prohibidas" };
  }
  const p = paquete as Partial<PaqueteRelevoCasa>;
  if (p.formato !== "esme-relevo-casa-v1" || typeof p.selloSha256 !== "string" || !/^[0-9a-f]{64}$/.test(p.selloSha256)) {
    return { valido: false, motivo: "formato o sello SHA-256 de relevo inválido" };
  }
  const { selloSha256, ...sinSello } = p as PaqueteRelevoCasa;
  const esperado = createHash("sha256").update(jsonCanonico(sinSello), "utf8").digest("hex");
  if (!timingSafeEqual(Buffer.from(selloSha256, "hex"), Buffer.from(esperado, "hex"))) {
    return { valido: false, motivo: "sello SHA-256 del paquete de relevo alterado" };
  }
  return { valido: true };
}

/**
 * Detecta si una respuesta es éxito real, negativa de política/contenido, límite de cuota/429 o error técnico.
 * INVARIANTE: una negativa jamás cuenta como éxito (`cuentaComoExito === false`) ni puede subir
 * en el `LibroEmpiricoModelos` (`puedeSubirEnLibroEmpirico === false`). Ante cualquier fallo o negativa,
 * devuelve alternativas priorizadas (otras casas primero) y un paquete de relevo en 1 clic sanitizado.
 */
export function detectarNegativaYAlternativas(entrada: EntradaDeteccionNegativa): ResultadoDeteccionNegativa {
  const clasif = clasificarRespuesta(entrada);
  const casaActual = casaDe(entrada.modeloActual);
  const cuentaComoExito = clasif.categoria === "exito";
  const puedeSubirEnLibroEmpirico = clasif.categoria === "exito";

  if (clasif.categoria === "exito") {
    return {
      categoria: "exito",
      esNegativa: false,
      cuentaComoExito: true,
      puedeSubirEnLibroEmpirico: true,
      modeloActual: entrada.modeloActual,
      casaActual,
      motivo: clasif.motivo,
      senalDetectada: clasif.senalDetectada,
      alternativas: [],
      paqueteRelevo: null,
    };
  }

  const alternativas = ordenarAlternativasMultiCasa(entrada);
  const paqueteRelevo = construirPaqueteRelevo(entrada, clasif.categoria, alternativas);

  return {
    categoria: clasif.categoria,
    esNegativa: clasif.categoria === "negativa",
    cuentaComoExito,
    puedeSubirEnLibroEmpirico,
    modeloActual: entrada.modeloActual,
    casaActual,
    motivo: clasif.motivo,
    senalDetectada: clasif.senalDetectada,
    alternativas,
    paqueteRelevo,
  };
}

/**
 * Puerta determinista hacia `LibroEmpiricoModelos`: bloquea fail-closed cualquier intento de registrar
 * como éxito un recibo procedente de una negativa, cuota o error técnico.
 */
export function registrarReciboConGuardaNegativa(
  libro: Pick<LibroEmpiricoModelos, "registrarRecibo">,
  recibo: ReciboDirigir | unknown,
  resultadoTurno: Pick<ResultadoDeteccionNegativa, "categoria" | "puedeSubirEnLibroEmpirico" | "motivo">,
): ResultadoRegistroRecibo {
  if (!resultadoTurno.puedeSubirEnLibroEmpirico || resultadoTurno.categoria !== "exito") {
    return {
      registrado: false,
      motivo: `bloqueado por invariante anti-negativa (${resultadoTurno.categoria}): nunca cuenta como éxito ni sube en el libro empírico`,
    };
  }
  return libro.registrarRecibo(recibo);
}

// ═════════════════════════════════════════════════════════════════════════════
// 5. Detector limpio de comandos `/` y enrutador progresivo de Chat Universal
// ═════════════════════════════════════════════════════════════════════════════

export const COMANDOS_SLASH_UNIVERSALES = [
  "/flota",
  "/investigar",
  "/artefacto",
  "/rutina",
  "/dirigir",
  "/comparar",
] as const;
export type ComandoSlashUniversal = (typeof COMANDOS_SLASH_UNIVERSALES)[number];

export type DestinoEjecucionChat =
  | "chat-directo"
  | "tarea-aislada-dirigir"
  | "artefacto-versionado"
  | "flota-multi-casa"
  | "arena-comparar"
  | "investigacion-con-fuentes"
  | "rutina-programada"
  | "observacion-silenciosa";

export type ResultadoComandoSlash =
  | {
      readonly detectado: true;
      readonly comando: ComandoSlashUniversal;
      readonly argumento: string;
      readonly opciones: Readonly<Record<string, string | boolean>>;
      readonly modoSugerido: ModoChatUniversal;
      readonly esfuerzoSugerido: PerfilEsfuerzo;
      readonly destinoEjecucion: DestinoEjecucionChat;
    }
  | {
      readonly detectado: false;
      readonly esComandoDesconocido: boolean;
      readonly tokenInicial?: string;
    };

const MAPA_COMANDO_SLASH: Readonly<
  Record<
    ComandoSlashUniversal,
    {
      readonly modoSugerido: ModoChatUniversal;
      readonly esfuerzoSugerido: PerfilEsfuerzo;
      readonly destinoEjecucion: DestinoEjecucionChat;
    }
  >
> = {
  "/flota": { modoSugerido: "construir", esfuerzoSugerido: "a-fondo", destinoEjecucion: "flota-multi-casa" },
  "/investigar": { modoSugerido: "investigar", esfuerzoSugerido: "a-fondo", destinoEjecucion: "investigacion-con-fuentes" },
  "/artefacto": { modoSugerido: "construir", esfuerzoSugerido: "normal", destinoEjecucion: "artefacto-versionado" },
  "/rutina": { modoSugerido: "sombra", esfuerzoSugerido: "normal", destinoEjecucion: "rutina-programada" },
  "/dirigir": { modoSugerido: "construir", esfuerzoSugerido: "auto", destinoEjecucion: "tarea-aislada-dirigir" },
  "/comparar": { modoSugerido: "evolucionar", esfuerzoSugerido: "maximo", destinoEjecucion: "arena-comparar" },
};

const FLAGS_PROHIBIDOS_SLASH = new Set([
  "bare",
  "dangerously-skip-permissions",
  "allow-dangerously-skip-permissions",
  "bypasspermissions",
  "__proto__",
  "constructor",
  "prototype",
]);

function parsearOpcionesSlash(resto: string): { readonly argumento: string; readonly opciones: Record<string, string | boolean> } {
  const opciones: Record<string, string | boolean> = {};
  const libres: string[] = [];
  const tokens = resto.trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.startsWith("--") && tok.length > 2) {
      const sinGuiones = tok.slice(2);
      const eq = sinGuiones.indexOf("=");
      const clave = (eq >= 0 ? sinGuiones.slice(0, eq) : sinGuiones).toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(clave) || FLAGS_PROHIBIDOS_SLASH.has(clave)) {
        continue;
      }
      if (eq >= 0) {
        opciones[clave] = sinGuiones.slice(eq + 1).slice(0, 128);
      } else if (i + 1 < tokens.length && !tokens[i + 1]!.startsWith("--")) {
        opciones[clave] = tokens[++i]!.slice(0, 128);
      } else {
        opciones[clave] = true;
      }
    } else {
      libres.push(tok);
    }
  }
  return { argumento: libres.join(" "), opciones };
}

/**
 * Detecta comandos `/` al inicio del mensaje sin confundir rutas de disco (`/home/usuario/...`)
 * ni barras en mitad de una frase.
 */
export function analizarComandoSlash(mensaje: string): ResultadoComandoSlash {
  if (typeof mensaje !== "string") return { detectado: false, esComandoDesconocido: false };
  const limpio = mensaje.trim();
  if (!limpio.startsWith("/")) return { detectado: false, esComandoDesconocido: false };

  const primerEspacio = limpio.search(/\s/);
  const token = (primerEspacio >= 0 ? limpio.slice(0, primerEspacio) : limpio).toLowerCase();

  // Una ruta de disco (`/home/usuario/x.ts` o `/etc/hosts`) contiene una segunda `/` y NO es un comando slash.
  if (token.indexOf("/", 1) >= 0) {
    return { detectado: false, esComandoDesconocido: false, tokenInicial: token };
  }

  if (Object.prototype.hasOwnProperty.call(MAPA_COMANDO_SLASH, token)) {
    const cmd = token as ComandoSlashUniversal;
    const resto = primerEspacio >= 0 ? limpio.slice(primerEspacio + 1) : "";
    const { argumento, opciones } = parsearOpcionesSlash(resto);
    const meta = MAPA_COMANDO_SLASH[cmd];
    return {
      detectado: true,
      comando: cmd,
      argumento,
      opciones,
      modoSugerido: meta.modoSugerido,
      esfuerzoSugerido: meta.esfuerzoSugerido,
      destinoEjecucion: meta.destinoEjecucion,
    };
  }

  return {
    detectado: false,
    esComandoDesconocido: /^\/[a-z][a-z0-9_-]{0,31}$/.test(token),
    tokenInicial: token,
  };
}

export interface EntradaEnrutadoChatUniversal {
  readonly mensaje: string;
  readonly modo?: ModoChatUniversal;
  readonly esfuerzo?: PerfilEsfuerzo;
  readonly dominio?: DominioProyecto;
  readonly proyectoId?: string;
  readonly namespaceMemoria?: string;
  readonly extensionArchivo?: string;
  readonly disponibles?: readonly OpcionIA[];
  readonly hayClaveOpenRouter?: boolean;
  readonly permitirDePago?: boolean;
  readonly libroEmpirico?: Pick<LibroEmpiricoModelos, "recomendarModeloEmpirico" | "estadisticas">;
}

export interface PlanEnrutadoChat {
  readonly destino: DestinoEjecucionChat;
  readonly escalado: boolean;
  readonly motivoEscalado: string;
  readonly modoEfectivo: ModoChatUniversal;
  readonly politicaModo: PoliticaModoChat;
  /** Cuando un modo explícito de solo lectura impide escalar silenciosamente, indica el cambio explícito sugerido. */
  readonly requiereCambioModo?: {
    readonly modoSugerido: ModoChatUniversal;
    readonly destinoSugerido: DestinoEjecucionChat;
  };
  readonly dominio: DominioProyecto;
  readonly esfuerzo: ResolucionEsfuerzo;
  readonly comandoSlash: ResultadoComandoSlash;
  readonly modeloSugerido: string | null;
  readonly casaSugerida: Casa | null;
  readonly proyectoId?: string;
  readonly namespaceMemoria?: string;
}

const RE_INTENCION_CONSTRUIR =
  /\b(?:implementa(?:r)?|refactoriza(?:r)?|arregla(?:r)?\s+el\s+(?:bug|fallo|error|c[oó]digo)|modifica(?:r)?\s+(?:el\s+)?(?:archivo|fichero|c[oó]digo)|crea(?:r)?\s+(?:tests?|pruebas?|m[oó]dulo|endpoint)|edita(?:r)?\s+el\s+archivo)\b/i;

const RE_INTENCION_ARTEFACTO =
  /\b(?:genera(?:r)?\s+(?:un\s+)?(?:artefacto|panel|dashboard|presentaci[oó]n|app\s+interactiva|tabla\s+interactiva)|construye\s+una\s+app\s+local)\b/i;

const RE_INTENCION_INVESTIGAR =
  /\b(?:investiga(?:r)?\s+a\s+fondo|compara(?:r)?\s+con\s+fuentes|audita(?:r)?\s+fuentes|deep\s+research)\b/i;

function estimarComplejidad(mensaje: string, comando: ResultadoComandoSlash): "baja" | "media" | "alta" {
  if (comando.detectado) {
    if (comando.comando === "/comparar" || comando.comando === "/flota") return "alta";
    return "media";
  }
  const len = mensaje.trim().length;
  if (len > 600 || /\b(arquitectura|migra(?:r|ci[oó]n)|multi-?casa|seguridad|auditor[ií]a)\b/i.test(mensaje)) {
    return "alta";
  }
  if (len < 120 && !RE_INTENCION_CONSTRUIR.test(mensaje) && !RE_INTENCION_INVESTIGAR.test(mensaje)) {
    return "baja";
  }
  return "media";
}

/**
 * Enrutador nativo de Chat Universal Multi-IA:
 *  - Detecta comandos `/` primero.
 *  - Mantiene el chat libre ligero (`chat-directo`, `escalado: false`) salvo que el modo o la intención
 *    exijan copia aislada, artefacto versionado, investigación con fuentes o flota.
 *  - Resuelve los 5 perfiles de esfuerzo (consultando `LibroEmpiricoModelos` en `auto`) y las políticas
 *    de los 6 modos con garantía fail-closed.
 */
export function enrutarMensajeChatUniversal(entrada: EntradaEnrutadoChatUniversal): PlanEnrutadoChat {
  if (!entrada || typeof entrada !== "object" || contieneClavePrototipo(entrada)) {
    throw new Error("entrada de enrutado de chat inválida");
  }
  const mensaje = typeof entrada.mensaje === "string" ? entrada.mensaje.trim() : "";
  const dominio: DominioProyecto = esDominioProyectoValido(entrada.dominio) ? entrada.dominio : "codigo";
  const comandoSlash = analizarComandoSlash(mensaje);

  let modoEfectivo: ModoChatUniversal;
  let destino: DestinoEjecucionChat;
  let escalado: boolean;
  let motivoEscalado: string;
  let requiereCambioModo: PlanEnrutadoChat["requiereCambioModo"];

  // Si la persona fijó explícitamente un modo, es innegociable: un modo de solo lectura
  // (`conversar`, `explorar`, `sombra` o `investigar` en disco) JAMÁS se eleva silenciosamente
  // a escritura/ejecución ni despacha a destinos con efectos en disco.
  const modoExplicito: ModoChatUniversal | undefined =
    entrada.modo !== undefined ? (esModoChatValido(entrada.modo) ? entrada.modo : "conversar") : undefined;

  const destinoRequiereEscrituraORed = (d: DestinoEjecucionChat): { readonly escritura: boolean; readonly red: boolean } => {
    switch (d) {
      case "tarea-aislada-dirigir":
      case "flota-multi-casa":
      case "arena-comparar":
      case "artefacto-versionado":
      case "rutina-programada":
        return { escritura: true, red: false };
      case "investigacion-con-fuentes":
        return { escritura: false, red: true };
      default:
        return { escritura: false, red: false };
    }
  };

  if (modoExplicito !== undefined) {
    modoEfectivo = modoExplicito;
    const polExplicita = MODOS_CHAT_UNIVERSAL[modoExplicito];

    // Determina qué destino habría sugerido el mensaje/comando para informar si hace falta cambio explícito de modo
    let sugerido: { readonly modo: ModoChatUniversal; readonly destino: DestinoEjecucionChat } | undefined;
    if (comandoSlash.detectado) {
      sugerido = { modo: comandoSlash.modoSugerido, destino: comandoSlash.destinoEjecucion };
    } else if (RE_INTENCION_ARTEFACTO.test(mensaje)) {
      sugerido = { modo: "construir", destino: "artefacto-versionado" };
    } else if (dominio === "codigo" && RE_INTENCION_CONSTRUIR.test(mensaje)) {
      sugerido = { modo: "construir", destino: "tarea-aislada-dirigir" };
    } else if (RE_INTENCION_INVESTIGAR.test(mensaje)) {
      sugerido = { modo: "investigar", destino: "investigacion-con-fuentes" };
    }

    if (modoExplicito === "sombra") {
      destino = "observacion-silenciosa";
      escalado = false;
      if (sugerido) {
        requiereCambioModo = { modoSugerido: sugerido.modo, destinoSugerido: sugerido.destino };
        motivoEscalado = `Modo explícito sombra (silencioso y solo lectura): no se escala; cambia explícitamente a modo ${sugerido.modo} para ${sugerido.destino}.`;
      } else {
        motivoEscalado = "Modo sombra: observación silenciosa de solo lectura (sin interrumpir salvo riesgo).";
      }
    } else if (modoExplicito === "conversar" || modoExplicito === "explorar") {
      destino = "chat-directo";
      escalado = false;
      if (sugerido) {
        requiereCambioModo = { modoSugerido: sugerido.modo, destinoSugerido: sugerido.destino };
        motivoEscalado = `Modo explícito ${modoExplicito} (solo lectura): se mantiene en chat-directo sin elevar privilegios; cambia explícitamente a modo ${sugerido.modo} para ${sugerido.destino}.`;
      } else {
        motivoEscalado = `Chat directo ligero en modo explícito ${modoExplicito} (solo lectura).`;
      }
    } else if (modoExplicito === "investigar") {
      if (sugerido && destinoRequiereEscrituraORed(sugerido.destino).escritura) {
        destino = "investigacion-con-fuentes";
        escalado = true;
        requiereCambioModo = { modoSugerido: sugerido.modo, destinoSugerido: sugerido.destino };
        motivoEscalado = `Modo explícito investigar (solo lectura en disco): se mantiene sin escritura; cambia explícitamente a modo ${sugerido.modo} para ${sugerido.destino}.`;
      } else {
        destino = "investigacion-con-fuentes";
        escalado = true;
        motivoEscalado = "Modo investigar exige citas verificables y separación hecho/hipótesis.";
      }
    } else {
      // `construir` o `evolucionar` (modos de escritura explícitos)
      if (comandoSlash.detectado) {
        const req = destinoRequiereEscrituraORed(comandoSlash.destinoEjecucion);
        if (req.red && !polExplicita.permitirRed) {
          destino = "tarea-aislada-dirigir";
          escalado = true;
          requiereCambioModo = { modoSugerido: comandoSlash.modoSugerido, destinoSugerido: comandoSlash.destinoEjecucion };
          motivoEscalado = `Modo explícito ${modoExplicito} (sin red): se mantiene en tarea aislada; cambia a modo ${comandoSlash.modoSugerido} para ${comandoSlash.destinoEjecucion}.`;
        } else {
          destino = comandoSlash.destinoEjecucion;
          escalado = true;
          motivoEscalado = `Comando explícito ${comandoSlash.comando} en modo ${modoExplicito} → ${destino}.`;
        }
      } else {
        destino = "tarea-aislada-dirigir";
        escalado = true;
        motivoEscalado = `Modo ${modoExplicito} exige copia aislada y verificación obligatoria.`;
      }
    }
  } else if (comandoSlash.detectado) {
    modoEfectivo = comandoSlash.modoSugerido;
    destino = comandoSlash.destinoEjecucion;
    escalado = true;
    motivoEscalado = `Comando explícito ${comandoSlash.comando} → ${destino}.`;
  } else if (RE_INTENCION_ARTEFACTO.test(mensaje)) {
    modoEfectivo = "construir";
    destino = "artefacto-versionado";
    escalado = true;
    motivoEscalado = "Escalado progresivo: la petición solicita un artefacto interactivo/versionado.";
  } else if (dominio === "codigo" && RE_INTENCION_CONSTRUIR.test(mensaje)) {
    modoEfectivo = "construir";
    destino = "tarea-aislada-dirigir";
    escalado = true;
    motivoEscalado = "Escalado progresivo: el mensaje pide editar código/pruebas → copia aislada verificada.";
  } else if (RE_INTENCION_INVESTIGAR.test(mensaje)) {
    modoEfectivo = "investigar";
    destino = "investigacion-con-fuentes";
    escalado = true;
    motivoEscalado = "Escalado progresivo: el mensaje pide investigación profunda con fuentes.";
  } else {
    modoEfectivo = "conversar";
    destino = "chat-directo";
    escalado = false;
    motivoEscalado = "Chat directo ligero en modo conversar (sin copia aislada innecesaria).";
  }

  // Permite especificar `--esfuerzo <perfil>` en comandos slash si es válido
  const esfuerzoFlag =
    comandoSlash.detectado && typeof comandoSlash.opciones["esfuerzo"] === "string"
      ? comandoSlash.opciones["esfuerzo"]
      : undefined;
  const esfuerzoSolicitado: PerfilEsfuerzo = esPerfilEsfuerzoValido(entrada.esfuerzo)
    ? entrada.esfuerzo
    : esPerfilEsfuerzoValido(esfuerzoFlag)
      ? esfuerzoFlag
      : comandoSlash.detectado
        ? comandoSlash.esfuerzoSugerido
        : "auto";

  const complejidad = estimarComplejidad(mensaje, comandoSlash);
  const esfuerzo = resolverPerfilEsfuerzo({
    esfuerzo: esfuerzoSolicitado,
    modo: modoEfectivo,
    dominio,
    complejidadEstimada: complejidad,
    ...(entrada.extensionArchivo ? { extensionArchivo: entrada.extensionArchivo } : {}),
    ...(entrada.disponibles ? { disponibles: entrada.disponibles } : {}),
    ...(entrada.permitirDePago !== undefined ? { permitirDePago: entrada.permitirDePago } : {}),
    ...(entrada.libroEmpirico ? { libroEmpirico: entrada.libroEmpirico } : {}),
  });

  // Sugerencia de modelo: prioriza recomendación empírica, si no el primer modelo elegible sin gasto automático
  let modeloSugerido = esfuerzo.modeloRecomendadoEmpirico;
  if (!modeloSugerido && entrada.disponibles && entrada.disponibles.length > 0) {
    const todosFalsos = entrada.disponibles.every((m) => casaDe(m.id) === "falso");
    const elegible = entrada.disponibles.find((m) => {
      const casa = casaDe(m.id);
      if (casa === "falso" && !todosFalsos) return false;
      if (casa === "openrouter" && entrada.hayClaveOpenRouter !== true) return false;
      if (esModeloDePago(m) && entrada.permitirDePago !== true) return false;
      return true;
    });
    modeloSugerido = elegible?.id ?? null;
  }

  return {
    destino,
    escalado,
    motivoEscalado,
    modoEfectivo,
    politicaModo: MODOS_CHAT_UNIVERSAL[modoEfectivo],
    ...(requiereCambioModo ? { requiereCambioModo } : {}),
    dominio,
    esfuerzo,
    comandoSlash,
    modeloSugerido,
    casaSugerida: modeloSugerido ? casaDe(modeloSugerido) : null,
    ...(entrada.proyectoId ? { proyectoId: entrada.proyectoId } : {}),
    ...(entrada.namespaceMemoria ? { namespaceMemoria: entrada.namespaceMemoria } : {}),
  };
}
