import { describe, expect, it } from 'vitest'
import { nombreIA } from './nombre-ia'

describe('nombreIA', () => {
  it('dice el proveedor, no el programa', () => {
    expect(nombreIA({ motor: 'claude-code', motorNombre: 'Claude Code' })).toBe('Claude')
    expect(nombreIA({ motor: 'gemini', motorNombre: 'Gemini CLI' })).toBe('Gemini')
    expect(nombreIA({ motor: 'qwen', motorNombre: 'Qwen Code' })).toBe('Qwen')
  })
  it('el motor propio con un modelo de una clave dice de quién es la clave', () => {
    expect(nombreIA({ motor: 'esme', modelo: 'OpenRouter · qwen/qwen3-coder:free' })).not.toMatch(/esme|claves/i)
  })
  it('el motor propio sin proveedor conocido es Esme, no «Tus claves»', () => {
    expect(nombreIA({ motor: 'esme' })).toBe('Esme')
  })
  it('un agente desconocido se llama por su nombre', () => {
    expect(nombreIA({ motor: 'goose', motorNombre: 'Goose' })).toBe('Goose')
  })
})
