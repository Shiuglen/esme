// El registro local de la prueba de la v1 (docs/V1.md, «Cómo se mide»).
//
// La puerta de la v1 es de conducta, no de opinión: 3 de 5 personas aplican y conservan al menos un resultado en
// 3 días distintos de la primera semana, sin ayuda de operador. Para leerla hace falta saber, de cada probador, cuándo abre
// Esme y cuándo lanza, aplica o deshace una tarea, cuándo salta el relevo y cuándo algo falla. Eso es este fichero.
//
// Las reglas, por orden de importancia:
// 1. **Apagado hasta que el probador lo enciende** (en la bienvenida o en Ajustes › Sistema). El interruptor vive en
//    <datos de Esme>/registro/prueba.json; sin él, o roto, está apagado.
// 2. **No sale del ordenador.** Esme no lo envía a ningún sitio: el probador abre la carpeta y se lo manda a operador si quiere.
// 3. **Nunca texto libre.** Ni el encargo, ni rutas, ni el mensaje de un fallo (puede llevar un secreto o un nombre):
//    solo el tipo de hecho, el id al azar de la tarea, el id del motor, cuántos ficheros y la clase del fallo. Cada
//    línea se arma campo a campo desde el formato, así que lo que un llamador pase de más no llega al disco.
// 4. **Nunca rompe la app.** Si no puede escribir, calla.
//
// Formato (JSON Lines, una línea por hecho, en <datos de Esme>/registro/prueba.jsonl):
//   {"v":1,"t":"2026-11-09T21:30:00.000Z","dia":"2026-11-09","tipo":"aplicar","tarea":"k3x9a2b1","motor":"claude","ficheros":2}
// `t` es la hora universal (para ordenar); `dia`, la fecha en el reloj del probador (los «días distintos» de la puerta
// son los suyos, no los de quien lee). Lo lee scripts/puerta_v1.py; el ejemplo de tests/fixtures/registro-prueba/
// lo comparten las dos pruebas para que el formato no se separe.
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { claveRechazada, cuotaAgotada, errorDelProveedor, esTemporal, limiteDeRitmo, necesitaSesion, sesionMuerta } from './taller/fallos'

export const VERSION_REGISTRO = 1
const TOPE_BYTES = 5 * 1024 * 1024   // una semana de uso intenso son unos pocos KB: el tope solo para lo que se desboque

export type ClaseFallo = 'cuota' | 'clave' | 'cuenta' | 'ritmo' | 'red' | 'proveedor' | 'app' | 'otro'
export const CLASES_FALLO: readonly ClaseFallo[] = ['cuota', 'clave', 'cuenta', 'ritmo', 'red', 'proveedor', 'app', 'otro']
export type ComoRelevo = 'automático' | 'a mano' | 'adelantado'

/** Lo que pasa en el Taller y le importa a la prueba. */
export type HechoTaller =
  | { tipo: 'lanzar'; tarea: string; motor: string }
  | { tipo: 'aplicar'; tarea: string; motor: string; ficheros: number }
  | { tipo: 'deshacer'; tarea: string; motor: string }
  | { tipo: 'relevo'; tarea: string; de: string; motor: string; como: ComoRelevo }
  | { tipo: 'fallo'; tarea?: string; motor?: string; clase: ClaseFallo }
  // la tarea trabajó fuera de tu ordenador (donde/): por la clase del sitio y su huella, nunca su dirección. La prueba
  // de la v1 no lo apunta (campos() lo deja fuera); el registro de tu organización, sí.
  | { tipo: 'fuera'; tarea: string; clase: 'contenedor' | 'ssh' | 'nube'; huella?: string }
export type Hecho = { tipo: 'abrir' } | HechoTaller
export type Linea = { v: typeof VERSION_REGISTRO; t: string; dia: string } & (Hecho | { tipo: 'activar' } | { tipo: 'desactivar' })

export type EstadoRegistro = { activo: boolean; desde?: string; fichero: string; hechos: number }

