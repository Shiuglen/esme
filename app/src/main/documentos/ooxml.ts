// Lo mínimo para abrir y escribir ficheros de Office (un zip con XML dentro) sin un analizador XML entero: los trozos que
// Esme mira (celdas, párrafos, textos, relaciones) no se anidan consigo mismos, así que basta con buscarlos. Puro.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

export type Zip = Record<string, Uint8Array>

export const abrirZip = (datos: Uint8Array): Zip => {
  try { return unzipSync(datos) } catch { throw new Error('no es un fichero de Office válido (no se abre como zip)') }
}
export const cerrarZip = (ficheros: Record<string, string | Uint8Array>): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(ficheros).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])), { level: 6 })
export const textoDe = (zip: Zip, ruta: string): string | null => zip[ruta] ? strFromU8(zip[ruta]) : null

export const escaparXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    // lo que XML 1.0 no admite ni escapado: fuera, para que el fichero abra
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
export const desescaparXml = (s: string): string =>
  s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e: string) => {
    switch (e.toLowerCase()) {
      case 'lt': return '<'
      case 'gt': return '>'
      case 'amp': return '&'
      case 'quot': return '"'
      case 'apos': return "'"
    }
    return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  })

export type Etiqueta = { attrs: Record<string, string>; dentro: string }
/** Cada `<nombre …>…</nombre>` o `<nombre …/>` (con o sin prefijo: `w:p`, `x:c`). `nombre` sin prefijo casa con cualquiera. */
export function etiquetas(xml: string, nombre: string): Etiqueta[] {
  const n = nombre.includes(':') ? nombre.replace(/[.]/g, '\\.') : `(?:[\\w]+:)?${nombre}`
  const re = new RegExp(`<(${n})(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</\\1>)`, 'g')
  const out: Etiqueta[] = []
  for (const m of xml.matchAll(re)) out.push({ attrs: atributos(m[2] ?? ''), dentro: m[3] ?? '' })
  return out
}
export function atributos(s: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = desescaparXml(m[2])
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*'([^']*)'/g)) out[m[1]] = desescaparXml(m[2])
  return out
}
/** El atributo sin mirar su prefijo; si están los dos (`<p:sldId id="256" r:id="rId2"/>`), gana el del prefijo. */
export const attr = (a: Record<string, string>, nombre: string): string | undefined =>
  Object.entries(a).find(([k]) => k.endsWith(':' + nombre))?.[1] ?? a[nombre]

/** El texto de los `<t>` de un trozo (los de Word `w:t`, los de PowerPoint `a:t`, los de Excel `t`). */
export const textos = (xml: string, t = 't'): string => etiquetas(xml, t).map((e) => desescaparXml(e.dentro)).join('')

/** Las relaciones de una parte: id → destino resuelto contra la carpeta de la parte. */
export function relaciones(zip: Zip, parte: string): Map<string, { destino: string; tipo: string; externo: boolean }> {
  const dir = parte.includes('/') ? parte.slice(0, parte.lastIndexOf('/')) : ''
  const base = parte.slice(parte.lastIndexOf('/') + 1)
  const xml = textoDe(zip, `${dir ? dir + '/' : ''}_rels/${base}.rels`) ?? ''
  const out = new Map<string, { destino: string; tipo: string; externo: boolean }>()
  for (const r of etiquetas(xml, 'Relationship')) {
    const externo = r.attrs.TargetMode === 'External'
    const destino = externo ? r.attrs.Target : resolverRuta(dir, r.attrs.Target ?? '')
    out.set(r.attrs.Id, { destino, tipo: (r.attrs.Type ?? '').split('/').pop() ?? '', externo })
  }
  return out
}
export function resolverRuta(dir: string, destino: string): string {
  const partes = destino.startsWith('/') ? [] : dir.split('/').filter(Boolean)
  for (const p of destino.split('/')) { if (p === '..') partes.pop(); else if (p && p !== '.') partes.push(p) }
  return partes.join('/')
}
