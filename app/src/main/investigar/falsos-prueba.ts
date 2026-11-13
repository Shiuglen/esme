// Una web y una IA falsas para las pruebas de investigar (no es una prueba: lo importan las pruebas).
import { MockLanguageModelV4 } from 'ai/test'
import type { Web } from './nucleo'

// Una web falsa: tres páginas de tres sitios y un buscador que siempre devuelve las mismas.
export const PAGINAS: Record<string, { titulo: string; texto: string }> = {
  'https://www.boe.es/ley/1': { titulo: 'Ley 1', texto: 'Artículo 1. La ley entró en vigor el 1 de enero de 2025 y se aplica a todos los proveedores.\nArtículo 2. El plazo para adaptarse es de seis meses desde la entrada en vigor.' },
  'https://blog.ejemplo.com/ley': { titulo: 'Un blog', texto: 'Según el texto, “los proveedores deben publicar sus precios” de forma clara. Muchos no lo hicieron a tiempo.\nOtros esperan a la reforma.' },
  'https://noticias.ej.org/plazo': { titulo: 'Noticias', texto: 'El Gobierno dijo que el plazo para adaptarse es de un año, no de seis meses, en una nota de prensa del martes.' },
}
export function webFalsa(paginas = PAGINAS, o: { muertas?: string[] } = {}): Web & { leidas: string[] } {
  const leidas: string[] = []
  return {
    leidas,
    buscar: async () => Object.entries(paginas).map(([url, p]) => ({ titulo: p.titulo, url, resumen: '' })),
    leer: async (url) => {
      leidas.push(url)
      if (o.muertas?.includes(url) || !paginas[url]) throw new Error('La página respondió 404.')
      return { url, ...paginas[url] }
    },
  }
}

export type Respuestas = Partial<Record<'plan' | 'extraer' | 'huecos' | 'contraste' | 'contradicciones' | 'redactar', (prompt: string) => string>>
const tarea = (sistema: string) =>
  sistema.includes('planifica') ? 'plan' : sistema.includes('sacas afirmaciones') ? 'extraer' : sistema.includes('qué falta') ? 'huecos'
    : sistema.includes('revisor independiente') ? 'contraste' : sistema.includes('se contradicen') ? 'contradicciones' : 'redactar'

/** Una IA falsa que contesta según lo que se le pide, y apunta qué se le pidió. */
export function iaFalsa(r: Respuestas, provider = 'falso-a') {
  const pedidas: string[] = []
  const modelo = new MockLanguageModelV4({
    provider, modelId: 'm',
    doGenerate: (async (opts: { prompt: { role: string; content: unknown }[] }) => {
      const sistema = String(opts.prompt.find((m) => m.role === 'system')?.content ?? '')
      const usuario = JSON.stringify(opts.prompt.filter((m) => m.role === 'user'))
      const t = tarea(sistema)
      pedidas.push(t)
      const texto = r[t]?.(usuario) ?? '{}'
      return { content: [{ type: 'text', text: texto }], finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 20, text: 20, reasoning: 0 } }, warnings: [] }
    }) as never,
  })
  return { modelo, pedidas }
}

