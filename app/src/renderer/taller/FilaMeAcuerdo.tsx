// «Me acuerdo: …» (P0-1, esquema «Pides»): antes de contestar, lo que tu memoria ya sabía de lo que pides, con lo concreto
// y de cuándo es (taller/me-acuerdo.ts). Es la pareja de «Aprendí: …» (FilaAprendido), que va al final: lo que entra y
// lo que sale de tu memoria se dicen igual. Lo usan la conversación de Oficio y el Taller.
import { Brain } from 'lucide-react'
import { meAcuerdo, type Primero } from './me-acuerdo'

export function FilaMeAcuerdo({ recuerdos, primero, ahora }: { recuerdos: number; primero?: Primero; ahora?: number }) {
  const m = meAcuerdo({ recuerdos, primero }, ahora)
  return (
    <p className="m-0 flex items-baseline gap-2 text-[13px] text-texto-2"
      title="Lo que tu memoria ya sabía de lo que pides: Esme empieza con esto, sin que tengas que pegárselo">
      <Brain className="size-3.5 shrink-0 translate-y-0.5" strokeWidth={1.5} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-medium text-texto">{primero ? 'Me acuerdo:' : 'Me acuerdo de'}</span> {m.texto}
        {m.detalle && <span className="block text-[12px] text-texto-3">{m.detalle}</span>}
      </span>
    </p>
  )
}
