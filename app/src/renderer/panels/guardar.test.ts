import { describe, expect, it } from 'vitest'
import type { TurnoHilo } from '../lib/bridge'
import { hayQueGuardar } from './guardar'

const yo = (content: string): TurnoHilo => ({ role: 'user', content })
const esme = (content: string): TurnoHilo => ({ role: 'assistant', content })

describe('cuándo se guarda una conversación', () => {
  it('abrirla no la guarda: sus turnos son los que ya están en disco', () => {
    const leidos = [yo('hola'), esme('buenas')]
    expect(hayQueGuardar(false, leidos, leidos)).toBe(false)
  })
  it('se guarda cuando cambian sus turnos', () => {
    const leidos = [yo('hola'), esme('buenas')]
    expect(hayQueGuardar(false, [...leidos, yo('¿y ahora?'), esme('ahora sí')], leidos)).toBe(true)
    // una conversación nueva: no hay nada en disco
    expect(hayQueGuardar(false, [yo('hola'), esme('buenas')], null)).toBe(true)
  })
  it('nunca a medias: mientras Esme responde no se guarda', () => {
    expect(hayQueGuardar(true, [yo('hola'), esme('bue')], null)).toBe(false)
  })
  it('una conversación vacía no se guarda', () => {
    expect(hayQueGuardar(false, [], null)).toBe(false)
  })
})
