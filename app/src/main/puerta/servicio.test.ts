import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crearPuerta, type Puerta } from './servicio'
import { tallerFalso } from './taller-falso'

let dir = ''
let puertas: Puerta[] = []
afterEach(async () => { await Promise.all(puertas.map((p) => p.cerrar())); puertas = []; if (dir) rmSync(dir, { recursive: true, force: true }); dir = '' })
function montar(guardado?: unknown) {
  dir = mkdtempSync(join(tmpdir(), 'puerta-servicio-'))
  const fichero = join(dir, 'puerta.json')
  if (guardado) writeFileSync(fichero, JSON.stringify(guardado))
  const cambios: unknown[] = []
  const p = crearPuerta({ fichero, puertoDeSerie: 0, version: '1.2.3', taller: tallerFalso(), home: join(dir, 'casa'), plataforma: 'linux', alCambiar: (e) => cambios.push(e) })
  puertas.push(p)
  return { p, fichero, cambios }
}

describe('la puerta con su estado', () => {
  it('de serie está apagada y no escucha', async () => {
    const { p } = montar()
    await p.iniciar()
    expect(p.estado()).toMatchObject({ encendida: false, escuchando: false, url: null, aplicar: 'nunca', clientes: [] })
  })

  it('encenderla abre el servidor, apagarla lo cierra; y se recuerda', async () => {
    const { p, fichero } = montar()
    // el puerto 0 solo llega desde lo guardado (pruebas): validarCambio no lo deja
    expect(await p.ajustar({ puerto: 0 })).toMatchObject({ ok: false })
    const r = await p.ajustar({ encendida: true })
    expect(r.ok && r.estado).toMatchObject({ encendida: true, escuchando: true, url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/) })
    const url = p.estado().url!
    expect((await fetch(`${url}/salud`)).status).toBe(200)
    expect(JSON.parse(readFileSync(fichero, 'utf8')).encendida).toBe(true)
    await p.ajustar({ encendida: false })
    expect(p.estado()).toMatchObject({ escuchando: false, url: null })
    await expect(fetch(`${url}/salud`)).rejects.toThrow()
  })

  it('el token sale una vez y no queda en ningún fichero; quitarlo lo invalida', async () => {
    const { p, fichero } = montar({ encendida: true, puerto: 0 })
    await p.iniciar()
    const r = p.nuevoCliente('Claude Code')
    if (!r.ok) throw new Error(r.error)
    expect(readFileSync(fichero, 'utf8')).not.toContain(r.token)
    expect(JSON.stringify(p.estado())).not.toContain(r.token)
    expect(JSON.stringify(p.estado())).not.toContain('hash')
    const pedir = () => fetch(`${p.estado().url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' })
    expect((await pedir()).status).toBe(200)
    expect(p.estado().clientes[0].usado).toBeTypeOf('number')
    expect(p.quitarCliente(r.cliente.id)).toEqual({ ok: true })
    expect((await pedir()).status).toBe(401)
  })

  it('conectar escribe la configuración del programa con una llave nueva, y reconectar retira la vieja', async () => {
    const { p } = montar({ encendida: true, puerto: 0 })
    await p.iniciar()
    const a = p.conectar('claude-code')
    if (!a.ok) throw new Error(a.error)
    const conf = JSON.parse(readFileSync(a.fichero, 'utf8'))
    const token1 = conf.mcpServers['esme-puerta'].headers.Authorization.replace('Bearer ', '')
    expect(conf.mcpServers['esme-puerta'].url).toBe(`${p.estado().url}/mcp`)
    const b = p.conectar('claude-code')
    if (!b.ok) throw new Error(b.error)
    expect(p.clientes().filter((c) => c.nombre === 'Claude Code')).toHaveLength(1)
    const token2 = JSON.parse(readFileSync(b.fichero, 'utf8')).mcpServers['esme-puerta'].headers.Authorization.replace('Bearer ', '')
    const ping = (t: string) => fetch(`${p.estado().url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' })
    expect((await ping(token1)).status).toBe(401)
    expect((await ping(token2)).status).toBe(200)
    expect(p.conectar('a2a').ok).toBe(false)
    expect(p.instrucciones('codex')).toMatchObject({ ok: true, instrucciones: { contenido: expect.stringContaining('<TU_TOKEN>') } })
    expect(p.instrucciones('nada').ok).toBe(false)
  })

  it('un puerto ocupado lo dice, sin romperse', async () => {
    const otra = montar({ encendida: true, puerto: 0 })
    await otra.p.iniciar()
    const ocupado = Number(new URL(otra.p.estado().url!).port)
    const segundoDir = mkdtempSync(join(tmpdir(), 'puerta-2-'))
    const p = crearPuerta({ fichero: join(segundoDir, 'p.json'), puertoDeSerie: ocupado, version: '1', taller: tallerFalso(), home: segundoDir })
    puertas.push(p)
    await p.ajustar({ encendida: true })
    expect(p.estado()).toMatchObject({ escuchando: false, error: expect.stringContaining(String(ocupado)) })
    rmSync(segundoDir, { recursive: true, force: true })
  })
})
