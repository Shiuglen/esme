// El orden del panel de conexiones: una fila por conexión (tu suscripción de Claude, tu clave de OpenRouter…), en el
// grupo que dice qué pasa con ella, y lo que falta por conectar repartido por cómo entra. Puro, para probarlo sin pantalla.
import type { Conexion, EstadoConexion, Tarjeta } from '../../main/conexiones/componer'
import { laQueAprieta } from '../../main/conexiones/ventanas'
import { aLaHora, enCuanto } from '../lib/plazo'
import { nombreVentana, ventanaDicha, type Tono } from './conexiones-texto'

export type Grupo = 'trabajan' | 'pausa' | 'falta'
export type Fila = {
  /** Estable entre lecturas: con él la fila se desliza a su grupo nuevo en vez de desaparecer y reaparecer. */
  id: string
  t: Tarjeta
  c: Conexion
  grupo: Grupo
  /** Cuántas conexiones más tiene conectadas su proveedor (tu suscripción y, además, tu clave). */
  hermanas: number
}

export const GRUPOS: readonly { id: Grupo; nombre: string }[] = [
  { id: 'trabajan', nombre: 'Pueden trabajar ahora' },
  { id: 'pausa', nombre: 'En pausa' },
  { id: 'falta', nombre: 'Les falta un paso' },
]

const GRUPO_DE: Readonly<Record<Exclude<EstadoConexion, 'sin-conectar'>, Grupo>> = { lista: 'trabajan', 'sin-cuota': 'pausa', entrar: 'falta', rechazada: 'falta', 'sin-comprobar': 'falta' }

/** Las filas del panel: cada conexión que tienes, en el orden de sus tarjetas. Lo que no está conectado no es una fila. */
export function filas(tarjetas: readonly Tarjeta[]): Fila[] {
  return tarjetas.flatMap((t) => {
    const mias = t.conexiones.filter((c): c is Conexion & { estado: Exclude<EstadoConexion, 'sin-conectar'> } => c.estado !== 'sin-conectar')
    return mias.map((c) => ({ id: `${t.id}:${c.via}`, t, c, grupo: GRUPO_DE[c.estado], hermanas: mias.length - 1 }))
  })
}

/** Los grupos que tienen algo, en su orden. */
export function enGrupos(fs: readonly Fila[]): { id: Grupo; nombre: string; filas: Fila[] }[] {
  return GRUPOS.map((g) => ({ ...g, filas: fs.filter((f) => f.grupo === g.id) })).filter((g) => g.filas.length > 0)
}

/** Lo que enseña el anillo de una fila: lo que queda de la ventana que aprieta. Sin lectura no hay número: no se inventa. */
export function anilloDe(c: Conexion): { queda: number | null; tono: Tono; dicho: string } {
  if (c.estado === 'sin-cuota') return { queda: 0, tono: 'peligro', dicho: 'agotada' }
  if (c.estado === 'rechazada') return { queda: null, tono: 'peligro', dicho: 'clave rechazada' }
  if (c.estado === 'entrar') return { queda: null, tono: 'atencion', dicho: 'pide entrar' }
  if (c.estado === 'sin-comprobar') return { queda: null, tono: 'normal', dicho: 'sin comprobar' }
  if (c.via === 'clave') return { queda: null, tono: 'normal', dicho: 'se paga por uso' }
  const aprieta = laQueAprieta(c.lectura)
  const d = aprieta ? ventanaDicha(aprieta) : null
  return d && d.queda !== null ? d : { queda: null, tono: 'normal', dicho: 'sin dato todavía' }
}

const cuando = (ts: number, ahora: number, zona?: string) => `${aLaHora(ts, ahora, zona)}, ${enCuanto(ts - ahora)}`

/** Lo que una fila dice de sí misma en una línea: cuándo se renueva, cuándo vuelve o qué paso le falta. */
export function fraseDe(c: Conexion, ahora: number, zona: string | undefined, sigue: string | null): string {
  if (c.estado === 'sin-cuota') {
    const vuelve = c.hasta && c.hasta > ahora ? `Vuelve ${cuando(c.hasta, ahora, zona)}.` : 'Se quedó sin cuota.'
    return `${vuelve} ${sigue ? `Mientras, tu trabajo sigue con ${sigue}.` : 'Conecta otro proveedor para que tu trabajo siga mientras.'}`
  }
  if (c.estado === 'entrar') return 'Tu sesión se cerró o caducó. Entra otra vez con tu cuenta; Esme no la ve ni la guarda.'
  if (c.estado === 'rechazada') return 'Su proveedor la rechazó o no se puede leer en este equipo.'
  if (c.estado === 'sin-comprobar') return c.via === 'clave' ? 'Guardada, sin comprobar todavía: lo sabrás en el primer uso.' : 'Su programa está en tu equipo, pero aún no lo he visto trabajar con tu sesión.'
  if (c.via === 'clave') return 'Su proveedor la aceptó. Se paga por uso y está guardada en el llavero de tu sistema.'
  const aprieta = laQueAprieta(c.lectura)
  if (aprieta?.renueva && aprieta.renueva > ahora) return `${nombreVentana(aprieta.clase)}: se renueva ${cuando(aprieta.renueva, ahora, zona)}.`
  return 'Puede trabajar. Lo que queda de tu plan lo sabré en tu próxima tarea: lo cuenta su propio programa.'
}

/** El paso que le falta a una conexión, dicho como el botón que lo da. null si no le falta ninguno. */
export function pasoDe(c: Conexion): string | null {
  if (c.estado === 'entrar') return 'Entrar'
  if (c.estado === 'rechazada') return 'Cambiar la clave'
  if (c.estado === 'sin-comprobar') return c.via === 'clave' ? 'Probar la clave' : 'Entrar con mi cuenta'
  return null
}

/** Lo que falta por conectar, por cómo entra: con lo que ya pagas (su programa oficial), solo con clave, o todavía no. */
export function porConectar(tarjetas: readonly Tarjeta[]): { conPlan: Tarjeta[]; conClave: Tarjeta[]; todaviaNo: Tarjeta[] } {
  const faltan = tarjetas.filter((t) => !t.conectada)
  const conPlan = faltan.filter((t) => t.conexiones.some((c) => c.via === 'programa'))
  const todaviaNo = faltan.filter((t) => t.conexiones.length === 0)
  return { conPlan, conClave: faltan.filter((t) => t.conexiones.length > 0 && !conPlan.includes(t)), todaviaNo }
}
