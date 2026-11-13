import { describe, expect, it } from 'vitest'
import { deseadaConEsfuerzo, esfuerzoAcp, esfuerzoClaudeCode, traducirRazonamiento } from './proveedores'

const t = (proveedor: string, razonamiento: Parameters<typeof traducirRazonamiento>[0]['razonamiento'], razona?: boolean) =>
  traducirRazonamiento({ proveedor, modelo: 'm', razonamiento, ...(razona === undefined ? {} : { razona }) })

describe('el esfuerzo total: cómo llega el razonamiento a cada proveedor', () => {
  it('sin nivel, o con el del proveedor, no se manda nada', () => {
    for (const p of ['anthropic', 'openai', 'openrouter', 'deepseek']) {
      expect(t(p, null)).toEqual({ como: expect.any(String) })
      expect(t(p, 'provider-default')).toEqual({ como: expect.any(String) })
    }
  })

  it('Anthropic, OpenAI y Google reciben el campo común entero: su SDK sabe qué admite cada modelo', () => {
    for (const p of ['anthropic', 'openai', 'google']) {
      expect(t(p, 'max').reasoning).toBe('max')
      expect(t(p, 'xhigh').reasoning).toBe('xhigh')
      expect(t(p, 'low').providerOptions).toBeUndefined()
    }
  })

  it('OpenRouter recibe su propio campo, con low, medium o high', () => {
    expect(t('openrouter', 'max')).toMatchObject({ providerOptions: { openrouter: { reasoning: { effort: 'high' } } } })
    expect(t('openrouter', 'medium').providerOptions).toEqual({ openrouter: { reasoning: { effort: 'medium' } } })
    expect(t('openrouter', 'max').reasoning).toBeUndefined()
  })

  it('los demás compatibles, solo si el catálogo dice que el modelo razona, y nunca un valor que no conozcan', () => {
    expect(t('deepseek', 'max', true).reasoning).toBe('high')
    expect(t('deepseek', 'low', true).reasoning).toBe('low')
    expect(t('deepseek', 'max', false).reasoning).toBeUndefined()
    expect(t('deepseek', 'max').reasoning).toBeUndefined()
    expect(t('ollama', 'max', true).reasoning).toBeUndefined()
  })

  it('Claude Code recibe --effort con el valor tal cual; con el del proveedor, nada', () => {
    expect(esfuerzoClaudeCode('xhigh')).toBe('xhigh')
    expect(esfuerzoClaudeCode('provider-default')).toBeNull()
    expect(esfuerzoClaudeCode(null)).toBeNull()
  })

  it('un programa ACP: se busca su opción de esfuerzo y el valor más cercano por arriba que ofrezca', () => {
    const codex = [{ id: 'model', valores: [{ id: 'gpt-5.6' }] }, { id: 'reasoning_effort', valores: [{ id: 'minimal' }, { id: 'Low' }, { id: 'medium' }, { id: 'high' }] }]
    expect(esfuerzoAcp(codex, 'low')).toEqual({ id: 'reasoning_effort', valor: 'Low' })
    expect(esfuerzoAcp(codex, 'xhigh')).toEqual({ id: 'reasoning_effort', valor: 'high' })
    expect(esfuerzoAcp(codex, 'max')).toEqual({ id: 'reasoning_effort', valor: 'high' })
    expect(esfuerzoAcp(codex, 'provider-default')).toBeNull()
    expect(esfuerzoAcp([{ id: 'model', valores: [{ id: 'x' }] }], 'max')).toBeNull()
    expect(esfuerzoAcp([{ id: 'thinking', valores: [{ id: 'on' }] }], 'max')).toBeNull()
  })

  it('lo elegido a mano en la opción de esfuerzo manda sobre el nivel', () => {
    const ops = [{ id: 'effort', valores: [{ id: 'low' }, { id: 'high' }] }]
    expect(deseadaConEsfuerzo({ esfuerzo: 'maximo' }, ops)).toEqual({ esfuerzo: 'maximo', effort: 'high' })
    expect(deseadaConEsfuerzo({ esfuerzo: 'maximo', effort: 'low' }, ops)).toEqual({ esfuerzo: 'maximo', effort: 'low' })
    expect(deseadaConEsfuerzo({ esfuerzo: 'normal' }, ops)).toEqual({ esfuerzo: 'normal' })
    expect(deseadaConEsfuerzo({ esfuerzo: 'rapido', razonamiento: 'high' }, ops)).toEqual({ esfuerzo: 'rapido', razonamiento: 'high', effort: 'high' })
  })
})
