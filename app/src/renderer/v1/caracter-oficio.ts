// La plantilla lo transforma todo, no solo el color (decisión de operador, 31-oct): cada oficio declara su letra (editorial,
// técnica o mixta), su densidad, el carácter de su movimiento (sobrio o vivo), una paleta sonora (costura: apagada si la
// plantilla no trae sonidos propios), su vocabulario (cómo se llaman «tarea», «Hoy»… en ese oficio) y su equipo, con
// nombre, rol y carácter. Encima va la capa del usuario (spec v1 §3b): cambia, quita (null) o añade cualquier parte sin
// tocar la original. Y el oficio viste la piel: la misma Esme, otra app. Puro.
import type { Piel } from '../tinta/piel'
import { FORMAS_PERSONAJE, type PersonajeForma } from './Personaje'
import { idiomaActual, vocablo, type Clave, type Idioma } from '../lib/vocabulario'

export type LetraOficio = 'editorial' | 'tecnica' | 'mixta'
export type DensidadOficio = 'compacta' | 'comoda' | 'amplia'
export type MovimientoOficio = 'sobrio' | 'vivo'
export type Miembro = { id: string; nombre: string; rol: string; caracter: string }
/** Las palabras que la app sabe cambiar, con la de Esme. */
// los de casa salen del glosario (lib/vocabulario.ts, 9-nov): una palabra por concepto en toda la app, y en los dos idiomas
const CLAVE_DE = {
  hoy: 'inicio', tarea: 'tarea', tareas: 'tareasMinuscula', asunto: 'tarea', asuntos: 'tareasMinuscula', equipo: 'tusAgentes',
  'te-necesita': 'teNecesita', 'en-marcha': 'trabajando', terminado: 'terminadasHoy', quieto: 'parada', encargar: 'empezar', memoria: 'loQueSabe',
} as const satisfies Record<string, Clave>
export type Palabra = keyof typeof CLAVE_DE
/** La palabra de casa (la de Esme, sin la plantilla), en el idioma elegido. */
export const palabraDeCasa = (p: Palabra, idioma: Idioma = idiomaActual()): string => vocablo(CLAVE_DE[p], idioma)
/** Las palabras que una plantilla puede cambiar, con la de casa en español (para validar y para el taller de la plantilla). */
export const PALABRAS = Object.fromEntries(Object.keys(CLAVE_DE).map((k) => [k, palabraDeCasa(k as Palabra, 'es')])) as Readonly<Record<Palabra, string>>
export type CaracterOficio = {
  letra: LetraOficio; densidad: DensidadOficio; movimiento: MovimientoOficio
  sonido: { paleta: string | null }
  vocabulario: Partial<Record<Palabra, string>>
  equipo: Miembro[]
  personaje?: PersonajeForma   // la forma de Esme en la muesca; si la plantilla no la trae, la de casa (gota)
}
/** La forma de Esme por defecto (31-oct, decisión de operador: el trazo vivo). No cambiarla sin decisión de operador. */
export const PERSONAJE_POR_DEFECTO: PersonajeForma = 'trazo'
export const CARACTER_ESME: CaracterOficio = { letra: 'mixta', densidad: 'comoda', movimiento: 'vivo', sonido: { paleta: null }, vocabulario: {}, equipo: [] }

const LETRAS: LetraOficio[] = ['editorial', 'tecnica', 'mixta'], DENSIDADES: DensidadOficio[] = ['compacta', 'comoda', 'amplia'], MOVIMIENTOS: MovimientoOficio[] = ['sobrio', 'vivo']
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/
const corto = (v: unknown, n: number): v is string => typeof v === 'string' && v.trim() === v && v.length >= 1 && v.length <= n
const esObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const esMiembro = (m: unknown): m is Miembro => esObj(m) && typeof m.id === 'string' && KEBAB.test(m.id) && corto(m.nombre, 32) && corto(m.rol, 60) && corto(m.caracter, 120)

