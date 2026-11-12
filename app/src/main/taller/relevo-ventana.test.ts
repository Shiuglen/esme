import { describe, expect, it } from 'vitest'
import type { Lectura, Ventana } from '../conexiones/ventanas'
import { aprieto, avisoDeAligerar, avisoDeCambio, gastoEntre, gastoEsperado, HOLGURA, mismoProveedor, OPCION_PROVEEDOR, TURNO } from './relevo-ventana'

const AHORA = Date.parse('2026-11-12T15:00:00Z')
const H = 3600_000
const v = (clase: Ventana['clase'], usado: number | null, enHoras: number | null = 2, agotada = false): Ventana =>
  ({ clase, usado, renueva: enHoras === null ? null : AHORA + enHoras * H, agotada })
const lectura = (ventanas: Ventana[], haceMin = 1): Lectura => ({ ventanas, leido: AHORA - haceMin * 60_000, fuente: 'Claude Code' })

describe('aprieto: ¿cabe el turno que viene en lo que queda del plan?', () => {
  it('sin lectura, o sin saber cuánto llevas, no hay nada que decidir', () => {
    expect(aprieto(undefined, undefined, AHORA)).toBeNull()
    expect(aprieto(lectura([v('5h', null)]), undefined, AHORA)).toBeNull()
  })

  it('con sitio de sobra cabe', () => {
    expect(aprieto(lectura([v('5h', 60), v('semana', 40, 90)]), undefined, AHORA)).toBeNull()
  })

  it('sin medida propia, un turno son 3 puntos de la ventana de 5 horas y hace falta un cuarto de holgura', () => {
    // queda 3,75: justo cabe (3 × 1,25). Con 3,74 ya no.
    expect(aprieto(lectura([v('5h', 100 - TURNO['5h'] * HOLGURA)]), undefined, AHORA)).toBeNull()
    expect(aprieto(lectura([v('5h', 96.3)]), undefined, AHORA)).toMatchObject({ clase: '5h', queda: 3.7, turno: 3, agotada: false, renueva: AHORA + 2 * H })
  })

  it('lo que la tarea ya midió manda sobre el supuesto: turnos de 8 puntos no caben en 9', () => {
    expect(aprieto(lectura([v('5h', 91)]), { '5h': 8 }, AHORA)).toMatchObject({ clase: '5h', queda: 9, turno: 8 })
    expect(aprieto(lectura([v('5h', 90)]), { '5h': 8 }, AHORA)).toBeNull()   // 10 = 8 × 1,25
  })

  it('una medida de cero (el proveedor redondea) no deja el turno en nada: hay un mínimo', () => {
    // mínimo de 1 punto en la de 5 horas: con 1,2 de margen no cabe, con 1,25 sí
    expect(aprieto(lectura([v('5h', 98.8)]), { '5h': 0 }, AHORA)).toMatchObject({ turno: 1 })
    expect(aprieto(lectura([v('5h', 98.75)]), { '5h': 0 }, AHORA)).toBeNull()
  })

  it('la semana se mide en lo suyo: un turno son 0,5 puntos', () => {
    expect(aprieto(lectura([v('5h', 20), v('semana', 99.5, 60)]), undefined, AHORA)).toMatchObject({ clase: 'semana', queda: 0.5, turno: 0.5 })
    expect(aprieto(lectura([v('5h', 20), v('semana', 99, 60)]), undefined, AHORA)).toBeNull()
  })

  it('una ventana agotada aprieta siempre, y sale antes que una que solo va justa', () => {
    const a = aprieto(lectura([v('semana', 99.9, 60), v('5h', 100, 1, true)]), undefined, AHORA)
    expect(a).toMatchObject({ clase: '5h', agotada: true, queda: 0 })
  })

  it('si aprietan dos, manda la que tarda más en renovarse: es la que dice cuándo vuelves', () => {
    expect(aprieto(lectura([v('5h', 99, 1), v('semana', 99.9, 60)]), undefined, AHORA)).toMatchObject({ clase: 'semana' })
  })

  it('una ventana cuya hora de renovación ya pasó no aprieta: se renovó', () => {
    expect(aprieto(lectura([v('5h', 100, -0.1, true)]), undefined, AHORA)).toBeNull()
  })

  it('una lectura más vieja que su ventana no dice nada, aunque no traiga hora de renovación', () => {
    // sin esto, un «agotada» sin hora dejaría fuera al proveedor para siempre: nadie volvería a preguntarle
    expect(aprieto(lectura([v('5h', 99, null)], 4 * 60), undefined, AHORA)).not.toBeNull()
    expect(aprieto(lectura([v('5h', 99, null)], 5 * 60 + 1), undefined, AHORA)).toBeNull()
    expect(aprieto(lectura([v('semana', 99.9, null)], 6 * 24 * 60), undefined, AHORA)).not.toBeNull()
    expect(aprieto(lectura([v('semana', 99.9, null)], 7 * 24 * 60 + 1), undefined, AHORA)).toBeNull()
  })

  it('un corte sin hora de vuelta vale seis horas, como el resto del relevo', () => {
    expect(aprieto(lectura([v('semana', 100, null, true)], 5 * 60), undefined, AHORA)).toMatchObject({ agotada: true })
    expect(aprieto(lectura([v('semana', 100, null, true)], 6 * 60 + 1), undefined, AHORA)).toBeNull()
  })

  it('aligerando la conversación el turno gasta menos: lo que no cabía puede caber', () => {
    const l = lectura([v('5h', 93)])
    expect(aprieto(l, { '5h': 8 }, AHORA)).toMatchObject({ queda: 7, turno: 8 })
    // con la conversación nueva el turno pesaría la mitad: 4 × 1,25 = 5 y quedan 7
    expect(aprieto(l, { '5h': 8 }, AHORA, 0.5)).toBeNull()
    // pero una ventana agotada no se arregla aligerando
    expect(aprieto(lectura([v('5h', 100, 1, true)]), { '5h': 8 }, AHORA, 0.1)).toMatchObject({ agotada: true })
  })
})

