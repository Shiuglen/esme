// El bloque «Mejorarme de noche», pintado sin pantalla: lo que dice en cada caso y lo que se puede hacer.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { EstadoNoche } from '../../main/taller-nocturno/servicio'
import { PREFERENCIAS_NOCHE } from '../../main/taller-nocturno/preferencias'
import { fraseDeNoche, PanelNoche } from './DeNoche'

vi.mock('../lib/bridge', () => ({ bridge: {} }))

const LOCAL = { id: 'llamacpp/qwen3.6#gratis', nombre: 'Qwen 3.6 · llama.cpp (en tu ordenador)' }
const estado = (x: Partial<EstadoNoche> = {}): EstadoNoche => ({
  preferencias: { ...PREFERENCIAS_NOCHE }, ias: [LOCAL], falta: null, tareas: 30, trabajando: false, mejora: null, probando: null, historia: [], ...x,
})
const pinta = (e: EstadoNoche) => renderToStaticMarkup(createElement(PanelNoche, { e, ocupado: false, poner: () => {}, hacer: () => {} }))

describe('fraseDeNoche', () => {
  it('apagado, dice qué haría y que nunca gasta tu dinero', () => {
    expect(fraseDeNoche(estado())).toMatch(/^Apagado\..*nunca gasto tu dinero\.$/)
  })
  it('encendido, cuándo y con qué IA', () => {
    expect(fraseDeNoche(estado({ preferencias: { ...PREFERENCIAS_NOCHE, encendido: true, ia: LOCAL.id, desde: 23, hasta: 6 } })))
      .toBe(`De 23:00 a 6:00, con el ordenador quieto y nada tuyo en marcha, pruebo un cambio en mí misma con ${LOCAL.nombre}.`)
  })
  it('trabajando, que para en cuanto vuelvas', () => {
    expect(fraseDeNoche(estado({ trabajando: true }))).toMatch(/Paro en cuanto vuelvas/)
  })
})

describe('PanelNoche', () => {
  it('apagado y sin nada que deshacer: el interruptor, la IA, las horas y «Probar ahora»', () => {
    const html = pinta(estado())
    expect(html).toContain('aria-label="Mejorarme de noche"')
    expect(html).toContain('Elige una</option>')
    expect(html).toContain(LOCAL.nombre)
    expect(html).toContain('Probar ahora')
    expect(html).not.toContain('Deshacer')
    expect(html).not.toContain('Las últimas noches')
  })
  it('lo que falta se dice y «Probar ahora» no se puede pulsar', () => {
    const html = pinta(estado({ falta: 'Elige con qué IA me pruebo de noche.' }))
    expect(html).toContain('Elige con qué IA me pruebo de noche.')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Probar ahora<\/button>/)
  })
  it('sin IAs gratis ni locales, manda a conectarlas y no enseña la lista', () => {
    const html = pinta(estado({ ias: [] }))
    expect(html).toContain('Conecta una IA gratis o una de tu ordenador')
    expect(html).not.toContain('<select aria-label="Con qué IA')
  })
  it('con una mejora, la dice con su porqué y deja deshacerla; trabajando, deja pararla', () => {
    const html = pinta(estado({ trabajando: true, mejora: { frase: 'Lee los ficheros de 1.000 en 1.000 líneas', motivo: 'en tus tareas apartadas comprueba lo mismo (5 de 5) con un 30 % menos de gasto', cuando: Date.UTC(2026, 10, 14, 3) } }))
    expect(html).toContain('Lee los ficheros de 1.000 en 1.000 líneas')
    expect(html).toContain('En tus tareas apartadas comprueba lo mismo (5 de 5) con un 30 % menos de gasto.')
    expect(html).toContain('>Deshacer</button>')
    expect(html).toContain('>Parar</button>')
    expect(html).not.toContain('Probar ahora')
  })
  it('lo de las últimas noches, como mucho cinco, y lo que quedó a medio probar', () => {
    const historia = Array.from({ length: 7 }, (_, i) => ({ noche: '2026-11-13', cuando: i, ia: LOCAL.id, resultado: 'descartada' as const, frase: `Noche ${i}.`, corridas: 6 }))
    const html = pinta(estado({ historia, probando: { frase: 'Deja a la IA dar más pasos', tareas: 4 } }))
    expect(html).toContain('Las últimas noches')
    expect(html.split('Noche ').length - 1).toBe(5)
    expect(html).toContain('A medio probar: deja a la IA dar más pasos (llevo 4 de tus tareas)')
  })
})
