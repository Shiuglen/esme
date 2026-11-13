import { describe, expect, it } from 'vitest'
import { componer, exportarPlantilla, hacerlaMia, opcionesDeFiltro, volverParte, PARTES, type CapaPlantilla } from './taller-plantilla'
import { PLANTILLAS_CASA } from './plantillas-casa'
import { PLANTILLAS_APARCADAS } from './plantillas-aparcadas'

const DESPACHO = PLANTILLAS_APARCADAS.find((p) => p.id === 'esme.casa.despacho')!
const siempre = () => []   // un validador de lienzo que dice que todo está en el paquete

describe('el Taller de la plantilla: la capa del usuario se compone en vivo sobre la original', () => {
  it('sin capa, el efectivo es la plantilla tal cual', () => {
    const e = componer(DESPACHO, {})
    expect(e.oficio).toEqual(DESPACHO.oficio)
    expect(e.caracter).toEqual(DESPACHO.caracter)
  })
  it('la capa cambia el carácter, las secciones, las órdenes y el lienzo de partida; la original no se toca', () => {
    const capa: CapaPlantilla = { caracter: { densidad: 'compacta', vocabulario: { hoy: 'Mi día' } },
      oficio: { secciones: [{ id: 'hoy', nombre: 'Mi día' }, { id: 'escritos', nombre: 'Escritos', vista: 'esme.tareas', filtro: 'etiqueta:escrito' }], ordenes: ['burofax'] },
      lienzo: 'lienzos/caso.canvas' }
    const e = componer(DESPACHO, capa)
    expect(e.caracter.densidad).toBe('compacta')
    expect(e.caracter.vocabulario.hoy).toBe('Mi día')
    expect(e.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'escritos'])
    expect(e.oficio.ordenes).toEqual(['burofax'])
    expect(e.lienzo).toBe('lienzos/caso.canvas')
    expect(DESPACHO.caracter.densidad).toBe('amplia')   // intacta
  })
  it('una versión nueva de la plantilla nunca pisa lo que la persona cambió o quitó (la capa manda sobre la base)', () => {
    // la persona cambió la densidad y las órdenes en su capa
    const capa: CapaPlantilla = { caracter: { densidad: 'compacta' }, oficio: { ordenes: ['burofax'] } }
    // llega una versión nueva de la plantilla con OTRA densidad y OTRAS órdenes de casa
    const v2 = { ...DESPACHO, version: '2.0.0', caracter: { ...DESPACHO.caracter, densidad: 'comoda' as const },
      oficio: { ...DESPACHO.oficio, ordenes: ['burofax', 'jurisprudencia'] } }
    const e = componer(v2, capa)
    expect(e.caracter.densidad).toBe('compacta')   // lo que la persona puso, no la base nueva
    expect(e.oficio.ordenes).toEqual(['burofax'])
    // lo que la persona NO tocó sí toma la versión nueva (p. ej. el vocabulario de casa)
    expect(e.caracter.vocabulario).toEqual(v2.caracter.vocabulario)
  })
})

describe('volver a la original por parte', () => {
  it('quita esa parte de la capa (vuelve a la plantilla) y deja el resto', () => {
    const capa: CapaPlantilla = { caracter: { densidad: 'compacta' }, oficio: { ordenes: ['burofax'] }, lienzo: 'a.canvas' }
    expect(volverParte(capa, 'caracter')).toEqual({ oficio: { ordenes: ['burofax'] }, lienzo: 'a.canvas' })
    expect(volverParte(capa, 'oficio')).toEqual({ caracter: { densidad: 'compacta' }, lienzo: 'a.canvas' })
    expect(volverParte(capa, 'lienzo')).toEqual({ caracter: { densidad: 'compacta' }, oficio: { ordenes: ['burofax'] } })
    expect(PARTES).toEqual(['caracter', 'oficio', 'lienzo'])
  })
})

