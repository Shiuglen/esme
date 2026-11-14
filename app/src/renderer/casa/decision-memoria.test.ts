import { describe, expect, it } from 'vitest'
import type { Hecho, Hechos } from '../lib/bridge'
import { conLaMemoria, decisionesDeMemoria, esDeMemoria } from './decision-memoria'
import type { GrupoBarra } from './barra'
import { decisionesDe, lineaDe, teclaDe, type Decision, type Pulsacion } from './decisiones'
import type { TareaTaller } from '../lib/bridge'

const HORA = 3_600_000, AHORA = Date.parse('2026-11-14T10:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
let n = 0
const h = (x: Partial<Hecho> = {}): Hecho => {
  n += 1
  return { n, id: `e${n}`, texto: `hecho ${n}`, ambito: 'tú', donde: 'ti', tema: null, tema_dicho: null, desde: iso(AHORA - 48 * HORA), hasta: null, apuntado: iso(AHORA - 48 * HORA),
    caducado: null, sustituido_por: null, fuente: 'tú', tarea: null, motor: null, confianza: 1, veredicto: null, confirmaciones: 0, ultima: null, fijado: false,
    choca_con: null, vigente: true, ...x }
}
const datos = (hechos: Hecho[], por_aclarar: [number, number][]): Hechos => ({ hechos, por_aclarar, nucleo: { texto: '', ids: [], tokens: 0, hechos: 0 } })
const pulsa = (key: string, o: Partial<Pulsacion> = {}): Pulsacion => ({ key, shift: false, mod: false, enControl: false, ...o })

// lo tuyo y lo que aprendió Claude en una tarea, sobre lo mismo
const tuyo = () => h({ texto: 'Uso npm para todo', tema: 'gestor-paquetes', tema_dicho: 'gestor de paquetes' })
const deClaude = () => h({ texto: 'El proyecto usa pnpm', tema: 'gestor-paquetes', tema_dicho: 'gestor de paquetes', fuente: 'taller:t1:claude-code', tarea: 't1', motor: 'claude-code', confianza: 0.7,
  apuntado: iso(AHORA - 2 * HORA), desde: iso(AHORA - 2 * HORA) })
const una = (hs: Hecho[], par: [number, number]): Decision => {
  const [d] = decisionesDeMemoria(datos(hs, [par]), AHORA)
  return d
}

describe('lo que choca en tu memoria también te necesita', () => {
  it('cada par que choca es una decisión, la última de la bandeja (no para a ninguna IA que trabaje)', () => {
    const a = tuyo(), b = deClaude(), c = h({ fuente: 'mcp' , confianza: 0.6 }), d = h()
    const ds = decisionesDeMemoria(datos([a, b, c, d], [[a.n, b.n], [d.n, c.n]]), AHORA)
    expect(ds).toHaveLength(2)
    expect(ds.every((x) => x.clase === 'memoria')).toBe(true)
    expect(new Set(ds.map((x) => x.clave)).size).toBe(2)
  })
  it('la IA que lo dijo es el sujeto y lo tuyo va primero: «Claude aprendió algo que choca con lo que dijiste tú»', () => {
    const a = tuyo(), b = deClaude()
    const d = una([a, b], [b.n, a.n])
    expect(d.ia).toEqual({ id: 'claude', nombre: 'Claude' })
    expect(d.verbo).toBe('Aprendió algo que choca con lo que dijiste tú')
    expect(d.lados?.map((l) => l.texto)).toEqual(['Uso npm para todo', 'El proyecto usa pnpm'])
    expect(d.titulo).toBe('Tu memoria: gestor de paquetes')
  })
  it('cada lado dice quién lo dijo y cuándo, para decidir sabiendo', () => {
    const a = tuyo(), b = deClaude()
    const d = una([a, b], [a.n, b.n])
    expect(d.lados?.[0].quien).toMatch(/^Lo dijiste tú, /)
    expect(d.lados?.[1].quien).toMatch(/^Lo aprendió Claude en una tarea, /)
  })
  it('lo que guardó una IA que se presentó, una IA sin nombre o tu equipo también tiene sujeto', () => {
    const a = tuyo()
    const presentada = h({ fuente: 'mcp:claude-code', confianza: 0.6 }), anonima = h({ fuente: 'mcp', confianza: 0.6 }), equipo = h({ fuente: 'equipo:ana', confianza: 0.8 })
    expect(una([a, presentada], [a.n, presentada.n])).toMatchObject({ ia: { id: 'claude', nombre: 'Claude' }, verbo: 'Guardó algo que choca con lo que dijiste tú' })
    expect(una([a, anonima], [a.n, anonima.n])).toMatchObject({ ia: { id: 'memoria', nombre: 'Una IA' }, verbo: 'Guardó algo que choca con lo que dijiste tú' })
    expect(una([a, equipo], [a.n, equipo.n])).toMatchObject({ ia: { id: 'memoria', nombre: 'Alguien de tu equipo' }, verbo: 'Dijo algo que choca con lo que dijiste tú' })
  })
  it('si nada de los dos es tuyo, choca con lo que ya sabía tu memoria; si nadie lo dijo, es tu memoria la que tiene dos cosas', () => {
    const viejo = h({ fuente: 'taller:t0:codex', motor: 'codex', confianza: 0.7 }), nuevo = deClaude()
    expect(una([viejo, nuevo], [viejo.n, nuevo.n]).verbo).toBe('Aprendió algo que choca con lo que ya sabía tu memoria')
    const f1 = h({ fuente: '/home/ana/notas.md', confianza: 0.8 }), f2 = h({ fuente: '/home/ana/otra.md', confianza: 0.8 })
    expect(una([f1, f2], [f1.n, f2.n])).toMatchObject({ ia: { id: 'memoria', nombre: 'Tu memoria' }, verbo: 'Tiene dos cosas que chocan', titulo: 'Tu memoria' })
  })
  it('si la mente no apuntó la IA aparte, se lee de la fuente de la tarea', () => {
    const a = tuyo(), b = h({ texto: 'Se publica con un push a main', fuente: 'taller:t9:claude-code', tarea: 't9', motor: null, confianza: 0.7 })
    expect(una([a, b], [a.n, b.n])).toMatchObject({ ia: { id: 'claude', nombre: 'Claude' }, verbo: 'Aprendió algo que choca con lo que dijiste tú' })
  })
  it('lo que dijiste tú dos veces no tiene a ninguna IA de sujeto, aunque entrara por la puerta de las IAs', () => {
    const a = tuyo(), b = h({ texto: 'Uso yarn', fuente: 'mcp', confianza: 1 })
    expect(una([a, b], [a.n, b.n])).toMatchObject({ ia: { id: 'memoria', nombre: 'Tu memoria' }, verbo: 'Tiene dos cosas que chocan' })
  })
  it('en la bandeja va detrás de lo que para a una IA, aunque lleve más tiempo esperando', () => {
    const a = tuyo(), b = deClaude()
    const memoria = decisionesDeMemoria(datos([a, b], [[a.n, b.n]]), AHORA)
    const permiso = { id: 'p', titulo: 'p', texto: 'p', motor: 'claude', motorNombre: 'Claude Code', carpeta: null, estado: 'esperando', copia: null, inicio: AHORA - 60_000, turnos: 1,
      herramientas: 0, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: { titulo: '`ls`', opciones: [{ id: 'si', nombre: 'Yes', tipo: 'allow_once' }] },
      actividad: [], opciones: [], modelo: null, actividadMs: AHORA - 60_000 } as unknown as TareaTaller
    expect(decisionesDe([permiso], [], AHORA, memoria).map((d) => d.clase)).toEqual(['permiso', 'memoria'])
  })
  it('espera desde que se apuntó la más nueva de las dos', () => {
    const a = tuyo(), b = deClaude()
    expect(una([a, b], [a.n, b.n]).desde).toBe(AHORA - 2 * HORA)
  })
  it('se decide con 1 o 2 (cuál vale) o con A (valen las dos); O la abre en Memoria', () => {
    const a = tuyo(), b = deClaude()
    const d = una([a, b], [a.n, b.n])
    expect(teclaDe(pulsa('1'), d)).toMatchObject({ tipo: 'accion', accion: { tipo: 'hecho', n: a.n, accion: 'elegir' } })
    expect(teclaDe(pulsa('2'), d)).toMatchObject({ tipo: 'accion', accion: { tipo: 'hecho', n: b.n, accion: 'elegir' } })
    expect(teclaDe(pulsa('a'), d)).toMatchObject({ tipo: 'accion', accion: { tipo: 'hecho', n: a.n, accion: 'ambos' } })
    expect(teclaDe(pulsa('o'), d)).toMatchObject({ tipo: 'accion', accion: { tipo: 'abrir' } })
    expect(d.lados?.map((l) => l.elegir.tecla?.ver)).toEqual(['1', '2'])
  })
  it('↵ no decide qué es verdad por inercia: recuerda que se elige con 1 o 2', () => {
    const a = tuyo(), b = deClaude()
    const d = una([a, b], [a.n, b.n])
    expect(d.acciones.some((x) => x.tecla?.key === 'Enter')).toBe(false)
    expect(teclaDe(pulsa('Enter'), d)).toEqual({ tipo: 'aviso', texto: 'Elige cuál vale: pulsa 1 o 2.' })
  })
  it('en la lista de las que esperan, se lee en una línea', () => {
    const a = tuyo(), b = deClaude()
    expect(lineaDe(una([a, b], [a.n, b.n]))).toBe('aprendió algo que choca con lo que dijiste tú')
  })
  it('si uno de los dos ya no está, no se decide a ciegas', () => {
    const a = tuyo()
    expect(decisionesDeMemoria(datos([a], [[a.n, 999]]), AHORA)).toEqual([])
  })
  it('sin memoria (apagada o en el navegador), no hay nada que decidir', () => {
    expect(decisionesDeMemoria(null, AHORA)).toEqual([])
  })
  it('abrirla lleva a Memoria, no a la hoja de una tarea', () => {
    const a = tuyo(), b = deClaude()
    expect(esDeMemoria(una([a, b], [a.n, b.n]).tarea)).toBe(true)
    expect(esDeMemoria('t1')).toBe(false)
  })
})

describe('en la barra, lo que choca en tu memoria está con lo que te necesita', () => {
  const fila = (id: string, ts: number) => ({ id, titulo: id, estado: 'te-necesita' as const, prueba: null, ts, ia: { id: 'claude', nombre: 'Claude' } })
  it('detrás de las tareas que te necesitan (no paran a ninguna IA), y se abre en Memoria', () => {
    const a = tuyo(), b = deClaude()
    const grupos: GrupoBarra[] = [{ id: 'te-necesita', filas: [fila('t1', AHORA - HORA)] }, { id: 'hoy', filas: [] }]
    const g = conLaMemoria(grupos, decisionesDeMemoria(datos([a, b], [[a.n, b.n]]), AHORA))
    expect(g[0].filas.map((f) => f.id)).toEqual(['t1', `memoria:${a.n}:${b.n}`])
    expect(g[0].filas[1]).toMatchObject({ titulo: 'Tu memoria: gestor de paquetes', estado: 'te-necesita', ia: { id: 'claude' } })
    expect(esDeMemoria(g[0].filas[1].id)).toBe(true)
  })
  it('si nada más te necesita, el grupo aparece arriba del todo', () => {
    const a = tuyo(), b = deClaude()
    const g = conLaMemoria([{ id: 'hoy', filas: [fila('t2', AHORA)] }], decisionesDeMemoria(datos([a, b], [[a.n, b.n]]), AHORA))
    expect(g.map((x) => x.id)).toEqual(['te-necesita', 'hoy'])
  })
  it('sin choques, la barra queda igual (la misma, para no repintarla)', () => {
    const grupos: GrupoBarra[] = [{ id: 'hoy', filas: [fila('t2', AHORA)] }]
    expect(conLaMemoria(grupos, [])).toBe(grupos)
  })
})
