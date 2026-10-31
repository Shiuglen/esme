// Dónde vive el lienzo de cada oficio: en local, como texto JSON Canvas (el mismo que se exporta a un `.canvas`).
// Leer nunca rompe: algo que no se entiende se cambia por un lienzo en blanco.
import { aCanvas, leerCanvas } from './json-canvas'
import { LIENZO_VACIO, type Lienzo } from './modelo'

export const claveDe = (plantilla: string) => `esme:lienzo:${plantilla}`
export const textoDeLienzo = (l: Lienzo) => JSON.stringify(aCanvas(l))
export function lienzoGuardado(texto: string | null): Lienzo {
  if (!texto) return LIENZO_VACIO
  try { return leerCanvas(JSON.parse(texto)).lienzo } catch { return LIENZO_VACIO }
}
