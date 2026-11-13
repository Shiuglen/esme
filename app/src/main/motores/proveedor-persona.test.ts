import { describe, expect, it } from 'vitest'
import { dicho, elegibles, etiqueta, proveedorDe } from './proveedor-persona'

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
