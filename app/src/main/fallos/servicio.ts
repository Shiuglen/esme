// El informe de fallos de punta a punta y sin Electron: apuntar (núcleo + almacén), decidir si se pregunta, enviar al
// Faro (POST /v1/fallos, «esme-fallos/1») y reintentar con espera creciente. Lo que sale es SIEMPRE lo que enseña
// `vista().cuerpo`: la persona ve el JSON exacto antes de mandarlo. Los volcados nativos nunca salen: solo se cuentan.
import type { Almacen, Guardado, Modo } from './almacen'
import { MODOS } from './almacen'
import { nuevoFallo, type Contexto, type Entrada, type Proceso, type Tipo } from './nucleo'

export const FORMATO = 'esme-fallos/1'
export const MAX_POR_ENVIO = 20
export const MAX_BYTES = 60_000      // el Faro admite 64 KiB: se deja margen
const ESPERA_AUTO_MS = 10_000        // en «siempre», se junta lo que pase en estos segundos y sale de una vez
const REINTENTO_MIN_MS = 60_000
const REINTENTO_MAX_MS = 6 * 60 * 60 * 1000
const RELOJ_MS = 15_000

export type FalloEnviado = Pick<Guardado, 'huella' | 'proceso' | 'tipo' | 'mensaje' | 'pila' | 'veces' | 'primera' | 'ultima' | 'tras_actualizar'>
export type Cuerpo = { formato: typeof FORMATO; producto: string; version: string; sistema: string; fallos: FalloEnviado[] }
export type Lote = { cuerpo: Cuerpo; incluidos: { huella: string; version: string; veces: number }[] }

/** Lo pendiente en lotes que el Faro acepta: uno por versión, como mucho 20 fallos y 60 KB cada uno. */
export function lotesDe(pendientes: Guardado[], d: { producto: string; sistema: string }): Lote[] {
  const porVersion = new Map<string, Guardado[]>()
  for (const f of pendientes) porVersion.set(f.version, [...(porVersion.get(f.version) ?? []), f])
  const lotes: Lote[] = []
  for (const [version, fallos] of porVersion) {
    let lote: Lote | null = null
    for (const f of fallos) {
      const enviado: FalloEnviado = { huella: f.huella, proceso: f.proceso, tipo: f.tipo, mensaje: f.mensaje, pila: f.pila, veces: f.veces - f.enviadas, primera: f.primera, ultima: f.ultima, tras_actualizar: f.tras_actualizar }
      const cabe = lote && lote.cuerpo.fallos.length < MAX_POR_ENVIO
        && Buffer.byteLength(JSON.stringify({ ...lote.cuerpo, fallos: [...lote.cuerpo.fallos, enviado] })) <= MAX_BYTES
      if (!cabe) {
        lote = { cuerpo: { formato: FORMATO, producto: d.producto, version, sistema: d.sistema, fallos: [] }, incluidos: [] }
        lotes.push(lote)
      }
      lote!.cuerpo.fallos.push(enviado)
      lote!.incluidos.push({ huella: f.huella, version, veces: f.veces })
    }
  }
  return lotes
}

export type ResultadoEnvio = { ok: true; enviados: number } | { ok: false; motivo: string; enviados: number; reintentarEn?: number }
export type FalloVisto = { huella: string; proceso: Proceso; tipo: Tipo; mensaje: string; veces: number; ultima: string; version: string; enviado: boolean }
export type VistaFallos = {
  modo: Modo
  fallos: FalloVisto[]
  /** Fallos distintos que aún no han salido (o volvieron a pasar). */
  pendientes: number
  /** El JSON exacto que saldría ahora (cada lote, en orden), o '' si no hay nada. */
  cuerpo: string
  /** Hay que preguntar en la ventana (modo «preguntar» y algo nuevo que aún no se ha preguntado en esta sesión). */
  avisar: boolean
  /** Si hay adónde enviarlo (la dirección del Faro). */
  faro: boolean
  ultimoEnvio: { cuando: string; ok: boolean; motivo?: string } | null
}

