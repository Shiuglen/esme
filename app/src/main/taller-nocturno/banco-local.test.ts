import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TareaBanco } from '../banco/banco'
import { bancoLocal, type DepsBancoLocal } from './banco-local'

const tarea = (id: string, lenguaje: 'ts' | 'py', grupo: 'vista' | 'apartada'): TareaBanco => ({ id, commit: 'c'.repeat(40), fecha: '2026-11-13', titulo: id, encargo: id,
  tipo: 'arreglar', lenguaje, grupo, pruebas: ['app/src/x.test.ts'], f2p: ['x'], total: 1, sesion: null, tamano: { lineas: 1, ficheros: 1 } })
const TAREAS = [tarea('t1', 'ts', 'vista'), tarea('t2', 'ts', 'apartada'), tarea('p1', 'py', 'vista'), tarea('p2', 'py', 'apartada')]
const R = '/home/usuario/esme'

function deps(hay: string[], conCommit: string[] = [R], plataforma: NodeJS.Platform = 'linux'): DepsBancoLocal {
  return { existe: (r) => hay.includes(r), tieneCommit: async (repo) => conCommit.includes(repo), plataforma }
}
const todo = [join(R, '.git'), join(R, 'app', 'node_modules', 'vitest', 'package.json'), join(R, '.venv', 'bin', 'python')]

describe('bancoLocal', () => {
  it('encuentra el repositorio entre los de siempre, con sus dependencias y su Python', async () => {
    const r = await bancoLocal({ repo: null, candidatos: ['/otro', R], tareas: TAREAS }, deps([...todo, '/otro/.git']))
    expect(r).toEqual({ ok: true, tareas: TAREAS, entorno: { repo: R, modulos: join(R, 'app', 'node_modules'), python: join(R, '.venv', 'bin', 'python') } })
  })
  it('sin Python, solo las tareas de la app; sin dependencias de la app, solo las del cerebro', async () => {
    const sinPy = await bancoLocal({ repo: R, candidatos: [], tareas: TAREAS }, deps(todo.slice(0, 2)))
    expect(sinPy.ok && sinPy.tareas.map((t) => t.id)).toEqual(['t1', 't2'])
    expect(sinPy.ok && sinPy.entorno).toEqual({ repo: R, modulos: join(R, 'app', 'node_modules') })
    const sinApp = await bancoLocal({ repo: R, candidatos: [], tareas: TAREAS }, deps([todo[0], join(R, '.venv', 'Scripts', 'python.exe')]))
    expect(sinApp.ok && sinApp.tareas.map((t) => t.id)).toEqual(['p1', 'p2'])
  })
  it('sin ninguna de las dos, dice qué instalar', async () => {
    const r = await bancoLocal({ repo: R, candidatos: [], tareas: TAREAS }, deps([todo[0]]))
    expect(r).toEqual({ ok: false, falta: expect.stringMatching(/npm install.*Python de la memoria/) })
  })
  it('un repositorio sin esa historia no vale, ni el que eliges ni los de siempre', async () => {
    expect(await bancoLocal({ repo: R, candidatos: [], tareas: TAREAS }, deps(todo, []))).toEqual({ ok: false, falta: `En «${R}» no encuentro la historia de donde salen mis tareas de examen.` })
    expect(await bancoLocal({ repo: null, candidatos: [R], tareas: TAREAS }, deps(todo.slice(1)))).toEqual({ ok: false, falta: expect.stringMatching(/no la encuentro en este ordenador/) })
    const roto: DepsBancoLocal = { ...deps(todo), tieneCommit: async () => { throw new Error('git no está') } }
    expect((await bancoLocal({ repo: null, candidatos: [R], tareas: TAREAS }, roto)).ok).toBe(false)
  })
  it('en Windows aún no, y sin tareas tampoco', async () => {
    expect(await bancoLocal({ repo: R, candidatos: [], tareas: TAREAS }, deps(todo, [R], 'win32'))).toEqual({ ok: false, falta: expect.stringMatching(/Windows/) })
    expect(await bancoLocal({ repo: R, candidatos: [], tareas: [] }, deps(todo))).toMatchObject({ ok: false })
  })
})
