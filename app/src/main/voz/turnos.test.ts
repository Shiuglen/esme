import { describe, expect, it } from 'vitest'
import { leerWav } from '../medios/cabeceras'
import { wav } from '../medios/falsos-prueba'
import type { Generador } from '../medios/voz'
import { pcmAWav } from './audio'
import { ruido, seguidas, silencio, trozos, voz } from './senales-prueba'
import { CONFIRMAR_MS, Conversacion, type Accion, type DepsConversacion, type EventoVoz } from './turnos'

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
const audioCorto = wav(Array(1600).fill(0.1))   // 0,1 s

/** Una conversación con todo falso: oye los textos de `oye` por orden, piensa con `piensa` y apunta lo que pasa. */
function montar(o: { oye?: string[]; antesDeOir?: (n: number, signal: AbortSignal) => Promise<void>; decir?: Generador; piensa?: (texto: string, signal: AbortSignal) => AsyncIterable<string>; objetivo?: { id: string; titulo: string } | null; reloj?: { t: number } } = {}) {
  const eventos: EventoVoz[] = []
  const acciones: Accion[] = []
  const oidos: Uint8Array[] = []
  const pensados: string[] = []
  const senales: AbortSignal[] = []
  const oye = [...(o.oye ?? [])]
  const decir: Generador = async () => ({ audio: audioCorto, formato: 'wav' })
  const d: DepsConversacion = {
    oir: async (audio, { abortSignal }) => {
      oidos.push(audio)
      await o.antesDeOir?.(oidos.length, abortSignal)
      if (abortSignal.aborted) throw new Error('cortado')   // como un oído de verdad: lo cortado no se oye
      return { texto: oye.shift() ?? '' }
    },
    pensar: (texto, _h, { abortSignal }) => {
      pensados.push(texto); senales.push(abortSignal)
      return { texto: o.piensa ? o.piensa(texto, abortSignal) : (async function* () { yield 'Vale. '; yield 'Hecho.' })(), coste: async () => 0.0001 }
    },
    decir: o.decir ?? decir,
    objetivo: async () => (o.objetivo === undefined ? { id: 't1', titulo: 'Arreglar el login' } : o.objetivo),
    actuar: async (a) => { acciones.push(a); return a.orden === 'aplicar' ? 'Aplicado: 3 ficheros.' : 'Hecho.' },
    emitir: (e) => eventos.push(e),
    quien: { oido: 'openai/gpt-4o-mini-transcribe', voz: 'openai/tts-1', pensar: 'openrouter/qwen/qwen3:free' },
    precio: { oir: (s) => (s / 60) * 0.003, decir: (l) => (l / 900) * 0.015 },
    ...(o.reloj ? { ahora: () => o.reloj!.t } : {}),
    token: (() => { let i = 0; return () => `tok-${++i}` })(),
  }
  const c = new Conversacion('c1', d)
  return { c, eventos, acciones, oidos, pensados, senales, de: <T extends EventoVoz['tipo']>(t: T) => eventos.filter((e): e is Extract<EventoVoz, { tipo: T }> => e.tipo === t) }
}
/** Lo que llega del micro: una señal, en trozos de 20 ms. */
const hablar = (c: Conversacion, x: Float32Array) => { for (const t of trozos(x, 320)) c.audio(t) }
const decirlo = async (c: Conversacion) => c.fichero(pcmAWav(voz(0.5)))   // una frase cualquiera: el oído falso dice el texto

