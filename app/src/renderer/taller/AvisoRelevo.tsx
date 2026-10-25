// El relevo automático a la vista (taller.ts → relevoAutomatico): la tarea cuyo motor se quedó sin cuota o sin cuenta
// apunta a la que siguió con su trabajo, y la continuación apunta a la de antes. Lo usan el detalle de la tarea y el
// laboratorio (?pieza=relevo).
import { ArrowRight, Repeat2 } from 'lucide-react'
import type { TareaTaller } from '../lib/bridge'

export function AvisoRelevo({ t, onIrA }: { t: Pick<TareaTaller, 'relevoDe' | 'relevoA'>; onIrA?(id: string): void }) {
  if (!t.relevoA && !t.relevoDe) return null
  const ir = (id: string, texto: string) => onIrA && (
    <button key={id} type="button" onClick={() => onIrA(id)}
      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-linea px-2.5 text-[12.5px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">
      {texto}<ArrowRight className="size-3.5" strokeWidth={1.75} />
    </button>
  )
  return (
    <div role="status" className="mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-3 border border-acento/30 bg-acento-velo/50 px-4 py-2.5 text-[13px] text-texto-2">
      <Repeat2 className="size-4 shrink-0 text-acento" strokeWidth={1.75} aria-hidden />
      {/* un ancho mínimo: sin él, en ventanas estrechas el texto se encogía a una palabra por línea en vez de bajar el botón */}
      <span className="min-w-[10rem] flex-1">
        {t.relevoA ? 'El trabajo no se perdió: siguió solo con otro de tus motores, con los cambios que ya llevaba.'
          : 'Relevo automático: sigue el trabajo de una tarea cuyo motor se quedó sin cuota o sin cuenta.'}
      </span>
      {t.relevoDe && ir(t.relevoDe, 'Ver la anterior')}
      {t.relevoA && ir(t.relevoA, 'Ver dónde sigue')}
    </div>
  )
}
