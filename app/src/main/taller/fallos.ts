// Qué fallos son de los que se van solos.
//
// Medido en las tareas reales de este equipo (la curva del Taller, 20-oct): de 46 tareas, 16 acabaron
// con error. Los motivos: «Internal error» del proveedor (7), «Authentication required» (3), «Rate
// limit» (2), «getaddrinfo ETIMEOUT» (2), modelo retirado (1) y «la sesión del motor está cerrada» (3).
//
// Con esto, lo temporal se reintenta solo y lo que necesita al creador (entrar en la cuenta) no se
// reintenta: reintentar lo que no se va a arreglar sólo hace esperar.
import { vueltaDeCorte, type Lectura } from '../conexiones/ventanas'

/** Fallos de red o del proveedor que vuelven solos: la red se cae un rato y vuelve. */
export function esTemporal(motivo: string): boolean {
  return /econnrefused|econnreset|epipe|eai_again|enotfound|eai_noname|etimedout|getaddrinfo|socket hang ?up|fetch failed|network|timeout|timed ?out|\b50[234]\b|bad gateway|gateway time-?out|overloaded|\b529\b/i.test(motivo)
}

/** El «Internal error» del proveedor: genérico y temporal a medias. Se reintenta una vez, no más. */
export function errorDelProveedor(motivo: string): boolean {
  return /internal error/i.test(motivo)
}

/** La sesión del motor se cerró: se puede abrir otra y seguir por donde iba. */
export function sesionMuerta(motivo: string): boolean {
  return /sesión con la IA está cerrada|sesión del motor está cerrada|sesion del motor esta cerrada|session (is )?closed|not connected|connection closed|sesion cerrada/i.test(motivo)
}

/** Fallos que necesitan al creador (entrar en su cuenta): reintentarlos no arregla nada. */
export function necesitaSesion(motivo: string): boolean {
  // y la clave que falta («Gemini API key is missing or not configured»): también la pone el creador
  // y la sesión de OAuth que caducó («OAuth token has expired»): hay que volver a entrar (revisión del 7-nov, B-11)
  return /auth(entication|enticate)? required|authmethods|not authenticated|unauthori[sz]ed|sign in|log ?in required|run \/login|no authentication method selected|set an auth method|api key (is )?(missing|not (set|configured))|missing (an? )?api key|oauth token (has )?expired|token (has )?expired|re-?authenticate/i.test(motivo)
}

/** La clave de API que el proveedor rechaza: mal pegada, caducada o revocada (revisión del 7-nov, B-62). Con el motor
 *  propio y una clave de OpenRouter mala, la tarea moría como «fallo de calidad» del modelo y nadie decía «revisa tu
 *  clave». La arregla el creador; mientras, otro de sus motores puede seguir. «User not found» es el 401 de OpenRouter. */
export function claveRechazada(motivo: string): boolean {
  return /no auth credentials|incorrect api key|api key not valid|invalid[ _-]?(x-)?api[ _-]?key|api key (is )?(invalid|expired|revoked|missing|not (set|configured|found))|missing api[ _-]?key|\b401\b|user not found/i.test(motivo)
}

/** La cuenta del motor se quedó sin uso (lo gratis, los créditos o el saldo). No es el tropiezo de un modelo: es la
 *  cuenta entera, así que cambiar a otro modelo del mismo motor no sirve — hace falta OTRO motor. Medido en este equipo
 *  (19-oct, tres tareas muertas): OpenCode Zen dice «Free usage limit reached. Subscribe to OpenCode Go to keep going»,
 *  que no casaba con ningún patrón de límite y mataba la tarea. Un límite de ritmo (429) sí se arregla con otro modelo. */
export function cuotaAgotada(motivo: string): boolean {
  // Los de la revisión del 7-nov (B-09..B-11): Codex («You've hit your usage limit»), Claude Code («You've hit your limit ·
  // resets 5pm», «5-hour limit reached»), la cuota de facturación de OpenAI («Quota exceeded. Check your plan and billing
  // details», que sin esto se esperaba como un 429) y los créditos de OpenRouter («requires more credits… can only afford»,
  // y el tope diario de sus modelos gratis, que es de la cuenta entera aunque diga «rate limit»).
  return /usage limit reached|free (usage|tier) limit|subscribe to|insufficient.{0,20}(credit|balance|fund|quota)|\b402\b|payment required|out of credits|exceeded your (current )?quota|no available quota|exhausted your (daily )?quota|credit balance|hit your ([a-z0-9-]+ )?limit|[0-9]+-hour limit|plan and billing|billing details|requires more credits|can only afford|free-models-per-day/i.test(motivo)
}

