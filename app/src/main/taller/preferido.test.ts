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
  it('nunca uno que pide aprobación (el adaptador de Claude): ni por historia ni como primero instalado', () => {
    const adaptador = { id: 'claude', instalado: true, cumplimiento: 'requiere-aprobacion' }
    expect(preferidoDe([t('claude'), t('claude'), t('qwen')], [adaptador, m('qwen')])).toBe('qwen')
    expect(preferidoDe([], [adaptador, m('claude-code')])).toBe('claude-code')
    expect(preferidoDe([t('claude')], [adaptador])).toBe(null)
  })
})

// 8-nov (decidido con operador): con Claude Code dentro, la barra de Oficio mandó la tarea a OpenCode con un modelo gratis.
// La suscripción ya está pagada: va primero en todo lo que encarga sin elegir (Oficio, la bienvenida, el lanzador…).
describe('la suscripción va primero', () => {
  const ahora = 10 * 3600_000
  it('sin historia, Claude Code (tu suscripción) antes que el primero instalado', () => {
    expect(preferidoDe([], [m('opencode'), m('gemini'), m('claude-code')], ahora)).toBe('claude-code')
  })
  it('aunque otro motor tenga más tareas listas', () => {
    expect(preferidoDe([t('opencode'), t('opencode'), t('claude-code')], [m('opencode'), m('claude-code')], ahora)).toBe('claude-code')
  })
  it('no si se quedó sin salida hace poco (cuota o sesión): el relevo ya pasó a otro', () => {
    const sinCuota = { motor: 'claude-code', estado: 'error', error: 'Claude AI usage limit reached', inicio: ahora - 3600_000 }
    expect(preferidoDe([sinCuota, t('opencode')], [m('opencode'), m('claude-code')], ahora)).toBe('opencode')
    expect(preferidoDe([{ ...sinCuota, inicio: ahora - 7 * 3600_000 }, t('opencode')], [m('opencode'), m('claude-code')], ahora)).toBe('claude-code')
  })
  it('no si falla más de lo que acierta: lo aprendido manda', () => {
    const roto = { motor: 'claude-code', estado: 'error', error: 'Internal error', inicio: 0 }
    expect(preferidoDe([roto, roto, t('claude-code'), t('opencode'), t('opencode')], [m('opencode'), m('claude-code')], ahora)).toBe('opencode')
  })
  it('desinstalada, no cuenta', () => {
    expect(preferidoDe([], [m('opencode'), m('claude-code', false)], ahora)).toBe('opencode')
  })
})
