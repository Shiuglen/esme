// Dos herramientas y no cien. Cada herramienta que viaja en cada llamada cuesta fichas, y una IA con cien herramientas
// elige peor: aquí la IA busca (`buscar_capacidad`) y usa (`usar_capacidad`), y el peso es el mismo con 3 capacidades
// que con 3.000. Al buscar ve la fiabilidad medida de cada una, y el orden ya la tiene en cuenta: lo que funciona, arriba.
//
// Permisos: mirar ('read', 'search') no pregunta; lo demás pasa por el permiso de quien llama —en la conversación,
// `conGuardia` (la misma ventana de permiso que el resto de herramientas, recordando «siempre» por capacidad); en el
// motor propio, el permiso de la tarea con su clase.
import { jsonSchema, tool, type ToolSet } from 'ai'
import { decidir } from '../herramientas/permisos'
import type { Manos } from '../herramientas/propias'
import type { RegistroCapacidades } from './registro'
import type { Capacidad, Contexto } from './tipos'

/** Quien deja usar una capacidad: devuelve el texto para la IA (o `null` si se puede seguir). */
export type Permiso = (c: Capacidad, entrada: Record<string, unknown>, llamada: string) => Promise<string | null>
/** Lo que ve la IA de cada paso, para la línea de tiempo. Opcional. */
export type Pasos = { antes?(c: Capacidad, entrada: unknown, llamada: string): void; despues?(c: Capacidad, ok: boolean, texto: string, llamada: string): void }

export const DESCRIPCION_BUSCAR = 'Busca entre las capacidades que el usuario añadió (APIs, programas de su ordenador, otros agentes y herramientas conectadas) las que sirven para algo. Devuelve las mejores con su esquema de entrada y su fiabilidad medida (de 0 a 1, de usos reales). Úsala antes de usar_capacidad.'
export const DESCRIPCION_USAR = 'Usa una capacidad por su id (sacado de buscar_capacidad) con una entrada que cumpla su esquema. Devuelve su resultado; si falla, dice por qué y propone otras.'
const ESQUEMA_BUSCAR = { type: 'object', additionalProperties: false, required: ['consulta'], properties: {
  consulta: { type: 'string', description: 'Qué necesitas hacer, en pocas palabras.' },
  k: { type: 'integer', minimum: 1, maximum: 10, description: 'Cuántas (5 si no dices).' } } } as const
const ESQUEMA_USAR = { type: 'object', additionalProperties: false, required: ['id', 'entrada'], properties: {
  id: { type: 'string', description: 'El id de la capacidad.' },
  entrada: { type: 'object', description: 'La entrada, según su esquema.' } } } as const

/** Lo que pesan, medido: descripciones y esquemas tal como viajan. */
export const pesoHerramientas = () => JSON.stringify([DESCRIPCION_BUSCAR, ESQUEMA_BUSCAR, DESCRIPCION_USAR, ESQUEMA_USAR]).length

const TOPE_ESQUEMA = 3000
const cifra = (x: number) => Math.round(x * 100) / 100

/** El texto de la búsqueda: compacto (cada esquema recortado) para que buscar no cueste más que tener las herramientas. */
export async function textoDeBusqueda(r: RegistroCapacidades, consulta: string, k?: number): Promise<string> {
  const hallados = await r.buscar(consulta, k ?? 5)
  if (!hallados.length) return 'No hay ninguna capacidad encendida que encaje. Dile al usuario qué te haría falta (una API, un programa o un agente) para que la añada.'
  return JSON.stringify(hallados.map(({ c, fiabilidad }) => {
    const esquema = JSON.stringify(c.esquema)
    return { id: c.id, origen: c.origen, descripcion: c.descripcion, pide_permiso: c.clase !== 'read' && c.clase !== 'search',
      fiabilidad: fiabilidad ? { nota: cifra(fiabilidad.fiabilidad), usos: fiabilidad.usos, ...(fiabilidad.estropeandose ? { aviso: 'falla más que antes' } : {}) } : 'sin usos aún',
      esquema: esquema.length > TOPE_ESQUEMA ? `${esquema.slice(0, TOPE_ESQUEMA)}… (recortado)` : c.esquema }
  }))
}

