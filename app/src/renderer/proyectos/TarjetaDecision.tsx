// Una pregunta de la coordinadora: la recomendada destacada y lo que pasa con cada opción. Mientras está abierta, el
// trabajo sigue por la recomendada, salvo que lo que viene no tenga vuelta atrás (entonces se dice que espera).
import { Check } from 'lucide-react'
import type { Decision, EstadoProyecto } from '../../main/proyectos/modelo'
import { cn } from '../lib/cn'
import { haceCuanto } from '../v1/asuntos'
import { nombreDe } from './vista-proyecto'

export function TarjetaDecision({ d, e, ahora, onElegir, compacta }: {
  d: Decision; e: EstadoProyecto; ahora: number; onElegir(i: number): void; compacta?: boolean
}) {
  const sobre = d.hilo ? e.hilos[d.hilo]?.titulo : undefined
  const rec = d.opciones[d.recomendada]?.etiqueta
  if (d.estado !== 'abierta') {
    const elegida = d.elegida !== undefined ? d.opciones[d.elegida]?.etiqueta : undefined
    return (
      <div className="grid gap-1 rounded-4 border border-linea px-4 py-3">
        <p className="m-0 text-[14px] text-texto-2">{d.pregunta}</p>
        <p className="m-0 inline-flex items-center gap-1.5 text-[12.5px] text-texto-3">
          {elegida ? <><Check className="size-3.5 text-exito" />{d.quien ? nombreDe(d.quien, e) : 'Tú'} eligió «{elegida}»</> : 'Se retiró la pregunta'}
          {d.cuando ? ` · ${haceCuanto(d.cuando, ahora)}` : ''}
        </p>
      </div>
    )
  }
  if (compacta) return (
    <div className="flex flex-wrap gap-2">
      {d.opciones.map((o, i) => (
        <button key={i} type="button" onClick={() => onElegir(i)} title={o.consecuencia}
          className={cn('rounded-full px-3.5 py-1 text-[13px]', i === d.recomendada ? 'bg-acento font-medium text-sobre-acento' : 'border border-linea text-texto hover:border-linea-fuerte')}>{o.etiqueta}</button>
      ))}
    </div>
  )
  return (
    <div className="grid gap-3 rounded-4 border border-atencion/50 bg-s1 p-4">
      <span className="text-[11.5px] font-medium tracking-[0.1em] text-atencion uppercase">
        {d.bloquea ? (sobre ? `«${sobre}» espera tu respuesta` : 'No sigo sin tu respuesta') : `Te pregunta · mientras, sigo por «${rec}»`}
      </span>
      <p className="m-0 font-display text-[19px] leading-snug text-texto">{d.pregunta}</p>
      {d.motivo && <p className="m-0 text-[13.5px] leading-relaxed text-texto-2">{d.motivo}</p>}
      <div className="grid gap-2">
        {d.opciones.map((o, i) => (
          <button key={i} type="button" onClick={() => onElegir(i)}
            className={cn('grid gap-0.5 rounded-3 border px-3.5 py-2.5 text-left transition-colors', i === d.recomendada ? 'border-acento bg-acento-velo' : 'border-linea hover:border-linea-fuerte')}>
            <span className="flex items-center gap-2 text-[14px] font-medium text-texto">{o.etiqueta}
              {i === d.recomendada && <span className="rounded-full bg-acento px-2 py-px text-[10.5px] font-medium text-sobre-acento">Recomendada</span>}
            </span>
            {o.consecuencia && <span className="text-[12.5px] leading-snug text-texto-2">{o.consecuencia}</span>}
          </button>
        ))}
      </div>
    </div>
  )
}
