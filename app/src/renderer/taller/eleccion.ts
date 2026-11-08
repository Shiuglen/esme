// El router del Taller: Esme elige motor y modelo aprendiendo de lo que tú aplicas o descartas.
// Muestreo de Thompson sobre una Beta(2 + aciertos, 2 + fallos) por modelo: explota lo que funciona y, de vez en cuando,
// prueba lo que aún no conoce. A igualdad, lo gratis gana. Siempre explica por qué eligió.
// Y aprende también de lo que falló: una tarea que acabó en error ya es un fallo de ese modelo, aunque tú no la etiquetes.
import type { TareaTaller } from '../lib/bridge'
import { explicarError } from './vista'
import type { MotorTaller, OpcionMotor } from '../lib/bridge'
import { claveRechazada, cuentaComoFallo, motorSinSalida, SIN_SALIDA_MS } from '../../main/taller/fallos'
import { GRATIS } from '../../main/taller/gratis'

export type Candidato = { motor: string; motorNombre: string; modelo: string; modeloNombre: string; gratis: boolean; suscripcion?: boolean }

/** Los motores que trabajan con la suscripción de la persona (Pro o Max de Claude, con su sesión): ya está pagada y su
 *  coste de más es cero, así que Automático los pone por delante de lo gratis (decidido el 8-nov). Si se agota su cuota,
 *  el relevo sigue con otro; si fallan más de lo que aciertan, lo aprendido manda. */
export const SUSCRIPCION = new Set(['claude-code'])
/** El modelo de la suscripción que va primero: el que trae el plan de la persona. */
const DEL_PLAN = 'default'
export type Veredicto = { motor: string; modelo: string | null; exito: boolean; error?: string; tarea?: string }
export type Eleccion = Candidato & { aciertos: number; total: number; fallos: number; motivo: string }
type Opciones = { azar?: () => number; preferirGratis?: boolean }

/** Generador con semilla (mulberry32): el mismo azar cada vez, para probar y para repetir decisiones. */
export function semillado(semilla: number): () => number {
  let s = semilla | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Un candidato por modelo de cada motor instalado que respondió al sondeo; fuera los modelos que ya fallaron. */
export function candidatosDe(motores: Pick<MotorTaller, 'id' | 'nombre' | 'instalado'>[], opciones: Record<string, OpcionMotor[]>, caidos: string[]): Candidato[] {
  return motores.filter((m) => m.instalado).flatMap((m) => {
    const o = (opciones[m.id] ?? []).find((x) => x.id === 'model')
    return (o?.valores ?? []).filter((v) => !caidos.includes(v.id))
      .map((v) => ({ motor: m.id, motorNombre: m.nombre, modelo: v.id, modeloNombre: v.nombre, gratis: GRATIS.test(v.id), ...(SUSCRIPCION.has(m.id) ? { suscripcion: true } : {}) }))
  })
}

/** Los modelos que el motor rechazó por retirado o caído: no se vuelven a proponer.
 *  Como con los motores que no están listos, **manda el último intento**: si el modelo vuelve a
 *  funcionar, vuelve a estar disponible. (Banearlo para siempre era un resto de una decisión anterior.) */
export function caidosDe(tareas: Pick<TareaTaller, 'inicio' | 'error' | 'opciones'>[]): string[] {
  const ultimo = new Map<string, Pick<TareaTaller, 'inicio' | 'error' | 'opciones'>>()
  for (const t of tareas) {
    const modelo = t.opciones?.find((o) => o.id === 'model')?.actual
    if (!modelo) continue
    const u = ultimo.get(modelo)
    if (!u || t.inicio > u.inicio) ultimo.set(modelo, t)
  }
  const fuera: string[] = []
  for (const [modelo, t] of ultimo) {
    if (t.error && explicarError(t.error, '', '')?.tipo === 'modelo') fuera.push(modelo)
  }
  return fuera
}

/** Los fallos que ya sabemos sin que el creador etiquete nada: cada tarea que acabó en error es un fallo de su motor y su modelo.
 *  Sólo cuentan los que dicen qué modelo falló: los que mueren antes de elegir modelo (la sesión se cae) son culpa del motor,
 *  y de ésos se ocupa `noListos`. */
export function fallosDe(tareas: Pick<TareaTaller, 'id' | 'motor' | 'modelo' | 'estado' | 'error' | 'inicio'>[]): Veredicto[] {
  return tareas
    // Solo lo que dice algo de la calidad del modelo: la cuota, la sesión, el ritmo o la red tienen su arreglo (fallos.ts)
    .filter((t) => t.estado === 'error' && !!t.motor && !!t.modelo && (!t.error || cuentaComoFallo(t.error)))
    .sort((a, b) => b.inicio - a.inicio)
    .map((t) => ({ motor: t.motor, modelo: t.modelo, exito: false, error: t.error, tarea: t.id }))
}

/** Todo lo que se sabe del pasado, sin contar dos veces lo mismo: lo que el creador aplicó o descartó, más los fallos ya sabidos.
 *  Una tarea que acabó en error y que además descartaste cuenta una vez, no dos. */
export function historial(veredictos: Veredicto[], fallos: Veredicto[]): Veredicto[] {
  const yaContados = new Set(fallos.map((f) => f.tarea).filter(Boolean) as string[])
  return [...veredictos.filter((v) => !v.tarea || !yaContados.has(v.tarea)), ...fallos]
}

const corta = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

// Los veredictos guardan el nombre visible del modelo; los candidatos, su id. Valen los dos.
function cuenta(c: Candidato, vs: Veredicto[]) {
  let aciertos = 0, total = 0, fallos = 0, ultimo = ''
  for (const v of vs) {
    if (v.motor !== c.motor || !(v.modelo === c.modelo || v.modelo === c.modeloNombre)) continue
    total++
    if (v.exito) aciertos++
    else if (v.error) { fallos++; if (!ultimo) ultimo = v.error }   // el primero es el más reciente: los fallos van ordenados
  }
  return { aciertos, total, fallos, ultimo }
}

/** Una muestra de Beta(a, b) con a y b enteros: el a-ésimo menor de a + b − 1 uniformes (con mucho historial, aproximación normal). */
function beta(a: number, b: number, azar: () => number): number {
  if (a + b > 200) {
    const m = a / (a + b), sd = Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1)))
    const g = Math.sqrt(-2 * Math.log(azar() || 1e-12)) * Math.cos(2 * Math.PI * azar())
    return Math.min(1, Math.max(0, m + sd * g))
  }
  const u = Array.from({ length: a + b - 1 }, azar).sort((x, y) => x - y)
  return u[a - 1]
}

