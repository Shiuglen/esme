// La copia de seguridad: se hace con el Faro abierto, se puede abrir sola, no pisa nada y guarda lo que hace falta
// para levantar el Faro en otra máquina (la base, el secreto y los instaladores).
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, fsyncSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statfsSync, statSync, utimesSync, writeFileSync, type PathLike } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { crearContexto } from '../src/app.ts'
import { leerConfig } from '../src/config.ts'
import type { Ctx } from '../src/contexto.ts'
import { hacerCopia } from '../src/copia.ts'
import { asegurarLlave, jwks } from '../src/cuentas/tokens.ts'
import { abrirBase, enTransaccion } from '../src/db/base.ts'
import { limpiar } from '../src/mantenimiento.ts'
import { montar, URL_FARO } from './ayuda.ts'

// El sitio libre de cada disco se puede fingir (statfsSync), y se puede mirar qué llega al disco (openSync y
// fsyncSync); por defecto, lo de verdad.
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, statfsSync: vi.fn(fs.statfsSync), openSync: vi.fn(fs.openSync), fsyncSync: vi.fn(fs.fsyncSync) }
})
const fsReal = await vi.importActual<typeof import('node:fs')>('node:fs')
afterEach(() => {
  vi.mocked(statfsSync).mockImplementation(fsReal.statfsSync)
  vi.mocked(openSync).mockImplementation(fsReal.openSync)
  vi.mocked(fsyncSync).mockImplementation(fsReal.fsyncSync)
})

/** Finge que en las rutas que empiezan por cada clave quedan esos bytes libres. */
function fingirSitio(sitios: Record<string, number>) {
  vi.mocked(statfsSync).mockImplementation(((ruta: PathLike) => {
    const s = fsReal.statfsSync(ruta)
    const libre = Object.entries(sitios).find(([d]) => String(ruta).startsWith(d))?.[1]
    return libre === undefined ? s : { ...s, bavail: Math.floor(libre / s.bsize) }
  }) as typeof statfsSync)
}

const temporales: string[] = []
const carpeta = (en = tmpdir()) => { const d = mkdtempSync(join(en, 'faro-copia-')); temporales.push(d); return d }
afterAll(() => { for (const d of temporales) rmSync(d, { recursive: true, force: true }) })

/** Una carpeta en otro disco que el de las pruebas (/dev/shm suele ser un tmpfs aparte), o null si no lo hay. */
const OTRO_DISCO = (() => {
  try { return statSync('/dev/shm').dev !== statSync(tmpdir()).dev ? '/dev/shm' : null } catch { return null }
})()

/** Lo que ocupa la base, tal como la escribe la copia en línea: todas sus páginas. */
const ocupa = (db: DatabaseSync) => {
  const n = (p: string) => Number(Object.values(db.prepare(`pragma ${p}`).get()!)[0])
  return n('page_count') * n('page_size')
}
const MB = 1 << 20

