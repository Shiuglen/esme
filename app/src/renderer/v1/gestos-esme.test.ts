import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { conoceAEsme, fraseDe, gestoDe, recienTerminadas } from './gestos-esme'

const t = (id: string, estado: string, titulo = id) => ({ id, estado, titulo }) as TareaTaller

describe('Esme en la muesca: un gesto para cada momento, y quieta si no pasa nada', () => {
  it('celebrar manda sobre todo; luego asomarse si algo te necesita; luego respirar si trabaja; si no, quieta', () => {
    expect(gestoDe({ vivo: false, teNecesita: 0, celebrando: false })).toBe('quieta')
    expect(gestoDe({ vivo: true, teNecesita: 0, celebrando: false })).toBe('respira')
    expect(gestoDe({ vivo: true, teNecesita: 2, celebrando: false })).toBe('asoma')
    expect(gestoDe({ vivo: false, teNecesita: 1, celebrando: false })).toBe('asoma')
    expect(gestoDe({ vivo: true, teNecesita: 2, celebrando: true })).toBe('celebra')
  })
  it('se celebra lo que acaba de terminar bien, no lo que ya estaba terminado ni lo que falló', () => {
    const antes = [t('a', 'trabajando'), t('b', 'lista'), t('c', 'trabajando')]
    const ahora = [t('a', 'lista', 'Burofax'), t('b', 'lista'), t('c', 'error'), t('d', 'lista')]
    expect(recienTerminadas(antes, ahora).map((x) => x.id)).toEqual(['a'])
    expect(recienTerminadas([], ahora)).toEqual([])   // al abrir la app no se celebra lo de ayer
  })
})

describe('lo que dice: humor seco, con los hechos, sin fingir afecto', () => {
  it('cuenta lo que pasa, en singular y en plural, y siempre recuerda la barra de órdenes cuando está quieta', () => {
    expect(fraseDe('quieta', { teNecesita: 0, enMarcha: 0 }, 0)).toMatch(/\//)
    expect(fraseDe('respira', { teNecesita: 0, enMarcha: 1 }, 0)).toMatch(/\b1 cosa\b/)
    expect(fraseDe('respira', { teNecesita: 0, enMarcha: 3 }, 0)).toMatch(/\b3 cosas\b/)
    expect(fraseDe('asoma', { teNecesita: 1, enMarcha: 0 }, 0)).toMatch(/\b1\b/)
    expect(fraseDe('asoma', { teNecesita: 2, enMarcha: 0 }, 1)).toMatch(/\b2\b/)
    expect(fraseDe('celebra', { teNecesita: 0, enMarcha: 0, terminada: 'Burofax a Martín' }, 0)).toContain('«Burofax a Martín»')
  })
  it('asomarse cuenta decisiones, no tareas paradas: lo demás sigue sin ti (13-nov)', () => {
    for (const semilla of [0, 1, 2, 3]) for (const h of [false, true]) {
      const f = fraseDe('asoma', { teNecesita: 5, enMarcha: 2 }, semilla, h)
      expect(f, f).not.toMatch(/no sigue|no siguen|sin ti/)
      expect(f, f).toMatch(/\b5\b/)
    }
  })
  it('pensando sin tareas en marcha (la conversación): no cuenta «0 cosas» en el Taller', () => {
    for (const semilla of [0, 1, 2, 3]) expect(fraseDe('respira', { teNecesita: 0, enMarcha: 0 }, semilla)).not.toMatch(/\b0\b/)
  })
  it('varía con la semilla, pero la misma semilla da la misma frase (nada cambia solo en reposo)', () => {
    const c = { teNecesita: 0, enMarcha: 2 }
    expect(fraseDe('respira', c, 7)).toBe(fraseDe('respira', c, 7))
    expect(new Set([0, 1, 2, 3].map((s) => fraseDe('respira', c, s))).size).toBeGreaterThan(1)
  })
  it('ninguna frase dice sentir nada (Esme no finge afecto)', () => {
    const todas = (['quieta', 'respira', 'asoma', 'celebra'] as const).flatMap((g) => [0, 1, 2, 3, 4].flatMap((s) => [false, true].map((h) => fraseDe(g, { teNecesita: 2, enMarcha: 2, terminada: 'X' }, s, h))))
    for (const f of todas) expect(f, f).not.toMatch(/\b(te quiero|me encanta|estoy feliz|me alegra|me siento|qué ilusión|te echo de menos)\b/i)
  })
  it('el humor espera a que la conozcas: la primera semana, solo frases sobrias', () => {
    const semillas = [0, 1, 2, 3, 4, 5]
    const de = (h: boolean) => (['quieta', 'respira', 'asoma', 'celebra'] as const).flatMap((g) => semillas.map((s) => fraseDe(g, { teNecesita: 1, enMarcha: 1, terminada: 'X' }, s, h)))
    for (const f of de(false)) expect(f, f).not.toMatch(/Psst|tinta|Cabe una más|Sin prisa|¿Qué toca\?/)
    expect(de(true).some((f) => /Psst/.test(f))).toBe(true)
    expect(de(true).some((f) => /tinta/.test(f))).toBe(true)
  })
  it('conoce a Esme a la semana justa del primer uso, no antes', () => {
    const dia = 24 * 3600 * 1000
    expect(conoceAEsme(0, 7 * dia - 1)).toBe(false)
    expect(conoceAEsme(0, 7 * dia)).toBe(true)
  })
})
