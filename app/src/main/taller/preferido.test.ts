import { describe, expect, it } from 'vitest'
import type { Lectura } from '../conexiones/ventanas'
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

// 12-nov: lo que tu programa dice de tu plan también cuenta. Si Claude ya está pagando aparte (el uso extra) o se le
// acabó la ventana, el encargo va a otra de tus suscripciones con sitio antes que pagar.
describe('la suscripción con sitio va primero', () => {
  const H = 3_600_000, ahora = 100 * H
  const lectura = (usado: number, o: { agotada?: boolean; extra?: 'gastando'; fuente?: string; plan?: string } = {}): Lectura => ({
    fuente: o.fuente ?? 'Claude Code', leido: ahora - 60_000, ventanas: [{ clase: '5h', usado, renueva: ahora + H, agotada: !!o.agotada }],
    ...(o.extra ? { extra: o.extra } : {}), ...(o.plan ? { plan: o.plan } : {}),
  })
  const chatgpt = lectura(20, { fuente: 'Codex', plan: 'plus' })
  const planes = (de: Record<string, Lectura>) => (id: string) => de[id]
  const motores = [m('opencode'), m('codex'), m('claude-code')]
  it('Claude pagando aparte: a tu ChatGPT con sitio, aunque otro haya acertado más', () => {
    const tareas = [t('opencode'), t('opencode'), t('claude-code')]
    expect(preferidoDe(tareas, motores, ahora, planes({ 'claude-code': lectura(100, { extra: 'gastando' }), codex: chatgpt }))).toBe('codex')
  })
  it('Claude con la ventana acabada, igual', () => {
    expect(preferidoDe([], motores, ahora, planes({ 'claude-code': lectura(100, { agotada: true }), codex: chatgpt }))).toBe('codex')
  })
  it('Claude con sitio sigue primero, aunque ChatGPT también tenga', () => {
    expect(preferidoDe([], motores, ahora, planes({ 'claude-code': lectura(40), codex: chatgpt }))).toBe('claude-code')
  })
  it('sin otro plan con sitio, el que más acierta de los que no se sabe que estén sin sitio', () => {
    const tareas = [t('claude-code'), t('claude-code'), t('claude-code'), t('opencode'), t('opencode'), t('codex')]
    expect(preferidoDe(tareas, motores, ahora, planes({ 'claude-code': lectura(100, { extra: 'gastando' }) }))).toBe('opencode')
  })
  it('entre tus otros planes con sitio, el que más acierta contigo', () => {
    const gemini = lectura(10, { fuente: 'Gemini' })
    const tareas = [t('gemini'), t('gemini'), t('codex')]
    expect(preferidoDe(tareas, [...motores, m('gemini')], ahora, planes({ 'claude-code': lectura(100, { agotada: true }), codex: chatgpt, gemini }))).toBe('gemini')
  })
  it('tras cortarse por cuota, vuelve cuando su ventana se renueva, no a las 6 h', () => {
    const corte = { motor: 'claude-code', estado: 'error', error: "You've hit your limit · resets 5pm", inicio: ahora - 3 * H, fin: ahora - 2 * H }
    const alCortar: Lectura = { fuente: 'Claude Code', leido: ahora - 2 * H - 30_000, ventanas: [{ clase: '5h', usado: 100, renueva: ahora - 60_000, agotada: true }] }
    expect(preferidoDe([corte, t('opencode')], [m('opencode'), m('claude-code')], ahora, planes({ 'claude-code': alCortar }))).toBe('claude-code')
    expect(preferidoDe([corte, t('opencode')], [m('opencode'), m('claude-code')], ahora)).toBe('opencode')
    // sin sesión es otra cosa: la ventana no dice nada de si has vuelto a entrar
    const fuera = { ...corte, error: 'Not logged in · Please run /login' }
    expect(preferidoDe([fuera, t('opencode')], [m('opencode'), m('claude-code')], ahora, planes({ 'claude-code': alCortar }))).toBe('opencode')
  })
  it('si nadie tiene sitio, tu suscripción de todos modos: mejor que no encargar', () => {
    expect(preferidoDe([], [m('codex'), m('claude-code')], ahora, planes({ 'claude-code': lectura(100, { extra: 'gastando' }), codex: lectura(100, { agotada: true, fuente: 'Codex', plan: 'plus' }) }))).toBe('claude-code')
  })
  it('un plan que falla más de lo que acierta no va primero por tener sitio', () => {
    const roto = { motor: 'codex', estado: 'error', error: 'Internal error', inicio: 0 }
    const tareas = [roto, roto, t('opencode')]
    expect(preferidoDe(tareas, motores, ahora, planes({ 'claude-code': lectura(100, { extra: 'gastando' }), codex: chatgpt }))).toBe('opencode')
  })
})
