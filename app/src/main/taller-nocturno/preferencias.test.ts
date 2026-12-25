import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { claveDeNoche, enVentana, guardarNoche, leerGuardado, leerNoche, MAX_CORRIDAS, MAX_HISTORIA, PREFERENCIAS_NOCHE, validarCambioNoche, type NocheHecha } from './preferencias'

const a = (dia: number, hora: number, minuto = 0) => new Date(2026, 10, dia, hora, minuto).getTime()
const hecha = (i: number): NocheHecha => ({ noche: '2026-11-13', cuando: i, ia: 'ia', resultado: 'descartada', frase: `f${i}`, corridas: 3 })

describe('lo guardado', () => {
  it('sin fichero, o con uno que no se entiende, está apagado y con sus valores de siempre', () => {
    for (const x of [null, 'hola', [], { v: 2, preferencias: { encendido: true } }]) {
      expect(leerGuardado(x)).toEqual({ v: 1, preferencias: PREFERENCIAS_NOCHE, noche: null, historia: [], sinVara: [], porDecir: null })
    }
    expect(PREFERENCIAS_NOCHE.encendido).toBe(false)
  })
  it('lo que vale se queda y lo que no, vuelve a su valor: nada raro enciende ni desborda', () => {
    const g = leerGuardado({ v: 1, preferencias: { encendido: 'sí', ia: 'openrouter/qwen:free', desde: 23, hasta: 24, corridas: 1000, repo: '' },
      noche: { clave: '2026-11-13', corridas: 4, cerrada: false }, historia: [hecha(1), { frase: 'rota' }], sinVara: ['ia', 7], porDecir: { titulo: 'Me he mejorado', urgente: false, deshacer: true } })
    expect(g.porDecir).toEqual({ titulo: 'Me he mejorado', urgente: false, deshacer: true })
    expect(leerGuardado({ v: 1, porDecir: { titulo: 'sin lo demás' } }).porDecir).toBeNull()
    expect(g.preferencias).toEqual({ ...PREFERENCIAS_NOCHE, ia: 'openrouter/qwen:free', desde: 23 })
    expect(g.noche).toEqual({ clave: '2026-11-13', corridas: 4, cerrada: false })
    expect(g.historia).toEqual([hecha(1)])
    expect(g.sinVara).toEqual(['ia'])
    expect(leerGuardado({ v: 1, noche: { clave: 'x', corridas: -1, cerrada: false } }).noche).toBeNull()
  })
  it('la historia guarda solo las últimas', () => {
    const g = leerGuardado({ v: 1, historia: Array.from({ length: MAX_HISTORIA + 5 }, (_, i) => hecha(i)) })
    expect(g.historia).toHaveLength(MAX_HISTORIA)
    expect(g.historia[0].cuando).toBe(5)
  })
  it('se escribe entero y se vuelve a leer igual; un fichero roto se lee como apagado', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noche-'))
    try {
      const f = join(dir, 'taller', 'nocturno.json')
      const g = { ...leerGuardado(null), preferencias: { ...PREFERENCIAS_NOCHE, encendido: true, corridas: 8 }, historia: [hecha(1)], sinVara: ['x'], porDecir: { titulo: 't', cuerpo: 'c', urgente: true } }
      guardarNoche(f, g)
      expect(leerNoche(f)).toEqual(g)
      expect(() => readFileSync(`${f}.tmp`)).toThrow()
      writeFileSync(f, '{a medias')
      expect(leerNoche(f).preferencias.encendido).toBe(false)
      expect(leerNoche(join(dir, 'no-existe.json')).preferencias).toEqual(PREFERENCIAS_NOCHE)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('validarCambioNoche', () => {
  it('deja pasar lo que vale', () => {
    expect(validarCambioNoche({ encendido: true, ia: null, desde: 0, hasta: 23, corridas: MAX_CORRIDAS, repo: '/home/usuario/esme' }))
      .toEqual({ ok: true, valor: { encendido: true, ia: null, desde: 0, hasta: 23, corridas: MAX_CORRIDAS, repo: '/home/usuario/esme' } })
  })
  it.each([
    [{ encendido: 1 }, /no es un valor de «encendido»/], [{ desde: 24 }, /«desde»/], [{ hasta: -1 }, /«hasta»/], [{ hasta: 2.5 }, /«hasta»/],
    [{ corridas: 0 }, /«corridas»/], [{ corridas: MAX_CORRIDAS + 1 }, /«corridas»/], [{ ia: '' }, /«ia»/], [{ ia: 'x'.repeat(201) }, /«ia»/],
    [{ repo: 7 }, /«repo»/], [{ otra: 1 }, /No conozco el ajuste «otra»/], [{}, /No hay nada que cambiar/], [null, /no válidos/], [[], /no válidos/],
  ])('%j no pasa', (cambio, motivo) => {
    const r = validarCambioNoche(cambio)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(motivo)
  })
})

describe('la noche de Esme', () => {
  it('de 1 a 7: dentro desde la una en punto hasta las siete menos un minuto', () => {
    const p = { desde: 1, hasta: 7 }
    expect([a(13, 0, 59), a(13, 1), a(13, 6, 59), a(13, 7), a(13, 15)].map((t) => enVentana(t, p))).toEqual([false, true, true, false, false])
  })
  it('de 23 a 6 cruza la medianoche; con la misma hora, vale todo el día', () => {
    const p = { desde: 23, hasta: 6 }
    expect([a(13, 22, 59), a(13, 23), a(14, 0), a(14, 5, 59), a(14, 6)].map((t) => enVentana(t, p))).toEqual([false, true, true, true, false])
    expect([a(13, 0), a(13, 12), a(13, 23, 59)].every((t) => enVentana(t, { desde: 3, hasta: 3 }))).toBe(true)
  })
  it('la noche lleva el nombre del día en que empezó, también pasada la medianoche', () => {
    expect(claveDeNoche(a(13, 23, 30), { desde: 23 })).toBe('2026-11-13')
    expect(claveDeNoche(a(14, 5), { desde: 23 })).toBe('2026-11-13')
    expect(claveDeNoche(a(14, 23), { desde: 23 })).toBe('2026-11-14')
    expect(claveDeNoche(a(14, 3), { desde: 1 })).toBe('2026-11-14')
    expect(claveDeNoche(a(1, 0, 30), { desde: 1 })).toBe('2026-10-31')
  })
})