describe('una conversación hablada', () => {
  it('se oye la frase, se piensa y se contesta en texto y en voz por frases, y deja su medida', async () => {
    const m = montar({ oye: ['¿Qué tal fue la tarea?'] })
    hablar(m.c, seguidas(silencio(0.3), voz(1.2), silencio(1)))
    await m.c.esperar()
    // al oído le llegó un WAV con la frase (1,2 s más un poco), no el silencio
    const w = leerWav(m.oidos[0])!
    expect(w.segundos).toBeGreaterThan(1.2)
    expect(w.segundos).toBeLessThan(1.6)
    expect(m.de('oido')[0].texto).toBe('¿Qué tal fue la tarea?')
    expect(m.pensados).toEqual(['¿Qué tal fue la tarea?'])
    expect(m.de('respuesta').map((e) => e.delta).join('')).toBe('Vale. Hecho.')
    expect(m.de('audio').map((e) => [e.n, e.frase])).toEqual([[0, 'Vale.'], [1, 'Hecho.']])
    expect(m.de('estado').map((e) => e.estado)).toEqual(['oyendo', 'pensando', 'hablando', 'escuchando'])
    const [{ medida }] = m.de('medida')
    expect(medida).toMatchObject({ oido: 'openai/gpt-4o-mini-transcribe', voz: 'openai/tts-1', pensar: 'openrouter/qwen/qwen3:free', costePensar: 0.0001, cortado: false })
    // cuenta desde que dejaste de hablar: incluye los 700 ms que tarda en saberse que acabaste
    expect(medida.primerSonidoMs!).toBeGreaterThanOrEqual(700)
    expect(medida.segOidos).toBeGreaterThan(1.2)
    expect(medida.segDichos).toBeCloseTo(0.2, 2)
    expect(JSON.stringify(medida)).not.toMatch(/tarea|Vale|Hecho/)   // la medida no lleva lo dicho
  })

  it('el ruido de la habitación no es un turno: no se oye ni se contesta', async () => {
    const m = montar({ oye: ['no debería oírse'] })
    hablar(m.c, ruido(3, -42))
    await m.c.esperar()
    expect(m.oidos).toHaveLength(0)
    expect(m.eventos).toEqual([])
  })

  it('si el oído no entiende nada (texto vacío), no contesta', async () => {
    const m = montar({ oye: [''] })
    await decirlo(m.c)
    expect(m.pensados).toEqual([])
    expect(m.de('audio')).toEqual([])
  })
})

