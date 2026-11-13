import { describe, expect, it } from 'vitest'
import { acuerdo, etiquetaDe, juezDelRecibo, MIN_JUZGADAS, muestrasDelJuez, type Juez, type Muestra, type Rasgos } from './tu-juez'
import { resultadoDe, type Decision, type QueDecidio, type Resultado, type TareaParaResultado } from './resultados'

const tarea = (p: Partial<TareaParaResultado> = {}): TareaParaResultado => ({
  id: 't1', titulo: 'Arregla el login', texto: 'Arregla el login que falla', motor: 'claude-code', motorNombre: 'Claude', modelo: 'Sonnet',
  estado: 'lista', inicio: 1000, fin: 61_000, turnos: 2, trabajoMs: 42_000, cambios: { ficheros: 3 }, recibo: { estado: 'verificado' },
  uso: { entrada: 1000, salida: 300, pensamiento: 0 }, subidas: 1, esfuerzo: 'a-fondo', ...p,
})
const linea = (p: Partial<TareaParaResultado> = {}, extra: Partial<Resultado> = {}): Resultado => ({ ...resultadoDe(tarea(p), 0), ...extra })
const decision = (que: QueDecidio, p: Partial<Decision> = {}): Decision => ({ que, cuando: 100, turno: 1, ante: 'verificado', ...p })

describe('las muestras del juez: cada decisión tuya, con lo que el juez podía ver en ese momento', () => {
  it('aceptar es un sí; deshacer, volver, corregir y descartar son un no; descartar sin culpa no cuenta', () => {
    const r = linea({ decisiones: [decision('corregir', { cuando: 1 }), decision('volver', { cuando: 2 }), decision('aceptar', { cuando: 3, modo: 'carpeta' }),
      decision('deshacer', { cuando: 4 }), decision('descartar', { cuando: 5, sinCulpa: true }), decision('descartar', { cuando: 6 })] })
    expect(muestrasDelJuez([r]).map((m) => [m.que, m.si])).toEqual([['corregir', false], ['volver', false], ['aceptar', true], ['deshacer', false], ['descartar', false]])
    expect(etiquetaDe({ que: 'aceptar' })).toBe(true)
    expect(etiquetaDe({ que: 'descartar', sinCulpa: true })).toBeNull()
    expect(etiquetaDe({ que: 'otra' as QueDecidio })).toBeNull()
  })

  it('los rasgos: el tipo de tarea, el resultado que tenías delante, quién lo hizo, cuánto tocó, si subió la escalera y el esfuerzo', () => {
    const [m] = muestrasDelJuez([linea({ decisiones: [decision('aceptar', { ante: 'falla', turno: 2, ficheros: 1, modelo: 'Haiku', modo: 'rama' })] })])
    expect(m).toMatchObject({ tarea: 't1', cuando: 100, que: 'aceptar', si: true })
    expect(m.rasgos).toEqual({ tipo: 'arreglar', ante: 'falla', motor: 'claude-code', proveedor: 'claude', forma: 'suscripcion', modelo: 'Haiku',
      ficheros: 1, turno: 2, subidas: 1, esfuerzo: 'a-fondo', futuros: false } satisfies Rasgos)
  })

  it('el juez no ve lo que decidiste: ni el modo, ni lo que escribiste, ni la culpa', () => {
    const [m] = muestrasDelJuez([linea({ decisiones: [decision('corregir', { texto: 'mal', modo: 'carpeta' })] })])
    for (const k of ['que', 'modo', 'texto', 'sinCulpa', 'si']) expect(m.rasgos).not.toHaveProperty(k)
  })

  it('sin la foto del momento (una decisión de antes), los ficheros y el modelo son los de la línea', () => {
    const [m] = muestrasDelJuez([linea({ esfuerzo: undefined, subidas: undefined, decisiones: [decision('volver')] }, { arena: 'futuros:x' })])
    expect(m.rasgos).toMatchObject({ ficheros: 3, modelo: 'Sonnet', subidas: 0, esfuerzo: null, futuros: true })
    // el modelo de ese momento puede ser «ninguno» (null) y no se toma por el de la línea
    expect(muestrasDelJuez([linea({ decisiones: [decision('volver', { modelo: null })] })])[0].rasgos.modelo).toBeNull()
  })

  it('de varias tareas, en el orden en que decidiste; las líneas sin decisiones no dan muestras', () => {
    const a = linea({ id: 'a', decisiones: [decision('corregir', { cuando: 30 }), decision('aceptar', { cuando: 50 })] })
    const b = linea({ id: 'b', decisiones: [decision('descartar', { cuando: 40 })] })
    const c = linea({ id: 'c' })
    expect(muestrasDelJuez([a, b, c]).map((m) => [m.tarea, m.cuando])).toEqual([['a', 30], ['b', 40], ['a', 50]])
    expect(muestrasDelJuez([])).toEqual([])
  })
})

