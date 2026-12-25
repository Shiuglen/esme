// Las etiquetas propias de una tarea (spec 2026-10-31-esme-v1-colaboradores): las ponen la plantilla, la orden o tú, y las
// secciones del oficio filtran por ellas (`etiqueta:<kebab>`) sin mirar el texto. Se guardan limpias: kebab-case, sin
// acentos, sin repetir y pocas. Puro.
export const MAX_ETIQUETAS = 8
const MAX_LARGO = 32

export function normalizarEtiquetas(x: unknown): string[] {
  if (!Array.isArray(x)) return []
  const out: string[] = []
  for (const v of x) {
    if (typeof v !== 'string') continue
    const e = v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, MAX_LARGO).replace(/-+$/, '')
    if (e && !out.includes(e)) out.push(e)
    if (out.length === MAX_ETIQUETAS) break
  }
  return out
}
