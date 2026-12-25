import { describe, it, expect } from 'vitest'
import { MOTORES_ACP, detectarMotores } from './acp-motores'

describe('MOTORES_ACP', () => {
  it('trae los doce motores con campos completos', () => {
    expect(MOTORES_ACP.map((m) => m.id).sort()).toEqual(['claude', 'claude-code', 'cline', 'codex', 'copilot', 'cursor', 'gemini', 'goose', 'kimi', 'opencode', 'qwen', 'vibe'])
    for (const m of MOTORES_ACP) {
      expect(m.binarios.length).toBeGreaterThan(0)
      expect(m.verificado).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(m.login.length).toBeGreaterThan(5)
    }
  })
  it('cumplimiento: claude requiere aprobación, codex tolerado, el resto permitido', () => {
    const c = Object.fromEntries(MOTORES_ACP.map((m) => [m.id, m.cumplimiento]))
    expect(c.claude).toBe('requiere-aprobacion')
    expect(c.codex).toBe('tolerado')
    expect(MOTORES_ACP.filter((m) => !['claude', 'codex'].includes(m.id)).every((m) => m.cumplimiento === 'permitido')).toBe(true)
  })
  it('lo no confirmado queda marcado «sin verificar» en la nota', () => {
    expect(MOTORES_ACP.some((m) => /sin verificar/i.test(m.nota))).toBe(true)
  })
})

describe('detectarMotores', () => {
  it('marca instalado con ruta usando el primer binario que exista', async () => {
    const r = await detectarMotores(async (b) => (b === 'agent' ? '/x/agent' : b === 'opencode' ? '/x/opencode' : null))
    const cursor = r.find((m) => m.id === 'cursor')!
    expect(cursor.instalado).toBe(true)
    expect(cursor.ruta).toBe('/x/agent')
    expect(r.find((m) => m.id === 'opencode')!.instalado).toBe(true)
    const gemini = r.find((m) => m.id === 'gemini')!
    expect(gemini.instalado).toBe(false)
    expect(gemini.ruta).toBeUndefined()
  })
  it('un which que lanza error cuenta como no instalado', async () => {
    const r = await detectarMotores(async () => { throw new Error('boom') })
    expect(r.every((m) => !m.instalado)).toBe(true)
  })
})

describe('lo comprobado de verdad el 24-oct (binario instalado y protocolo ACP respondiendo)', () => {
  const de = (id: string) => MOTORES_ACP.find((m) => m.id === id)!
  it('Gemini, Qwen y Claude ya no dicen «sin verificar» y llevan la fecha de la prueba', () => {
    for (const id of ['gemini', 'qwen', 'claude']) {
      expect(de(id).nota, id).not.toMatch(/sin verificar|no instalado aquí|no verificado con el binario/i)
      expect(de(id).verificado >= '2026-10-24', id).toBe(true)
    }
  })
  it('cada uno dice cómo se entra de verdad', () => {
    expect(de('qwen').login).toMatch(/qwen/)
    expect(de('gemini').login).toMatch(/Google/)
    expect(de('claude').login).toMatch(/claude/)
  })
})
