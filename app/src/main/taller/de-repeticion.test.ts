import { describe, expect, it } from 'vitest'
import { plantillaDeRepeticion } from './de-repeticion'
import { huecosDe } from './huecos'

const rep = (encargos: string[]) => ({ titulo: 'Lo de siempre', veces: encargos.length, ejemplo: encargos[0], encargos, desde: '2026-10-01', hasta: '2026-10-20' })

describe('una repetición hecha plantilla: lo que cambia entre los encargos es el hueco', () => {
  it('lo común se queda y lo que cambia se vuelve un hueco con sus valores de pista', () => {
    const p = plantillaDeRepeticion(rep(['Revisa la PR 123 de esme y dime qué falla', 'Revisa la PR 456 de esme y dime qué falla', 'Revisa la PR 789 de esme y dime qué falla']))
    expect(p.encargo).toBe('Revisa la PR [lo que cambia: 123, 456, 789] de esme y dime qué falla')
    expect(huecosDe(p.encargo).map((h) => h.etiqueta)).toEqual(['lo que cambia: 123, 456, 789'])
  })
  it('varias zonas que cambian dan varios huecos', () => {
    const p = plantillaDeRepeticion(rep(['Traduce intro.md al inglés con cuidado', 'Traduce faq.md al francés con cuidado']))
    expect(p.encargo).toBe('Traduce [lo que cambia: intro.md, faq.md] al [lo que cambia: inglés, francés] con cuidado')
    expect(huecosDe(p.encargo)).toHaveLength(2)
  })
  it('las pistas no rompen el hueco: sin corchetes y cortas aunque los valores sean largos', () => {
    const largo = 'x'.repeat(80)
    const p = plantillaDeRepeticion(rep([`Mira [a] ${largo} hoy`, 'Mira [b] y hoy', 'Mira [c] z hoy', 'Mira [d] w hoy']))
    expect(huecosDe(p.encargo).every((h) => h.etiqueta.length <= 100)).toBe(true)
    expect(huecosDe(p.encargo).length).toBeGreaterThan(0)
  })
  it('si todos son iguales, la plantilla es el encargo tal cual', () => {
    expect(plantillaDeRepeticion(rep(['Pasa los tests', 'Pasa los tests', 'Pasa los tests'])).encargo).toBe('Pasa los tests')
  })
  it('si apenas se parecen, no se inventa: va el ejemplo tal cual', () => {
    const p = plantillaDeRepeticion(rep(['Arregla el login de la app', 'Escribe el README del proyecto nuevo', 'Sube las dependencias de golpe']))
    expect(p.encargo).toBe('Arregla el login de la app')
  })
  it('título, categoría y una descripción que dice cuántas veces y desde cuándo', () => {
    const p = plantillaDeRepeticion(rep(['Pasa los tests', 'Pasa los tests', 'Pasa los tests']))
    expect(p).toMatchObject({ titulo: 'Lo de siempre', categoria: 'Lo que repites', icono: 'Repeat' })
    expect(p.descripcion).toBe('Lo has encargado 3 veces, del 2026-10-01 al 2026-10-20.')
  })
  it('sin la lista de encargos, se trabaja con el ejemplo', () => {
    expect(plantillaDeRepeticion({ ...rep(['Pasa los tests']), encargos: [] }).encargo).toBe('Pasa los tests')
  })
})
