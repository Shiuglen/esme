import { describe, expect, it } from 'vitest'
import { preferidoDe } from './preferido'

const t = (motor: string, estado = 'lista') => ({ motor, estado })
const m = (id: string, instalado = true) => ({ id, instalado })

describe('a qué agente va un encargo sin elegir', () => {
  it('al que más tareas dejó listas', () => {
    expect(preferidoDe([t('qwen'), t('gemini'), t('gemini')], [m('qwen'), m('gemini')])).toBe('gemini')
  })

  it('uno desinstalado no cuenta, por buena que sea su historia', () => {
    expect(preferidoDe([t('qwen'), t('qwen'), t('gemini')], [m('qwen', false), m('gemini')])).toBe('gemini')
    expect(preferidoDe([t('qwen'), t('qwen')], [m('qwen', false), m('gemini')])).toBe('gemini')
  })

  it('sin ningún motor instalado, nadie (aunque haya historia)', () => {
    expect(preferidoDe([t('qwen')], [m('qwen', false)])).toBeNull()
  })

  it('solo cuentan las tareas que acabaron listas', () => {
    expect(preferidoDe([t('qwen', 'error'), t('qwen', 'error'), t('gemini')], [m('qwen'), m('gemini')])).toBe('gemini')
  })
})
