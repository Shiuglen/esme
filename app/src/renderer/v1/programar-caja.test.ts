import { describe, expect, it } from 'vitest'
import { validarProgramado } from '../../main/taller/agenda'
import { esfuerzoProgramado, ordenDeAgenda, vecesAlDia, vistaDePrograma, type PedidoPrograma } from './programar-caja'

const AHORA = new Date(2026, 10, 13, 8, 0).getTime()
const pedido = (p: Partial<PedidoPrograma> = {}): PedidoPrograma => ({ texto: 'Resume lo nuevo del repositorio', carpeta: '/home/yo/proyecto', programa: { modo: 'cada', cada: 30, unidad: 'minutos' }, esfuerzo: 'normal', ...p })

// 13-nov: desde la caja de Inicio se programa una vez, cada día o cada N minutos u horas, con el esfuerzo de la caja
describe('de lo elegido en la caja a la orden de la agenda', () => {
  it('cada 30 minutos, con el esfuerzo de la caja, en tu carpeta y con la IA que tenga sitio', () => {
    expect(ordenDeAgenda(pedido(), AHORA)).toEqual({ ok: true, cuando: 'cada 30 minutos',
      orden: { motor: null, carpeta: '/home/yo/proyecto', texto: 'Resume lo nuevo del repositorio', cuando: { tipo: 'cada', minutos: 30 }, esfuerzo: 'normal' } })
  })
  it('las horas se guardan en minutos', () => {
    const r = ordenDeAgenda(pedido({ programa: { modo: 'cada', cada: 2, unidad: 'horas' } }), AHORA)
    expect(r).toMatchObject({ ok: true, cuando: 'cada 2 horas', orden: { cuando: { tipo: 'cada', minutos: 120 } } })
  })
  it('cada día a una hora (todos, o de lunes a viernes) y una sola vez', () => {
    expect(ordenDeAgenda(pedido({ programa: { modo: 'diaria', hora: '09:00' } }), AHORA)).toMatchObject({ ok: true, cuando: 'cada día a las 9:00', orden: { cuando: { tipo: 'diaria', hora: 9, minuto: 0 } } })
    expect(ordenDeAgenda(pedido({ programa: { modo: 'diaria', hora: '07:30', laborables: true } }), AHORA)).toMatchObject({ ok: true, cuando: 'de lunes a viernes a las 7:30', orden: { cuando: { dias: [1, 2, 3, 4, 5] } } })
    expect(ordenDeAgenda(pedido({ programa: { modo: 'una', momento: '2026-11-14T09:00' } }), AHORA)).toMatchObject({ ok: true, cuando: 'mañana a las 9:00', orden: { cuando: { tipo: 'una', ms: new Date(2026, 10, 14, 9, 0).getTime() } } })
  })
  it('la IA elegida viaja; sin elegir, null (la que tenga sitio al lanzarse); sin carpeta, una nueva', () => {
    expect(ordenDeAgenda(pedido({ motor: 'gemini', carpeta: null }), AHORA)).toMatchObject({ ok: true, orden: { motor: 'gemini', carpeta: null } })
    expect(ordenDeAgenda(pedido(), AHORA)).toMatchObject({ ok: true, orden: { motor: null } })
  })
  it('el esfuerzo es el de la caja; Máximo (varias IAs a la vez) cuenta como A fondo, porque lo programado lo hace una', () => {
    for (const e of ['rapido', 'normal', 'a-fondo'] as const) expect(ordenDeAgenda(pedido({ esfuerzo: e }), AHORA)).toMatchObject({ ok: true, orden: { esfuerzo: e } })
    expect(ordenDeAgenda(pedido({ esfuerzo: 'maximo' }), AHORA)).toMatchObject({ ok: true, orden: { esfuerzo: 'a-fondo' } })
    expect(esfuerzoProgramado('maximo')).toBe('a-fondo')
  })
  it('sin texto, o con un cuándo que no vale, no hay orden y se dice por qué', () => {
    expect(ordenDeAgenda(pedido({ texto: '   ' }), AHORA)).toEqual({ ok: false, motivo: 'Escribe qué tiene que hacer.' })
    expect(ordenDeAgenda(pedido({ programa: { modo: 'cada', cada: 5, unidad: 'minutos' } }), AHORA)).toEqual({ ok: false, motivo: 'Como poco, cada 15 minutos: menos sería gastar por gastar.' })
    expect(ordenDeAgenda(pedido({ programa: { modo: 'una', momento: '2026-11-13T07:00' } }), AHORA)).toMatchObject({ ok: false, motivo: expect.stringContaining('ya pasó') })
  })
  it('toda orden que sale de aquí la acepta la agenda tal cual', () => {
    const programas: PedidoPrograma['programa'][] = [{ modo: 'cada', cada: 15, unidad: 'minutos' }, { modo: 'cada', cada: 168, unidad: 'horas' }, { modo: 'diaria', hora: '23:59', laborables: true }, { modo: 'una', momento: '2026-12-01T10:00' }]
    for (const programa of programas) for (const esfuerzo of ['rapido', 'normal', 'a-fondo', 'maximo'] as const) {
      const r = ordenDeAgenda(pedido({ programa, esfuerzo, texto: '  Mira el correo  ' }), AHORA)
      if (!r.ok) throw new Error(r.motivo)
      expect(validarProgramado(r.orden)).toEqual({ ok: true, valor: r.orden })
    }
  })
})

