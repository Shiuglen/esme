// Cálculos de la vista del Taller: duraciones, orden de la planta, la micrográfica en el tiempo y el silencio de un motor.
import type { TareaTaller } from '../lib/bridge'
import { claveRechazada, cuotaAgotada, limiteDeRitmo, necesitaSesion } from '../../main/taller/fallos'
import { DONDE_CLAVES } from '../../main/donde-claves'

const MS_CUBO = 1500
export const ACTIVAS: TareaTaller['estado'][] = ['preparando', 'trabajando', 'esperando']
export const activa = (t: TareaTaller) => ACTIVAS.includes(t.estado)

const dos = (n: number) => String(n).padStart(2, '0')
export function duracion(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return h ? `${h}:${dos(m)}:${dos(s % 60)}` : `${m}:${dos(s % 60)}`
}

/** El código de barras del turno: los 40 cubos de actividad muestreados a píldoras que conservan sus picos (máximo por ventana). */
export function barrasDe(actividad: number[], cuantas = 14): number[] {
  const out: number[] = []
  const por = actividad.length / cuantas
  for (let i = 0; i < cuantas; i++) {
    const desde = Math.floor(i * por), hasta = Math.max(desde + 1, Math.floor((i + 1) * por))
    out.push(Math.max(...actividad.slice(desde, hasta), 0))
  }
  return out
}

/** Qué tareas tienen máquina en la planta: lo que está en marcha primero, luego lo más reciente. Ocho como mucho. */
export function ordenPlanta(ts: TareaTaller[]): string[] {
  const recientes = (a: TareaTaller, b: TareaTaller) => b.inicio - a.inicio
  return [...ts.filter(activa).sort(recientes), ...ts.filter((t) => !activa(t)).sort(recientes)].slice(0, 8).map((t) => t.id)
}

/** La actividad alineada con ahora: en marcha, los cubos sin eventos entran por la derecha; terminada, conserva su forma. */
export function actividadAhora(t: TareaTaller, ahora: number): number[] {
  if (!activa(t) || !t.actividadMs) return t.actividad
  const saltos = Math.min(t.actividad.length, Math.max(0, Math.floor(ahora / MS_CUBO) - t.actividadMs / MS_CUBO + 1))
  return saltos ? [...t.actividad.slice(saltos), ...new Array(saltos).fill(0)] : t.actividad
}

/** Cuánto lleva un motor trabajando sin dar señales (null si no está trabajando). `desde`: cuándo empezó el turno. */
export function silencioMs(t: TareaTaller, ahora: number, desde = 0): number | null {
  if (t.estado !== 'trabajando') return null
  return Math.max(0, ahora - Math.max(t.actividadMs - MS_CUBO, desde))
}

export const textoCambios = (c: TareaTaller['cambios']) => (!c ? null : c.ficheros ? `+${c.mas} −${c.menos}` : 'Sin cambios')

const MOTIVOS: Record<string, string> = {
  end_turn: 'Terminó', cancelled: 'La paraste', max_tokens: 'Se quedó sin espacio para responder',
  max_turn_requests: 'Llegó al límite de pasos', refusal: 'El motor se negó',
}
export const motivoFin = (m: string) => MOTIVOS[m] ?? `Terminó (${m})`

export const ESTADOS: Record<TareaTaller['estado'], { texto: string; tono: 'vida' | 'atencion' | 'neutro' | 'apagado' | 'peligro' }> = {
  preparando: { texto: 'Preparando', tono: 'apagado' },
  trabajando: { texto: 'Trabajando', tono: 'vida' },
  esperando: { texto: 'Te necesita', tono: 'atencion' },
  lista: { texto: 'Lista', tono: 'neutro' },
  parada: { texto: 'Parada', tono: 'apagado' },
  error: { texto: 'No pudo', tono: 'peligro' },
}

export type Explicacion = { tipo: 'negativa' | 'sesion' | 'cuota' | 'modelo' | 'limite' | 'motor'; titulo: string; consejo: string }
/** Traduce los errores típicos de los motores a qué pasa y qué hacer. null si no es uno conocido. La sesión, la cuota y el
 *  ritmo se reconocen con main/taller/fallos.ts: una sola verdad con el Taller (los mensajes reales, vuelta 13). */
