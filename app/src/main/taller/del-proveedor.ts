// Lo de un proveedor, para decirlo donde se elige (la caja, el plan). Aparte de por-proveedor.ts porque la caja lo usa en
// la ventana y aquel lee el libro de resultados (con el disco): esto solo hace cuentas.
import type { Forma } from '../motores/proveedor-persona'
import type { DeUnProveedor } from './por-proveedor'

const TUS_CLAVES = 'claves'
/** Lo de un proveedor con una forma de pago, para decirlo donde se elige (la caja, el plan). Con «tus claves» (el motor
 *  propio sin modelo dicho), todas tus claves juntas: no se sabe a cuál irá. null si nada suyo se ha juzgado. */
export function delProveedor(todos: readonly DeUnProveedor[], proveedor: string, forma: Forma): DeUnProveedor | null {
  if (proveedor !== TUS_CLAVES) return todos.find((a) => a.proveedor === proveedor && a.forma === forma) ?? null
  // lo del motor propio con modelo dicho va a su proveedor («clave:openrouter»); sin él, a «tus claves» sin más
  const cs = todos.filter((a) => a.proveedor === TUS_CLAVES || a.proveedor.startsWith('clave:'))
  if (!cs.length) return null
  const suma = (f: (a: DeUnProveedor) => number) => cs.reduce((s, a) => s + f(a), 0)
  const tareas = suma((a) => a.tareas), bien = suma((a) => a.bien), peso = suma((a) => a.peso)
  const coste = cs.every((a) => a.coste !== null) ? suma((a) => a.coste ?? 0) : null
  return {
    proveedor: TUS_CLAVES, forma: 'clave', tareas, bien, corregidas: suma((a) => a.corregidas),
    coste, porBien: coste !== null && bien ? coste / bien : null, peso, pesoPorBien: bien ? peso / bien : null,
    ultima: Math.max(...cs.map((a) => a.ultima)),
  }
}
