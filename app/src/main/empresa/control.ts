// El punto de control de la organización (spec 2026-11-13-empresa): lo que se pregunta antes de lanzar una tarea, antes
// de que un modelo reciba tu trabajo y antes de dar un permiso. Traduce lo que Esme sabe de cada sitio (el motor que
// va a lanzar, la conexión del enchufe, la clase de un permiso) a una petición de la política (politica.ts) y anota en
// el registro de auditoría lo que se bloquea. Sin política, sí a todo y nada que anotar.
import { FICHAS } from '../conexiones/fichas'
import { proveedorDe } from '../motores/proveedor-persona'
import { modeloDeId } from '../motor-propio/modelos'
import { huellaCarpeta, type HechoAuditoria } from './auditoria'
import type { Gasto } from './gasto'
import { debePreguntar, decidir, type Decision, type OpcionesRuta, type Politica, type ProveedorPedido } from './politica'

/** Lo que se va a lanzar, como lo sabe quien lo lanza. `modelo`: el de la configuración (para el motor propio,
 *  «proveedor/modelo»); sin él, el que el proveedor tenga por defecto. */
export type Lanzamiento = {
  motor: string; motorNombre?: string; modelo?: string | null; esfuerzo?: string | null; carpeta: string | null
  costeEstimado?: number | null; origen?: string; relevoDe?: string
}
/** Lo que necesita el control: la política en vigor, el gasto de la persona, cómo comparar rutas y dónde anotar. */
export type Contexto = {
  politica(): Politica | null
  /** La frase si la política guardada no cuadra: mientras, no se lanza nada (mejor parar que saltarse las reglas). */
  danada?(): string | null
  gasto(): Gasto
  rutas: OpcionesRuta
  auditar(h: HechoAuditoria): void
  /** ¿Esta conexión del enchufe está en este ordenador? (el motor propio con su modelo ya elegido). */
  local?(proveedor: string): boolean
}
export const SI: Decision = Object.freeze({ permitido: true, avisos: [] }) as Decision
const PROPIO = 'esme'

/** La familia de un proveedor según las fichas (conexiones/fichas.ts): «claude» es también «anthropic», «chatgpt»
 *  también «openai». Así una regla vale para la suscripción y para la clave del mismo proveedor. */
export function familia(id: string): string[] {
  const limpio = id.replace(/^(clave|agente|propia):/, '')
  const f = FICHAS.find((x) => x.id === limpio || x.puertas.some((p) => p.clave === limpio))
  return f ? [...new Set([f.id, ...f.puertas.flatMap((p) => (p.clave ? [p.clave] : []))])] : []
}

/** El proveedor que recibe el trabajo de un motor. Los programas oficiales hablan con su proveedor (nunca son
 *  locales); el motor propio, con el de su modelo, que puede no saberse aún: null (lo frena el enchufe al elegirlo). */
export function proveedorDeMotor(motor: string, modelo?: string | null, nombre?: string, local?: (id: string) => boolean): ProveedorPedido | null {
  if (motor === PROPIO) {
    if (!modelo || !modelo.includes('/')) return null
    const { proveedor } = modeloDeId(modelo)
    return { id: proveedor, alias: familia(proveedor), local: !!local?.(proveedor) }
  }
  const p = proveedorDe(motor, modelo, nombre)
  return { id: p.id, nombre: p.nombre, alias: [...familia(p.id), motor], local: false }
}

/** Antes de crear una tarea: si la política lo veta, no se lanza y se dice por qué (y queda en el registro).
 *  `silencio`: solo preguntar (para filtrar candidatos sin llenar el registro); `sinGasto`: sin mirar el gasto. */
export function comprobarAntesDeLanzar(ctx: Contexto, l: Lanzamiento, o: { silencio?: boolean; sinGasto?: boolean } = {}): Decision {
  const danada = ctx.danada?.()
  if (danada) return { permitido: false, regla: 'politica-danada', frase: danada }
  const pol = ctx.politica()
  if (!pol) return SI
  const proveedor = proveedorDeMotor(l.motor, l.modelo, l.motorNombre, ctx.local)
  const modelo = l.motor === PROPIO && l.modelo?.includes('/') ? modeloDeId(l.modelo).modelo : l.modelo ?? null
  const d = decidir(pol, { proveedor, modelo, esfuerzo: l.esfuerzo ?? null, carpeta: l.carpeta, costeEstimado: l.costeEstimado ?? null,
    gasto: o.sinGasto ? null : ctx.gasto() }, ctx.rutas)
  if (!d.permitido && !o.silencio) {
    ctx.auditar({ tipo: 'bloqueo', donde: 'tarea', regla: d.regla, ...(proveedor ? { proveedor: proveedor.id } : {}), ...(modelo ? { modelo } : {}),
      ...(l.esfuerzo ? { esfuerzo: l.esfuerzo } : {}), ...(l.carpeta ? { carpeta: huellaCarpeta(l.carpeta, pol.organizacion.id) } : {}),
      ...(typeof l.costeEstimado === 'number' ? { coste: l.costeEstimado } : {}), ...(l.origen ? { origen: l.origen } : {}), ...(l.relevoDe ? { de: l.relevoDe } : {}) })
  }
  return d
}

/** Antes de que un modelo reciba tu trabajo (el chat, investigar, medios, revisión, documentos, el motor propio…): la
 *  regla de proveedores, modelos y qué datos salen, y el gasto. Devuelve la frase si no se deja; null si sí. */
export function comprobarSalida(ctx: Contexto, s: { proveedor: string; nombre?: string; modelo?: string; local: boolean }, o: { silencio?: boolean } = {}): string | null {
  const danada = ctx.danada?.()
  if (danada) return danada
  const pol = ctx.politica()
  if (!pol) return null
  const proveedor: ProveedorPedido = { id: s.proveedor, ...(s.nombre ? { nombre: s.nombre } : {}), alias: familia(s.proveedor), local: s.local }
  const d = decidir(pol, { proveedor, modelo: s.modelo ?? null, gasto: ctx.gasto() }, ctx.rutas)
  if (d.permitido) return null
  if (!o.silencio) ctx.auditar({ tipo: 'bloqueo', donde: 'modelo', regla: d.regla, proveedor: s.proveedor, ...(s.modelo ? { modelo: s.modelo } : {}) })
  return d.frase
}

/** Antes de dar un permiso: 'negar' si la clase está vetada, 'preguntar' si la política quiere que se pregunte siempre
 *  (aunque el modo de la tarea la aprobara solo), null si decide lo de siempre. */
export function permisoDeHerramienta(ctx: Contexto, clase: string | undefined): 'negar' | 'preguntar' | null {
  if (ctx.danada?.()) return 'preguntar'
  const pol = ctx.politica()
  if (!pol || !clase) return null
  if (!decidir(pol, { herramienta: clase }).permitido) return 'negar'
  return debePreguntar(pol, clase) ? 'preguntar' : null
}
