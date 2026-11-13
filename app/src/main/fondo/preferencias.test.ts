import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { guardarPreferenciasFondo, leerPreferenciasFondo, PREFERENCIAS_FONDO, validarCambio } from './preferencias'

let dir = '', f = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'esme-fondo-')); f = join(dir, 'ajustes.json') })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('las preferencias de Esme sin ti', () => {
  it('sin fichero, o con uno roto, valen las de siempre', () => {
    expect(leerPreferenciasFondo(f)).toEqual(PREFERENCIAS_FONDO)
    writeFileSync(f, '{roto')
    expect(leerPreferenciasFondo(f)).toEqual(PREFERENCIAS_FONDO)
    expect(PREFERENCIAS_FONDO).toEqual({ alCerrar: 'auto', conElOrdenador: 'auto', retomar: 'si', despierto: 'trabajando', avisos: 'todo' })
  })
  it('un valor que no se entiende cae en el de siempre y no tumba a los demás', () => {
    writeFileSync(f, JSON.stringify({ alCerrar: 'siempre', retomar: 'quizas', avisos: 'nada' }))
    expect(leerPreferenciasFondo(f)).toEqual({ ...PREFERENCIAS_FONDO, alCerrar: 'siempre', avisos: 'nada' })
  })
  it('guardar no pisa lo que otros guardan en ajustes.json', () => {
    writeFileSync(f, JSON.stringify({ faro: 'https://x', alCerrar: 'nunca' }))
    expect(guardarPreferenciasFondo(f, { retomar: 'no' })).toEqual({ ...PREFERENCIAS_FONDO, alCerrar: 'nunca', retomar: 'no' })
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({ faro: 'https://x', alCerrar: 'nunca', retomar: 'no' })
  })
  it('de la ventana solo entran claves conocidas con valores válidos', () => {
    expect(validarCambio({ despierto: 'nunca', conElOrdenador: 'siempre' })).toEqual({ ok: true, valor: { despierto: 'nunca', conElOrdenador: 'siempre' } })
    expect(validarCambio({ faro: 'x' })).toEqual({ ok: false, error: 'No conozco el ajuste «faro».' })
    expect(validarCambio({ avisos: 'algunos' })).toEqual({ ok: false, error: '«algunos» no es un valor de «avisos».' })
    expect(validarCambio({})).toMatchObject({ ok: false })
    expect(validarCambio(null)).toMatchObject({ ok: false })
    expect(validarCambio(['retomar'])).toMatchObject({ ok: false })
  })
})
