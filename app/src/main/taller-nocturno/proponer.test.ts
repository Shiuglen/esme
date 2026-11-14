import { describe, expect, it } from 'vitest'
import { aplicarVariante, genDe, GENOMA_BASE, type Cambios, type GenNumero } from '../genoma/genoma'
import { huella } from '../genoma/huella'
import { azarCon } from './archivo'
import { GENES_DE_NOCHE, proponerVecina, vecino } from './proponer'

const BASE = { huella: huella(GENOMA_BASE) }
/** Todas las propuestas que salen de un padre, una tras otra, hasta que no queda ninguna sin probar. */
function todas(padre: Cambios, semilla = 1): { cambios: Cambios; huella: string; frase: string }[] {
  const archivo: { huella: string }[] = [BASE], fuera = []
  const azar = azarCon(semilla)
  for (let i = 0; i < 100; i++) {
    const p = proponerVecina({ base: GENOMA_BASE, padre: { cambios: padre }, archivo, azar })
    if (!p) break
    fuera.push(p); archivo.push(p)
  }
  return fuera
}

describe('vecino', () => {
  it('mueve el valor un paso y lo deja en algo que se puede decir', () => {
    expect(vecino('propio.lineas', 2000, 0.8)).toBe(1600)
    expect(vecino('propio.lineas', 2000, 0.67)).toBe(1300)     // 1.340 → dos cifras
    expect(vecino('propio.salida', 30_000, 1.25)).toBe(38_000)  // 37.500 → dos cifras
    expect(vecino('propio.pasos', 60, 0.67)).toBe(40)
    expect(vecino('propio.avisoPasos', 0.75, 0.8)).toBe(0.6)
  })
  it('nunca sale de los límites del gen; si ya está en el límite, no hay vecino por ahí', () => {
    expect(vecino('propio.avisoPasos', 0.75, 2)).toBe(0.95)
    expect(vecino('propio.avisoPasos', 0.95, 2)).toBeNull()
    expect(vecino('propio.lineas', 4000, 1.5)).toBeNull()
    expect(vecino('propio.pasos', 20, 0.5)).toBeNull()
  })
  it('solo mueve números: ni un texto ni algo que no es un gen', () => {
    expect(vecino('propio.oficio', GENOMA_BASE.propio.oficio, 2)).toBeNull()
    expect(vecino('no.existe', 10, 2)).toBeNull()
    expect(vecino('propio.lineas', 'muchas', 2)).toBeNull()
  })
})

