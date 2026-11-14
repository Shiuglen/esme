import { describe, expect, it } from 'vitest'
import { esNo, esSi, normalizar, ordenHablada, pareceTarea } from './ordenes'

describe('las órdenes habladas', () => {
  it('se reconocen enteras, con acentos, signos y algo de cortesía alrededor', () => {
    expect(normalizar('¡Aplícalo, Esme!')).toBe('aplicalo esme')
    expect(ordenHablada('Aplícalo')).toEqual({ orden: 'aplicar' })
    expect(ordenHablada('vale, aplica los cambios en mi carpeta, por favor')).toEqual({ orden: 'aplicar' })
    expect(ordenHablada('Deshazlo.')).toEqual({ orden: 'deshacer' })
    expect(ordenHablada('¡Para!')).toEqual({ orden: 'parar' })
    expect(ordenHablada('para, para')).toEqual({ orden: 'parar' })
    expect(ordenHablada('Detén la tarea')).toEqual({ orden: 'parar' })
    expect(ordenHablada('Encárgalo')).toEqual({ orden: 'empezar' })
    expect(ordenHablada('hazlo como tarea')).toEqual({ orden: 'empezar' })
  })

  it('«encárgame que…» lleva su texto', () => {
    expect(ordenHablada('Encárgame que traduzca el README al inglés')).toEqual({ orden: 'empezar', texto: 'traduzca el README al inglés' })
    expect(ordenHablada('haz una tarea para revisar los tests')).toEqual({ orden: 'empezar', texto: 'revisar los tests' })
  })

  it('lo que solo se parece no es una orden: «para mañana…», «aplica la crema», «¿lo aplicaste?»', () => {
    expect(ordenHablada('para mañana necesito el informe')).toBeNull()
    expect(ordenHablada('aplica la crema solar')).toBeNull()
    expect(ordenHablada('¿lo aplicaste ya?')).toBeNull()
    expect(ordenHablada('no lo pares')).toBeNull()
    expect(ordenHablada('pera')).toBeNull()
  })
})

describe('el sí y el no', () => {
  it('la frase entera tiene que ser un sí', () => {
    for (const s of ['Sí', 'sí, hazlo', 'Vale.', 'adelante, por favor', 'de acuerdo', 'Confirmo']) expect(esSi(s), s).toBe(true)
    for (const s of ['sí, pero cambia el título', 'vale no', 'no', 'si quieres', 'aplícalo']) expect(esSi(s), s).toBe(false)
  })
  it('y el no', () => {
    for (const s of ['No', 'no, déjalo', 'mejor no', 'Cancela', 'para']) expect(esNo(s), s).toBe(true)
    expect(esNo('no sé qué decirte')).toBe(false)
  })
})

describe('¿parece una tarea?', () => {
  it('trabajo con verbo de trabajo al principio y algo de contenido', () => {
    expect(pareceTarea('Arregla el fallo del login en la app de Android')).toBe(true)
    expect(pareceTarea('¿Puedes escribir los tests del módulo de pagos?')).toBe(true)
    expect(pareceTarea('Oye, crea una página con los precios nuevos')).toBe(true)
  })
  it('una pregunta o algo corto se contesta aquí', () => {
    expect(pareceTarea('¿Qué tiempo hace mañana en Madrid?')).toBe(false)
    expect(pareceTarea('¿Cómo se arregla un fallo de memoria en Node?')).toBe(false)
    expect(pareceTarea('¿Revisaste el informe de ayer por la tarde?')).toBe(false)
    expect(pareceTarea('Arregla eso')).toBe(false)
    expect(pareceTarea('Cuéntame un chiste sobre programadores y gatos')).toBe(false)
  })
})
