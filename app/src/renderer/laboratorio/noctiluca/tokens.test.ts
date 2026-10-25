import { describe, expect, it } from 'vitest'
import { contraste, hexDe, legible, NOCTILUCA, oklchARgb, PIELES_MUESTRA, rampa, revisar, vestir, type Tema } from './tokens'

const TEMAS: Tema[] = ['noche', 'dia']
/** sRGB → OKLab (la inversa), para comprobar la conversión desde fuera. */
function aOklab([r, g, b]: number[]) {
  const lin = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  const [R, G, B] = [r, g, b].map(lin)
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  const L_ = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: L_, h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 }
}
const L = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }

describe('Noctiluca: el color nace en OKLCH', () => {
  it('la conversión acierta en los puntos conocidos (blanco, negro y el rojo sRGB)', () => {
    expect(hexDe(oklchARgb(1, 0, 0))).toBe('#ffffff')
    expect(hexDe(oklchARgb(0, 0, 0))).toBe('#000000')
    const [r, g, b] = oklchARgb(0.62796, 0.25768, 29.2339)
    expect(r).toBeGreaterThanOrEqual(253); expect(g).toBeLessThanOrEqual(2); expect(b).toBeLessThanOrEqual(2)
  })
  it('lo que no cabe en la pantalla baja de croma, no se recorta: la luz y el tono se conservan', () => {
    for (const [l, h] of [[0.7, 150], [0.55, 290], [0.85, 100]]) {
      const lab = aOklab(oklchARgb(l, 0.4, h))   // cromas imposibles
      expect(Math.abs(lab.l - l)).toBeLessThan(0.01)
      expect(Math.abs(((lab.h - h + 540) % 360) - 180)).toBeLessThan(3)
    }
  })
  it('la rampa tiene 12 pasos y la luz sube (noche) o baja (día) sin saltos atrás', () => {
    for (const t of TEMAS) {
      const r = rampa(178, 0.13, t).map(L)
      expect(r).toHaveLength(12)
      for (let i = 1; i < 12; i++) expect(t === 'noche' ? r[i] > r[i - 1] : r[i] < r[i - 1]).toBe(true)
    }
  })
})

describe('una piel se lee siempre: AA en cada par, en las tres de muestra y los dos temas', () => {
  for (const p of PIELES_MUESTRA) for (const t of TEMAS) {
    it(`${p.nombre} · ${t}`, () => expect(revisar(vestir(p, t))).toEqual([]))
  }
  it('aunque la semilla sea mala (papel muy vivo, acento casi gris), los textos se corrigen hasta leerse', () => {
    const mala = { ...NOCTILUCA, semilla: { tono: 60, croma: 0.02, papelTono: 60, papelCroma: 0.09 } }
    for (const t of TEMAS) expect(revisar(vestir(mala, t))).toEqual([])
  })
  it('legible corrige lo que no se lee moviendo solo la luz, y para en cuanto se lee (el cambio mínimo)', () => {
    const hoja = '#101622'
    const x = legible(0.35, 0.1, 178, [hoja], 4.5, 1)   // de partida, casi invisible sobre la hoja de noche
    expect(contraste(x, hoja)).toBeGreaterThanOrEqual(4.5)
    expect(contraste(legible(0.35, 0.1, 178, [hoja], 4.5, 1), hoja)).toBeLessThan(4.9)
    const y = legible(0.9, 0.1, 178, ['#f7f6f2'], 4.5, -1)   // y de día, hacia la tinta
    expect(contraste(y, '#f7f6f2')).toBeGreaterThanOrEqual(4.5)
    expect(aOklab([1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16))).h).toBeCloseTo(178, -1)
  })
  it('revisar caza los pares que no se leen', () => {
    const v = vestir(NOCTILUCA, 'noche')
    expect(revisar({ ...v, '--sobre-acento': v['--acento'] })).toEqual([expect.stringMatching(/^--sobre-acento sobre --acento: 1\.00/)])
    expect(revisar({ ...v, '--saber-grafito': v['--linea'] }).join(' ')).toMatch(/--saber-grafito sobre --hoja/)
  })
  it('el grafito (lo que aún no se sabe) es más tenue que la tinta, pero no tanto como para no leerse', () => {
    for (const t of TEMAS) {
      const v = vestir(NOCTILUCA, t)
      expect(contraste(v['--saber-grafito'], v['--hoja'])).toBeLessThan(contraste(v['--saber-tinta'], v['--hoja']))
      expect(contraste(v['--saber-grafito'], v['--hoja'])).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('es determinista y habla el idioma de la app de hoy (sus roles siguen ahí)', () => {
    expect(vestir(NOCTILUCA, 'noche')).toEqual(vestir(NOCTILUCA, 'noche'))
    for (const k of ['--fondo', '--superficie-1', '--texto', '--texto-2', '--texto-3', '--acento', '--sobre-acento', '--luz', '--sello', '--peligro', '--forma-r1'])
      expect(vestir(NOCTILUCA, 'dia')[k]).toBeTruthy()
  })
  it('el significado no cambia de piel en piel: el sello es bermellón en todas', () => {
    const tonos = PIELES_MUESTRA.map((p) => vestir(p, 'noche')['--sello'])
    for (const s of tonos) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)); expect(r).toBeGreaterThan(g + 40); expect(r).toBeGreaterThan(b + 40) }
  })
})
