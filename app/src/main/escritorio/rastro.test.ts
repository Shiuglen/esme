import { describe, expect, it } from 'vitest'
import { MockLanguageModelV4 } from 'ai/test'
import { juzgarPantalla, leerJuicio } from './juez'
import { PantallaFalsa } from './pantalla-falsa'
import { huellaDe, RastroEscritorio, verificarCadena, veredictoPorTexto } from './rastro'
import type { AccionEscritorio } from './tipos'

/** Hace una acción en la pantalla falsa y la apunta como lo hará el bucle: captura antes, acción, captura después. */
async function hacer(p: PantallaFalsa, r: RastroEscritorio, a: AccionEscritorio) {
  const antes = await p.captura()
  await p.accion(a)
  const despues = await p.captura()
  return r.anotar({ op: a.op, linea: a.op, accion: a, antes: antes.sha256, despues: despues.sha256, ok: true, ms: 5 })
}
const modeloQueDice = (texto: string) => new MockLanguageModelV4({ doGenerate: async () => ({ content: [{ type: 'text', text: texto }], finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 900, noCache: 900, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 20, text: 20, reasoning: 0 } }, warnings: [] }) as never })

describe('el rastro con una pantalla falsa', () => {
  it('cuenta lo que cambió la pantalla y lo que no hizo nada', async () => {
    let t = 1000
    const p = new PantallaFalsa(), r = new RastroEscritorio(() => t++)
    const dentro = await hacer(p, r, { op: 'clic', x: 60, y: 50 })      // en el botón: cambia
    const fuera = await hacer(p, r, { op: 'clic', x: 5, y: 5 })         // en la nada: misma huella
    await hacer(p, r, { op: 'escribir', texto: 'hola' })                // cambia
    await hacer(p, r, { op: 'mover', x: 1, y: 1 })                      // no cambia, pero no se espera que cambie
    expect(dentro.cambio).toBe(true)
    expect(fuera.cambio).toBe(false)
    expect(fuera.antes).toBe(fuera.despues)
    const rec = r.recibo()
    expect(rec).toMatchObject({ acciones: 4, cambiaron: 2, sinEfecto: 1, estado: 'sin-pruebas', cadena: { ok: true } })
    expect(rec.frase).toContain('1 no hicieron nada')
  })
  it('sin objetivo comprobado no hay «verificado»; con el último veredicto de cada uno, sí (o falla)', async () => {
    const p = new PantallaFalsa(), r = new RastroEscritorio()
    await hacer(p, r, { op: 'clic', x: 60, y: 50 })
    const fin = (await p.captura()).sha256
    r.comprobado({ objetivo: 'el botón está pulsado', veredicto: 'no', porque: 'no se ve', juez: 'otra · modelo', captura: fin })
    expect(r.recibo().estado).toBe('falla')
    r.comprobado({ objetivo: 'El botón está  pulsado', veredicto: 'se-cumple', porque: 'se ve gris', juez: 'otra · modelo', captura: fin })
    expect(r.recibo()).toMatchObject({ estado: 'verificado', objetivos: { cumplidos: 1, total: 1 } })
    expect(r.recibo().frase).toContain('lo juzgó otra · modelo')
    r.comprobado({ objetivo: 'sale un aviso', veredicto: 'no-se-sabe', porque: 'borroso', juez: 'tesseract', captura: fin })
    expect(r.recibo().estado).toBe('sin-pruebas')
    // la comprobación cuenta como paso del rastro, no como acción
    expect(r.recibo().acciones).toBe(1)
  })
  it('quitar o retocar un paso rompe la cadena (y el recibo falla)', async () => {
    const p = new PantallaFalsa(), r = new RastroEscritorio()
    for (const x of [60, 5, 70]) await hacer(p, r, { op: 'clic', x, y: 50 })
    expect(verificarCadena(r.pasos)).toEqual({ ok: true })
    const retocado = r.pasos.map((x, i) => (i === 1 ? { ...x, cambio: true } : x))
    expect(verificarCadena(retocado)).toEqual({ ok: false, roto: 2 })
    expect(verificarCadena([r.pasos[0], r.pasos[2]])).toMatchObject({ ok: false })
    // aunque se renumere el paso y se rehaga su propia huella, su `previa` delata al que falta
    const { huella: _h, ...resto } = { ...r.pasos[2], n: 2 }
    expect(verificarCadena([r.pasos[0], { ...resto, huella: huellaDe(resto) }])).toEqual({ ok: false, roto: 2 })
    r.pasos.splice(1, 1)
    expect(r.recibo().estado).toBe('falla')
  })
  it('por texto (tesseract): se cumple si se lee; si no se leyó nada, no se sabe', () => {
    expect(veredictoPorTexto('Guardado', 'Documento  guardado\n')).toMatchObject({ veredicto: 'se-cumple' })
    expect(veredictoPorTexto('Guardado', 'Error')).toMatchObject({ veredicto: 'no' })
    expect(veredictoPorTexto('Guardado', '  ')).toMatchObject({ veredicto: 'no-se-sabe' })
  })
})

describe('el juez de la pantalla (una IA con visión de otra empresa)', () => {
  it('lee el veredicto, aunque venga con vallas o texto alrededor', () => {
    expect(leerJuicio('```json\n{"veredicto":"se-cumple","porque":"se ve"}\n```')).toEqual({ veredicto: 'se-cumple', porque: 'se ve' })
    expect(leerJuicio('{"veredicto":"si"}')).toBeNull()
    expect(leerJuicio('no sé')).toBeNull()
  })
  it('lo que no se entiende o un fallo de red son «no se sabe», nunca un sí; y cuenta sus fichas', async () => {
    const png = (await new PantallaFalsa().captura()).png
    expect(await juzgarPantalla({ juez: { modelo: modeloQueDice('{"veredicto":"se-cumple","porque":"aparece el aviso"}'), nombre: 'x' }, png, objetivo: 'sale el aviso' }))
      .toEqual({ veredicto: 'se-cumple', porque: 'aparece el aviso', fichas: { entrada: 900, salida: 20 } })
    expect(await juzgarPantalla({ juez: { modelo: modeloQueDice('¡Claro que sí!'), nombre: 'x' }, png, objetivo: 'o' })).toMatchObject({ veredicto: 'no-se-sabe' })
    const roto = new MockLanguageModelV4({ doGenerate: async () => { throw new Error('sin red') } })
    expect(await juzgarPantalla({ juez: { modelo: roto, nombre: 'x' }, png, objetivo: 'o' })).toMatchObject({ veredicto: 'no-se-sabe', porque: expect.stringContaining('sin red') })
  })
})
