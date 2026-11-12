// El medidor: cuánto queda de algo (una cuota, una ventana), como el depósito de un coche: lleno es todo y vacío, nada.
// Es el `Meter` de Base UI, que lo anuncia a los lectores de pantalla como una medida y no como una tarea en curso, con
// los colores de Esme. No se mueve en reposo.
import { Meter as Base } from '@base-ui/react/meter'
import { cn } from '../lib/cn'

export type TonoMedidor = 'normal' | 'atencion' | 'peligro'
const RELLENO: Record<TonoMedidor, string> = { normal: 'bg-acento', atencion: 'bg-atencion', peligro: 'bg-peligro' }

export function Medidor({ valor, etiqueta, dicho, tono = 'normal', className }: { valor: number; etiqueta: string; dicho: string; tono?: TonoMedidor; className?: string }) {
  return (
    <Base.Root value={Math.min(100, Math.max(0, valor))} aria-valuetext={dicho} className={cn('grid gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <Base.Label className="text-[12.5px] text-texto-2">{etiqueta}</Base.Label>
        <span className="text-[12.5px] tabular-nums text-texto">{dicho}</span>
      </div>
      <Base.Track className={cn('h-1.5 overflow-hidden rounded-full', tono === 'peligro' && valor <= 0 ? 'bg-peligro/35' : 'bg-s2')}>
        <Base.Indicator className={cn('h-full rounded-full transition-[width] duration-300', RELLENO[tono])} />
      </Base.Track>
    </Base.Root>
  )
}
