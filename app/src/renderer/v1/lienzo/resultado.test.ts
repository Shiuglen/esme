import { describe, expect, it } from 'vitest'
import type { ItemLinea } from '../../taller/linea'
import { resultadoDe } from './resultado'

describe('el resultado de una tarea: lo que dijo el agente en su último turno', () => {
  it('junta los textos del agente después de la última petición, y deja fuera el pensamiento y las herramientas', () => {
    const l: ItemLinea[] = [
      { tipo: 'usuario', clave: 'u1', texto: 'Hazlo' }, { tipo: 'texto', clave: 't1', texto: 'Primer intento.' },
      { tipo: 'usuario', clave: 'u2', texto: 'Corrige' }, { tipo: 'pensamiento', clave: 'p', texto: 'pienso…' },
      { tipo: 'texto', clave: 't2', texto: 'Encontré dos sentencias.' }, { tipo: 'herramienta', clave: 'h', id: 'h', titulo: 'Buscar', estado: 'completed' },
      { tipo: 'texto', clave: 't3', texto: 'SAP Valencia 120/2025 y 88/2026.' }, { tipo: 'fin', clave: 'f', motivo: 'end_turn', ms: 10 }]
    expect(resultadoDe(l)).toBe('Encontré dos sentencias.\n\nSAP Valencia 120/2025 y 88/2026.')
  })
  it('sin texto del agente, nada', () => {
    expect(resultadoDe([{ tipo: 'usuario', clave: 'u', texto: 'x' }])).toBeNull()
    expect(resultadoDe([])).toBeNull()
  })
})
