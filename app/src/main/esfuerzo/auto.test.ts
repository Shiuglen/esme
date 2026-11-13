import { describe, expect, it } from 'vitest'
import type { Resultado } from '../taller/resultados'
import type { NivelEsfuerzo } from './niveles'
import { EXPLORAR, MIN, nivelAuto } from './auto'

const ARREGLAR = 'Arregla el fallo del login'
let n = 0
/** Tareas de arreglar hechas en un nivel: `ok` comprobadas y el resto fallidas. */
const hechas = (esfuerzo: NivelEsfuerzo | undefined, total: number, ok: number, extra: Partial<Resultado> = {}): Resultado[] =>
  Array.from({ length: total }, (_, i) => ({
    v: 1, tarea: `t${n++}`, titulo: 't', tipo: 'arreglar', inicio: 0, fin: 1, ms: 1, motor: 'claude', motorNombre: 'Claude', modelo: null,
    proveedor: 'anthropic', forma: 'suscripcion', estado: i < ok ? 'verificado' : 'falla', turnos: 1, ficheros: 1,
    fichas: { entrada: 0, salida: 0, cacheLectura: 0, cacheEscritura: 0 }, coste: null, ...(esfuerzo ? { esfuerzo } : {}), ...extra,
  }) as Resultado)

describe('el esfuerzo total: Auto aprende de tus recibos', () => {
  it('sin medidas, Normal, y lo dice', () => {
    const d = nivelAuto({ texto: ARREGLAR, resultados: [] })
    expect(d).toMatchObject({ nivel: 'normal', tipo: 'arreglar', explora: false })
    expect(d.porque).toMatch(/Aún no hay bastantes/)
    // las tareas sin nivel, o de otro tipo, o paradas, no cuentan
    const ruido = [...hechas(undefined, 9, 9), ...hechas('rapido', 5, 5, { tipo: 'escribir' }), ...hechas('rapido', 5, 5, { estado: 'parada' })]
    expect(nivelAuto({ texto: ARREGLAR, resultados: ruido }).nivel).toBe('normal')
    // una tarea que paraste no dice nada de si el nivel bastaba
    expect(nivelAuto({ texto: ARREGLAR, resultados: [...hechas('rapido', 4, 4), ...hechas('rapido', 5, 5, { estado: 'parada' })] }).nivel).toBe('rapido')
  })

  it('el nivel más bajo que sale comprobado basta: lo más barato que funciona', () => {
    const rs = [...hechas('rapido', 4, 4), ...hechas('normal', 5, 5), ...hechas('maximo', 3, 3)]
    const d = nivelAuto({ texto: ARREGLAR, resultados: rs })
    expect(d.nivel).toBe('rapido')
    expect(d.porque).toMatch(/100 %.*4 de 4/)
    expect(d.medidas.rapido).toEqual({ n: 4, ok: 4 })
  })

  it('con menos de MIN tareas no se juzga un nivel, y por debajo del mínimo no basta', () => {
    expect(nivelAuto({ texto: ARREGLAR, resultados: [...hechas('rapido', MIN - 1, MIN - 1), ...hechas('normal', 5, 5)] }).nivel).toBe('normal')
    expect(nivelAuto({ texto: ARREGLAR, resultados: [...hechas('rapido', 5, 3), ...hechas('normal', 5, 5)] }).nivel).toBe('normal')
    expect(nivelAuto({ texto: ARREGLAR, resultados: [...hechas('rapido', 5, 4), ...hechas('normal', 5, 5)] }).nivel).toBe('rapido')
  })

  it('si ningún nivel medido basta, sube por encima del más alto medido; arriba del todo, se queda', () => {
    const d = nivelAuto({ texto: ARREGLAR, resultados: [...hechas('rapido', 5, 1), ...hechas('normal', 4, 2)] })
    expect(d.nivel).toBe('a-fondo')
    expect(d.porque).toMatch(/sube a A fondo/)
    expect(nivelAuto({ texto: ARREGLAR, resultados: hechas('maximo', 4, 1) }).nivel).toBe('maximo')
  })

  it('de vez en cuando prueba el de debajo, cada vez menos a menudo, por si basta con menos', () => {
    const casi = nivelAuto({ texto: ARREGLAR, resultados: hechas('a-fondo', EXPLORAR, EXPLORAR - 1) })
    expect(casi).toMatchObject({ nivel: 'a-fondo', explora: false })
    const d = nivelAuto({ texto: ARREGLAR, resultados: hechas('a-fondo', EXPLORAR, EXPLORAR) })
    expect(d).toMatchObject({ nivel: 'normal', explora: true })
    expect(d.porque).toMatch(/prueba Normal/)
    // con una prueba ya hecha abajo, hace falta el doble para volver a probar
    expect(nivelAuto({ texto: ARREGLAR, resultados: [...hechas('a-fondo', EXPLORAR + 5, EXPLORAR + 5), ...hechas('normal', 1, 0)] }).explora).toBe(false)
    expect(nivelAuto({ texto: ARREGLAR, resultados: [...hechas('a-fondo', 2 * EXPLORAR, 2 * EXPLORAR), ...hechas('normal', 1, 0)] }).nivel).toBe('normal')
    // Rápido no tiene debajo
    expect(nivelAuto({ texto: ARREGLAR, resultados: hechas('rapido', 30, 30) })).toMatchObject({ nivel: 'rapido', explora: false })
  })

  it('lo aplicado a mano cuenta como comprobado, salvo si la prueba dijo que fallaba', () => {
    const aplicadas = hechas('rapido', 3, 0, { estado: 'sin-pruebas' as Resultado['estado'], aplicada: true })
    expect(nivelAuto({ texto: ARREGLAR, resultados: aplicadas }).nivel).toBe('rapido')
    const fallidas = hechas('rapido', 3, 0, { aplicada: true })
    expect(nivelAuto({ texto: ARREGLAR, resultados: fallidas }).nivel).toBe('normal')
  })
})
