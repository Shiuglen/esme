// «Me acuerdo: …» (P0-1, esquema «Pides»): antes de contestar, lo que tu memoria ya sabía de lo que pides, con lo concreto
// y de cuándo es (taller/me-acuerdo.ts). Es la pareja de «Aprendí: …» (FilaAprendido), que va al final: lo que entra y
// lo que sale de tu memoria se dicen igual. Lo usan la conversación de Oficio y el Taller.
import { Brain } from 'lucide-react'
import { cn } from '../lib/cn'
import { meAcuerdo, type Primero } from './me-acuerdo'

/** `margen`: como nota al margen de la hoja (v1/hoja.ts), apilada y con su raya de memoria. */
export function FilaMeAcuerdo({ recuerdos, primero, ahora, margen = false }: { recuerdos: number; primero?: Primero; ahora?: number; margen?: boolean }) {
  const m = meAcuerdo({ recuerdos, primero }, ahora)
  return (
    <p className={cn('m-0 text-texto-2', margen ? 'grid gap-1 border-l-2 border-memoria/50 pl-3 text-[12.5px] leading-[1.55]' : 'flex items-baseline gap-2 text-[13px]')}
      title="Lo que tu memoria ya sabía de lo que pides: Esme empieza con esto, sin que tengas que pegárselo">
      {!margen && <Brain className="size-3.5 shrink-0 translate-y-0.5 text-memoria" strokeWidth={1.5} aria-hidden />}
      <span className="min-w-0 flex-1">
        <span className="font-medium text-memoria">{margen && <Brain className="mr-1 inline size-3.5 -translate-y-px" strokeWidth={1.5} aria-hidden />}{primero ? 'Me acuerdo:' : 'Me acuerdo de'}</span> {m.texto}
        {m.detalle && <span className="block text-[12px] text-texto-3">{m.detalle}</span>}
      </span>
    </p>
  )
}