/** Unos MB de registro de relleno, para que la base pese de verdad. */
function engordar(ctx: Ctx, mb: number) {
  const meter = ctx.db.prepare(`insert into registro (evento, datos, creado_en) values ('relleno', ?, ?)`)
  enTransaccion(ctx.db, () => { for (let i = 0; i < mb * 1000; i++) meter.run(JSON.stringify({ i, relleno: randomBytes(500).toString('hex') }), ctx.ahora()) })
}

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
    // Y lo que se escribió a medias se recoge, con la carpeta (la creó la copia): no queda nada con la privada.
    expect(existsSync(destino)).toBe(false)
    // Se puede volver a copiar en el mismo sitio, y esa copia no lleva la privada.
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

  it('con una umask que deja leer a todos, el temporal de la carpeta de datos y su diario nacen 0600 (llevan la privada)', async () => {
    const f = montar()
    asegurarLlave(f.ctx)
    const destino = join(carpeta(), 'copia')
    const modos = () => Object.fromEntries(readdirSync(f.ctx.config.datos).filter((n) => n.startsWith('.copia-'))
      .map((n) => [n.replace(/^\.copia-[\w-]+\.db/, 'temporal'), statSync(join(f.ctx.config.datos, n)).mode & 0o777]))
    const preparar = DatabaseSync.prototype.prepare
    const vistos: Record<string, number>[] = []
    const espia = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, sql: string) {
      const st = preparar.call(this, sql)
      if (/update llaves_jwt set privada/.test(sql)) {
        // Justo antes de quitar la privada, y con el cambio a medio hacer (el diario de SQLite abierto, con la privada
        // dentro): es lo que se queda en la carpeta de datos si la copia muere ahí.
        vistos.push(modos())
        const correr = st.run.bind(st)
        Object.defineProperty(st, 'run', {
          value: (...a: SQLInputValue[]) => {
            this.exec('begin')
            const r = correr(...a)
            vistos.push(modos())
            this.exec('commit')
            return r
          },
        })
      }
      return st
    })
    const umask = process.umask(0o022)
    try {
      await hacerCopia(f.ctx, destino)
    } finally {
      process.umask(umask)
      espia.mockRestore()
    }
    expect(vistos).toEqual([{ temporal: 0o600 }, { temporal: 0o600, 'temporal-journal': 0o600 }])
    expect(statSync(join(destino, 'faro.db')).mode & 0o777).toBe(0o600)
  })

  it('los restos de una copia cortada de golpe se recogen también al arrancar el Faro (y cada hora, con la limpieza)', () => {
    const f = montar()
    const resto = join(f.ctx.config.datos, '.copia-12345-viejo.db')
    writeFileSync(resto, 'una copia que se cortó con la privada dentro')
    writeFileSync(`${resto}-journal`, 'su diario')
    const viejo = new Date(Date.now() - 2 * 3_600_000)
    utimesSync(resto, viejo, viejo)
    utimesSync(`${resto}-journal`, viejo, viejo)
    const reciente = join(f.ctx.config.datos, '.copia-999-en-marcha.db')
    writeFileSync(reciente, 'otra copia que está en marcha ahora mismo')
    expect(limpiar(f.ctx).copias).toBe(2)
    expect(existsSync(resto)).toBe(false)
    expect(existsSync(`${resto}-journal`)).toBe(false)
    expect(existsSync(reciente)).toBe(true)
  })

  it('no pisa una carpeta con cosas dentro', async () => {
    const f = montar()
    const destino = carpeta()
    writeFileSync(join(destino, 'algo'), 'mío')
    await expect(hacerCopia(f.ctx, destino)).rejects.toThrow(/no está vacía/)
    expect(readdirSync(destino)).toEqual(['algo'])
  })

  it('la base va derecha al destino con VACUUM INTO desde el temporal ya limpio, sin compactar en la carpeta de datos', async () => {
    const f = montar()
    const cuerpo = Buffer.from(asegurarLlave(f.ctx).privada.split('\n')[1])
    const destino = join(carpeta(), 'copia')
    const preparar = DatabaseSync.prototype.prepare
    let alEmpezar: { privadas: string[]; destino: string[] } | null = null
    const espia = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, sql: string) {
      if (/^vacuum into/i.test(sql) && alEmpezar === null) {
        // El origen del vacuum (el temporal de la carpeta de datos) ya no tiene la privada, y en el destino solo está
        // el fichero a medias, vacío todavía.
        const temporal = readdirSync(f.ctx.config.datos).find((n) => /^\.copia-.*\.db$/.test(n))!
        const leer = new DatabaseSync(join(f.ctx.config.datos, temporal), { readOnly: true })
        const privadas = (leer.prepare('select privada from llaves_jwt').all() as { privada: string }[]).map((x) => x.privada)
        leer.close()
        alEmpezar = { privadas, destino: readdirSync(destino).filter((n) => statSync(join(destino, n)).size > 0 || n !== '.faro.db.parcial') }
      }
      return preparar.call(this, sql)
    })
    try {
      await hacerCopia(f.ctx, destino)
    } finally {
      espia.mockRestore()
    }
    expect(alEmpezar).toEqual({ privadas: [''], destino: [] })
    expect(readdirSync(destino).sort()).toEqual(['copia.json', 'faro.db', 'ficheros', 'secreto'])
    expect(readFileSync(join(destino, 'faro.db')).includes(cuerpo)).toBe(false)
  })

  it('en el mismo disco hace falta sitio para la base dos veces (el temporal y la copia): si no lo hay, no empieza', async () => {
    const f = montar()
    engordar(f.ctx, 4)
    const base = ocupa(f.ctx.db)
    expect(base).toBeGreaterThan(4 * MB)
    const destino = join(carpeta(), 'copia')
    // Cabe una vez y media: no basta (sin la comprobación, se queda sin sitio a medias).
    fingirSitio({ [tmpdir()]: 1.5 * base })
    await expect(hacerCopia(f.ctx, destino)).rejects.toThrow(/No hay sitio para la copia: .*mismo disco que la carpeta de datos.*hacen falta .* libres.*quedan/)
    expect(existsSync(destino)).toBe(false)
    expect(readdirSync(f.ctx.config.datos).filter((n) => n.startsWith('.copia-'))).toEqual([])
    // Con la base dos veces y algo más, sí.
    fingirSitio({ [tmpdir()]: 2 * base + 2 * MB })
    await expect(hacerCopia(f.ctx, destino)).resolves.toMatchObject({ carpeta: destino })
  })

  it.skipIf(!OTRO_DISCO)('si en la carpeta de datos no cabe la base una vez, no empieza y dice cuánto hace falta y dónde', async () => {
    const f = montar()
    const base = ocupa(f.ctx.db)
    const destino = join(carpeta(OTRO_DISCO!), 'copia')
    fingirSitio({ [f.ctx.config.datos]: base / 2 })
    const e = await hacerCopia(f.ctx, destino).catch((x: Error) => x)
    expect(e).toBeInstanceOf(Error)
    expect((e as Error).message).toMatch(/^No hay sitio para preparar la copia en la carpeta de datos \(.+\): hacen falta .+ libres \(la base ocupa .+\) y quedan .+\. Haz sitio ahí/)
    expect((e as Error).message).toContain(f.ctx.config.datos)
    expect(existsSync(destino)).toBe(false)
    expect(readdirSync(f.ctx.config.datos).filter((n) => n.startsWith('.copia-'))).toEqual([])
  })

  it.skipIf(!OTRO_DISCO)('si en el destino no caben la base y los instaladores, no empieza; sin los instaladores, sí', async () => {
    const f = montar()
    const instalador = randomBytes(4 * MB)
    const sha512 = createHash('sha512').update(instalador).digest('base64')
    expect(await f.ctx.almacen.guardar(new Blob([instalador]).stream(), { sha512, tamano: instalador.length })).toEqual({ ok: true })
    const base = ocupa(f.ctx.db)
    const destino = join(carpeta(OTRO_DISCO!), 'copia')
    // Cabe la base con holgura, pero no los 4 MB de instaladores.
    fingirSitio({ [OTRO_DISCO!]: base + 2 * MB })
    const e = await hacerCopia(f.ctx, destino).catch((x: Error) => x)
    expect((e as Error).message).toMatch(/^No hay sitio para la copia en .+: hacen falta .+ libres \(la base ocupa .+ y los instaladores, .+\) y quedan .+\. .*--sin-ficheros/)
    expect((e as Error).message).toContain(destino)
    expect(existsSync(destino)).toBe(false)
    await expect(hacerCopia(f.ctx, destino, { conFicheros: false })).resolves.toMatchObject({ ficheros: 0 })
  })

  it('un SIGKILL a mitad del VACUUM INTO deja en el destino solo la base a medias (.faro.db.parcial), sin la privada, y la copia siguiente la recoge', async () => {
    const datos = carpeta()
    const config = leerConfig({ FARO_URL: URL_FARO, FARO_DATOS: datos })
    const ctx = crearContexto(config)
    const cuerpo = Buffer.from(asegurarLlave(ctx).privada.split('\n')[1])
    // Una base de unas decenas de MB: el VACUUM INTO tarda lo bastante para cortarlo a mitad.
    engordar(ctx, 40)
    ctx.db.exec('pragma wal_checkpoint(truncate)')
    ctx.db.close()

    const destino = join(carpeta(), 'copia')
    const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
    // Con una umask que deja leer a todos (la de casi cualquier sistema).
    const hijo = spawn('/bin/sh', ['-c', 'umask 022 && exec "$@"', 'sh', process.execPath, '--disable-warning=ExperimentalWarning', cli, 'copia', '--a', destino, '--sin-ficheros'], {
      env: { PATH: process.env.PATH, FARO_URL: URL_FARO, FARO_DATOS: datos }, stdio: 'ignore',
    })
    const termino = new Promise<NodeJS.Signals | null>((listo) => hijo.on('exit', (_c, senal) => listo(senal)))
    // En cuanto la base empieza a llegar al destino, se corta de golpe.
    const parcial = join(destino, '.faro.db.parcial')
    const hasta = Date.now() + 60_000
    while (Date.now() < hasta && !(existsSync(parcial) && statSync(parcial).size > 0)) { /* esperar */ }
    hijo.kill('SIGKILL')
    expect(await termino).toBe('SIGKILL')

    const quedan = readdirSync(destino)
    expect(quedan).toContain('.faro.db.parcial')
    for (const n of quedan) {
      expect(n).toMatch(/^\.faro\.db\.parcial(-journal)?$/)
      expect(readFileSync(join(destino, n)).includes(cuerpo)).toBe(false)
    }

    // En la carpeta de datos se queda el temporal, con la privada dentro: solo lo puede leer el Faro.
    const restos = readdirSync(datos).filter((n) => n.startsWith('.copia-'))
    expect(restos.length).toBeGreaterThan(0)
    for (const n of restos) expect([n, statSync(join(datos, n)).mode & 0o777]).toEqual([n, 0o600])

    // La copia siguiente en la misma carpeta recoge lo que quedó a medias (ya no es de una copia en marcha).
    const antes = new Date(Date.now() - 5 * 60_000)
    for (const n of quedan) utimesSync(join(destino, n), antes, antes)
    const otra = crearContexto(config)
    try {
      await hacerCopia(otra, destino, { conFicheros: false })
    } finally {
      otra.db.close()
    }
    expect(readdirSync(destino).sort()).toEqual(['copia.json', 'faro.db', 'secreto'])
    expect(readFileSync(join(destino, 'faro.db')).includes(cuerpo)).toBe(false)

    // El temporal del Faro cortado no lo toca esa copia (tiene menos de una hora: podría seguir en marcha); pasada la
    // hora, lo recoge la limpieza, que corre al arrancar el Faro y cada hora.
    expect(restos.every((n) => existsSync(join(datos, n)))).toBe(true)
    const viejo = new Date(Date.now() - 2 * 3_600_000)
    for (const n of restos) utimesSync(join(datos, n), viejo, viejo)
    const alArrancar = crearContexto(config)
    try {
      expect(limpiar(alArrancar).copias).toBe(restos.length)
    } finally {
      alArrancar.db.close()
    }
    expect(readdirSync(datos).filter((n) => n.startsWith('.copia-'))).toEqual([])
  }, 120_000)

  it('si el VACUUM INTO falla a mitad, lo que dejó en el destino se recoge y la carpeta, que ya estaba, queda vacía', async () => {
    const f = montar()
    const destino = carpeta()
    const preparar = DatabaseSync.prototype.prepare
    const espia = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, sql: string) {
      const st = preparar.call(this, sql)
      if (/^vacuum into/i.test(sql)) {
        const correr = st.run.bind(st)
        Object.defineProperty(st, 'run', { value: (...a: SQLInputValue[]) => { correr(...a); throw new Error('se llenó el disco') } })
      }
      return st
    })
    try {
      await expect(hacerCopia(f.ctx, destino)).rejects.toThrow(/se llenó el disco/)
    } finally {
      espia.mockRestore()
    }
    expect(readdirSync(destino)).toEqual([])
    expect(readdirSync(f.ctx.config.datos).filter((n) => n.startsWith('.copia-'))).toEqual([])
  })

  it('una base a medias de hace menos de un minuto no se toca: puede ser de otra copia que está escribiendo ahí', async () => {
    const f = montar()
    const destino = carpeta()
    writeFileSync(join(destino, '.faro.db.parcial'), 'otra copia escribiendo')
    await expect(hacerCopia(f.ctx, destino)).rejects.toThrow(/a medias .*hace menos de un minuto/)
    expect(readdirSync(destino)).toEqual(['.faro.db.parcial'])
    expect(readFileSync(join(destino, '.faro.db.parcial'), 'utf8')).toBe('otra copia escribiendo')
  })

  it('sin instaladores si se pide (se pueden copiar aparte: no cambian nunca)', async () => {
    const f = montar()
    const destino = join(carpeta(), 'c')
    const r = await hacerCopia(f.ctx, destino, { conFicheros: false })
    expect(r.ficheros).toBe(0)
    expect(existsSync(join(destino, 'ficheros'))).toBe(false)
  })
})

