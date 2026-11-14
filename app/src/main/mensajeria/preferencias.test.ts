import { describe, expect, it } from 'vitest'
import { aplicarCambio, preferenciasDe, PREFERENCIAS_DE_SERIE, servidorValido, temaNuevo, validarCambio } from './preferencias'

describe('las preferencias de mensajería', () => {
  it('de serie: apagado, solo lo urgente, permisos de lo tuyo, ntfy apagado y sin detalles', () => {
    expect(preferenciasDe(null)).toEqual({ encendido: false, avisos: 'urgentes', permisos: 'mias', ntfy: { encendido: false, servidor: 'https://ntfy.sh', tema: '', detalles: false } })
    expect(preferenciasDe({ encendido: 'si', avisos: 'muchos', permisos: 1, ntfy: { encendido: true, tema: 'corto' } })).toEqual(PREFERENCIAS_DE_SERIE)
  })
  it('valida lo que llega campo a campo', () => {
    expect(validarCambio({ encendido: true, avisos: 'todos', ntfy: { detalles: true } })).toEqual({ ok: true, valor: { encendido: true, avisos: 'todos', ntfy: { detalles: true } } })
    expect(validarCambio({ avisos: 'siempre' }).ok).toBe(false)
    expect(validarCambio({ token: 'x' }).ok).toBe(false)
    expect(validarCambio({ ntfy: { tema: 'abc' } }).ok).toBe(false)
    expect(validarCambio({ ntfy: { servidor: 'http://ntfy.example.org' } }).ok).toBe(false)
    expect(validarCambio({}).ok).toBe(false)
  })
  it('el servidor de ntfy: https, o http solo en este ordenador; sin usuario ni consulta', () => {
    expect(servidorValido('https://ntfy.example.org/')).toBe('https://ntfy.example.org')
    expect(servidorValido('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080')
    expect(servidorValido('http://192.168.1.2')).toBeNull()
    expect(servidorValido('https://yo:clave@ntfy.sh')).toBeNull()
    expect(servidorValido('https://ntfy.sh/?x=1')).toBeNull()
    expect(servidorValido('file:///etc/passwd')).toBeNull()
  })
  it('encender ntfy sin tema le da uno largo al azar', () => {
    const tema = temaNuevo(() => Buffer.alloc(16, 0xab))
    expect(tema).toBe(`esme-${'ab'.repeat(16)}`)
    const p = aplicarCambio(preferenciasDe(null), { ntfy: { encendido: true } }, () => Buffer.alloc(16, 1))
    expect(p.ntfy).toMatchObject({ encendido: true, tema: `esme-${'01'.repeat(16)}`, detalles: false })
  })
})