describe('exportar: la plantilla efectiva, validada con las reglas de la app', () => {
  it('una plantilla buena sale como manifiesto completo', () => {
    const r = exportarPlantilla(DESPACHO, {}, siempre)
    expect(r.ok).toBe(true)
    if (r.ok) { expect(r.plantilla.id).toBe(DESPACHO.id); expect(r.plantilla.oficio).toEqual(DESPACHO.oficio) }
  })
  it('una capa que rompe el oficio (una vista que no existe) no exporta: dice qué está mal', () => {
    const r = exportarPlantilla(DESPACHO, { oficio: { secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'x', nombre: 'X', vista: 'esme.inventada' }] } }, siempre)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problemas.join(' ')).toMatch(/vista/)
  })
  it('un carácter inválido en la capa se cae (conCapa lo sanea), así que el efectivo sigue valiendo y exporta', () => {
    const r = exportarPlantilla(DESPACHO, { caracter: { equipo: { pasante: { caracter: 'x'.repeat(200) } } } }, siempre)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.plantilla.caracter.equipo.find((m) => m.id === 'pasante')!.caracter).toBe(DESPACHO.caracter.equipo.find((m) => m.id === 'pasante')!.caracter)
  })
  it('la defensa vale aunque la base venga mal: un carácter inválido en la base no exporta', () => {
    const malBase = { ...DESPACHO, caracter: { ...DESPACHO.caracter, letra: 'gotica' } } as unknown as typeof DESPACHO
    expect(exportarPlantilla(malBase, {}, siempre).ok).toBe(false)
  })
  it('una orden cuyo comando apunta a una tarea rota (sin hueco) no exporta', () => {
    const malBase = { ...DESPACHO, contributes: { commands: [{ id: 'roto', title: 'Roto', task: 'roto' }],
      tasks: [{ id: 'roto', title: 'Roto', prompt: 'sin hueco', inputs: [{ key: 'x', description: 'x', type: 'text' as const }] }] },
      oficio: { ...DESPACHO.oficio, ordenes: ['roto'] } } as unknown as typeof DESPACHO
    const r = exportarPlantilla(malBase, {}, siempre)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problemas.join(' ')).toMatch(/no sale en el prompt|hueco/)
  })
  it('una orden que no es un comando de la plantilla no exporta', () => {
    const r = exportarPlantilla(DESPACHO, { oficio: { secciones: DESPACHO.oficio.secciones, ordenes: ['burofax', 'no-existe'] } }, siempre)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problemas.join(' ')).toMatch(/no es un comando/)
  })
  it('un lienzo de partida que el validador rechaza no exporta', () => {
    const r = exportarPlantilla(DESPACHO, { lienzo: 'malo.canvas' }, (ruta) => (ruta === 'malo.canvas' ? ['no está en el paquete'] : []))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problemas.join(' ')).toMatch(/no está/)
  })
})

describe('hacerla mía: bifurca en una plantilla local', () => {
  it('nueva id propia (esme.<yo>.<slug>), deriva_de la original y su versión, con la capa ya aplicada', () => {
    const capa: CapaPlantilla = { caracter: { densidad: 'compacta' } }
    const r = hacerlaMia(DESPACHO, capa, 'ana')
    expect(r.id).toMatch(/^esme\.ana\.despacho(-\d+)?$/)
    expect(r.deriva_de).toEqual({ id: DESPACHO.id, version: DESPACHO.version })
    expect(r.caracter.densidad).toBe('compacta')
    expect(r.name).toBe(DESPACHO.name)
  })
})

describe('exportar como paquete para publicar: forma del kit', () => {
  it('el paquete no lleva «personaje» (extensión de la app que el kit aún no tiene)', () => {
    const conPersonaje = { ...DESPACHO, caracter: { ...DESPACHO.caracter, personaje: 'luz' as const } }
    const r = exportarPlantilla(conPersonaje, {}, siempre)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.plantilla.caracter).not.toHaveProperty('personaje')
  })
  it('exporta oficio, carácter, órdenes y recuerdos de la plantilla efectiva', () => {
    const r = exportarPlantilla(DESPACHO, { caracter: { densidad: 'compacta' } }, siempre)
    expect(r.ok).toBe(true)
    if (r.ok) { expect(r.plantilla.caracter.densidad).toBe('compacta'); expect(r.plantilla.recuerdos).toEqual(DESPACHO.recuerdos); expect(r.plantilla.contributes).toEqual(DESPACHO.contributes) }
  })
})

describe('lo que puede enseñar una sección', () => {
  it('ofrece los estados y todas las etiquetas, también una que ninguna orden trae pero ya usa una sección', () => {
    const op = opcionesDeFiltro(['escrito'], [{ filtro: 'etiqueta:expediente' }, { filtro: 'estado:terminado' }, {}])
    const valores = op.map(([v]) => v)
    expect(valores[0]).toBe('')
    expect(valores).toContain('estado:te-necesita')
    expect(valores).toContain('etiqueta:escrito')
    expect(valores).toContain('etiqueta:expediente')
    expect(new Set(valores).size).toBe(valores.length)
  })
})
