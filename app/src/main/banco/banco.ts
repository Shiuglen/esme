// El banco: el examen fijo con que Esme se mide a sí misma (la apuesta 2 de «Esme vital»: Esme se mejora sola).
//
// Cada tarea es un trabajo real de operador, sacado del commit que hizo una de sus sesiones de Claude Code: el repo justo antes
// (`commit^`), lo que se pidió (el mensaje del commit) y las pruebas que ese commit escribió. Antes del commit, esas pruebas
// fallan; con el commit, pasan todas, dos veces seguidas (lo comprueba `scripts/banco.ts oro`). Es la forma de SWE-bench,
// con trabajo de verdad de la persona y no con problemas inventados: la vara es la suya.
//
// Tres decisiones que no se cambian a la ligera:
// - **Las pruebas se ven.** El encargo dice qué pruebas hay que hacer pasar. Con pruebas ocultas, una tarea falla porque
//   el encargo no dice el nombre de una función y no porque la IA trabaje peor (lo que SWE-bench Verified tuvo que limpiar a
//   mano). Aquí se mide cómo trabaja una configuración, no si adivina una interfaz.
// - **El examen no se toca.** Antes de examinar, las pruebas se reponen desde git; si la IA las cambió, se dice
//   (`tocoPruebas`) y la tarea no pasa. Un bucle que se mejora solo y puede tocar su examen aprende a contentarlo.
// - **Un tercio queda apartado.** Las variantes se proponen mirando las tareas «vista»; solo se quedan si también ganan en
//   las «apartada», que el taller nunca usa para proponer. El grupo vive en el fichero: no se reparte cada vez.
export type Lenguaje = 'ts' | 'py'
export type Grupo = 'vista' | 'apartada'
export type TipoBanco = 'arreglar' | 'construir'

export type TareaBanco = {
  /** Corto y legible, estable para siempre: el archivo de variantes lo guarda. */
  id: string
  /** El commit que resolvió la tarea. La base es su padre. */
  commit: string
  fecha: string
  titulo: string
  /** Lo que se pidió, sacado del mensaje del commit (sin las firmas). */
  encargo: string
  /** Arreglar: el módulo ya existía y sus pruebas viejas pasaban. Construir: el módulo, o lo que prueban, no existía. */
  tipo: TipoBanco
  lenguaje: Lenguaje
  grupo: Grupo
  /** Los ficheros de pruebas, desde la raíz del repo: son el examen. */
  pruebas: string[]
  /** Las pruebas que fallan en la base y pasan con el commit, por su nombre completo. */
  f2p: string[]
  /** Cuántas pruebas pasan con el commit (las de f2p y las que ya pasaban). Menos que esto no pasa. */
  total: number
  /** La sesión de Claude Code que lo hizo, si el commit la nombra (las de la nube sí; las del PC de operador, no). */
  sesion: string | null
  /** El tamaño del cambio de operador (sin pruebas): para repartir tareas grandes y pequeñas en cada grupo. */
  tamano: { lineas: number; ficheros: number }
}

export type Banco = { tareas: TareaBanco[]; errores: string[] }

const esTexto = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0
const esPrueba = (ruta: string): boolean => /\.test\.tsx?$/.test(ruta) || /(^|\/)test_[^/]*\.py$/.test(ruta) || /^tests\/.*\.py$/.test(ruta)

function motivoDe(x: unknown): string | null {
  const t = x as Partial<TareaBanco> | null
  if (!t || typeof t !== 'object') return 'no es un objeto'
  if (!esTexto(t.id)) return 'sin id'
  if (!esTexto(t.commit) || !/^[0-9a-f]{40}$/.test(t.commit)) return 'sin commit completo'
  if (!esTexto(t.encargo) || !esTexto(t.titulo)) return 'sin texto de la tarea'
  if (t.tipo !== 'arreglar' && t.tipo !== 'construir') return 'tipo desconocido'
  if (t.lenguaje !== 'ts' && t.lenguaje !== 'py') return 'lenguaje desconocido'
  if (t.grupo !== 'vista' && t.grupo !== 'apartada') return 'grupo desconocido'
  if (!Array.isArray(t.pruebas) || !t.pruebas.length || !t.pruebas.every((p) => esTexto(p) && esPrueba(p))) return 'sus pruebas no son ficheros de pruebas'
  if (!Array.isArray(t.f2p) || !t.f2p.length || !t.f2p.every(esTexto)) return 'sin pruebas que fallen antes: no hay examen'
  if (typeof t.total !== 'number' || !Number.isInteger(t.total) || t.total < t.f2p.length) return 'total imposible'
  if (t.sesion !== null && !esTexto(t.sesion)) return 'sesión rota'
  if (!t.tamano || typeof t.tamano.lineas !== 'number' || typeof t.tamano.ficheros !== 'number') return 'sin tamaño'
  return null
}

