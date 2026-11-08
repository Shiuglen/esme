// En Oficio, Ctrl+, y la paleta («Ir a › Ajustes») no hacían nada: hablaban en los lugares de la interfaz clásica.
import { describe, expect, it } from 'vitest'
import { destinoEnOficio, lugaresEnOficio, seccionAlAbrir } from './ir-oficio'

const conMemoria = [{ id: 'hoy' }, { id: 'mente', vista: 'esme.memoria' }, { id: 'escritos', vista: 'esme.tareas' }]

describe('ir a un lugar clásico estando en Oficio', () => {
  it('el Taller, la Tienda y los Ajustes son secciones de Esme', () => {
    expect(destinoEnOficio('taller', [])).toBe('__tarea')
    expect(destinoEnOficio('tienda', [])).toBe('__tienda')
    expect(destinoEnOficio('ajustes', [])).toBe('__ajustes')
  })

  it('la Memoria y los Proyectos, la sección de la plantilla que los muestra', () => {
    expect(destinoEnOficio('memoria', conMemoria)).toBe('mente')
    expect(destinoEnOficio('proyectos', [{ id: 'obras', vista: 'esme.proyectos' }])).toBe('obras')
  })

  it('si la plantilla no los trae, no hay adónde ir', () => {
    expect(destinoEnOficio('memoria', [{ id: 'hoy' }])).toBeNull()
    expect(destinoEnOficio('proyectos', conMemoria)).toBeNull()
  })

  it('lo que Oficio no tiene no se ofrece en la paleta', () => {
    expect(lugaresEnOficio(conMemoria)).toEqual(['taller', 'memoria', 'tienda', 'ajustes'])
    expect(lugaresEnOficio([])).toEqual(['taller', 'tienda', 'ajustes'])
  })
})

describe('abrir una tarea desde fuera de Oficio', () => {
  it('va al Taller si se pide revisar, aplicar o relevar; si no, a su documento', () => {
    expect(seccionAlAbrir({ taller: true })).toBe('__tarea')
    expect(seccionAlAbrir({})).toBe('__doc')
    expect(seccionAlAbrir({ taller: false })).toBe('__doc')
  })
})
