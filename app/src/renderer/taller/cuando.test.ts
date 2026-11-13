import { describe, it, expect } from 'vitest'
import { CADA_MAX, CADA_MIN, cuandoDe, fraseCuando, fraseProgramado, momentoDePartida, reglaDe } from './cuando'
import * as agenda from '../../main/taller/agenda'

const SAB_2230 = new Date(2026, 9, 17, 22, 30).getTime()   // sábado
const SAB_0200 = new Date(2026, 9, 17, 2, 0).getTime()

describe('de la opción elegida a la regla de la agenda', () => {
  it('ahora no programa nada', () => { expect(cuandoDe({ modo: 'ahora' }, SAB_2230)).toBeNull() })
  it('esta noche: las 3:00 que vienen (si ya es de madrugada antes de las 3, hoy mismo)', () => {
    expect(cuandoDe({ modo: 'noche' }, SAB_2230)).toEqual({ tipo: 'una', ms: new Date(2026, 9, 18, 3, 0).getTime() })
    expect(cuandoDe({ modo: 'noche' }, SAB_0200)).toEqual({ tipo: 'una', ms: new Date(2026, 9, 17, 3, 0).getTime() })
  })
  it('mañana a las 9:00', () => {
    expect(cuandoDe({ modo: 'manana' }, SAB_2230)).toEqual({ tipo: 'una', ms: new Date(2026, 9, 18, 9, 0).getTime() })
  })
  it('cada día a una hora, todos los días o solo laborables', () => {
    expect(cuandoDe({ modo: 'diaria', hora: '07:30' }, SAB_2230)).toEqual({ tipo: 'diaria', hora: 7, minuto: 30 })
    expect(cuandoDe({ modo: 'diaria', hora: '07:30', laborables: true }, SAB_2230)).toEqual({ tipo: 'diaria', hora: 7, minuto: 30, dias: [1, 2, 3, 4, 5] })
    expect(cuandoDe({ modo: 'diaria', hora: 'nada' }, SAB_2230)).toBeNull()
  })
})

describe('la regla dicha en una frase', () => {
  it('se lee como lo dirías tú', () => {
    expect(fraseCuando({ tipo: 'diaria', hora: 7, minuto: 5 })).toBe('Cada día a las 7:05')
    expect(fraseCuando({ tipo: 'diaria', hora: 7, minuto: 0, dias: [1, 2, 3, 4, 5] })).toBe('De lunes a viernes a las 7:00')
    expect(fraseCuando({ tipo: 'diaria', hora: 20, minuto: 0, dias: [0, 6] })).toBe('Sábados y domingos a las 20:00')
    expect(fraseCuando({ tipo: 'una', ms: new Date(2026, 9, 18, 3, 0).getTime() }, SAB_2230)).toBe('Mañana a las 3:00')
    expect(fraseCuando({ tipo: 'una', ms: new Date(2026, 9, 17, 23, 15).getTime() }, SAB_2230)).toBe('Hoy a las 23:15')
  })
})

describe('cada cierto tiempo, dicho como lo dirías', () => {
  it('minutos, horas, días y la semana', () => {
    expect(fraseCuando({ tipo: 'cada', minutos: 15 })).toBe('Cada 15 minutos')
    expect(fraseCuando({ tipo: 'cada', minutos: 60 })).toBe('Cada hora')
    expect(fraseCuando({ tipo: 'cada', minutos: 180 })).toBe('Cada 3 horas')
    expect(fraseCuando({ tipo: 'cada', minutos: 1440 })).toBe('Cada 24 horas')
    expect(fraseCuando({ tipo: 'cada', minutos: 2880 })).toBe('Cada 2 días')
    expect(fraseCuando({ tipo: 'cada', minutos: 10_080 })).toBe('Cada semana')
  })
})

// 13-nov: desde la caja se programa una vez, cada día o cada N minutos u horas (la agenda ya lo aceptaba: PR #83)
describe('una vez, en el momento que elijas', () => {
  it('el día y la hora del campo, si aún no han pasado', () => {
    expect(reglaDe({ modo: 'una', momento: '2026-10-18T09:30' }, SAB_2230)).toEqual({ ok: true, cuando: { tipo: 'una', ms: new Date(2026, 9, 18, 9, 30).getTime() } })
    expect(reglaDe({ modo: 'una', momento: '2026-10-17T22:00' }, SAB_2230)).toEqual({ ok: false, motivo: 'Esa hora ya pasó: elige una que esté por venir.' })
    expect(reglaDe({ modo: 'una', momento: '' }, SAB_2230)).toEqual({ ok: false, motivo: 'Elige el día y la hora.' })
  })
  it('parte de mañana a las 9:00', () => {
    expect(momentoDePartida(SAB_2230)).toBe('2026-10-18T09:00')
    expect(reglaDe({ modo: 'una', momento: momentoDePartida(SAB_2230) }, SAB_2230)).toEqual({ ok: true, cuando: cuandoDe({ modo: 'manana' }, SAB_2230) })
  })
})

