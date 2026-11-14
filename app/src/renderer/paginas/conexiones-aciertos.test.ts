import { describe, expect, it } from 'vitest'
import type { Conexion, Tarjeta } from '../../main/conexiones/componer'
import type { DeUnProveedor } from '../../main/taller/por-proveedor'
import { aciertoDicho, aciertosComparados, aciertosDe } from './conexiones-aciertos'

const a = (p: Partial<DeUnProveedor> = {}): DeUnProveedor => ({
  proveedor: 'claude', forma: 'suscripcion', tareas: 12, bien: 9, corregidas: 0, coste: 1.2, porBien: 0.1333,
  peso: 456_000, pesoPorBien: 38_000, ultima: 0, ...p,
})
const tarjeta = (id: string, nombre: string): Tarjeta => ({ id, nombre, conexiones: [], puertas: [], conectada: true })
const con = (via: Conexion['via'], forma: Conexion['forma'], c: string): Conexion => ({ via, forma, con: c, estado: 'lista' })
const CLAUDE = tarjeta('claude', 'Claude'), OPENROUTER = tarjeta('clave:openrouter', 'OpenRouter')

describe('lo de cada fila', () => {
  it('tu suscripción es la del proveedor; tu clave, la de su llavero, aunque sea del mismo proveedor', () => {
    const todos = [a(), a({ proveedor: 'clave:anthropic', forma: 'clave', tareas: 3 })]
    expect(aciertosDe(CLAUDE, con('programa', 'suscripcion', 'claude-code'), todos)?.tareas).toBe(12)
    expect(aciertosDe(CLAUDE, con('clave', 'clave', 'anthropic'), todos)?.tareas).toBe(3)
  })
  it('una clave sin ficha propia es su propia fila', () => {
    const todos = [a({ proveedor: 'clave:openrouter', forma: 'clave', tareas: 4 })]
    expect(aciertosDe(OPENROUTER, con('clave', 'clave', 'openrouter'), todos)?.tareas).toBe(4)
  })
  it('el nombre que da el motor propio se lee igual sin espacios ni mayúsculas que el id del llavero', () => {
    const todos = [a({ proveedor: 'clave:together ai', forma: 'clave', tareas: 2 })]
    expect(aciertosDe(tarjeta('clave:togetherai', 'Together AI'), con('clave', 'clave', 'togetherai'), todos)?.tareas).toBe(2)
  })
  it('la suscripción no se lleva lo de la clave, ni al revés', () => {
    expect(aciertosDe(CLAUDE, con('programa', 'suscripcion', 'claude-code'), [a({ proveedor: 'clave:anthropic', forma: 'clave' })])).toBeNull()
    expect(aciertosDe(CLAUDE, con('clave', 'clave', 'anthropic'), [a()])).toBeNull()
  })
  it('la cuenta gratis de un proveedor no se lleva lo de su suscripción', () => {
    expect(aciertosDe(tarjeta('gemini', 'Gemini'), con('programa', 'cuenta', 'gemini'), [a({ proveedor: 'gemini', forma: 'suscripcion' })])).toBeNull()
  })
  it('sin tareas juzgadas con ella, nada', () => {
    expect(aciertosDe(CLAUDE, con('programa', 'suscripcion', 'claude-code'), [])).toBeNull()
  })
})

