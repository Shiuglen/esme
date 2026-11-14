import { describe, expect, it } from 'vitest'
import { leerWav } from '../medios/cabeceras'
import { MAX_TROZO, pcmAWav, trozoValido } from './audio'
import { voz } from './senales-prueba'

describe('los trozos del micro', () => {
  it('flotantes a 16 kHz pasan tal cual; a 48 kHz, se bajan a 16 kHz', () => {
    expect(trozoValido(new Float32Array([0, 0.5, -0.5]))).toEqual(new Float32Array([0, 0.5, -0.5]))
    expect(trozoValido(new Float32Array(4800), 48_000)!.length).toBe(1600)
  })
  it('Int16 y ArrayBuffer de flotantes también valen', () => {
    expect(Array.from(trozoValido(new Int16Array([16384, -32768]))!)).toEqual([0.5, -1])
    expect(Array.from(trozoValido(new Float32Array([0.25]).buffer)!)).toEqual([0.25])
  })
  it('lo que no es audio, lo enorme, los NaN o un muestreo imposible no entran', () => {
    expect(trozoValido('hola')).toBeNull()
    expect(trozoValido([0.1, 0.2])).toBeNull()
    expect(trozoValido(new Float32Array([0, Number.NaN]))).toBeNull()
    expect(trozoValido(new Float32Array(MAX_TROZO + 1))).toBeNull()
    expect(trozoValido(new Float32Array(10), 7)).toBeNull()
    expect(trozoValido(new Uint8Array(3).buffer)).toBeNull()
  })
  it('lo que se sale de -1..1 se recorta', () => {
    expect(Array.from(trozoValido(new Float32Array([3, -3]))!)).toEqual([1, -1])
  })
})

describe('la frase en WAV', () => {
  it('se vuelve a leer igual (16 bits, mono, 16 kHz y su duración)', () => {
    const x = voz(0.5)
    const w = leerWav(pcmAWav(x))!
    expect(w).toMatchObject({ muestreo: 16_000, canales: 1, bits: 16 })
    expect(w.segundos).toBeCloseTo(0.5, 3)
    expect(w.muestras[100]).toBeCloseTo(x[100], 3)
  })
})