describe('cada N minutos u horas', () => {
  it('se pasa a minutos, que es lo que guarda la agenda', () => {
    expect(reglaDe({ modo: 'cada', cada: 30, unidad: 'minutos' }, SAB_2230)).toEqual({ ok: true, cuando: { tipo: 'cada', minutos: 30 } })
    expect(reglaDe({ modo: 'cada', cada: 2, unidad: 'horas' }, SAB_2230)).toEqual({ ok: true, cuando: { tipo: 'cada', minutos: 120 } })
    expect(reglaDe({ modo: 'cada', cada: 1.5, unidad: 'horas' }, SAB_2230)).toEqual({ ok: true, cuando: { tipo: 'cada', minutos: 90 } })
    expect(cuandoDe({ modo: 'cada', cada: 168, unidad: 'horas' }, SAB_2230)).toEqual({ tipo: 'cada', minutos: 10_080 })
  })
  it('de 15 minutos a una semana, y dice por qué no', () => {
    expect(reglaDe({ modo: 'cada', cada: 14, unidad: 'minutos' }, SAB_2230)).toEqual({ ok: false, motivo: 'Como poco, cada 15 minutos: menos sería gastar por gastar.' })
    expect(reglaDe({ modo: 'cada', cada: 169, unidad: 'horas' }, SAB_2230)).toEqual({ ok: false, motivo: 'Como mucho, cada semana (168 horas).' })
    for (const cada of [0, -5, Number.NaN, 20.5]) expect(reglaDe({ modo: 'cada', cada, unidad: 'minutos' }, SAB_2230).ok, String(cada)).toBe(false)
    expect(cuandoDe({ modo: 'cada', cada: 5, unidad: 'minutos' }, SAB_2230)).toBeNull()
  })
  it('los límites son los de la agenda, y lo que pasa aquí lo acepta ella', () => {
    expect([CADA_MIN, CADA_MAX]).toEqual([agenda.CADA_MIN, agenda.CADA_MAX])
    const programas = [{ modo: 'cada', cada: 15, unidad: 'minutos' }, { modo: 'cada', cada: 168, unidad: 'horas' }, { modo: 'diaria', hora: '09:00', laborables: true },
      { modo: 'una', momento: '2026-10-18T09:30' }, { modo: 'noche' }] as const
    for (const o of programas) {
      const r = reglaDe(o, SAB_2230)
      expect(r.ok && agenda.validarProgramado({ motor: null, carpeta: null, texto: 'x', cuando: r.cuando }).ok, o.modo).toBe(true)
    }
  })
})

describe('una fila de Programado, en frases', () => {
  const proxima = new Date(2026, 9, 18, 9, 0).getTime()
  it('cada cuánto, con quién y qué esfuerzo, y cuándo toca', () => {
    expect(fraseProgramado({ cuando: { tipo: 'cada', minutos: 30 }, activo: true, esfuerzo: 'normal', proxima: new Date(2026, 9, 17, 23, 0).getTime() }, null, SAB_2230))
      .toBe('Cada 30 minutos, con la IA que tenga sitio y esfuerzo normal. La próxima, hoy a las 23:00.')
    expect(fraseProgramado({ cuando: { tipo: 'diaria', hora: 9, minuto: 0 }, activo: true, esfuerzo: 'a-fondo', proxima }, 'Claude', SAB_2230))
      .toBe('Cada día a las 9:00, con Claude y esfuerzo a fondo. La próxima, mañana a las 9:00.')
  })
  it('una sola vez no repite su hora; sin esfuerzo elegido no lo inventa; en pausa lo dice', () => {
    expect(fraseProgramado({ cuando: { tipo: 'una', ms: proxima }, activo: true, proxima }, 'Gemini', SAB_2230)).toBe('Mañana a las 9:00, con Gemini.')
    expect(fraseProgramado({ cuando: { tipo: 'cada', minutos: 60 }, activo: false, esfuerzo: 'rapido', proxima: null }, 'Claude', SAB_2230)).toBe('En pausa: cada hora, con Claude y esfuerzo rápido.')
  })
  it('sin «·»', () => {
    expect(fraseProgramado({ cuando: { tipo: 'cada', minutos: 30 }, activo: true, esfuerzo: 'normal', proxima }, 'Claude', SAB_2230)).not.toContain('·')
  })
})

describe('una hora que no existe no programa nada', () => {
  it('las 25:00, las 9:75 o nada: «Pon a qué hora.»', () => {
    for (const hora of ['25:00', '9:75', '', 'a las nueve']) expect(reglaDe({ modo: 'diaria', hora }, SAB_2230)).toEqual({ ok: false, motivo: 'Pon a qué hora.' })
    expect(reglaDe({ modo: 'diaria', hora: '23:59' }, SAB_2230)).toMatchObject({ ok: true })
  })
})
