import { describe, expect, it } from 'vitest'
import { autorDe, elegirRevisores, laboratorioDe } from './autoria'

describe('laboratorioDe', () => {
  it('por el nombre del modelo, aunque llegue por un intermediario', () => {
    expect(laboratorioDe('openrouter/anthropic/claude-sonnet-4.5')).toBe('anthropic')
    expect(laboratorioDe('anthropic/claude-haiku-4-5')).toBe('anthropic')
    expect(laboratorioDe('openai/gpt-5.1-codex')).toBe('openai')
    expect(laboratorioDe('openai/o3')).toBe('openai')
    expect(laboratorioDe('openrouter/google/gemini-2.5-pro:free')).toBe('google')
    expect(laboratorioDe('groq/llama-3.3-70b')).toBe('meta')
    expect(laboratorioDe('openrouter/qwen/qwen3-coder:free')).toBe('alibaba')
    expect(laboratorioDe('deepseek/deepseek-chat')).toBe('deepseek')
    expect(laboratorioDe('mistral/devstral-medium')).toBe('mistral')
    expect(laboratorioDe('xai/grok-4')).toBe('xai')
    expect(laboratorioDe('openrouter/z-ai/glm-4.6')).toBe('zhipu')
    expect(laboratorioDe('openrouter/moonshotai/kimi-k2')).toBe('moonshot')
  })
  it('si el nombre no dice nada, el proveedor', () => {
    expect(laboratorioDe('cosa-rara/modelo-x')).toBe('cosa-rara')
  })
})

describe('autorDe', () => {
  it('lee el Co-Authored-By de los commits', () => {
    expect(autorDe(['Arregla x\n\nCo-Authored-By: Claude Opus <noreply@anthropic.com>'])).toBe('anthropic')
    expect(autorDe(['co-authored-by: Codex <codex@openai.com>'])).toBe('openai')
    expect(autorDe(['Co-Authored-By: gemini-code-assist[bot] <x@y>'])).toBe('google')
  })
  it('y el cuerpo de la PR', () => {
    expect(autorDe(['🤖 Generated with [Claude Code](https://claude.com/claude-code)'])).toBe('anthropic')
    expect(autorDe(['Devin run: https://app.devin.ai/sessions/123'])).toBe('cognition')
  })
  it('una persona sola: no se sabe', () => {
    expect(autorDe(['Arregla la suma', 'Co-Authored-By: Ana <ana@example.com>'])).toBeNull()
  })
})

describe('elegirRevisores', () => {
  const modelos = [
    { id: 'anthropic/claude-sonnet-4.5', nombre: 'Claude' },
    { id: 'openrouter/anthropic/claude-haiku', nombre: 'Haiku' },
    { id: 'openai/gpt-5.1', nombre: 'GPT' },
    { id: 'openrouter/google/gemini-2.5-pro', nombre: 'Gemini' },
  ]
  it('si la escribió Claude, revisa otro laboratorio', () => {
    const r = elegirRevisores(modelos, 'anthropic', false)
    expect(r.primero?.id).toBe('openai/gpt-5.1')
    expect(r.independiente).toBe(true)
    expect(r.segundo).toBeNull()
  })
  it('sin autor conocido, el preferido', () => {
    const r = elegirRevisores(modelos, null, false)
    expect(r.primero?.id).toBe('anthropic/claude-sonnet-4.5')
    expect(r.independiente).toBeNull()
  })
  it('el segundo es de un tercer laboratorio', () => {
    const r = elegirRevisores(modelos, 'anthropic', true)
    expect(r.segundo?.id).toBe('openrouter/google/gemini-2.5-pro')
    const s = elegirRevisores(modelos, null, true)
    expect(s.segundo?.id).toBe('openai/gpt-5.1')
  })
  it('si solo hay del mismo laboratorio, revisa igual y lo dice', () => {
    const r = elegirRevisores(modelos.slice(0, 2), 'anthropic', true)
    expect(r.primero?.id).toBe('anthropic/claude-sonnet-4.5')
    expect(r.independiente).toBe(false)
    expect(r.segundo).toBeNull()
  })
  it('sin modelos, nadie', () => {
    expect(elegirRevisores([], 'openai', true)).toEqual({ primero: null, segundo: null, independiente: null })
  })
})
