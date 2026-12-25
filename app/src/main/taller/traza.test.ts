import { describe, expect, it } from 'vitest'
import { trazaDe } from './traza'
import type { EventoGuardado } from './taller'

const usuario = (texto: string, ts?: number): EventoGuardado => ({ tipo: 'usuario', texto, ...(ts !== undefined ? { ts } : {}) })
const herr = (id: string, estado: string, extra: Partial<Extract<EventoGuardado, { tipo: 'herramienta' }>> = {}): EventoGuardado => ({ tipo: 'herramienta', id, estado, ...extra })
const fin = (ms: number, extra: object = {}): EventoGuardado => ({ tipo: 'fin', motivo: 'end_turn', ms, ...extra })

describe('la traza de una tarea: en qué se fue el tiempo, qué gastó cada turno y qué falló', () => {
  it('sin hora (las tareas de antes): cuenta turnos, herramientas y fallos, y no inventa tiempos', () => {
    const t = trazaDe([
      usuario('Arregla el reloj\ncon cuidado'),
      herr('h1', 'pending', { titulo: 'Leer a.ts', clase: 'read' }), herr('h1', 'completed'),
      herr('h2', 'pending', { titulo: 'npm test', clase: 'execute' }), herr('h2', 'failed', { detalle: 'exit 1' }),
      fin(5000),
      usuario('otra'), herr('h3', 'completed', { titulo: 'Editar b.ts', clase: 'edit' }), fin(2000),
    ])
    expect(t.conHoras).toBe(false)
    expect(t.turnos).toEqual([
      { n: 1, pedido: 'Arregla el reloj', ms: 5000, motivo: 'end_turn', error: null, herramientas: 2, fallidas: 1, tokens: null, tiempo: null, cascada: null },
      { n: 2, pedido: 'otra', ms: 2000, motivo: 'end_turn', error: null, herramientas: 1, fallidas: 0, tokens: null, tiempo: null, cascada: null },
    ])
    expect(t.porClase).toEqual([
      { clase: 'read', veces: 1, fallidas: 0, ms: null }, { clase: 'execute', veces: 1, fallidas: 1, ms: null }, { clase: 'edit', veces: 1, fallidas: 0, ms: null },
    ])
    expect(t.fallidas).toEqual([{ titulo: 'npm test', clase: 'execute', detalle: 'exit 1' }])
    expect(t).toMatchObject({ tiempo: null, lentas: [], silencio: null })
  })

  it('con hora: el modelo, las herramientas, tu espera y el proveedor, sin contar dos veces el mismo rato', () => {
    const t = trazaDe([
      usuario('Pasa los tests', 0),
      herr('h1', 'pending', { titulo: 'npm test', clase: 'execute', ts: 1000 }),
      { tipo: 'permiso', titulo: 'npm test', clase: 'execute', concedido: true, ms: 60_000, ts: 61_000 },   // te esperó 1 min
      herr('h1', 'in_progress', { ts: 61_000 }), herr('h1', 'completed', { ts: 91_000 }),
      { tipo: 'reintento', ms: 10_000, motivo: 'Rate limit', ts: 95_000 },                                  // el proveedor, 10 s
      { tipo: 'texto', texto: 'listo', ts: 106_000 },
      fin(120_000, { ts: 120_000, tokens: { entrada: 5000, salida: 300, pensamiento: 0 } }),
    ])
    const tiempo = { modelo: 20_000, herramientas: 30_000, espera: 60_000, proveedor: 10_000 }
    expect(t.turnos[0]).toMatchObject({ ms: 120_000, tokens: { entrada: 5000, salida: 300, pensamiento: 0 }, tiempo })
    expect(t.tiempo).toEqual(tiempo)
    expect(t.lentas).toEqual([{ titulo: 'npm test', clase: 'execute', ms: 30_000 }])   // lo que tardó ella, no lo que tardaste tú
    expect(t.porClase).toEqual([{ clase: 'execute', veces: 1, fallidas: 0, ms: 30_000 }])
  })

  it('dos herramientas a la vez no suman dos veces el mismo rato', () => {
    const t = trazaDe([
      usuario('x', 0), herr('a', 'pending', { titulo: 'Leer a', clase: 'read', ts: 0 }), herr('b', 'pending', { titulo: 'Leer b', clase: 'read', ts: 0 }),
      herr('a', 'completed', { ts: 10_000 }), herr('b', 'completed', { ts: 20_000 }), fin(30_000, { ts: 30_000 }),
    ])
    expect(t.turnos[0].tiempo).toEqual({ modelo: 10_000, herramientas: 20_000, espera: 0, proveedor: 0 })
    expect(t.porClase).toEqual([{ clase: 'read', veces: 2, fallidas: 0, ms: 30_000 }])   // por clase, cada una lo suyo
  })

  it('el silencio más largo: sin herramienta, permiso ni reintento en marcha, y dice después de qué', () => {
    const t = trazaDe([
      usuario('x', 0),
      herr('h1', 'pending', { titulo: 'Leer a.ts', clase: 'read', ts: 1000 }), herr('h1', 'completed', { ts: 2000 }),
      { tipo: 'pensamiento', texto: '…', ts: 152_000 },                                        // 150 s callado
      herr('h2', 'pending', { titulo: 'npm test', clase: 'execute', ts: 153_000 }), herr('h2', 'completed', { ts: 353_000 }),   // 200 s, pero trabajando
      fin(360_000, { ts: 360_000 }),
    ])
    expect(t.silencio).toEqual({ ms: 150_000, despues: '«Leer a.ts»' })
  })

  it('un silencio corto no es un atasco', () => {
    const t = trazaDe([usuario('x', 0), { tipo: 'texto', texto: 'a', ts: 20_000 }, fin(25_000, { ts: 25_000 })])
    expect(t.silencio).toBeNull()
  })

  it('un turno que acaba en error: dura lo que dice su hora, dice por qué, y sus tokens no se saben', () => {
    const t = trazaDe([
      usuario('x', 0), { tipo: 'texto', texto: 'a', ts: 1000 }, { tipo: 'fallo', mensaje: 'Internal error', ts: 8000 },
      { tipo: 'fallo', mensaje: 'No queda otro motor tuyo con cuenta y cuota para seguir', ts: 8000 },
    ])
    expect(t.turnos[0]).toMatchObject({ ms: 8000, motivo: null, error: 'Internal error', tokens: null })
  })

  it('las que fallaron, en orden y como mucho ocho; las más lentas, tres', () => {
    const ev: EventoGuardado[] = [usuario('x', 0)]
    for (let i = 0; i < 10; i++) ev.push(herr(`f${i}`, 'pending', { titulo: `falla ${i}`, clase: 'execute', ts: i * 1000 }), herr(`f${i}`, 'failed', { ts: i * 1000 + (i + 1) * 100 }))
    const t = trazaDe([...ev, fin(20_000, { ts: 20_000 })])
    expect(t.fallidas.map((f) => f.titulo)).toEqual(['falla 0', 'falla 1', 'falla 2', 'falla 3', 'falla 4', 'falla 5', 'falla 6', 'falla 7'])
    expect(t.lentas.map((l) => l.titulo)).toEqual(['falla 9', 'falla 8', 'falla 7'])
    expect(t.turnos[0]).toMatchObject({ herramientas: 10, fallidas: 10 })
  })

  it('la cascada del turno: cada herramienta en su sitio y su tamaño, tu espera, el proveedor y los atascos, desde el inicio del turno', () => {
    const B = 5_000_000   // la hora no empieza en cero: la cascada se mide desde el inicio del turno
    const t = trazaDe([
      usuario('x', B),
      herr('h1', 'pending', { titulo: 'npm test', clase: 'execute', ts: B + 1000 }),
      { tipo: 'permiso', titulo: 'npm test', clase: 'execute', concedido: true, ms: 60_000, ts: B + 61_000 },
      herr('h1', 'completed', { ts: B + 91_000 }),
      herr('h2', 'pending', { titulo: 'Leer a.ts', clase: 'read', ts: B + 92_000 }), herr('h2', 'failed', { ts: B + 93_000, detalle: 'ENOENT' }),
      { tipo: 'reintento', ms: 10_000, motivo: 'Rate limit', ts: B + 95_000 },
      { tipo: 'texto', texto: 'listo', ts: B + 150_000 },   // 45 s callado después del proveedor
      fin(160_000, { ts: B + 160_000 }),
    ])
    expect(t.turnos[0].cascada).toEqual({
      total: 160_000,
      barras: [{ titulo: 'npm test', clase: 'execute', desde: 1000, ms: 90_000, estado: 'completed' },
        { titulo: 'Leer a.ts', clase: 'read', desde: 92_000, ms: 1000, estado: 'failed', detalle: 'ENOENT' }],
      esperas: [[1000, 61_000]], proveedor: [[95_000, 105_000]], silencios: [[105_000, 150_000]], omitidas: 0,
    })
    expect(t.silencio).toEqual({ ms: 45_000, despues: 'esperar al proveedor' })
  })

  it('una cascada con cientos de herramientas guarda las 120 más largas, en orden, y dice cuántas omitió', () => {
    const ev: EventoGuardado[] = [usuario('x', 0)]
    for (let i = 0; i < 130; i++) ev.push(herr(`h${i}`, 'pending', { titulo: `h${i}`, clase: 'read', ts: i * 100 }), herr(`h${i}`, 'completed', { ts: i * 100 + (i < 10 ? 1 : 50) }))
    const c = trazaDe([...ev, fin(20_000, { ts: 20_000 })]).turnos[0].cascada!
    expect(c.barras).toHaveLength(120)
    expect(c.omitidas).toBe(10)
    expect(c.barras[0].titulo).toBe('h10')   // las diez más cortas (h0…h9, 1 ms) se omiten
    expect(c.barras.every((b, i) => i === 0 || c.barras[i - 1].desde <= b.desde)).toBe(true)
  })

  it('solo los últimos ocho turnos traen su cascada (lo que se ve), y sin hora no hay cascada', () => {
    const ev: EventoGuardado[] = []
    for (let i = 0; i < 10; i++) ev.push(usuario(`t${i}`, i * 10_000), fin(5000, { ts: i * 10_000 + 5000 }))
    expect(trazaDe(ev).turnos.map((x) => x.cascada !== null)).toEqual([false, false, true, true, true, true, true, true, true, true])
    expect(trazaDe([usuario('x'), fin(5000)]).turnos[0].cascada).toBeNull()
  })

  it('lo que un motor anuncia al abrir su sesión (sus opciones, su uso) no es un turno: el primero empieza con tu mensaje', () => {
    const t = trazaDe([
      { tipo: 'opciones', opciones: [{ id: 'model', nombre: 'Modelo', actual: 'a', valores: [] }], ts: 0 }, { tipo: 'uso', entrada: 0, salida: 0, ts: 0 },
      usuario('Arregla el reloj', 10), fin(1000, { ts: 1010 }),
    ])
    expect(t.turnos.map((x) => x.pedido)).toEqual(['Arregla el reloj'])
  })
})
