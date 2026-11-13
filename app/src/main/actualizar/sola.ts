// Las actualizaciones que se instalan solas: cuándo se puede y cuándo conviene. Sin Electron, para probarlo entero.
//
// Lo que se decide aquí NO es si una versión vale (eso es la firma, en decidir.ts), sino el momento:
// - Descargar: en cuanto el Faro ofrece una versión firmada, si tu Esme puede instalarla.
// - Instalar en silencio: al salir de Esme, o en un rato en que nadie la usa (ventana cerrada o el ordenador quieto
//   10 minutos), nunca con una tarea del Taller trabajando ni con algo programado a punto de empezar.
// - Si en tu sistema instalar pide tu contraseña (un .deb) o tiene que pasar por la web (macOS sin la firma de Apple),
//   no se hace solo: se baja lo que se pueda y se te pide.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type ModoActualizar = 'sola' | 'preguntar'
/** Cómo se instala una versión en esta Esme:
 *  - `silenciosa`: sin preguntar nada (Windows con su instalador por usuario, una AppImage, macOS firmada);
 *  - `con-permiso`: pide la contraseña del sistema (.deb, .rpm, pacman) o permiso de administrador (Windows
 *    instalada «para todos»), así que se te pregunta antes;
 *  - `web`: se baja desde la web (macOS sin la firma de Apple: Squirrel no la instalaría);
 *  - `no`: no se puede desde aquí (corre desde el código, es un formato que el actualizador no conoce, o una
 *    AppImage en una carpeta donde Esme no puede escribir). */
export type Forma = 'silenciosa' | 'con-permiso' | 'web' | 'no'

export const MODO_POR_DEFECTO: ModoActualizar = 'sola'
/** Cuánto tiene que estar quieto el ordenador para que una ventana abierta no cuente como «la estás usando». */
export const QUIETO_S = 10 * 60
/** Lo programado que empieza dentro de este rato frena el reinicio: empezaría con Esme a medio arrancar. */
export const MARGEN_PROGRAMADA_MS = 15 * 60 * 1000
/** Desde que la versión está lista hasta que se puede instalar sola: que no se reinicie en tu cara recién descargada. */
export const ESPERA_LISTA_MS = 60 * 1000

export function formaDeInstalar(o: {
  plataforma: NodeJS.Platform; empaquetada: boolean
  /** La ruta de la AppImage (variable APPIMAGE) si Esme corre desde una. */
  appimage?: string | null
  /** Lo que electron-builder deja en `resources/package-type` en Linux (deb, rpm, pacman), o null. */
  paqueteLinux?: string | null
  /** Por qué se actualiza desde la web (firma-mac.ts), o null. */
  porLaWeb?: string | null
  /** Si Esme puede escribir en la carpeta donde está instalada (se prueba escribiendo). En Windows instalada «para
   *  todos» no puede: el instalador pediría permiso de administrador en mitad de un rato en que no estás. Y una
   *  AppImage en una carpeta ajena no se puede cambiar por la nueva. Sin dato, se supone que sí. */
  carpetaEscribible?: boolean | null
}): Forma {
  if (!o.empaquetada) return 'no'
  if (o.plataforma === 'win32') return o.carpetaEscribible === false ? 'con-permiso' : 'silenciosa'
  if (o.plataforma === 'darwin') return o.porLaWeb ? 'web' : 'silenciosa'
  if (o.plataforma === 'linux') {
    if (o.appimage) return o.carpetaEscribible === false ? 'no' : 'silenciosa'
    return o.paqueteLinux && ['deb', 'rpm', 'pacman'].includes(o.paqueteLinux.trim()) ? 'con-permiso' : 'no'
  }
  return 'no'
}

/** Si una versión disponible se baja ya, sin esperar a que pulses: solo en modo `sola` y si luego se podrá instalar
 *  desde aquí (con tu contraseña también: así, cuando dices que sí, el reinicio es inmediato). */
export const descargaSola = (modo: ModoActualizar, forma: Forma) => modo === 'sola' && (forma === 'silenciosa' || forma === 'con-permiso')

/** Si al salir de Esme se instala lo descargado (electron-updater lo hace en el `quit`): solo si es en silencio. */
export const instalaAlSalir = (modo: ModoActualizar, forma: Forma) => modo === 'sola' && forma === 'silenciosa'

export type Momento = {
  modo: ModoActualizar; forma: Forma
  /** Tareas que un reinicio dejaría a medias (tareasVivas). */
  taller: number
  /** Cuándo empieza lo próximo programado (ms), o null. */
  proximaProgramada: number | null
  ventanaVisible: boolean
  /** Segundos que lleva quieto el ordenador (powerMonitor.getSystemIdleTime). */
  quietoS: number
  /** Cuándo quedó lista la versión (ms). */
  listaDesde: number
  ahora: number
}
export type Veredicto = { instalar: true } | { instalar: false; por: 'modo' | 'forma' | 'taller' | 'programada' | 'en-uso' | 'recien' }

/** ¿Es ahora un buen momento para reiniciar e instalar sin preguntar? */
export function momentoDeInstalar(m: Momento): Veredicto {
  if (m.modo !== 'sola') return { instalar: false, por: 'modo' }
  if (m.forma !== 'silenciosa') return { instalar: false, por: 'forma' }
  if (m.taller > 0) return { instalar: false, por: 'taller' }
  if (m.proximaProgramada !== null && m.proximaProgramada - m.ahora < MARGEN_PROGRAMADA_MS) return { instalar: false, por: 'programada' }
  if (m.ventanaVisible && m.quietoS < QUIETO_S) return { instalar: false, por: 'en-uso' }
  if (m.ahora - m.listaDesde < ESPERA_LISTA_MS) return { instalar: false, por: 'recien' }
  return { instalar: true }
}

