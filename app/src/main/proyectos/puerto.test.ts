import { describe, expect, it } from 'vitest'
import type { EventoGuardado, Tarea } from '../taller/taller'
import { puertoDelTaller, ultimoTextoDe, type TallerDeProyectos } from './puerto'
import { SIN_MOTOR_TALLER } from '../donde-claves'

const QWEN = { id: 'qwen', nombre: 'Qwen Code', comando: 'qwen', args: [] }
const copia = { ruta: '/tmp/c1', base: 'abc', rama: 'esme/t1', repo: '/r' }

function tallerFalso() {
  const creadas: Parameters<TallerDeProyectos['crear']>[0][] = []
  const tareas: Partial<Tarea>[] = []
  const eventos: Record<string, EventoGuardado[]> = {}
  const corregidas: Array<[string, string]> = []
  let aplicar: Awaited<ReturnType<TallerDeProyectos['aplicar']>> = { ok: true, ficheros: 2 }
  const t = {
    crear: (p: Parameters<TallerDeProyectos['crear']>[0]) => { creadas.push(p); const x = { id: `t${creadas.length}`, estado: 'preparando', copia } as Tarea; tareas.push(x); return x },
    lista: () => tareas as Tarea[],
    eventos: async (id: string) => { if (!eventos[id]) throw new Error('No existe la tarea.'); return eventos[id] },
    parar: async () => {},
    aplicar: async () => aplicar,
    corregir: async (id: string, texto: string) => { if (id === 'sorda') throw new Error('La tarea no existe.'); corregidas.push([id, texto]) },
  } as unknown as TallerDeProyectos
  return { t, creadas, eventos, corregidas, tareas, falla: (r: typeof aplicar) => { aplicar = r } }
}

describe('el puerto sobre el Taller de verdad', () => {
  it('lanzar un hilo es crear una tarea del Taller con su motor, su título, su parche y la marca de que viene de un proyecto', async () => {
    const f = tallerFalso()
    const p = puertoDelTaller({ taller: () => f.t, elegirMotor: async () => QWEN, preferido: async () => 'qwen', parche: async () => 'diff' })
    expect(await p.lanzar({ motor: 'qwen', carpeta: '/r', texto: 'Haz a', titulo: 'Hacer a', parche: 'diff --git' })).toEqual({ id: 't1' })
    expect(f.creadas[0]).toEqual({ motor: QWEN, carpeta: '/r', texto: 'Haz a', titulo: 'Hacer a', origen: 'proyecto', parche: 'diff --git' })
    await p.lanzar({ carpeta: null, texto: 'Haz b', titulo: 'Hacer b' })
    expect(f.creadas[1]).not.toHaveProperty('parche')
  })
  it('sin motor usa el que elige Esme; y lo que no se puede, lo dice en vez de romper', async () => {
    const f = tallerFalso()
    const pedidos: string[] = []
    const p = puertoDelTaller({ taller: () => f.t, elegirMotor: async (id) => { pedidos.push(id); return id === 'roto' ? { error: 'Roto no está instalado.' } : QWEN }, preferido: async () => 'gemini', parche: async () => '' })
    await p.lanzar({ carpeta: null, texto: 'x', titulo: 'x' })
    expect(pedidos).toEqual(['gemini'])
    expect(await p.lanzar({ motor: 'roto', carpeta: null, texto: 'x', titulo: 'x' })).toEqual({ error: 'Roto no está instalado.' })
    const sinNadie = puertoDelTaller({ taller: () => f.t, elegirMotor: async () => QWEN, preferido: async () => null, parche: async () => '' })
    expect(await sinNadie.lanzar({ carpeta: null, texto: 'x', titulo: 'x' })).toEqual({ error: SIN_MOTOR_TALLER })
    const sinTaller = puertoDelTaller({ taller: () => null, elegirMotor: async () => QWEN, preferido: async () => 'qwen', parche: async () => '' })
    expect(await sinTaller.lanzar({ carpeta: null, texto: 'x', titulo: 'x' })).toEqual({ error: 'Las tareas aún se están cargando.' })
    expect(sinTaller.tarea('t1')).toBeUndefined()
  })
  it('el parche sale de la copia de la tarea; sin copia, no hay parche', async () => {
    const f = tallerFalso()
    const vistos: unknown[] = []
    const p = puertoDelTaller({ taller: () => f.t, elegirMotor: async () => QWEN, preferido: async () => 'qwen', parche: async (c) => { vistos.push(c); return 'diff --git a/x' } })
    await p.lanzar({ carpeta: null, texto: 'x', titulo: 'x' })
    expect(await p.parche('t1')).toBe('diff --git a/x')
    expect(vistos).toEqual([copia])
    expect(await p.parche('t9')).toBe('')
  })
  it('aplicar y decir pasan por las puertas del Taller, y sus errores vuelven como errores', async () => {
    const f = tallerFalso()
    const p = puertoDelTaller({ taller: () => f.t, elegirMotor: async () => QWEN, preferido: async () => 'qwen', parche: async () => '' })
    expect(await p.aplicar('t1')).toEqual({ ok: true })
    f.falla({ ok: false, error: 'El consejo lo bloquea' })
    expect(await p.aplicar('t1')).toEqual({ ok: false, error: 'El consejo lo bloquea' })
    expect(await p.decir('t1', 'en verde')).toEqual({ ok: true })
    expect(f.corregidas).toEqual([['t1', 'en verde']])
    expect(await p.decir('sorda', 'hola')).toEqual({ ok: false, error: 'La tarea no existe.' })
  })
  it('lo último que dijo el motor: se juntan sus trozos, y pensar, una herramienta o un turno nuevo empiezan de cero', async () => {
    const evs: EventoGuardado[] = [
      { tipo: 'texto', texto: 'Voy a mirar' }, { tipo: 'herramienta', id: 'h1' }, { tipo: 'texto', texto: 'Hecho. ' }, { tipo: 'texto', texto: 'Nota: x: y\n' },
      { tipo: 'fin', motivo: 'end_turn', ms: 1 },
    ]
    expect(ultimoTextoDe(evs)).toBe('Hecho. Nota: x: y')
    expect(ultimoTextoDe([...evs, { tipo: 'usuario', texto: 'sigue' }])).toBe('')
    expect(ultimoTextoDe([...evs, { tipo: 'pensamiento', texto: 'mmm' }, { tipo: 'texto', texto: 'Otra' }])).toBe('Otra')
    expect(ultimoTextoDe([...evs, { tipo: 'plan', pasos: [] }])).toBe('')
    const f = tallerFalso()
    const p = puertoDelTaller({ taller: () => f.t, elegirMotor: async () => QWEN, preferido: async () => 'qwen', parche: async () => '' })
    await p.lanzar({ carpeta: null, texto: 'x', titulo: 'x' })
    f.eventos.t1 = evs
    expect(await p.ultimoTexto('t1')).toBe('Hecho. Nota: x: y')
    expect(await p.ultimoTexto('t9')).toBe('')
  })
})
