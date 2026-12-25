// El estado de un hilo a la vista: un punto con el color de su tono (y el nombre al lado si cabe). Solo late lo que
// trabaja; en reposo, nada se mueve.
import type { EstadoHilo } from '../../main/proyectos/modelo'
import { cn } from '../lib/cn'
import { ESTADOS, type Tono } from './vista-proyecto'

export const FONDO: Record<Tono, string> = { luz: 'bg-acento', atencion: 'bg-atencion', peligro: 'bg-peligro', calma: 'bg-texto-3', hecho: 'bg-exito' }
export const LETRA: Record<Tono, string> = { luz: 'text-acento', atencion: 'text-atencion', peligro: 'text-peligro', calma: 'text-texto-3', hecho: 'text-exito' }

export function Punto({ estado, className }: { estado: EstadoHilo; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', FONDO[ESTADOS[estado].tono], estado === 'trabajando' && 'motion-safe:animate-pulse', className)} />
}

export function Estado({ estado }: { estado: EstadoHilo }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[12px] font-medium', LETRA[ESTADOS[estado].tono])}>
      <Punto estado={estado} />{ESTADOS[estado].nombre}
    </span>
  )
}
