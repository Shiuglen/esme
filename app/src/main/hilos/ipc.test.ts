// La puerta de las conversaciones: guardar desde la ventana apunta también la sombra, a nombre del aparato de esta
// instalación; y si ese aparato no se puede saber, la conversación se guarda igual.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { leerFichero } from '../sesiones/fichero'

const datos = vi.hoisted(() => ({ dir: '', manejadores: new Map<string, (...a: unknown[]) => unknown>() }))
vi.mock('electron', () => ({
  ipcMain: { handle: (c: string, f: (...a: unknown[]) => unknown) => datos.manejadores.set(c, f) },
  app: { getPath: () => datos.dir },
}))

const carpetas: string[] = []
afterAll(() => { for (const d of carpetas) rmSync(d, { recursive: true, force: true }) })
beforeEach(async () => {
  datos.dir = mkdtempSync(join(tmpdir(), 'hilos-ipc-'))
  carpetas.push(datos.dir)
  datos.manejadores.clear()
  vi.resetModules()   // el aparato se mira una vez por proceso: cada prueba, un proceso nuevo
  vi.restoreAllMocks()
  const { registerHilos } = await import('./ipc')
  registerHilos()
})

const hilo = { id: 'c-ipc-000001', titulo: 'x', creado: 1, actualizado: 1, motor: 'auto', modelo: '', turnos: [{ role: 'user', content: 'hola' }, { role: 'assistant', content: '¿Qué tal?' }] }
const guardar = (h: unknown) => datos.manejadores.get('hilos:guardar')!({}, h)

describe('guardar una conversación desde la ventana', () => {
  it('apunta la sombra a nombre del aparato de esta instalación', async () => {
    expect(await guardar(hilo)).toBe(true)
    const de = readFileSync(join(datos.dir, 'aparato'), 'utf8').trim()
    const l = leerFichero(join(datos.dir, 'conversaciones', `${hilo.id}.jsonl`))
    expect(l.valida).toBe(true)
    expect(l.eventos[0]).toMatchObject({ tipo: 'dueno', sesion: hilo.id, de })
  })

  it('si no se puede saber el aparato, la conversación se guarda igual (sin sombra) y se dice una vez', async () => {
    mkdirSync(join(datos.dir, 'aparato', 'ocupado'), { recursive: true })   // donde va el aparato hay una carpeta
    const avisos = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await guardar(hilo)).toBe(true)
    expect(await guardar({ ...hilo, actualizado: 2 })).toBe(true)
    expect(readdirSync(join(datos.dir, 'conversaciones'))).toEqual([`${hilo.id}.json`])
    expect(avisos).toHaveBeenCalledTimes(1)
    expect(String(avisos.mock.calls[0][0])).toMatch(/^\[sombra\] no sé qué aparato soy/)
  })
})
