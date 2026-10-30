// «Fósforo»: la interfaz hecha de caracteres. Unos koi de texto nadan alrededor de la caja donde escribes (el estanque
// de metalforge, G17, y los tiburones de stacked, G24) sin cruzarla nunca, y SOLO mientras Esme piensa: en reposo se
// quedan quietos, porque en reposo no se gasta nada. Puro salvo el pincel.
import { rio } from '../../tinta/azar'

export const RAMPA = ' .,:;-=+*%#@'
/** El carácter para una cobertura (0 vacío, 1 lleno): más tinta, carácter más denso. */
export const caracterDe = (c: number) => RAMPA[Math.min(RAMPA.length - 1, Math.max(0, Math.round(c * (RAMPA.length - 1))))]

export type Caja = { x: number; y: number; w: number; h: number }
export type Pez = { espina: [number, number][]; ancho: number; colores: string[] }

const PIELES_KOI = [['#ff6a2b', '#f4efe6'], ['#f4efe6', '#e63b2e'], ['#ffb02e', '#ff6a2b'], ['#e9e4da', '#2b2b2b']]

/** Dónde está la cabeza del pez `i` en el instante `t` (s): una órbita ovalada alrededor de la caja, con su propio ritmo,
 *  siempre por fuera de ella con margen. */
export function cabeza(i: number, t: number, caja: Caja, margen: number): [number, number] {
  const r = rio(i * 7919 + 3), fase = r() * Math.PI * 2, vel = (0.12 + r() * 0.08) * (r() < 0.5 ? 1 : -1)
  const cx = caja.x + caja.w / 2, cy = caja.y + caja.h / 2
  const rx = caja.w / 2 + margen + r() * margen * 1.6, ry = caja.h / 2 + margen + r() * margen * 1.6
  const a = fase + t * vel * Math.PI * 2, bamboleo = 1 + 0.06 * Math.sin(a * 3 + fase)
  return [cx + Math.cos(a) * rx * bamboleo, cy + Math.sin(a) * ry * bamboleo]
}

/** El cuerpo: la cabeza y los puntos por donde pasó hace un momento (la espina sigue su propio camino). */
export function pez(i: number, t: number, caja: Caja, margen: number, largo = 10, ancho = 26): Pez {
  const espina = Array.from({ length: largo }, (_, k) => cabeza(i, t - k * 0.03, caja, margen))
  return { espina, ancho, colores: PIELES_KOI[i % PIELES_KOI.length] }
}

export type Celda = { ch: string; color: string }

/** Rasteriza los peces en una rejilla de caracteres: cada celda mira cuánto la cubre un cuerpo (más ancho cerca de la
 *  cabeza, una cola en abanico) y elige su carácter y el color de la piel de ese pez (con manchas por la espina). */
export function rasterizar(peces: Pez[], columnas: number, filas: number, celdaW: number, celdaH: number): (Celda | null)[][] {
  const rejilla: (Celda | null)[][] = Array.from({ length: filas }, () => Array(columnas).fill(null))
  for (const p of peces) {
    const n = p.espina.length
    for (let k = 0; k < n; k++) {
      const [x, y] = p.espina[k], s = k / (n - 1)
      const grosor = k === n - 1 ? p.ancho * 0.9 : p.ancho * (s < 0.2 ? 0.55 + s * 2.2 : 1 - (s - 0.2) * 1.05)   // cabeza, panza, cola
      const c0 = Math.floor((x - grosor) / celdaW), c1 = Math.ceil((x + grosor) / celdaW)
      const f0 = Math.floor((y - grosor) / celdaH), f1 = Math.ceil((y + grosor) / celdaH)
      for (let f = Math.max(0, f0); f <= Math.min(filas - 1, f1); f++) for (let c = Math.max(0, c0); c <= Math.min(columnas - 1, c1); c++) {
        const d = Math.hypot((c + 0.5) * celdaW - x, (f + 0.5) * celdaH - y), cubre = 1 - d / Math.max(1, grosor)
        if (cubre <= 0) continue
        const actual = rejilla[f][c], ch = caracterDe(Math.min(1, cubre * 1.3))
        if (!actual || RAMPA.indexOf(ch) > RAMPA.indexOf(actual.ch)) rejilla[f][c] = { ch, color: p.colores[Math.floor(k / 3) % 2] }
      }
    }
  }
  return rejilla
}

/** Pinta el estanque: una trama de puntos muy tenue en todo el fondo y los peces encima. */
export function dibujarEstanque(ctx: CanvasRenderingContext2D, ancho: number, alto: number, o: { t: number; caja: Caja; tinta: string; fuente: string; peces?: number }): void {
  const cw = 9, ch = 15, cols = Math.ceil(ancho / cw), filas = Math.ceil(alto / ch)
  ctx.clearRect(0, 0, ancho, alto)
  ctx.font = `13px ${o.fuente}`; ctx.textBaseline = 'top'
  ctx.fillStyle = o.tinta; ctx.globalAlpha = 0.14
  for (let f = 0; f < filas; f += 2) for (let c = (f / 2) % 2; c < cols; c += 3) ctx.fillText('.', c * cw, f * ch)
  ctx.globalAlpha = 1
  const margen = Math.min(ancho, alto) * 0.07
  const peces = Array.from({ length: o.peces ?? 5 }, (_, i) => pez(i, o.t, o.caja, margen))
  rasterizar(peces, cols, filas, cw, ch).forEach((fila, f) => fila.forEach((celda, c) => {
    if (celda && celda.ch !== ' ') { ctx.fillStyle = celda.color; ctx.fillText(celda.ch, c * cw, f * ch) }
  }))
}

/** Los dígitos de matriz de puntos (5 × 7) de los relojes de Nothing (F102), por si la letra Doto no ha cargado. */
export const MATRIZ: Record<string, string[]> = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], 1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'], 3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], 5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'], 7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], 9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
}
