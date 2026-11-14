// El audio que entra y sale de la voz: los trozos del micro (de la ventana, por IPC) se validan y se pasan a 16 kHz
// mono, y la frase oída se envuelve en un WAV para el oído (los de la nube y el local lo leen). Puro.
import { remuestrear } from '../medios/cabeceras'

/** La voz trabaja a 16 kHz: es lo que quiere el oído local y sobra para el habla. */
export const MUESTREO = 16_000
/** Un trozo del micro no pasa de 10 s (a 48 kHz): más es un error de la ventana o alguien abusando del canal. */
export const MAX_TROZO = 48_000 * 10

/** Un trozo PCM de la ventana, a flotantes de -1 a 1 y a 16 kHz. Acepta Float32Array (lo que da Web Audio), Int16Array
 *  o un ArrayBuffer de flotantes. null si no vale (tipo raro, muy largo, muestreo imposible o valores que no son números). */
export function trozoValido(x: unknown, muestreo: unknown = MUESTREO): Float32Array | null {
  const hz = typeof muestreo === 'number' && Number.isInteger(muestreo) && muestreo >= 8_000 && muestreo <= 192_000 ? muestreo : null
  if (!hz) return null
  let f: Float32Array
  if (x instanceof Float32Array) f = x
  else if (x instanceof Int16Array) f = Float32Array.from(x, (v) => v / 32768)
  else if (x instanceof ArrayBuffer && x.byteLength % 4 === 0) f = new Float32Array(x)
  else return null
  if (f.length > MAX_TROZO) return null
  for (let i = 0; i < f.length; i++) if (!Number.isFinite(f[i])) return null
  const limpio = Float32Array.from(f, (v) => Math.max(-1, Math.min(1, v)))
  return remuestrear(limpio, hz, MUESTREO)
}

/** Un WAV PCM de 16 bits mono con estas muestras. */
export function pcmAWav(muestras: Float32Array, muestreo = MUESTREO): Uint8Array {
  const datos = muestras.length * 2
  const b = new Uint8Array(44 + datos)
  const v = new DataView(b.buffer)
  const ascii = (i: number, s: string) => { for (let k = 0; k < s.length; k++) b[i + k] = s.charCodeAt(k) }
  ascii(0, 'RIFF'); v.setUint32(4, 36 + datos, true); ascii(8, 'WAVE')
  ascii(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, muestreo, true); v.setUint32(28, muestreo * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  ascii(36, 'data'); v.setUint32(40, datos, true)
  for (let i = 0; i < muestras.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, muestras[i])) * 32767), true)
  return b
}
