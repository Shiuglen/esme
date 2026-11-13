// Las cuentas de la película en la hoja: qué fotograma se ve, qué fichero, cómo se cuenta y dónde van las marcas.
import { describe, expect, it } from 'vitest'
import type { Fotograma, Pelicula } from '../../main/taller/pelicula'
import { duracionDicha, ficheroEn, fraseDe, idDeProveedor, indiceEn, lineasDeCambio, marcasDe, momentoDe, primeraVezDe, reloj, velocidadPara, viajeDe } from './pelicula-hoja'

const foto = (n: number, t: number, extra: Partial<Fotograma> = {}): Fotograma =>
  ({ n, t, real: null, clase: 'dijo', texto: `f${n}`, turno: 1, proveedor: 'Claude', fichas: { nuevas: 0, releidas: 0 }, ...extra })

describe('la película en la hoja', () => {
  it('en cada instante se ve el último fotograma que ya empezó', () => {
    const f = [foto(0, 0), foto(1, 1000), foto(2, 1000), foto(3, 5000)]
    expect(indiceEn(f, -5)).toBe(0)
    expect(indiceEn(f, 0)).toBe(0)
    expect(indiceEn(f, 999)).toBe(0)
    expect(indiceEn(f, 1000)).toBe(2)
    expect(indiceEn(f, 4999)).toBe(2)
    expect(indiceEn(f, 99999)).toBe(3)
    expect(indiceEn([], 10)).toBe(0)
  })

  it('el fichero que se enseña es el último que cambió hasta ahí, y dice si cambió justo ahora', () => {
    const c = { ruta: 'a.ts', mas: 1, menos: 0, despues: 'x', recortado: false }
    const sinTexto = { ruta: 'b.ts', mas: 1, menos: 0, recortado: true }
    const f = [foto(0, 0), foto(1, 1, { cambios: [c] }), foto(2, 2), foto(3, 3, { cambios: [sinTexto] })]
    expect(ficheroEn(f, 0)).toBeNull()
    expect(ficheroEn(f, 1)).toEqual({ foto: 1, cambio: c, ahora: true })
    expect(ficheroEn(f, 2)).toEqual({ foto: 1, cambio: c, ahora: false })
    expect(ficheroEn(f, 3)).toEqual({ foto: 1, cambio: c, ahora: false })   // el que no viajó con su texto no se puede enseñar
  })

  it('cada paso se cuenta en una frase, como en la hoja', () => {
    expect(fraseDe(foto(0, 0, { clase: 'herramienta', herramienta: { id: 'h', nombre: 'write', titulo: 'write', clase: 'edit', rutas: ['src/a.ts'] } }))).toBe('Escribe src/a.ts')
    expect(fraseDe(foto(0, 0, { clase: 'herramienta', herramienta: { id: 'h', titulo: 'Leer el README' } }))).toBe('Leer el README')
    expect(fraseDe(foto(0, 0, { clase: 'fin', texto: '', estado: 'end_turn', ms: 49_000 }))).toBe('Terminó en 49 segundos')
    expect(fraseDe(foto(0, 0, { clase: 'fin', texto: '', estado: 'end_turn', ms: 125_000 }))).toBe('Terminó en 2 minutos')
    expect(fraseDe(foto(0, 0, { clase: 'fin', texto: '', estado: 'cancelled' }))).toBe('La paraste')
    expect(fraseDe(foto(0, 0, { texto: 'Hola' }))).toBe('Hola')
  })

  it('las marcas van donde pasan, con los pedidos como inicio de cada turno', () => {
    const p = { duracion: 10_000, fotogramas: [foto(0, 0, { clase: 'pedido', texto: 'x' }), foto(1, 2_500), foto(2, 5_000, { clase: 'relevo', texto: 'Sigue OpenRouter', estado: 'proveedor' }), foto(3, 10_000, { clase: 'recibo', texto: 'Pasa', estado: 'verificado' })] } as Pelicula
    expect(marcasDe(p)).toEqual([
      { pos: 0, foto: 0, clase: 'pedido', texto: 'x' },
      { pos: 0.5, foto: 2, clase: 'relevo', texto: 'Sigue OpenRouter', estado: 'proveedor' },
      { pos: 1, foto: 3, clase: 'recibo', texto: 'Pasa', estado: 'verificado' },
    ])
  })

  it('los ratos, como los diría una persona', () => {
    expect(duracionDicha(1_000)).toBe('un segundo')
    expect(duracionDicha(60_000)).toBe('un minuto')
    expect(duracionDicha(41 * 60_000)).toBe('41 minutos')
    expect(duracionDicha(3 * 3_600_000)).toBe('3 horas')
    expect(duracionDicha(72 * 3_600_000)).toBe('3 días')
  })

  it('el reloj', () => {
    expect(reloj(0)).toBe('0:00')
    expect(reloj(7_400)).toBe('0:07')
    expect(reloj(84_000)).toBe('1:24')
    expect(reloj(3_723_000)).toBe('1:02:03')
  })

  it('el cambio línea a línea, con lo lejano plegado', () => {
    const antes = ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'].join('\n')
    const despues = ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'OCHO', 'nueve', 'diez'].join('\n')
    expect(lineasDeCambio(antes, despues, 1)).toEqual([
      { tipo: 'pliegue', lineas: 6 },
      { tipo: 'igual', texto: 'siete', a: 7, n: 7 },
      { tipo: 'menos', texto: 'ocho', a: 8 },
      { tipo: 'mas', texto: 'OCHO', n: 8 },
      { tipo: 'igual', texto: 'nueve', a: 9, n: 9 },
      { tipo: 'pliegue', lineas: 1 },
    ])
    expect(lineasDeCambio(undefined, 'a\nb')).toEqual([{ tipo: 'mas', texto: 'a', n: 1 }, { tipo: 'mas', texto: 'b', n: 2 }])
    expect(lineasDeCambio('a\nb', 'a\nb')).toEqual([{ tipo: 'pliegue', lineas: 2 }])
  })

  it('la velocidad deja la película entera en medio minuto como mucho, con escalones redondos', () => {
    expect(velocidadPara(10_000)).toBe(1)
    expect(velocidadPara(60_000)).toBe(2)
    expect(velocidadPara(4 * 60_000)).toBe(8)
    expect(velocidadPara(10 * 3_600_000)).toBe(128)
  })

  it('quién trabajó: su icono, el viaje de uno a otro y dónde tocó cada fichero por primera vez', () => {
    expect(idDeProveedor('Claude · tu suscripción')).toBe('claude')
    expect(idDeProveedor('OpenRouter · tu clave')).toBe('clave:openrouter')
    expect(idDeProveedor('Esme')).toBe('esme')
    const c = (ruta: string) => ({ ruta, mas: 1, menos: 0, recortado: true })
    const f = [foto(0, 0), foto(1, 1, { cambios: [c('a')] }), foto(2, 2, { proveedor: 'OpenRouter', cambios: [c('b'), c('a')] }), foto(3, 3, { proveedor: 'OpenRouter' })]
    expect(viajeDe(f)).toEqual(['Claude', 'OpenRouter'])
    expect([...primeraVezDe(f)]).toEqual([['a', 1], ['b', 2]])
  })

  it('los momentos que se quedan con la sala: la espera larga, el cambio de manos, el recibo y lo aprendido', () => {
    const f = [
      foto(0, 0, { clase: 'pedido', texto: 'uno' }),
      foto(1, 1_000, { clase: 'recibo', texto: 'Falla una prueba.', estado: 'falla' }),
      foto(2, 21_000, { clase: 'pedido', texto: 'sigue', turno: 2 }),
      foto(3, 21_500, { clase: 'relevo', texto: 'A Claude no le quedaba sitio: sigue OpenRouter.', estado: 'proveedor', proveedor: 'OpenRouter', turno: 2 }),
      foto(4, 22_000, { proveedor: 'OpenRouter', turno: 2 }),
      foto(5, 23_000, { clase: 'aprendido', texto: 'Aprendí: el login usa JWT', proveedor: 'OpenRouter', turno: 2 }),
      foto(6, 43_000, { clase: 'pedido', texto: 'otra', proveedor: 'OpenRouter', turno: 3 }),
      foto(7, 44_000, { clase: 'relevo', texto: 'Sigue en otra conversación.', estado: 'contexto', proveedor: 'OpenRouter', turno: 3 }),
    ]
    const p = { fotogramas: f, cortes: [{ t: 1_000, ms: 41 * 60_000 }, { t: 23_000, ms: 90_000 }] }
    expect(momentoDe(p, 0)).toBeNull()
    expect(momentoDe(p, 1)).toEqual({ tipo: 'recibo', estado: 'falla', texto: 'Falla una prueba.' })
    expect(momentoDe(p, 2)).toEqual({ tipo: 'espera', ms: 41 * 60_000 })
    expect(momentoDe(p, 3)).toEqual({ tipo: 'relevo', de: 'Claude', a: 'OpenRouter', texto: 'A Claude no le quedaba sitio: sigue OpenRouter.' })
    expect(momentoDe(p, 4)).toBeNull()
    expect(momentoDe(p, 5)).toEqual({ tipo: 'aprendido', texto: 'el login usa JWT' })
    expect(momentoDe(p, 6)).toBeNull()   // una espera corta no se dice
    expect(momentoDe(p, 7)).toBeNull()   // seguir en otra conversación no es cambiar de manos
    expect(momentoDe(p, 99)).toBeNull()
    expect(momentoDe({ fotogramas: [foto(0, 0, { clase: 'recibo', texto: 'No había pruebas.', estado: 'sin-pruebas' })], cortes: [] }, 0)).toBeNull()
  })
})
