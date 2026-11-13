import { describe, it, expect } from 'vitest'
import { deltaDeUso } from './uso'

describe('el uso que cuenta el motor, sin creérselo a ciegas', () => {
  it('el primer informe es el del turno (la sesión acaba de empezar)', () => {
    const d = deltaDeUso({ entrada: 1_000, salida: 50, pensamiento: 0 }, undefined, 200_000)
    expect(d.delta).toEqual({ entrada: 1_000, salida: 50, pensamiento: 0 })
    expect(d.sospechoso).toBe(false)
  })
  it('un motor que informa acumulado: lo que pasó es la diferencia', () => {
    const primero = deltaDeUso({ entrada: 1_000, salida: 50, pensamiento: 0 }, undefined, 200_000)
    const segundo = deltaDeUso({ entrada: 3_500, salida: 180, pensamiento: 20 }, primero.estado, 200_000)
    expect(segundo.delta).toEqual({ entrada: 2_500, salida: 130, pensamiento: 20 })
    expect(segundo.sospechoso).toBe(false)
  })
  it('un motor que informa por turno (el contador baja): vale el valor entero', () => {
    const primero = deltaDeUso({ entrada: 200, salida: 30, pensamiento: 1 }, undefined, 200_000)
    const segundo = deltaDeUso({ entrada: 50, salida: 3, pensamiento: 0 }, primero.estado, 200_000)
    expect(segundo.delta).toEqual({ entrada: 50, salida: 3, pensamiento: 0 })
    expect(segundo.estado.modo).toBe('turno')
    // y sigue en modo turno aunque el valor suba
    const tercero = deltaDeUso({ entrada: 900, salida: 40, pensamiento: 0 }, segundo.estado, 200_000)
    expect(tercero.delta.entrada).toBe(900)
  })
  it('un salto mayor que la ventana del modelo no es de este turno: se descarta', () => {
    const antes = deltaDeUso({ entrada: 1_000, salida: 50, pensamiento: 0 }, undefined, 200_000)
    const salto = deltaDeUso({ entrada: 7_445_991, salida: 2_303_209, pensamiento: 0 }, antes.estado, 1_000_000)
    expect(salto.delta.entrada).toBe(0)
    expect(salto.sospechoso).toBe(true)
    // y se vuelve a basar en lo que dice el motor: el turno siguiente ya sale bien
    const siguiente = deltaDeUso({ entrada: 7_500_000, salida: 2_400_000, pensamiento: 0 }, salto.estado, 1_000_000)
    expect(siguiente.delta.entrada).toBe(54_009)
    expect(siguiente.sospechoso).toBe(false)
  })
  it('el primer informe que ya supera la ventana tampoco se cuenta', () => {
    const d = deltaDeUso({ entrada: 6_766_390, salida: 1_587_251, pensamiento: 0 }, undefined, 1_000_000)
    expect(d.delta.entrada).toBe(0)
    expect(d.sospechoso).toBe(true)
  })
  it('sin ventana conocida, el salto se cuenta tal cual (no se inventa una regla)', () => {
    const antes = deltaDeUso({ entrada: 1_000, salida: 5, pensamiento: 0 }, undefined, 0)
    const d = deltaDeUso({ entrada: 5_000_000, salida: 10, pensamiento: 0 }, antes.estado, 0)
    expect(d.delta.entrada).toBe(4_999_000)
    expect(d.sospechoso).toBe(false)
  })
})

describe('la caché que cuenta el motor: lo releído y lo escrito', () => {
  it('va por turno o acumulada igual que la entrada, y solo si el motor la cuenta', () => {
    const sin = deltaDeUso({ entrada: 1_000, salida: 50, pensamiento: 0 }, undefined, 200_000)
    expect('cacheLectura' in sin.delta).toBe(false)   // no dijo nada: no se inventa un 0
    const primero = deltaDeUso({ entrada: 1_000, salida: 50, pensamiento: 0, cacheLectura: 90_000, cacheEscritura: 4_000 }, undefined, 200_000)
    expect(primero.delta).toMatchObject({ cacheLectura: 90_000, cacheEscritura: 4_000 })
    const segundo = deltaDeUso({ entrada: 3_500, salida: 180, pensamiento: 0, cacheLectura: 400_000, cacheEscritura: 9_000 }, primero.estado, 200_000)
    expect(segundo.delta).toMatchObject({ entrada: 2_500, cacheLectura: 310_000, cacheEscritura: 5_000 })
  })
  it('un turno relee más que la ventana sin ser un salto: son muchas llamadas, y cada una relee todo', () => {
    const d = deltaDeUso({ entrada: 800, salida: 2_000, pensamiento: 0, cacheLectura: 4_500_000 }, undefined, 200_000)
    expect(d.delta.cacheLectura).toBe(4_500_000)
    expect(d.sospechoso).toBe(false)
  })
  it('si lo releído baja, el motor informa por turno aunque la entrada haya subido', () => {
    const primero = deltaDeUso({ entrada: 12, salida: 300, pensamiento: 0, cacheLectura: 900_000 }, undefined, 200_000)
    const segundo = deltaDeUso({ entrada: 30, salida: 500, pensamiento: 0, cacheLectura: 250_000 }, primero.estado, 200_000)
    expect(segundo.estado.modo).toBe('turno')
    expect(segundo.delta).toMatchObject({ entrada: 30, salida: 500, cacheLectura: 250_000 })
  })
  it('el salto imposible de la entrada se lleva también su caché: es del mismo informe ajeno', () => {
    const antes = deltaDeUso({ entrada: 1_000, salida: 50, pensamiento: 0, cacheLectura: 10_000 }, undefined, 1_000_000)
    const salto = deltaDeUso({ entrada: 7_445_991, salida: 60, pensamiento: 0, cacheLectura: 80_000_000 }, antes.estado, 1_000_000)
    expect(salto.sospechoso).toBe(true)
    expect(salto.delta.cacheLectura).toBe(0)
    const siguiente = deltaDeUso({ entrada: 7_446_991, salida: 70, pensamiento: 0, cacheLectura: 80_200_000 }, salto.estado, 1_000_000)
    expect(siguiente.delta).toMatchObject({ entrada: 1_000, cacheLectura: 200_000 })
  })
})

