import { describe, expect, it } from 'vitest'
import {
  ajustesValidos, bajarNivel, ELECCIONES, FICHAS_POR_PUNTO, memoriaDeConfig, NIVELES, PERFILES, perfilDe, presupuestoMemoria,
  razonamientoDeConfig, subirNivel,
} from './niveles'

describe('el esfuerzo total: los niveles', () => {
  it('cada nivel mueve todas las piezas hacia arriba a la vez, y Normal deja el razonamiento al proveedor', () => {
    expect(ELECCIONES).toEqual(['auto', 'rapido', 'normal', 'a-fondo', 'maximo'])
    const orden = <T,>(xs: readonly T[]) => (x: T) => xs.indexOf(x)
    const pieza = <K extends 'futuros' | 'memoria' | 'fuentes'>(k: K) => NIVELES.map((n) => PERFILES[n][k])
    for (const k of ['futuros', 'memoria', 'fuentes'] as const) {
      const v = pieza(k)
      expect(v.every((x, i) => i === 0 || x >= v[i - 1])).toBe(true)
    }
    const comp = orden(['recibo', 'recomprobar', 'revision', 'adversaria'])
    expect(NIVELES.map((n) => comp(PERFILES[n].comprobacion))).toEqual([0, 1, 2, 3])
    expect(NIVELES.map((n) => PERFILES[n].razonamiento)).toEqual(['low', 'provider-default', 'xhigh', 'max'])
    expect(PERFILES.normal.partida).toBe('escalera')
    expect(subirNivel('normal')).toBe('a-fondo'); expect(subirNivel('maximo')).toBeNull()
    expect(bajarNivel('normal')).toBe('rapido'); expect(bajarNivel('rapido')).toBeNull()
  })

  it('lo que cambias a mano se valida pieza a pieza: lo que no se entiende se ignora y el resto queda', () => {
    expect(ajustesValidos({ razonamiento: 'high', futuros: 2, memoria: 0, fuentes: 40, partida: 'barato' }))
      .toEqual({ razonamiento: 'high', futuros: 2, memoria: 0, fuentes: 40, partida: 'barato' })
    expect(ajustesValidos({ razonamiento: 'ultra', futuros: 9, memoria: -1, fuentes: 1.5, siFalla: 'rezar', comprobacion: 'revision' }))
      .toEqual({ comprobacion: 'revision' })
    expect(ajustesValidos('basura')).toEqual({})
    expect(ajustesValidos([1, 2])).toEqual({})
    const p = perfilDe('a-fondo', { futuros: 1, nivel: 'rapido' })
    expect(p.nivel).toBe('a-fondo')   // un ajuste no cambia de nivel
    expect(p.futuros).toBe(1)
    expect(p.razonamiento).toBe('xhigh')
  })

  it('el razonamiento de una tarea: el fijado a mano manda sobre el de su nivel; sin nivel, ninguno', () => {
    expect(razonamientoDeConfig(undefined)).toBeNull()
    expect(razonamientoDeConfig({ model: 'opus' })).toBeNull()
    expect(razonamientoDeConfig({ esfuerzo: 'maximo' })).toBe('max')
    expect(razonamientoDeConfig({ esfuerzo: 'maximo', razonamiento: 'low' })).toBe('low')
    expect(razonamientoDeConfig({ esfuerzo: 'turbo', razonamiento: 'ultra' })).toBeNull()
  })

  it('la memoria: Normal y sin nivel piden lo de siempre; 0 no pide nada; lo demás, en fichas', () => {
    expect(presupuestoMemoria(undefined)).toBe(0)
    expect(presupuestoMemoria(PERFILES.normal.memoria)).toBe(0)
    expect(presupuestoMemoria(0)).toBeNull()
    expect(presupuestoMemoria(PERFILES.maximo.memoria)).toBe(PERFILES.maximo.memoria * FICHAS_POR_PUNTO)
    expect(presupuestoMemoria(PERFILES.rapido.memoria)).toBeLessThan(presupuestoMemoria(PERFILES['a-fondo'].memoria)!)
    expect(memoriaDeConfig({ esfuerzo: 'rapido' })).toBe(PERFILES.rapido.memoria)
    expect(memoriaDeConfig({ esfuerzo: 'rapido', memoria: '0' })).toBe(0)
    expect(memoriaDeConfig({ esfuerzo: 'rapido', memoria: '99' })).toBe(PERFILES.rapido.memoria)
    expect(memoriaDeConfig({})).toBeUndefined()
  })
})
