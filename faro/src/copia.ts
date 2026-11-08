// La copia de seguridad del Faro, con el servidor en marcha: la base con la copia en línea de SQLite (una foto
// coherente aunque alguien esté entrando en ese momento), el secreto, las llaves de versiones (de donde las lee el
// Faro: FARO_LLAVES_VERSIONES) y los instaladores.
// Se comprueba al terminar (integrity_check y que se abre); una copia que no se ha probado no es una copia.
// Cada fichero llega al disco antes de que la copia diga que está hecha, y copia.json, lo último, es la marca de copia
// entera: una carpeta sin él no es una copia. Si la copia falla, no deja nada (ni la carpeta, si la creó ella).
// Contiene el secreto del servidor: se guarda como se guardaría la propia carpeta de datos. La llave privada de los
// tokens no viaja: quien se lleve una copia no puede fabricar tokens, y un Faro restaurado crea otra al arrancar (los
// tokens viven 10 minutos, así que nadie lo nota: la app renueva el suyo con su refresco).
// Sitio que necesita: en la carpeta de datos, lo que ocupa la base (ahí se prepara sin la privada); en el destino, la
// base y los instaladores. Si no lo hay, lo dice antes de empezar, con cuánto hace falta y dónde.
import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { leerPems } from './config.ts'
import type { Ctx } from './contexto.ts'
import type { Base } from './db/base.ts'
import { aDisco, escribirADisco } from './nucleo/disco.ts'
import { tamano } from './web/vistas/plantilla.ts'

export type Copia = { carpeta: string; usuarios: number; versiones: number; ficheros: number; llavesVersiones: number; esquema: number; sha256: string }

/** La base a medias en la carpeta de destino: no se llama faro.db hasta que está entera y sin la privada. */
const PARCIAL = '.faro.db.parcial'
/** Lo que deja en el destino una copia cortada de golpe: la base a medias y el diario de SQLite que va con ella. */
const RESTO_EN_DESTINO = /^\.faro\.db\.parcial(-journal)?$/
/** Una base a medias que alguien ha tocado hace menos de esto puede ser de otra copia que está escribiendo ahí. */
const EN_MARCHA_MS = 60_000
/** Sitio de más sobre lo que ocupan la base y los instaladores: los diarios de SQLite, el secreto y las llaves. */
const HOLGURA = 1 << 20

export async function hacerCopia(ctx: Ctx, destino: string, o: { conFicheros?: boolean } = {}): Promise<Copia> {
  prepararDestino(destino)
  // Se trabaja en un temporal de la carpeta de datos (donde la privada ya vive) y a la carpeta de destino solo llega
  // la base sin ella: una copia cortada de golpe (un SIGKILL, sin catch que la recoja) no deja la llave en la copia.
  // Lo que deje una copia así se recoge en la siguiente y en la limpieza del Faro (al arrancar y cada hora); una de
  // menos de una hora puede ser otra copia en marcha.
  recogerRestos(ctx.config.datos)
  const origen = join(ctx.config.datos, 'ficheros')
  const conFicheros = o.conFicheros !== false && existsSync(origen)
  comprobarSitio(ctx.config.datos, destino, ocupaBase(ctx.db), conFicheros ? ocupanFicheros(origen) : 0)
  // Si falla, se quita lo que puso (y la carpeta, si la creó): una carpeta a medias, o vacía, con nombre de copia la
  // contaría como copia quien cuente carpetas, como la retención de cada noche. Solo lo suyo: lo que ya estaba no se toca.
  const nueva = !existsSync(destino)
  const puesto: string[] = []
  mkdirSync(destino, { recursive: true, mode: 0o700 })
  try {
    chmodSync(destino, 0o700)
    return await copiar(ctx, destino, conFicheros ? origen : null, puesto)
  } catch (e) {
    for (const p of puesto.reverse()) rmSync(p, { recursive: true, force: true })
    if (nueva) try { rmdirSync(destino) } catch { /* algo más entró ahí: eso no es de la copia */ }
    throw e
  }
}

