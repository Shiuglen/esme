// Las pestañas de una página (y cualquier elección de pocas opciones): la elegida con su fondo, que se desliza al cambiar.
// Una sola pieza para Ajustes, Extensiones y lo que venga: antes la Tienda tenía las suyas, en píldora y verde.
// Con paneles son pestañas (tablist); sin ellos, una elección (radiogroup). En las dos, el teclado como manda el patrón:
// una sola parada de tabulador, las flechas eligen y Inicio/Fin van a los extremos. Si no cabe, se desliza de lado.
import { useRef, type KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import { cn } from '../lib/cn'
import { useMuelle } from '../tinta/movimiento'

/** Lo que lleva el panel de una pestaña para quedar enlazado con ella. */
export const panelDe = (id: string, opcion: string) => ({ id: `${id}-panel-${opcion}`, role: 'tabpanel' as const, 'aria-labelledby': `${id}-tab-${opcion}` })

/** Adónde lleva una tecla desde lo elegido: las flechas dan la vuelta, Inicio y Fin van a los extremos; -1 si no se mueve. */
export function vecina(ids: readonly string[], valor: string, tecla: string): number {
  const n = ids.length
  const i = ids.indexOf(valor)
  const j = tecla === 'ArrowRight' || tecla === 'ArrowDown' ? (i + 1) % n
    : tecla === 'ArrowLeft' || tecla === 'ArrowUp' ? (i - 1 + n) % n
    : tecla === 'Home' ? 0 : tecla === 'End' ? n - 1 : -1
  return n === 0 || j === i ? -1 : j
}

export function Segmentos<T extends string>({ valor, opciones, onCambio, id, etiqueta, paneles = false, compacto = false, className }: {
  valor: T
  opciones: readonly { id: T; texto: string }[]
  onCambio(v: T): void
  id: string
  /** lo que elige, para quien no ve la pantalla */
  etiqueta?: string
  /** si cada opción enseña un panel (con `panelDe(id, opción)`), son pestañas enlazadas */
  paneles?: boolean
  /** para elegir dentro de una fila (día o noche, densidad…), más bajo */
  compacto?: boolean
  className?: string
}) {
  const muelle = useMuelle({ stiffness: 520, damping: 40 })
  const caja = useRef<HTMLDivElement>(null)
  // la parada del tabulador es la elegida (o la primera, si lo elegido no está entre las opciones)
  const parada = opciones.some((o) => o.id === valor) ? valor : opciones[0]?.id
  const teclas = (e: KeyboardEvent) => {
    const j = vecina(opciones.map((o) => o.id), valor, e.key)
    if (j < 0) return
    e.preventDefault()
    onCambio(opciones[j]!.id)
    caja.current?.querySelectorAll<HTMLButtonElement>('button')[j]?.focus()
  }
  return (
    <div ref={caja} role={paneles ? 'tablist' : 'radiogroup'} aria-label={etiqueta} onKeyDown={teclas}
      className={cn('inline-flex max-w-full gap-0.5 justify-self-start overflow-x-auto vidrio rounded-3 border [scrollbar-width:none]', compacto ? 'p-0.5' : 'p-1', className)}>
      {opciones.map((o) => {
        const es = valor === o.id
        return (
          <button key={o.id} type="button" tabIndex={o.id === parada ? 0 : -1} onClick={() => onCambio(o.id)}
            {...(paneles ? { role: 'tab', 'aria-selected': es, id: `${id}-tab-${o.id}`, 'aria-controls': `${id}-panel-${o.id}` } : { role: 'radio', 'aria-checked': es })}
            className={cn('relative shrink-0 rounded-2 font-medium whitespace-nowrap transition-colors', compacto ? 'h-7 px-3 text-[12.5px]' : 'h-8 px-3.5 text-[13px]', es ? 'text-texto' : 'text-texto-2 hover:text-texto')}>
            {es && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-2 bg-s3" transition={muelle} />}
            <span className="relative">{o.texto}</span>
          </button>
        )
      })}
    </div>
  )
}
