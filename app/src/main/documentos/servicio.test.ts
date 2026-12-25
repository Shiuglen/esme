import { execFile } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG_MINIMO } from './imagen'
import { buscarSoffice, sinValoresGuardados, type Correr } from './libreoffice'
import { leerDocumento, partirCsv } from './leer'
import { abrirZip, textoDe } from './ooxml'
import { ServicioDocumentos } from './servicio'
import { escribirXlsx } from './xlsx'

const carpeta = () => mkdtempSync(join(tmpdir(), 'esme-doc-'))
const HOJA = { hojas: [{ nombre: 'Gastos', filas: [['Concepto', 'Euros'], ['Luz', 40], ['Agua', 25], ['Total', '=SUM(B2:B3)']], celdas: [{ celda: 'B4', esperado: 65 }] }] }

describe('el servicio crea, vuelve a leer del disco y da su recibo', () => {
  const s = new ServicioDocumentos()
  it('una hoja: verificada con su valor esperado; sin LibreOffice lo dice', async () => {
    const ruta = join(carpeta(), 'sub', 'gastos.xlsx')
    const r = await s.crear({ tipo: 'xlsx', spec: HOJA, ruta })
    expect(r).toMatchObject({ ok: true, ruta, recibo: { estado: 'verificado', libreoffice: 'no-instalado' } })
    if (r.ok) expect(r.recibo.frase).toContain('1 valor esperado coincide')
  })
  it('una hoja con el total mal: falla, y lo esperado aparte pisa lo de la especificación', async () => {
    const ruta = join(carpeta(), 'gastos.xlsx')
    const r = await s.crear({ tipo: 'xlsx', spec: HOJA, ruta, esperado: { celdas: { B4: 70 } } })
    expect(r.ok && r.recibo.estado).toBe('falla')
    expect(r.ok && r.recibo.fallos).toEqual(['Gastos!B4 da 65 y se esperaba 70 (=SUM(B2:B3))'])
  })
  it('un documento con imagen relativa a su carpeta y una presentación', async () => {
    const dir = carpeta()
    writeFileSync(join(dir, 'logo.png'), PNG_MINIMO)
    const d = await s.crear({ tipo: 'docx', ruta: join(dir, 'a.docx'), spec: { bloques: [{ tipo: 'titulo', texto: 'Uno' }, { tipo: 'imagen', imagen: { ruta: 'logo.png' } }] } })
    expect(d.ok && d.recibo.estado).toBe('verificado')
    // lo pedido sale de la propia especificación: sus títulos y sus imágenes
    if (d.ok) expect(d.recibo.comprobado).toEqual(expect.arrayContaining(['la sección pedida está', '1 imagen incrustada de verdad']))
    const p = await s.crear({ tipo: 'pptx', ruta: join(dir, 'a.pptx'), spec: { diapositivas: [{ titulo: 'Uno', vinetas: ['a'], notas: 'n' }] } })
    expect(p.ok && p.recibo.estado).toBe('verificado')
    if (p.ok) expect(p.recibo.frase).toContain('1 diapositiva con notas')
  })
  it('se pidieron páginas y no hay LibreOffice: sin comprobar, nunca verificado', async () => {
    const ruta = join(carpeta(), 'a.docx')
    const r = await s.crear({ tipo: 'docx', ruta, spec: { bloques: [{ tipo: 'parrafo', texto: 'x' }] }, esperado: { paginas: 1 } })
    expect(r.ok && r.recibo.estado).toBe('sin-pruebas')
    expect(r.ok && r.recibo.sinComprobar).toEqual(['las páginas (sin LibreOffice en este ordenador no se maquetan)'])
  })
  it('lo que no vale se dice antes de escribir nada', async () => {
    expect(await s.crear({ tipo: 'xlsx', spec: { hojas: [] }, ruta: join(carpeta(), 'a.xlsx') })).toMatchObject({ ok: false, error: expect.stringContaining('hojas') })
    expect(await s.crear({ tipo: 'xlsx', spec: HOJA, ruta: 'relativa.xlsx' })).toMatchObject({ ok: false, error: expect.stringContaining('absoluta') })
    expect(await s.crear({ tipo: 'docx', spec: HOJA, ruta: join(carpeta(), 'a.xlsx') })).toMatchObject({ ok: false, error: expect.stringContaining('.docx') })
    expect(await s.crear({ tipo: 'docx', spec: { bloques: [{ tipo: 'imagen', imagen: { ruta: 'no-esta.png' } }] }, ruta: join(carpeta(), 'a.docx') })).toMatchObject({ ok: false, error: expect.stringContaining('no se pudo crear') })
  })
  it('leer devuelve texto y tablas', async () => {
    const ruta = join(carpeta(), 'g.xlsx')
    await s.crear({ tipo: 'xlsx', spec: HOJA, ruta })
    const l = await s.leer(ruta)
    expect(l.ok && l.lectura.hojas).toEqual([{ nombre: 'Gastos', filas: [['Concepto', 'Euros'], ['Luz', '40'], ['Agua', '25'], ['Total', '65']] }])
    expect(l.ok && l.lectura.texto).toContain('Total | 65')
  })
})

