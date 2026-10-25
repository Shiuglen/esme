import { describe, expect, it } from 'vitest'
import { ordenarMotoresPorHistorial, puntajeMotor } from './eleccion'

describe('el router elige el MEJOR motor por su historial, no el primero (el Tálamo de los motores)', () => {
  it('es la media de la MISMA creencia que Automático, Beta(aciertos+2, fallos+2): una racha corta no aplasta a un motor probado', () => {
    expect(puntajeMotor({ motor: 'x', veredictos: 20, aciertos: 18 })).toBeCloseTo(20 / 24, 5) // 0.833
    expect(puntajeMotor({ motor: 'x', veredictos: 1, aciertos: 1 })).toBeCloseTo(3 / 5, 5) // 0.6, no 1.0
    expect(puntajeMotor(undefined)).toBeCloseTo(0.5, 5) // sin historial: neutro
  })
  it('los fallos de calidad (sin veredicto) bajan el puntaje como en Automático', () => {
    expect(puntajeMotor({ motor: 'x', veredictos: 6, aciertos: 4, fallos: 2 })).toBeCloseTo((4 + 2) / (6 + 2 + 4), 5) // 0.5
    expect(puntajeMotor({ motor: 'x', veredictos: 10, aciertos: 9, fallos: 5 })).toBeLessThan(puntajeMotor({ motor: 'x', veredictos: 10, aciertos: 9 }))
  })
  it('ordena por tasa suavizada, con los nuevos (0.5) entre los buenos y los malos', () => {
    const porMotor = [
      { motor: 'fiable', veredictos: 20, aciertos: 18 }, // 0.83
      { motor: 'suerte', veredictos: 1, aciertos: 1 }, // 0.60
      { motor: 'malo', veredictos: 5, aciertos: 0 }, // 0.22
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
