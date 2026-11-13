import { describe, expect, it } from 'vitest'
import { PROCESOS, TIPOS } from '../../main/fallos/nucleo'
import { queFallo, resumenFallos, vecesDe } from './fallos-textos'

const f = (huella: string) => ({ huella, proceso: 'principal' as const, tipo: 'excepcion' as const, mensaje: 'm', veces: 1, ultima: '', version: '0.2.0', enviado: false })

describe('las frases del informe de fallos', () => {
  it('cada proceso y cada tipo tienen su frase, sin palabras de dentro', () => {
    for (const proceso of PROCESOS) for (const tipo of TIPOS) {
      const frase = queFallo({ proceso, tipo })
      expect(frase.length).toBeGreaterThan(5)
      expect(frase).not.toMatch(/cerebro|principal|renderer|gpu|nativo/i)
    }
    expect(queFallo({ proceso: 'cerebro', tipo: 'salida' })).toBe('La memoria se cerró con un error')
    expect(queFallo({ proceso: 'principal', tipo: 'arranque' })).toBe('Esme no terminó de arrancar')
  })

  it('el resumen dice si hay algo esperando y si saldrá solo', () => {
    expect(resumenFallos({ fallos: [], pendientes: 0, modo: 'preguntar' })).toMatch(/Nada ha fallado/)
    expect(resumenFallos({ fallos: [f('a')], pendientes: 1, modo: 'preguntar' })).toBe('Un fallo sin enviar. No sale nada hasta que lo envíes.')
    expect(resumenFallos({ fallos: [f('a'), f('b')], pendientes: 2, modo: 'siempre' })).toMatch(/^2 fallos sin enviar: sale en cuanto/)
    expect(resumenFallos({ fallos: [f('a'), f('b')], pendientes: 0, modo: 'nunca' })).toBe('2 fallos apuntados, todos enviados.')
  })

  it('una vez, varias veces', () => {
    expect(vecesDe(1)).toBe('1 vez')
    expect(vecesDe(12)).toBe('12 veces')
  })
})
