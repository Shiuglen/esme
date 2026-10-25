import { describe, expect, it } from 'vitest'
import { ordenarMotoresPorHistorial, puntajeMotor } from './eleccion'

describe('el router elige el MEJOR motor por su historial, no el primero (el Tálamo de los motores)', () => {
  it('suaviza con Laplace: una muestra chica con suerte no aplasta a un motor bien probado', () => {
    expect(puntajeMotor({ motor: 'x', veredictos: 20, aciertos: 18 })).toBeCloseTo(19 / 22, 5) // 0.864
    expect(puntajeMotor({ motor: 'x', veredictos: 1, aciertos: 1 })).toBeCloseTo(2 / 3, 5) // 0.667, no 1.0
    expect(puntajeMotor(undefined)).toBeCloseTo(0.5, 5) // sin historial: neutro
  })
  it('ordena por tasa suavizada, con los nuevos (0.5) entre los buenos y los malos', () => {
    const porMotor = [
      { motor: 'fiable', veredictos: 20, aciertos: 18 }, // 0.86
      { motor: 'suerte', veredictos: 1, aciertos: 1 }, // 0.67
      { motor: 'malo', veredictos: 5, aciertos: 0 }, // 0.14
    ]
    expect(ordenarMotoresPorHistorial(['malo', 'nuevo', 'suerte', 'fiable'], porMotor)).toEqual(['fiable', 'suerte', 'nuevo', 'malo'])
  })
  it('sin historial conserva el orden original (estable: no revuelve porque sí)', () => {
    expect(ordenarMotoresPorHistorial(['c', 'a', 'b'], [])).toEqual(['c', 'a', 'b'])
  })
  it('solo ordena los candidatos que le das (ignora motores ajenos)', () => {
    expect(ordenarMotoresPorHistorial(['a'], [{ motor: 'z', veredictos: 9, aciertos: 9 }])).toEqual(['a'])
  })
})
