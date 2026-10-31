import { describe, expect, it } from 'vitest'
import { leerOficio } from './oficio'
import { problemasDeOrden } from './orden'
import { leerCaracter } from './caracter-oficio'
import { manifiestoDe, PLANTILLAS_CASA } from './plantillas-casa'

describe('las plantillas de casa de la v1', () => {
  it('ids únicos con la forma del kit (esme.<autor>.<slug>) y son plantillas v2', () => {
    expect(new Set(PLANTILLAS_CASA.map((p) => p.id)).size).toBe(PLANTILLAS_CASA.length)
    for (const p of PLANTILLAS_CASA) { expect(p.id).toMatch(/^esme\.[a-z0-9-]+\.[a-z0-9-]+$/); expect(p.kind).toBe('template'); expect(p.schema_version).toBe(2) }
  })
  for (const p of PLANTILLAS_CASA) {
    it(`«${p.name}»: su oficio se lee sin un solo error, y cada orden es un comando que lanza una tarea que vale como orden`, () => {
      expect(leerOficio(p.oficio)).toEqual({ oficio: p.oficio, errores: [] })
      for (const o of p.oficio.ordenes) {
        const c = p.contributes.commands.find((x) => x.id === o)
        expect(c, `${p.id}: la orden «${o}» no es un comando`).toBeTruthy()
        const t = p.contributes.tasks.find((x) => x.id === c!.task)
        expect(t, `${p.id}: el comando «${o}» lanza «${c!.task}», que no es una tarea`).toBeTruthy()
        expect(problemasDeOrden(t!), `${p.id}/${o}`).toEqual([])
      }
    })
  }
  it('lo que es solo de la app (el carácter, las etiquetas de cada orden y la memoria de partida) no viaja en el manifiesto', () => {
    for (const p of PLANTILLAS_CASA) {
      const m = manifiestoDe(p) as Record<string, unknown>
      for (const k of ['caracter', 'etiquetas', 'memoria']) expect(m, `${p.id}: ${k}`).not.toHaveProperty(k)
      expect(m.contributes).toEqual(p.contributes)
      expect(m.oficio).toEqual(p.oficio)
    }
  })
  it('el carácter de cada plantilla se lee sin un solo error (letra, densidad, movimiento, vocabulario y equipo)', () => {
    for (const p of PLANTILLAS_CASA) {
      const r = leerCaracter(p.caracter)
      expect(r.errores, p.id).toEqual([])
      expect(r.caracter, p.id).toEqual(p.caracter)
    }
  })
  it('las etiquetas de cada orden son kebab-case, de un comando que existe, y caen en una sección de su oficio (si no, la tarea no se vería)', () => {
    for (const p of PLANTILLAS_CASA) for (const [orden, etiquetas] of Object.entries(p.etiquetas)) {
      expect(p.contributes.commands.map((c) => c.id)).toContain(orden)
      for (const e of etiquetas) {
        expect(e).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
        expect(p.oficio.secciones.map((x) => x.filtro), `${p.id}/${orden}`).toContain(`etiqueta:${e}`)
      }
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
