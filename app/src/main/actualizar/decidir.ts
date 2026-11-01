// Si una versión se acepta (spec 2026-10-31-esme-dev-y-faro §5.4): el Faro decide quién ve qué y cuándo, pero lo que es
// auténtico lo decide la firma del creador. Aquí se comprueba, sin red y sin Electron, todo lo que la app exige antes de
// enseñarte una versión y, después, antes de dejar que electron-updater la descargue. Un Faro comprometido puede callar,
// pero no puede colarte una versión que no se firmó, de otra edición o canal, más vieja que la tuya o con otras notas.
import { createHash } from 'node:crypto'
import { leerManifiesto, type Canal, type FicheroManifiesto, type Manifiesto, type Producto, type Sistema } from './manifiesto'
import { compararSemver } from './semver'

export type Motivo = 'respuesta' | 'firma' | 'producto' | 'canal' | 'version' | 'serie' | 'sistema' | 'notas'
export type Decision =
  | { ok: true; manifiesto: Manifiesto; fichero: FicheroManifiesto; notas: string }
  | { ok: false; motivo: Motivo; detalle: string }

const no = (motivo: Motivo, detalle: string): Decision => ({ ok: false, motivo, detalle })

/** Lo que responde `GET /v1/actualizaciones/:producto/:canal` (Anexo A) frente a lo que es esta instalación. */
export function decidir(o: {
  respuesta: unknown; llaves: readonly string[]; producto: Producto; canal: Canal; version: string; sistema: Sistema | null; ultimaSerie: number | null
}): Decision {
  const r = (o.respuesta && typeof o.respuesta === 'object' ? o.respuesta : {}) as { manifiesto?: unknown; firma?: unknown; notas?: unknown; fichero?: { nombre?: unknown } }
  if (typeof r.manifiesto !== 'string' || typeof r.firma !== 'string') return no('respuesta', 'El Faro respondió algo que no es una versión firmada.')
  if (!o.llaves.length) return no('firma', 'Esta Esme no tiene la llave de versiones: no puede comprobar ninguna.')
  const l = leerManifiesto(r.manifiesto, r.firma, o.llaves)
  if (!l.ok) return no('firma', l.motivo)
  const m = l.manifiesto
  if (m.producto !== o.producto) return no('producto', `La versión es de ${m.producto}, no de ${o.producto}: no se instala aquí.`)
  if (m.canal !== o.canal) return no('canal', `La versión es del canal ${m.canal} y escuchas el ${o.canal}.`)
  let mayor = false
  try { mayor = compararSemver(m.version, o.version) > 0 } catch { mayor = false }
  if (!mayor) return no('version', `La ${m.version} no es más nueva que la tuya (${o.version}): nunca se va hacia atrás.`)
  if (o.ultimaSerie !== null && m.serie < o.ultimaSerie) return no('serie', `Esta publicación (serie ${m.serie}) es anterior a una que ya aceptaste (serie ${o.ultimaSerie}).`)
  const tuyos = m.ficheros.filter((f) => f.sistema === o.sistema)
  if (!o.sistema || !tuyos.length) return no('sistema', `La ${m.version} aún no está para tu sistema${o.sistema ? ` (${o.sistema})` : ''}.`)
  // Las notas que se enseñan son parte de lo firmado: un Faro no puede contarte otra historia sobre la misma versión.
  const notas = typeof r.notas === 'string' ? r.notas : ''
  if (createHash('sha256').update(notas, 'utf8').digest('hex') !== m.notas_sha256) return no('notas', 'Las notas de la versión no son las que se firmaron.')
  // El Faro dice qué fichero te toca (un AppImage o un .deb, por ejemplo); solo vale si es de los firmados para ti.
  const pedido = typeof r.fichero?.nombre === 'string' ? tuyos.find((f) => f.nombre === r.fichero!.nombre) : undefined
  return { ok: true, manifiesto: m, fichero: pedido ?? tuyos[0], notas }
}

/** Lo que electron-updater leyó del feed (`latest*.yml`): solo lo que se compara. */
export type InfoFeed = { version: string; files?: { url: string; sha512?: string; size?: number }[]; path?: string; sha512?: string; packages?: unknown }

/** La ruta como la ve electron-updater (sin decodificar: así compara las extensiones) y el nombre del fichero. */
const rutaDe = (url: string) => {
  try { return new URL(url, 'https://faro.invalido/').pathname } catch { return '' }
}
const nombreDe = (url: string) => {
  try { return decodeURIComponent(rutaDe(url).split('/').pop() ?? '') } catch { return '' }
}

