// Señales sintéticas para las pruebas de la voz (no es una prueba: lo importan las pruebas). A 16 kHz, de -1 a 1.
export const HZ = 16_000

/** Silencio digital. */
export const silencio = (s: number) => new Float32Array(Math.round(s * HZ))

/** Algo que suena como una frase: un tono con sílabas (la amplitud sube y baja 4 veces por segundo). */
export function voz(s: number, amplitud = 0.3, hz = 220): Float32Array {
  const x = new Float32Array(Math.round(s * HZ))
  for (let i = 0; i < x.length; i++) {
    const t = i / HZ
    const silabas = 0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t)
    x[i] = amplitud * silabas * Math.sin(2 * Math.PI * hz * t)
  }
  return x
}

/** Ruido blanco de esta energía (dBFS), con semilla: la misma prueba da siempre lo mismo. */
export function ruido(s: number, db: number, semilla = 7): Float32Array {
  const x = new Float32Array(Math.round(s * HZ))
  const rms = 10 ** (db / 20)
  const a = rms * Math.sqrt(3)   // un ruido uniforme en [-a, a] tiene rms a/√3
  let r = semilla
  for (let i = 0; i < x.length; i++) { r = (r * 1_103_515_245 + 12_345) % 2_147_483_648; x[i] = a * (2 * (r / 2_147_483_648) - 1) }
  return x
}

/** Pone unas señales una detrás de otra. */
export function seguidas(...partes: Float32Array[]): Float32Array {
  const out = new Float32Array(partes.reduce((a, p) => a + p.length, 0))
  let i = 0
  for (const p of partes) { out.set(p, i); i += p.length }
  return out
}

/** Suma dos señales (la segunda se repite o se corta a la longitud de la primera). */
export const mezcla = (a: Float32Array, b: Float32Array) => a.map((x, i) => x + b[i % b.length])

/** Parte una señal en trozos de este tamaño (como llegan del micro). */
export function trozos(x: Float32Array, n: number): Float32Array[] {
  const out: Float32Array[] = []
  for (let i = 0; i < x.length; i += n) out.push(x.slice(i, i + n))
  return out
}
