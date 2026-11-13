import { describe, expect, it } from 'vitest'
import { imagenFalsa, juezFalso, png, veredicto } from './falsos-prueba'
import { comprobarImagenes, imagenComprobada } from './imagen'
import type { ModeloMedio } from './matriz'

const info: ModeloMedio = { proveedor: 'openai', modelo: 'gpt-image-1-mini', tipo: 'imagen', nombre: 'mini', precio: { usd: 0.011, por: 'imagen' } }
const PEDIDO = 'Un cartel con el texto «ABIERTO» y tres gatos'
const juez = (cumple: boolean) => ({ modelo: juezFalso(veredicto(() => cumple)).modelo, nombre: 'anthropic · juez', precio: { entrada: 1, salida: 5 } })

describe('la imagen con su prueba', () => {
  it('verificado: llegan las pedidas, con su medida, y el juez de otro proveedor ve todo', async () => {
    const g = imagenFalsa([png(1024, 1024), png(1024, 1024)])
    const r = await imagenComprobada({ modelo: g.modelo, info, pedido: PEDIDO, opciones: { tamano: '1024x1024', cantidad: 2 }, juez: juez(true) })
    expect(g.pedidos[0]).toMatchObject({ n: 2, size: '1024x1024' })
    expect(r.imagenes.map((x) => x.formato)).toEqual(['png', 'png'])
    expect(r.recibo.estado).toBe('verificado')
    expect(r.recibo.comprobaciones.map((c) => c.que)).toEqual(['Imagen 1: formato y medida', 'Imagen 1: lo pedido', 'Imagen 2: formato y medida', 'Imagen 2: lo pedido'])
    expect(r.recibo.coste).toEqual({ estimado: 0.022, generar: 0.022, comprobar: 0.004 })   // 2 × (1000 × 1 + 200 × 5) / 1e6
    expect(r.recibo.generador).toBe('openai · gpt-image-1-mini')
  })
  it('el juez que rechaza deja la imagen en falla', async () => {
    const r = await imagenComprobada({ modelo: imagenFalsa([png(1024, 1024)]).modelo, info, pedido: PEDIDO, juez: juez(false) })
    expect(r.recibo.estado).toBe('falla')
    expect(r.recibo.frase).toMatch(/no se cumple: punto 1/)
  })
  it('falla por la medida aunque el juez la dé por buena, y por llegar menos de las pedidas', async () => {
    const r = await imagenComprobada({ modelo: imagenFalsa([png(1024, 1024)]).modelo, info, pedido: PEDIDO, opciones: { proporcion: '16:9', cantidad: 2 }, juez: juez(true) })
    expect(r.recibo.estado).toBe('falla')
    expect(r.recibo.comprobaciones.find((c) => c.que === 'Cantidad')).toMatchObject({ ok: false })
    expect(r.recibo.comprobaciones.find((c) => c.que.includes('medida'))).toMatchObject({ ok: false })
  })
  it('sin juez, sin-pruebas aunque lo mecánico pase', async () => {
    const r = await comprobarImagenes({ imagenes: [png(512, 512)], pedido: PEDIDO, juez: null })
    expect(r.recibo.estado).toBe('sin-pruebas')
    expect(r.recibo.frase).toMatch(/otro proveedor/)
  })
  it('un juez que se salta lo obligatorio no da veredicto: sin-pruebas, nunca verificado', async () => {
    const j = juezFalso(() => JSON.stringify({ puntos: [{ punto: 'bonita', cumple: true }] }))
    const r = await comprobarImagenes({ imagenes: [png(512, 512)], pedido: PEDIDO, juez: { modelo: j.modelo, nombre: 'j' } })
    expect(r.recibo.estado).toBe('sin-pruebas')
    expect(r.recibo.frase).toMatch(/se saltó 2 puntos obligatorios/)
  })
  it('lo que no es imagen no llega al juez', async () => {
    const j = juezFalso(veredicto(() => true))
    const r = await comprobarImagenes({ imagenes: [new TextEncoder().encode('<html>')], pedido: PEDIDO, juez: { modelo: j.modelo, nombre: 'j' } })
    expect(r.recibo.estado).toBe('falla')
    expect(j.vistas).toHaveLength(0)
  })
})
