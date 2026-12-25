// La red de errores del proceso principal.
//
// Sin ella, Electron convierte cualquier excepción sin atender en un diálogo modal («A JavaScript error occurred in
// the main process») que bloquea el bucle principal: la ventana se queda en blanco o congelada hasta que alguien pulsa
// «Ok», y lo único que queda es una pila en una caja que nadie puede copiar. El 7-nov-2026 la prueba de humo encontró
// así un fallo real (el Python del cerebro no estaba y nadie oía el 'error' de spawn).
//
// Con ella, el error se escribe en la consola con una marca fija (la prueba de humo la busca) y en
// <datos de Esme>/registro/errores.log, con los secretos tapados, y la app sigue en pie: es lo mismo que hacía
// Electron (seguir tras el diálogo), pero sin congelarse y dejando rastro para quien prueba Esme.
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

export const MARCA = '[esme] error sin atender en el proceso principal'
const TOPE_BYTES = 1024 * 1024

// Lo que tiene pinta de secreto no llega nunca a un registro (regla de la casa: los secretos se redactan).
const SECRETOS: [RegExp, string][] = [
  [/\b(sk|pk|rk|sess)-[A-Za-z0-9_-]{12,}/g, '$1-«oculto»'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer «oculto»'],
  [/\b(token|key|secret|password|clave|contrase(?:ñ|n)a)(["']?\s*[=:]\s*["']?)[^\s"'&,;]+/gi, '$1$2«oculto»'],
  [/\b[A-Fa-f0-9]{40,}\b/g, '«oculto»'],
  [/\bAIza[A-Za-z0-9_-]{20,}/g, '«oculto»'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '«oculto»'],
  [/(?<!\d)\d{3,15}:[A-Za-z0-9_-]{30,80}/g, '«oculto»'],   // el token de un bot de Telegram (mensajeria/), que va en la URL
]
export const tapar = (texto: string): string => SECRETOS.reduce((t, [re, por]) => t.replace(re, por), texto)

const describir = (e: unknown): string =>
  e instanceof Error ? (e.stack ?? `${e.name}: ${e.message}`) : typeof e === 'string' ? e : (() => { try { return JSON.stringify(e) } catch { return String(e) } })()

/** Escribe una línea en el registro de errores, rotándolo al pasar de 1 MiB. Nunca lanza: está para cuando algo ya falló. */
export function anotarEn(carpeta: string, ahora: () => Date = () => new Date()) {
  return (texto: string) => {
    try {
      mkdirSync(carpeta, { recursive: true })
      const fichero = join(carpeta, 'errores.log')
      try { if (statSync(fichero).size > TOPE_BYTES) renameSync(fichero, `${fichero}.1`) } catch {}
      appendFileSync(fichero, `${ahora().toISOString()} ${texto}\n`)
    } catch {}
  }
}

type Proceso = { on(evento: 'uncaughtException' | 'unhandledRejection', oyente: (e: unknown) => void): unknown }

/** Instala la red: lo sin atender se cuenta (consola y registro, sin secretos) en vez de congelar la app. `anotar`
 *  recibe también el error tal cual y su clase, para el informe de fallos (que lo limpia a su manera: fallos/nucleo.ts). */
export function instalarRedDeErrores(proceso: Proceso, anotar: (texto: string, e: unknown, clase: 'excepcion' | 'promesa') => void, consola: Pick<Console, 'error'> = console) {
  const contar = (tipo: string, clase: 'excepcion' | 'promesa') => (e: unknown) => {
    const texto = tapar(`${MARCA} (${tipo}): ${describir(e)}`)
    try { consola.error(texto) } catch {}
    anotar(texto.replace(/\n/g, '\n    '), e, clase)
  }
  proceso.on('uncaughtException', contar('excepción', 'excepcion'))
  proceso.on('unhandledRejection', contar('promesa rechazada', 'promesa'))
}
