// Tu cuenta de Esme en la app (spec 2026-10-31-esme-dev-y-faro §4.2 y Anexo A). Se entra por el navegador, donde las
// passkeys y Google funcionan de verdad, con el flujo de dispositivo (RFC 8628): la app pide un código, tú lo escribes en
// el navegador y pulsas «Seguir» y «Sí, conectar», y la app, que estaba sondeando, recibe dos tokens:
// - el de acceso (10 minutos): vive SOLO en memoria, en este proceso; la ventana no lo ve nunca;
// - el de refresco: cifrado en el llavero del sistema, si lo hay de verdad; si no (Linux sin llavero), solo en memoria y
//   dura hasta que cierres Esme (guardadoDeSesion). Rota en cada uso y, si alguien usa uno ya cambiado, el Faro revoca la
//   sesión entera (RFC 9700). Por eso solo hay UN refresco en vuelo a la vez: dos que piden token a la vez comparten la promesa.
// Nada de aquí habla con Electron: el fetch, el llavero, el reloj y la espera se pasan, para probarlo sin red.
import type { Edicion } from '../edicion'

export type Papel = 'usuario' | 'probador' | 'equipo' | 'creador'
export type PlanCuenta = 'gratis' | 'colaborador' | 'pro' | 'equipo'
export type Yo = { id: string; correo: string; nombre: string; avatar: string | null; papel: Papel; plan: PlanCuenta; canales: { producto: string; canal: string }[]; sesion: string }
export type Dispositivo = { nombre: string; sistema: string; edicion: Edicion; version: string; instalacion: string }
export type Guardado = { leer(): string | undefined; guardar(v: string): void; borrar(): void }

/** La sesión al arrancar: dónde vive (`guardado`), si ese sitio es solo la memoria, si hay una sesión heredada del disco
 *  que rotar en seguida y a quién avisar cuando un refresco se cambia por el siguiente (`rotada`). */
export type SesionAlArrancar = { guardado: Guardado; soloMemoria: boolean; heredada: boolean; rotada: (anterior: string) => void }

/** Dónde vive la sesión. Con un llavero de verdad, en él: cifrada, y sigue ahí al volver a abrir Esme. Sin él (Linux sin
 *  Secret Service: el modo basic_text «cifra» con una clave fija de Chromium, y en el disco quedaría casi en claro un
 *  refresco que vale meses), el refresco no toca el disco: vive en la memoria de este proceso y dura hasta que cierres
 *  Esme. Lo que ya hubiera en el disco:
 *  - si se descifra, se guardó sin llavero y está expuesto: pasa a memoria (`heredada`) para rotarlo en seguida, y sale del
 *    disco cuando se rota (`rotada`), cuando el Faro lo da por muerto o cuando sales. Nunca antes: borrarlo sin rotarlo
 *    dejaría en el Faro un refresco válido que la app ya no usaría, y nadie notaría que otro lo usa;
 *  - si no se descifra, es del llavero de verdad, que en este arranque no está: no está expuesto, y se queda donde está
 *    para cuando vuelva el llavero;
 *  - si el fichero está roto, nada de esto lanza: Esme arranca igual. */
export function guardadoDeSesion(llavero: Guardado, seguro: boolean): SesionAlArrancar {
  if (seguro) return { guardado: llavero, soloMemoria: false, heredada: false, rotada: () => {} }
  let v: string | undefined
  try { v = llavero.leer() } catch { v = undefined }
  const refrescoDe = (x: string | undefined) => {
    try { const r = (JSON.parse(x ?? 'null') as { refresco?: unknown } | null)?.refresco; return typeof r === 'string' && r ? r : undefined } catch { return undefined }
  }
  let enDisco = refrescoDe(v)   // el refresco que sigue en el disco, mientras siga
  const soltar = () => {
    if (enDisco === undefined) return
    try { llavero.borrar(); enDisco = undefined } catch { /* el disco falló: sigue ahí y se vuelve a intentar */ }
  }
  const guardado: Guardado = {
    leer: () => v,
    guardar: (nuevo) => { v = nuevo },
    // Saliste, o el Faro la dio por muerta: si la de memoria es la del disco, allí ya no hace falta. Si es otra (entraste
    // de nuevo), la del disco no se ha rotado y no se borra a ciegas.
    borrar: () => { if (enDisco !== undefined && refrescoDe(v) === enDisco) soltar(); v = undefined },
  }
  return { guardado, soloMemoria: true, heredada: enDisco !== undefined, rotada: (anterior) => { if (anterior === enDisco) soltar() } }
}

