import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { comprobarHoja } from './hoja-recibo'
import { abrirZip, cerrarZip, textoDe } from './ooxml'
import type { SpecHoja } from './tipos'
import { desplazar, escribirXlsx, leerXlsx, libroDeSpec, paraFichero } from './xlsx'

const VENTAS: SpecHoja = {
  hojas: [
    {
      nombre: 'Ventas',
      filas: [['Mes', 'Unidades', 'Precio', 'Importe'], ['Enero', 10, 25, '=B2*C2'], ['Febrero', 20, 25, '=B3*C3'], ['Marzo', 18, 25.5, '=B4*C4'],
        ['Total', '=SUM(B2:B4)', null, '=SUM(D2:D4)']],
      anchos: { A: 14, D: 12 }, formatos: { D: '#,##0.00' }, fijarFilas: 1, negritaPrimeraFila: true,
      celdas: [{ celda: 'D5', formula: 'SUM(D2:D4)', esperado: 1209, negrita: true }],
    },
    { nombre: 'Resumen', filas: [['Media', '=AVERAGE(Ventas!D2:D4)'], ['Etiqueta', '=CONCAT("Total: ",Ventas!D5)']] },
  ],
}

/** Escribe de verdad en una carpeta temporal y lo vuelve a abrir desde el disco. */
function escribirYAbrir(spec: SpecHoja) {
  const dir = mkdtempSync(join(tmpdir(), 'esme-xlsx-'))
  const ruta = join(dir, 'libro.xlsx')
  writeFileSync(ruta, escribirXlsx(spec))
  return { ruta, leido: leerXlsx(readFileSync(ruta)) }
}

describe('escribir y volver a abrir un .xlsx', () => {
  it('hojas, valores, fórmulas, anchos, formatos y filas fijas sobreviven al viaje', () => {
    const { ruta, leido } = escribirYAbrir(VENTAS)
    expect(leido.orden).toEqual(['Ventas', 'Resumen'])
    expect(leido.libro.hojas.Ventas.A2).toEqual({ valor: 'Enero' })
    expect(leido.libro.hojas.Ventas.C4).toEqual({ valor: 25.5 })
    expect(leido.libro.hojas.Ventas.D5).toEqual({ formula: 'SUM(D2:D4)' })
    expect(leido.guardados.get('Ventas!D5')).toBe(1209)            // el valor que calculó Esme, guardado junto a la fórmula
    expect(leido.guardados.get('Resumen!B2')).toBe('Total: 1209')
    expect(leido.paneles.Ventas).toEqual({ filas: 1, columnas: 0 })
    const zip = abrirZip(readFileSync(ruta))
    const hoja = textoDe(zip, 'xl/worksheets/sheet1.xml')!
    expect(hoja).toContain('<col min="1" max="1" width="14" customWidth="1"/>')
    expect(hoja).toContain('state="frozen"')
    expect(textoDe(zip, 'xl/styles.xml')).toContain('formatCode="#,##0.00"')
    // CONCAT va con su prefijo, o Excel diría #NAME?
    expect(textoDe(zip, 'xl/worksheets/sheet2.xml')).toContain('_xlfn.CONCAT(')
  })

  it('el recibo de una hoja bien hecha: verificado, con lo que comprobó', () => {
    const { leido } = escribirYAbrir(VENTAS)
    const r = comprobarHoja(leido, { celdas: { D5: 1209, 'Resumen!B1': 403 } })
    expect(r.estado).toBe('verificado')
    expect(r.frase).toContain('7 fórmulas recalculadas')
    expect(r.frase).toContain('2 valores esperados coinciden')
  })

  it('un total mal puesto: el recibo lo atrapa', () => {
    // la IA puso el total sobre D2:D3 (se dejó marzo) y dijo que daba 1209
    const mal: SpecHoja = { hojas: [{ ...VENTAS.hojas[0], celdas: [{ celda: 'D5', formula: 'SUM(D2:D3)' }] }] }
    const { leido } = escribirYAbrir(mal)
    const r = comprobarHoja(leido, { celdas: { D5: 1209 } })
    expect(r.estado).toBe('falla')
    expect(r.fallos).toEqual(['Ventas!D5 da 750 y se esperaba 1209 (=SUM(D2:D3))'])
  })

  it('#DIV/0!, #NAME? y circulares salen como fallos', () => {
    const { leido } = escribirYAbrir({ hojas: [{ nombre: 'H', filas: [[1, 0, '=A1/B1', '=SUMA(A1:B1)', '=E1+1']], celdas: [{ celda: 'E1', formula: 'D1' }] }] })
    const r = comprobarHoja(leido)
    expect(r.estado).toBe('falla')
    expect(r.fallos).toContain('H!C1 da #DIV/0! (=A1/B1)')
    expect(r.fallos.some((f) => f.includes('#NAME?'))).toBe(true)
    // E1 apunta a D1 (que da #NAME?): no es circular; una de verdad:
    const c = comprobarHoja(escribirYAbrir({ hojas: [{ nombre: 'H', filas: [['=B1', '=A1']] }] }).leido)
    expect(c.fallos).toEqual(['referencia circular: H!A1 → H!B1 → H!A1'])
  })

  it('lo que no sabe recalcular lo dice, y entonces no hay «verificado»', () => {
    const { leido } = escribirYAbrir({ hojas: [{ nombre: 'H', filas: [[1, 2, '=A1+B1', '=VLOOKUP(1,A1:B1,2,FALSE)']] }] })
    const r = comprobarHoja(leido)
    expect(r.estado).toBe('sin-pruebas')
    expect(r.sinComprobar[0]).toContain('VLOOKUP')
    expect(r.frase).toContain('1 de 2 fórmulas recalculadas')
  })

  it('una referencia a una hoja que no existe es #REF!', () => {
    const r = comprobarHoja(escribirYAbrir({ hojas: [{ nombre: 'H', filas: [['=Otra!A1*2']] }] }).leido)
    expect(r.fallos).toEqual(['H!A1 da #REF! (=Otra!A1*2)'])
  })

  it('un texto pedido que no está', () => {
    const r = comprobarHoja(escribirYAbrir(VENTAS).leido, { contiene: ['Marzo', 'Abril'] })
    expect(r.fallos).toEqual(['no aparece «Abril»'])
  })
})

