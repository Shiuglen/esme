// La película de una tarea: de los eventos guardados a los fotogramas que se arrastran en la hoja.
import { describe, expect, it } from 'vitest'
import { contarCambio, DENSIDAD, MAX_FOTOGRAMAS, peliculaDe, SILENCIO_PELICULA_MS } from './pelicula'
import type { EventoGuardado } from './taller'

const T0 = Date.UTC(2026, 10, 13, 9, 0, 0)
let reloj = T0
const en = (ms: number, e: EventoGuardado): EventoGuardado => { reloj += ms; return { ...e, ts: reloj } as EventoGuardado }
const desde = () => { reloj = T0 }

describe('peliculaDe', () => {
  it('cuenta la tarea en fotogramas: pedido, recuerdo, lo que dijo (en uno), la herramienta (en uno) y el fin', () => {
    desde()
    const p = peliculaDe([
      en(0, { tipo: 'usuario', texto: 'Arregla el login' }),
      en(100, { tipo: 'herencia', tokens: 900, recuerdos: 3, primero: { texto: 'el login usa JWT', cuando: '2026-11-01', fuente: 'tarea «Auth»' } }),
      en(400, { tipo: 'texto', texto: 'Voy a ' }),
      en(50, { tipo: 'texto', texto: 'mirar el fichero.' }),
      en(300, { tipo: 'herramienta', id: 'h1', titulo: 'Editar src/login.ts', clase: 'edit', estado: 'pending', rutas: ['src/login.ts'] }),
      en(900, { tipo: 'herramienta', id: 'h1', estado: 'completed', diff: [{ ruta: 'src/login.ts', antes: 'a\nb\nc', despues: 'a\nB\nc\nd' }] }),
      en(200, { tipo: 'fin', motivo: 'end_turn', ms: 1950 }),
    ], 'Claude')
    expect(p.fotogramas.map((f) => f.clase)).toEqual(['pedido', 'recuerdo', 'dijo', 'herramienta', 'fin'])
    expect(p.fotogramas[2]!.texto).toBe('Voy a mirar el fichero.')
    const h = p.fotogramas[3]!
    expect(h.t).toBe(850)   // cuando empezó, no cuando acabó
    expect(h.herramienta).toMatchObject({ id: 'h1', estado: 'completed', clase: 'edit', rutas: ['src/login.ts'] })
    expect(h.cambios).toEqual([{ ruta: 'src/login.ts', mas: 2, menos: 1, antes: 'a\nb\nc', despues: 'a\nB\nc\nd', recortado: false }])
    expect(p.fotogramas[4]).toMatchObject({ estado: 'end_turn', ms: 1950 })
    expect(p.ficheros).toEqual([{ ruta: 'src/login.ts', veces: 1, mas: 2, menos: 1 }])
    expect(p.duracion).toBe(1950)
    expect(p.conHoras).toBe(true)
    expect(p.turnos).toBe(1)
  })

  it('recorta los silencios: la noche entre dos pedidos dura 20 s en la película y queda apuntada', () => {
    desde()
    const noche = 9 * 3_600_000
    const p = peliculaDe([
      en(0, { tipo: 'usuario', texto: 'uno' }),
      en(1_000, { tipo: 'texto', texto: 'hecho' }),
      en(noche, { tipo: 'usuario', texto: 'dos' }),
      en(1_000, { tipo: 'texto', texto: 'hecho otra vez' }),
    ], 'Claude')
    expect(p.cortes).toEqual([{ t: 1_000, ms: noche }])
    expect(p.fotogramas.map((f) => f.t)).toEqual([0, 1_000, 1_000 + SILENCIO_PELICULA_MS, 2_000 + SILENCIO_PELICULA_MS])
    expect(p.fotogramas.map((f) => f.turno)).toEqual([1, 1, 2, 2])
    expect(p.duracion).toBe(2_000 + SILENCIO_PELICULA_MS)
  })

  it('el relevo a otro proveedor cambia quién trabaja desde ese fotograma', () => {
    desde()
    const p = peliculaDe([
      en(0, { tipo: 'usuario', texto: 'sigue' }),
      en(10, { tipo: 'texto', texto: 'antes' }),
      en(10, { tipo: 'relevo-proveedor', de: 'Claude', a: 'OpenRouter', texto: 'A Claude no le quedaba sitio: sigue OpenRouter.' }),
      en(10, { tipo: 'texto', texto: 'después' }),
    ], 'Claude')
    expect(p.fotogramas.map((f) => [f.clase, f.proveedor])).toEqual([['pedido', 'Claude'], ['dijo', 'Claude'], ['relevo', 'OpenRouter'], ['dijo', 'OpenRouter']])
    expect(p.fotogramas[2]!.estado).toBe('proveedor')
  })

  it('las fichas van acumuladas como en el Taller: nuevas y releídas por separado, sin saltos imposibles', () => {
    desde()
    const p = peliculaDe([
      en(0, { tipo: 'usuario', texto: 'x' }),
      en(10, { tipo: 'contexto', usado: 1000, total: 200_000, coste: { cantidad: 0.01, moneda: 'USD' } }),
      en(10, { tipo: 'uso', entrada: 100, salida: 50, cacheLectura: 1_000, modo: 'acumulado' }),
      en(10, { tipo: 'texto', texto: 'uno' }),
      en(10, { tipo: 'uso', entrada: 160, salida: 90, cacheLectura: 3_000, modo: 'acumulado' }),
      en(10, { tipo: 'contexto', usado: 2000, total: 200_000, coste: { cantidad: 0.03, moneda: 'USD' } }),
      en(10, { tipo: 'uso', entrada: 9_000_000, salida: 90, cacheLectura: 3_000, modo: 'acumulado' }),   // imposible: no cuenta
    ], 'Claude')
    expect(p.fichas).toEqual({ nuevas: 160 + 90, releidas: 3_000 })
    expect(p.fotogramas[0]!.fichas).toEqual({ nuevas: 150, releidas: 1_000 })   // el pedido se sella con lo que vino antes de lo siguiente
    expect(p.fotogramas[1]!.fichas).toEqual({ nuevas: 250, releidas: 3_000 })
    expect(p.fotogramas[1]!.coste).toBe(0.03)
    expect(p.coste).toEqual({ cantidad: 0.03, moneda: 'USD' })
  })

  it('las marcas que cuentan la historia: aprendido, permiso, subida de modelo, recibo, retomada y fallo', () => {
    desde()
    const p = peliculaDe([
      en(0, { tipo: 'usuario', texto: 'x' }),
      en(1, { tipo: 'escalera', accion: 'subir', modelo: 'sonnet', texto: 'Sube a Sonnet: la comprobación falló.' }),
      en(1, { tipo: 'permiso', titulo: 'Ejecutar npm test', concedido: true, ms: 4000 }),
      en(1, { tipo: 'recibo', estado: 'verificado', frase: 'Las pruebas pasan.' }),
      en(1, { tipo: 'aprendido', id: 'm1', texto: 'el login usa JWT', nuevo: true }),
      en(1, { tipo: 'retomada', por: 'apagado', texto: 'Sigue donde iba.' }),
      en(1, { tipo: 'fallo', mensaje: 'Se cayó la red' }),
    ], 'Claude')
    expect(p.fotogramas.map((f) => [f.clase, f.estado ?? null])).toEqual([
      ['pedido', null], ['modelo', 'subir'], ['permiso', 'concedido'], ['recibo', 'verificado'], ['aprendido', null], ['retomada', 'apagado'], ['fallo', null],
    ])
    expect(p.fotogramas[4]!.texto).toBe('Aprendí: el login usa JWT')
  })

  it('sin horas (tareas de antes), cada paso dura un segundo', () => {
    const p = peliculaDe([{ tipo: 'usuario', texto: 'x' }, { tipo: 'texto', texto: 'y' }, { tipo: 'fin', motivo: 'end_turn', ms: 5 }], 'Claude')
    expect(p.conHoras).toBe(false)
    expect(p.fotogramas.map((f) => f.t)).toEqual([0, 1000, 2000])
    expect(p.duracion).toBe(3000)
  })

  it('una tarea enorme cabe: 800 fotogramas como mucho y los que cuentan la historia no se tiran', () => {
    desde()
    const ev: EventoGuardado[] = [en(0, { tipo: 'usuario', texto: 'grande' })]
    for (let k = 0; k < 3000; k++) {
      ev.push(en(5, { tipo: 'herramienta', id: `l${k}`, titulo: `Leer f${k}`, clase: 'read', estado: 'completed' }))
      if (k % 500 === 0) ev.push(en(5, { tipo: 'herramienta', id: `e${k}`, titulo: `Editar f${k}`, clase: 'edit', estado: 'completed', diff: [{ ruta: `f${k}`, despues: 'x' }] }))
    }
    ev.push(en(5, { tipo: 'recibo', estado: 'falla', frase: 'Falla una prueba.' }))
    const p = peliculaDe(ev, 'Claude')
    expect(p.fotogramas.length).toBe(MAX_FOTOGRAMAS)
    expect(p.omitidos).toBe(1 + 3000 + 6 + 1 - MAX_FOTOGRAMAS)
    expect(p.fotogramas.filter((f) => f.cambios).length).toBe(6)
    expect(p.fotogramas[0]!.clase).toBe('pedido')
    expect(p.fotogramas.at(-1)!.clase).toBe('recibo')
    expect(p.fotogramas.map((f) => f.n)).toEqual(p.fotogramas.map((_, i) => i))
    expect(p.densidad).toHaveLength(DENSIDAD)
    expect(p.densidad.reduce((a, b) => a + b, 0)).toBe(ev.length)
  })

  it('los ficheros enormes viajan recortados y avisan', () => {
    desde()
    const largo = 'x'.repeat(20_000)
    const p = peliculaDe([en(0, { tipo: 'herramienta', id: 'w', titulo: 'Escribir', clase: 'edit', diff: [{ ruta: 'grande.txt', despues: largo }] })], 'Claude')
    const c = p.fotogramas[0]!.cambios![0]!
    expect(c.recortado).toBe(true)
    expect(c.despues!.length).toBeLessThan(largo.length)
  })
})

describe('contarCambio', () => {
  it('cuenta líneas que entran y salen', () => {
    expect(contarCambio('a\nb', 'a\nb')).toEqual({ mas: 0, menos: 0 })
    expect(contarCambio(undefined, 'a\nb')).toEqual({ mas: 2, menos: 0 })
    expect(contarCambio('a\nb\nc', 'a\nc')).toEqual({ mas: 0, menos: 1 })
    expect(contarCambio('a\na', 'a')).toEqual({ mas: 0, menos: 1 })
  })
})
