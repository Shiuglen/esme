// La respuesta en voz por frases: el texto llega a trozos (streaming) y cada frase se manda a la voz en cuanto acaba,
// así Esme empieza a sonar mientras sigue pensando el resto. Los audios salen en orden aunque una frase corta se genere
// antes que la larga de delante. Puro: el texto y la voz entran inyectados.
import { leerWav } from '../medios/cabeceras'
import { LETRAS_POR_MINUTO } from '../medios/matriz'
import type { Generador, OpcionesVoz } from '../medios/voz'

/** Una frase no espera más de esto a su punto: pasado, se corta en la última coma o espacio (para que suene ya). */
export const MAX_LETRAS_FRASE = 200

// Tras estas, un punto no acaba la frase («Sr. García», «p. ej. esto»)
const ABREVIATURAS = new Set(['sr', 'sra', 'srta', 'dr', 'dra', 'ud', 'uds', 'vd', 'vds', 'p', 'ej', 'pág', 'pag', 'núm', 'num', 'aprox', 'vs', 'av', 'avda', 'dto', 'tel', 'e', 'i', 'g'])

/** Parte un texto que llega a trozos en frases completas. */
export function partidor(maxLetras = MAX_LETRAS_FRASE) {
  let buf = ''
  const fin = (texto: string): number => {
    // devuelve dónde acaba la primera frase completa (índice tras el corte), o -1
    for (let i = 0; i < texto.length; i++) {
      const c = texto[i]
      if (c === '\n') return i + 1
      if (!'.!?…'.includes(c)) continue
      // el signo puede ir seguido de más signos o de comillas y paréntesis que cierran
      let j = i + 1
      while (j < texto.length && '.!?…»"\')]'.includes(texto[j])) j++
      if (j >= texto.length) return -1                 // aún no se sabe qué viene detrás
      if (!/\s/.test(texto[j])) { i = j - 1; continue } // «3.5», «esme.app»: no acaba
      if (c === '.') {
        const palabra = /([\p{L}]+)$/u.exec(texto.slice(0, i))?.[1]?.toLowerCase()
        let k = j
        while (k < texto.length && /[ \t]/.test(texto[k])) k++
        if (k >= texto.length) return -1               // falta ver cómo sigue
        if (palabra && ABREVIATURAS.has(palabra) && texto[k] !== '\n') continue
        if (/\p{Ll}/u.test(texto[k])) continue         // sigue en minúscula: no era el final
      }
      return j
    }
    return -1
  }
  const cortarLarga = (texto: string): number => {
    if (texto.length <= maxLetras) return -1
    const trozo = texto.slice(0, maxLetras)
    const coma = Math.max(trozo.lastIndexOf(', '), trozo.lastIndexOf('; '), trozo.lastIndexOf(': '))
    if (coma > maxLetras / 3) return coma + 1
    const espacio = trozo.lastIndexOf(' ')
    return espacio > 0 ? espacio : maxLetras
  }
  const sacar = (): string[] => {
    const out: string[] = []
    for (;;) {
      let i = fin(buf)
      if (i < 0) i = cortarLarga(buf)
      if (i < 0) return out
      const f = buf.slice(0, i).trim()
      buf = buf.slice(i)
      if (f) out.push(f)
    }
  }
  return {
    empujar(delta: string): string[] { buf += delta; return sacar() },
    cerrar(): string[] { const out = sacar(); const f = buf.trim(); buf = ''; return f ? [...out, f] : out },
  }
}

