// Dónde viven los instaladores: por su contenido (el nombre del fichero es su sha512). Así la misma versión ascendida
// de beta a estable no se sube dos veces, y un fichero no puede cambiar sin cambiar de nombre. Se escribe primero en
// una carpeta temporal y solo se mueve a su sitio si el sha512 y el tamaño son los del manifiesto firmado.
import { createHash } from 'node:crypto'
import { chmodSync, createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { createWriteStream } from 'node:fs'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export type Almacen = {
  tiene(sha512: string): boolean
  guardar(cuerpo: ReadableStream<Uint8Array> | Readable, esperado: { sha512: string; tamano: number }): Promise<{ ok: true } | { ok: false; motivo: string }>
  /** Un trozo (o todo) del fichero, para servirlo. */
  leer(sha512: string, rango?: { inicio: number; fin: number }): Readable
  tamano(sha512: string): number
  /** El SHA-256 en hexadecimal del fichero guardado: es lo que sale en las herramientas de cada sistema
   *  (`sha256sum`, `shasum -a 256`, `Get-FileHash`) para quien quiera comprobar a mano lo que ha bajado. */
  sha256(sha512: string): Promise<string>
}

const nombre = (sha512: string) => Buffer.from(sha512, 'base64').toString('hex')

export function almacenDisco(carpeta: string): Almacen {
  const ficheros = join(carpeta, 'ficheros'), temporal = join(carpeta, 'subiendo')
  // Solo el Faro las lee: sin depender de la umask de quien lo arranque (un contenedor puede venir con 0000).
  for (const d of [ficheros, temporal]) { mkdirSync(d, { recursive: true, mode: 0o700 }); chmodSync(d, 0o700) }
  const ruta = (sha512: string) => join(ficheros, nombre(sha512))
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
        const origen = cuerpo instanceof Readable ? cuerpo : Readable.fromWeb(cuerpo as import('node:stream/web').ReadableStream<Uint8Array>)
        await pipeline(origen, contar, createWriteStream(tmp, { mode: 0o600 }))
      } catch (e) {
        rmSync(tmp, { force: true })
        return { ok: false, motivo: e instanceof Error ? e.message : String(e) }
      }
      if (llevados !== esperado.tamano) { rmSync(tmp, { force: true }); return { ok: false, motivo: `llegaron ${llevados} bytes y el manifiesto dice ${esperado.tamano}` } }
      if (hash.digest('base64') !== esperado.sha512) { rmSync(tmp, { force: true }); return { ok: false, motivo: 'el sha512 no es el del manifiesto firmado' } }
      renameSync(tmp, ruta(esperado.sha512))
      return { ok: true }
    },
  }
}
