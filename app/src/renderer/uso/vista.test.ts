import { describe, expect, it } from 'vitest'
import { anatomia, detalleDelTurno, diasSeguidos, filasDeTurnos, fmtEje, lecturaDeMochila, lecturaDeTurnos, mochilaDe, mochilaDelRango, PARTES, parteReleer, pesoDePartes, porPeso, rejillaActividad, releerDelRango } from './vista'

const d = (s: string) => new Date(`${s}T12:00:00`)

describe('diasSeguidos', () => {
  it('rellena los días sin datos con cero y acaba hoy', () => {
    const r = diasSeguidos([{ dia: '2026-10-10', costeUSD: 1, tokens: 100 }], d('2026-10-12'), 3)
    expect(r.map((x) => x.dia)).toEqual(['2026-10-10', '2026-10-11', '2026-10-12'])
    expect(r.map((x) => x.tokens)).toEqual([100, 0, 0])
  })
})

describe('rejillaActividad', () => {
  it('semanas completas que empiezan en lunes, con hoy dentro y el futuro marcado', () => {
    const g = rejillaActividad([], d('2026-10-12'), 4)   // 12-oct-2026 es lunes
    expect(g).toHaveLength(4)
    expect(g.every((s) => s.length === 7)).toBe(true)
    expect(g[3][0].dia).toBe('2026-10-12')
    expect(g[3][1].futuro).toBe(true)
  })
  it('niveles 0..4 por cuantiles; sin actividad, nivel 0', () => {
    const datos = [10, 20, 30, 40, 1000].map((t, i) => ({ dia: `2026-10-0${i + 5}`, costeUSD: 0, tokens: t }))
    const g = rejillaActividad(datos, d('2026-10-12'), 2).flat()
    const nivel = (dia: string) => g.find((c) => c.dia === dia)!.nivel
    expect(nivel('2026-10-12')).toBe(0)
    expect(nivel('2026-10-09')).toBe(4)
    expect(nivel('2026-10-05')).toBeGreaterThanOrEqual(1)
  })
})

describe('parteReleer', () => {
  it('dice qué parte del peso fue releer', () => {
    expect(parteReleer({ peso: 1_400, releer: 1_000, conCache: true })).toEqual({ fraccion: 1_000 / 1_400, texto: '71 % releer' })
    expect(parteReleer({ peso: 500, releer: 0, conCache: true }).texto).toBe('0 % releer')   // lo contó, y fue nada
  })
  it('sin dato de caché, o sin peso, no inventa un 0 %', () => {
    expect(parteReleer({ peso: 150, releer: 0, conCache: false })).toEqual({ fraccion: null, texto: 'sin dato de relectura' })
    expect(parteReleer({ peso: 0, releer: 0, conCache: true }).fraccion).toBeNull()
  })
  it('nunca se sale de 0 a 100 %', () => expect(parteReleer({ peso: 10, releer: 25, conCache: true }).fraccion).toBe(1))
})

describe('releerDelRango', () => {
  const claude = { proveedor: 'claude-code', conCache: true }, qwen = { proveedor: 'qwen-code', conCache: false }
  it('es sobre el peso entero, como la barra, y dice quién no cuenta su caché', () => {
    expect(releerDelRango({ peso: 3_100, releer: 1_100, porProveedor: [claude, qwen] })).toEqual({ fraccion: 1_100 / 3_100, mudos: ['qwen-code'] })
    expect(releerDelRango({ peso: 1_600, releer: 1_100, porProveedor: [claude] })).toEqual({ fraccion: 1_100 / 1_600, mudos: [] })
  })
  it('a quien calla lo nombra como la persona lo conoce: el proveedor, no el id del motor', () => {
    const conNombre = [claude, { proveedor: 'qwen', corto: 'Qwen', conCache: false }, { proveedor: 'agente:opencode', corto: 'OpenCode', conCache: false }]
    expect(releerDelRango({ peso: 3_100, releer: 1_100, porProveedor: conNombre }).mudos).toEqual(['Qwen', 'OpenCode'])
  })
  it('si ninguno la cuenta, o no hay peso, no hay cifra: no se inventa un 0 %', () => {
    expect(releerDelRango({ peso: 9, releer: 0, porProveedor: [qwen] })).toEqual({ fraccion: null, mudos: ['qwen-code'] })
    expect(releerDelRango({ peso: 0, releer: 0, porProveedor: [claude] }).fraccion).toBeNull()
  })
})

