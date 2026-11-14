import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG_MINIMO } from './imagen'
import { abrirZip, cerrarZip, textoDe } from './ooxml'
import { altoTexto, comprobarPptx, crearPptx, leerPptx, lineas, tamanoQueCabe } from './pptx'
import type { SpecPresentacion } from './tipos'

const PLAN: SpecPresentacion = {
  titulo: 'Plan 2027',
  diapositivas: [
    { titulo: 'Plan 2027', subtitulo: 'Equipo de ventas' },
    { titulo: 'Objetivos', vinetas: ['Crecer un 15 %', 'Abrir dos tiendas', 'Bajar costes'], notas: 'Empezar por el crecimiento.' },
    { titulo: 'Cifras', tabla: { cabecera: ['Región', 'Ventas'], filas: [['Norte', 1200], ['Sur', 950]] } },
    { titulo: 'Mapa', vinetas: ['Norte primero'], imagen: { ruta: 'mapa.png', texto: 'Mapa' } },
  ],
}
const leer = async (ruta: string) => { if (ruta === 'mapa.png') return PNG_MINIMO; throw new Error('no existe ' + ruta) }

async function escribirYAbrir(spec: SpecPresentacion) {
  const ruta = join(mkdtempSync(join(tmpdir(), 'esme-pptx-')), 'plan.pptx')
  writeFileSync(ruta, await crearPptx(spec, leer))
  return readFileSync(ruta)
}

describe('crear un .pptx y volver a abrirlo', () => {
  it('títulos (en el marcador de título de verdad), viñetas, tabla, imagen y notas están dentro', async () => {
    const datos = await escribirYAbrir(PLAN)
    const p = leerPptx(datos)
    expect(p.diapositivas.map((d) => d.titulo)).toEqual(['Plan 2027', 'Objetivos', 'Cifras', 'Mapa'])
    expect(p.diapositivas[1].textos.join('\n')).toContain('Abrir dos tiendas')
    expect(p.diapositivas[1].notas).toBe('Empezar por el crecimiento.')
    expect(p.diapositivas[2].tablas).toEqual([[['Región', 'Ventas'], ['Norte', '1200'], ['Sur', '950']]])
    expect(p.diapositivas[3].imagenes).toBe(1)
    expect(textoDe(abrirZip(datos), 'ppt/slides/slide2.xml')).toMatch(/<p:ph[^>]*type="title"/)
  })

  it('el recibo de lo pedido: verificado', async () => {
    const r = comprobarPptx(await escribirYAbrir(PLAN), { diapositivas: 4, secciones: ['Objetivos', 'Cifras', 'Mapa'], imagenes: 1, notas: 1, contiene: ['15 %'] })
    expect(r.fallos).toEqual([])
    expect(r.estado).toBe('verificado')
    expect(r.frase).toContain('las 3 diapositivas pedidas están')
  })

  it('una diapositiva pedida que falta: el recibo lo atrapa', async () => {
    const sinCifras = { ...PLAN, diapositivas: PLAN.diapositivas.filter((d) => d.titulo !== 'Cifras') }
    const r = comprobarPptx(await escribirYAbrir(sinCifras), { diapositivas: 4, secciones: ['Objetivos', 'Cifras', 'Mapa'] })
    expect(r.estado).toBe('falla')
    expect(r.fallos).toEqual(['tiene 3 diapositivas y se pidieron 4', 'falta la diapositiva «Cifras»'])
  })

  it('un texto que no cabe en su caja', async () => {
    const larga = Array.from({ length: 30 }, (_, i) => `Punto ${i + 1}: una frase bastante larga que ocupa casi toda la línea de la caja`)
    const r = comprobarPptx(await escribirYAbrir({ diapositivas: [{ titulo: 'Demasiado', vinetas: larga }] }))
    expect(r.estado).toBe('falla')
    expect(r.fallos[0]).toMatch(/^diapositiva 1: el texto «Punto 1.*» no cabe en su caja/)
  })

  it('un marcador sin rellenar y una diapositiva vacía', async () => {
    const r = comprobarPptx(await escribirYAbrir({ diapositivas: [{ titulo: 'Gracias, {{cliente}}' }, {}] }))
    // la segunda, sin título, deja el marcador de título vacío (PowerPoint enseñaría «Haga clic para agregar título»)
    expect(r.fallos).toEqual(['diapositiva 2: el título está vacío', 'diapositiva 2: está vacía', 'quedan marcadores sin rellenar: «{{cliente}}»'])
  })

  it('una imagen citada que no está dentro del fichero', async () => {
    const zip = abrirZip(await escribirYAbrir(PLAN))
    const media = Object.keys(zip).find((k) => k.startsWith('ppt/media/') && !k.endsWith('/'))!
    delete zip[media]
    expect(comprobarPptx(cerrarZip(zip)).fallos).toEqual([`diapositiva 4: la imagen ${media} falta o está vacía`])
  })

  it('lo que no es un pptx', () => { expect(() => leerPptx(cerrarZip({ 'a.xml': '<a/>' }))).toThrow(/presentation.xml/) })
})

describe('la cuenta del desborde', () => {
  it('parte por palabras y una palabra enorme se parte a la fuerza', () => {
    expect(lineas('hola', 100, 10)).toBe(1)
    expect(lineas('uno dos tres cuatro cinco seis', 60, 10)).toBeGreaterThan(1)
    expect(lineas('a\nb', 1000, 10)).toBe(2)
    expect(lineas('x'.repeat(100), 50, 10)).toBeGreaterThanOrEqual(10)
  })
  it('más letra, más alto; y elige el mayor tamaño que cabe', () => {
    const ps = [{ texto: 'una frase de prueba que ocupa', vineta: true }]
    expect(altoTexto(ps, 200, 24)).toBeGreaterThan(altoTexto(ps, 200, 12))
    expect(tamanoQueCabe(['corto'], 600, 300)).toBe(24)
    expect(tamanoQueCabe(Array(40).fill('una línea bastante larga de texto'), 300, 200)).toBe(12)
  })
})