/** Por qué se está como se está, para que la ventana lo cuente con su forma (la frase va en `aviso`):
 *  caducado (el código pasó de tiempo) · denegado (dijiste que no en el navegador) · revocada (la sesión se cerró desde
 *  otro sitio o caducó) · otro-faro (tu sesión es de otro servidor) · no-revocada (saliste, pero el Faro no se enteró) ·
 *  sin-red (no se llega al Faro; lo tuyo sigue) · rechazado (el Faro dijo que no por otra razón). */
export type Causa = 'caducado' | 'denegado' | 'revocada' | 'otro-faro' | 'no-revocada' | 'sin-red' | 'rechazado'

/** Lo que ve la ventana: nunca un token. `sinLlavero`: este sistema no tiene llavero de verdad, así que la sesión vive
 *  solo en memoria y dura hasta que cierres Esme (la ventana lo cuenta en una frase). */
export type VistaCuenta =
  | { estado: 'sin-faro'; aviso?: string }
  | { estado: 'fuera'; faro: string; aviso?: string; causa?: Causa; sinLlavero?: true }
  | { estado: 'esperando'; faro: string; codigo: string; url: string; caduca: number; sinLlavero?: true }
  | { estado: 'dentro'; faro: string; yo: Yo; aviso?: string; causa?: Causa; sinLlavero?: true }

export type CodigoDispositivo =
  | { ok: true; user_code: string; verification_uri: string; verification_uri_complete: string; expires_in: number }
  | { ok: false; motivo: string }

type Tokens = { access_token: string; token_type?: string; expires_in: number; refresh_token: string; usuario: unknown }
type Sesion = { faro: string; refresco: string; yo: Yo }

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
/** Se refresca cuando al token de acceso le queda menos de esto: así nunca sale una petición con un token a punto de morir. */
export const MARGEN_MS = 60_000
const RELOJ_MS = 15_000

const SIN_FARO = 'Aún no hay Faro: escribe su dirección para poder entrar.'
const SIN_RED = 'Ahora no se llega al Faro: lo tuyo sigue funcionando y la cuenta se pone al día cuando vuelva.'
const NO_ENTIENDE = 'El Faro respondió algo que esta versión de Esme no entiende.'
const CADUCO = 'El código caducó antes de que lo confirmaras: pide otro.'
const SESION_PERDIDA = 'Tu sesión se cerró (desde otro sitio, o caducó). Vuelve a entrar.'
const NO_REVOCADA = 'Has salido en este equipo, pero el Faro no respondió: si hace falta, cierra esta sesión desde la web (Dispositivos).'

const texto = (v: unknown) => (typeof v === 'string' ? v : '')
const PAPELES: Papel[] = ['usuario', 'probador', 'equipo', 'creador']
const PLANES: PlanCuenta[] = ['gratis', 'colaborador', 'pro', 'equipo']

