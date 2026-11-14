// La voz con su prueba: se genera el audio, se mira que lo sea por sus bytes, se vuelve a transcribir con OTRO proveedor
// (o con otro modelo, o con el oído local de la memoria) y se mide el WER contra el texto pedido. «Verificado» solo si el
// audio es válido y el WER ≤ 10 %. Sin red en las pruebas: el generador y el oído entran inyectados.
import { generateSpeech, transcribe, type SpeechModel, type TranscriptionModel } from 'ai'
import { formatoAudio, leerWav, remuestrear } from './cabeceras'
import { LETRAS_POR_MINUTO, estimar, type ModeloMedio } from './matriz'
import { estadoDe, fraseDe } from './recibo'
import type { ComprobacionMedio, ReciboMedio } from './tipos'
import { UMBRAL_WER, vozCumple, wer } from './wer'

export type OpcionesVoz = { voz?: string; formato?: string; idioma?: string; abortSignal?: AbortSignal }
export type Generador = (texto: string, o: OpcionesVoz) => Promise<{ audio: Uint8Array; formato?: string }>
export type Oido = { info: ModeloMedio; otroProveedor: boolean; oir(audio: Uint8Array, o: { idioma?: string; abortSignal?: AbortSignal }): Promise<{ texto: string; segundos?: number }> }

/** Un generador con un modelo de voz de AI SDK (OpenAI, Google…). */
export const generadorDeModelo = (model: SpeechModel): Generador => async (text, o) => {
  const r = await generateSpeech({ model, text, voice: o.voz, outputFormat: o.formato, language: o.idioma, abortSignal: o.abortSignal, maxRetries: 1 })
  return { audio: r.audio.uint8Array, formato: r.audio.format }
}
/** La voz local de la memoria (siempre WAV). */
export const generadorLocal = (decir: (texto: string) => Promise<ArrayBuffer>): Generador => async (texto) => ({ audio: new Uint8Array(await decir(texto)), formato: 'wav' })

/** Un oído con un modelo de transcripción de AI SDK. */
export const oirConModelo = (model: TranscriptionModel) => async (audio: Uint8Array, o: { abortSignal?: AbortSignal }) => {
  const r = await transcribe({ model, audio, abortSignal: o.abortSignal, maxRetries: 1 })
  return { texto: r.text, segundos: r.durationInSeconds }
}
/** El oído local de la memoria: quiere PCM flotante mono a 16 kHz, así que solo entiende WAV. */
export const oirEnLocal = (oir: (pcm: ArrayBuffer, idioma: string) => Promise<{ texto: string }>) => async (audio: Uint8Array, o: { idioma?: string }) => {
  const w = leerWav(audio)
  if (!w) throw new Error('el oído local solo lee WAV')
  const pcm = remuestrear(w.muestras, w.muestreo, 16_000)
  return { texto: (await oir(pcm.buffer as ArrayBuffer, o.idioma ?? 'es')).texto, segundos: w.segundos }
}

const pct = (x: number) => `${Math.round(x * 1000) / 10} %`.replace('.', ',')

export type ResultadoVoz = { audio: Uint8Array | null; formato: string | null; recibo: ReciboMedio; oido?: string }

/** Genera la voz y la comprueba. No lanza por la comprobación: un oído que falla deja el recibo en «sin-pruebas». */
export async function vozComprobada(d: {
  texto: string; generador: Generador; info: ModeloMedio; oido: Oido | null; opciones?: OpcionesVoz; estimado?: number | null; ahora?: () => number
}): Promise<ResultadoVoz> {
  const ahora = d.ahora ?? Date.now
  const t0 = ahora()
  const g = await d.generador(d.texto, d.opciones ?? {})
  const costeGenerar = estimar(d.info, { letras: d.texto.length })
  const r = await comprobarVoz({ audio: g.audio, texto: d.texto, oido: d.oido, opciones: d.opciones })
  const generador = `${d.info.proveedor} · ${d.info.modelo}`
  return {
    audio: g.audio, formato: r.formato ?? g.formato ?? null, oido: r.oido,
    recibo: { ...r.recibo, generador, coste: { estimado: d.estimado ?? costeGenerar, generar: costeGenerar, comprobar: r.recibo.coste.comprobar }, ms: ahora() - t0 },
  }
}

/** Comprueba un audio ya hecho contra el texto que tenía que decir (sirve para lo generado y para `comprobar(ruta)`). */
export async function comprobarVoz(d: { audio: Uint8Array; texto: string; oido: Oido | null; opciones?: OpcionesVoz; ahora?: () => number }): Promise<{ formato: string | null; recibo: ReciboMedio; oido?: string }> {
  const ahora = d.ahora ?? Date.now
  const t0 = ahora()
  const cs: ComprobacionMedio[] = []
  const formato = formatoAudio(d.audio)
  cs.push(formato
    ? { que: 'Es audio', ok: true, detalle: `Audio ${formato.toUpperCase()} de ${Math.round(d.audio.length / 1024)} KB.` }
    : { que: 'Es audio', ok: false, detalle: 'Lo que llegó no es un audio WAV, MP3, OGG, FLAC ni AAC (cabecera desconocida).' })
  let costeComprobar: number | null = 0
  let quien: string | undefined
  if (formato) {
    if (!d.oido) cs.push({ que: 'Se vuelve a oír', ok: null, detalle: 'no hay con qué transcribirlo: conecta OpenAI o Google, o enciende la memoria' })
    else {
      quien = `${d.oido.info.proveedor} · ${d.oido.info.modelo}`
      try {
        const o = await d.oido.oir(d.audio, { idioma: d.opciones?.idioma, abortSignal: d.opciones?.abortSignal })
        const segundos = o.segundos ?? (formato === 'wav' ? leerWav(d.audio)?.segundos : undefined) ?? (d.texto.length / LETRAS_POR_MINUTO) * 60
        costeComprobar = estimar(d.oido.info, { segundos })
        const c = wer(d.texto, o.texto)
        const errores = c.sustituciones + c.borradas + c.insertadas
        const quienLoOye = d.oido.otroProveedor ? `otro proveedor (${quien})` : `otro modelo del mismo proveedor (${quien}), porque no tienes otro`
        cs.push({
          que: 'Dice lo pedido', ok: vozCumple(c),
          detalle: `Se volvió a oír con ${quienLoOye}: WER ${pct(c.wer)} (${errores} de ${c.referencia} palabras; el límite es ${pct(UMBRAL_WER)}).`
            + (vozCumple(c) ? '' : ` Se oyó: «${o.texto.slice(0, 200)}»`),
        })
      } catch (e) {
        cs.push({ que: 'Se vuelve a oír', ok: null, detalle: `la transcripción falló (${e instanceof Error ? e.message : String(e)})` })
      }
    }
  }
  return {
    formato, oido: quien,
    recibo: { estado: estadoDe(cs), frase: fraseDe(cs), comprobaciones: cs, coste: { estimado: null, generar: null, comprobar: costeComprobar }, ms: ahora() - t0, generador: '', ...(quien ? { comprobador: quien } : {}) },
  }
}
