// Un Faro entero en memoria para las pruebas: base :memory:, un reloj que la prueba mueve, un cartero que guarda los
// correos, un navegador con su tarro de cookies y una passkey de software (un autenticador WebAuthn de verdad, con
// su clave P-256, que firma lo que firmaría la huella de un portátil).
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isoCBOR } from '@simplewebauthn/server/helpers'
import { crearApp, crearContexto } from '../src/app.ts'
import { leerConfig, type Config } from '../src/config.ts'
import { carteroConsola } from '../src/cuentas/cartero.ts'
import { abrirBase } from '../src/db/base.ts'
import { almacenDisco } from '../src/versiones/almacen.ts'

export const URL_FARO = 'http://localhost:8787'

// Las carpetas de datos de cada Faro de prueba se borran al terminar cada fichero de pruebas (test/limpieza.ts).
const carpetas: string[] = []
export function limpiarCarpetas() {
  for (const d of carpetas.splice(0)) rmSync(d, { recursive: true, force: true })
}

export function montar(o: { config?: Partial<Config>; env?: Record<string, string> } = {}) {
  const datos = mkdtempSync(join(tmpdir(), 'faro-prueba-'))
  carpetas.push(datos)
  const config: Config = { ...leerConfig({ FARO_URL: URL_FARO, FARO_DATOS: datos, ...o.env }), proxyConfiable: true, ...o.config }
  let ahora = Date.UTC(2026, 9, 31, 10, 0, 0)
  const cartero = carteroConsola(() => {})
  const ctx = crearContexto(config, { db: abrirBase(':memory:'), cartero, almacen: almacenDisco(datos), ahora: () => ahora, secreto: 'secreto-de-prueba-del-faro-que-no-sale-de-aqui' })
  const app = crearApp(ctx)
  return {
    app, ctx, cartero, datos,
    avanzar(ms: number) { ahora += ms },
    get ahora() { return ahora },
    navegador: (ip = '198.51.100.7', agente?: string) => new Navegador(app, ip, agente),
    /** Una petición sin cookies (como la app de escritorio). */
    pedir: (ruta: string, init: RequestInit & { ip?: string } = {}) => {
      const h = new Headers(init.headers)
      h.set('x-forwarded-for', init.ip ?? '203.0.113.9')
      return app.request(`${URL_FARO}${ruta}`, { ...init, headers: h })
    },
    /** El último código que mandó el cartero a esa dirección. */
    codigoPara(correo: string) {
      const c = [...cartero.buzon].reverse().find((x) => x.para === correo && /\b\d{6}\b/.test(x.texto))
      if (!c) throw new Error(`No hay código para ${correo}`)
      return c.texto.match(/\b(\d{6})\b/)![1]
    },
    enlacePara(correo: string) {
      const c = [...cartero.buzon].reverse().find((x) => x.para === correo && x.texto.includes('/entrar/enlace?t='))
      return c ? new URL(c.texto.match(/https?:\/\/\S+\/entrar\/enlace\?t=[\w-]+/)![0]) : null
    },
  }
}
export type Faro = ReturnType<typeof montar>

type App = ReturnType<typeof crearApp>

/** Un navegador: guarda cookies, manda Origin en los POST y no sigue redirecciones (las pruebas las miran). */
export class Navegador {
  cookies = new Map<string, string>()
  private app: App
  private ip: string
  private agente: string
  constructor(app: App, ip: string, agente = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36') {
    this.app = app
    this.ip = ip
    this.agente = agente
  }

