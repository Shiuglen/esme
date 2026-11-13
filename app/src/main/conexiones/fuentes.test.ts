import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { alVerLimite, avisarLimite } from './avisos'
import { lecturaDeLinea, ultimaDeCodex } from './codex-sesiones'
import { hechosDeTareas } from './de-tareas'
import { RegistroVentanas } from './registro'
import type { Lectura } from './ventanas'

const AHORA = Date.UTC(2026, 10, 12, 11, 0, 0)
const dirs: string[] = []
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'esme-conexiones-')); dirs.push(d); return d }
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

// La forma de una línea de sesión de Codex (openai/codex, protocol.rs: EventMsg::TokenCount con RateLimitSnapshot).
const linea = (cuando: string, usado: number, extra: object = {}) => JSON.stringify({ timestamp: cuando, type: 'event_msg', payload: { type: 'token_count', info: null,
  rate_limits: { primary: { used_percent: usado, window_minutes: 300, resets_at: 1794500000 }, secondary: { used_percent: 12, window_minutes: 10080, resets_at: 1794900000 }, plan_type: 'plus', ...extra } } })

describe('lo que Codex dejó dicho de tu plan en sus sesiones', () => {
  it('saca las dos ventanas y el plan de una línea token_count', () => {
    const l = lecturaDeLinea(linea('2026-11-12T10:00:00.000Z', 41.5))
    expect(l).toMatchObject({ fuente: 'Codex', plan: 'plus', leido: Date.UTC(2026, 10, 12, 10, 0, 0) })
    expect(l?.ventanas).toEqual([
      { clase: '5h', usado: 41.5, renueva: 1794500000_000, agotada: false },
      { clase: 'semana', usado: 12, renueva: 1794900000_000, agotada: false },
    ])
  })
  it('lo que no es un token_count con límites no dice nada, y una línea rota tampoco', () => {
    expect(lecturaDeLinea(JSON.stringify({ timestamp: '2026-11-12T10:00:00Z', type: 'response_item', payload: { rate_limits: {} } }))).toBeNull()
    expect(lecturaDeLinea(JSON.stringify({ timestamp: '2026-11-12T10:00:00Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: null } }))).toBeNull()
    expect(lecturaDeLinea('{"rate_limits": roto')).toBeNull()
    expect(lecturaDeLinea('un mensaje de la persona que habla de "rate_limits"')).toBeNull()
  })
  it('entre varias sesiones gana la lectura más reciente, y de cada una, su última línea', async () => {
    const d = tmp()
    mkdirSync(join(d, '2026', '11', '12'), { recursive: true })
    writeFileSync(join(d, '2026', '11', '12', 'vieja.jsonl'), `${linea('2026-11-12T08:00:00.000Z', 10)}\n`)
    writeFileSync(join(d, '2026', '11', '12', 'nueva.jsonl'), `${linea('2026-11-12T09:00:00.000Z', 20)}\n{"type":"response_item"}\n${linea('2026-11-12T10:30:00.000Z', 77)}\n{"type":"otra"}\n`)
    for (const f of ['vieja.jsonl', 'nueva.jsonl']) utimesSync(join(d, '2026', '11', '12', f), AHORA / 1000, AHORA / 1000)
    const l = await ultimaDeCodex(d, AHORA)
    expect(l?.leido).toBe(Date.UTC(2026, 10, 12, 10, 30, 0))
    expect(l?.ventanas[0].usado).toBe(77)
  })
  it('sin carpeta, sin sesiones o con sesiones de hace semanas, no se sabe nada', async () => {
    expect(await ultimaDeCodex(join(tmp(), 'no-existe'), AHORA)).toBeNull()
    const d = tmp()
    writeFileSync(join(d, 'antigua.jsonl'), `${linea('2026-10-01T08:00:00.000Z', 10)}\n`)
    const hace20dias = (AHORA - 20 * 24 * 3600_000) / 1000
    utimesSync(join(d, 'antigua.jsonl'), hace20dias, hace20dias)
    expect(await ultimaDeCodex(d, AHORA)).toBeNull()
  })
})

describe('lo que tus tareas demostraron de cada programa', () => {
  const t = (motor: string, estado: string, fin: number, error?: string) => ({ motor, estado, fin, inicio: fin - 1000, ...(error ? { error } : {}) })
  it('una tarea que terminó bien deja la fecha de la última buena', () => {
    expect(hechosDeTareas([t('claude-code', 'lista', 100), t('claude-code', 'lista', 300), t('codex', 'lista', 200)]).buenas).toEqual({ 'claude-code': 300, codex: 200 })
  })
  it('el tropiezo sin salida dice si fue la cuota o la sesión; un error cualquiera no cuenta', () => {
    const h = hechosDeTareas([
      t('codex', 'error', 500, "You've hit your usage limit. Try again later."),
      t('gemini', 'error', 600, 'Authentication required'),
      t('qwen', 'error', 700, 'ENOENT: no existe el fichero'),
      t('codex', 'error', 400, 'Authentication required'),
    ])
    expect(h.tropiezos).toEqual({ codex: { cuando: 500, motivo: 'cuota' }, gemini: { cuando: 600, motivo: 'sesion' } })
    expect(h.buenas).toEqual({})
  })
  it('una tarea sin fecha o en marcha no demuestra nada', () => {
    expect(hechosDeTareas([{ motor: 'codex', estado: 'lista' }, { motor: 'codex', estado: 'trabajando', inicio: 5 }])).toEqual({ tropiezos: {}, buenas: {} })
  })
})

describe('el registro de lecturas', () => {
  const lectura = (leido: number, usado: number, clase: '5h' | 'semana' = '5h'): Lectura => ({ fuente: 'Claude Code', leido, ventanas: [{ clase, usado, renueva: leido + 3600_000, agotada: false }] })
  it('guarda cada lectura junto a lo que ya sabía de ese proveedor, en un fichero solo tuyo', () => {
    const f = join(tmp(), 'dentro', 'conexiones.json')
    const r = new RegistroVentanas(f)
    expect(r.leer()).toEqual({})
    r.anotar('claude', lectura(1000, 40, '5h'))
    r.anotar('claude', lectura(2000, 15, 'semana'))
    r.anotar('chatgpt', lectura(1500, 90))
    const todo = new RegistroVentanas(f).leer()
    expect(todo.claude.ventanas.map((v) => [v.clase, v.usado])).toEqual([['semana', 15], ['5h', 40]])
    expect(todo.chatgpt.ventanas[0].usado).toBe(90)
    if (process.platform !== 'win32') expect(statSync(f).mode & 0o777).toBe(0o600)
  })
  it('solo guarda números y horas: nada de lo que no es una lectura llega al disco', () => {
    const f = join(tmp(), 'conexiones.json')
    new RegistroVentanas(f).anotar('claude', lectura(1000, 40))
    expect(Object.keys(JSON.parse(readFileSync(f, 'utf8')).claude).sort()).toEqual(['fuente', 'leido', 'ventanas'])
  })
  it('un fichero roto o con basura no rompe nada: no se sabe lo que queda, y la siguiente lectura lo rehace', () => {
    const f = join(tmp(), 'conexiones.json')
    writeFileSync(f, '{roto')
    const r = new RegistroVentanas(f)
    expect(r.leer()).toEqual({})
    writeFileSync(f, JSON.stringify({ claude: { leido: 'ayer' }, '../fuera': lectura(1, 1), chatgpt: lectura(5, 50) }))
    expect(Object.keys(r.leer())).toEqual(['chatgpt'])
    r.anotar('claude', lectura(1000, 40))
    expect(Object.keys(r.leer()).sort()).toEqual(['chatgpt', 'claude'])
  })
})

describe('el aviso de límite', () => {
  it('llega a quien escucha, deja de llegar al quitarse, y un oyente que falla no tumba a quien avisa', () => {
    const vistos: string[] = []
    const quitar = alVerLimite((p) => { vistos.push(p) })
    const quitarMalo = alVerLimite(() => { throw new Error('disco lleno') })
    const l: Lectura = { fuente: 'Claude Code', leido: 1, ventanas: [] }
    expect(() => avisarLimite('claude', l)).not.toThrow()
    quitar(); quitarMalo()
    avisarLimite('claude', l)
    expect(vistos).toEqual(['claude'])
  })
})
