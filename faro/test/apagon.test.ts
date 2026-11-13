// Un corte de luz de verdad: un ext4 en una imagen (montaje por defecto, con asignación diferida) que se apaga de golpe
// justo después de escribir (EXT4_IOC_SHUTDOWN sin vaciar el diario, lo que usa xfstests para simular un corte), y se
// vuelve a montar. Lo que no pasó por fsync se queda con su nombre y 0 bytes, o sin nombre; un espía de fsync no lo
// demuestra, esto sí.
// Necesita root, losetup, mkfs.ext4 y python3 (para el ioctl). Con FARO_APAGON=1; sin él, se salta.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { crearContexto } from '../src/app.ts'
import { leerConfig } from '../src/config.ts'
import { hacerCopia } from '../src/copia.ts'
import { montar, URL_FARO } from './ayuda.ts'

const APAGAR = 'import fcntl, os, struct, sys\nfd = os.open(sys.argv[1], os.O_RDONLY)\nfcntl.ioctl(fd, 0x8004587D, struct.pack("I", 2))\nos.close(fd)'
const PEM = '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAGb9ECWmEzf6FQbrBZ9w7lshQhqowtrbLDFw4rXAxZuE=\n-----END PUBLIC KEY-----\n'

describe.skipIf(!process.env.FARO_APAGON)('con un corte de luz de verdad (FARO_APAGON)', () => {
  let raiz: string, disco: string, loop = ''
  const sh = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()
  /** Se va la luz: el disco se para sin vaciar nada, y se vuelve a montar. */
  const apagon = () => {
    sh('python3', '-c', APAGAR, disco)
    sh('umount', disco)
    sh('mount', '-t', 'ext4', loop, disco)
  }
  const tamanos = (dir: string) => Object.fromEntries(readdirSync(dir, { recursive: true }).map(String).sort()
    .filter((n) => statSync(join(dir, n)).isFile()).map((n) => [n, statSync(join(dir, n)).size]))

  beforeAll(() => {
    raiz = mkdtempSync(join(tmpdir(), 'faro-apagon-'))
    disco = join(raiz, 'disco')
    mkdirSync(disco)
    writeFileSync(join(raiz, 'disco.img'), '')
    truncateSync(join(raiz, 'disco.img'), 64 << 20)
    loop = sh('losetup', '--find', '--show', join(raiz, 'disco.img'))
    sh('mkfs.ext4', '-q', '-F', loop)
    sh('mount', '-t', 'ext4', loop, disco)
  })
  afterAll(() => {
    try { sh('umount', disco) } catch { /* no estaba montado */ }
    if (loop) sh('losetup', '-d', loop)
    rmSync(raiz, { recursive: true, force: true })
  })

  it('una copia hecha justo antes del corte sigue entera: la base, el secreto, las llaves, los instaladores y copia.json', async () => {
    const f = montar()
    const sha512 = createHash('sha512').update('instalador de prueba').digest('base64')
    expect(await f.ctx.almacen.guardar(new Blob(['instalador de prueba']).stream(), { sha512, tamano: 20 })).toEqual({ ok: true })
    writeFileSync(join(f.datos, 'llaves-versiones.pem'), PEM)
    const destino = join(disco, 'copia')
    await hacerCopia(f.ctx, destino)
    const antes = tamanos(destino)
    apagon()
    expect(tamanos(destino)).toEqual(antes)
    expect(readFileSync(join(destino, 'secreto'), 'utf8').trim()).toBe(f.ctx.secreto)
    expect(JSON.parse(readFileSync(join(destino, 'copia.json'), 'utf8')).llavesVersiones).toBe(1)
  }, 60_000)

  it('el secreto que crea un Faro nuevo sigue entero si la luz se va justo después de arrancar', () => {
    const datos = join(disco, 'datos')
    mkdirSync(datos, { mode: 0o700 })
    sh('sync')
    const ctx = crearContexto(leerConfig({ FARO_URL: URL_FARO, FARO_DATOS: datos }))
    ctx.db.close()
    apagon()
    expect(readFileSync(join(datos, 'secreto'), 'utf8').trim()).toBe(ctx.secreto)
  }, 60_000)
})
