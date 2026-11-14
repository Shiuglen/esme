// Un servidor falso de la Bot API de Telegram para las pruebas (node:http en el puerto 0): getMe, getUpdates con sondeo
// largo de verdad (espera a que haya algo o al plazo), sendMessage, editMessageText, answerCallbackQuery, getFile y la
// descarga del fichero. Apunta cada llamada para que la prueba mire qué se mandó y cuándo. Solo lo importan las pruebas.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export type Llamada = { metodo: string; cuerpo: Record<string, unknown>; t: number; url: string }
export type Fallo = { codigo: number; descripcion: string; retry_after?: number }
export type BotFalso = {
  base: string
  llamadas: Llamada[]
  /** Lo que el bot ha mandado o editado (sendMessage y editMessageText), en orden. */
  enviados(): Llamada[]
  /** Que llegue algo al bot (un mensaje, una nota de voz, un botón pulsado): se le pone su update_id. */
  empujar(u: Record<string, unknown>): number
  /** Las próximas `veces` llamadas a `metodo` fallan así (p. ej. un 429 con retry_after). */
  fallar(metodo: string, f: Fallo, veces?: number): void
  ficheros: Map<string, Uint8Array>
  /** Espera a que se cumpla algo (con plazo, para que una prueba rota no cuelgue). */
  hasta(cond: () => boolean, ms?: number): Promise<void>
  cerrar(): Promise<void>
}

export const BOT_FALSO = { id: 4242, is_bot: true, first_name: 'Esme de prueba', username: 'esme_prueba_bot' }

export async function botFalso(o: { token: string; esperaMax?: number }): Promise<BotFalso> {
  const llamadas: Llamada[] = []
  const pendientes: Record<string, unknown>[] = []
  const fallos = new Map<string, { f: Fallo; veces: number }>()
  const ficheros = new Map<string, Uint8Array>()
  const esperando = new Set<() => void>()
  let siguiente = 100, mensaje = 500
  const esperaMax = o.esperaMax ?? 300

  const json = (res: ServerResponse, codigo: number, cuerpo: unknown) => { res.writeHead(codigo, { 'content-type': 'application/json' }); res.end(JSON.stringify(cuerpo)) }
  const leer = (req: IncomingMessage) => new Promise<Record<string, unknown>>((ok) => {
    const trozos: Buffer[] = []
    req.on('data', (c: Buffer) => trozos.push(c))
    req.on('end', () => { try { ok(trozos.length ? JSON.parse(Buffer.concat(trozos).toString('utf8')) : {}) } catch { ok({}) } })
  })

  const servidor = createServer(async (req, res) => {
    const url = req.url ?? ''
    const fichero = url.match(/^\/file\/bot([^/]+)\/(.+)$/)
    if (fichero) {
      if (fichero[1] !== o.token) return json(res, 401, { ok: false, error_code: 401, description: 'Unauthorized' })
      const datos = ficheros.get(decodeURIComponent(fichero[2]))
      if (!datos) return json(res, 404, { ok: false, error_code: 404, description: 'Not Found' })
      res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.end(Buffer.from(datos)); return
    }
    const m = url.match(/^\/bot([^/]+)\/(\w+)$/)
    if (!m) return json(res, 404, { ok: false, error_code: 404, description: 'Not Found' })
    const cuerpo = await leer(req)
    llamadas.push({ metodo: m[2], cuerpo, t: Date.now(), url })
    if (m[1] !== o.token) return json(res, 401, { ok: false, error_code: 401, description: 'Unauthorized' })
    const f = fallos.get(m[2])
    if (f && f.veces > 0) {
      f.veces--
      return json(res, f.f.codigo, { ok: false, error_code: f.f.codigo, description: f.f.descripcion, ...(f.f.retry_after !== undefined ? { parameters: { retry_after: f.f.retry_after } } : {}) })
    }
    const ok = (result: unknown) => json(res, 200, { ok: true, result })
    switch (m[2]) {
      case 'getMe': return ok(BOT_FALSO)
      case 'getUpdates': {
        const offset = typeof cuerpo.offset === 'number' ? cuerpo.offset : 0
        // lo confirmado (update_id < offset) ya no vuelve, como en Telegram
        for (let i = pendientes.length - 1; i >= 0; i--) if ((pendientes[i].update_id as number) < offset) pendientes.splice(i, 1)
        if (!pendientes.length) {
          const plazo = Math.min(esperaMax, (typeof cuerpo.timeout === 'number' ? cuerpo.timeout : 0) * 1000)
          await new Promise<void>((listo) => {
            const t = setTimeout(() => { esperando.delete(fin); listo() }, plazo)
            const fin = () => { clearTimeout(t); esperando.delete(fin); listo() }
            esperando.add(fin)
          })
        }
        return ok(pendientes.filter((u) => (u.update_id as number) >= offset))
      }
      case 'sendMessage': return ok({ message_id: ++mensaje, chat: { id: cuerpo.chat_id }, text: cuerpo.text })
      case 'editMessageText': return ok(true)
      case 'answerCallbackQuery': return ok(true)
      case 'getFile': {
        const id = String(cuerpo.file_id)
        const ruta = `voice/${id}.oga`
        return ficheros.has(ruta) ? ok({ file_id: id, file_unique_id: id, file_size: ficheros.get(ruta)!.length, file_path: ruta }) : json(res, 400, { ok: false, error_code: 400, description: 'Bad Request: invalid file_id' })
      }
      default: return json(res, 404, { ok: false, error_code: 404, description: 'Not Found' })
    }
  })
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok))
  const { port } = servidor.address() as AddressInfo

  return {
    base: `http://127.0.0.1:${port}`,
    llamadas, ficheros,
    enviados: () => llamadas.filter((l) => l.metodo === 'sendMessage' || l.metodo === 'editMessageText'),
    empujar(u) {
      const id = siguiente++
      pendientes.push({ update_id: id, ...u })
      for (const f of [...esperando]) f()
      return id
    },
    fallar(metodo, f, veces = 1) { fallos.set(metodo, { f, veces }) },
    async hasta(cond, ms = 4000) {
      const fin = Date.now() + ms
      while (!cond()) {
        if (Date.now() > fin) throw new Error('el bot falso esperó de más')
        await new Promise((ok) => setTimeout(ok, 10))
      }
    },
    cerrar: () => new Promise<void>((ok) => { for (const f of [...esperando]) f(); servidor.closeAllConnections?.(); servidor.close(() => ok()) }),
  }
}

