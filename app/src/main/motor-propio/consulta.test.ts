import { describe, expect, it } from 'vitest'
import type { LanguageModel } from 'ai'
import { consultarModelos, elegirConsultados, type Generar } from './consulta'

const VALORES = [
  { id: 'openrouter/qwen/qwen3-coder:free', nombre: 'Qwen3 Coder (gratis) · OpenRouter' },
  { id: 'openrouter/deepseek/deepseek-chat:free', nombre: 'DeepSeek (gratis) · OpenRouter' },
  { id: 'cerebras/llama3.1-8b#gratis', nombre: 'Llama 3.1 8B (gratis) · Cerebras' },
  { id: 'google/gemini-2.5-flash', nombre: 'Gemini 2.5 Flash · Google' },
  { id: 'groq/kimi-k2:free', nombre: 'Kimi K2 (gratis) · Groq' },
]
const hacerModelo = (id: string) => ({ id }) as unknown as LanguageModel
const idDe = (m: LanguageModel) => (m as unknown as { id: string }).id

describe('a quién consulta Esme: otros puntos de vista de verdad', () => {
  it('otros proveedores primero (opiniones independientes), solo gratis, nunca el modelo que ya piensa', () => {
    expect(elegirConsultados(VALORES, 'openrouter/qwen/qwen3-coder:free', 3).map((v) => v.id))
      .toEqual(['cerebras/llama3.1-8b#gratis', 'groq/kimi-k2:free', 'openrouter/deepseek/deepseek-chat:free'])
  })
  it('si no hay nadie más, nadie', () => {
    expect(elegirConsultados([VALORES[0], VALORES[3]], VALORES[0].id, 3)).toEqual([])
  })
})

describe('la consulta: lo que dice cada uno, firmado, y tú decides', () => {
  it('pregunta a la vez, con tu pregunta y su contexto; cada respuesta va con su nombre; los tokens se cuentan', async () => {
    const vistos: string[] = []
    const generar: Generar = async (o) => {
      vistos.push(o.prompt)
      return { text: `opina ${idDe(o.model)}`, usage: { inputTokens: 100, outputTokens: 20 } }
    }
    const r = await consultarModelos({ pregunta: '¿Por qué falla el test del reloj?', contexto: 'AssertionError: 12:00 vs 12:01', consultados: VALORES.slice(2, 3), hacerModelo, generar })
    expect(vistos[0]).toContain('¿Por qué falla el test del reloj?')
    expect(vistos[0]).toContain('AssertionError: 12:00 vs 12:01')
    expect(r.texto).toContain('Llama 3.1 8B (gratis) · Cerebras')
    expect(r.texto).toContain('opina cerebras/llama3.1-8b#gratis')
    expect(r.uso).toEqual({ entrada: 100, salida: 20 })
  })

  it('uno que falla o no llega a tiempo no tumba la consulta: se dice, y los demás cuentan', async () => {
    const generar: Generar = (o) => {
      const id = idDe(o.model)
      if (id.startsWith('groq')) return Promise.reject(new Error('Rate limit exceeded'))
      if (id.startsWith('openrouter')) return new Promise((_, mal) => o.abortSignal.addEventListener('abort', () => mal(new Error('abortado'))))
      return Promise.resolve({ text: 'la hora se redondea mal' })
    }
    const r = await consultarModelos({ pregunta: 'p', consultados: elegirConsultados(VALORES, VALORES[0].id, 3), hacerModelo, generar, ms: 50 })
    expect(r.vistas.map((v) => v.estado)).toEqual(['respondio', 'fallo', 'tarde'])
    expect(r.texto).toContain('la hora se redondea mal')
    expect(r.texto).toContain('Rate limit exceeded')
    expect(r.texto).toMatch(/no respondió a tiempo/)
  })

  it('sin nadie a quien consultar, lo dice en vez de fallar', async () => {
    const r = await consultarModelos({ pregunta: 'p', consultados: [], hacerModelo, generar: async () => ({ text: '' }) })
    expect(r.texto).toMatch(/No hay otros modelos/)
    expect(r.vistas).toEqual([])
  })
})
