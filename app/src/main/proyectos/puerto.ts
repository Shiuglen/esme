// El puerto del director sobre el Taller de verdad: lanzar un hilo es crear una tarea del Taller (con su motor, su copia
// aislada, su relevo, su consejo y la herencia de la mente), y lo demás son las mismas puertas que usa la app.
// No conoce Electron: recibe el Taller y cómo elegir motor, así se prueba sin abrir la app.
import type { Copia } from '../taller/copias'
import type { EventoGuardado, MotorElegido, Taller } from '../taller/taller'
import type { PuertoTaller } from './director'
import { SIN_MOTOR_TALLER } from '../donde-claves'

export type TallerDeProyectos = Pick<Taller, 'crear' | 'lista' | 'eventos' | 'parar' | 'aplicar' | 'corregir'>

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Lo último que dijo el motor, con la misma regla que el Taller usa para su negativa y su resumen: los trozos de texto
 *  se juntan, y pensar, usar una herramienta, contar su plan o un turno nuevo empiezan el mensaje otra vez. */
export function ultimoTextoDe(eventos: EventoGuardado[]): string {
  let texto = ''
  for (const e of eventos) {
    if (e.tipo === 'texto') texto += e.texto
    else if (e.tipo === 'pensamiento' || e.tipo === 'herramienta' || e.tipo === 'plan' || e.tipo === 'usuario') texto = ''
  }
  return texto.trim()
}

export function puertoDelTaller(o: {
  taller: () => TallerDeProyectos | null
  /** El motor por su id (con su entrada y sus llaves), o por qué no se puede usar. */
  elegirMotor: (id: string) => Promise<MotorElegido | { error: string }>
  /** Sin motor fijado en el hilo: el que elige Esme. */
  preferido: () => Promise<string | null>
  parche: (c: Copia) => Promise<string>
}): PuertoTaller {
  const t = () => { const x = o.taller(); if (!x) throw new Error('Las tareas aún se están cargando.'); return x }
  const tarea = (id: string) => o.taller()?.lista().find((x) => x.id === id)
  return {
    async lanzar(p) {
      try {
        const id = p.motor ?? await o.preferido()
        if (!id) return { error: SIN_MOTOR_TALLER }
        const motor = await o.elegirMotor(id)
        if ('error' in motor) return { error: motor.error }
        const nueva = t().crear({ motor, carpeta: p.carpeta, texto: p.texto, titulo: p.titulo, origen: 'proyecto', ...(p.parche ? { parche: p.parche } : {}) })
        return { id: nueva.id }
      } catch (e) { return { error: mensaje(e) } }
    },
    tarea,
    async parche(id) { const c = tarea(id)?.copia; return c ? o.parche(c) : '' },
    async ultimoTexto(id) { return tarea(id) ? ultimoTextoDe(await t().eventos(id)) : '' },
    async parar(id) { await t().parar(id) },
    async aplicar(id) {
      try { const r = await t().aplicar(id); return r.ok ? { ok: true } : { ok: false, error: r.error } } catch (e) { return { ok: false, error: mensaje(e) } }
    },
    async decir(id, texto) {
      try { await t().corregir(id, texto); return { ok: true } } catch (e) { return { ok: false, error: mensaje(e) } }
    },
  }
}