describe('hablarle encima', () => {
  it('si empiezas a hablar mientras contesta, calla al momento, corta lo que pensaba y oye lo nuevo', async () => {
    let primera!: () => void
    const sono = new Promise<void>((ok) => { primera = ok })
    const m = montar({
      oye: ['Cuéntame qué pasó hoy', 'Espera, mejor dime solo lo importante'],
      piensa: (texto, signal) => (async function* () {
        if (texto.startsWith('Espera')) { yield 'Lo importante: todo bien.'; return }
        for (let i = 0; i < 20; i++) { if (signal.aborted) return; yield `Frase número ${i}. `; await espera(15) }
      })(),
    })
    const quita = setInterval(() => { if (m.de('audio').length) { clearInterval(quita); primera() } }, 2)
    hablar(m.c, seguidas(voz(1), silencio(1)))
    await sono
    const audiosAntes = m.de('audio').length
    hablar(m.c, voz(0.5))   // le hablas encima: 0,5 s de voz con la suya sonando
    expect(m.de('callar')).toHaveLength(1)
    expect(m.senales[0].aborted).toBe(true)
    hablar(m.c, silencio(1))
    await m.c.esperar()
    const delPrimero = m.de('audio').filter((e) => e.turno === 1)
    expect(delPrimero.length).toBeLessThan(20)
    expect(delPrimero.length).toBeLessThanOrEqual(audiosAntes + 1)   // como mucho la frase que ya estaba en camino
    expect(m.pensados[1]).toBe('Espera, mejor dime solo lo importante')
    expect(m.de('audio').filter((e) => e.turno === 2).map((e) => e.frase)).toEqual(['Lo importante: todo bien.'])
    const [cortado] = m.de('medida')
    expect(cortado.medida.cortado).toBe(true)
  })

  it('si empiezas otra frase mientras se oye la anterior (con su voz aún sonando), no se pierde lo tuyo', async () => {
    const puertas = [0, 1, 2].map(() => { let abrir!: () => void; const p = new Promise<void>((ok) => { abrir = ok }); return { p, abrir } })
    let oyendo2!: () => void
    const llegaA2 = new Promise<void>((ok) => { oyendo2 = ok })
    const m = montar({
      oye: ['Primera', 'Segunda', 'Tercera'],
      antesDeOir: async (n) => { if (n === 2) oyendo2(); if (n <= 2) await puertas[n - 1].p },
      decir: async () => ({ audio: wav(Array(16_000).fill(0.1)), formato: 'wav' }),   // 1 s por frase: su voz suena un rato
    })
    hablar(m.c, seguidas(voz(0.6), silencio(1)))   // la primera se queda oyéndose…
    hablar(m.c, seguidas(voz(0.6), silencio(1)))   // …mientras dices la segunda (con ella callada: no corta)
    puertas[0].abrir()                             // contesta a la primera y su voz suena ~2 s
    await llegaA2                                  // la segunda se está oyendo…
    hablar(m.c, voz(0.6))                          // …y empiezas la tercera con su voz aún sonando: calla
    expect(m.de('callar')).toHaveLength(1)
    puertas[1].abrir()
    hablar(m.c, silencio(1))
    await m.c.esperar()
    expect(m.de('oido').map((e) => e.texto)).toEqual(['Primera', 'Segunda', 'Tercera'])
    expect(m.pensados).toEqual(['Primera', 'Segunda', 'Tercera'])
  })

  it('con ella callada, empezar a hablar no corta nada', async () => {
    const m = montar({ oye: ['Hola'] })
    hablar(m.c, seguidas(voz(0.6), silencio(1)))
    await m.c.esperar()
    await espera(250)   // ya no suena su respuesta (0,2 s de audio)
    hablar(m.c, voz(0.5))
    expect(m.de('callar')).toEqual([])
  })
})

describe('lo que actúa pide un «sí» en otro turno o el botón', () => {
  it('«aplícalo» pregunta y no aplica; un «sí» después, sí (una sola vez)', async () => {
    const m = montar({ oye: ['Aplícalo', 'Sí'] })
    await decirlo(m.c)
    expect(m.acciones).toEqual([])
    const [p] = m.de('te-necesita')
    expect(p).toMatchObject({ token: 'tok-1', accion: { orden: 'aplicar', titulo: 'Arreglar el login' } })
    expect(m.de('audio')[0].frase).toBe('¿Aplico los cambios de «Arreglar el login» en tu carpeta?')
    await decirlo(m.c)
    expect(m.acciones).toEqual([{ orden: 'aplicar', tarea: 't1', titulo: 'Arreglar el login' }])
    expect(m.de('resuelto')).toEqual([{ tipo: 'resuelto', id: 'c1', token: 'tok-1', como: 'si' }])
    expect(m.de('hecho')[0].frase).toBe('Aplicado: 3 ficheros.')
    expect(m.de('audio').at(-1)!.frase).toBe('Aplicado: 3 ficheros.')
    expect(await m.c.confirmar('tok-1', true)).toBe(false)   // ya se usó
    expect(m.acciones).toHaveLength(1)
    expect(m.pensados).toEqual([])   // ninguna orden pasó por la IA
  })

  it('«aplícalo, sí» de un tirón no aplica; un «sí» sin nada pendiente, tampoco', async () => {
    const m = montar({ oye: ['Aplícalo, sí', 'sí'] })
    await decirlo(m.c)
    await decirlo(m.c)
    expect(m.acciones).toEqual([])
  })

  it('«no» (o «para») a la pregunta: no se hace', async () => {
    const m = montar({ oye: ['Para', 'No, déjalo'], objetivo: { id: 't2', titulo: 'Traducir' } })
    await decirlo(m.c)
    expect(m.de('te-necesita')[0].accion).toEqual({ orden: 'parar', titulo: 'Traducir' })
    await decirlo(m.c)
    expect(m.acciones).toEqual([])
    expect(m.de('resuelto')[0].como).toBe('no')
    expect(m.de('audio').at(-1)!.frase).toBe('Vale, no lo hago.')
  })

  it('el botón vale solo con el token de la pregunta en pie', async () => {
    const m = montar({ oye: ['Deshazlo'] })
    await decirlo(m.c)
    expect(await m.c.confirmar('tok-otro', true)).toBe(false)
    expect(m.acciones).toEqual([])
    expect(await m.c.confirmar('tok-1', true)).toBe(true)
    expect(m.acciones).toEqual([{ orden: 'deshacer', tarea: 't1', titulo: 'Arreglar el login' }])
    expect(await m.c.confirmar('tok-1', true)).toBe(false)
    expect(m.acciones).toHaveLength(1)
  })

  it('pasado un minuto, el «sí» ya no actúa', async () => {
    const reloj = { t: 1_000 }
    const m = montar({ oye: ['Aplícalo', 'Sí'], reloj })
    await decirlo(m.c)
    reloj.t += CONFIRMAR_MS + 1
    await decirlo(m.c)
    expect(m.acciones).toEqual([])
    expect(m.de('resuelto')[0].como).toBe('caducado')
    expect(m.de('audio').at(-1)!.frase).toMatch(/Ha pasado más de un minuto/)
  })

  it('sin tarea a la que aplicar, lo dice y no pregunta', async () => {
    const m = montar({ oye: ['Aplícalo'], objetivo: null })
    await decirlo(m.c)
    expect(m.de('te-necesita')).toEqual([])
    expect(m.de('audio')[0].frase).toBe('No hay ninguna tarea con cambios para aplicar.')
  })
})

