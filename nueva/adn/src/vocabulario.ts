export interface Hallazgo {
  palabra: string
  indice: number
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Quita lo que no es texto visible, y lo que vive dentro de «Detalles» (bloques <details>). */
export function textoVisible(html: string): string {
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<details[\s\S]*?<\/details>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
}

/** Palabras del vocabulario prohibido que aparecen fuera de «Detalles». Compara palabra entera, sin distinguir mayúsculas. */
export function detectarVocabulario(html: string, prohibidas: string[]): Hallazgo[] {
  if (prohibidas.length === 0) return []
  const patron = new RegExp(`(?<![\\p{L}\\p{N}_-])(${prohibidas.map(escapar).join('|')})(?![\\p{L}\\p{N}_-])`, 'giu')
  const texto = textoVisible(html)
  return [...texto.matchAll(patron)].map((m) => ({ palabra: m[1] ?? '', indice: m.index ?? 0 }))
}
