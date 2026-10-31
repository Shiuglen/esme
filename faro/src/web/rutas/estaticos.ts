// Los estáticos del Faro: una lista cerrada (nada de servir carpetas), leídos una vez y con caché larga. Las fuentes
// y el cliente de WebAuthn salen de sus paquetes de npm: no se copian al repositorio.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { Hono } from 'hono'
import type { Entorno } from '../http.ts'

const aqui = (r: string) => fileURLToPath(new URL(r, import.meta.url))
const paquete = (r: string) => fileURLToPath(new URL(`../../../node_modules/${r}`, import.meta.url))

const LISTA: Record<string, [ruta: string, tipo: string]> = {
  'faro.css': [aqui('../estaticos/faro.css'), 'text/css; charset=utf-8'],
  'faro.js': [aqui('../estaticos/faro.js'), 'text/javascript; charset=utf-8'],
  'hora.js': [aqui('../estaticos/hora.js'), 'text/javascript; charset=utf-8'],
  'senal.svg': [aqui('../estaticos/senal.svg'), 'image/svg+xml'],
  'webauthn.js': [paquete('@simplewebauthn/browser/dist/bundle/index.umd.min.js'), 'text/javascript; charset=utf-8'],
  'fuentes/newsreader.woff2': [paquete('@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2'), 'font/woff2'],
  'fuentes/newsreader-cursiva.woff2': [paquete('@fontsource-variable/newsreader/files/newsreader-latin-wght-italic.woff2'), 'font/woff2'],
  'fuentes/instrument-sans.woff2': [paquete('@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2'), 'font/woff2'],
}

export function rutasEstaticos() {
  const r = new Hono<Entorno>()
  const cache = new Map<string, { cuerpo: Buffer; etag: string }>()
  const leer = (nombre: string) => {
    let f = cache.get(nombre)
    if (!f) {
      const cuerpo = readFileSync(LISTA[nombre][0])
      f = { cuerpo, etag: `"${createHash('sha256').update(cuerpo).digest('hex').slice(0, 20)}"` }
      cache.set(nombre, f)
    }
    return f
  }
  r.get('/estaticos/:nombre{.+}', (c) => {
    const nombre = c.req.param('nombre')
    if (!Object.hasOwn(LISTA, nombre)) return c.text('No existe.', 404)
    const f = leer(nombre)
    // Las fuentes no cambian nunca; el CSS y el JS, con cada versión del Faro (una hora y revalidar con su ETag).
    const cacheControl = nombre.startsWith('fuentes/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600, must-revalidate'
    if (c.req.header('if-none-match') === f.etag) return c.body(null, 304, { etag: f.etag, 'cache-control': cacheControl })
    return c.body(new Uint8Array(f.cuerpo), 200, { 'content-type': LISTA[nombre][1], etag: f.etag, 'cache-control': cacheControl })
  })
  return r
}
