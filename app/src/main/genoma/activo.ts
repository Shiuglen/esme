// La variante activa del genoma: la que manda ahora en cómo trabaja Esme, sin tocar el código.
//
// Vive en `<datos>/taller/genoma.json` (junto a escalera.json) con lo justo: los cambios respecto a la base, por qué se
// activó, cuándo, y las huellas de lo que quedó y de la base con que se probó. Las anteriores se guardan en pila para
// volver a la de antes en un gesto (deshacer), y una historia corta cuenta cada paso.
//
// Nada de lo que haya en el fichero rompe el trabajo. Roto o con otra forma: se aparta como `genoma.json.roto` y
// trabaja la base. Una variante que ya no valida (cambió la lista de genes o un rango) o que se probó con otra base
// (otra versión de Esme): trabaja la base y se dice por qué, sin borrarla, para que el banco la vuelva a probar. Lo
// que corre es siempre la base o una variante probada contra esta misma base: nunca una mezcla que nadie probó.
//
// Proceso principal (usa el disco). Cada Taller abre el suyo en su carpeta: el de la persona y el de un banco nocturno
// no se pisan.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { aplicarVariante, cambiosDe, fraseDeVariante, GENOMA_BASE, type Cambios, type Genoma } from './genoma'
import { huella } from './huella'

/** Una variante como se guarda. `huella`: la del genoma que resulta; `base`: la de la base contra la que se probó. */
export type Variante = { cambios: Cambios; motivo: string; cuando: number; huella: string; base: string }
export type Paso = { cuando: number; accion: 'activar' | 'deshacer'; motivo: string; huella: string }
type Fichero = { v: 1; activa: Variante | null; anteriores: (Variante | null)[]; historia: Paso[] }

/** Lo que manda ahora. `activa`: la variante en vigor (null: la base). `aviso`: por qué no manda la que está guardada. */
export type EstadoGenoma = { genoma: Genoma; huella: string; base: string; activa: Variante | null; aviso: string | null; frase: string; puedeDeshacer: boolean }

export type GenomaVivo = {
  /** Lee el fichero (otra vez, si ya se leyó). */
  cargar(): EstadoGenoma
  estado(): EstadoGenoma
  genomaActivo(): Genoma
  /** Activa una variante (los cambios respecto a la base) con su motivo. `{}` es volver a la base, como un paso más. */
  activar(cambios: unknown, motivo: string): { ok: true; estado: EstadoGenoma } | { ok: false; errores: string[] }
  /** Vuelve a la variante anterior (o a la base). */
  deshacer(): { ok: true; estado: EstadoGenoma } | { ok: false; error: string }
  historia(): Paso[]
}

const MAX_ANTERIORES = 20
const MAX_HISTORIA = 200
const MAX_MOTIVO = 500

const esObjeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const esVariante = (x: unknown): x is Variante => esObjeto(x) && esObjeto(x.cambios) && typeof x.motivo === 'string'
  && typeof x.cuando === 'number' && typeof x.huella === 'string' && typeof x.base === 'string'
const esPaso = (x: unknown): x is Paso => esObjeto(x) && typeof x.cuando === 'number' && (x.accion === 'activar' || x.accion === 'deshacer')
  && typeof x.motivo === 'string' && typeof x.huella === 'string'

/** El fichero, si tiene nuestra forma. Una anterior o un paso que no la tengan se dejan caer; la activa, no: sin ella
 *  no se sabe qué mandaba, y el fichero entero cuenta como roto. */
function leerFichero(x: unknown): Fichero | null {
  if (!esObjeto(x) || x.v !== 1 || !(x.activa === null || esVariante(x.activa)) || !Array.isArray(x.anteriores) || !Array.isArray(x.historia)) return null
  return { v: 1, activa: x.activa, anteriores: x.anteriores.filter((a): a is Variante | null => a === null || esVariante(a)), historia: x.historia.filter(esPaso) }
}

