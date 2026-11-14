import { describe, expect, it } from 'vitest'
import { MODELOS_MEDIOS, matriz } from '../medios/matriz'
import { MIN_MUESTRAS, candidatoDeMedio, elegirUno, elegirVoz, type Candidato } from './elegir'
import type { Latencia, MedidaTurno } from './medida'

const conectados = (...ps: string[]) => matriz(ps, MODELOS_MEDIOS)
const oidos = (...ps: string[]) => conectados(...ps).transcripcion.map(candidatoDeMedio)
const medidas = (o: Record<string, [n: number, mediaMs: number]>) =>
  new Map<string, Latencia>(Object.entries(o).map(([k, [n, mediaMs]]) => [k, { n, mediaMs, p90Ms: mediaMs }]))

describe('elegir el oído', () => {
  it('barato: el más barato de lo conectado (lo local es gratis)', () => {
    expect(elegirUno('oido', oidos('openai', 'google'), 'barato', new Map())).toMatchObject({ ok: true, candidato: { clave: 'openai/gpt-4o-mini-transcribe' } })
    expect(elegirUno('oido', oidos('openai', 'local'), 'barato', new Map())).toMatchObject({ ok: true, candidato: { clave: 'local/whisper-local' }, porque: 'Gratis.' })
  })

  it('local: solo lo de tu ordenador; sin ello, no se cae a la nube: lo dice', () => {
    expect(elegirUno('oido', oidos('openai', 'local'), 'local', new Map())).toMatchObject({ ok: true, candidato: { proveedor: 'local' } })
    const r = elegirUno('oido', oidos('openai', 'google'), 'local', new Map())
    expect(r).toMatchObject({ ok: false })
    expect(!r.ok && r.error).toMatch(/enciende la memoria/)
  })

  it('rápido: lo que aún no tiene 3 turnos medidos se mide primero, empezando por lo barato', () => {
    const c = oidos('openai', 'local')
    const r = elegirUno('oido', c, 'rapido', medidas({ 'local/whisper-local': [MIN_MUESTRAS, 2900], 'openai/gpt-4o-mini-transcribe': [1, 400] }))
    expect(r).toMatchObject({ ok: true, candidato: { clave: 'openai/gpt-4o-mini-transcribe' } })
    expect(r.ok && r.porque).toMatch(/lleva 1 de 3 turnos/)
  })

  it('rápido: con todo medido, gana la menor latencia medida aunque cueste más', () => {
    const todo = medidas({ 'local/whisper-local': [5, 2900], 'openai/gpt-4o-mini-transcribe': [5, 400], 'openai/whisper-1': [5, 380] })
    const r = elegirUno('oido', oidos('openai', 'local'), 'rapido', todo)
    expect(r).toMatchObject({ ok: true, candidato: { clave: 'openai/whisper-1' }, medido: { n: 5, mediaMs: 380 } })
    expect(r.ok && r.porque).toBe('El más rápido medido: 0,4 s de media en 5 turnos.')
    // y si lo local resulta el más rápido, gana lo local: nadie tiene sitio fijo
    const localRapido = medidas({ 'local/whisper-local': [5, 200], 'openai/gpt-4o-mini-transcribe': [5, 400], 'openai/whisper-1': [5, 380] })
    expect(elegirUno('oido', oidos('openai', 'local'), 'rapido', localRapido)).toMatchObject({ candidato: { proveedor: 'local' } })
  })

  it('lo que fijas tú manda, salvo que rompa el modo local', () => {
    expect(elegirUno('oido', oidos('openai', 'local'), 'barato', new Map(), { proveedor: 'openai', modelo: 'whisper-1' })).toMatchObject({ ok: true, candidato: { clave: 'openai/whisper-1' }, porque: 'Lo elegiste tú.' })
    expect(elegirUno('oido', oidos('openai', 'local'), 'local', new Map(), { proveedor: 'openai' })).toMatchObject({ ok: false })
    expect(elegirUno('oido', oidos('local'), 'barato', new Map(), { proveedor: 'google' })).toMatchObject({ ok: false })
  })

  it('sin nada conectado, lo dice', () => {
    expect(elegirUno('oido', [], 'barato', new Map())).toMatchObject({ ok: false })
  })
})

describe('elegir las tres partes a la vez', () => {
  const pensar: Candidato[] = [
    { clave: 'openrouter/qwen/qwen3:free', proveedor: 'openrouter', nombre: 'Qwen3 (gratis)', local: false, precio: 0 },
    { clave: 'local:ollama/llama3', proveedor: 'local:ollama', nombre: 'Llama 3 · Ollama', local: true, precio: 0 },
  ]
  const turno = (c: Partial<MedidaTurno>): MedidaTurno => ({ ts: 1, oido: 'local/whisper-local', voz: 'local/piper', pensar: 'local:ollama/llama3', oirMs: 900, pensarMs: 1500, vozMs: 400,
    primerSonidoMs: 2800, segOidos: 2, segDichos: 5, costeOir: 0, costeVoz: 0, costePensar: 0, cortado: false, ...c })

  it('local: oído, voz e IA de tu ordenador', () => {
    const e = elegirVoz({ oidos: oidos('openai', 'local'), voces: conectados('openai', 'local').voz.map(candidatoDeMedio), pensar, modo: 'local', medidas: [] })
    expect([e.oido, e.voz, e.pensar].map((x) => x.ok && x.candidato.local)).toEqual([true, true, true])
  })

  it('rápido, con lo medido en tus turnos: cada parte por su cuenta', () => {
    const medidas = [
      ...Array.from({ length: 3 }, () => turno({})),
      ...Array.from({ length: 3 }, () => turno({ oido: 'openai/gpt-4o-mini-transcribe', voz: 'openai/gpt-4o-mini-tts', pensar: 'openrouter/qwen/qwen3:free', oirMs: 300, pensarMs: 2500, vozMs: 350 })),
    ]
    const voces = conectados('openai', 'local').voz.filter((m) => m.modelo !== 'tts-1').map(candidatoDeMedio)
    const e = elegirVoz({ oidos: oidos('openai', 'local').filter((c) => c.clave !== 'openai/whisper-1'), voces, pensar, modo: 'rapido', medidas })
    expect(e.oido.ok && e.oido.candidato.clave).toBe('openai/gpt-4o-mini-transcribe')
    expect(e.voz.ok && e.voz.candidato.clave).toBe('openai/gpt-4o-mini-tts')
    expect(e.pensar.ok && e.pensar.candidato.clave).toBe('local:ollama/llama3')   // pensar en local fue más rápido
  })
})
