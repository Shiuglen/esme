// La configuración del Faro sale del entorno (spec §8). Se comprueba al arrancar: mejor no arrancar que arrancar mal.
import { createPrivateKey, type KeyObject } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { SISTEMAS, type Sistema } from './nucleo/manifiesto.ts'
import { leerSemver } from './nucleo/semver.ts'

export type Proveedor = { id: string; secreto: string }
/** Entrar con Apple: el Services ID, el Team ID, el Key ID y la llave .p8 (solo como KeyObject: no se imprime). */
export type ProveedorApple = { id: string; equipo: string; llaveId: string; llave: KeyObject }
export type Config = {
  url: string                 // origen público, sin barra final: https://faro.ejemplo.com
  origen: string
  rpId: string                // dominio para las passkeys
  passkeys: boolean           // se pueden añadir passkeys: no mientras FARO_URL es una dirección provisional
  segura: boolean             // https (cookies Secure y __Host-, HSTS)
  nombre: string
  datos: string               // carpeta de datos (base, ficheros, llaves)
  puerto: number
  correo: { modo: 'consola' } | { modo: 'smtp'; url: string; remitente: string }
  google: Proveedor | null
  apple: ProveedorApple | null
  github: Proveedor | null
  llavesVersiones: string[]   // PEM públicas que firman versiones
  rutaLlavesVersiones: string // de dónde salen (FARO_LLAVES_VERSIONES o <datos>/llaves-versiones.pem): la copia las lleva de ahí
  establePublico: boolean
  cuentaObligatoria: boolean  // la app pide entrar al abrirse (sin «Ahora no»); por defecto solo lo propone
  proxyConfiable: boolean
  /** El freno automático de una tirada (fallos/fallos.ts): cuántas instalaciones con fallos graves, y qué parte de las
   *  activas en esa versión, la detienen. `minimo: 0` lo apaga. */
  freno: { minimo: number; porcentaje: number }
  /** Los sistemas cuyos instaladores llevan la firma de Microsoft o de Apple, y desde qué versión (FARO_FIRMADOS). Sin
   *  ella, la página de descargas avisa de lo que enseñará el sistema la primera vez. */
  firmados: Partial<Record<Sistema, string>>
}

const SI = (v: string | undefined) => v === '1' || v === 'true' || v === 'si' || v === 'sí'

/** Separa un fichero con varias PEM públicas en una lista. */
export function leerPems(texto: string): string[] {
  return [...texto.matchAll(/-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/g)].map((m) => `${m[0]}\n`)
}

