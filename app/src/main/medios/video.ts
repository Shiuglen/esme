// El vídeo con su prueba: duración y resolución medidas con `ffprobe`, y tres fotogramas sacados con `ffmpeg` que juzga
// una IA de otro proveedor contra lo pedido. Esme no puede contar con que esas herramientas existan en tu ordenador: si
// no están, el recibo dice «sin-pruebas» y por qué. Las órdenes entran inyectadas (sin procesos en las pruebas).
import { experimental_generateVideo } from 'ai'
import type { Juez } from './imagen'
import { juzgarImagen } from './juez'
import { puntosDe } from './lista'
import { estimar, type ModeloMedio } from './matriz'
import { estadoDe, fraseDe, sumar } from './recibo'
import type { ComprobacionMedio, ReciboMedio } from './tipos'

/** Corre un programa con sus argumentos (nunca por un shell) y devuelve su código y su salida en bytes. Lanza con
 *  ENOENT si el programa no existe. */
export type Ejecutar = (programa: string, args: string[]) => Promise<{ codigo: number; salida: Uint8Array }>

/** El modelo de vídeo de AI SDK (su tipo no se exporta con nombre). */
export type ModeloVideo = Parameters<typeof experimental_generateVideo>[0]['model']

export type Sondeo = { segundos: number; ancho: number; alto: number; audio: boolean }

/** Lo que `ffprobe -print_format json -show_format -show_streams` dice de un vídeo. null si no hay vídeo dentro. */
export function leerSondeo(json: string): Sondeo | null {
  try {
    const d = JSON.parse(json) as { format?: { duration?: string }; streams?: { codec_type?: string; width?: number; height?: number; duration?: string }[] }
    const v = d.streams?.find((s) => s.codec_type === 'video')
    if (!v?.width || !v.height) return null
    const segundos = Number(d.format?.duration ?? v.duration)
    return { segundos: Number.isFinite(segundos) ? segundos : 0, ancho: v.width, alto: v.height, audio: !!d.streams?.some((s) => s.codec_type === 'audio') }
  } catch { return null }
}

/** Cuánto se puede apartar la duración de la pedida: los proveedores redondean a su paso (4, 6 u 8 s). */
export const TOLERANCIA_SEGUNDOS = 1

const noEsta = (e: unknown) => (e as { code?: string })?.code === 'ENOENT'

export async function sondear(ruta: string, ejecutar: Ejecutar): Promise<{ ok: true; sondeo: Sondeo } | { ok: false; porque: string; falta?: true }> {
  try {
    const r = await ejecutar('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', ruta])
    const s = r.codigo === 0 ? leerSondeo(new TextDecoder().decode(r.salida)) : null
    return s ? { ok: true, sondeo: s } : { ok: false, porque: 'ffprobe no encontró vídeo dentro del fichero' }
  } catch (e) {
    return noEsta(e) ? { ok: false, falta: true, porque: 'ffprobe no está en este ordenador, así que no se pudo medir la duración ni la resolución' } : { ok: false, porque: `ffprobe falló (${String(e)})` }
  }
}

