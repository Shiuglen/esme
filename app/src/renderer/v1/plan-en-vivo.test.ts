import { describe, expect, it } from 'vitest'
import type { PlanFuturos, PlanVuelo } from '../lib/bridge'
import type { PlanesEsfuerzo } from '../../main/ipc-taller'
import { avisoDeEsfuerzo, celdasDeFuturos, celdasDePlan, preciosDeNiveles } from './plan-en-vivo'
import { planDeVuelo } from '../../main/taller/plan-vuelo'

const MIN = 60_000
const plan = (o: Partial<PlanVuelo> = {}, quien: Partial<PlanVuelo['quien']> = {}): PlanVuelo => ({
  id: 'p', creado: 0, tipo: 'codigo', tipoNombre: 'Código',
  quien: { motor: 'claude', motorNombre: 'Claude Code', proveedor: 'claude', forma: 'suscripcion', etiqueta: 'Claude · tu suscripción', nombre: 'Claude · Haiku', modelo: 'Haiku', modeloId: 'haiku',
    escalera: { siguiente: 'Sonnet', pSubir: 0.2 }, porque: 'Va a tu suscripción.', ...quien },
  tiempo: { p50: 2 * MIN, lo: MIN, hi: 3 * MIN, confianza: 'medida', base: '' },
  coste: { p50: 0.03, lo: 0.02, hi: 0.05, confianza: 'medida', base: '', dentroDelPlan: true },
  peso: null, comprobacion: { como: 'pruebas', orden: 'npm test', carpeta: null, frase: '' }, precision: null, frase: '', ...o,
} as PlanVuelo)

describe('el plan dice con cuántas de tus tareas acierta quien lo hará', () => {
  it('con tareas de sobra, cuántas de cada 10 salieron bien, para pintarlo, y las cuentas exactas', () => {
    const [quien] = celdasDePlan(plan({}, { aciertos: { tareas: 23, bien: 20 } })).celdas
    expect(quien).toMatchObject({ titulo: 'Quién', nota: 'si su prueba falla, sube a Sonnet', aciertos: { deCada10: 9, dicho: '20 de 23 bien', etiqueta: '20 de 23 de tus tareas salieron bien' } })
  })
  it('con pocas no se pinta: sería suerte', () => {
    expect(celdasDePlan(plan({}, { aciertos: { tareas: 4, bien: 4 } })).celdas[0]).not.toHaveProperty('aciertos')
    expect(celdasDePlan(plan({}, { aciertos: null })).celdas[0]).not.toHaveProperty('aciertos')
    expect(celdasDePlan(plan()).celdas[0]).not.toHaveProperty('aciertos')
  })
})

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
      comprobacion: { como: 'tu', orden: null, carpeta: null, frase: '' } }, { etiqueta: 'OpenRouter · tu clave', nombre: 'OpenRouter · tu clave', modelo: null, escalera: null, porque: 'Lo elegiste tú.' })).celdas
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
  // 13-nov: del plan real a la casilla, quien trabaja es proveedor y modelo; nunca el programa ni el id crudo
  it('«Claude · Opus 4.1» y «OpenRouter · DeepSeek V3», aunque el programa anuncie ids crudos', () => {
    const base = { id: 'p', ahora: 0, texto: 'Arregla el login', comprobar: { orden: 'npm test', carpeta: '.' }, resultados: [] }
    const crudos = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [{ id: 'default', nombre: 'Default (recommended)' },
      { id: 'claude-sonnet-4-5', nombre: 'claude-sonnet-4-5' }, { id: 'claude-opus-4-1-20250805', nombre: 'claude-opus-4-1-20250805' }] }
    const claude = celdasDePlan(planDeVuelo({ ...base, motor: { id: 'claude-code', nombre: 'Claude Code' }, opcionModelo: crudos, config: { model: 'claude-opus-4-1-20250805' } }))
    expect(claude.celdas[0].valor).toBe('Claude · Opus 4.1')
    const esme = { id: 'model', nombre: 'Modelo', actual: 'openrouter/deepseek/deepseek-chat-v3', valores: [{ id: 'openrouter/deepseek/deepseek-chat-v3', nombre: 'DeepSeek V3 · OpenRouter' }] }
    const clave = celdasDePlan(planDeVuelo({ ...base, motor: { id: 'esme', nombre: 'Esme' }, opcionModelo: esme }))
    expect(clave.celdas[0].valor).toBe('OpenRouter · DeepSeek V3')
    expect(clave.ias).toEqual([{ id: 'clave:openrouter', nombre: 'OpenRouter' }])
    for (const c of [claude, clave]) expect(c.celdas[0].valor).not.toMatch(/Claude Code|claude-|Tus claves|· OpenRouter$/)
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

describe('lo que costaría cada esfuerzo, y cuál elige Auto', () => {
  const nivel = (n: string, nombre: string, p50: number | null, min: number, o: Record<string, unknown> = {}) => ({
    nivel: n, nombre, frase: '', quien: 'Haiku', futuros: 1, tiempo: { p50: min * MIN, lo: min * MIN, hi: min * MIN },
    coste: p50 === null ? null : { p50, lo: p50, hi: p50 }, dentroDelPlan: false, confianza: 'supuesto', base: '', resumen: '', pendientes: [], ...o,
  })
  const planes = {
    recomendado: { nivel: 'a-fondo', eleccion: 'auto', de: 'auto', porque: 'Las de código salen mejor a fondo en tus recibos.', explora: false },
    planes: [nivel('rapido', 'Rápido', 0.004, 0.5), nivel('normal', 'Normal', 0.04, 5, { dentroDelPlan: true }), nivel('a-fondo', 'A fondo', 0.21, 12), nivel('maximo', 'Máximo', null, 14, { futuros: 3 })],
  } as unknown as PlanesEsfuerzo
  it('cada nivel con su precio corto y su tiempo; lo de tu plan no se cobra aparte', () => {
    expect(preciosDeNiveles(planes).niveles.map((x) => [x.nivel, x.precio, x.tiempo])).toEqual([
      ['rapido', '<0,01 $', '<1 min'], ['normal', 'en tu plan', '5 min'], ['a-fondo', '0,21 $', '12 min'], ['maximo', 'sin precio', '14 min'],
    ])
  })
  it('Auto dice cuál elige y por qué', () => {
    expect(preciosDeNiveles(planes)).toMatchObject({ auto: 'a-fondo', porque: 'Las de código salen mejor a fondo en tus recibos.' })
  })
})