function puntuar(cs: Candidato[], vs: Veredicto[], { azar = Math.random, preferirGratis = true }: Opciones) {
  return cs.map((c) => {
    const { aciertos, total, fallos, ultimo } = cuenta(c, vs)
    // la suscripción (el modelo de su plan) va por delante mientras no falle más de lo que acierta
    const delPlan = !!c.suscripcion && c.modelo === DEL_PLAN && total - aciertos <= aciertos
    const s = beta(aciertos + 2, total - aciertos + 2, azar) * (preferirGratis && !c.gratis && !c.suscripcion ? 0.85 : 1) + (delPlan ? 1 : 0)
    const motivo = !total
      ? c.suscripcion ? 'Tu suscripción: ya está pagada' : 'Aún sin historial: Esme lo prueba'
      : !fallos
        ? `Acertó ${aciertos} de ${total} veces`
        : `Acertó ${aciertos} de ${total} veces · ${fallos} ${fallos === 1 ? 'acabó' : 'acabaron'} en error${ultimo ? `: ${corta(ultimo)}` : ''}`
    return { ...c, aciertos, total, fallos, s, motivo }
  }).sort((x, y) => y.s - x.s)
}

export function elegir(cs: Candidato[], vs: Veredicto[], o: Opciones = {}): Eleccion | null {
  if (!cs.length) return null
  const { s: _s, ...mejor } = puntuar(cs, vs, o)[0]
  return mejor
}

/** Para la arena: n candidatos distintos, los mejores de una misma tirada. */
export function elegirVarios(cs: Candidato[], vs: Veredicto[], n: number, o: Opciones = {}): Eleccion[] {
  return puntuar(cs, vs, o).slice(0, n).map(({ s: _s, ...e }) => e)
}

/** Qué puede elegir Esme sola: lo gratis, tu suscripción, y lo local o de pago solo si alguna vez aplicaste una tarea hecha con ello. */
export const elegibles = (cs: Candidato[], vs: Veredicto[]) => cs.filter((c) => c.gratis || c.suscripcion || cuenta(c, vs.filter((v) => v.exito)).aciertos > 0)

