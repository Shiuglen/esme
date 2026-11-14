import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockVideoModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { juezFalso, png, veredicto } from './falsos-prueba'
import type { ModeloMedio } from './matriz'
import { comprobarVideo, leerSondeo, videoComprobado, type Ejecutar } from './video'

const sondeoJson = (segundos: number, w: number, h: number) => JSON.stringify({ format: { duration: String(segundos) }, streams: [{ codec_type: 'video', width: w, height: h }, { codec_type: 'audio' }] })
/** ffprobe y ffmpeg falsos: el sondeo dado y un PNG por fotograma. Apunta qué se corrió. */
function herramientasFalsas(o: { segundos?: number; w?: number; h?: number; sinFfprobe?: boolean; sinFfmpeg?: boolean } = {}) {
  const corridas: string[] = []
  const ejecutar: Ejecutar = async (programa, args) => {
    corridas.push(`${programa} ${args.join(' ')}`)
    if ((programa === 'ffprobe' && o.sinFfprobe) || (programa === 'ffmpeg' && o.sinFfmpeg)) throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })
    if (programa === 'ffprobe') return { codigo: 0, salida: new TextEncoder().encode(sondeoJson(o.segundos ?? 8, o.w ?? 1280, o.h ?? 720)) }
    return { codigo: 0, salida: png(1280, 720) }
  }
  return { ejecutar, corridas }
}
const juez = (cumple: boolean) => { const j = juezFalso(veredicto(() => cumple)); return { j, juez: { modelo: j.modelo, nombre: 'anthropic · juez', precio: { entrada: 1, salida: 5 } } } }
const PEDIDO = 'Un perro corriendo por una playa con dos gaviotas'

describe('el sondeo de ffprobe', () => {
  it('lee duración, resolución y si lleva audio; null si no hay vídeo', () => {
    expect(leerSondeo(sondeoJson(8.04, 1280, 720))).toEqual({ segundos: 8.04, ancho: 1280, alto: 720, audio: true })
    expect(leerSondeo(JSON.stringify({ streams: [{ codec_type: 'audio' }] }))).toBeNull()
    expect(leerSondeo('no es json')).toBeNull()
  })
})

describe('el vídeo con su prueba', () => {
  it('verificado: la duración y la resolución pedidas, y el juez ve lo pedido en tres fotogramas juntos', async () => {
    const h = herramientasFalsas({ segundos: 8.04 })
    const { j, juez: jz } = juez(true)
    const { recibo } = await comprobarVideo({ ruta: '/x/v.mp4', pedido: PEDIDO, opciones: { segundos: 8, resolucion: '1280x720' }, ejecutar: h.ejecutar, juez: jz })
    expect(recibo.estado).toBe('verificado')
    expect(h.corridas.filter((c) => c.startsWith('ffmpeg'))).toHaveLength(3)
    expect(h.corridas[1]).toMatch(/-ss 0\.80 -i \/x\/v\.mp4/)
    expect(j.vistas).toHaveLength(1)
    expect(recibo.frase).toMatch(/8,0 s a 1280×720, medido con ffprobe/)
  })
  it('falla si dura otra cosa o tiene otra resolución', async () => {
    const corto = await comprobarVideo({ ruta: 'v.mp4', pedido: PEDIDO, opciones: { segundos: 8 }, ejecutar: herramientasFalsas({ segundos: 4 }).ejecutar, juez: juez(true).juez })
    expect(corto.recibo.estado).toBe('falla')
    expect(corto.recibo.frase).toMatch(/Se pidió 8 s y llegó 4,0 s/)
    const otra = await comprobarVideo({ ruta: 'v.mp4', pedido: PEDIDO, opciones: { resolucion: '1920x1080' }, ejecutar: herramientasFalsas().ejecutar, juez: juez(true).juez })
    expect(otra.recibo.estado).toBe('falla')
  })
  it('el juez que rechaza los fotogramas deja el vídeo en falla', async () => {
    const r = await comprobarVideo({ ruta: 'v.mp4', pedido: PEDIDO, ejecutar: herramientasFalsas().ejecutar, juez: juez(false).juez })
    expect(r.recibo.estado).toBe('falla')
  })
  it('sin ffprobe o sin ffmpeg, sin-pruebas con su porqué', async () => {
    const a = await comprobarVideo({ ruta: 'v.mp4', pedido: PEDIDO, ejecutar: herramientasFalsas({ sinFfprobe: true }).ejecutar, juez: juez(true).juez })
    expect(a.recibo.estado).toBe('sin-pruebas')
    expect(a.recibo.frase).toMatch(/ffprobe no está en este ordenador/)
    const b = await comprobarVideo({ ruta: 'v.mp4', pedido: PEDIDO, ejecutar: herramientasFalsas({ sinFfmpeg: true }).ejecutar, juez: juez(true).juez })
    expect(b.recibo.estado).toBe('sin-pruebas')
    expect(b.recibo.frase).toMatch(/ffmpeg no está/)
  })
  it('genera con el modelo falso, lo guarda y cobra lo que dura de verdad', async () => {
    const modelo = new MockVideoModelV4({ provider: 'google', modelId: 'veo', doGenerate: async () => ({ videos: [{ type: 'binary', data: new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]), mediaType: 'video/mp4' }], warnings: [], response: { timestamp: new Date(0), modelId: 'veo', headers: {} } }) })
    const info: ModeloMedio = { proveedor: 'google', modelo: 'veo', tipo: 'video', nombre: 'Veo', precio: { usd: 0.15, por: 'segundo' } }
    const guardados: string[] = []
    const r = await videoComprobado({ modelo, info, pedido: PEDIDO, opciones: { segundos: 6 }, juez: juez(true).juez, ejecutar: herramientasFalsas({ segundos: 6 }).ejecutar,
      guardar: async (_b, ext) => { guardados.push(ext); return `/datos/v.${ext}` } })
    expect(guardados).toEqual(['mp4'])
    expect(r.ruta).toBe('/datos/v.mp4')
    expect(r.recibo.estado).toBe('verificado')
    expect(r.recibo.coste).toMatchObject({ estimado: 0.9, generar: 0.9 })
  })
})

// Con las herramientas de verdad, si están en esta máquina (en el ordenador del usuario pueden no estar)
const hayFf = spawnSync('ffprobe', ['-version']).status === 0 && spawnSync('ffmpeg', ['-version']).status === 0
const ejecutarDeVerdad: Ejecutar = (programa, args) => new Promise((ok, mal) => {
  execFile(programa, args, { encoding: 'buffer', maxBuffer: 50_000_000 }, (e, salida) => (e && (e as { code?: unknown }).code === 'ENOENT' ? mal(e) : ok({ codigo: e ? 1 : 0, salida: new Uint8Array(salida) })))
})
describe.skipIf(!hayFf)('con ffprobe y ffmpeg de verdad', () => {
  it('mide un vídeo de 2 s a 320×240 y saca sus fotogramas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'medios-'))
    const ruta = join(dir, 'v.mp4')
    spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=2:s=320x240:r=10', '-pix_fmt', 'yuv420p', ruta])
    const { recibo, sondeo } = await comprobarVideo({ ruta, pedido: PEDIDO, opciones: { segundos: 2, resolucion: '320x240' }, ejecutar: ejecutarDeVerdad, juez: juez(true).juez })
    expect(sondeo).toMatchObject({ ancho: 320, alto: 240 })
    expect(sondeo!.segundos).toBeCloseTo(2, 0)
    expect(recibo.estado).toBe('verificado')
    writeFileSync(join(dir, 'listo'), '')
  })
})
