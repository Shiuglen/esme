// «Me acuerdo: …» (P0-1, esquema «Pides»): antes de contestar, lo que tu memoria ya sabía de lo que pides, con lo concreto
// y de cuándo es (taller/me-acuerdo.ts). Es la pareja de «Aprendí: …» (FilaAprendido), que va al final: lo que entra y
// lo que sale de tu memoria se dicen igual. Lo usan la conversación de Oficio y el Taller. Con `parecidas` (la hoja,
// v1/hoja-memoria.ts), dice también qué tareas de antes le pasó a la IA y cómo acabaron.
import { Brain } from 'lucide-react'
import { cn } from '../lib/cn'
import { meAcuerdo, type Primero } from './me-acuerdo'
import type { ParecidaDicha } from '../v1/hoja-memoria'

/** `margen`: como nota al margen de la hoja (v1/hoja.ts), apilada y con su raya de memoria. */
export function FilaMeAcuerdo({ recuerdos, primero, parecidas, onAbrir, ahora, margen = false }: {
  recuerdos: number; primero?: Primero; ahora?: number; margen?: boolean
  parecidas?: { lista: ParecidaDicha[]; mas: number } | null; onAbrir?(tarea: string): void
}) {
  const m = meAcuerdo({ recuerdos, primero }, ahora)
  // sin nada tuyo que recordar, solo las tareas parecidas: no se dice «0 cosas tuyas»
  const soloParecidas = !primero && recuerdos === 0 && !!parecidas
  return (
    <p className={cn('m-0 text-texto-2', margen ? 'grid gap-1 border-l-2 border-memoria/50 pl-3 text-[12.5px] leading-[1.55]' : 'flex items-baseline gap-2 text-[13px]')}
      title="Lo que tu memoria ya sabía de lo que pides: Esme empieza con esto, sin que tengas que pegárselo">
      {!margen && <Brain className="size-3.5 shrink-0 translate-y-0.5 text-memoria" strokeWidth={1.5} aria-hidden />}
      <span className="min-w-0 flex-1">
        {!soloParecidas && <>
          <span className="font-medium text-memoria">{margen && <Brain className="mr-1 inline size-3.5 -translate-y-px" strokeWidth={1.5} aria-hidden />}{primero ? 'Me acuerdo:' : 'Me acuerdo de'}</span> {m.texto}
          {m.detalle && <span className="block text-[12px] text-texto-3">{m.detalle}</span>}
        </>}
        {parecidas && <Parecidas p={parecidas} primera={soloParecidas} margen={margen} {...(onAbrir ? { onAbrir } : {})} />}
      </span>
    </p>
  )
}

/** «Le pasé 2 tareas parecidas: «Arreglar el login» (la corregiste: «usa pnpm») y «Publicar la web» (te la quedaste).» */
function Parecidas({ p, primera, margen, onAbrir }: { p: { lista: ParecidaDicha[]; mas: number }; primera: boolean; margen: boolean; onAbrir?(tarea: string): void }) {
  const n = p.lista.length + p.mas
  const cabeza = `${n === 1 ? 'una tarea parecida' : `${n} tareas parecidas`}`
  return (
    <span className={cn('block', !primera && 'mt-1')}>
      {primera
        ? <span className="font-medium text-memoria">{margen && <Brain className="mr-1 inline size-3.5 -translate-y-px" strokeWidth={1.5} aria-hidden />}Le pasé {cabeza}:</span>
        : <span className="text-texto-2">Y le pasé {cabeza}:</span>}{' '}
      {p.lista.map((x, i) => (
        <span key={x.tarea}>
          {i > 0 && (i === p.lista.length - 1 && !p.mas ? ' y ' : ', ')}
          {x.abrir && onAbrir
            ? <button type="button" onClick={() => onAbrir(x.tarea)} className="inline text-left text-texto underline-offset-4 hover:underline">«{x.titulo}»</button>
            : <span className="text-texto">«{x.titulo}»</span>}
          {x.como && <span className="text-texto-3"> ({x.como})</span>}
        </span>
      ))}
      {p.mas > 0 && <span> y {p.mas} más</span>}.
    </span>
  )
}
