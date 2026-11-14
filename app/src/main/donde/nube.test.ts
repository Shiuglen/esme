import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { daytona, lugarNube, validarUrl } from './nube'

const CLAVE = 'clave-falsa-de-prueba'

/** Un Daytona falso en el puerto 0: la misma forma de su API, y las órdenes corren aquí con `sh -c` en un TMPDIR propio. */
async function daytonaFalso(o: { arranque?: string[] } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'esme-daytona-'))
  const hechos: { metodo: string; ruta: string; cuerpo?: unknown; auth?: string }[] = []
  const vivos = new Set<string>()
  const estados = [...(o.arranque ?? ['starting', 'started'])]
  let n = 0
  const leer = (req: IncomingMessage) => new Promise<Buffer>((ok) => { const t: Buffer[] = []; req.on('data', (b: Buffer) => t.push(b)); req.on('end', () => ok(Buffer.concat(t))) })
  const servidor: Server = createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    const cuerpo = await leer(req)
    const json = (codigo: number, d: unknown) => { res.writeHead(codigo, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)) }
    hechos.push({ metodo: req.method ?? '', ruta: u.pathname, auth: req.headers.authorization, ...(req.headers['content-type']?.includes('json') ? { cuerpo: JSON.parse(cuerpo.toString() || 'null') } : {}) })
    if (req.headers.authorization !== `Bearer ${CLAVE}`) return json(401, { message: 'Unauthorized' })
    let m: RegExpMatchArray | null
    if (req.method === 'POST' && u.pathname === '/api/sandbox') { const id = `sb-${++n}`; vivos.add(id); return json(200, { id, state: 'creating' }) }
    if (req.method === 'GET' && (m = u.pathname.match(/^\/api\/sandbox\/([^/]+)\/toolbox-proxy-url$/))) return json(200, { url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/toolbox/` })
    if (req.method === 'GET' && (m = u.pathname.match(/^\/api\/sandbox\/([^/]+)$/))) return json(200, { id: m[1], state: estados.shift() ?? 'started' })
    if (req.method === 'DELETE' && (m = u.pathname.match(/^\/api\/sandbox\/([^/]+)$/))) { vivos.delete(m[1]); return json(200, {}) }
    if (req.method === 'POST' && (m = u.pathname.match(/^\/toolbox\/([^/]+)\/process\/execute$/))) {
      const { command, timeout } = JSON.parse(cuerpo.toString()) as { command: string; timeout: number }
      try {
        const salida = execFileSync('sh', ['-c', command], { env: { PATH: process.env.PATH, TMPDIR: tmp }, timeout: timeout * 1000, stdio: ['ignore', 'pipe', 'pipe'] })
        return json(200, { exitCode: 0, result: salida.toString() })
      } catch (e) {
        const x = e as { status?: number; stdout?: Buffer; stderr?: Buffer }
        return json(200, { exitCode: x.status ?? -1, result: `${x.stdout?.toString() ?? ''}${x.stderr?.toString() ?? ''}` })
      }
    }
    if (req.method === 'POST' && u.pathname.match(/^\/toolbox\/[^/]+\/files\/bulk-upload$/)) {
      const form = await new Response(new Uint8Array(cuerpo), { headers: { 'content-type': req.headers['content-type'] ?? '' } }).formData()
      const ruta = String(form.get('files[0].path'))
      writeFileSync(ruta, Buffer.from(await (form.get('files[0].file') as Blob).arrayBuffer()))
      return json(200, {})
    }
    if (req.method === 'GET' && u.pathname.match(/^\/toolbox\/[^/]+\/files\/download$/)) { res.writeHead(200); return res.end(readFileSync(u.searchParams.get('path')!)) }
    json(404, { message: 'no' })
  })
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok))
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`
  return { url, hechos, vivos, tmp, cerrar: () => { servidor.close(); rmSync(tmp, { recursive: true, force: true }) } }
}

const dirs: string[] = []
const cierres: (() => void)[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); for (const c of cierres.splice(0)) c() })
function repo(): string {
  const d = mkdtempSync(join(tmpdir(), 'esme-nube-copia-'))
  dirs.push(d)
  const g = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d })
  g('init', '-q'); writeFileSync(join(d, 'a.txt'), 'uno\n'); g('add', '-A'); g('commit', '-q', '-m', 'base')
  return d
}
const sinEsperar = () => Promise.resolve()

describe('la dirección del servicio', () => {
  it('https, o tu propio ordenador', () => {
    expect(validarUrl('https://app.daytona.io/api')).toBeNull()
    expect(validarUrl('http://127.0.0.1:3000/api')).toBeNull()
    expect(validarUrl('http://daytona.ejemplo.test/api')).toMatch(/https/)
    expect(validarUrl('https://ana:secreto@x.test')).not.toBeNull()
    expect(validarUrl('no es url')).not.toBeNull()
  })
})

