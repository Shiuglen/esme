import { describe, expect, it } from 'vitest'
import { oidoFalso, vozFalsa, wav } from './falsos-prueba'
import type { ModeloMedio } from './matriz'
import { comprobarVoz, generadorDeModelo, generadorLocal, oirConModelo, oirEnLocal, vozComprobada, type Oido } from './voz'

const TEXTO = 'Hola Marta, la reunión de mañana empieza a las 10 en la sala azul.'
const tts: ModeloMedio = { proveedor: 'openai', modelo: 'tts-1', tipo: 'voz', nombre: 'TTS', precio: { usd: 0.0135, por: 'minuto' } }
const stt = (proveedor = 'google'): ModeloMedio => ({ proveedor, modelo: 'stt', tipo: 'transcripcion', nombre: 'STT', precio: { usd: 0.006, por: 'minuto' } })
const oidoDe = (texto: string, otroProveedor = true): Oido & { llamadas: () => number } => {
  const f = oidoFalso(texto)
  return { info: stt(otroProveedor ? 'google' : 'openai'), otroProveedor, oir: oirConModelo(f.modelo), llamadas: f.llamadas }
}
const audio = wav(Array.from({ length: 1600 }, (_, i) => Math.sin(i / 5) * 0.3))
let t = 0
const reloj = () => (t += 250)

describe('la vuelta de la voz', () => {
  it('verificado si otro proveedor la vuelve a oír y dice lo pedido (aunque escriba la hora con letras)', async () => {
    const v = vozFalsa(audio)
    const oido = oidoDe('Hola, Marta. La reunión de mañana empieza a las diez en la sala azul.')
    const r = await vozComprobada({ texto: TEXTO, generador: generadorDeModelo(v.modelo), info: tts, oido, ahora: reloj })
    expect(v.pedidos).toEqual([TEXTO])
    expect(oido.llamadas()).toBe(1)
    expect(r.recibo.estado).toBe('verificado')
    expect(r.recibo.frase).toMatch(/otro proveedor \(google · stt\): WER 0 %/)
    expect(r.recibo).toMatchObject({ generador: 'openai · tts-1', comprobador: 'google · stt', ms: 250 })
    expect(r.recibo.coste.generar).toBeGreaterThan(0)
    expect(r.recibo.coste.comprobar).toBeCloseTo((0.006 * 3) / 60)   // los 3 s que dijo el oído
    expect(r.formato).toBe('wav')
  })
  it('falla si se oye otra cosa, y dice qué se oyó', async () => {
    const r = await vozComprobada({ texto: TEXTO, generador: generadorDeModelo(vozFalsa(audio).modelo), info: tts, oido: oidoDe('Hola Marta, la cena de mañana empieza a las once en la sala roja.') })
    expect(r.recibo.estado).toBe('falla')
    expect(r.recibo.frase).toMatch(/WER 21,4 % \(3 de 14 palabras/)
    expect(r.recibo.frase).toMatch(/Se oyó: «Hola Marta, la cena/)
  })
  it('falla si lo que llega no es audio, sin gastar en oírlo', async () => {
    const oido = oidoDe(TEXTO)
    const r = await vozComprobada({ texto: TEXTO, generador: generadorDeModelo(vozFalsa(new TextEncoder().encode('{"error":"sin cuota"}')).modelo), info: tts, oido })
    expect(r.recibo.estado).toBe('falla')
    expect(oido.llamadas()).toBe(0)
  })
  it('sin oído, sin-pruebas con su porqué (nunca verificado)', async () => {
    const r = await vozComprobada({ texto: TEXTO, generador: generadorDeModelo(vozFalsa(audio).modelo), info: tts, oido: null })
    expect(r.recibo.estado).toBe('sin-pruebas')
    expect(r.recibo.frase).toMatch(/conecta OpenAI o Google/)
  })
  it('si el oído falla, sin-pruebas y no se cae', async () => {
    const oido: Oido = { info: stt(), otroProveedor: true, oir: async () => { throw new Error('429') } }
    const r = await comprobarVoz({ audio, texto: TEXTO, oido })
    expect(r.recibo.estado).toBe('sin-pruebas')
    expect(r.recibo.frase).toMatch(/429/)
  })
  it('con el mismo proveedor lo dice en el recibo', async () => {
    const r = await comprobarVoz({ audio, texto: TEXTO, oido: oidoDe(TEXTO, false) })
    expect(r.recibo.estado).toBe('verificado')
    expect(r.recibo.frase).toMatch(/otro modelo del mismo proveedor/)
  })
})

describe('la voz y el oído locales de la memoria', () => {
  it('el oído local recibe PCM flotante a 16 kHz desde un WAV de 22 kHz', async () => {
    let recibido: Float32Array | null = null
    const oir = oirEnLocal(async (pcm, idioma) => { recibido = new Float32Array(pcm); return { texto: `oído en ${idioma}` } })
    const r = await oir(wav(new Array(22_050).fill(0.5), 22_050), { idioma: 'es' })
    expect(r).toEqual({ texto: 'oído en es', segundos: 1 })
    expect(recibido!.length).toBe(16_000)
    expect(recibido![10]).toBeCloseTo(0.5, 3)
    await expect(oir(new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0]), {})).rejects.toThrow(/WAV/)
  })
  it('la voz local da WAV y la vuelve a oír otro proveedor', async () => {
    const r = await vozComprobada({ texto: 'hola', generador: generadorLocal(async () => audio.slice().buffer), info: { ...tts, proveedor: 'local', precio: { usd: 0, por: 'minuto' } }, oido: oidoDe('Hola.') })
    expect(r.recibo.estado).toBe('verificado')
    expect(r.recibo.coste.generar).toBe(0)
  })
})
