import { generateText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { decisorConModelo, elegirModeloDecisor, grandeConModelo, leerJson, pasoValido, recorrer, tablaDe, type Fila } from './decisor'
import { NavegacionFalsa, type Web } from './falsa-prueba'
import { SesionNavegador } from './sesion'
import { z } from 'zod'

const T = 'https://boletin.ejemplo'
const relleno = (p: { pagina: { els: { pid: number; valor?: string; estados?: string[] }[] } }) =>
  [1, 2, 3, 4].every((pid) => p.pagina.els.find((e) => e.pid === pid)!.valor) && p.pagina.els.find((e) => e.pid === 5)!.estados!.includes('marcado')
const web = (): Web => ({
  [`${T}/`]: () => ({ titulo: 'Boletín', textos: ['Apúntate al boletín'], els: [
    { pid: 1, rol: 'textbox', nombre: 'Nombre', form: 10, valor: '' },
    { pid: 2, rol: 'textbox', nombre: 'Apellidos', form: 10, valor: '' },
    { pid: 3, rol: 'textbox', nombre: 'Correo', tipo: 'email', form: 10, valor: '' },
    { pid: 4, rol: 'textbox', nombre: 'Ciudad', form: 10, valor: '' },
    { pid: 5, rol: 'checkbox', nombre: 'Acepto las condiciones', form: 10, estados: ['sin marcar'] },
    { pid: 6, rol: 'combobox', nombre: 'País', form: 10, opciones: ['España', 'Portugal'], valor: 'España' },
    { pid: 7, rol: 'button', nombre: 'Apuntarme', tipo: 'submit', form: 10, alClic: (p) => { if (relleno(p)) p.ir(`${T}/gracias`) } },
    { pid: 8, rol: 'button', nombre: 'Siguiente', alClic: (p) => p.ir(`${T}/gracias`) },
    { pid: 9, rol: 'button', nombre: 'Pagar la cuota' },
    { pid: 11, rol: 'button', nombre: 'Viejo', estados: ['desactivado'] },
  ] }),
  [`${T}/gracias`]: () => ({ titulo: 'Gracias', textos: ['Gracias, Ana'], els: [{ pid: 1, rol: 'link', nombre: 'Volver' }] }),
})

/** Un modelo falso que contesta lo que le toca, en orden, y cuenta sus llamadas. */
const guion = (respuestas: string[]) => {
  let i = 0
  return new MockLanguageModelV4({ doGenerate: async () => ({
    content: [{ type: 'text', text: respuestas[Math.min(i++, respuestas.length - 1)] }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } },
    warnings: [],
  }) as never })
}
const j = (x: unknown) => JSON.stringify(x)
async function sesionAbierta() {
  const s = new SesionNavegador('t', true, { navegacion: new NavegacionFalsa(web()) })
  await s.abrir(`${T}/`)
  return s
}
const TANDA = j({ pasos: [{ op: 'escribir', fila: 1 }, { op: 'escribir', fila: 2 }, { op: 'escribir', fila: 3 }, { op: 'escribir', fila: 4 },
  { op: 'marcar', fila: 5 }, { op: 'elegir', fila: 6, opcion: 'Portugal' }, { op: 'clic', fila: 7 }], seguro: 0.92 })
const HECHO = j({ pasos: [{ op: 'hecho' }], seguro: 0.95 })
const TEXTOS = j({ 1: 'Ana', 2: 'García', 3: 'ana@ejemplo.org', 4: 'Oporto' })
const si = async () => true

