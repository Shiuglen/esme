// Un cliente mínimo de la Bot API de Telegram, con `fetch` inyectado y sin paquetes: getMe, getUpdates en sondeo largo,
// sendMessage (con botones), editMessageText, answerCallbackQuery, getFile y la descarga del fichero.
//
// Por qué así:
// - **Sondeo, no webhook:** Esme pregunta a Telegram; no abre ningún puerto ni necesita un servidor con IP pública.
// - **Una cola por chat** que respeta el ritmo de Telegram (un mensaje por segundo en cada chat) y, si aun así contesta
//   429, espera lo que dice `retry_after` y lo vuelve a intentar.
// - **El token no sale nunca:** va en la URL (así lo pide Telegram), y cada error que sale de aquí pasa por `tapar` antes
//   de llegar a un registro, a la ventana o a una prueba.
import type { Boton, Canal, Entrante } from './tipos'

export type Fetch = typeof fetch
export const BASE_TELEGRAM = 'https://api.telegram.org'
/** Lo que Telegram deja esperar en un sondeo largo. 50 s: menos que los 60 s en que muchos proxies cortan. */
export const ESPERA_SONDEO = 50
export const INTERVALO_CHAT = 1000
export const MAX_REINTENTOS = 3
export const MAX_TEXTO = 4096
const PLAZO_LLAMADA = 20_000
/** La forma de un token de bot: «<id del bot>:<secreto>». Solo para no mandar basura a Telegram. */
export const FORMA_TOKEN = /^\d{3,15}:[A-Za-z0-9_-]{20,80}$/
const TOKEN_EN_TEXTO = /(?<!\d)\d{3,15}:[A-Za-z0-9_-]{20,80}/g

/** Quita el token de un texto (y cualquier cosa con su forma): lo que sale de aquí nunca lo lleva. */
export const tapar = (texto: string, token?: string): string =>
  (token ? texto.split(token).join('«token»') : texto).replace(TOKEN_EN_TEXTO, '«token»')

/** Un fallo de Telegram con lo que hace falta para decidir: su código y, si es un 429, cuántos segundos esperar. */
export class ErrorTelegram extends Error {
  constructor(mensaje: string, readonly codigo: number | null, readonly reintentarEn: number | null = null) { super(mensaje); this.name = 'ErrorTelegram' }
}

export type UsuarioTg = { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }
export type ChatTg = { id: number; type: string; title?: string; first_name?: string; last_name?: string; username?: string }
export type MensajeTg = { message_id: number; chat: ChatTg; from?: UsuarioTg; text?: string; voice?: { file_id: string; duration: number; file_size?: number }; audio?: { file_id: string; duration: number; file_size?: number } }
export type UpdateTg = { update_id: number; message?: MensajeTg; callback_query?: { id: string; from: UsuarioTg; message?: MensajeTg; data?: string } }

const teclado = (botones?: Boton[][]) => botones?.length ? { reply_markup: { inline_keyboard: botones.map((fila) => fila.map((b) => ({ text: b.texto, callback_data: b.dato }))) } } : {}
const recortar = (s: string) => (s.length <= MAX_TEXTO ? s : `${s.slice(0, MAX_TEXTO - 1)}…`)

export type OpcionesTelegram = {
  token: string
  fetch?: Fetch
  base?: string
  ahora?: () => number
  esperar?: (ms: number, signal?: AbortSignal) => Promise<void>
  /** Entre dos mensajes al mismo chat (1 s; las pruebas lo acortan). */
  intervaloMs?: number
  maxReintentos?: number
}

const esperarDeVerdad = (ms: number, signal?: AbortSignal) => new Promise<void>((ok) => {
  if (signal?.aborted) return ok()
  const t = setTimeout(() => { signal?.removeEventListener('abort', fin); ok() }, ms)
  const fin = () => { clearTimeout(t); ok() }
  signal?.addEventListener('abort', fin, { once: true })
})

