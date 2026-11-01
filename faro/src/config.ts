// La configuración del Faro sale del entorno (spec §8). Se comprueba al arrancar: mejor no arrancar que arrancar mal.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export type Proveedor = { id: string; secreto: string }
export type Config = {
  url: string                 // origen público, sin barra final: https://faro.ejemplo.com
  origen: string
  rpId: string                // dominio para las passkeys
  segura: boolean             // https (cookies Secure y __Host-, HSTS)
  nombre: string
  datos: string               // carpeta de datos (base, ficheros, llaves)
  puerto: number
  correo: { modo: 'consola' } | { modo: 'smtp'; url: string; remitente: string }
  google: Proveedor | null
  github: Proveedor | null
  llavesVersiones: string[]   // PEM públicas que firman versiones
  establePublico: boolean
  proxyConfiable: boolean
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
  const prov = (p: string): Proveedor | null => (env[`FARO_${p}_ID`] && env[`FARO_${p}_SECRETO`]) ? { id: env[`FARO_${p}_ID`]!, secreto: env[`FARO_${p}_SECRETO`]! } : null
  const datos = resolve(env.FARO_DATOS ?? 'datos')
  const rutaLlaves = env.FARO_LLAVES_VERSIONES ?? join(datos, 'llaves-versiones.pem')
  const llavesVersiones = existsSync(rutaLlaves) ? leerPems(readFileSync(rutaLlaves, 'utf8')) : []
  const rpId = dominioDePasskeys(u.hostname, env.FARO_RP_ID)
  const puerto = Number(env.FARO_PUERTO ?? 8787)
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) throw new Error('FARO_PUERTO no válido.')
  return {
    url, origen: u.origin, rpId, segura: u.protocol === 'https:', nombre: env.FARO_NOMBRE ?? 'Esme',
    datos, puerto, correo, google: prov('GOOGLE'), github: prov('GITHUB'), llavesVersiones,
    establePublico: SI(env.FARO_ESTABLE_PUBLICO), proxyConfiable: SI(env.FARO_PROXY_CONFIABLE),
  }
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
  return modo === 'smtp' ? { modo: 'smtp', url: req(env, 'FARO_SMTP_URL'), remitente: req(env, 'FARO_REMITENTE') } : { modo: 'consola' }
}

/** Lo que conviene saber al arrancar: la configuración vale, pero algo no es como en un Faro de verdad. */
export function avisosDe(c: Config): string[] {
  const avisos: string[] = []
  if (c.correo.modo === 'consola') {
    avisos.push(c.segura
      ? 'OJO: el correo va a la consola (FARO_CORREO=consola) y FARO_URL es https. Los códigos y los enlaces para entrar salen aquí, en el registro del servidor, y quien lo lea puede entrar como cualquiera, también como el creador. Vale para un Faro de prueba; para uno de verdad, FARO_CORREO=smtp.'
      : 'El correo va a la consola: los códigos y los enlaces para entrar salen aquí, no llegan a nadie.')
  }
  if (!c.llavesVersiones.length) avisos.push('Sin llaves de versiones: no se podrá publicar ninguna versión (FARO_LLAVES_VERSIONES).')
  return avisos
}

// Los sufijos públicos que el Faro puede usar mientras no hay dominio propio: ahí una passkey no puede atarse más
// arriba del nombre entero (el navegador lo rechaza), así que FARO_RP_ID no vale con ellos.
const SUFIJOS_PUBLICOS = new Set(['ts.net', 'duckdns.org', 'trycloudflare.com', 'sslip.io', 'nip.io'])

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
