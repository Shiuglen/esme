// La imagen con su prueba: se genera con el proveedor elegido; cada imagen pasa lo mecánico (que lo sea, por sus bytes,
// y con el tamaño o la proporción pedidos) y luego la mira un juez de OTRA empresa contra la lista sacada de lo pedido.
// «Verificado» solo si llegaron todas las pedidas y todo pasa. Sin juez, «sin-pruebas»: lo mecánico no basta.
import { generateImage, type ImageModel, type LanguageModel } from 'ai'
import { comprobarImagen, type InfoImagen } from './cabeceras'
import { juzgarImagen, type Juicio } from './juez'
import { puntosDe } from './lista'
import { estimar, type ModeloMedio } from './matriz'
import { estadoDe, fraseDe, sumar } from './recibo'
import type { ComprobacionMedio, ReciboMedio } from './tipos'

export type Juez = { modelo: LanguageModel; nombre: string; precio?: { entrada: number; salida: number } }
export type OpcionesImagen = { tamano?: string; proporcion?: string; cantidad?: number; abortSignal?: AbortSignal }
export const MAX_IMAGENES = 4

const MIME: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }
const costeJuez = (j: Juez, f: { entrada: number; salida: number }) => (j.precio ? Math.round(((j.precio.entrada * f.entrada + j.precio.salida * f.salida) / 1e6) * 10_000) / 10_000 : null)

/** Comprueba imágenes ya hechas (lo generado, o un fichero que te pasen) contra lo pedido. */
export async function comprobarImagenes(d: { imagenes: Uint8Array[]; pedido: string; opciones?: OpcionesImagen; juez: Juez | null; ahora?: () => number }):
  Promise<{ recibo: ReciboMedio; infos: (InfoImagen | null)[] }> {
  const ahora = d.ahora ?? Date.now
  const t0 = ahora()
  const o = d.opciones ?? {}
  const cs: ComprobacionMedio[] = []
  const pedidas = Math.min(MAX_IMAGENES, Math.max(1, o.cantidad ?? 1))
  if (d.imagenes.length < pedidas) cs.push({ que: 'Cantidad', ok: false, detalle: `Se pidieron ${pedidas} y llegaron ${d.imagenes.length}.` })
  const obligatorios = puntosDe(d.pedido)
  const varias = d.imagenes.length > 1
  let comprobar: number | null = 0
  const infos: (InfoImagen | null)[] = []
  for (const [i, img] of d.imagenes.entries()) {
    const n = varias ? `Imagen ${i + 1}: ` : ''
    const m = comprobarImagen(img, { tamano: o.tamano, proporcion: o.proporcion })
    infos.push(m.info)
    cs.push({ que: `${n}formato y medida`, ok: m.ok, detalle: m.frase })
    if (!m.info) continue   // lo que no es imagen no se le enseña al juez
    if (!d.juez) { cs.push({ que: `${n}lo pedido`, ok: null, detalle: 'no hay una IA con visión de otro proveedor que la mire: conecta una (Claude, Gemini o GPT con visión) y vuelve a comprobarla' }); continue }
    const j: Juicio = await juzgarImagen({ modelo: d.juez.modelo, imagen: img, mediaType: MIME[m.info.formato], pedido: d.pedido, obligatorios, abortSignal: o.abortSignal })
    comprobar = sumar(comprobar, costeJuez(d.juez, j.fichas))
    if (!j.ok) cs.push({ que: `${n}lo pedido`, ok: null, detalle: j.error })
    else cs.push({
      que: `${n}lo pedido`, ok: j.cumple,
      detalle: j.cumple
        ? `${d.juez.nombre} (otro proveedor) miró ${j.total} puntos sacados de lo pedido y se cumplen todos.`
        : `${d.juez.nombre} (otro proveedor) ve que no se cumple: ${j.fallan.map((f) => `${f.punto}${f.porque ? ` (${f.porque})` : ''}`).join('; ')}.`,
    })
  }
  return {
    infos,
    recibo: { estado: estadoDe(cs), frase: fraseDe(cs), comprobaciones: cs, coste: { estimado: null, generar: null, comprobar }, ms: ahora() - t0, generador: '', ...(d.juez ? { comprobador: d.juez.nombre } : {}) },
  }
}

/** Genera las imágenes y las comprueba. Lanza solo si el proveedor no genera nada. */
export async function imagenComprobada(d: { modelo: ImageModel; info: ModeloMedio; pedido: string; opciones?: OpcionesImagen; juez: Juez | null; estimado?: number | null; ahora?: () => number }):
  Promise<{ imagenes: { bytes: Uint8Array; formato: string }[]; recibo: ReciboMedio }> {
  const ahora = d.ahora ?? Date.now
  const t0 = ahora()
  const o = d.opciones ?? {}
  const n = Math.min(MAX_IMAGENES, Math.max(1, o.cantidad ?? 1))
  const r = await generateImage({
    model: d.modelo, prompt: d.pedido, n, maxRetries: 1, abortSignal: o.abortSignal,
    ...(o.tamano && /^\d+x\d+$/.test(o.tamano) ? { size: o.tamano as `${number}x${number}` } : {}),
    ...(o.proporcion && /^\d+:\d+$/.test(o.proporcion) ? { aspectRatio: o.proporcion as `${number}:${number}` } : {}),
  })
  const bytes = r.images.map((x) => x.uint8Array)
  const c = await comprobarImagenes({ imagenes: bytes, pedido: d.pedido, opciones: { ...o, cantidad: n }, juez: d.juez, ahora })
  const generar = estimar(d.info, { imagenes: bytes.length })
  return {
    imagenes: bytes.map((b, i) => ({ bytes: b, formato: c.infos[i]?.formato ?? 'bin' })),
    recibo: { ...c.recibo, generador: `${d.info.proveedor} · ${d.info.modelo}`, coste: { estimado: d.estimado ?? estimar(d.info, { imagenes: n }), generar, comprobar: c.recibo.coste.comprobar }, ms: ahora() - t0 },
  }
}
