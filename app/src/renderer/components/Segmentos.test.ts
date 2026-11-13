// Las pestañas y las elecciones de pocas cosas: una parada de tabulador, las flechas eligen y cada papel con su rol.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { panelDe, Segmentos, vecina } from './Segmentos'

const OPC = [{ id: 'a', texto: 'Uno' }, { id: 'b', texto: 'Dos' }, { id: 'c', texto: 'Tres' }] as const
const pinta = (props: Partial<Parameters<typeof Segmentos>[0]> = {}) =>
  renderToStaticMarkup(createElement(Segmentos, { id: 's', valor: 'b', opciones: OPC, onCambio: () => {}, ...props }))

describe('Segmentos', () => {
  it('las flechas van a la vecina y dan la vuelta; Inicio y Fin, a los extremos', () => {
    const ids = ['a', 'b', 'c']
    expect(vecina(ids, 'b', 'ArrowRight')).toBe(2)
    expect(vecina(ids, 'c', 'ArrowRight')).toBe(0)
    expect(vecina(ids, 'a', 'ArrowLeft')).toBe(2)
    expect(vecina(ids, 'b', 'ArrowUp')).toBe(0)
    expect(vecina(ids, 'b', 'Home')).toBe(0)
    expect(vecina(ids, 'b', 'End')).toBe(2)
    expect(vecina(ids, 'a', 'Home')).toBe(-1)
    expect(vecina(ids, 'b', 'Enter')).toBe(-1)
    expect(vecina([], 'a', 'ArrowRight')).toBe(-1)
  })

  it('una sola parada de tabulador: la elegida, o la primera si lo elegido no está', () => {
    expect(pinta().match(/tabindex="0"/g)).toHaveLength(1)
    expect(pinta()).toMatch(/tabindex="0"[^>]*aria-checked="true"|aria-checked="true"[^>]*tabindex="0"/)
    expect(pinta({ valor: 'z' as never }).match(/tabindex="0"/g)).toHaveLength(1)
  })

  it('sin paneles es una elección (radiogroup); con paneles, pestañas enlazadas a su panel', () => {
    const eleccion = pinta({ etiqueta: 'Qué días' })
    expect(eleccion).toContain('role="radiogroup"')
    expect(eleccion).toContain('aria-label="Qué días"')
    expect(eleccion.match(/role="radio"/g)).toHaveLength(3)
    expect(eleccion).not.toContain('role="tab"')
    const pestanas = pinta({ paneles: true })
    expect(pestanas).toContain('role="tablist"')
    expect(pestanas).toContain('id="s-tab-b"')
    expect(pestanas).toContain('aria-controls="s-panel-b"')
    expect(pestanas).toContain('aria-selected="true"')
    expect(panelDe('s', 'b')).toEqual({ id: 's-panel-b', role: 'tabpanel', 'aria-labelledby': 's-tab-b' })
  })
})
