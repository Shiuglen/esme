import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LanguageModel } from 'ai'
import { afterAll, describe, expect, it } from 'vitest'
import type { Generar } from '../investigar/nucleo'
import { origenDe, revisar, type DepsRevision } from './nucleo'

const raiz = realpathSync(mkdtempSync(join(tmpdir(), 'esme-revision-nucleo-')))
afterAll(() => rmSync(raiz, { recursive: true, force: true }))
const ID = { GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com' }
const g = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, env: { ...process.env, ...ID }, encoding: 'utf8' })

/** Un proyecto con `npm test` que pasa en main y falla en la rama «pr» (una comprobación de verdad, sin red). */
function proyecto(): string {
  const r = join(raiz, 'calc')
  mkdirSync(r)
  g(r, 'init', '-q', '-b', 'main')
  writeFileSync(join(r, 'package.json'), JSON.stringify({ name: 'calc', scripts: { test: 'node prueba.js' } }))
  writeFileSync(join(r, 'suma.js'), 'module.exports = (a, b) => a + b\n')
  writeFileSync(join(r, 'prueba.js'), "if (require('./suma')(2, 2) !== 4) { console.log('FAILED tests/test_suma.py::test_suma_basica'); process.exit(1) }\n")
  g(r, 'add', '.'); g(r, 'commit', '-q', '-m', 'base')
  g(r, 'checkout', '-q', '-b', 'pr')
  writeFileSync(join(r, 'suma.js'), '// suma dos números\nmodule.exports = (a, b) => a - b\n')
  g(r, 'commit', '-q', '-am', 'Cambia la suma\n\nCo-Authored-By: Claude <noreply@anthropic.com>')
  g(r, 'checkout', '-q', 'main')
  return r
}
const repo = proyecto()

const MODELOS = [
  { id: 'anthropic/claude-sonnet', nombre: 'Claude' },
  { id: 'openai/gpt-5', nombre: 'GPT' },
  { id: 'openrouter/google/gemini-2.5-pro', nombre: 'Gemini' },
]
/** Revisores falsos: cada modelo responde lo suyo, y se apunta a quién se preguntó. */
function revisoresFalsos(por: Record<string, string>) {
  const preguntados: string[] = []
  const generar: Generar = async (o) => {
    const id = (o.model as unknown as { id: string }).id
    preguntados.push(id)
    if (!(id in por)) throw new Error('sin sitio')
    return { text: por[id], usage: { inputTokens: 1000, outputTokens: 100 } }
  }
  return { generar, preguntados }
}
const deps = (x: Partial<DepsRevision>): DepsRevision => ({
  dir: join(raiz, 'revisiones'),
  modelos: async () => MODELOS,
  hacerIA: (m) => ({ modelo: { id: m.id } as unknown as LanguageModel, nombre: m.nombre, id: m.id, precio: { entrada: 1, salida: 2 } }),
  leerPR: async () => { throw new Error('sin red en las pruebas') },
  ...x,
})
const UNA_REAL_Y_UNA_INVENTADA = JSON.stringify({ hallazgos: [
  { fichero: 'suma.js', linea: 2, severidad: 'alta', problema: 'Resta en vez de sumar: test_suma_basica falla', porque: 'cambia el resultado', sugerencia: 'a + b' },
  { fichero: 'suma.js', linea: 40, severidad: 'media', problema: 'Una línea que no existe', porque: '', sugerencia: '' },
  { fichero: 'prueba.js', linea: 1, severidad: 'baja', problema: 'Un fichero que no tocó la PR', porque: '', sugerencia: '' },
] })