describe('proponerVecina', () => {
  it('desde la configuración de serie cambia un solo gen de los de la noche, dentro de sus límites, y lo dice en una frase', () => {
    for (const p of todas({})) {
      const rutas = Object.keys(p.cambios)
      expect(rutas).toHaveLength(1)
      expect(GENES_DE_NOCHE).toContain(rutas[0])
      const gen = genDe(rutas[0]) as GenNumero, v = p.cambios[rutas[0]] as number
      expect(v).toBeGreaterThanOrEqual(gen.min); expect(v).toBeLessThanOrEqual(gen.max)
      expect(p.huella).toBe(huella(aplicarVariante(GENOMA_BASE, p.cambios).genoma))
      expect([gen.mas, gen.menos]).toContain(p.frase)   // la frase del gen, sin punto final
    }
  })
  it('no repite lo ya probado, y cuando se acaban las vecinas lo dice con un null', () => {
    const ps = todas({})
    // 6 pasos en cuatro genes y 4 valores distintos en el aviso (0,5 · 0,6 · 0,94 · 0,95)
    expect(ps).toHaveLength(28)
    expect(new Set(ps.map((p) => p.huella)).size).toBe(28)
    expect(ps.map((p) => p.huella)).not.toContain(BASE.huella)
  })
  it('lo que deshiciste no se vuelve a proponer, ni solo ni dentro de otro cambio; otro valor del mismo gen, sí', () => {
    const libres = todas({})
    const deshecho = libres.find((p) => 'propio.lineas' in p.cambios)!.cambios
    const sin = (padre: Cambios) => {
      const archivo: { huella: string }[] = [BASE], fuera: Cambios[] = [], azar = azarCon(1)
      for (let i = 0; i < 100; i++) {
        const p = proponerVecina({ base: GENOMA_BASE, padre: { cambios: padre }, archivo, azar, vetados: [deshecho] })
        if (!p) break
        fuera.push(p.cambios); archivo.push(p)
      }
      return fuera
    }
    const desdeLaBase = sin({})
    expect(desdeLaBase).toHaveLength(libres.length - 1)
    expect(desdeLaBase).not.toContainEqual(deshecho)
    expect(desdeLaBase.some((c) => 'propio.lineas' in c)).toBe(true)
    // desde otro padre, mover ese gen a ese valor lo llevaría dentro
    const otro = libres.find((p) => 'propio.pasos' in p.cambios)!.cambios
    const desdeOtro = sin(otro)
    expect(desdeOtro.length).toBeGreaterThan(0)
    expect(desdeOtro).not.toContainEqual({ ...otro, ...deshecho })
    // y lo que ganó con otra configuración de serie tampoco pasa si lo deshiciste
    expect(proponerVecina({ base: GENOMA_BASE, padre: { cambios: {} }, archivo: [BASE], azar: azarCon(1), antes: [deshecho], vetados: [deshecho] })?.cambios).not.toEqual(deshecho)
  })
  it('con la misma semilla propone lo mismo; con otra, otro orden', () => {
    const orden = (semilla: number) => todas({}, semilla).map((p) => p.huella)
    expect(orden(7)).toEqual(orden(7))
    expect(orden(7)).not.toEqual(orden(8))
    expect(new Set(orden(7))).toEqual(new Set(orden(8)))
  })
  it('la hija de una variante hereda sus cambios y mueve uno más (o el mismo, otro paso)', () => {
    const padre = { 'propio.lineas': 1000 }
    const ps = todas(padre)
    expect(ps.length).toBeGreaterThan(20)
    for (const p of ps) {
      const rutas = Object.keys(p.cambios)
      expect(rutas.length).toBeGreaterThan(0)   // volver a la de serie no es una propuesta: ya está probada
      expect(rutas.length).toBeLessThanOrEqual(2)
      if (rutas.length === 2) expect(p.cambios['propio.lineas']).toBe(1000)
      else if (rutas[0] === 'propio.lineas') expect(p.cambios['propio.lineas']).not.toBe(1000)
    }
    expect(ps.some((p) => Object.keys(p.cambios).length === 2)).toBe(true)
    expect(ps.find((p) => Object.keys(p.cambios).length === 2)!.frase).toMatch(/^Lee los ficheros en trozos más cortos y /)
  })
  it('de un padre con algo que este genoma ya no entiende hereda solo lo que vale', () => {
    const ps = todas({ 'gen.que.ya.no.existe': 3, 'propio.lineas': 1000, 'propio.pasos': 5000 })
    expect(ps.length).toBeGreaterThan(20)
    for (const p of ps) expect(Object.keys(p.cambios).every((r) => GENES_DE_NOCHE.includes(r))).toBe(true)
    expect(ps.some((p) => p.cambios['propio.lineas'] === 1000 && Object.keys(p.cambios).length === 2)).toBe(true)
    expect(ps.every((p) => p.cambios['propio.pasos'] !== 5000)).toBe(true)
  })
  it('lo que ganó con otra configuración de serie se prueba lo primero, si vale y no se ha probado', () => {
    const azar = azarCon(1)
    // lo que ya no vale entero (un gen que no existe, un valor fuera de límites) no se prueba a medias: se salta
    const antes = [{ 'no.existe': 1 }, { 'propio.pasos': 5000, 'propio.coincidencias': 100 }, { 'propio.pasos': 45 }, { 'propio.lineas': 1000 }]
    const p1 = proponerVecina({ base: GENOMA_BASE, padre: { cambios: {} }, archivo: [BASE], azar, antes })!
    expect(p1.cambios).toEqual({ 'propio.pasos': 45 })
    const p2 = proponerVecina({ base: GENOMA_BASE, padre: { cambios: {} }, archivo: [BASE, p1], azar, antes })!
    expect(p2.cambios).toEqual({ 'propio.lineas': 1000 })
    const p3 = proponerVecina({ base: GENOMA_BASE, padre: { cambios: {} }, archivo: [BASE, p1, p2], azar, antes })!
    expect([p1.huella, p2.huella]).not.toContain(p3.huella)
  })
  it('solo toca los genes que se le dan', () => {
    const azar = azarCon(3)
    for (let i = 0; i < 5; i++) {
      expect(Object.keys(proponerVecina({ base: GENOMA_BASE, padre: { cambios: {} }, archivo: [BASE], azar, genes: ['propio.pasos'] })!.cambios)).toEqual(['propio.pasos'])
    }
  })
})
