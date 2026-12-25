// Una sola anatomía para todas las páginas de Esme: la cabecera (título y una frase de para qué sirve), las secciones con
// su cuenta, los avisos, lo vacío y lo que falló. Antes cada página traía la suya: títulos de 32 a 78 px, en negrita o
// en cursiva, etiquetas en mayúsculas espaciadas, avisos ámbar repetidos y errores en rojo crudo. Aquí se decide una vez.
// Por debajo, las piezas de shadcn (Alert y Empty) vestidas con los roles de la piel.
import { useId, type ReactNode } from 'react'
import { CircleAlert, Info, TriangleAlert, type LucideIcon } from 'lucide-react'
import { cn } from '../lib/cn'
import { Alert, AlertDescription, AlertTitle } from '../ui/alert'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '../ui/empty'

/** La página: un título en la letra de la casa, una frase que dice para qué sirve y, si hace falta, sus acciones. */
export function Pagina({ titulo, entrada, acciones, pestanas, ancho = 'normal', className, children }: {
  titulo: ReactNode
  entrada?: ReactNode
  acciones?: ReactNode
  /** las pestañas de la página, debajo de la cabecera */
  pestanas?: ReactNode
  /** «ancho» para lo que necesita sitio (gráficas, rejillas); lo normal se lee mejor estrecho */
  ancho?: 'normal' | 'ancho'
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={cn('mx-auto grid w-full content-start gap-8 px-8 pt-10 pb-20 max-md:gap-6 max-md:px-4 max-md:pt-6', ancho === 'ancho' ? 'max-w-[1120px]' : 'max-w-[896px]', className)}>
      <header className="grid gap-5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="grid min-w-0 gap-2">
            <h1 className="m-0 font-display text-[36px] leading-[1.08] font-normal tracking-[-0.02em] text-balance text-texto max-md:text-[30px]">{titulo}</h1>
            {entrada && <p className="m-0 max-w-[64ch] text-[15px] leading-relaxed text-pretty text-texto-2">{entrada}</p>}
          </div>
          {acciones && <div className="flex shrink-0 flex-wrap items-center gap-2">{acciones}</div>}
        </div>
        {pestanas}
      </header>
      {children}
    </div>
  )
}

/** Un grupo de la página: su nombre en minúsculas, cuántos hay y, a la derecha, lo que se puede hacer con él. */
export function Seccion({ titulo, cuenta, accion, className, children }: {
  titulo: ReactNode
  cuenta?: number
  accion?: ReactNode
  className?: string
  children?: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn('grid gap-2', className)}>
      <div className="flex min-h-6 items-center justify-between gap-3 px-1">
        <h2 id={id} className="m-0 text-[12.5px] font-medium text-texto-2">
          {titulo}{cuenta !== undefined && <span className="ml-1.5 font-normal text-texto-3 tabular-nums">{cuenta.toLocaleString('es-ES')}</span>}
        </h2>
        {accion}
      </div>
      {children}
    </section>
  )
}

const TONO = {
  info: { icono: Info, caja: 'border-linea bg-s1/60', icon: 'text-texto-3' },
  atencion: { icono: CircleAlert, caja: 'border-atencion/35 bg-atencion/8', icon: 'text-atencion' },
  mal: { icono: TriangleAlert, caja: 'border-peligro/35 bg-peligro/8', icon: 'text-peligro' },
} as const

/** Un aviso con salida: qué pasa, qué significa y, si hay algo que hacer, el botón. El color va en el icono y el borde;
 *  el texto se lee siempre en el color de la letra (un párrafo rojo entero grita y se lee peor). */
export function Aviso({ tono = 'info', titulo, children, accion, icono, className }: {
  tono?: keyof typeof TONO
  titulo?: ReactNode
  children?: ReactNode
  accion?: ReactNode
  icono?: LucideIcon
  className?: string
}) {
  const t = TONO[tono]
  const Icono = icono ?? t.icono
  return (
    <Alert role={tono === 'mal' ? 'alert' : 'status'} className={cn('rounded-3 text-texto has-[>svg]:gap-x-2.5', t.caja, accion && 'pr-3', className)}>
      <Icono aria-hidden className={cn('size-4', t.icon)} strokeWidth={2} />
      <div className="col-start-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="grid min-w-0 flex-1 gap-0.5">
          {titulo && <AlertTitle className="col-start-auto line-clamp-none text-[13.5px] font-medium tracking-normal text-texto">{titulo}</AlertTitle>}
          {children && <AlertDescription className="col-start-auto text-[13px] leading-snug text-pretty text-texto-2">{children}</AlertDescription>}
        </div>
        {accion && <div className="flex shrink-0 items-center gap-2">{accion}</div>}
      </div>
    </Alert>
  )
}

/** Lo vacío nunca es un callejón: qué irá aquí, por qué aún no hay nada y el primer paso. */
export function Vacio({ icono: Icono, titulo, children, accion, className }: {
  icono: LucideIcon
  titulo: ReactNode
  children?: ReactNode
  accion?: ReactNode
  className?: string
}) {
  return (
    <Empty className={cn('rounded-4 border border-dashed border-linea bg-s1/30 px-6 py-12 md:py-14', className)}>
      <EmptyHeader className="max-w-[46ch] gap-1.5">
        <EmptyMedia variant="icon" className="mb-2 size-10 rounded-3 bg-s2 text-texto-2"><Icono aria-hidden className="size-[18px]" strokeWidth={1.75} /></EmptyMedia>
        <EmptyTitle className="text-[15.5px] font-medium tracking-normal text-texto">{titulo}</EmptyTitle>
        {children && <EmptyDescription className="text-[13.5px] leading-relaxed text-pretty text-texto-2">{children}</EmptyDescription>}
      </EmptyHeader>
      {accion && <EmptyContent className="max-w-none flex-row flex-wrap justify-center gap-2">{accion}</EmptyContent>}
    </Empty>
  )
}