/** Usa una capacidad y devuelve el texto para la IA. */
export async function usar(r: RegistroCapacidades, id: string, entrada: unknown, o: { permiso: Permiso; llamada: string; ctx?: Contexto; pasos?: Pasos }): Promise<string> {
  const c = (await r.activas()).find((x) => x.id === id)
  if (!c) return `No hay ninguna capacidad encendida con el id «${id}». Búscala antes con buscar_capacidad.`
  const e = typeof entrada === 'object' && entrada !== null && !Array.isArray(entrada) ? (entrada as Record<string, unknown>) : {}
  if (c.clase !== 'read' && c.clase !== 'search') {
    const negado = await o.permiso(c, e, o.llamada)
    if (negado) return negado
  }
  o.pasos?.antes?.(c, e, o.llamada)
  const res = await c.ejecutar(e, o.ctx ?? {})
  o.pasos?.despues?.(c, res.ok, res.texto, o.llamada)
  if (res.ok) return res.texto
  // si falla, las siguientes mejores para lo mismo: la IA no se queda atascada con la que no va
  const parecidas = await r.buscar(c.descripcion, 3, { excluir: c.id })
  const otras = parecidas.filter((x) => x.nota >= 0.6 * parecidas[0].nota).map((x) => x.c.id)   // solo las que de verdad se parecen
  return `Falló (${res.fallo ?? 'otro'}): ${res.texto}${otras.length ? `\nOtras que podrían servir: ${otras.join(', ')}` : ''}`
}

/** Las dos herramientas, listas para el AI SDK. Si no hay nada tuyo encendido, ninguna: la mochila no paga por nada. */
export function herramientasDeCapacidades(r: RegistroCapacidades, o: { permiso: Permiso; ctx?: Contexto; pasos?: Pasos }): ToolSet {
  if (!r.hayPropiasEncendidas()) return {}
  return {
    buscar_capacidad: tool({
      description: DESCRIPCION_BUSCAR,
      inputSchema: jsonSchema<{ consulta: string; k?: number }>(ESQUEMA_BUSCAR as never),
      execute: async ({ consulta, k }) => textoDeBusqueda(r, consulta, k),
    }),
    usar_capacidad: tool({
      description: DESCRIPCION_USAR,
      inputSchema: jsonSchema<{ id: string; entrada: Record<string, unknown> }>(ESQUEMA_USAR as never),
      execute: async ({ id, entrada }, { toolCallId }) => usar(r, id, entrada, { permiso: o.permiso, llamada: toolCallId, ctx: o.ctx, pasos: o.pasos }),
    }),
  }
}

// ── quién da permiso, según dónde se use ─────────────────────────────────────────────────────────────────────────────
type ManosConversacion = Pick<Manos, 'preguntar' | 'politicas' | 'guardarPolitica' | 'conocidas' | 'alPaso'>
/** El nombre con el que se recuerda el permiso de una capacidad: «siempre» y «nunca» van por capacidad, no para todas. */
export const nombrePermiso = (c: Pick<Capacidad, 'id'>) => `capacidad:${c.id}`

/** En la conversación: la misma decisión que `conGuardia` (políticas guardadas, la ventana de permiso, «siempre»). */
export function permisoDeConversacion(m: ManosConversacion): Permiso {
  return async (c, entrada, llamada) => {
    const nombre = nombrePermiso(c)
    const d = decidir(nombre, m.politicas, entrada, m.conocidas)
    if (d === 'negar') return `El usuario tiene bloqueada la capacidad ${c.id}. No la uses; explícale qué querías hacer.`
    if (d === 'permitir') return null
    m.alPaso({ fase: 'pide', id: llamada, nombre, args: entrada })
    const r = await m.preguntar(nombre, entrada, llamada)
    if (r === 'no') { m.alPaso({ fase: 'error', id: llamada, nombre, error: 'No diste permiso.' }); return `El usuario no dio permiso para ${c.id}. No insistas; pregúntale cómo prefiere seguir.` }
    if (r === 'siempre') { m.politicas[nombre] = 'siempre'; m.guardarPolitica(nombre, 'siempre') }
    return null
  }
}
/** Los pasos que ve la conversación: qué capacidad se usa y cómo acabó. */
export function pasosDeConversacion(m: Pick<Manos, 'alPaso'>): Pasos {
  return {
    antes: (c, entrada, llamada) => m.alPaso({ fase: 'llama', id: llamada, nombre: nombrePermiso(c), args: entrada }),
    despues: (c, ok, texto, llamada) => m.alPaso(ok ? { fase: 'resultado', id: llamada, nombre: nombrePermiso(c), resumen: texto.length > 240 ? `${texto.slice(0, 240)}…` : texto }
      : { fase: 'error', id: llamada, nombre: nombrePermiso(c), error: texto.slice(0, 240) }),
  }
}
/** En el motor propio: el permiso de la tarea, con la clase de la capacidad (el modo de acceso decide qué se aprueba solo). */
export function permisoDeTarea(pedirPermiso: (p: { titulo: string; clase: Capacidad['clase'] }) => Promise<boolean>): Permiso {
  return async (c) => ((await pedirPermiso({ titulo: `Usar ${c.nombre} (${c.origen}: ${c.fuente})`, clase: c.clase })) ? null : `No hubo permiso para usar ${c.id}.`)
}
