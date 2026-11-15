import { wcagContrast } from 'culori'
import type { Adn, Tema } from './tipos.js'

export interface MedidaContraste {
  tema: Tema
  texto: string
  sobre: string
  razon: number
}

/** Contraste WCAG de cada par declarado en adn.json, en claro y en oscuro. */
export function medirContrastes(adn: Adn): MedidaContraste[] {
  const salida: MedidaContraste[] = []
  for (const tema of ['claro', 'oscuro'] as const) {
    const t = adn.escena.tokens[tema]
    for (const par of adn.escena.pares) {
      const a = t[par.texto]
      const b = t[par.sobre]
      if (!a || !b) throw new Error(`Falta el color ${par.texto} o ${par.sobre} en ${tema}`)
      salida.push({ tema, texto: par.texto, sobre: par.sobre, razon: Math.round(wcagContrast(a, b) * 100) / 100 })
    }
  }
  return salida
}

export function contrastesQueFallan(adn: Adn): MedidaContraste[] {
  return medirContrastes(adn).filter((m) => m.razon < adn.escena.contraste_minimo)
}