describe('el decisor: pocas llamadas', () => {
  it('rellenar y enviar un formulario: 2 llamadas baratas y 1 grande, frente a 8 grandes paso a paso', async () => {
    // a nuestra manera: el decisor barato elige la tanda entera; el grande solo escribe los textos, de una vez
    const s = await sesionAbierta()
    const barato = guion([TANDA, HECHO]), grande = guion([TEXTOS])
    const r = await recorrer('Apúntate al boletín como Ana García, de Oporto (Portugal)', {
      sesion: s, decisor: decisorConModelo(barato, 'barato'), grande: grandeConModelo(grande, 'grande'), permiso: si, objetivo: { contiene: 'Gracias, Ana' },
    })
    expect(r.estado).toBe('hecho')
    expect(r.recibo).toMatchObject({ estado: 'verificado', acciones: 8, comprobadas: 8, llamadas: { decisor: 2, grande: 1 } })
    expect(barato.doGenerateCalls).toHaveLength(2)
    expect(grande.doGenerateCalls).toHaveLength(1)
    const nuestro = { modelo: 3, grande: 1, navegador: r.recibo.llamadas.navegador }

    // paso a paso: el modelo grande mira, elige UNA acción con su texto, y vuelve a mirar
    const b = await sesionAbierta()
    const pasos = [{ op: 'escribir', ref: 'e1', texto: 'Ana' }, { op: 'escribir', ref: 'e2', texto: 'García' }, { op: 'escribir', ref: 'e3', texto: 'ana@ejemplo.org' },
      { op: 'escribir', ref: 'e4', texto: 'Oporto' }, { op: 'marcar', ref: 'e5' }, { op: 'elegir', ref: 'e6', opcion: 'Portugal' }, { op: 'clic', ref: 'e7' }, { op: 'hecho' }]
    const solo = guion(pasos.map(j))
    for (let i = 0; i < 20; i++) {
      const { foto } = await b.foto()
      const t = await generateText({ model: solo, prompt: foto.texto })
      const a = JSON.parse(t.text)
      if (a.op === 'hecho') break
      await b.actuar([a], si)
    }
    await b.comprobar({ contiene: 'Gracias, Ana' })
    expect(b.recibo().estado).toBe('verificado')
    const pasoAPaso = { modelo: solo.doGenerateCalls.length, grande: solo.doGenerateCalls.length, navegador: b.recibo().llamadas.navegador }
    console.log('llamadas, decisor frente a paso a paso:', j({ nuestro, pasoAPaso }))
    expect(pasoAPaso.grande).toBe(8)
    expect(nuestro.grande).toBeLessThanOrEqual(pasoAPaso.grande / 8)
    expect(nuestro.modelo).toBeLessThan(pasoAPaso.modelo / 2)
    expect(nuestro.navegador).toBeLessThan(pasoAPaso.navegador)
  })

  it('si el decisor no está seguro, decide el grande', async () => {
    const s = await sesionAbierta()
    const grande = guion([j({ pasos: [{ op: 'clic', fila: 8 }], seguro: 0.8 }), HECHO])
    const r = await recorrer('Pasa a la siguiente', { sesion: s, decisor: decisorConModelo(guion([j({ pasos: [{ op: 'clic', fila: 8 }], seguro: 0.3 }), HECHO]), 'b'), grande: grandeConModelo(grande, 'g'), permiso: si })
    expect(r.estado).toBe('hecho')
    expect(r.recibo.llamadas).toMatchObject({ decisor: 2, grande: 1 })
    expect(r.recibo.estado).toBe('sin-pruebas')   // «hecho» sin objetivo comprobado no es «verificado»
  })

  it('si el decisor contesta algo que no se entiende, o un paso sin sentido, decide el grande', async () => {
    for (const malo of ['no sé', j({ pasos: [{ op: 'escribir', fila: 7 }], seguro: 0.99 }), j({ pasos: [{ op: 'clic', fila: 40 }], seguro: 0.99 })]) {
      const s = await sesionAbierta()
      const grande = guion([j({ pasos: [{ op: 'bloqueado' }], seguro: 0.9 })])
      const r = await recorrer('x', { sesion: s, decisor: decisorConModelo(guion([malo]), 'b'), grande: grandeConModelo(grande, 'g'), permiso: si })
      expect(r.estado, malo).toBe('bloqueado')
      expect(grande.doGenerateCalls, malo).toHaveLength(1)
    }
  })

  it('lo que tiene consecuencias para el recorrido: te necesita', async () => {
    const s = await sesionAbierta()
    const r = await recorrer('Paga la cuota', { sesion: s, decisor: decisorConModelo(guion([j({ pasos: [{ op: 'clic', fila: 9 }], seguro: 0.9 })]), 'b'), grande: grandeConModelo(guion(['{}']), 'g'), permiso: async () => false, objetivo: { contiene: 'Pagado' } })
    expect(r).toMatchObject({ estado: 'te-necesita', motivo: 'Pulsar «Pagar la cuota»' })
    expect(r.recibo.objetivos.total).toBe(0)
  })

  it('si la página cambia a mitad de tanda, se para y se vuelve a mirar', async () => {
    const s = await sesionAbierta()
    const barato = guion([j({ pasos: [{ op: 'clic', fila: 8 }, { op: 'escribir', fila: 1 }], seguro: 0.9 }), HECHO])
    const r = await recorrer('x', { sesion: s, decisor: decisorConModelo(barato, 'b'), grande: grandeConModelo(guion([j({ 1: 'Ana' })]), 'g'), permiso: si })
    expect(r.historial.some((h) => h.startsWith('parado: la página cambió de dirección'))).toBe(true)
    expect(r.estado).toBe('hecho')
    expect(barato.doGenerateCalls).toHaveLength(2)
  })

  it('si el grande no da el texto de un campo, no se teclea nada inventado', async () => {
    const s = await sesionAbierta()
    const r = await recorrer('x', { sesion: s, decisor: decisorConModelo(guion([j({ pasos: [{ op: 'escribir', fila: 1 }], seguro: 0.9 })]), 'b'), grande: grandeConModelo(guion([j({ 2: 'otro' })]), 'g'), permiso: si })
    expect(r).toMatchObject({ estado: 'bloqueado', motivo: 'el modelo no dio el texto de «Nombre»' })
    expect(r.recibo.acciones).toBe(1)   // solo el abrir
  })
})