const dos = (n: number) => String(n).padStart(2, '0')
/** La fecha del reloj del probador (no la de Greenwich): a las 23:30 de su martes sigue siendo martes. */
export const diaLocal = (d: Date): string => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`

/** La clase de un fallo, a partir de su mensaje, sin copiar el mensaje. El orden importa: la cuota agotada de OpenCode
 *  empieza por «Internal error» (que a secas sería del proveedor). */
export function claseDeFallo(mensaje: string): ClaseFallo {
  if (cuotaAgotada(mensaje)) return 'cuota'
  if (claveRechazada(mensaje)) return 'clave'
  if (necesitaSesion(mensaje) || sesionMuerta(mensaje)) return 'cuenta'
  if (limiteDeRitmo(mensaje)) return 'ritmo'
  if (esTemporal(mensaje)) return 'red'
  if (errorDelProveedor(mensaje)) return 'proveedor'
  return 'otro'
}

const ID = /^[A-Za-z0-9._-]{1,64}$/
const esId = (x: unknown): x is string => typeof x === 'string' && ID.test(x)
const esDia = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)

/** Solo los campos del formato, en su orden, y solo si están bien. null si el hecho no es del formato. */
function campos(h: { tipo?: unknown } & Record<string, unknown>): Record<string, unknown> | null {
  switch (h.tipo) {
    case 'abrir': case 'activar': case 'desactivar': return { tipo: h.tipo }
    case 'lanzar': return esId(h.tarea) && esId(h.motor) ? { tipo: h.tipo, tarea: h.tarea, motor: h.motor } : null
    case 'deshacer': return esId(h.tarea) && esId(h.motor) ? { tipo: h.tipo, tarea: h.tarea, motor: h.motor } : null
    case 'aplicar':
      return esId(h.tarea) && esId(h.motor) && Number.isInteger(h.ficheros) && (h.ficheros as number) >= 0
        ? { tipo: h.tipo, tarea: h.tarea, motor: h.motor, ficheros: h.ficheros } : null
    case 'relevo':
      return esId(h.tarea) && esId(h.de) && esId(h.motor) && (h.como === 'automático' || h.como === 'a mano' || h.como === 'adelantado')
        ? { tipo: h.tipo, tarea: h.tarea, de: h.de, motor: h.motor, como: h.como } : null
    case 'fallo': {
      if (!CLASES_FALLO.includes(h.clase as ClaseFallo)) return null
      if ((h.tarea !== undefined && !esId(h.tarea)) || (h.motor !== undefined && !esId(h.motor))) return null
      return { tipo: h.tipo, ...(h.tarea !== undefined ? { tarea: h.tarea } : {}), ...(h.motor !== undefined ? { motor: h.motor } : {}), clase: h.clase }
    }
    default: return null
  }
}

/** ¿Es una línea válida del registro? La usa la prueba del formato con el ejemplo que lee la terminal. */
export function esLinea(x: unknown): x is Linea {
  if (!x || typeof x !== 'object') return false
  const o = x as Record<string, unknown>
  if (o.v !== VERSION_REGISTRO || typeof o.t !== 'string' || Number.isNaN(Date.parse(o.t)) || !esDia(o.dia)) return false
  const c = campos(o)
  if (!c) return false
  // ni un campo de más: lo que no es del formato no puede estar en el fichero
  return Object.keys(o).every((k) => k === 'v' || k === 't' || k === 'dia' || k in c)
}

export function registroPrueba(carpeta: string, o: { ahora?: () => Date; topeBytes?: number } = {}) {
  const ahora = o.ahora ?? (() => new Date())
  const tope = o.topeBytes ?? TOPE_BYTES
  const interruptor = join(carpeta, 'prueba.json')
  const fichero = join(carpeta, 'prueba.jsonl')

  const leerInterruptor = (): { activo: boolean; desde?: string } => {
    try {
      const j = JSON.parse(readFileSync(interruptor, 'utf8')) as { activo?: unknown; desde?: unknown }
      return j.activo === true ? { activo: true, ...(typeof j.desde === 'string' ? { desde: j.desde } : {}) } : { activo: false }
    } catch { return { activo: false } }
  }
  const contar = (): number => { try { return readFileSync(fichero, 'utf8').split('\n').filter((l) => l.trim()).length } catch { return 0 } }
  const escribir = (h: Record<string, unknown>): void => {
    const c = campos(h)
    if (!c) return
    try {
      mkdirSync(carpeta, { recursive: true })
      try { if (statSync(fichero).size >= tope) return } catch {}
      const d = ahora()
      appendFileSync(fichero, JSON.stringify({ v: VERSION_REGISTRO, t: d.toISOString(), dia: diaLocal(d), ...c }) + '\n')
    } catch {}
  }
  const estado = (): EstadoRegistro => ({ ...leerInterruptor(), fichero, hechos: contar() })

  return {
    estado,
    /** Lo enciende el probador. Apunta que se encendió: es su primer día en el registro. */
    activar(): EstadoRegistro {
      if (!leerInterruptor().activo) {
        try {
          mkdirSync(carpeta, { recursive: true })
          writeFileSync(interruptor, JSON.stringify({ v: VERSION_REGISTRO, activo: true, desde: ahora().toISOString() }) + '\n')
          escribir({ tipo: 'activar' })
        } catch {}
      }
      return estado()
    },
    /** Lo apaga el probador. Lo ya escrito se queda: es suyo, y lo borra él si quiere. */
    desactivar(): EstadoRegistro {
      if (leerInterruptor().activo) {
        escribir({ tipo: 'desactivar' })
        try { writeFileSync(interruptor, JSON.stringify({ v: VERSION_REGISTRO, activo: false }) + '\n') } catch {}
      }
      return estado()
    },
    /** Apunta un hecho si el registro está encendido. Nunca lanza. */
    anotar(h: Hecho): void {
      try { if (leerInterruptor().activo) escribir(h as unknown as Record<string, unknown>) } catch {}
    },
  }
}
export type RegistroPrueba = ReturnType<typeof registroPrueba>