export function explicarError(error: string, motor: string, login: string): Explicacion | null {
  if (/se negó (a hacer|a hacerlo)|\brefusal\b/i.test(error))
    return { tipo: 'negativa', titulo: `${motor} se negó`, consejo: 'No es un fallo técnico: el motor pudo y no quiso, por sus reglas o su criterio. Reintentar con él no cambia nada. Abajo están los que sí pueden: elige uno y la tarea renace con el mismo encargo.' }
  if (/dejó de responder|sin señales/i.test(error))
    return { tipo: 'motor', titulo: 'El motor se quedó mudo', consejo: 'Dejó de dar señales durante mucho rato y se le dio por muerto. Lo que había hecho quedó a salvo en su copia: reencarna la tarea con otro motor (⟳ arriba).' }
  // antes que «inicia sesión»: una clave mala no se arregla entrando, se arregla cambiándola (B-62)
  if (claveRechazada(error))
    return { tipo: 'sesion', titulo: `${motor}: su clave no vale`, consejo: `El proveedor rechazó la clave: mal pegada, caducada o revocada. Las tuyas se cambian en ${DONDE_CLAVES}, y allí se comprueban al guardarlas.${login ? ` Si ${motor} entra con su propia cuenta: ${login}` : ''}` }
  if (necesitaSesion(error))
    return { tipo: 'sesion', titulo: `${motor} necesita que inicies sesión`, consejo: login || `Inicia sesión en ${motor} desde una terminal.` }
  // Antes que el «internal error» de abajo: OpenCode avisa de la cuenta agotada con «Internal error: Free usage limit reached».
  if (cuotaAgotada(error))
    return { tipo: 'cuota', titulo: `${motor} se quedó sin cuota`, consejo: 'Se agotó lo gratis o el saldo de esa cuenta: no es un fallo del motor. Vuelve a él cuando se renueve, o entra con otra cuenta.' }
  if (limiteDeRitmo(error))
    return { tipo: 'limite', titulo: 'El proveedor ha limitado las peticiones', consejo: 'Los modelos gratis aceptan pocas peticiones a la vez. Espera un poco y pídeselo de nuevo, o usa otro modelo.' }
  if (/deprecated|unavailable|not (found|supported)|no (such|longer) model|model .* (retired|disabled)/i.test(error))
    return { tipo: 'modelo', titulo: 'Ese modelo no está disponible', consejo: 'Elige otro modelo en el selector y pídeselo de nuevo.' }
  if (/internal error|process exited|protocol error|unexpected/i.test(error))
    return { tipo: 'motor', titulo: 'El motor se cayó sin decidir', consejo: 'Suele ser temporal: del proveedor o de la sesión. Vuelve a pedírselo, o reencarna la tarea con otro motor (⟳ arriba).' }
  if (/econn(refused|reset)|epipe|socket hang ?up|x509|self.signed certificate/i.test(error))
    return { tipo: 'motor', titulo: 'El motor no alcanzó su destino', consejo: 'Falla la red o el punto de llegada. Despiértalo más tarde o reencarna con otro motor (⟳).' }
  if (/timeout|timed\s?\-?out|timed out/i.test(error))
    return { tipo: 'motor', titulo: 'Se quedó sin tiempo', consejo: 'El motor tardó demasiado. Divide la petición, pídeselo de nuevo o reencarna (⟳) con otro motor.' }
  return null
}

/** La última línea de la tarjeta del error: qué te queda por hacer. Tras la cuota, si el relevo no siguió, lo hecho se le
 *  puede pasar a otro motor (el relevo a mano); si siguió, su aviso ya lo cuenta y no se repite. */
export function notaDeError(x: Explicacion, t: { relevoA?: string }): string | null {
  if (x.tipo === 'sesion') return 'El inicio de sesión lo haces tú, en tu terminal: Esme no ve ni guarda tus claves. Después, pídele algo más aquí abajo.'
  if (x.tipo === 'cuota') return t.relevoA ? null : 'Tu copia sigue intacta: pásale lo hecho a otro de tus motores, sin empezar de cero.'
  return 'Tu copia sigue intacta: puedes pedírselo otra vez con otro modelo.'
}

/** El radar del error: cuántos motores instalados y listos pueden reencarnarla — sin abrir el detalle. */
export const listosPara = (motor: string, motores: { id: string; instalado: boolean }[], noListos: Map<string, string>): number =>
  motores.filter((m) => m.instalado && m.id !== motor && !noListos.has(m.id)).length

/** Un error o una parada de hace más de un día se archiva: deja de gritar en la fila y en las cuentas, pero no se borra. */
export const ARCHIVAR_TRAS_MS = 864e5
export const ARCHIVAR_LISTAS_TRAS_MS = 3 * 864e5   // una tarea lista que nadie miró en tres días deja de llenar la fila
export const archivable = (t: TareaTaller, ahora: number) =>
  ((t.estado === 'error' || t.estado === 'parada') && ahora - (t.fin ?? t.inicio) > ARCHIVAR_TRAS_MS)
  || (t.estado === 'lista' && ahora - (t.fin ?? t.inicio) > ARCHIVAR_LISTAS_TRAS_MS)
