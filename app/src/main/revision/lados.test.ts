import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { abrirLados, correrLado, entornoConToken, leerLocal, prestarDependencias, traerPR } from './lados'

const raiz = realpathSync(mkdtempSync(join(tmpdir(), 'esme-revision-')))
afterAll(() => rmSync(raiz, { recursive: true, force: true }))
const ID = { GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com' }
const g = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, env: { ...process.env, ...ID }, encoding: 'utf8' })

/** Un repo con una prueba que pasa en main y falla en la rama «pr». */
function repoDeMuestra(): string {
  const r = join(raiz, 'repo')
  mkdirSync(r)
  g(r, 'init', '-q', '-b', 'main')
  writeFileSync(join(r, 'suma.js'), 'module.exports = (a, b) => a + b\n')
  writeFileSync(join(r, 'prueba.js'), "if (require('./suma')(2, 2) !== 4) { console.log('FAILED tests/test_suma.py::test_suma'); process.exit(1) }\n")
  g(r, 'add', '.'); g(r, 'commit', '-q', '-m', 'base')
  g(r, 'checkout', '-q', '-b', 'pr')
  writeFileSync(join(r, 'suma.js'), 'module.exports = (a, b) => a - b\n')
  g(r, 'commit', '-q', '-am', 'Cambia la suma\n\nCo-Authored-By: Claude <noreply@anthropic.com>')
  g(r, 'checkout', '-q', 'main')
  return r
}

describe('los dos lados de una rama local', () => {
  const repo = repoDeMuestra()
  it('lee la merge-base, el diff y los mensajes; abre dos copias sin tocar la carpeta de la persona', async () => {
    const l = await leerLocal(repo, 'main', 'pr')
    expect(l.diff).toContain('+module.exports = (a, b) => a - b')
    expect(l.textos[0]).toContain('Co-Authored-By: Claude')
    const lados = await abrirLados(repo, l, join(raiz, 'rev1'))
    expect(readFileSync(join(lados.base, 'suma.js'), 'utf8')).toContain('a + b')
    expect(readFileSync(join(lados.cabeza, 'suma.js'), 'utf8')).toContain('a - b')
    const b = await correrLado(lados.base, 'node prueba.js')
    const c = await correrLado(lados.cabeza, 'node prueba.js')
    expect(b.ok).toBe(true)
    expect(c).toMatchObject({ ok: false, codigo: 1 })
    expect(c.salida).toContain('FAILED tests/test_suma.py::test_suma')
    await lados.cerrar()
    expect(existsSync(lados.base)).toBe(false)
    expect(g(repo, 'status', '--porcelain')).toBe('')
    expect(g(repo, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main')
    expect(g(repo, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
  })
  it('trae solo los dos commits de una PR (aquí, de un remoto en el disco con refs/pull/N/head)', async () => {
    g(repo, 'update-ref', 'refs/pull/7/head', 'pr')
    g(repo, 'config', 'uploadpack.allowReachableSHA1InWant', 'true')
    const l = await leerLocal(repo, 'main', 'pr')
    const traido = await traerPR({ clon: `file://${repo}`, numero: 7, base: l.base, cabeza: l.cabeza, dir: join(raiz, 'pr7') })
    const lados = await abrirLados(traido, l, join(raiz, 'pr7', 'lados'))
    expect(readFileSync(join(lados.cabeza, 'suma.js'), 'utf8')).toContain('a - b')
    expect(readFileSync(join(lados.base, 'suma.js'), 'utf8')).toContain('a + b')
    await lados.cerrar()
  })
  it('presta las dependencias instaladas', async () => {
    mkdirSync(join(repo, 'app', 'node_modules', 'x'), { recursive: true })
    const a = join(raiz, 'pa'), b = join(raiz, 'pb')
    mkdirSync(a); mkdirSync(b)
    expect(await prestarDependencias(repo, 'app', [a, b])).toEqual([join('app', 'node_modules')])
    expect(existsSync(join(b, 'app', 'node_modules', 'x'))).toBe(true)
  })
})

describe('correrLado', () => {
  it('sin credenciales, con plazo, y lo que no existe es «no corre»', async () => {
    const r = await correrLado(raiz, 'node -e "process.stdout.write(String(process.env.OPENAI_API_KEY))"', { env: { ...process.env, OPENAI_API_KEY: 'sk-falsa' } })
    expect(r.salida).toBe('undefined')
    expect((await correrLado(raiz, 'node -e "setTimeout(()=>{}, 60000)"', { plazoMs: 300 })).motivo).toBe('tiempo')
    expect((await correrLado(raiz, 'orden-que-no-existe-en-ningun-sitio')).motivo).toBe('no-corre')
  })
  it('el token va por el entorno de git, no en la orden', () => {
    const e = entornoConToken('token-falso')
    expect(e.GIT_CONFIG_VALUE_0).toContain(Buffer.from('x-access-token:token-falso').toString('base64'))
    expect(entornoConToken(null).GIT_CONFIG_COUNT).toBeUndefined()
  })
})
