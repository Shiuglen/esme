// Los botones de permiso que salen por un chat: «Permitir una vez» y «No» con el texto real de lo que pide la tarea.
//
// Cada botón lleva un identificador de un solo uso ligado a ESE permiso (su tarea y la huella de lo que pide). Deja de
// valer en cuanto se pulsa, y caduca si la tarea ya siguió o si se contestó en la ventana: un botón viejo nunca contesta
// un permiso nuevo, aunque se parezca. Puro: el azar se inyecta y el servicio pasa los cambios de cada tarea.
import { createHash, randomBytes } from 'node:crypto'
import type { Permiso } from '../taller/taller'

export type Enviado = { chat: string; mensaje: string }
export type PermisoAbierto = { token: string; tarea: string; titulo: string; firma: string; clase?: string; creado: number; enviados: Enviado[] }
export type Respuesta = 'si' | 'no'
type TareaConPermiso = { id: string; estado: string; permiso: Permiso | null }
const MAX_CERRADOS = 500
const TOKEN = /^[A-Za-z0-9_-]{12}$/

/** La huella de lo que pide un permiso: su texto, su clase y sus opciones. */
export const firmaPermiso = (p: Permiso): string =>
  createHash('sha256').update(JSON.stringify([p.titulo, p.clase ?? '', p.opciones.map((o) => [o.id, o.tipo])]), 'utf8').digest('hex').slice(0, 16)

/** La opción que toca: «una vez» antes que «siempre» (desde fuera nunca se da un permiso para siempre). */
export function opcionDe(p: Permiso, r: Respuesta): string | null {
  const tipos = r === 'si' ? ['allow_once'] : ['reject_once', 'reject_always']
  for (const t of tipos) { const o = p.opciones.find((x) => x.tipo === t); if (o) return o.id }
  if (r === 'no') return p.opciones.find((x) => x.tipo.startsWith('reject'))?.id ?? null
  return p.opciones.find((x) => x.tipo.startsWith('allow') && !x.tipo.includes('always'))?.id ?? null
}

/** Lo que va en el botón (64 bytes como mucho): p:<token>:s o p:<token>:n. */
export const datoBoton = (token: string, r: Respuesta) => `p:${token}:${r === 'si' ? 's' : 'n'}`
export function leerDato(dato: string): { token: string; respuesta: Respuesta } | null {
  const m = /^p:([A-Za-z0-9_-]+):([sn])$/.exec(dato)
  return m && TOKEN.test(m[1]) ? { token: m[1], respuesta: m[2] === 's' ? 'si' : 'no' } : null
}

export class Permisos {
  private abiertos = new Map<string, PermisoAbierto>()
  private cerrados = new Map<string, 'usado' | 'caducado'>()

  constructor(private readonly azar: () => string = () => randomBytes(9).toString('base64url')) {}

  /** Abre (o reutiliza, si ya está abierto el mismo) el botón de un permiso que espera. */
  abrir(tarea: string, p: Permiso, ahora: number): PermisoAbierto {
    const firma = firmaPermiso(p)
    for (const a of this.abiertos.values()) if (a.tarea === tarea && a.firma === firma) return a
    let token = this.azar()
    while (this.abiertos.has(token) || this.cerrados.has(token)) token = this.azar()
    const a: PermisoAbierto = { token, tarea, titulo: p.titulo, firma, ...(p.clase ? { clase: p.clase } : {}), creado: ahora, enviados: [] }
    this.abiertos.set(token, a)
    return a
  }

  enviado(token: string, e: Enviado): void { this.abiertos.get(token)?.enviados.push(e) }

  /** Un cambio de una tarea: lo abierto para un permiso que ya no espera (se contestó en la ventana, se paró, siguió)
   *  caduca. Devuelve lo caducado, para dejarlo dicho en sus mensajes. */
  alCambiar(t: TareaConPermiso): PermisoAbierto[] {
    const sigue = t.estado === 'esperando' && t.permiso ? firmaPermiso(t.permiso) : null
    const caducados: PermisoAbierto[] = []
    for (const a of [...this.abiertos.values()]) {
      if (a.tarea !== t.id || a.firma === sigue) continue
      this.cerrar(a.token, 'caducado')
      caducados.push(a)
    }
    return caducados
  }

  /** Una tarea que ya no existe: todo lo suyo caduca. */
  quitar(tarea: string): PermisoAbierto[] {
    const fuera = [...this.abiertos.values()].filter((a) => a.tarea === tarea)
    for (const a of fuera) this.cerrar(a.token, 'caducado')
    return fuera
  }

  /** Pulsar el botón: vale una sola vez y solo si la tarea sigue esperando ESE permiso (lo mira otra vez, por si un cambio
   *  no llegó). Lo que no vale dice por qué: ya se usó, caducó, o no se conoce. */
  usar(token: string, actual: TareaConPermiso | undefined): { ok: true; abierto: PermisoAbierto; permiso: Permiso } | { ok: false; motivo: 'usado' | 'caducado' | 'desconocido'; abierto?: PermisoAbierto } {
    const a = this.abiertos.get(token)
    if (!a) return { ok: false, motivo: this.cerrados.get(token) ?? 'desconocido' }
    if (!actual || actual.id !== a.tarea || actual.estado !== 'esperando' || !actual.permiso || firmaPermiso(actual.permiso) !== a.firma) {
      this.cerrar(token, 'caducado')
      return { ok: false, motivo: 'caducado', abierto: a }
    }
    this.cerrar(token, 'usado')
    return { ok: true, abierto: a, permiso: actual.permiso }
  }

  vivos(): PermisoAbierto[] { return [...this.abiertos.values()] }

  private cerrar(token: string, motivo: 'usado' | 'caducado') {
    this.abiertos.delete(token)
    this.cerrados.set(token, motivo)
    if (this.cerrados.size > MAX_CERRADOS) this.cerrados.delete(this.cerrados.keys().next().value as string)
  }
}
