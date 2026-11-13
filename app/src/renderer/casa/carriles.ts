// La partitura (salto de estructura, 13-nov): la casa deja de ser una lista de chats y enseña a tus IAs trabajando en el
// tiempo, como las voces de una partitura o una lámina técnica. Cada encargo es un carril: el tramo de cada IA, el salto
// cuando una se queda sin cuota y otra sigue (el relevo, en el mismo carril), los futuros del mismo encargo juntos, y al
// final el sello de lo que pasó (comprobado, falla, te necesita…). Puro: aquí no se pinta nada.
import type { TareaTaller } from '../lib/bridge'
import { proveedorDe } from '../../main/motores/proveedor-persona'
import { nombreIA } from '../lib/nombre-ia'
import { vocablo } from '../lib/vocabulario'
import { estadoFila, pruebaFila } from './barra'

const MIN = 60_000

export type Final = 'te-necesita' | 'fallo' | 'trabajando' | 'comprobado' | 'falla' | 'revisar' | 'aplicada' | 'parada' | 'terminada'
export type Tramo = {
  id: string; desde: number; hasta: number
  ia: { id: string; nombre: string }; modelo: string | null
  /** Los peldaños que subió la escalera en este tramo porque la comprobación falló. */
  subidas: number
  /** Un futuro que Esme paró porque otro ya pasó la comprobación. */
  apartada: boolean
}
export type FilaPartitura = {
  /** La tarea que se abre al pulsar el carril: la última del relevo. */
  abrir: string
  titulo: string
  tramos: Tramo[]
  final: Final
  /** Los futuros del mismo encargo comparten arena y van seguidos. */
  arena?: string
  /** El pulso del último minuto (40 cubos de 1,5 s), solo mientras trabaja. */
  pulso?: number[]
}
export type Marca = { t: number; x: number; texto: string }
/** `x`: dónde cae un instante en el carril (0 a 100, escalaDe). */
export type Partitura = { desde: number; hasta: number; x: (t: number) => number; marcas: Marca[]; filas: FilaPartitura[]; fuera: number }

/** Cómo acaba (o cómo va) el carril, por su última tarea. */
export function finalDe(t: TareaTaller): Final {
  const e = estadoFila(t), prueba = pruebaFila(t)
  if (e === 'te-necesita') return t.estado === 'error' ? 'fallo' : 'te-necesita'
  if (e === 'trabajando') return 'trabajando'
  if (prueba === 'comprobado') return 'comprobado'
  if (prueba === 'falla') return 'falla'
  if (e === 'para-revisar') return 'revisar'
  if (t.aplicada) return 'aplicada'
  if (t.estado === 'parada') return 'parada'
  return 'terminada'
}

const RANGO: Record<Final, number> = { 'te-necesita': 0, fallo: 0, trabajando: 1, revisar: 2, comprobado: 3, falla: 3, aplicada: 3, parada: 3, terminada: 3 }
/** El tiempo de la partitura, en escala logarítmica como la memoria: lo reciente tiene sitio y lo de hace horas se
 *  comprime, así una tarea de ayer no aplasta a las de ahora. Los primeros `k` ms van casi en línea recta. De 0 a 100. */
export function escalaDe(desde: number, ahora: number, k = 5 * MIN): (t: number) => number {
  const total = Math.log1p(Math.max(ahora - desde, 1) / k)
  return (t) => Math.max(0, 100 * (1 - Math.log1p(Math.max(0, ahora - t) / k) / total))
}

