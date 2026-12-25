import { describe, expect, it } from 'vitest'
import { cielo, cieloDelPaisaje, cordilleras, HORA_AZUL, horaDelPaisaje } from './paisaje'

const luz = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
const dist = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]))

describe('Ventanal: el cielo sigue tu hora', () => {
  it('a mediodía el cielo es claro y hay sol; a medianoche es oscuro, hay luna y es de noche', () => {
    const dia = cielo(13), noche = cielo(0)
    expect(luz(dia.arriba)).toBeGreaterThan(luz(noche.arriba) + 60)
    expect(dia.astro.sol).toBe(true); expect(noche.astro.sol).toBe(false)
    expect(dia.noche).toBe(0); expect(noche.noche).toBe(1)
  })
  it('el día da la vuelta sin saltos: las 24 son las 0, y cada media hora cambia poco', () => {
    expect(cielo(24)).toEqual(cielo(0))
    for (let h = 0; h < 24; h += 0.5) expect(dist(cielo(h).arriba, cielo(h + 0.5).arriba)).toBeLessThan(70)
  })
  it('el sol sale por un lado y se pone por el otro, más alto al mediodía', () => {
    expect(cielo(7).astro.x).toBeLessThan(cielo(17).astro.x)
    expect(cielo(12.3).astro.y).toBeLessThan(cielo(7).astro.y)   // y crece hacia abajo
    for (let h = 0; h < 24; h++) { const a = cielo(h).astro; expect(a.x).toBeGreaterThanOrEqual(0.1); expect(a.x).toBeLessThanOrEqual(0.9) }
  })
  it('al atardecer el horizonte se calienta (más rojo que azul)', () => {
    const t = cielo(19).horizonte
    expect(t[0]).toBeGreaterThan(t[2] + 80)
  })
})

describe('Ventanal: las cordilleras', () => {
  const c = cielo(10)
  it('cuatro capas, cumbres dentro del cielo, y siempre las mismas para la misma semilla', () => {
    const capas = cordilleras(7, 800, 500, c)
    expect(capas).toHaveLength(4)
    for (const k of capas) for (const y of k.alturas) { expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(500) }
    expect(cordilleras(7, 800, 500, c)).toEqual(capas)
    expect(cordilleras(8, 800, 500, c)).not.toEqual(capas)
  })
  it('perspectiva aérea: la capa más lejana se parece más al horizonte que la más cercana, y está más arriba', () => {
    const [lejos, , , cerca] = cordilleras(3, 800, 500, c)
    expect(dist(lejos.color, c.horizonte)).toBeLessThan(dist(cerca.color, c.horizonte))
    const media = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
    expect(media(lejos.alturas)).toBeLessThan(media(cerca.alturas))
  })
})

describe('Ventanal en la app: qué hora pinta el mundo', () => {
  const a = (h: number, m = 0) => new Date(2026, 9, 30, h, m)
  it('si tu hora y el tema coinciden, el mundo sigue tu hora real (redondeada al cuarto de hora)', () => {
    expect(horaDelPaisaje('dia', a(10, 7))).toBe(10)
    expect(horaDelPaisaje('dia', a(16, 52))).toBe(16.75)
    expect(horaDelPaisaje('noche', a(23, 20))).toBe(23.25)
    expect(horaDelPaisaje('noche', a(2, 0))).toBe(2)
  })
  it('el tema manda: de día siempre hay sol y de noche nunca, aunque tu reloj diga otra cosa', () => {
    for (let h = 0; h < 24; h += 0.25) {
      const f = a(Math.floor(h), Math.round((h % 1) * 60))
      expect(cielo(horaDelPaisaje('dia', f)).astro.sol).toBe(true)
      expect(cielo(horaDelPaisaje('noche', f)).astro.sol).toBe(false)
    }
  })
  it('solo cambia cada cuarto de hora: dentro del mismo cuarto, el mismo mundo (no se repinta)', () => {
    expect(horaDelPaisaje('dia', a(11, 1))).toBe(horaDelPaisaje('dia', a(11, 14)))
    expect(horaDelPaisaje('dia', a(11, 16))).not.toBe(horaDelPaisaje('dia', a(11, 14)))
  })
})

describe('la hora azul de Esme Dev', () => {
  it('es azul de verdad: el azul manda arriba y en el horizonte, sin el calor del atardecer', () => {
    for (const c of [HORA_AZUL.arriba, HORA_AZUL.horizonte]) {
      expect(c[2]).toBeGreaterThan(c[0] + 40)
      expect(c[2]).toBeGreaterThan(c[1] + 20)
    }
    const atardecer = cielo(19)
    expect(HORA_AZUL.horizonte[2] - HORA_AZUL.horizonte[0]).toBeGreaterThan(atardecer.horizonte[2] - atardecer.horizonte[0] + 100)
  })
  it('el sol ya se puso y salen las primeras estrellas: ni día ni noche cerrada', () => {
    expect(HORA_AZUL.astro.sol).toBe(false)
    expect(HORA_AZUL.noche).toBeGreaterThan(0.25)
    expect(HORA_AZUL.noche).toBeLessThan(0.75)
  })
  it('no sigue al reloj ni al tema: a cualquier hora y con cualquier tema, el mismo cielo', () => {
    const horas = [0, 6, 9.25, 13, 19, 23.75]
    for (const tema of ['dia', 'noche'] as const) {
      for (const h of horas) {
        const hora = horaDelPaisaje(tema, new Date(2026, 9, 31, Math.floor(h), (h % 1) * 60))
        expect(cieloDelPaisaje({ hora, horaAzul: true })).toEqual(HORA_AZUL)
      }
    }
    expect(cieloDelPaisaje({ hora: 13, horaAzul: false })).toEqual(cielo(13))
  })
})