/** Lee el banco. Una tarea rota no tira las demás, pero queda dicho por qué; un id repetido se queda con la primera. */
export function leerBanco(x: unknown): Banco {
  const b = x as { v?: unknown; tareas?: unknown } | null
  if (!b || b.v !== 1 || !Array.isArray(b.tareas)) return { tareas: [], errores: ['no es un banco de la versión 1'] }
  const tareas: TareaBanco[] = [], errores: string[] = [], vistos = new Set<string>()
  b.tareas.forEach((t, i) => {
    const motivo = motivoDe(t)
    const nombre = (t as { id?: unknown })?.id
    if (motivo) { errores.push(`tarea ${typeof nombre === 'string' ? nombre : `#${i + 1}`}: ${motivo}`); return }
    const tarea = t as TareaBanco
    if (vistos.has(tarea.id)) { errores.push(`tarea ${tarea.id}: id repetido`); return }
    vistos.add(tarea.id); tareas.push(tarea)
  })
  return { tareas, errores }
}

/** Lo que se le pide a la IA: lo que pidió operador, y el examen a la vista. */
export function encargoDe(t: TareaBanco): string {
  const lista = t.pruebas.map((p) => `- ${p}`).join('\n')
  const como = t.lenguaje === 'ts' ? 'Las pruebas son de vitest (en `app/`).' : 'Las pruebas son de pytest (desde la raíz).'
  return `${t.encargo.trim()}\n\nLas pruebas de esto ya están escritas y ahora fallan:\n${lista}\n${como} `
    + 'Haz que pasen todas sin tocar esos ficheros de pruebas y sin romper lo que ya funcionaba.'
}

export type Estado = 'passed' | 'failed' | 'skipped' | string
export type Veredicto = {
  pasa: boolean
  /** De las que fallaban antes, cuántas pasan ahora. */
  f2p: { pasan: number; de: number }
  todas: { pasan: number; de: number }
  /** La IA cambió algún fichero de pruebas. El examen corre igual con las de verdad, pero la tarea no cuenta. */
  tocoPruebas: boolean
}

/** El veredicto del examen a partir del estado de cada prueba (por su nombre completo). Pasa si pasan todas las que tienen
 *  que pasar, no falta ninguna y nadie tocó las pruebas. Las saltadas no son fallos: pytest salta lo que no tiene. */
export function veredictoDe(t: TareaBanco, estados: Readonly<Record<string, Estado>>, tocoPruebas: boolean): Veredicto {
  const nombres = Object.keys(estados)
  const pasan = nombres.filter((n) => estados[n] === 'passed').length
  const fallan = nombres.filter((n) => estados[n] !== 'passed' && estados[n] !== 'skipped').length
  const f2p = t.f2p.filter((n) => estados[n] === 'passed').length
  const pasa = !tocoPruebas && fallan === 0 && f2p === t.f2p.length && pasan >= t.total
  return { pasa, f2p: { pasan: f2p, de: t.f2p.length }, todas: { pasan, de: Math.max(t.total, pasan + fallan) }, tocoPruebas }
}

type Cuenta = { pasan: number; de: number }
/** Cuántas pasan en cada grupo. Lo visto y lo apartado nunca se suman para decidir: solo para contarlo. */
export function resumen(rs: readonly { tarea: Pick<TareaBanco, 'grupo'>; pasa: boolean }[]): { vista: Cuenta; apartada: Cuenta; todas: Cuenta } {
  const cuenta = (xs: typeof rs): Cuenta => ({ pasan: xs.filter((r) => r.pasa).length, de: xs.length })
  return { vista: cuenta(rs.filter((r) => r.tarea.grupo === 'vista')), apartada: cuenta(rs.filter((r) => r.tarea.grupo === 'apartada')), todas: cuenta(rs) }
}

/** El estado de cada prueba en el informe JSON de vitest. Un fichero que ni carga no trae pruebas: cuenta como una
 *  fallada con su nombre, para que «no carga» nunca parezca un examen vacío aprobado. */
export function estadosDeVitest(informe: unknown): Record<string, Estado> {
  const r = informe as { testResults?: { name?: string; assertionResults?: { fullName?: string; status?: string }[] }[] } | null
  const estados: Record<string, Estado> = {}
  for (const f of r?.testResults ?? []) {
    const pruebas = f.assertionResults ?? []
    if (!pruebas.length) estados[`__carga__:${(f.name ?? '').split(/[\\/]/).pop()}`] = 'failed'
    for (const a of pruebas) if (a.fullName) estados[a.fullName] = a.status ?? 'failed'
  }
  return estados
}

const desescapar = (s: string): string => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
  e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'" : e === 'amp' ? '&'
    : String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)))
const atributo = (cabecera: string, nombre: string): string => desescapar(new RegExp(`\\s${nombre}="([^"]*)"`).exec(cabecera)?.[1] ?? '')

/** El estado de cada prueba en el informe JUnit de pytest, con el nombre «clase::prueba». Sin pruebas en el informe (el
 *  fichero no cargó), una fallada: lo mismo que en vitest. */
export function estadosDeJunit(xml: string): Record<string, Estado> {
  const estados: Record<string, Estado> = {}
  for (const m of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const cuerpo = m[3] ?? ''
    const estado = /<(failure|error)\b/.test(cuerpo) ? 'failed' : /<skipped\b/.test(cuerpo) ? 'skipped' : 'passed'
    estados[`${atributo(m[1], 'classname')}::${atributo(m[1], 'name')}`] = estado
  }
  if (!Object.keys(estados).length) estados.__carga__ = 'failed'
  return estados
}