describe('revisar una rama local', () => {
  it('prueba en base y cabeza, revisa otro laboratorio, descarta lo inventado y da un recibo verificado', async () => {
    const { generar, preguntados } = revisoresFalsos({ 'openai/gpt-5': UNA_REAL_Y_UNA_INVENTADA })
    const fases: string[] = []
    const r = await revisar({ id: 'r1', entrada: { carpeta: repo, base: 'main', cabeza: 'pr' }, esfuerzo: 'normal', probar: true },
      deps({ generar, progreso: (f) => fases.push(f) }))
    // la PR la escribió Claude: revisa GPT, no Claude
    expect(preguntados).toEqual(['openai/gpt-5'])
    expect(r.recibo.autor).toBe('anthropic')
    expect(r.recibo.independiente).toBe(true)
    // la prueba: pasa en la base, falla en la cabeza
    expect(r.recibo.pruebas.base).toMatchObject({ orden: 'npm test', ok: true })
    expect(r.recibo.pruebas.cabeza).toMatchObject({ ok: false, fallos: ['tests/test_suma.py::test_suma_basica'] })
    expect(r.recibo.pruebas.clasificacion).toMatchObject({ veredicto: 'rompe', rompe: ['tests/test_suma.py::test_suma_basica'] })
    // lo inventado se descarta y se cuenta
    expect(r.hallazgos.map((h) => `${h.fichero}:${h.linea}`)).toEqual(['suma.js:2'])
    expect(r.hallazgos[0].confirmadoPorLaPrueba).toEqual(['tests/test_suma.py::test_suma_basica'])
    expect(r.descartados.map((d) => d.motivo)).toEqual(['linea-fuera', 'fichero-fuera'])
    expect(r.recibo).toMatchObject({ estado: 'verificado', fichas: { entrada: 1000, salida: 100 } })
    expect(r.recibo.coste).toBeCloseTo(0.0012)
    expect(fases).toEqual(['leer', 'copias', 'base', 'cabeza', 'revisar', 'comprobar', 'lista'])
    // la carpeta de la persona, intacta y sin copias colgando
    expect(g(repo, 'status', '--porcelain')).toBe('')
    expect(g(repo, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
  })

  it('con A fondo, un segundo revisor de un tercer laboratorio; lo que ven los dos sube de confianza', async () => {
    const otro = JSON.stringify({ hallazgos: [{ fichero: 'suma.js', linea: 2, severidad: 'alta', problema: 'Resta', porque: '', sugerencia: '' }] })
    const { generar, preguntados } = revisoresFalsos({ 'openai/gpt-5': UNA_REAL_Y_UNA_INVENTADA, 'openrouter/google/gemini-2.5-pro': otro })
    const r = await revisar({ id: 'r2', entrada: { carpeta: repo, base: 'main', cabeza: 'pr' }, esfuerzo: 'a-fondo', probar: false }, deps({ generar }))
    expect(preguntados.sort()).toEqual(['openai/gpt-5', 'openrouter/google/gemini-2.5-pro'])
    expect(r.hallazgos[0]).toMatchObject({ revisores: ['GPT', 'Gemini'], confianza: 'alta' })
    expect(r.recibo.estado).toBe('sin-pruebas')
  })

  it('si el revisor no responde, el recibo dice falla', async () => {
    const { generar } = revisoresFalsos({})
    const r = await revisar({ id: 'r3', entrada: { carpeta: repo, base: 'main', cabeza: 'pr' }, esfuerzo: 'normal', probar: false }, deps({ generar }))
    expect(r.recibo.estado).toBe('falla')
    expect(r.recibo.revisores[0]).toMatchObject({ ok: false, error: 'sin sitio' })
  })

  it('la IA de la tarea de Esme que hizo la rama manda sobre las firmas', async () => {
    const { generar, preguntados } = revisoresFalsos({ 'anthropic/claude-sonnet': '{"hallazgos":[]}' })
    await revisar({ id: 'r4', entrada: { carpeta: repo, base: 'main', cabeza: 'pr' }, esfuerzo: 'normal', probar: false },
      deps({ generar, iaDeLaRama: async () => 'openai/gpt-5' }))
    expect(preguntados).toEqual(['anthropic/claude-sonnet'])
  })
})

describe('revisar una PR de GitHub (API y traída falsas)', () => {
  it('sin pedir pruebas no corre nada y lo dice; con ellas, trae y prueba', async () => {
    const base = g(repo, 'rev-parse', 'main').trim(), cabeza = g(repo, 'rev-parse', 'pr').trim()
    const pr = { ref: { dueño: 'ana', repo: 'calc', numero: 3 }, titulo: 'Cambia la suma', cuerpo: '', autor: 'ana', clonBase: 'https://github.com/ana/calc.git',
      base, cabeza, diff: g(repo, 'diff', base, cabeza), textos: ['Co-Authored-By: Claude <noreply@anthropic.com>'] }
    const { generar } = revisoresFalsos({ 'openai/gpt-5': UNA_REAL_Y_UNA_INVENTADA })
    let traidas = 0
    const d = deps({ generar, leerPR: async () => pr, traer: async () => { traidas++; return repo } })
    const sin = await revisar({ id: 'g1', entrada: { url: 'https://github.com/ana/calc/pull/3' }, esfuerzo: 'normal', probar: false }, d)
    expect(traidas).toBe(0)
    expect(sin.recibo.pruebas.nota).toMatch(/código de otra persona/)
    expect(sin.origen).toMatchObject({ tipo: 'github', numero: 3 })
    const con = await revisar({ id: 'g2', entrada: { url: 'https://github.com/ana/calc/pull/3' }, esfuerzo: 'normal', probar: true }, d)
    expect(traidas).toBe(1)
    expect(con.recibo.estado).toBe('verificado')
    expect(con.cabeza).toBe(cabeza)
  })
})

describe('origenDe', () => {
  it('valida lo que llega de la ventana', () => {
    expect(origenDe({ url: 'https://github.com/a/b/pull/1' })).toMatchObject({ ref: { numero: 1 } })
    expect(origenDe({ url: 'https://gitlab.com/a/b/-/merge_requests/1' })).toHaveProperty('error')
    expect(origenDe({ carpeta: '/x', base: '--upload-pack=malo' })).toHaveProperty('error')
    expect(origenDe({ carpeta: '/x', base: 'main' })).toEqual({ carpeta: '/x', base: 'main', cabeza: 'HEAD' })
    expect(origenDe(null)).toHaveProperty('error')
  })
})
