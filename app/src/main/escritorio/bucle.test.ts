import { describe, expect, it } from 'vitest'
import { MockLanguageModelV4 } from 'ai/test'
import { usarEscritorio, type DepsBucle, type JuezEscritorio } from './bucle'
import { PantallaFalsa } from './pantalla-falsa'
import { leerPropuesta, proponerConModelo, promptPaso } from './propuesta'
import { RastroEscritorio } from './rastro'
import type { FotoArbol } from './tipos'

/** Un modelo falso que contesta en orden y apunta lo que le llega (el texto del prompt y si llevó imagen). */
function modelo(respuestas: string[]) {
  const vistos: { texto: string; imagenes: number }[] = []
  let i = 0
  const m = new MockLanguageModelV4({
    doGenerate: (async (op: { prompt: { role: string; content: { type: string; text?: string }[] }[] }) => {
      const u = op.prompt.find((x) => x.role === 'user')!
      vistos.push({ texto: u.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'), imagenes: u.content.filter((c) => c.type === 'file').length })
      const text = respuestas[Math.min(i++, respuestas.length - 1)]
      return { content: [{ type: 'text', text }], finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 30, text: 30, reasoning: 0 } }, warnings: [] }
    }) as never,
  })
  return { m, vistos }
}
const juezQueDice = (veredicto: 'se-cumple' | 'no' | 'no-se-sabe'): JuezEscritorio & { llamadas: number } => {
  const j = { nombre: 'otra-empresa · ojo', llamadas: 0, precio: { entrada: 1, salida: 2 }, juzgar: async () => { j.llamadas++; return { veredicto, porque: 'mirado', fichas: { entrada: 500, salida: 10 } } } }
  return j
}
const CLAVE_FALSA = 'clave-falsa-de-prueba-99'
function deps(respuestas: string[], o: Partial<DepsBucle> & { pantalla?: PantallaFalsa } = {}) {
  const pantalla = o.pantalla ?? new PantallaFalsa()
  const { m, vistos } = modelo(respuestas)
  const permisos: string[] = []
  const d: DepsBucle = {
    pantalla, proponer: proponerConModelo(m), nombreModelo: 'falsa · visión', rastro: new RastroEscritorio(),
    contexto: { declarada: true, programas: [], secretos: [CLAVE_FALSA] },
    pedirPermiso: async (c) => { permisos.push(c.clase); return true },
    maxCaptura: { ancho: 100, alto: 50 }, esperaTrasAccion: 0, precio: { entrada: 3, salida: 15 },
    ...o,
  }
  return { d, pantalla, vistos, permisos }
}
const accion = (a: object) => JSON.stringify({ accion: a })

