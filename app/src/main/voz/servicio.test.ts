import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { leerWav } from '../medios/cabeceras'
import { wav } from '../medios/falsos-prueba'
import type { ModeloMedio } from '../medios/matriz'
import { pcmAWav } from './audio'
import { ServicioVoz, preferenciasValidas, type DepsVoz, type Pensador } from './servicio'
import { trozos, voz } from './senales-prueba'
import type { Accion, EventoVoz } from './turnos'

let raiz = ''
const vivos: ServicioVoz[] = []
beforeEach(async () => { raiz = await mkdtemp(join(tmpdir(), 'esme-voz-')) })
afterEach(async () => { for (const s of vivos.splice(0)) await s.cerrar(); await rm(raiz, { recursive: true, force: true }) })

const OGG = new Uint8Array([...'OggS'].map((c) => c.charCodeAt(0)).concat(Array(40).fill(0)))
const GRATIS: Pensador = { id: 'openrouter/qwen/qwen3:free', nombre: 'Qwen3 (gratis)', local: false, gratis: true }
const OLLAMA: Pensador = { id: 'local:ollama/llama3', nombre: 'Llama 3 · Ollama', local: true, gratis: true }

function montar(o: { conectados?: string[]; pensadores?: Pensador[]; oye?: string[]; aWav?: DepsVoz['aWav'] } = {}) {
  const eventos: EventoVoz[] = []
  const oidos: { quien: string; audio: Uint8Array; idioma?: string }[] = []
  const dichos: { quien: string; texto: string; voz?: string }[] = []
  const acciones: Accion[] = []
  const oye = [...(o.oye ?? [])]
  let n = 0
  const d: DepsVoz = {
    raiz,
    conectados: async () => o.conectados ?? ['openai', 'local'],
    oido: (m: ModeloMedio) => async (audio, op) => { oidos.push({ quien: `${m.proveedor}/${m.modelo}`, audio, idioma: op.idioma }); return { texto: oye.shift() ?? 'hola', segundos: 2 } },
    voz: (m: ModeloMedio) => async (texto, op) => { dichos.push({ quien: `${m.proveedor}/${m.modelo}`, texto, voz: op.voz }); return { audio: wav(Array(1600).fill(0.1)), formato: 'wav' } },
    pensadores: async () => o.pensadores ?? [GRATIS],
    pensar: () => ({ texto: (async function* () { yield 'Todo bien, ' ; yield 'gracias.' })(), coste: async () => 0 }),
    objetivo: async () => ({ id: 't1', titulo: 'Arreglar el login' }),
    actuar: async (a) => { acciones.push(a); return 'Hecho.' },
    emitir: (e) => eventos.push(e),
    ...(o.aWav ? { aWav: o.aWav } : {}),
    id: () => `voz-${++n}`,
  }
  const s = new ServicioVoz(d)
  vivos.push(s)
  return { s, eventos, oidos, dichos, acciones }
}
const hablar = (s: ServicioVoz, id: string, x: Float32Array, n = 320, hz?: number) => { for (const t of trozos(x, n)) expect(s.audio(id, t, hz)).toBe(true) }

describe('las preferencias', () => {
  it('se validan: modo, idioma y lo fijado (null lo quita)', () => {
    expect(preferenciasValidas({})).toEqual({ modo: 'barato', idioma: 'es' })
    expect(preferenciasValidas({ modo: 'rapido', idioma: 'en-US', voz: { proveedor: 'openai', nombre: 'alloy' } })).toEqual({ modo: 'rapido', idioma: 'en-US', voz: { proveedor: 'openai', nombre: 'alloy' } })
    expect(preferenciasValidas({ modo: 'gratis', idioma: '<script>' })).toEqual({ modo: 'barato', idioma: 'es' })
    expect(preferenciasValidas({ voz: null }, { modo: 'local', idioma: 'es', voz: { proveedor: 'openai' } })).toEqual({ modo: 'local', idioma: 'es' })
  })
  it('se guardan y se vuelven a leer', async () => {
    const a = montar()
    await a.s.ajustar({ modo: 'local' })
    expect(await montar().s.preferencias()).toMatchObject({ modo: 'local' })
  })
})

