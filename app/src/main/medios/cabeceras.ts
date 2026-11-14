// Lo que dicen los bytes de un fichero, sin creer a quien lo generó: si es una imagen o un audio de verdad, de qué
// formato y de qué tamaño. Es la parte mecánica del recibo (antes de que ninguna IA lo mire). Puro.

export type FormatoImagen = 'png' | 'jpeg' | 'webp' | 'gif'
export type InfoImagen = { formato: FormatoImagen; ancho: number; alto: number }

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1]
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8)
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3])
const u32le = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + ((b[i + 3] << 24) >>> 0)
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n))
const empieza = (b: Uint8Array, firma: number[]) => b.length >= firma.length && firma.every((x, i) => b[i] === x)

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** Formato y dimensiones de una imagen por su cabecera, o null si no es una imagen que se entienda (o está cortada). */
export function infoImagen(b: Uint8Array): InfoImagen | null {
  if (empieza(b, PNG)) {
    // la primera parte de un PNG es siempre IHDR, con el ancho y el alto
    if (b.length < 24 || ascii(b, 12, 4) !== 'IHDR') return null
    return conMedidas('png', u32be(b, 16), u32be(b, 20))
  }
  if (empieza(b, [0xff, 0xd8, 0xff])) return jpeg(b)
  if (b.length >= 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return webp(b)
  if (b.length >= 10 && (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a')) return conMedidas('gif', u16le(b, 6), u16le(b, 8))
  return null
}

const conMedidas = (formato: FormatoImagen, ancho: number, alto: number): InfoImagen | null =>
  ancho > 0 && alto > 0 ? { formato, ancho, alto } : null

// El tamaño de un JPEG va en su marca SOF (C0 a CF, menos C4, C8 y CC, que son otra cosa): se salta de segmento en segmento
function jpeg(b: Uint8Array): InfoImagen | null {
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null
    const marca = b[i + 1]
    if (marca === 0xff) { i++; continue }
    if (marca === 0xd8 || (marca >= 0xd0 && marca <= 0xd7) || marca === 0x01) { i += 2; continue }
    if (marca === 0xd9 || marca === 0xda) return null   // fin o datos sin haber visto el tamaño
    const largo = u16be(b, i + 2)
    if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) return conMedidas('jpeg', u16be(b, i + 7), u16be(b, i + 5))
    i += 2 + largo
  }
  return null
}

function webp(b: Uint8Array): InfoImagen | null {
  const tipo = ascii(b, 12, 4)
  if (tipo === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null
    return conMedidas('webp', u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff)
  }
  if (tipo === 'VP8L') {
    if (b[20] !== 0x2f) return null
    const v = u32le(b, 21)
    return conMedidas('webp', (v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1)
  }
  if (tipo === 'VP8X') return conMedidas('webp', u24le(b, 24) + 1, u24le(b, 27) + 1)
  return null
}

/** «16:9» → 16/9; «1024x768» → 1024/768. null si no se entiende. */
export function proporcionDe(s: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:x×]\s*(\d+(?:\.\d+)?)\s*$/i.exec(s)
  if (!m) return null
  const a = Number(m[1]), h = Number(m[2])
  return a > 0 && h > 0 ? a / h : null
}

/** Cuánto se puede apartar la proporción de la pedida: los proveedores redondean a múltiplos de 8, 16 o 64 píxeles. */
export const TOLERANCIA_PROPORCION = 0.03

export type Mecanica = { ok: boolean; frase: string; info: InfoImagen | null }

/** La comprobación mecánica de una imagen: que lo sea, y que tenga el tamaño exacto o la proporción pedidos. */
export function comprobarImagen(b: Uint8Array, pedido: { tamano?: string; proporcion?: string } = {}): Mecanica {
  const info = infoImagen(b)
  if (!info) return { ok: false, frase: 'El fichero no es una imagen PNG, JPEG, WebP ni GIF que se pueda leer (cabecera rota o cortada).', info: null }
  const medida = `${info.formato.toUpperCase()} de ${info.ancho}×${info.alto}`
  if (pedido.tamano) {
    const m = /^(\d+)x(\d+)$/i.exec(pedido.tamano.trim())
    if (m && (Number(m[1]) !== info.ancho || Number(m[2]) !== info.alto)) return { ok: false, frase: `Se pidió ${m[1]}×${m[2]} y llegó ${medida}.`, info }
  }
  if (pedido.proporcion) {
    const p = proporcionDe(pedido.proporcion)
    const real = info.ancho / info.alto
    if (p && Math.abs(real - p) / p > TOLERANCIA_PROPORCION) return { ok: false, frase: `Se pidió proporción ${pedido.proporcion} y llegó ${medida} (${real.toFixed(2)}).`, info }
  }
  return { ok: true, frase: `${medida}, como se pidió.`, info }
}

// ── Audio ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type FormatoAudio = 'wav' | 'mp3' | 'ogg' | 'flac' | 'aac' | 'pcm'

/** Formato de un audio por su cabecera, o null si no parece audio. */
export function formatoAudio(b: Uint8Array): FormatoAudio | null {
  if (b.length < 12) return null
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return 'wav'
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return 'mp3'   // sincronía de trama MPEG capa III
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'aac'   // ADTS
  if (ascii(b, 0, 4) === 'OggS') return 'ogg'
  if (ascii(b, 0, 4) === 'fLaC') return 'flac'
  return null
}

export type Wav = { muestreo: number; canales: number; bits: number; muestras: Float32Array; segundos: number }

/** Lee un WAV PCM (16 o 32 bits enteros, o 32 flotantes) y lo deja en mono. null si no se entiende. */
export function leerWav(b: Uint8Array): Wav | null {
  if (formatoAudio(b) !== 'wav') return null
  let i = 12, fmt: { codigo: number; canales: number; muestreo: number; bits: number } | null = null
  while (i + 8 <= b.length) {
    const id = ascii(b, i, 4), largo = u32le(b, i + 4), cuerpo = i + 8
    if (id === 'fmt ' && largo >= 16) fmt = { codigo: u16le(b, cuerpo), canales: u16le(b, cuerpo + 2), muestreo: u32le(b, cuerpo + 4), bits: u16le(b, cuerpo + 14) }
    if (id === 'data' && fmt) {
      const fin = Math.min(b.length, cuerpo + largo)
      const vista = new DataView(b.buffer, b.byteOffset + cuerpo, fin - cuerpo)
      const paso = fmt.bits / 8, porTrama = paso * fmt.canales
      if (!fmt.canales || !fmt.muestreo || ![16, 32].includes(fmt.bits)) return null
      const tramas = Math.floor(vista.byteLength / porTrama)
      const muestras = new Float32Array(tramas)
      const flotante = fmt.codigo === 3
      for (let t = 0; t < tramas; t++) {
        let s = 0
        for (let c = 0; c < fmt.canales; c++) {
          const o = t * porTrama + c * paso
          s += fmt.bits === 16 ? vista.getInt16(o, true) / 32768 : flotante ? vista.getFloat32(o, true) : vista.getInt32(o, true) / 2147483648
        }
        muestras[t] = s / fmt.canales
      }
      return { muestreo: fmt.muestreo, canales: fmt.canales, bits: fmt.bits, muestras, segundos: tramas / fmt.muestreo }
    }
    i = cuerpo + largo + (largo % 2)
  }
  return null
}

/** Cambia la frecuencia de muestreo por interpolación lineal: el oído de la memoria quiere 16 kHz. */
export function remuestrear(x: Float32Array, de: number, a: number): Float32Array {
  if (de === a) return x
  const n = Math.max(1, Math.round((x.length * a) / de))
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const pos = (i * de) / a, j = Math.floor(pos), f = pos - j
    out[i] = (x[j] ?? 0) * (1 - f) + (x[j + 1] ?? x[j] ?? 0) * f
  }
  return out
}
