// El registro de auditoría de una organización (spec 2026-11-13-empresa): qué se lanzó, con qué IA, qué permiso se dio
// o se negó, qué regla bloqueó, cómo acabó (con su recibo), qué se aplicó y qué se deshizo. Solo-añadir, en JSON Lines,
// y encadenado: cada entrada lleva el sha256 de la anterior (`prev`) y el suyo (`h`, del JSON canónico de todo lo
// demás), así que retocar una línea, quitarla o cambiarla de sitio se nota y `verificar` dice en qué línea.
//
// Como el registro de la prueba (registro-prueba.ts): nunca el texto de la tarea, ni rutas, ni contenido de ficheros.
// Solo clases, ids y números, campo a campo desde una lista: lo que un llamador pase de más no llega al disco. La
// carpeta va por su huella. Rota por tamaño en ficheros numerados, con la cadena enlazada de uno a otro; la poda por
// retención borra ficheros enteros y deja anotado dónde seguía la cadena.
//
// Lo que la cadena no puede: si alguien reescribe el registro ENTERO desde una línea (recalculando todo), solo se nota
// comparando la cabeza (`cabeza()`: número y huella de la última entrada) con una copia que guarde la organización.
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { canonicoJson } from './firma'

export const VERSION_AUDITORIA = 1
export const GENESIS = '0'.repeat(64)
const TOPE_FICHERO = 1024 * 1024   // un mes de uso intenso son unos cientos de KB

// 'fuera': lo que pasa fuera de esta ventana, y `donde` dice dónde. Desde un chat (mensajeria/): donde = el canal, de = la
// huella del chat, por = la de quien escribió, estado = qué hizo. Una tarea que trabajó en otro sitio (donde/): donde = la
// clase del sitio (contenedor, ssh o nube) y huella = la del destino mezclada con la organización, nunca su dirección.
export type TipoHecho = 'politica' | 'quitar' | 'lanzar' | 'bloqueo' | 'permiso' | 'resultado' | 'aplicar' | 'deshacer' | 'relevo' | 'aviso-gasto' | 'fuera'
export const TIPOS: readonly TipoHecho[] = ['politica', 'quitar', 'lanzar', 'bloqueo', 'permiso', 'resultado', 'aplicar', 'deshacer', 'relevo', 'aviso-gasto', 'fuera']

/** Lo que se puede anotar. Todo son ids, clases y números. */
export type HechoAuditoria = {
  tipo: TipoHecho
  tarea?: string; proveedor?: string; modelo?: string; esfuerzo?: string; carpeta?: string; coste?: number; origen?: string
  regla?: string; donde?: string; clase?: string; concedido?: boolean; por?: string; estado?: string; recibo?: string
  ficheros?: number; de?: string; organizacion?: string; version?: number; huella?: string; periodo?: string; fraccion?: number
}
export type Entrada = HechoAuditoria & { v: number; n: number; t: string; quien: string; prev: string; h: string }

// Los campos que pueden llegar al disco, y de qué forma. El resto se cae.
const TEXTOS = ['tarea', 'proveedor', 'modelo', 'esfuerzo', 'carpeta', 'origen', 'regla', 'donde', 'clase', 'por', 'estado', 'recibo', 'de', 'organizacion', 'huella', 'periodo'] as const
const NUMEROS = ['coste', 'ficheros', 'version', 'fraccion'] as const
const ID = /^[A-Za-z0-9._:/@+-]{1,160}$/
export const COLUMNAS = ['n', 't', 'quien', 'tipo', ...TEXTOS, ...NUMEROS, 'concedido', 'prev', 'h'] as const

/** La huella de una carpeta: no deja leer la ruta, pero dos tareas en la misma carpeta llevan la misma. */
export const huellaCarpeta = (ruta: string, organizacion: string): string =>
  createHash('sha256').update(`${organizacion}\u0000${ruta}`, 'utf8').digest('hex').slice(0, 16)

/** El hecho, campo a campo: solo lo que está en la lista y con su forma. null si el tipo no es de los conocidos. */
export function limpiar(h: HechoAuditoria): HechoAuditoria | null {
  if (!h || !TIPOS.includes(h.tipo)) return null
  const x: HechoAuditoria = { tipo: h.tipo }
  const r = x as Record<string, unknown>, o = h as Record<string, unknown>
  for (const k of TEXTOS) if (typeof o[k] === 'string' && ID.test(o[k] as string)) r[k] = o[k]
  for (const k of NUMEROS) {
    const v = o[k]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) r[k] = Math.round(v * 1e6) / 1e6
  }
  if (typeof h.concedido === 'boolean') x.concedido = h.concedido
  return x
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')
const huellaDe = (e: Omit<Entrada, 'h'>) => sha256(canonicoJson(e))

