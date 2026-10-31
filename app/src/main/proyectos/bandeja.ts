// La bandeja: lo único que tienes que mirar de un proyecto. Varios hilos trabajando a la vez generan preguntas, permisos,
// cambios por revisar y fallos; repartidos por cada hilo se pierden. Aquí van juntos, ordenados por lo que más cuesta
// dejar esperando: primero lo que tiene a un agente parado por ti, después lo que bloquea al resto del plan, y al final lo
// que puede esperar (una decisión que no bloquea: el trabajo sigue por la opción recomendada mientras tanto).
// Lo que se mueve solo (un hilo esperando hueco o a que acabe otro) no entra: no te necesita.
// Puro, sin dependencias de Node.
import { radar, type Choque } from './choques'
import type { EstadoProyecto } from './modelo'
import { llevadoPor, llevaTodo, planificar } from './plan'

export type Asunto =
  | { tipo: 'decision'; id: string; hilo?: string; bloquea: boolean; urgencia: number; desde: number; frase: string }
  | { tipo: 'te-espera'; hilo: string; urgencia: number; desde: number; frase: string }
  | { tipo: 'bloqueado'; hilo: string; fallaron: string[]; urgencia: number; desde: number; frase: string }
  | { tipo: 'fallido'; hilo: string; urgencia: number; desde: number; frase: string }
  | { tipo: 'presupuesto'; urgencia: number; desde: number; frase: string }
  | { tipo: 'choque'; choque: Choque; urgencia: number; desde: number; frase: string }
  | { tipo: 'para-revisar'; hilo: string; ficheros: number; urgencia: number; desde: number; frase: string }
  | { tipo: 'terminado'; urgencia: number; desde: number; frase: string }

// cuanto más bajo, antes
export const URGENCIA = { agenteParado: 0, bloqueaPlan: 1, choque: 2, revisar: 3, puedeEsperar: 4, cierre: 5 } as const

const lista = (xs: string[]) => xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`

export function bandeja(e: EstadoProyecto): Asunto[] {
  const t = (id: string) => `«${e.hilos[id]?.titulo ?? id}»`
  const asuntos: Asunto[] = []
  for (const d of Object.values(e.decisiones)) {
    if (d.estado !== 'abierta') continue
    const rec = d.opciones[d.recomendada]?.etiqueta
    asuntos.push({ tipo: 'decision', id: d.id, ...(d.hilo ? { hilo: d.hilo } : {}), bloquea: d.bloquea, desde: d.ts,
      urgencia: d.bloquea ? URGENCIA.bloqueaPlan : URGENCIA.puedeEsperar,
      frase: d.bloquea ? `${d.pregunta} (${d.hilo ? `${t(d.hilo)} espera tu respuesta` : 'no sigo sin tu respuesta'})` : `${d.pregunta} (mientras, sigo por «${rec}»)` })
  }
  for (const id of e.orden) {
    const h = e.hilos[id]
    if (h.estado === 'te-espera') asuntos.push({ tipo: 'te-espera', hilo: id, urgencia: URGENCIA.agenteParado, desde: h.actualizado, frase: `${t(id)} te espera${h.motivo ? `: ${h.motivo}` : ''}` })
    else if (h.estado === 'fallido') asuntos.push({ tipo: 'fallido', hilo: id, urgencia: URGENCIA.bloqueaPlan, desde: h.actualizado, frase: `${t(id)} no pudo${h.motivo ? `: ${h.motivo}` : ''}` })
    // lo que va dentro de la copia de otro hilo se revisa con él: traer los dos por separado chocaría
    else if (h.estado === 'para-revisar' && !llevadoPor(e, id)) {
      const lleva = llevaTodo(e, id)
      asuntos.push({ tipo: 'para-revisar', hilo: id, ficheros: h.ficheros.length, urgencia: URGENCIA.revisar, desde: h.actualizado,
        frase: `${t(id)} terminó${h.ficheros.length ? ` y tocó ${h.ficheros.length === 1 ? 'un fichero' : `${h.ficheros.length} ficheros`}` : ''}${lleva.length ? ` (lleva lo de ${lista(lleva.map(t))})` : ''}: revisa y tráelo a casa` })
    }
  }
  const plan = planificar(e)
  for (const w of plan.esperan) {
    // espera desde que cayó lo que necesitaba (y así va justo detrás de su causa)
    if (w.por === 'bloqueado') asuntos.push({ tipo: 'bloqueado', hilo: w.hilo, fallaron: w.fallaron, urgencia: URGENCIA.bloqueaPlan, desde: Math.max(...w.fallaron.map((id) => e.hilos[id].actualizado)),
      frase: `${t(w.hilo)} necesitaba ${lista(w.fallaron.map(t))}, que no ${w.fallaron.length === 1 ? 'acabó' : 'acabaron'}: ¿lo intento otra vez, sigo sin ${w.fallaron.length === 1 ? 'él' : 'ellos'} o lo paro?` })
  }
  // el presupuesto se dice una vez, aunque espere más de un hilo
  const caro = plan.esperan.find((w) => w.por === 'presupuesto')
  if (caro && caro.por === 'presupuesto') asuntos.push({ tipo: 'presupuesto', urgencia: URGENCIA.bloqueaPlan, desde: e.ultimo, frase: `Llegué al presupuesto (${caro.detalle}): ¿lo subo o paro aquí?` })
  for (const c of radar(e)) {
    const desde = Math.max(...(c.tipo === 'mismo-fichero' ? c.hilos : [c.hilo]).map((id) => e.hilos[id].actualizado))
    asuntos.push({ tipo: 'choque', choque: c, urgencia: URGENCIA.choque, desde,
      frase: c.tipo === 'mismo-fichero'
        ? `${t(c.hilos[0])} y ${t(c.hilos[1])} tocaron ${lista(c.ficheros.slice(0, 3))}${c.ficheros.length > 3 ? ` y ${c.ficheros.length - 3} más` : ''}: el segundo que traigas tendrá que mezclar`
        : `${t(c.hilo)} se salió de su zona: ${lista(c.ficheros.slice(0, 3))}${c.ficheros.length > 3 ? ` y ${c.ficheros.length - 3} más` : ''}` })
  }
  if (plan.terminado && e.proyecto.estado === 'activo') asuntos.push({ tipo: 'terminado', urgencia: URGENCIA.cierre, desde: e.ultimo, frase: 'Todos los hilos acabaron: ¿doy el proyecto por hecho?' })
  // lo más urgente primero; a igualdad, lo que lleva más tiempo esperando
  return asuntos.sort((a, b) => a.urgencia - b.urgencia || a.desde - b.desde)
}