export function leerCaracter(x: unknown): { caracter: CaracterOficio; errores: string[] } {
  if (x === undefined) return { caracter: CARACTER_ESME, errores: [] }
  const o = esObj(x) ? x : {}, errores: string[] = []
  const de = <T extends string>(k: string, lista: T[], que: string, ok: T): T => {
    if (o[k] === undefined) return ok
    if (lista.includes(o[k] as T)) return o[k] as T
    errores.push(`caracter.${k}: «${String(o[k])}» no es ${que} (${lista.slice(0, -1).join(', ')} o ${lista[lista.length - 1]})`)
    return ok
  }
  const letra = de('letra', LETRAS, 'una letra', CARACTER_ESME.letra)
  const densidad = de('densidad', DENSIDADES, 'una densidad', CARACTER_ESME.densidad)
  const movimiento = de('movimiento', MOVIMIENTOS, 'un movimiento', CARACTER_ESME.movimiento)
  let paleta: string | null = null
  if (esObj(o.sonido) && o.sonido.paleta !== undefined && o.sonido.paleta !== null) {
    if (typeof o.sonido.paleta === 'string' && KEBAB.test(o.sonido.paleta)) paleta = o.sonido.paleta
    else errores.push('caracter.sonido.paleta: un nombre en kebab-case')
  }
  const vocabulario: Partial<Record<Palabra, string>> = {}
  for (const [k, v] of Object.entries(esObj(o.vocabulario) ? o.vocabulario : {})) {
    if (!(k in PALABRAS)) errores.push(`caracter.vocabulario: «${k}» no es una palabra que la app sepa cambiar`)
    else if (!corto(v, 32)) errores.push(`caracter.vocabulario.${k}: de 1 a 32 caracteres`)
    else vocabulario[k as Palabra] = v
  }
  const equipo: Miembro[] = []
  ;(Array.isArray(o.equipo) ? o.equipo : []).forEach((m, i) => {
    if (esMiembro(m) && !equipo.some((e) => e.id === m.id)) equipo.push({ id: m.id, nombre: m.nombre, rol: m.rol, caracter: m.caracter })
    else errores.push(`caracter.equipo[${i}]: un miembro lleva id (kebab-case), nombre, rol y carácter`)
  })
  // la forma de Esme es opcional: solo se devuelve si la plantilla la trae (así el carácter sigue siendo limpio para el kit)
  let personaje: PersonajeForma | undefined
  if (o.personaje !== undefined) {
    if (FORMAS_PERSONAJE.includes(o.personaje as PersonajeForma)) personaje = o.personaje as PersonajeForma
    else errores.push(`caracter.personaje: «${String(o.personaje)}» no es una forma (${FORMAS_PERSONAJE.join(', ')})`)
  }
  return { caracter: { letra, densidad, movimiento, sonido: { paleta }, vocabulario, equipo, ...(personaje ? { personaje } : {}) }, errores }
}

/** Cómo se dice una palabra en este oficio (la de la plantilla, o si no la cambia, la de Esme). */
export const palabra = (c: CaracterOficio, p: Palabra): string => c.vocabulario[p] ?? palabraDeCasa(p)

/** La capa del usuario: lo que dice, manda; null quita (una palabra vuelve a la de Esme, un miembro sale); lo que no vale se ignora. */
export type CapaCaracter = {
  letra?: LetraOficio; densidad?: DensidadOficio; movimiento?: MovimientoOficio; sonido?: { paleta: string | null }
  vocabulario?: Partial<Record<Palabra, string | null>>
  equipo?: Record<string, Partial<Omit<Miembro, 'id'>> | null>
  personaje?: PersonajeForma | null   // la persona elige la forma de Esme; null vuelve a la de casa
}
export function conCapa(original: CaracterOficio, capa: CapaCaracter): CaracterOficio {
  const vale = (parcial: Record<string, unknown>) => leerCaracter(parcial).errores.length === 0
  const c: CaracterOficio = { ...original, sonido: { ...original.sonido }, vocabulario: { ...original.vocabulario }, equipo: [...original.equipo] }
  for (const k of ['letra', 'densidad', 'movimiento'] as const) if (capa[k] !== undefined && vale({ [k]: capa[k] })) (c as Record<string, unknown>)[k] = capa[k]
  if (capa.personaje === null) delete c.personaje
  else if (capa.personaje !== undefined && vale({ personaje: capa.personaje })) c.personaje = capa.personaje
  if (capa.sonido && (capa.sonido.paleta === null || vale({ sonido: capa.sonido }))) c.sonido = { paleta: capa.sonido.paleta }
  for (const [k, v] of Object.entries(capa.vocabulario ?? {})) {
    if (!(k in PALABRAS)) continue
    if (v === null) delete c.vocabulario[k as Palabra]
    else if (vale({ vocabulario: { [k]: v } })) c.vocabulario[k as Palabra] = v
  }
  for (const [id, m] of Object.entries(capa.equipo ?? {})) {
    const i = c.equipo.findIndex((e) => e.id === id)
    if (m === null) { if (i >= 0) c.equipo.splice(i, 1); continue }
    const nuevo = { ...(i >= 0 ? c.equipo[i] : { id, nombre: '', rol: '', caracter: '' }), ...m, id }
    if (!esMiembro(nuevo)) continue
    if (i >= 0) c.equipo[i] = nuevo; else c.equipo.push(nuevo)
  }
  return c
}

// la letra del oficio en las letras que la app ya carga: lo editorial lee en serif; lo técnico, títulos en grotesca y la prosa
// en Geist (proporcional: en mono, un párrafo largo cansaba); los datos siguen en mono, que los marca cada pieza con font-mono
const LETRA_PIEL: Record<LetraOficio, Piel['letra']['titulos'][]> = { editorial: ['fraunces', 'newsreader'], tecnica: ['grotesk', 'geist'], mixta: ['newsreader', 'instrument'] }
/** La piel vestida por el oficio: letra, densidad y movimiento son del oficio; el color, de la piel. «Nada» de movimiento no se devuelve. */
export function pielDelOficio(p: Piel, c: CaracterOficio): Piel {
  const [titulos, texto] = LETRA_PIEL[c.letra]
  const quieta = p.movimiento === 'nada'
  return { ...p, letra: { ...p.letra, titulos, texto }, densidad: c.densidad,
    movimiento: quieta ? 'nada' : c.movimiento === 'sobrio' ? 'sutil' : 'vivo', caracter: c.movimiento === 'sobrio' ? 'preciso' : 'elastico' }
}
