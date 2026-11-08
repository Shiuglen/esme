// El Faro montado: el contexto (base, secreto, cartero, almacén) y la aplicación HTTP con sus capas en orden —
// cabeceras de seguridad, tope de cuerpo, origen de los formularios, quién eres— y sus rutas.
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Config } from './config.ts'
import type { Ctx } from './contexto.ts'
import { carteroConsola, carteroSmtp, type Cartero } from './cuentas/cartero.ts'
import { abrirBase, type Base } from './db/base.ts'
import { secreto as nuevoSecreto } from './nucleo/azar.ts'
import { aDisco, escribirADisco } from './nucleo/disco.ts'
import { Limitador } from './nucleo/limites.ts'
import { almacenDisco, type Almacen } from './versiones/almacen.ts'
import { cabeceras, quienEres, soloMismoOrigen, type Entorno } from './web/http.ts'
import { anotarModoSeguro } from './web/modo-seguro.ts'
import { rutasApi } from './web/rutas/api.ts'
import { rutasAutorizar } from './web/rutas/autorizar.ts'
import { rutasConectar } from './web/rutas/conectar.ts'
import { rutasCuenta } from './web/rutas/cuenta.ts'
import { rutasDescargas } from './web/rutas/descargas.ts'
import { rutasEntrar } from './web/rutas/entrar.ts'
import { rutasPanel } from './web/rutas/panel.ts'
import { rutasEstaticos } from './web/rutas/estaticos.ts'
import { inicio } from './web/vistas/inicio.ts'
import { mensaje } from './web/vistas/entrar.ts'

/** Lo que tiene, como poco, un secreto que vale: el que se crea tiene 64 caracteres (48 bytes de azar en base64url). */
const SECRETO_MINIMO = 32

/** El secreto del servidor: se crea una vez (0600) y no sale nunca de la carpeta de datos. Se escribe aparte y llega al
 *  disco antes de tener su nombre: un corte de luz no deja un secreto vacío. Uno vacío o corto (lo que deja un corte en
 *  un fichero que no llegó al disco, o una copia que no llegó entera) no se acepta ni se cambia por otro: con la cadena
 *  vacía de llave, quien se lleve la base saca los códigos probando, y cambiarlo escondería que algo salió mal. */
function leerSecreto(datos: string): string {
  const ruta = join(datos, 'secreto')
  if (!existsSync(ruta)) {
    const nuevo = join(datos, `.secreto-${process.pid}-${randomBytes(6).toString('hex')}`)
    try {
      escribirADisco(nuevo, nuevoSecreto(48), { nuevo: true })
      renameSync(nuevo, ruta)
    } finally {
      rmSync(nuevo, { force: true })
    }
    aDisco(datos, { carpeta: true })
  }
  const s = readFileSync(ruta, 'utf8').trim()
  if (s.length < SECRETO_MINIMO) {
    throw new Error(`El secreto del servidor (${ruta}) ${s ? `es demasiado corto (${s.length} caracteres; hacen falta al menos ${SECRETO_MINIMO})` : 'está vacío'}. `
      + 'Si viene de una copia, esa copia no lo guardó entero: usa el de otra copia. Si no hay ninguna, bórralo y el Faro hará '
      + 'otro al arrancar (los códigos cortos que estén por usar, los de entrar, conectar una Esme o cambiar el correo, dejarán de valer).')
  }
  return s
}

export function crearContexto(config: Config, o: { db?: Base; cartero?: Cartero; almacen?: Almacen; ahora?: () => number; fetch?: typeof fetch; secreto?: string } = {}): Ctx {
  if (!o.db || !o.almacen || !o.secreto) mkdirSync(config.datos, { recursive: true, mode: 0o700 })
  // El secreto antes que la base: si no vale, el Faro no arranca, y no deja la base abierta.
  const secreto = o.secreto ?? leerSecreto(config.datos)
  const rutaBase = join(config.datos, 'faro.db')
  const db = o.db ?? abrirBase(rutaBase)
  if (!o.db) for (const f of [rutaBase, `${rutaBase}-wal`, `${rutaBase}-shm`]) if (existsSync(f)) chmodSync(f, 0o600)
  return {
    db, config, ahora: o.ahora ?? Date.now, secreto,
    cartero: o.cartero ?? (config.correo.modo === 'smtp' ? carteroSmtp(config.correo.url, config.correo.remitente) : carteroConsola()),
    limites: new Limitador(), almacen: o.almacen ?? almacenDisco(config.datos), fetch: o.fetch ?? globalThis.fetch,
  }
}

/** La ruta para el registro de errores, sin el token que lleva una invitación (`/invitacion/<token>`): quien lee el
 * registro (el journal, `docker logs`) no puede entrar con él. La dirección completa (con «?») ya no se apunta. */
export const rutaSinTokens = (ruta: string) => ruta.replace(/^\/invitacion\/[^/]*/, '/invitacion/oculto')

export function crearApp(ctx: Ctx) {
  const app = new Hono<Entorno>()
  app.use('*', cabeceras(ctx))
  // Las subidas de instaladores van en streaming y las acota su tamaño firmado; lo demás, 256 KB como mucho.
  app.use('*', async (c, next) => (c.req.method === 'PUT' && c.req.path.startsWith('/v1/versiones/') ? next()
    : bodyLimit({ maxSize: 256 * 1024, onError: (c2) => c2.json({ error: 'demasiado_grande', mensaje: 'La petición es demasiado grande.' }, 413) })(c, next)))
  app.route('/', rutasEstaticos())
  app.route('/', rutasApi(ctx))
  // De aquí para abajo, la web: formularios del propio Faro y la sesión por cookie.
  app.use('*', soloMismoOrigen(ctx))
  app.use('*', quienEres(ctx))
  app.get('/', (c) => c.html(inicio({ usuario: c.get('yo')?.usuario ?? null, establePublico: ctx.config.establePublico, google: !!ctx.config.google, apple: !!ctx.config.apple, github: !!ctx.config.github, passkeys: ctx.config.passkeys })))
  // Volver al modo seguro (bien o mal) queda en el registro.
  app.use('/reautenticar/passkey', anotarModoSeguro(ctx, 'passkey'))
  app.use('/reautenticar/codigo', anotarModoSeguro(ctx, 'codigo'))
  app.route('/', rutasEntrar(ctx))
  app.route('/', rutasCuenta(ctx))
  app.route('/', rutasConectar(ctx))
  app.route('/', rutasAutorizar(ctx))
  app.route('/', rutasDescargas(ctx))
  app.route('/', rutasPanel(ctx))
  app.notFound((c) => c.req.path.startsWith('/v1/') ? c.json({ error: 'no_existe', mensaje: 'Esa ruta no existe.' }, 404)
    : c.html(mensaje({ titulo: 'No está aquí', antes: 'Error 404', texto: 'Esa página no existe.', boton: { texto: 'Ir al inicio', url: '/' }, usuario: c.get('yo')?.usuario }), 404))
  app.onError((e, c) => {
    console.error(`[faro] error en ${c.req.method} ${rutaSinTokens(c.req.path)}: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
    return c.req.path.startsWith('/v1/') ? c.json({ error: 'interno', mensaje: 'Algo ha fallado en el Faro.' }, 500)
      : c.html(mensaje({ titulo: 'Algo ha fallado', antes: 'Error', texto: 'Algo ha fallado en el Faro. Vuelve a intentarlo en un momento.', tipo: 'mal' }), 500)
  })
  return app
}

export const requerir = createRequire(import.meta.url)
