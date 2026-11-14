import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { herramientaEscritorio, pideEscritorio, resumenUso } from './herramienta'
import { RastroEscritorio } from './rastro'

describe('la herramienta usar_escritorio', () => {
  it('pesa poco (y se dice cuánto): solo viaja si la tarea lo pide o la encendiste', () => {
    const t = herramientaEscritorio({ usar: async () => ({ ok: false, error: 'x' }) })
    const fichas = Math.round(Object.entries(t).reduce((n, [k, h]) => n + k.length + (h.description?.length ?? 0) + JSON.stringify(z.toJSONSchema(h.inputSchema as z.ZodType)).length, 0) / 3.5)
    console.log('fichas por llamada de usar_escritorio:', fichas)
    expect(fichas).toBeLessThan(250)
  })
  it('lleva el objetivo al bucle y devuelve el recibo en texto', async () => {
    const vistos: unknown[] = []
    const t = herramientaEscritorio({ usar: async (o) => { vistos.push(o); return { ok: true, fin: 'cumplido', motivo: 'se ve', pasos: 3, recibo: new RastroEscritorio().recibo(), fichas: { entrada: 3000, salida: 90 }, llamadas: 4, ms: 4200, modelo: 'x · y', coste: 0.0234 } } })
    const out = await t.usar_escritorio.execute!({ objetivo: 'guarda el documento', programa: 'gedit' }, { toolCallId: '1', messages: [] } as never)
    expect(vistos).toEqual([{ objetivo: 'guarda el documento', programa: 'gedit' }])
    expect(out).toContain('cumplido: se ve')
    expect(out).toContain('Recibo (sin-pruebas)')
    expect(out).toContain('3 acciones con x · y, 4,2 s, 3090 fichas, 0,02 $')
    expect(resumenUso({ ok: false, error: 'Falta Xvfb' })).toBe('No se pudo: Falta Xvfb')
  })
  it('solo lo que de verdad necesita ratón y teclado', () => {
    for (const s of ['Abre el programa gráfico y exporta a PDF', 'usa el ordenador para rellenar la ficha en la aplicación de escritorio', 'computer use: open gimp'])
      expect(pideEscritorio(s), s).toBe(true)
    for (const s of ['arregla el test de la ventana modal', 'escribe un programa en Python', 'el escritorio de la oficina'])
      expect(pideEscritorio(s), s).toBe(false)
  })
})
