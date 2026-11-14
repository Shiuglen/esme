// El equipo de Esme (modo colaborador, fase C1): una mente compartida en un servidor, a la que se entra con una
// invitación ESMEQ- de un solo uso. La invitación lleva la dirección del equipo; al canjearla, el servidor da un token
// personal que se guarda cifrado en el llavero y no vuelve nunca a la ventana. Se habla con el equipo por la misma
// puerta que con la mente (`mente/cliente.ts`); el fetch y el llavero se pasan, para poder probarlo sin red.
import { ClienteCerebro, type Recuerdos } from '../mente/cliente'

export type Miembro = { id: string; nombre: string; papel: 'colaborador' | 'lector' | 'dueño' }
export type Conexion = { url: string; token: string; miembro: Miembro; equipo: string }
export type EstadoEquipo =
  | { conectado: false; motivo?: string }
  | { conectado: true; url: string; miembro: Miembro; equipo: string; recuerdos?: number; aviso?: string }
export type Guardado = { leer(): string | undefined; guardar(v: string): void; borrar(): void }

const PREFIJO = 'ESMEQ-'

/** ¿Es una dirección de tu máquina o de una red privada (10/8, 172.16/12, 192.168/16, 100.64/10 de Tailscale)? */
export function redPrivada(host: string): boolean {
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return true
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
}

