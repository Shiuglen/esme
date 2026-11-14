import { describe, expect, it } from 'vitest'
import { debeParar, lineaAccion, nombreDescarga, teclaElectron, validarAccion } from './acciones'

describe('las piezas de las acciones', () => {
  it('valida lo que pide la IA antes de tocar nada', () => {
    expect(validarAccion({ op: 'clic', ref: 'e3' })).toBeNull()
    expect(validarAccion({ op: 'clic' })).toContain('necesita la referencia')
    expect(validarAccion({ op: 'clic', ref: '#boton' })).toContain('necesita la referencia')
    expect(validarAccion({ op: 'escribir', ref: 'e1' })).toBe('«escribir» necesita el texto')
    expect(validarAccion({ op: 'escribir', ref: 'e1', texto: '' })).toBeNull()
    expect(validarAccion({ op: 'elegir', ref: 'e1' })).toBe('«elegir» necesita la opción')
    expect(validarAccion({ op: 'tecla', tecla: 'Hiper+Q' })).toContain('no conozco la tecla')
    expect(validarAccion({ op: 'pestana' })).toContain('«pestana» necesita')
    expect(validarAccion({ op: 'volar' as never })).toBe('no sé hacer «volar»')
  })
  it('las teclas, en el idioma de Electron', () => {
    expect(teclaElectron('Enter')).toEqual({ keyCode: 'Enter', modifiers: [] })
    expect(teclaElectron('intro')).toEqual({ keyCode: 'Enter', modifiers: [] })
    expect(teclaElectron('ArrowDown')).toEqual({ keyCode: 'Down', modifiers: [] })
    expect(teclaElectron('Control+a')).toEqual({ keyCode: 'a', modifiers: ['control'] })
    expect(teclaElectron('Ctrl+Mayús+Tab')).toEqual({ keyCode: 'Tab', modifiers: ['control', 'shift'] })
    expect(teclaElectron('F5')).toEqual({ keyCode: 'F5', modifiers: [] })
    expect(teclaElectron('Control++')).toEqual({ keyCode: '+', modifiers: ['control'] })
    expect(teclaElectron('')).toBeNull()
    expect(teclaElectron('Abracadabra')).toBeNull()
  })
  it('la línea del rastro no lleva lo tecleado en un campo sensible', () => {
    expect(lineaAccion({ op: 'escribir', ref: 'e2', texto: 'secreta' }, { ref: 'e2', pid: 2, rol: 'textbox', nombre: 'Clave', estados: [], tipo: 'password' })).toBe('escribir •••• en e2 «Clave»')
    expect(lineaAccion({ op: 'escribir', ref: 'e7', texto: '4111111111111111' }, { ref: 'e7', pid: 7, rol: 'textbox', nombre: 'Tarjeta', estados: [], auto: 'cc-number' })).toBe('escribir •••• en e7 «Tarjeta»')
    expect(lineaAccion({ op: 'escribir', ref: 'e1', texto: 'hola', enviar: true }, { ref: 'e1', pid: 1, rol: 'textbox', nombre: 'Buscar', estados: [] })).toBe('escribir «hola» en e1 «Buscar» e Intro')
  })
  it('la tanda se para solo si lo que sigue usa una referencia y la página cambió', () => {
    const base = { url: 'https://x/a', pestana: 'p1' }
    expect(debeParar({ op: 'clic', ref: 'e1' }, base, { url: 'https://x/a#abajo', pestana: 'p1' })).toBeNull()
    expect(debeParar({ op: 'clic', ref: 'e1' }, base, { url: 'https://x/b', pestana: 'p1' })).toContain('cambió de dirección')
    expect(debeParar({ op: 'clic', ref: 'e1' }, base, { url: 'https://x/a', pestana: 'p2' })).toContain('pestaña')
    expect(debeParar({ op: 'esperar', texto: 'Listo' }, base, { url: 'https://x/b', pestana: 'p1' })).toBeNull()
    expect(debeParar(undefined, base, { url: 'https://x/b', pestana: 'p1' })).toBeNull()
  })
  it('el nombre de una descarga: sin rutas, sin pisar lo que hay', () => {
    expect(nombreDescarga('../../.bashrc', () => false)).toBe('bashrc')
    expect(nombreDescarga('C:\\Windows\\factura.pdf', () => false)).toBe('factura.pdf')
    expect(nombreDescarga('a<b>:c.txt', () => false)).toBe('a_b__c.txt')
    expect(nombreDescarga('', () => false)).toBe('descarga')
    const hay = new Set(['factura.pdf', 'factura (2).pdf'])
    expect(nombreDescarga('factura.pdf', (n) => hay.has(n))).toBe('factura (3).pdf')
  })
})
