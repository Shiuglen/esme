// La base del Faro: un fichero SQLite (node:sqlite, sin módulos nativos). WAL para que leer no espere a escribir,
// claves foráneas encendidas y migraciones al abrir. Unas pocas ayudas para no repetir prepare/get/all.
// secure_delete: lo que se borra o se cambia se escribe con ceros, no se queda en páginas libres (la privada de una
// llave de tokens retirada, sobre todo). Medido con el trabajo típico del Faro (sesiones, refrescos que rotan, registro y
// limpieza; 21.000 escrituras): un 4 % más, unos 3 µs por escritura.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { MIGRACIONES } from './esquema.ts'

export type Base = DatabaseSync
type Valor = SQLInputValue

export function abrirBase(ruta: string): Base {
  const db = new DatabaseSync(ruta)
  db.exec('pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000; pragma synchronous = normal; pragma secure_delete = on;')
  migrar(db)
  return db
}

export function migrar(db: Base) {
  db.exec('create table if not exists esquema (version integer not null)')
  const fila = db.prepare('select version from esquema').get() as { version: number } | undefined
  let v = fila?.version ?? 0
  if (!fila) db.prepare('insert into esquema (version) values (0)').run()
  for (; v < MIGRACIONES.length; v++) {
    enTransaccion(db, () => {
      db.exec(MIGRACIONES[v])
      db.prepare('update esquema set version = ?').run(v + 1)
    })
  }
}

export const uno = <T>(db: Base, sql: string, ...p: Valor[]) => db.prepare(sql).get(...p) as T | undefined
export const todos = <T>(db: Base, sql: string, ...p: Valor[]) => db.prepare(sql).all(...p) as T[]
export const ejecutar = (db: Base, sql: string, ...p: Valor[]) => db.prepare(sql).run(...p)

const abiertas = new WeakMap<Base, number>()

/** Todo o nada. BEGIN IMMEDIATE: quien escribe coge el turno al empezar, no a mitad (sin choques de lectura→escritura).
 *  Dentro de otra transacción, se suma a ella (SQLite no anida BEGIN). */
export function enTransaccion<T>(db: Base, fn: () => T): T {
  const n = abiertas.get(db) ?? 0
  if (n > 0) {
    abiertas.set(db, n + 1)
    try { return fn() } finally { abiertas.set(db, n) }
  }
  db.exec('begin immediate')
  abiertas.set(db, 1)
  try {
    const r = fn()
    db.exec('commit')
    return r
  } catch (e) {
    db.exec('rollback')
    throw e
  } finally {
    abiertas.set(db, 0)
  }
}