describe('qué hay y qué se usa', () => {
  it('barato: oído y voz de tu ordenador (gratis), la IA gratis primero; no es todo local si la IA no lo es', async () => {
    const d = await montar().s.disponible()
    expect(d.oidos.map((x) => x.clave)).toContain('openai/gpt-4o-mini-transcribe')
    expect(d.eleccion.oido).toMatchObject({ ok: true, clave: 'local/whisper-local', local: true })
    expect(d.eleccion.voz).toMatchObject({ ok: true, clave: 'local/piper' })
    expect(d.eleccion.pensar).toMatchObject({ ok: true, clave: GRATIS.id, local: false })
    expect(d.todoLocal).toBe(false)
  })

  it('local sin IA local para pensar: no empieza (no se manda nada fuera a escondidas)', async () => {
    const a = montar()
    await a.s.ajustar({ modo: 'local' })
    const r = await a.s.empezar()
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(/IA local/)
    const b = montar({ pensadores: [GRATIS, OLLAMA] })
    await b.s.ajustar({ modo: 'local' })
    expect(await b.s.empezar()).toMatchObject({ ok: true, todoLocal: true })
  })

  it('la voz fijada con su nombre llega a quien habla', async () => {
    const a = montar({ oye: ['¿Qué tal?'] })
    await a.s.ajustar({ voz: { proveedor: 'openai', modelo: 'tts-1', nombre: 'alloy' } })
    const r = await a.s.empezar()
    if (!r.ok) throw new Error(r.error)
    await a.s.conversacion(r.id)!.fichero(pcmAWav(voz(0.5)))
    expect(a.dichos[0]).toMatchObject({ quien: 'openai/tts-1', voz: 'alloy' })
  })
})

describe('la conversación por el servicio', () => {
  it('trozos del micro a 48 kHz → turno → medida guardada en disco solo con números', async () => {
    const a = montar({ oye: ['Cuéntame cómo va mi proyecto secreto'] })
    const r = await a.s.empezar()
    if (!r.ok) throw new Error(r.error)
    const a48 = Float32Array.from({ length: 48_000 * 3 }, (_, i) => (i > 24_000 && i < 24_000 + 48_000 ? 0.3 * Math.sin((2 * Math.PI * 220 * i) / 48_000) : 0))
    hablar(a.s, r.id, a48, 960, 48_000)
    await a.s.conversacion(r.id)!.esperar()
    await a.s.cerrar()
    expect(a.oidos[0].quien).toBe('local/whisper-local')
    expect(leerWav(a.oidos[0].audio)!.muestreo).toBe(16_000)
    expect(a.dichos.map((x) => x.texto)).toEqual(['Todo bien, gracias.'])
    const guardado = await readFile(join(raiz, 'medidas.json'), 'utf8')
    expect(JSON.parse(guardado)).toHaveLength(1)
    expect(guardado).not.toMatch(/secreto|Todo bien/)
    const m = await a.s.medidas()
    expect(m.proveedores[0]).toMatchObject({ proveedor: 'local', turnos: 1, costeMinuto: 0 })
  })

  it('un trozo que no vale o una conversación que no existe no entran; empezar otra para la anterior', async () => {
    const a = montar()
    const r1 = await a.s.empezar()
    if (!r1.ok) throw new Error(r1.error)
    expect(a.s.audio(r1.id, 'hola')).toBe(false)
    expect(a.s.audio('voz-nada', new Float32Array(10))).toBe(false)
    const r2 = await a.s.empezar()
    expect(r2.ok && r2.id).toBe('voz-2')
    expect(a.s.audio(r1.id, new Float32Array(10))).toBe(false)
    expect(a.eventos).toContainEqual({ tipo: 'estado', id: r1.id, estado: 'parada' })
    expect(await a.s.parar(r1.id)).toEqual({ ok: false })
    expect(await a.s.parar('voz-2')).toEqual({ ok: true })
  })

  it('el botón confirma por el servicio con su token', async () => {
    const a = montar({ oye: ['Aplícalo'] })
    const r = await a.s.empezar()
    if (!r.ok) throw new Error(r.error)
    await a.s.conversacion(r.id)!.fichero(pcmAWav(voz(0.5)))
    const p = a.eventos.find((e): e is Extract<EventoVoz, { tipo: 'te-necesita' }> => e.tipo === 'te-necesita')!
    expect(a.acciones).toEqual([])
    expect(await a.s.confirmar(r.id, 'otro', true)).toEqual({ ok: false })
    expect(await a.s.confirmar(r.id, p.token, true)).toEqual({ ok: true })
    expect(a.acciones).toHaveLength(1)
  })
})

