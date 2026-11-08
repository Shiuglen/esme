// Lo que el Taller le cuenta a la prueba de la v1 (registro-prueba.ts): lanzar, aplicar, deshacer, relevo y fallos.
// Va aparte de taller.test.ts para no pisar las pruebas que otras PR añaden allí.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Taller, type AbrirSesion, type MotorElegido, type OperacionesCopia, type SesionMotor } from './taller'
import type { HechoTaller } from '../registro-prueba'
import type { Cambios } from './copias'

const motor: MotorElegido = { id: 'falso', nombre: 'Falso', comando: 'falso', args: ['acp'] }
const CAMBIOS: Cambios = { ficheros: 1, mas: 3, menos: 1, lista: [{ ruta: 'a.txt', mas: 3, menos: 1, binario: false }] }

let dir = ''
let t: Taller | null = null
let hechos: HechoTaller[] = []

const copiasFalsas = (): OperacionesCopia => ({
  crear: vi.fn(async (o: { id: string; dirCopias: string; carpeta: string | null }) => ({ id: o.id, ruta: join(o.dirCopias, o.id), rama: o.carpeta === null ? null : `esme/${o.id}`, base: 'b', repo: o.carpeta === null ? null : '/r' })) as never,
  cambios: vi.fn(async () => CAMBIOS), diff: vi.fn(async () => ({ texto: 'diff', truncado: false })), quitar: vi.fn(async () => {}),
  parche: vi.fn(async () => 'PARCHE'), aplicar: vi.fn(async () => ({ ok: true as const })), commit: vi.fn(async () => 'abc1234'), exportar: vi.fn(async () => {}),
  puntos: vi.fn(async () => []), volver: vi.fn(async () => {}),
})
const sesiones = (guion: (o: Parameters<AbrirSesion>[0]) => Promise<string>) =>
  vi.fn<AbrirSesion>(async (o) => ({ preguntar: () => guion(o), cancelar: async () => {}, cerrar: () => {}, configurar: async () => {} } satisfies SesionMotor))
const crear = (abrirSesion: AbrirSesion, extra: object = {}) => {
  t = new Taller({ dir, emitir: () => {}, abrirSesion, copias: copiasFalsas(), ahora: () => 1000, alHecho: (h) => { hechos.push(h) },
    mcp: () => null, entorno: () => ({ PATH: '/usr/bin', HOME: '/home/prueba' }), ...extra })
  return t
}
const esperar = (id: string, estado: string) => vi.waitFor(() => expect(t!.lista().find((x) => x.id === id)?.estado).toBe(estado), { timeout: 3000 })

beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'esme-hechos-')); hechos = [] })
afterEach(async () => { t?.cerrarTodo(); t = null; await rm(dir, { recursive: true, force: true }) })

describe('lo que el Taller cuenta a la prueba', () => {
  it('lanzar, aplicar y deshacer, con el id de la tarea y el motor, y nada del encargo', async () => {
    const tarea = crear(sesiones(async () => 'end_turn')).crear({ motor, carpeta: '/proyecto', texto: 'Arregla las nóminas de Ana' })
    await esperar(tarea.id, 'lista')
    expect(await t!.aplicar(tarea.id)).toEqual({ ok: true, ficheros: 1 })
    expect(await t!.deshacer(tarea.id)).toEqual({ ok: true })
    expect(hechos).toEqual([
      { tipo: 'lanzar', tarea: tarea.id, motor: 'falso' },
      { tipo: 'aplicar', tarea: tarea.id, motor: 'falso', ficheros: 1 },
      { tipo: 'deshacer', tarea: tarea.id, motor: 'falso' },
    ])
    expect(JSON.stringify(hechos)).not.toContain('nóminas')
  })

  it('aplicar o deshacer que no se hace no cuenta', async () => {
    const tarea = crear(sesiones(async () => 'end_turn')).crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(tarea.id, 'lista')
    expect((await t!.deshacer(tarea.id)).ok).toBe(false)   // nada aplicado todavía
    expect(hechos.map((h) => h.tipo)).toEqual(['lanzar'])
  })

  it('un fallo cuenta su clase, nunca su mensaje', async () => {
    const tarea = crear(sesiones(async () => { throw new Error('401 Incorrect API key provided para nominas-de-ana') })).crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(tarea.id, 'error')
    expect(hechos).toContainEqual({ tipo: 'fallo', tarea: tarea.id, motor: 'falso', clase: 'clave' })
    expect(JSON.stringify(hechos)).not.toContain('nominas')
  })

  it('el relevo automático: el primero falla por cuota y el segundo cuenta como relevo, no como otro lanzamiento', async () => {
    const oc: MotorElegido = { id: 'opencode', nombre: 'OpenCode', comando: 'oc', args: [] }
    const qw: MotorElegido = { id: 'qwen', nombre: 'Qwen Code', comando: 'qw', args: [] }
    const abrir = sesiones(async (o) => { if (o.comando === 'oc') throw new Error('Internal error: Free usage limit reached. Subscribe to OpenCode Go to keep going'); return 'end_turn' })
    const taller = crear(abrir, { siguienteMotor: async () => qw })
    const primera = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
    await vi.waitFor(() => expect(taller.lista()).toHaveLength(2), { timeout: 3000 })
    const segunda = taller.lista().find((x) => x.id !== primera.id)!
    await esperar(segunda.id, 'lista')
    expect(hechos.filter((h) => h.tipo === 'lanzar')).toEqual([{ tipo: 'lanzar', tarea: primera.id, motor: 'opencode' }])
    expect(hechos).toContainEqual({ tipo: 'fallo', tarea: primera.id, motor: 'opencode', clase: 'cuota' })
    expect(hechos).toContainEqual({ tipo: 'relevo', tarea: segunda.id, de: primera.id, motor: 'qwen', como: 'automático' })
  })

  it('si quien escucha falla, la tarea sigue como si nada', async () => {
    const tarea = crear(sesiones(async () => 'end_turn'), { alHecho: () => { throw new Error('disco lleno') } }).crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(tarea.id, 'lista')
    expect(await t!.aplicar(tarea.id)).toEqual({ ok: true, ficheros: 1 })
  })
})
