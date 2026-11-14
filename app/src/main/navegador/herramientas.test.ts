import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { decisorConModelo, grandeConModelo } from './decisor'
import { NavegacionFalsa, type Web } from './falsa-prueba'
import { herramientasNavegador, pideNavegador, type ManosNavegador } from './herramientas'
import { SesionNavegador } from './sesion'
import type { Consecuencia } from './tipos'

const T = 'https://x.ejemplo'
const web: Web = {
  [`${T}/`]: () => ({ titulo: 'X', textos: ['Hola'], els: [
    { pid: 1, rol: 'searchbox', nombre: 'Buscar', form: 9, valor: '' },
    { pid: 2, rol: 'button', nombre: 'Buscar', tipo: 'submit', form: 9, alClic: (p) => p.ir(`${T}/r`) },
    { pid: 3, rol: 'button', nombre: 'Borrar cuenta' },
  ] }),
  [`${T}/r`]: () => ({ titulo: 'Resultados', textos: ['3 resultados'], els: [] }),
}
function manos(o: Partial<ManosNavegador> = {}) {
  const s = new SesionNavegador('t', true, { navegacion: new NavegacionFalsa(web) })
  const pedidos: Consecuencia[] = []
  const m: ManosNavegador = { sesion: async () => s, pedirPermiso: async (c) => { pedidos.push(c); return false }, ...o }
  return { t: herramientasNavegador(m), s, pedidos }
}
const llamar = (t: ReturnType<typeof herramientasNavegador>, n: string, i: unknown) => (t[n].execute as (i: unknown, o: unknown) => Promise<unknown>)(i, { toolCallId: '1', messages: [] })
const modelo = (x: string[]) => { let i = 0; return new MockLanguageModelV4({ doGenerate: async () => ({ content: [{ type: 'text', text: x[Math.min(i++, x.length - 1)] }], finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }, warnings: [] }) as never }) }

describe('las herramientas del navegador para la IA', () => {
  it('abrir, actuar en tanda, comprobar: con la foto y el recibo en el texto', async () => {
    const { t } = manos()
    expect(await llamar(t, 'navegador_abrir', { url: `${T}/` })).toContain('e1 buscador «Buscar»')
    const r = await llamar(t, 'navegador_actuar', { acciones: [{ op: 'escribir', ref: 'e1', texto: 'gatos' }, { op: 'clic', ref: 'e2' }] }) as string
    expect(r.split('\n').slice(0, 2)).toEqual(['✓ escribir «gatos» en e1 «Buscar»', `✓ clic en e2 «Buscar» — ahora en ${T}/r`])
    expect(r).toContain('3 resultados')
    expect(await llamar(t, 'navegador_comprobar', { contiene: '3 resultados', url: '/r' })).toBe('Pasa: contiene «3 resultados»: sí; dirección con «/r»: sí\nRecibo: 3 acciones en el navegador, 3 comprobadas; objetivos: 1 de 1 pasaron.')
  })

  it('lo que tiene consecuencias pasa por el permiso y, sin él, se para', async () => {
    const { t, pedidos } = manos()
    await llamar(t, 'navegador_abrir', { url: `${T}/` })
    const r = await llamar(t, 'navegador_actuar', { acciones: [{ op: 'clic', ref: 'e3' }] }) as string
    expect(pedidos).toEqual([{ clase: 'boton', motivo: 'Pulsar «Borrar cuenta»' }])
    expect(r).toContain('Parada: te necesita: Pulsar «Borrar cuenta»')
  })

  it('la captura viaja como imagen solo si se pide', async () => {
    const { t } = manos()
    await llamar(t, 'navegador_abrir', { url: `${T}/` })
    const sin = await llamar(t, 'navegador_foto', {})
    expect(await t.navegador_foto.toModelOutput!({ toolCallId: '1', input: {}, output: sin })).toMatchObject({ type: 'text' })
    const con = await llamar(t, 'navegador_foto', { captura: true })
    const salida = await t.navegador_foto.toModelOutput!({ toolCallId: '1', input: {}, output: con }) as { type: string; value: { type: string; mediaType?: string }[] }
    expect(salida.type).toBe('content')
    expect(salida.value[1]).toMatchObject({ type: 'file', mediaType: 'image/png' })
  })

  it('navegador_hacer solo viaja con decisores, y lleva la página a la meta', async () => {
    expect(Object.keys(manos().t)).not.toContain('navegador_hacer')
    const decisor = decisorConModelo(modelo([JSON.stringify({ pasos: [{ op: 'escribir', fila: 1 }, { op: 'clic', fila: 2 }], seguro: 0.9 }), JSON.stringify({ pasos: [{ op: 'hecho' }], seguro: 0.9 })]), 'barato')
    const grande = grandeConModelo(modelo([JSON.stringify({ 1: 'gatos' })]), 'grande')
    const { t } = manos({ decisores: async () => ({ decisor, grande }) })
    await llamar(t, 'navegador_abrir', { url: `${T}/` })
    const r = await llamar(t, 'navegador_hacer', { meta: 'Busca gatos', contiene: '3 resultados' }) as string
    expect(r.split('\n')[0]).toBe('hecho (2 vueltas)')
    expect(r).toContain('objetivos: 1 de 1 pasaron')
  })

  it('solo viajan si la tarea o el mensaje navegan', () => {
    for (const s of ['Rellena el formulario de alta en la web del ayuntamiento', 'navega a la tienda y mira el precio', 'Inicia sesión en el portal y descarga la factura', 'haz clic en «Aceptar»'])
      expect(pideNavegador(s), s).toBe(true)
    for (const s of ['arregla el login del backend', 'resume este documento', 'investiga el precio del cobre', 'escribe los tests'])
      expect(pideNavegador(s), s).toBe(false)
  })

  it('lo que pesan sus esquemas (lo que cuesta cada llamada si viajan)', () => {
    const fichas = (t: ReturnType<typeof herramientasNavegador>) => Math.round(Object.entries(t).reduce((n, [k, h]) => n + k.length + (h.description?.length ?? 0) + JSON.stringify(z.toJSONSchema(h.inputSchema as z.ZodType)).length, 0) / 3.5)
    const peso = { sinHacer: fichas(manos().t), todas: fichas(manos({ decisores: async () => null }).t) }
    console.log('fichas por llamada de las herramientas del navegador:', JSON.stringify(peso))
    expect(peso.todas).toBeLessThan(1200)
  })
})