/** Solo los campos que se conocen, con su forma: lo que el Faro mande de más no llega a la ventana. */
function yoDe(x: unknown): Yo | null {
  const y = (x && typeof x === 'object' ? x : null) as Record<string, unknown> | null
  if (!y || !texto(y.id) || !texto(y.correo) || !PAPELES.includes(y.papel as Papel) || !Array.isArray(y.canales)) return null
  const canales = (y.canales as unknown[]).flatMap((c) => {
    const k = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>
    return texto(k.producto) && texto(k.canal) ? [{ producto: texto(k.producto), canal: texto(k.canal) }] : []
  })
  return { id: texto(y.id), correo: texto(y.correo), nombre: texto(y.nombre), avatar: texto(y.avatar) || null, papel: y.papel as Papel,
    plan: PLANES.includes(y.plan as PlanCuenta) ? (y.plan as PlanCuenta) : 'gratis', canales, sesion: texto(y.sesion) }
}
const tokensValidos = (x: unknown): x is Tokens => {
  const t = (x ?? {}) as Partial<Tokens>
  return !!texto(t.access_token) && !!texto(t.refresh_token) && typeof t.expires_in === 'number' && t.expires_in > 0 && !!yoDe(t.usuario)
}
const leerJson = async (r: Response): Promise<Record<string, unknown> | null> => { try { return (await r.json()) as Record<string, unknown> } catch { return null } }
/** La frase del Faro para personas, si la trae; si no, la nuestra. */
const fraseDe = (c: Record<string, unknown> | null, porDefecto: string) => texto(c?.mensaje) || porDefecto