/** La copia en sí. Cada cosa que pone en el destino la apunta en `puesto`, para quitarla si falla. */
async function copiar(ctx: Ctx, destino: string, origen: string | null, puesto: string[]): Promise<Copia> {
  const base = join(destino, 'faro.db')
  const temporal = join(ctx.config.datos, `.copia-${process.pid}-${randomBytes(6).toString('hex')}.db`)
  const llegando = join(destino, PARCIAL)
  /** Cada nombre del destino se crea solo si no existe, y solo entonces se apunta: si ya existe, es de otra copia que
   *  escribe en la misma carpeta a la vez, y esta para sin pisarlo ni quitarlo. Los ficheros nacen 0600. */
  const reservar = (ruta: string, crear = () => writeFileSync(ruta, '', { mode: 0o600, flag: 'wx' })) => {
    try { crear() } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      throw new Error(`En ${destino} ha entrado otra copia a la vez que esta (ya existe «${basename(ruta)}»): esta para y no toca lo de la otra. Para otra copia, elige otra carpeta.`)
    }
    puesto.push(ruta)
  }
  try {
    // El temporal lleva la privada: nace 0600 antes de que entre nada, sea cual sea la umask y aunque la carpeta de
    // datos no sea 0700. SQLite no cambia el modo de un fichero que ya existe, y sus diarios copian el de la base.
    writeFileSync(temporal, '', { mode: 0o600, flag: 'wx' })
    await backup(ctx.db, temporal)
    const sola = new DatabaseSync(temporal)
    try {
      // La copia sale en modo WAL, como la base: se pasa a un solo fichero (sin -wal ni -shm al lado) para llevarla
      // entera.
      sola.exec('pragma journal_mode = delete')
      // Fuera la privada de los tokens (secure_delete: sus bytes no se quedan ni en el temporal). Las llaves quedan
      // retiradas: el Faro restaurado no encuentra ninguna con la que firmar y hace otra.
      sola.exec('pragma secure_delete = on')
      sola.prepare(`update llaves_jwt set privada = '', retirada_en = coalesce(retirada_en, ?)`).run(ctx.ahora())
      // Y de aquí, compactada, derecha al destino (VACUUM INTO): lo grueso se escribe allí y no en la carpeta de datos,
      // y como solo lleva lo vivo del temporal ya limpio, la privada no llega ni en páginas libres, tampoco a medias.
      // Nace 0600: SQLite no cambia el modo de un fichero que ya existe, y su diario copia el de la base.
      reservar(llegando)
      puesto.push(`${llegando}-journal`)
      sola.prepare('vacuum into ?').run(llegando)
    } finally {
      sola.close()
    }
    // VACUUM INTO no llama a fsync: sin esto, un corte de luz justo después puede dejar una faro.db a medias que parece
    // buena (el nombre ya cambió y los bytes aún no estaban en el disco).
    aDisco(llegando)
    // El nombre faro.db se aparta antes (rename pisaría el de otra copia) y la base entra sobre el suyo, de golpe.
    reservar(base)
    renameSync(llegando, base)
    // Y el nombre a medias ya no es de esta: otra copia puede estar usándolo ya.
    puesto.splice(puesto.indexOf(llegando), 2)
  } finally {
    for (const f of ['', '-journal', '-wal', '-shm']) rmSync(`${temporal}${f}`, { force: true })
  }
  const secreto = join(destino, 'secreto')
  reservar(secreto)
  escribirADisco(secreto, `${ctx.secreto}\n`)
  // Las llaves de versiones, de donde las lee el Faro: si FARO_LLAVES_VERSIONES las pone en otro sitio, unas que
  // queden en la carpeta de datos ya no son las suyas (quizá una que se quitó) y no viajan. En la copia, con el nombre
  // de siempre: restaurar es dejarlas en la carpeta de datos, donde las busca un Faro sin FARO_LLAVES_VERSIONES.
  let llavesVersiones = 0
  if (existsSync(ctx.config.rutaLlavesVersiones)) {
    const pem = readFileSync(ctx.config.rutaLlavesVersiones, 'utf8')
    llavesVersiones = leerPems(pem).length
    const copiaPem = join(destino, 'llaves-versiones.pem')
    reservar(copiaPem)
    escribirADisco(copiaPem, pem)
  }

  let ficheros = 0
  if (origen) {
    // Los instaladores se guardan por su sha512 y no cambian nunca: copiarlos es copiar, sin fotos ni bloqueos.
    const copiaFicheros = join(destino, 'ficheros')
    reservar(copiaFicheros, () => mkdirSync(copiaFicheros, { mode: 0o700 }))
    chmodSync(copiaFicheros, 0o700)
    for (const e of readdirSync(origen, { withFileTypes: true })) {
      if (!e.isFile()) continue
      copyFileSync(join(origen, e.name), join(copiaFicheros, e.name))
      aDisco(join(copiaFicheros, e.name))
      ficheros++
    }
    aDisco(copiaFicheros, { carpeta: true })
  }

  // La prueba: la copia se abre sola, está entera y dice lo mismo que la base de la que salió.
  const copia = new DatabaseSync(base, { readOnly: true })
  let resumen: Copia
  try {
    const integridad = copia.prepare('pragma integrity_check').get() as { integrity_check: string }
    if (integridad.integrity_check !== 'ok') throw new Error(`La copia no está entera: ${integridad.integrity_check}`)
    const cuenta = (t: string) => (copia.prepare(`select count(*) as n from ${t}`).get() as { n: number }).n
    resumen = {
      carpeta: destino,
      usuarios: cuenta('usuarios'),
      versiones: cuenta('versiones'),
      ficheros,
      llavesVersiones,
      esquema: (copia.prepare('select version from esquema').get() as { version: number }).version,
      sha256: createHash('sha256').update(readFileSync(base)).digest('hex'),
    }
  } finally {
    copia.close()
  }
  // copia.json es la marca de copia entera: llega cuando lo demás, nombres incluidos, ya está en el disco. Y luego su
  // nombre.
  aDisco(destino, { carpeta: true })
  const marca = join(destino, 'copia.json')
  reservar(marca)
  escribirADisco(marca, `${JSON.stringify({ ...resumen, hecha: new Date(ctx.ahora()).toISOString(), faro: ctx.config.url }, null, 2)}\n`)
  aDisco(destino, { carpeta: true })
  return resumen
}