export function crearTelegram(o: OpcionesTelegram) {
  const f = o.fetch ?? fetch
  const base = (o.base ?? BASE_TELEGRAM).replace(/\/+$/, '')
  const ahora = o.ahora ?? Date.now
  const esperar = o.esperar ?? esperarDeVerdad
  const intervalo = o.intervaloMs ?? INTERVALO_CHAT
  const maxReintentos = o.maxReintentos ?? MAX_REINTENTOS
  const colas = new Map<string, { cola: Promise<unknown>; ultimo: number }>()

  async function llamar<T>(metodo: string, params: Record<string, unknown>, o2: { signal?: AbortSignal; plazoMs?: number } = {}): Promise<T> {
    const plazo = AbortSignal.timeout(o2.plazoMs ?? PLAZO_LLAMADA)
    const signal = o2.signal ? AbortSignal.any([o2.signal, plazo]) : plazo
    let r: Response
    try {
      r = await f(`${base}/bot${o.token}/${metodo}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), signal })
    } catch (e) {
      const causa = (e as { cause?: { code?: string } })?.cause?.code
      throw new ErrorTelegram(tapar(`No llego a Telegram (${metodo}): ${causa ?? (e instanceof Error ? e.message : String(e))}`, o.token), null)
    }
    let cuerpo: { ok?: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } }
    try { cuerpo = await r.json() } catch { throw new ErrorTelegram(`Telegram contestó algo que no entiendo (${metodo}, HTTP ${r.status}).`, r.status) }
    if (!cuerpo.ok) {
      const espera = cuerpo.parameters?.retry_after
      throw new ErrorTelegram(tapar(`Telegram dijo que no (${metodo}): ${cuerpo.description ?? `HTTP ${r.status}`}`, o.token), cuerpo.error_code ?? r.status,
        typeof espera === 'number' && espera >= 0 ? espera : null)
    }
    return cuerpo.result as T
  }

  /** Reintenta solo lo que Telegram pide reintentar (un 429 con su espera); el resto sube tal cual. */
  async function conReintentos<T>(hacer: () => Promise<T>): Promise<T> {
    for (let i = 0; ; i++) {
      try { return await hacer() } catch (e) {
        if (!(e instanceof ErrorTelegram) || e.reintentarEn === null || i >= maxReintentos) throw e
        await esperar(Math.min(e.reintentarEn, 300) * 1000)
      }
    }
  }

  /** Lo que va a un chat sale en fila y con su ritmo: un mensaje por `intervalo` como mucho. */
  function enCola<T>(chat: string, hacer: () => Promise<T>): Promise<T> {
    let c = colas.get(chat)
    if (!c) { c = { cola: Promise.resolve(), ultimo: -Infinity }; colas.set(chat, c) }
    const fila = c
    const r = fila.cola.then(async () => {
      const espera = fila.ultimo + intervalo - ahora()
      if (espera > 0) await esperar(espera)
      try { return await conReintentos(hacer) } finally { fila.ultimo = ahora() }
    })
    fila.cola = r.catch(() => undefined)
    return r
  }

  return {
    async getMe(): Promise<{ id: number; usuario: string; nombre: string }> {
      const u = await llamar<UsuarioTg>('getMe', {})
      return { id: u.id, usuario: u.username ?? '', nombre: u.first_name ?? u.username ?? 'Bot' }
    },
    /** Sondeo largo: Telegram contesta en cuanto llega algo o a los `timeout` segundos. `offset`: lo de antes ya se vio. */
    getUpdates(p: { offset?: number; timeout?: number; signal?: AbortSignal }): Promise<UpdateTg[]> {
      const timeout = p.timeout ?? ESPERA_SONDEO
      return llamar<UpdateTg[]>('getUpdates', { ...(p.offset ? { offset: p.offset } : {}), timeout, allowed_updates: ['message', 'callback_query'] },
        { ...(p.signal ? { signal: p.signal } : {}), plazoMs: timeout * 1000 + 15_000 })
    },
    sendMessage(chat: string, texto: string, botones?: Boton[][]): Promise<{ message_id: number }> {
      return enCola(chat, () => llamar<{ message_id: number }>('sendMessage', { chat_id: chat, text: recortar(texto), disable_web_page_preview: true, ...teclado(botones) }))
    },
    editMessageText(chat: string, mensaje: string, texto: string, botones?: Boton[][]): Promise<void> {
      return enCola(chat, () => llamar<unknown>('editMessageText', { chat_id: chat, message_id: Number(mensaje), text: recortar(texto), disable_web_page_preview: true, ...teclado(botones) })).then(() => undefined)
    },
    /** Quita el «cargando» del botón (y enseña un texto corto si lo hay). No va por la cola: Telegram lo quiere ya. */
    answerCallbackQuery(id: string, texto?: string): Promise<void> {
      return conReintentos(() => llamar<unknown>('answerCallbackQuery', { callback_query_id: id, ...(texto ? { text: texto.slice(0, 200) } : {}) })).then(() => undefined)
    },
    getFile(id: string): Promise<{ file_path?: string; file_size?: number }> {
      return llamar('getFile', { file_id: id })
    },
    /** Baja un fichero de Telegram (una nota de voz) sin pasar de `maxBytes`. */
    async descargar(ruta: string, maxBytes: number): Promise<Uint8Array> {
      let r: Response
      try { r = await f(`${base}/file/bot${o.token}/${ruta.split('/').map(encodeURIComponent).join('/')}`, { signal: AbortSignal.timeout(60_000) }) } catch (e) {
        throw new ErrorTelegram(tapar(`No pude bajar el fichero: ${e instanceof Error ? e.message : String(e)}`, o.token), null)
      }
      if (!r.ok) throw new ErrorTelegram(`No pude bajar el fichero (HTTP ${r.status}).`, r.status)
      const datos = new Uint8Array(await r.arrayBuffer())
      if (datos.length > maxBytes) throw new ErrorTelegram(`El fichero es demasiado grande (${Math.round(datos.length / 1024)} KB).`, null)
      return datos
    },
  }
}
export type Telegram = ReturnType<typeof crearTelegram>

export type Sondeo = { espera?: number; esperar?: (ms: number, signal?: AbortSignal) => Promise<void>; offset?: { leer(): number; guardar(n: number): void } }

/** El canal de Telegram con la forma común (tipos.ts → Canal): hablar, y escuchar en sondeo largo sin abrir ningún puerto.
 *  `offset`: dónde se quedó (lo guarda quien llama, para no repetir nada al volver). */
export function canalTelegram(tg: Telegram, o: Sondeo = {}): Canal {
  const esperar = o.esperar ?? esperarDeVerdad
  return {
    id: 'telegram',
    async escuchar({ manejar, signal, alFallar, alVolver }) {
      let fallos = 0
      while (!signal.aborted) {
        try {
          const offset = o.offset?.leer() ?? 0
          const ups = await tg.getUpdates({ ...(offset ? { offset } : {}), timeout: o.espera ?? ESPERA_SONDEO, signal })
          fallos = 0
          alVolver?.()
          for (const u of ups) {
            if (signal.aborted) break
            o.offset?.guardar(u.update_id + 1)
            const e = entranteDe(u)
            if (e) await manejar(e)
          }
        } catch (e) {
          if (signal.aborted || alFallar(e) === 'parar') break
          fallos++
          // lo que diga Telegram (retry_after) o, si no dice nada, cada vez más despacio: hasta un minuto
          await esperar(e instanceof ErrorTelegram && e.reintentarEn !== null ? e.reintentarEn * 1000 : Math.min(60_000, 1000 * 2 ** Math.min(fallos, 6)), signal)
        }
      }
    },
    enviar: async (chat, texto, botones) => ({ mensaje: String((await tg.sendMessage(chat, texto, botones)).message_id) }),
    editar: (chat, mensaje, texto, botones) => tg.editMessageText(chat, mensaje, texto, botones),
    contestarBoton: (id, texto) => tg.answerCallbackQuery(id, texto),
    async descargar(fichero, maxBytes) {
      const info = await tg.getFile(fichero)
      if (!info.file_path) throw new ErrorTelegram('Telegram no dio el fichero.', null)
      if (typeof info.file_size === 'number' && info.file_size > maxBytes) throw new ErrorTelegram('El fichero es demasiado grande.', null)
      return tg.descargar(info.file_path, maxBytes)
    },
  }
}

const nombreDe = (c: ChatTg): string => (c.title ?? [c.first_name, c.last_name].filter(Boolean).join(' ') ?? '') || (c.username ? `@${c.username}` : 'Telegram')

/** Lo que llega de Telegram, traducido a la forma común. null: algo que no es para Esme (un canal, un bot, nada). */
export function entranteDe(u: UpdateTg): Entrante | null {
  const q = u.callback_query
  if (q) {
    if (!q.message?.chat || typeof q.data !== 'string' || q.from?.is_bot) return null
    return { tipo: 'boton', chat: String(q.message.chat.id), nombre: nombreDe(q.message.chat), autor: String(q.from.id), id: q.id, dato: q.data, mensaje: String(q.message.message_id) }
  }
  const m = u.message
  if (!m?.chat || m.from?.is_bot) return null
  const base = { chat: String(m.chat.id), nombre: nombreDe(m.chat), autor: String(m.from?.id ?? m.chat.id) }
  if (typeof m.text === 'string') return { tipo: 'texto', ...base, texto: m.text }
  const voz = m.voice ?? m.audio
  if (voz?.file_id) return { tipo: 'voz', ...base, fichero: voz.file_id, segundos: voz.duration ?? 0, bytes: voz.file_size ?? null }
  return { tipo: 'otro', ...base }
}