describe('anatomia', () => {
  const p = { releer: 680, nuevo: 140, cache: 70, respuesta: 110 }
  it('reparte el peso en sus cuatro partes, siempre en el mismo orden', () => {
    const a = anatomia(p)
    expect(a.map((x) => x.id)).toEqual(['releer', 'nuevo', 'respuesta', 'cache'])
    expect(a.map((x) => x.fraccion)).toEqual([0.68, 0.14, 0.11, 0.07])
    expect(a.reduce((s, x) => s + x.fraccion, 0)).toBeCloseTo(1)
    expect(pesoDePartes(p)).toBe(1_000)
  })
  it('el color es de la parte, no de su tamaño: una parte a cero no mueve las demás', () => {
    const a = anatomia({ ...p, releer: 0 })
    expect(a.map((x) => x.color)).toEqual(PARTES.map((x) => x.color))
    expect(a[0]).toMatchObject({ id: 'releer', valor: 0, fraccion: 0 })
  })
  it('sin peso o con cifras raras: todo 0, nunca NaN', () => {
    expect(anatomia({ releer: 0, nuevo: 0, cache: 0, respuesta: 0 }).every((x) => x.fraccion === 0)).toBe(true)
    expect(anatomia({ releer: NaN, nuevo: -5, cache: 10, respuesta: 0 }).map((x) => x.fraccion)).toEqual([0, 0, 0, 1])
  })
})

describe('lecturaDeTurnos', () => {
  const t = (releer: number) => ({ releer, nuevo: 10, cache: 0, respuesta: 5 })
  const fmt = (n: number) => String(n)
  it('dice cuánto se multiplicó lo releído del primer turno al último', () => {
    expect(lecturaDeTurnos([t(12), t(80), t(312)], 3, fmt)).toBe('Releer pasó de 12 en el turno 1 a 312 en el 3: se multiplicó por 26.')
    expect(lecturaDeTurnos([t(100), t(250)], 2, fmt)).toBe('Releer pasó de 100 en el turno 1 a 250 en el 2: se multiplicó por 2,5.')
  })
  it('si creció poco lo dice en porcentaje, y si no creció no lo adorna', () => {
    expect(lecturaDeTurnos([t(100), t(140)], 2, fmt)).toBe('Releer pasó de 100 en el turno 1 a 140 en el 2: creció un 40 %.')
    expect(lecturaDeTurnos([t(100), t(90)], 2, fmt)).toBe('Releer no creció: 100 en el turno 1 y 90 en el 2.')
  })
  it('si solo viajan los últimos turnos, la cuenta empieza donde toca', () => {
    expect(lecturaDeTurnos([t(0), t(50)], 75, fmt)).toBe('En el turno 74 no había nada que releer; en el 75 ya fueron 50.')
  })
  it('con un solo turno o sin dato de relectura no dice nada', () => {
    expect(lecturaDeTurnos([t(40)], 1, fmt)).toBeNull()
    expect(lecturaDeTurnos([t(0), t(0)], 2, fmt)).toBeNull()
  })
})

