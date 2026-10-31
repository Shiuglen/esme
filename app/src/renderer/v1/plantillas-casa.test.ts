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
  it('los argumentos de las órdenes son campos con tipo (texto, número o elección), y el prompt solo usa los que declara', () => {
    for (const p of PLANTILLAS_CASA) for (const o of p.contributes.commands) {
      const usados = [...o.prompt.matchAll(/\{([a-z0-9-]+)\}/g)].map((m) => m[1])
      expect(new Set(usados), `${p.id}/${o.id}`).toEqual(new Set((o.campos ?? []).map((c) => c.key)))
      for (const c of o.campos ?? []) {
        expect(['texto', 'numero', 'eleccion']).toContain(c.tipo)
        if (c.tipo === 'eleccion') expect(c.opciones?.length).toBeGreaterThan(1)
      }
      expect(o.prompt).not.toMatch(/\[[^\]]+\]/)   // nada de huecos sueltos: son campos
    }
  })
  it('las etiquetas de las órdenes son kebab-case y caen en una sección de su oficio (si no, la tarea no se vería en ninguna)', () => {
    for (const p of PLANTILLAS_CASA) for (const o of p.contributes.commands) for (const e of o.etiquetas ?? []) {
      expect(e).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      const secciones = p.oficio.secciones.map((x) => x.filtro)
      expect(secciones, `${p.id}/${o.id}`).toContain(`etiqueta:${e}`)
    }
  })
  it('cada plantilla trae su primera tarea (success.task del kit): concreta y sin huecos por rellenar', () => {
    for (const p of PLANTILLAS_CASA) {
      expect(p.success.task.length, p.id).toBeGreaterThan(40)
      expect(p.success.task, p.id).not.toMatch(/[[{]/)
    }
  })
  it('la de auditoría lo dice en su descripción, su rumbo y su memoria: solo con permiso firmado', () => {
    const a = PLANTILLAS_CASA.find((p) => p.id === 'esme.casa.auditoria')!
    for (const t of [a.description, a.settings.rumbo, a.memoria.join(' ')]) expect(t.toLowerCase()).toMatch(/firmad/)
  })
})
