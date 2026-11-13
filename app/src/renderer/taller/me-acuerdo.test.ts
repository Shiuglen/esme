import { describe, expect, it } from 'vitest'
import { meAcuerdo } from './me-acuerdo'

// P0-1 (esquema «Pides»): antes de contestar, Esme dice de qué se acuerda, con lo concreto y de cuándo es, no un número.
const AHORA = new Date(2026, 10, 9, 16, 0).getTime()   // 9-nov-2026, 16:00 hora local

describe('«Me acuerdo: …»', () => {
  it('dice el recuerdo más cercano, de cuándo es y cuántos más trae', () => {
    expect(meAcuerdo({ recuerdos: 3, primero: { texto: 'La web usa Next 15 y despliega en Vercel.', cuando: '2026-11-03T10:00:00', fuente: 'mcp' } }, AHORA))
      .toEqual({ texto: 'La web usa Next 15 y despliega en Vercel.', detalle: 'guardado el 3 de noviembre · y 2 más' })
  })
  it('lo que aprendió una tarea lo dice como suyo; hoy y ayer se dicen así', () => {
    expect(meAcuerdo({ recuerdos: 1, primero: { texto: 'Los burofax van firmados por Laura.', cuando: '2026-11-09T09:00:00', fuente: 'taller:k3j9x2ab:claude-code' } }, AHORA).detalle)
      .toBe('lo aprendí en una tarea hoy')
    expect(meAcuerdo({ recuerdos: 2, primero: { texto: 'Prefieres planes de cinco pasos.', cuando: '2026-11-08T22:00:00', fuente: 'mcp' } }, AHORA).detalle)
      .toBe('guardado ayer · y 1 más')
  })
  it('de otro año, con el año', () => {
    expect(meAcuerdo({ recuerdos: 1, primero: { texto: 'El servidor es el 101.', cuando: '2025-12-24T12:00:00Z', fuente: 'mcp' } }, AHORA).detalle)
      .toBe('guardado el 24 de diciembre de 2025')
  })
  it('un recuerdo largo se corta en una palabra, en una sola línea', () => {
    const largo = `Primera línea del recuerdo\n\n${'palabra '.repeat(40)}final`
    const r = meAcuerdo({ recuerdos: 1, primero: { texto: largo, cuando: '2026-11-03T10:00:00', fuente: 'mcp' } }, AHORA)
    expect(r.texto.length).toBeLessThanOrEqual(141)
    expect(r.texto).toMatch(/^Primera línea del recuerdo palabra .*palabra…$/)
  })
  it('sin el recuerdo concreto (tareas de antes, o la memoria de un equipo), dice cuántos', () => {
    expect(meAcuerdo({ recuerdos: 3 }, AHORA)).toEqual({ texto: '3 cosas tuyas sobre esto', detalle: null })
    expect(meAcuerdo({ recuerdos: 1 }, AHORA)).toEqual({ texto: '1 cosa tuya sobre esto', detalle: null })
  })
  it('una fecha que no se lee no se inventa', () => {
    expect(meAcuerdo({ recuerdos: 1, primero: { texto: 'Algo que sabías.', cuando: 'ayer por la tarde', fuente: 'mcp' } }, AHORA).detalle).toBeNull()
    expect(meAcuerdo({ recuerdos: 2, primero: { texto: 'Algo que sabías.', cuando: '', fuente: 'mcp' } }, AHORA).detalle).toBe('y 1 más')
  })
})
