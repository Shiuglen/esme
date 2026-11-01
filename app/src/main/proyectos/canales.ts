// Lo que llega de la ventana a Proyectos, comprobado antes de tocar nada: la ventana no es de fiar (el portón de la
// frontera). Aquí solo se mira la forma y se traduce a eventos; si casa con el proyecto lo decide el director (el
// reductor), que no apunta nada a medias. También: el id de lo nuevo (de su nombre, legible y sin repetir) y el resumen
// de cada proyecto para la lista.
// Puro, sin dependencias de Node.
import { bandeja, URGENCIA, type Asunto } from './bandeja'
import { radar, type Choque } from './choques'
import { AUTONOMIAS, ESTADOS_HILO, type Autor, type EstadoHilo, type EstadoProyecto, type EventoProyecto, type Proyecto } from './modelo'
import { planificar, type Plan } from './plan'
import { CUPO_MAX, ESTADOS_PROYECTO } from './reductor'

export const MAX_TEXTO = 20_000
const MAX_CORTO = 200
const MAX_LISTA = 40

export type Pedido =
  | { que: 'mensaje'; texto: string }
  | { que: 'decidir'; decision: string; elegida: number | null }
  | { que: 'nota'; tema: string; texto: string }
  | { que: 'hilo'; titulo: string; encargo: string; dependeDe?: string[]; zonas?: string[]; motor?: string }
  | { que: 'ajustar'; cambios: Partial<Pick<Proyecto, 'nombre' | 'objetivo' | 'reglas' | 'carpetas' | 'autonomia' | 'cupo' | 'presupuesto' | 'estado'>> }

const texto = (v: unknown, max = MAX_TEXTO): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max
const corto = (v: unknown): v is string => texto(v, MAX_CORTO)
const textos = (v: unknown, max = MAX_LISTA): v is string[] => Array.isArray(v) && v.length <= max && v.every(corto)
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Un id legible y que no se repite, sacado de un nombre: «Diseño del Taller» → «diseno-del-taller» (y «-2» si ya está). */
export function idDe(nombre: string, existentes: Iterable<string>, porDefecto = 'proyecto'): string {
  const base = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '') || porDefecto
  const hay = new Set(existentes)
  if (!hay.has(base)) return base
  for (let n = 2; ; n++) if (!hay.has(`${base}-${n}`)) return `${base}-${n}`
}

/** Los eventos de lo que pide la ventana, o por qué no se puede. */
export function eventosDePedido(p: unknown, o: { por: Autor; nuevoId: () => string; hilos: Iterable<string> }): EventoProyecto[] | { error: string } {
  const mal = { error: 'Datos no válidos.' }
  if (!objeto(p)) return mal
  switch (p.que) {
    case 'mensaje':
      return texto(p.texto) ? [{ tipo: 'mensaje', id: o.nuevoId(), por: o.por, a: { proyecto: true }, texto: p.texto }] : mal
    case 'decidir':
      if (!corto(p.decision) || !(p.elegida === null || (Number.isInteger(p.elegida) && (p.elegida as number) >= 0))) return mal
      return [{ tipo: 'decidido', decision: p.decision, ...(p.elegida === null ? {} : { elegida: p.elegida as number }), quien: o.por }]
    case 'nota':
      // una nota vacía borra el tema
      return corto(p.tema) && typeof p.texto === 'string' && p.texto.length <= MAX_TEXTO ? [{ tipo: 'nota', tema: p.tema, texto: p.texto, autor: o.por }] : mal
    case 'hilo': {
      if (!corto(p.titulo) || !texto(p.encargo)) return mal
      if ((p.dependeDe !== undefined && !textos(p.dependeDe)) || (p.zonas !== undefined && !textos(p.zonas)) || (p.motor !== undefined && !corto(p.motor))) return mal
      return [{ tipo: 'hilo', id: idDe(p.titulo, o.hilos, 'hilo'), titulo: p.titulo.trim(), encargo: p.encargo, por: o.por,
        ...(p.dependeDe?.length ? { dependeDe: p.dependeDe } : {}), ...(p.zonas?.length ? { zonas: p.zonas } : {}), ...(p.motor ? { motor: p.motor } : {}) }]
    }
    case 'ajustar': {
      const c = p.cambios
      if (!objeto(c)) return mal
      const cambios: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(c)) {
        const vale =
          k === 'nombre' || k === 'objetivo' ? (k === 'nombre' ? corto(v) : texto(v)) :
          k === 'reglas' || k === 'carpetas' ? textos(v) :
          k === 'cupo' ? Number.isInteger(v) && (v as number) >= 1 && (v as number) <= CUPO_MAX :
          k === 'autonomia' ? AUTONOMIAS.includes(v as never) :
          k === 'estado' ? ESTADOS_PROYECTO.includes(v as never) :
          k === 'presupuesto' ? objeto(v) && typeof v.tope === 'number' && v.tope > 0 && Number.isFinite(v.tope) && corto(v.moneda) :
          false
        if (!vale) return mal
        cambios[k] = v
      }
      return Object.keys(cambios).length ? [{ tipo: 'ajuste', cambios, por: o.por }] : mal
    }
    default:
      return mal
  }
}

