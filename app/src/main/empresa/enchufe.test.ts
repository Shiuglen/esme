// La regla de «qué datos salen» puesta en el único sitio donde Esme hace un modelo (enchufe/servicio.ts): una política
// de «solo locales» no tiene agujeros en la conversación, investigar, medios, revisión ni el motor propio.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Enchufe } from '../enchufe/servicio'
import { PROVIDERS } from '../providers'
import { comprobarSalida, type Contexto } from './control'
import { leerPolitica, type Politica } from './politica'
import type { HechoAuditoria } from './auditoria'

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'esme-empresa-enchufe-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

const montar = () => {
  const f = vi.fn(async () => { throw new Error('sin red en las pruebas') }) as unknown as typeof fetch
  const llaves = new Map<string, string>([['openai', 'sk-falsa-de-prueba'], ['anthropic', 'sk-ant-falsa-de-prueba']])
  return new Enchufe({
    fichero: join(dir, 'conexiones.json'), fijas: PROVIDERS, f,
    llavero: { get: (id) => llaves.get(id), set: (id, v) => { llaves.set(id, v) }, remove: (id) => { llaves.delete(id) }, guardadas: () => [...llaves.keys()] },
    estados: { leer: () => ({}), anotar: () => {} },
  })
}
const pol = (extra: object): Politica => {
  const r = leerPolitica({ formato: 'esme-politica/1', organizacion: { id: 'acme', nombre: 'Acme' }, version: 1, ...extra })
  if (!r.ok) throw new Error(r.motivo)
  return r.politica
}
const guardia = (p: Politica | null) => {
  const anotado: HechoAuditoria[] = []
  const ctx: Contexto = { politica: () => p, gasto: () => ({ dia: 0, mes: 0 }), rutas: {}, auditar: (h) => anotado.push(h) }
  return { g: (s: Parameters<typeof comprobarSalida>[1], o?: { silencio?: boolean }) => comprobarSalida(ctx, s, o), anotado }
}

describe('la guardia del enchufe', () => {
  it('sin guardia (Esme sola), hace el modelo como siempre', () => {
    expect(montar().hacerModelo('openai', 'gpt-4o-mini')).toBeTruthy()
  })
  it('«solo locales»: ni el modelo de una IA de fuera ni su dirección (lo que usan medios); la local, sí', () => {
    const e = montar(), { g, anotado } = guardia(pol({ datos: { salida: 'locales' } }))
    e.ponerGuardia(g)
    expect(() => e.hacerModelo('openai', 'gpt-4o-mini')).toThrow('no deja que tu trabajo salga de este ordenador')
    expect(e.resolver('openai')).toMatchObject({ ok: false, error: expect.stringContaining('solo IAs locales') })
    expect(e.hacerModelo('ollama', 'qwen3:8b')).toBeTruthy()
    expect(anotado.map((h) => [h.regla, h.proveedor])).toEqual([['datos-solo-locales', 'openai'], ['datos-solo-locales', 'openai']])
  })
  it('un modelo vetado de un proveedor permitido no se hace', () => {
    const e = montar()
    e.ponerGuardia(guardia(pol({ modelos: { vetados: ['gpt-4o*'] } })).g)
    expect(() => e.hacerModelo('openai', 'gpt-4o-mini')).toThrow('el modelo gpt-4o-mini')
    expect(e.hacerModelo('openai', 'gpt-5-mini')).toBeTruthy()
  })
  it('vetar «claude» cierra también la clave de Anthropic', () => {
    const e = montar()
    e.ponerGuardia(guardia(pol({ proveedores: { vetados: ['claude'] } })).g)
    expect(() => e.hacerModelo('anthropic', 'claude-haiku-4-5')).toThrow('no deja usar Anthropic')
  })
  it('preguntar en silencio (para filtrar la lista del motor propio) no anota nada', () => {
    const e = montar(), { g, anotado } = guardia(pol({ datos: { salida: 'locales' } }))
    e.ponerGuardia(g)
    expect(e.vetado('openai', 'gpt-4o', { silencio: true })).not.toBeNull()
    expect(e.vetado('ollama', 'qwen3', { silencio: true })).toBeNull()
    expect(anotado).toEqual([])
  })
})