const EDADES = [5, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 4320, 10080]
const hace = (m: number) => (m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${m / 60} h` : `hace ${m / 1440} ${m === 1440 ? 'día' : 'días'}`)

/** Las marcas del eje: cuánto hace, en edades redondas, sin pisarse entre ellas ni con «ahora» ni con el borde. */
export function marcasDe(desde: number, ahora: number, x: (t: number) => number): Marca[] {
  const marcas: Marca[] = []
  let ultima = 100
  for (const m of EDADES) {
    const t = ahora - m * MIN
    if (t <= desde) break
    const en = x(t)
    if (en < 6) break
    if (ultima - en >= 11) { marcas.push({ t, x: en, texto: hace(m) }); ultima = en }
  }
  return marcas
}

/** Los carriles de la partitura: los encargos con sus relevos, en el orden de lo que pide de ti, y su ventana de tiempo. */
export function partituraDe(tareas: readonly TareaTaller[], ahora: number, o: { max?: number; minimoMs?: number } = {}): Partitura {
  const max = o.max ?? 8, minimo = o.minimoMs ?? 10 * MIN
  const porId = new Map(tareas.map((t) => [t.id, t]))
  // cada relevo cuelga de su primera tarea: el carril es la cadena entera
  const raiz = (t: TareaTaller): TareaTaller => { let r = t; const vistos = new Set<string>(); while (r.relevoDe && porId.has(r.relevoDe) && !vistos.has(r.id)) { vistos.add(r.id); r = porId.get(r.relevoDe)! } return r }
  const cadenas = new Map<string, TareaTaller[]>()
  for (const t of tareas) { const r = raiz(t).id; cadenas.set(r, [...(cadenas.get(r) ?? []), t]) }

  const hasta = (t: TareaTaller) => (estadoFila(t) === 'trabajando' || t.estado === 'esperando' ? ahora : Math.min(t.fin ?? ahora, ahora))
  const filas = [...cadenas.values()].map((c) => {
    const orden = [...c].sort((a, b) => a.inicio - b.inicio)
    const ultima = orden[orden.length - 1]
    const fila: FilaPartitura = {
      abrir: ultima.id, titulo: orden[0].titulo, final: finalDe(ultima),
      tramos: orden.map((t) => ({ id: t.id, desde: t.inicio, hasta: Math.max(t.inicio, hasta(t)), ia: { id: proveedorDe(t.motor, t.modelo, t.motorNombre).id, nombre: nombreIA(t) },
        modelo: t.modelo ?? null, subidas: t.subidas ?? 0, apartada: !!t.apartada })),
      ...(ultima.arena ? { arena: ultima.arena } : {}),
      ...(estadoFila(ultima) === 'trabajando' && ultima.actividad?.length ? { pulso: ultima.actividad } : {}),
    }
    return { fila, rango: RANGO[fila.final], reciente: Math.max(...fila.tramos.map((x) => x.hasta)) }
  })
  const antes = (a: (typeof filas)[number], b: (typeof filas)[number]) => a.rango - b.rango || b.reciente - a.reciente
  filas.sort(antes)
  // los futuros del mismo encargo, seguidos y donde cae el primero; los apartados, al final del grupo
  const vistas = new Set<string>(), juntas: FilaPartitura[] = []
  for (const x of filas) {
    if (!x.fila.arena) { juntas.push(x.fila); continue }
    if (vistas.has(x.fila.arena)) continue
    vistas.add(x.fila.arena)
    const grupo = filas.filter((y) => y.fila.arena === x.fila.arena)
    juntas.push(...grupo.sort((a, b) => Number(a.fila.tramos.at(-1)!.apartada) - Number(b.fila.tramos.at(-1)!.apartada) || antes(a, b)).map((y) => y.fila))
  }
  // el corte nunca parte un grupo de futuros: si el último que cabe tiene hermanos detrás, el grupo entra entero
  let corte = Math.min(max, juntas.length)
  while (corte < juntas.length && juntas[corte].arena && juntas[corte].arena === juntas[corte - 1]?.arena) corte++
  const vistos = juntas.slice(0, corte)
  const desde = Math.min(ahora - minimo, ...vistos.flatMap((f) => f.tramos.map((x) => x.desde)))
  const x = escalaDe(desde, ahora)
  return { desde, hasta: ahora, x, marcas: marcasDe(desde, ahora, x), filas: vistos, fuera: juntas.length - vistos.length }
}

const duracion = (ms: number) => (ms < MIN ? 'menos de 1 min' : ms < 60 * MIN ? `${Math.round(ms / MIN)} min` : `${Math.floor(ms / (60 * MIN))} h ${Math.round((ms % (60 * MIN)) / MIN)} min`)
const minuscula = (x: string) => x.charAt(0).toLowerCase() + x.slice(1)
const mayuscula = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)

/** Lo que dice el carril debajo de su título, en una frase con la IA de sujeto: «Gemini lleva 14 min trabajando»,
 *  «Qwen, tras Claude, lleva 52 min trabajando», «Esme apartó a Gemini: otra pasó antes». `motivo`: lo que dice la barra
 *  de lo que te necesita; `n`: cuántos futuros corrieron a la vez; `sigue`: el carril va debajo de otro futuro del mismo
 *  encargo y su título ya es el nombre de la IA, así que la frase no lo repite. */
export function lineaDelCarril(f: FilaPartitura, motivo: string | undefined, n: number, sigue: boolean): string {
  const ias = [...new Set(f.tramos.map((x) => x.ia.nombre))]
  const quien = ias.length > 1 ? `${ias[ias.length - 1]}, tras ${ias.slice(0, -1).join(' y ')},` : ias[0]
  const dura = duracion(f.tramos[f.tramos.length - 1].hasta - f.tramos[0].desde)
  const que: Record<Final, string> = {
    'te-necesita': motivo ? minuscula(motivo) : 'pide tu permiso', fallo: 'no pudo seguir',
    trabajando: `lleva ${dura} ${vocablo('trabajando').toLowerCase()}`, comprobado: `pasó su comprobación en ${dura}`,
    falla: 'terminó, pero su prueba falla', revisar: `terminó: está ${vocablo('paraRevisar').toLowerCase()}`,
    aplicada: 'terminó y lo aplicaste', parada: 'se paró', terminada: `terminó en ${dura}`,
  }
  if (f.arena && f.tramos[f.tramos.length - 1].apartada) return sigue ? 'Esme la apartó: otra pasó antes' : `Esme apartó a ${quien.replace(/,$/, '')}: otra pasó antes`
  const frase = sigue ? mayuscula(que[f.final]) : `${quien} ${que[f.final]}`
  return f.arena && !sigue && n > 1 ? `${frase}; eran ${n} a la vez` : frase
}