describe('contestar o hacerlo tarea', () => {
  it('lo que parece trabajo pregunta si lo empieza como tarea; con «sí» la empieza con lo que dijiste', async () => {
    const m = montar({ oye: ['Arregla el fallo del login en la app de Android', 'Vale, hazlo'] })
    await decirlo(m.c)
    expect(m.pensados).toEqual([])
    expect(m.de('te-necesita')[0].accion).toEqual({ orden: 'empezar', texto: 'Arregla el fallo del login en la app de Android' })
    await decirlo(m.c)
    expect(m.acciones).toEqual([{ orden: 'empezar', texto: 'Arregla el fallo del login en la app de Android' }])
  })

  it('con «no», te lo contesta aquí', async () => {
    const m = montar({ oye: ['Escribe un poema corto sobre el otoño en Madrid', 'No'] })
    await decirlo(m.c)
    await decirlo(m.c)
    expect(m.acciones).toEqual([])
    expect(m.pensados).toEqual(['Escribe un poema corto sobre el otoño en Madrid'])
  })

  it('«encárgalo» después de una pregunta contestada usa lo último que pediste', async () => {
    const m = montar({ oye: ['¿Cómo traduzco el README al inglés?', 'Encárgalo', 'Sí'] })
    await decirlo(m.c)
    await decirlo(m.c)
    expect(m.de('te-necesita')[0].pregunta).toMatch(/^¿Empiezo una tarea con esto: «¿Cómo traduzco el README al inglés\?»\?/)
    await decirlo(m.c)
    expect(m.acciones).toEqual([{ orden: 'empezar', texto: '¿Cómo traduzco el README al inglés?' }])
  })

  it('al parar, calla y no oye más', async () => {
    const m = montar({ oye: ['Hola'] })
    m.c.parar()
    hablar(m.c, seguidas(voz(1), silencio(1)))
    await m.c.esperar()
    expect(m.oidos).toEqual([])
    expect(m.de('estado').map((e) => e.estado)).toEqual(['parada'])
  })
})
