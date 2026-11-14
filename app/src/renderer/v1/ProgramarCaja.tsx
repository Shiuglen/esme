// El «cuándo» de la caja de Inicio (13-nov): una vez, cada día o cada cierto tiempo, con sus campos, y lo elegido dicho
// en una frase antes de programar (o por qué no vale). La regla la hace programar-caja.ts; la elección es de la casa
// (Segmentos) y los campos, de shadcn (Input, Label, Switch).
import { useId } from 'react'
import type { Esfuerzo } from '../lib/bridge'
import { cn } from '../lib/cn'
import { Segmentos } from '../components/Segmentos'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Switch } from '../ui/switch'
import type { Programa, UnidadCada } from '../taller/cuando'
import { MODOS_PROGRAMA, modoDe, programaDePartida, vistaDePrograma } from './programar-caja'

const UNIDADES: readonly { id: UnidadCada; texto: string }[] = [{ id: 'minutos', texto: 'minutos' }, { id: 'horas', texto: 'horas' }]
const campo = 'h-7 w-auto rounded-2 border-linea bg-transparent px-2 text-[12.5px] text-texto shadow-none md:text-[12.5px] focus-visible:border-acento focus-visible:ring-0'
const rotulo = 'text-[12.5px] font-normal text-texto-3'

export function ProgramarCaja({ programa, onCambio, esfuerzo, ahora }: {
  programa: Programa; onCambio(p: Programa): void
  /** El esfuerzo de la caja: va en la frase, porque lo programado lo lleva. */
  esfuerzo: Esfuerzo
  ahora: number
}) {
  const id = useId()
  const vista = vistaDePrograma(programa, esfuerzo, ahora)
  return (
    // la caja lleva el foco a su texto al pulsarla: aquí dentro, el foco es de estos campos
    <div onClick={(e) => e.stopPropagation()} className="mt-2 grid cursor-default gap-2 border-t border-linea px-1 pt-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Segmentos id="cuando-caja" etiqueta="Cuándo se hace" compacto valor={modoDe(programa)} opciones={MODOS_PROGRAMA} onCambio={(m) => onCambio(programaDePartida(m, ahora))} />
        {programa.modo === 'diaria' ? (
          <>
            <span className="flex items-center gap-1.5">
              <Label htmlFor={`${id}-hora`} className={rotulo}>a las</Label>
              <Input id={`${id}-hora`} type="time" value={programa.hora} onChange={(e) => onCambio({ ...programa, hora: e.target.value })} className={campo} />
            </span>
            <span className="flex items-center gap-1.5">
              <Switch id={`${id}-laborables`} size="sm" checked={!!programa.laborables} onCheckedChange={(v) => onCambio({ ...programa, laborables: v })} />
              <Label htmlFor={`${id}-laborables`} className={rotulo}>Solo de lunes a viernes</Label>
            </span>
          </>
        ) : programa.modo === 'cada' ? (
          <span className="flex items-center gap-1.5">
            <Label htmlFor={`${id}-cada`} className={rotulo}>cada</Label>
            <Input id={`${id}-cada`} type="number" inputMode="decimal" min={1} step={programa.unidad === 'horas' ? 0.5 : 5} value={Number.isFinite(programa.cada) ? programa.cada : ''}
              onChange={(e) => onCambio({ ...programa, cada: e.target.value === '' ? Number.NaN : Number(e.target.value) })} aria-invalid={!vista.ok} className={cn(campo, 'w-[4.5rem] tabular-nums')} />
            <Segmentos id="cada-unidad" etiqueta="Minutos u horas" compacto valor={programa.unidad} opciones={UNIDADES} onCambio={(unidad) => onCambio({ ...programa, unidad })} />
          </span>
        ) : (
          <span className="flex items-center gap-1.5">
            <Label htmlFor={`${id}-momento`} className={rotulo}>el</Label>
            <Input id={`${id}-momento`} type="datetime-local" value={programa.modo === 'una' ? programa.momento : ''} aria-invalid={!vista.ok}
              onChange={(e) => onCambio({ modo: 'una', momento: e.target.value })} className={campo} />
          </span>
        )}
      </div>
      <p role="status" className={cn('m-0 text-[12.5px] leading-snug', vista.ok ? 'text-texto-3' : 'text-peligro')}>
        {vista.ok ? vista.frase : vista.motivo}
        {vista.ok && esfuerzo === 'maximo' && ' Lo programado lo hace una sola IA cada vez: Máximo cuenta como A fondo.'}
      </p>
    </div>
  )
}
