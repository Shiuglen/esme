// El almacén de los proyectos: cada proyecto, su carpeta con su eventos.jsonl (registro.ts). Abrir un registro es leerlo
// entero y comprobarlo; si un apagón dejó la última línea cortada, se quita. Cada evento se sella y se añade de UNA sola
// escritura (la línea con su salto): un corte a mitad deja como mucho una línea cortada, que el siguiente que abra
// quitará. Y antes de escribir se mira el tamaño: si alguien escribió por fuera (otro proceso, una copia que se
// sincronizó), el almacén se para en vez de mezclar dos historias.
// El aparato que escribe tiene su id, fijo, en aparato.json: es el «de» del sobre.
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EstadoProyecto, EventoLeido, EventoProyecto } from './modelo'
import { aplicar, reducir } from './reductor'
import { CADENA_VACIA, leer, sellar, type Cadena, type EventoRegistro, type Problema } from './registro'

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/

export class ErrorAlmacen extends Error {}

type Abierto = { cadena: Cadena; bytes: number; eventos: EventoLeido[]; estado: EstadoProyecto | null; problemas: Problema[] }

export class Almacen {
  readonly aparato: string
  private abiertos = new Map<string, Abierto>()
  private readonly ahora: () => number

  constructor(readonly dir: string, o: { ahora?: () => number; aparato?: string } = {}) {
    mkdirSync(dir, { recursive: true })
    this.ahora = o.ahora ?? Date.now
    this.aparato = o.aparato ?? this.aparatoGuardado()
  }

  private aparatoGuardado(): string {
    const ruta = join(this.dir, 'aparato.json')
    try { const v = JSON.parse(readFileSync(ruta, 'utf8')); if (typeof v?.id === 'string' && v.id) return v.id } catch { /* primera vez */ }
    const id = `esme-${randomBytes(8).toString('hex')}`
    writeFileSync(ruta, JSON.stringify({ id }) + '\n', { mode: 0o600 })
    return id
  }

  private ruta(id: string) {
    if (!ID.test(id)) throw new ErrorAlmacen(`«${id}» no es un id de proyecto.`)
    return join(this.dir, id, 'eventos.jsonl')
  }

  /** Los proyectos que hay en disco (los que tienen registro). */
  ids(): string[] {
    return readdirSync(this.dir, { withFileTypes: true }).filter((d) => d.isDirectory() && ID.test(d.name) && existsSync(join(this.dir, d.name, 'eventos.jsonl'))).map((d) => d.name).sort()
  }

  existe(id: string) { return existsSync(this.ruta(id)) }

  /** Abre (o reabre) un proyecto: lo lee, quita una línea cortada y comprueba que este aparato es su dueño. */
  abrir(id: string, o: { tomar?: boolean } = {}): Abierto {
    const ya = this.abiertos.get(id)
    if (ya) return ya
    const ruta = this.ruta(id)
    const texto = existsSync(ruta) ? readFileSync(ruta, 'utf8') : ''
    const l = leer(texto)
    let bytes = Buffer.byteLength(texto)
    if (l.cortada) { const quedan = Buffer.byteLength(texto.slice(0, l.aceptado)); truncateSync(ruta, quedan); bytes = quedan }
    else if (bytes > 0 && !texto.endsWith('\n')) { appendFileSync(ruta, '\n'); bytes++ }
    const a: Abierto = { cadena: l.cadena, bytes, eventos: l.eventos, estado: reducir(l.eventos), problemas: l.problemas }
    // escribe el dueño; otro aparato solo si se pide (es quitarle el proyecto a quien lo ejecuta)
    if (a.cadena.dueno !== null && (a.cadena.dueno !== this.aparato || a.cadena.cerrada)) {
      if (!o.tomar) throw new ErrorAlmacen(`El proyecto «${id}» lo lleva otro aparato («${a.cadena.dueno}»): para traerlo aquí, tómalo a propósito.`)
      this.escribir(id, a, [{ tipo: 'dueno' }])
    }
    this.abiertos.set(id, a)
    return a
  }

  /** Crea un proyecto con sus primeros eventos (el primero, el «proyecto»). */
  crear(eventos: EventoProyecto[]): EstadoProyecto {
    const primero = eventos[0]
    if (primero?.tipo !== 'proyecto') throw new ErrorAlmacen('Un proyecto empieza por su evento «proyecto».')
    if (this.existe(primero.id)) throw new ErrorAlmacen(`Ya hay un proyecto «${primero.id}».`)
    mkdirSync(join(this.dir, primero.id), { recursive: true })
    const a: Abierto = { cadena: CADENA_VACIA, bytes: 0, eventos: [], estado: null, problemas: [] }
    this.escribir(primero.id, a, [{ tipo: 'dueno', sesion: primero.id, origen: 'esme-proyectos' }, ...eventos])
    this.abiertos.set(primero.id, a)
    return a.estado!
  }

  estado(id: string): EstadoProyecto | null { return this.abrir(id).estado }
  eventos(id: string): EventoLeido[] { return this.abrir(id).eventos }
  problemas(id: string): Problema[] { return this.abrir(id).problemas }

  /** Apunta eventos y devuelve el estado que queda. */
  anotar(id: string, eventos: EventoProyecto[]): EstadoProyecto {
    const a = this.abrir(id)
    if (!a.estado) throw new ErrorAlmacen(`El proyecto «${id}» no tiene su evento «proyecto».`)
    this.escribir(id, a, eventos)
    return a.estado
  }

  /** Suelta un proyecto de la memoria (la próxima vez se vuelve a leer del disco). */
  soltar(id: string) { this.abiertos.delete(id) }

  private escribir(id: string, a: Abierto, eventos: Array<EventoProyecto | EventoRegistro>) {
    if (!eventos.length) return
    const ruta = this.ruta(id)
    const tam = existsSync(ruta) ? statSync(ruta).size : 0
    if (tam !== a.bytes) { this.abiertos.delete(id); throw new ErrorAlmacen(`El registro de «${id}» cambió por fuera (${a.bytes} → ${tam} bytes): no escribo encima. Vuelve a abrirlo.`) }
    let c = a.cadena, texto = ''
    const leidos: EventoLeido[] = []
    for (const ev of eventos) {
      const ts = this.ahora()
      const s = sellar(c, { ...ev, ts }, this.aparato)
      if (ev.tipo !== 'dueno' && ev.tipo !== 'traspaso' && ev.tipo !== 'cierre') leidos.push({ ...(ev as EventoProyecto), n: c.n, ts })
      texto += s.linea + '\n'; c = s.cadena
    }
    appendFileSync(ruta, texto)   // una sola escritura
    a.cadena = c
    a.bytes += Buffer.byteLength(texto)
    for (const ev of leidos) {
      a.eventos.push(ev)
      a.estado = a.estado ? aplicar(a.estado, ev) : reducir([ev])
    }
  }
}
