// «Aprendí: …» con Deshacer (V1.md, paso 5 del bucle): lo que la tarea dejó en tu mente, dicho al acabar, con un botón
// para olvidarlo. Su fuente (la tarea y el motor) se ve en Memoria. Si tu mente ya lo sabía, se dice y no se ofrece
// olvidarlo desde aquí: sería borrar algo que ya era tuyo. Cada estado lleva su palabra (Aprendí, Ya lo sabía, Olvidado).
import { Lightbulb, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { cn } from '../lib/cn'

/** `margen`: como nota al margen de la hoja (v1/hoja.ts), apilada y con su raya de memoria. */
export function FilaAprendido({ texto, nuevo, deshecho, onDeshacer, margen = false }: {
  texto: string; nuevo: boolean; deshecho: boolean; onDeshacer?(): Promise<unknown> | void; margen?: boolean
}) {
  const [olvidando, setOlvidando] = useState(false)
  const titulo = deshecho ? 'Olvidado' : nuevo ? 'Aprendí' : 'Ya lo sabía'
  const deshacer = async () => { setOlvidando(true); try { await onDeshacer?.() } finally { setOlvidando(false) } }
  return (
    <p className={cn('m-0', margen ? 'grid justify-items-start gap-1.5 border-l-2 border-memoria/50 pl-3 text-[12.5px] leading-[1.55]' : 'flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]', deshecho ? 'text-texto-3' : 'text-texto-2')}>
      {!margen && <Lightbulb className={cn('size-3.5 shrink-0 translate-y-0.5', !deshecho && 'text-memoria')} strokeWidth={1.5} aria-hidden />}
      <span className="min-w-0 flex-1"><span className={cn('font-medium', deshecho ? 'text-texto-3' : 'text-memoria')}>{margen && <Lightbulb className="mr-1 inline size-3.5 -translate-y-px" strokeWidth={1.5} aria-hidden />}{titulo}:</span> <span className={cn(deshecho && 'line-through')}>{texto}</span></span>
      {nuevo && !deshecho && onDeshacer && (
        <button type="button" disabled={olvidando} onClick={() => void deshacer()} aria-label={`Deshacer: olvidar «${texto}»`}
          className="inline-flex items-center gap-1 rounded-full border border-linea px-2.5 py-0.5 text-[12px] text-texto-2 hover:border-linea-fuerte hover:text-texto disabled:opacity-50">
          <Undo2 className="size-3" strokeWidth={1.75} />{olvidando ? 'Olvidando…' : 'Deshacer'}
        </button>
      )}
    </p>
  )
}
