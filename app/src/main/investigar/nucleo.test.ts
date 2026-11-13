import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { comprobarInforme } from './informe'
import { Parada, investigar, leerJson, planDeEsfuerzo, proveedorDe, type Web } from './nucleo'
import { z } from 'zod'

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

type Respuestas = Partial<Record<'plan' | 'extraer' | 'huecos' | 'contraste' | 'contradicciones' | 'redactar', (prompt: string) => string>>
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

const AFIRMACIONES = JSON.stringify({ afirmaciones: [
  // literal
  { afirmacion: 'La ley entró en vigor el 1 de enero de 2025.', cita_literal: 'La ley entró en vigor el 1 de enero de 2025', url: 'https://www.boe.es/ley/1' },
  // comillas tipográficas en la página, rectas en la cita
  { afirmacion: 'Los proveedores deben publicar sus precios.', cita_literal: '"los proveedores deben publicar sus precios" de forma clara', url: 'https://blog.ejemplo.com/ley' },
  // partida por «…»
  { afirmacion: 'Hay seis meses para adaptarse.', cita_literal: 'El plazo para adaptarse … de seis meses desde la entrada en vigor', url: 'https://www.boe.es/ley/1' },
  // inventada: suena bien, pero no está
  { afirmacion: 'La ley multa con 10.000 euros.', cita_literal: 'Las multas llegan a 10.000 euros por infracción', url: 'https://www.boe.es/ley/1' },
  // de una fuente que no se leyó
  { afirmacion: 'Lo dijo el ministro.', cita_literal: 'el ministro lo anunció ayer en rueda de prensa', url: 'https://otro.sitio/x' },
  // de otra página
  { afirmacion: 'El Gobierno dice que el plazo es de un año.', cita_literal: 'el plazo para adaptarse es de un año, no de seis meses', url: 'https://noticias.ej.org/plazo' },
] })
const BASE: Respuestas = {
  plan: () => '```json\n{"subpreguntas": ["¿Cuándo entró en vigor la ley?"]}\n```',
  extraer: () => AFIRMACIONES,
  redactar: () => 'La ley está en vigor desde 2025 [1]. Los proveedores deben publicar precios [2]. Lo exige la ley desde su entrada en vigor [1, 2]. El plazo oficial es de seis meses [3], aunque el Gobierno habla de un año [4]. Esto lo dice el número inventado [9].',
  contradicciones: () => '{"contradicciones": [{"a": 3, "b": 4, "porque": "una dice seis meses y otra un año"}, {"a": 1, "b": 1, "porque": "consigo misma"}, {"a": 1, "b": 3, "porque": "misma página"}, {"a": 1, "b": 99, "porque": "no existe"}]}',
}
let reloj = 1_000
const ahora = () => (reloj += 10)