describe('la gráfica turno a turno', () => {
  const t = (releer: number, nuevo = 10, cache = 0, respuesta = 5) => ({ releer, nuevo, cache, respuesta })
  it('cada fila lleva su número de turno de verdad y su peso', () => {
    expect(filasDeTurnos([t(12), t(80)], 2)).toEqual([{ turno: 1, releer: 12, nuevo: 10, cache: 0, respuesta: 5, peso: 27 }, { turno: 2, releer: 80, nuevo: 10, cache: 0, respuesta: 5, peso: 95 }])
  })
  it('si solo viajan los últimos turnos, el número empieza donde toca', () => {
    expect(filasDeTurnos([t(1), t(2), t(3)], 75).map((f) => f.turno)).toEqual([73, 74, 75])
  })
  it('lo que no es una cantidad no pinta una columna rota', () => {
    expect(filasDeTurnos([{ releer: Number.NaN, nuevo: -4, cache: 3, respuesta: 5 }], 1)).toEqual([{ turno: 1, releer: 0, nuevo: 0, cache: 3, respuesta: 5, peso: 8 }])
  })
  it('el eje dice cantidades redondas, sin decimales de relleno', () => {
    expect([0, 950, 150_000, 1_500_000, 2_000_000].map(fmtEje)).toEqual(['0', '950', '150 mil', '1,5 M', '2 M'])
  })
  it('al pasar por un turno salen las cuatro partes, en el orden fijo, con su porción', () => {
    const d = detalleDelTurno(t(60, 20, 10, 10), true)
    expect(d.peso).toBe(100)
    expect(d.lineas.map((l) => [l.id, l.valor, l.fraccion])).toEqual([['releer', 60, 0.6], ['nuevo', 20, 0.2], ['respuesta', 10, 0.1], ['cache', 10, 0.1]])
    expect(d.nota).toBeNull()
  })
  it('el primer turno de un proveedor con caché dice que releyó 0: es un dato', () => {
    expect(detalleDelTurno(t(0, 30, 0, 10), true).lineas.map((l) => l.id)).toEqual(['releer', 'nuevo', 'respuesta', 'cache'])
  })
  it('si el proveedor no cuenta su caché, releer y guardar no salen como 0: se dice que no hay dato', () => {
    const d = detalleDelTurno(t(0, 30, 0, 10), false)
    expect(d.lineas.map((l) => [l.id, l.fraccion])).toEqual([['nuevo', 0.75], ['respuesta', 0.25]])
    expect(d.nota).toBe('Este proveedor no cuenta su caché: lo releído va dentro de «leer de nuevas».')
  })
})

describe('porPeso', () => {
  it('ordena de la que más pesa a la que menos sin tocar la lista', () => {
    const filas = [{ peso: 1 }, { peso: 9 }, { peso: 4 }]
    expect(porPeso(filas).map((f) => f.peso)).toEqual([9, 4, 1])
    expect(filas.map((f) => f.peso)).toEqual([1, 9, 4])
  })
})

describe('la mochila de una tarea', () => {
  const fmt = (n: number) => String(n)

  it('pesa lo que cada llamada después de la primera volvió a cargar, sobre lo releído', () => {
    // 10 llamadas con una base de 60.000: nueve la releyeron, 540.000 de las 900.000 fichas releídas
    expect(mochilaDe({ base: 60_000, llamadas: 10, releidas: 900_000 })).toEqual({ base: 60_000, llamadas: 10, fraccion: 0.6 })
  })

  it('sin base o sin llamadas no hay mochila que contar: el motor no las da', () => {
    expect(mochilaDe({ llamadas: 10, releidas: 900_000 })).toBeNull()
    expect(mochilaDe({ base: 60_000, releidas: 900_000 })).toBeNull()
    expect(mochilaDe({})).toBeNull()
  })

  it('si la cuenta gruesa da más de lo que la tarea releyó, no inventa un porcentaje', () => {
    expect(mochilaDe({ base: 60_000, llamadas: 10, releidas: 100_000 })?.fraccion).toBeNull()
    expect(mochilaDe({ base: 60_000, llamadas: 1, releidas: 0 })?.fraccion).toBeNull()   // una sola llamada no relee nada
  })

  it('se dice en una frase, con el porcentaje solo si se sabe', () => {
    expect(lecturaDeMochila(mochilaDe({ base: 60_000, llamadas: 10, releidas: 900_000 }), fmt))
      .toBe('Hizo 10 llamadas al modelo y cada una empezó con 60000 fichas ya puestas antes de trabajar: las instrucciones y las herramientas que lleva el motor, más tu encargo. Volver a cargar esa mochila fue cerca del 60 % de lo releído.')
    expect(lecturaDeMochila(mochilaDe({ base: 60_000, llamadas: 10, releidas: 100_000 }), fmt)).not.toContain('%')
    expect(lecturaDeMochila(mochilaDe({ base: 60_000, llamadas: 1 }), fmt)).toMatch(/^Su única llamada al modelo empezó con 60000 fichas/)
    expect(lecturaDeMochila(null, fmt)).toBeNull()
  })

  it('la del rango es la de la tarea más reciente que la tenga', () => {
    expect(mochilaDelRango([{}, { base: 19_765 }, { base: 61_384 }])).toBe(19_765)
    expect(mochilaDelRango([{}, { llamadas: 3 }])).toBeNull()
  })
})
