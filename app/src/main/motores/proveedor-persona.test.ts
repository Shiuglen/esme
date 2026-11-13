import { describe, expect, it } from 'vitest'
import { dicho, elegibles, etiqueta, modeloDicho, proveedorDe, quienDicho } from './proveedor-persona'

// operador (9-nov): la persona elige proveedores o suscripciones, nunca CLIs. Esme es el harness y lanza el CLI que toca.
describe('lo que ve la persona: el proveedor, no el CLI', () => {
  it('el binario oficial de Claude y su adaptador son «Claude · tu suscripción»', () => {
    for (const m of ['claude-code', 'claude']) expect(etiqueta(proveedorDe(m, null, 'Claude Code'))).toBe('Claude · tu suscripción')
    expect(dicho(proveedorDe('claude-code'))).toBe('tu suscripción de Claude')
  })
  it('Codex es tu ChatGPT; Gemini CLI es tu cuenta y Qwen Code, tu suscripción (su entrada gratis ya no existe, 12-nov)', () => {
    expect(etiqueta(proveedorDe('codex', null, 'Codex (adaptador)'))).toBe('ChatGPT · tu suscripción')
    expect(etiqueta(proveedorDe('gemini', null, 'Gemini CLI'))).toBe('Gemini · tu cuenta')
    expect(etiqueta(proveedorDe('qwen', null, 'Qwen Code'))).toBe('Qwen · tu suscripción')
  })
  it('lo instalado desde el catálogo es del mismo proveedor: Codex es ChatGPT y Grok Build es Grok', () => {
    expect(etiqueta(proveedorDe('codex-acp', null, 'Codex'))).toBe('ChatGPT · tu suscripción')
    expect(etiqueta(proveedorDe('grok-build', null, 'Grok Build'))).toBe('Grok · tu suscripción')
    expect(etiqueta(proveedorDe('github-copilot-cli', null, 'GitHub Copilot CLI'))).toBe('GitHub Copilot · tu suscripción')
  })
  it('ninguna etiqueta de un proveedor conocido nombra su CLI', () => {
    for (const [m, cli] of [['claude-code', 'Claude Code'], ['codex', 'Codex'], ['gemini', 'CLI'], ['qwen', 'Code']] as const) {
      expect(etiqueta(proveedorDe(m, null, cli)), m).not.toContain(cli)
    }
  })
  it('el motor propio dice de qué proveedor es tu clave, sacado de su modelo', () => {
    const p = proveedorDe('esme', 'Qwen3 Coder (gratis) · OpenRouter', 'Esme')
    expect(etiqueta(p)).toBe('OpenRouter · tu clave')
    expect(dicho(p)).toBe('tu clave de OpenRouter')
  })
  it('el motor propio sin modelo conocido trabaja con «tus claves»', () => {
    for (const modelo of [null, undefined, '', 'gpt-4o']) {
      expect(etiqueta(proveedorDe('esme', modelo, 'Esme')), String(modelo)).toBe('Tus claves')
      expect(dicho(proveedorDe('esme', modelo, 'Esme'))).toBe('tus claves')
    }
  })
  it('un agente con su propia configuración se queda con su nombre', () => {
    const p = proveedorDe('opencode', null, 'OpenCode')
    expect(p.forma).toBe('agente')
    expect(etiqueta(p)).toBe('OpenCode')
  })
})

describe('lo que se puede elegir', () => {
  const m = (id: string, instalado = true, nombre = id) => ({ id, nombre, instalado })
  it('un proveedor por suscripción, cuenta o clave, con el motor que Esme lanza por él', () => {
    expect(elegibles([m('esme'), m('gemini'), m('claude-code')]).map((e) => [etiqueta(e), e.motor])).toEqual([
      ['Claude · tu suscripción', 'claude-code'], ['Gemini · tu cuenta', 'gemini'], ['Tus claves', 'esme']])
  })
  it('Claude sale una vez y por el binario oficial, aunque el adaptador venga antes', () => {
    const e = elegibles([m('claude'), m('claude-code')])
    expect(e).toHaveLength(1)
    expect(e[0].motor).toBe('claude-code')
  })
  it('los agentes con su configuración y lo no instalado no se eligen', () => {
    expect(elegibles([m('opencode'), m('cline'), m('codex', false)])).toEqual([])
  })
  it('para enseñar con qué trabaja Esme, los agentes instalados salen al final, con su nombre', () => {
    expect(elegibles([m('opencode', true, 'OpenCode'), m('claude-code')], { conAgentes: true }).map(etiqueta)).toEqual(['Claude · tu suscripción', 'OpenCode'])
  })
})

