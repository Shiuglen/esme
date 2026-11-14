import { mkdtempSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { herramientasDocumentos, pideDocumentos } from './herramientas'
import { PNG_MINIMO } from './imagen'
import { ServicioDocumentos } from './servicio'

const copia = () => mkdtempSync(join(tmpdir(), 'esme-copia-'))
const manos = (cwd: string, permiso = true) => herramientasDocumentos({ cwd, servicio: new ServicioDocumentos(), pedirPermiso: async () => permiso })
const llamar = (t: ReturnType<typeof manos>, nombre: string, i: unknown) => (t[nombre].execute as (i: unknown, o: unknown) => Promise<string>)(i, { toolCallId: '1', messages: [] })

describe('las herramientas de documentos', () => {
  it('crear_hoja escribe dentro de la copia y devuelve el recibo, con lo que falló para que lo arregle', async () => {
    const cwd = copia()
    const t = manos(cwd)
    const r = await llamar(t, 'crear_hoja', { ruta: 'salida/cuentas.xlsx', spec: { hojas: [{ nombre: 'H', filas: [[1, 2, '=A1+B1']] }] }, esperado: { celdas: { C1: 4 } } })
    expect(existsSync(join(cwd, 'salida/cuentas.xlsx'))).toBe(true)
    expect(r).toContain('Recibo: falla')
    expect(r).toContain('- H!C1 da 3 y se esperaba 4 (=A1+B1)')
  })
  it('crear_documento con una imagen de la copia; leer_documento lo lee', async () => {
    const cwd = copia()
    writeFileSync(join(cwd, 'logo.png'), PNG_MINIMO)
    const t = manos(cwd)
    expect(await llamar(t, 'crear_documento', { ruta: 'a.docx', spec: { bloques: [{ tipo: 'titulo', texto: 'Hola' }, { tipo: 'imagen', imagen: { ruta: 'logo.png' } }] } })).toContain('Recibo: verificado')
    expect(await llamar(t, 'leer_documento', { ruta: 'a.docx' })).toContain('# Hola')
    expect(await llamar(t, 'crear_presentacion', { ruta: 'a.pptx', spec: { diapositivas: [{ titulo: 'Uno', vinetas: ['a'] }] } })).toContain('Recibo: verificado')
  })
  it('no sale de la copia: ni el fichero ni sus imágenes', async () => {
    const cwd = copia()
    const fuera = join(copia(), 'secreto.png')
    writeFileSync(fuera, PNG_MINIMO)
    const t = manos(cwd)
    await expect(llamar(t, 'crear_hoja', { ruta: '../fuera.xlsx', spec: { hojas: [{ nombre: 'H', filas: [[1]] }] } })).rejects.toThrow(/fuera de la copia/)
    await expect(llamar(t, 'crear_documento', { ruta: 'a.docx', spec: { bloques: [{ tipo: 'imagen', imagen: { ruta: fuera } }] } })).rejects.toThrow(/fuera de la copia/)
    await expect(llamar(t, 'leer_documento', { ruta: fuera })).rejects.toThrow(/fuera de la copia/)
  })
  it('sin permiso no escribe', async () => {
    const cwd = copia()
    await expect(llamar(manos(cwd, false), 'crear_hoja', { ruta: 'a.xlsx', spec: { hojas: [{ nombre: 'H', filas: [[1]] }] } })).rejects.toThrow(/No te dio permiso/)
    expect(existsSync(join(cwd, 'a.xlsx'))).toBe(false)
  })
  it('viajan solo las que pide la tarea', () => {
    expect(pideDocumentos('hazme una hoja de cálculo con los gastos')).toEqual(['xlsx'])
    expect(pideDocumentos('Prepara 5 diapositivas')).toEqual(['pptx'])
    expect(pideDocumentos('convierte datos.csv en un informe en Word')).toEqual(['docx', 'xlsx'])
    expect(pideDocumentos('el Excel de ventas y su PowerPoint')).toEqual(['xlsx', 'pptx'])
    for (const s of ['arregla el login', 'documenta la API en el README', 'mejora los tests']) expect(pideDocumentos(s), s).toEqual([])
    expect(Object.keys(herramientasDocumentos({ cwd: '/x', servicio: new ServicioDocumentos(), pedirPermiso: async () => true }, ['xlsx']))).toEqual(['crear_hoja', 'leer_documento'])
  })
  it('lo que pesan sus esquemas (lo que cuesta cada llamada si viajan)', () => {
    // ~3,5 letras por ficha en JSON con español
    const fichas = (t: ReturnType<typeof manos>) => Math.round(Object.entries(t).reduce((n, [k, h]) => n + k.length + (h.description?.length ?? 0) + JSON.stringify(z.toJSONSchema(h.inputSchema as z.ZodType)).length, 0) / 3.5)
    const cwd = copia(), s = new ServicioDocumentos(), p = async () => true
    const peso = { todas: fichas(manos(cwd)), ...Object.fromEntries((['docx', 'xlsx', 'pptx'] as const).map((m) => [m, fichas(herramientasDocumentos({ cwd, servicio: s, pedirPermiso: p }, [m]))])) }
    console.log('fichas por llamada de las herramientas de documentos:', JSON.stringify(peso))
    expect(peso.todas).toBeLessThan(3000)
  })
})
