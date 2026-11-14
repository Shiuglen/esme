import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { cabeceraDe, filasDeLaHoja, hayPelicula, reciboDe } from './hoja'
import type { Bloque } from './leer-documento'

const pedido = (c: string): Bloque => ({ tipo: 'pedido', clave: c, texto: c })
const escrito = (c: string): Bloque => ({ tipo: 'escrito', clave: c, texto: c })
const recuerdo = (c: string): Bloque => ({ tipo: 'recuerdo', clave: c, recuerdos: 2 })
const aprendido = (c: string): Bloque => ({ tipo: 'aprendido', clave: c, id: c, texto: c, nuevo: true, deshecho: false })
const nota = (c: string): Bloque => ({ tipo: 'nota', clave: c, texto: c })
const forma = (fs: ReturnType<typeof filasDeLaHoja>) => fs.map((f) => [f.principal?.clave ?? null, f.antes.map((b) => b.clave), f.despues.map((b) => b.clave)])

describe('la hoja: la memoria va al margen, junto a lo que toca', () => {
  it('lo que recordó va junto a lo que contestó con ello; lo que aprendió, junto a lo último', () => {
    expect(forma(filasDeLaHoja([pedido('p'), recuerdo('m'), escrito('e'), nota('fin'), aprendido('a')]))).toEqual([
      ['p', [], []], ['e', ['m'], []], ['fin', [], ['a']],
    ])
  })
  it('varios turnos: cada recuerdo con su respuesta', () => {
    expect(forma(filasDeLaHoja([pedido('p1'), recuerdo('m1'), escrito('e1'), pedido('p2'), recuerdo('m2'), escrito('e2'), aprendido('a')]))).toEqual([
      ['p1', [], []], ['e1', ['m1'], []], ['p2', [], []], ['e2', ['m2'], ['a']],
    ])
  })
  it('sin nada más en la hoja, la memoria sale sola', () => {
    expect(forma(filasDeLaHoja([recuerdo('m')]))).toEqual([[null, ['m'], []]])
    expect(filasDeLaHoja([])).toEqual([])
  })
})

const t = (o: Partial<TareaTaller>): TareaTaller => ({ id: 'x', titulo: 'x', texto: '', motor: 'claude-code', motorNombre: 'Claude Code', carpeta: null, estado: 'lista', copia: null, inicio: 0, turnos: 1, ...o } as TareaTaller)

describe('la cabecera de la hoja dice lo mismo que la barra', () => {
  it('lo que te necesita dice por qué; lo que trabaja, que trabaja; lo que espera tu revisión, eso', () => {
    expect(cabeceraDe(t({ estado: 'esperando' }))).toEqual({ estado: 'Te necesita', motivo: 'pide tu permiso', tono: 'atencion' })
    expect(cabeceraDe(t({ estado: 'error' }))).toEqual({ estado: 'Te necesita', motivo: 'no pudo seguir', tono: 'peligro' })
    expect(cabeceraDe(t({ estado: 'trabajando' }))).toEqual({ estado: 'Trabajando', tono: 'acento' })
    expect(cabeceraDe(t({ cambios: { ficheros: 2 } as TareaTaller['cambios'], copia: { destino: '/x' } as TareaTaller['copia'] }))).toEqual({ estado: 'Para revisar', tono: 'atencion' })
  })
  it('lo que se cortó a medias te necesita y lo dice; lo que paraste tú sigue siendo «Parada»', () => {
    expect(cabeceraDe(t({ estado: 'parada', cortada: { cuando: 1, por: 'cierre', caidas: 0 } }))).toEqual({ estado: 'Te necesita', motivo: 'se cortó a medias', tono: 'atencion' })
    expect(cabeceraDe(t({ estado: 'parada' }))).toEqual({ estado: 'Parada', tono: 'neutro' })
  })
  it('lo que ya no pide nada: aplicada, terminada o parada', () => {
    expect(cabeceraDe(t({ cambios: { ficheros: 2 } as TareaTaller['cambios'], aplicada: { cuando: 1, modo: 'carpeta', ficheros: 2 } as TareaTaller['aplicada'] })).estado).toBe('Aplicada')
    expect(cabeceraDe(t({})).estado).toBe('Terminada')
    expect(cabeceraDe(t({ estado: 'parada' })).estado).toBe('Parada')
  })
})

describe('el recibo: el plan mientras trabaja y, al acabar, el plan frente a lo que pasó', () => {
  const plan = { frase: 'Haiku con tu suscripción de Claude · 1–3 min · dentro de tu plan · se comprueba con npm test' } as TareaTaller['plan']
  const contraste = (cumplio: boolean) => ({ frase: 'Tardó 1 min (calculé 1–3 min). Lo hizo Haiku, como estaba previsto, y pasó npm test.', comprobacion: { cumplio } }) as TareaTaller['contraste']
  it('mientras trabaja, el plan con que empezó', () => {
    expect(reciboDe(t({ estado: 'trabajando', plan }))).toEqual({ titulo: 'El plan', frase: plan!.frase, tono: 'neutro' })
  })
  it('al acabar, el contraste: en verde si se comprobó como se dijo; si no, pide tu atención', () => {
    expect(reciboDe(t({ plan, contraste: contraste(true) }))).toEqual({ titulo: 'El recibo', frase: contraste(true)!.frase, tono: 'exito' })
    expect(reciboDe(t({ plan, contraste: contraste(false) }))?.tono).toBe('atencion')
  })
  it('sin plan no hay nada que decir; acabada sin contraste, tampoco (el plan ya no vale como recibo)', () => {
    expect(reciboDe(t({ estado: 'trabajando' }))).toBeNull()
    expect(reciboDe(t({ plan }))).toBeNull()
  })
})

describe('la hoja: «Ver cómo lo hizo»', () => {
  it('solo se ofrece cuando hay algo que ver: un turno hecho o pasos en la línea', () => {
    expect(hayPelicula({ turnos: 0 }, undefined)).toBe(false)
    expect(hayPelicula({ turnos: 0 }, 0)).toBe(false)
    expect(hayPelicula({ turnos: 0 }, 3)).toBe(true)     // el primer turno, mientras trabaja
    expect(hayPelicula({ turnos: 2 }, undefined)).toBe(true)
  })
})
