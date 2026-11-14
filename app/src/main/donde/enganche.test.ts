// El enganche con el motor propio: sus órdenes van al sitio de la tarea y, al cerrar la sesión, se borra lo de allí.
import { mkdtempSync, existsSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { LanguageModel } from 'ai'
import { manosDe } from '../motor-propio/herramientas'
import { abrirSesionPropia, type Correr } from '../motor-propio/sesion'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
const copia = () => { const d = realpathSync(mkdtempSync(join(tmpdir(), 'esme-enganche-'))); dirs.push(d); return d }

describe('las manos con el sitio inyectado', () => {
  it('la orden no corre aquí: la corre el sitio, con su carpeta y su plazo, y tras tu permiso', async () => {
    const d = copia()
    const pedidas: { orden: string; cwd: string; plazoMs: number }[] = []
    const permisos: string[] = []
    const m = manosDe({ cwd: d, ordenMs: 7000, pedirPermiso: async (p) => { permisos.push(p.titulo); return true },
      ejecutar: async (orden, o) => { pedidas.push({ orden, ...o }); return orden === 'falla' ? { codigo: 2, salida: 'roto' } : orden === 'lenta' ? { codigo: null, salida: 'a medias', motivo: 'tiempo' } : { codigo: 0, salida: 'hecho allí\n' } } })
    expect(await m.ejecutar({ orden: 'touch aqui.txt' })).toBe('hecho allí')
    expect(existsSync(join(d, 'aqui.txt'))).toBe(false)   // no corrió en tu ordenador
    expect(pedidas[0]).toEqual({ orden: 'touch aqui.txt', cwd: d, plazoMs: 7000 })
    expect(permisos).toEqual(['touch aqui.txt'])
    await expect(m.ejecutar({ orden: 'falla' })).rejects.toThrow(/código 2:\nroto/)
    await expect(m.ejecutar({ orden: 'lenta' })).rejects.toThrow(/pasó de su tiempo \(7 s\)/)
  })
  it('sin permiso no llega al sitio', async () => {
    let llamado = false
    const m = manosDe({ cwd: copia(), pedirPermiso: async () => false, ejecutar: async () => { llamado = true; return { codigo: 0, salida: '' } } })
    await expect(m.ejecutar({ orden: 'ls' })).rejects.toThrow(/No te dio permiso/)
    expect(llamado).toBe(false)
  })
})

describe('la sesión del motor propio con su sitio', () => {
  it('su herramienta ejecutar usa el sitio, y cerrar la sesión lo suelta', async () => {
    const d = copia()
    const pedidas: string[] = []
    let cerrado = 0
    let salida = ''
    const correr: Correr = (o) => ({ fullStream: (async function* () {
      salida = await (o.tools.ejecutar as unknown as { execute(i: unknown, x: unknown): Promise<string> }).execute({ orden: 'npm test' }, { toolCallId: 'e', messages: [] })
      yield { type: 'finish-step', usage: { inputTokens: 1, outputTokens: 1 } }
    })(), responseMessages: Promise.resolve([]) })
    const s = await abrirSesionPropia({ comando: 'esme:propio', args: [], cwd: d, alEvento: () => {}, alPedirPermiso: async () => 'permitir' }, {
      modelos: async () => [{ id: 'openrouter/x', nombre: 'X' }], hacerModelo: (id) => ({ id }) as unknown as LanguageModel, correr, entorno: { PATH: '/usr/bin:/bin' },
      ejecutar: async (orden) => { pedidas.push(orden); return { codigo: 0, salida: 'pasó en el contenedor' } }, alCerrar: () => { cerrado++ },
    })
    await s.preguntar('prueba')
    expect(pedidas).toEqual(['npm test'])
    expect(salida).toBe('pasó en el contenedor')
    s.cerrar()
    expect(cerrado).toBe(1)
  })
})