// 13-nov: quien hará el trabajo se lee como proveedor y modelo en palabras de persona («Claude · Opus»), nunca el programa
// que lo mueve ni el id crudo que anuncia (`claude-opus-4-1-20250805`).
describe('quién trabaja: el proveedor y su modelo, como los diría una persona', () => {
  it('los ids crudos se escriben como su nombre, sin fecha ni proveedor delante', () => {
    expect(modeloDicho('claude-opus-4-1-20250805', 'Claude')).toBe('Opus 4.1')
    expect(modeloDicho('claude-sonnet-4-5', 'Claude')).toBe('Sonnet 4.5')
    expect(modeloDicho('opus', 'Claude')).toBe('Opus')
    expect(modeloDicho('gpt-5-codex (medium)', 'ChatGPT')).toBe('GPT-5 Codex')
    expect(modeloDicho('openai/gpt-4o-mini', 'OpenRouter')).toBe('GPT-4o Mini')
    expect(modeloDicho('glm-4.6', 'Z.ai')).toBe('GLM-4.6')
    expect(modeloDicho('o3', 'ChatGPT')).toBe('o3')
    expect(modeloDicho('x-ai/grok-4-latest', 'OpenRouter')).toBe('Grok 4')
  })
  it('lo que ya viene legible se respeta; si el nombre es el del proveedor más un número, se queda entero', () => {
    expect(modeloDicho('DeepSeek V3 · OpenRouter', 'OpenRouter')).toBe('DeepSeek V3')
    expect(modeloDicho('Qwen3 Coder (gratis) · OpenRouter', 'OpenRouter')).toBe('Qwen3 Coder')
    expect(modeloDicho('gemini-2.5-pro', 'Gemini')).toBe('Gemini 2.5 Pro')
  })
  it('el modelo por defecto no tiene nombre propio', () => {
    for (const m of [null, undefined, '', 'default', 'Default (recommended)', 'El de tu plan']) expect(modeloDicho(m, 'Claude'), String(m)).toBeNull()
  })
  it('«Claude · Opus», «OpenRouter · DeepSeek V3»: el proveedor que pagas y el modelo que trabaja', () => {
    expect(quienDicho('claude-code', 'Opus', 'Claude Code')).toMatchObject({ nombre: 'Claude · Opus', corto: 'Opus', modelo: 'Opus' })
    expect(quienDicho('claude-code', 'claude-opus-4-1-20250805', 'Claude Code').nombre).toBe('Claude · Opus 4.1')
    expect(quienDicho('codex', 'gpt-5-codex', 'Codex (adaptador)').nombre).toBe('ChatGPT · GPT-5 Codex')
    expect(quienDicho('gemini', 'gemini-2.5-pro', 'Gemini CLI').nombre).toBe('Gemini 2.5 Pro')
    const propio = quienDicho('esme', 'DeepSeek V3 · OpenRouter', 'Esme')
    expect(propio).toMatchObject({ nombre: 'OpenRouter · DeepSeek V3', corto: 'DeepSeek V3' })
    expect(etiqueta(propio.proveedor)).toBe('OpenRouter · tu clave')
  })
  it('sin modelo propio, la etiqueta del proveedor; y en una frase, su nombre', () => {
    expect(quienDicho('claude-code', null, 'Claude Code')).toMatchObject({ nombre: 'Claude · tu suscripción', corto: 'Claude', modelo: null })
    expect(quienDicho('claude-code', 'default', 'Claude Code').nombre).toBe('Claude · tu suscripción')
    expect(quienDicho('esme', null, 'Esme')).toMatchObject({ nombre: 'Tus claves', corto: 'Esme' })
    expect(quienDicho('opencode', 'kimi-k2', 'OpenCode').nombre).toBe('OpenCode · Kimi K2')
  })
  it('nunca nombra el programa ni deja un id crudo', () => {
    const casos: [string, string | null, string][] = [['claude-code', null, 'Claude Code'], ['claude-code', 'claude-haiku-4-5-20251001', 'Claude Code'],
      ['claude', 'sonnet', 'Claude (adaptador)'], ['codex', 'gpt-5-codex (high)', 'Codex (adaptador)'], ['gemini', null, 'Gemini CLI'],
      ['qwen', 'qwen3-coder-plus', 'Qwen Code'], ['esme', 'deepseek/deepseek-chat-v3.1:free · OpenRouter', 'Esme']]
    for (const [motor, modelo, programa] of casos) {
      const q = quienDicho(motor, modelo, programa)
      for (const x of [q.nombre, q.corto]) {
        expect(x, `${motor} ${modelo}`).not.toMatch(/Claude Code|CLI|Qwen Code|adaptador|Codex \(|\d{8}|[a-z]+-[a-z0-9.]+-|\/|:free/)
      }
    }
  })
})
