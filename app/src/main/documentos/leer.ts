// Leer .docx, .xlsx, .pptx y .csv como texto y tablas, para que la IA los use de entrada. Puro.
import { leerDocx } from './docx'
import { esError, recalcular, textoDeNumero, type Valor } from './formulas'
import { leerPptx } from './pptx'
import type { LecturaDocumento } from './tipos'
import { leerXlsx } from './xlsx'

const MAX_TEXTO = 60_000

/** Un CSV a filas: comillas con «""» dentro, saltos de línea dentro de comillas, y separador , ; o tabulador. */
export function partirCsv(texto: string, separador?: string): string[][] {
  const t = texto.replace(/^﻿/, '')
  const sep = separador ?? adivinarSeparador(t)
  const filas: string[][] = []
  let fila: string[] = [], campo = '', comillas = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (comillas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++ } else comillas = false } else campo += c
    } else if (c === '"' && campo === '') comillas = true
    else if (c === sep) { fila.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      fila.push(campo); filas.push(fila); fila = []; campo = ''
    } else campo += c
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila) }
  return filas
}
function adivinarSeparador(t: string): string {
  const primera = t.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '')
  return [',', ';', '\t'].map((s) => [s, primera.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0]
}

const texto = (v: Valor | undefined): string => v === undefined || v === null ? '' : esError(v) ? v.error : typeof v === 'number' ? textoDeNumero(v) : typeof v === 'boolean' ? (v ? 'VERDADERO' : 'FALSO') : v
const recorta = (l: LecturaDocumento): LecturaDocumento => l.texto.length > MAX_TEXTO ? { ...l, texto: l.texto.slice(0, MAX_TEXTO) + '\n[… recortado]', recortado: true } : l
const tablaATexto = (t: string[][]) => t.map((f) => f.join(' | ')).join('\n')

export function leerDocumento(nombre: string, datos: Uint8Array): LecturaDocumento {
  const ext = nombre.toLowerCase().split('.').pop()
  switch (ext) {
    case 'docx': {
      const d = leerDocx(datos)
      return recorta({ tipo: 'docx', texto: d.parrafos.map((p) => p.titulo ? `# ${p.texto}` : p.texto).join('\n'), tablas: d.tablas })
    }
    case 'pptx': {
      const p = leerPptx(datos)
      const diapositivas = p.diapositivas.map((d) => ({ titulo: d.titulo, texto: d.textos.filter((t) => t !== d.titulo).join('\n'), notas: d.notas }))
      return recorta({
        tipo: 'pptx', diapositivas, tablas: p.diapositivas.flatMap((d) => d.tablas),
        texto: diapositivas.map((d, i) => `## Diapositiva ${i + 1}: ${d.titulo}\n${d.texto}${d.notas ? `\nNotas: ${d.notas}` : ''}`).join('\n\n'),
      })
    }
    case 'xlsx': case 'xlsm': {
      const x = leerXlsx(datos)
      const calc = recalcular(x.libro)
      const hojas = x.orden.map((nombreHoja) => {
        const celdas = x.libro.hojas[nombreHoja]
        const filas: string[][] = []
        for (const [dir, c] of Object.entries(celdas)) {
          const m = /^([A-Z]+)(\d+)$/.exec(dir)
          if (!m) continue
          const col = [...m[1]].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1, fila = Number(m[2]) - 1
          if (fila > 5000 || col > 200) continue
          const r = c.formula !== undefined ? calc.get(`${nombreHoja}!${dir}`) : undefined
          // de una fórmula, lo que recalcula Esme; si no sabe, lo que el fichero guardó
          const v = c.formula === undefined ? c.valor : r?.tipo === 'valor' ? r.valor : x.guardados.get(`${nombreHoja}!${dir}`)
          while (filas.length <= fila) filas.push([])
          const f = filas[fila]
          while (f.length <= col) f.push('')
          f[col] = texto(v)
        }
        return { nombre: nombreHoja, filas }
      })
      return recorta({ tipo: 'xlsx', hojas, tablas: hojas.map((h) => h.filas), texto: hojas.map((h) => `## Hoja ${h.nombre}\n${tablaATexto(h.filas)}`).join('\n\n') })
    }
    case 'csv': case 'tsv': {
      const filas = partirCsv(new TextDecoder().decode(datos), ext === 'tsv' ? '\t' : undefined)
      return recorta({ tipo: 'csv', tablas: [filas], texto: tablaATexto(filas) })
    }
    default: throw new Error(`no sé leer ficheros .${ext ?? '?'} (sí .docx, .xlsx, .pptx y .csv)`)
  }
}
