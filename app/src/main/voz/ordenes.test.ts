import { describe, expect, it } from 'vitest'
import { esNo, esSi, normalizar, objetivoDe, ordenHablada, pareceTarea, type TareaVista } from './ordenes'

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

describe('a qué tarea se refiere la orden', () => {
  const t = (id: string, c: Partial<TareaVista>): TareaVista => ({ id, titulo: `Tarea ${id}`, estado: 'lista', inicio: 0, cambios: null, ...c })
  const lista = [
    t('a', { estado: 'lista', inicio: 1, cambios: { ficheros: 2 } }),
    t('b', { estado: 'lista', inicio: 3, cambios: { ficheros: 0 } }),   // sin cambios: nada que aplicar
    t('c', { estado: 'lista', inicio: 2, cambios: { ficheros: 1 }, aplicada: { modo: 'carpeta', cuando: 10 } }),
    t('d', { estado: 'trabajando', inicio: 5 }),
    t('e', { estado: 'lista', inicio: 4, cambios: { ficheros: 1 }, aplicada: { modo: 'rama', cuando: 20 } }),   // en una rama: no se deshace así
  ]
  it('aplicar: la última acabada con cambios sin aplicar; deshacer: la última aplicada en tu carpeta; parar: la que trabaja', () => {
    expect(objetivoDe(lista, 'aplicar')).toEqual({ id: 'a', titulo: 'Tarea a' })
    expect(objetivoDe(lista, 'deshacer')).toEqual({ id: 'c', titulo: 'Tarea c' })
    expect(objetivoDe(lista, 'parar')).toEqual({ id: 'd', titulo: 'Tarea d' })
    expect(objetivoDe([], 'aplicar')).toBeNull()
  })
})
