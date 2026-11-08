import { describe, expect, it } from 'vitest'
import { contextoDeReanudacion, turnosDe } from './reanudar'
import type { EventoGuardado } from './taller'

const ev = (...e: EventoGuardado[]) => e

describe('turnosDe: lo que pasó en cada turno, sacado de los eventos guardados', () => {
  it('cada turno lleva lo que se pidió, lo último que dijo el motor, sus herramientas y cómo acabó', () => {
    const t = turnosDe(ev(
      { tipo: 'usuario', texto: 'Arregla el reloj' },
      { tipo: 'texto', texto: 'Miro el ' }, { tipo: 'texto', texto: 'código.' },
      { tipo: 'herramienta', id: 'h1', titulo: 'leer reloj.ts', estado: 'pending' },
      { tipo: 'herramienta', id: 'h1', estado: 'completed' },   // la misma herramienta, otra vez: cuenta una
      { tipo: 'herramienta', id: 'h2', titulo: 'editar reloj.ts' },
      { tipo: 'texto', texto: 'Listo: el reloj ya no se adelanta.' },
      { tipo: 'fin', motivo: 'end_turn', ms: 10 },
      { tipo: 'usuario', texto: 'Ahora en verde' },
      { tipo: 'fallo', mensaje: 'La sesión del motor está cerrada.' },
    ))
    expect(t).toEqual([
      { pedido: 'Arregla el reloj', respuesta: 'Listo: el reloj ya no se adelanta.', herramientas: 2, fin: 'end_turn' },
      { pedido: 'Ahora en verde', respuesta: '', herramientas: 0, fin: 'fallo: La sesión del motor está cerrada.' },
    ])
  })
  it('si tras la última herramienta no dijo nada, vale lo que dijo antes', () => {
    const t = turnosDe(ev({ tipo: 'usuario', texto: 'x' }, { tipo: 'texto', texto: 'Voy a probarlo.' }, { tipo: 'herramienta', id: 'h', titulo: 'npm test' }, { tipo: 'fin', motivo: 'end_turn', ms: 1 }))
    expect(t[0].respuesta).toBe('Voy a probarlo.')
  })
  it('lo que llega antes del primer pedido (opciones, la copia) no es un turno', () => {
    expect(turnosDe(ev({ tipo: 'copia', texto: 'aviso' }, { tipo: 'texto', texto: 'suelto' }, { tipo: 'herramienta', id: 'h0', titulo: 'preparar' }, { tipo: 'fin', motivo: 'end_turn', ms: 1 }))).toEqual([])
  })
})

describe('contextoDeReanudacion: el motor nuevo no empieza a ciegas (B-06, B-61)', () => {
  const eventos = ev(
    { tipo: 'usuario', texto: 'Arregla el reloj' }, { tipo: 'texto', texto: 'Listo: cambié reloj.ts.' }, { tipo: 'fin', motivo: 'end_turn', ms: 1 },
    { tipo: 'usuario', texto: 'Ahora en verde' }, { tipo: 'texto', texto: 'Hecho, ahora es verde.' }, { tipo: 'fin', motivo: 'end_turn', ms: 1 },
  )
  it('lleva el encargo, lo pedido y lo respondido en cada turno, y avisa de que los cambios ya están en la carpeta', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos })
    expect(c).toContain('Arregla el reloj')
    expect(c).toContain('Listo: cambié reloj.ts.')
    expect(c).toContain('Ahora en verde')
    expect(c).toContain('Hecho, ahora es verde.')
    expect(c).toMatch(/git (status|diff)/)
    expect(c.indexOf('Arregla el reloj')).toBeLessThan(c.indexOf('Ahora en verde'))
    expect(c.endsWith('\n\n')).toBe(true)   // el pedido de ahora va detrás, separado
  })
  it('el primer turno, que es el encargo, no se repite dos veces', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos })
    expect(c.split('Arregla el reloj')).toHaveLength(2)
  })
  it('a mitad de un turno lo dice: lo que ya cambió sigue en la carpeta', () => {
    expect(contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos, aMedias: true })).toMatch(/a mitad/i)
  })
  it('una tarea larga no se come el mensaje: quedan los últimos turnos y se dice cuántos se omitieron', () => {
    const muchos: EventoGuardado[] = []
    for (let i = 0; i < 40; i++) muchos.push({ tipo: 'usuario', texto: `pedido ${i} ${'x'.repeat(500)}` }, { tipo: 'texto', texto: `respuesta ${i} ${'y'.repeat(2000)}` })
    const c = contextoDeReanudacion({ encargo: 'pedido 0', eventos: muchos })
    expect(c.length).toBeLessThan(12_000)
    expect(c).toContain('respuesta 39')
    expect(c).not.toContain('respuesta 1 ')
    expect(c).toMatch(/omit/i)
  })
  it('sin turnos guardados, al menos el encargo', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos: [] })
    expect(c).toContain('Arregla el reloj')
  })
})