export function crearCuenta(d: {
  faro: () => string | null
  http: typeof fetch
  guardado: Guardado
  dispositivo: () => Dispositivo
  ahora?: () => number
  esperar?: (ms: number) => Promise<void>
  alCambiar?: (v: VistaCuenta) => void
  /** La sesión vive solo en memoria (no hay llavero de verdad): la vista lo dice. */
  soloMemoria?: boolean
  /** Un refresco se acaba de cambiar por el siguiente: el de antes ya no vale (guardadoDeSesion lo usa para soltar la
   *  copia que estuvo en el disco). Entrar de nuevo no es rotar: no avisa. */
  alRotar?: (anterior: string) => void
}) {
  const ahora = d.ahora ?? Date.now
  const esperar = d.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  let acceso: { token: string; caduca: number; refresco: string } | null = null
  let espera: { codigo: string; url: string; caduca: number } | null = null
  let gen = 0
  let sondeo: Promise<void> | null = null
  let enVuelo: Promise<string | null> | null = null
  let aviso: { texto: string; causa?: Causa } | undefined
  const avisoDe = (texto: string, causa?: Causa) => ({ texto, ...(causa ? { causa } : {}) })
  const conAviso = () => (aviso ? { aviso: aviso.texto, ...(aviso.causa ? { causa: aviso.causa } : {}) } : {})

  const post = (url: string, cuerpo?: unknown, token?: string) => d.http(url, {
    method: 'POST', signal: AbortSignal.timeout(RELOJ_MS),
    headers: { accept: 'application/json', ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
  })

  function sesion(): Sesion | null {
    try {
      const s = JSON.parse(d.guardado.leer() ?? 'null') as Partial<Sesion> | null
      const yo = yoDe(s?.yo)
      return s && texto(s.faro) && texto(s.refresco) && yo ? { faro: s.faro!, refresco: s.refresco!, yo } : null
    } catch { return null }
  }

  const llavero = d.soloMemoria ? { sinLlavero: true as const } : {}
  function vista(): VistaCuenta {
    const faro = d.faro()
    if (!faro) return { estado: 'sin-faro' }
    if (espera) return { estado: 'esperando', faro, codigo: espera.codigo, url: espera.url, caduca: espera.caduca, ...llavero }
    const s = sesion()
    if (s && s.faro === faro) return { estado: 'dentro', faro, yo: s.yo, ...conAviso(), ...llavero }
    if (s) return { estado: 'fuera', faro, aviso: `Tu sesión es de otro Faro (${s.faro}): vuelve a entrar en este.`, causa: 'otro-faro', ...llavero }
    return { estado: 'fuera', faro, ...conAviso(), ...llavero }
  }
  const cambio = () => { try { d.alCambiar?.(vista()) } catch { /* quien escucha no puede romper la cuenta */ } }

  /** Guarda lo que llega: el refresco (rotado) en su sitio antes que nada (el llavero, o la memoria si no lo hay), el
   *  acceso solo en memoria. */
  function recibir(faro: string, t: Tokens) {
    d.guardado.guardar(JSON.stringify({ faro, refresco: t.refresh_token, yo: yoDe(t.usuario) }))
    acceso = { token: t.access_token, caduca: ahora() + t.expires_in * 1000, refresco: t.refresh_token }
    aviso = undefined
    cambio()
  }

  function olvidar(motivo?: { texto: string; causa?: Causa }) {
    d.guardado.borrar()
    acceso = null
    aviso = motivo
    cambio()
  }

  async function refrescar(s: Sesion): Promise<string | null> {
    let r: Response
    try { r = await post(`${s.faro}/v1/token`, { grant_type: 'refresh_token', refresh_token: s.refresco }) }
    catch { aviso = avisoDe(SIN_RED, 'sin-red'); cambio(); return null }
    const c = await leerJson(r)
    // Si mientras tanto saliste o entraste con otra cuenta, esta respuesta ya no es de nadie.
    if (sesion()?.refresco !== s.refresco) return null
    if (r.ok && tokensValidos(c)) {
      recibir(s.faro, c)
      try { d.alRotar?.(s.refresco) } catch { /* quien escucha no puede romper la cuenta */ }
      return c.access_token
    }
    if (r.status === 400 && c?.error === 'invalid_grant') { olvidar(avisoDe(SESION_PERDIDA, 'revocada')); return null }
    aviso = r.ok ? avisoDe(NO_ENTIENDE) : r.status >= 500 ? avisoDe(SIN_RED, 'sin-red') : avisoDe(fraseDe(c, `El Faro respondió ${r.status} al renovar tu sesión.`))
    cambio()
    return null
  }

  /** Un token de acceso vigente para esta sesión, refrescándolo si hace falta. UN solo refresco en vuelo. */
  function tokenDe(s: Sesion): Promise<string | null> {
    if (acceso && acceso.refresco === s.refresco && acceso.caduca - MARGEN_MS > ahora()) return Promise.resolve(acceso.token)
    enVuelo ??= refrescar(s).finally(() => { enVuelo = null })
    return enVuelo
  }

  function terminar(miGen: number, motivo: string, causa?: Causa) {
    if (miGen !== gen) return
    espera = null
    aviso = avisoDe(motivo, causa)
    cambio()
  }

  async function sondear(miGen: number, faro: string, deviceCode: string, intervalo: number, caduca: number) {
    for (;;) {
      await esperar(intervalo * 1000)
      if (miGen !== gen) return
      if (ahora() >= caduca) return terminar(miGen, CADUCO, 'caducado')
      let r: Response
      try { r = await post(`${faro}/v1/dispositivo/token`, { grant_type: DEVICE_GRANT, device_code: deviceCode }) }
      catch { continue }   // sin red un momento: el código sigue valiendo hasta que caduque
      const c = await leerJson(r)
      if (miGen !== gen) return
      if (r.ok) {
        if (!tokensValidos(c)) return terminar(miGen, NO_ENTIENDE)
        espera = null
        recibir(faro, c)
        return
      }
      const error = texto(c?.error)
      if (error === 'authorization_pending') continue
      if (error === 'slow_down' || r.status === 429) { intervalo += 5; continue }   // RFC 8628 §3.5: cinco segundos más, para siempre
      if (r.status >= 500) continue
      if (error === 'access_denied') return terminar(miGen, 'Dijiste que no desde el navegador: este equipo no ha entrado.', 'denegado')
      if (error === 'expired_token') return terminar(miGen, CADUCO, 'caducado')
      return terminar(miGen, fraseDe(c, `El Faro no dejó entrar a este equipo (${error || r.status}).`), 'rechazado')
    }
  }

  /** El navegador solo se abre en el propio Faro: un código que manda a otro sitio no se sigue. */
  const delFaro = (url: unknown, faro: string) => { try { return new URL(texto(url)).origin === new URL(faro).origin } catch { return false } }

  return {
    vista,
    yo: (): Yo | null => { const s = sesion(); return s && s.faro === d.faro() ? s.yo : null },

    /** Cómo está la cuenta, al día: si hay sesión y el token caducó, se refresca (y con él, tu papel y tu plan). */
    async estado(): Promise<VistaCuenta> {
      const s = sesion()
      if (s && s.faro === d.faro() && !espera) await tokenDe(s)
      return vista()
    },

    async token(): Promise<string | null> {
      const s = sesion()
      return s && s.faro === d.faro() ? tokenDe(s) : null
    },

    /** Rota ya el refresco guardado, contra el Faro que lo dio (aunque hoy mires otro, o ninguno). Es para la sesión que
     *  una versión anterior dejó en el disco sin llavero: en cuanto el Faro responde, la copia de allí deja de valer. */
    async rotar(): Promise<void> {
      const s = sesion()
      if (!s) return
      enVuelo ??= refrescar(s).finally(() => { enVuelo = null })
      await enVuelo
    },

    /** Pide un código de dispositivo y empieza a sondear. Devuelve lo que hay que enseñar; el resultado llega por alCambiar. */
    async entrar(): Promise<CodigoDispositivo> {
      const faro = d.faro()
      if (!faro) return { ok: false, motivo: SIN_FARO }
      gen++; espera = null
      let r: Response
      try { r = await post(`${faro}/v1/dispositivo/codigo`, { cliente: 'esme-escritorio', ...d.dispositivo() }) }
      catch { return { ok: false, motivo: 'No se llega al Faro. Comprueba tu conexión (o la dirección del Faro) y vuelve a probar.' } }
      const c = await leerJson(r)
      if (!r.ok) return { ok: false, motivo: fraseDe(c, `El Faro respondió ${r.status}: inténtalo en un momento.`) }
      const deviceCode = texto(c?.device_code), userCode = texto(c?.user_code), expira = Number(c?.expires_in)
      const uri = texto(c?.verification_uri), completa = texto(c?.verification_uri_complete) || uri
      if (!deviceCode || !userCode || !(expira > 0) || !delFaro(uri, faro) || !delFaro(completa, faro)) return { ok: false, motivo: NO_ENTIENDE }
      const miGen = ++gen
      const caduca = ahora() + expira * 1000
      espera = { codigo: userCode, url: completa, caduca }
      aviso = undefined
      sondeo = sondear(miGen, faro, deviceCode, Math.max(1, Number(c?.interval) || 5), caduca)
        .catch((e) => terminar(miGen, `Algo falló al esperar tu confirmación: ${e instanceof Error ? e.message : String(e)}`))
      cambio()
      return { ok: true, user_code: userCode, verification_uri: uri, verification_uri_complete: completa, expires_in: expira }
    },

    /** Deja de esperar la confirmación del navegador. */
    cancelar(): VistaCuenta {
      gen++
      if (espera) { espera = null; aviso = undefined; cambio() }
      return vista()
    },

    /** El sondeo en curso (o nada): para quien necesita esperar a que termine. */
    enCurso: (): Promise<void> => sondeo ?? Promise.resolve(),

    /** Revoca la sesión en el Faro que la dio y la borra de aquí. Si el Faro no responde, sale igual y lo dice. */
    async salir(): Promise<VistaCuenta> {
      gen++; espera = null
      const s = sesion()
      let motivo: { texto: string; causa: Causa } | undefined
      const noRevocada = avisoDe(NO_REVOCADA, 'no-revocada') as { texto: string; causa: Causa }
      if (s) {
        const t = await tokenDe(s)
        if (t) {
          try { const r = await post(`${s.faro}/v1/salir`, undefined, t); if (!r.ok && r.status !== 401) motivo = noRevocada }
          catch { motivo = noRevocada }
        } else if (sesion()) motivo = noRevocada
      }
      olvidar(motivo)
      return vista()
    },
  }
}

export type Cuenta = ReturnType<typeof crearCuenta>
