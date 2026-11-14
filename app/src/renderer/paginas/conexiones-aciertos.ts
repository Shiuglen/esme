// Con quién aciertas, en Tus IAs: de las tareas que le diste a cada conexión, cuántas salieron bien y lo que te costó cada
// acierto. Las cuentas las hace main con el libro de resultados (main/taller/por-proveedor.ts); aquí se busca la de cada
// fila y se dice en palabras. Puro, para probarlo sin pantalla.
import type { Conexion, Tarjeta } from '../../main/conexiones/componer'
import { fichas, usd } from '../../main/taller/formato'
import type { DeUnProveedor } from '../../main/taller/por-proveedor'
import type { TonoMedidor } from '../ui/meter'
import { formaDicha } from './conexiones-texto'

/** Con menos tareas, cuántas salen bien es suerte: no se compara ni se avisa. */
const MIN_COMPARAR = 5
const CLAVE = 'clave:'
// el motor propio nombra al proveedor como su catálogo («Together AI»); el llavero, con su id («togetherai»)
const norma = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Lo de una fila: tu suscripción o tu cuenta es la del proveedor con esa forma; tu clave, la de su llavero. */
export function aciertosDe(t: Pick<Tarjeta, 'id'>, c: Pick<Conexion, 'via' | 'forma' | 'con'>, todos: readonly DeUnProveedor[]): DeUnProveedor | null {
  if (c.via === 'clave') return todos.find((a) => a.forma === 'clave' && a.proveedor.startsWith(CLAVE) && norma(a.proveedor.slice(CLAVE.length)) === norma(c.con)) ?? null
  return todos.find((a) => a.proveedor === t.id && a.forma === c.forma) ?? null
}

export type AciertoDicho = {
  /** «9 de 12», para la fila cerrada. */
  corto: string
  /** Lo mismo para quien no ve el icono. */
  etiqueta: string
  frase: string
  coste: string | null
  corregidas: string | null
  /** De 0 a 100, para la barra. */
  tasa: number
  tono: TonoMedidor
}

const DE_TU: Record<DeUnProveedor['forma'], string> = { suscripcion: ' de tu plan', cuenta: ' de tu cuenta', clave: '', agente: '' }

export function aciertoDicho(a: DeUnProveedor): AciertoDicho {
  const { tareas: n, bien } = a
  const frase = n === 1 ? `La tarea que le diste ${bien ? 'salió bien' : 'no salió bien'}.`
    : bien === n ? `Las ${n} tareas que le diste salieron bien.`
      : bien === 0 ? `Ninguna de las ${n} tareas que le diste salió bien.`
        : `De las ${n} tareas que le diste, ${bien} ${bien === 1 ? 'salió bien' : 'salieron bien'}.`
  // lo que costaron las que no salieron también lo pagó el acierto: es el coste de verdad de un resultado bueno
  const contando = (verbo: string) => (bien < n ? `, contando lo que ${verbo} las que no` : '')
  // sin ningún acierto, main no da coste por acierto (porBien y pesoPorBien llegan null)
  const coste = a.forma === 'clave' && a.porBien !== null ? `Cada acierto te costó ${usd(a.porBien)}${contando('costaron')}.`
    : a.pesoPorBien !== null ? `Cada acierto gastó unas ${fichas(a.pesoPorBien)}${DE_TU[a.forma]}${contando('gastaron')}.` : null
  const corregidas = !a.corregidas ? null : `En ${a.corregidas === 1 ? 'una' : a.corregidas} tuviste que corregirla.`
  return {
    corto: `${bien} de ${n}`, etiqueta: `${bien} de ${n} ${n === 1 ? 'tarea salió' : 'tareas salieron'} bien`,
    frase, coste, corregidas, tasa: n ? Math.round((bien / n) * 100) : 0,
    tono: n >= MIN_COMPARAR && bien / n < 0.5 ? 'atencion' : 'normal',
  }
}

/** La misma creencia con que Esme elige quién sigue (main/taller/eleccion.ts): una racha corta con suerte no se pone
 *  delante de una bien probada. */
const creencia = (a: DeUnProveedor) => (a.bien + 2) / (a.tareas + 4)
const lista = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`)

/** Para arriba, junto a cuántas pueden trabajar: con cuál salen bien más de tus tareas, si hay dos o más con tareas de
 *  sobra para decirlo. Como mucho tres. Si un proveedor tiene dos formas, se dice cuál («tu clave de Claude»). */
export function aciertosComparados(fs: readonly { t: Pick<Tarjeta, 'id' | 'nombre'>; c: Pick<Conexion, 'via' | 'forma' | 'con'>; hermanas: number }[], todos: readonly DeUnProveedor[]): string | null {
  const con = fs.flatMap((f) => {
    const a = aciertosDe(f.t, f.c, todos)
    return a && a.tareas >= MIN_COMPARAR ? [{ nombre: f.hermanas ? `${formaDicha(f.c.forma)} de ${f.t.nombre}` : f.t.nombre, a }] : []
  })
  if (con.length < 2) return null
  const partes = con.sort((x, y) => creencia(y.a) - creencia(x.a) || y.a.tareas - x.a.tareas).slice(0, 3)
    .map((x) => `${Math.round((x.a.bien / x.a.tareas) * 10)} de cada 10 con ${x.nombre}`)
  return `De tus tareas, salen bien ${lista(partes)}.`
}
