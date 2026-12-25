// El membrete de Noctiluca: la cabecera de la página es tu propia mente, dibujada una vez (estática: en reposo no cuesta
// nada) con los puntos reales de tu atlas. No hay dos iguales porque no hay dos mentes iguales. Puro: atlas dentro,
// geometría fuera, dentro de una caja de ancho × alto y sin deformar las distancias.
import type { Atlas } from '../../lib/brain'

export type PuntoMembrete = { x: number; y: number; r: number; edad: number; tema: number }
export type Membrete = { puntos: PuntoMembrete[]; rotulos: { x: number; y: number; texto: string }[] }

const DIA = 86_400_000
/** Como mucho `max` puntos, repartidos por igual (siempre los mismos para la misma mente), y los 5 temas más grandes rotulados. */
export function membrete(atlas: Pick<Atlas, 'points' | 'clusters'>, ancho: number, alto: number, ahora: number, max = 1400): Membrete {
  const ps = atlas.points
  if (!ps.length) return { puntos: [], rotulos: [] }
  const paso = Math.max(1, ps.length / max)
  const elegidos = Array.from({ length: Math.min(max, ps.length) }, (_, i) => ps[Math.floor(i * paso)])
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const escala = Math.min(ancho / ((x1 - x0) || 1), alto / ((y1 - y0) || 1)) * 0.92
  const ox = (ancho - (x1 - x0) * escala) / 2, oy = (alto - (y1 - y0) * escala) / 2
  const aqui = (x: number, y: number) => ({ x: ox + (x - x0) * escala, y: oy + (y - y0) * escala })
  const puntos = elegidos.map((p) => {
    const dias = p.ts ? Math.max(0, (ahora - Date.parse(p.ts)) / DIA) : 365
    // la tinta envejece en escala logarítmica, como en la Mente: una semana ya pesa, un año casi igual que seis meses
    return { ...aqui(p.x, p.y), r: 0.8 + 1.1 * (p.trust ?? 0.5), edad: Math.min(1, Math.log10(1 + dias) / Math.log10(366)), tema: p.cluster }
  })
  const rotulos = atlas.clusters.slice().sort((a, b) => b.size - a.size).slice(0, 5).map((c) => ({ ...aqui(c.x, c.y), texto: c.label }))
  return { puntos, rotulos }
}