describe('lo elegido, dicho antes de programar', () => {
  it('una frase con cada cuánto y con qué esfuerzo', () => {
    expect(vistaDePrograma({ modo: 'cada', cada: 30, unidad: 'minutos' }, 'normal', AHORA)).toEqual({ ok: true, cuando: 'cada 30 minutos', frase: 'Se hará cada 30 minutos, con esfuerzo normal: 48 veces al día.' })
    expect(vistaDePrograma({ modo: 'diaria', hora: '09:00' }, 'maximo', AHORA)).toMatchObject({ frase: 'Se hará cada día a las 9:00, con esfuerzo a fondo.' })
    expect(vistaDePrograma({ modo: 'una', momento: '2026-11-13T21:15' }, 'rapido', AHORA)).toMatchObject({ frase: 'Se hará hoy a las 21:15, con esfuerzo rápido.' })
  })
  it('lo que se repite varias veces al día dice cuántas: es lo que se gasta', () => {
    const frase = (cada: number, unidad: 'minutos' | 'horas') => { const r = vistaDePrograma({ modo: 'cada', cada, unidad }, 'normal', AHORA); return r.ok ? r.frase : r.motivo }
    expect(frase(15, 'minutos')).toBe('Se hará cada 15 minutos, con esfuerzo normal: 96 veces al día.')
    expect(frase(2, 'horas')).toBe('Se hará cada 2 horas, con esfuerzo normal: 12 veces al día.')
    expect(frase(7, 'horas')).toBe('Se hará cada 7 horas, con esfuerzo normal: unas 3 veces al día.')
    expect(frase(12, 'horas')).toBe('Se hará cada 12 horas, con esfuerzo normal: 2 veces al día.')
    // una vez al día o menos ya lo dice el «cada»
    expect(frase(24, 'horas')).toBe('Se hará cada 24 horas, con esfuerzo normal.')
    expect(frase(100, 'horas')).toBe('Se hará cada 100 horas, con esfuerzo normal.')
    expect(vecesAlDia({ tipo: 'diaria', hora: 9, minuto: 0 })).toBeNull()
    expect(vecesAlDia({ tipo: 'una', ms: AHORA + 1 })).toBeNull()
  })
  it('o el motivo por el que no vale', () => {
    expect(vistaDePrograma({ modo: 'cada', cada: 200, unidad: 'horas' }, 'normal', AHORA)).toEqual({ ok: false, motivo: 'Como mucho, cada semana (168 horas).' })
  })
})
