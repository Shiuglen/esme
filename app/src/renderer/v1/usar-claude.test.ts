import { describe, expect, it } from 'vitest'
import { pasoClaude } from './usar-claude'

describe('«Usar mi cuenta de Claude»: qué ofrece', () => {
  const sin = { instalado: false as const }
  const fuera = { instalado: true as const, ruta: '/x/claude', dentro: false }
  it('sin ningún motor y sin Claude Code: instalarlo y entrar', () => { expect(pasoClaude(sin, false)).toBe('instalar') })
  it('instalado sin sesión: entrar (también si ya hay otro motor, o la tarea fallaría después)', () => {
    expect(pasoClaude(fuera, false)).toBe('entrar')
    expect(pasoClaude(fuera, true)).toBe('entrar')
  })
  it('con otro motor y sin Claude Code: no insiste', () => { expect(pasoClaude(sin, true)).toBeNull() })
  it('con sesión, o sin saberlo todavía: nada que ofrecer (nunca un «entra» inventado)', () => {
    expect(pasoClaude({ ...fuera, dentro: true }, false)).toBeNull()
    expect(pasoClaude({ ...fuera, dentro: null }, false)).toBeNull()
    expect(pasoClaude(null, false)).toBeNull()
  })
})
