// La recogida con un Electron de mentira: que el volcador nativo nunca suba nada, que las caídas lleguen al almacén y
// que la carpeta se pida al escribir (Esme Dev la cambia después de cargar el módulo).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const h = vi.hoisted(() => ({ datos: '', volcados: '', empaquetada: true, nombre: 'Esme', puestas: [] as [string, string][], crash: [] as unknown[] }))
const app = Object.assign(new EventEmitter(), {
  getPath: (n: string) => (n === 'userData' ? h.datos : n === 'crashDumps' ? h.volcados : n === 'appData' ? join(h.datos, '..') : h.datos),
  setPath: (n: string, v: string) => { h.puestas.push([n, v]); if (n === 'userData') h.datos = v },
  getAppPath: () => '/opt/Esme/resources/app.asar', getVersion: () => '0.2.0', getName: () => h.nombre,
})
// (Object.assign copiaría el valor de un getter, no el getter)
Object.defineProperty(app, 'isPackaged', { get: () => h.empaquetada })
vi.mock('electron', () => ({ app, BrowserWindow: class {}, crashReporter: { start: (o: unknown) => { h.crash.push(o) } } }))

const cargar = async () => { vi.resetModules(); return import('./recogida') }
const leer = () => JSON.parse(readFileSync(join(h.datos, 'registro', 'fallos.json'), 'utf8')) as { fallos: { proceso: string; tipo: string; veces: number }[] }

describe('la recogida de fallos', () => {
  beforeEach(() => {
    app.removeAllListeners()
    Object.assign(h, { datos: mkdtempSync(join(tmpdir(), 'recogida-')), empaquetada: true, nombre: 'Esme', puestas: [], crash: [] })
    h.volcados = join(h.datos, 'Crashpad')
  })

  it('el volcador nativo se pone, y nunca sube nada', async () => {
    const r = await cargar()
    r.ponerRecogida()
    r.ponerRecogida()   // dos veces no lo pone dos veces
    expect(h.crash).toEqual([{ uploadToServer: false, compress: true }])
  })

  it('una ventana que se cae y la tarjeta gráfica que se cae quedan apuntadas; un cierre limpio, no', async () => {
    const r = await cargar()
    r.ponerRecogida()
    app.emit('render-process-gone', {}, {}, { reason: 'crashed', exitCode: 139 })
    app.emit('render-process-gone', {}, {}, { reason: 'clean-exit', exitCode: 0 })
    app.emit('child-process-gone', {}, { type: 'GPU', reason: 'crashed', exitCode: 1 })
    app.emit('child-process-gone', {}, { type: 'Utility', reason: 'killed', exitCode: 9 })
    app.emit('will-quit')
    expect(leer().fallos.map((f) => `${f.proceso}/${f.tipo}`).sort()).toEqual(['gpu/caida', 'ventana/caida'])
  })

  it('una ventana que deja de responder, también', async () => {
    const r = await cargar()
    r.ponerRecogida()
    const w = new EventEmitter()
    app.emit('browser-window-created', {}, w)
    w.emit('unresponsive')
    expect(r.informeDeFallos().vista().fallos[0]).toMatchObject({ proceso: 'ventana', tipo: 'cuelgue' })
  })

  it('Esme Dev desde el código: su carpeta se pone antes que el volcador, y los fallos caen en ella', async () => {
    h.empaquetada = false
    const antes = h.datos
    vi.stubEnv('ESME_EDICION', 'esme-dev')
    try {
      const r = await cargar()
      r.ponerRecogida()
      expect(h.puestas).toEqual([['userData', join(antes, '..', 'daimon-app-dev')]])
      r.anotarFallo({ proceso: 'principal', tipo: 'excepcion', nombre: 'Error', mensaje: 'x', pila: '' })
      r.informeDeFallos().volcar()
      expect(existsSync(join(antes, '..', 'daimon-app-dev', 'registro', 'fallos.json'))).toBe(true)
      expect(existsSync(join(antes, 'registro', 'fallos.json'))).toBe(false)
    } finally { vi.unstubAllEnvs() }
  })

  it('los volcados nativos nuevos se cuentan (uno por volcado); los de antes de la primera vez, no', async () => {
    mkdirSync(h.volcados, { recursive: true })
    const viejo = join(h.volcados, 'viejo.dmp'); writeFileSync(viejo, 'x'); utimesSync(viejo, 1000, 1000)
    const r = await cargar()
    r.revisarVolcados()
    expect(r.informeDeFallos().vista().fallos).toEqual([])
    const futuro = Date.now() / 1000 + 5
    for (const n of ['a.dmp', 'b.dmp']) { const f = join(h.volcados, n); writeFileSync(f, 'x'); utimesSync(f, futuro, futuro) }
    r.revisarVolcados()
    expect(r.informeDeFallos().vista().fallos).toMatchObject([{ proceso: 'nativo', tipo: 'caida', veces: 2 }])
    r.revisarVolcados()
    expect(r.informeDeFallos().vista().fallos[0].veces).toBe(2)
  })

  it('sin conectar el envío, enviar dice que falta el Faro y no sale nada', async () => {
    const r = await cargar()
    r.anotarFallo({ proceso: 'principal', tipo: 'excepcion', nombre: 'Error', mensaje: 'x', pila: '' })
    expect(await r.informeDeFallos().enviar()).toMatchObject({ ok: false, enviados: 0 })
  })
})
