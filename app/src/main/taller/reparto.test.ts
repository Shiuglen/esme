// El reparto: lo que se encarga sin elegir va primero a un plan ya pagado que tenga sitio, antes que pagar aparte o con
// una clave. Las lecturas copian la forma de lo que dicen los programas oficiales (conexiones/ventanas.ts).
import { describe, expect, it } from 'vitest'
import type { Lectura } from '../conexiones/ventanas'
import { esPlanPagado, ordenarPorPlan, sitio } from './reparto'

const H = 3_600_000
const AHORA = 100 * H
const lectura = (ventanas: Lectura['ventanas'], extra?: Lectura['extra']): Lectura => ({ fuente: 'Claude Code', leido: AHORA - 60_000, ventanas, ...(extra ? { extra } : {}) })
const conSitio = lectura([{ clase: '5h', usado: 40, renueva: AHORA + 2 * H, agotada: false }])
const pagandoAparte = lectura([{ clase: '5h', usado: 100, renueva: AHORA + H, agotada: false }], 'gastando')
const agotada = lectura([{ clase: '5h', usado: 100, renueva: AHORA + H, agotada: true }])
const chatgpt: Lectura = { fuente: 'Codex', plan: 'plus', leido: AHORA - 60_000, ventanas: [{ clase: '5h', usado: 20, renueva: AHORA + 3 * H, agotada: false }] }

describe('si al plan le cabe un turno ahora', () => {
  it('con sitio, sí; agotado o pagando aparte (el uso extra), no; sin nada que lo diga, no se sabe', () => {
    expect(sitio(conSitio, AHORA)).toBe(true)
    expect(sitio(agotada, AHORA)).toBe(false)
    expect(sitio(pagandoAparte, AHORA)).toBe(false)
    expect(sitio(undefined, AHORA)).toBeNull()
    expect(sitio(lectura([]), AHORA)).toBeNull()
  })
  it('lo que queda ha de dar para un turno con holgura: un 2 % no da', () => {
    expect(sitio(lectura([{ clase: '5h', usado: 98, renueva: AHORA + H, agotada: false }]), AHORA)).toBe(false)
  })
  it('una ventana que ya se renovó vuelve a tener sitio, aunque se leyera agotada', () => {
    expect(sitio(lectura([{ clase: '5h', usado: 100, renueva: AHORA - 1, agotada: true }]), AHORA)).toBe(true)
  })
})

describe('qué es un plan ya pagado', () => {
  it('tu suscripción de Claude siempre; ChatGPT por Codex, cuando su programa ha dicho de su plan', () => {
    expect(esPlanPagado('claude-code', undefined)).toBe(true)
    expect(esPlanPagado('codex', chatgpt)).toBe(true)
    expect(esPlanPagado('codex', undefined)).toBe(false)
    // una cuenta con cupo (la de Google en Gemini) también está pagada: no cobra por uso
    expect(esPlanPagado('gemini', { ...chatgpt, fuente: 'Gemini' })).toBe(true)
  })
  it('ni tus claves (el motor propio) ni un agente con su propia configuración, aunque algo diga de un plan', () => {
    expect(esPlanPagado('esme', chatgpt)).toBe(false)
    expect(esPlanPagado('opencode', chatgpt)).toBe(false)
  })
})

describe('a quién se le pasa el trabajo primero', () => {
  const planes = (de: Record<string, Lectura>) => (id: string) => de[id]
  it('los planes ya pagados con sitio, luego lo demás como venía, y al final lo que no tiene sitio', () => {
    const orden = ordenarPorPlan(['esme', 'opencode', 'claude-code', 'codex'], planes({ 'claude-code': pagandoAparte, codex: chatgpt }), AHORA)
    expect(orden).toEqual(['codex', 'esme', 'opencode', 'claude-code'])
    // aunque el historial lo pusiera primero: sin sitio, el turno se cortaría o se pagaría aparte
    expect(ordenarPorPlan(['claude-code', 'opencode'], planes({ 'claude-code': agotada }), AHORA)).toEqual(['opencode', 'claude-code'])
  })
  it('sin nada que lo diga, el orden que traía (el del historial)', () => {
    expect(ordenarPorPlan(['opencode', 'esme', 'codex'], planes({}), AHORA)).toEqual(['opencode', 'esme', 'codex'])
  })
  it('tus claves no adelantan por tener sitio: cobran por uso', () => {
    expect(ordenarPorPlan(['opencode', 'esme'], planes({ esme: chatgpt }), AHORA)).toEqual(['opencode', 'esme'])
  })
  it('tu suscripción de Claude sin lectura no adelanta a nadie: aquí manda el historial', () => {
    expect(ordenarPorPlan(['opencode', 'claude-code'], planes({}), AHORA)).toEqual(['opencode', 'claude-code'])
  })
})
