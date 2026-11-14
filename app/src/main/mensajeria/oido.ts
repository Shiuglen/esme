// El oído de las notas de voz de Telegram es el de la voz (`voz/`): el mismo modo que elegiste (local, rápido o barato), las
// mismas medidas y la misma regla de empresa. En «local» la nota no sale de tu ordenador; si no hay oído, la voz dice por qué
// y esa frase llega al chat tal cual.
import type { Transcriptor } from './servicio'

export type ResultadoNota = { ok: true; texto: string; local?: boolean } | { ok: false; error: string }

export const transcriptorDeVoz = (transcribir: (audio: Uint8Array) => Promise<ResultadoNota>): Transcriptor =>
  async (audio) => {
    const r = await transcribir(audio)
    if (!r.ok) throw new Error(r.error)
    return { texto: r.texto }
  }
