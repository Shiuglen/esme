import { describe, expect, it } from 'vitest'
import { CLAVE_CARPETA, guardarCarpeta, leerCarpeta, nombreDeCarpeta } from './carpeta-de-trabajo'

const almacen = (inicial: Record<string, string> = {}) => {
  const datos = new Map(Object.entries(inicial))
  return { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => { datos.set(k, v) }, datos }
}

describe('la carpeta de trabajo', () => {
  it('lee la que guardó Nueva tarea (mismo sitio y mismo formato)', () => {
    expect(leerCarpeta(almacen({ [CLAVE_CARPETA]: JSON.stringify('/home/ana/web') }))).toBe('/home/ana/web')
  })

  it('sin nada guardado, o con algo roto, es una carpeta nueva', () => {
    expect(leerCarpeta(almacen())).toBeNull()
    expect(leerCarpeta(almacen({ [CLAVE_CARPETA]: 'null' }))).toBeNull()
    expect(leerCarpeta(almacen({ [CLAVE_CARPETA]: '{roto' }))).toBeNull()
    expect(leerCarpeta(almacen({ [CLAVE_CARPETA]: '42' }))).toBeNull()
    expect(leerCarpeta(almacen({ [CLAVE_CARPETA]: '"  "' }))).toBeNull()
    expect(leerCarpeta(null)).toBeNull()
  })

  it('lo que se guarda se vuelve a leer igual, también la carpeta nueva', () => {
    const a = almacen()
    guardarCarpeta('C:\\Users\\ana\\web', a)
    expect(leerCarpeta(a)).toBe('C:\\Users\\ana\\web')
    guardarCarpeta(null, a)
    expect(leerCarpeta(a)).toBeNull()
  })

  it('un almacén que falla no rompe nada', () => {
    const roto = { getItem: () => { throw new Error('sin permiso') }, setItem: () => { throw new Error('lleno') } }
    expect(() => guardarCarpeta('/x', roto)).not.toThrow()
    expect(leerCarpeta(roto)).toBeNull()
  })

  it('el nombre corto, en Linux, macOS y Windows', () => {
    expect(nombreDeCarpeta('/home/ana/proyectos/web')).toBe('web')
    expect(nombreDeCarpeta('/home/ana/proyectos/web/')).toBe('web')
    expect(nombreDeCarpeta('C:\\Users\\ana\\Mi web')).toBe('Mi web')
    expect(nombreDeCarpeta('C:\\')).toBe('C:')
    expect(nombreDeCarpeta('/')).toBe('/')
  })
})
