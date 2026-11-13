import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { carpetaDatosDe, EDICIONES, edicionDe } from './edicion'

describe('qué edición es esta Esme', () => {
  it('instalada, lo dice el nombre de la app (con el que la empaquetó electron-builder)', () => {
    expect(edicionDe({ nombreApp: 'Esme Dev', empaquetada: true, env: {} })).toBe('esme-dev')
    expect(edicionDe({ nombreApp: 'esme-dev', empaquetada: true, env: {} })).toBe('esme-dev')
    expect(edicionDe({ nombreApp: 'Esme', empaquetada: true, env: {} })).toBe('esme')
    expect(edicionDe({ nombreApp: 'esme', empaquetada: true, env: {} })).toBe('esme')
  })
  it('instalada, una variable de entorno no la convierte en Dev', () => {
    expect(edicionDe({ nombreApp: 'Esme', empaquetada: true, env: { ESME_EDICION: 'esme-dev' } })).toBe('esme')
  })
  it('desde el código, es Dev solo con ESME_EDICION=esme-dev', () => {
    expect(edicionDe({ nombreApp: 'daimon-app', empaquetada: false, env: { ESME_EDICION: 'esme-dev' } })).toBe('esme-dev')
    expect(edicionDe({ nombreApp: 'daimon-app', empaquetada: false, env: {} })).toBe('esme')
    expect(edicionDe({ nombreApp: 'daimon-app', empaquetada: false, env: { ESME_EDICION: 'dev' } })).toBe('esme')
  })
})

describe('los datos de cada edición', () => {
  it('cada una con su nombre, su producto y su canal por defecto', () => {
    expect(EDICIONES.esme).toMatchObject({ nombre: 'Esme', producto: 'esme', canal: 'estable' })
    expect(EDICIONES['esme-dev']).toMatchObject({ nombre: 'Esme Dev', producto: 'esme-dev', canal: 'dev' })
  })
  it('las dos pueden estar abiertas a la vez: cada mente en su puerto', () => {
    expect(EDICIONES.esme.puertoMente).toBe(47321)
    expect(EDICIONES['esme-dev'].puertoMente).toBe(47322)
  })
  it('la Dev desde el código usa su propia carpeta de datos; instalada, ya la tiene por su nombre', () => {
    expect(carpetaDatosDe('esme-dev', { empaquetada: false, appData: '/home/ana/.config' })).toBe(join('/home/ana/.config', 'daimon-app-dev'))
    expect(carpetaDatosDe('esme-dev', { empaquetada: true, appData: '/home/ana/.config' })).toBeNull()
    expect(carpetaDatosDe('esme', { empaquetada: false, appData: '/home/ana/.config' })).toBeNull()
  })
})
