import { describe, expect, it } from 'vitest'
import type { Hecho, Hechos } from '../lib/bridge'
import { choqueDe, parecidasDichas } from './hoja-memoria'

const p = (titulo: string, x: Record<string, unknown> = {}) => ({ tarea: `t-${titulo}`, titulo, desenlace: 'sin decidir', ...x })

describe('las tareas parecidas que recibió la IA, dichas en la hoja', () => {
  it('cada una con cómo acabó; si la corregiste, con tus últimas palabras', () => {
    const d = parecidasDichas([p('Arreglar el login', { desenlace: 'la corregiste', correcciones: ['hazlo en TS', 'usa pnpm, no npm'] }), p('Publicar la web', { desenlace: 'te la quedaste' })], () => false)!
    expect(d.lista.map((x) => [x.titulo, x.como])).toEqual([['Arreglar el login', 'la corregiste: «usa pnpm, no npm»'], ['Publicar la web', 'te la quedaste']])
    expect(d.mas).toBe(0)
  })
  it('lo que no decidiste no se dice como desenlace', () => {
    expect(parecidasDichas([p('Algo')], () => false)!.lista[0].como).toBeNull()
  })
  it('si fue en otro proyecto, dónde', () => {
    expect(parecidasDichas([p('Algo', { desenlace: 'la descartaste', donde: 'api' })], () => false)!.lista[0].como).toBe('la descartaste, en api')
    expect(parecidasDichas([p('Algo', { donde: 'api' })], () => false)!.lista[0].como).toBe('en api')
  })
  it('se abre la que sigue en tu lista', () => {
    const d = parecidasDichas([p('A'), p('B')], (id) => id === 't-B')!
    expect(d.lista.map((x) => x.abrir)).toEqual([false, true])
  })
  it('como mucho tres, y cuántas más', () => {
    const d = parecidasDichas([p('A'), p('B'), p('C'), p('D'), p('E')], () => false)!
    expect(d.lista.map((x) => x.titulo)).toEqual(['A', 'B', 'C'])
    expect(d.mas).toBe(2)
  })
  it('sin parecidas, nada', () => {
    expect(parecidasDichas(undefined, () => false)).toBeNull()
    expect(parecidasDichas([], () => false)).toBeNull()
  })
})

let n = 0
const h = (x: Partial<Hecho>): Hecho => {
  n += 1
  return { n, id: `e${n}`, texto: `hecho ${n}`, ambito: 'tú', donde: 'ti', tema: null, tema_dicho: null, desde: '', hasta: null, apuntado: '', caducado: null, sustituido_por: null,
    fuente: 'tú', tarea: null, motor: null, confianza: 1, veredicto: null, confirmaciones: 0, ultima: null, fijado: false, choca_con: null, vigente: true, ...x }
}
const mente = (hechos: Hecho[], por_aclarar: [number, number][]): Hechos => ({ hechos, por_aclarar, nucleo: { texto: '', ids: [], tokens: 0, hechos: 0 } })

describe('lo que aprendió y choca con lo que ya sabías, en la hoja', () => {
  const tuyo = h({ n: 3, texto: 'Uso npm para todo' }), nuevo = h({ n: 7, texto: 'El proyecto usa pnpm', fuente: 'taller:t1:claude-code' })
  it('mientras no lo decidas, se decide ahí mismo; con el texto de hoy de lo que ya sabías', () => {
    expect(choqueDe({ hecho: 7, choca: { hecho: 3, texto: 'npm (como se dijo entonces)' } }, mente([tuyo, nuevo], [[3, 7]]))).toEqual({ con: 'Uso npm para todo', estado: 'pendiente', esta: 7, otra: 3 })
    // el par puede venir en cualquier orden
    expect(choqueDe({ hecho: 7, choca: { hecho: 3 } }, mente([tuyo, nuevo], [[7, 3]]))?.estado).toBe('pendiente')
  })
  it('ya decidido: con cuál te quedaste, o que valen las dos', () => {
    expect(choqueDe({ hecho: 7, choca: { hecho: 3 } }, mente([{ ...tuyo, vigente: false }, nuevo], []))?.estado).toBe('esta')
    expect(choqueDe({ hecho: 7, choca: { hecho: 3 } }, mente([tuyo, { ...nuevo, vigente: false }], []))?.estado).toBe('otra')
    expect(choqueDe({ hecho: 7, choca: { hecho: 3 } }, mente([tuyo, nuevo], []))?.estado).toBe('las-dos')
  })
  it('si uno ya no está (olvidado), no se decide a ciegas: se dice con qué chocaba y nada más', () => {
    expect(choqueDe({ hecho: 7, choca: { hecho: 3, texto: 'npm' } }, mente([nuevo], []))).toEqual({ con: 'npm', estado: 'sin-saber', esta: 7, otra: 3 })
  })
  it('sin mente (apagada o en el navegador), se dice con qué chocaba, sin botones', () => {
    expect(choqueDe({ hecho: 7, choca: { hecho: 3, texto: 'npm' } }, null)).toEqual({ con: 'npm', estado: 'sin-saber', esta: 7, otra: 3 })
    // sin el texto ni la mente, no hay nada que decir
    expect(choqueDe({ hecho: 7, choca: { hecho: 3 } }, null)).toBeNull()
  })
  it('sin choque, o sin su número, nada', () => {
    expect(choqueDe({ hecho: 7 }, mente([tuyo, nuevo], [[3, 7]]))).toBeNull()
    expect(choqueDe({ choca: { hecho: 3, texto: 'npm' } }, mente([tuyo, nuevo], [[3, 7]]))).toBeNull()
  })
})
