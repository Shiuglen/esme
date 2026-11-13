// El recibo de un turno (main/taller/recibo.ts): lo que la consola demostró, no lo que el agente dice. Pasó, falló, o
// cambió código donde había con qué comprobarlo y nadie lo comprobó. Una línea, con la orden que lo demuestra.
import { CircleAlert, CircleCheck, CircleX } from 'lucide-react'
import { cn } from '../lib/cn'

const ASPECTO = {
  verificado: { Icono: CircleCheck, color: 'text-exito', nombre: 'Comprobado' },
  falla: { Icono: CircleX, color: 'text-peligro', nombre: 'La comprobación falla' },
  'sin-pruebas': { Icono: CircleAlert, color: 'text-atencion', nombre: 'Sin comprobar' },
} as const

export function FilaRecibo({ estado, texto }: { estado: keyof typeof ASPECTO; texto: string }) {
  const { Icono, color, nombre } = ASPECTO[estado]
  return (
    <p className="m-0 flex items-baseline gap-2 text-[13px] text-texto-2" aria-label={`${nombre}: ${texto}`}>
      <Icono className={cn('size-3.5 shrink-0 translate-y-0.5', color)} strokeWidth={1.75} aria-hidden />
      <span className="min-w-0">{texto}</span>
    </p>
  )
}
