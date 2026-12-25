import { describe, expect, it } from 'vitest'
import { avisoMente, etiquetaMente, MENTE } from './estado-mente'

describe('el estado de la mente se dice de una sola manera, y sin prometer lo que no pasa', () => {
  it('viva no avisa de nada; despertando y apagada, cada una con su frase', () => {
    expect(avisoMente('viva')).toBeNull()
    expect(avisoMente('conectando')).toBe('La memoria se está cargando…')
    expect(avisoMente('apagado')).toBe('Memoria sin conexión. Si no vuelve en un minuto, cierra Esme y ábrela de nuevo. Tus recuerdos siguen guardados en tu ordenador.')
  })
  it('la etiqueta corta: recuerdos si está viva, el nombre del estado si no', () => {
    expect(etiquetaMente('viva', 1234)).toBe('1.234 recuerdos')
    expect(etiquetaMente('viva', null)).toBe('0 recuerdos')
    expect(etiquetaMente('conectando', null)).toBe('cargando')
    expect(etiquetaMente('apagado', 50)).toBe('sin conexión')
  })
  it('nada dice «enciéndela» ni que vuelve a conectar sola: no hay botón y no siempre lo reintenta', () => {
    const todo = JSON.stringify(MENTE).toLowerCase()
    for (const prohibido of ['enciénde', 'arráncalo', 'sola', 'cerebro', 'mente', 'equipo']) expect(todo).not.toContain(prohibido)
  })
})
