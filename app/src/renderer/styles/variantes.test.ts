import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// La portada se apila en columna con la variante «estrecha». Tailwind v4 se queda solo con la PRIMERA consulta de una lista
// separada por comas: «(max-width: 1279px), (max-height: 819px)» dejaba fuera los portátiles de 768 de alto, y la portada se
// pisaba. La forma buena es la de Media Queries 4, con «or» (Chromium y Electron la entienden).
const css = readFileSync(new URL('./esme.css', import.meta.url), 'utf8')
const variante = (n: string) => css.match(new RegExp(`@custom-variant ${n} \\(@media ([^{;]+)\\);`))?.[1] ?? ''

describe('las variantes de la portada', () => {
  it('«estrecha» une ancho y alto con «or», nunca con una coma', () => {
    expect(variante('estrecha')).toBe('(max-width: 1279px) or (max-height: 819px)')
    expect(variante('estrecha')).not.toContain(',')
  })
  it('«ancha» es exactamente su contraria: no hay tamaño que caiga en las dos ni en ninguna', () => {
    expect(variante('ancha')).toBe('(min-width: 1280px) and (min-height: 820px)')
  })
})