/** Hace que la sentencia que case con `sql` falle al ejecutarse (o diga lo que diga `get`), como un disco que falla. */
function fallarEn(sql: RegExp, o: { get?: unknown } = {}) {
  const preparar = DatabaseSync.prototype.prepare
  return vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, s: string) {
    const st = preparar.call(this, s)
    if (sql.test(s)) {
      if (o.get) Object.defineProperty(st, 'get', { value: () => o.get })
      else Object.defineProperty(st, 'run', { value: () => { throw new Error('disk I/O error') } })
    }
    return st
  })
}

/** hacerCopia cargada de nuevo, con el node:fs espiado: lo que escribe a disco vive en un módulo que ya cargó
 *  test/limpieza.ts (a través de app.ts), antes de que el vi.mock de este fichero contara. */
async function copiaConFsEspiado() {
  vi.resetModules()
  return import('../src/copia.ts')
}

const PEM = '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAGb9ECWmEzf6FQbrBZ9w7lshQhqowtrbLDFw4rXAxZuE=\n-----END PUBLIC KEY-----\n'
const VIEJA = '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n-----END PUBLIC KEY-----\n'

describe('una copia que falla no deja nada que parezca una copia', () => {
  it('si falla después de crear la carpeta, la quita: vacía, quien cuente carpetas (la retención de cada noche) la contaría como copia', async () => {
    const f = montar()
    const destino = join(carpeta(), 'diarias', '2026-10-11-033000')
    const espia = fallarEn(/^vacuum into/i)
    try {
      await expect(hacerCopia(f.ctx, destino, { conFicheros: false })).rejects.toThrow(/disk I\/O error/)
    } finally {
      espia.mockRestore()
    }
    expect(existsSync(destino)).toBe(false)
    // La carpeta de encima no es de la copia: se queda.
    expect(existsSync(join(destino, '..'))).toBe(true)
  })

  it('si falla al final (la comprobación), no deja una faro.db y un secreto sin copia.json', async () => {
    const f = montar()
    const sha512 = createHash('sha512').update('instalador').digest('base64')
    expect(await f.ctx.almacen.guardar(new Blob(['instalador']).stream(), { sha512, tamano: 10 })).toEqual({ ok: true })
    writeFileSync(join(f.datos, 'llaves-versiones.pem'), PEM)
    const destino = join(carpeta(), 'copia')
    const espia = fallarEn(/^pragma integrity_check/, { get: { integrity_check: 'la página 3 no se lee' } })
    try {
      await expect(hacerCopia(f.ctx, destino)).rejects.toThrow(/no está entera: la página 3 no se lee/)
    } finally {
      espia.mockRestore()
    }
    expect(existsSync(destino)).toBe(false)
  })

  it('una carpeta que ya estaba (vacía) no es de la copia: si falla, se queda, vacía', async () => {
    const f = montar()
    const destino = carpeta()
    const espia = fallarEn(/^pragma integrity_check/, { get: { integrity_check: 'rota' } })
    try {
      await expect(hacerCopia(f.ctx, destino)).rejects.toThrow(/no está entera/)
    } finally {
      espia.mockRestore()
    }
    expect(readdirSync(destino)).toEqual([])
  })
})

