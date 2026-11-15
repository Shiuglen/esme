import { Tiktoken } from 'js-tiktoken/lite'
import o200k from 'js-tiktoken/ranks/o200k_base'

let codificador: Tiktoken | undefined

/**
 * Cuenta fichas con el vocabulario o200k_base (js-tiktoken, MIT).
 * Es un contador real, pero no es el de Claude: sirve como medida de orden de magnitud,
 * no como cifra exacta para ningún proveedor.
 */
export function contarFichas(texto: string): number {
  codificador ??= new Tiktoken(o200k)
  return codificador.encode(texto).length
}