export function crearFallos(d: {
  almacen: Almacen
  contexto: () => Contexto
  version: () => string
  producto: () => string
  sistema: () => string
  trasActualizar: () => boolean
  faro: () => string | null
  http: typeof fetch
  token: () => Promise<string | null>
  instalacion: () => string
  ahora?: () => Date
  reloj?: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout }
  alCambiar?: (v: VistaFallos) => void
}) {
  const ahora = d.ahora ?? (() => new Date())
  const reloj = d.reloj ?? { setTimeout, clearTimeout }
  let avisar = false
  let preguntadoEnLaSesion = false
  let ultimoEnvio: VistaFallos['ultimoEnvio'] = null
  let programado: ReturnType<typeof setTimeout> | null = null
  let fallosSeguidos = 0
  let enviando: Promise<ResultadoEnvio> | null = null

  const lotes = () => lotesDe(d.almacen.pendientes(), { producto: d.producto(), sistema: d.sistema() })

  function vista(): VistaFallos {
    const ls = lotes()
    return {
      modo: d.almacen.modo(),
      fallos: d.almacen.lista().map((f) => ({ huella: f.huella, proceso: f.proceso, tipo: f.tipo, mensaje: f.mensaje, veces: f.veces, ultima: f.ultima, version: f.version, enviado: f.enviadas >= f.veces })),
      pendientes: d.almacen.pendientes().length,
      cuerpo: ls.length ? JSON.stringify(ls.length === 1 ? ls[0].cuerpo : ls.map((l) => l.cuerpo), null, 2) : '',
      avisar,
      faro: !!d.faro(),
      ultimoEnvio,
    }
  }
  const cambio = () => { try { d.alCambiar?.(vista()) } catch { /* quien escucha no rompe esto */ } }

  function programar(ms: number) {
    if (programado) reloj.clearTimeout(programado)
    programado = reloj.setTimeout(() => { programado = null; if (d.almacen.modo() === 'siempre') void enviar() }, ms)
    ;(programado as { unref?: () => void }).unref?.()
  }

  async function enviarYa(): Promise<ResultadoEnvio> {
    const faro = d.faro()
    if (!faro) return { ok: false, motivo: 'Falta la dirección del Faro: ponla en Ajustes › Cuenta.', enviados: 0 }
    const ls = lotes()
    if (!ls.length) return { ok: true, enviados: 0 }
    const token = await d.token().catch(() => null)
    const cabeceras: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json', 'X-Esme-Instalacion': d.instalacion(), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    let enviados = 0
    for (const l of ls) {
      let r: Response
      try { r = await d.http(`${faro}/v1/fallos`, { method: 'POST', headers: cabeceras, body: JSON.stringify(l.cuerpo), signal: AbortSignal.timeout(RELOJ_MS) }) }
      catch { return { ok: false, motivo: 'No se llega al Faro: los fallos siguen aquí y se envían más tarde.', enviados } }
      if (r.ok) { d.almacen.marcarEnviados(l.incluidos); enviados += l.cuerpo.fallos.length; continue }
      const cuerpo = await r.json().catch(() => null) as { mensaje?: unknown } | null
      if (r.status === 429) {
        const tras = Number(r.headers.get('retry-after'))
        return { ok: false, motivo: 'El Faro pide calma: se envían en un rato.', enviados, ...(Number.isFinite(tras) && tras > 0 ? { reintentarEn: tras * 1000 } : {}) }
      }
      return { ok: false, motivo: typeof cuerpo?.mensaje === 'string' && cuerpo.mensaje ? cuerpo.mensaje : `El Faro respondió ${r.status}.`, enviados }
    }
    return { ok: true, enviados }
  }

  /** Envía lo pendiente (una sola vez a la vez). En «siempre», si falla, se reintenta con espera creciente. */
  function enviar(): Promise<ResultadoEnvio> {
    enviando ??= enviarYa().then((r) => {
      ultimoEnvio = { cuando: ahora().toISOString(), ok: r.ok, ...(r.ok ? {} : { motivo: r.motivo }) }
      if (r.ok) { fallosSeguidos = 0; avisar = false }
      else if (d.almacen.modo() === 'siempre' && d.faro()) {
        fallosSeguidos++
        programar(Math.min(r.reintentarEn ?? REINTENTO_MIN_MS * 2 ** (fallosSeguidos - 1), REINTENTO_MAX_MS))
      }
      cambio()
      return r
    }).finally(() => { enviando = null })
    return enviando
  }

  return {
    vista,
    enviar,

    /** Apunta un fallo de cualquier proceso. Nunca lanza. */
    anotar(e: Entrada) {
      try {
        const f = nuevoFallo(e, d.contexto())
        let tras = false
        try { tras = d.trasActualizar() } catch {}
        const { nuevo } = d.almacen.anotar(f, { version: d.version(), tras_actualizar: tras })
        const modo = d.almacen.modo()
        if (modo === 'siempre') { if (!programado) programar(ESPERA_AUTO_MS) }
        else if (modo === 'preguntar' && nuevo && !preguntadoEnLaSesion) avisar = true
        cambio()
      } catch { /* el informe de fallos no puede ser otro fallo */ }
    },

    ponerModo(m: unknown): { ok: true; vista: VistaFallos } | { ok: false; error: string } {
      if (!MODOS.includes(m as Modo)) return { ok: false, error: 'Ese modo no existe.' }
      d.almacen.ponerModo(m as Modo)
      if (m !== 'preguntar') avisar = false
      if (m === 'siempre' && d.almacen.pendientes().length) programar(0)
      cambio()
      return { ok: true, vista: vista() }
    },

    /** La ventana ya preguntó (o la persona dijo que no): no se vuelve a preguntar en esta sesión. */
    avisoVisto() { avisar = false; preguntadoEnLaSesion = true; cambio() },

    borrar() { d.almacen.borrar(); avisar = false; cambio() },

    /** Lo que quede por escribir, al disco ya (al salir). */
    volcar() { d.almacen.volcar() },
  }
}

export type Fallos = ReturnType<typeof crearFallos>