describe('el juez del recibo: sí si la consola lo demostró, no si falló, y se abstiene en lo demás', () => {
  const con = (ante: Rasgos['ante']) => juezDelRecibo({ ...muestrasDelJuez([linea({ decisiones: [decision('aceptar')] })])[0].rasgos, ante })
  it.each([['verificado', true], ['falla', false], ['sin-pruebas', null], ['texto', null], ['sin-cambios', null], ['error', null], ['parada', null]] as const)(
    'ante «%s» dice %s', (ante, dice) => { expect(con(ante)).toBe(dice) })
})

describe('el acuerdo: cuánto se parece un juez a lo que decides tú', () => {
  const muestra = (ante: Rasgos['ante'], si: boolean): Muestra => ({ ...muestrasDelJuez([linea({ decisiones: [decision(si ? 'aceptar' : 'deshacer', { ante })] })])[0] })
  /** n muestras que el juez del recibo juzga, de las que acierta `bien`. */
  const juzgables = (n: number, bien: number) => Array.from({ length: n }, (_, i) => (i < bien ? muestra('verificado', true) : muestra('verificado', false)))

  it('sin muestras no hay tasa (no se inventa) y no es fiable', () => {
    expect(acuerdo(juezDelRecibo, [])).toEqual({ muestras: 0, juzgadas: 0, aciertos: 0, tasa: null, abstenciones: 0, fiable: false })
  })

  it('cuenta aciertos, fallos y abstenciones; abstenerse no suma ni resta', () => {
    const ms = [muestra('verificado', true), muestra('falla', false), muestra('verificado', false), muestra('falla', true), muestra('texto', true), muestra('error', false)]
    expect(acuerdo(juezDelRecibo, ms)).toEqual({ muestras: 6, juzgadas: 4, aciertos: 2, tasa: 0.5, abstenciones: 2, fiable: false })
  })

  it(`fiable: al menos ${MIN_JUZGADAS} juzgadas y 85 de cada 100 aciertos`, () => {
    expect(acuerdo(juezDelRecibo, juzgables(20, 17))).toMatchObject({ juzgadas: 20, aciertos: 17, tasa: 0.85, fiable: true })
    expect(acuerdo(juezDelRecibo, juzgables(20, 16))).toMatchObject({ tasa: 0.8, fiable: false })
    expect(acuerdo(juezDelRecibo, juzgables(19, 19))).toMatchObject({ juzgadas: 19, tasa: 1, fiable: false })   // pocas, aunque acierte todas
    expect(acuerdo(juezDelRecibo, juzgables(100, 85)).fiable).toBe(true)
    expect(acuerdo(juezDelRecibo, juzgables(100, 84)).fiable).toBe(false)
    // las abstenciones no cuentan para llegar a las 20
    expect(acuerdo(juezDelRecibo, [...juzgables(19, 19), muestra('texto', true), muestra('sin-pruebas', true)])).toMatchObject({ juzgadas: 19, abstenciones: 2, fiable: false })
  })

  it('vale para cualquier juez, no solo el del recibo', () => {
    const siempreSi: Juez = () => true
    expect(acuerdo(siempreSi, juzgables(4, 3))).toMatchObject({ juzgadas: 4, aciertos: 3, abstenciones: 0, tasa: 0.75 })
  })
})
