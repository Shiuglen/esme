// La página Proyectos: la lista de tus proyectos (cuánto va hecho y qué te necesita), crear uno desde una plantilla y
// abrirlo. Habla con la app por `api` (main/ipc-proyectos.ts); el laboratorio le pasa una de mentira con las mismas reglas.
import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ResumenProyecto } from '../../main/proyectos/canales'
import { cn } from '../lib/cn'
import { haceCuanto } from '../v1/asuntos'
import { proyectos as apiDeCasa, type ApiProyectos } from './api'
import { FONDO } from './Estado'
import { NuevoProyecto } from './NuevoProyecto'
import { ProyectoAbierto } from './ProyectoAbierto'
import { useAhora, useProyectos } from './usar-proyecto'
import { barra, ESTADOS, gasto, resumenDeCuentas } from './vista-proyecto'

type Vista = { que: 'lista' } | { que: 'nuevo' } | { que: 'abierto'; id: string }

// el último «abre este proyecto» que llegó de fuera (de «Hoy»): sobrevive a que la página se vuelva a montar, para que
// volver a Proyectos más tarde no reabra el mismo proyecto
let pedidoAtendido = 0

export function Proyectos({ api = apiDeCasa, onTaller, elegirCarpeta, motores, inicial, abrir }: {
  api?: ApiProyectos; onTaller(tarea: string): void; elegirCarpeta?: () => Promise<string | null>
  /** Los motores del Taller, para llamar a cada uno por su nombre. */
  motores?: Array<{ id: string; nombre: string }>; inicial?: Vista
  /** Abre un proyecto desde fuera (cada `n` nuevo, una vez). */
  abrir?: { id: string; n: number } | null
}) {
  const [vista, setVista] = useState<Vista>(() => {
    if (abrir && abrir.n > pedidoAtendido) { pedidoAtendido = abrir.n; return { que: 'abierto', id: abrir.id } }
    return inicial ?? { que: 'lista' }
  })
  useEffect(() => { if (abrir && abrir.n > pedidoAtendido) { pedidoAtendido = abrir.n; setVista({ que: 'abierto', id: abrir.id }) } }, [abrir])
  const ahora = useAhora()
  const motor = (id: string) => motores?.find((m) => m.id === id)?.nombre ?? id
  if (vista.que === 'nuevo') return <NuevoProyecto api={api} elegirCarpeta={elegirCarpeta} onCancelar={() => setVista({ que: 'lista' })} onCreado={(id) => setVista({ que: 'abierto', id })} />
  if (vista.que === 'abierto') return <ProyectoAbierto api={api} id={vista.id} ahora={ahora} motor={motor} onTaller={onTaller} onVolver={() => setVista({ que: 'lista' })} />
  return <Lista api={api} ahora={ahora} onNuevo={() => setVista({ que: 'nuevo' })} onAbrir={(id) => setVista({ que: 'abierto', id })} />
}

function Lista({ api, ahora, onNuevo, onAbrir }: { api: ApiProyectos; ahora: number; onNuevo(): void; onAbrir(id: string): void }) {
  const { lista, error } = useProyectos(api)
  const [vistos, setVistos] = useState<'activos' | 'todos'>('activos')
  const activos = lista?.filter((p) => p.estado === 'activo' || p.estado === 'pausado') ?? []
  const mostrados = vistos === 'activos' ? activos : lista ?? []
  // lo que te necesita primero; luego lo más reciente
  const orden = [...mostrados].sort((a, b) => (b.teNecesita > 0 ? 1 : 0) - (a.teNecesita > 0 ? 1 : 0) || b.actualizado - a.actualizado)

  return (
    <div className="mx-auto grid max-w-[1120px] content-start gap-6 px-8 py-8 max-md:px-4 max-md:py-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="m-0 font-display text-[36px] leading-[1.08] font-normal tracking-[-0.02em] text-texto max-md:text-[30px]">Proyectos</h1>
          <p className="m-0 max-w-[60ch] text-[14.5px] leading-relaxed text-texto-2">Un objetivo grande, repartido en hilos que trabajan a la vez. Tú hablas con la coordinadora.</p>
        </div>
        <button type="button" onClick={onNuevo} className="inline-flex items-center gap-1.5 rounded-full bg-acento px-4 py-2 text-[13.5px] font-medium text-sobre-acento"><Plus className="size-4" />Nuevo proyecto</button>
      </div>
      {error && <p role="alert" className="m-0 text-[13.5px] text-peligro">{error}</p>}
      {!lista && !error && <p className="m-0 text-[14px] text-texto-3">Leyendo tus proyectos…</p>}
      {lista && !lista.length && (
        <div className="grid justify-items-start gap-3 rounded-4 border border-dashed border-linea p-6">
          <p className="m-0 font-display text-[21px] text-texto">Todavía no hay proyectos</p>
          <p className="m-0 max-w-[60ch] text-[14px] leading-relaxed text-texto-2">
            Empieza por una plantilla («Una función nueva», «Arreglar un fallo», «Investigar a lo ancho»…) o en blanco. Cada hilo trabaja en una copia aparte: nada cambia en tus ficheros hasta que traes su trabajo a casa.
          </p>
          <button type="button" onClick={onNuevo} className="rounded-full bg-acento px-4 py-1.5 text-[13px] font-medium text-sobre-acento">Elegir una plantilla</button>
        </div>
      )}
      {lista && lista.length > activos.length && (
        <div className="flex gap-3 text-[12.5px]">
          {(['activos', 'todos'] as const).map((x) => (
            <button key={x} type="button" aria-pressed={vistos === x} onClick={() => setVistos(x)} className={cn(vistos === x ? 'font-medium text-texto' : 'text-texto-3 hover:text-texto')}>
              {x === 'activos' ? `En marcha (${activos.length})` : `Todos (${lista.length})`}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
        {orden.map((p) => <Tarjeta key={p.id} p={p} ahora={ahora} onAbrir={() => onAbrir(p.id)} />)}
      </div>
    </div>
  )
}

function Tarjeta({ p, ahora, onAbrir }: { p: ResumenProyecto; ahora: number; onAbrir(): void }) {
  const tramos = barra(p.hilos)
  return (
    <button type="button" onClick={onAbrir} className="grid content-start gap-3 rounded-4 border border-linea bg-s1 p-5 text-left transition-colors hover:border-linea-fuerte">
      <span className="flex items-start justify-between gap-3">
        <span className="font-display text-[20px] leading-snug text-texto">{p.nombre}</span>
        {p.teNecesita > 0 && <span className="shrink-0 rounded-full bg-atencion px-2 py-0.5 text-[11.5px] font-medium text-fondo">Te necesita · {p.teNecesita}</span>}
      </span>
      <span className="line-clamp-2 text-[13.5px] leading-snug text-texto-2">{p.objetivo}</span>
      <span className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-s2" aria-hidden>
        {tramos.map((t) => <span key={t.estado} className={cn('h-full', FONDO[ESTADOS[t.estado].tono])} style={{ width: `${t.parte * 100}%` }} />)}
      </span>
      <span className="text-[12px] text-texto-2">{resumenDeCuentas(p.hilos)}</span>
      <span className="text-[11.5px] text-texto-3">{p.estado === 'activo' ? '' : p.estado === 'pausado' ? 'En pausa · ' : p.estado === 'hecho' ? 'Hecho · ' : 'Archivado · '}{gasto(p.coste)} · {haceCuanto(p.actualizado, ahora)}</span>
    </button>
  )
}