/** Lo que lleva una invitación: la dirección del equipo. No comprueba nada más: eso lo hace el servidor. */
export function leerInvitacion(codigo: string): { ok: true; url: string } | { ok: false; motivo: string } {
  const c = String(codigo ?? '').replace(/\s+/g, '')
  if (!c.startsWith(PREFIJO)) return { ok: false, motivo: 'Eso no es una invitación de equipo: empieza por «ESMEQ-».' }
  try {
    const d = JSON.parse(Buffer.from(c.slice(PREFIJO.length), 'base64url').toString('utf8')) as { u?: unknown; i?: unknown; s?: unknown }
    const url = String(d.u ?? '')
    if (!/^https?:\/\//.test(url) || typeof d.i !== 'string' || typeof d.s !== 'string') throw new Error('incompleta')
    // El token viaja en cada petición: por internet, sólo HTTPS. Sin cifrar sólo dentro de tu máquina o de una red
    // privada (una VPN o una red como Tailscale ya cifran el camino).
    if (url.startsWith('http://') && !redPrivada(new URL(url).hostname)) {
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
    if (/no está disponible|no respondió/.test(m)) return { ...base, aviso: 'Ahora mismo no se llega al equipo. Lo tuyo sigue en tu memoria.' }
    return { ...base, aviso: `El equipo respondió con un error: ${m}` }
  }
}

export function salir(guardado: Guardado): EstadoEquipo {
  guardado.borrar()
  return { conectado: false }
}

// --- C2: la mente de equipo junto a la tuya -------------------------------------------------------------------------

/** La parte del presupuesto que va al equipo: lo tuyo manda, lo del equipo acompaña. */
export const PARTE_EQUIPO = 0.35
const PRESUPUESTO_POR_DEFECTO = 4000
/** Si el equipo no contesta, no se le vuelve a preguntar en un minuto: el chat no puede esperar a un servidor caído. */
export const PAUSA_SI_CAE_MS = 60_000
export const RELOJ_EQUIPO_MS = 2_500

/** Lo tuyo primero y lo del equipo después, cada parte dicha. Los ids del equipo llevan `equipo:` delante: el
 *  feedback de tu mente no puede tocar recuerdos que no son suyos. */
export function fusionar(tuyo: Recuerdos, delEquipo: Recuerdos | null, nombre: string): Recuerdos {
  if (!delEquipo || !delEquipo.context.trim()) return tuyo
  const cabecera = `De la memoria del equipo${nombre ? ` «${nombre}»` : ''} (lo compartieron tus compañeros):`
  const context = tuyo.context.trim() ? `${tuyo.context.trim()}\n\n${cabecera}\n${delEquipo.context.trim()}` : `${cabecera}\n${delEquipo.context.trim()}`
  return {
    context, tokens: tuyo.tokens + delEquipo.tokens,
    ids: [...tuyo.ids, ...delEquipo.ids.map((i) => `equipo:${i}`)],
    abstained: tuyo.abstained && delEquipo.abstained,
    ...(tuyo.nucleo ? { nucleo: tuyo.nucleo } : {}),
    ...(tuyo.parecidas ? { parecidas: tuyo.parecidas } : {}),
  }
}

export type Equipo = { cliente: ClienteCerebro; nombre: string }
let caidoHasta = 0

/** Pregunta a tu mente y, si estás en un equipo, también a la suya, sin que un equipo caído te haga esperar. */
export async function recordarConEquipo(tuya: ClienteCerebro, equipo: Equipo | null, query: string,
  o: { motor?: string; budget?: number; who?: string; carpeta?: string | null; tarea?: string } = {}, ahora = Date.now()): Promise<Recuerdos> {
  if (!equipo || ahora < caidoHasta) return tuya.recordar(query, o)
  const total = o.budget && o.budget > 0 ? o.budget : PRESUPUESTO_POR_DEFECTO
  const suyo = Math.max(200, Math.round(total * PARTE_EQUIPO))
  // la carpeta es de tu ordenador: al equipo no se le manda (ni le dice nada, ni tiene por qué saber dónde trabajas).
  // Tampoco qué tarea pregunta: cómo acabaron tus tareas es tuyo (daimon/episodios.py) y el equipo no las tiene.
  const { carpeta: _carpeta, tarea: _tarea, ...paraElEquipo } = o
  const [a, b] = await Promise.allSettled([
    tuya.recordar(query, { ...o, budget: total - suyo }),
    equipo.cliente.recordar(query, { ...paraElEquipo, budget: suyo }),
  ])
  if (b.status === 'rejected') caidoHasta = ahora + PAUSA_SI_CAE_MS
  if (a.status === 'rejected') {
    if (b.status === 'fulfilled') return fusionar({ context: '', tokens: 0, ids: [], abstained: true }, b.value, equipo.nombre)
    throw a.reason
  }
  return fusionar(a.value, b.status === 'fulfilled' ? b.value : null, equipo.nombre)
}
/** Sólo para las pruebas: olvidar que el equipo se cayó. */
export const _reiniciarPausa = () => { caidoHasta = 0 }

/** El equipo de esta app, si hay conexión guardada: el cliente con un reloj corto. */
export function equipoDe(guardado: Guardado, http: typeof fetch = fetch): Equipo | null {
  const c = conexion(guardado)
  if (!c) return null
  const conReloj: typeof fetch = (url, init) => http(url, { ...init, signal: AbortSignal.timeout(RELOJ_EQUIPO_MS) })
  return { cliente: new ClienteCerebro({ url: c.url, token: c.token }, conReloj), nombre: c.equipo }
}

// --- C3: el tablero del equipo ---------------------------------------------------------------------------------------

/** El origen de una tarea nacida de un encargo del equipo: así, al terminar, se sabe a quién contárselo. */
export const ORIGEN_EQUIPO = 'equipo:'
export const encargoDeOrigen = (origen?: string) => (origen?.startsWith(ORIGEN_EQUIPO) ? origen.slice(ORIGEN_EQUIPO.length) : null)

type TareaVista = { id: string; titulo: string; estado: string; origen?: string; motorNombre: string; cambios: { ficheros: number; mas: number; menos: number } | null }

/** La frase que el equipo lee cuando terminas su encargo: qué motor lo hizo y qué tocó. Sin inventar nada. */
export function resumenDe(t: TareaVista): string {
  const c = t.cambios
  const toco = c && c.ficheros ? `${c.ficheros} ${c.ficheros === 1 ? 'fichero' : 'ficheros'} (+${c.mas} −${c.menos})` : 'sin cambios en ficheros'
  return `Hecho con ${t.motorNombre}: ${toco}. La tarea fue «${t.titulo}».`
}

/** Mira cada cambio de tarea: la primera vez que una tarea del equipo queda lista, se lo cuenta al tablero. Una vez. */
export function vigiaTablero(equipo: () => Equipo | null) {
  const contadas = new Set<string>()
  return async (t: TareaVista) => {
    const id = encargoDeOrigen(t.origen)
    if (!id || t.estado !== 'lista' || contadas.has(t.id)) return
    contadas.add(t.id)
    const eq = equipo()
    if (!eq) return
    try { await eq.cliente.terminarEncargo(id, resumenDe(t)) } catch { contadas.delete(t.id) }   // si el equipo no está, se reintenta en el próximo cambio
  }
}

/** Las palabras del equipo cuando dice que no («ya está recogido por Beto»), no el error técnico de la puerta. */
export function motivoDe(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  const j = /respondió \d+: (\{.*\})/.exec(m)?.[1]
  if (j) { try { const x = JSON.parse(j) as { error?: string }; if (x.error) return x.error } catch { /* sigue */ } }
  if (/respondió 403/.test(m)) return 'Tu papel en el equipo no permite esto.'
  if (/respondió 401/.test(m)) return 'El equipo ya no te deja entrar.'
  return 'El equipo no respondió. Inténtalo en un momento.'
}
