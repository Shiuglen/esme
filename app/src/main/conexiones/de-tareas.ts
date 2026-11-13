// Lo que tus tareas ya demostraron de cada programa: cuándo terminó bien una y cuál fue su último tropiezo sin salida
// (se quedó sin cuota o pidió entrar). Las mismas reglas que usa el relevo (taller/fallos.ts). Puro.
import { cuotaAgotada, motorSinSalida } from '../taller/fallos'
import type { Tropiezo } from './componer'

type TareaVista = { estado: string; motor: string; error?: string; inicio?: number; fin?: number }

export function hechosDeTareas(tareas: readonly TareaVista[]): { tropiezos: Record<string, Tropiezo>; buenas: Record<string, number> } {
  const tropiezos: Record<string, Tropiezo> = {}
  const buenas: Record<string, number> = {}
  for (const t of tareas) {
    const cuando = t.fin ?? t.inicio ?? 0
    if (!cuando) continue
    if (t.estado === 'lista') { if (cuando > (buenas[t.motor] ?? 0)) buenas[t.motor] = cuando; continue }
    if (t.estado !== 'error' || !t.error || !motorSinSalida(t.error)) continue
    if (cuando > (tropiezos[t.motor]?.cuando ?? 0)) tropiezos[t.motor] = { cuando, motivo: cuotaAgotada(t.error) ? 'cuota' : 'sesion' }
  }
  return { tropiezos, buenas }
}
