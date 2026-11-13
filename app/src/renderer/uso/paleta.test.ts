// Las partes del peso se pintan sobre la superficie 2 de la piel (la fila abierta de «Adónde se fue»). Aquí se
// comprueba, en las pieles de la casa (styles/esme.css), que ninguna parte se pierde contra esa superficie y que
// no hay dos partes con el mismo color. La separación entre vecinos, con y sin daltonismo, la mide el validador
// de paletas (docs/resultados/2026-11-12-graficas.md); esto es la guardia que se queda en la suite.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contraste } from '../tinta/piel'
import { PARTES } from './vista'

const css = readFileSync(join(import.meta.dirname, '../styles/esme.css'), 'utf8')

/** oklch(L% C H) → #rrggbb, lo justo para medir contraste (las pieles nuevas se escriben en oklch). */
function deOklch(L: number, C: number, H: number): string {
  const h = (H * Math.PI) / 180, a = C * Math.cos(h), b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const lineal = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
  return `#${lineal.map((x) => Math.round(Math.min(1, Math.max(0, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)) * 255).toString(16).padStart(2, '0')).join('')}`
}

function valor(cuerpo: string, token: string): string | null {
  const v = new RegExp(`${token}:\\s*([^;]+);`).exec(cuerpo)?.[1].trim()
  if (!v) return null
  if (v.startsWith('#')) return v
  const o = /^oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)$/.exec(v)
  return o ? deOklch(Number(o[1]) / 100, Number(o[2]), Number(o[3])) : null
}

// cada bloque que define una piel entera (el que trae --atencion), con su nombre: «noche», «dia», «quartz dia»…
const PIELES = [...css.matchAll(/([^{}]+)\{([^{}]*--atencion:[^{}]*)\}/g)].map(([, selector, cuerpo]) => ({
  nombre: [...selector.matchAll(/data-(?:estilo|theme)="(\w+)"/g)].map((m) => m[1]).join(' '), cuerpo,
}))
const token = (color: string) => /^var\((--[\w-]+)\)$/.exec(color)?.[1] ?? ''

// Lo que se sabe y no se arregla aquí: de día, el paso 3 de la rampa del acento (guardar en caché) se queda en
// 2,81:1. Subirlo es cosa de la piel. Mientras, esa parte va siempre con su nombre al lado.
const MINIMO = 3, SABIDO: Record<string, number> = { 'dia/cache': 2.8 }

describe('las partes del peso, en las pieles de la casa', () => {
  it('hay pieles que mirar: las seis de la casa', () => {
    expect(PIELES.map((p) => p.nombre)).toEqual(['noche', 'dia', 'quartz noche', 'quartz dia', 'lime noche', 'lime dia'])
  })
  it('ninguna parte se pierde contra la superficie donde se pinta', () => {
    const flojas: string[] = []
    for (const p of PIELES) {
      const superficie = valor(p.cuerpo, '--superficie-2')
      expect(superficie, `${p.nombre}: sin superficie`).not.toBeNull()
      for (const parte of PARTES) {
        const color = valor(p.cuerpo, token(parte.color))
        expect(color, `${p.nombre}: ${parte.id} sin color (${parte.color})`).not.toBeNull()
        const c = contraste(color!, superficie!), pide = SABIDO[`${p.nombre}/${parte.id}`] ?? MINIMO
        if (c < pide) flojas.push(`${p.nombre}/${parte.id} ${c.toFixed(2)}:1`)
      }
    }
    expect(flojas).toEqual([])
  })
  it('lo sabido sigue siendo verdad: si la piel lo arregla, se quita de la lista', () => {
    for (const [clave] of Object.entries(SABIDO)) {
      const [nombre, id] = clave.split('/'), p = PIELES.find((x) => x.nombre === nombre)!, parte = PARTES.find((x) => x.id === id)!
      expect(contraste(valor(p.cuerpo, token(parte.color))!, valor(p.cuerpo, '--superficie-2')!)).toBeLessThan(MINIMO)
    }
  })
  it('cada parte tiene su propio color en cada piel', () => {
    for (const p of PIELES) {
      const colores = PARTES.map((x) => valor(p.cuerpo, token(x.color)))
      expect(new Set(colores).size, p.nombre).toBe(PARTES.length)
    }
  })
})
