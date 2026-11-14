import { describe, expect, it } from 'vitest'
import { jpeg, png, txt, webpVP8, webpVP8L, webpVP8X, wav, le16 } from './falsos-prueba'
import { comprobarImagen, formatoAudio, infoImagen, leerWav, proporcionDe, remuestrear } from './cabeceras'

describe('cabeceras de imagen', () => {
  it('lee PNG, JPEG, WebP (las tres variantes) y GIF con sus medidas', () => {
    expect(infoImagen(png(1024, 768))).toEqual({ formato: 'png', ancho: 1024, alto: 768 })
    expect(infoImagen(jpeg(640, 480))).toEqual({ formato: 'jpeg', ancho: 640, alto: 480 })
    expect(infoImagen(webpVP8(300, 200))).toEqual({ formato: 'webp', ancho: 300, alto: 200 })
    expect(infoImagen(webpVP8L(1536, 1024))).toEqual({ formato: 'webp', ancho: 1536, alto: 1024 })
    expect(infoImagen(webpVP8X(4000, 3000))).toEqual({ formato: 'webp', ancho: 4000, alto: 3000 })
    expect(infoImagen(new Uint8Array([...txt('GIF89a'), ...le16(32), ...le16(16), 0, 0]))).toEqual({ formato: 'gif', ancho: 32, alto: 16 })
  })
  it('rechaza lo que no es imagen, lo cortado y lo de tamaño cero', () => {
    expect(infoImagen(new TextEncoder().encode('<html>no soy una imagen</html>'))).toBeNull()
    expect(infoImagen(png(10, 10).slice(0, 20))).toBeNull()
    expect(infoImagen(png(0, 10))).toBeNull()
    expect(infoImagen(jpeg(10, 10).slice(0, 12))).toBeNull()
    const sinIHDR = png(10, 10); sinIHDR[12] = 0x58
    expect(infoImagen(sinIHDR)).toBeNull()
    expect(infoImagen(new Uint8Array(0))).toBeNull()
  })
})

describe('comprobación mecánica', () => {
  it('pasa con el tamaño exacto y falla con otro', () => {
    expect(comprobarImagen(png(1024, 1024), { tamano: '1024x1024' }).ok).toBe(true)
    const r = comprobarImagen(png(1024, 768), { tamano: '1024x1024' })
    expect(r.ok).toBe(false)
    expect(r.frase).toMatch(/1024×1024.*1024×768/)
  })
  it('la proporción admite el redondeo del proveedor (3 %) y no más', () => {
    expect(comprobarImagen(png(1344, 768), { proporcion: '16:9' }).ok).toBe(true)   // 1,75 frente a 1,78
    expect(comprobarImagen(png(1024, 1024), { proporcion: '16:9' }).ok).toBe(false)
    expect(comprobarImagen(png(1280, 760), { proporcion: '16:9' }).ok).toBe(false)   // 1,684: un 5 % fuera
  })
  it('falla si no es una imagen', () => {
    expect(comprobarImagen(new Uint8Array([1, 2, 3])).ok).toBe(false)
  })
  it('proporcionDe entiende 16:9 y 1024x768', () => {
    expect(proporcionDe('16:9')).toBeCloseTo(16 / 9)
    expect(proporcionDe('1024x768')).toBeCloseTo(4 / 3)
    expect(proporcionDe('ancha')).toBeNull()
    expect(proporcionDe('0:9')).toBeNull()
  })
})

describe('audio', () => {
  it('reconoce WAV, MP3 (ID3 y trama), OGG y FLAC, y nada más', () => {
    expect(formatoAudio(wav([0, 0.5]))).toBe('wav')
    expect(formatoAudio(new Uint8Array([...txt('ID3'), 4, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('mp3')
    expect(formatoAudio(new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('mp3')
    expect(formatoAudio(new Uint8Array([...txt('OggS'), 0, 2, 0, 0, 0, 0, 0, 0]))).toBe('ogg')
    expect(formatoAudio(new Uint8Array([...txt('fLaC'), 0, 0, 0, 34, 0, 0, 0, 0]))).toBe('flac')
    expect(formatoAudio(new TextEncoder().encode('{"error":"cuota"}'))).toBeNull()
  })
  it('lee un WAV de 16 bits, salta partes que no son datos y mezcla a mono', () => {
    const w = leerWav(wav([0, 0.5, -0.5, 1], 22_050))!
    expect(w).toMatchObject({ muestreo: 22_050, canales: 1, bits: 16 })
    expect(Array.from(w.muestras).map((x) => Math.round(x * 100) / 100)).toEqual([0, 0.5, -0.5, 1])
    const estereo = leerWav(wav([0.5, -0.5, 1, 1], 16_000, 2))!
    expect(Array.from(estereo.muestras).map((x) => Math.round(x * 100) / 100)).toEqual([0, 1])
    expect(estereo.segundos).toBeCloseTo(2 / 16_000)
    expect(leerWav(new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull()
  })
  it('remuestrea a 16 kHz conservando la duración', () => {
    const x = new Float32Array(22_050).fill(0.25)
    const y = remuestrear(x, 22_050, 16_000)
    expect(y.length).toBe(16_000)
    expect(y[100]).toBeCloseTo(0.25)
    expect(remuestrear(x, 16_000, 16_000)).toBe(x)
  })
})