export function leerConfig(env: Record<string, string | undefined>): Config {
  const url = (env.FARO_URL ?? 'http://localhost:8787').replace(/\/+$/, '')
  let u: URL
  try { u = new URL(url) } catch { throw new Error(`FARO_URL no es una dirección: ${url}`) }
  if (u.pathname !== '/' || u.search || u.hash) throw new Error('FARO_URL tiene que ser solo el origen (sin ruta).')
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (u.protocol !== 'https:' && !local) throw new Error('FARO_URL tiene que ser https (salvo localhost para probar).')
  const correo = leerCorreo(env, u.protocol === 'https:')
  const prov = (p: string): Proveedor | null => {
    const [id, secreto] = piezas(env, [`FARO_${p}_ID`, `FARO_${p}_SECRETO`])
    return id && secreto ? { id, secreto } : null
  }
  const datos = resolve(env.FARO_DATOS ?? 'datos')
  // Vacía (FARO_LLAVES_VERSIONES= en faro.env) es lo mismo que no ponerla: resolve('') sería la carpeta de trabajo.
  const rutaLlavesVersiones = resolve(env.FARO_LLAVES_VERSIONES?.trim() || join(datos, 'llaves-versiones.pem'))
  if (existsSync(rutaLlavesVersiones) && statSync(rutaLlavesVersiones).isDirectory()) {
    throw new Error(`FARO_LLAVES_VERSIONES apunta a una carpeta (${rutaLlavesVersiones}): tiene que ser el fichero .pem con las llaves públicas.`)
  }
  const llavesVersiones = existsSync(rutaLlavesVersiones) ? leerPems(readFileSync(rutaLlavesVersiones, 'utf8')) : []
  const rpId = dominioDePasskeys(u.hostname, env.FARO_RP_ID)
  // En una dirección provisional (un *.ts.net, DuckDNS…) una passkey se rehace al pasar al dominio propio: mientras,
  // se entra con código por correo. FARO_PASSKEYS=si o =no manda sobre eso.
  const pk = env.FARO_PASSKEYS?.trim().toLowerCase()
  const passkeys = pk ? SI(pk) : !esDireccionProvisional(u.hostname)
  const puerto = Number(env.FARO_PUERTO ?? 8787)
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) throw new Error('FARO_PUERTO no válido.')
  return {
    url, origen: u.origin, rpId, passkeys, segura: u.protocol === 'https:', nombre: env.FARO_NOMBRE ?? 'Esme',
    datos, puerto, correo, google: prov('GOOGLE'), apple: leerApple(env), github: prov('GITHUB'), llavesVersiones, rutaLlavesVersiones,
    establePublico: SI(env.FARO_ESTABLE_PUBLICO), cuentaObligatoria: SI(env.FARO_CUENTA_OBLIGATORIA), proxyConfiable: SI(env.FARO_PROXY_CONFIABLE),
    freno: { minimo: entero(env, 'FARO_FRENO_MINIMO', 2, 0, 1_000_000), porcentaje: entero(env, 'FARO_FRENO_PORCENTAJE', 25, 1, 100) },
    firmados: leerFirmados(env.FARO_FIRMADOS),
  }
}

/** Un número entero entre `min` y `max`, o el de serie si no se pone. Uno mal escrito no arranca: un freno que se
 *  apaga en silencio por una errata dejaría salir a todos una versión que falla. */
function entero(env: Record<string, string | undefined>, k: string, porDefecto: number, min: number, max: number): number {
  const v = env[k]?.trim()
  if (!v) return porDefecto
  if (!/^\d+$/.test(v) || Number(v) < min || Number(v) > max) throw new Error(`${k} tiene que ser un número entero entre ${min} y ${max} (ahora es «${v}»).`)
  return Number(v)
}

/** FARO_FIRMADOS=win-x64@0.3.0,mac-arm64@0.3.0: desde qué versión los instaladores de cada sistema llevan la firma
 *  de Microsoft o de Apple (sin «@versión», todas). Por versión y no a secas: lo publicado antes de firmar sigue sin
 *  firma, y la web no puede decir lo contrario. */
