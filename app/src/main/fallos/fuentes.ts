// De dónde salen los fallos, traducidos a una Entrada (sin Electron: se prueban con objetos de mentira). Cada fuente dice
// qué cuenta como fallo y qué no: una ventana que se cierra bien o un proceso que paramos nosotros no son fallos.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Entrada, Proceso, Tipo } from './nucleo'

/** Una ventana que se cayó (`render-process-gone`). Cerrarse bien no es un fallo. */
export function deVentanaCaida(d: { reason?: string; exitCode?: number }): Entrada | null {
  if (!d || d.reason === 'clean-exit') return null
  const tipo: Tipo = d.reason === 'crashed' || d.reason === 'oom' || d.reason === 'killed' ? 'caida' : 'salida'
  return { proceso: 'ventana', tipo, nombre: '', mensaje: `La ventana se cayó (${d.reason ?? 'sin motivo'}, código ${d.exitCode ?? '?'})`, pila: '' }
}

/** Otro proceso de Electron (`child-process-gone`): la tarjeta gráfica, un proceso de ayuda… Ni el cierre limpio ni
 *  el que matamos nosotros (al cerrar la ventana se para su proceso de terminales) cuentan. */
export function deProcesoHijo(d: { type?: string; reason?: string; exitCode?: number; name?: string; serviceName?: string }): Entrada | null {
  if (!d || d.reason === 'clean-exit' || d.reason === 'killed') return null
  const proceso: Proceso = d.type === 'GPU' ? 'gpu' : 'otro'
  const quien = d.type === 'GPU' ? 'El proceso de los gráficos' : `Un proceso de ayuda (${d.name || d.serviceName || d.type || 'sin nombre'})`
  return { proceso, tipo: d.reason === 'launch-failed' ? 'arranque' : 'caida', nombre: '', mensaje: `${quien} se cayó (${d.reason ?? 'sin motivo'}, código ${d.exitCode ?? '?'})`, pila: '' }
}

/** La ventana dejó de responder (`unresponsive`). */
export const deCuelgue = (): Entrada => ({ proceso: 'ventana', tipo: 'cuelgue', nombre: '', mensaje: 'La ventana dejó de responder', pila: '' })

/** La memoria (el proceso de Python) se cerró con error. Su nombre de error sale de la última línea del traceback. */
export function deCerebro(c: { codigo: number | null; senal: string | null; cola: string[]; motivo: string }): Entrada {
  const cola = c.cola.join('\n')
  const ultima = [...c.cola].reverse().find((l) => /^[A-Za-z_][\w.]*(Error|Exception|Exit|Interrupt)\b/.test(l.trim()))?.trim() ?? ''
  const nombre = ultima ? ultima.split(':')[0] : ''
  return {
    proceso: 'cerebro', tipo: c.senal ? 'caida' : 'salida', nombre,
    mensaje: ultima ? `${c.motivo}: ${ultima}` : c.motivo,
    pila: cola,
  }
}

/** Una cola de líneas que guarda solo las últimas `n` (lo último que dijo un proceso antes de caerse). */
export function colaDe(n: number) {
  const lineas: string[] = []
  return {
    meter(l: string) { lineas.push(l.length > 500 ? `${l.slice(0, 499)}…` : l); if (lineas.length > n) lineas.shift() },
    leer: () => [...lineas],
    vaciar() { lineas.length = 0 },
  }
}

/** Los volcados nativos (.dmp de Crashpad) que aparecieron después de `desde`. La primera vez (`desde` null) no cuenta
 *  los viejos: solo pone la marca. El volcado no se lee ni sale nunca: solo se cuenta. */
export function volcadosNuevos(carpeta: string, desde: number | null, ahora: number): { nuevos: number; hasta: number } {
  if (desde === null) return { nuevos: 0, hasta: ahora }
  let nuevos = 0
  let hasta = desde
  const mirar = (dir: string, hondo: number) => {
    let nombres: string[] = []
    try { nombres = readdirSync(dir) } catch { return }
    for (const n of nombres) {
      const ruta = join(dir, n)
      let st
      try { st = statSync(ruta) } catch { continue }
      if (st.isDirectory()) { if (hondo < 3) mirar(ruta, hondo + 1); continue }
      if (!n.endsWith('.dmp') || st.mtimeMs <= desde) continue
      nuevos++
      hasta = Math.max(hasta, st.mtimeMs)
    }
  }
  mirar(carpeta, 0)
  return { nuevos, hasta }
}

export const VOLCADO: Entrada = { proceso: 'nativo', tipo: 'caida', nombre: '', mensaje: 'Esme se cerró de golpe por un fallo nativo. El volcado se queda en tu ordenador.', pila: '' }
export const ARRANQUE: Entrada = { proceso: 'principal', tipo: 'arranque', nombre: '', mensaje: 'Esme se cerró antes de terminar de arrancar', pila: '' }

/** ¿Esta versión acaba de llegar por una actualización? `<datos>/actualizar/hecha.json` = {de, a, cuando, notas, avisada?}.
 *  Sí, si `a` es la versión que corre y, o aún no se avisó (`cuando` es la hora de instalar y puede ser vieja: instalada
 *  al salir y abierta días después, o un fallo muy temprano), o ya se avisó y `cuando` (el primer arranque de la nueva)
 *  fue hace menos de 24 h. Si falta o está roto, no (sin lanzar). */
export function trasActualizarDe(fichero: string, version: string, ahora: number): boolean {
  try {
    const h = JSON.parse(readFileSync(fichero, 'utf8')) as { a?: unknown; cuando?: unknown; avisada?: unknown } | null
    if (!h || typeof h !== 'object' || h.a !== version) return false
    if (h.avisada !== true) return true
    const cuando = typeof h.cuando === 'string' ? Date.parse(h.cuando) : NaN
    return Number.isFinite(cuando) && ahora - cuando >= 0 && ahora - cuando < 24 * 60 * 60 * 1000
  } catch { return false }
}

/** Lo que la ventana cuenta de sí misma, comprobado: nada de más tipos ni de textos sin tope. */
export function deLaVentana(x: unknown): Entrada | null {
  const p = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
  if (p.tipo !== 'excepcion' && p.tipo !== 'promesa') return null
  const texto = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
  const mensaje = texto(p.mensaje, 2000)
  const pila = texto(p.pila, 8000)
  if (!mensaje && !pila) return null
  return { proceso: 'ventana', tipo: p.tipo, nombre: texto(p.nombre, 80), mensaje, pila }
}

/** Un tope de ritmo: como mucho `n` cada `ventanaMs` (lo que pasa de ahí se descarta, no se acumula). */
export function ritmo(n: number, ventanaMs: number, ahora: () => number = Date.now) {
  const vistos: number[] = []
  return () => {
    const t = ahora()
    while (vistos.length && t - vistos[0] >= ventanaMs) vistos.shift()
    if (vistos.length >= n) return false
    vistos.push(t)
    return true
  }
}
