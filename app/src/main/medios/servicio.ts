// El servicio de medios: recibe lo que se pide, da el precio ANTES de gastar, genera solo con el sí, guarda los ficheros
// y su recibo, y deja comprobar cualquier fichero contra lo que tenía que ser. Sin Electron: lo que habla con los
// proveedores, la memoria y los programas entra en `DepsMedios` (en las pruebas, falsos).
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { extname, isAbsolute, join } from 'node:path'
import type { Experimental_VideoModelV4, ImageModel } from 'ai'
import { formatoAudio, infoImagen } from './cabeceras'
import { comprobarImagenes, imagenComprobada, MAX_IMAGENES, type Juez } from './imagen'
import { NOMBRE_TIPO, PRECIOS, elegir, elegirOido, estimar, matriz, type Cantidad, type ModeloMedio } from './matriz'
import { dolares } from './recibo'
import type { EstadoMedio, OpcionesMedio, PedidoMedio, ProveedoresMedios, ReciboMedio, TipoCreable } from './tipos'
import { comprobarVideo, videoComprobado, type Ejecutar } from './video'
import { comprobarVoz, vozComprobada, type Generador, type Oido } from './voz'

export type DepsMedios = {
  /** <datos>/medios: cada creación, en su carpeta. */
  raiz: string
  /** Los proveedores conectados que valen para medios (y «local» si la memoria está en marcha). */
  conectados(): Promise<string[]>
  imagen(m: ModeloMedio): ImageModel
  voz(m: ModeloMedio): Generador
  oido(m: ModeloMedio): Oido['oir']
  video(m: ModeloMedio): Experimental_VideoModelV4
  /** Una IA con visión de otra empresa que la que generó, o null. */
  juez(empresaGeneradora: string): Promise<Juez | null>
  ejecutar: Ejecutar
  /** Lo que pesan los esquemas de las herramientas (para decirlo en `proveedores()`). */
  fichasHerramientas?: number
  emitir?(e: EstadoMedio): void
  ahora?(): number
}

export const MAX_PEDIDO = 4_000
export const MAX_FICHERO = 200 * 1024 * 1024
const TIPOS: TipoCreable[] = ['imagen', 'voz', 'video']

/** Lo que llega de la ventana o de una herramienta, validado. null si no vale. */
export function pedidoValido(x: unknown): PedidoMedio | null {
  const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : null
  if (!o || !TIPOS.includes(o.tipo as TipoCreable) || typeof o.pedido !== 'string' || !o.pedido.trim() || o.pedido.length > MAX_PEDIDO) return null
  const op = o.opciones && typeof o.opciones === 'object' ? (o.opciones as Record<string, unknown>) : {}
  const txt = (k: string, max = 80) => (typeof op[k] === 'string' && op[k] && (op[k] as string).length <= max ? { [k]: op[k] as string } : {})
  const num = (k: string, min: number, max: number) => (typeof op[k] === 'number' && Number.isFinite(op[k]) && (op[k] as number) >= min && (op[k] as number) <= max ? { [k]: op[k] as number } : {})
  const opciones: OpcionesMedio = {
    ...txt('proveedor'), ...txt('modelo'), ...txt('tamano', 20), ...txt('proporcion', 20), ...txt('voz'), ...txt('formato', 10), ...txt('idioma', 10), ...txt('resolucion', 20),
    ...num('cantidad', 1, MAX_IMAGENES), ...num('segundos', 1, 60),
    ...(typeof op.carpeta === 'string' && isAbsolute(op.carpeta) ? { carpeta: op.carpeta } : {}),
    ...(op.confirmado === true ? { confirmado: true } : {}),
  }
  return { tipo: o.tipo as TipoCreable, pedido: o.pedido.trim(), opciones }
}

const cantidadDe = (p: PedidoMedio): Cantidad =>
  p.tipo === 'imagen' ? { imagenes: p.opciones?.cantidad ?? 1 } : p.tipo === 'voz' ? { letras: p.pedido.length } : { segundos: p.opciones?.segundos ?? 8 }

export class ServicioMedios {
  private estados = new Map<string, EstadoMedio>()
  private enMarcha = new Map<string, Promise<EstadoMedio>>()
  constructor(private d: DepsMedios) {}
  private ahora = () => (this.d.ahora ? this.d.ahora() : Date.now())

