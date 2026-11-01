import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Almacen } from './almacen'
import type { EventoProyecto } from './modelo'
import { CADENA_VACIA, leer, sellar } from './registro'

const OPERADOR = { tipo: 'persona' as const, nombre: 'operador' }
const nace: EventoProyecto = { tipo: 'proyecto', id: 'p1', nombre: 'P', objetivo: 'O', por: OPERADOR }
const hilo = (id: string): EventoProyecto => ({ tipo: 'hilo', id, titulo: id, encargo: `Haz ${id}`, por: OPERADOR })

let dir: string
let reloj = 0
const ahora = () => ++reloj
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'proyectos-')); reloj = 1000 })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('el almacén', () => {
  it('crea un proyecto, lo apunta y otro proceso lo vuelve a leer igual', () => {
    const a = new Almacen(dir, { ahora })
    a.crear([nace, hilo('a')])
    a.anotar('p1', [{ tipo: 'hilo-estado', hilo: 'a', estado: 'trabajando' }])
    const b = new Almacen(dir, { ahora })
    expect(b.aparato).toBe(a.aparato)
    expect(b.ids()).toEqual(['p1'])
    expect(b.estado('p1')).toEqual(a.estado('p1'))
    expect(b.estado('p1')!.hilos.a.estado).toBe('trabajando')
    // el registro en disco es un registro válido del contrato, con su dueño
    const l = leer(readFileSync(join(dir, 'p1', 'eventos.jsonl'), 'utf8'))
    expect(l).toMatchObject({ valida: true, sesion: 'p1', cadena: { dueno: a.aparato, epoca: 1 } })
  })
  it('cada evento lleva su hora, y la hora que ve el estado es la del registro', () => {
    const a = new Almacen(dir, { ahora })
    const e = a.crear([nace, hilo('a')])
    expect(e.hilos.a.creado).toBe(1003)
    expect(new Almacen(dir, { ahora }).estado('p1')!.hilos.a.creado).toBe(1003)
  })
  it('una línea cortada por un apagón se quita al abrir, y se sigue escribiendo bien', () => {
    new Almacen(dir, { ahora }).crear([nace, hilo('a')])
    const ruta = join(dir, 'p1', 'eventos.jsonl')
    const sano = statSync(ruta).size
    appendFileSync(ruta, '{"n":3,"epoca":1,"de":"x","ts":5,"an')
    const b = new Almacen(dir, { ahora })
    expect(b.estado('p1')!.orden).toEqual(['a'])
    expect(statSync(ruta).size).toBe(sano)
    b.anotar('p1', [hilo('b')])
    expect(leer(readFileSync(ruta, 'utf8')).valida).toBe(true)
  })
  it('si a la última línea le quitaron su salto, el siguiente evento no se pega a ella', () => {
    new Almacen(dir, { ahora }).crear([nace])
    const ruta = join(dir, 'p1', 'eventos.jsonl')
    truncateSync(ruta, statSync(ruta).size - 1)
    new Almacen(dir, { ahora }).anotar('p1', [hilo('a')])
    expect(leer(readFileSync(ruta, 'utf8'))).toMatchObject({ valida: true, eventos: [{ tipo: 'proyecto' }, { tipo: 'hilo', id: 'a' }] })
  })
  it('cuenta los bytes de verdad: un nombre con eñes y emojis no le hace creer que escribieron por fuera', () => {
    const a = new Almacen(dir, { ahora })
    a.crear([{ ...nace, nombre: 'Diseño 🌊' } as EventoProyecto])
    a.anotar('p1', [hilo('a')])
    expect(a.anotar('p1', [hilo('b')]).orden).toEqual(['a', 'b'])
  })
  it('lo del sobre (el dueño) no entra en los eventos del proyecto ni en lo que no se pudo aplicar', () => {
    const a = new Almacen(dir, { ahora })
    a.crear([nace, hilo('a')])
    expect(a.eventos('p1').map((e) => e.tipo)).toEqual(['proyecto', 'hilo'])
    expect(a.estado('p1')!.ignorados).toBe(0)
  })
  it('un registro cerrado no se reabre sin tomarlo, aunque lo cerrara este mismo aparato', () => {
    const ruta = join(dir, 'p1', 'eventos.jsonl')
    mkdirSync(join(dir, 'p1'))
    let c = CADENA_VACIA, texto = ''
    for (const ev of [{ tipo: 'dueno' as const, sesion: 'p1' }, nace, { tipo: 'cierre' as const }]) { const x = sellar(c, ev, 'pc'); texto += x.linea + '\n'; c = x.cadena }
    writeFileSync(ruta, texto)
    expect(() => new Almacen(dir, { ahora, aparato: 'pc' }).estado('p1')).toThrow(/tómalo a propósito/)
    const a = new Almacen(dir, { ahora, aparato: 'pc' })
    a.abrir('p1', { tomar: true })
    expect(a.anotar('p1', [hilo('a')]).orden).toEqual(['a'])
  })
  it('un registro sin su evento «proyecto» no admite eventos, y una carpeta con nombre raro no es un proyecto', () => {
    mkdirSync(join(dir, 'p1'))
    writeFileSync(join(dir, 'p1', 'eventos.jsonl'), sellar(CADENA_VACIA, { tipo: 'dueno' }, 'pc').linea + '\n')
    const a = new Almacen(dir, { ahora, aparato: 'pc' })
    expect(() => a.anotar('p1', [hilo('a')])).toThrow(/no tiene su evento/)
    mkdirSync(join(dir, 'Otra Cosa'))
    writeFileSync(join(dir, 'Otra Cosa', 'eventos.jsonl'), '')
    expect(a.ids()).toEqual(['p1'])
  })
  it('si alguien escribió por fuera, no escribe encima', () => {
    const a = new Almacen(dir, { ahora })
    a.crear([nace])
    appendFileSync(join(dir, 'p1', 'eventos.jsonl'), '\n')
    expect(() => a.anotar('p1', [hilo('a')])).toThrow(/cambió por fuera/)
    // al volver a abrirlo, lee lo que hay y sigue
    expect(a.anotar('p1', [hilo('a')]).orden).toEqual(['a'])
  })
  it('un proyecto de otro aparato no se toca sin tomarlo a propósito; tomarlo sube la época', () => {
    new Almacen(dir, { ahora, aparato: 'pc' }).crear([nace])
    const otro = new Almacen(dir, { ahora, aparato: '101' })
    expect(() => otro.estado('p1')).toThrow(/lo lleva otro aparato/)
    otro.abrir('p1', { tomar: true })
    otro.anotar('p1', [hilo('a')])
    const l = leer(readFileSync(join(dir, 'p1', 'eventos.jsonl'), 'utf8'))
    expect(l).toMatchObject({ valida: true, cadena: { dueno: '101', epoca: 2 } })
    // y el de antes ya no puede escribir: su época quedó vieja
    expect(() => new Almacen(dir, { ahora, aparato: 'pc' }).anotar('p1', [hilo('b')])).toThrow(/lo lleva otro aparato/)
  })
  it('no crea dos veces el mismo proyecto, ni uno sin su evento «proyecto», ni ids raros', () => {
    const a = new Almacen(dir, { ahora })
    a.crear([nace])
    expect(() => a.crear([nace])).toThrow(/Ya hay/)
    expect(() => a.crear([hilo('a')])).toThrow(/empieza por su evento/)
    expect(() => a.estado('../fuera')).toThrow(/no es un id/)
  })
  it('un evento que el sobre no admite no deja nada a medias', () => {
    const a = new Almacen(dir, { ahora })
    a.crear([nace])
    const antes = statSync(join(dir, 'p1', 'eventos.jsonl')).size
    expect(() => a.anotar('p1', [hilo('a'), { tipo: 'hilo', id: 'b', titulo: 'b', encargo: 'b', por: OPERADOR, de: 'x' } as unknown as EventoProyecto])).toThrow(/sobre/)
    expect(statSync(join(dir, 'p1', 'eventos.jsonl')).size).toBe(antes)
    expect(a.estado('p1')!.orden).toEqual([])
  })
})
