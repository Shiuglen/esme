import { describe, expect, it } from 'vitest'
import { comprobarObjetivo, huellaDe, Rastro, verificarCadena } from './rastro'
import type { ElementoFoto } from './tipos'

const els: ElementoFoto[] = [
  { ref: 'e1', pid: 1, rol: 'button', nombre: 'Pagar 20 €', estados: ['desactivado'] },
  { ref: 'e2', pid: 2, rol: 'checkbox', nombre: 'Acepto las condiciones', estados: ['marcado'] },
]
const pagina = { url: 'https://tienda.ejemplo/gracias?id=7', elementos: els, texto: 'Gracias por tu pedido\nNúmero 7' }
const paso = (r: Rastro, ok = true) => r.anotar({ op: 'clic', ref: 'e1', linea: 'clic en e1', url: 'https://x/', antes: 'a', despues: 'b', ok, comprobada: ok })

describe('comprobar_pagina: un objetivo, mirado a máquina', () => {
  it('contiene un texto (sin mirar mayúsculas ni tildes)', () => {
    expect(comprobarObjetivo({ contiene: 'gracias POR tu pedido' }, pagina).pasa).toBe(true)
    expect(comprobarObjetivo({ contiene: 'numero 7' }, pagina).pasa).toBe(true)
    expect(comprobarObjetivo({ contiene: 'Error' }, pagina)).toMatchObject({ pasa: false, detalle: 'contiene «Error»: no' })
  })
  it('está en una dirección', () => {
    expect(comprobarObjetivo({ url: '/gracias' }, pagina).pasa).toBe(true)
    expect(comprobarObjetivo({ url: '/carrito' }, pagina).detalle).toContain('no (está en https://tienda.ejemplo/gracias?id=7)')
  })
  it('tiene un elemento, por rol (en inglés o en español), nombre y estado', () => {
    expect(comprobarObjetivo({ elemento: { rol: 'casilla', nombre: 'acepto', estado: 'marcado' } }, pagina)).toMatchObject({ pasa: true, detalle: expect.stringContaining('sí (e2)') })
    expect(comprobarObjetivo({ elemento: { rol: 'button', nombre: 'Pagar' } }, pagina).pasa).toBe(true)
    expect(comprobarObjetivo({ elemento: { rol: 'enlace', nombre: 'Pagar' } }, pagina).pasa).toBe(false)
    expect(comprobarObjetivo({ elemento: { nombre: 'Acepto', estado: 'sin marcar' } }, pagina).pasa).toBe(false)
  })
  it('todos los criterios a la vez; y un objetivo vacío no pasa nunca', () => {
    expect(comprobarObjetivo({ contiene: 'Gracias', url: '/carrito' }, pagina).pasa).toBe(false)
    expect(comprobarObjetivo({ contiene: 'Gracias', url: '/gracias' }, pagina).pasa).toBe(true)
    expect(comprobarObjetivo({}, pagina).pasa).toBe(false)
    expect(comprobarObjetivo({ contiene: '  ' }, pagina).pasa).toBe(false)
  })
})

describe('el rastro encadenado y su recibo', () => {
  it('la cadena entera se verifica; quitar o tocar un paso la rompe', () => {
    const r = new Rastro(() => 1000)
    paso(r); paso(r); paso(r)
    expect(verificarCadena(r.pasos)).toEqual({ ok: true })
    const tocado = r.pasos.map((p) => ({ ...p }))
    tocado[1].linea = 'clic en e9'
    expect(verificarCadena(tocado)).toEqual({ ok: false, roto: 2 })
    const sinUno = [r.pasos[0], r.pasos[2]]
    expect(verificarCadena(sinUno).ok).toBe(false)
    const reencadenado = r.pasos.map((p) => ({ ...p }))
    reencadenado[2].previa = reencadenado[0].huella
    expect(verificarCadena(reencadenado)).toEqual({ ok: false, roto: 3 })
  })

  it('retocar un paso y rehacer su huella no basta: el siguiente ya no casa', () => {
    const r = new Rastro(() => 1000)
    paso(r); paso(r); paso(r)
    const t = r.pasos.map((p) => ({ ...p }))
    const { huella: _h, ...resto } = { ...t[1], linea: 'clic en e9' }
    t[1] = { ...resto, huella: huellaDe(resto) }
    expect(verificarCadena(t)).toEqual({ ok: false, roto: 3 })
  })

  it('sin objetivos comprobados es «sin-pruebas», aunque todo saliera', () => {
    const r = new Rastro(); paso(r); paso(r)
    expect(r.recibo()).toMatchObject({ estado: 'sin-pruebas', acciones: 2, comprobadas: 2, objetivos: { pasaron: 0, total: 0 } })
  })

  it('cada objetivo vale por su última comprobación', () => {
    const r = new Rastro(); paso(r); paso(r, false)
    r.comprobado({ contiene: 'Gracias' }, { pasa: false, detalle: 'no' }, 'https://x/', null)
    expect(r.recibo().estado).toBe('falla')
    r.comprobado({ contiene: 'Gracias' }, { pasa: true, detalle: 'sí' }, 'https://x/', null)
    const rec = r.recibo()
    expect(rec).toMatchObject({ estado: 'verificado', acciones: 2, comprobadas: 1, objetivos: { pasaron: 1, total: 1 } })
    expect(rec.frase).toBe('2 acciones en el navegador, 1 comprobadas; objetivos: 1 de 1 pasaron.')
    r.comprobado({ url: '/gracias' }, { pasa: false, detalle: 'no' }, 'https://x/', null)
    expect(r.recibo()).toMatchObject({ estado: 'falla', objetivos: { pasaron: 1, total: 2 } })
  })

  it('un rastro roto no da un recibo bueno', () => {
    const r = new Rastro(); paso(r)
    r.comprobado({ contiene: 'a' }, { pasa: true, detalle: 'sí' }, 'https://x/', null)
    r.pasos[0].ok = false
    expect(r.recibo()).toMatchObject({ estado: 'falla', cadena: { ok: false } })
  })
})
