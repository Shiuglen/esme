// El equipo de Esme (modo colaborador, fase C1): una mente compartida en un servidor, a la que se entra con una
// invitación ESMEQ- de un solo uso. La invitación lleva la dirección del equipo; al canjearla, el servidor da un token
// personal que se guarda cifrado en el llavero y no vuelve nunca a la ventana. Se habla con el equipo por la misma
// puerta que con la mente (`mente/cliente.ts`); el fetch y el llavero se pasan, para poder probarlo sin red.
import { ClienteCerebro } from '../mente/cliente'

export type Miembro = { id: string; nombre: string; papel: 'colaborador' | 'lector' | 'dueño' }
export type Conexion = { url: string; token: string; miembro: Miembro; equipo: string }
export type EstadoEquipo =
  | { conectado: false; motivo?: string }
  | { conectado: true; url: string; miembro: Miembro; equipo: string; recuerdos?: number; aviso?: string }
export type Guardado = { leer(): string | undefined; guardar(v: string): void; borrar(): void }

const PREFIJO = 'ESMEQ-'

/** Lo que lleva una invitación: la dirección del equipo. No comprueba nada más: eso lo hace el servidor. */
export function leerInvitacion(codigo: string): { ok: true; url: string } | { ok: false; motivo: string } {
  const c = String(codigo ?? '').replace(/\s+/g, '')
  if (!c.startsWith(PREFIJO)) return { ok: false, motivo: 'Eso no es una invitación de equipo: empieza por «ESMEQ-».' }
  try {
    const d = JSON.parse(Buffer.from(c.slice(PREFIJO.length), 'base64url').toString('utf8')) as { u?: unknown; i?: unknown; s?: unknown }
    const url = String(d.u ?? '')
    if (!/^https?:\/\//.test(url) || typeof d.i !== 'string' || typeof d.s !== 'string') throw new Error('incompleta')
    // Fuera de tu equipo, sólo por HTTPS: el token viaja en cada petición.
    if (url.startsWith('http://') && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(url)) {
      return { ok: false, motivo: 'La dirección del equipo no es segura (http). Pide una invitación con https.' }
    }
    return { ok: true, url: url.replace(/\/+$/, '') }
  } catch {
    return { ok: false, motivo: 'La invitación está incompleta o dañada: cópiala entera.' }
  }
}

/** Canjea la invitación en el servidor del equipo y guarda la conexión. Devuelve el estado, nunca el token. */
export async function unirse(codigo: string, http: typeof fetch, guardado: Guardado): Promise<EstadoEquipo> {
  const inv = leerInvitacion(codigo)
  if (!inv.ok) return { conectado: false, motivo: inv.motivo }
  let x
  try {
    x = await ClienteCerebro.altaEquipo(inv.url, String(codigo).replace(/\s+/g, ''), http)
  } catch (e) {
    return { conectado: false, motivo: e instanceof Error ? e.message : String(e) }
  }
  if (!x?.token || !x.miembro) return { conectado: false, motivo: 'El equipo respondió algo que esta versión de Esme no entiende.' }
  const c: Conexion = { url: inv.url, token: x.token, miembro: x.miembro, equipo: x.equipo ?? '' }
  guardado.guardar(JSON.stringify(c))
  return { conectado: true, url: c.url, miembro: c.miembro, equipo: c.equipo }
}

export function conexion(guardado: Guardado): Conexion | null {
  try { const v = guardado.leer(); return v ? (JSON.parse(v) as Conexion) : null } catch { return null }
}

/** Cómo está la conexión ahora: pregunta al equipo quién eres. Si te quitaron la llave, lo dice. */
export async function estado(http: typeof fetch, guardado: Guardado): Promise<EstadoEquipo> {
  const c = conexion(guardado)
  if (!c) return { conectado: false }
  const base = { conectado: true as const, url: c.url, miembro: c.miembro, equipo: c.equipo }
  try {
    const y = await new ClienteCerebro({ url: c.url, token: c.token }, http).yoEnEquipo()
    return { ...base, equipo: y.equipo || c.equipo, recuerdos: y.memories }
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    if (/respondió 401/.test(m)) return { ...base, aviso: 'El equipo ya no te deja entrar: puede que te hayan quitado la llave.' }
    if (/no está disponible|no respondió/.test(m)) return { ...base, aviso: 'Ahora mismo no se llega al equipo. Lo tuyo sigue en tu mente.' }
    return { ...base, aviso: `El equipo respondió con un error: ${m}` }
  }
}

export function salir(guardado: Guardado): EstadoEquipo {
  guardado.borrar()
  return { conectado: false }
}
