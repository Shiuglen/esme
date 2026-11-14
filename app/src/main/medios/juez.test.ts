import { describe, expect, it } from 'vitest'
import { juezFalso, png, veredicto } from './falsos-prueba'
import { juzgar, juzgarImagen, leerVeredicto, promptJuez } from './juez'
import { puntosDe } from './lista'

const PEDIDO = 'Un cartel con el texto «ABIERTO» y dos gatos'
const obligatorios = puntosDe(PEDIDO)

describe('el juez de la imagen', () => {
  it('ve la imagen y contesta todos los puntos obligatorios: cumple', async () => {
    const j = juezFalso(veredicto(() => true, [{ punto: 'es un cartel', cumple: true }]))
    const r = await juzgarImagen({ modelo: j.modelo, imagen: png(10, 10), mediaType: 'image/png', pedido: PEDIDO, obligatorios })
    expect(j.vistas[0].conImagen).toBe(true)
    expect(j.vistas[0].prompt).toMatch(/1\. Se lee escrito.*«ABIERTO»/)
    expect(r).toMatchObject({ ok: true, cumple: true, total: 3, fichas: { entrada: 1000, salida: 200 } })
  })
  it('rechaza si un punto no se cumple, aunque sea uno que añadió él', async () => {
    const r1 = await juzgarImagen({ modelo: juezFalso(veredicto((id) => id !== 2)).modelo, imagen: png(10, 10), mediaType: 'image/png', pedido: PEDIDO, obligatorios })
    expect(r1).toMatchObject({ ok: true, cumple: false, fallan: [{ punto: 'punto 2', porque: 'no se ve' }] })
    const r2 = await juzgarImagen({ modelo: juezFalso(veredicto(() => true, [{ punto: 'fondo azul', cumple: false }])).modelo, imagen: png(10, 10), mediaType: 'image/png', pedido: PEDIDO, obligatorios })
    expect(r2).toMatchObject({ ok: true, cumple: false })
  })
  it('sin veredicto si se salta un obligatorio, si contesta otra cosa o si falla la red', async () => {
    const salta = juezFalso(() => JSON.stringify({ puntos: [{ id: 1, punto: 'texto', cumple: true }] }))
    const r = await juzgarImagen({ modelo: salta.modelo, imagen: png(10, 10), mediaType: 'image/png', pedido: PEDIDO, obligatorios })
    expect(r).toMatchObject({ ok: false })
    if (!r.ok) expect(r.error).toMatch(/se saltó un punto obligatorio/)
    expect(juzgar(leerVeredicto('¡Me encanta la imagen!'), obligatorios)).toMatchObject({ ok: false })
    expect(juzgar(leerVeredicto('{"puntos":[]}'), [])).toMatchObject({ ok: false })
    expect(juzgar(leerVeredicto('{"puntos":[{"punto":"x","cumple":"si"}]}'), [])).toMatchObject({ ok: false })
  })
  it('el prompt pide la lista sin ids cuando no hay obligatorios', () => {
    expect(promptJuez('un paisaje', [])).toMatch(/saca tú la lista/)
  })
})