describe('notas de voz (para la ventana y la mensajería)', () => {
  it('un WAV va al oído elegido (local en barato) con su idioma y su coste', async () => {
    const a = montar({ oye: ['nota de prueba'] })
    const r = await a.s.transcribir(pcmAWav(voz(1)), { idioma: 'en' })
    expect(r).toMatchObject({ ok: true, texto: 'nota de prueba', oido: 'local/whisper-local', local: true, coste: 0 })
    expect(a.oidos[0].idioma).toBe('en')
  })

  it('un OGG (Telegram) sin ffmpeg no puede ir al oído local: lo oye otro; con ffmpeg, el local recibe el WAV', async () => {
    const sin = montar()
    expect(await sin.s.transcribir(OGG)).toMatchObject({ ok: true, oido: 'openai/gpt-4o-mini-transcribe', local: false })
    expect(sin.oidos[0].audio).toBe(OGG)
    const convertido = pcmAWav(voz(0.3))
    const con = montar({ aWav: async () => convertido })
    expect(await con.s.transcribir(OGG)).toMatchObject({ ok: true, oido: 'local/whisper-local' })
    expect(con.oidos[0].audio).toBe(convertido)
  })

  it('en modo local, sin poder convertir, no lo manda fuera: lo dice', async () => {
    const a = montar()
    await a.s.ajustar({ modo: 'local' })
    const r = await a.s.transcribir(OGG)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(/solo lee WAV.*ffmpeg.*no se manda fuera/)
    expect(a.oidos).toEqual([])
  })

  it('lo que no es audio no se transcribe', async () => {
    expect(await montar().s.transcribir(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]))).toMatchObject({ ok: false })
    expect(await montar().s.transcribir('hola')).toMatchObject({ ok: false })
  })
})

// ── De punta a punta con audio de verdad, hecho con ffmpeg (si está) ────────────────────────────────────────────────

const hayFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true } catch { return false } })()

describe.skipIf(!hayFfmpeg)('con audio de ffmpeg (48 kHz, ruido rosa de fondo)', () => {
  it('dos frases separadas por 1 s de silencio son dos turnos, cada una con su duración', async () => {
    const f = join(raiz, 'frase.wav')
    // 0,5 s de fondo, 1,2 s de «voz» (un tono con sílabas), 1 s de fondo, 0,8 s de voz y 1 s de fondo; todo con ruido rosa
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'sine=f=220:d=1.2:sample_rate=48000', '-f', 'lavfi', '-i', 'sine=f=330:d=0.8:sample_rate=48000',
      '-f', 'lavfi', '-i', 'anoisesrc=d=4.5:c=pink:a=0.004:r=48000',
      '-filter_complex', '[0]volume=0.3,tremolo=f=4:d=0.5,adelay=500|500[a];[1]volume=0.3,tremolo=f=5:d=0.5,adelay=2700|2700[b];[a][b]amix=inputs=2:normalize=0[v];[v][2]amix=inputs=2:normalize=0,atrim=0:4.5',
      '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', f])
    const w = leerWav(new Uint8Array(await readFile(f)))!
    expect(w.muestreo).toBe(48_000)
    const a = montar({ oye: ['Primera frase', 'Segunda frase'] })
    const r = await a.s.empezar()
    if (!r.ok) throw new Error(r.error)
    hablar(a.s, r.id, w.muestras, 2048, 48_000)   // trozos como los de Web Audio
    await a.s.conversacion(r.id)!.esperar()
    expect(a.oidos).toHaveLength(2)
    const dur = a.oidos.map((o) => leerWav(o.audio)!.segundos)
    expect(dur[0]).toBeGreaterThan(1.1)
    expect(dur[0]).toBeLessThan(1.6)
    expect(dur[1]).toBeGreaterThan(0.7)
    expect(dur[1]).toBeLessThan(1.2)
    expect(a.dichos).toHaveLength(2)
  })
})
