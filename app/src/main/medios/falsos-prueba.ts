// Ficheros y modelos falsos para las pruebas de medios (no es una prueba: lo importan las pruebas).
import { MockImageModelV4, MockLanguageModelV4, MockSpeechModelV4, MockTranscriptionModelV4 } from 'ai/test'
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
export const le16 = (n: number) => [n & 255, (n >>> 8) & 255]
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255]
const le32 = (n: number) => [...le16(n & 0xffff), ...le16(n >>> 16)]
export const txt = (s: string) => [...s].map((c) => c.charCodeAt(0))

export const png = (w: number, h: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...txt('IHDR'), ...be32(w), ...be32(h), 8, 6, 0, 0, 0, 0, 0, 0, 0])
// SOI, un APP0 de relleno, un DHT (C4, que no es tamaño) y el SOF2 con alto y ancho
export const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc4, 0, 4, 0, 0,
  0xff, 0xc2, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0])
const riff = (tipo: string, cuerpo: number[]) => new Uint8Array([...txt('RIFF'), ...le32(4 + 8 + cuerpo.length), ...txt('WEBP'), ...txt(tipo), ...le32(cuerpo.length), ...cuerpo, ...Array(10).fill(0)])
export const webpVP8 = (w: number, h: number) => riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h)])
export const webpVP8L = (w: number, h: number) => { const v = ((w - 1) | ((h - 1) << 14)) >>> 0; return riff('VP8L', [0x2f, ...le32(v)]) }
export const webpVP8X = (w: number, h: number) => riff('VP8X', [0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)])

/** Un WAV PCM de 16 bits con estas muestras (de -1 a 1). */
export function wav(muestras: number[], muestreo = 16_000, canales = 1): Uint8Array {
  const datos = muestras.flatMap((s) => le16(Math.round(Math.max(-1, Math.min(1, s)) * 32767) & 0xffff))
  return new Uint8Array([...txt('RIFF'), ...le32(36 + datos.length), ...txt('WAVE'), ...txt('fmt '), ...le32(16), ...le16(1), ...le16(canales),
    ...le32(muestreo), ...le32(muestreo * 2 * canales), ...le16(2 * canales), ...le16(16), ...txt('LIST'), ...le32(3), 1, 2, 3, 0, ...txt('data'), ...le32(datos.length), ...datos])
}


// ── Modelos falsos de AI SDK (ai/test): voz, oído e imagen, sin red ────────────────────────────────────────────────────

const respuesta = (modelId: string) => ({ timestamp: new Date(0), modelId, headers: {} })

/** Una voz falsa que devuelve estos bytes, y apunta los textos que se le pidieron. */
export function vozFalsa(audio: Uint8Array, provider = 'openai') {
  const pedidos: string[] = []
  const modelo = new MockSpeechModelV4({ provider, modelId: 'tts-falso', doGenerate: async (o) => { pedidos.push(o.text); return { audio, warnings: [], response: respuesta('tts-falso') } } })
  return { modelo, pedidos }
}
/** Un oído falso que «oye» este texto. */
export function oidoFalso(texto: string, provider = 'google') {
  let llamadas = 0
  const modelo = new MockTranscriptionModelV4({ provider, modelId: 'stt-falso', doGenerate: async () => { llamadas++; return { text: texto, segments: [], language: 'es', durationInSeconds: 3, warnings: [], response: respuesta('stt-falso') } } })
  return { modelo, llamadas: () => llamadas }
}
/** Una IA de imágenes falsa que devuelve estas imágenes (en bytes). */
export function imagenFalsa(imagenes: Uint8Array[], provider = 'openai') {
  const pedidos: { prompt: unknown; n: number; size?: string; aspectRatio?: string }[] = []
  const modelo = new MockImageModelV4({ provider, modelId: 'img-falsa', maxImagesPerCall: 4, doGenerate: async (o) => {
    pedidos.push({ prompt: o.prompt, n: o.n, size: o.size, aspectRatio: o.aspectRatio })
    return { images: imagenes.slice(0, o.n), warnings: [], response: respuesta('img-falsa') }
  } })
  return { modelo, pedidos }
}

/** Un juez falso con visión: contesta lo que diga `responder` (con el prompt) y apunta si le llegó la imagen. */
export function juezFalso(responder: (prompt: string) => string, provider = 'anthropic') {
  const vistas: { conImagen: boolean; prompt: string }[] = []
  const modelo = new MockLanguageModelV4({
    provider, modelId: 'juez',
    doGenerate: (async (opts: { prompt: { role: string; content: unknown }[] }) => {
      const usuario = opts.prompt.find((m) => m.role === 'user')?.content as { type: string; text?: string }[]
      const prompt = usuario.filter((p) => p.type === 'text').map((p) => p.text).join('\n')
      vistas.push({ conImagen: usuario.some((p) => p.type === 'file' || p.type === 'image'), prompt })
      return { content: [{ type: 'text', text: responder(prompt) }], finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 200, text: 200, reasoning: 0 } }, warnings: [] }
    }) as never,
  })
  return { modelo, vistas }
}
/** Un veredicto que da por buenos (o no) todos los puntos obligatorios del prompt. */
export const veredicto = (cumple: (id: number) => boolean, extra: { punto: string; cumple: boolean }[] = []) => (prompt: string) => {
  const ids = [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
  return '```json\n' + JSON.stringify({ puntos: [...ids.map((id) => ({ id, punto: `punto ${id}`, cumple: cumple(id), porque: cumple(id) ? 'se ve' : 'no se ve' })), ...extra.map((e) => ({ ...e, porque: '' }))] }) + '\n```'
}
