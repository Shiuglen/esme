// Escribir de modo que un corte de luz no deje un fichero con su nombre y sin sus bytes. Con la asignación diferida
// (ext4, XFS, btrfs), lo escrito vive unos 30 s en memoria antes de llegar al disco; el fsync de una carpeta deja en
// el disco los nombres de lo que hay dentro, no sus bytes. Por eso cada fichero lleva su fsync, y su carpeta el suyo.
import { closeSync, fsyncSync, openSync, writeFileSync } from 'node:fs'

/** Lleva al disco lo escrito en un fichero, o los nombres de una carpeta. Si el disco falla con el fichero, falla. Una
 *  carpeta no se puede abrir así en todos los sistemas: ahí no hace nada. */
export function aDisco(ruta: string, o: { carpeta?: boolean } = {}) {
  let fd: number
  try { fd = openSync(ruta, 'r') } catch (e) { if (o.carpeta) return; throw e }
  try { fsyncSync(fd) } catch (e) { if (!o.carpeta) throw e } finally { closeSync(fd) }
}

/** Escribe un fichero (0600 si es nuevo) y no vuelve hasta que sus bytes están en el disco. Su nombre llega con el fsync
 *  de la carpeta, que es cosa de quien lo llama. */
export function escribirADisco(ruta: string, texto: string, o: { nuevo?: boolean } = {}) {
  const fd = openSync(ruta, o.nuevo ? 'wx' : 'w', 0o600)
  try {
    writeFileSync(fd, texto)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}
