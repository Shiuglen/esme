// La copia de seguridad: se hace con el Faro abierto, se puede abrir sola, no pisa nada y guarda lo que hace falta
// para levantar el Faro en otra máquina (la base, el secreto y los instaladores).
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it } from 'vitest'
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
