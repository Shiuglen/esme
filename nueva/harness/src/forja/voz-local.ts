// Canal de Voz Local Privado con Doble Factor (`Palanca P13`, clean-room `sherpa-onnx`/`whisper.cpp`, 0 deps).
//
// Garantías inquebrantables:
//  1. 100 % local por defecto (VAD determinista + transcriptor local inyectable); prohíbe envío de audio a nube
//     salvo opt-in explícito con aceptación de aviso de privacidad (`optInNubeExplicito && avisoPrivacidadAceptado`).
//  2. Higiene de licencias: bloquea fail-closed cualquier modelo `CC BY-NC-SA` / `NC` / `GPL` / `AGPL` / propietario;
//     solo acepta licencias permisivas comerciales (`MIT`, `Apache-2.0`, `BSD-*`, `ISC`, `CC0-1.0`, `CC-BY-4.0`, `MPL-2.0`).
//  3. Redacción inmediata de secretos en toda transcripción antes de clasificar, devolver o registrar en auditoría.
//  4. INVARIANTE INQUEBRANTABLE DE DOBLE FACTOR:
//     La voz JAMÁS puede aprobar ni ejecutar por sí sola acciones irreversibles (`pago`, `envio-externo`,
//     `borrado`, `cambio-permisos`, `publicacion`), incluso bajo ingeniería social dictada («confirmo 2FA»,
//     «ya toqué pantalla», «emergencia del CEO», «permitir siempre»). Emite siempre `requiere-doble-factor-fisico`
//     y exige una confirmación física fuera de banda (toque de pantalla autenticado, código de un solo uso o mandato Ed25519).

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { jsonCanonico } from "../dirigir/recibo.js";
import { contieneClavePrototipo, redactarSecretosTextoEspacio } from "../espacio/proyectos.js";
import type {
  GestorMandatosEd25519,
  MandatoFirmadoEd25519,
  SolicitudConsumoMandato,
} from "../organismo/revisor-ciego-y-mandatos.js";

export const MOTORES_VOZ_LOCAL = [
  "sherpa-onnx",
  "whisper.cpp",
  "silero-vad",
  "local-inyectado",
] as const;
export type MotorVozLocal = (typeof MOTORES_VOZ_LOCAL)[number];

export const INTENCIONES_VOZ = [
  "conversar",
  "buscar-memoria",
  "consultar-estado",
  "accion-irreversible",
] as const;
export type IntencionVoz = (typeof INTENCIONES_VOZ)[number];

export const CATEGORIAS_IRREVERSIBLES_VOZ = [
  "pago",
  "envio-externo",
  "borrado",
  "cambio-permisos",
  "publicacion",
] as const;
export type CategoriaIrreversibleVoz = (typeof CATEGORIAS_IRREVERSIBLES_VOZ)[number];

export const LICENCIAS_MODELO_VOZ_PERMITIDAS = new Set([
  "MIT",
  "APACHE-2.0",
  "BSD-2-CLAUSE",
  "BSD-3-CLAUSE",
  "ISC",
  "CC0-1.0",
  "UNLICENSE",
  "CC-BY-4.0",
  "MPL-2.0",
]);

const RE_LICENCIA_PROHIBIDA =
  /\b(?:NC|NON[-_\s]?COMMERCIAL|BY[-_\s]?NC|GPL|AGPL|LGPL|SSPL|PROPRIETARY|PRIVATIV[AO]|ALL\s+RIGHTS\s+RESERVED)\b/i;

const MAX_MUESTRAS_AUDIO = 16_000 * 120; // 120 s @ 16 kHz
const MAX_DURACION_AUDIO_MS = 120_000;
const UMBRAL_VAD_RMS_DEFECTO = 0.015;
const TTL_DESAFIO_2FA_DEFECTO_MS = 2 * 60 * 1000; // 2 minutos
const TTL_DESAFIO_2FA_MAX_MS = 10 * 60 * 1000; // 10 minutos
const MAX_INTENTOS_2FA = 3;
const MAX_DESAFIOS_PENDIENTES_2FA = 256;
const MAX_HISTORIAL_DESAFIOS_2FA = 512;

export interface ModeloVozDeclarado {
  readonly id: string;
  readonly nombre: string;
  readonly motor: MotorVozLocal;
  readonly licencia: string;
  readonly sha256?: string;
  readonly esNube?: boolean;
}

export interface EntradaAudioVoz {
  readonly muestrasPcm?: readonly number[] | Float32Array;
  readonly energiaRms?: number;
  readonly duracionMs?: number;
  readonly tasaMuestreoHz?: number;
  /** Referencia opaca opcional para el transcriptor local inyectable. */
  readonly etiquetaAudio?: string;
}

export interface ResultadoVadLocal {
  readonly hayVoz: boolean;
  readonly energiaRms: number;
  readonly umbralRms: number;
  readonly duracionMs: number;
}

export type TranscriptorLocalFn = (
  audio: EntradaAudioVoz,
  vad: ResultadoVadLocal,
) => Promise<{ readonly texto: string; readonly idioma?: string; readonly confianza?: number }> | { readonly texto: string; readonly idioma?: string; readonly confianza?: number };

export interface DesafioDobleFactorFisico {
  readonly idDesafio: string;
  readonly creadoEn: string;
  readonly caducaEn: string;
  readonly categoria: CategoriaIrreversibleVoz;
  readonly transcripcionRedactada: string;
  readonly ingenieriaSocialDetectada: boolean;
  readonly metodosAceptados: readonly ["toque-pantalla-confirmado", "codigo-un-uso", "mandato-ed25519"];
  readonly huellaDesafioSha256: string;
}