/** Tres fotogramas (al 10, 50 y 90 % del vídeo), en PNG. null si no hay ffmpeg o no salen. */
export async function fotogramas(ruta: string, segundos: number, ejecutar: Ejecutar): Promise<Uint8Array[] | null> {
  const out: Uint8Array[] = []
  try {
    for (const parte of [0.1, 0.5, 0.9]) {
      const r = await ejecutar('ffmpeg', ['-v', 'error', '-ss', (segundos * parte).toFixed(2), '-i', ruta, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'])
      if (r.codigo === 0 && r.salida.length) out.push(r.salida)
    }
  } catch { return null }
  return out.length ? out : null
}

export type OpcionesVideo = { segundos?: number; resolucion?: string; proporcion?: string; abortSignal?: AbortSignal }

/** Comprueba un vídeo ya guardado en `ruta` contra lo pedido. */
export async function comprobarVideo(d: { ruta: string; pedido: string; opciones?: OpcionesVideo; ejecutar: Ejecutar; juez: Juez | null; ahora?: () => number }): Promise<{ recibo: ReciboMedio; sondeo?: Sondeo }> {
  const ahora = d.ahora ?? Date.now
  const t0 = ahora()
  const o = d.opciones ?? {}
  const cs: ComprobacionMedio[] = []
  let comprobar: number | null = 0
  const s = await sondear(d.ruta, d.ejecutar)
  if (!s.ok) cs.push({ que: 'Duración y resolución', ok: s.falta ? null : false, detalle: s.porque })
  else {
    const { segundos, ancho, alto } = s.sondeo
    const medida = `${segundos.toFixed(1).replace('.', ',')} s a ${ancho}×${alto}`
    const malDuracion = o.segundos !== undefined && Math.abs(segundos - o.segundos) > TOLERANCIA_SEGUNDOS
    const m = /^(\d+)x(\d+)$/i.exec(o.resolucion ?? '')
    const malResolucion = !!m && (Number(m[1]) !== ancho || Number(m[2]) !== alto)
    cs.push({
      que: 'Duración y resolución', ok: !malDuracion && !malResolucion && segundos > 0,
      detalle: malDuracion || malResolucion ? `Se pidió ${[o.segundos !== undefined ? `${o.segundos} s` : '', m ? `${m[1]}×${m[2]}` : ''].filter(Boolean).join(' a ')} y llegó ${medida}.`
        : segundos > 0 ? `${medida}, medido con ffprobe.` : 'El vídeo dura 0 s.',
    })
    if (!d.juez) cs.push({ que: 'Lo pedido', ok: null, detalle: 'no hay una IA con visión de otro proveedor que mire sus fotogramas' })
    else {
      const fs = await fotogramas(d.ruta, segundos, d.ejecutar)
      if (!fs) cs.push({ que: 'Lo pedido', ok: null, detalle: 'ffmpeg no está en este ordenador (o no sacó fotogramas), así que ninguna IA pudo mirarlo' })
      else {
        const j = await juzgarImagen({ modelo: d.juez.modelo, imagen: fs, mediaType: 'image/png', pedido: d.pedido, obligatorios: puntosDe(d.pedido), abortSignal: o.abortSignal })
        if (d.juez.precio) comprobar = sumar(comprobar, Math.round(((d.juez.precio.entrada * j.fichas.entrada + d.juez.precio.salida * j.fichas.salida) / 1e6) * 10_000) / 10_000)
        else comprobar = null
        cs.push(!j.ok ? { que: 'Lo pedido', ok: null, detalle: j.error } : {
          que: 'Lo pedido', ok: j.cumple,
          detalle: j.cumple ? `${d.juez.nombre} (otro proveedor) miró ${fs.length} fotogramas y se cumplen los ${j.total} puntos sacados de lo pedido.`
            : `${d.juez.nombre} (otro proveedor) ve en sus fotogramas que no se cumple: ${j.fallan.map((f) => f.punto).join('; ')}.`,
        })
      }
    }
  }
  const recibo: ReciboMedio = { estado: estadoDe(cs), frase: fraseDe(cs), comprobaciones: cs, coste: { estimado: null, generar: null, comprobar }, ms: ahora() - t0, generador: '', ...(d.juez ? { comprobador: d.juez.nombre } : {}) }
  return s.ok ? { recibo, sondeo: s.sondeo } : { recibo }
}

/** Genera el vídeo, lo guarda con `guardar` (hace falta un fichero para ffprobe) y lo comprueba. */
export async function videoComprobado(d: {
  modelo: ModeloVideo; info: ModeloMedio; pedido: string; opciones?: OpcionesVideo; juez: Juez | null; ejecutar: Ejecutar
  guardar: (bytes: Uint8Array, extension: string) => Promise<string>; estimado?: number | null; ahora?: () => number
}): Promise<{ ruta: string; recibo: ReciboMedio }> {
  const ahora = d.ahora ?? Date.now
  const t0 = ahora()
  const o = d.opciones ?? {}
  const r = await experimental_generateVideo({
    model: d.modelo, prompt: d.pedido, n: 1, maxRetries: 1, abortSignal: o.abortSignal,
    ...(o.segundos ? { duration: o.segundos } : {}),
    ...(o.resolucion && /^\d+x\d+$/.test(o.resolucion) ? { resolution: o.resolucion as `${number}x${number}` } : {}),
    ...(o.proporcion && /^\d+:\d+$/.test(o.proporcion) ? { aspectRatio: o.proporcion as `${number}:${number}` } : {}),
  })
  const v = r.video
  const ruta = await d.guardar(v.uint8Array, v.mediaType.split('/')[1]?.replace('quicktime', 'mov') || 'mp4')
  const { recibo, sondeo } = await comprobarVideo({ ruta, pedido: d.pedido, opciones: o, ejecutar: d.ejecutar, juez: d.juez, ahora })
  // se paga lo que dura de verdad; sin ffprobe, lo pedido (8 s si no se dijo, lo que da Veo de serie)
  const generar = estimar(d.info, { segundos: sondeo?.segundos ?? o.segundos ?? 8 })
  return { ruta, recibo: { ...recibo, generador: `${d.info.proveedor} · ${d.info.modelo}`, coste: { estimado: d.estimado ?? estimar(d.info, { segundos: o.segundos ?? 8 }), generar, comprobar: recibo.coste.comprobar }, ms: ahora() - t0 } }
}