describe('Daytona, contra un servidor falso', () => {
  it('crea sin red, espera a que arranque, trabaja con la copia en espejo y destruye al cerrar', async () => {
    const s = await daytonaFalso()
    cierres.push(s.cerrar)
    const copia = repo()
    const sesion = await lugarNube({ clase: 'nube', id: 'nube-1', nombre: 'Mi nube', servicio: 'daytona', url: s.url }, { clave: () => CLAVE, esperar: sinEsperar })
      .preparar({ ruta: copia, entorno: { API_DE_PRUEBA_TOKEN: 'falso-456' } })
    const crear = s.hechos.find((h) => h.metodo === 'POST' && h.ruta === '/api/sandbox')!
    expect(crear.cuerpo).toMatchObject({ networkBlockAll: true, labels: { esme: 'nube-1' }, autoStopInterval: 30, autoDeleteInterval: 0 })
    expect(s.hechos.every((h) => h.auth === `Bearer ${CLAVE}`)).toBe(true)

    const r = await sesion.ejecutar('cat a.txt && echo nuevo > b.txt && printf %s "$API_DE_PRUEBA_TOKEN" && echo error >&2')
    expect(r.codigo).toBe(0)
    expect(r.salida).toContain('uno')
    expect(r.salida).toContain('falso-456')
    expect(r.salida).toContain('error')   // lo de la orden sí se ve entero
    expect(readFileSync(join(copia, 'b.txt'), 'utf8')).toBe('nuevo\n')
    // la credencial declarada viajó en un fichero subido, no en la orden
    expect(s.hechos.filter((h) => h.ruta.endsWith('/process/execute')).map((h) => JSON.stringify(h.cuerpo)).join('')).not.toContain('falso-456')

    writeFileSync(join(copia, 'a.txt'), 'cambiado aquí\n')
    expect((await sesion.ejecutar('cat a.txt; exit 4')).codigo).toBe(4)
    expect((await sesion.ejecutar('cat a.txt')).salida).toContain('cambiado aquí')
    // sin red: la nota dice por qué y dónde se enciende
    expect((await sesion.ejecutar('echo "getaddrinfo ENOTFOUND registry.npmjs.org"; exit 1')).salida).toContain('no tiene red')

    await sesion.escribir('desde/la nube.txt', 'hola\n')
    expect(await sesion.traerCambios()).toContain('la nube.txt')
    expect(readFileSync(join(copia, 'desde', 'la nube.txt'), 'utf8')).toBe('hola\n')

    await sesion.cerrar()
    expect(s.vivos.size).toBe(0)
    expect(readdirSync(s.tmp).filter((f) => f.startsWith('esme-'))).toEqual([])
  }, 30_000)

  it('una clave mala se dice sin repetir la clave', async () => {
    const s = await daytonaFalso()
    cierres.push(s.cerrar)
    const n = daytona({ clave: 'otra-clave-mala', url: s.url, esperar: sinEsperar })
    const e = await n.crear({ red: false, etiquetas: {} }).catch((x: Error) => x)
    expect(e).toBeInstanceOf(Error)
    expect((e as Error).message).toMatch(/no aceptó tu clave/)
    expect((e as Error).message).not.toContain('otra-clave-mala')
  })

  it('un servidor que repite tu clave en su error no la saca al mensaje', async () => {
    const eco: typeof fetch = async (_u, init) => new Response(`fallo con ${(init?.headers as Record<string, string>).Authorization}`, { status: 500 })
    const e = await daytona({ clave: CLAVE, fetch: eco }).crear({ red: false, etiquetas: {} }).catch((x: Error) => x)
    expect((e as Error).message).toMatch(/respondió 500/)
    expect((e as Error).message).not.toContain(CLAVE)
  })

  it('si no arranca, lo destruye', async () => {
    const s = await daytonaFalso({ arranque: ['starting', 'error'] })
    cierres.push(s.cerrar)
    await expect(daytona({ clave: CLAVE, url: s.url, esperar: sinEsperar }).crear({ red: true, etiquetas: {} })).rejects.toThrow(/no arrancó/)
    expect(s.vivos.size).toBe(0)
    expect(s.hechos.some((h) => h.metodo === 'DELETE')).toBe(true)
  })

  it('sin clave no se prepara nada', async () => {
    await expect(lugarNube({ clase: 'nube', id: 'n', nombre: 'N', servicio: 'daytona' }, { clave: () => undefined }).preparar({ ruta: '/tmp', entorno: {} }))
      .rejects.toThrow(/Falta tu clave/)
  })

  it('una dirección sin https no recibe la clave', () => {
    expect(() => daytona({ clave: CLAVE, url: 'http://daytona.ejemplo.test/api' })).toThrow(/https/)
  })
})