describe('el bucle del escritorio con un modelo falso', () => {
  it('mira, pulsa (escalado a la pantalla), dice hecho y otra empresa lo juzga: verificado, con fichas y coste', async () => {
    const juez = juezQueDice('se-cumple')
    const { d, pantalla, vistos } = deps([accion({ op: 'clic', x: 35, y: 25 }), '```json\n{"hecho":"el botón está gris"}\n```'], { juez })
    const r = await usarEscritorio({ objetivo: 'pulsa el botón' }, d)
    expect(pantalla.hechas).toEqual([{ op: 'clic', x: 71, y: 51 }])   // de la captura de 100×50 a la pantalla de 200×100
    expect(pantalla.pulsado).toBe(1)
    expect(r).toMatchObject({ fin: 'cumplido', pasos: 1, llamadas: 2, modelo: 'falsa · visión', fichas: { entrada: 2000, salida: 60 } })
    expect(r.recibo).toMatchObject({ estado: 'verificado', acciones: 1, cambiaron: 1, sinEfecto: 0, objetivos: { cumplidos: 1, total: 1 } })
    expect(r.juez).toContain('otra-empresa · ojo')
    expect(r.coste).toBeCloseTo((2000 * 3 + 60 * 15) / 1e6 + (500 * 1 + 10 * 2) / 1e6, 10)
    expect(juez.llamadas).toBe(1)
    // cada paso, una sola imagen (no se acumulan) y lo hecho en texto
    expect(vistos.map((v) => v.imagenes)).toEqual([1, 1])
    expect(vistos[0].texto).toContain('La captura mide 100×50')
    expect(vistos[1].texto).toContain('✓ clic en (71, 51)')
  })

  it('un clic que no cambia nada se dice («·») y cuenta en el recibo; el juez dice que no: falla', async () => {
    const { d, vistos } = deps([accion({ op: 'clic', x: 2, y: 2 }), '{"hecho":"ya"}'], { juez: juezQueDice('no') })
    const r = await usarEscritorio({ objetivo: 'pulsa el botón' }, d)
    expect(vistos[1].texto).toContain('· clic en (5, 5)')
    expect(r.recibo).toMatchObject({ estado: 'falla', sinEfecto: 1, cambiaron: 0 })
  })

  it('sin juez de otra empresa, «hecho» es sin pruebas, y lo dice', async () => {
    const { d } = deps(['{"hecho":"ya"}'])
    const r = await usarEscritorio({ objetivo: 'nada' }, d)
    expect(r.fin).toBe('cumplido')
    expect(r.recibo.estado).toBe('sin-pruebas')
    expect(r.recibo.frase).toContain('No había una IA con visión de otra empresa')
  })

  it('sin declarar el escritorio, pide permiso una vez; si dices que no, no se hace nada', async () => {
    const no = deps([accion({ op: 'clic', x: 35, y: 25 })], { contexto: { declarada: false, programas: [], secretos: [] }, pedirPermiso: async () => false })
    const r = await usarEscritorio({ objetivo: 'x' }, no.d)
    expect(r.fin).toBe('denegado')
    expect(no.pantalla.hechas).toEqual([])
    const si = deps([accion({ op: 'clic', x: 35, y: 25 }), accion({ op: 'clic', x: 35, y: 25 }), '{"hecho":"ya"}'], { contexto: { declarada: false, programas: [], secretos: [] } })
    await usarEscritorio({ objetivo: 'x' }, si.d)
    expect(si.permisos).toEqual(['escritorio'])   // una vez, no en cada paso
    expect(si.pantalla.pulsado).toBe(2)
  })

  it('lo que no se hace nunca no se hace, se apunta y se le dice a la IA; después se rinde', async () => {
    const juez = juezQueDice('se-cumple')
    const { d, pantalla, vistos } = deps([accion({ op: 'escribir', texto: `entra con ${CLAVE_FALSA}` }), '{"rendirse":"necesito la clave"}'], { juez })
    const r = await usarEscritorio({ objetivo: 'entra' }, d)
    expect(pantalla.hechas).toEqual([])
    expect(r.fin).toBe('rendido')
    expect(juez.llamadas).toBe(0)   // rendida, no hay nada que juzgar
    expect(vistos[1].texto).toContain('no se teclea nunca')
    expect(d.rastro.pasos[0]).toMatchObject({ ok: false, cambio: false })
    expect(JSON.stringify(d.rastro.pasos)).toContain(CLAVE_FALSA)   // el intento queda en el rastro tal cual: no se hizo
  })

  it('un permiso denegado a mitad para el bucle con «denegado»', async () => {
    const { d, pantalla } = deps([accion({ op: 'tecla', teclas: 'shift+Delete' })], { pedirPermiso: async () => false })
    const r = await usarEscritorio({ objetivo: 'borra' }, d)
    expect(r).toMatchObject({ fin: 'denegado', motivo: expect.stringContaining('shift+Delete') })
    expect(pantalla.teclas).toEqual([])
  })

  it('al tope de pasos para, y el juez mira igual', async () => {
    const juez = juezQueDice('no-se-sabe')
    const { d, pantalla } = deps([accion({ op: 'clic', x: 35, y: 25 })], { juez })
    const r = await usarEscritorio({ objetivo: 'x', maxPasos: 3 }, d)
    expect(r).toMatchObject({ fin: 'tope', pasos: 3, llamadas: 3 })
    expect(pantalla.pulsado).toBe(3)
    expect(juez.llamadas).toBe(1)
    expect(r.recibo.estado).toBe('sin-pruebas')
  })

  it('tres respuestas que no son acciones: error; una suelta se le dice y sigue', async () => {
    const malas = deps(['hola', 'no sé', '{"accion":{"op":"volar"}}'])
    expect(await usarEscritorio({ objetivo: 'x' }, malas.d)).toMatchObject({ fin: 'error', llamadas: 3 })
    const una = deps(['hola', accion({ op: 'clic', x: 35, y: 25 }), '{"hecho":"ya"}'])
    const r = await usarEscritorio({ objetivo: 'x' }, una.d)
    expect(r.fin).toBe('cumplido')
    expect(una.vistos[1].texto).toContain('✗ respuesta no válida')
  })

  it('vale la forma de Anthropic y la de OpenAI; lo que cae fuera de la captura se le dice', async () => {
    const { d, pantalla, vistos } = deps([
      JSON.stringify({ action: 'left_click', coordinate: [35, 25] }),
      JSON.stringify({ type: 'click', button: 'left', x: 36, y: 26 }),
      accion({ op: 'clic', x: 500, y: 20 }),
      '{"hecho":"ya"}',
    ])
    await usarEscritorio({ objetivo: 'x' }, d)
    expect(pantalla.pulsado).toBe(2)
    expect(vistos[3].texto).toContain('cae fuera de la captura (100×50)')
  })

  it('con árbol: clic por ref en el centro del elemento; escribir en una contraseña pide permiso y no queda en el rastro', async () => {
    const arbol: FotoArbol = { app: 'demo', completo: true, texto: '', lineas: [{ nivel: 0, ref: 'e1' }, { nivel: 0, ref: 'e2' }], elementos: [
      { ref: 'e1', rol: 'button', nombre: 'Aceptar', estados: [], caja: { x: 50, y: 40, ancho: 40, alto: 20 } },
      { ref: 'e2', rol: 'textfield', nombre: 'Contraseña', estados: ['secure'], caja: { x: 100, y: 70, ancho: 80, alto: 20 } },
    ] }
    const pantalla = new PantallaFalsa(undefined, arbol)
    const { d, vistos, permisos } = deps([accion({ op: 'clic', ref: 'e1' }), accion({ op: 'escribir', ref: 'e2', texto: 'contraseña-de-mentira' }), '{"hecho":"ya"}'], { pantalla })
    await usarEscritorio({ objetivo: 'entra' }, d)
    expect(vistos[0].texto).toContain('e1 botón «Aceptar» @(35, 25)')   // el centro, en la captura que ve
    expect(pantalla.hechas[0]).toEqual({ op: 'clic', ref: 'e1', x: 70, y: 50 })
    expect(permisos).toEqual(['campo-sensible'])
    expect(pantalla.texto).toBe('contraseña-de-mentira')
    expect(JSON.stringify(d.rastro.pasos)).not.toContain('contraseña-de-mentira')
    expect(d.rastro.pasos[1].linea).toContain('caracteres (ocultos)')
  })

  it('ampliar una zona: la siguiente llamada lleva la zona aparte, y solo esa', async () => {
    const { d, vistos } = deps([accion({ op: 'captura', zona: [25, 10, 75, 40] }), accion({ op: 'mover', x: 1, y: 1 }), '{"hecho":"ya"}'])
    await usarEscritorio({ objetivo: 'x' }, d)
    expect(vistos.map((v) => v.imagenes)).toEqual([1, 2, 1])
    expect(vistos[1].texto).toContain('zona que pediste ampliar')
  })

  it('el texto que tiene que leerse, por OCR (sin depender de ninguna IA)', async () => {
    const { d } = deps(['{"hecho":"ya"}'], { leerTexto: async () => 'Documento guardado' })
    const r = await usarEscritorio({ objetivo: 'guarda', texto: 'guardado' }, d)
    expect(r.recibo).toMatchObject({ estado: 'verificado', objetivos: { total: 1, lista: [{ juez: 'tesseract', veredicto: 'se-cumple' }] } })
    const mal = deps(['{"hecho":"ya"}'], { leerTexto: async () => 'Error al guardar' })
    expect((await usarEscritorio({ objetivo: 'guarda', texto: 'guardado' }, mal.d)).recibo.estado).toBe('falla')
    // con juez y OCR, los dos cuentan
    const ambos = deps(['{"hecho":"ya"}'], { juez: juezQueDice('se-cumple'), leerTexto: async () => 'nada' })
    expect((await usarEscritorio({ objetivo: 'guarda', texto: 'guardado' }, ambos.d)).recibo).toMatchObject({ estado: 'falla', objetivos: { total: 2, cumplidos: 1 } })
  })

  it('la señal lo para', async () => {
    const ctl = new AbortController()
    ctl.abort()
    const { d } = deps([accion({ op: 'clic', x: 35, y: 25 })])
    expect(await usarEscritorio({ objetivo: 'x', señal: ctl.signal }, d)).toMatchObject({ fin: 'parado', llamadas: 0 })
  })
})