function leerFirmados(texto: string | undefined): Partial<Record<Sistema, string>> {
  const r: Partial<Record<Sistema, string>> = {}
  for (const pieza of (texto ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const [sistema, version = '0.0.0'] = pieza.split('@').map((x) => x.trim())
    if (!SISTEMAS.includes(sistema as Sistema)) throw new Error(`FARO_FIRMADOS: «${sistema}» no es un sistema (${SISTEMAS.join(', ')}).`)
    if (!leerSemver(version)) throw new Error(`FARO_FIRMADOS: «${version}» no es una versión (como 0.3.0).`)
    r[sistema as Sistema] = version
  }
  return r
}

/** Las piezas de un proveedor van todas o ninguna: con una a medias (el id sin el secreto, una línea mal copiada) el
 * Faro no arranca y dice cuál falta, en vez de arrancar sin ese botón y que nadie sepa por qué. */
function piezas(env: Record<string, string | undefined>, claves: string[]): (string | undefined)[] {
  const valores = claves.map((k) => env[k]?.trim() || undefined)
  const faltan = claves.filter((_, i) => !valores[i])
  if (faltan.length && faltan.length < claves.length) throw new Error(`Falta ${faltan.join(' y ')} (las demás piezas de ese proveedor están puestas).`)
  return valores
}

/** Entrar con Apple. La llave es el .p8 que da Apple (EC P-256): en faro.env va en una línea, lo de entre las rayas
 * (o el fichero entero, con sus saltos de línea o con «\n» escritos). Se comprueba al arrancar. */
function leerApple(env: Record<string, string | undefined>): ProveedorApple | null {
  const [id, equipo, llaveId, llave] = piezas(env, ['FARO_APPLE_ID', 'FARO_APPLE_EQUIPO', 'FARO_APPLE_LLAVE_ID', 'FARO_APPLE_LLAVE'])
  if (!id || !equipo || !llaveId || !llave) return null
  if (!/^[A-Z0-9]{10}$/.test(equipo)) throw new Error('FARO_APPLE_EQUIPO es el Team ID de Apple: 10 letras mayúsculas o cifras.')
  if (!/^[A-Z0-9]{10}$/.test(llaveId)) throw new Error('FARO_APPLE_LLAVE_ID es el Key ID de la llave de Apple: 10 letras mayúsculas o cifras (no el nombre del fichero).')
  const cuerpo = llave.replace(/\\n/g, '').replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '')
  let k: KeyObject
  try {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cuerpo)) throw new Error('no es base64')
    k = createPrivateKey({ key: Buffer.from(cuerpo, 'base64'), format: 'der', type: 'pkcs8' })
  } catch {
    throw new Error('FARO_APPLE_LLAVE no es una llave .p8 de Apple. Pon lo que hay entre las líneas BEGIN y END del fichero AuthKey_….p8, en una sola línea.')
  }
  if (k.asymmetricKeyType !== 'ec' || k.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error('FARO_APPLE_LLAVE tiene que ser una llave EC P-256 (la .p8 de Apple).')
  return { id, equipo, llaveId, llave: k }
}

/** El correo: «smtp» (de verdad) o «consola» (cada correo, con su código o su enlace, sale en el registro del
 * servidor). Cualquier otro valor es un error: uno mal escrito no puede caer a la consola en silencio. Con https hay
 * que decirlo: sin FARO_CORREO no arranca (un Faro de verdad sin correo dejaría entrar a quien lea su registro). */
function leerCorreo(env: Record<string, string | undefined>, segura: boolean): Config['correo'] {
  const modo = env.FARO_CORREO || undefined
  if (modo !== undefined && modo !== 'consola' && modo !== 'smtp') {
    throw new Error(`FARO_CORREO tiene que ser «smtp» o «consola», en minúsculas y sin espacios (ahora es «${modo}»).`)
  }
  if (!modo && segura) {
    throw new Error('Con FARO_URL en https hay que decir cómo sale el correo. Pon FARO_CORREO=smtp, con FARO_SMTP_URL y FARO_REMITENTE. '
      + 'Sin eso, los códigos y los enlaces para entrar saldrían en el registro del servidor y no llegarían a nadie. Para un Faro de prueba, FARO_CORREO=consola.')
  }
  return modo === 'smtp' ? { modo: 'smtp', url: urlSmtp(req(env, 'FARO_SMTP_URL')), remitente: req(env, 'FARO_REMITENTE') } : { modo: 'consola' }
}

/** FARO_SMTP_URL tiene que leerse como dirección antes de dársela a nodemailer. Una contraseña con «#», «/» o «?» sin
 *  cifrar parte la URL, y nodemailer lanza entonces un TypeError que lleva la URL entera dentro: al arrancar acabaría
 *  en el registro del servidor, y en `faro probar-correo`, en la terminal. Por eso el motivo no repite nada de la URL.
 *  Lo que se mira: que se lea, que sea smtp:// o smtps://, que tenga servidor y que la única «@» fuera de su sitio no
 *  esté detrás (en la ruta, en la consulta o en un «#»): ahí solo llega cuando la contraseña lleva algo sin cifrar. */
