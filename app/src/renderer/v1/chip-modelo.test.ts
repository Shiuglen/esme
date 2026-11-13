import { describe, expect, it } from 'vitest'
import { modeloDe } from './ChipModelo'

const MODELOS = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [
  { id: 'default', nombre: 'El de tu plan' }, { id: 'opus', nombre: 'Opus' }, { id: 'sonnet', nombre: 'Sonnet' }, { id: 'haiku', nombre: 'Haiku' }] }
const escalera = (actual: string) => ({ id: 'escalera', nombre: 'Elección de modelo', actual, valores: [{ id: 'auto', nombre: 'Modelo automático' }, { id: 'fija', nombre: 'Modelo fijo' }] })

describe('el modelo de una conversación, junto a su caja', () => {
  it('en automático dice qué modelo eligió la escalera, y sin elegir ninguno solo «Automático»', () => {
    expect(modeloDe([{ ...MODELOS, actual: 'haiku' }, escalera('auto')])).toMatchObject({ etiqueta: 'Automático · Haiku', valor: 'auto', auto: true })
    expect(modeloDe([MODELOS, escalera('auto')])).toMatchObject({ etiqueta: 'Automático', valor: 'auto' })
  })
  it('con un modelo fijo dice cuál, y sin escalera no ofrece «Automático»', () => {
    expect(modeloDe([{ ...MODELOS, actual: 'opus' }, escalera('fija')])).toMatchObject({ etiqueta: 'Opus', valor: 'opus', auto: true })
    expect(modeloDe([{ ...MODELOS, actual: 'sonnet' }])).toMatchObject({ etiqueta: 'Sonnet', valor: 'sonnet', auto: false })
  })
  it('sin modelos que elegir no hay chip', () => {
    expect(modeloDe([])).toBeNull()
    expect(modeloDe([{ ...MODELOS, valores: [MODELOS.valores[0]] }])).toBeNull()
  })
})
