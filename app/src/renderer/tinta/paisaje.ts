// «Ventanal»: el mundo detrás de la ventana. Un paisaje pintado (cielo según tu hora, sol o luna, cordilleras con
// perspectiva aérea, agua que refleja) que se dibuja UNA vez: en reposo no cuesta nada. La geometría es pura y se prueba;
// el pincel (dibujarPaisaje) solo la pinta.
import { deHex, fractal, mezcla, rgb, rio } from './azar'

type Parada = { h: number; arriba: string; horizonte: string; luz: string }
// El cielo de un día entero, por paradas: entre dos, se mezcla.
const DIA: Parada[] = [
  { h: 0, arriba: '#070b1f', horizonte: '#1a2350', luz: '#c9d4ff' },
  { h: 5, arriba: '#141b47', horizonte: '#a76a8f', luz: '#ffd2b8' },
  { h: 6.5, arriba: '#4a6fc7', horizonte: '#f6ae86', luz: '#ffe3a8' },
  { h: 9, arriba: '#4f8fe0', horizonte: '#cfe5f4', luz: '#fff6dc' },
  { h: 13, arriba: '#3f86dc', horizonte: '#c4e2f4', luz: '#ffffff' },
  { h: 17, arriba: '#5d86d2', horizonte: '#f2d3a3', luz: '#fff0c8' },
  { h: 19, arriba: '#33489a', horizonte: '#ff925c', luz: '#ffd08a' },
  { h: 20.5, arriba: '#18225a', horizonte: '#6f4a8c', luz: '#e8c8ff' },
  { h: 22, arriba: '#0a0f2a', horizonte: '#222b5c', luz: '#c9d4ff' },
  { h: 24, arriba: '#070b1f', horizonte: '#1a2350', luz: '#c9d4ff' },
]

/** La hora que pinta el mundo de la app: tu hora real si casa con el tema, y si no, la del tema (de día siempre hay sol;
 *  de noche, nunca). Va por cuartos de hora: el mundo solo se repinta cuando cambia de cuarto. */
export function horaDelPaisaje(tema: 'dia' | 'noche', ahora: Date): number {
  const h = Math.floor((ahora.getHours() + ahora.getMinutes() / 60) * 4) / 4
  if (tema === 'dia') return h >= 6.5 && h <= 18.5 ? h : h < 6.5 ? 9 : 17
  return h >= 19 || h < 5.5 ? h : 21.5
}

export type Cielo = { arriba: number[]; horizonte: number[]; luz: number[]; astro: { x: number; y: number; sol: boolean }; noche: number }

/** El cielo a una hora (0–24): sus dos colores, la luz, dónde está el astro (en 0–1 del ancho y del alto del cielo) y
 *  cuánto es de noche (0 pleno día, 1 noche cerrada). */
export function cielo(hora: number): Cielo {
  const h = ((hora % 24) + 24) % 24
  const k = DIA.findIndex((p, i) => i < DIA.length - 1 && h >= p.h && h < DIA[i + 1].h)
  const a = DIA[k], b = DIA[k + 1], t = (h - a.h) / (b.h - a.h)
  const sol = h >= 6 && h <= 18.6
  // el sol hace un arco de 6 a 18,6; la luna, el resto de la noche
  const fase = sol ? (h - 6) / 12.6 : (((h - 18.6 + 24) % 24) / 11.4)
  const astro = { x: 0.1 + 0.8 * fase, y: 0.92 - 0.75 * Math.sin(Math.PI * fase), sol }
  const noche = h < 5 || h > 21 ? 1 : h < 7 ? (7 - h) / 2 : h > 19 ? (h - 19) / 2 : 0
  return { arriba: mezcla(deHex(a.arriba), deHex(b.arriba), t), horizonte: mezcla(deHex(a.horizonte), deHex(b.horizonte), t),
    luz: mezcla(deHex(a.luz), deHex(b.luz), t), astro, noche: Math.min(1, Math.max(0, noche)) }
}

/** La hora azul de Esme Dev: el rato en que el sol ya se ha puesto, el cielo es azul profundo y salen las primeras
 *  estrellas. Quieta: no sigue al reloj ni al tema, para que Esme Dev no se confunda nunca con tu Esme (que pinta tu hora). */
export const HORA_AZUL: Cielo = {
  arriba: deHex('#0a1745'), horizonte: deHex('#4a74c9'), luz: deHex('#d6e4ff'),
  astro: { x: 0.78, y: 0.32, sol: false }, noche: 0.45,
}

/** El cielo que se pinta: el de tu hora o, en Esme Dev, siempre la hora azul. */
export const cieloDelPaisaje = (o: { hora: number; horaAzul: boolean }): Cielo => (o.horaAzul ? HORA_AZUL : cielo(o.hora))

export type Capa = { alturas: number[]; color: number[] }

/** Cordilleras de lejos a cerca: cada capa es una línea de cumbres (una altura por columna, en px desde arriba) y su
 *  color, que se funde con el horizonte cuanto más lejos está (perspectiva aérea). */