/** La entrada que sigue a `antes` (null: la primera de todas). Devuelve la entrada y su línea exacta. */
export function encadenar(antes: { n: number; h: string } | null, hecho: HechoAuditoria, quien: string, ahora: number): { entrada: Entrada; linea: string } | null {
  const x = limpiar(hecho)
  if (!x) return null
  const cuerpo = { ...x, v: VERSION_AUDITORIA, n: (antes?.n ?? 0) + 1, t: new Date(ahora).toISOString(), quien: ID.test(quien) ? quien : 'desconocido', prev: antes?.h ?? GENESIS }
  const entrada = { ...cuerpo, h: huellaDe(cuerpo) } as Entrada
  return { entrada, linea: canonicoJson(entrada) }
}

export type Comprobacion =
  | { ok: true; entradas: number; cabeza: { n: number; h: string } | null; desde: number }
  | { ok: false; linea: number; motivo: string; entradas: number }

/** Recorre la cadena. `linea` es la primera que no cuadra (contando desde 1 en el texto que se le pasa). `inicio`:
 *  dónde empieza la cadena si lo anterior se podó (por defecto, el principio de todo). */
export function verificar(lineas: readonly string[], inicio: { n: number; h: string } = { n: 0, h: GENESIS }): Comprobacion {
  let antes = inicio, entradas = 0
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i]
    if (!l.trim() && i === lineas.length - 1) break   // el salto final
    const fallo = (motivo: string): Comprobacion => ({ ok: false, linea: i + 1, motivo, entradas })
    let e: Entrada
    try { e = JSON.parse(l) } catch { return fallo('no se puede leer: está cortada o retocada') }
    if (!e || typeof e !== 'object' || typeof e.h !== 'string') return fallo('no es una entrada del registro')
    let canon: string
    try { canon = canonicoJson(e) } catch { return fallo('lleva valores que no son del registro') }
    if (canon !== l) return fallo('está retocada: no es como se escribió')
    const { h, ...cuerpo } = e
    if (huellaDe(cuerpo) !== h) return fallo('está retocada: su contenido no da su huella')
    if (e.prev !== antes.h) return fallo(`no sigue a la anterior: falta, sobra o se movió una entrada`)
    if (e.n !== antes.n + 1) return fallo(`el número salta de ${antes.n} a ${e.n}`)
    antes = { n: e.n, h }
    entradas++
  }
  return { ok: true, entradas, cabeza: entradas ? antes : (inicio.n ? inicio : null), desde: inicio.n + 1 }
}

