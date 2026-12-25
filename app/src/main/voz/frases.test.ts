import { simulateReadableStream, streamText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { wav } from '../medios/falsos-prueba'
import type { Generador } from '../medios/voz'
import { hablarPorFrases, paraDecir, partidor } from './frases'

const partir = (trozos: string[]) => {
  const p = partidor()
  return [...trozos.flatMap((t) => p.empujar(t)), ...p.cerrar()]
}

describe('partir en frases', () => {
  it('cada frase sale en cuanto se sabe que acabó (el signo y lo que viene detrás)', () => {
    const p = partidor()
    expect(p.empujar('Hola, soy Esme.')).toEqual([])          // aún no se sabe si sigue («Esme.app»)
    expect(p.empujar(' ¿Te')).toEqual(['Hola, soy Esme.'])
    expect(p.empujar(' ayudo? Vale')).toEqual(['¿Te ayudo?'])
    expect(p.cerrar()).toEqual(['Vale'])
  })

  it('no corta en decimales, dominios, abreviaturas ni cuando sigue en minúscula', () => {
    expect(partir(['Cuesta 3.5 euros en esme.app hoy. El Sr. García lo vio. Sale p. ej. así, etc. Fin.']))
      .toEqual(['Cuesta 3.5 euros en esme.app hoy.', 'El Sr. García lo vio.', 'Sale p. ej. así, etc.', 'Fin.'])
  })

  it('una abreviatura que no conoce no corta si sigue en minúscula', () => {
    expect(partir(['Lee el cap. siguiente entero. Hecho.'])).toEqual(['Lee el cap. siguiente entero.', 'Hecho.'])
  })

  it('un salto de línea acaba la frase; las comillas y los paréntesis que cierran van con ella', () => {
    expect(partir(['Primera línea\nDijo «hola.» Y (luego, nada.) Bien'])).toEqual(['Primera línea', 'Dijo «hola.»', 'Y (luego, nada.)', 'Bien'])
  })

  it('una frase muy larga sin punto se corta en una coma para que suene ya', () => {
    const larga = `${'palabra '.repeat(15)}, ${'otra '.repeat(40)}`
    const [primera] = partir([larga])
    expect(primera.length).toBeLessThanOrEqual(200)
    expect(primera.endsWith(',')).toBe(true)
  })

  it('da lo mismo cómo lleguen los trozos: letra a letra o de golpe', () => {
    const t = 'Hecho. La tarea acabó bien (3 ficheros). ¿La aplico? Dime sí o no.\nGracias'
    expect(partir([...t])).toEqual(partir([t]))
    expect(partir([t])).toHaveLength(5)
  })
})

describe('lo que se dice en voz alta', () => {
  it('sin markdown, sin marcas de lista y sin deletrear enlaces', () => {
    expect(paraDecir('**Hecho**: la `tarea` acabó.')).toBe('Hecho: la tarea acabó.')
    expect(paraDecir('- Mira [la guía](https://x.y/z) o https://esme.app/a')).toBe('Mira la guía o el enlace')
    expect(paraDecir('## Resumen')).toBe('Resumen')
    expect(paraDecir('Es *muy* rápido')).toBe('Es muy rápido')
    expect(paraDecir('---')).toBe('')
  })
})

// ── La respuesta que empieza a sonar antes de acabar de pensar ────────────────────────────────────────────────────────

const uso = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 20, text: 20, reasoning: 0 } }
/** Un modelo de texto falso que escribe estos trozos, uno cada `cada` ms. */
const escritor = (trozos: string[], cada = 25) => new MockLanguageModelV4({
  doStream: async () => ({
    stream: simulateReadableStream({
      chunkDelayInMs: cada,
      chunks: [{ type: 'stream-start', warnings: [] }, { type: 'text-start', id: 't' }, ...trozos.map((delta) => ({ type: 'text-delta', id: 't', delta })),
        { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: uso }] as never[],
    }),
  }),
})
/** Una voz falsa que apunta qué le piden y cuándo, y tarda `tarda(frase)` ms en devolver un WAV de 0,1 s. */
function vozMedida(tarda: (f: string) => number = () => 5) {
  const t0 = Date.now()
  const pedidas: { frase: string; ms: number }[] = []
  const decir: Generador = async (frase, o) => {
    pedidas.push({ frase, ms: Date.now() - t0 })
    await new Promise((ok, mal) => { const t = setTimeout(ok, tarda(frase)); o.abortSignal?.addEventListener('abort', () => { clearTimeout(t); mal(new Error('cortada')) }) })
    return { audio: wav(Array(1600).fill(0.1)), formato: 'wav' }
  }
  return { decir, pedidas }
}

