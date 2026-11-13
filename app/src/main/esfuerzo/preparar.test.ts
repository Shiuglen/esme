import { describe, expect, it } from 'vitest'
import type { PlanVuelo } from '../taller/plan-vuelo'
import { PERFILES, perfilDe } from './niveles'
import { ESPERA_POR_INTENTO, FACTOR_COMPROBACION, FACTOR_RAZONAMIENTO, precioDeNivel, prepararNivel } from './preparar'

const CLAUDE = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [
  { id: 'default', nombre: 'Por defecto' }, { id: 'haiku', nombre: 'Haiku' }, { id: 'sonnet', nombre: 'Sonnet' }, { id: 'opus', nombre: 'Opus' }] }
const SIN_NIVELES = { id: 'model', nombre: 'Modelo', actual: 'x', valores: [{ id: 'x', nombre: 'Equis' }] }

describe('el esfuerzo total: un nivel convertido en lo que el Taller entiende', () => {
  it('Rápido: el modelo más barato, fijo, razonando poco', () => {
    expect(prepararNivel(PERFILES.rapido, CLAUDE)).toMatchObject({ config: { esfuerzo: 'rapido', escalera: 'fija', model: 'haiku' }, futuros: 1 })
  })
  it('Normal: la escalera de siempre, sin tocar el razonamiento ni la memoria', () => {
    const p = prepararNivel(PERFILES.normal, CLAUDE)
    expect(p.config).toEqual({ esfuerzo: 'normal', escalera: 'auto' })
    expect(p.pendientes).toEqual([])
  })
  it('A fondo y Máximo: el más fuerte, fijo, con varios intentos; lo que aún no hace, dicho claro', () => {
    const a = prepararNivel(PERFILES['a-fondo'], CLAUDE)
    expect(a).toMatchObject({ config: { esfuerzo: 'a-fondo', escalera: 'fija', model: 'opus' }, futuros: 2 })
    expect(a.pendientes.join(' ')).toMatch(/otra IA revise/)
    expect(prepararNivel(PERFILES.maximo, CLAUDE)).toMatchObject({ config: { model: 'opus' }, futuros: 3 })
    // un proveedor que no ordena sus modelos trabaja con el suyo, y se avisa
    const s = prepararNivel(PERFILES.maximo, SIN_NIVELES)
    expect(s.config.model).toBeUndefined()
    expect(s.pendientes.join(' ')).toMatch(/más fuerte/)
  })
  it('el modelo ya elegido para un intento manda; lo cambiado a mano viaja en la configuración', () => {
    expect(prepararNivel(PERFILES.maximo, CLAUDE, 'sonnet').config).toMatchObject({ model: 'sonnet', escalera: 'fija', esfuerzo: 'maximo' })
    const p = prepararNivel(perfilDe('rapido', { razonamiento: 'high', memoria: 0, siFalla: 'subir' }), CLAUDE)
    expect(p.config).toEqual({ esfuerzo: 'rapido', razonamiento: 'high', memoria: '0', escalera: 'auto' })
  })
})

const plan = (o: Partial<PlanVuelo> = {}): PlanVuelo => ({
  quien: { modelo: 'Opus', motorNombre: 'Claude' }, tiempo: { p50: 100, lo: 50, hi: 200, confianza: 'medida', base: 'Medido.' },
  coste: { p50: 1, lo: 0.5, hi: 2, confianza: 'medida', base: 'Medido.', dentroDelPlan: true }, ...o,
}) as PlanVuelo

describe('el esfuerzo total: el precio de cada nivel antes de empezar', () => {
  it('Normal con lo medido se queda tal cual', () => {
    const p = precioDeNivel(PERFILES.normal, plan(), false)
    expect(p.coste?.p50).toBe(1)
    expect(p.tiempo.p50).toBeCloseTo(100 * FACTOR_COMPROBACION.recomprobar.tiempo)
    expect(p.confianza).toBe('supuesto')   // volver a comprobar añade algo de tiempo: ya es un supuesto
  })
  it('Máximo paga cada intento, razona más y se revisa; espera al más lento', () => {
    const m = PERFILES.maximo
    const p = precioDeNivel(m, plan(), false)
    const fc = FACTOR_RAZONAMIENTO.max.coste * FACTOR_COMPROBACION.adversaria.coste * 3
    const ft = FACTOR_RAZONAMIENTO.max.tiempo * FACTOR_COMPROBACION.adversaria.tiempo * (1 + ESPERA_POR_INTENTO * 2)
    expect(p.coste).toEqual({ p50: fc, lo: 0.5 * fc, hi: 2 * fc })
    expect(p.tiempo.p50).toBeCloseTo(100 * ft)
    expect(p).toMatchObject({ confianza: 'supuesto', dentroDelPlan: true, futuros: 3, nombre: 'Máximo' })
    expect(p.resumen).toMatch(/^3 intentos a la vez · .* dentro de tu plan$/)
    expect(p.base).toMatch(/supuesto/)
  })
  it('Rápido sale más barato que lo de siempre; lo medido en su nivel no lleva supuestos', () => {
    expect(precioDeNivel(PERFILES.rapido, plan(), false).coste!.p50).toBeLessThan(1)
    const medido = precioDeNivel(PERFILES.maximo, plan(), true)
    expect(medido).toMatchObject({ coste: { p50: 1 }, tiempo: { p50: 100 }, confianza: 'medida' })
    expect(medido.base).toMatch(/Máximo/)
    expect(precioDeNivel(PERFILES.rapido, plan({ coste: null }), false)).toMatchObject({ coste: null, dentroDelPlan: false })
  })
})
