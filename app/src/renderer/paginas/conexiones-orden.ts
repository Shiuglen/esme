// El orden del panel de conexiones: una fila por conexión (tu suscripción de Claude, tu clave de OpenRouter…), en el
// grupo que dice qué pasa con ella, y lo que falta por conectar repartido por cómo entra. Puro, para probarlo sin pantalla.
import type { Conexion, EstadoConexion, Tarjeta } from '../../main/conexiones/componer'
import { ritmoQueAprieta } from '../../main/conexiones/ritmo'
import { laQueAprieta } from '../../main/conexiones/ventanas'
import { aLaHora, enCuanto } from '../lib/plazo'
import { claveDicha, extraDicho, nombreVentana, ritmoDicho, ventanaDicha, type Tono } from './conexiones-texto'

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

/** Quién sigue si esta conexión se queda sin plan: otra que pueda trabajar ahora y sea de otro proveedor (nunca otra
 *  cuenta del mismo: su clave no releva a su suscripción). Con varias no se nombra una: el orden lo decide el historial
 *  de cada una (taller/eleccion.ts), y aquí no se inventa. null: nadie. */
export function sigueA(f: Fila, todas: readonly Fila[]): string | null {
  const otras = [...new Set(todas.filter((x) => x.grupo === 'trabajan' && x.t.id !== f.t.id).map((x) => x.t.nombre))]
  return otras.length === 0 ? null : otras.length === 1 ? otras[0] : 'otra de las tuyas'
}

/** Para la frase de arriba: la conexión que, a este ritmo, antes se queda sin plan, a qué hora y quién sigue entonces.
 *  Solo mira las que trabajan: de la que ya está en pausa se dice otra cosa. null: todas llegan a renovarse. */
export function avisoDeRitmo(todas: readonly Fila[], ahora: number, zona?: string): string | null {
  const primera = todas.filter((f) => f.grupo === 'trabajan')
    .flatMap((f) => { const r = ritmoQueAprieta(f.c.lectura, ahora); return r ? [{ f, r }] : [] })
    .sort((a, b) => a.r.tope - b.r.tope)[0]
  if (!primera) return null
  const sigue = sigueA(primera.f, todas)
  return `A este ritmo, ${primera.f.t.nombre} llega al tope ${aLaHora(primera.r.tope, ahora, zona)}${sigue ? `: entonces sigue ${sigue}.` : '. Conecta otra para que tu trabajo no pare.'}`
}

/** Para la frase de arriba: la conexión que está gastando uso extra, que se paga aparte. Va antes que el ritmo: el ritmo
 *  dice cuándo se acabaría el plan, y este ya se acabó y está costando dinero. null: ninguna. */
export function avisoDeExtra(todas: readonly Fila[]): string | null {
  const f = todas.find((x) => x.c.lectura?.extra === 'gastando')
  return f ? `${f.t.nombre} está gastando uso extra, que se paga aparte de tu plan.` : null
}

/** Lo que el detalle de una fila cuenta del uso extra: solo lo que su frase no haya dicho ya. */
export function extraDelDetalle(c: Conexion, frase: string): { texto: string; tono: Tono } | null {
  const d = extraDicho(c.lectura?.extra)
  return d && !frase.startsWith(d.texto) ? d : null
}

/** Lo que enseña el anillo de una fila: lo que queda de la ventana que aprieta. Sin lectura no hay número: no se inventa.
 *  Si a este ritmo no llega a renovarse, avisa con el tono aunque todavía quede; el porqué lo dice la frase de la fila. */
export function anilloDe(c: Conexion, ahora: number): { queda: number | null; tono: Tono; dicho: string } {
  if (c.estado === 'sin-cuota') return { queda: 0, tono: 'peligro', dicho: 'agotada' }
  if (c.estado === 'rechazada') return { queda: null, tono: 'peligro', dicho: 'clave rechazada' }
  if (c.estado === 'entrar') return { queda: null, tono: 'atencion', dicho: 'pide entrar' }
  if (c.estado === 'sin-comprobar') return { queda: null, tono: 'normal', dicho: 'sin comprobar' }
  // una clave se paga por uso: sin tope ni peticiones gratis, no hay nada que se acabe
  if (c.via === 'clave' && !c.lectura?.ventanas.length) return { queda: null, tono: 'normal', dicho: 'se paga por uso' }
  const aprieta = laQueAprieta(c.lectura)
  const d = aprieta ? ventanaDicha(aprieta) : null
  if (!d || d.queda === null) return { queda: null, tono: 'normal', dicho: 'sin dato todavía' }
  return d.tono === 'normal' && ritmoQueAprieta(c.lectura, ahora) ? { ...d, tono: 'atencion' } : d
}

const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const cuando = (ts: number, ahora: number, zona?: string) => `${aLaHora(ts, ahora, zona)}, ${enCuanto(ts - ahora)}`

/** Lo que una fila dice de sí misma en una línea: cuándo se renueva, cuándo vuelve o qué paso le falta. */
export function fraseDe(c: Conexion, ahora: number, zona: string | undefined, sigue: string | null): string {
  if (c.estado === 'sin-cuota') {
    const vuelve = c.hasta && c.hasta > ahora ? `Vuelve ${cuando(c.hasta, ahora, zona)}.` : 'Se quedó sin cuota.'
    return `${vuelve} ${sigue ? `Mientras, tu trabajo sigue con ${sigue}.` : 'Conecta otro proveedor para que tu trabajo siga mientras.'}`
  }
  if (c.estado === 'entrar') return 'Tu sesión se cerró o caducó. Entra otra vez con tu cuenta; Esme no la ve ni la guarda.'
  if (c.estado === 'rechazada') return 'Su proveedor la rechazó o no se puede leer en este equipo.'
  if (c.estado === 'sin-comprobar') return c.via === 'clave' ? 'Guardada, sin comprobar todavía: lo sabrás en el primer uso.' : 'Su programa está en tu ordenador, pero aún no lo he visto trabajar con tu sesión.'
  if (c.via === 'clave') return claveDicha(c.lectura) ?? 'Su proveedor la aceptó. Se paga por uso y está guardada en el llavero de tu sistema.'
  if (c.lectura?.extra === 'gastando') {
    const acabada = c.lectura.ventanas.filter((v) => (v.agotada || (v.usado ?? 0) >= 100) && v.renueva && v.renueva > ahora).sort((a, b) => b.renueva! - a.renueva!)[0]
    return `${extraDicho('gastando')!.texto}${acabada ? ` Tu plan vuelve ${cuando(acabada.renueva!, ahora, zona)}.` : ''}`
  }
  const corta = ritmoQueAprieta(c.lectura, ahora)
  if (corta) return `${nombreVentana(corta.clase)}: ${minuscula(ritmoDicho(corta, ahora, zona).texto)} ${sigue ? `Entonces sigue ${sigue}.` : 'Conecta otra para que tu trabajo no pare.'}`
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
