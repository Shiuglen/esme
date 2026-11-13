import { describe, expect, it } from 'vitest'
import { porDecidir, fondoDeLaMuesca, lineaDeLaMuesca, mismoFondo, type FondoMuesca } from './muesca'
import { fraseDe } from './gestos-esme'

const AHORA = new Date(2026, 10, 13, 8, 0).getTime()
const a = (h: number, m = 0, dias = 0) => new Date(2026, 10, 13 + dias, h, m).getTime()
const fondo = (o: Partial<FondoMuesca> = {}): FondoMuesca => ({ teNecesitan: 0, trabajando: 0, programados: 0, proxima: null, sigueSinVentana: true, ...o })

// 13-nov: la muesca decía «5 tareas no siguen sin ti» con la cuenta de la ventana, y al lado «3 te necesita · 2 trabajando
// · 2 para revisar». Ahora dice la verdad con el estado del fondo, cada cosa una vez y sin «·».
describe('la línea de la muesca: lo que sigue sin ti', () => {
  it('lo que trabaja dice si sigue aunque cierres, según lo que elegiste al cerrar', () => {
    expect(lineaDeLaMuesca(fondo({ trabajando: 1 }), { trabajando: 0 }, { ahora: AHORA })).toBe('1 sigue aunque cierres')
    expect(lineaDeLaMuesca(fondo({ trabajando: 2 }), { trabajando: 0 }, { ahora: AHORA })).toBe('2 siguen aunque cierres')
    expect(lineaDeLaMuesca(fondo({ trabajando: 2, sigueSinVentana: false }), { trabajando: 2 }, { ahora: AHORA })).toBe('2 se paran si cierras')
    expect(lineaDeLaMuesca(fondo({ trabajando: 1, sigueSinVentana: false }), { trabajando: 1 }, { ahora: AHORA })).toBe('1 se para si cierras')
  })
  it('lo cuenta el fondo, no la ventana', () => {
    expect(lineaDeLaMuesca(fondo({ trabajando: 1 }), { trabajando: 4 }, { ahora: AHORA })).toBe('1 sigue aunque cierres')
  })
  it('lo programado, con la hora de la próxima cuando es lo único: hoy, mañana u otro día', () => {
    expect(lineaDeLaMuesca(fondo({ programados: 1, proxima: a(9, 5) }), { trabajando: 0 }, { ahora: AHORA })).toBe('1 programada para las 9:05')
    expect(lineaDeLaMuesca(fondo({ programados: 1, proxima: a(7, 0, 1) }), { trabajando: 0 }, { ahora: AHORA })).toBe('1 programada para mañana a las 7:00')
    expect(lineaDeLaMuesca(fondo({ programados: 3, proxima: a(9, 0, 1) }), { trabajando: 0 }, { ahora: AHORA })).toBe('3 programadas, la próxima mañana a las 9:00')
    expect(lineaDeLaMuesca(fondo({ programados: 2, proxima: a(18, 30, 7) }), { trabajando: 0 }, { ahora: AHORA })).toBe('2 programadas, la próxima el 20 a las 18:30')
    expect(lineaDeLaMuesca(fondo({ trabajando: 2, programados: 2, proxima: a(9) }), { trabajando: 2 }, { ahora: AHORA })).toBe('2 siguen aunque cierres y 2 programadas')
  })
  it('nunca separa con «·», y sin nada que siga sin ti no dice nada', () => {
    for (const f of [fondo({ teNecesitan: 1, trabajando: 1, programados: 1, proxima: a(9) }), fondo({ trabajando: 3, sigueSinVentana: false }), null]) {
      expect(lineaDeLaMuesca(f, { trabajando: 1 }, { ahora: AHORA })).not.toContain('·')
    }
    expect(lineaDeLaMuesca(fondo({ teNecesitan: 3 }), { trabajando: 0 }, { ahora: AHORA })).toBe('')
  })
  it('en el navegador no hay fondo: la cuenta de la ventana, sin prometer nada sobre cerrar', () => {
    expect(lineaDeLaMuesca(null, { trabajando: 2 }, { ahora: AHORA })).toBe('2 trabajando')
  })
  it('la palabra de la plantilla manda sobre la de casa', () => {
    expect(lineaDeLaMuesca(fondo({ trabajando: 1 }), { trabajando: 1 }, { ahora: AHORA, enMarcha: 'En obra' })).toBe('1 en obra')
  })
})

describe('lo que espera tu decisión: lo dice Esme, con lo que te necesita según el fondo', () => {
  it('el fondo cuenta lo que te necesita; lo por revisar, la ventana', () => {
    expect(porDecidir(fondo({ teNecesitan: 1 }), { teNecesita: 5, paraRevisar: 2 })).toBe(3)
    expect(porDecidir(null, { teNecesita: 5, paraRevisar: 2 })).toBe(7)
  })
  it('y la frase de Esme no dice que algo «no sigue sin ti»', () => {
    for (const semilla of [0, 1, 2, 3]) expect(fraseDe('asoma', { teNecesita: porDecidir(fondo({ teNecesitan: 1 }), { teNecesita: 5, paraRevisar: 2 }), enMarcha: 2 }, semilla)).toMatch(/\b3\b/)
  })
})

describe('el fondo que mira la muesca', () => {
  const estado = { preferencias: { alCerrar: 'auto' }, pendiente: { trabajando: 1, teNecesitan: 0, programados: 2, proxima: 5 } } as const
  it('se queda con lo que cuenta, y con si lo que trabaja sigue al cerrar', () => {
    expect(fondoDeLaMuesca(estado)).toEqual({ trabajando: 1, teNecesitan: 0, programados: 2, proxima: 5, sigueSinVentana: true })
    expect(fondoDeLaMuesca({ ...estado, preferencias: { alCerrar: 'nunca' } }).sigueSinVentana).toBe(false)
  })
  it('un cambio que no toca la muesca no la repinta', () => {
    expect(mismoFondo(fondo({ trabajando: 1 }), fondo({ trabajando: 1 }))).toBe(true)
    expect(mismoFondo(fondo({ trabajando: 1 }), fondo({ trabajando: 2 }))).toBe(false)
    expect(mismoFondo(fondo(), fondo({ sigueSinVentana: false }))).toBe(false)
    expect(mismoFondo(null, fondo())).toBe(false)
  })
})