type Familia = 'linux' | 'win' | 'mac'
const familiaDe = (s: Sistema) => s.slice(0, s.indexOf('-')) as Familia
/** Los actualizadores de electron-updater 6 para lo que Esme publica en cada sistema (electron-builder.yml: AppImage y
 *  deb, el exe de NSIS y el zip de macOS): el tipo que instala cada uno y los que descarta si no lo encuentra. */
const ACTUALIZADORES: Record<Familia, { tipo: string; descarta?: string[] }[]> = {
  linux: [{ tipo: 'AppImage', descarta: ['rpm', 'deb', 'pacman'] }, { tipo: 'deb', descarta: ['AppImage', 'rpm', 'pacman'] }],
  win: [{ tipo: 'exe' }],
  mac: [{ tipo: 'zip', descarta: ['pkg', 'dmg'] }],
}
const acabaEn = (ruta: string, tipo: string) => ruta.toLowerCase().endsWith(`.${tipo.toLowerCase()}`)
/** Lo que bajaría ese actualizador si en `rutas` no está su tipo (Provider.findFile coge otro fichero), o undefined. */
function otroEnSuLugar(rutas: string[], a: { tipo: string; descarta?: string[] }): string | undefined {
  if (!rutas.length || rutas.some((r) => acabaEn(r, a.tipo))) return undefined
  return a.descarta ? rutas.find((r) => !a.descarta!.some((t) => acabaEn(r, t))) : rutas[0]
}

/**
 * Antes de descargar: cada fichero que electron-updater podría bajar tiene que estar en el manifiesto firmado con el
 * mismo sha512 (y el mismo tamaño, si lo dice), y ser de tu sistema. electron-updater comprueba después el fichero
 * contra ese sha512, así que lo que llega a tu disco es lo que el creador firmó; y como solo hay ficheros de tu sistema
 * y del tipo que instala tu actualizador, lo que instala es tu Esme y no la de otro sistema encima de la tuya.
 */
export function comprobarFeed(info: InfoFeed, m: Manifiesto, sistema: Sistema | null): { ok: true } | { ok: false; motivo: string } {
  const no = (motivo: string) => ({ ok: false as const, motivo })
  if (info.version !== m.version) return no(`El Faro ofreció la ${info.version} para descargar y la firmada es la ${m.version}: no se descarga.`)
  if (info.packages != null) return no('El feed trae paquetes que no están en la versión firmada: no se descarga.')
  const ficheros = info.files?.length ? info.files : info.path ? [{ url: info.path, sha512: info.sha512 }] : []
  if (!ficheros.length) return no('El feed no trae ningún fichero que descargar.')
  if (!sistema) return no('El feed no trae ningún fichero firmado para tu sistema.')
  const familia = familiaDe(sistema)
  let paraTi = false
  const vistos: { ruta: string; url: string }[] = []
  for (const f of ficheros) {
    const nombre = nombreDe(f.url)
    const firmado = m.ficheros.find((x) => x.nombre === nombre)
    if (!firmado) return no(`«${nombre}» no está en la versión firmada: no se descarga.`)
    if (f.sha512 !== firmado.sha512) return no(`El sha512 de «${nombre}» no es el firmado: no se descarga.`)
    if (f.size != null && f.size !== firmado.tamano) return no(`El tamaño de «${nombre}» no es el firmado: no se descarga.`)
    // Firmado no basta: un .exe en el feed de Linux cuadra con su sha512, y el actualizador lo pondría en el sitio de tu
    // AppImage. En macOS el feed trae las dos arquitecturas y el actualizador elige la suya.
    if (firmado.sistema !== sistema && !(familia === 'mac' && familiaDe(firmado.sistema) === 'mac')) {
      return no(`«${nombre}» es para ${firmado.sistema} y esta Esme es de ${sistema}: no se descarga.`)
    }
    if (firmado.sistema === sistema) paraTi = true
    vistos.push({ ruta: rutaDe(f.url), url: f.url })
  }
  if (!paraTi) return no('El feed no trae ningún fichero firmado para tu sistema.')
  // Si falta el tipo que instala tu actualizador, electron-updater coge otro fichero del feed (un .blockmap, un .deb en el
  // sitio del AppImage). En macOS mira antes la arquitectura: se comprueban los ficheros de cada una y todos juntos.
  const arm = (v: { ruta: string; url: string }) => v.ruta.includes('arm64') || v.url.includes('arm64')
  const grupos = familia === 'mac' ? [vistos, vistos.filter(arm), vistos.filter((v) => !arm(v))] : [vistos]
  for (const a of ACTUALIZADORES[familia]) {
    for (const g of grupos) {
      const otro = otroEnSuLugar(g.map((v) => v.ruta), a)
      if (otro !== undefined) return no(`En el feed falta el .${a.tipo} y el actualizador bajaría «${nombreDe(otro)}» en su lugar: no se descarga.`)
    }
  }
  return { ok: true }
}
