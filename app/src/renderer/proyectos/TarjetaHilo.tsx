// Un hilo del proyecto: en qué va, por qué espera y lo que puedes hacer con él. Abierto, su encargo, su lista de pasos y
// los ficheros que tocó. Hablarle es corregirle sin pararle (como en el Taller).
import { ArrowUp, ChevronDown } from 'lucide-react'
import { useState } from 'react'
import type { EstadoProyecto, Hilo } from '../../main/proyectos/modelo'
import { llevadoPor, type Plan } from '../../main/proyectos/plan'
import { cn } from '../lib/cn'
import { haceCuanto } from '../v1/asuntos'
import { Estado } from './Estado'
import { accionesDe, esperaDe, gasto, progresoDe } from './vista-proyecto'

const BOTON = { traer: 'Traer a casa', reintentar: 'Reintentar', parar: 'Parar', taller: 'Abrir en el Taller', decir: 'Decirle algo' } as const

export function TarjetaHilo({ h, e, plan, ahora, motor, onAccion, onDecir, onTaller }: {
  h: Hilo; e: EstadoProyecto; plan: Plan; ahora: number; motor?: (id: string) => string
  onAccion(a: 'traer' | 'reintentar' | 'parar', hilo: string): void
  onDecir(hilo: string, texto: string): Promise<boolean>
  onTaller(tarea: string): void
}) {
  const [abierta, setAbierta] = useState(false)
  const [diciendo, setDiciendo] = useState(false)
  const [texto, setTexto] = useState('')
  const titulo = (id: string) => `«${e.hilos[id]?.titulo ?? id}»`
  const pr = progresoDe(h)
  const espera = esperaDe(e, plan, h.id)
  const dentro = llevadoPor(e, h.id)
  const acciones = accionesDe(e, h.id)
  const decir = async () => { const x = texto.trim(); if (!x) return; if (await onDecir(h.id, x)) { setTexto(''); setDiciendo(false) } }
  const detalle = h.estado === 'trabajando' && pr.ahora ? `Paso ${Math.min(pr.hechos + 1, pr.total)} de ${pr.total}: ${pr.ahora}` : espera ?? h.motivo

  return (
    <article aria-label={h.titulo} className={cn('grid gap-2.5 rounded-4 border bg-s1 p-4', h.estado === 'te-espera' || h.estado === 'para-revisar' ? 'border-atencion/45' : h.estado === 'fallido' ? 'border-peligro/45' : 'border-linea')}>
      <div className="flex items-center justify-between gap-2">
        <Estado estado={h.estado} />
        <span className="truncate text-[11.5px] text-texto-3">{h.motor ? motor?.(h.motor) ?? h.motor : 'Lo elige Esme'}{h.ejecutor !== 'pc' ? ` · en ${h.ejecutor}` : ''}</span>
      </div>
      <button type="button" onClick={() => setAbierta((x) => !x)} aria-expanded={abierta} className="flex items-start justify-between gap-2 text-left">
        <span className="text-[14.5px] leading-snug font-medium text-texto">{h.titulo}</span>
        <ChevronDown className={cn('mt-0.5 size-4 shrink-0 text-texto-3 transition-transform', abierta && 'rotate-180')} />
      </button>
      {detalle && <p className="m-0 text-[12.5px] leading-snug text-texto-2">{detalle}</p>}
      {pr.total > 0 && (
        <div className="h-1 overflow-hidden rounded-full bg-s2" role="progressbar" aria-valuemin={0} aria-valuemax={pr.total} aria-valuenow={pr.hechos} aria-label={`${pr.hechos} de ${pr.total} pasos`}>
          <div className="h-full rounded-full bg-acento" style={{ width: `${(pr.hechos / pr.total) * 100}%` }} />
        </div>
      )}
      {dentro && <p className="m-0 text-[12px] text-texto-3">Su trabajo ya va dentro de {titulo(dentro)}: se trae con él.</p>}
      {h.lleva.length > 0 && <p className="m-0 text-[12px] text-texto-3">Lleva dentro el trabajo de {h.lleva.map(titulo).join(', ')}.</p>}
      <p className="m-0 text-[11.5px] text-texto-3">
        {[h.ficheros.length ? `${h.ficheros.length} ${h.ficheros.length === 1 ? 'fichero' : 'ficheros'}` : null, h.uso.coste > 0 ? gasto(h.uso.coste) : null, haceCuanto(h.actualizado, ahora)].filter(Boolean).join(' · ')}
      </p>

      {abierta && (
        <div className="grid gap-3 border-t border-linea pt-3">
          <p className="m-0 line-clamp-6 text-[13px] leading-relaxed whitespace-pre-wrap text-texto-2">{h.encargo}</p>
          {h.checklist.length > 0 && (
            <ol className="m-0 grid list-none gap-1 p-0" aria-label="Pasos">
              {h.checklist.map((p, i) => (
                <li key={i} className={cn('flex gap-2 text-[12.5px]', p.estado === 'hecho' ? 'text-texto-3 line-through' : p.estado === 'en-curso' ? 'text-texto' : 'text-texto-2')}>
                  <span aria-hidden className="w-3 shrink-0 text-center">{p.estado === 'hecho' ? '✓' : p.estado === 'en-curso' ? '›' : '·'}</span>{p.texto}
                </li>
              ))}
            </ol>
          )}
          {h.ficheros.length > 0 && (
            <div className="grid gap-0.5 font-mono text-[11.5px] text-texto-2">
              {h.ficheros.slice(0, 10).map((f) => <span key={f} className="truncate">{f}</span>)}
              {h.ficheros.length > 10 && <span className="text-texto-3">y {h.ficheros.length - 10} más</span>}
            </div>
          )}
          {h.dependeDe.length > 0 && <p className="m-0 text-[12px] text-texto-3">Va después de {h.dependeDe.map(titulo).join(', ')}.</p>}
        </div>
      )}

      {acciones.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {acciones.map((a, i) => (
            <button key={a} type="button"
              onClick={() => a === 'decir' ? setDiciendo((x) => !x) : a === 'taller' ? onTaller(h.tareas.at(-1)!) : onAccion(a, h.id)}
              className={cn('rounded-full px-3 py-1 text-[12.5px]', i === 0 && (a === 'traer' || a === 'reintentar') ? 'bg-acento font-medium text-sobre-acento' : 'border border-linea text-texto-2 hover:border-linea-fuerte hover:text-texto')}>
              {BOTON[a]}
            </button>
          ))}
        </div>
      )}
      {diciendo && (
        <div className="flex items-center gap-2 rounded-3 border border-linea bg-fondo px-3 py-1.5 focus-within:border-acento">
          <input autoFocus value={texto} onChange={(x) => setTexto(x.target.value)} onKeyDown={(x) => { if (x.key === 'Enter') void decir(); if (x.key === 'Escape') setDiciendo(false) }}
            aria-label={`Decirle algo a «${h.titulo}»`} placeholder={h.estado === 'trabajando' ? 'Corrígele sin pararle…' : 'Dile algo…'}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-texto outline-none placeholder:text-texto-3" />
          <button type="button" onClick={() => void decir()} disabled={!texto.trim()} aria-label="Enviar" className="grid size-6 place-items-center rounded-full bg-acento text-sobre-acento disabled:opacity-35"><ArrowUp className="size-3.5" /></button>
        </div>
      )}
    </article>
  )
}
