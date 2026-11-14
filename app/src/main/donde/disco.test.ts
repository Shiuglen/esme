import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Git, Marcas, aplicarEnLocal, lugarLocal, raizDe } from './disco'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

/** Un repositorio de prueba con un fichero commiteado y otro sin seguir. */
function repo(): string {
  const d = mkdtempSync(join(tmpdir(), 'esme-disco-'))
  dirs.push(d)
  const g = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d })
  g('init', '-q')
  writeFileSync(join(d, 'a.txt'), 'uno\n')
  writeFileSync(join(d, '.gitignore'), 'node_modules/\n')
  g('add', '-A'); g('commit', '-q', '-m', 'base')
  writeFileSync(join(d, 'nuevo con espacios.txt'), 'sin seguir\n')
  mkdirSync(join(d, 'node_modules')); writeFileSync(join(d, 'node_modules', 'pesado.js'), 'x')
  return d
}

describe('las marcas de la copia', () => {
  it('foto, parche, cambiados y tar sin tocar el índice de la persona', async () => {
    const d = repo()
    const m = new Marcas(new Git(d))
    const a = await m.foto()
    writeFileSync(join(d, 'a.txt'), 'dos\n')
    rmSync(join(d, 'nuevo con espacios.txt'))
    writeFileSync(join(d, 'b.bin'), Buffer.from([0, 1, 2, 255]))
    const b = await m.foto()
    expect(await m.cambiados(a, b)).toEqual({ escritos: ['a.txt', 'b.bin'], borrados: ['nuevo con espacios.txt'] })
    const p = await m.parche(a, b)
    expect(p).toContain('GIT binary patch')
    expect(p).not.toContain('node_modules')
    expect(await m.parche(a, a)).toBe('')
    // el tar de unas rutas lleva solo esas
    const tar = await m.tar(b, ['b.bin'])
    const lista = execFileSync('tar', ['-tf', '-'], { input: tar }).toString().trim().split('\n')
    expect(lista).toEqual(['b.bin'])
    // el índice real no se tocó: git status ve los cambios sin preparar
    expect(execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: d }).toString()).toBe('')
    // «tras»: el estado que resulta de aplicar el parche al de antes es el de después
    expect(await m.tras(a, p)).toBe(b)
    await m.cerrar()
  })

  it('la raíz desde una subcarpeta', async () => {
    const d = repo()
    mkdirSync(join(d, 'app'))
    expect(await raizDe(join(d, 'app'))).toBe(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: d }).toString().trim())
  })
})

describe('aplicar en local lo que vuelve de fuera', () => {
  it('aplica y, si un fichero choca, gana lo tuyo y el resto entra', async () => {
    const d = repo()
    const m = new Marcas(new Git(d))
    const a = await m.foto()
    writeFileSync(join(d, 'a.txt'), 'de fuera\n')
    writeFileSync(join(d, 'c.txt'), 'nuevo de fuera\n')
    const p = await m.parche(a, await m.foto())
    // vuelve a como estaba, y tú cambias a.txt mientras tanto
    writeFileSync(join(d, 'a.txt'), 'tuyo\n'); rmSync(join(d, 'c.txt'))
    const r = await aplicarEnLocal(new Git(d), p)
    expect(r).toEqual({ ok: true, excluidos: ['a.txt'] })
    expect(readFileSync(join(d, 'a.txt'), 'utf8')).toBe('tuyo\n')
    expect(readFileSync(join(d, 'c.txt'), 'utf8')).toBe('nuevo de fuera\n')
    expect(await aplicarEnLocal(new Git(d), '')).toEqual({ ok: true, excluidos: [] })
  })
})

describe('el sitio «tu ordenador»', () => {
  it('ejecuta, escribe, trae el parche y no sale de la copia', async () => {
    const d = repo()
    const s = await lugarLocal().preparar({ ruta: d, entorno: { PATH: process.env.PATH ?? '/usr/bin:/bin' } })
    expect(s.montada).toBe(true)
    const r = await s.ejecutar('echo hola; echo error >&2; pwd', { cwd: '.' })
    expect(r.codigo).toBe(0)
    expect(r.salida).toContain('hola')
    expect(r.salida).toContain('error')
    expect((await s.ejecutar('exit 3')).codigo).toBe(3)
    expect((await s.ejecutar('sleep 5', { plazoMs: 200 })).motivo).toBe('tiempo')
    await s.escribir('dir/x.txt', 'hola\n')
    expect(await s.leer('dir/x.txt')).toBe('hola\n')
    expect(await s.listar('.')).toContain('dir/')
    await expect(s.leer('../fuera')).rejects.toThrow()
    const p = await s.traerCambios()
    expect(p).toContain('dir/x.txt')
    expect(await s.traerCambios()).toBe('')
    await s.cerrar(); await s.cerrar()
    expect(existsSync(join(d, 'dir/x.txt'))).toBe(true)
  })
})
