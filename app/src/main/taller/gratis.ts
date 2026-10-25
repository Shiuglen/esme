// Cuando un modelo gratis llega a su límite, el Taller no se rinde: pasa a otro gratis del mismo motor que aún no haya
// probado en esa tarea. Nunca a uno de pago sin que lo elijas tú.
import type { OpcionConfig } from '../motores/sesion-acp'

export const GRATIS = /(^|[-:_/])free($|[-:_/])|gratis/i
/** Cuando lo que se agotó es la cuenta de un proveedor (no el ritmo de un modelo), otro gratis del mismo proveedor
 *  no sirve: es la misma cuenta. Se busca un gratis de OTRO proveedor del mismo motor (OpenCode: de su cuenta Zen a tus
 *  modelos de OpenRouter). Nunca uno de pago. */
export function gratisDeOtroProveedor(opciones: OpcionConfig[] | undefined, probados: Set<string>): string | null {
  const m = opciones?.find((o) => o.id === 'model')
  if (!m) return null
  const proveedor = (id: string) => id.split('/')[0]
  return m.valores.find((v) => GRATIS.test(v.id) && proveedor(v.id) !== proveedor(m.actual) && v.id !== m.actual && !probados.has(v.id))?.id ?? null
}

export function otroModeloGratis(opciones: OpcionConfig[] | undefined, probados: Set<string>): string | null {
  const m = opciones?.find((o) => o.id === 'model')
  if (!m) return null
  return m.valores.find((v) => GRATIS.test(v.id) && v.id !== m.actual && !probados.has(v.id))?.id ?? null
}