describe('lo que ya no se adivina', () => {
  it('si el motor declara que informa por turno, cada informe va entero aunque el contador suba', () => {
    // la tarea que crece: cada turno relee más que el anterior. Adivinando, el segundo se quedaba en la diferencia.
    const a = deltaDeUso({ entrada: 10, salida: 5, pensamiento: 0, cacheLectura: 20_000 }, undefined, 200_000, 'turno')
    const b = deltaDeUso({ entrada: 12, salida: 9, pensamiento: 0, cacheLectura: 67_500 }, a.estado, 200_000, 'turno')
    expect(b.delta).toMatchObject({ entrada: 12, salida: 9, cacheLectura: 67_500 })
    const adivinando = deltaDeUso({ entrada: 12, salida: 9, pensamiento: 0, cacheLectura: 67_500 }, deltaDeUso({ entrada: 10, salida: 5, pensamiento: 0, cacheLectura: 20_000 }, undefined, 200_000).estado, 200_000)
    expect(adivinando.delta.cacheLectura).toBe(47_500)   // lo que se anotaba antes: de menos
  })

  it('un contador que baja al abrir una sesión nueva ha vuelto a empezar: no cambia de idioma', () => {
    const vieja = deltaDeUso({ entrada: 1_000, salida: 100, pensamiento: 0, cacheLectura: 50_000 },
      deltaDeUso({ entrada: 400, salida: 40, pensamiento: 0, cacheLectura: 9_000 }, undefined, 200_000).estado, 200_000)
    expect(vieja.estado.modo).toBe('acumulado')
    // se abre otra sesión del motor: su acumulado empieza de cero
    const primero = deltaDeUso({ entrada: 200, salida: 20, pensamiento: 0, cacheLectura: 3_000 }, { ...vieja.estado, reabierta: true }, 200_000)
    expect(primero.delta).toMatchObject({ entrada: 200, salida: 20, cacheLectura: 3_000 })
    expect(primero.estado).toMatchObject({ modo: 'acumulado' })
    expect(primero.estado.reabierta).toBeUndefined()
    // y el siguiente informe de esa sesión es acumulado: solo cuenta la diferencia (antes se sumaba entero)
    const segundo = deltaDeUso({ entrada: 500, salida: 50, pensamiento: 0, cacheLectura: 10_000 }, primero.estado, 200_000)
    expect(segundo.delta).toMatchObject({ entrada: 300, salida: 30, cacheLectura: 7_000 })
  })

  it('si la sesión nueva sigue con el acumulado de la anterior, cuenta la diferencia como siempre', () => {
    const vieja = deltaDeUso({ entrada: 1_000, salida: 100, pensamiento: 0 }, undefined, 200_000)
    const sigue = deltaDeUso({ entrada: 1_300, salida: 130, pensamiento: 0 }, { ...vieja.estado, reabierta: true }, 200_000)
    expect(sigue.delta).toMatchObject({ entrada: 300, salida: 30 })
  })

  it('un motor que declara acumulado y abre sesión nueva ha vuelto a empezar, aunque su contador no baje', () => {
    // el motor propio: su acumulado es de la sesión. Una sesión corta y, tras reabrir, una primera llamada que lee más.
    const vieja = deltaDeUso({ entrada: 5_000, salida: 100, pensamiento: 0, cacheLectura: 0 }, undefined, 200_000, 'acumulado')
    const primero = deltaDeUso({ entrada: 6_000, salida: 80, pensamiento: 0, cacheLectura: 2_000 }, { ...vieja.estado, reabierta: true }, 200_000, 'acumulado')
    expect(primero.delta).toMatchObject({ entrada: 6_000, salida: 80, cacheLectura: 2_000 })
    expect(primero.estado.reabierta).toBeUndefined()
    // dentro de la misma sesión sigue contando la diferencia
    const segundo = deltaDeUso({ entrada: 9_000, salida: 120, pensamiento: 0, cacheLectura: 7_000 }, primero.estado, 200_000, 'acumulado')
    expect(segundo.delta).toMatchObject({ entrada: 3_000, salida: 40, cacheLectura: 5_000 })
    // quien no lo declara puede seguir con el acumulado de antes (un ACP que retoma su sesión): ahí manda si baja
    expect(deltaDeUso({ entrada: 6_000, salida: 80, pensamiento: 0 }, { ...vieja.estado, reabierta: true }, 200_000).delta).toMatchObject({ entrada: 1_000, salida: 0 })
  })

  it('sin sesión nueva, un contador que baja sigue delatando al motor que informa por turno', () => {
    const a = deltaDeUso({ entrada: 1_000, salida: 100, pensamiento: 0 }, undefined, 200_000)
    const b = deltaDeUso({ entrada: 200, salida: 20, pensamiento: 0 }, a.estado, 200_000)
    expect(b.estado.modo).toBe('turno')
  })
})
