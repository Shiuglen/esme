// El panel de conexiones, calculado: una tarjeta por proveedor con lo que tienes conectado, cómo está y lo que queda.
// Puro: recibe las fichas y los hechos (qué hay instalado, qué claves guardaste, qué dijo cada programa de tu plan y qué
// falló hace poco) y devuelve lo que se pinta. Nunca dice «lista» sin una prueba: lo que no se sabe sale «sin comprobar».
import { FICHAS, fichaDeClave, type Ficha, type Forma, type Puerta } from './fichas'
import { alDia, laQueAprieta, vueltaDeCorte, type Lectura } from './ventanas'

export type EstadoConexion = 'lista' | 'sin-cuota' | 'entrar' | 'rechazada' | 'sin-comprobar' | 'sin-conectar'
export type Conexion = {
  via: 'programa' | 'clave'
  forma: Forma
  estado: EstadoConexion
  /** El programa que Esme lanza (via programa) o el proveedor del llavero (via clave). */
  con: string
  /** sin-cuota: hasta cuándo, si se sabe. */
  hasta?: number
  lectura?: Lectura
}
export type Tarjeta = { id: string; nombre: string; conexiones: Conexion[]; puertas: readonly Puerta[]; gestionar?: string; conectada: boolean }

export type Tropiezo = { cuando: number; motivo: 'cuota' | 'sesion' }
export type Hechos = {
  /** Los programas que hay en este equipo, con su id en Esme. */
  motores: readonly { id: string; instalado: boolean }[]
  /** Las claves del llavero: si la hay y qué dijo el proveedor al comprobarla. */
  claves: readonly { id: string; nombre: string; guardada: boolean; estado?: 'comprobada' | 'sin-comprobar' | 'rechazada' | 'ilegible' | null }[]
  /** Lo que el propio programa dice de su sesión, cuando se le puede preguntar sin gastar (hoy, solo Claude Code). */
  sesion: Readonly<Record<string, boolean | null>>
  /** La última lectura de cada proveedor (por id de ficha). */
  lecturas: Readonly<Record<string, Lectura>>
  /** El último tropiezo sin salida de cada programa y su última tarea terminada bien. */
  tropiezos: Readonly<Record<string, Tropiezo>>
  buenas: Readonly<Record<string, number>>
  ahora: number
  /** Cuánto dura fuera del reparto un programa sin salida (la misma constante que usa el relevo). */
  sinSalidaMs: number
}

const ORDEN: Record<EstadoConexion, number> = { lista: 0, 'sin-cuota': 1, entrar: 2, rechazada: 3, 'sin-comprobar': 4, 'sin-conectar': 5 }

function conexionDePrograma(ficha: Ficha, puerta: Puerta, h: Hechos): Conexion {
  const motor = puerta.motores?.find((id) => h.motores.some((m) => m.id === id && m.instalado))
  const base = { via: 'programa' as const, forma: puerta.forma }
  if (!motor) return { ...base, estado: 'sin-conectar', con: puerta.motores?.[0] ?? '' }
  const lectura = h.lecturas[ficha.id] ? alDia(h.lecturas[ficha.id], h.ahora) : undefined
  const con = { ...base, con: motor, ...(lectura ? { lectura } : {}) }
  const aprieta = laQueAprieta(lectura)
  // lo que el programa dijo de tu plan manda sobre todo lo demás: es el dato más directo
  if (aprieta?.agotada) return { ...con, estado: 'sin-cuota', ...(aprieta.renueva ? { hasta: aprieta.renueva } : {}) }
  const t = h.tropiezos[motor]
  const buena = h.buenas[motor] ?? 0
  const reciente = t && t.cuando > buena && h.ahora - t.cuando < h.sinSalidaMs
  // un corte por cuota dura hasta que vuelve la ventana que lo causó, si el programa lo dijo al cortar; si no, el supuesto
  const vuelta = t && t.cuando > buena && t.motivo === 'cuota' && !(lectura && lectura.leido > t.cuando) ? vueltaDeCorte(t.cuando, h.lecturas[ficha.id], h.sinSalidaMs) : 0
  if (vuelta > h.ahora) return { ...con, estado: 'sin-cuota', hasta: vuelta }
  const dentro = h.sesion[motor]
  if (dentro === false || (reciente && t.motivo === 'sesion' && dentro !== true)) return { ...con, estado: 'entrar' }
  if (dentro === true || buena > 0 || (lectura && lectura.ventanas.length > 0)) return { ...con, estado: 'lista' }
  return { ...con, estado: 'sin-comprobar' }
}

