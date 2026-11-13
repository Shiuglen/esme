import { describe, expect, it } from 'vitest'
import { leerOficio } from './oficio'
import { problemasDeOrden } from './orden'
import { leerCaracter } from './caracter-oficio'
import { leerPlantillaGuardada, manifiestoDe, PLANTILLAS_CASA, resolverPlantilla } from './plantillas-casa'
import { PLANTILLAS_APARCADAS } from './plantillas-aparcadas'

// Las de serie y las aparcadas se validan igual: las aparcadas son el punto de partida de las oficiales de la Tienda.
const TODAS = [...PLANTILLAS_CASA, ...PLANTILLAS_APARCADAS]

describe('las plantillas de casa de la v1', () => {
  it('de serie, la app solo trae la base de Esme (operador, 9-nov: nada de plantillas al entrar; llegarán por la Tienda)', () => {
    expect(PLANTILLAS_CASA.map((p) => p.id)).toEqual(['esme.casa.esme'])
    expect(PLANTILLAS_APARCADAS.map((p) => p.id)).not.toContain('esme.casa.esme')
  })
  it('ids únicos con la forma del kit (esme.<autor>.<slug>) y son plantillas v2', () => {
    expect(new Set(TODAS.map((p) => p.id)).size).toBe(TODAS.length)
    for (const p of TODAS) { expect(p.id).toMatch(/^esme\.[a-z0-9-]+\.[a-z0-9-]+$/); expect(p.kind).toBe('template'); expect(p.schema_version).toBe(2) }
  })
  for (const p of TODAS) {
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
  it('el manifiesto del kit viaja entero salvo caracter.personaje (extensión de la app que el kit aún no tiene)', () => {
    // una con personaje: el manifiesto lo quita; una sin personaje: misma referencia
    const conP = TODAS.find((p) => p.caracter.personaje !== undefined)
    if (conP) { const m = manifiestoDe(conP); expect(m).not.toBe(conP); expect(m.caracter).not.toHaveProperty('personaje'); expect(m.recuerdos).toBe(conP.recuerdos) }
    const sinP = TODAS.find((p) => p.caracter.personaje === undefined)
    if (sinP) expect(manifiestoDe(sinP)).toBe(sinP)
  })
  it('el manifiesto trae carácter, recuerdos y contributes; nunca etiquetas ni memoria (formas viejas)', () => {
    for (const p of TODAS) {
      const m = manifiestoDe(p)
      for (const k of ['caracter', 'recuerdos', 'oficio', 'contributes']) expect(m, `${p.id}: ${k}`).toHaveProperty(k)
      expect(m).not.toHaveProperty('etiquetas')
      expect(m).not.toHaveProperty('memoria')
    }
  })
  it('el carácter de cada plantilla se lee sin un solo error (letra, densidad, movimiento, vocabulario y equipo)', () => {
    for (const p of TODAS) {
      const r = leerCaracter(p.caracter)
      expect(r.errores, p.id).toEqual([])
      expect(r.caracter, p.id).toEqual(p.caracter)
    }
  })
  it('las tags de cada tarea son kebab-case y caen en una sección de su oficio (si no, la tarea no se vería)', () => {
    for (const p of TODAS) for (const t of p.contributes.tasks) {
      for (const e of t.tags ?? []) {
        expect(e).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
        expect(p.oficio.secciones.map((x) => x.filtro), `${p.id}/${t.id}`).toContain(`etiqueta:${e}`)
      }
    }
  })
  it('los recuerdos de partida tienen id kebab, texto de una línea (1-280) y, si traen tipo, uno válido; sin repetir id ni texto', () => {
    for (const p of TODAS) {
      expect(p.recuerdos.length, p.id).toBeLessThanOrEqual(20)
      const ids = new Set<string>(); const textos = new Set<string>()
      for (const r of p.recuerdos) {
        expect(r.id, p.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
        expect(r.texto.length, `${p.id}/${r.id}`).toBeGreaterThan(0); expect(r.texto.length).toBeLessThanOrEqual(280)
        expect(r.texto, `${p.id}/${r.id}`).not.toMatch(/\n/)
        if (r.tipo) expect(['nota', 'decision', 'preferencia'], `${p.id}/${r.id}`).toContain(r.tipo)
        expect(ids.has(r.id), `${p.id}: id ${r.id} repetido`).toBe(false); ids.add(r.id)
        const t = r.texto.toLowerCase(); expect(textos.has(t), `${p.id}: texto repetido`).toBe(false); textos.add(t)
      }
    }
  })
  it('cada plantilla trae su primera tarea (success.task del kit): concreta y sin huecos por rellenar', () => {
    for (const p of TODAS) {
      expect(p.success.task.length, p.id).toBeGreaterThan(40)
      expect(p.success.task, p.id).not.toMatch(/[[{]/)
    }
  })
  it('la de auditoría lo dice en su descripción, su rumbo y sus recuerdos de partida: solo con permiso firmado', () => {
    const a = TODAS.find((p) => p.id === 'esme.casa.auditoria')!
    for (const t of [a.description, a.settings.rumbo, a.recuerdos.map((r) => r.texto).join(' ')]) expect(t.toLowerCase()).toMatch(/firmad/)
  })
})

describe('leer una plantilla guardada (del almacén local o de un fichero)', () => {
  const V = { oficio: leerOficio, caracter: leerCaracter }
  const buena = JSON.parse(JSON.stringify(manifiestoDe(TODAS.find((p) => p.id === 'esme.casa.despacho')!)))
  it('una plantilla válida se lee como PlantillaCasa (su oficio y su carácter, validados)', () => {
    const p = leerPlantillaGuardada(buena, V)
    expect(p?.id).toBe('esme.casa.despacho'); expect(p?.name).toBe('Despacho')
    expect(p?.oficio.secciones[0].id).toBe('hoy'); expect(p?.recuerdos.length).toBeGreaterThan(0)
  })
  it('null para lo que no vale (nunca a medias): sin objeto, id no kebab, kind, oficio roto, sin success, contributes malo', () => {
    expect(leerPlantillaGuardada(null, V)).toBeNull()
    expect(leerPlantillaGuardada([], V)).toBeNull()
    expect(leerPlantillaGuardada({ ...buena, id: 'NoKebab' }, V)).toBeNull()
    expect(leerPlantillaGuardada({ ...buena, kind: 'otro' }, V)).toBeNull()
    expect(leerPlantillaGuardada({ ...buena, oficio: { secciones: [{ id: 'x', nombre: 'X', vista: 'esme.inventada' }] } }, V)).toBeNull()
    expect(leerPlantillaGuardada({ ...buena, success: {} }, V)).toBeNull()
    expect(leerPlantillaGuardada({ ...buena, contributes: { tasks: 'no', commands: [] } }, V)).toBeNull()
  })
})

describe('la plantilla activa sin parpadeo: la local manda aunque el almacén no haya cargado', () => {
  const casa = TODAS
  const local = { ...casa.find((p) => p.id === 'esme.casa.despacho')!, id: 'esme.ana.mia', name: 'La mía' }
  it('una de casa se resuelve síncrona', () => {
    expect(resolverPlantilla('esme.casa.auditoria', casa, [], null).id).toBe('esme.casa.auditoria')
  })
  it('una local con snapshot NO cae a la de casa (ningún fotograma de otra)', () => {
    const r = resolverPlantilla('esme.ana.mia', casa, [], local)
    expect(r.id).toBe('esme.ana.mia'); expect(r).not.toBe(casa[0])
  })
  it('cuando el almacén ya cargó, manda lo instalado', () => {
    expect(resolverPlantilla('esme.ana.mia', casa, [local], null).id).toBe('esme.ana.mia')
  })
  it('una plantilla aparcada que alguien eligió antes del 9-nov cae en la base de Esme, la única de serie', () => {
    expect(resolverPlantilla('esme.casa.despacho', PLANTILLAS_CASA, [], null).id).toBe('esme.casa.esme')
  })
  it('si no está en ningún sitio (la quitaron), la primera de casa', () => {
    expect(resolverPlantilla('esme.ana.ida', casa, [], null)).toBe(casa[0])
  })
})
