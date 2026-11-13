import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { proximaVez, tocan, validarProgramado, leerAgenda, guardarAgenda, lanzarProgramadas, type Programado } from './agenda'

// sábado 17 oct 2026, 22:30 hora local
const AHORA = new Date(2026, 9, 17, 22, 30).getTime()
const base = (x: Partial<Programado>): Programado =>
  ({ id: 'p-abc123', motor: 'qwen', carpeta: null, texto: 'revisa los tests', cuando: { tipo: 'una', ms: AHORA + 60_000 }, activo: true, creado: AHORA, ...x })

describe('cuándo toca un encargo programado', () => {
  it('una vez: a su hora, y nunca más después de lanzarse', () => {
    const p = base({ cuando: { tipo: 'una', ms: AHORA + 3600_000 } })
    expect(proximaVez(p, AHORA)).toBe(AHORA + 3600_000)
    expect(proximaVez({ ...p, ultima: AHORA + 3600_000 }, AHORA + 7200_000)).toBeNull()
  })
  it('cada día a las 7:00: si ya pasó hoy, mañana', () => {
    const p = base({ cuando: { tipo: 'diaria', hora: 7, minuto: 0 } })
    expect(proximaVez(p, AHORA)).toBe(new Date(2026, 9, 18, 7, 0).getTime())
  })
  it('solo los días elegidos (lunes a viernes): del sábado salta al lunes', () => {
    const p = base({ cuando: { tipo: 'diaria', hora: 7, minuto: 0, dias: [1, 2, 3, 4, 5] } })
    expect(proximaVez(p, AHORA)).toBe(new Date(2026, 9, 19, 7, 0).getTime())
  })
  it('lo que está en pausa no toca nunca', () => {
    expect(proximaVez(base({ activo: false }), AHORA)).toBeNull()
  })
})

describe('qué hay que lanzar ahora', () => {
  it('lanza lo que venció desde la última comprobación, una sola vez', () => {
    const diaria = base({ id: 'p-diaria', cuando: { tipo: 'diaria', hora: 22, minuto: 31 } })
    const una = base({ id: 'p-una1', cuando: { tipo: 'una', ms: AHORA + 30_000 } })
    const luego = base({ id: 'p-luego', cuando: { tipo: 'una', ms: AHORA + 3600_000 } })
    const ids = tocan([diaria, una, luego], AHORA + 90_000).map((p) => p.id)
    expect(ids.sort()).toEqual(['p-diaria', 'p-una1'])
    const yaLanzada = { ...diaria, ultima: AHORA + 60_000 }
    expect(tocan([yaLanzada], AHORA + 120_000)).toEqual([])
  })
  it('si el equipo estuvo apagado, una diaria atrasada se lanza una vez, no una por cada día perdido', () => {
    const p = base({ creado: AHORA - 5 * 86_400_000, ultima: AHORA - 4 * 86_400_000, cuando: { tipo: 'diaria', hora: 7, minuto: 0 } })
    expect(tocan([p], AHORA)).toHaveLength(1)
  })
})

describe('qué se acepta', () => {
  it('rechaza horas imposibles, días fuera de rango y textos vacíos', () => {
    expect(validarProgramado({ motor: 'qwen', carpeta: null, texto: 'hola', cuando: { tipo: 'diaria', hora: 7, minuto: 0 } }).ok).toBe(true)
    expect(validarProgramado({ motor: 'qwen', carpeta: null, texto: 'hola', cuando: { tipo: 'diaria', hora: 25, minuto: 0 } }).ok).toBe(false)
    expect(validarProgramado({ motor: 'qwen', carpeta: null, texto: 'hola', cuando: { tipo: 'diaria', hora: 7, minuto: 0, dias: [9] } }).ok).toBe(false)
    expect(validarProgramado({ motor: 'qwen', carpeta: null, texto: '  ', cuando: { tipo: 'una', ms: AHORA } }).ok).toBe(false)
    expect(validarProgramado({ motor: 'qwen', carpeta: null, texto: 'hola', cuando: { tipo: 'cada-segundo' } }).ok).toBe(false)
  })
})

describe('se guarda en disco', () => {
  it('lo guardado se vuelve a leer igual; un fichero roto da una agenda vacía, sin romperse', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agenda-'))
    const f = join(dir, 'agenda.json')
    guardarAgenda(f, [base({})])
    expect(leerAgenda(f)).toEqual([base({})])
    writeFileSync(f, '{roto')
    expect(leerAgenda(f)).toEqual([])
  })
})

describe('cada N minutos u horas', () => {
  const cada = (minutos: number, x: Partial<Programado> = {}) => base({ cuando: { tipo: 'cada', minutos }, ...x })
  it('toca un intervalo después de crearse, y luego uno después de la última vez', () => {
    expect(tocan([cada(30)], AHORA + 29 * 60_000)).toEqual([])
    expect(tocan([cada(30)], AHORA + 30 * 60_000)).toHaveLength(1)
    expect(tocan([cada(30, { ultima: AHORA + 30 * 60_000 })], AHORA + 59 * 60_000)).toEqual([])
    expect(proximaVez(cada(60, { ultima: AHORA }), AHORA + 1000)).toBe(AHORA + 3600_000)
  })
  it('lo atrasado mientras el ordenador dormía sale una vez, y se muestra como «ya»', () => {
    const p = cada(15, { ultima: AHORA - 5 * 3600_000 })
    expect(tocan([p], AHORA)).toHaveLength(1)
    expect(proximaVez(p, AHORA)).toBe(AHORA)
  })
  it('se acepta de 15 minutos a una semana', () => {
    const v = (minutos: unknown) => validarProgramado({ motor: 'qwen', carpeta: null, texto: 'hola', cuando: { tipo: 'cada', minutos } })
    expect(v(15)).toMatchObject({ ok: true, valor: { cuando: { tipo: 'cada', minutos: 15 } } })
    expect(v(10_080).ok).toBe(true)
    expect(v(14).ok).toBe(false); expect(v(10_081).ok).toBe(false); expect(v(1.5).ok).toBe(false); expect(v('30').ok).toBe(false)
  })
})