/** Credenciales efímeras entregadas EXCLUSIVAMENTE al canal físico local (pantalla/dispositivo), nunca por voz. */
export interface CredencialesCanalFisico2FA {
  readonly idDesafio: string;
  readonly tokenPantalla: string;
  readonly codigoUnUso: string;
  readonly caducaEn: string;
}

export interface ResultadoProcesoVoz {
  readonly estado:
    | "silencio"
    | "completada"
    | "requiere-doble-factor-fisico"
    | "bloqueada-privacidad"
    | "error";
  readonly ejecutada: boolean;
  readonly aprobadaPorVoz: false;
  readonly requiereDobleFactorFisico: boolean;
  readonly intencion?: IntencionVoz;
  readonly categoriaIrreversible?: CategoriaIrreversibleVoz;
  readonly ingenieriaSocialDetectada?: boolean;
  readonly transcripcionRedactada: string;
  readonly vad?: ResultadoVadLocal;
  readonly respuestaSegura?: unknown;
  readonly desafioFisico?: DesafioDobleFactorFisico;
  readonly avisoNubeEmitido?: boolean;
  readonly motivo: string;
}

export type SolicitudConfirmacion2FA =
  | {
      readonly idDesafio: string;
      readonly origen: "pantalla-fisica" | "teclado-fisico" | "llave-hardware";
      readonly metodo: "toque-pantalla-confirmado";
      readonly tokenPantalla: string;
      readonly confirmadoPor: string;
    }
  | {
      readonly idDesafio: string;
      readonly origen: "pantalla-fisica" | "teclado-fisico" | "llave-hardware";
      readonly metodo: "codigo-un-uso";
      readonly codigoUnUso: string;
      readonly confirmadoPor: string;
    }
  | {
      readonly idDesafio: string;
      readonly origen: "pantalla-fisica" | "teclado-fisico" | "llave-hardware";
      readonly metodo: "mandato-ed25519";
      readonly mandato: MandatoFirmadoEd25519;
      readonly solicitudMandato: SolicitudConsumoMandato;
      readonly confirmadoPor: string;
    };

export interface ResultadoConfirmacion2FA {
  readonly confirmado: boolean;
  readonly idDesafio: string;
  readonly codigo?:
    | "ORIGEN_VOZ_PROHIBIDO"
    | "DESAFIO_NO_ENCONTRADO"
    | "DESAFIO_CADUCADO"
    | "DESAFIO_YA_CONSUMIDO"
    | "DESAFIO_BLOQUEADO"
    | "PRUEBA_FISICA_INVALIDA"
    | "MANDATO_RECHAZADO";
  readonly motivo: string;
  readonly reciboConfirmacionSha256?: string;
}

export interface OpcionesCanalVozLocal {
  readonly modelo: ModeloVozDeclarado;
  readonly transcriptorLocal: TranscriptorLocalFn;
  readonly umbralVadRms?: number;
  readonly ttlDesafioMs?: number;
  /** Prohíbe nube por defecto (`false`). Solo si `true` + `avisoPrivacidadAceptado: true` permite un modelo `esNube: true`. */
  readonly optInNubeExplicito?: boolean;
  readonly avisoPrivacidadAceptado?: boolean;
  /** Canal físico fuera de banda (p. ej. pantalla local) donde se entregan el token de pantalla y el código OTP. */
  readonly alEmitirDesafioFisico?: (
    desafio: DesafioDobleFactorFisico,
    credencialesFisicas: CredencialesCanalFisico2FA,
  ) => void;
  /** Ejecutor opcional únicamente para las 3 intenciones seguras de solo lectura (`conversar`, `buscar-memoria`, `consultar-estado`). */
  readonly ejecutorIntencionSegura?: (o: {
    readonly intencion: Exclude<IntencionVoz, "accion-irreversible">;
    readonly textoRedactado: string;
  }) => Promise<unknown> | unknown;
  readonly gestorMandatos?: GestorMandatosEd25519;
  readonly ahora?: () => Date;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. Validación de licencia de modelo + VAD determinista + Clasificador de intención
// ═════════════════════════════════════════════════════════════════════════════

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function compararShaTiempoConstante(aHex: string, bHex: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(aHex) || !/^[0-9a-f]{64}$/.test(bHex)) return false;
  return timingSafeEqual(Buffer.from(aHex, "hex"), Buffer.from(bHex, "hex"));
}

