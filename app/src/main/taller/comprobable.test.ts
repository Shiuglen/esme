import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { comoComprobar, hayComprobacion } from './comprobable'

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'esme-comprobable-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })
const fichero = async (ruta: string, texto = '') => { await mkdir(join(dir, ruta, '..'), { recursive: true }); await writeFile(join(dir, ruta), texto) }

describe('cómo se comprueba un cambio en una carpeta', () => {
  it('un package.json con pruebas, con el corredor de su fichero de bloqueo', async () => {
    await fichero('package.json', JSON.stringify({ scripts: { test: 'vitest run' } }))
    expect(await comoComprobar(dir)).toEqual({ orden: 'npm test', carpeta: '' })
    await fichero('pnpm-lock.yaml')
    expect(await comoComprobar(dir)).toEqual({ orden: 'pnpm test', carpeta: '' })
  })
  it('sin «test», el primer guion que comprueba', async () => {
    await fichero('package.json', JSON.stringify({ scripts: { build: 'tsc', typecheck: 'tsc --noEmit' } }))
    expect((await comoComprobar(dir))?.orden).toBe('npm run typecheck')
  })
  it('el «test» de fábrica de npm no cuenta', async () => {
    await fichero('package.json', JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }))
    expect(await comoComprobar(dir)).toBeNull()
    expect(await hayComprobacion(dir)).toBe(false)
  })
  it.each([
    ['Cargo.toml', 'cargo test'], ['go.mod', 'go test ./...'], ['pytest.ini', 'pytest'], ['deno.json', 'deno test'], ['App.csproj', 'dotnet test'], ['pom.xml', 'mvn test'],
  ])('%s → %s', async (nombre, orden) => {
    await fichero(nombre)
    expect((await comoComprobar(dir))?.orden).toBe(orden)
  })
  it('un pyproject con pytest y un Makefile con check', async () => {
    await fichero('pyproject.toml', '[tool.pytest.ini_options]\n')
    expect((await comoComprobar(dir))?.orden).toBe('pytest')
    await rm(join(dir, 'pyproject.toml'))
    await fichero('Makefile', 'build:\n\tcc x.c\ncheck:\n\t./t.sh\n')
    expect((await comoComprobar(dir))?.orden).toBe('make check')
  })
  it('en una carpeta directa (la app en app/), y dice cuál; node_modules no cuenta', async () => {
    await fichero('node_modules/x/package.json', JSON.stringify({ scripts: { test: 'x' } }))
    expect(await comoComprobar(dir)).toBeNull()
    await fichero('app/package.json', JSON.stringify({ scripts: { test: 'vitest run' } }))
    expect(await comoComprobar(dir)).toEqual({ orden: 'npm test', carpeta: 'app' })
    expect(await hayComprobacion(dir)).toBe(true)
  })
  it('una carpeta que no existe, o con solo textos, no trae con qué', async () => {
    await fichero('notas.md', '# hola')
    expect(await comoComprobar(dir)).toBeNull()
    expect(await comoComprobar(join(dir, 'no-existe'))).toBeNull()
  })
})