// ── Lo que sobrevive al reinicio ─────────────────────────────────────────────────────────────────────────────────────
// Dos ficheros pequeños en <datos>/actualizar:
// - hecha.json: qué se instaló (de, a, notas, cuando). La nueva lo lee al arrancar para decirte «Esme se actualizó» una
//   vez, y el informe de fallos marca lo que falla en las 24 h siguientes (fallos/). Si al arrancar la versión no es la
//   esperada, la instalación no llegó a hacerse y se dice.
// - relanzar.json: que la nueva arranque sin ventana si la vieja no la tenía (el actualizador la relanza sin argumentos).

export type Hecha = { de: string; a: string; cuando: string; notas: string; avisada?: boolean }
const VIGENCIA_RELANZAR_MS = 15 * 60 * 1000

function escribir(fichero: string, datos: unknown) {
  mkdirSync(join(fichero, '..'), { recursive: true })
  writeFileSync(`${fichero}.tmp`, JSON.stringify(datos), { mode: 0o600 })
  renameSync(`${fichero}.tmp`, fichero)
}
function leer<T>(fichero: string): T | null {
  try { return JSON.parse(readFileSync(fichero, 'utf8')) as T } catch { return null }
}

export function anotarHecha(carpeta: string, h: Omit<Hecha, 'avisada'>): void {
  try { escribir(join(carpeta, 'hecha.json'), h) } catch { /* si no se puede anotar, se instala igual: solo se pierde el aviso */ }
}

export type AlArrancar =
  | { que: 'nada' }
  | { que: 'actualizada'; de: string; a: string; notas: string }
  | { que: 'no-se-instalo'; a: string }

/** Lo que dice hecha.json al arrancar esta versión. Avisa una sola vez, la primera que arranca la nueva (aunque sea
 *  días después de instalarse al salir): desde ese momento el fichero se queda 24 h, con `cuando` puesto a ese primer
 *  arranque, para que el informe de fallos marque lo que falle recién actualizada. Luego se borra. */
export function leerAlArrancar(carpeta: string, version: string, ahora: number): AlArrancar {
  const fichero = join(carpeta, 'hecha.json')
  const h = leer<Hecha>(fichero)
  if (!h || typeof h.a !== 'string' || typeof h.de !== 'string') { if (h) rmSync(fichero, { force: true }); return { que: 'nada' } }
  const cuando = Date.parse(h.cuando)
  const vieja = !Number.isFinite(cuando) || ahora - cuando > 24 * 60 * 60 * 1000
  if (h.a !== version) {
    // Corre otra versión: o la instalación no se hizo (sigue la de antes), o vino otra después. Solo lo primero se cuenta.
    rmSync(fichero, { force: true })
    return h.de === version && !vieja ? { que: 'no-se-instalo', a: h.a } : { que: 'nada' }
  }
  if (h.avisada) { if (vieja) rmSync(fichero, { force: true }); return { que: 'nada' } }
  try { escribir(fichero, { ...h, cuando: new Date(ahora).toISOString(), avisada: true }) } catch { /* el aviso podrá repetirse: mejor que perderlo */ }
  return { que: 'actualizada', de: h.de, a: h.a, notas: typeof h.notas === 'string' ? h.notas : '' }
}

export function pedirRelanzar(carpeta: string, o: { oculta: boolean; ahora: number }): void {
  try { escribir(join(carpeta, 'relanzar.json'), { oculta: o.oculta, cuando: new Date(o.ahora).toISOString() }) } catch { /* arrancará con ventana */ }
}

/** Al arrancar: si la vieja pidió que la nueva arranque sin ventana. Se consume (vale una vez) y caduca a los 15 min. */
export function tomarRelanzar(carpeta: string, ahora: number): { oculta: boolean } | null {
  const fichero = join(carpeta, 'relanzar.json')
  const r = leer<{ oculta?: unknown; cuando?: unknown }>(fichero)
  if (!r) return null
  rmSync(fichero, { force: true })
  const cuando = Date.parse(String(r.cuando))
  if (!Number.isFinite(cuando) || ahora - cuando > VIGENCIA_RELANZAR_MS || ahora < cuando - 60_000) return null
  return { oculta: r.oculta === true }
}

/** Una Esme relanzada por una actualización puede arrancar antes de que la vieja termine de cerrarse (la AppImage nueva
 *  se lanza justo antes de salir), y entonces no consigue ser la única. En vez de rendirse y dejarte sin Esme, espera su
 *  turno un rato. `pedir` es `app.requestSingleInstanceLock`. Bloquea el arranque a propósito: aún no hay ventana. */
export function esperarTurno(pedir: () => boolean, o: { maxMs: number; pasoMs?: number; dormir?: (ms: number) => void }): boolean {
  const paso = o.pasoMs ?? 250
  const dormir = o.dormir ?? ((ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) })
  for (let esperado = 0; esperado < o.maxMs; esperado += paso) {
    dormir(paso)
    if (pedir()) return true
  }
  return false
}