export function cordilleras(semilla: number, ancho: number, alto: number, c: Cielo, n = 4, columnas = 320): Capa[] {
  const cerca = [24, 46, 38]
  return Array.from({ length: n }, (_, k) => {
    const f = fractal(semilla + k * 977, 6), bosque = fractal(semilla + k * 31 + 5, 3), lejos = 1 - k / (n - 1 || 1)
    const base = alto * (0.52 + 0.12 * k), amplitud = alto * (0.34 - 0.06 * k)
    // las cumbres lejanas son crestas suaves; las cercanas, laderas con bosque (un serrado fino que crece al acercarse)
    const alturas = Array.from({ length: columnas + 1 }, (_, i) => {
      const x = i / columnas, cumbre = f(x * (1.6 + k * 0.8) + k * 3.1) ** 1.35
      return Math.max(alto * 0.04, base - amplitud * cumbre - alto * 0.022 * (k / (n - 1 || 1)) * bosque(x * 38))
    })
    const tinte = mezcla(cerca, c.arriba, 0.25 + 0.2 * c.noche)
    return { alturas, color: mezcla(tinte, c.horizonte, 0.78 * lejos ** 1.3) }
  })
}

/** Nubes: manchas suaves deterministas por la semilla (x, y, radio en px, opacidad). */
export function nubes(semilla: number, ancho: number, alto: number, n = 7) {
  const r = rio(semilla + 31)
  return Array.from({ length: n }, () => ({ x: r() * ancho, y: alto * (0.08 + r() * 0.3), rx: ancho * (0.08 + r() * 0.16), ry: alto * (0.02 + r() * 0.035), a: 0.25 + r() * 0.35 }))
}

/** Pinta el paisaje en un lienzo. Se llama al montar y cuando cambia la hora (no en cada fotograma). */
export function dibujarPaisaje(ctx: CanvasRenderingContext2D, ancho: number, alto: number, o: { hora: number; semilla: number; horaAzul?: boolean }): void {
  const c = cieloDelPaisaje({ hora: o.hora, horaAzul: !!o.horaAzul }), horizonte = alto * 0.74
  const g = ctx.createLinearGradient(0, 0, 0, horizonte)
  g.addColorStop(0, rgb(c.arriba)); g.addColorStop(1, rgb(c.horizonte))
  ctx.fillStyle = g; ctx.fillRect(0, 0, ancho, alto)
  // estrellas de noche
  if (c.noche > 0.2) {
    const r = rio(o.semilla + 7)
    ctx.fillStyle = `rgba(255,255,255,${0.7 * c.noche})`
    for (let i = 0; i < 160; i++) { const x = r() * ancho, y = r() * horizonte * 0.7, s = r() < 0.08 ? 1.6 : 0.8; ctx.fillRect(x, y, s, s) }
  }
  // el astro con su halo
  const ax = c.astro.x * ancho, ay = c.astro.y * horizonte, ra = Math.max(ancho, alto) * (c.astro.sol ? 0.028 : 0.018)
  const halo = ctx.createRadialGradient(ax, ay, 0, ax, ay, ra * 9)
  halo.addColorStop(0, `rgba(${c.luz.map(Math.round).join(',')},0.55)`); halo.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = halo; ctx.fillRect(0, 0, ancho, alto)
  ctx.fillStyle = rgb(mezcla(c.luz, [255, 255, 255], 0.4)); ctx.beginPath(); ctx.arc(ax, ay, ra, 0, Math.PI * 2); ctx.fill()
  // nubes, teñidas por el horizonte
  for (const n of nubes(o.semilla, ancho, horizonte)) {
    ctx.fillStyle = `rgba(${mezcla(c.horizonte, [255, 255, 255], 0.55).map(Math.round).join(',')},${n.a * (1 - 0.5 * c.noche)})`
    ctx.beginPath(); ctx.ellipse(n.x, n.y, n.rx, n.ry, 0, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(n.x + n.rx * 0.45, n.y - n.ry * 0.6, n.rx * 0.55, n.ry * 1.1, 0, 0, Math.PI * 2); ctx.fill()
  }
  // cordilleras de lejos a cerca
  const capas = cordilleras(o.semilla, ancho, horizonte, c)
  for (const capa of capas) {
    ctx.fillStyle = rgb(capa.color); ctx.beginPath(); ctx.moveTo(0, alto)
    capa.alturas.forEach((y, i) => ctx.lineTo((i / (capa.alturas.length - 1)) * ancho, y))
    ctx.lineTo(ancho, alto); ctx.closePath(); ctx.fill()
  }
  // el agua: el cielo reflejado, más oscuro, con brillos horizontales bajo el astro
  const agua = ctx.createLinearGradient(0, horizonte, 0, alto)
  agua.addColorStop(0, rgb(mezcla(c.horizonte, [10, 20, 40], 0.35))); agua.addColorStop(1, rgb(mezcla(c.arriba, [5, 10, 20], 0.55)))
  ctx.fillStyle = agua; ctx.fillRect(0, horizonte, ancho, alto - horizonte)
  const r = rio(o.semilla + 13)
  ctx.fillStyle = `rgba(${c.luz.map(Math.round).join(',')},0.35)`
  for (let i = 0; i < 70; i++) {
    const y = horizonte + 4 + (r() ** 1.6) * (alto - horizonte), w = (ancho * 0.03 + r() * ancho * 0.06) * (1 - (y - horizonte) / (alto - horizonte) * 0.4)
    ctx.fillRect(ax - w / 2 + (r() - 0.5) * ancho * 0.08, y, w, 1.2)
  }
  // el grano del pincel: puntos tenues, fijos
  const p = rio(o.semilla + 99)
  for (let i = 0; i < (ancho * alto) / 90; i++) { ctx.fillStyle = p() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)'; ctx.fillRect(p() * ancho, p() * alto, 1, 1) }
}
