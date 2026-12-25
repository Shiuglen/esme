// Dónde viven los instaladores: por su contenido (el nombre del fichero es su sha512). Así la misma versión ascendida
// de beta a estable no se sube dos veces, y un fichero no puede cambiar sin cambiar de nombre. Se escribe primero en
// una carpeta temporal y solo se mueve a su sitio si el sha512 y el tamaño son los del manifiesto firmado.
// Un instalador puede llegar entero o a trozos (una línea lenta no acaba 300 MB en una sola petición): los trozos se
// van sumando en esa misma carpeta temporal, en orden, y con el último se comprueba el fichero entero.
import { createHash } from 'node:crypto'
import { chmodSync, createReadStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, truncateSync } from 'node:fs'
import { createWriteStream } from 'node:fs'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export type Almacen = {
  tiene(sha512: string): boolean
  guardar(cuerpo: ReadableStream<Uint8Array> | Readable, esperado: { sha512: string; tamano: number }): Promise<{ ok: true } | { ok: false; motivo: string }>
  /** Por dónde va la subida a trozos de ese fichero: cuántos bytes hay ya (0 si no hay ninguna). */
  llevados(sha512: string): number
  /** Suma un trozo a la subida de ese fichero, solo si empieza justo donde se quedó (`choque` si no, o si otro trozo
   *  del mismo fichero se está escribiendo). Un trozo que llega cortado o de más no cuenta. Con el último se comprueba
   *  el sha512 del fichero entero: si es el firmado, se guarda; si no, se tira todo y hay que empezar de nuevo. */
  trozo(cuerpo: ReadableStream<Uint8Array> | Readable, esperado: { sha512: string; tamano: number }, rango: { inicio: number; fin: number }): Promise<
    { ok: true; llevados: number; completo: boolean } | { ok: false; motivo: string; llevados: number; choque: boolean }>
  /** Borra las subidas que nadie toca desde `antes` (se cortaron y no se retomaron). Devuelve cuántas. */
  caducar(antes: number): number
  /** Un trozo (o todo) del fichero, para servirlo. */
  leer(sha512: string, rango?: { inicio: number; fin: number }): Readable
  tamano(sha512: string): number
  /** El SHA-256 en hexadecimal del fichero guardado: es lo que sale en las herramientas de cada sistema
   *  (`sha256sum`, `shasum -a 256`, `Get-FileHash`) para quien quiera comprobar a mano lo que ha bajado. */
  sha256(sha512: string): Promise<string>
}

const nombre = (sha512: string) => Buffer.from(sha512, 'base64').toString('hex')
const deWeb = (cuerpo: ReadableStream<Uint8Array> | Readable) => cuerpo instanceof Readable ? cuerpo : Readable.fromWeb(cuerpo as import('node:stream/web').ReadableStream<Uint8Array>)
const pesa = (ruta: string) => { try { return statSync(ruta).size } catch { return 0 } }

