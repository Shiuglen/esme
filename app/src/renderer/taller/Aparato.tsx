// El aparato de un motor (taller/aparato-geometria.ts) con los colores de la piel. Sin un fotograma en reposo: la tapa sube con una
// transición cuando empieza a trabajar y el piloto respira solo mientras trabaja o te espera (y nunca con «menos movimiento»).
import { useMemo } from 'react'
import { cn } from '../lib/cn'
import { aparatoDe, geometriaAparato, type Piloto } from './aparato-geometria'

const PILOTO: Record<Piloto, string> = { vivo: 'var(--acento)', atencion: 'var(--atencion)', peligro: 'var(--peligro)', exito: 'var(--exito)', apagado: 'var(--texto-3)' }

export function Aparato({ estado, ancho = 64, etiqueta, className }: { estado: string; ancho?: number; etiqueta?: string; className?: string }) {
  const g = useMemo(geometriaAparato, [])
  const a = aparatoDe(estado)
  const [, , w, h] = g.viewBox.split(' ').map(Number)
  const trazo = { stroke: 'var(--texto-2)', strokeWidth: 1, strokeLinejoin: 'round' as const, vectorEffect: 'non-scaling-stroke' as const }
  return (
    <svg viewBox={g.viewBox} width={ancho} height={(ancho * h) / w} role="img" aria-label={etiqueta} className={cn('overflow-visible', className)} data-estado={estado}>
      <polygon points={g.frente} fill="var(--superficie-2)" {...trazo} />
      <polygon points={g.lado} fill="var(--superficie-3)" {...trazo} />
      <g style={{ opacity: a.abierto ? 1 : 0, transition: 'opacity 400ms var(--curva, ease)' }}>
        {g.placas.map((p) => <polyline key={p} points={p} fill="none" stroke="var(--acento)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
      </g>
      <g style={{ transform: `translateY(${a.abierto ? -g.subida : 0}px)`, transition: 'transform 600ms var(--curva, ease)' }}>
        <polygon points={g.tapaArriba} fill="var(--superficie-1)" {...trazo} />
        <polygon points={g.tapaFrente} fill="var(--superficie-2)" {...trazo} />
        <polygon points={g.tapaLado} fill="var(--superficie-3)" {...trazo} />
      </g>
      <polygon points={g.pantalla} {...trazo} strokeWidth={0.75}
        fill={a.piloto === 'apagado' ? 'var(--fondo)' : `color-mix(in oklab, ${PILOTO[a.piloto]} ${a.abierto ? 34 : 24}%, var(--fondo))`} style={{ transition: 'fill 400ms' }} />
      {/* el piloto se ve a cualquier tamaño: a 64 px de ancho mide unos 7 px */}
      <circle cx={g.piloto.x} cy={g.piloto.y} r={10} fill={PILOTO[a.piloto]} stroke="var(--fondo)" strokeWidth={1.5} vectorEffect="non-scaling-stroke"
        className={cn(a.late && 'motion-safe:animate-[respirar_1.4s_ease-in-out_infinite]')} />
    </svg>
  )
}
