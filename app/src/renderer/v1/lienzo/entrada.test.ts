import { describe, expect, it } from 'vitest'
import { accionDeTecla } from './entrada'

const t = (tecla: string, mods: { ctrl?: boolean; shift?: boolean } = {}) => ({ tecla, ctrl: !!mods.ctrl, shift: !!mods.shift })

describe('el teclado solo traduce a intenciones (como harán la voz y los gestos)', () => {
  it('borrar se lleva lo seleccionado: piezas o la conexión', () => {
    expect(accionDeTecla(t('Delete'), { piezas: ['a', 'b'] })).toEqual({ tipo: 'borrar', ids: ['a', 'b'] })
    expect(accionDeTecla(t('Backspace'), { piezas: [], conexion: 'c' })).toEqual({ tipo: 'desconectar', id: 'c' })
    expect(accionDeTecla(t('Delete'), { piezas: [] })).toBeNull()
  })
  it('deshacer, rehacer, agrupar, encuadrar y abrir', () => {
    expect(accionDeTecla(t('z', { ctrl: true }), { piezas: [] })).toEqual({ tipo: 'deshacer' })
    expect(accionDeTecla(t('Z', { ctrl: true, shift: true }), { piezas: [] })).toEqual({ tipo: 'rehacer' })
    expect(accionDeTecla(t('y', { ctrl: true }), { piezas: [] })).toEqual({ tipo: 'rehacer' })
    expect(accionDeTecla(t('g', { ctrl: true }), { piezas: ['a'] })).toEqual({ tipo: 'agrupar', ids: ['a'], titulo: 'Grupo' })
    expect(accionDeTecla(t('g', { ctrl: true }), { piezas: [] })).toBeNull()
    expect(accionDeTecla(t('!', { shift: true }), { piezas: [] })).toEqual({ tipo: 'encuadrar' })
    expect(accionDeTecla(t('1', { shift: true }), { piezas: [] })).toEqual({ tipo: 'encuadrar' })
    expect(accionDeTecla(t('Enter'), { piezas: ['a'] })).toEqual({ tipo: 'abrir', id: 'a' })
    expect(accionDeTecla(t('Enter'), { piezas: ['a', 'b'] })).toBeNull()
  })
  it('las flechas mueven lo seleccionado (10, o 50 con mayúsculas)', () => {
    expect(accionDeTecla(t('ArrowRight'), { piezas: ['a'] })).toEqual({ tipo: 'mover', ids: ['a'], dx: 10, dy: 0 })
    expect(accionDeTecla(t('ArrowUp', { shift: true }), { piezas: ['a'] })).toEqual({ tipo: 'mover', ids: ['a'], dx: 0, dy: -50 })
    expect(accionDeTecla(t('ArrowLeft'), { piezas: [] })).toBeNull()
  })
  it('una letra suelta no hace nada (se está escribiendo)', () => {
    expect(accionDeTecla(t('a'), { piezas: ['a'] })).toBeNull()
    // con Ctrl, solo los atajos de la lista: Ctrl+Supr o Ctrl+Flecha son del sistema, no del lienzo
    expect(accionDeTecla(t('Delete', { ctrl: true }), { piezas: ['a'] })).toBeNull()
    expect(accionDeTecla(t('ArrowRight', { ctrl: true }), { piezas: ['a'] })).toBeNull()
  })
})