export function almacenDisco(carpeta: string): Almacen {
  const ficheros = join(carpeta, 'ficheros'), temporal = join(carpeta, 'subiendo')
  // Solo el Faro las lee: sin depender de la umask de quien lo arranque (un contenedor puede venir con 0000).
  for (const d of [ficheros, temporal]) { mkdirSync(d, { recursive: true, mode: 0o700 }); chmodSync(d, 0o700) }
  const ruta = (sha512: string) => join(ficheros, nombre(sha512))
  // La subida a trozos de un fichero: una sola por contenido, la empiece quien la empiece.
  const parcial = (sha512: string) => join(temporal, `${nombre(sha512)}.parcial`)
  // Las que tienen un trozo escribiéndose ahora mismo: dos a la vez sobre el mismo fichero lo mezclarían.
  const escribiendo = new Set<string>()
  return {
    tiene: (sha512) => existsSync(ruta(sha512)),
    tamano: (sha512) => statSync(ruta(sha512)).size,
    leer: (sha512, rango) => createReadStream(ruta(sha512), rango ? { start: rango.inicio, end: rango.fin } : undefined),
    async sha256(sha512) {
      const hash = createHash('sha256')
      for await (const trozo of createReadStream(ruta(sha512))) hash.update(trozo as Buffer)
      return hash.digest('hex')
    },
    async guardar(cuerpo, esperado) {
      const tmp = join(temporal, `${nombre(esperado.sha512).slice(0, 32)}-${process.pid}-${Date.now()}`)
      const hash = createHash('sha512')
      let llevados = 0
      const contar = new Transform({
        transform(trozo: Buffer, _c, hecho) {
          llevados += trozo.length
          if (llevados > esperado.tamano) return hecho(new Error('el fichero es más grande de lo que dice el manifiesto'))
          hash.update(trozo)
          hecho(null, trozo)
        },
      })
      try {
        await pipeline(deWeb(cuerpo), contar, createWriteStream(tmp, { mode: 0o600 }))
      } catch (e) {
        rmSync(tmp, { force: true })
        return { ok: false, motivo: e instanceof Error ? e.message : String(e) }
      }
      if (llevados !== esperado.tamano) { rmSync(tmp, { force: true }); return { ok: false, motivo: `llegaron ${llevados} bytes y el manifiesto dice ${esperado.tamano}` } }
      if (hash.digest('base64') !== esperado.sha512) { rmSync(tmp, { force: true }); return { ok: false, motivo: 'el sha512 no es el del manifiesto firmado' } }
      renameSync(tmp, ruta(esperado.sha512))
      // Lo que hubiera a medias de este mismo fichero ya no hace falta.
      if (!escribiendo.has(parcial(esperado.sha512))) rmSync(parcial(esperado.sha512), { force: true })
      return { ok: true }
    },
    llevados: (sha512) => pesa(parcial(sha512)),
    async trozo(cuerpo, esperado, rango) {
      const p = parcial(esperado.sha512)
      if (escribiendo.has(p)) return { ok: false, choque: true, llevados: pesa(p), motivo: 'otro trozo de ese fichero se está escribiendo ahora' }
      escribiendo.add(p)
      try {
        const antes = pesa(p)
        if (rango.inicio !== antes) return { ok: false, choque: true, llevados: antes, motivo: `ese trozo empieza en el byte ${rango.inicio} y la subida va por el ${antes}` }
        const largo = rango.fin - rango.inicio + 1
        if (largo < 1 || rango.fin >= esperado.tamano) return { ok: false, choque: false, llevados: antes, motivo: 'el trozo se sale del fichero del manifiesto' }
        // Si el trozo no llega entero y justo, el fichero vuelve a donde estaba: lo que hay son trozos enteros (tras un
        // apagón puede quedar uno a medias; quien sube sigue desde ahí y el sha512 del final dice si valió).
        const deshacer = () => { if (antes) truncateSync(p, antes); else rmSync(p, { force: true }) }
        let llegados = 0
        const contar = new Transform({
          transform(t: Buffer, _c, hecho) {
            llegados += t.length
            hecho(llegados > largo ? new Error('el trozo es más grande de lo que dice') : null, t)
          },
        })
        try {
          await pipeline(deWeb(cuerpo), contar, createWriteStream(p, { flags: 'a', mode: 0o600 }))
        } catch (e) {
          deshacer()
          return { ok: false, choque: false, llevados: antes, motivo: e instanceof Error ? e.message : String(e) }
        }
        if (llegados !== largo) { deshacer(); return { ok: false, choque: false, llevados: antes, motivo: `del trozo llegaron ${llegados} bytes y dice ${largo}` } }
        const llevados = antes + largo
        if (llevados < esperado.tamano) return { ok: true, llevados, completo: false }
        // El último: lo que hay en disco tiene que ser, entero, el fichero firmado. Se lee del disco (y no de una
        // cuenta en memoria) para que valga también si el Faro se reinició entre un trozo y otro.
        const hash = createHash('sha512')
        for await (const t of createReadStream(p)) hash.update(t as Buffer)
        if (hash.digest('base64') !== esperado.sha512) { rmSync(p, { force: true }); return { ok: false, choque: false, llevados: 0, motivo: 'el sha512 no es el del manifiesto firmado' } }
        renameSync(p, ruta(esperado.sha512))
        return { ok: true, llevados, completo: true }
      } finally { escribiendo.delete(p) }
    },
    caducar(antes) {
      let borradas = 0
      for (const n of readdirSync(temporal)) {
        const r = join(temporal, n)
        if (escribiendo.has(r)) continue
        try { if (statSync(r).mtimeMs < antes) { rmSync(r, { force: true }); borradas++ } } catch { /* otro la terminó o la borró mientras tanto */ }
      }
      return borradas
    },
  }
}
