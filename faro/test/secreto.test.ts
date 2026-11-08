// El secreto del servidor (la llave HMAC de los códigos cortos): se crea una vez y llega entero al disco, y un Faro
// no arranca con uno vacío o corto, que es lo que deja un corte de luz en un fichero que no se llevó al disco (o una
// copia que no llegó entera). Con la cadena vacía de llave, quien se lleve la base saca los códigos probando.
import { spawnSync } from 'node:child_process'
import { fsyncSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, type PathLike } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { crearContexto } from '../src/app.ts'
import { leerConfig } from '../src/config.ts'
import { URL_FARO } from './ayuda.ts'

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, openSync: vi.fn(fs.openSync), fsyncSync: vi.fn(fs.fsyncSync) }
})
const fsReal = await vi.importActual<typeof import('node:fs')>('node:fs')
afterEach(() => {
  vi.mocked(openSync).mockImplementation(fsReal.openSync)
  vi.mocked(fsyncSync).mockImplementation(fsReal.fsyncSync)
})

const temporales: string[] = []
const carpeta = () => { const d = mkdtempSync(join(tmpdir(), 'faro-secreto-')); temporales.push(d); return d }
afterAll(() => { for (const d of temporales) rmSync(d, { recursive: true, force: true }) })

const arrancar = (datos: string, crear = crearContexto) => crear(leerConfig({ FARO_URL: URL_FARO, FARO_DATOS: datos }))
/** crearContexto cargada de nuevo, con el node:fs espiado: app.ts ya lo cargó test/limpieza.ts (a través de ayuda.ts),
 *  antes de que el vi.mock de este fichero contara. */
async function crearConFsEspiado() {
  vi.resetModules()
  return (await import('../src/app.ts')).crearContexto
}

describe('el secreto del servidor', () => {
  it('un secreto vacío no arranca: lo dice, y no lo cambia por otro (eso escondería que la restauración salió mal)', () => {
    const datos = carpeta()
    writeFileSync(join(datos, 'secreto'), '', { mode: 0o600 })
    expect(() => arrancar(datos)).toThrow(/El secreto del servidor \(.*secreto\) está vacío/)
    expect(readFileSync(join(datos, 'secreto'), 'utf8')).toBe('')
  })

  it('uno demasiado corto, tampoco', () => {
    const datos = carpeta()
    writeFileSync(join(datos, 'secreto'), 'corto\n', { mode: 0o600 })
    expect(() => arrancar(datos)).toThrow(/es demasiado corto \(5 caracteres; hacen falta al menos 32\)/)
  })

  it('la primera vez lo crea entero (64 caracteres, 0600) y lo lleva al disco, nombre incluido, sin dejar temporales', async () => {
    const datos = carpeta()
    const crear = await crearConFsEspiado()
    const rutas = new Map<number, string>()
    const sincronizados: string[] = []
    vi.mocked(openSync).mockImplementation(((ruta: PathLike, ...r: unknown[]) => {
      const fd = (fsReal.openSync as (...a: unknown[]) => number)(ruta, ...r)
      rutas.set(fd, String(ruta))
      return fd
    }) as typeof openSync)
    vi.mocked(fsyncSync).mockImplementation((fd: number) => { sincronizados.push(rutas.get(fd) ?? '?'); fsReal.fsyncSync(fd) })
    const ctx = arrancar(datos, crear)
    ctx.db.close()

    expect(ctx.secreto).toMatch(/^[\w-]{64}$/)
    expect(readFileSync(join(datos, 'secreto'), 'utf8').trim()).toBe(ctx.secreto)
    expect(statSync(join(datos, 'secreto')).mode & 0o777).toBe(0o600)
    // Los bytes (el fichero, antes de tener su nombre: un corte a medias no deja un secreto vacío) y luego el nombre (la
    // carpeta).
    expect(sincronizados.length).toBe(2)
    expect(dirname(sincronizados[0])).toBe(datos)
    expect(sincronizados[0]).not.toBe(join(datos, 'secreto'))
    expect(sincronizados[1]).toBe(datos)
    expect(readdirSync(datos).filter((n) => n.includes('secreto'))).toEqual(['secreto'])
    // Y el siguiente arranque usa el mismo.
    const otra = arrancar(datos)
    otra.db.close()
    expect(otra.secreto).toBe(ctx.secreto)
  })

  it('la línea de órdenes lo dice sin más (faro comprobar también): no arranca con él', () => {
    const datos = carpeta()
    writeFileSync(join(datos, 'secreto'), '\n', { mode: 0o600 })
    const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', cli, 'comprobar'], {
      env: { PATH: process.env.PATH, FARO_URL: URL_FARO, FARO_DATOS: datos }, encoding: 'utf8', timeout: 30_000,
    })
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/El secreto del servidor \(.*\) está vacío/)
    // Sin la traza de la excepción: es un mensaje para quien restaura, no un fallo del programa.
    expect(r.stderr).not.toMatch(/\bat \w+ \(/)
  })
})
