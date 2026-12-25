// Qué probar esta noche: una vecina del padre, con UN gen movido un paso.
//
// Sin IA y sin gastar nada: se toma la configuración del padre, se mueve un número dentro de sus límites (el genoma dice
// cuáles) y se comprueba que no se haya probado ya. Un cambio cada vez, para saber a qué se debe lo que salga. Proponer
// con una IA que lea dónde falla Esme (el texto de su oficio) llegará después; esto ya basta para que el taller ande.
//
// Los genes de la noche son los que mueven algo con una IA gratis en el motor propio (genoma.ts → propio): la escalera,
// la mochila y el relevo son de otras IAs o de turnos largos, y moverlos aquí sería medir ruido.
import { aplicarVariante, cambiosDe, fraseDeVariante, genDe, leerRuta, type Cambios, type Genoma } from '../genoma/genoma'
import { huella } from '../genoma/huella'
import { contiene, muestra } from './archivo'
import type { Propuesta } from './noche'

export const GENES_DE_NOCHE: readonly string[] = ['propio.lineas', 'propio.salida', 'propio.coincidencias', 'propio.pasos', 'propio.avisoPasos']
/** Los pasos que se dan desde el valor del padre: a la mitad, dos tercios, cuatro quintos… y sus contrarios. */
export const PASOS: readonly number[] = [0.5, 0.67, 0.8, 1.25, 1.5, 2]

/** Redondea a algo que una persona diría: dos cifras en los enteros grandes (1.600 y no 1.608), dos decimales en lo demás. */
function redondo(x: number, entero: boolean): number {
  if (!entero) return Math.round(x * 100) / 100
  if (Math.abs(x) < 100) return Math.round(x)
  const escala = 10 ** (Math.floor(Math.log10(Math.abs(x))) - 1)
  return Math.round(x / escala) * escala
}

/** El valor vecino de un gen numérico: el del padre por el paso, redondeado y dentro de sus límites. null si no es un
 *  gen numérico o si no se mueve (ya estaba en el límite). */
export function vecino(ruta: string, valor: unknown, paso: number): number | null {
  const gen = genDe(ruta)
  if (!gen || (gen.tipo !== 'numero' && gen.tipo !== 'entero') || typeof valor !== 'number') return null
  const v = Math.min(gen.max, Math.max(gen.min, redondo(valor * paso, gen.tipo === 'entero')))
  return v === valor ? null : v
}

/** Una vecina del padre que aún no se haya probado, elegida a suertes; null si ya se probaron todas. `antes` son cambios
 *  que ya ganaron con otra configuración de serie (una versión anterior de Esme): se prueban lo primero, que lo que
 *  sirvió entonces es lo que más promete ahora. `vetados` son los cambios que la persona deshizo: nada que los lleve dentro. */
export function proponerVecina(o: {
  base: Genoma
  padre: { cambios: Cambios }
  archivo: readonly { huella: string }[]
  azar: () => number
  genes?: readonly string[]
  antes?: readonly Cambios[]
  vetados?: readonly Cambios[]
}): Propuesta | null {
  const probadas = new Set(o.archivo.map((v) => v.huella))
  const hacer = (cambios: Cambios): Propuesta | null => {
    const { genoma, errores } = aplicarVariante(o.base, cambios)
    if (errores.length) return null
    const h = huella(genoma)
    if (probadas.has(h)) return null
    // lo que de verdad cambia frente a la base (un gen devuelto a su valor de serie deja de ser un cambio)
    const efectivos = cambiosDe(o.base, genoma)
    if (o.vetados?.some((r) => contiene(efectivos, r))) return null
    return { cambios: efectivos, huella: h, frase: fraseDeVariante(o.base, genoma).replace(/\.$/, '') }
  }
  for (const c of o.antes ?? []) { const p = hacer(c); if (p) return p }
  // del padre vale lo que este genoma entiende: un gen que ya no existe o un valor fuera de sus límites no se hereda
  const delPadre = aplicarVariante(o.base, o.padre.cambios).genoma
  const heredado = cambiosDe(o.base, delPadre)
  const candidatas = (o.genes ?? GENES_DE_NOCHE).flatMap((ruta) => PASOS.flatMap((paso) => {
    const v = vecino(ruta, leerRuta(delPadre, ruta), paso)
    return v === null ? [] : [{ ...heredado, [ruta]: v }]
  }))
  for (const c of muestra(candidatas, candidatas.length, o.azar)) { const p = hacer(c); if (p) return p }
  return null
}
