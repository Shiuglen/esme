import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { iaFalsa, webFalsa } from './falsos-prueba'
import { ServicioInvestigar } from './servicio'
import type { Progreso } from './tipos'

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'servicio-investigar-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

const AF = JSON.stringify({ afirmaciones: [
  { afirmacion: 'Entró en vigor en 2025.', cita_literal: 'La ley entró en vigor el 1 de enero de 2025', url: 'https://www.boe.es/ley/1' },
  { afirmacion: 'Deben publicar precios.', cita_literal: 'los proveedores deben publicar sus precios', url: 'https://blog.ejemplo.com/ley' },
] })
function servicio(o: { plan?: () => string; sinIA?: boolean } = {}) {
  const ia = iaFalsa({ plan: o.plan ?? (() => '{"subpreguntas": ["q"]}'), extraer: () => AF, redactar: () => 'Está en vigor desde 2025 [1]. Hay que publicar precios [2].' })
  const progreso: Progreso[] = []
  const acabadas: string[] = []
  let n = 0
  const s = new ServicioInvestigar({
    raiz: join(dir, 'investigaciones'),
    preparar: async () => (o.sinIA ? { error: 'Esme aún no tiene con qué trabajar.' } : { web: webFalsa(), ia: { modelo: ia.modelo, nombre: 'IA falsa' }, otra: null }),
    leer: webFalsa().leer,
    nuevoId: () => `inv-${++n}`,
    emitir: (p) => progreso.push(p),
    alAcabar: (e) => acabadas.push(`${e.id}:${e.estado}`),
  })
  return { s, progreso, acabadas }
}

describe('el servicio de investigar', () => {
  it('no empieza sin pregunta, con una carpeta relativa o sin IA', async () => {
    expect(await servicio().s.empezar({ pregunta: ' ' })).toEqual({ ok: false, error: 'Escribe qué quieres investigar.' })
    expect(await servicio().s.empezar({ pregunta: '¿Qué?', carpeta: 'relativa' })).toMatchObject({ ok: false })
    expect(await servicio({ sinIA: true }).s.empezar({ pregunta: '¿Qué dice la ley?' })).toEqual({ ok: false, error: 'Esme aún no tiene con qué trabajar.' })
  })

  it('empieza, cuenta cómo va, acaba lista con su recibo y la guarda en <datos>/investigaciones/<id>', async () => {
    const { s, progreso, acabadas } = servicio()
    const r = await s.empezar({ pregunta: '¿Qué dice la ley?', esfuerzo: 'rapido' })
    expect(r).toEqual({ ok: true, id: 'inv-1' })
    expect((await s.estado('inv-1'))?.estado).toBe('trabajando')
    const e = await s.esperar('inv-1')
    expect(e).toMatchObject({ estado: 'lista', esfuerzo: 'rapido', carpeta: join(dir, 'investigaciones', 'inv-1') })
    expect(e?.recibo?.estado).toBe('verificado')
    expect(progreso.map((p) => p.fase)).toContain('comprobar')
    expect(progreso.every((p) => p.id === 'inv-1')).toBe(true)
    expect(acabadas).toEqual(['inv-1:lista'])
    expect(await readFile(join(dir, 'investigaciones', 'inv-1', 'informe.md'), 'utf8')).toContain('[1]')
    const lista = await s.lista()
    expect(lista).toHaveLength(1)
    expect(lista[0].informe).toBeUndefined()
    expect((await s.estado('inv-1'))?.informe).toContain('# ¿Qué dice la ley?')
  })

  it('en una carpeta tuya, en una subcarpeta propia', async () => {
    const { s } = servicio()
    await s.empezar({ pregunta: '¿Qué dice la ley?', carpeta: dir })
    expect((await s.esperar('inv-1'))?.carpeta).toBe(join(dir, 'investigacion-inv-1'))
  })

  it('se para', async () => {
    let soltar = () => {}
    const { s } = servicio({ plan: () => '{"subpreguntas": ["q"]}' })
    // la web tarda: da tiempo a pararla
    ;(s as unknown as { d: { preparar: () => Promise<unknown> } }).d.preparar = async () => {
      const ia = iaFalsa({ plan: () => '{"subpreguntas": ["q"]}' })
      const web = webFalsa()
      return { web: { ...web, buscar: async (q: string) => { await new Promise<void>((r) => { soltar = r }); return web.buscar(q) } }, ia: { modelo: ia.modelo, nombre: 'x' }, otra: null }
    }
    await s.empezar({ pregunta: '¿Qué dice la ley?' })
    await new Promise((r) => setTimeout(r, 20))
    expect(s.enMarcha()).toBe(1)
    expect(s.parar('inv-1')).toBe(true)
    soltar()
    expect(await s.esperar('inv-1')).toMatchObject({ estado: 'parada' })
    expect(s.parar('inv-1')).toBe(false)
  })

  it('recomprobar: vuelve a mirar y lo apunta', async () => {
    const { s } = servicio()
    await s.empezar({ pregunta: '¿Qué dice la ley?' })
    await s.esperar('inv-1')
    const r = await s.recomprobar('inv-1')
    expect(r).toMatchObject({ ok: true, recomprobacion: { siguen: 2, estado: 'verificado' } })
    expect((await s.lista())[0].recomprobacion?.siguen).toBe(2)
    expect(await s.recomprobar('nada')).toMatchObject({ ok: false })
  })

  it('al volver a abrir, lo que quedó trabajando aparece parado', async () => {
    const { s } = servicio()
    await s.empezar({ pregunta: '¿Qué dice la ley?' })
    await s.esperar('inv-1')
    const indice = join(dir, 'investigaciones', 'indice.json')
    const xs = JSON.parse(await readFile(indice, 'utf8'))
    await writeFile(indice, JSON.stringify([{ ...xs[0], id: 'inv-9', estado: 'trabajando' }, ...xs]))
    const otro = servicio().s
    expect(await otro.estado('inv-9')).toMatchObject({ estado: 'parada' })
    expect((await otro.estado('inv-1'))?.estado).toBe('lista')
  })
})