describe('gastoEntre: lo que gastó un turno de cada ventana', () => {
  it('es la diferencia entre lo que se llevaba antes y después', () => {
    expect(gastoEntre(lectura([v('5h', 40), v('semana', 12, 90)], 9), lectura([v('5h', 46.5), v('semana', 12.4, 90)]))).toEqual({ '5h': 6.5, semana: 0.4 })
  })
  it('si la ventana se renovó entre medias no hay medida: no son la misma ventana', () => {
    expect(gastoEntre(lectura([v('5h', 95, 0.1)], 9), lectura([v('5h', 3, 5)]))).toEqual({})
    expect(gastoEntre(lectura([v('5h', 95, null)], 9), lectura([v('5h', 3, null)]))).toEqual({})   // sin horas: bajó, luego se renovó
    // aunque la nueva ya lleve más que la vieja: 30 puntos de una ventana recién abierta no son 20 de gasto
    expect(gastoEntre(lectura([v('5h', 10, 0.1)], 9), lectura([v('5h', 30, 5)]))).toEqual({})
  })
  it('sin el dato de antes o el de después, nada', () => {
    expect(gastoEntre(undefined, lectura([v('5h', 46)]))).toEqual({})
    expect(gastoEntre(lectura([v('5h', null)], 9), lectura([v('5h', 46)]))).toEqual({})
    expect(gastoEntre(lectura([v('5h', 40)], 9), undefined)).toEqual({})
  })
  it('si el programa no dijo nada nuevo durante el turno no hay medida: callar no es gastar cero', () => {
    const misma = lectura([v('5h', 40)], 9)
    expect(gastoEntre(misma, misma)).toEqual({})
    expect(gastoEntre(lectura([v('5h', 40)], 9), lectura([v('5h', 40)]))).toEqual({ '5h': 0 })   // dijo algo, y fue lo mismo: eso sí es cero
  })
})

