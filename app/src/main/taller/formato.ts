// Cómo se dicen las cifras de un plan (plan-vuelo.ts, futuros.ts, curva-coste.ts): dólares, fichas y rangos de tiempo y
// coste. Puro y sin Node, para que la ventana pinte los planes con las mismas palabras (v1/PlanEnVivo.tsx).
import type { Estimacion } from './resultados'

const coma = (x: number, d: number) => x.toFixed(d).replace('.', ',')
/** «0,04 $», «menos de 1 céntimo». */
export function usd(x: number): string {
  if (x < 0.005) return 'menos de 1 céntimo'
  return `${coma(x, 2)} $`
}
/** «850 fichas», «210 mil fichas», «1,2 M de fichas». */
export function fichas(x: number): string {
  if (x < 1000) return `${Math.round(x)} fichas`
  if (x < 1_000_000) return `${Math.round(x / 1000)} mil fichas`
  return `${coma(x / 1_000_000, 1)} M de fichas`
}
/** «1–3 min», «unos 2 min», «menos de 1 min». */
export function rangoTiempo(e: Estimacion): string {
  if (e.hi < 60_000) return 'menos de 1 min'
  const lo = Math.max(1, Math.round(e.lo / 60_000)), hi = Math.max(1, Math.round(e.hi / 60_000))
  return lo === hi ? `unos ${hi} min` : `${lo}–${hi} min`
}
/** «0,02–0,05 $», «menos de 1 céntimo». */
export function rangoCoste(e: Estimacion): string {
  if (e.hi < 0.005) return 'menos de 1 céntimo'
  const a = usd(e.lo), b = usd(e.hi)
  return a === b ? b : e.lo < 0.005 ? `hasta ${b}` : `${a.replace(' $', '')}–${b}`
}
