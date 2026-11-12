// El botón que cuenta lo que pasa con lo que le pediste: «Guardar» pasa a «Comprobando» con su rueda y vuelve, sin que el
// botón salte de ancho ni cambie de sitio. Montado con piezas de librería: el `Button` y el `Spinner` de shadcn/ui, el
// texto que se transforma letra a letra es `TextMorph` (torph) y el icono entra y sale con Motion. Mientras espera no se
// puede volver a pulsar. En reposo no se mueve nada.
import { Check } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { TextMorph } from 'torph/react'
import { cn } from '../lib/cn'
import { Button } from './button'
import { Spinner } from './spinner'

export type EstadoBoton = 'reposo' | 'pendiente' | 'hecho'
const ICONO = { initial: { width: 0, opacity: 0, scale: 0.25, filter: 'blur(4px)' }, animate: { width: 'auto', opacity: 1, scale: 1, filter: 'blur(0px)' }, exit: { width: 0, opacity: 0, scale: 0.25, filter: 'blur(4px)' }, transition: { type: 'spring', duration: 0.3, bounce: 0 } } as const

export function BotonEstado({ estado = 'reposo', textos, className, disabled, ...props }: Omit<React.ComponentProps<typeof Button>, 'children'> & { estado?: EstadoBoton; textos: { reposo: string; pendiente: string; hecho?: string } }) {
  return (
    <Button size="sm" {...props} disabled={disabled || estado === 'pendiente'} aria-busy={estado === 'pendiente' || undefined}
      className={cn('gap-0 transition-[color,background-color,border-color,opacity,scale] active:scale-[0.96]', className)}>
      <AnimatePresence initial={false} mode="popLayout">
        {estado !== 'reposo' && (
          <motion.span key={estado} {...ICONO} className="inline-flex overflow-hidden" aria-hidden>
            <span className="pr-1.5">{estado === 'pendiente' ? <Spinner role="presentation" aria-label={undefined} className="size-3.5" /> : <Check className="size-3.5" strokeWidth={2.25} />}</span>
          </motion.span>)}
      </AnimatePresence>
      <TextMorph>{textos[estado] ?? textos.reposo}</TextMorph>
    </Button>
  )
}