describe('lo que dice la copia llega al disco', () => {
  it('cada fichero de la copia pasa por fsync (no solo la base), y copia.json, la marca de copia entera, es lo último', async () => {
    const f = montar()
    const sha512 = createHash('sha512').update('instalador').digest('base64')
    expect(await f.ctx.almacen.guardar(new Blob(['instalador']).stream(), { sha512, tamano: 10 })).toEqual({ ok: true })
    writeFileSync(join(f.datos, 'llaves-versiones.pem'), PEM)
    const destino = join(carpeta(), 'copia')
    const rutas = new Map<number, string>()
    const sincronizados: string[] = []
    vi.mocked(openSync).mockImplementation(((ruta: PathLike, ...r: unknown[]) => {
      const fd = (fsReal.openSync as (...a: unknown[]) => number)(ruta, ...r)
      rutas.set(fd, String(ruta))
      return fd
    }) as typeof openSync)
    vi.mocked(fsyncSync).mockImplementation((fd: number) => {
      sincronizados.push(relative(destino, rutas.get(fd) ?? '?') || '.')
      fsReal.fsyncSync(fd)
    })
    await (await copiaConFsEspiado()).hacerCopia(f.ctx, destino)

    const instalador = join('ficheros', readdirSync(join(destino, 'ficheros'))[0])
    // Los bytes de cada fichero, y los nombres de cada carpeta: el fsync de una carpeta deja los nombres en el disco, no
    // lo que hay dentro (tras un corte de luz, un fichero nuevo sin fsync se queda con su nombre y 0 bytes).
    expect([...new Set(sincronizados)].sort()).toEqual(['.', '.faro.db.parcial', 'copia.json', 'ficheros', instalador, 'llaves-versiones.pem', 'secreto'].sort())
    // copia.json, cuando todo lo demás (nombres incluidos) ya está en el disco; y luego su nombre.
    expect(sincronizados.slice(-3)).toEqual(['.', 'copia.json', '.'])
  })
})