describe('cómo se dice', () => {
  it('en corto, cuántas de cuántas', () => {
    expect(aciertoDicho(a()).corto).toBe('9 de 12')
    expect(aciertoDicho(a()).etiqueta).toBe('9 de 12 tareas salieron bien')
    expect(aciertoDicho(a({ tareas: 1, bien: 1 })).etiqueta).toBe('1 de 1 tarea salió bien')
  })
  it('la frase dice cuántas salieron bien de las que le diste', () => {
    expect(aciertoDicho(a()).frase).toBe('De las 12 tareas que le diste, 9 salieron bien.')
    expect(aciertoDicho(a({ bien: 1 })).frase).toBe('De las 12 tareas que le diste, 1 salió bien.')
    expect(aciertoDicho(a({ bien: 12 })).frase).toBe('Las 12 tareas que le diste salieron bien.')
    expect(aciertoDicho(a({ bien: 0 })).frase).toBe('Ninguna de las 12 tareas que le diste salió bien.')
    expect(aciertoDicho(a({ tareas: 1, bien: 1 })).frase).toBe('La tarea que le diste salió bien.')
    expect(aciertoDicho(a({ tareas: 1, bien: 0 })).frase).toBe('La tarea que le diste no salió bien.')
  })
  it('con tu clave, lo que te costó cada acierto en dinero, contando lo que costaron las que no', () => {
    expect(aciertoDicho(a({ forma: 'clave', porBien: 0.04 })).coste).toBe('Cada acierto te costó 0,04 $, contando lo que costaron las que no.')
    expect(aciertoDicho(a({ forma: 'clave', bien: 12, porBien: 0.04 })).coste).toBe('Cada acierto te costó 0,04 $.')
  })
  it('con tu plan no pagas por tarea: lo que gasta cada acierto de tu plan, en fichas', () => {
    expect(aciertoDicho(a()).coste).toBe('Cada acierto gastó unas 38 mil fichas de tu plan, contando lo que gastaron las que no.')
    expect(aciertoDicho(a({ forma: 'cuenta', bien: 12 })).coste).toBe('Cada acierto gastó unas 38 mil fichas de tu cuenta.')
  })
  it('con tu clave y sin precio conocido, también en fichas', () => {
    expect(aciertoDicho(a({ forma: 'clave', porBien: null, bien: 12 })).coste).toBe('Cada acierto gastó unas 38 mil fichas.')
  })
  it('sin ningún acierto no hay coste por acierto', () => {
    expect(aciertoDicho(a({ bien: 0, porBien: null, pesoPorBien: null })).coste).toBeNull()
  })
  it('dice en cuántas tuviste que corregirla', () => {
    expect(aciertoDicho(a()).corregidas).toBeNull()
    expect(aciertoDicho(a({ corregidas: 1 })).corregidas).toBe('En una tuviste que corregirla.')
    expect(aciertoDicho(a({ corregidas: 3 })).corregidas).toBe('En 3 tuviste que corregirla.')
  })
  it('avisa, con su color, cuando con bastantes tareas salen bien menos de la mitad', () => {
    expect(aciertoDicho(a({ tareas: 6, bien: 2 })).tono).toBe('atencion')
    expect(aciertoDicho(a({ tareas: 6, bien: 3 })).tono).toBe('normal')
    expect(aciertoDicho(a({ tareas: 2, bien: 0 })).tono).toBe('normal')
  })
  it('la barra va de 0 a 100', () => {
    expect(aciertoDicho(a()).tasa).toBe(75)
  })
})

describe('la comparación de arriba', () => {
  const fila = (t: Tarjeta, c: Conexion, hermanas = 0) => ({ t, c, hermanas })
  const SUS = con('programa', 'suscripcion', 'claude-code'), OR = con('clave', 'clave', 'openrouter')
  it('con dos o más que tienen tareas de sobra, cuántas salen bien con cada una, la que más acierta primero', () => {
    const todos = [a({ tareas: 10, bien: 6 }), a({ proveedor: 'clave:openrouter', forma: 'clave', tareas: 10, bien: 9 })]
    expect(aciertosComparados([fila(CLAUDE, SUS), fila(OPENROUTER, OR)], todos)).toBe('De tus tareas, salen bien 9 de cada 10 con OpenRouter y 6 de cada 10 con Claude.')
  })
  it('una racha corta con suerte no se pone delante de una bien probada', () => {
    const todos = [a({ tareas: 20, bien: 18 }), a({ proveedor: 'clave:openrouter', forma: 'clave', tareas: 5, bien: 5 })]
    expect(aciertosComparados([fila(CLAUDE, SUS), fila(OPENROUTER, OR)], todos)).toBe('De tus tareas, salen bien 9 de cada 10 con Claude y 10 de cada 10 con OpenRouter.')
  })
  it('con pocas tareas no se compara: no hay de dónde', () => {
    const todos = [a({ tareas: 10 }), a({ proveedor: 'clave:openrouter', forma: 'clave', tareas: 4, bien: 4 })]
    expect(aciertosComparados([fila(CLAUDE, SUS), fila(OPENROUTER, OR)], todos)).toBeNull()
  })
  it('las dos formas de un mismo proveedor se distinguen por su forma, como en una frase', () => {
    const todos = [a({ tareas: 10, bien: 8 }), a({ proveedor: 'clave:anthropic', forma: 'clave', tareas: 10, bien: 5 })]
    expect(aciertosComparados([fila(CLAUDE, SUS, 1), fila(CLAUDE, con('clave', 'clave', 'anthropic'), 1)], todos))
      .toBe('De tus tareas, salen bien 8 de cada 10 con tu suscripción de Claude y 5 de cada 10 con tu clave de Claude.')
  })
  it('como mucho tres', () => {
    const ids = ['a', 'b', 'c', 'd']
    const todos = ids.map((id, i) => a({ proveedor: `clave:${id}`, forma: 'clave', tareas: 10, bien: 9 - i }))
    const fs = ids.map((id) => fila(tarjeta(`clave:${id}`, id.toUpperCase()), con('clave', 'clave', id)))
    expect(aciertosComparados(fs, todos)).toBe('De tus tareas, salen bien 9 de cada 10 con A, 8 de cada 10 con B y 7 de cada 10 con C.')
  })
})
