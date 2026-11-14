// La API del Faro para la app (spec, Anexo A) y para publicar versiones. JSON, sin cookies: la app se identifica con
// su token de acceso (JWT EdDSA de 10 minutos) y lo renueva con su refresco, que rota en cada uso.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Ctx } from '../../contexto.ts'
import { activos } from '../../cuentas/proveedores.ts'
import { canjearCodigo, pedirAutorizacion } from '../../cuentas/autorizacion.ts'
import { cartas } from '../../cuentas/cartero.ts'
import { pedirCodigo, sondear } from '../../cuentas/dispositivo.ts'
import { comprobarLlave, type LlaveApi } from '../../cuentas/llaves-api.ts'
import { cerrarSesion, refrescar, type Sesion } from '../../cuentas/sesiones.ts'
import { DURACION_ACCESO_S, emitirAcceso, jwks } from '../../cuentas/tokens.ts'
import { canalesDe, creadores, puedeVer, type Usuario } from '../../cuentas/usuarios.ts'
import { apuntarInstalacion } from '../../cifras/cifras.ts'
import { uno } from '../../db/base.ts'
import { leerInforme, MAXIMO_CUERPO, recibirFallos } from '../../fallos/fallos.ts'
import { sha256 } from '../../nucleo/azar.ts'
import { LIMITES } from '../../nucleo/limites.ts'
import { CANALES_DE, SISTEMAS, type Canal, type Producto, type Sistema } from '../../nucleo/manifiesto.ts'
import { compararSemver, leerSemver } from '../../nucleo/semver.ts'
import { contar } from '../../opiniones/opiniones.ts'
import { SISTEMAS_DE_YML, urlFichero, yml } from '../../versiones/feed.ts'
import { detener, elegir, estadoFichero, ficherosDe, fijarSalida, porIdVersion, recibirFichero, recibirVersion, retirar, versionesDe, type Fichero, type Trozo, type Version } from '../../versiones/versiones.ts'
import { deToken, errorApi, ipAproximada, type Entorno, type Yo } from '../http.ts'
import { servirFichero } from '../servir.ts'
import { fechaTexto, NOMBRE_CANAL } from '../vistas/plantilla.ts'
import { nombreSesion } from '../vistas/cuenta.ts'
import { avisar, json, permitir, porIp } from './comun.ts'

const GRANT_DISPOSITIVO = 'urn:ietf:params:oauth:grant-type:device_code'

export const yoDe = (u: Usuario, s: Sesion) =>
  ({ id: u.id, correo: u.correo, nombre: u.nombre, avatar: u.avatar, papel: u.papel, plan: u.plan, canales: canalesDe(u.papel), sesion: s.id })