  async pedir(ruta: string, init: RequestInit & { origen?: string | null } = {}) {
    const h = new Headers(init.headers)
    h.set('x-forwarded-for', this.ip)
    h.set('user-agent', this.agente)
    if (this.cookies.size) h.set('cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '))
    const metodo = (init.method ?? 'GET').toUpperCase()
    if (metodo !== 'GET' && init.origen !== null) h.set('origin', init.origen ?? URL_FARO)
    const r = await this.app.request(`${URL_FARO}${ruta}`, { ...init, headers: h })
    for (const linea of r.headers.getSetCookie()) {
      const [par] = linea.split(';')
      const i = par.indexOf('=')
      const nombre = par.slice(0, i), valor = par.slice(i + 1)
      if (!valor || /max-age=0/i.test(linea) || /expires=Thu, 01 Jan 1970/i.test(linea)) this.cookies.delete(nombre)
      else this.cookies.set(nombre, valor)
    }
    return r
  }

  get = (ruta: string) => this.pedir(ruta)

  formulario = (ruta: string, campos: Record<string, string>, extra: { origen?: string | null } = {}) =>
    this.pedir(ruta, { method: 'POST', body: new URLSearchParams(campos), headers: { 'content-type': 'application/x-www-form-urlencoded' }, ...extra })

  json = (ruta: string, cuerpo: unknown = {}) =>
    this.pedir(ruta, { method: 'POST', body: JSON.stringify(cuerpo), headers: { 'content-type': 'application/json', accept: 'application/json' } })

  /** Entra con el código del correo y devuelve adónde le mandó el Faro. */
  async entrarConCodigo(faro: Faro, correo: string, siguiente?: string) {
    const r1 = await this.formulario('/entrar/correo', { correo, ...(siguiente ? { siguiente } : {}) })
    if (r1.status !== 303) throw new Error(`entrar/correo: ${r1.status}`)
    const r2 = await this.formulario('/entrar/codigo', { codigo: faro.codigoPara(correo) })
    if (r2.status !== 303) throw new Error(`entrar/codigo: ${r2.status} ${await r2.text()}`)
    return r2.headers.get('location')
  }
}

// ——— La passkey de software ———

const b64url = (b: Uint8Array | Buffer) => Buffer.from(b).toString('base64url')
const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest()

export class Passkey {
  readonly id = randomBytes(16)
  private privada: KeyObject
  private x: Buffer
  private y: Buffer
  private contador = 0
  usuario: Uint8Array | null = null

  private origen: string
  private rpId: string

  constructor(origen = URL_FARO, rpId = new URL(URL_FARO).hostname) {
    this.origen = origen
    this.rpId = rpId
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    this.privada = privateKey
    const jwk = publicKey.export({ format: 'jwk' })
    this.x = Buffer.from(jwk.x!, 'base64url')
    this.y = Buffer.from(jwk.y!, 'base64url')
  }

  private datosAutenticador(conCredencial: boolean) {
    this.contador++
    const banderas = 0x01 | 0x04 | (conCredencial ? 0x40 : 0) // presente, verificado (UV), y la credencial si es alta
    const cuenta = Buffer.alloc(4)
    cuenta.writeUInt32BE(this.contador)
    const partes = [sha256(this.rpId), Buffer.from([banderas]), cuenta]
    if (conCredencial) {
      const largo = Buffer.alloc(2)
      largo.writeUInt16BE(this.id.length)
      const cose = isoCBOR.encode(new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, this.x], [-3, this.y]]))
      partes.push(Buffer.alloc(16), largo, this.id, Buffer.from(cose))
    }
    return Buffer.concat(partes)
  }

  private cliente(tipo: 'webauthn.create' | 'webauthn.get', reto: string, origen = this.origen) {
    return Buffer.from(JSON.stringify({ type: tipo, challenge: reto, origin: origen, crossOrigin: false }))
  }

  /** Lo que devolvería navigator.credentials.create() a SimpleWebAuthn. */
  registrar(opciones: { challenge: string; user: { id: string } }) {
    this.usuario = Buffer.from(opciones.user.id, 'base64url')
    const authData = this.datosAutenticador(true)
    const att = isoCBOR.encode(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]) as never)
    return {
      id: b64url(this.id), rawId: b64url(this.id), type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: {},
      response: { clientDataJSON: b64url(this.cliente('webauthn.create', opciones.challenge)), attestationObject: b64url(att), transports: ['internal'] },
    }
  }

  /** Lo que devolvería navigator.credentials.get(). `origen` permite fingir un sitio falso (phishing). */
  firmar(opciones: { challenge: string }, o: { origen?: string } = {}) {
    const authData = this.datosAutenticador(false)
    const cliente = this.cliente('webauthn.get', opciones.challenge, o.origen)
    const firma = sign('sha256', Buffer.concat([authData, sha256(cliente)]), this.privada)
    return {
      id: b64url(this.id), rawId: b64url(this.id), type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: {},
      response: { clientDataJSON: b64url(cliente), authenticatorData: b64url(authData), signature: b64url(firma), userHandle: this.usuario ? b64url(this.usuario) : undefined },
    }
  }
}

/** Una llave Ed25519 de firmar versiones, nueva en cada prueba (nunca una llave guardada en el repositorio). */
export function llaveDeVersiones() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  return { privada: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string, publica: publicKey.export({ type: 'spki', format: 'pem' }) as string }
}
