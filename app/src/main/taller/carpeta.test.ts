import { describe, expect, it } from 'vitest'
import { carpetaValida, MAX_RUTA } from './carpeta'

describe('la carpeta que llega de la ventana', () => {
  it('null es una carpeta nueva; una ruta absoluta es la de la persona', () => {
    expect(carpetaValida(null)).toBe(true)
    expect(carpetaValida('/home/ana/proyectos/web')).toBe(true)
  })

  it('no vale una ruta relativa, vacía, con un byte nulo o desmesurada', () => {
    expect(carpetaValida('proyectos/web')).toBe(false)
    expect(carpetaValida('../../etc')).toBe(false)
    expect(carpetaValida('')).toBe(false)
    expect(carpetaValida('/home/ana\0/x')).toBe(false)
    expect(carpetaValida('/' + 'a'.repeat(MAX_RUTA))).toBe(false)
    expect(carpetaValida('/' + 'a'.repeat(MAX_RUTA - 1))).toBe(true)
  })

  it('no vale lo que no es texto', () => {
    expect(carpetaValida(undefined)).toBe(false)
    expect(carpetaValida(42)).toBe(false)
    expect(carpetaValida({ ruta: '/x' })).toBe(false)
  })
})