/** Mensajes de Telegram tal como llegan, para no repetirlos en cada prueba. */
export const deChat = (chat: number, texto: string, nombre = 'Ana') => ({ message: { message_id: 1, date: 0, chat: { id: chat, type: 'private', first_name: nombre }, from: { id: chat, is_bot: false, first_name: nombre }, text: texto } })
export const vozDeChat = (chat: number, fichero: string, segundos = 3) => ({ message: { message_id: 2, date: 0, chat: { id: chat, type: 'private', first_name: 'Ana' }, from: { id: chat, is_bot: false, first_name: 'Ana' }, voice: { file_id: fichero, file_unique_id: fichero, duration: segundos, mime_type: 'audio/ogg', file_size: 4 } } })
export const botonDeChat = (chat: number, dato: string, mensaje = 501) => ({ callback_query: { id: `cb${Math.random().toString(36).slice(2, 8)}`, from: { id: chat, is_bot: false, first_name: 'Ana' }, message: { message_id: mensaje, date: 0, chat: { id: chat, type: 'private', first_name: 'Ana' } }, data: dato } })
/** Un grupo: el chat es el grupo (número negativo) y quien escribe o pulsa es una persona de él. */
export const deGrupo = (grupo: number, persona: number, texto: string) => ({ message: { message_id: 3, date: 0, chat: { id: grupo, type: 'group', title: 'Equipo' }, from: { id: persona, is_bot: false, first_name: `P${persona}` }, text: texto } })
export const botonDeGrupo = (grupo: number, persona: number, dato: string, mensaje = 501) => ({ callback_query: { id: `cb${Math.random().toString(36).slice(2, 8)}`, from: { id: persona, is_bot: false, first_name: `P${persona}` }, message: { message_id: mensaje, date: 0, chat: { id: grupo, type: 'group', title: 'Equipo' } }, data: dato } })