/** La carpeta de destino tiene que estar vacía: la copia no pisa nada. Lo único que recoge es lo que deja ahí una copia
 *  cortada de golpe (la base a medias, que no lleva la privada), si es todo lo que hay y nadie lo toca desde hace un
 *  minuto: si lo tocan, puede ser de otra copia que está escribiendo en esa carpeta. */
function prepararDestino(destino: string) {
  const dentro = existsSync(destino) ? readdirSync(destino) : []
  if (!dentro.length) return
  if (!dentro.every((n) => RESTO_EN_DESTINO.test(n))) throw new Error(`${destino} no está vacía: la copia no pisa nada.`)
  if (dentro.some((n) => Date.now() - statSync(join(destino, n)).mtimeMs < EN_MARCHA_MS)) {
    throw new Error(`En ${destino} hay una base a medias (${PARCIAL}) que se ha tocado hace menos de un minuto: puede ser de otra copia que está escribiendo ahí. Si no hay ninguna, vuelve a lanzarla dentro de un minuto (la recoge sola) o elige otra carpeta.`)
  }
  for (const n of dentro) rmSync(join(destino, n), { force: true })
}

/** Lo que ocupa la base tal como la escribe la copia en línea: todas sus páginas, también las libres. */
function ocupaBase(db: Base): number {
  const pragma = (p: string) => Number(Object.values(db.prepare(`pragma ${p}`).get() ?? {})[0] ?? 0)
  return pragma('page_count') * pragma('page_size')
}

const ocupanFicheros = (carpeta: string) =>
  readdirSync(carpeta, { withFileTypes: true }).reduce((s, e) => s + (e.isFile() ? statSync(join(carpeta, e.name)).size : 0), 0)

/** La carpeta más cercana que ya existe (el destino aún no, quizá): es la que dice en qué disco va a caer. */
const existente = (ruta: string): string => existsSync(ruta) || dirname(ruta) === ruta ? ruta : existente(dirname(ruta))

/** Antes de escribir nada, que quepa: en la carpeta de datos, la base (el temporal); en el destino, la base y los
 *  instaladores. En el mismo disco, a la vez: el temporal y la copia conviven hasta que la copia está hecha, y los
 *  instaladores llegan cuando el temporal ya no está. */
function comprobarSitio(datos: string, destino: string, base: number, instaladores: number) {
  const disco = existente(destino)
  const libre = (ruta: string) => { const s = statfsSync(ruta); return s.bavail * s.bsize }
  const queOcupa = `la base ocupa ${tamano(base)}${instaladores ? ` y los instaladores, ${tamano(instaladores)}` : ''}`
  if (statSync(datos).dev === statSync(disco).dev) {
    const hace = base + Math.max(base, instaladores) + HOLGURA, queda = libre(disco)
    if (queda < hace) throw new Error(`No hay sitio para la copia: ${destino} está en el mismo disco que la carpeta de datos (${datos}), y ahí hacen falta ${tamano(hace)} libres (${queOcupa}; la base se prepara al lado antes de llevarla) y quedan ${tamano(queda)}. Mejor cópiala a otro disco, o haz sitio.`)
    return
  }
  const enDatos = base + HOLGURA, quedanDatos = libre(datos)
  if (quedanDatos < enDatos) throw new Error(`No hay sitio para preparar la copia en la carpeta de datos (${datos}): hacen falta ${tamano(enDatos)} libres (la base ocupa ${tamano(base)} y se prepara ahí antes de llevarla) y quedan ${tamano(quedanDatos)}. Haz sitio ahí y vuelve a lanzarla.`)
  const enDestino = base + instaladores + HOLGURA, quedanDestino = libre(disco)
  if (quedanDestino < enDestino) throw new Error(`No hay sitio para la copia en ${destino}: hacen falta ${tamano(enDestino)} libres (${queOcupa}) y quedan ${tamano(quedanDestino)}. Haz sitio o elige otra carpeta${instaladores ? '; los instaladores se pueden copiar aparte (--sin-ficheros)' : ''}.`)
}

/** Los temporales de copias que se cortaron de golpe (llevan la privada): fuera los de más de una hora. Dice cuántos
 *  ficheros recogió. */
export function recogerRestos(datos: string): number {
  let recogidos = 0
  for (const n of readdirSync(datos)) {
    if (!/^\.copia-[\w-]+\.db(-journal|-wal|-shm)?$/.test(n)) continue
    const ruta = join(datos, n)
    try {
      if (Date.now() - statSync(ruta).mtimeMs > 3_600_000) { rmSync(ruta, { force: true }); recogidos++ }
    } catch { /* otra copia la acaba de borrar */ }
  }
  return recogidos
}
