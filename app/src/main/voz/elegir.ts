// Qué oído, qué voz y qué IA para pensar usa una conversación hablada, según lo que tengas conectado y lo que prefieras:
// `local` (nada sale de tu ordenador), `rapido` (la menor latencia medida en tus turnos) o `barato`. Sin proveedor de la
// casa: lo que manda es lo medido y lo que cuesta. Puro.
//
// Para saber cuál es más rápido hay que medirlo: en `rapido` (y en `local`, donde todo es gratis) lo que aún no tiene
// MIN_MUESTRAS turnos medidos se prueba primero, empezando por lo más barato; con todo medido, gana la media más baja.
import type { ModeloMedio } from '../medios/matriz'
import { LOCAL } from '../medios/matriz'
import type { Latencia, MedidaTurno } from './medida'
import { latencias } from './medida'

export type ModoVoz = 'local' | 'rapido' | 'barato'
export const MODOS: readonly ModoVoz[] = ['local', 'rapido', 'barato']
export const MIN_MUESTRAS = 3

/** Algo que puede hacer una parte del turno. `precio`: dólares por minuto (oído y voz) o 0 si es gratis; null si no se sabe. */
export type Candidato = { clave: string; proveedor: string; nombre: string; local: boolean; precio: number | null }
export type Fijado = { proveedor: string; modelo?: string }
export type Eleccion = { ok: true; candidato: Candidato; porque: string; medido: Latencia | null } | { ok: false; error: string }
export type Parte = 'oido' | 'voz' | 'pensar'

const QUE: Record<Parte, string> = { oido: 'oído (transcripción)', voz: 'voz', pensar: 'IA para pensar' }
const SIN_LOCAL: Record<Parte, string> = {
  oido: 'No hay oído en tu ordenador: enciende la memoria (su oído es local y gratis) o cambia a «rápido» o «barato».',
  voz: 'No hay voz en tu ordenador: enciende la memoria (su voz es local y gratis) o cambia a «rápido» o «barato».',
  pensar: 'Para pensar sin salir de tu ordenador hace falta una IA local (Ollama, LM Studio…): conéctala en Ajustes o cambia a «rápido» o «barato».',
}
const SIN_NADA: Record<Parte, string> = {
  oido: 'Ninguna de tus conexiones sabe oír: conecta OpenAI o Google en Ajustes, o enciende la memoria.',
  voz: 'Ninguna de tus conexiones sabe hablar: conecta OpenAI o Google en Ajustes, o enciende la memoria.',
  pensar: 'Esme aún no tiene con qué pensar: conecta una IA en Ajustes.',
}

/** Un modelo de medios (oído o voz) como candidato. */
export const candidatoDeMedio = (m: Pick<ModeloMedio, 'proveedor' | 'modelo' | 'nombre' | 'precio'>): Candidato =>
  ({ clave: `${m.proveedor}/${m.modelo}`, proveedor: m.proveedor, nombre: m.nombre, local: m.proveedor === LOCAL, precio: m.precio?.usd ?? null })

const precio = (c: Candidato) => c.precio ?? Number.POSITIVE_INFINITY
const usd = (x: number) => `${x < 0.01 ? x.toFixed(4) : x.toFixed(2)} $`.replace('.', ',')
const ms = (x: number) => `${(x / 1000).toFixed(1).replace('.', ',')} s`

/** Elige uno de los candidatos para una parte del turno. */
export function elegirUno(parte: Parte, candidatos: readonly Candidato[], modo: ModoVoz, medidas: ReadonlyMap<string, Latencia>, fijado?: Fijado): Eleccion {
  const pool = modo === 'local' ? candidatos.filter((c) => c.local) : [...candidatos]
  const medido = (c: Candidato) => medidas.get(c.clave) ?? null
  if (fijado) {
    const c = candidatos.find((x) => x.proveedor === fijado.proveedor && (!fijado.modelo || x.clave === `${fijado.proveedor}/${fijado.modelo}`))
    if (!c) return { ok: false, error: `No tienes conectado ${[fijado.proveedor, fijado.modelo].filter(Boolean).join(' · ')} para la ${QUE[parte]}.` }
    if (modo === 'local' && !c.local) return { ok: false, error: `En modo local nada sale de tu ordenador, y ${c.nombre} no es local.` }
    return { ok: true, candidato: c, porque: 'Lo elegiste tú.', medido: medido(c) }
  }
  if (!pool.length) return { ok: false, error: modo === 'local' ? SIN_LOCAL[parte] : SIN_NADA[parte] }
  // el orden del barato: precio, luego lo más rápido medido, luego como venían
  const media = (c: Candidato) => medido(c)?.mediaMs ?? Number.POSITIVE_INFINITY
  const barato = pool.map((c, i) => ({ c, i })).sort((a, b) => precio(a.c) - precio(b.c) || media(a.c) - media(b.c) || a.i - b.i).map((x) => x.c)
  if (modo === 'barato') {
    const c = barato[0]
    return { ok: true, candidato: c, porque: c.precio === null ? 'No se sabe el precio de ninguno: va el primero.' : c.precio === 0 ? 'Gratis.' : `El más barato de los que tienes (${usd(c.precio)} el minuto).`, medido: medido(c) }
  }
  const sinMedir = barato.find((c) => (medido(c)?.n ?? 0) < MIN_MUESTRAS)
  if (sinMedir) {
    return { ok: true, candidato: sinMedir, medido: medido(sinMedir),
      porque: `${modo === 'local' ? 'En tu ordenador. ' : ''}Aún se está midiendo: lleva ${medido(sinMedir)?.n ?? 0} de ${MIN_MUESTRAS} turnos (luego gana el más rápido).` }
  }
  const c = [...barato].sort((a, b) => media(a) - media(b))[0]
  const m = medido(c)!
  return { ok: true, candidato: c, medido: m, porque: `${modo === 'local' ? 'En tu ordenador. ' : ''}El más rápido medido: ${ms(m.mediaMs)} de media en ${m.n} turnos.` }
}

export type EleccionVoz = Record<Parte, Eleccion>

/** Las tres partes de un turno a la vez, con lo medido en tus turnos. */
export function elegirVoz(d: {
  oidos: readonly Candidato[]; voces: readonly Candidato[]; pensar: readonly Candidato[]
  modo: ModoVoz; medidas: readonly MedidaTurno[]; fijado?: Partial<Record<Parte, Fijado>>
}): EleccionVoz {
  return {
    oido: elegirUno('oido', d.oidos, d.modo, latencias(d.medidas, 'oir'), d.fijado?.oido),
    voz: elegirUno('voz', d.voces, d.modo, latencias(d.medidas, 'voz'), d.fijado?.voz),
    pensar: elegirUno('pensar', d.pensar, d.modo, latencias(d.medidas, 'pensar'), d.fijado?.pensar),
  }
}
