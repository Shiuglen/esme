// Diez puntos, tantos llenos como de cada 10 de tus tareas salieron bien con una IA (v1/aciertos-caja.ts). Es la forma en
// que los médicos cuentan un riesgo a quien no hace estadística (las matrices de iconos): «9 de cada 10» se ve de un
// vistazo y no se confunde con un porcentaje. Quieto: no anima nada.
import { cn } from '../lib/cn'

export function DiezPuntos({ llenos, etiqueta, className }: { llenos: number; etiqueta: string; className?: string }) {
  // menos de la mitad bien es un aviso, como la barra de Tus IAs (paginas/conexiones-aciertos.ts)
  const relleno = llenos < 5 ? 'bg-atencion' : 'bg-acento'
  return (
    <span role="img" aria-label={etiqueta} className={cn('inline-grid shrink-0 grid-cols-[repeat(10,5px)] gap-[2px]', className)}>
      {Array.from({ length: 10 }, (_, i) => <span key={i} className={cn('size-[5px] rounded-full', i < llenos ? relleno : 'bg-linea-fuerte')} />)}
    </span>
  )
}