describe('hablar por frases', () => {
  it('la primera frase suena antes de que el texto acabe, y todas salen en orden', async () => {
    const trozos = ['Hola, ', 'soy Esme. ', 'Te cuento ', 'lo que ', 'pasó con ', 'la tarea. ', 'Acabó ', 'bien ', 'y sin ', 'fallos. ', '¿Algo ', 'más?']
    const texto = streamText({ model: escritor(trozos), prompt: 'x' }).textStream
    const v = vozMedida()
    const audios: { n: number; frase: string; ms: number }[] = []
    const r = await hablarPorFrases({ texto, decir: v.decir, alAudio: (a) => { audios.push({ n: a.n, frase: a.frase, ms: a.ms }) } })
    expect(r.frases).toEqual(['Hola, soy Esme.', 'Te cuento lo que pasó con la tarea.', 'Acabó bien y sin fallos.', '¿Algo más?'])
    expect(audios.map((a) => a.n)).toEqual([0, 1, 2, 3])
    // lo que se gana: la primera frase sonó con el texto aún a medias (faltaban 9 de 12 trozos, unos 200 ms)
    expect(r.primerSonidoMs!).toBeLessThan(r.finTextoMs!)
    expect(r.finTextoMs! - r.primerSonidoMs!).toBeGreaterThan(100)
    expect(v.pedidas[0].ms).toBeLessThan(r.finTextoMs!)
    expect(r.segundos).toBeCloseTo(0.4, 2)   // 4 WAV de 0,1 s
    expect(r.letras).toBe(r.frases.join('').length)
  })

  it('si una frase corta se genera antes que la larga de delante, espera su turno', async () => {
    async function* texto() { yield 'Esta primera frase es bastante más larga que la otra. '; yield 'Corta. '; yield 'Fin.' }
    const v = vozMedida((f) => (f.startsWith('Esta') ? 60 : 1))
    const orden: string[] = []
    await hablarPorFrases({ texto: texto(), decir: v.decir, alAudio: (a) => { orden.push(a.frase) } })
    expect(orden).toEqual(['Esta primera frase es bastante más larga que la otra.', 'Corta.', 'Fin.'])
  })

  it('no lanza más de dos frases a la vez a la voz', async () => {
    async function* texto() { for (let i = 0; i < 6; i++) yield `Frase número ${i}. ` }
    let ahora = 0, maximo = 0
    const decir: Generador = async () => { ahora++; maximo = Math.max(maximo, ahora); await new Promise((ok) => setTimeout(ok, 5)); ahora--; return { audio: wav([0]), formato: 'wav' } }
    const r = await hablarPorFrases({ texto: texto(), decir, alAudio: () => {} })
    expect(r.frases).toHaveLength(6)
    expect(maximo).toBe(2)
  })

  it('una frase cuya voz falla no tumba las demás; el código no se lee', async () => {
    async function* texto() { yield 'Bien. Esta falla. Mira:\n```ts\nconst a = 1\n```\nY sigue.' }
    const decir: Generador = async (f) => { if (f.includes('falla')) throw new Error('500'); return { audio: wav([0]), formato: 'wav' } }
    const dichas: string[] = []
    const r = await hablarPorFrases({ texto: texto(), decir, alAudio: (a) => { dichas.push(a.frase) } })
    expect(dichas).toEqual(['Bien.', 'Mira:', 'Y sigue.'])
    expect(r.fallos).toBe(1)
  })

  it('una voz que no hace caso al corte: lo que llega después de cortar no se dice', async () => {
    const ac = new AbortController()
    async function* texto() { yield 'Una frase. '; yield 'Otra.' }
    const decir: Generador = async () => { setTimeout(() => ac.abort(), 5); await new Promise((ok) => setTimeout(ok, 30)); return { audio: wav([0]), formato: 'wav' } }
    const dichas: string[] = []
    const r = await hablarPorFrases({ texto: texto(), decir, abortSignal: ac.signal, alAudio: (a) => { dichas.push(a.frase) } })
    expect(r.cortado).toBe(true)
    expect(dichas).toEqual([])
  })

  it('al cortarla (le hablaste encima) para el texto y la voz y no sale ningún audio más', async () => {
    const ac = new AbortController()
    const texto = streamText({ model: escritor(['Uno. ', 'Dos. ', 'Tres. ', 'Cuatro. ', 'Cinco.'], 30), prompt: 'x', abortSignal: ac.signal }).textStream
    const v = vozMedida(() => 5)
    const dichas: string[] = []
    const r = await hablarPorFrases({ texto, decir: v.decir, abortSignal: ac.signal, alAudio: (a) => { dichas.push(a.frase); if (a.n === 0) ac.abort() } })
      .catch((e) => ({ cortado: ac.signal.aborted, error: e }))
    expect(r.cortado).toBe(true)
    expect(dichas).toEqual(['Uno.'])
  })
})
