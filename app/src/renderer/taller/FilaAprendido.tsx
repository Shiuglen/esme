// «Aprendí: …» con Deshacer (V1.md, paso 5 del bucle): lo que la tarea dejó en tu mente, dicho al acabar, con un botón
// para olvidarlo. Su fuente (la tarea y el motor) se ve en Memoria. Si tu mente ya lo sabía, se dice y no se ofrece
// olvidarlo desde aquí: sería borrar algo que ya era tuyo. Cada estado lleva su palabra (Aprendí, Ya lo sabía, Olvidado).
// Con `choque` (la hoja, v1/hoja-memoria.ts), dice con qué choca y, mientras no lo decidas, se decide ahí mismo.
import { Lightbulb, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { cn } from '../lib/cn'
import type { Choque } from '../v1/hoja-memoria'

export type EleccionChoque = 'esta' | 'otra' | 'las-dos'

/** `margen`: como nota al margen de la hoja (v1/hoja.ts), apilada y con su raya de memoria. */
export function FilaAprendido({ texto, nuevo, deshecho, onDeshacer, margen = false, choque, onElegir }: {
  texto: string; nuevo: boolean; deshecho: boolean; onDeshacer?(): Promise<unknown> | void; margen?: boolean
  /** Con qué choca lo aprendido y cómo está, y cómo decidirlo (devuelve el motivo si no se pudo). */
  choque?: Choque | null; onElegir?(cual: EleccionChoque): Promise<string | null>
}) {
  const [olvidando, setOlvidando] = useState(false)
  const titulo = deshecho ? 'Olvidado' : nuevo ? 'Aprendí' : 'Ya lo sabía'
  const deshacer = async () => { setOlvidando(true); try { await onDeshacer?.() } finally { setOlvidando(false) } }
  return (
    <p className={cn('m-0', margen ? 'grid justify-items-start gap-1.5 border-l-2 border-memoria/50 pl-3 text-[12.5px] leading-[1.55]' : 'flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]', deshecho ? 'text-texto-3' : 'text-texto-2')}>
      {!margen && <Lightbulb className={cn('size-3.5 shrink-0 translate-y-0.5', !deshecho && 'text-memoria')} strokeWidth={1.5} aria-hidden />}
      <span className="min-w-0 flex-1"><span className={cn('font-medium', deshecho ? 'text-texto-3' : 'text-memoria')}>{margen && <Lightbulb className="mr-1 inline size-3.5 -translate-y-px" strokeWidth={1.5} aria-hidden />}{titulo}:</span> <span className={cn(deshecho && 'line-through')}>{texto}</span></span>
      {choque && !deshecho && <ChocaCon c={choque} {...(onElegir ? { onElegir } : {})} />}
      {nuevo && !deshecho && onDeshacer && (
        <button type="button" disabled={olvidando} onClick={() => void deshacer()} aria-label={`Deshacer: olvidar «${texto}»`}
          className="inline-flex items-center gap-1 rounded-full border border-linea px-2.5 py-0.5 text-[12px] text-texto-2 hover:border-linea-fuerte hover:text-texto disabled:opacity-50">
          <Undo2 className="size-3" strokeWidth={1.75} />{olvidando ? 'Olvidando…' : 'Deshacer'}
        </button>
      )}
    </p>
  )
}

const YA: Record<'esta' | 'otra' | 'las-dos', string> = { esta: 'te quedaste con esto', otra: 'te quedaste con lo de antes', 'las-dos': 'valen los dos' }
const OPCIONES: [EleccionChoque, string][] = [['esta', 'Vale esto'], ['otra', 'Vale lo de antes'], ['las-dos', 'Valen los dos']]

/** «Choca con lo que ya sabías: «Uso npm».» con sus tres botones; ya decidido, con qué te quedaste. */
function ChocaCon({ c, onElegir }: { c: Choque; onElegir?(cual: EleccionChoque): Promise<string | null> }) {
  const [decidiendo, setDecidiendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const elegir = async (cual: EleccionChoque) => {
    if (!onElegir) return
    setDecidiendo(true); setError(null)
    try { setError(await onElegir(cual)) } finally { setDecidiendo(false) }
  }
  // la frase de lo que ya sabías puede acabar en punto: entre comillas no se dobla
  const con = <span className="text-texto">«{c.con.replace(/[.\s]+$/, '')}»</span>
  if (c.estado !== 'pendiente' || !onElegir) {
    const ya = c.estado === 'esta' || c.estado === 'otra' || c.estado === 'las-dos' ? `: ${YA[c.estado]}` : ''
    return <span className="block basis-full text-[12px] text-texto-3">Chocaba con {con}{ya}.</span>
  }
  return (
    <span role="group" aria-label="Choca con lo que ya sabías" className="grid basis-full gap-1.5 text-[12.5px]">
      <span className="text-texto-2">Choca con lo que ya sabías: {con}. <span className="text-texto-3">Mientras no decidas, cada IA lo recibe como dudoso.</span></span>
      <span className="flex flex-wrap gap-1.5">
        {OPCIONES.map(([cual, etiqueta]) => (
          <button key={cual} type="button" disabled={decidiendo} onClick={() => void elegir(cual)}
            className="rounded-full border border-linea px-2.5 py-0.5 text-[12px] text-texto-2 hover:border-linea-fuerte hover:text-texto disabled:opacity-50">{etiqueta}</button>
        ))}
      </span>
      {error && <span role="alert" className="text-[12px] text-peligro">{error}</span>}
    </span>
  )
}