/** Lo que se dice en voz alta de una frase escrita: sin markdown, sin enlaces deletreados. '' si no hay nada que decir. */
export function paraDecir(frase: string): string {
  const t = frase
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'el enlace')
    .replace(/^\s*(#{1,6}|[-*+•]|\d+[.)])\s+/, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/(^|\s)[*_](\S[^*_]*\S|\S)[*_](?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
  return /[\p{L}\p{N}]/u.test(t) ? t : ''
}

export type AudioFrase = { n: number; frase: string; audio: Uint8Array; formato: string | null; ms: number }
export type ResultadoHablar = {
  texto: string
  frases: string[]
  /** Milisegundos desde el principio hasta la primera frase entera, el primer audio listo y el final del texto. */
  primeraFraseMs: number | null
  primerSonidoMs: number | null
  finTextoMs: number | null
  /** Segundos de voz que se dijeron (del WAV si lo es; si no, estimados por las letras). */
  segundos: number
  letras: number
  fallos: number
  cortado: boolean
}

/** Habla una respuesta que llega a trozos: frase a frase, en orden, con hasta `enParalelo` frases generándose a la vez. */
export async function hablarPorFrases(d: {
  texto: AsyncIterable<string>
  decir: Generador
  opciones?: OpcionesVoz
  abortSignal?: AbortSignal
  ahora?: () => number
  enParalelo?: number
  alTexto?(delta: string): void
  alAudio(a: AudioFrase): void | Promise<void>
}): Promise<ResultadoHablar> {
  const ahora = d.ahora ?? Date.now
  const t0 = ahora()
  const max = Math.max(1, d.enParalelo ?? 2)
  const p = partidor()
  const r: ResultadoHablar = { texto: '', frases: [], primeraFraseMs: null, primerSonidoMs: null, finTextoMs: null, segundos: 0, letras: 0, fallos: 0, cortado: false }
  type Hecho = { ok: true; audio: Uint8Array; formato?: string } | { ok: false }
  const cola: Promise<Hecho>[] = []
  let textoAcabado = false
  let avisar: (() => void) | null = null
  const despertar = () => { const a = avisar; avisar = null; a?.() }
  const cortado = () => !!d.abortSignal?.aborted

  // a lo sumo `max` frases generándose a la vez: no se le lanzan veinte peticiones a la voz de golpe
  let enVuelo = 0
  const esperan: (() => void)[] = []
  const tomar = () => (enVuelo < max ? (enVuelo++, Promise.resolve()) : new Promise<void>((ok) => esperan.push(ok)))
  const soltar = () => { const s = esperan.shift(); if (s) s(); else enVuelo-- }

  let enCodigo = false
  const lanzar = (escrita: string) => {
    if (/^\s*```/.test(escrita)) { enCodigo = !enCodigo; return }   // el código no se lee en voz alta
    const f = enCodigo ? '' : paraDecir(escrita)
    if (!f) return
    if (r.primeraFraseMs === null) r.primeraFraseMs = ahora() - t0
    r.frases.push(f)
    r.letras += f.length
    cola.push(tomar().then(() => d.decir(f, { ...d.opciones, abortSignal: d.abortSignal }))
      .then((a): Hecho => ({ ok: true, ...a }), (): Hecho => ({ ok: false }))   // nunca rechaza: una frase sin voz no tumba las demás
      .finally(soltar))
    despertar()
  }

  const consumidor = (async () => {
    for (let i = 0; ; i++) {
      while (i >= cola.length && !textoAcabado && !cortado()) await new Promise<void>((ok) => { avisar = ok })
      if (cortado() || i >= cola.length) return
      const h = await cola[i]
      if (cortado()) return
      if (!h.ok) { r.fallos++; continue }
      if (r.primerSonidoMs === null) r.primerSonidoMs = ahora() - t0
      const w = h.formato === 'wav' || !h.formato ? leerWav(h.audio) : null
      r.segundos += w ? w.segundos : (r.frases[i].length / LETRAS_POR_MINUTO) * 60
      await d.alAudio({ n: i, frase: r.frases[i], audio: h.audio, formato: h.formato ?? (w ? 'wav' : null), ms: ahora() - t0 })
    }
  })()

  const alCortar = () => despertar()
  d.abortSignal?.addEventListener('abort', alCortar)
  try {
    for await (const delta of d.texto) {
      if (cortado()) break
      r.texto += delta
      d.alTexto?.(delta)
      for (const f of p.empujar(delta)) lanzar(f)
    }
    if (!cortado()) {
      r.finTextoMs = ahora() - t0
      for (const f of p.cerrar()) lanzar(f)
    }
  } finally {
    textoAcabado = true
    despertar()
    await consumidor
    d.abortSignal?.removeEventListener('abort', alCortar)
  }
  r.cortado = cortado()
  return r
}
