// El consejo antes de aplicar, a la vista (taller.ts → consejo; consejo.ts): quién revisó tus cambios, qué dijo cada uno
// y si se pueden llevar a tu carpeta. Un bloqueo manda, pero decides tú: siempre queda «Aplicar de todos modos».
import { CircleCheck, CircleHelp, CircleSlash, LoaderCircle, Scale } from 'lucide-react'
import type { ConsejoTarea } from '../lib/bridge'
import { cn } from '../lib/cn'
import { nombreIA } from '../lib/nombre-ia'

const VEREDICTO = {
  aprueba: { Icono: CircleCheck, cls: 'text-exito', texto: 'aprueba' },
  bloquea: { Icono: CircleSlash, cls: 'text-peligro', texto: 'bloquea' },
  duda: { Icono: CircleHelp, cls: 'text-texto-3', texto: 'duda' },
} as const

const TONO: Record<ConsejoTarea['estado'], string> = {
  revisando: 'border-linea bg-s1/40',
  aprobado: 'border-exito/40 bg-exito/5',
  bloqueado: 'border-peligro/40 bg-peligro/5',
  'sin-consenso': 'border-atencion/40 bg-atencion/5',
}

/** Lo que decidió el consejo y la voz de cada revisor. Puro (lo usa también el laboratorio, ?pieza=consejo). */
export function PanelConsejo({ consejo }: { consejo: ConsejoTarea }) {
  return (
    <div role="status" className={cn('mx-5 mb-3 rounded-3 border px-4 py-3', TONO[consejo.estado])}>
      <p className="m-0 flex items-center gap-2 text-[13px] text-texto">
        {consejo.estado === 'revisando'
          ? <LoaderCircle className="size-4 shrink-0 animate-spin text-texto-2" aria-hidden />
          : <Scale className="size-4 shrink-0 text-texto-2" strokeWidth={1.75} aria-hidden />}
        {consejo.frase}
      </p>
      {consejo.revisiones.length > 0 && (
        <ul className="m-0 mt-2 grid list-none gap-1 p-0">
          {consejo.revisiones.map((r) => {
            const v = VEREDICTO[r.veredicto]
            return (
              <li key={r.motor} className="flex items-start gap-2 text-[12.5px] text-texto-2">
                <v.Icono className={cn('mt-0.5 size-3.5 shrink-0', v.cls)} strokeWidth={1.75} aria-hidden />
                <span><span className="text-texto">{nombreIA(r)}</span> {v.texto}{r.motivo ? `: ${r.motivo}` : ''}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
