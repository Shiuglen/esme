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

// «Revisar y aplicar» no hacía nada (8-nov): pedía a la app enfocar la tarea, que es lo mismo que «abrirla», y el
// documento se volvía a abrir encima del Taller.
describe('abrir una tarea desde Oficio', () => {
  it('abrirla lleva a su documento', () => {
    expect(seccionAlAbrir('t1', null)).toBe('__doc')
  })
  it('«Revisar y aplicar» lleva al Taller, no de vuelta al documento', () => {
    expect(seccionAlAbrir('t1', 't1')).toBe('__tarea')
  })
  it('si luego se abre otra tarea, vuelve a ser su documento', () => {
    expect(seccionAlAbrir('t2', 't1')).toBe('__doc')
  })
})