describe('gastoEsperado: de los últimos turnos, el que más gastó', () => {
  it('mira los tres últimos y se queda con el mayor de cada ventana', () => {
    expect(gastoEsperado([{ '5h': 20 }, { '5h': 2, semana: 0.3 }, { '5h': 6 }, { '5h': 4, semana: 0.1 }])).toEqual({ '5h': 6, semana: 0.3 })
  })
  it('sin turnos medidos no hay medida', () => {
    expect(gastoEsperado([])).toBeUndefined()
    expect(gastoEsperado([{}, {}])).toBeUndefined()
  })
})

describe('mismoProveedor: nunca a otra cuenta del mismo proveedor', () => {
  it('el programa oficial y la clave de la API son el mismo proveedor', () => {
    expect(mismoProveedor('claude', 'clave:anthropic')).toBe(true)
    expect(mismoProveedor('chatgpt', 'clave:openai')).toBe(true)
    expect(mismoProveedor('claude', 'claude')).toBe(true)
  })
  it('otro proveedor es otro, venga por suscripción, cuenta, clave o agente', () => {
    expect(mismoProveedor('claude', 'chatgpt')).toBe(false)
    expect(mismoProveedor('claude', 'clave:openrouter')).toBe(false)
    expect(mismoProveedor('claude', 'claves')).toBe(false)
    expect(mismoProveedor('claude', 'agente:opencode')).toBe(false)
  })
})

describe('lo que lee la persona', () => {
  const justa = { clase: '5h' as const, queda: 3.7, turno: 3, renueva: AHORA + 2 * H, agotada: false }
  it('cambio de proveedor con la ventana justa: quién sigue, qué quedaba, cuándo se renueva y que nada se perdió', () => {
    expect(avisoDeCambio({ de: 'Claude · tu suscripción', a: 'ChatGPT · tu suscripción', por: justa, ahora: AHORA, zona: 'UTC' }))
      .toBe('Sigue ChatGPT · tu suscripción: a Claude · tu suscripción le quedaba un 3,7 % de su ventana de 5 horas (se renueva a las 17:00) y este turno no cabía. Lleva una nota de lo hecho, y lo que cambió sigue en la copia.')
  })
  it('cambio con el plan agotado, y de la semana: dice el día', () => {
    const agotada = { clase: 'semana' as const, queda: 0, turno: 0.5, renueva: AHORA + 70 * H, agotada: true }
    expect(avisoDeCambio({ de: 'Claude · tu suscripción', a: 'Tus claves', por: agotada, ahora: AHORA, zona: 'UTC' }))
      .toBe('Sigue Tus claves: Claude · tu suscripción llegó al tope de su semana (se renueva el domingo a las 13:00). Lleva una nota de lo hecho, y lo que cambió sigue en la copia.')
  })
  it('en el primer turno no hay nada hecho que llevar: empieza el otro', () => {
    expect(avisoDeCambio({ de: 'Claude · tu suscripción', a: 'Gemini · tu cuenta', por: { ...justa, renueva: null }, ahora: AHORA, zona: 'UTC', primero: true }))
      .toBe('Empieza Gemini · tu cuenta: a Claude · tu suscripción le quedaba un 3,7 % de su ventana de 5 horas y este turno no cabía.')
  })
  it('aligerar: se queda en el mismo proveedor, con conversación nueva', () => {
    expect(avisoDeAligerar({ de: 'Claude · tu suscripción', por: { ...justa, queda: 7, turno: 8 }, ahora: AHORA, zona: 'UTC' }))
      .toBe('Conversación nueva con una nota: a Claude · tu suscripción le queda un 7 % de su ventana de 5 horas (se renueva a las 17:00) y releyendo la anterior este turno no cabía. Lo que cambió sigue en la copia.')
  })
  it('la opción de la tarea: cambio automático o solo este proveedor', () => {
    expect(OPCION_PROVEEDOR.id).toBe('proveedor')
    expect(OPCION_PROVEEDOR.valores.map((x) => x.id)).toEqual(['auto', 'fijo'])
  })
})
