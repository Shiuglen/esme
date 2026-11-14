// Qué imagen es y cuánto mide, mirando sus primeros bytes: para incrustarla a su tamaño y para comprobar, al volver a
// abrir el documento, que lo incrustado es una imagen de verdad y no un fichero vacío o roto. Puro.

export type TipoImagen = 'png' | 'jpg' | 'gif' | 'bmp'

export function tipoImagen(b: Uint8Array): TipoImagen | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif'
  if (b.length > 26 && b[0] === 0x42 && b[1] === 0x4d) return 'bmp'
  return null
}

/** Ancho y alto en píxeles, o null si no se sabe leer. */
export function medidasImagen(b: Uint8Array): { ancho: number; alto: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  switch (tipoImagen(b)) {
    case 'png': return b.length >= 24 ? { ancho: v.getUint32(16), alto: v.getUint32(20) } : null
    case 'gif': return { ancho: v.getUint16(6, true), alto: v.getUint16(8, true) }
    case 'bmp': return { ancho: v.getInt32(18, true), alto: Math.abs(v.getInt32(22, true)) }
    case 'jpg': {
      let i = 2
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue }
        const m = b[i + 1]
        // SOF0..SOF15, salvo DHT (C4), JPG (C8) y DAC (CC)
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { alto: v.getUint16(i + 5), ancho: v.getUint16(i + 7) }
        i += 2 + v.getUint16(i + 2)
      }
      return null
    }
    default: return null
  }
}

/** Encaja (ancho, alto) en un máximo sin deformar. */
export function encajar(m: { ancho: number; alto: number }, max: { ancho: number; alto: number }): { ancho: number; alto: number } {
  const k = Math.min(1, max.ancho / m.ancho, max.alto / m.alto)
  return { ancho: Math.round(m.ancho * k), alto: Math.round(m.alto * k) }
}

/** Un PNG de 2×1 válido, para pruebas y para lo que haga falta sin leer disco. */
export const PNG_MINIMO = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DAwPAfAAcAAf9+CLHQAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0))
