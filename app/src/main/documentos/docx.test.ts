import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { comprobarDocx, crearDocx, leerDocx } from './docx'
import { PNG_MINIMO } from './imagen'
import { abrirZip, cerrarZip, textoDe } from './ooxml'
import type { SpecDocumento } from './tipos'

const INFORME: SpecDocumento = {
  titulo: 'Informe trimestral',
  bloques: [
    { tipo: 'titulo', texto: 'Resumen' },
    { tipo: 'parrafo', trozos: [{ texto: 'Las ventas subieron un ' }, { texto: '12 %', negrita: true }, { texto: ' frente al trimestre anterior.' }] },
    { tipo: 'lista', elementos: ['Norte', 'Sur'] },
    { tipo: 'lista', elementos: ['Primero', 'Segundo'], numerada: true },
    { tipo: 'titulo', texto: 'Cifras', nivel: 2 },
    { tipo: 'tabla', tabla: { cabecera: ['Región', 'Ventas'], filas: [['Norte', 1200], ['Sur', 950]] } },
    { tipo: 'imagen', imagen: { ruta: 'grafica.png', texto: 'Ventas por región' } },
    { tipo: 'salto' },
    { tipo: 'titulo', texto: 'Próximos pasos' },
    { tipo: 'parrafo', texto: 'Abrir dos tiendas.\nRevisar precios.', alineacion: 'justificado' },
  ],
}
const leer = async (ruta: string) => { if (ruta === 'grafica.png') return PNG_MINIMO; throw new Error('no existe ' + ruta) }

async function escribirYAbrir(spec: SpecDocumento) {
  const ruta = join(mkdtempSync(join(tmpdir(), 'esme-docx-')), 'informe.docx')
  writeFileSync(ruta, await crearDocx(spec, leer))
  return readFileSync(ruta)
}

describe('crear un .docx y volver a abrirlo', () => {
  it('títulos, párrafos con formato, listas, tablas, imagen y salto de página están dentro', async () => {
    const datos = await escribirYAbrir(INFORME)
    const d = leerDocx(datos)
    expect(d.parrafos.filter((p) => p.titulo).map((p) => p.texto)).toEqual(['Informe trimestral', 'Resumen', 'Cifras', 'Próximos pasos'])
    expect(d.parrafos.map((p) => p.texto)).toContain('Las ventas subieron un 12 % frente al trimestre anterior.')
    expect(d.parrafos.map((p) => p.texto)).toContain('Abrir dos tiendas.\nRevisar precios.')
    expect(d.tablas).toEqual([[['Región', 'Ventas'], ['Norte', '1200'], ['Sur', '950']]])
    const xml = textoDe(abrirZip(datos), 'word/document.xml')!
    expect(xml).toContain('<w:b/>')                       // la negrita
    expect(xml).toContain('w:type="page"')                // el salto
    expect(xml).toContain('<w:numPr>')                    // las listas
    expect(xml).toContain('w:val="both"')                 // justificado
  })

  it('el recibo de lo pedido: verificado', async () => {
    const r = comprobarDocx(await escribirYAbrir(INFORME), { secciones: ['Resumen', 'Cifras', 'Próximos pasos'], imagenes: 1, contiene: ['12 %', 'Norte'] })
    expect(r.fallos).toEqual([])
    expect(r.estado).toBe('verificado')
    expect(r.frase).toContain('1 imagen incrustada de verdad')
    expect(r.frase).toContain('las 3 secciones pedidas están')
  })

  it('una sección pedida que falta, otra en desorden y un marcador sin rellenar', async () => {
    const spec: SpecDocumento = { bloques: [{ tipo: 'titulo', texto: 'Cifras' }, { tipo: 'titulo', texto: 'Resumen' }, { tipo: 'parrafo', texto: 'Firmado: [Nombre del cliente]' }] }
    const r = comprobarDocx(await escribirYAbrir(spec), { secciones: ['Resumen', 'Cifras', 'Conclusiones'] })
    expect(r.estado).toBe('falla')
    expect(r.fallos).toEqual(['falta la sección «Conclusiones»', 'las secciones no van en el orden pedido', 'quedan marcadores sin rellenar: «[Nombre del cliente]»'])
  })

  it('se pidió una imagen y no hay ninguna', async () => {
    const r = comprobarDocx(await escribirYAbrir({ bloques: [{ tipo: 'parrafo', texto: 'Hola' }] }), { imagenes: 1 })
    expect(r.fallos).toEqual(['tiene 0 imágenes dentro y se pidieron 1'])
  })

  it('una imagen citada que no está dentro del fichero', async () => {
    const zip = abrirZip(await escribirYAbrir(INFORME))
    const media = Object.keys(zip).find((k) => k.startsWith('word/media/'))!
    delete zip[media]
    const r = comprobarDocx(cerrarZip(zip))
    expect(r.fallos).toEqual([`la imagen ${media} falta o está vacía`])
  })

  it('una imagen que no es una imagen no se incrusta', async () => {
    await expect(crearDocx({ bloques: [{ tipo: 'imagen', imagen: { ruta: 'x.png' } }] }, async () => new Uint8Array([1, 2, 3]))).rejects.toThrow(/no es una imagen/)
  })

  it('lo que no es un docx', () => { expect(() => leerDocx(cerrarZip({ 'a.xml': '<a/>' }))).toThrow(/word\/document.xml/) })
})