describe('lo que dice la IA', () => {
  it('hecho, rendirse o una acción en cualquier formato', () => {
    expect(leerPropuesta('{"hecho":"se ve"}')).toEqual({ ok: true, propuesta: { tipo: 'hecho', porque: 'se ve' } })
    expect(leerPropuesta('vale: {"rendirse":"no hay red"}')).toEqual({ ok: true, propuesta: { tipo: 'rendirse', porque: 'no hay red' } })
    expect(leerPropuesta('{"op":"tecla","teclas":"Return"}')).toEqual({ ok: true, propuesta: { tipo: 'accion', accion: { op: 'tecla', teclas: 'Return' } } })
    expect(leerPropuesta('nada')).toMatchObject({ ok: false })
  })
  it('el prompt lleva el objetivo, el tamaño, lo hecho y el árbol', () => {
    const t = promptPaso({ objetivo: 'abre el menú', png: new Uint8Array(), captura: { ancho: 1024, alto: 640 }, historial: ['✓ clic en (1, 2)'], paso: 2, maxPasos: 9, arbol: 'e1 botón «Menú»' })
    for (const x of ['abre el menú', '1024×640', 'Paso 2 de 9', '✓ clic en (1, 2)', 'e1 botón «Menú»']) expect(t).toContain(x)
  })
})