/** El cuerpo de una petición de la API: JSON o, como manda OAuth, un formulario. */
async function cuerpo(c: Context): Promise<Record<string, unknown>> {
  const tipo = c.req.header('content-type') ?? ''
  try {
    if (tipo.startsWith('application/json')) {
      const v = await c.req.json()
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
    }
    if (tipo.startsWith('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(await c.req.text()))
  } catch { /* cuerpo roto: vacío */ }
  return {}
}

const errorOAuth = (c: Context, error: string, mensaje: string, http: 400 | 401 | 429 = 400) => c.json({ error, mensaje }, http)
const instalacionValida = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v)
const canalValido = (producto: string, canal: string) => (CANALES_DE as Record<string, readonly string[]>)[producto]?.includes(canal) ?? false

export function rutasApi(ctx: Ctx) {
  const r = new Hono<Entorno>()

  async function tokens(u: Usuario, s: Sesion, refresco: string) {
    return { access_token: await emitirAcceso(ctx, u, s), token_type: 'Bearer', expires_in: DURACION_ACCESO_S, refresh_token: refresco, usuario: yoDe(u, s) }
  }

  // ——— Descubrir ———
  r.get('/.well-known/jwks.json', async (c) => c.json(await jwks(ctx), 200, { 'cache-control': 'public, max-age=300' }))
  r.get('/.well-known/oauth-authorization-server', (c) => c.json({
    issuer: ctx.config.url, token_endpoint: `${ctx.config.url}/v1/token`, device_authorization_endpoint: `${ctx.config.url}/v1/dispositivo/codigo`,
    authorization_endpoint: `${ctx.config.url}/autorizar`, pushed_authorization_request_endpoint: `${ctx.config.url}/v1/autorizar`,
    require_pushed_authorization_requests: true, code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true,
    jwks_uri: `${ctx.config.url}/.well-known/jwks.json`, grant_types_supported: ['authorization_code', GRANT_DISPOSITIVO, 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'], response_types_supported: ['code'], service_documentation: `${ctx.config.url}/`,
  }, 200, { 'cache-control': 'public, max-age=3600' }))
  r.get('/salud', (c) => c.json({ ok: true }))
  // Si Apple pide verificar el dominio para «Entrar con Apple», su fichero se deja en la carpeta de datos y sale aquí.
  r.get('/.well-known/apple-developer-domain-association.txt', (c) => {
    const ruta = join(ctx.config.datos, 'apple-developer-domain-association.txt')
    if (!existsSync(ruta) || statSync(ruta).size > 65_536) return c.text('No existe.', 404)
    return c.text(readFileSync(ruta, 'utf8'), 200, { 'cache-control': 'public, max-age=300' })
  })
  // Lo que la app enseña antes de que entres: cómo se puede entrar aquí y si la cuenta es obligatoria. Público.
  r.get('/v1/faro', (c) => c.json({
    nombre: ctx.config.nombre, cuentaObligatoria: ctx.config.cuentaObligatoria, entradas: [...activos(ctx), 'correo', 'passkey'],
  }, 200, { 'cache-control': 'public, max-age=300' }))

  // ——— Entrar desde la app con un clic (PKCE + vuelta a 127.0.0.1; la petición, por detrás: RFC 9126) ———
  r.post('/v1/autorizar', async (c) => {
    if (!permitir(c, ctx, porIp(c, 'autorizar'), LIMITES.dispositivoPorIp)) return errorOAuth(c, 'slow_down', 'Demasiadas peticiones desde aquí. Espera unos minutos.', 429)
    const r1 = pedirAutorizacion(ctx, await cuerpo(c), c.get('ip'))
    return 'problema' in r1 ? errorOAuth(c, 'invalid_request', r1.problema) : c.json(r1, 201)
  })

  // ——— Entrar desde la app con un código (RFC 8628) ———
  r.post('/v1/dispositivo/codigo', async (c) => {
    if (!permitir(c, ctx, porIp(c, 'dispositivo'), LIMITES.dispositivoPorIp)) return errorOAuth(c, 'slow_down', 'Demasiadas peticiones desde aquí. Espera unos minutos.', 429)
    const r1 = pedirCodigo(ctx, await cuerpo(c), c.get('ip'))
    return 'problema' in r1 ? errorOAuth(c, 'invalid_request', r1.problema) : c.json(r1)
  })

  r.post('/v1/dispositivo/token', async (c) => {
    const b = await cuerpo(c)
    if (b.grant_type !== GRANT_DISPOSITIVO) return errorOAuth(c, 'unsupported_grant_type', 'Este punto solo sirve para el código de dispositivo.')
    if (!permitir(c, ctx, porIp(c, 'refresco'), LIMITES.refrescoPorIp)) return errorOAuth(c, 'slow_down', 'Demasiadas peticiones desde aquí.', 429)
    const s = sondear(ctx, String(b.device_code ?? ''), c.get('ip'))
    switch (s.estado) {
      case 'pendiente': return errorOAuth(c, 'authorization_pending', 'Aún no lo has aprobado en el navegador.')
      case 'despacio': return errorOAuth(c, 'slow_down', 'Más despacio: espera el intervalo.')
      case 'caducado': return errorOAuth(c, 'expired_token', 'El código caducó. Pide otro.')
      case 'denegado': return errorOAuth(c, 'access_denied', 'Se rechazó en el navegador.')
      // Sigue siendo access_denied (RFC 8628 §3.5), con su motivo: la persona aprobó, pero cerró la sesión antes.
      case 'anulado': return c.json({ error: 'access_denied', motivo: 'sesion-cerrada', mensaje: 'La sesión del navegador que lo aprobó se cerró antes de que Esme entrara: vuelve a conectarla.' }, 400)
      case 'invalido': return errorOAuth(c, 'invalid_grant', 'Ese código no vale.')
    }
    // Siempre: lo que el dispositivo dice de sí mismo (sistema, edición, instalación) lo elige quien pide el código, así
    // que no sirve para decidir si es «nuevo». Una Esme conectada es una sesión de un año: la persona lo sabe.
    // Sin esperarlo: el código ya está gastado, y un correo lento (la app deja de esperar a los 15 s) la dejaría sin
    // tokens y con una sesión de un año que no tiene nadie.
    void avisar(ctx, () => cartas.dispositivoNuevo(s.usuario.correo, nombreSesion(s.sesion), fechaTexto(s.sesion.creada_en), ipAproximada(c.get('ip')), `${ctx.config.url}/cuenta#sesiones`))
    return c.json(await tokens(s.usuario, s.sesion, s.refresco))
  })

  r.post('/v1/token', async (c) => {
    const b = await cuerpo(c)
    if (b.grant_type !== 'refresh_token' && b.grant_type !== 'authorization_code') return errorOAuth(c, 'unsupported_grant_type', 'Solo authorization_code y refresh_token.')
    if (!permitir(c, ctx, porIp(c, 'refresco'), LIMITES.refrescoPorIp)) return errorOAuth(c, 'slow_down', 'Demasiadas peticiones desde aquí.', 429)
    if (b.grant_type === 'authorization_code') {
      const k = canjearCodigo(ctx, b, c.get('ip'))
      if (!k.ok) return errorOAuth(c, k.error, k.mensaje)
      // Como con el código de dispositivo: una Esme conectada es una sesión de un año, y la persona lo sabe por correo,
      // sin esperarlo (el código ya está gastado).
      void avisar(ctx, () => cartas.dispositivoNuevo(k.usuario.correo, nombreSesion(k.sesion), fechaTexto(k.sesion.creada_en), ipAproximada(c.get('ip')), `${ctx.config.url}/cuenta#sesiones`))
      return c.json(await tokens(k.usuario, k.sesion, k.refresco))
    }
    const r1 = refrescar(ctx, String(b.refresh_token ?? ''), c.get('ip'))
    if (!r1.ok) {
      const mensaje = { desconocido: 'Ese refresco no vale: vuelve a conectar Esme.', reutilizado: 'Ese refresco ya se había usado: por seguridad, la sesión se ha cerrado. Vuelve a conectar Esme.', cerrada: 'La sesión está cerrada: vuelve a conectar Esme.', suspendida: 'Tu cuenta está suspendida.' }[r1.motivo]
      return errorOAuth(c, 'invalid_grant', mensaje)
    }
    return c.json(await tokens(r1.usuario, r1.sesion, r1.refresco))
  })

  // ——— Quién soy y salir ———
  const conToken = async (c: Context): Promise<Yo | Response> => {
    const yo = await deToken(c, ctx)
    if (!yo) return c.json({ error: 'token', mensaje: 'Falta el token o ya no vale.' }, 401, { 'www-authenticate': 'Bearer error="invalid_token"' })
    return yo
  }

  r.get('/v1/yo', async (c) => {
    const yo = await conToken(c)
    if (yo instanceof Response) return yo
    return c.json(yoDe(yo.usuario, yo.sesion))
  })

  r.post('/v1/salir', async (c) => {
    const yo = await deToken(c, ctx)
    if (yo) { cerrarSesion(ctx, yo.sesion.id, 'salió desde la app', { usuario: yo.usuario.id, ip: c.get('ip') }); return c.body(null, 204) }
    // Con el token ya caducado, el refresco basta para cerrar (la app sale aunque lleve días sin red).
    const rt = String((await cuerpo(c)).refresh_token ?? '')
    const s = rt.length >= 20 && rt.length <= 100 ? uno<Sesion>(ctx.db, `select * from sesiones where secreto_hash = ? and tipo = 'dispositivo'`, sha256(rt)) : undefined
    if (s) cerrarSesion(ctx, s.id, 'salió desde la app', { usuario: s.usuario_id, ip: c.get('ip') })
    return c.body(null, 204)
  })

  // ——— Actualizaciones ———
  /** Quién pide y si puede ver ese canal: la estable de Esme no pide cuenta; el resto, sí. */
  async function acceso(c: Context, producto: string, canal: string): Promise<{ yo: Yo | null } | Response> {
    if (!canalValido(producto, canal)) return errorApi(c, 404, 'canal_desconocido', 'Ese canal no existe.')
    const conCabecera = !!c.req.header('authorization')
    const yo = conCabecera ? await deToken(c, ctx) : null
    if (conCabecera && !yo) return c.json({ error: 'token', mensaje: 'El token ya no vale.' }, 401, { 'www-authenticate': 'Bearer error="invalid_token"' })
    if (producto === 'esme' && canal === 'estable') return { yo }
    if (!yo) return errorApi(c, 401, 'cuenta', 'Este canal necesita tu cuenta: conecta Esme.')
    if (!puedeVer(yo.usuario.papel, producto, canal)) return errorApi(c, 403, 'canal_no_permitido', 'Tu cuenta no ve ese canal.')
    return { yo }
  }

  const PREFERIDO: Record<Sistema, RegExp[]> = {
    'linux-x64': [/\.AppImage$/i, /\.deb$/i], 'linux-arm64': [/\.AppImage$/i, /\.deb$/i], 'win-x64': [/\.exe$/i],
    'mac-arm64': [/\.zip$/i, /\.dmg$/i], 'mac-x64': [/\.zip$/i, /\.dmg$/i],
  }
  const ficheroPara = (fs: Fichero[], sistema: Sistema) => {
    const suyos = fs.filter((f) => f.sistema === sistema && f.recibido && !/\.blockmap$/i.test(f.nombre))
    for (const re of PREFERIDO[sistema]) { const f = suyos.find((x) => re.test(x.nombre)); if (f) return f }
    return suyos[0] ?? null
  }

  r.get('/v1/actualizaciones/:producto/:canal', async (c) => {
    const { producto, canal } = c.req.param()
    const a = await acceso(c, producto, canal)
    if (a instanceof Response) return a
    const sistema = c.req.query('sistema') as Sistema, version = c.req.query('version') ?? '', instalacion = c.req.query('instalacion')
    if (!SISTEMAS.includes(sistema) || !leerSemver(version) || !instalacionValida(instalacion)) return errorApi(c, 400, 'peticion', 'Faltan el sistema, la versión o la instalación.')
    if (!permitir(c, ctx, porIp(c, 'actualizaciones'), LIMITES.actualizacionesPorIp)) return errorApi(c, 429, 'demasiadas', 'Demasiadas comprobaciones seguidas.')
    apuntarInstalacion(ctx, { id: instalacion, producto, canal, version, sistema, usuario: a.yo?.usuario.id ?? null })
    const v = elegir(ctx, producto, canal, instalacion)
    if (!v || compararSemver(v.version, version) <= 0) return c.body(null, 204)
    const f = ficheroPara(ficherosDe(ctx, v.id), sistema)
    if (!f) return c.body(null, 204)
    return c.json({ manifiesto: v.manifiesto, firma: v.firma, notas: v.notas, fichero: { nombre: f.nombre, url: `${ctx.config.url}/v1/feed/${producto}/${canal}/${urlFichero(v, f.nombre)}` } })
  })

  // El feed de electron-updater: el mismo criterio que /v1/actualizaciones, en su formato.
  r.get('/v1/feed/:producto/:canal/:yml{latest(?:-linux|-linux-arm64|-mac)?\\.yml}', async (c) => {
    const { producto, canal, yml: nombreYml } = c.req.param()
    const a = await acceso(c, producto, canal)
    if (a instanceof Response) return a
    const instalacion = c.req.header('x-esme-instalacion')
    if (!instalacionValida(instalacion)) return errorApi(c, 400, 'peticion', 'Falta la cabecera X-Esme-Instalacion.')
    const v = elegir(ctx, producto, canal, instalacion)
    const texto = v ? yml(v, ficherosDe(ctx, v.id), SISTEMAS_DE_YML[nombreYml]) : null
    if (!texto) return errorApi(c, 404, 'sin_version', 'No hay versión para ese sistema en este canal.')
    return c.body(texto, 200, { 'content-type': 'text/yaml; charset=utf-8' })
  })

  r.get('/v1/feed/:producto/:canal/f/:version/:nombre', async (c) => {
    const { producto, canal, version, nombre } = c.req.param()
    const a = await acceso(c, producto, canal)
    if (a instanceof Response) return a
    const ver = uno<Version>(ctx.db, `select * from versiones where producto = ? and canal = ? and version = ? and estado in ('saliendo','completa')`, producto, canal, version)
    const f = ver && ficherosDe(ctx, ver.id).find((x) => x.nombre === nombre && x.recibido)
    if (!f) return errorApi(c, 404, 'no_esta', 'Ese fichero no existe.')
    return servirFichero(c, ctx, f, { descarga: true })
  })

  // ——— Contar algo ———
  r.post('/v1/opiniones', async (c) => {
    const yo = await conToken(c)
    if (yo instanceof Response) return yo
    if (!permitir(c, ctx, `opiniones:${yo.usuario.id}`, LIMITES.opinionesPorUsuario)) return errorApi(c, 429, 'demasiadas', 'Has contado muchas cosas en poco rato. Gracias: espera un poco.')
    const r1 = contar(ctx, yo.usuario.id, await cuerpo(c))
    return r1.ok ? c.json({ id: r1.id }, 201) : errorApi(c, 400, 'opinion', r1.motivo)
  })

  // ——— El informe de fallos ———
  // Sin cuenta: lo identifica la instalación (un id al azar que no dice nada de nadie). Si trae un token que vale, se
  // apunta de quién es; si no vale, se guarda igual, sin nadie: un fallo no se pierde por una sesión caducada.
  r.post('/v1/fallos', bodyLimit({ maxSize: MAXIMO_CUERPO, onError: (c2) => c2.json({ error: 'demasiado_grande', mensaje: `El informe pasa de ${MAXIMO_CUERPO / 1024} KiB.` }, 413) }), async (c) => {
    const instalacion = c.req.header('x-esme-instalacion')
    if (!instalacionValida(instalacion)) return errorApi(c, 400, 'peticion', 'Falta la cabecera X-Esme-Instalacion.')
    // Primero la IP: quien se inventa instalaciones no gasta el cupo de las de verdad.
    for (const [clave, limite] of [[porIp(c, 'fallos'), LIMITES.fallosPorIp], [`fallos:${instalacion}`, LIMITES.fallosPorInstalacion]] as const) {
      if (!permitir(c, ctx, clave, limite)) {
        const s = Math.max(1, Math.ceil(ctx.limites.esperaMs(clave, limite, ctx.ahora()) / 1000))
        return c.json({ error: 'demasiadas', mensaje: 'Demasiados informes seguidos: se manda luego.' }, 429, { 'retry-after': String(s) })
      }
    }
    const b = await json(c)
    if (!b) return errorApi(c, 400, 'informe', 'El informe tiene que ser un objeto JSON.')
    const l = leerInforme(b, ctx.ahora())
    if (!l.ok) return errorApi(c, 400, 'informe', l.motivo)
    const yo = await deToken(c, ctx).catch(() => null)
    const r1 = recibirFallos(ctx, l.informe, { instalacion, usuario: yo?.usuario.id ?? null })
    // El aviso, sin esperarlo: la app no tiene por qué aguantar a un correo lento.
    for (const v of r1.frenadas) for (const u of creadores(ctx)) void avisar(ctx, () => cartas.versionFrenada(u.correo, v.version, NOMBRE_CANAL[v.canal] ?? v.canal, v.conFallos, v.activas, `${ctx.config.url}/panel/fallos`))
    return c.json({ ok: true, recibidos: r1.recibidos })
  })

  // ——— Publicar versiones (con una llave de publicar) ———
  const conLlave = (c: Context): LlaveApi | Response => {
    const a = c.req.header('authorization') ?? ''
    const llave = a.startsWith('Bearer ') ? comprobarLlave(ctx, a.slice(7).trim()) : null
    return llave ?? c.json({ error: 'llave', mensaje: 'Falta la llave de publicar o ya no vale.' }, 401, { 'www-authenticate': 'Bearer' })
  }
  const resumen = (v: Version) => ({ id: v.id, producto: v.producto as Producto, canal: v.canal as Canal, version: v.version, serie: v.serie, estado: v.estado, porcentaje: v.porcentaje, faltan: ficherosDe(ctx, v.id).filter((f) => !f.recibido).map((f) => f.nombre) })

  r.get('/v1/versiones', (c) => {
    const l = conLlave(c)
    if (l instanceof Response) return l
    return c.json(versionesDe(ctx).map(resumen))
  })

  r.post('/v1/versiones', async (c) => {
    const l = conLlave(c)
    if (l instanceof Response) return l
    const r1 = recibirVersion(ctx, await cuerpo(c), `llave:${l.id}`)
    return r1.ok ? c.json({ id: r1.id, faltan: r1.faltan, nueva: r1.nueva }, r1.nueva ? 201 : 200) : errorApi(c, r1.http, 'version', r1.motivo)
  })

  // Por dónde va un fichero: quien sube a trozos pregunta antes de empezar y después de un corte.
  r.get('/v1/versiones/:id/ficheros/:nombre', (c) => {
    const l = conLlave(c)
    if (l instanceof Response) return l
    const e = estadoFichero(ctx, c.req.param('id'), c.req.param('nombre'))
    return e.ok ? c.json({ recibido: e.recibido, llevados: e.llevados, tamano: e.tamano }) : errorApi(c, e.http, 'fichero', e.motivo)
  })

  // Un instalador: entero en el cuerpo o, con Content-Range, un trozo detrás de otro. 200 cuando el fichero queda
  // recibido, 202 mientras faltan trozos y 409 (con por dónde va) si el trozo no empieza donde se quedó la subida.
  r.put('/v1/versiones/:id/ficheros/:nombre', async (c) => {
    const l = conLlave(c)
    if (l instanceof Response) return l
    const cuerpoCrudo = c.req.raw.body
    if (!cuerpoCrudo) return errorApi(c, 400, 'fichero', 'Falta el fichero.')
    const rango = c.req.header('content-range')
    const trozo = rango === undefined ? undefined : leerTrozo(rango)
    if (trozo === null) return errorApi(c, 400, 'fichero', 'El Content-Range del trozo no se entiende: va como «bytes 0-8388607/285600000».')
    const r1 = await recibirFichero(ctx, c.req.param('id'), c.req.param('nombre'), cuerpoCrudo, trozo)
    if (!r1.ok) return c.json({ error: 'fichero', mensaje: r1.motivo, ...(r1.llevados === undefined ? {} : { llevados: r1.llevados }) }, r1.http)
    return r1.completo ? c.json({ faltan: r1.faltan }) : c.json({ llevados: r1.llevados }, 202)
  })

  r.post('/v1/versiones/:id/:accion{(?:salida|detener|retirar)}', async (c) => {
    const l = conLlave(c)
    if (l instanceof Response) return l
    const id = c.req.param('id'), actor = `llave:${l.id}`
    if (!porIdVersion(ctx, id)) return errorApi(c, 404, 'version', 'Esa versión no existe.')
    const accion = c.req.param('accion')
    if (accion === 'salida') {
      const r1 = fijarSalida(ctx, id, Number((await cuerpo(c)).porcentaje), actor, c.get('ip'))
      return r1.ok ? c.json(resumen(r1.version)) : errorApi(c, r1.http, 'version', r1.motivo)
    }
    const hecho = accion === 'detener' ? detener(ctx, id, actor, c.get('ip')) : retirar(ctx, id, actor, c.get('ip'))
    return hecho ? c.json(resumen(porIdVersion(ctx, id)!)) : errorApi(c, 409, 'version', accion === 'detener' ? 'Solo se detiene una versión que está saliendo o completa.' : 'Ya estaba retirada.')
  })

  return r
}

/** El trozo que dice un Content-Range («bytes 0-8388607/285600000»): con principio, fin y total, y dentro del total.
 *  Sin total («/*»), con varios rangos o con otra unidad, null. */
export function leerTrozo(cabecera: string): Trozo | null {
  const m = /^bytes (\d{1,15})-(\d{1,15})\/(\d{1,15})$/.exec(cabecera.trim())
  if (!m) return null
  const [inicio, fin, total] = [Number(m[1]), Number(m[2]), Number(m[3])]
  return inicio <= fin && fin < total ? { inicio, fin, total } : null
}
