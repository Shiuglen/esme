import { describe, expect, it } from 'vitest'
import { anadir, latencias, medidaValida, percentil, proveedorDeTurno, resumir, type MedidaTurno } from './medida'

const turno = (c: Partial<MedidaTurno> = {}): MedidaTurno => ({
  ts: 1, oido: 'openai/gpt-4o-mini-transcribe', voz: 'openai/tts-1', pensar: 'openrouter/qwen/qwen3:free', oirMs: 300, pensarMs: 600, vozMs: 400,
  primerSonidoMs: 1300, segOidos: 3, segDichos: 9, costeOir: 0.00015, costeVoz: 0.002, costePensar: 0, cortado: false, ...c,
})

describe('el percentil', () => {
  it('por rango más cercano: el p90 de 1..10 es 9, el de 1..20 es 18; el p50 de un solo valor es él', () => {
    expect(percentil([5, 1, 3, 2, 4, 10, 9, 8, 7, 6], 90)).toBe(9)
    expect(percentil(Array.from({ length: 20 }, (_, i) => i + 1), 90)).toBe(18)
    expect(percentil([7], 50)).toBe(7)
    expect(percentil([], 90)).toBeNaN()
  })
})

describe('lo que se guarda de cada turno', () => {
  it('solo números y nombres de modelo: si llega texto o audio, no se guarda', () => {
    expect(medidaValida(turno())).toEqual(turno())
    expect(medidaValida({ ...turno(), texto: 'lo que dijiste' })).toEqual(turno())   // lo que sobra se cae
    expect(medidaValida({ ...turno(), oido: 'apunta mi contraseña 1234' })).toBeNull()
    expect(medidaValida({ ...turno(), pensar: 'hola qué tal' })).toBeNull()
    expect(medidaValida({ ...turno(), oirMs: '300' })).toBeNull()
    expect(medidaValida({ ...turno(), oirMs: -1 })).toBeNull()
    expect(medidaValida({ ...turno(), costePensar: Number.NaN })).toBeNull()
    expect(medidaValida({ ...turno(), cortado: 'no' })).toBeNull()
    expect(medidaValida([turno()])).toBeNull()
    expect(medidaValida({ ...turno(), pensar: null, pensarMs: null, primerSonidoMs: null })).not.toBeNull()
  })
  it('se queda con los últimos', () => {
    let l: MedidaTurno[] = []
    for (let i = 0; i < 5; i++) l = anadir(l, turno({ ts: i }), 3)
    expect(l.map((m) => m.ts)).toEqual([2, 3, 4])
  })
})

describe('el recibo de la voz por proveedor', () => {
  const lista = [
    ...[1000, 1200, 1400, 1600, 1800, 2000, 1100, 1300, 1500, 3000].map((ms) => turno({ primerSonidoMs: ms })),
    ...[2800, 3000, 2900].map((ms) => turno({ oido: 'local/whisper-local', voz: 'local/piper', pensar: 'local:ollama/llama3', primerSonidoMs: ms, costeOir: 0, costeVoz: 0, costePensar: 0 })),
    turno({ oido: 'local/whisper-local', voz: 'local/piper', pensar: null, pensarMs: null, primerSonidoMs: 200, costeOir: 0, costeVoz: 0, costePensar: 0 }),   // una orden: no cuenta para el tiempo
  ]

  it('media y p90 de cuánto tarda en sonar, por proveedor, el más rápido primero', () => {
    const r = resumir(lista)
    expect(r.proveedores.map((p) => p.proveedor)).toEqual(['openai', 'local'])
    expect(r.proveedores[0]).toMatchObject({ turnos: 10, mediaMs: 1590, p90Ms: 2000 })
    expect(r.proveedores[1]).toMatchObject({ turnos: 4, mediaMs: 2900, p90Ms: 3000, costeMinuto: 0 })
  })

  it('el coste por minuto de conversación (tu voz y la suya)', () => {
    // por turno: 0,00015 + 0,002 + 0 = 0,00215 $ en 12 s → 0,01075 $ el minuto
    expect(resumir(lista).proveedores[0].costeMinuto).toBeCloseTo(0.01075, 3)
    const sinPrecio = resumir([turno(), turno({ costePensar: null })]).proveedores[0]
    expect(sinPrecio).toMatchObject({ turnosSinPrecio: 1 })
    expect(sinPrecio.costeMinuto).toBeCloseTo(0.01075, 3)   // se calcula con lo que se sabe, y dice cuántos faltan
  })

  it('la frase del recibo dice tiempos y precios medidos, y nombra lo local como tu ordenador', () => {
    const f = resumir(lista).frase
    expect(f).toContain('Te contesta en 1,6 s de media con OpenAI (p90 2,0 s, 10 turnos), y en 2,9 s de media en tu ordenador (p90 3,0 s, 4 turnos).')
    expect(f).toContain('El minuto de conversación cuesta 0,01 $ con OpenAI, y gratis en tu ordenador.')
    expect(resumir([]).frase).toMatch(/Aún no hay turnos medidos/)
  })

  it('si mezclas proveedores, el turno es de los dos', () => {
    expect(proveedorDeTurno({ oido: 'local/whisper-local', voz: 'openai/tts-1' })).toBe('local + openai')
  })

  it('por modelo y etapa, para elegir el más rápido', () => {
    const l = latencias(lista, 'oir')
    expect(l.get('openai/gpt-4o-mini-transcribe')).toMatchObject({ n: 10, mediaMs: 300 })
    expect(latencias(lista, 'pensar').has('local:ollama/llama3')).toBe(true)
    expect([...latencias(lista, 'pensar').keys()]).not.toContain(null)
  })
})