function urlSmtp(url: string): string {
  const mal = (por: string) => new Error(`FARO_SMTP_URL no vale: ${por}. El usuario y la contraseña van cifrados para una URL: `
    + '%40 en lugar de @, %23 en lugar de #, %2F en lugar de /, %3F en lugar de ?, %3A en lugar de : y %25 en lugar de %. '
    + 'desplegar/poner-correo.sh la escribe así sola: te pide la contraseña y la cifra por ti.')
  let u: URL
  try { u = new URL(url) } catch { throw mal('no se lee como dirección (smtps://usuario:contraseña@servidor:465)') }
  if (u.protocol !== 'smtp:' && u.protocol !== 'smtps:') throw mal('tiene que empezar por smtps:// (TLS de entrada) o por smtp://')
  if (!u.hostname) throw mal('le falta el servidor de correo')
  if (u.hash || `${u.pathname}${u.search}`.includes('@')) throw mal('la contraseña o el usuario llevan algo sin cifrar que parte la dirección')
  return url
}

/** Lo que conviene saber al arrancar: la configuración vale, pero algo no es como en un Faro de verdad. */
export function avisosDe(c: Config): string[] {
  const avisos: string[] = []
  if (c.correo.modo === 'consola') {
    avisos.push(c.segura
      ? 'OJO: el correo va a la consola (FARO_CORREO=consola) y FARO_URL es https. Los códigos y los enlaces para entrar salen aquí, en el registro del servidor, y quien lo lea puede entrar como cualquiera, también como el creador. Vale para un Faro de prueba; para uno de verdad, FARO_CORREO=smtp.'
      : 'El correo va a la consola: los códigos y los enlaces para entrar salen aquí, no llegan a nadie.')
  }
  if (!c.passkeys) avisos.push(`Passkeys paradas: ${c.url} es una dirección provisional y una passkey atada a ella se rehace al pasar al dominio propio. Se entra con código por correo; con el dominio se encienden solas (o FARO_PASSKEYS=si).`)
  if (!c.llavesVersiones.length) avisos.push('Sin llaves de versiones: no se podrá publicar ninguna versión (FARO_LLAVES_VERSIONES).')
  return avisos
}

// Los sufijos públicos que el Faro puede usar mientras no hay dominio propio: ahí una passkey no puede atarse más
// arriba del nombre entero (el navegador lo rechaza), así que FARO_RP_ID no vale con ellos.
const SUFIJOS_PUBLICOS = new Set(['ts.net', 'duckdns.org', 'trycloudflare.com', 'sslip.io', 'nip.io'])

/** Una dirección prestada mientras no hay dominio propio: el nombre cuelga de uno de esos sufijos públicos. */
export function esDireccionProvisional(nombre: string): boolean {
  const n = nombre.toLowerCase().replace(/\.$/, '')
  return [...SUFIJOS_PUBLICOS].some((s) => n === s || n.endsWith(`.${s}`))
}

/** A qué dominio quedan atadas las passkeys: el nombre de FARO_URL, o FARO_RP_ID si es un dominio que lo contiene
 * (FARO_URL=https://faro.esme.app con FARO_RP_ID=esme.app). Así el Faro puede cambiar de subdominio sin que nadie
 * tenga que rehacer su passkey. */
function dominioDePasskeys(nombre: string, rp: string | undefined): string {
  if (!rp) return nombre
  const id = rp.trim().toLowerCase().replace(/\.$/, '')
  const contiene = nombre === id || nombre.endsWith(`.${id}`)
  if (!contiene) throw new Error(`FARO_RP_ID (${id}) tiene que ser el dominio de FARO_URL (${nombre}) o uno que lo contenga.`)
  if (nombre !== id && (!id.includes('.') || SUFIJOS_PUBLICOS.has(id))) throw new Error(`FARO_RP_ID (${id}) es un sufijo público: las passkeys tienen que ir atadas a un dominio propio.`)
  return id
}

function req(env: Record<string, string | undefined>, k: string): string {
  const v = env[k]
  if (!v) throw new Error(`Falta ${k}.`)
  return v
}