/** Los que sí pueden: para una tarea que un motor se negó a hacer, los candidatos instalados y despiertos,
 *  sin el par motor+modelo que se negó, puntuados con lo aprendido (veredictos y fallos reales) y con su
 *  motivo en prosa. La elección es del creador: esto sólo le enseña las opciones con su evidencia. */
export function puedenHacer(o: {
  motores: Pick<MotorTaller, 'id' | 'nombre' | 'instalado'>[]
  opciones: Record<string, OpcionMotor[]>
  caidos: string[]
  veredictos: Veredicto[]
  sin?: { motor: string; modelo: string | null }
  fuera?: string[]   // los motores que no se proponen: los que no están listos y, tras la cuota, el que se agotó
  n?: number
  azar?: () => number
}): Eleccion[] {
  const cs = candidatosDe(o.motores, o.opciones, o.caidos).filter(
    (c) => !(o.sin && c.motor === o.sin.motor && c.modelo === o.sin.modelo) && !o.fuera?.includes(c.motor),
  )
  return elegirVarios(elegibles(cs, o.veredictos), o.veredictos, o.n ?? 3, { azar: o.azar })
}

/** Cómo sigue una tarea en error, si toca elegir: tras una negativa, otro modelo desde cero (reencarnar: no hay trabajo que
 *  heredar); tras la cuota o la cuenta, otro MOTOR con lo hecho (el relevo a mano: se agotó la cuenta entera, así que el
 *  suyo queda fuera), salvo que el relevo ya siguiera. Nunca uno que no está listo: la misma verdad que Automático. */
export function salidaDe(t: Pick<TareaTaller, 'motor' | 'modelo' | 'motorNombre' | 'estado' | 'error' | 'relevoA'>, listos: Map<string, string>):
    { como: 'reencarnar' | 'relevar'; sin: { motor: string; modelo: string | null }; fuera: string[] } | null {
  if (t.estado !== 'error' || !t.error) return null
  const sin = { motor: t.motor, modelo: t.modelo ?? null }
  const fuera = [...listos.keys()]
  if (explicarError(t.error, t.motorNombre, '')?.tipo === 'negativa') return { como: 'reencarnar', sin, fuera }
  if (motorSinSalida(t.error) && !t.relevoA) return { como: 'relevar', sin, fuera: [...new Set([...fuera, t.motor])] }
  return null
}

/** Los motores que hoy no están listos, aprendido de su último intento real: si falló por la sesión, porque no existe en el
 *  equipo o (6 h, como el relevo) porque se quedó sin cuota, no se ofrece en Automático y su botón dice por qué. En cuanto
 *  vuelve a funcionar una vez, vuelve a estar listo. Un límite de peticiones o un fallo de red es pasajero: no cuenta. */
export function noListos(tareas: Pick<TareaTaller, 'motor' | 'motorNombre' | 'inicio' | 'fin' | 'estado' | 'error'>[], ahora = Date.now()): Map<string, string> {
  const ultimo = new Map<string, (typeof tareas)[number]>()
  for (const t of tareas) {
    if (t.estado !== 'lista' && t.estado !== 'error') continue
    const u = ultimo.get(t.motor); if (!u || t.inicio > u.inicio) ultimo.set(t.motor, t)
  }
  const out = new Map<string, string>()
  for (const [motor, t] of ultimo) {
    if (t.estado !== 'error' || !t.error) continue
    if (/ENOENT|not found|no se encuentra/i.test(t.error)) out.set(motor, 'No se encuentra en este equipo')
    else if (/dejó de responder|sin señales/i.test(t.error)) out.set(motor, 'Se quedó mudo la última vez')
    else if (claveRechazada(t.error)) out.set(motor, 'Su clave no vale')
    else if (explicarError(t.error, t.motorNombre, '')?.tipo === 'sesion') out.set(motor, `Inicia sesión en ${t.motorNombre}`)
    // sin cuota: fuera las mismas 6 h que en el relevo; después su cuota pudo renovarse y vuelve a contar
    else if (explicarError(t.error, t.motorNombre, '')?.tipo === 'cuota' && ahora - (t.fin ?? t.inicio) < SIN_SALIDA_MS) out.set(motor, `${t.motorNombre} se quedó sin cuota`)
  }
  return out
}
