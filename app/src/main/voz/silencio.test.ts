import { describe, expect, it } from 'vitest'
import { crearDetector, energiaDb, type EventoDetector } from './silencio'
import { HZ, mezcla, ruido, seguidas, silencio, trozos, voz } from './senales-prueba'

/** Pasa una señal por el detector en trozos de `n` muestras y cierra. */
function detectar(x: Float32Array, n = 320, o: { hablando?: boolean } = {}, opciones = {}): EventoDetector[] {
  const d = crearDetector(opciones)
  const ev = trozos(x, n).flatMap((t) => d.empujar(t, o))
  return [...ev, ...d.cerrar()]
}
const frases = (ev: EventoDetector[]) => ev.filter((e): e is Extract<EventoDetector, { tipo: 'termina' }> => e.tipo === 'termina')
const segundos = (e: { muestras: Float32Array }) => e.muestras.length / HZ

describe('la energía', () => {
  it('un tono a toda escala está cerca de -3 dB; el silencio, muy abajo; el ruido, donde se pidió', () => {
    const tono = Float32Array.from({ length: 1600 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / HZ))
    expect(energiaDb(tono)).toBeCloseTo(-3, 0)
    expect(energiaDb(silencio(0.1))).toBeLessThan(-150)
    expect(energiaDb(ruido(1, -45))).toBeCloseTo(-45, 0)
  })
})

describe('el fin de frase por silencio', () => {
  it('el silencio no es una frase', () => {
    expect(detectar(silencio(3))).toEqual([])
  })

  it('el ruido bajo de una habitación tampoco, aunque pase del mínimo absoluto (el umbral se adapta al fondo)', () => {
    // -42 dBFS está por encima del mínimo absoluto (-48): sin el ruido de fondo medido, sería «voz» todo el rato
    expect(detectar(ruido(4, -42))).toEqual([])
  })

  it('una frase y 1 s de silencio: empieza y termina una vez, con la frase entera y sin el silencio del final', () => {
    const ev = detectar(seguidas(silencio(0.5), voz(1.2), silencio(1)))
    expect(ev.map((e) => e.tipo)).toEqual(['empieza', 'termina'])
    expect(ev[0].ms).toBeGreaterThanOrEqual(480)
    expect(ev[0].ms).toBeLessThanOrEqual(540)
    const f = frases(ev)[0]
    expect(f.motivo).toBe('silencio')
    expect(f.ms).toBeGreaterThanOrEqual(1700 + 700)   // termina tras 700 ms de silencio, no antes
    expect(f.ms).toBeLessThanOrEqual(1700 + 760)
    // 1,2 s de voz, más el poco de antes (200 ms) y de cola (100 ms): nunca el segundo de silencio
    expect(segundos(f)).toBeGreaterThan(1.2)
    expect(segundos(f)).toBeLessThan(1.6)
  })

  it('una pausa para respirar (300 ms) no parte la frase; un silencio largo (1 s), sí', () => {
    expect(frases(detectar(seguidas(voz(0.8), silencio(0.3), voz(0.8), silencio(1))))).toHaveLength(1)
    expect(frases(detectar(seguidas(voz(0.8), silencio(1), voz(0.8), silencio(1))))).toHaveLength(2)
  })

  it('un golpe de 60 ms no es una frase', () => {
    expect(detectar(seguidas(silencio(0.5), voz(0.06, 0.8), silencio(1.5)))).toEqual([])
  })

  it('con ruido de fondo, la voz encima se oye y se corta en su silencio (que es el ruido)', () => {
    const fondo = ruido(5, -42)
    const ev = detectar(mezcla(seguidas(silencio(1.5), voz(1.2), silencio(2.3)), fondo))
    expect(ev.map((e) => e.tipo)).toEqual(['empieza', 'termina'])
    expect(segundos(frases(ev)[0])).toBeLessThan(1.7)
  })

  it('da lo mismo el tamaño de los trozos que llegan del micro', () => {
    const x = seguidas(silencio(0.4), voz(0.9), silencio(1), voz(0.5), silencio(1))
    const resumen = (ev: EventoDetector[]) => ev.map((e) => (e.tipo === 'termina' ? `${e.tipo}@${e.ms}:${e.muestras.length}` : `${e.tipo}@${e.ms}`))
    const base = resumen(detectar(x, 320))
    expect(base).toHaveLength(4)
    expect(resumen(detectar(x, 37))).toEqual(base)
    expect(resumen(detectar(x, 4096))).toEqual(base)
    expect(resumen(detectar(x, x.length))).toEqual(base)
  })

  it('una frase que no acaba nunca se corta en el máximo, y al cerrar el audio se entrega lo que hubiera', () => {
    const largo = frases(detectar(voz(3), 320, {}, { maxFraseMs: 1_000 }))
    expect(largo[0].motivo).toBe('largo')
    expect(segundos(largo[0])).toBeCloseTo(1, 1)
    const d = crearDetector()
    d.empujar(voz(0.6))
    expect(d.enFrase()).toBe(true)
    const [cierre] = d.cerrar()
    expect(cierre).toMatchObject({ tipo: 'termina', motivo: 'cierre' })
  })

  it('mientras Esme habla, cortarla exige más voz: 200 ms bastan para empezar, pero no para hablarle encima', () => {
    const corta = seguidas(silencio(0.5), voz(0.2), silencio(1))
    expect(detectar(corta).map((e) => e.tipo)).toEqual(['empieza', 'termina'])
    expect(detectar(corta, 320, { hablando: true })).toEqual([])
    expect(detectar(seguidas(silencio(0.5), voz(0.5), silencio(1)), 320, { hablando: true }).map((e) => e.tipo)).toEqual(['empieza', 'termina'])
  })
})
