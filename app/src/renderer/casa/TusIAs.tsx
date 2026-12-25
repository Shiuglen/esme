// Tus IAs, arriba a la derecha: cada proveedor con su icono dentro de un anillo que es lo que le queda de su ventana (el
// color dice si va justa o agotada), un punto que respira mientras trabaja y otro ámbar si algo suyo te espera. Quieto
// en reposo: lo único que se mueve es el punto de la que trabaja. Pulsar una lleva a tus conexiones.
import { Brain, KeyRound } from 'lucide-react'
import { memo, useMemo } from 'react'
import type { Tarjeta } from '../../main/conexiones/componer'
import type { MotorTaller, TareaTaller } from '../lib/bridge'
import { cn } from '../lib/cn'
import { IconoProveedor } from '../marca/IconoProveedor'
import { tusIAs, type IA } from './tus-ias'
import { useTarjetas } from './use-tarjetas'

const R = 13, LARGO = 2 * Math.PI * R
const COLOR_TONO = { normal: 'var(--acento)', atencion: 'var(--atencion)', peligro: 'var(--peligro)' } as const

/** El icono de una IA: el de su marca; «Tus claves», una llave; lo que no tiene icono, su inicial. */
export function IconoIA({ id, nombre, px = 16, className }: { id: string; nombre: string; px?: number; className?: string }) {
  if (id === 'claves') return <KeyRound aria-hidden className={cn('text-texto-2', className)} style={{ width: px, height: px }} />
  // tu memoria, cuando lo que choca no lo dijo ninguna IA con nombre (casa/decision-memoria.ts)
  if (id === 'memoria') return <Brain aria-hidden className={cn('text-texto-2', className)} style={{ width: px, height: px }} />
  return <IconoProveedor de={id} nombre={nombre} px={px} {...(className ? { className } : {})} />
}

function dichoDe(ia: IA): string {
  const partes = [ia.etiqueta]
  if (ia.anillo) partes.push(ia.anillo.queda !== null && ia.anillo.dicho !== 'agotada' ? `queda ${ia.anillo.queda} %` : ia.anillo.dicho)
  if (ia.trabajando) partes.push(ia.trabajando === 1 ? '1 trabajando' : `${ia.trabajando} trabajando`)
  if (ia.teNecesita) partes.push(ia.teNecesita === 1 ? '1 te necesita' : `${ia.teNecesita} te necesitan`)
  return partes.join(' · ')
}

function Anillo({ ia }: { ia: IA }) {
  const queda = ia.anillo?.queda
  return (
    <svg viewBox="0 0 32 32" aria-hidden className="absolute inset-0 size-full -rotate-90">
      <circle cx="16" cy="16" r={R} fill="none" strokeWidth="2" style={{ stroke: 'var(--linea)' }} />
      {queda != null && queda > 0 && (
        <circle cx="16" cy="16" r={R} fill="none" strokeWidth="2" strokeLinecap="round"
          strokeDasharray={`${(LARGO * queda) / 100} ${LARGO}`} style={{ stroke: COLOR_TONO[ia.anillo!.tono] }} />
      )}
      {queda === 0 && <circle cx="16" cy="16" r={R} fill="none" strokeWidth="2" strokeDasharray="2 3" style={{ stroke: 'var(--peligro)' }} />}
    </svg>
  )
}

type Props = { tareas: TareaTaller[]; motores: MotorTaller[]; onAbrir(): void; /** Solo para el laboratorio: conexiones de ejemplo. */ tarjetas?: Tarjeta[] }

export const TusIAs = memo(function TusIAs(p: Props) {
  const vivas = useTarjetas()
  const tarjetas = p.tarjetas ?? vivas.tarjetas
  const ias = useMemo(() => tusIAs(tarjetas, p.motores, p.tareas, vivas.ahora).slice(0, 6), [tarjetas, p.motores, p.tareas, vivas.ahora])
  if (!ias.length) return null
  return (
    <div role="group" aria-label="Tus IAs" className="flex items-center gap-1 max-lg:hidden">
      {ias.map((ia) => (
        <button key={ia.id} type="button" onClick={p.onAbrir} title={dichoDe(ia)} aria-label={dichoDe(ia)}
          className="relative grid size-8 place-items-center rounded-full transition-colors hover:bg-s1">
          <Anillo ia={ia} />
          <IconoIA id={ia.id} nombre={ia.nombre} px={15} className={cn(ia.anillo?.queda === 0 && 'opacity-45 grayscale')} />
          {ia.teNecesita > 0
            ? <span className="absolute right-0.5 bottom-0.5 size-2 rounded-full bg-atencion ring-2 ring-fondo" />
            : ia.trabajando > 0 && <span className="absolute right-0.5 bottom-0.5 size-2 rounded-full bg-acento ring-2 ring-fondo motion-safe:animate-[respirar_1.6s_ease-in-out_infinite]" />}
        </button>
      ))}
    </div>
  )
})