describe('investigar: el núcleo con una web y una IA falsas', () => {
  it('las citas inventadas se caen; las literales, con comillas tipográficas o partidas, pasan', async () => {
    const ia = iaFalsa(BASE)
    const web = webFalsa()
    const r = await investigar({ pregunta: '¿Qué dice la ley nueva?', esfuerzo: 'normal' }, { web, ia: { modelo: ia.modelo, nombre: 'IA falsa' }, ahora })
    expect(r.comprobadas.map((a) => a.afirmacion)).toEqual([
      'La ley entró en vigor el 1 de enero de 2025.', 'Los proveedores deben publicar sus precios.', 'Hay seis meses para adaptarse.', 'El Gobierno dice que el plazo es de un año.'])
    expect(r.comprobadas[2].trozos).toBe(2)
    expect(r.caidas.map((a) => a.motivo)).toEqual(['no-aparece', 'fuente-no-leida'])
    const c = r.recibo.cifras
    expect(c).toMatchObject({ afirmaciones: 6, comprobadas: 4, descartadas: 2, fuentes: 3, dominios: 3, primarias: 1, partidas: 1, contradicciones: 1, citasRotas: 0, redaccion: 'ia' })
    expect(c.citasQuitadas).toBe(1)   // la [9] del borrador
    expect(r.contradicciones).toEqual([{ a: 3, b: 4, porque: 'una dice seis meses y otra un año' }])
    expect(r.recibo.estado).toBe('verificado')
    expect(r.recibo.fichas).toMatchObject({ llamadas: 4, entrada: 400, salida: 80 })
    expect(r.recibo.costeUSD).toBeNull()   // la IA falsa no tiene precio
    expect(r.recibo.ms).toBeGreaterThan(0)
    // el informe guardado vuelve a pasar su comprobación: cada [n] resuelve
    const rev = comprobarInforme(r.informe, r.comprobadas.map((a) => a.n))
    expect(rev.rotas).toEqual([])
    expect(r.informe).not.toContain('[9]')
    expect(r.informe).toContain('«La ley entró en vigor el 1 de enero de 2025»')
    expect(r.informe).not.toContain('10.000')
    // lo que se guarda para recomprobar: el sha256 del texto leído y las citas de cada fuente
    const boe = r.fuentes.find((f) => f.url === 'https://www.boe.es/ley/1')!
    expect(boe.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(boe.citas.map((x) => x.n)).toEqual([1, 3])
  })

  it('si la IA no cita, el cuerpo lo escribe Esme con lo comprobado, y se dice', async () => {
    const ia = iaFalsa({ ...BASE, redactar: () => 'Un resumen bonito sin ninguna cita. Otra frase suelta sin fuente.' })
    const r = await investigar({ pregunta: 'q', esfuerzo: 'rapido' }, { web: webFalsa(), ia: { modelo: ia.modelo, nombre: 'x' }, ahora })
    expect(r.recibo.cifras.redaccion).toBe('mecanica')
    expect(r.recibo.cifras.frasesSinFuente).toBe(0)
    expect(r.informe).not.toContain('resumen bonito')
    expect(r.informe).toContain('no lo redactó la IA')
  })

  it('con todas las citas inventadas, el recibo es un fallo y el informe no afirma nada', async () => {
    const ia = iaFalsa({ ...BASE, extraer: () => JSON.stringify({ afirmaciones: [{ afirmacion: 'Algo falso', cita_literal: 'una frase que no está en ninguna página', url: 'https://www.boe.es/ley/1' }] }) })
    const r = await investigar({ pregunta: 'q', esfuerzo: 'rapido' }, { web: webFalsa(), ia: { modelo: ia.modelo, nombre: 'x' }, ahora })
    expect(r.recibo.estado).toBe('falla')
    expect(r.comprobadas).toEqual([])
    expect(r.informe).toContain('No hay nada comprobado que contar.')
    expect(ia.pedidas).not.toContain('redactar')
  })

  it('el esfuerzo: fuentes 3/6/12/25, vueltas 1/1/2/3 y contraste solo en A fondo y Máximo', () => {
    expect(['rapido', 'normal', 'a-fondo', 'maximo'].map((n) => planDeEsfuerzo(n as never))).toMatchObject([
      { fuentes: 3, vueltas: 1, contraste: false }, { fuentes: 6, vueltas: 1, contraste: false },
      { fuentes: 12, vueltas: 2, contraste: true }, { fuentes: 25, vueltas: 3, contraste: true }])
  })

  it('Rápido lee como mucho 3 fuentes; las que no se dejan leer se cuentan', async () => {
    const muchas = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`https://s${i}.org/p`, { titulo: `S${i}`, texto: `Texto suficiente de la página número ${i} para que cuente como leída.` }]))
    const web = webFalsa(muchas, { muertas: ['https://s0.org/p'] })
    const ia = iaFalsa({ plan: () => '{"subpreguntas": ["a", "b"]}' })
    const r = await investigar({ pregunta: 'q', esfuerzo: 'rapido' }, { web, ia: { modelo: ia.modelo, nombre: 'x' }, ahora })
    expect(r.recibo.cifras.fuentes).toBe(3)
    expect(r.recibo.cifras.fuentesFallidas).toBe(1)
    expect(new Set(r.fuentes.map((f) => f.dominio)).size).toBe(3)
  })

  it('A fondo da otra vuelta con los huecos, y otra IA de otro proveedor contrasta', async () => {
    const ia = iaFalsa({ ...BASE, huecos: () => '{"huecos": ["¿Qué multas hay?"]}' })
    const otra = iaFalsa({
      contraste: () => '{"veredictos": [{"n": 1, "veredicto": "apoya"}, {"n": 2, "veredicto": "apoya"}, {"n": 3, "veredicto": "no-basta"}]}',
      contradicciones: () => '{"contradicciones": []}',
    }, 'falso-b')
    const r = await investigar({ pregunta: 'q', esfuerzo: 'a-fondo' }, { web: webFalsa(), ia: { modelo: ia.modelo, nombre: 'IA A' }, otra: { modelo: otra.modelo, nombre: 'IA B' }, ahora })
    expect(r.subpreguntas).toEqual(['¿Cuándo entró en vigor la ley?', '¿Qué multas hay?'])
    expect(r.recibo.cifras.vueltas).toBe(2)
    expect(r.recibo.cifras.contraste).toMatchObject({ hecho: true, con: 'IA B', apoya: 2, noBasta: 1, contradice: 0, sinRespuesta: 1 })
    expect(r.caidas.map((a) => a.motivo)).toContain('no-se-sigue')
    expect(r.comprobadas.map((a) => a.contraste)).toEqual(['apoya', 'apoya', undefined])
    expect(otra.pedidas).toEqual(['contraste', 'contradicciones'])
    expect(r.recibo.otro).toBe('IA B')
  })

  it('el contraste no se hace con el mismo proveedor: se salta y se dice', async () => {
    const ia = iaFalsa(BASE), misma = iaFalsa(BASE)
    const r = await investigar({ pregunta: 'q', esfuerzo: 'maximo' }, { web: webFalsa(), ia: { modelo: ia.modelo, nombre: 'A' }, otra: { modelo: misma.modelo, nombre: 'A2' }, ahora })
    expect(r.recibo.cifras.contraste).toMatchObject({ hecho: false, motivo: 'no hay otra IA de otro proveedor con sitio' })
    expect(misma.pedidas).toEqual([])
  })

  it('el coste sale del precio de la IA', async () => {
    const ia = iaFalsa(BASE)
    const r = await investigar({ pregunta: 'q', esfuerzo: 'rapido' }, { web: webFalsa(), ia: { modelo: ia.modelo, nombre: 'x', precio: { entrada: 1, salida: 10 } }, ahora })
    expect(r.recibo.costeUSD).toBeCloseTo((400 * 1 + 80 * 10) / 1e6, 10)
  })

  it('se para cuando se le dice', async () => {
    const ac = new AbortController()
    const ia = iaFalsa({ ...BASE, plan: () => { ac.abort(); return '{"subpreguntas": ["a"]}' } })
    await expect(investigar({ pregunta: 'q', esfuerzo: 'normal' }, { web: webFalsa(), ia: { modelo: ia.modelo, nombre: 'x' }, signal: ac.signal, ahora })).rejects.toBeInstanceOf(Parada)
  })

  it('si la IA no responde nunca, falla con su error', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: (async () => { throw new Error('sin cuota') }) as never })
    await expect(investigar({ pregunta: 'q', esfuerzo: 'rapido' }, { web: webFalsa(), ia: { modelo, nombre: 'x' }, generar: async () => { throw new Error('sin cuota') }, ahora })).rejects.toThrow('sin cuota')
  })
})

describe('piezas', () => {
  it('leerJson: con valla, con texto alrededor, y nada si no vale', () => {
    const e = z.object({ a: z.number() })
    expect(leerJson('Aquí va:\n```json\n{"a": 1}\n```', e)).toEqual({ a: 1 })
    expect(leerJson('{"a": "x"}', e)).toBeNull()
    expect(leerJson('nada', e)).toBeNull()
  })
  it('proveedorDe', () => {
    expect(proveedorDe(new MockLanguageModelV4({ provider: 'openai.chat' }))).toBe('openai')
    expect(proveedorDe('anthropic/claude')).toBe('anthropic')
  })
})