describe('las llaves de versiones de la copia son las que usa el Faro', () => {
  it('las lleva de donde las lee el Faro (FARO_LLAVES_VERSIONES), no las que queden en la carpeta de datos, y dice cuántas', async () => {
    const fuera = join(carpeta(), 'llaves-versiones.pem')
    writeFileSync(fuera, PEM)
    const f = montar({ env: { FARO_LLAVES_VERSIONES: fuera } })
    // Unas viejas en la carpeta de datos (se copiaron a /etc en vez de moverlas): el Faro ya no se fía de ellas.
    writeFileSync(join(f.datos, 'llaves-versiones.pem'), VIEJA)
    const destino = join(carpeta(), 'copia')
    const r = await hacerCopia(f.ctx, destino, { conFicheros: false })

    expect(r.llavesVersiones).toBe(1)
    expect(readFileSync(join(destino, 'llaves-versiones.pem'), 'utf8')).toBe(PEM)
    expect(JSON.parse(readFileSync(join(destino, 'copia.json'), 'utf8')).llavesVersiones).toBe(1)
    // Restaurada como dice el README (en la carpeta de datos, sin FARO_LLAVES_VERSIONES), el Faro las encuentra.
    expect(leerConfig({ FARO_URL: URL_FARO, FARO_DATOS: destino }).llavesVersiones).toEqual([PEM])
  })

  it('sin llaves donde las lee el Faro, la copia no lleva ninguna (tampoco las viejas de la carpeta de datos) y lo dice', async () => {
    const f = montar({ env: { FARO_LLAVES_VERSIONES: join(carpeta(), 'no-esta.pem') } })
    writeFileSync(join(f.datos, 'llaves-versiones.pem'), VIEJA)
    const destino = join(carpeta(), 'copia')
    const r = await hacerCopia(f.ctx, destino, { conFicheros: false })
    expect(r.llavesVersiones).toBe(0)
    expect(existsSync(join(destino, 'llaves-versiones.pem'))).toBe(false)
    expect(JSON.parse(readFileSync(join(destino, 'copia.json'), 'utf8')).llavesVersiones).toBe(0)
  })

  it('la línea de órdenes dice cuántas llaves de versiones lleva la copia, y avisa cuando no lleva ninguna', () => {
    const datos = carpeta()
    const fuera = join(carpeta(), 'llaves.pem')
    writeFileSync(fuera, PEM)
    const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
    const copiar = (env: Record<string, string>) => {
      const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', cli, 'copia', '--a', join(carpeta(), 'copia'), '--sin-ficheros'], {
        env: { PATH: process.env.PATH, FARO_URL: URL_FARO, FARO_DATOS: datos, ...env }, encoding: 'utf8', timeout: 30_000,
      })
      return { codigo: r.status, salida: `${r.stdout}${r.stderr}` }
    }
    const con = copiar({ FARO_LLAVES_VERSIONES: fuera })
    expect(con.codigo).toBe(0)
    expect(con.salida).toMatch(/Copia hecha y comprobada en .*1 llave de versiones/)
    const sin = copiar({})
    expect(sin.codigo).toBe(0)
    expect(sin.salida).toMatch(/Copia hecha y comprobada en .*0 llaves de versiones/)
    expect(sin.salida).toContain(`no lleva llaves de versiones (no hay ninguna en ${join(datos, 'llaves-versiones.pem')})`)
  })
})

