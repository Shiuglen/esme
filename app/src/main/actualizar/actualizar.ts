// Las actualizaciones de la app (spec 2026-10-31-esme-dev-y-faro §5.4), de principio a fin y sin Electron: preguntar al
// Faro, decidir si lo que ofrece se acepta (decidir.ts), descargarlo con electron-updater solo si el feed es el
// manifiesto firmado, y reiniciar SOLO cuando tú lo pides y tu equipo no está trabajando. El Faro decide qué ves y
// cuándo; la firma, qué es auténtico. El adaptador de electron-updater (actualizador.ts) y el Faro se pasan, así que todo
// esto se prueba con un Faro y un motor de mentira.
import { EDICIONES, type Edicion } from '../edicion'
import { comprobarFeed, decidir, type InfoFeed } from './decidir'
import type { Canal, Manifiesto, Sistema } from './manifiesto'

export type Fase =
  | { estado: 'sin-llave' }
  | { estado: 'sin-faro' }
  | { estado: 'al-dia'; nota?: string }
  | { estado: 'buscando' }
  | { estado: 'disponible'; version: string; notas: string }
  | { estado: 'descargando'; version: string; porcentaje: number }
  | { estado: 'lista'; version: string; notas: string; taller: number }
  | { estado: 'error'; motivo: string }
/** Lo que ve la ventana: la fase y, siempre, tu versión, tu canal y los que puedes elegir. `web` dice por qué esta Esme
 *  se actualiza desde la web del Faro y no sola (macOS sin la firma de Apple), o null. */
export type EstadoActualizar = Fase & { actual: string; canal: Canal; canales: Canal[]; comprobado: number | null; instalable: boolean; web: string | null }

/** electron-updater, adaptado (actualizador.ts): leer el feed, descargar y reiniciar para instalar. */
export interface Motor {
  /** El latest*.yml del feed, o null si esta instalación no puede actualizarse sola. */
  buscar(o: { url: string; cabeceras: Record<string, string> }): Promise<InfoFeed | null>
  descargar(o: { cabeceras: Record<string, string>; alProgreso(porcentaje: number): void }): Promise<void>
  instalar(): void
}
/** Lo que se recuerda entre arranques: el canal elegido y la última serie aceptada de cada producto/canal. */
export type DatosGuardados = { canal?: Canal; series?: Record<string, number> }

const RELOJ_MS = 20_000
const texto = (v: unknown) => (typeof v === 'string' ? v : '')