const vacio = (): Fichero => ({ v: 1, activa: null, anteriores: [], historia: [] })
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function abrirGenoma(o: { ruta: string; ahora?: () => number; base?: Genoma }): GenomaVivo {
  const base = o.base ?? GENOMA_BASE
  const ahora = o.ahora ?? Date.now
  const huellaBase = huella(base)
  let fichero: Fichero = vacio()
  let avisoAlLeer: string | null = null
  let actual: EstadoGenoma | null = null

  /** Qué manda con lo que dice el fichero: la variante guardada si vale con esta base, y si no la base con su porqué. */
  const resolver = (): EstadoGenoma => {
    const v = fichero.activa
    let genoma = base, activa: Variante | null = null, aviso = avisoAlLeer
    if (v && v.base !== huellaBase) aviso = `La variante activa («${v.motivo}») se probó con otra base: trabaja la base hasta que se vuelva a probar.`
    else if (v) {
      const r = aplicarVariante(base, v.cambios)
      if (r.errores.length) aviso = `La variante activa («${v.motivo}») ya no vale con esta versión: ${r.errores[0]} Trabaja la base.`
      else { genoma = r.genoma; activa = v }
    }
    return { genoma, huella: activa ? huella(genoma) : huellaBase, base: huellaBase, activa, aviso, frase: fraseDeVariante(base, genoma),
      puedeDeshacer: fichero.anteriores.length > 0 || fichero.activa !== null }
  }

  const cargar = (): EstadoGenoma => {
    fichero = vacio(); avisoAlLeer = null
    let texto: string | null = null
    try { texto = readFileSync(o.ruta, 'utf8') } catch (e) {
      // sin fichero, la base: es lo normal hasta que el banco active algo
      if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') avisoAlLeer = `El fichero del genoma no se pudo leer (${mensaje(e)}): trabaja la base.`
    }
    if (texto !== null) {
      let leido: Fichero | null = null
      try { leido = leerFichero(JSON.parse(texto)) } catch { /* roto: abajo */ }
      if (leido) fichero = leido
      else {
        // no se pisa: se aparta para poder mirarlo, y el siguiente activar empieza uno limpio
        let apartado = false
        try { renameSync(o.ruta, `${o.ruta}.roto`); apartado = true } catch { /* sin disco: se queda donde está */ }
        avisoAlLeer = `El fichero del genoma no se pudo leer${apartado ? ' (se apartó como genoma.json.roto)' : ''}: trabaja la base.`
      }
    }
    actual = resolver()
    return actual
  }

  const estado = (): EstadoGenoma => actual ?? cargar()

  /** Escribe entero y de una vez (a un temporal y renombrando): un corte a mitad no deja medio fichero. */
  const guardar = (f: Fichero): string | null => {
    try {
      mkdirSync(dirname(o.ruta), { recursive: true })
      const tmp = `${o.ruta}.tmp`
      writeFileSync(tmp, JSON.stringify(f, null, 1))
      renameSync(tmp, o.ruta)
      return null
    } catch (e) { return mensaje(e) }
  }

  /** Pasa a otro fichero solo si se pudo guardar: lo que manda nunca va por delante de lo que hay en disco. */
  const pasar = (f: Fichero): string | null => {
    const fallo = guardar(f)
    if (fallo) return fallo
    fichero = f; avisoAlLeer = null
    actual = resolver()
    return null
  }

  return {
    cargar,
    estado,
    genomaActivo: () => estado().genoma,
    historia: () => { estado(); return [...fichero.historia] },

    activar(cambios, motivo) {
      estado()
      const porque = typeof motivo === 'string' ? motivo.trim() : ''
      if (!porque || porque.length > MAX_MOTIVO) return { ok: false, errores: [`Hace falta un motivo (hasta ${MAX_MOTIVO} letras): por qué se activa, qué mejoró en el banco o quién lo pidió.`] }
      const r = aplicarVariante(base, cambios)
      if (r.errores.length) return { ok: false, errores: r.errores }
      const efectivos = cambiosDe(base, r.genoma)
      const cuando = ahora()
      const nueva: Variante | null = Object.keys(efectivos).length ? { cambios: efectivos, motivo: porque, cuando, huella: huella(r.genoma), base: huellaBase } : null
      const fallo = pasar({ v: 1, activa: nueva, anteriores: [...fichero.anteriores, fichero.activa].slice(-MAX_ANTERIORES),
        historia: [...fichero.historia, { cuando, accion: 'activar' as const, motivo: porque, huella: nueva?.huella ?? huellaBase }].slice(-MAX_HISTORIA) })
      return fallo ? { ok: false, errores: [`No se pudo guardar el genoma: ${fallo}`] } : { ok: true, estado: estado() }
    },

    deshacer() {
      estado()
      if (!fichero.anteriores.length && !fichero.activa) return { ok: false, error: 'No hay nada que deshacer: ya trabaja la base.' }
      const anteriores = [...fichero.anteriores]
      const vuelve = anteriores.length ? anteriores.pop()! : null
      const fallo = pasar({ v: 1, activa: vuelve, anteriores,
        historia: [...fichero.historia, { cuando: ahora(), accion: 'deshacer' as const, motivo: vuelve ? `Vuelve a «${vuelve.motivo}».` : 'Vuelve a la base.', huella: vuelve?.huella ?? huellaBase }].slice(-MAX_HISTORIA) })
      return fallo ? { ok: false, error: `No se pudo guardar el genoma: ${fallo}` } : { ok: true, estado: estado() }
    },
  }
}
