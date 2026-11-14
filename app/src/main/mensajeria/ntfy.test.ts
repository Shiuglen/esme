import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { enviarNtfy, mensajeNtfy } from './ntfy'

const TEMA = 'esme-0123456789abcdef0123456789abcdef'
let srv: Server | null = null
afterEach(() => { srv?.close(); srv = null })
async function ntfyFalso(codigo = 200) {
  const llegadas: { url: string; cuerpo: string; cabeceras: Record<string, unknown> }[] = []
  srv = createServer((req, res) => {
    const t: Buffer[] = []
    req.on('data', (c: Buffer) => t.push(c))
    req.on('end', () => { llegadas.push({ url: req.url ?? '', cuerpo: Buffer.concat(t).toString('utf8'), cabeceras: req.headers }); res.writeHead(codigo); res.end('{}') })
  })
  await new Promise<void>((ok) => srv!.listen(0, '127.0.0.1', ok))
  return { servidor: `http://127.0.0.1:${(srv!.address() as AddressInfo).port}`, llegadas }
}
const AVISO = { titulo: 'Claude te necesita en «Arregla el login»', cuerpo: 'Pide permiso: Ejecutar: npm test', urgente: true }

describe('ntfy', () => {
  it('de serie sin detalles: solo «Esme te necesita», ni el título de la tarea ni el permiso', async () => {
    const n = await ntfyFalso()
    await enviarNtfy(fetch, { servidor: n.servidor, tema: TEMA }, mensajeNtfy(AVISO, false))
    expect(n.llegadas).toHaveLength(1)
    expect(n.llegadas[0]).toMatchObject({ url: `/${TEMA}`, cuerpo: 'Esme te necesita', cabeceras: { title: 'Esme', priority: 'high' } })
    expect(JSON.stringify(n.llegadas[0])).not.toContain('login')
    expect(JSON.stringify(n.llegadas[0])).not.toContain('npm')
  })
  it('con detalles, el título y la frase (en el cuerpo, en UTF-8)', async () => {
    const n = await ntfyFalso()
    await enviarNtfy(fetch, { servidor: n.servidor, tema: TEMA }, mensajeNtfy(AVISO, true))
    expect(n.llegadas[0].cuerpo).toBe(`${AVISO.titulo}\n${AVISO.cuerpo}`)
    expect(mensajeNtfy({ ...AVISO, urgente: false }, false)).toEqual({ cuerpo: 'Esme tiene novedades', prioridad: 'default' })
  })
  it('un error no dice el tema', async () => {
    const n = await ntfyFalso(403)
    const e = await enviarNtfy(fetch, { servidor: n.servidor, tema: TEMA }, mensajeNtfy(AVISO, false)).catch((x: Error) => x)
    expect(String(e)).toMatch(/HTTP 403/)
    const sinRed = await enviarNtfy((async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch, { servidor: 'https://ntfy.sh', tema: TEMA }, mensajeNtfy(AVISO, false)).catch((x: Error) => x)
    for (const x of [e, sinRed]) expect(String(x)).not.toContain(TEMA)
  })
})
