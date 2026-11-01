// La copia de seguridad: se hace con el Faro abierto, se puede abrir sola, no pisa nada y guarda lo que hace falta
// para levantar el Faro en otra máquina (la base, el secreto y los instaladores).
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { crearContexto } from '../src/app.ts'
import { hacerCopia } from '../src/copia.ts'
import { asegurarLlave, jwks } from '../src/cuentas/tokens.ts'
import { abrirBase } from '../src/db/base.ts'
import { montar } from './ayuda.ts'

const temporales: string[] = []
const carpeta = () => { const d = mkdtempSync(join(tmpdir(), 'faro-copia-')); temporales.push(d); return d }
afterAll(() => { for (const d of temporales) rmSync(d, { recursive: true, force: true }) })

describe('la copia de seguridad', () => {
  it('copia la base entera, el secreto y los instaladores, y se comprueba', async () => {
    const f = montar()
    await f.navegador().entrarConCodigo(f, 'ana@ejemplo.com')
    const sha512 = createHash('sha512').update('instalador').digest('base64')
    expect(await f.ctx.almacen.guardar(new Blob(['instalador']).stream(), { sha512, tamano: 10 })).toEqual({ ok: true })
    const destino = join(carpeta(), 'copia')
    const r = await hacerCopia(f.ctx, destino)

    expect(r.usuarios).toBe(1)
    expect(r.ficheros).toBe(1)
    expect(readdirSync(join(destino, 'ficheros')).length).toBe(1)
    expect(statSync(join(destino, 'ficheros')).mode & 0o777).toBe(0o700)
    expect(statSync(join(f.datos, 'ficheros')).mode & 0o777).toBe(0o700)
    expect(statSync(destino).mode & 0o777).toBe(0o700)
    expect(statSync(join(destino, 'faro.db')).mode & 0o777).toBe(0o600)
    // Un solo fichero de base, sin -wal ni -shm: se lleva entero a otra máquina.
    expect(readdirSync(destino).filter((n) => n.startsWith('faro.db')).sort()).toEqual(['faro.db'])
    expect(statSync(join(destino, 'secreto')).mode & 0o777).toBe(0o600)
    expect(readFileSync(join(destino, 'secreto'), 'utf8').trim()).toBe(f.ctx.secreto)

    const db = new DatabaseSync(join(destino, 'faro.db'), { readOnly: true })
    expect(db.prepare('select correo from usuarios').all()).toEqual([{ correo: 'ana@ejemplo.com' }])
    db.close()
    const resumen = JSON.parse(readFileSync(join(destino, 'copia.json'), 'utf8'))
    expect(resumen).toMatchObject({ usuarios: 1, faro: 'http://localhost:8787' })
    expect(resumen.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('la llave privada de los tokens no viaja en la copia, y un Faro restaurado crea otra al arrancar', async () => {
    const f = montar()
    const actual = asegurarLlave(f.ctx)
    const cuerpo = actual.privada.split('\n')[1]
    expect(cuerpo.length).toBeGreaterThan(20)
    const destino = join(carpeta(), 'copia')
    await hacerCopia(f.ctx, destino)

    // Ni un byte de la privada en el fichero (tampoco en páginas libres de SQLite).
    const bytes = readFileSync(join(destino, 'faro.db'))
    expect(bytes.includes(Buffer.from(cuerpo))).toBe(false)
    expect(bytes.includes(Buffer.from('PRIVATE KEY'))).toBe(false)
    // El Faro del que salió sigue firmando con la suya.
    expect(asegurarLlave(f.ctx).kid).toBe(actual.kid)

    // Restaurado: la llave vieja está retirada y sin privada; al arrancar hace otra y la publica.
    const db = abrirBase(join(destino, 'faro.db'))
    const restaurado = crearContexto(f.ctx.config, { db, almacen: f.ctx.almacen, cartero: f.cartero, secreto: f.ctx.secreto, ahora: () => f.ahora + 86_400_000 })
    const nueva = asegurarLlave(restaurado)
    expect(nueva.kid).not.toBe(actual.kid)
    expect(nueva.privada).toMatch(/PRIVATE KEY/)
    expect((await jwks(restaurado)).keys.map((k) => k.kid)).toEqual([nueva.kid])
    db.close()
  })

  it('una copia que se corta antes de quitar la privada no se llama faro.db ni la deja en la carpeta', async () => {
    const f = montar()
    const cuerpo = asegurarLlave(f.ctx).privada.split('\n')[1]
    const destino = join(carpeta(), 'copia')
    // Se corta justo antes de quitar la privada de la copia: en ese momento no puede haber un faro.db a medias.
    const preparar = DatabaseSync.prototype.prepare
    let habiaBase: boolean | null = null
    const espia = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, sql: string) {
      if (/update llaves_jwt set privada/.test(sql)) {
        habiaBase = existsSync(join(destino, 'faro.db'))
        throw new Error('se fue la luz')
      }
      return preparar.call(this, sql)
    })
    try {
      await expect(hacerCopia(f.ctx, destino)).rejects.toThrow(/se fue la luz/)
    } finally {
      espia.mockRestore()
    }
    expect(habiaBase).toBe(false)
    // Y lo que se escribió a medias se recoge: la carpeta queda vacía, sin la privada en ningún fichero.
    expect(readdirSync(destino)).toEqual([])
    // Se puede volver a copiar en la misma carpeta, y esa copia no lleva la privada.
    await hacerCopia(f.ctx, destino)
    expect(readFileSync(join(destino, 'faro.db')).includes(Buffer.from(cuerpo))).toBe(false)
  })

  it('mientras la copia aún lleva la privada, no está en la carpeta de destino (un SIGKILL no la deja allí)', async () => {
    const f = montar()
    const cuerpo = Buffer.from(asegurarLlave(f.ctx).privada.split('\n')[1])
    const destino = join(carpeta(), 'copia')
    const preparar = DatabaseSync.prototype.prepare
    let enDestino: string[] | null = null
    const espia = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, sql: string) {
      // Justo antes de quitar la privada: es el momento en que un SIGKILL dejaría la copia con la llave dentro.
      if (/update llaves_jwt set privada/.test(sql) && enDestino === null) {
        enDestino = readdirSync(destino).filter((n) => readFileSync(join(destino, n)).includes(cuerpo))
      }
      return preparar.call(this, sql)
    })
    try {
      await hacerCopia(f.ctx, destino)
    } finally {
      espia.mockRestore()
    }
    expect(enDestino).toEqual([])
    // Y en la carpeta de datos no queda nada de la copia al terminar.
    expect(readdirSync(f.ctx.config.datos).filter((n) => n.startsWith('.copia-'))).toEqual([])
  })

  it('los restos de una copia cortada de golpe (en la carpeta de datos) se recogen en la siguiente', async () => {
    const f = montar()
    const resto = join(f.ctx.config.datos, '.copia-12345-viejo.db')
    writeFileSync(resto, 'una copia que se cortó con la privada dentro')
    const viejo = new Date(Date.now() - 2 * 3_600_000)
    utimesSync(resto, viejo, viejo)
    const reciente = join(f.ctx.config.datos, '.copia-999-en-marcha.db')
    writeFileSync(reciente, 'otra copia que está en marcha ahora mismo')
    await hacerCopia(f.ctx, join(carpeta(), 'copia'))
    expect(existsSync(resto)).toBe(false)
    expect(existsSync(reciente)).toBe(true)
  })

  it('no pisa una carpeta con cosas dentro', async () => {
    const f = montar()
    const destino = carpeta()
    writeFileSync(join(destino, 'algo'), 'mío')
    await expect(hacerCopia(f.ctx, destino)).rejects.toThrow(/no está vacía/)
    expect(readdirSync(destino)).toEqual(['algo'])
  })

  it('sin instaladores si se pide (se pueden copiar aparte: no cambian nunca)', async () => {
    const f = montar()
    const destino = join(carpeta(), 'c')
    const r = await hacerCopia(f.ctx, destino, { conFicheros: false })
    expect(r.ficheros).toBe(0)
    expect(existsSync(join(destino, 'ficheros'))).toBe(false)
  })
})
