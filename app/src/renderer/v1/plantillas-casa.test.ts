import { describe, expect, it } from 'vitest'
import { leerOficio } from './oficio'
import { PLANTILLAS_CASA } from './plantillas-casa'

describe('las plantillas de casa de la v1', () => {
  it('ids únicos con la forma del kit (esme.<autor>.<slug>) y son plantillas v2', () => {
    expect(new Set(PLANTILLAS_CASA.map((p) => p.id)).size).toBe(PLANTILLAS_CASA.length)
    for (const p of PLANTILLAS_CASA) { expect(p.id).toMatch(/^esme\.[a-z0-9-]+\.[a-z0-9-]+$/); expect(p.kind).toBe('template'); expect(p.schema_version).toBe(2) }
  })
  for (const p of PLANTILLAS_CASA) {
    it(`«${p.name}»: su oficio se lee sin un solo error y sus órdenes existen`, () => {
      expect(leerOficio(p.oficio)).toEqual({ oficio: p.oficio, errores: [] })
      const ids = p.contributes.commands.map((c) => c.id)
      for (const o of p.oficio.ordenes) expect(ids).toContain(o)
    })
  }
  it('la de auditoría lo dice en su descripción, su rumbo y su memoria: solo con permiso firmado', () => {
    const a = PLANTILLAS_CASA.find((p) => p.id === 'esme.casa.auditoria')!
    for (const t of [a.description, a.settings.rumbo, a.memoria.join(' ')]) expect(t.toLowerCase()).toMatch(/firmad/)
  })
})
