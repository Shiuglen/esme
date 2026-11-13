// Los fallos de este ordenador, agrupados por huella y versión, en <datos>/registro/fallos.json. Se guarda cuántas veces
// pasó cada uno y cuántas se enviaron ya (así lo que vuelve a pasar sale como la diferencia, no repetido). Un fichero roto
// no rompe nada: se empieza de cero. Como mucho TOPE fallos distintos; al pasarse, se olvida primero lo ya enviado y lo
// más viejo. Se escribe entero y de golpe (un .tmp y un rename): un corte a mitad no deja un JSON a medias.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Fallo } from './nucleo'

export const MODOS = ['preguntar', 'siempre', 'nunca'] as const
export type Modo = (typeof MODOS)[number]
export const TOPE = 100

export type Guardado = Fallo & { version: string; veces: number; enviadas: number; primera: string; ultima: string; tras_actualizar: boolean }
export type Datos = {
  formato: 1
  modo: Modo
  /** Hasta cuándo (ms) los volcados nativos ya están contados; null = aún no se ha mirado nunca. */
  volcados: number | null
  fallos: Guardado[]
}

const vacio = (): Datos => ({ formato: 1, modo: 'preguntar', volcados: null, fallos: [] })
const ESCRIBIR_CADA_MS = 1000

function sano(x: unknown): Datos {
  const d = x as Partial<Datos> | null
  if (!d || typeof d !== 'object' || d.formato !== 1 || !Array.isArray(d.fallos)) return vacio()
  const fallos = d.fallos.filter((f): f is Guardado => !!f && typeof f === 'object' && typeof f.huella === 'string' && typeof f.version === 'string'
    && Number.isSafeInteger(f.veces) && Number.isSafeInteger(f.enviadas))
  return { formato: 1, modo: MODOS.includes(d.modo as Modo) ? d.modo as Modo : 'preguntar', volcados: typeof d.volcados === 'number' ? d.volcados : null, fallos }
}

export function crearAlmacen(fichero: () => string, o: { ahora?: () => Date; tope?: number; reloj?: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout } } = {}) {
  const ahora = o.ahora ?? (() => new Date())
  const tope = o.tope ?? TOPE
  const reloj = o.reloj ?? { setTimeout, clearTimeout }
  let datos: Datos | null = null
  let escrito = 0
  let pendiente: ReturnType<typeof setTimeout> | null = null

  const leer = (): Datos => {
    if (datos) return datos
    try { datos = sano(JSON.parse(readFileSync(fichero(), 'utf8'))) } catch { datos = vacio() }
    return datos
  }

  /** Escribe ya, de golpe. Nunca lanza: está para cuando algo ya falló. */
  function volcar() {
    if (pendiente) { reloj.clearTimeout(pendiente); pendiente = null }
    if (!datos) return
    try {
      const f = fichero()
      mkdirSync(dirname(f), { recursive: true })
      writeFileSync(`${f}.tmp`, JSON.stringify(datos, null, 1), { mode: 0o600 })
      renameSync(`${f}.tmp`, f)
      escrito = ahora().getTime()
    } catch { /* sin disco no hay registro, pero la app sigue */ }
  }
  // Un fallo en bucle (un intervalo que lanza cada 10 ms) no puede convertirse en mil escrituras por segundo.
  function guardar() {
    const falta = escrito + ESCRIBIR_CADA_MS - ahora().getTime()
    if (falta <= 0) { volcar(); return }
    if (pendiente) return
    pendiente = reloj.setTimeout(() => { pendiente = null; volcar() }, falta)
    ;(pendiente as { unref?: () => void }).unref?.()
  }

  return {
    leer,
    volcar,

    /** Apunta un fallo. `nuevo`: esta huella no se había visto en esta versión. */
    anotar(f: Fallo, extra: { version: string; tras_actualizar: boolean }): { nuevo: boolean } {
      const d = leer()
      const cuando = ahora().toISOString()
      const ya = d.fallos.find((x) => x.huella === f.huella && x.version === extra.version)
      if (ya) {
        Object.assign(ya, { mensaje: f.mensaje, pila: f.pila, veces: ya.veces + 1, ultima: cuando, tras_actualizar: ya.tras_actualizar || extra.tras_actualizar })
        guardar()
        return { nuevo: false }
      }
      d.fallos.push({ ...f, version: extra.version, veces: 1, enviadas: 0, primera: cuando, ultima: cuando, tras_actualizar: extra.tras_actualizar })
      if (d.fallos.length > tope) {
        // primero se va lo ya enviado; entre iguales, lo que pasó hace más tiempo
        const orden = [...d.fallos].sort((a, b) => Number(a.enviadas < a.veces) - Number(b.enviadas < b.veces) || a.ultima.localeCompare(b.ultima))
        const fuera = new Set(orden.slice(0, d.fallos.length - tope))
        d.fallos = d.fallos.filter((x) => !fuera.has(x))
      }
      guardar()
      return { nuevo: true }
    },

    /** Del más reciente al más viejo. */
    lista: (): Guardado[] => [...leer().fallos].sort((a, b) => b.ultima.localeCompare(a.ultima)),
    /** Lo que aún no ha salido (o volvió a pasar desde que salió). */
    pendientes: (): Guardado[] => leer().fallos.filter((f) => f.veces > f.enviadas).sort((a, b) => b.ultima.localeCompare(a.ultima)),

    /** Lo enviado queda contado hasta `veces` (las que había al enviar: lo que pasó mientras tanto sigue pendiente). */
    marcarEnviados(enviados: { huella: string; version: string; veces: number }[]) {
      const d = leer()
      for (const e of enviados) {
        const f = d.fallos.find((x) => x.huella === e.huella && x.version === e.version)
        if (f) f.enviadas = Math.min(f.veces, Math.max(f.enviadas, e.veces))
      }
      volcar()
    },

    modo: (): Modo => leer().modo,
    ponerModo(m: Modo) { leer().modo = m; volcar() },
    volcados: (): number | null => leer().volcados,
    ponerVolcados(ms: number) { leer().volcados = ms; volcar() },

    /** Borra la lista (el modo se queda). */
    borrar() {
      const d = leer()
      d.fallos = []
      volcar()
    },

    /** Olvidar lo leído y volver a mirar el disco. */
    olvidar() { datos = null },
  }
}

export type Almacen = ReturnType<typeof crearAlmacen>