describe('dos copias a la misma carpeta a la vez', () => {
  /** Lo que tiene que quedar: una copia entera, con su marca, de la copia que dice que la hizo. */
  async function aLaVez(destino: string) {
    const f = montar()
    await f.navegador().entrarConCodigo(f, 'ana@ejemplo.com')
    const sha512 = createHash('sha512').update('instalador').digest('base64')
    expect(await f.ctx.almacen.guardar(new Blob(['instalador']).stream(), { sha512, tamano: 10 })).toEqual({ ok: true })
    writeFileSync(join(f.datos, 'llaves-versiones.pem'), PEM)
    const r = await Promise.allSettled([hacerCopia(f.ctx, destino), hacerCopia(f.ctx, destino)])
    const hechas = r.filter((x) => x.status === 'fulfilled')
    const fallidas = r.filter((x): x is PromiseRejectedResult => x.status === 'rejected')
    expect(hechas).toHaveLength(1)
    expect(fallidas).toHaveLength(1)
    expect((fallidas[0].reason as Error).message).toMatch(/otra copia/)
    // La que falla no quita nada de la otra: la carpeta tiene la copia entera, y su marca dice lo que hay.
    expect(readdirSync(destino).sort()).toEqual(['copia.json', 'faro.db', 'ficheros', 'llaves-versiones.pem', 'secreto'])
    expect(readdirSync(join(destino, 'ficheros'))).toHaveLength(1)
    expect(readFileSync(join(destino, 'secreto'), 'utf8').trim()).toBe(f.ctx.secreto)
    expect(readFileSync(join(destino, 'llaves-versiones.pem'), 'utf8')).toBe(PEM)
    const marca = JSON.parse(readFileSync(join(destino, 'copia.json'), 'utf8'))
    expect(marca.sha256).toBe(createHash('sha256').update(readFileSync(join(destino, 'faro.db'))).digest('hex'))
    expect(marca.sha256).toBe((hechas[0] as PromiseFulfilledResult<{ sha256: string }>).value.sha256)
  }

  it('con la carpeta ya creada (vacía): una la hace y la otra se para sin tocar lo suyo', async () => {
    const destino = join(carpeta(), 'copia')
    mkdirSync(destino)
    await aLaVez(destino)
  })

  it('sin la carpeta: igual', async () => {
    await aLaVez(join(carpeta(), 'copia'))
  })

  it('una copia que falla tarde no quita la base a medias que otra empezó a escribir con el mismo nombre', async () => {
    const f = montar()
    const destino = join(carpeta(), 'copia')
    const preparar = DatabaseSync.prototype.prepare
    const espia = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, s: string) {
      const st = preparar.call(this, s)
      if (/^pragma integrity_check/.test(s)) {
        // La base de esta ya se llama faro.db, así que otra copia puede empezar ahora su .faro.db.parcial.
        writeFileSync(join(destino, '.faro.db.parcial'), 'de la otra')
        Object.defineProperty(st, 'get', { value: () => ({ integrity_check: 'rota' }) })
      }
      return st
    })
    try {
      await expect(hacerCopia(f.ctx, destino, { conFicheros: false })).rejects.toThrow(/no está entera/)
    } finally {
      espia.mockRestore()
    }
    expect(readdirSync(destino)).toEqual(['.faro.db.parcial'])
    expect(readFileSync(join(destino, '.faro.db.parcial'), 'utf8')).toBe('de la otra')
  })

  // Dos «faro copia» de verdad son dos procesos y se cruzan en cualquier paso: cada nombre, por su cuenta.
  it.each(['faro.db', 'secreto', 'llaves-versiones.pem', 'ficheros', 'copia.json'])('si otra copia ya puso «%s» mientras esta trabajaba, esta para y no lo toca', async (nombre) => {
    const f = montar()
    const sha512 = createHash('sha512').update('instalador').digest('base64')
    expect(await f.ctx.almacen.guardar(new Blob(['instalador']).stream(), { sha512, tamano: 10 })).toEqual({ ok: true })
    writeFileSync(join(f.datos, 'llaves-versiones.pem'), PEM)
    const destino = join(carpeta(), 'copia')
    const preparar = DatabaseSync.prototype.prepare
    const espia = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, s: string) {
      // Mientras esta compacta su base, la otra pone ese nombre.
      if (/^vacuum into/.test(s)) {
        if (nombre === 'ficheros') { mkdirSync(join(destino, nombre)); writeFileSync(join(destino, nombre, 'de-la-otra'), 'de la otra') }
        else writeFileSync(join(destino, nombre), 'de la otra')
      }
      return preparar.call(this, s)
    })
    try {
      await expect(hacerCopia(f.ctx, destino)).rejects.toThrow(/otra copia/)
    } finally {
      espia.mockRestore()
    }
    expect(readdirSync(destino)).toEqual([nombre])
    const lo = nombre === 'ficheros' ? join(destino, nombre, 'de-la-otra') : join(destino, nombre)
    expect(readFileSync(lo, 'utf8')).toBe('de la otra')
  })
})