describe('sin solaparse con la vez anterior', () => {
  it('si la tarea que lanzó la vez anterior sigue en marcha, espera a que acabe', () => {
    const p = base({ cuando: { tipo: 'cada', minutos: 15 }, ultima: AHORA - 3600_000, ultimaTarea: 't-1' })
    expect(tocan([p], AHORA, (id) => id === 't-1')).toEqual([])
    expect(tocan([p], AHORA, () => false)).toHaveLength(1)
  })
})

describe('qué IA y con qué esfuerzo', () => {
  it('sin IA elegida vale: la elige Esme al lanzarse (la que tenga sitio entonces)', () => {
    expect(validarProgramado({ motor: null, carpeta: null, texto: 'hola', cuando: { tipo: 'una', ms: AHORA } })).toMatchObject({ ok: true, valor: { motor: null } })
  })
  it('el esfuerzo se guarda si es un nivel; uno inventado se rechaza', () => {
    const v = (esfuerzo: unknown) => validarProgramado({ motor: 'qwen', carpeta: null, texto: 'hola', cuando: { tipo: 'una', ms: AHORA }, esfuerzo })
    expect(v('a-fondo')).toMatchObject({ ok: true, valor: { esfuerzo: 'a-fondo' } })
    expect(v(undefined)).toMatchObject({ ok: true }); expect(v(undefined).ok && 'esfuerzo' in (v(undefined) as { valor: object }).valor).toBe(false)
    expect(v('turbo').ok).toBe(false)
  })
})

describe('lanzar lo que toca', () => {
  const deps = (x: Partial<Parameters<typeof lanzarProgramadas>[2]> = {}) => {
    const lanzadas: string[] = [], fallos: string[] = [], pedidos: unknown[] = []
    return { lanzadas, fallos, pedidos, d: {
      enMarcha: () => false,
      encargar: async (p: Programado) => { pedidos.push({ motor: p.motor, esfuerzo: p.esfuerzo, carpeta: p.carpeta }); return { id: `t-${pedidos.length}` } },
      alLanzar: (p: Programado, id: string) => { lanzadas.push(`${p.id}:${id}`) },
      alFallar: (p: Programado, motivo: string) => { fallos.push(`${p.id}:${motivo}`) },
      ...x } }
  }
  it('lanza cada una como un encargo normal, apunta la tarea y la de una vez se apaga', async () => {
    const una = base({ id: 'p-una', motor: null, esfuerzo: 'rapido', cuando: { tipo: 'una', ms: AHORA - 1 } })
    const { d, lanzadas, pedidos } = deps()
    expect(await lanzarProgramadas([una], AHORA, d)).toBe(1)
    expect(pedidos).toEqual([{ motor: null, esfuerzo: 'rapido', carpeta: null }])
    expect(lanzadas).toEqual(['p-una:t-1'])
    expect(una).toMatchObject({ activo: false, ultima: AHORA, ultimaTarea: 't-1' })
  })
  it('si no puede empezar, lo dice una vez con su motivo y no lo reintenta cada minuto', async () => {
    const p = base({ id: 'p-dia', cuando: { tipo: 'diaria', hora: 22, minuto: 0 }, creado: AHORA - 3600_000 })
    const { d, fallos } = deps({ encargar: async () => { throw new Error('No encuentro la carpeta «/x». Elige otra.') } })
    await lanzarProgramadas([p], AHORA, d)
    expect(fallos).toEqual(['p-dia:No encuentro la carpeta «/x». Elige otra.'])
    expect(p.fallo).toEqual({ cuando: AHORA, motivo: 'No encuentro la carpeta «/x». Elige otra.' })
    expect(await lanzarProgramadas([p], AHORA + 60_000, d)).toBe(0)
    expect(fallos).toHaveLength(1)
  })
  it('lanzarla bien después borra el fallo de antes', async () => {
    const p = base({ cuando: { tipo: 'una', ms: AHORA - 1 }, fallo: { cuando: 1, motivo: 'x' } })
    await lanzarProgramadas([p], AHORA, deps().d)
    expect(p.fallo).toBeUndefined()
  })
  it('dos revisiones a la vez (el minuto y el despertar) no la lanzan dos veces', async () => {
    const a = base({ id: 'p-a', cuando: { tipo: 'una', ms: AHORA - 1 } }), b = base({ id: 'p-b', cuando: { tipo: 'una', ms: AHORA - 1 } })
    const { d, pedidos } = deps()
    await Promise.all([lanzarProgramadas([a, b], AHORA, d), lanzarProgramadas([a, b], AHORA, d)])
    expect(pedidos).toHaveLength(2)
  })
})
