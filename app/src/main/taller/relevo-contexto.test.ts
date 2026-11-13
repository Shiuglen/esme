import { describe, expect, it } from 'vitest'
import { avisoDeRelevo, decidirRelevo, BASE, FRIA_VECES, GRANDE, NOTA, OPCION_RELEVO } from './relevo-contexto'

// Las cifras están hechas a mano. Con la mochila justa: base 20.000, nota 2.500, suelo 22.500.
const justa = { base: 20_000, llamadasPorTurno: 10 }

describe('decidirRelevo', () => {
  it('con la caché viva, una conversación grande se releva: seguir cuesta releerla en cada llamada', () => {
    const d = decidirRelevo({ ...justa, contexto: 200_000, pausaMin: 2 })
    // seguir: 0,1 × 200.000 × 10 = 200.000
    // relevando: 1,25 × 22.500 + 0,1 × 22.500 × 9 + 0,15 × 177.500 × (1,25 + 0,1 × 9 / 2) = 28.125 + 20.250 + 45.262,5
    expect(d).toEqual({ relevar: true, por: 'grande', seguir: 200_000, relevando: 93_638 })
  })

  it('con la caché viva, una conversación mediana no se toca aunque saliera a cuenta: lo que sabe vale más', () => {
    const d = decidirRelevo({ ...justa, contexto: GRANDE - 1, pausaMin: 2 })
    expect(d.relevar).toBe(false)
    expect(d.seguir - d.relevando).toBeGreaterThan(0.3 * d.seguir)   // el coste decía que sí: la guarda es la del tamaño
    expect(decidirRelevo({ ...justa, contexto: GRANDE, pausaMin: 2 }).relevar).toBe(true)
  })

  it('con la caché caducada, retomar es volver a escribir la conversación entera: se releva mucho antes', () => {
    const d = decidirRelevo({ ...justa, contexto: 70_000, pausaMin: 6 })
    // seguir: 1,25 × 70.000 + 0,1 × 70.000 × 9 = 150.500
    // relevando: 28.125 + 20.250 + 0,15 × 47.500 × 1,7 = 60.487,5
    expect(d).toEqual({ relevar: true, por: 'fria', seguir: 150_500, relevando: 60_488 })
    // la misma conversación, retomada a los 4 minutos, sigue caliente y no llega a grande
    expect(decidirRelevo({ ...justa, contexto: 70_000, pausaMin: 4 })).toMatchObject({ relevar: false, por: null, seguir: 70_000 })
  })

  it('con la caché caducada tampoco se suelta una conversación pequeña', () => {
    const suelo = 20_000 + NOTA
    expect(decidirRelevo({ ...justa, contexto: FRIA_VECES * suelo - 1, pausaMin: 600 }).relevar).toBe(false)
    expect(decidirRelevo({ ...justa, contexto: FRIA_VECES * suelo, pausaMin: 600 }).relevar).toBe(true)
  })

  it('un motor que escribe en la caché de una hora no está frío a los diez minutos, y sus escrituras pesan el doble', () => {
    expect(decidirRelevo({ ...justa, contexto: 100_000, pausaMin: 10, cacheMin: 60 }).relevar).toBe(false)
    const d = decidirRelevo({ ...justa, contexto: 100_000, pausaMin: 61, cacheMin: 60 })
    // seguir: 2 × 100.000 + 0,1 × 100.000 × 9 = 290.000
    // relevando: 2 × 22.500 + 20.250 + 0,15 × 77.500 × (2 + 0,45) = 45.000 + 20.250 + 28.481,25
    expect(d).toEqual({ relevar: true, por: 'fria', seguir: 290_000, relevando: 93_731 })
  })

  it('con otro modelo la caché está fría aunque no haya pausa: es de cada modelo', () => {
    // medido el 12-nov: retomar con Sonnet la conversación de Haiku, sin pausa, escribió en caché sus 101.021 fichas enteras
    const d = decidirRelevo({ ...justa, contexto: 100_000, pausaMin: 0, cacheMin: 60, fria: true })
    expect(d).toEqual({ relevar: true, por: 'fria', seguir: 290_000, relevando: 93_731 })
    expect(decidirRelevo({ ...justa, contexto: 40_000, pausaMin: 0, cacheMin: 60, fria: true }).relevar).toBe(false)
    // y decir que no está fría manda sobre la pausa
    expect(decidirRelevo({ ...justa, contexto: 100_000, pausaMin: 61, cacheMin: 60, fria: false }).relevar).toBe(false)
  })

  it('con una mochila pesada, relevar una conversación de 150.000 no ahorra: no se releva', () => {
    const d = decidirRelevo({ base: 61_384, llamadasPorTurno: 10, contexto: 150_000, pausaMin: 1 })
    // suelo 63.884. seguir: 150.000. relevando: 79.855 + 57.495,6 + 0,15 × 86.116 × 1,7 = 159.310
    expect(d).toEqual({ relevar: false, por: null, seguir: 150_000, relevando: 159_310 })
    // y a 300.000 sí: 300.000 contra 79.855 + 57.495,6 + 0,15 × 236.116 × 1,7 = 197.560
    expect(decidirRelevo({ base: 61_384, llamadasPorTurno: 10, contexto: 300_000, pausaMin: 1 })).toMatchObject({ relevar: true, relevando: 197_560 })
  })

  it('cuantas más llamadas hace la tarea por turno, más pesa releer; la media se acota entre 2 y 40', () => {
    const pocas = decidirRelevo({ base: 20_000, contexto: 200_000, pausaMin: 1, llamadasPorTurno: 2 })
    // seguir: 0,1 × 200.000 × 2 = 40.000. relevando: 28.125 + 2.250 + 0,15 × 177.500 × 1,3 = 64.987,5: no sale a cuenta
    expect(pocas).toEqual({ relevar: false, por: null, seguir: 40_000, relevando: 64_988 })
    expect(decidirRelevo({ base: 20_000, contexto: 200_000, pausaMin: 1, llamadasPorTurno: 0.2 }).seguir).toBe(40_000)
    expect(decidirRelevo({ base: 20_000, contexto: 200_000, pausaMin: 1, llamadasPorTurno: 500 }).seguir).toBe(800_000)
  })

  it('sin base ni media, supone la mochila justa y diez llamadas; sin contexto, no releva', () => {
    expect(decidirRelevo({ contexto: 200_000, pausaMin: 2 })).toEqual(decidirRelevo({ base: BASE, llamadasPorTurno: 10, contexto: 200_000, pausaMin: 2 }))
    expect(decidirRelevo({ contexto: 0, pausaMin: 999 }).relevar).toBe(false)
    expect(decidirRelevo({ contexto: Number.NaN, pausaMin: 999 }).relevar).toBe(false)
  })
})

describe('lo que lee la persona', () => {
  it('dice qué pasó y por qué, con la cifra', () => {
    expect(avisoDeRelevo('grande', 182_340, 2)).toContain('ya pesaba 182.340 fichas')
    expect(avisoDeRelevo('fria', 95_000, 185)).toContain('llevabas 3 h sin tocar esta tarea')
    expect(avisoDeRelevo('fria', 95_000, 185)).toContain('95.000 fichas')
    expect(avisoDeRelevo('fria', 1_500, 7)).toContain('7 min')
    expect(avisoDeRelevo('fria', 1_500, 7)).toContain('1.500 fichas')
    expect(avisoDeRelevo('grande', 1, 1)).toContain('sigue en la copia')
  })
  it('la opción ofrece los dos caminos y el automático va primero', () => {
    expect(OPCION_RELEVO.valores.map((v) => v.id)).toEqual(['auto', 'nunca'])
  })
})
