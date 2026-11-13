// Ficheros y modelos falsos para las pruebas de medios (no es una prueba: lo importan las pruebas).
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
export const le16 = (n: number) => [n & 255, (n >>> 8) & 255]
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255]
const le32 = (n: number) => [...le16(n & 0xffff), ...le16(n >>> 16)]
export const txt = (s: string) => [...s].map((c) => c.charCodeAt(0))

export const png = (w: number, h: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...txt('IHDR'), ...be32(w), ...be32(h), 8, 6, 0, 0, 0, 0, 0, 0, 0])
// SOI, un APP0 de relleno, un DHT (C4, que no es tamaño) y el SOF2 con alto y ancho
export const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc4, 0, 4, 0, 0,
  0xff, 0xc2, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0])
const riff = (tipo: string, cuerpo: number[]) => new Uint8Array([...txt('RIFF'), ...le32(4 + 8 + cuerpo.length), ...txt('WEBP'), ...txt(tipo), ...le32(cuerpo.length), ...cuerpo, ...Array(10).fill(0)])
export const webpVP8 = (w: number, h: number) => riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h)])
export const webpVP8L = (w: number, h: number) => { const v = ((w - 1) | ((h - 1) << 14)) >>> 0; return riff('VP8L', [0x2f, ...le32(v)]) }
export const webpVP8X = (w: number, h: number) => riff('VP8X', [0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)])

/** Un WAV PCM de 16 bits con estas muestras (de -1 a 1). */
export function wav(muestras: number[], muestreo = 16_000, canales = 1): Uint8Array {
  const datos = muestras.flatMap((s) => le16(Math.round(Math.max(-1, Math.min(1, s)) * 32767) & 0xffff))
  return new Uint8Array([...txt('RIFF'), ...le32(36 + datos.length), ...txt('WAVE'), ...txt('fmt '), ...le32(16), ...le16(1), ...le16(canales),
    ...le32(muestreo), ...le32(muestreo * 2 * canales), ...le16(2 * canales), ...le16(16), ...txt('LIST'), ...le32(3), 1, 2, 3, 0, ...txt('data'), ...le32(datos.length), ...datos])
}

