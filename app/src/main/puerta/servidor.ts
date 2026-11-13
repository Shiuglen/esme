// El servidor de la puerta: node:http en 127.0.0.1, nada más. Lo que escucha en red es lo que más cuidado pide:
// - solo en 127.0.0.1 (otra máquina no llega), y `Host` y `Origin` tienen que ser los de aquí: una web con un DNS que
//   apunta a 127.0.0.1 (DNS rebinding) no pasa;
// - cada programa con su token (`Authorization: Bearer`), que se compara por su huella (politica.ts);
// - cuerpos de 256 KB como mucho, JSON y nada de otras rutas.
// La salud y la tarjeta A2A no llevan token: no dicen nada de la persona ni de sus tareas.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { clienteDe, type ClientePuerta, type PoliticaPuerta } from './politica'
import type { Nucleo } from './nucleo'
import { manejarMcp } from './mcp'
import { manejarA2a, tarjeta } from './a2a'

export const MAX_CUERPO = 256 * 1024
export type DepsServidor = {
  nucleo: Nucleo
  politica(): PoliticaPuerta
  version: string
  /** Que se apunte cuándo usó su llave cada programa (el servicio lo guarda sin prisa). */
  alUsar?(c: ClientePuerta): void
  esperaA2aMs?: number
}
export type ServidorPuerta = { puerto: number; url: string; cerrar(): Promise<void> }

const HOSTS = ['127.0.0.1', 'localhost', '[::1]']
/** ¿Viene de aquí? `Host` tiene que ser este ordenador y este puerto; `Origin`, si viene, lo mismo. */
export function hostValido(host: string | undefined, puerto: number): boolean {
  return !!host && HOSTS.some((h) => host.toLowerCase() === `${h}:${puerto}`)
}
export function origenValido(origen: string | undefined, puerto: number): boolean {
  if (origen === undefined) return true
  return HOSTS.some((h) => origen.toLowerCase() === `http://${h}:${puerto}`)
}

function enviar(res: ServerResponse, estado: number, cuerpo?: unknown, cabeceras: Record<string, string> = {}) {
  const texto = cuerpo === undefined ? '' : JSON.stringify(cuerpo)
  res.writeHead(estado, { ...(cuerpo === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cabeceras })
  res.end(texto)
}
const sinId = (code: number, message: string) => ({ jsonrpc: '2.0', id: null, error: { code, message } })

function leerCuerpo(req: IncomingMessage): Promise<{ ok: true; valor: unknown } | { ok: false; estado: number; mensaje: string }> {
  return new Promise((listo) => {
    const declarado = Number(req.headers['content-length'] ?? 0)
    if (declarado > MAX_CUERPO) { req.resume(); listo({ ok: false, estado: 413, mensaje: 'Cuerpo demasiado grande.' }); return }
    const trozos: Buffer[] = []
    let total = 0, cortado = false
    req.on('data', (t: Buffer) => {
      if (cortado) return
      total += t.length
      if (total > MAX_CUERPO) { cortado = true; listo({ ok: false, estado: 413, mensaje: 'Cuerpo demasiado grande.' }); req.resume(); return }
      trozos.push(t)
    })
    req.on('end', () => {
      if (cortado) return
      try { listo({ ok: true, valor: JSON.parse(Buffer.concat(trozos).toString('utf8')) }) } catch { listo({ ok: false, estado: 400, mensaje: 'JSON no válido.' }) }
    })
    req.on('error', () => { if (!cortado) { cortado = true; listo({ ok: false, estado: 400, mensaje: 'La petición se cortó.' }) } })
  })
}

export function arrancarServidor(d: DepsServidor, puertoPedido: number): Promise<ServidorPuerta> {
  let puerto = puertoPedido
  const servidor: Server = createServer((req, res) => { void atender(req, res).catch((e) => { console.error('[puerta]', e); if (!res.headersSent) enviar(res, 500, sinId(-32603, 'Internal error')) }) })
  servidor.requestTimeout = 15 * 60_000   // una espera larga (hasta 10 min) cabe
  servidor.headersTimeout = 30_000

  async function atender(req: IncomingMessage, res: ServerResponse) {
    if (!hostValido(req.headers.host, puerto)) return enviar(res, 403, sinId(-32000, 'Host no permitido.'))
    if (!origenValido(req.headers.origin, puerto)) return enviar(res, 403, sinId(-32000, 'Origin no permitido.'))
    const ruta = new URL(req.url ?? '/', `http://127.0.0.1:${puerto}`)
    const base = `http://127.0.0.1:${puerto}`
    if (ruta.pathname === '/salud') return req.method === 'GET' ? enviar(res, 200, { ok: true, nombre: 'Esme', version: d.version }) : enviar(res, 405, undefined, { Allow: 'GET' })
    if (ruta.pathname === '/.well-known/agent-card.json') {
      if (req.method !== 'GET') return enviar(res, 405, undefined, { Allow: 'GET' })
      return enviar(res, 200, tarjeta(base, d.version), { 'Cache-Control': 'max-age=300' })
    }
    if (ruta.pathname !== '/mcp' && ruta.pathname !== '/a2a') return enviar(res, 404, { error: 'No existe.' })
    // MCP 2026-07-28: GET y DELETE (el canal aparte y el fin de sesión de antes) ya no existen
    if (req.method !== 'POST') return enviar(res, 405, undefined, { Allow: 'POST' })
    const pol = d.politica()
    const auth = req.headers.authorization
    const token = typeof auth === 'string' && /^Bearer\s+/i.test(auth) ? auth.replace(/^Bearer\s+/i, '').trim() : undefined
    const cliente = pol.encendida ? clienteDe(pol, token) : null
    if (!cliente) return enviar(res, 401, sinId(-32001, pol.encendida ? 'Falta un token válido (Authorization: Bearer …). Se crea en Esme.' : 'La puerta de Esme está apagada.'), { 'WWW-Authenticate': 'Bearer realm="esme"' })
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return enviar(res, 415, sinId(-32600, 'Content-Type tiene que ser application/json.'))
    const cuerpo = await leerCuerpo(req)
    if (!cuerpo.ok) return enviar(res, cuerpo.estado, sinId(cuerpo.estado === 400 ? -32700 : -32600, cuerpo.mensaje))
    d.alUsar?.(cliente)
    const quien = { id: cliente.id, nombre: cliente.nombre }
    if (ruta.pathname === '/mcp') {
      const r = await manejarMcp({ cuerpo: cuerpo.valor, cabeceras: req.headers, quien, nucleo: d.nucleo, version: d.version })
      return enviar(res, r.estado, r.cuerpo)
    }
    const versionA2a = (req.headers['a2a-version'] as string | undefined) ?? ruta.searchParams.get('A2A-Version') ?? undefined
    return enviar(res, 200, await manejarA2a({ cuerpo: cuerpo.valor, version: versionA2a, quien, nucleo: d.nucleo, ...(d.esperaA2aMs !== undefined ? { esperaMs: d.esperaA2aMs } : {}) }))
  }

  return new Promise((listo, falla) => {
    servidor.once('error', falla)
    servidor.listen(puertoPedido, '127.0.0.1', () => {
      servidor.off('error', falla)
      puerto = (servidor.address() as AddressInfo).port
      listo({ puerto, url: `http://127.0.0.1:${puerto}`,
        cerrar: () => new Promise<void>((ok) => { servidor.closeAllConnections?.(); servidor.close(() => ok()) }) })
    })
  })
}
