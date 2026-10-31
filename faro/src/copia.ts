// La copia de seguridad del Faro, con el servidor en marcha: la base con la copia en línea de SQLite (una foto
// coherente aunque alguien esté entrando en ese momento), el secreto, las llaves de versiones y los instaladores.
// Se comprueba al terminar (integrity_check y que se abre); una copia que no se ha probado no es una copia.
// Contiene el secreto del servidor: se guarda como se guardaría la propia carpeta de datos. La llave privada de los
// tokens no viaja: quien se lleve una copia no puede fabricar tokens, y un Faro restaurado crea otra al arrancar (los
// tokens viven 10 minutos, así que nadie lo nota: la app renueva el suyo con su refresco).
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import type { Ctx } from './contexto.ts'

export type Copia = { carpeta: string; usuarios: number; versiones: number; ficheros: number; esquema: number; sha256: string }

export async function hacerCopia(ctx: Ctx, destino: string, o: { conFicheros?: boolean } = {}): Promise<Copia> {
  if (existsSync(destino) && readdirSync(destino).length) throw new Error(`${destino} no está vacía: la copia no pisa nada.`)
  mkdirSync(destino, { recursive: true, mode: 0o700 })
  chmodSync(destino, 0o700)

  const base = join(destino, 'faro.db')
  await backup(ctx.db, base)
  // La copia sale en modo WAL, como la base: se pasa a un solo fichero (sin -wal ni -shm al lado) para llevarla entera.
  const sola = new DatabaseSync(base)
  sola.exec('pragma journal_mode = delete')
  // Fuera la privada de los tokens, sin dejar sus bytes en páginas libres (secure_delete y vacuum). Las llaves quedan
  // retiradas: el Faro restaurado no encuentra ninguna con la que firmar y hace otra.
  sola.exec('pragma secure_delete = on')
  sola.prepare(`update llaves_jwt set privada = '', retirada_en = coalesce(retirada_en, ?)`).run(ctx.ahora())
  sola.exec('vacuum')
  sola.close()
  chmodSync(base, 0o600)
  writeFileSync(join(destino, 'secreto'), `${ctx.secreto}\n`, { mode: 0o600 })
  const pem = join(ctx.config.datos, 'llaves-versiones.pem')
  if (existsSync(pem)) cpSync(pem, join(destino, 'llaves-versiones.pem'))

  let ficheros = 0
  const origen = join(ctx.config.datos, 'ficheros')
  if (o.conFicheros !== false && existsSync(origen)) {
    // Los instaladores se guardan por su sha512 y no cambian nunca: copiarlos es copiar, sin fotos ni bloqueos.
    cpSync(origen, join(destino, 'ficheros'), { recursive: true })
    chmodSync(join(destino, 'ficheros'), 0o700)
    ficheros = readdirSync(origen).length
  }

  // La prueba: la copia se abre sola, está entera y dice lo mismo que la base de la que salió.
  const copia = new DatabaseSync(base, { readOnly: true })
  try {
    const integridad = copia.prepare('pragma integrity_check').get() as { integrity_check: string }
    if (integridad.integrity_check !== 'ok') throw new Error(`La copia no está entera: ${integridad.integrity_check}`)
    const cuenta = (t: string) => (copia.prepare(`select count(*) as n from ${t}`).get() as { n: number }).n
    const resumen = {
      carpeta: destino,
      usuarios: cuenta('usuarios'),
      versiones: cuenta('versiones'),
      ficheros,
      esquema: (copia.prepare('select version from esquema').get() as { version: number }).version,
      sha256: createHash('sha256').update(readFileSync(base)).digest('hex'),
    }
    writeFileSync(join(destino, 'copia.json'), `${JSON.stringify({ ...resumen, hecha: new Date(ctx.ahora()).toISOString(), faro: ctx.config.url }, null, 2)}\n`, { mode: 0o600 })
    return resumen
  } finally {
    copia.close()
  }
}