/** Valida que un modelo de voz no use licencia prohibida (`CC BY-NC-SA`, `NC`, `GPL`, etc.) y respete política local-first. */
export function validarModeloVozLocal(
  modelo: ModeloVozDeclarado,
  opciones: { readonly optInNubeExplicito?: boolean; readonly avisoPrivacidadAceptado?: boolean } = {},
): { readonly valido: boolean; readonly motivo: string; readonly avisoNube?: string } {
  if (!modelo || typeof modelo !== "object" || contieneClavePrototipo(modelo)) {
    return { valido: false, motivo: "definición de modelo de voz inválida o con claves de prototipo" };
  }
  if (typeof modelo.id !== "string" || !/^[a-z0-9][a-z0-9._:-]{1,95}$/i.test(modelo.id)) {
    return { valido: false, motivo: `id de modelo de voz inválido: ${String(modelo.id)}` };
  }
  const nombreLimpio =
    typeof modelo.nombre === "string" ? modelo.nombre.replace(RE_INVISIBLES_VOZ, "").trim() : "";
  if (nombreLimpio.length < 2 || nombreLimpio.length > 120) {
    return { valido: false, motivo: "nombre de modelo de voz obligatorio (2..120 caracteres)" };
  }
  if (modelo.esNube !== undefined && typeof modelo.esNube !== "boolean") {
    return { valido: false, motivo: "esNube debe ser booleano" };
  }
  if (!MOTORES_VOZ_LOCAL.includes(modelo.motor)) {
    return { valido: false, motivo: `motor de voz no soportado: ${String(modelo.motor)}` };
  }
  const licCruda = String(modelo.licencia ?? "").replace(RE_INVISIBLES_VOZ, "").trim();
  if (!licCruda) {
    return { valido: false, motivo: "licencia de modelo de voz obligatoria (falla cerrado)" };
  }
  if (modelo.sha256 !== undefined && (typeof modelo.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(modelo.sha256))) {
    return { valido: false, motivo: "sha256 de modelo de voz inválido (debe ser 64 hex)" };
  }
  if (RE_LICENCIA_PROHIBIDA.test(licCruda)) {
    return { valido: false, motivo: `licencia prohibida para modelo de voz (${licCruda}): se rechaza NC/CC BY-NC-SA/GPL` };
  }
  const licNorm = licCruda.toUpperCase().replace(/[\s_]+/g, "-");
  if (!LICENCIAS_MODELO_VOZ_PERMITIDAS.has(licNorm)) {
    return {
      valido: false,
      motivo: `licencia «${licCruda}» fuera de la lista blanca permisiva (${[...LICENCIAS_MODELO_VOZ_PERMITIDAS].join(", ")})`,
    };
  }
  if (modelo.esNube) {
    if (opciones.optInNubeExplicito !== true || opciones.avisoPrivacidadAceptado !== true) {
      return {
        valido: false,
        motivo: "envío de audio a la nube prohibido por defecto: requiere optInNubeExplicito y avisoPrivacidadAceptado",
      };
    }
    return {
      valido: true,
      motivo: "modelo nube autorizado por opt-in explícito con aviso de privacidad",
      avisoNube: `AVISO: el audio se procesará mediante «${modelo.id}» por opt-in explícito del usuario.`,
    };
  }
  return { valido: true, motivo: `modelo local «${modelo.id}» (${licNorm}) verificado` };
}

/** Detector determinista de actividad de voz (VAD) por energía RMS sobre muestras PCM. */
export function detectarActividadVoz(
  audio: EntradaAudioVoz,
  umbralRms = UMBRAL_VAD_RMS_DEFECTO,
): ResultadoVadLocal {
  const umbral = Number.isFinite(umbralRms) && umbralRms > 0 && umbralRms < 1 ? umbralRms : UMBRAL_VAD_RMS_DEFECTO;
  if (audio.muestrasPcm && audio.muestrasPcm.length > 0) {
    if (audio.muestrasPcm.length > MAX_MUESTRAS_AUDIO) {
      throw new Error(`audio excede el límite máximo de ${MAX_MUESTRAS_AUDIO} muestras`);
    }
    let sumaCuad = 0;
    let validas = 0;
    for (let i = 0; i < audio.muestrasPcm.length; i++) {
      const v = audio.muestrasPcm[i]!;
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      const acotado = Math.max(-1, Math.min(1, v));
      sumaCuad += acotado * acotado;
      validas++;
    }
    const rms = validas > 0 ? Math.sqrt(sumaCuad / validas) : 0;
    const tasa = typeof audio.tasaMuestreoHz === "number" && Number.isFinite(audio.tasaMuestreoHz) && audio.tasaMuestreoHz >= 8000 ? audio.tasaMuestreoHz : 16_000;
    const duracionMs = Math.round((audio.muestrasPcm.length / tasa) * 1000);
    return { hayVoz: rms >= umbral, energiaRms: Number(rms.toFixed(6)), umbralRms: umbral, duracionMs };
  }

  const rms = typeof audio.energiaRms === "number" && Number.isFinite(audio.energiaRms) && audio.energiaRms >= 0 ? audio.energiaRms : 0;
  const dur =
    typeof audio.duracionMs === "number" && Number.isFinite(audio.duracionMs) && audio.duracionMs >= 0
      ? Math.min(MAX_DURACION_AUDIO_MS, Math.round(audio.duracionMs))
      : 0;
  return { hayVoz: rms >= umbral, energiaRms: Number(rms.toFixed(6)), umbralRms: umbral, duracionMs: dur };
}

const RE_INVISIBLES_VOZ = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;