  async proveedores(): Promise<ProveedoresMedios> {
    const m = matriz(await this.d.conectados())
    return { modelos: [...m.imagen, ...m.voz, ...m.transcripcion, ...m.video], precios: PRECIOS, herramientas: { fichas: this.d.fichasHerramientas ?? 0 } }
  }

  /** Sin `confirmado`, solo el presupuesto: nada se genera ni se gasta. Con él, empieza y devuelve el id al momento. */
  async crear(x: unknown): Promise<{ ok: true; id: string; estado: EstadoMedio } | { ok: false; error: string }> {
    const p = pedidoValido(x)
    if (!p) return { ok: false, error: 'Falta qué crear: el tipo (imagen, voz o vídeo) y lo que quieres, en menos de 4.000 letras.' }
    const op = p.opciones ?? {}
    const disponibles = await this.d.conectados()
    const e = elegir(p.tipo, matriz(disponibles)[p.tipo], { proveedor: op.proveedor, modelo: op.modelo })
    if (!e.ok) return e
    const modelo = e.modelo
    const usd = estimar(modelo, cantidadDe(p))
    const id = `${p.tipo}-${new Date(this.ahora()).toISOString().slice(0, 10)}-${randomUUID().slice(0, 8)}`
    const estado: EstadoMedio = {
      id, tipo: p.tipo, pedido: p.pedido, estado: op.confirmado ? 'creando' : 'presupuesto', creado: this.ahora(),
      modelo: { proveedor: modelo.proveedor, modelo: modelo.modelo, nombre: modelo.nombre },
      presupuesto: { usd, fuente: PRECIOS.fuente }, ficheros: [],
    }
    this.estados.set(id, estado)
    if (op.confirmado) this.enMarcha.set(id, this.hacer(estado, p, modelo, disponibles))
    return { ok: true, id, estado: { ...estado } }
  }

  /** La frase del presupuesto, para la persona o para la IA que se lo cuenta. */
  static presupuesto(e: EstadoMedio): string {
    const que = `${NOMBRE_TIPO[e.tipo]} con ${e.modelo?.nombre ?? '?'} (${e.modelo?.proveedor ?? '?'})`
    return `Crear ${que} costaría unos ${dolares(e.presupuesto?.usd ?? null)}, más lo que cueste comprobarlo (céntimos). Precio estimado: ${e.presupuesto?.fuente ?? ''}.`
  }

  estado(id: unknown): EstadoMedio | null {
    const e = typeof id === 'string' ? this.estados.get(id) : undefined
    return e ? { ...e, ficheros: [...e.ficheros] } : null
  }

  /** Espera a que acabe (sin sondear). */
  async esperar(id: string): Promise<EstadoMedio | null> {
    const p = this.enMarcha.get(id)
    if (p) await p
    return this.estado(id)
  }

  private cambiar(e: EstadoMedio, c: Partial<EstadoMedio>) {
    Object.assign(e, c)
    this.d.emitir?.({ ...e, ficheros: [...e.ficheros] })
  }

  private async carpeta(e: EstadoMedio, op: OpcionesMedio): Promise<string> {
    const dir = op.carpeta ?? join(this.d.raiz, e.id)
    await mkdir(dir, { recursive: true })
    return dir
  }