describe('el cruce con LibreOffice (con una orden falsa: sin depender de que esté)', () => {
  /** Hace de LibreOffice: escribe el CSV que le digamos donde lo dejaría él. */
  const falso = (csv: string, codigo = 0): Correr => async (_o, args) => {
    const out = args[args.indexOf('--outdir') + 1]
    await mkdir(out, { recursive: true })
    await writeFile(join(out, 'cruce-Gastos.csv'), csv)
    return { codigo }
  }
  const comprobar = async (correr: Correr) => {
    const ruta = join(carpeta(), 'g.xlsx')
    writeFileSync(ruta, escribirXlsx(HOJA))
    return new ServicioDocumentos({ correr, soffice: () => '/usr/bin/soffice' }).comprobar(ruta, { celdas: { B4: 65 } })
  }
  it('si LibreOffice da lo mismo, cruzado y verificado', async () => {
    const r = await comprobar(falso('Concepto,Euros\nLuz,40\nAgua,25\nTotal,65\n'))
    expect(r).toMatchObject({ ok: true, recibo: { estado: 'verificado', libreoffice: 'cruzado' } })
    expect(r.ok && r.recibo.comprobado).toContain('LibreOffice recalcula lo mismo')
  })
  it('si LibreOffice da otra cosa, falla y dice dónde', async () => {
    const r = await comprobar(falso('Concepto,Euros\nLuz,40\nAgua,25\nTotal,66\n'))
    expect(r.ok && r.recibo.fallos).toEqual(['Gastos!B4: Esme da 65 y LibreOffice 66'])
  })
  it('si LibreOffice falla, se dice y no tumba lo que comprobó Esme', async () => {
    const r = await comprobar(falso('', 1))
    expect(r).toMatchObject({ ok: true, recibo: { estado: 'verificado', libreoffice: 'fallo' } })
  })
  it('se le quitan los valores guardados para que calcule él', () => {
    const x = textoDe(abrirZip(sinValoresGuardados(escribirXlsx(HOJA))), 'xl/worksheets/sheet1.xml')!
    expect(x).toContain('<c r="B4"><f>SUM(B2:B3)</f></c>')
    expect(x).toContain('<v>40</v>')
  })
  it('buscarSoffice mira el PATH y los sitios de siempre', () => {
    expect(buscarSoffice({ path: '/a:/b', plataforma: 'linux', existe: (p) => p === '/b/soffice' })).toBe('/b/soffice')
    expect(buscarSoffice({ path: '', plataforma: 'darwin', existe: (p) => p.includes('LibreOffice.app') })).toContain('LibreOffice.app')
    expect(buscarSoffice({ path: '', plataforma: 'linux', existe: () => false })).toBeNull()
  })
})

// Con el LibreOffice de verdad, si este ordenador lo tiene (en la CI y en el de la persona puede no estar)
const soffice = buscarSoffice()
const real: Correr = (orden, args, o) => new Promise((ok) => execFile(orden, args, { timeout: o.timeoutMs }, (e) => ok({ codigo: e ? (typeof e.code === 'number' ? e.code : 1) : 0 })))
describe.skipIf(!soffice)('con LibreOffice de verdad', () => {
  const s = new ServicioDocumentos({ correr: real })
  it('recalcula la hoja (también entre hojas y con CONCAT) y da lo mismo que Esme', async () => {
    const ruta = join(carpeta(), 'l.xlsx')
    const r = await s.crear({ tipo: 'xlsx', ruta, spec: { hojas: [...HOJA.hojas, { nombre: 'Resumen', filas: [['=Gastos!B4*2', '=CONCAT("T: ",Gastos!B4)', '=ROUND(10/3,2)', '=IF(A1>100,"alto","bajo")']] }] } })
    expect(r).toMatchObject({ ok: true, recibo: { estado: 'verificado', libreoffice: 'cruzado' } })
  }, 60_000)
  it('maqueta el documento y cuenta sus páginas (un salto: dos páginas)', async () => {
    const ruta = join(carpeta(), 'p.docx')
    const r = await s.crear({ tipo: 'docx', ruta, spec: { bloques: [{ tipo: 'parrafo', texto: 'uno' }, { tipo: 'salto' }, { tipo: 'parrafo', texto: 'dos' }] }, esperado: { paginas: 2 } })
    expect(r).toMatchObject({ ok: true, recibo: { estado: 'verificado', libreoffice: 'cruzado' } })
  }, 60_000)
})

describe('leer', () => {
  it('CSV con comillas, saltos dentro y separador adivinado', () => {
    expect(partirCsv('a;"b;c"\n1;"x ""y""\nz"\n')).toEqual([['a', 'b;c'], ['1', 'x "y"\nz']])
    expect(leerDocumento('d.csv', new TextEncoder().encode('n,v\r\nuno,1')).tablas).toEqual([[['n', 'v'], ['uno', '1']]])
  })
  it('lo que no sabe leer', () => { expect(() => leerDocumento('a.pdf', new Uint8Array())).toThrow(/\.pdf/) })
})
