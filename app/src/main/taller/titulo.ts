// El título de una tarea: su primera línea, entera si cabe en 120 caracteres; si no, cortada en una palabra entera y
// con «…», para que nunca se lea «…para revi» sin saber que falta algo.
const TOPE = 120

export function tituloDe(texto: string): string {
  const t = texto.trim()
  if (t.length <= TOPE) return t
  const cabe = t.slice(0, TOPE - 1)
  const corte = cabe.lastIndexOf(' ')
  const base = corte > TOPE / 2 ? cabe.slice(0, corte) : cabe
  return `${base.replace(/[\s,;:·—-]+$/u, '')}…`
}