  private async hacer(e: EstadoMedio, p: PedidoMedio, modelo: ModeloMedio, disponibles: string[]): Promise<EstadoMedio> {
    const op = p.opciones ?? {}
    try {
      const dir = await this.carpeta(e, op)
      const base = op.carpeta ? `${e.id}-` : ''
      const guardar = async (bytes: Uint8Array, ext: string, i = 0) => {
        const f = join(dir, `${base}${p.tipo}${i ? `-${i + 1}` : ''}.${ext}`)
        await writeFile(f, bytes)
        e.ficheros.push(f)
        return f
      }
      let recibo: ReciboMedio
      if (p.tipo === 'imagen') {
        const juez = await this.d.juez(modelo.proveedor)
        const r = await imagenComprobada({ modelo: this.d.imagen(modelo), info: modelo, pedido: p.pedido, opciones: op, juez, estimado: e.presupuesto?.usd, ahora: this.d.ahora })
        for (const [i, img] of r.imagenes.entries()) await guardar(img.bytes, img.formato === 'jpeg' ? 'jpg' : img.formato, i)
        recibo = r.recibo
      } else if (p.tipo === 'voz') {
        const elegido = elegirOido(modelo, matriz(disponibles).transcripcion)
        const oido: Oido | null = elegido ? { info: elegido.modelo, otroProveedor: elegido.otroProveedor, oir: this.d.oido(elegido.modelo) } : null
        // el oído local solo lee WAV: si es quien comprueba, se pide WAV (salvo que pidieras otro formato)
        const formato = op.formato ?? (elegido?.modelo.proveedor === 'local' ? 'wav' : undefined)
        const r = await vozComprobada({ texto: p.pedido, generador: this.d.voz(modelo), info: modelo, oido, opciones: { voz: op.voz, formato, idioma: op.idioma }, estimado: e.presupuesto?.usd, ahora: this.d.ahora })
        if (r.audio) await guardar(r.audio, r.formato ?? 'bin')
        recibo = r.recibo
      } else {
        const juez = await this.d.juez(modelo.proveedor)
        const r = await videoComprobado({ modelo: this.d.video(modelo), info: modelo, pedido: p.pedido, opciones: op, juez, ejecutar: this.d.ejecutar, guardar: (b, ext) => guardar(b, ext), estimado: e.presupuesto?.usd, ahora: this.d.ahora })
        recibo = r.recibo
      }
      await writeFile(join(dir, `${base}recibo.json`), JSON.stringify({ id: e.id, tipo: e.tipo, pedido: e.pedido, ficheros: e.ficheros, recibo }, null, 2))
      this.cambiar(e, { estado: 'lista', recibo })
    } catch (err) {
      this.cambiar(e, { estado: 'fallo', error: err instanceof Error ? err.message : String(err) })
    } finally {
      this.enMarcha.delete(e.id)
    }
    return e
  }

  /** Comprueba un fichero que ya existe contra lo que tenía que ser: el tipo sale de sus bytes (o de su extensión, el vídeo). */
  async comprobar(ruta: unknown, pedido: unknown, opciones: unknown = {}): Promise<{ ok: true; recibo: ReciboMedio } | { ok: false; error: string }> {
    if (typeof ruta !== 'string' || !isAbsolute(ruta)) return { ok: false, error: 'La ruta tiene que ser completa.' }
    if (typeof pedido !== 'string' || !pedido.trim() || pedido.length > MAX_PEDIDO) return { ok: false, error: 'Falta lo que tenía que ser (el pedido).' }
    const op = (pedidoValido({ tipo: 'imagen', pedido, opciones })?.opciones ?? {})
    try {
      if ((await stat(ruta)).size > MAX_FICHERO) return { ok: false, error: 'El fichero pasa de 200 MB.' }
      const bytes = new Uint8Array(await readFile(ruta))
      const disponibles = await this.d.conectados()
      if (infoImagen(bytes)) {
        const r = await comprobarImagenes({ imagenes: [bytes], pedido, opciones: op, juez: await this.d.juez(''), ahora: this.d.ahora })
        return { ok: true, recibo: r.recibo }
      }
      if (formatoAudio(bytes)) {
        // quien lo hizo no se sabe: vale cualquier oído (el más barato)
        const e = elegirOido({ proveedor: '' }, matriz(disponibles).transcripcion)
        const oido: Oido | null = e ? { info: e.modelo, otroProveedor: true, oir: this.d.oido(e.modelo) } : null
        return { ok: true, recibo: (await comprobarVoz({ audio: bytes, texto: pedido, oido, opciones: { idioma: op.idioma }, ahora: this.d.ahora })).recibo }
      }
      if (['.mp4', '.webm', '.mov', '.mkv'].includes(extname(ruta).toLowerCase())) {
        return { ok: true, recibo: (await comprobarVideo({ ruta, pedido, opciones: op, ejecutar: this.d.ejecutar, juez: await this.d.juez(''), ahora: this.d.ahora })).recibo }
      }
      return { ok: false, error: 'No sé qué es: no es una imagen, un audio ni un vídeo que entienda.' }
    } catch (err) {
      return { ok: false, error: `No se pudo leer: ${err instanceof Error ? err.message : String(err)}` }
    }
  }
}
