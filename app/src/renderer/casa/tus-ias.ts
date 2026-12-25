// «Tus IAs» (visión «Esme entera», 13-nov): arriba y siempre a la vista, una por proveedor que tienes, con un anillo de lo
// que le queda de su ventana y lo que tiene entre manos. Es lo que hace visible la promesa: tu trabajo sigue aunque se
// acabe una, porque ves cuál está justa y cuál libre. Proveedores, nunca programas (main/motores/proveedor-persona.ts).
// Puro: las conexiones llegan del panel de conexiones (main/conexiones/componer.ts) y el anillo es el mismo que allí.
import type { Conexion, Tarjeta } from '../../main/conexiones/componer'
import { elegibles, etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'
import type { TareaTaller } from '../lib/bridge'
import { anilloDe } from '../paginas/conexiones-orden'
import type { Tono } from '../paginas/conexiones-texto'

export type Anillo = { queda: number | null; tono: Tono; dicho: string }
export type IA = { id: string; nombre: string; etiqueta: string; trabajando: number; teNecesita: number; anillo: Anillo | null }

/** La conexión que habla por su proveedor: la del plan (tiene ventana que se acaba) antes que una clave. */
const principal = (t: Tarjeta): Conexion | undefined => {
  const mias = t.conexiones.filter((c) => c.estado !== 'sin-conectar')
  return mias.find((c) => c.via === 'programa') ?? mias[0]
}

/** Tus IAs: con conexiones, cada proveedor conectado con su anillo; sin ellas (en el navegador), los proveedores que
 *  puedes elegir. Un proveedor con trabajo en marcha sale siempre, aunque no sea una conexión (un agente). */
export function tusIAs(tarjetas: readonly Tarjeta[], motores: readonly { id: string; nombre?: string; instalado: boolean }[], tareas: readonly TareaTaller[], ahora: number): IA[] {
  const manos = new Map<string, { nombre: string; trabajando: number; teNecesita: number }>()
  for (const t of tareas) {
    const trabaja = t.estado === 'trabajando' || t.estado === 'preparando', espera = t.estado === 'esperando'
    if (!trabaja && !espera) continue
    const p = proveedorDe(t.motor, t.modelo, t.motorNombre)
    const m = manos.get(p.id) ?? { nombre: p.nombre, trabajando: 0, teNecesita: 0 }
    manos.set(p.id, { ...m, trabajando: m.trabajando + (trabaja ? 1 : 0), teNecesita: m.teNecesita + (espera ? 1 : 0) })
  }
  const con = (id: string) => ({ trabajando: manos.get(id)?.trabajando ?? 0, teNecesita: manos.get(id)?.teNecesita ?? 0 })
  const conectadas = tarjetas.filter((t) => t.conectada)
  const ias: IA[] = conectadas.length
    ? conectadas.flatMap((t) => {
      const c = principal(t)
      return c ? [{ id: t.id, nombre: t.nombre, etiqueta: etiqueta({ id: t.id, nombre: t.nombre, forma: c.forma }), ...con(t.id), anillo: anilloDe(c, ahora) }] : []
    })
    : elegibles(motores).map((e) => ({ id: e.id, nombre: e.nombre, etiqueta: etiqueta(e), ...con(e.id), anillo: null }))
  const vistas = new Set(ias.map((x) => x.id))
  for (const [id, m] of manos) if (!vistas.has(id) && m.trabajando + m.teNecesita > 0) ias.push({ id, nombre: m.nombre, etiqueta: m.nombre, trabajando: m.trabajando, teNecesita: m.teNecesita, anillo: null })
  return ias
}