export type PedidoCrear = { plantilla: string; carpeta: string | null; valores: Record<string, string>; nombre?: string; objetivo?: string }

/** Lo que pide la ventana para crear un proyecto desde una plantilla (la de «En blanco» también lo es). */
export function pedidoDeCrear(p: unknown): PedidoCrear | { error: string } {
  const mal = { error: 'Datos no válidos.' }
  if (!objeto(p) || !corto(p.plantilla)) return mal
  if (!(p.carpeta === null || p.carpeta === undefined || (corto(p.carpeta) && /^(\/|[A-Za-z]:[\\/]|~)/.test(p.carpeta)))) return { error: 'La carpeta tiene que ser una ruta entera.' }
  if ((p.nombre !== undefined && !corto(p.nombre)) || (p.objetivo !== undefined && !texto(p.objetivo))) return mal
  const valores: Record<string, string> = {}
  if (p.valores !== undefined) {
    if (!objeto(p.valores) || Object.keys(p.valores).length > MAX_LISTA) return mal
    for (const [k, v] of Object.entries(p.valores)) { if (!corto(k) || typeof v !== 'string' || v.length > 2000) return mal; if (v.trim()) valores[k] = v }
  }
  return { plantilla: p.plantilla, carpeta: typeof p.carpeta === 'string' ? p.carpeta : null, valores,
    ...(typeof p.nombre === 'string' ? { nombre: p.nombre } : {}), ...(typeof p.objetivo === 'string' ? { objetivo: p.objetivo } : {}) }
}

export type ResumenProyecto = {
  id: string; nombre: string; objetivo: string; estado: Proyecto['estado']
  hilos: Record<EstadoHilo, number>; total: number
  /** Lo que de verdad te necesita: un agente parado por ti, algo que bloquea el plan, un choque o algo por revisar. */
  teNecesita: number
  coste: number; actualizado: number
}

/** Lo que enseña la lista de proyectos de cada uno. */
export function resumenDe(e: EstadoProyecto): ResumenProyecto {
  const hilos = Object.fromEntries(ESTADOS_HILO.map((s) => [s, 0])) as Record<EstadoHilo, number>
  for (const id of e.orden) hilos[e.hilos[id].estado]++
  return {
    id: e.proyecto.id, nombre: e.proyecto.nombre, objetivo: e.proyecto.objetivo, estado: e.proyecto.estado,
    hilos, total: e.orden.length, teNecesita: bandeja(e).filter((a) => a.urgencia <= URGENCIA.revisar).length,
    coste: e.uso.coste, actualizado: e.ultimo,
  }
}

/** Lo que la ventana recibe de un proyecto: su estado y lo que se deduce de él (la bandeja, el plan y los choques), para
 *  que la vista no tenga que saber las reglas. */
export type VistaProyecto = { estado: EstadoProyecto; bandeja: Asunto[]; plan: Plan; choques: Choque[] }
export const vistaDe = (e: EstadoProyecto): VistaProyecto => ({ estado: e, bandeja: bandeja(e), plan: planificar(e), choques: radar(e) })

/** Lo que contesta cada canal: nunca una excepción, siempre un sí con lo pedido o un no con su porqué. */
export type Respuesta<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string }
