import { describe, expect, it } from 'vitest'
import { componerOrden, filtrarTareas, problemasDeOrden, type TareaPlantilla } from './orden'
import type { TareaTaller } from '../lib/bridge'

// La forma es la del kit (core/paquetes/oficio.ts): los campos van en los `inputs` de la tarea, con su tipo, y el prompt
// los nombra con {{clave}} (también con espacios: {{ clave }}).
const burofax: TareaPlantilla = { id: 'burofax', title: 'Burofax', prompt: 'Para {{destinatario}}, {{ dias }} días, tono {{tono}}.', inputs: [
  { key: 'destinatario', description: 'a quién', type: 'text' }, { key: 'dias', description: 'plazo', type: 'number', default: '10' },
  { key: 'tono', description: 'tono', type: 'choice', options: ['cordial', 'firme'], default: 'cordial' }] }

describe('componer una orden con sus campos', () => {
  it('con todo bien, el encargo con cada campo en su sitio (también los huecos con espacios)', () => {
    expect(componerOrden(burofax, { destinatario: ' Seguros Lumen ', dias: '10', tono: 'firme' })).toEqual({ ok: true, texto: 'Para Seguros Lumen, 10 días, tono firme.' })
  })
  it('lo que falta o no vale se dice campo a campo, sin encargar nada', () => {
    expect(componerOrden(burofax, { destinatario: '', dias: 'diez', tono: 'grosero' })).toEqual({ ok: false, errores: {
      destinatario: 'Falta a quién', dias: 'Tiene que ser un número (como 7, -2 o 2.5)', tono: 'Elige una de: cordial, firme' } })
  })
  it('los valores de partida son los default de cada campo', async () => {
    const { valoresDePartida } = await import('./orden')
    expect(valoresDePartida(burofax)).toEqual({ destinatario: '', dias: '10', tono: 'cordial' })
  })
  it('una orden sin campos es su prompt tal cual', () => {
    expect(componerOrden({ id: 'r', title: 'R', prompt: '¿Qué me perdí hoy?' }, {})).toEqual({ ok: true, texto: '¿Qué me perdí hoy?' })
  })
})

describe('qué hace falta para lanzar una tarea como orden (las mismas reglas que el kit)', () => {
  it('una buena no tiene problemas', () => expect(problemasDeOrden(burofax)).toEqual([]))
  it('cada campo dice su tipo y su etiqueta, no es opcional, es kebab-case y sale en el prompt; y no hay huecos sin campo', () => {
    expect(problemasDeOrden({ id: 'x', title: 'X', prompt: 'Hola {{nombre}} y {{fantasma}}.', inputs: [
      { key: 'nombre', description: '', type: 'text' }, { key: 'sin-tipo', description: 'd' } as never, { key: 'opcional', description: 'd', type: 'text', required: false },
      { key: 'Mal', description: 'd', type: 'text' }] })).toEqual([
      'el campo «nombre» no tiene description (es la etiqueta del campo)',
      'el campo «sin-tipo» no dice su tipo (type: text, number o choice)',
      'el campo «sin-tipo» no sale en el prompt ({{sin-tipo}})',
      'el campo «opcional» es opcional (required: false): en una orden cada campo se rellena (si quieres, con su default)',
      'el campo «opcional» no sale en el prompt ({{opcional}})',
      'la clave «Mal» no es kebab-case (de hasta 32)',
      'el prompt usa {{fantasma}} y no hay un campo «fantasma»',
    ])
  })
  it('un campo puede salir en los pasos en vez de en el prompt', () => {
    expect(problemasDeOrden({ id: 'x', title: 'X', prompt: 'Haz esto.', steps: ['Luego {{algo}}.'], inputs: [{ key: 'algo', description: 'd', type: 'text' }] })).toEqual([])
  })
  it('como mucho 10 campos; un choice con 2 a 20 options y su default entre ellas; el default de un number es un número', () => {
    const muchos = Array.from({ length: 11 }, (_, i) => ({ key: `c${i}`, description: 'd', type: 'text' as const }))
    expect(problemasDeOrden({ id: 'x', title: 'X', prompt: muchos.map((c) => `{{${c.key}}}`).join(' '), inputs: muchos })).toEqual(['tiene 11 campos (como mucho 10)'])
    expect(problemasDeOrden({ id: 'x', title: 'X', prompt: '{{a}} {{b}} {{c}}', inputs: [
      { key: 'a', description: 'd', type: 'choice', options: ['solo'] }, { key: 'b', description: 'd', type: 'choice', options: ['x', 'y'], default: 'z' },
      { key: 'c', description: 'd', type: 'number', default: 'siete' }] })).toEqual([
      'el campo «a»: de 2 a 20 options (tiene 1)', 'el campo «b»: el default de un choice es una de sus options', 'el campo «c»: el default de un number es un número (como 7, -2 o 2.5)'])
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
