import { describe, expect, it } from 'vitest'
import { componerOrden, filtrarTareas } from './orden'
import type { OrdenPlantilla } from './plantillas-casa'
import type { TareaTaller } from '../lib/bridge'

const burofax: OrdenPlantilla = { id: 'burofax', title: 'Burofax', prompt: 'Para {destinatario}, {dias} días, tono {tono}.', campos: [
  { key: 'destinatario', description: 'a quién', tipo: 'texto' }, { key: 'dias', description: 'plazo', tipo: 'numero' },
  { key: 'tono', description: 'tono', tipo: 'eleccion', opciones: ['cordial', 'firme'] }] }

describe('componer una orden con sus campos', () => {
  it('con todo bien, el encargo con cada campo en su sitio', () => {
    expect(componerOrden(burofax, { destinatario: ' Seguros Lumen ', dias: '10', tono: 'firme' })).toEqual({ ok: true, texto: 'Para Seguros Lumen, 10 días, tono firme.' })
  })
  it('lo que falta o no vale se dice campo a campo, sin encargar nada', () => {
    expect(componerOrden(burofax, { destinatario: '', dias: 'diez', tono: 'grosero' })).toEqual({ ok: false, errores: {
      destinatario: 'Falta a quién', dias: 'Tiene que ser un número', tono: 'Elige una de: cordial, firme' } })
  })
  it('una orden sin campos es su prompt tal cual', () => {
    expect(componerOrden({ id: 'r', title: 'R', prompt: '¿Qué me perdí hoy?' }, {})).toEqual({ ok: true, texto: '¿Qué me perdí hoy?' })
  })
})

const AHORA = Date.UTC(2026, 9, 31, 12)
const t = (id: string, titulo: string, estado: TareaTaller['estado'], extra: Partial<TareaTaller> = {}) => ({ id, titulo, texto: '', estado, inicio: AHORA - 1000, motorNombre: 'X', ...extra }) as TareaTaller

describe('las secciones filtradas de una plantilla', () => {
  const tareas = [t('a', 'Expediente 214/26: contestación', 'lista', { fin: AHORA }), t('b', 'Burofax a Lumen', 'esperando', { permiso: { titulo: 'x', opciones: [] } }),
    t('c', 'Revisar el expedientes viejos', 'parada'), t('d', 'Otra cosa', 'trabajando', { texto: 'sobre el expediente Ruiz' }),
    t('e', 'Un subexpediente raro', 'parada')]
  it('etiqueta: las tareas que la nombran como palabra entera (en el título o en el encargo), sin distinguir mayúsculas', () => {
    expect(filtrarTareas(tareas, 'etiqueta:expediente', AHORA).map((x) => x.id)).toEqual(['a', 'd'])
  })
  it('con etiquetas propias manda la etiqueta, no el texto: una que la nombra sin llevarla no entra, y una que la lleva sin nombrarla sí', () => {
    const conEtiquetas = [t('x', 'Expediente Ruiz', 'lista', { fin: AHORA, etiquetas: ['plazo'] }), t('y', 'Llamar a Lumen', 'lista', { fin: AHORA, etiquetas: ['expediente'] }),
      t('z', 'Sin etiquetas: el expediente viejo', 'lista', { fin: AHORA })]
    expect(filtrarTareas(conEtiquetas, 'etiqueta:expediente', AHORA).map((x) => x.id)).toEqual(['y', 'z'])
  })
  it('estado: las que están en ese estado de Hoy', () => {
    expect(filtrarTareas(tareas, 'estado:te-necesita', AHORA).map((x) => x.id)).toEqual(['b'])
    expect(filtrarTareas(tareas, 'estado:en-marcha', AHORA).map((x) => x.id)).toEqual(['d'])
  })
  it('sin filtro, todas; con uno que no es de la lista, ninguna (no se adivina)', () => {
    expect(filtrarTareas(tareas, undefined, AHORA)).toHaveLength(5)
    expect(filtrarTareas(tareas, 'expediente', AHORA)).toEqual([])
    expect(filtrarTareas(tareas, 'etiqueta:expediente:x', AHORA)).toEqual([])
  })
})