describe('hojas de fuera (no escritas por Esme)', () => {
  const hojaCon = (sheetData: string) => cerrarZip({
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Datos" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Norte</t></si><si><r><t>Su</t></r><r><t>r</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheetData}</sheetData></worksheet>`,
  })
  it('lee textos compartidos y fórmulas compartidas (desplazadas como las copia Excel)', () => {
    const leido = leerXlsx(hojaCon('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
      + '<row r="2"><c r="A2"><v>2</v></c><c r="B2"><v>3</v></c><c r="C2"><f t="shared" ref="C2:C3" si="0">A2*$B$2</f><v>6</v></c></row>'
      + '<row r="3"><c r="A3"><v>5</v></c><c r="C3"><f t="shared" si="0"/><v>15</v></c></row>'))
    expect(leido.libro.hojas.Datos.B1).toEqual({ valor: 'Sur' })
    expect(leido.libro.hojas.Datos.C3).toEqual({ formula: 'A3*$B$2' })
    expect(comprobarHoja(leido).estado).toBe('verificado')
  })
  it('un valor guardado que no cuadra con su fórmula (alguien lo tocó a mano o no recalculó)', () => {
    const r = comprobarHoja(leerXlsx(hojaCon('<row r="1"><c r="A1"><v>2</v></c><c r="B1"><f>A1*10</f><v>25</v></c></row>')))
    expect(r.fallos).toEqual(['Datos!B1 guarda 25, pero su fórmula (=A1*10) da 20'])
  })
  it('lo que no es una hoja, lo dice', () => {
    expect(() => leerXlsx(new Uint8Array([1, 2, 3]))).toThrow(/zip/)
    expect(() => leerXlsx(cerrarZip({ 'a.txt': 'x' }))).toThrow(/workbook/)
  })
})

describe('piezas', () => {
  it('desplazar mueve lo relativo y respeta $ y las comillas', () => {
    expect(desplazar('SUM(A1:B2)*$C$1+Hoja2!D4&"A1"', 1, 2)).toBe('SUM(B3:C4)*$C$1+Hoja2!E6&"A1"')
    expect(desplazar('LOG10(A1)', 0, 1)).toBe('LOG10(A2)')
  })
  it('paraFichero pone el prefijo solo fuera de comillas', () => {
    expect(paraFichero('=CONCAT("CONCAT(",A1)')).toBe('_xlfn.CONCAT("CONCAT(",A1)')
  })
  it('las celdas sueltas pisan las filas y lo vacío no se escribe', () => {
    const { libro, esperados } = libroDeSpec({ hojas: [{ nombre: 'H', filas: [[1, null, '']], celdas: [{ celda: 'a1', valor: 7, esperado: 7 }] }] })
    expect(libro.hojas.H).toEqual({ A1: { valor: 7 } })
    expect(esperados).toEqual({ 'H!A1': 7 })
  })
})
