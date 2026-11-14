// La tasa de error por palabras (WER): cuánto se parece lo que se oye en un audio a lo que se pidió decir. Es la prueba
// de la voz: Esme genera el audio, lo vuelve a transcribir (mejor con otro proveedor) y compara. Puro.
//
// Se normaliza antes de comparar, porque un oído correcto no escribe igual que el texto pedido: mayúsculas, tildes,
// signos y cifras («3» frente a «tres») no son errores de la voz. Lo que queda son palabras de más, de menos o cambiadas.

/** Por encima de este WER la voz no dice lo que se pidió: 1 palabra mal de cada 10 ya se nota al oírla. */
export const UMBRAL_WER = 0.1

const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece',
  'catorce', 'quince', 'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidos', 'veintitres',
  'veinticuatro', 'veinticinco', 'veintiseis', 'veintisiete', 'veintiocho', 'veintinueve']
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa']

/** Un entero de 0 a 100 en palabras (sin tildes, como queda tras normalizar). Más allá, se deja la cifra. */
export function numeroEnPalabras(n: number): string | null {
  if (!Number.isInteger(n) || n < 0 || n > 100) return null
  if (n === 100) return 'cien'
  if (n < 30) return UNIDADES[n]
  const d = Math.floor(n / 10), u = n % 10
  return u ? `${DECENAS[d]} y ${UNIDADES[u]}` : DECENAS[d]
}

/** Las palabras de un texto, normalizadas: minúsculas, sin tildes ni signos, y las cifras pequeñas en palabras. */
export function palabras(texto: string): string[] {
  const limpio = texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/(\d)[.,](\d)/g, '$1$2')   // 1.000 y 1,000 son la misma cifra
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
  const out: string[] = []
  for (const p of limpio.split(/\s+/)) {
    if (!p) continue
    const n = /^\d+$/.test(p) ? numeroEnPalabras(Number(p)) : null
    out.push(...(n ? n.split(' ') : [p]))
  }
  return out
}

export type Cuenta = { wer: number; sustituciones: number; borradas: number; insertadas: number; referencia: number }

/** El WER de `oido` frente a `pedido`: (cambiadas + que faltan + de más) / palabras pedidas, por distancia de edición. */
export function wer(pedido: string, oido: string): Cuenta {
  const r = palabras(pedido), h = palabras(oido)
  // d[i][j]: el coste mínimo de llevar r[0..i) a h[0..j), con de dónde viene para contar cada clase de error
  type Celda = { c: number; s: number; b: number; i: number }
  let prev: Celda[] = Array.from({ length: h.length + 1 }, (_, j) => ({ c: j, s: 0, b: 0, i: j }))
  for (let i = 1; i <= r.length; i++) {
    const fila: Celda[] = [{ c: i, s: 0, b: i, i: 0 }]
    for (let j = 1; j <= h.length; j++) {
      const igual = r[i - 1] === h[j - 1]
      const diag = prev[j - 1], arriba = prev[j], izq = fila[j - 1]
      const opciones: Celda[] = [
        { c: diag.c + (igual ? 0 : 1), s: diag.s + (igual ? 0 : 1), b: diag.b, i: diag.i },
        { c: arriba.c + 1, s: arriba.s, b: arriba.b + 1, i: arriba.i },
        { c: izq.c + 1, s: izq.s, b: izq.b, i: izq.i + 1 },
      ]
      fila.push(opciones.reduce((m, o) => (o.c < m.c ? o : m)))
    }
    prev = fila
  }
  const fin = prev[h.length]
  const referencia = r.length
  return { wer: referencia ? fin.c / referencia : (h.length ? 1 : 0), sustituciones: fin.s, borradas: fin.b, insertadas: fin.i, referencia }
}

/** ¿La voz dice lo pedido? WER ≤ UMBRAL_WER. */
export const vozCumple = (c: Cuenta): boolean => c.wer <= UMBRAL_WER
