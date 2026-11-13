// El medidor: cuánto queda de algo (una cuota, una ventana), como el depósito de un coche: lleno es todo y vacío, nada.
// Es el `Meter` de Base UI, que lo anuncia a los lectores de pantalla como una medida y no como una tarea en curso, con
// los colores de Esme. Tiene dos formas: la barra y el anillo (alrededor de un icono, para verlo de un vistazo). La cifra
// rueda con NumberFlow cuando llega un dato nuevo. En reposo no se mueve nada.
import { Meter as Base } from '@base-ui/react/meter'
import NumberFlow from '@number-flow/react'
import { useEffect, useState } from 'react'
import { cn } from '../lib/cn'

export type TonoMedidor = 'normal' | 'atencion' | 'peligro'
const RELLENO: Record<TonoMedidor, string> = { normal: 'bg-acento', atencion: 'bg-atencion', peligro: 'bg-peligro' }
const TRAZO: Record<TonoMedidor, string> = { normal: 'stroke-acento', atencion: 'stroke-atencion', peligro: 'stroke-peligro' }
const entre = (n: number) => Math.min(100, Math.max(0, n))

/** La llegada: el medidor nace vacío y se llena una vez, al entrar en pantalla. Después solo se mueve si cambia el dato. */
function useLlegada(): boolean {
  const [llegado, setLlegado] = useState(false)
  useEffect(() => { const id = requestAnimationFrame(() => setLlegado(true)); return () => cancelAnimationFrame(id) }, [])
  return llegado
}

/** La barra. `dicho` es lo que oye un lector de pantalla y lo que se lee cuando no queda nada («agotada») o no hay dato. */
/** `cifra`: lo que queda dicho en su unidad («quedan 37 de 50», «quedan 12,80 US$ de 20,00 US$») en vez del porcentaje. */
export function Medidor({ valor, etiqueta, dicho, cifra, tono = 'normal', className }: { valor: number; etiqueta: string; dicho: string; cifra?: string; tono?: TonoMedidor; className?: string }) {
  const llegado = useLlegada()
  const queda = entre(valor)
  return (
    <Base.Root value={llegado ? queda : 0} aria-valuetext={dicho} className={cn('grid gap-1.5', className)}>
      <div className="flex h-[18px] items-center justify-between gap-3">
        <Base.Label className="text-[12px] whitespace-nowrap text-texto-3">{etiqueta}</Base.Label>
        <span className="text-[12px] whitespace-nowrap tabular-nums text-texto-2">{queda > 0 ? cifra ?? <NumberFlow value={llegado ? queda : 0} prefix="queda " suffix=" %" locales="es-ES" /> : dicho}</span>
      </div>
      <Base.Track className={cn('h-1 overflow-hidden rounded-full', tono === 'peligro' && queda <= 0 ? 'bg-peligro/40' : 'bg-linea-fuerte')}>
        <Base.Indicator className={cn('h-full rounded-full transition-[width] duration-700 ease-out', RELLENO[tono])} />
      </Base.Track>
    </Base.Root>
  )
}

/** El anillo: lo mismo, alrededor de lo que le pongas dentro (el icono de un proveedor). Sin dato (`valor` null) no es una
 *  medida: queda el aro apagado y no se anuncia ningún número. */
export function MedidorAnillo({ valor, etiqueta, dicho, tono = 'normal', px = 44, grosor = 3, children, className }: { valor: number | null; etiqueta: string; dicho: string; tono?: TonoMedidor; px?: number; grosor?: number; children?: React.ReactNode; className?: string }) {
  const llegado = useLlegada()
  const r = (px - grosor) / 2, largo = 2 * Math.PI * r
  const queda = valor === null ? null : entre(valor)
  const aro = (
    <svg viewBox={`0 0 ${px} ${px}`} className="absolute inset-0 size-full -rotate-90" aria-hidden>
      <circle cx={px / 2} cy={px / 2} r={r} fill="none" strokeWidth={grosor} className={queda === 0 ? 'stroke-peligro/40' : queda === null && tono !== 'normal' ? cn(TRAZO[tono], 'opacity-45') : 'stroke-linea-fuerte'} />
      {queda !== null && queda > 0 && (
        <circle cx={px / 2} cy={px / 2} r={r} fill="none" strokeWidth={grosor} strokeLinecap="round" strokeDasharray={largo} strokeDashoffset={largo * (1 - (llegado ? queda : 0) / 100)}
          className={cn('transition-[stroke-dashoffset] duration-700 ease-out', TRAZO[tono])} />)}
    </svg>
  )
  const caja = cn('relative grid shrink-0 place-items-center', className)
  if (queda === null) return <div role="img" aria-label={`${etiqueta}: ${dicho}`} className={caja} style={{ width: px, height: px }}>{aro}{children}</div>
  return <Base.Root value={queda} aria-label={etiqueta} aria-valuetext={dicho} className={caja} style={{ width: px, height: px }}>{aro}{children}</Base.Root>
}
