import { describe, expect, it } from 'vitest'
import type { Traza, TurnoTraza } from '../../main/taller/traza'
import { duracionFina, finDeTurno, fraseDesglose, fraseTurno, geometriaCascada, MIN_ANCHO, nombreClase, repartoDe } from './leer-traza'
import { motivoFin } from './vista'

const turno = (o: Partial<TurnoTraza>): TurnoTraza => ({ n: 1, pedido: 'x', ms: null, motivo: null, error: null, herramientas: 0, fallidas: 0, tokens: null, tiempo: null, cascada: null, ...o })

describe('el desglose de una tarea, para leerlo de un vistazo', () => {
  it('el tiempo en partes que suman 100 (el redondeo no se come ni se inventa un punto), sin las que son cero', () => {
    expect(repartoDe({ modelo: 20_000, herramientas: 30_000, espera: 60_000, proveedor: 10_000 }).map((p) => [p.clave, p.pct]))
      .toEqual([['modelo', 17], ['herramientas', 25], ['espera', 50], ['proveedor', 8]])
    expect(repartoDe({ modelo: 1000, herramientas: 0, espera: 0, proveedor: 0 })).toEqual([{ clave: 'modelo', etiqueta: 'Pensando y escribiendo', ms: 1000, pct: 100 }])
    expect(repartoDe({ modelo: 0, herramientas: 0, espera: 0, proveedor: 0 })).toEqual([])
  })
  it('la frase de un turno dice lo que se sabe, y lo que no se sabe no lo inventa', () => {
    expect(fraseTurno(turno({ ms: 200_000, herramientas: 14, fallidas: 1, tokens: { entrada: 12_400, salida: 1000, pensamiento: 200 } })))
      .toBe('3:20 · 14 herramientas (1 falló) · 12,4 mil → 1,2 mil tokens')
    expect(fraseTurno(turno({ ms: 5000, herramientas: 1 }))).toBe('0:05 · 1 herramienta')
    expect(fraseTurno(turno({ herramientas: 3, fallidas: 2 }))).toBe('3 herramientas (2 fallaron)')
    expect(fraseTurno(turno({}))).toBe('')
  })
  it('cómo acabó cada turno: con las palabras de la línea de tiempo; si falló, lo dice; si sigue, está en marcha', () => {
    expect(finDeTurno(turno({ motivo: 'end_turn' }))).toBe(motivoFin('end_turn'))
    expect(finDeTurno(turno({ error: 'Internal error' }))).toBe('Falló')
    expect(finDeTurno(turno({}))).toBe('En marcha')
  })
  it('las clases de herramienta, en palabras (y la que no se conoce, tal cual)', () => {
    expect(nombreClase('execute')).toBe('Ejecutar')
    expect(nombreClase('other')).toBe('Otras')
    expect(nombreClase('rara')).toBe('rara')
  })

  const traza = (o: Partial<Traza>): Traza => ({ turnos: [], tiempo: null, porClase: [], lentas: [], fallidas: [], silencio: null, conHoras: false, ...o })
  it('la frase de la tarea se lee como una frase, no como un registro (quién, cuánto y en qué)', () => {
    const porClase = [{ clase: 'execute', veces: 23, fallidas: 2, ms: 98_000 }, { clase: 'read', veces: 51, fallidas: 0, ms: 53_000 }]
    expect(fraseDesglose(traza({ conHoras: true, turnos: [turno({ n: 1 }), turno({ n: 2 })], porClase,
      tiempo: { modelo: 382_000, herramientas: 151_000, espera: 60_000, proveedor: 18_000 } })))
      .toBe('10:11 de trabajo en 2 turnos: 6:22 pensando y escribiendo, 2:31 en 74 herramientas (2 fallaron), 1:00 esperándote y 0:18 esperando al proveedor.')
    expect(fraseDesglose(traza({ turnos: Array.from({ length: 15 }, (_, i) => turno({ n: i + 1 })), porClase: [{ clase: 'edit', veces: 523, fallidas: 3, ms: null }] })))
      .toBe('15 turnos y 523 herramientas (3 fallaron).')
    expect(fraseDesglose(traza({ turnos: [turno({})] }))).toBe('1 turno.')
    expect(fraseDesglose(traza({}))).toBe('')
  })
  it('la cascada en porcentajes del turno: cada barra en su sitio, visible aunque dure un instante, y tu espera dentro de su barra', () => {
    const g = geometriaCascada({ total: 100_000, omitidas: 0, proveedor: [], esperas: [[10_000, 30_000]], silencios: [[80_000, 95_000]],
      barras: [{ titulo: 'npm test', clase: 'execute', desde: 10_000, ms: 50_000, estado: 'completed' }, { titulo: 'Leer', clase: 'read', desde: 70_000, ms: 10, estado: 'completed' },
        { titulo: 'Al final', clase: 'read', desde: 99_990, ms: 10, estado: 'completed' }] })
    expect(g.barras[0]).toMatchObject({ izq: 10, ancho: 50, esperas: [{ izq: 0, ancho: 40 }] })   // te esperó el 40 % de esa barra
    expect(g.barras[1]).toMatchObject({ izq: 70, ancho: MIN_ANCHO, esperas: [] })                 // un instante también se ve
    expect(g.barras[2].izq + g.barras[2].ancho).toBeLessThanOrEqual(100)                         // y no se sale del turno
    expect(g.esperas).toEqual([{ izq: 10, ancho: 20 }])
    expect(g.silencios).toEqual([{ izq: 80, ancho: 15 }])
    expect(g.marcas.map((m) => m.texto)).toEqual(['0:00', '0:25', '0:50', '1:15', '1:40'])
  })

  it('lo que dura una herramienta, con décimas cuando es corto (0,4 s no es «0:00»)', () => {
    expect(duracionFina(400)).toBe('0,4 s')
    expect(duracionFina(4_250)).toBe('4,3 s')
    expect(duracionFina(12_400)).toBe('12 s')
    expect(duracionFina(75_000)).toBe('1:15')
  })
})
