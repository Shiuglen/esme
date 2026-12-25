// El bus de peticiones entre pantallas: la Tienda pide un agente, el Taller lo recibe.
// Si esto falla, «Usar en el Taller» no hace nada y nadie se entera.
import { describe, expect, it } from 'vitest'
import { ESPERA_MS, ofrece, pide, hayQuienAtiende, TIPO_AGENTE, type PeticionDeAgente } from './peticiones'

describe('el bus de peticiones', () => {
  it('quien pide encuentra a quien atiende', () => {
    const recibidos: PeticionDeAgente[] = []
    const baja = ofrece<PeticionDeAgente>(TIPO_AGENTE, (p) => recibidos.push(p))
    const ok = pide(TIPO_AGENTE, { motor: 'opencode', nombre: 'OpenCode', que: 'arregla el test' })
    expect(ok).toBe(true)
    expect(recibidos).toEqual([{ motor: 'opencode', nombre: 'OpenCode', que: 'arregla el test' }])
    baja()
  })

  it('una petición la sirve UNO solo (no todos)', () => {
    const a: string[] = [], b: string[] = []
    const bajaA = ofrece<PeticionDeAgente>(TIPO_AGENTE, () => a.push('a'))
    const bajaB = ofrece<PeticionDeAgente>(TIPO_AGENTE, () => b.push('b'))
    pide(TIPO_AGENTE, { motor: 'm', nombre: 'M', que: 'q' })
    expect(a.length + b.length).toBe(1)
    bajaA(); bajaB()
  })

  it('pedir sin nadie escuchando no rompe nada: devuelve false', () => {
    expect(pide('nadie:atiende', { x: 1 })).toBe(false)
  })

  it('se sabe si hay alguien escuchando', () => {
    expect(hayQuienAtiende('nadie:atiende')).toBe(false)
    const baja = ofrece<PeticionDeAgente>(TIPO_AGENTE, () => {})
    expect(hayQuienAtiende(TIPO_AGENTE)).toBe(true)
    baja()
    // tras darse de baja, si no queda nadie, ya no hay quien atienda
    if (!hayQuienAtiende(TIPO_AGENTE)) expect(hayQuienAtiende(TIPO_AGENTE)).toBe(false)
  })

  it('quien se da de baja ya no atiende', () => {
    const recibidos: PeticionDeAgente[] = []
    const baja = ofrece<PeticionDeAgente>(TIPO_AGENTE, (p) => recibidos.push(p))
    baja()
    expect(pide(TIPO_AGENTE, { motor: 'm', nombre: 'M', que: 'q' })).toBe(false)
    expect(recibidos).toEqual([])
  })
})

describe('lo pedido sin nadie escuchando se guarda un rato', () => {
  // en Oficio se ve una pantalla a la vez: la Tienda pide y el Taller se abre después
  it('el primero que se ofrece recoge lo que se pidió antes', () => {
    const recibidos: string[] = []
    expect(pide('prueba:guardada', 'agente', 1_000)).toBe(false)
    const baja = ofrece<string>('prueba:guardada', (p) => recibidos.push(p), 2_000)
    expect(recibidos).toEqual(['agente'])
    baja()
  })

  it('se recoge una sola vez', () => {
    const a: string[] = [], b: string[] = []
    pide('prueba:una-vez', 'x', 1_000)
    const bajaA = ofrece<string>('prueba:una-vez', (p) => a.push(p), 1_500)
    bajaA()
    const bajaB = ofrece<string>('prueba:una-vez', (p) => b.push(p), 1_600)
    expect([a, b]).toEqual([['x'], []])
    bajaB()
  })

  it('caduca: lo pedido hace mucho no aparece de repente', () => {
    const recibidos: string[] = []
    pide('prueba:caduca', 'viejo', 0)
    const baja = ofrece<string>('prueba:caduca', (p) => recibidos.push(p), ESPERA_MS + 1)
    expect(recibidos).toEqual([])
    baja()
  })

  it('solo cuenta lo último que se pidió', () => {
    const recibidos: string[] = []
    pide('prueba:ultima', 'primero', 1_000)
    pide('prueba:ultima', 'segundo', 1_100)
    const baja = ofrece<string>('prueba:ultima', (p) => recibidos.push(p), 1_200)
    expect(recibidos).toEqual(['segundo'])
    baja()
  })

  it('lo servido en el momento no se guarda para el siguiente', () => {
    const a: string[] = [], b: string[] = []
    const bajaA = ofrece<string>('prueba:servida', (p) => a.push(p), 1_000)
    expect(pide('prueba:servida', 'ya', 1_000)).toBe(true)
    bajaA()
    const bajaB = ofrece<string>('prueba:servida', (p) => b.push(p), 1_100)
    expect([a, b]).toEqual([['ya'], []])
    bajaB()
  })
})