export function crearActualizar(d: {
  edicion: Edicion; version: string; sistema: Sistema | null
  /** Sin empaquetar se puede preguntar, pero no instalar (esa Esme se actualiza con git). */
  instalable: boolean
  llaves: () => readonly string[]
  faro: () => string | null
  http: typeof fetch
  token: () => Promise<string | null>
  yo: () => { canales: { producto: string; canal: string }[] } | null
  instalacion: () => string
  guardado: { leer(): DatosGuardados; guardar(d: DatosGuardados): void }
  motor: () => Promise<Motor | null>
  /** Cuántas tareas del Taller están trabajando ahora. */
  taller: () => number
  ahora?: () => number
  alCambiar?: (e: EstadoActualizar) => void
  /** Por qué esta instalación se actualiza desde la web y no sola (firma-mac.ts), o null si puede sola. */
  porLaWeb?: () => string | null
}) {
  const ahora = d.ahora ?? Date.now
  const producto = EDICIONES[d.edicion].producto
  let fase: Fase = { estado: 'al-dia' }
  let comprobado: number | null = null
  let pendiente: { manifiesto: Manifiesto; notas: string; canal: Canal } | null = null
  let buscando: Promise<EstadoActualizar> | null = null
  /** El motor que descargó lo que está listo: el mismo es el que lo instala. */
  let motorListo: Motor | null = null

  /** Los canales que puedes escuchar: la Dev, solo el suyo; la normal, estable y beta si tu cuenta lo ve. */
  function canales(): Canal[] {
    if (d.edicion === 'esme-dev') return ['dev']
    const beta = d.yo()?.canales.some((c) => c.producto === 'esme' && c.canal === 'beta')
    return beta ? ['estable', 'beta'] : ['estable']
  }
  function canal(): Canal {
    const elegido = d.guardado.leer().canal
    return elegido && canales().includes(elegido) ? elegido : EDICIONES[d.edicion].canal
  }
  function estado(): EstadoActualizar {
    const f: Fase = fase.estado === 'lista' ? { ...fase, taller: d.taller() } : fase
    return { ...f, actual: d.version, canal: canal(), canales: canales(), comprobado, instalable: d.instalable, web: d.porLaWeb?.() ?? null }
  }
  const poner = (f: Fase) => { fase = f; const e = estado(); try { d.alCambiar?.(e) } catch { /* quien escucha no rompe esto */ } return e }

  /** Las cabeceras de la instalación y, si hay (o hace falta), la cuenta. null = este canal exige cuenta y no la hay. */
  async function cabeceras(c: Canal): Promise<Record<string, string> | null> {
    const t = await d.token().catch(() => null)
    if (!t && c !== 'estable') return null
    return { 'X-Esme-Instalacion': d.instalacion(), ...(t ? { Authorization: `Bearer ${t}` } : {}) }
  }

  async function preguntar(): Promise<EstadoActualizar> {
    if (!d.llaves().length) return poner({ estado: 'sin-llave' })
    const faro = d.faro()
    if (!faro) return poner({ estado: 'sin-faro' })
    if (!d.sistema) return poner({ estado: 'al-dia', nota: 'Aún no hay versiones de Esme para tu sistema.' })
    const c = canal()
    poner({ estado: 'buscando' })
    const cab = await cabeceras(c)
    if (!cab) return poner({ estado: 'error', motivo: `Entra con tu cuenta para recibir el canal ${c}.` })
    const q = new URLSearchParams({ sistema: d.sistema, version: d.version, instalacion: d.instalacion() })
    let r: Response
    try { r = await d.http(`${faro}/v1/actualizaciones/${producto}/${c}?${q}`, { headers: { accept: 'application/json', ...cab }, signal: AbortSignal.timeout(RELOJ_MS) }) }
    catch { return poner({ estado: 'error', motivo: 'No se llega al Faro: se vuelve a mirar más tarde.' }) }
    comprobado = ahora()
    if (r.status === 204) return poner({ estado: 'al-dia' })
    const cuerpo = await r.json().catch(() => null) as Record<string, unknown> | null
    if (r.status === 401) return poner({ estado: 'error', motivo: 'Entra con tu cuenta (o vuelve a entrar) para recibir este canal.' })
    if (r.status === 403) return poner({ estado: 'error', motivo: `Tu cuenta no ve el canal ${c}.` })
    if (!r.ok) return poner({ estado: 'error', motivo: texto(cuerpo?.mensaje) || `El Faro respondió ${r.status} al preguntar por versiones.` })
    const datos = d.guardado.leer()
    const clave = `${producto}/${c}`
    const dec = decidir({ respuesta: cuerpo, llaves: d.llaves(), producto, canal: c, version: d.version, sistema: d.sistema, ultimaSerie: datos.series?.[clave] ?? null })
    if (!dec.ok) return poner(dec.motivo === 'version' || dec.motivo === 'sistema' ? { estado: 'al-dia', nota: dec.detalle } : { estado: 'error', motivo: dec.detalle })
    // Aceptada: su serie queda como suelo. Un Faro no podrá volver a ofrecer una publicación anterior de este canal.
    d.guardado.guardar({ ...datos, series: { ...datos.series, [clave]: Math.max(dec.manifiesto.serie, datos.series?.[clave] ?? 0) } })
    pendiente = { manifiesto: dec.manifiesto, notas: dec.notas, canal: c }
    return poner({ estado: 'disponible', version: dec.manifiesto.version, notas: dec.notas })
  }

  return {
    estado,
    canal: () => ({ canal: canal(), canales: canales() }),

    /** Pregunta al Faro (una sola pregunta a la vez). Con una versión descargando o lista, no se toca nada. */
    buscar(): Promise<EstadoActualizar> {
      if (fase.estado === 'descargando' || fase.estado === 'lista') return Promise.resolve(estado())
      buscando ??= preguntar().catch((e) => poner({ estado: 'error', motivo: `No se pudo comprobar: ${e instanceof Error ? e.message : String(e)}` }))
        .finally(() => { buscando = null })
      return buscando
    },

    async descargar(): Promise<EstadoActualizar> {
      if (fase.estado !== 'disponible' || !pendiente) return estado()
      if (!d.instalable) return poner({ estado: 'error', motivo: 'Esta Esme corre desde el código: se actualiza con git, no desde aquí.' })
      // La nueva se baja desde la web: aquí no se descarga nada que luego no se pueda instalar.
      if (d.porLaWeb?.()) return estado()
      const faro = d.faro()
      if (!faro) return poner({ estado: 'sin-faro' })
      const { manifiesto, notas, canal: c } = pendiente
      const cab = await cabeceras(c)
      if (!cab) return poner({ estado: 'error', motivo: `Entra con tu cuenta para recibir el canal ${c}.` })
      const motor = await d.motor().catch(() => null)
      if (!motor) return poner({ estado: 'error', motivo: 'No se pudo cargar el actualizador de la app.' })
      try {
        const info = await motor.buscar({ url: `${faro}/v1/feed/${producto}/${c}/`, cabeceras: cab })
        if (!info) return poner({ estado: 'error', motivo: 'Esta instalación no puede actualizarse sola (por ejemplo, si no es un AppImage): descarga la nueva desde la web.' })
        // Antes de bajar un solo byte: lo que electron-updater va a descargar tiene que ser lo firmado.
        const ok = comprobarFeed(info, manifiesto, d.sistema)
        if (!ok.ok) return poner({ estado: 'error', motivo: ok.motivo })
        let visto = -1
        poner({ estado: 'descargando', version: manifiesto.version, porcentaje: 0 }); visto = 0
        await motor.descargar({ cabeceras: cab, alProgreso: (p) => {
          const n = Math.max(0, Math.min(100, Math.round(p)))
          if (n !== visto) { visto = n; poner({ estado: 'descargando', version: manifiesto.version, porcentaje: n }) }
        } })
        motorListo = motor
        return poner({ estado: 'lista', version: manifiesto.version, notas, taller: d.taller() })
      } catch (e) {
        return poner({ estado: 'error', motivo: `La descarga falló: ${e instanceof Error ? e.message : String(e)}` })
      }
    },

    /** Reinicia para instalar. Nunca con tareas del Taller en marcha: un reinicio las dejaría a medias. */
    instalar(): { ok: true } | { ok: false; error: string } {
      if (fase.estado !== 'lista' || !motorListo) return { ok: false, error: 'No hay ninguna versión descargada.' }
      const n = d.taller()
      if (n > 0) { poner(fase); return { ok: false, error: `Tu equipo tiene ${n} ${n === 1 ? 'tarea trabajando' : 'tareas trabajando'}: reinicia cuando terminen.` } }
      try { motorListo.instalar() } catch (e) { return { ok: false, error: `No se pudo instalar: ${e instanceof Error ? e.message : String(e)}` } }
      return { ok: true }
    },

    /** Cambia de canal (solo a uno de los tuyos) y vuelve a preguntar. */
    async ponerCanal(c: unknown): Promise<{ ok: true; estado: EstadoActualizar } | { ok: false; motivo: string }> {
      if (!canales().includes(c as Canal)) return { ok: false, motivo: d.edicion === 'esme-dev' ? 'Esme Dev solo escucha el canal dev.' : 'Tu cuenta no ve ese canal.' }
      if (fase.estado === 'descargando') return { ok: false, motivo: 'Espera a que termine la descarga.' }
      d.guardado.guardar({ ...d.guardado.leer(), canal: c as Canal })
      pendiente = null
      const e = poner({ estado: 'al-dia' })
      void this.buscar()
      return { ok: true, estado: e }
    },

    /** Entraste, saliste o cambió tu papel: si lo pendiente era de un canal que ya no es el tuyo, se olvida. */
    cuentaCambio(): EstadoActualizar {
      if (pendiente && pendiente.canal !== canal() && fase.estado === 'disponible') { pendiente = null; return poner({ estado: 'al-dia' }) }
      return poner(fase)
    },
  }
}

export type Actualizar = ReturnType<typeof crearActualizar>
