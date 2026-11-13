import { describe, expect, it } from 'vitest'
import type { PlanFuturos, PlanVuelo } from '../lib/bridge'
import { avisoDeEsfuerzo, celdasDeFuturos, celdasDePlan } from './plan-en-vivo'

const MIN = 60_000
const plan = (o: Partial<PlanVuelo> = {}, quien: Partial<PlanVuelo['quien']> = {}): PlanVuelo => ({
  id: 'p', creado: 0, tipo: 'codigo', tipoNombre: 'Código',
  quien: { motor: 'claude', motorNombre: 'Claude Code', proveedor: 'claude', forma: 'suscripcion', etiqueta: 'Claude · tu suscripción', modelo: 'Haiku', modeloId: 'haiku',
    escalera: { siguiente: 'Sonnet', pSubir: 0.2 }, porque: 'Va a tu suscripción.', ...quien },
  tiempo: { p50: 2 * MIN, lo: MIN, hi: 3 * MIN, confianza: 'medida', base: '' },
  coste: { p50: 0.03, lo: 0.02, hi: 0.05, confianza: 'medida', base: '', dentroDelPlan: true },
  peso: null, comprobacion: { como: 'pruebas', orden: 'npm test', carpeta: null, frase: '' }, precision: null, frase: '', ...o,
} as PlanVuelo)

describe('el plan en vivo, en cuatro casillas', () => {
  it('quién (y a qué sube si falla), cuánto tarda, cuánto cuesta y cómo se comprueba', () => {
    expect(celdasDePlan(plan()).celdas).toEqual([
      { titulo: 'Quién', valor: 'Claude · Haiku', nota: 'si su prueba falla, sube a Sonnet' },
      { titulo: 'Tiempo', valor: '1–3 min', nota: 'medido en tus tareas' },
      { titulo: 'Coste', valor: 'Dentro de tu plan', nota: 'por API serían 0,02–0,05 $' },
      { titulo: 'Se comprueba', valor: 'con npm test', nota: 'si no pasa, no se da por bueno' },
    ])
  })
  it('con una clave se dice lo que cuesta; sin pruebas, lo compruebas tú; a ojo, se dice que es a ojo', () => {
    const c = celdasDePlan(plan({ coste: { p50: 0.03, lo: 0.02, hi: 0.05, confianza: 'supuesto', base: '', dentroDelPlan: false }, tiempo: { p50: 2 * MIN, lo: MIN, hi: 3 * MIN, confianza: 'supuesto', base: '' },
      comprobacion: { como: 'tu', orden: null, carpeta: null, frase: '' } }, { etiqueta: 'OpenRouter · tu clave', modelo: null, escalera: null, porque: 'Lo elegiste tú.' })).celdas
    expect(c.map((x) => [x.valor, x.nota])).toEqual([
      ['OpenRouter · tu clave', 'Lo elegiste tú.'], ['1–3 min', 'a ojo, aún sin medidas'], ['0,02–0,05 $', undefined], ['Lo compruebas tú', 'al leerlo; aplicarlo es tu sí'],
    ])
  })
  it('sin precio, las fichas; sin nada, se dice', () => {
    expect(celdasDePlan(plan({ coste: null, peso: { p50: 12_000, lo: 8000, hi: 20_000 } })).celdas[2].valor).toBe('unas 12 mil fichas')
    expect(celdasDePlan(plan({ coste: null, peso: null })).celdas[2].valor).toBe('Sin precio')
  })
  it('las IAs que salen en el plan, con su icono', () => {
    expect(celdasDePlan(plan()).ias).toEqual([{ id: 'claude', nombre: 'Claude' }])
  })
})

describe('el plan de varias IAs a la vez', () => {
  const pf = (o: Partial<PlanFuturos> = {}): PlanFuturos => ({ tiempo: { p50: 3 * MIN, lo: 2 * MIN, hi: 4 * MIN }, coste: { p50: 0.08, lo: 0.05, hi: 0.12 }, dentroDelPlan: false, alMenosUna: 0.88, confianza: 'medida', frase: '', ...o })
  const tres = [plan(), plan({}, { proveedor: 'gemini', etiqueta: 'Gemini · tu cuenta', modelo: null, motorNombre: 'Gemini CLI' }), plan({}, { proveedor: 'qwen', etiqueta: 'Qwen · tu suscripción', modelo: null, motorNombre: 'Qwen Code' })]
  it('cuántas, cuánto tarda la más lenta, lo que cuestan juntas y la probabilidad de que una pase', () => {
    const r = celdasDeFuturos(pf(), tres)
    expect(r.ias.map((x) => x.id)).toEqual(['claude', 'gemini', 'qwen'])
    expect(r.celdas).toEqual([
      { titulo: 'Quién', valor: '3 IAs a la vez', nota: 'Claude, Gemini y Qwen' },
      { titulo: 'Tiempo', valor: '2–4 min', nota: 'medido en tus tareas' },
      { titulo: 'Coste', valor: '0,05–0,12 $', nota: 'las tres juntas' },
      { titulo: 'Se comprueba', valor: '88 % de que una pase', nota: 'con npm test; te quedas con la que pasa' },
    ])
  })
  it('sin pruebas, te quedas tú con la mejor', () => {
    expect(celdasDeFuturos(pf({ alMenosUna: null, dentroDelPlan: true, confianza: 'supuesto' }), tres.slice(0, 2)).celdas.slice(1).map((x) => [x.valor, x.nota]))
      .toEqual([['2–4 min', 'a ojo, aún sin medidas'], ['Dentro de tus planes', 'las dos juntas'], ['Eliges tú', 'la que mejor te parezca']])
  })
})

describe('el aviso del esfuerzo', () => {
  it('si pediste un modelo ligero o fuerte y esta IA no deja elegirlo, se dice; si salió, no', () => {
    expect(avisoDeEsfuerzo('rapido', {})).toBe('Esta IA no deja elegir modelo: va como en Normal.')
    expect(avisoDeEsfuerzo('a-fondo', {})).toBe('Esta IA no deja elegir modelo: va como en Normal.')
    expect(avisoDeEsfuerzo('rapido', { model: 'haiku', escalera: 'fija' })).toBeNull()
    expect(avisoDeEsfuerzo('normal', {})).toBeNull()
  })
})