/** Una clave. Lo que su proveedor dice de ella (hoy, OpenRouter) va en `lecturas['clave:<id>']`, nunca en la ficha: el plan
 *  de su programa oficial es otra cosa. Leerla ya prueba que vale; si su tope está agotado, corta hasta que se renueve. */
function conexionDeClave(c: Hechos['claves'][number], h: Hechos): Conexion {
  const base = { via: 'clave' as const, forma: 'clave' as const, con: c.id }
  if (!c.guardada) return { ...base, estado: 'sin-conectar' }
  if (c.estado === 'rechazada' || c.estado === 'ilegible') return { ...base, estado: 'rechazada' }
  const guardada = h.lecturas[`clave:${c.id}`]
  const lectura = guardada ? alDia(guardada, h.ahora) : undefined
  const con = { ...base, ...(lectura ? { lectura } : {}) }
  const aprieta = laQueAprieta(lectura)
  if (aprieta?.agotada) return { ...con, estado: 'sin-cuota', ...(aprieta.renueva ? { hasta: aprieta.renueva } : {}) }
  return { ...con, estado: c.estado === 'comprobada' || lectura ? 'lista' : 'sin-comprobar' }
}

const mejor = (cs: readonly Conexion[]) => Math.min(...cs.map((c) => ORDEN[c.estado]))

/** Las tarjetas, las conectadas primero y, dentro, la que mejor está. Las claves sin ficha propia van cada una en la suya. */
export function componer(h: Hechos, fichas: readonly Ficha[] = FICHAS): Tarjeta[] {
  const tarjetas: Tarjeta[] = fichas.map((f) => {
    const conexiones: Conexion[] = []
    for (const p of f.puertas) {
      if (p.estado !== 'abierta') continue
      if (p.via === 'programa') conexiones.push(conexionDePrograma(f, p, h))
      const c = p.via === 'clave' ? h.claves.find((x) => x.id === p.clave) : undefined
      if (c) conexiones.push(conexionDeClave(c, h))
    }
    conexiones.sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado])
    return { id: f.id, nombre: f.nombre, conexiones, puertas: f.puertas, ...(f.gestionar ? { gestionar: f.gestionar } : {}), conectada: conexiones.some((c) => c.estado !== 'sin-conectar') }
  })
  for (const c of h.claves) {
    if (fichaDeClave(c.id, fichas)) continue
    const con = conexionDeClave(c, h)
    tarjetas.push({ id: `clave:${c.id}`, nombre: c.nombre, conexiones: [con], puertas: [], conectada: con.estado !== 'sin-conectar' })
  }
  // estable: entre iguales se respeta el orden de las fichas (las que más paga la gente, primero)
  return tarjetas.map((t, i) => ({ t, i })).sort((a, b) => Number(b.t.conectada) - Number(a.t.conectada) || (a.t.conectada ? mejor(a.t.conexiones) - mejor(b.t.conexiones) : 0) || a.i - b.i).map((x) => x.t)
}

/** Para empezar (la bienvenida): lo que más gente paga y, de las claves, la que da modelos gratis. */
const PARA_EMPEZAR: readonly string[] = ['claude', 'chatgpt', 'gemini', 'grok', 'copilot', 'clave:openrouter']

/** De lo que falta por conectar, lo que se enseña primero. Si no queda ninguna de esas, todo lo que falta. */
export function paraEmpezar(tarjetas: readonly Tarjeta[]): Tarjeta[] {
  const faltan = tarjetas.filter((t) => !t.conectada)
  const primeras = PARA_EMPEZAR.map((id) => faltan.find((t) => t.id === id)).filter((t): t is Tarjeta => !!t)
  return primeras.length ? primeras : faltan
}

/** Para la frase de arriba: cuántas pueden trabajar ahora y cuál sigue cuando una se agota. */
export function resumen(tarjetas: readonly Tarjeta[]): { listas: number; conectadas: number; agotadas: string[]; sigue: string | null } {
  const con = (e: EstadoConexion) => tarjetas.filter((t) => t.conexiones.some((c) => c.estado === e))
  const listas = con('lista')
  const agotadas = tarjetas.filter((t) => t.conectada && !t.conexiones.some((c) => c.estado === 'lista') && t.conexiones.some((c) => c.estado === 'sin-cuota'))
  return { listas: listas.length, conectadas: tarjetas.filter((t) => t.conectada).length, agotadas: agotadas.map((t) => t.nombre), sigue: agotadas.length ? listas[0]?.nombre ?? null : null }
}