/** Las horas que un motor sin salida (cuota agotada o sin sesión) queda fuera del relevo: lo gratis suele volver al día,
 *  y la cuenta, cuando entras. Una sola constante: el relevo (taller.ts) y la vista (noListos, en el renderer) usan la misma. */
export const SIN_SALIDA_MS = 6 * 3600_000

/** Hasta cuándo queda fuera un motor que se quedó sin salida en la tarea `t`: un corte por cuota, hasta que vuelva la
 *  ventana que lo causó si su programa lo dijo al cortar (conexiones/ventanas.ts); lo demás (la sesión, la clave), el
 *  supuesto. Lo usan el relevo (taller.ts) y el encargo sin elegir (preferido.ts). */
export function fueraHasta(t: { error?: string; inicio?: number; fin?: number }, lectura: Lectura | undefined): number {
  const fin = t.fin ?? t.inicio ?? 0
  return t.error && cuotaAgotada(t.error) ? vueltaDeCorte(fin, lectura, SIN_SALIDA_MS) : fin + SIN_SALIDA_MS
}

/** El límite de ritmo: demasiadas peticiones a la vez (los modelos gratis aceptan pocas). Se arregla con otro modelo o
 *  esperando; no es la cuenta agotada. Incluye el «Quota exceeded» a secas de Gemini, que es por minuto (vuelta 13). */
export function limiteDeRitmo(motivo: string): boolean {
  return /rate limit|too many requests|\b429\b|quota exceeded/i.test(motivo)
}

/** Sin salida con este motor: su cuenta se agotó o necesita que entres. Otro de tus motores sí puede seguir. */
export function motorSinSalida(motivo: string): boolean {
  return cuotaAgotada(motivo) || necesitaSesion(motivo) || claveRechazada(motivo)
}

/** El límite contado con palabras (revisión del 7-nov, B-13): algunos adaptadores no lanzan el error, lo dicen como el
 *  último mensaje y acaban «end_turn», y la tarea quedaba «lista» con el aviso de cuota y sin relevo. Conservador, como la
 *  negativa: solo si el ÚLTIMO mensaje del turno es corto, no cita nada (un motor que trabaja en el manejo de un límite lo
 *  cita entre comillas o en código) y es un límite de cuenta o de sesión. Devuelve el mensaje, para tratarlo como el error. */
export function sinSalidaEnTexto(texto: string | undefined): string | null {
  const t = texto?.trim()
  if (!t || t.length > 240 || /[`"«»“”]/.test(t)) return null
  return motorSinSalida(t) ? t : null
}

/** El turno acabó después de que le dijeras que no a algo: la tarea no terminó (no es «lista») y no es culpa del motor. */
export function denegadoPorTi(motivo: string): boolean {
  return /^no terminó: le dijiste que no/i.test(motivo)
}

/** Lo que dice una tarea que no terminó porque le negaste permisos: a qué, y que puedes contestarle para que siga. */
export function noTermino(denegados: readonly string[]): string {
  const mas = denegados.length > 1 ? ` y a ${denegados.length - 1} más` : ''
  // el permiso puede llevar al lado lo que el modelo dice que hace: aquí basta la orden
  const orden = denegados[0].split(' · el modelo dice')[0]
  return `No terminó: le dijiste que no a «${orden}»${mas}. Contéstale para que siga, o revisa lo que hizo.`
}

/** ¿Dice este error algo de la CALIDAD del motor o del modelo? Lo temporal (la red, la saturación), la sesión que se cae,
 *  el límite de ritmo y lo que pide al creador (entrar, la cuota) tienen cada uno su arreglo —reintentar, reabrir, otro
 *  modelo, entrar, esperar o relevar—; contarlos como fallo castigaría para siempre a un buen motor por un mal rato. Lo
 *  demás —se negó, se cayó sin decidir («Internal error»), murió— sí cuenta. Lo que no terminó porque le dijiste que no, no. Lo usan el relevo, Automático y la vista. */
export function cuentaComoFallo(motivo: string): boolean {
  return !(esTemporal(motivo) || sesionMuerta(motivo) || limiteDeRitmo(motivo) || motorSinSalida(motivo) || denegadoPorTi(motivo))
}
