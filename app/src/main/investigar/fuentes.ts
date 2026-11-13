// Qué fuentes leer de lo que devuelve el buscador. Dos reglas: variedad de sitios (diez páginas del mismo sitio son una
// sola voz) y, a igualdad, las primarias antes (la norma, el artículo, el repositorio, el organismo) que quien las
// resume. Puro.
import type { Resultado } from '../herramientas/web'

/** El sitio de una dirección, sin «www.» ni «m.»: lo que cuenta como «el mismo dominio». */
export function dominioDe(url: string): string {
  try { return new URL(url).hostname.toLowerCase().replace(/^(www\d?|m)\./, '') } catch { return '' }
}

// Señales de fuente primaria: quien publica el dato, no quien lo cuenta. Heurística, y se dice así en el informe.
const DOMINIO_PRIMARIO = /(\.gov|\.gob\.[a-z]{2}|\.gouv\.fr|\.edu|\.ac\.[a-z]{2}|\.int|europa\.eu|who\.int|un\.org|ietf\.org|w3\.org|iso\.org|arxiv\.org|doi\.org|nature\.com|science\.org|acm\.org|ieee\.org|ncbi\.nlm\.nih\.gov|github\.com|boe\.es|eur-lex\.europa\.eu)$/
const RUTA_PRIMARIA = /\/(docs?|documentation|spec|specification|rfc\d*|standards?|paper|papers|pdf|abs|legislation|reference|api)(\/|$|\.)|\.pdf($|\?)/i
export const esPrimaria = (url: string): boolean => {
  const d = dominioDe(url)
  if (!d) return false
  let ruta = ''
  try { ruta = new URL(url).pathname } catch { /* sin ruta */ }
  return DOMINIO_PRIMARIO.test(d) || RUTA_PRIMARIA.test(ruta) || /^(docs|developer|developers|spec|standards)\./.test(d)
}

const normalUrl = (u: string) => u.replace(/#.*$/, '').replace(/\/+$/, '')

/**
 * Elige hasta `cuantas` fuentes nuevas. Primero una por sitio que aún no se haya leído (las primarias delante, sin
 * perder el orden del buscador entre iguales); si faltan, segundas páginas de sitios ya usados, también primarias antes.
 */
export function elegirFuentes(resultados: readonly Resultado[], o: { cuantas: number; leidas: Iterable<string>; dominios: Iterable<string> }): Resultado[] {
  if (o.cuantas <= 0) return []
  const vistas = new Set([...o.leidas].map(normalUrl))
  const usados = new Set(o.dominios)
  const candidatos: Resultado[] = []
  for (const r of resultados) {
    const u = normalUrl(r.url)
    if (!/^https?:\/\//i.test(r.url) || vistas.has(u) || !dominioDe(r.url)) continue
    vistas.add(u); candidatos.push(r)
  }
  const orden = (rs: Resultado[]) => [...rs.filter((r) => esPrimaria(r.url)), ...rs.filter((r) => !esPrimaria(r.url))]
  const out: Resultado[] = []
  const nuevos = new Set(usados)
  for (const r of orden(candidatos)) {
    if (out.length >= o.cuantas) break
    const d = dominioDe(r.url)
    if (nuevos.has(d)) continue
    nuevos.add(d); out.push(r)
  }
  for (const r of orden(candidatos)) {
    if (out.length >= o.cuantas) break
    if (!out.includes(r)) out.push(r)
  }
  return out
}