const csvCelda = (v: unknown): string => {
  if (v === undefined || v === null) return ''
  let s = String(v)
  // una hoja de cálculo ejecuta lo que empieza por = + - @: se neutraliza
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
/** El registro como CSV, con todas las columnas siempre en el mismo orden (las huellas incluidas: se puede comprobar). */
export function aCsv(entradas: readonly Entrada[]): string {
  const filas = [COLUMNAS.join(',')]
  for (const e of entradas) filas.push(COLUMNAS.map((c) => csvCelda((e as Record<string, unknown>)[c])).join(','))
  return filas.join('\n') + '\n'
}

// ── El guardado: ficheros numerados que rotan por tamaño ──

function terminaEnSalto(ruta: string): boolean {
  try {
    const t = statSync(ruta).size
    if (!t) return true
    const fd = openSync(ruta, 'r'), b = Buffer.alloc(1)
    try { readSync(fd, b, 0, 1, t - 1) } finally { closeSync(fd) }
    return b[0] === 10
  } catch { return true }
}

const NOMBRE = /^auditoria-(\d{6})\.jsonl$/
const nombre = (i: number) => `auditoria-${String(i).padStart(6, '0')}.jsonl`

export class Auditoria {
  private cabezaActual: { n: number; h: string } | null | undefined
  private readonly tope: number
  private readonly ahora: () => number
  constructor(private readonly dir: string, o: { topeBytes?: number; ahora?: () => number } = {}) {
    this.tope = o.topeBytes ?? TOPE_FICHERO
    this.ahora = o.ahora ?? Date.now
  }

  /** Los ficheros, del más viejo al más nuevo. */
  ficheros(): { i: number; ruta: string }[] {
    if (!existsSync(this.dir)) return []
    return readdirSync(this.dir).map((f) => NOMBRE.exec(f)).filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ i: Number(m[1]), ruta: join(this.dir, m[0]) })).sort((a, b) => a.i - b.i)
  }
  private lineas(ruta: string): string[] {
    const t = readFileSync(ruta, 'utf8')
    const ls = t.split('\n')
    if (ls.at(-1) === '') ls.pop()
    return ls
  }
  /** Dónde seguía la cadena antes del primer fichero que queda (si se podó algo). */
  private inicio(): { n: number; h: string } {
    try { const p = JSON.parse(readFileSync(join(this.dir, 'poda.json'), 'utf8')); if (Number.isInteger(p.n) && typeof p.h === 'string') return { n: p.n, h: p.h } } catch { /* sin poda */ }
    return { n: 0, h: GENESIS }
  }

  /** La última entrada escrita: su número y su huella. Es lo que una organización guarda para notar una reescritura. */
  cabeza(): { n: number; h: string } | null {
    if (this.cabezaActual !== undefined) return this.cabezaActual
    const fs = this.ficheros()
    for (let k = fs.length - 1; k >= 0; k--) {
      const ls = this.lineas(fs[k].ruta)
      for (let j = ls.length - 1; j >= 0; j--) {
        try { const e = JSON.parse(ls[j]) as Entrada; if (Number.isInteger(e.n) && typeof e.h === 'string') return (this.cabezaActual = { n: e.n, h: e.h }) } catch { /* línea cortada */ }
      }
    }
    const ini = this.inicio()
    return (this.cabezaActual = ini.n ? ini : null)
  }

  /** Añade un hecho. Nunca rompe a quien anota: si no puede escribir, lo dice en la consola y sigue. */
  anotar(hecho: HechoAuditoria, quien: string): Entrada | null {
    try {
      const r = encadenar(this.cabeza(), hecho, quien, this.ahora())
      if (!r) return null
      mkdirSync(this.dir, { recursive: true })
      const fs = this.ficheros()
      let actual = fs.at(-1)
      const tam = actual ? statSync(actual.ruta).size : 0
      if (!actual || (tam > 0 && tam + Buffer.byteLength(r.linea) + 1 > this.tope)) actual = { i: (actual?.i ?? 0) + 1, ruta: join(this.dir, nombre((actual?.i ?? 0) + 1)) }
      // si la última línea quedó a medias (un corte de luz), la nueva empieza en su línea: la rota se verá al verificar
      appendFileSync(actual.ruta, (terminaEnSalto(actual.ruta) ? '' : '\n') + r.linea + '\n')
      this.cabezaActual = { n: r.entrada.n, h: r.entrada.h }
      return r.entrada
    } catch (e) {
      console.error('[auditoría] no se pudo anotar:', e instanceof Error ? e.message : String(e))
      return null
    }
  }

  /** Todas las líneas, en orden, cruzando ficheros. */
  private todas(): string[] { return this.ficheros().flatMap((f) => this.lineas(f.ruta)) }

  leer(o: { desde?: number; hasta?: number } = {}): Entrada[] {
    const out: Entrada[] = []
    for (const l of this.todas()) {
      try {
        const e = JSON.parse(l) as Entrada, ts = Date.parse(e.t)
        if ((o.desde === undefined || ts >= o.desde) && (o.hasta === undefined || ts <= o.hasta)) out.push(e)
      } catch { /* la rota la señala verificar */ }
    }
    return out
  }

  /** La cadena entera, de fichero en fichero. La línea que falla se cuenta en el conjunto y se dice en qué fichero. */
  verificar(): Comprobacion & { fichero?: string } {
    const fs = this.ficheros(), inicio = this.inicio()
    if (fs.length && fs[0].i !== 1 && inicio.n === 0) return { ok: false, linea: 1, motivo: 'faltan los primeros ficheros del registro y no consta que se podaran', entradas: 0, fichero: nombre(fs[0].i) }
    const lineas: string[] = [], de: string[] = []
    for (const f of fs) for (const l of this.lineas(f.ruta)) { lineas.push(l); de.push(nombre(f.i)) }
    const r = verificar(lineas, inicio)
    return r.ok ? r : { ...r, fichero: de[r.linea - 1] }
  }

  /** El registro para sacarlo: JSONL tal cual (se puede volver a verificar) o CSV. */
  exportar(formato: 'jsonl' | 'csv'): string {
    return formato === 'csv' ? aCsv(this.leer()) : this.todas().map((l) => l + '\n').join('')
  }

  /** Borra los ficheros enteros cuya última entrada es más vieja que la retención. Nunca el último (donde se escribe).
   *  Deja en poda.json dónde seguía la cadena, para que la verificación empiece ahí. */
  podar(retencionDias: number): number {
    const limite = this.ahora() - retencionDias * 86_400_000
    const fs = this.ficheros()
    let borrados = 0
    for (const f of fs.slice(0, -1)) {
      const ls = this.lineas(f.ruta)
      let ultima: Entrada | null = null
      try { ultima = JSON.parse(ls.at(-1) ?? '') } catch { break }   // uno roto no se poda: es la prueba
      if (!ultima || Date.parse(ultima.t) >= limite) break
      writeFileSync(join(this.dir, 'poda.json'), JSON.stringify({ n: ultima.n, h: ultima.h }))
      unlinkSync(f.ruta)
      borrados++
    }
    return borrados
  }
}
