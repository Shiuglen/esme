// El puente de llaves: ajustes de territorio propio, llave solo por env y nada en disco.
import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ajustesQwen, credencialesDe } from './credenciales'
import type { ProviderId } from '../providers'

describe('ajustesQwen', () => {
  it('escribe settings.json apuntando a OpenRouter, con la llave nombrada por env (nunca en disco)', async () => {
    const carpeta = await mkdtemp(join(tmpdir(), 'esme-qwen-'))
    ajustesQwen(carpeta, 'qwen/qwen3-coder-flash')
    const s = JSON.parse(await readFile(join(carpeta, 'settings.json'), 'utf8'))
    expect(s.modelProviders.openai[0]).toMatchObject({ id: 'qwen/qwen3-coder-flash', baseUrl: 'https://openrouter.ai/api/v1', envKey: 'OPENROUTER_API_KEY' })
    expect(s.security.auth.selectedType).toBe('openai')
    expect(s.model.name).toBe('qwen/qwen3-coder-flash')
    expect(JSON.stringify(s)).not.toContain('sk-')
  })
})

describe('credencialesDe', () => {
  it('teje el env de qwen-code con la llave del llavero y su territorio', () => {
    const r = credencialesDe('qwen-code', () => 'sk-prueba', '/tmp/esme-motores')
    if (!r) throw new Error('la credencial debía existir')
    expect(r.env.OPENROUTER_API_KEY).toBe('sk-prueba')
    expect(r.env.QWEN_HOME).toBe('/tmp/esme-motores/qwen-code')
    expect(r.nota).toContain('OpenRouter')
  })

  it('nada para motores sin familia o sin llave', () => {
    expect(credencialesDe('pi-acp', () => 'sk-prueba', '/tmp/esme-motores')).toBe(null)
    expect(credencialesDe('qwen-code', () => undefined, '/tmp/esme-motores')).toBe(null)
  })
})

describe('tu OpenRouter también para OpenCode y para el Qwen local', () => {
  const llavero = (id: ProviderId) => (id === 'openrouter' ? 'sk-or-de-prueba' : undefined)
  it('OpenCode recibe tu llave por env: con ella ve los modelos de OpenRouter (372 medidos el 24-oct)', () => {
    expect(credencialesDe('opencode', llavero, '/tmp/m')).toMatchObject({ env: { OPENROUTER_API_KEY: 'sk-or-de-prueba' }, argsExtra: [] })
  })
  it('el Qwen local (`qwen`) se conecta igual que el del registro (`qwen-code`)', () => {
    const local = credencialesDe('qwen', llavero, '/tmp/m')!
    const registro = credencialesDe('qwen-code', llavero, '/tmp/m')!
    expect(local.env).toEqual(registro.env)
  })
  it('sin llave, nada', () => {
    expect(credencialesDe('opencode', () => undefined, '/tmp/m')).toBeNull()
  })
})

describe('cualquier proveedor, no solo OpenRouter: Gemini con tu clave de Google', () => {
  it('Gemini CLI recibe tu clave de Google por env (GEMINI_API_KEY)', () => {
    const r = credencialesDe('gemini', (id) => (id === 'google' ? 'ya-de-prueba' : undefined), '/tmp/m')
    expect(r).toMatchObject({ env: { GEMINI_API_KEY: 'ya-de-prueba' } })
    expect(r!.nota.toLowerCase()).toContain('google')
  })
  it('sin clave de Google, Gemini no da credencial (entra por OAuth con tu cuenta)', () => {
    expect(credencialesDe('gemini', () => undefined, '/tmp/m')).toBeNull()
  })
  it('Gemini usa su proveedor (google), no OpenRouter: una llave de OpenRouter no le sirve', () => {
    const soloOpenRouter = (id: ProviderId) => (id === 'openrouter' ? 'sk-or' : undefined)
    expect(credencialesDe('gemini', soloOpenRouter, '/tmp/m')).toBeNull()
  })
})
