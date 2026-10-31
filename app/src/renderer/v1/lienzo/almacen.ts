// Dónde vive el lienzo de cada oficio: en local, como texto JSON Canvas (el mismo que se exporta a un `.canvas`), y al
// lado, las sugerencias que dijiste que no (son tuyas, no del lienzo: no viajan en el fichero). Leer nunca rompe: algo que
// no se entiende se cambia por un lienzo en blanco.
import { aCanvas, leerCanvas } from './json-canvas'
import { LIENZO_VACIO, type Lienzo } from './modelo'

export const claveDe = (plantilla: string) => `esme:lienzo:${plantilla}`
export const claveRechazadas = (plantilla: string) => `${claveDe(plantilla)}:rechazadas`
export const textoDeLienzo = (l: Lienzo) => JSON.stringify(aCanvas(l))
export const textoDeRechazadas = (l: Lienzo) => JSON.stringify(l.rechazadas)
export function lienzoGuardado(texto: string | null, rechazadas: string | null = null): Lienzo {
  let l = LIENZO_VACIO
  if (texto) try { l = leerCanvas(JSON.parse(texto)).lienzo } catch { /* roto: en blanco */ }
  let r: unknown = null
  if (rechazadas) try { r = JSON.parse(rechazadas) } catch { /* rotas: ninguna */ }
  const propias = Array.isArray(r) ? r.filter((x): x is string => typeof x === 'string') : []
  return propias.length ? { ...l, rechazadas: [...new Set([...l.rechazadas, ...propias])] } : l
}

/** Abrir lo que había: el lienzo y si estaba roto (había algo y no se entiende). Roto no rompe: se abre en blanco. */
export function abrirLienzo(canvas: string | null, rechazadas: string | null): { lienzo: Lienzo; roto: boolean } {
  let roto = false
  if (canvas) try { const x = JSON.parse(canvas); roto = typeof x !== 'object' || x === null || Array.isArray(x) } catch { roto = true }
  return { lienzo: lienzoGuardado(roto ? null : canvas, rechazadas), roto }
}
