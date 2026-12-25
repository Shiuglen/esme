// La bandeja de lo que te necesita (etapa 4, 13-nov). La casa abre por aquí cuando algo te espera: la decisión de delante
// entera (qué quiere hacer, sobre qué, cuánto riesgo tiene y sus botones con su tecla) y debajo, en una línea, las demás.
// Decides sin abrir nada y la bandeja salta sola a la siguiente; lo decidido desaparece al momento y, si el Taller no lo
// acepta, vuelve con el motivo. Las teclas solo actúan si no estás escribiendo, ni hay un menú o un diálogo abierto. La
// tarjeta es la misma en la hoja (Documento.tsx), para que decidir se haga igual en todas partes. El modelo: decisiones.ts.
import { CircleHelp, Eye, FilePen, Globe, ShieldAlert, SquareTerminal, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '../lib/cn'
import { Button } from '../ui/button'
import { Kbd } from '../ui/kbd'
import { haceCuanto } from '../v1/asuntos'
import { enControl, escribe, lineaDe, teclaDe, type Accion, type Decision, type Riesgo } from './decisiones'
import { IconoIA } from './TusIAs'

const ICONO: Record<Riesgo, LucideIcon> = { lee: Eye, cambia: FilePen, ejecuta: SquareTerminal, red: Globe, peligro: ShieldAlert, pide: CircleHelp }
const TONO: Record<Riesgo, string> = { lee: 'text-texto-3', cambia: 'text-texto-2', ejecuta: 'text-texto-2', red: 'text-info', peligro: 'text-peligro', pide: 'text-texto-3' }

/** Las teclas de una decisión mientras está delante. `onMover` y `onAviso` son opcionales (la hoja solo tiene una). */
export function useTeclasDecision(d: Decision | undefined, h: { onAccion(a: Accion): void; onMover?(paso: 1 | -1): void; onAviso?(texto: string | null): void }) {
  const ultimo = useRef(h); ultimo.current = h
  useEffect(() => {
    if (!d) return
    const f = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      const el = document.activeElement
      if (escribe(el) || document.querySelector('[role="menu"],[role="dialog"],[role="listbox"]')) return
      const r = teclaDe({ key: e.key, shift: e.shiftKey, mod: e.metaKey || e.ctrlKey || e.altKey, enControl: enControl(el) }, d)
      if (!r) return
      e.preventDefault()
      if (r.tipo === 'accion') { ultimo.current.onAviso?.(null); ultimo.current.onAccion(r.accion) }
      else if (r.tipo === 'mover') ultimo.current.onMover?.(r.paso)
      else ultimo.current.onAviso?.(r.texto)
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [d])
}

function Tecla({ ver, sobreAcento }: { ver: string; sobreAcento?: boolean }) {
  return <Kbd className={cn('h-[18px] min-w-[18px] rounded-[5px] px-1 text-[11px]', sobreAcento ? 'bg-sobre-acento/15 text-sobre-acento' : 'bg-s3 text-texto-2')}>{ver}</Kbd>
}

/** Una decisión entera. `posicion`: en la bandeja, cuál es de cuántas. `onTitulo`: abrir su hoja desde el título. */
export function TarjetaDecision({ d, ahora, posicion, aviso, ocupada, onAccion, onTitulo, className }: {
  d: Decision; ahora: number; posicion?: { i: number; n: number }; aviso?: string | null; ocupada?: boolean
  onAccion(a: Accion): void; onTitulo?(): void; className?: string
}) {
  const peligro = d.riesgo === 'peligro'
  const Icono = ICONO[d.riesgo]
  // lo que choca en tu memoria lleva su «Vale esta» dentro de cada lado; abajo queda el resto
  const deLados = new Set<Accion>(d.lados?.map((l) => l.elegir))
  const botones = d.acciones.filter((a) => (a.tipo !== 'abrir' || a.principal) && !deLados.has(a))
  const abrir = d.acciones.find((a) => a.tipo === 'abrir' && !a.principal)
  // la IA es el sujeto de la frase: «OpenRouter quiere guardar el borrador en», «ChatGPT se quedó sin cuota»
  const frase = `${d.verbo.charAt(0).toLowerCase()}${d.verbo.slice(1)}`
  return (
    <article aria-label={`Te necesita: ${d.titulo}`} aria-busy={ocupada || undefined}
      className={cn('rounded-4 border bg-s1 shadow-lg', peligro ? 'border-peligro/45' : 'border-atencion/30', className)}>
      <div className="grid gap-3 px-5 py-4">
        <header className="flex min-w-0 items-center gap-2 text-[12.5px]">
          <span className={cn('inline-flex shrink-0 items-center gap-1.5 font-medium', peligro ? 'text-peligro' : 'text-atencion')}>
            <span aria-hidden className="size-1.5 rotate-45 bg-current" />Te necesita
          </span>
          {posicion && posicion.n > 1 && <span className="text-texto-3 tabular-nums">{posicion.i} de {posicion.n}</span>}
          <span className="ml-auto shrink-0 text-texto-3 tabular-nums">{haceCuanto(d.desde, ahora)}</span>
        </header>

        <div className="grid gap-1.5">
          {/* en la hoja el título ya está arriba; en la bandeja, abre su hoja */}
          {onTitulo && <button type="button" onClick={onTitulo} className="min-w-0 justify-self-start truncate text-left text-[13px] text-texto-2 underline-offset-4 hover:text-texto hover:underline">{d.titulo}</button>}
          <p className="m-0 font-display text-[21px] leading-[1.25] tracking-[-0.01em] text-balance text-texto">
            <IconoIA id={d.ia.id} nombre={d.ia.nombre} px={16} className="mr-2 inline-block -translate-y-[2px] align-middle" />{d.ia.nombre} {frase}
          </p>
        </div>
        {d.objeto && (d.codigo
          ? <pre className="m-0 rounded-3 border border-linea bg-fondo px-3.5 py-2.5 font-mono text-[13px] leading-relaxed break-all whitespace-pre-wrap text-texto">{d.objeto}</pre>
          : d.clase === 'fallo'
            ? <p className="m-0 line-clamp-2 text-[12.5px] leading-[1.5] text-texto-3" title={d.objeto}>Su mensaje: «{d.objeto}»</p>
            : <p className="m-0 text-[13.5px] leading-[1.55] text-pretty text-texto-2">{d.objeto}</p>)}
        {d.lados && (
          <div className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
            {d.lados.map((l) => (
              <div key={l.elegir.n} className="grid content-between gap-3 rounded-3 border border-linea bg-fondo/60 p-3.5">
                <div className="grid gap-1.5">
                  <p className="m-0 font-display text-[16px] leading-[1.4] text-pretty text-texto">{l.texto}</p>
                  <p className="m-0 text-[12px] text-texto-3">{l.quien}</p>
                </div>
                <Button type="button" size="sm" variant="ghost" disabled={ocupada} onClick={() => onAccion(l.elegir)} aria-label={`Vale esta: ${l.texto}`}
                  className="gap-2 justify-self-start rounded-full bg-s2 text-texto transition-transform hover:bg-s3 active:scale-[0.97]">
                  {l.elegir.etiqueta}{l.elegir.tecla && <Tecla ver={l.elegir.tecla.ver} />}
                </Button>
              </div>
            ))}
          </div>
        )}
        <p className={cn('m-0 flex items-start gap-1.5 text-[12.5px] leading-[1.5] text-pretty', TONO[d.riesgo])}>
          <Icono aria-hidden className="mt-[3px] size-3.5 shrink-0" strokeWidth={1.75} />{d.explica}
        </p>

        <footer className="flex flex-wrap items-center gap-2 pt-1">
          {botones.map((a) => {
            const principal = a.principal
            // «Siempre» pesa más que «No»: fondo suave (salvo en lo peligroso); «No» y «Nunca», solo texto
            const relleno = !principal && !peligro && a.tipo === 'permiso' && a.clase === 'siempre'
            return (
              <Button key={a.etiqueta} type="button" size="sm" disabled={ocupada} onClick={() => onAccion(a)}
                title={a.tipo === 'permiso' && a.pista !== a.etiqueta ? `${a.etiqueta} (${a.pista})` : undefined}
                variant={principal ? (peligro ? 'destructive' : 'default') : 'ghost'}
                className={cn('gap-2 rounded-full transition-transform active:scale-[0.97]', relleno ? 'bg-s3 text-texto hover:bg-s3/70' : !principal && 'text-texto-2 hover:text-texto')}>
                {a.etiqueta}{a.tecla && <Tecla ver={a.tecla.ver} sobreAcento={principal && !peligro} />}
              </Button>
            )
          })}
          <span className="ml-auto inline-flex items-center gap-3 text-[12px] text-texto-3">
            {abrir && <button type="button" onClick={() => onAccion(abrir)} className="inline-flex items-center gap-1.5 hover:text-texto"><Tecla ver="O" />{abrir.etiqueta.charAt(0).toLowerCase()}{abrir.etiqueta.slice(1)}</button>}
            {posicion && posicion.n > 1 && <span className="inline-flex items-center gap-1"><Tecla ver="J" /><Tecla ver="K" /><span className="ml-0.5">siguiente</span></span>}
          </span>
        </footer>
        {aviso && <p role="status" className="m-0 text-[12.5px] text-peligro">{aviso}</p>}
      </div>
    </article>
  )
}

/** La bandeja: la de delante entera y las demás en una línea. Decidir la quita al momento y salta a la siguiente. */
export function BandejaDecisiones({ decisiones, ahora, onDecidir, onAbrir }: {
  decisiones: Decision[]; ahora: number
  /** Responde de verdad; si devuelve un error, la decisión vuelve a la bandeja con él. */
  onDecidir(d: Decision, a: Exclude<Accion, { tipo: 'abrir' }>): Promise<string | null>
  onAbrir(tarea: string): void
}) {
  const [hechas, setHechas] = useState<ReadonlySet<string>>(() => new Set())
  const [foco, setFoco] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // lo decidido deja de contar cuando la tarea ya no lo pide (el conjunto no crece)
  useEffect(() => {
    const vivas = new Set(decisiones.map((x) => x.clave))
    setHechas((h) => ([...h].every((c) => vivas.has(c)) ? h : new Set([...h].filter((c) => vivas.has(c)))))
  }, [decisiones])
  const vivas = decisiones.filter((x) => !hechas.has(x.clave))
  const i = Math.max(0, vivas.findIndex((x) => x.clave === foco))
  const d = vivas[i] as Decision | undefined
  const actuar = (x: Decision, a: Accion) => {
    if (a.tipo === 'abrir') { onAbrir(x.tarea); return }
    setAviso(null)
    setHechas((h) => new Set(h).add(x.clave))
    setFoco(vivas[i + 1]?.clave ?? vivas[i - 1]?.clave ?? null)
    void onDecidir(x, a).then((error) => {
      if (!error) return
      setHechas((h) => { const n = new Set(h); n.delete(x.clave); return n })
      setFoco(x.clave); setAviso(error)
    })
  }
  useTeclasDecision(d, {
    onAccion: (a) => d && actuar(d, a),
    onMover: (paso) => { if (vivas.length > 1) { setAviso(null); setFoco(vivas[(i + paso + vivas.length) % vivas.length].clave) } },
    onAviso: setAviso,
  })
  if (!d) return null
  return (
    // min-w-0: en una rejilla, la línea más larga de las demás (truncada) no ensancha la bandeja más allá de la caja
    <section aria-label="Lo que te necesita" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">
      <TarjetaDecision d={d} ahora={ahora} posicion={{ i: i + 1, n: vivas.length }} aviso={aviso} onAccion={(a) => actuar(d, a)} onTitulo={() => onAbrir(d.tarea)} />
      {vivas.length > 1 && (
        <ol aria-label="Las demás" className="m-0 grid list-none grid-cols-[minmax(0,1fr)] p-0">
          {vivas.map((x, j) => j === i ? null : (
            <li key={x.clave}>
              <button type="button" onClick={() => { setAviso(null); setFoco(x.clave) }}
                className="flex w-full min-w-0 items-center gap-3 rounded-2 py-1.5 pr-3 pl-6 text-left text-[13px] transition-colors hover:bg-s1">
                <IconoIA id={x.ia.id} nombre={x.ia.nombre} px={13} />
                <span className="min-w-0 shrink truncate text-texto">{x.titulo}</span>
                <span className={cn('min-w-0 flex-1 truncate', x.riesgo === 'peligro' ? 'text-peligro' : 'text-texto-3')}>
                  {lineaDe(x)}
                </span>
                <span className="shrink-0 text-[12px] text-texto-3 tabular-nums">{haceCuanto(x.desde, ahora)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
