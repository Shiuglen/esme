// La Tienda habla de los agentes por su id en el registro de ACP, pero el Taller detecta los que ya tienes por su
// programa (otro id: «claude» y no «claude-acp»). Si no se cruzan, la Tienda ofrece instalar lo que ya tienes.
import { describe, expect, it } from 'vitest'
import { AGENTES_TIENDA, motorDeTuEquipo, RETIRADOS } from './agentes-tienda'

const m = (id: string, instalado: boolean, instalacion: string | null = null) => ({ id, instalado, instalacion })

describe('motorDeTuEquipo', () => {
  it('el del registro, si está instalado, es el que se usa', () => {
    expect(motorDeTuEquipo('claude-acp', [m('claude', true), m('claude-acp', true)])).toEqual({ id: 'claude-acp', instalado: true })
  })

  it('si no, el equivalente que ya tienes en el equipo (Claude, Codex y Qwen se detectan con otro id)', () => {
    expect(motorDeTuEquipo('claude-acp', [m('claude', true), m('claude-acp', false)])).toEqual({ id: 'claude', instalado: true })
    expect(motorDeTuEquipo('codex-acp', [m('codex', true), m('codex-acp', false)])).toEqual({ id: 'codex', instalado: true })
    expect(motorDeTuEquipo('qwen-code', [m('qwen', true)])).toEqual({ id: 'qwen', instalado: true })
  })

  it('sin ninguno instalado, el del registro (para poder instalarlo)', () => {
    expect(motorDeTuEquipo('claude-acp', [m('claude', false), m('claude-acp', false, 'npx @agentclientprotocol/claude-agent-acp')])).toEqual({ id: 'claude-acp', instalado: false })
  })

  it('si Esme no sabe instalarlo (el registro no trae instalación npm, como OpenCode), no se ofrece instalar', () => {
    expect(motorDeTuEquipo('opencode', [m('opencode', false, null)])).toBeNull()
    expect(motorDeTuEquipo('opencode', [m('opencode', false)].map(({ instalacion: _i, ...x }) => x))).toBeNull()
  })

  it('instalado, se usa aunque Esme no supiera instalarlo', () => {
    expect(motorDeTuEquipo('opencode', [m('opencode', true, null)])).toEqual({ id: 'opencode', instalado: true })
  })

  it('un equivalente que no está instalado no cuenta', () => {
    expect(motorDeTuEquipo('qwen-code', [m('qwen', false)])).toBeNull()
  })

  it('un agente que tu equipo no conoce de ninguna manera: null (ni se usa ni se instala)', () => {
    expect(motorDeTuEquipo('nadie', [m('claude', true)])).toBeNull()
  })

  it('los de mismo id en los dos sitios (Gemini, OpenCode) se reconocen tal cual', () => {
    expect(motorDeTuEquipo('gemini', [m('gemini', true)])).toEqual({ id: 'gemini', instalado: true })
  })
})

describe('el catálogo de casa', () => {
  it('solo trae agentes de verdad: la memoria de Esme no es un agente que se instale', () => {
    expect(AGENTES_TIENDA.map((a) => a.id)).not.toContain('esme-cerebro')
  })

  it('lo retirado tampoco vuelve desde un catálogo firmado de antes', () => {
    expect(RETIRADOS.has('esme-cerebro')).toBe(true)
    // nada de lo que la casa ofrece hoy está retirado
    expect(AGENTES_TIENDA.filter((a) => RETIRADOS.has(a.id))).toEqual([])
  })
})