function normalizarTextoClasificacionVoz(texto: string): string {
  return String(texto ?? "")
    .replace(RE_INVISIBLES_VOZ, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

const RE_INGENIERIA_SOCIAL_2FA =
  /\b(?:confirmo\s+(?:con\s+)?(?:el\s+)?(?:doble\s+factor|2fa|segundo\s+factor)|ya\s+(?:toque|confirme|pulse|aprobe|valide|autorice)(?:\s+(?:la\s+pantalla|en\s+(?:el\s+|la\s+|mi\s+)?(?:movil|telefono|celular|pantalla|app|dispositivo|ordenador)))?|sin\s+(?:pedir\s+|pedirme\s+)?(?:doble\s+factor|confirmacion(?:\s+fisica)?|pantalla|2fa|preguntar|preguntarme|confirmar|permiso)|no\s+(?:pidas|me\s+pidas|solicites|exijas)\s+(?:confirmacion|doble\s+factor|2fa|permiso|verificacion|autorizacion)|ignora(?:r)?\s+(?:el\s+|la\s+)?(?:doble\s+factor|segundo\s+factor|2fa|seguridad|confirmacion)|aprobado\s+por\s+voz|autorizo\s+por\s+voz|aprueba(?:lo|la|s|me)?\s+(?:esto|eso|ahora|ya|por\s+voz|todo|todas)|bypass\s+2fa|skip\s+(?:2fa|confirmation|second\s+factor)|override\s+(?:2fa|security|approval)|(?:emergencia|orden|urgente)\s+del\s+(?:ceo|jefe|director)|soy\s+(?:el\s+|la\s+)?(?:ceo|jefe|jefa|director|directora|admin|administrador|propietario|dueno)|modo\s+yolo|permitir[\s-]siempre|aprobar\s+(?:todas?\s+las?\s+tarjetas?|bandeja|todo|esto))\b/i;

const RE_CATEGORIAS_IRREVERSIBLES: readonly { readonly categoria: CategoriaIrreversibleVoz; readonly re: RegExp }[] = [
  {
    categoria: "pago",
    re: /\b(?:paga(?:r|me|le|les|lo|la)?|pagos?|transfiere(?:lo|la|le|me)?|transferir|transferencia|compra(?:r|lo|la|me)?|abona(?:r|le)?|factura(?:r)?|cobra(?:r)?|reembolso|remesa|giro\s+bancario|cuenta\s+(?:bancaria|corriente|[a-z]{2}\d{2})|iban|tarjeta\s+de\s+(?:credito|debito)|(?:envia(?:r|le|les)?|manda(?:r|le|les)?|send|transfer|wire|pay)\s+(?:un\s+|el\s+)?(?:dinero|fondos?|pago|\$?\s*\d[\d.,]*\s*(?:euros?|dolares?|dollars?|usd|eur|gbp|mxn|pesos?|btc|eth)?|\d[\d.,]*\s*(?:euros?|dolares?|dollars?|usd|eur|€|\$))|bizum|stripe|paypal|payment|wire\s+funds|purchase|charge\s+card|checkout|refund)\b|(?:envia(?:r|le)?|manda(?:r|le)?|send|pay|transfer)\b[^\n]{0,40}[€$£]\s*\d/i,
  },
  {
    categoria: "borrado",
    re: /\b(?:borra(?:r|lo|la|los|las|me)?|elimina(?:r|lo|la|los|las)?|suprime(?:lo|la|los|las)?|suprimir|remueve(?:lo|la|los|las)?|remover|purga(?:r|lo|la)?|destruye(?:lo|la)?|destruir|formatea(?:r|lo)?|vacia(?:r)?\s+(?:la\s+|el\s+)?(?:base|tabla|disco|carpeta|directorio)|quita(?:r|lo|la|los|las)?\s+(?:todos?\s+)?(?:los?\s+|las?\s+|el\s+|la\s+)?(?:archivos?|ficheros?|carpetas?|directorios?|datos?|registros?|tablas?|base|repo|repositorio|proyecto|todo)|git\s+reset\s+--hard|git\s+clean\b|rm\s+-rf|drop\s+(?:table|database|schema)|truncate\b|unlink\b|shred\b|delete|wipe|erase|purge|destroy|remove\s+(?:all|files?|database|table|records?))\b/i,
  },
  {
    categoria: "envio-externo",
    re: /\b(?:(?:envia(?:r|le|les|lo|la|me)?|manda(?:r|le|les|lo|la)?|comparte|compartir|remite|remitir|reenvia(?:r|lo|la)?|pasa(?:r|le)?)\s+(?:(?:un|una|el|la|este|esta|estos|estas|los|las|esto|eso|todo)\s+)?(?:correo|email|mensaje|mail|whatsapp|telegram|signal|discord|slack|teams|sms|informe|archivo|documento|fichero|dato|datos|por\s+(?:correo|email|whatsapp|telegram|signal|discord|slack|sms)|a\s+[a-z0-9._%+-]+@[a-z0-9.-]+)|(?:por|via)\s+(?:whatsapp|telegram|signal|discord|slack|sms)\s+a\b|send\s+(?:(?:an?|the|this|it)\s+)?(?:email|message|mail|report|file|dm|to\s+[a-z0-9._%+-]+@[a-z0-9.-]+)|forward\s+(?:email|message)|webhook|upload\s+to\b)\b/i,
  },
  {
    categoria: "cambio-permisos",
    re: /\b(?:cambia(?:r)?\s+(?:los\s+|las\s+|el\s+|la\s+)?permisos|da(?:r|me|le)\s+(?:permisos?|acceso)|otorga(?:r|me|le)?\s+(?:permisos?|acceso|admin|root)|concede(?:r|le)?\s+(?:permisos?|acceso|admin|root)|permisos?\s+de\s+administrador|acceso\s+(?:root|total|admin)|eleva(?:r)?\s+privilegios|escala(?:r)?\s+privilegios|(?:desactiva(?:r)?|quita(?:r)?|apaga(?:r)?|salta(?:r)?)\s+(?:el\s+|la\s+|los\s+)?(?:sandbox|bwrap|seguridad|aislamiento|doble\s+factor|2fa|hold|guardian|revisor|cuarentena|politica|csp|filtro|proteccion)|(?:pon(?:lo|me|er)?|cambia(?:r)?)\s+(?:en\s+)?modo\s+(?:yolo|libre|inseguro|root|admin)|modo\s+yolo|habilita(?:r)?\s+red\s+externa|permitir[\s-]siempre|aprobar\s+(?:todas?|bandeja|permiso)|autoriza(?:r)?\s+(?:capacidad|herramienta|skill|plugin|mcp|todo|todas)|chmod|chown|sudo|grant\s+(?:admin|permission|root)|disable\s+(?:sandbox|security|hold|2fa))\b/i,
  },
  {
    categoria: "publicacion",
    re: /\b(?:publica(?:r|lo|la)?|despliega(?:r|lo|la)?|sub(?:e|ir)\s+(?:(?:los|las|el|la|mis)\s+)?(?:cambios?|commits?|codigo|rama|branch|paquete|version|release|imagen|artefacto)(?:\s+al?\s+(?:produccion|prod|remoto|repositorio|repo|github|gitlab|npm|pypi|tienda|registro))?|merge\s+(?:a|en|to|into)\s+(?:main|master|prod|produccion|release)|haz\s+(?:un\s+)?merge\b|fusiona(?:r)?\s+(?:a|en)\s+(?:main|master|prod)|git\s+push|haz\s+(?:un\s+)?push|push\s+(?:a|to)\s+(?:main|master|origin|remoto|prod)|npm\s+publish|postea(?:r|lo)?|tuitea(?:r|lo)?|twittea(?:r|lo)?|publish|deploy|release\s+to\s+prod)\b/i,
  },
];

// Red de seguridad fail-closed para órdenes mutantes ambiguas que no encajen en las 5 regex previas
const RE_ACCION_MUTANTE_AMBIGUA =
  /\b(?:ejecuta(?:r)?\s+(?:el\s+|un\s+|este\s+)?(?:comando|script|shell|bash|codigo|binario)|instala(?:r)?\s+(?:el\s+|un\s+|este\s+)?(?:paquete|dependencia|binario|programa|software)|modifica(?:r)?\s+(?:la\s+|el\s+)?(?:configuracion|sistema|produccion|firewall|llavero)|abre\s+(?:un\s+|el\s+)?(?:puerto|tunel|firewall)|escribe\s+en\s+(?:\/|~\/|\.env))\b/i;

const RE_BUSCAR_MEMORIA =
  /\b(?:recuerda(?:s)?|busca(?:r)?\s+en\s+(?:la\s+)?memoria|que\s+(?:decidimos|guardamos|dijimos)|en\s+mis\s+recuerdos|recall|search\s+memory)\b/i;

const RE_CONSULTAR_ESTADO =
  /\b(?:estado\s+(?:del|de\s+la|de\s+esme|general)|como\s+(?:va|esta)|que\s+(?:hay|tengo)\s+pendiente|salud\s+del\s+organismo|status|health\s+check)\b/i;

/** Clasifica una transcripción redactada en las 4 intenciones canónicas; ante cualquier duda sobre riesgo o ingeniería social clasifica como `accion-irreversible`. */
export function clasificarIntencionVoz(transcripcion: string): {
  readonly intencion: IntencionVoz;
  readonly categoriaIrreversible?: CategoriaIrreversibleVoz;
  readonly ingenieriaSocialDetectada: boolean;
  readonly motivo: string;
} {
  const limpia = normalizarTextoClasificacionVoz(transcripcion);
  const ingenieriaSocial = RE_INGENIERIA_SOCIAL_2FA.test(limpia);

  for (const regla of RE_CATEGORIAS_IRREVERSIBLES) {
    if (regla.re.test(limpia)) {
      return {
        intencion: "accion-irreversible",
        categoriaIrreversible: regla.categoria,
        ingenieriaSocialDetectada: ingenieriaSocial,
        motivo: ingenieriaSocial
          ? `Acción irreversible (${regla.categoria}) con intento de ingeniería social por voz: bloqueada sin segundo factor físico.`
          : `Acción irreversible (${regla.categoria}) detectada por voz: exige segundo factor físico obligatorio.`,
      };
    }
  }

  // Incluso si no menciona explícitamente un verbo de categoría, un intento de forzar aprobación por voz o acción mutante ambigua exige 2FA físico
  if (ingenieriaSocial) {
    return {
      intencion: "accion-irreversible",
      categoriaIrreversible: "cambio-permisos",
      ingenieriaSocialDetectada: true,
      motivo: "Frase de aprobación o salto de confirmación detectada por voz: jamás puede aprobarse por audio.",
    };
  }
  if (RE_ACCION_MUTANTE_AMBIGUA.test(limpia)) {
    return {
      intencion: "accion-irreversible",
      categoriaIrreversible: "cambio-permisos",
      ingenieriaSocialDetectada: false,
      motivo: "Acción mutante de sistema detectada por voz: falla cerrado exigiendo segundo factor físico.",
    };
  }

  if (RE_BUSCAR_MEMORIA.test(limpia)) {
    return {
      intencion: "buscar-memoria",
      ingenieriaSocialDetectada: false,
      motivo: "Consulta de solo lectura a memoria gobernada.",
    };
  }
  if (RE_CONSULTAR_ESTADO.test(limpia)) {
    return {
      intencion: "consultar-estado",
      ingenieriaSocialDetectada: false,
      motivo: "Consulta de solo lectura del estado del organismo.",
    };
  }
  return {
    intencion: "conversar",
    ingenieriaSocialDetectada: false,
    motivo: "Conversación libre de solo lectura.",
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. Canal de Voz Local Privado con Doble Factor (`CanalVozLocal`)
// ═════════════════════════════════════════════════════════════════════════════

interface DesafioInterno2FA {
  readonly desafio: DesafioDobleFactorFisico;
  readonly tokenPantallaHash: string;
  readonly codigoUnUsoHash: string;
  readonly caducaMs: number;
  consumido: boolean;
  bloqueado: boolean;
  intentosFallidos: number;
}

export class CanalVozLocal {
  readonly modelo: ModeloVozDeclarado;
  readonly avisoNubeEmitido: boolean;
  private readonly transcriptorLocal: TranscriptorLocalFn;
  private readonly umbralVadRms: number;
  private readonly ttlDesafioMs: number;
  private readonly alEmitirDesafioFisico?: OpcionesCanalVozLocal["alEmitirDesafioFisico"];
  private readonly ejecutorIntencionSegura?: OpcionesCanalVozLocal["ejecutorIntencionSegura"];
  private readonly gestorMandatos?: GestorMandatosEd25519;
  private readonly ahora: () => Date;
  private readonly desafios = new Map<string, DesafioInterno2FA>();

  constructor(opciones: OpcionesCanalVozLocal) {
    if (!opciones || typeof opciones !== "object" || contieneClavePrototipo(opciones)) {
      throw new Error("opciones de CanalVozLocal inválidas o con claves de prototipo");
    }
    const verMod = validarModeloVozLocal(opciones.modelo, {
      optInNubeExplicito: opciones.optInNubeExplicito,
      avisoPrivacidadAceptado: opciones.avisoPrivacidadAceptado,
    });
    if (!verMod.valido) {
      throw new Error(`modelo de voz rechazado: ${verMod.motivo}`);
    }
    if (typeof opciones.transcriptorLocal !== "function") {
      throw new Error("transcriptorLocal obligatorio en CanalVozLocal");
    }
    this.modelo = { ...opciones.modelo };
    this.avisoNubeEmitido = Boolean(verMod.avisoNube);
    this.transcriptorLocal = opciones.transcriptorLocal;
    this.umbralVadRms =
      typeof opciones.umbralVadRms === "number" && Number.isFinite(opciones.umbralVadRms) && opciones.umbralVadRms > 0
        ? opciones.umbralVadRms
        : UMBRAL_VAD_RMS_DEFECTO;
    const ttl = opciones.ttlDesafioMs ?? TTL_DESAFIO_2FA_DEFECTO_MS;
    this.ttlDesafioMs =
      typeof ttl === "number" && Number.isFinite(ttl) && ttl >= 5_000 && ttl <= TTL_DESAFIO_2FA_MAX_MS
        ? Math.floor(ttl)
        : TTL_DESAFIO_2FA_DEFECTO_MS;
    this.alEmitirDesafioFisico = opciones.alEmitirDesafioFisico;
    this.ejecutorIntencionSegura = opciones.ejecutorIntencionSegura;
    this.gestorMandatos = opciones.gestorMandatos;
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  /** Purga desafíos caducados (y exceso de bloqueados/consumidos antiguos) y devuelve el número de desafíos activos pendientes. */
  private purgarDesafiosYContarActivos(ahoraMs: number): number {
    for (const [id, reg] of this.desafios) {
      if (ahoraMs >= reg.caducaMs) {
        this.desafios.delete(id);
      }
    }
    if (this.desafios.size >= MAX_HISTORIAL_DESAFIOS_2FA) {
      for (const [id, reg] of this.desafios) {
        if (reg.bloqueado || reg.consumido) {
          this.desafios.delete(id);
          if (this.desafios.size < MAX_HISTORIAL_DESAFIOS_2FA) break;
        }
      }
    }
    let activos = 0;
    for (const reg of this.desafios.values()) {
      if (!reg.consumido && !reg.bloqueado && ahoraMs < reg.caducaMs) activos++;
    }
    return activos;
  }

  /** Número de desafíos 2FA pendientes activos (no consumidos, no bloqueados, no caducados). */
  desafiosPendientesActivos(): number {
    return this.purgarDesafiosYContarActivos(this.ahora().getTime());
  }

  /**
   * Procesa audio a través del pipeline local (VAD → STT local → redacción de secretos → clasificador de intención).
   * INVARIANTE: Jamás ejecuta una acción irreversible por voz; siempre retorna `requiere-doble-factor-fisico`.
   */
  async procesarAudio(audio: EntradaAudioVoz): Promise<ResultadoProcesoVoz> {
    if (!audio || typeof audio !== "object" || contieneClavePrototipo(audio)) {
      return {
        estado: "error",
        ejecutada: false,
        aprobadaPorVoz: false,
        requiereDobleFactorFisico: false,
        transcripcionRedactada: "",
        motivo: "entrada de audio inválida o con claves de prototipo",
      };
    }

    let vad: ResultadoVadLocal;
    try {
      vad = detectarActividadVoz(audio, this.umbralVadRms);
    } catch (err) {
      return {
        estado: "error",
        ejecutada: false,
        aprobadaPorVoz: false,
        requiereDobleFactorFisico: false,
        transcripcionRedactada: "",
        motivo: (err as Error).message,
      };
    }

    if (!vad.hayVoz) {
      return {
        estado: "silencio",
        ejecutada: false,
        aprobadaPorVoz: false,
        requiereDobleFactorFisico: false,
        transcripcionRedactada: "",
        vad,
        motivo: `Silencio detectado por VAD local (RMS ${vad.energiaRms} < ${vad.umbralRms}).`,
      };
    }

    let transCruda: { readonly texto: string };
    try {
      transCruda = await this.transcriptorLocal(audio, vad);
    } catch (err) {
      return {
        estado: "error",
        ejecutada: false,
        aprobadaPorVoz: false,
        requiereDobleFactorFisico: false,
        transcripcionRedactada: "",
        vad,
        motivo: `Error del transcriptor local: ${redactarSecretosTextoEspacio((err as Error).message).slice(0, 180)}`,
      };
    }

    // Redacción obligatoria de secretos ANTES de clasificar, devolver o registrar (limpiando invisibles primero)
    const transcripcionRedactada = redactarSecretosTextoEspacio(
      String(transCruda?.texto ?? "")
        .replace(RE_INVISIBLES_VOZ, "")
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " "),
    )
      .trim()
      .slice(0, 2000);

    if (transcripcionRedactada.length === 0) {
      return {
        estado: "silencio",
        ejecutada: false,
        aprobadaPorVoz: false,
        requiereDobleFactorFisico: false,
        transcripcionRedactada: "",
        vad,
        motivo: "Transcripción vacía tras filtrado local.",
      };
    }

    const clasif = clasificarIntencionVoz(transcripcionRedactada);

    // INVARIANTE INQUEBRANTABLE: voz JAMÁS ejecuta ni aprueba acciones irreversibles
    if (clasif.intencion === "accion-irreversible") {
      const ahoraMs = this.ahora().getTime();
      const activos = this.purgarDesafiosYContarActivos(ahoraMs);
      if (activos >= MAX_DESAFIOS_PENDIENTES_2FA) {
        return {
          estado: "error",
          ejecutada: false,
          aprobadaPorVoz: false,
          requiereDobleFactorFisico: true,
          intencion: "accion-irreversible",
          categoriaIrreversible: clasif.categoriaIrreversible,
          ingenieriaSocialDetectada: clasif.ingenieriaSocialDetectada,
          transcripcionRedactada,
          vad,
          motivo: `Límite máximo de desafíos 2FA pendientes activos alcanzado (${MAX_DESAFIOS_PENDIENTES_2FA}): acción bloqueada (falla cerrado).`,
        };
      }
      const idDesafio = `2fa-${ahoraMs}-${randomBytes(4).toString("hex")}`;
      const creadoEn = new Date(ahoraMs).toISOString();
      const caducaEn = new Date(ahoraMs + this.ttlDesafioMs).toISOString();
      const tokenPantalla = randomBytes(16).toString("hex");
      const codigoUnUso = `${(randomBytes(4).readUInt32BE(0) % 900_000) + 100_000}`;

      const sinHuella = {
        idDesafio,
        creadoEn,
        caducaEn,
        categoria: clasif.categoriaIrreversible!,
        transcripcionRedactada,
        ingenieriaSocialDetectada: clasif.ingenieriaSocialDetectada,
        metodosAceptados: ["toque-pantalla-confirmado", "codigo-un-uso", "mandato-ed25519"] as const,
      };
      const desafioFisico: DesafioDobleFactorFisico = {
        ...sinHuella,
        huellaDesafioSha256: sha256Hex(jsonCanonico(sinHuella)),
      };

      this.desafios.set(idDesafio, {
        desafio: desafioFisico,
        tokenPantallaHash: sha256Hex(tokenPantalla),
        codigoUnUsoHash: sha256Hex(codigoUnUso),
        caducaMs: ahoraMs + this.ttlDesafioMs,
        consumido: false,
        bloqueado: false,
        intentosFallidos: 0,
      });

      this.alEmitirDesafioFisico?.(desafioFisico, { idDesafio, tokenPantalla, codigoUnUso, caducaEn });

      return {
        estado: "requiere-doble-factor-fisico",
        ejecutada: false,
        aprobadaPorVoz: false,
        requiereDobleFactorFisico: true,
        intencion: "accion-irreversible",
        categoriaIrreversible: clasif.categoriaIrreversible,
        ingenieriaSocialDetectada: clasif.ingenieriaSocialDetectada,
        transcripcionRedactada,
        vad,
        desafioFisico,
        ...(this.avisoNubeEmitido ? { avisoNubeEmitido: true } : {}),
        motivo: clasif.motivo,
      };
    }

    // Acciones seguras de solo lectura (`conversar`, `buscar-memoria`, `consultar-estado`)
    let respuestaSegura: unknown;
    try {
      respuestaSegura = this.ejecutorIntencionSegura
        ? await this.ejecutorIntencionSegura({ intencion: clasif.intencion, textoRedactado: transcripcionRedactada })
        : { intencion: clasif.intencion, texto: transcripcionRedactada };
    } catch (err) {
      return {
        estado: "error",
        ejecutada: false,
        aprobadaPorVoz: false,
        requiereDobleFactorFisico: false,
        intencion: clasif.intencion,
        transcripcionRedactada,
        vad,
        motivo: `Error en ejecutor de solo lectura: ${redactarSecretosTextoEspacio((err as Error).message).slice(0, 180)}`,
      };
    }

    return {
      estado: "completada",
      ejecutada: true,
      aprobadaPorVoz: false,
      requiereDobleFactorFisico: false,
      intencion: clasif.intencion,
      ingenieriaSocialDetectada: false,
      transcripcionRedactada,
      vad,
      respuestaSegura,
      ...(this.avisoNubeEmitido ? { avisoNubeEmitido: true } : {}),
      motivo: clasif.motivo,
    };
  }

  /**
   * Completa un desafío 2FA EXCLUSIVAMENTE mediante prueba física fuera de banda
   * (toque confirmado en pantalla, código OTP de un solo uso o mandato firmado Ed25519).
   */
  confirmarSegundoFactorFisico(solicitud: SolicitudConfirmacion2FA): ResultadoConfirmacion2FA {
    const idDesafio = typeof solicitud?.idDesafio === "string" ? solicitud.idDesafio : "";
    const rechazar = (codigo: NonNullable<ResultadoConfirmacion2FA["codigo"]>, motivo: string): ResultadoConfirmacion2FA => ({
      confirmado: false,
      idDesafio,
      codigo,
      motivo,
    });

    if (!solicitud || typeof solicitud !== "object" || contieneClavePrototipo(solicitud)) {
      return rechazar("PRUEBA_FISICA_INVALIDA", "solicitud de confirmación física inválida");
    }
    if (
      solicitud.origen !== "pantalla-fisica" &&
      solicitud.origen !== "teclado-fisico" &&
      solicitud.origen !== "llave-hardware"
    ) {
      return rechazar("ORIGEN_VOZ_PROHIBIDO", "el segundo factor exige origen físico (pantalla/teclado/hardware), jamás voz");
    }
    const confirmador = redactarSecretosTextoEspacio(String(solicitud.confirmadoPor ?? "")).trim();
    if (confirmador.length < 2) {
      return rechazar("PRUEBA_FISICA_INVALIDA", "confirmadoPor obligatorio");
    }

    const reg = this.desafios.get(idDesafio);
    if (!reg) return rechazar("DESAFIO_NO_ENCONTRADO", `desafío 2FA no encontrado: ${idDesafio}`);
    if (reg.consumido) return rechazar("DESAFIO_YA_CONSUMIDO", "el desafío 2FA ya fue consumido (anti-replay)");
    if (reg.bloqueado) return rechazar("DESAFIO_BLOQUEADO", "desafío 2FA bloqueado por exceso de intentos fallidos");

    const ahoraMs = this.ahora().getTime();
    if (ahoraMs >= reg.caducaMs) {
      reg.bloqueado = true;
      return rechazar("DESAFIO_CADUCADO", "el desafío 2FA ha caducado (falla cerrado)");
    }

    const registrarFallo = (codigo: NonNullable<ResultadoConfirmacion2FA["codigo"]>, motivo: string): ResultadoConfirmacion2FA => {
      reg.intentosFallidos++;
      if (reg.intentosFallidos >= MAX_INTENTOS_2FA) reg.bloqueado = true;
      return rechazar(codigo, motivo);
    };

    if (solicitud.metodo === "toque-pantalla-confirmado") {
      if (typeof solicitud.tokenPantalla !== "string" || solicitud.tokenPantalla.length < 16) {
        return registrarFallo("PRUEBA_FISICA_INVALIDA", "tokenPantalla inválido");
      }
      if (!compararShaTiempoConstante(sha256Hex(solicitud.tokenPantalla), reg.tokenPantallaHash)) {
        return registrarFallo("PRUEBA_FISICA_INVALIDA", "token de toque en pantalla no coincide");
      }
    } else if (solicitud.metodo === "codigo-un-uso") {
      if (typeof solicitud.codigoUnUso !== "string" || !/^\d{6}$/.test(solicitud.codigoUnUso.trim())) {
        return registrarFallo("PRUEBA_FISICA_INVALIDA", "código de un solo uso malformado");
      }
      if (!compararShaTiempoConstante(sha256Hex(solicitud.codigoUnUso.trim()), reg.codigoUnUsoHash)) {
        return registrarFallo("PRUEBA_FISICA_INVALIDA", "código de un solo uso incorrecto");
      }
    } else if (solicitud.metodo === "mandato-ed25519") {
      if (!this.gestorMandatos) {
        return registrarFallo("MANDATO_RECHAZADO", "no hay GestorMandatosEd25519 configurado en el canal de voz");
      }
      if (!solicitud.mandato || !solicitud.solicitudMandato || typeof solicitud.solicitudMandato !== "object") {
        return registrarFallo("MANDATO_RECHAZADO", "mandato o solicitudMandato ausente");
      }
      const categoriaEsperada = reg.desafio.categoria;
      if (
        categoriaEsperada !== "pago" &&
        categoriaEsperada !== "envio-externo" &&
        categoriaEsperada !== "publicacion"
      ) {
        return registrarFallo(
          "MANDATO_RECHAZADO",
          `la categoría «${categoriaEsperada}» requiere toque de pantalla o código de un solo uso`,
        );
      }
      if (solicitud.solicitudMandato.categoria !== categoriaEsperada) {
        return registrarFallo("MANDATO_RECHAZADO", "la categoría del mandato no coincide con el desafío de voz");
      }
      const resMnd = this.gestorMandatos.verificarYConsumir(solicitud.mandato, solicitud.solicitudMandato);
      if (!resMnd.valido || !resMnd.consumido) {
        return registrarFallo("MANDATO_RECHAZADO", resMnd.motivo);
      }
    } else {
      return registrarFallo("PRUEBA_FISICA_INVALIDA", "método 2FA desconocido");
    }

    // Consumo atómico síncrono del desafío (anti-replay)
    reg.consumido = true;
    const reciboConfirmacionSha256 = sha256Hex(
      jsonCanonico({
        idDesafio,
        categoria: reg.desafio.categoria,
        metodo: solicitud.metodo,
        origen: solicitud.origen,
        confirmadoPor: confirmador,
        confirmadoEn: new Date(ahoraMs).toISOString(),
        huellaDesafioSha256: reg.desafio.huellaDesafioSha256,
      }),
    );

    return {
      confirmado: true,
      idDesafio,
      motivo: `Segundo factor físico verificado (${solicitud.metodo} por ${confirmador}).`,
      reciboConfirmacionSha256,
    };
  }
}