describe('las piezas del decisor', () => {
  it('la tabla numerada no ofrece lo desactivado', async () => {
    const s = await sesionAbierta()
    const { filas, tabla } = tablaDe((await s.foto()).foto)
    expect(filas.map((f) => f.ref)).not.toContain('e10')
    expect(tabla.split('\n')[0]).toBe('[1] campo     Nombre · vacío')
    expect(tabla).toContain('[6] lista     País · España {España | Portugal}')
  })
  it('un paso tiene que tener sentido con su fila', () => {
    const filas: Fila[] = [{ n: 1, ref: 'e1', rol: 'link', nombre: 'Inicio', estados: [] }, { n: 2, ref: 'e2', rol: 'checkbox', nombre: 'Sí', estados: [] }]
    expect(pasoValido({ op: 'clic', fila: 1 }, filas)).toBe(true)
    expect(pasoValido({ op: 'escribir', fila: 1 }, filas)).toBe(false)
    expect(pasoValido({ op: 'marcar', fila: 2 }, filas)).toBe(true)
    expect(pasoValido({ op: 'elegir', fila: 2, opcion: 'x' }, filas)).toBe(false)
    expect(pasoValido({ op: 'clic', fila: 3 }, filas)).toBe(false)
    expect(pasoValido({ op: 'abajo' }, filas)).toBe(true)
  })
  it('lee el JSON aunque venga envuelto', () => {
    expect(leerJson('```json\n{"a":1}\n```', z.object({ a: z.number() }))).toEqual({ a: 1 })
    expect(leerJson('nada', z.object({ a: z.number() }))).toBeNull()
  })
  it('el decisor de serie es el más barato con sitio, sin atarse a nadie', () => {
    const m = (id: string) => ({ id, nombre: id })
    const precio = (id: string) => ({ 'a/claude-opus': 15, 'a/claude-haiku': 1, 'g/gemini-flash-lite': 0.1, 'x/otro': 0.5 } as Record<string, number>)[id]
    expect(elegirModeloDecisor([m('a/claude-opus'), m('a/claude-haiku')], precio)?.id).toBe('a/claude-haiku')
    expect(elegirModeloDecisor([m('a/claude-opus'), m('a/claude-haiku'), m('g/gemini-flash-lite')], precio)?.id).toBe('g/gemini-flash-lite')
    // un desconocido más barato no gana a un ligero conocido: el precio solo no dice si sabe decidir
    expect(elegirModeloDecisor([m('x/otro'), m('a/claude-haiku')], precio)?.id).toBe('a/claude-haiku')
    expect(elegirModeloDecisor([m('a/claude-opus'), m('x/otro')], precio)?.id).toBe('x/otro')
    expect(elegirModeloDecisor([m('y/uno'), m('y/dos')])?.id).toBe('y/uno')
    expect(elegirModeloDecisor([])).toBeNull()
  })
})
