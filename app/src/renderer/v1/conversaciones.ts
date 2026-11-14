// Esme abre conversando (P0-1, operador 9-nov; esquema https://example.invalid/doc). Lo que pides se
// contesta en la misma conversación, y el trabajo con archivos se lanza y se ve ahí. Una conversación es una tarea del
// Taller: sin carpeta no hay copia que hacer; con carpeta trabaja en una copia aislada que aplicas o deshaces. Cada
// mensaje siguiente sigue o corrige esa tarea, y por eso la memoria entra al empezar y lo aprendido sale al final, con
// el relevo si se acaba la cuota. Aquí, lo puro: qué es una conversación, el saludo y el proveedor que se elige junto
// a la caja (proveedores y suscripciones, nunca programas: main/motores/proveedor-persona.ts). Cómo se listan en el
// lateral, por lo que piden de ti: casa/barra.ts.
import type { TareaTaller } from '../lib/bridge'
import { elegibles, etiqueta, type Forma } from '../../main/motores/proveedor-persona'

/** Lo que empezaste tú. Las piezas internas de una arena, un parlamento o el consejo no son conversaciones. */
export const esConversacion = (t: Pick<TareaTaller, 'arena' | 'rol' | 'etiquetas'>): boolean =>
  !t.arena && !t.rol && !(t.etiquetas ?? []).includes('consejo')

/** «Buenos días» por la mañana, «Buenas tardes» después de comer y «Buenas noches» desde las nueve. */
export function saludo(d: Date): string {
  const h = d.getHours()
  if (h >= 6 && h < 14) return 'Buenos días'
  if (h >= 14 && h < 21) return 'Buenas tardes'
  return 'Buenas noches'
}

/** «Automático»: el Taller elige (tu suscripción primero; si se acaba la cuota, sigue otro proveedor con el relevo). */
export const AUTOMATICO = 'auto'
/** `proveedor` y `nombre`: de quién es, para su icono (casa/TusIAs.tsx); «Automático» no es de nadie. */
/** `forma`: cómo lo pagas, para decir con cuántas de tus tareas acierta (v1/aciertos-caja.ts). */
export type OpcionProveedor = { id: string; etiqueta: string; detalle?: string; proveedor?: string; nombre?: string; forma?: Forma }

/** Lo que se puede elegir junto a la caja: «Automático» y cada proveedor que tienes, con el motor que Esme lanza por él. */
export function opcionesProveedor(motores: readonly { id: string; nombre?: string; instalado: boolean }[]): OpcionProveedor[] {
  return [
    { id: AUTOMATICO, etiqueta: 'Automático', detalle: 'Tu suscripción primero; si se acaba, sigue otro proveedor sin perder el trabajo.' },
    ...elegibles(motores).map((e) => ({ id: e.motor, etiqueta: etiqueta(e), proveedor: e.id, nombre: e.nombre, forma: e.forma })),
  ]
}

/** El motor que se le pide al Taller: ninguno con «Automático», para que decida él. */
export const motorDeEleccion = (id: string): string | undefined => (id === AUTOMATICO ? undefined : id)

/** El proveedor recordado vale si sigue entre los que tienes; si no, «Automático». */
export const proveedorGuardado = (guardado: string | null, opciones: readonly OpcionProveedor[]): string =>
  guardado && opciones.some((o) => o.id === guardado) ? guardado : AUTOMATICO
