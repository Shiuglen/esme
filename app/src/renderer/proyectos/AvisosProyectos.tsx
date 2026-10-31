// Lo que te necesita de tus proyectos, en «Hoy» de Oficio: cada asunto con su proyecto, y lo que se puede contestar sin
// salir de ahí (una pregunta, traer a casa, reintentar). Lo demás, en el proyecto o en el Taller.
import type { ApiProyectos } from './api'
import { TarjetaDecision } from './TarjetaDecision'
import { useAhora, type AvisoProyecto } from './usar-proyecto'
import { botonesDe, necesitan, sinRepetir } from './vista-proyecto'
import { haceCuanto } from '../v1/asuntos'
import { cn } from '../lib/cn'

export function AvisosProyectos({ avisos, api, onAbrir, onTaller, yaEnHoy = new Set() }: {
  avisos: AvisoProyecto[]; api: ApiProyectos; onAbrir: ((proyecto: string) => void) | null; onTaller(tarea: string): void
  /** Las tareas que Hoy ya te pide por su lado (con el permiso y sus botones): sus hilos no salen dos veces. */
  yaEnHoy?: ReadonlySet<string>
}) {
  const ahora = useAhora()
  const filas = avisos.flatMap((p) => sinRepetir(necesitan(p.vista.bandeja), p.vista.estado, yaEnHoy).map((a) => ({ p, a })))
  if (!filas.length) return null
  return (
    <section aria-label="De tus proyectos" className="grid gap-3">
      <h2 className="m-0 text-[12px] font-medium tracking-[0.12em] text-acento uppercase">De tus proyectos · {filas.length}</h2>
      {filas.map(({ p, a }) => {
        const e = p.vista.estado
        const d = a.tipo === 'decision' ? e.decisiones[a.id] : undefined
        const botones = botonesDe(a, e)
        return (
          <article key={`${p.id}-${a.tipo}-${'hilo' in a ? a.hilo : a.tipo === 'decision' ? a.id : a.frase}`} className="grid gap-3 rounded-4 border border-linea bg-s1 p-5">
            <div className="flex items-baseline justify-between gap-4">
              <h3 className="m-0 font-display text-[18px] font-normal">{p.nombre}</h3>
              <span className="shrink-0 text-[12px] text-texto-3">{haceCuanto(a.desde, ahora)}</span>
            </div>
            <p className="m-0 text-[14.5px] leading-relaxed text-texto-2">{a.frase}</p>
            <div className="flex flex-wrap gap-2">
              {d && <TarjetaDecision d={d} e={e} ahora={ahora} compacta onElegir={(i) => void api.pedir(p.id, { que: 'decidir', decision: d.id, elegida: i })} />}
              {botones.map((b, i) => (
                <button key={b.que} type="button"
                  onClick={() => b.que === 'taller' ? onTaller(b.tarea) : b.que === 'traer' ? void api.traer(p.id, b.hilo) : b.que === 'reintentar' ? void api.reintentar(p.id, b.hilo) : void api.pedir(p.id, { que: 'ajustar', cambios: { estado: 'hecho' } })}
                  className={cn('rounded-full px-4 py-1.5 text-[13px]', i === 0 ? 'bg-acento font-medium text-sobre-acento' : 'border border-linea text-texto hover:border-linea-fuerte')}>
                  {b.que === 'taller' ? 'Abrir en el Taller' : b.que === 'traer' ? 'Traer a casa' : b.que === 'reintentar' ? 'Reintentar' : 'Darlo por hecho'}
                </button>
              ))}
              {onAbrir && <button type="button" onClick={() => onAbrir(p.id)} className="rounded-full px-4 py-1.5 text-[13px] text-texto-2 hover:text-texto">Ver el proyecto</button>}
            </div>
          </article>
        )
      })}
    </section>
  )
}
