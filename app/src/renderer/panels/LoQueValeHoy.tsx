// «Lo que vale hoy» y «Por aclarar» en la página de tu memoria (las reglas, en panels/vale-hoy.ts). Arriba, lo que choca y
// espera a que decidas, con los dos lados a la vista; luego lo que se sabe ahora de ti y de cada proyecto, con de dónde
// salió cada cosa, qué valía antes y la chincheta para que ninguna IA lo cambie; y lo que lee cada IA antes de empezar,
// tal cual. Quieto: se mueve solo lo que tocas.
import { ChevronDown, Diamond, Eye, History, Pin, PinOff } from 'lucide-react'
import { useState } from 'react'
import type { AccionHecho, Hecho, Hechos } from '../lib/bridge'
import { cn } from '../lib/cn'
import { Seccion } from '../components/Pagina'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { choquesDe, comoAcabo, cuandoDicho, fraseDelNucleo, gruposDeHoy, hastaCuando, historiaDe, quienLoDijo, type Choque } from './vale-hoy'

type Props = {
  datos: Hechos; ahora: number; nombreIA(motor: string): string
  /** Decide sobre un hecho; devuelve el motivo si no se pudo. */
  onMover(n: number, accion: AccionHecho): Promise<string | null>
  /** Todo lo que valió en su casilla, del más viejo al más nuevo. */
  historia(n: number): Promise<Hecho[]>
}

const fecha = cuandoDicho
/** Quién lo dijo y cuándo; y, si se dijo con fecha, hasta cuándo vale. */
const origen = (h: Hecho, ahora: number, nombreIA: (m: string) => string) => {
  const vale = hastaCuando(h.vence, ahora)
  return `${quienLoDijo(h, nombreIA)}, ${fecha(h.desde, ahora)}${vale ? `; ${vale}` : ''}`
}

export function PorAclarar({ datos, ahora, nombreIA, onMover }: Omit<Props, 'historia'>) {
  const choques = choquesDe(datos)
  if (!choques.length) return null
  return (
    <Seccion titulo="Por aclarar" cuenta={choques.length}>
      <div className="grid gap-3">{choques.map((c) => <TarjetaChoque key={`${c.a.n}-${c.b.n}`} c={c} ahora={ahora} nombreIA={nombreIA} onMover={onMover} />)}</div>
    </Seccion>
  )
}

function TarjetaChoque({ c, ahora, nombreIA, onMover }: { c: Choque; ahora: number; nombreIA(m: string): string; onMover: Props['onMover'] }) {
  const [ocupada, setOcupada] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const mover = async (n: number, a: AccionHecho) => {
    setOcupada(true); setAviso(null)
    try { setAviso(await onMover(n, a)) } finally { setOcupada(false) }
  }
  const lado = (h: Hecho) => (
    <div className="grid content-between gap-3 rounded-3 border border-linea bg-fondo/60 p-3.5">
      <div className="grid gap-1.5">
        <p className="m-0 font-display text-[17px] leading-[1.35] text-pretty text-texto">{h.texto}</p>
        <p className="m-0 text-[12px] text-texto-3">{origen(h, ahora, nombreIA)}</p>
      </div>
      <Button type="button" size="sm" variant="ghost" disabled={ocupada} onClick={() => void mover(h.n, 'elegir')}
        className="justify-self-start rounded-full bg-s2 text-texto hover:bg-s3">Vale esta</Button>
    </div>
  )
  return (
    <article aria-label={`Por aclarar: ${c.tema ?? 'dos cosas que chocan'}`} aria-busy={ocupada || undefined} className="grid gap-3 rounded-4 border border-atencion/30 bg-s1 px-5 py-4">
      <header className="flex items-center gap-2 text-[12.5px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-atencion"><Diamond aria-hidden className="size-2.5 fill-current" />Esto choca</span>
        {c.tema && <span className="text-texto-3">{c.tema}</span>}
      </header>
      <p className="m-0 text-[13px] leading-[1.5] text-texto-2">Mientras no decidas, cada IA lo recibe como dudoso. Lo que no elijas queda en la historia, no se borra.</p>
      <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">{lado(c.a)}{lado(c.b)}</div>
      <footer className="flex items-center gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={ocupada} onClick={() => void mover(c.a.n, 'ambos')} className="rounded-full text-texto-2 hover:text-texto">No chocan: valen las dos</Button>
      </footer>
      {aviso && <p role="status" className="m-0 text-[12.5px] text-peligro">{aviso}</p>}
    </article>
  )
}

export function LoQueValeHoy({ datos, ahora, nombreIA, onMover, historia }: Props) {
  const grupos = gruposDeHoy(datos)
  const total = grupos.reduce((s, g) => s + g.hechos.length, 0)
  const nucleo = fraseDelNucleo(datos.nucleo)
  if (!total) return null
  return (
    <Seccion titulo="Lo que vale hoy" cuenta={total}>
      <div className="grid gap-6">
        {nucleo && (
          <Collapsible className="grid gap-2 rounded-3 border border-linea bg-s1/50 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
              <p className="m-0 text-[13px] leading-[1.5] text-texto-2">{nucleo}</p>
              <CollapsibleTrigger asChild>
                <Button type="button" size="xs" variant="ghost" className="group gap-1.5 rounded-full text-texto-2 hover:text-texto">
                  <Eye aria-hidden className="size-3.5" strokeWidth={1.75} />Verlo tal cual<ChevronDown aria-hidden className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <pre className="m-0 max-h-72 overflow-y-auto rounded-2 border border-linea bg-fondo px-3.5 py-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-texto-2">{datos.nucleo.texto}</pre>
            </CollapsibleContent>
          </Collapsible>
        )}
        {grupos.map((g) => (
          <div key={g.donde} className="grid gap-1">
            <h3 className="m-0 px-1 text-[13px] font-medium text-texto">{g.titulo}</h3>
            <ul className="m-0 grid list-none p-0">
              {g.hechos.map((h) => <FilaHecho key={h.n} h={h} ahora={ahora} nombreIA={nombreIA} onMover={onMover} historia={historia} />)}
            </ul>
          </div>
        ))}
      </div>
    </Seccion>
  )
}

function FilaHecho({ h, ahora, nombreIA, onMover, historia }: { h: Hecho } & Omit<Props, 'datos'>) {
  const [antes, setAntes] = useState<Hecho[] | null>(null)
  const [abierta, setAbierta] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [fijado, setFijado] = useState(h.fijado)
  const verAntes = async (si: boolean) => {
    setAbierta(si)
    if (si && !antes) setAntes(historiaDe(h, await historia(h.n).catch(() => [])))
  }
  const fijar = async () => {
    const a: AccionHecho = fijado ? 'soltar' : 'fijar'
    setFijado(!fijado)
    const e = await onMover(h.n, a)
    if (e) { setFijado(fijado); setAviso(e) } else setAviso(null)
  }
  const casilla = h.tema_dicho || h.tema
  return (
    <li className="group/fila border-b border-dashed border-linea/70 last:border-b-0">
      <Collapsible open={abierta} onOpenChange={(si) => void verAntes(si)} className="grid gap-1 px-1 py-2.5">
        <div className="flex items-start gap-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            {casilla && <span className="text-[12px] text-texto-3">{casilla}</span>}
            <p className="m-0 text-[14.5px] leading-[1.5] text-pretty text-texto">{fijado && <Pin aria-label="Fijado" className="mr-1.5 inline size-3.5 -translate-y-px text-acento" strokeWidth={2} />}{h.texto}</p>
            <span className="text-[12px] text-texto-3">{origen(h, ahora, nombreIA)}</span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover/fila:opacity-100 focus-within:opacity-100">
            <CollapsibleTrigger asChild>
              <Button type="button" size="icon-sm" variant="ghost" aria-label="Lo que valía antes" title="Lo que valía antes" className="rounded-full text-texto-3 hover:text-texto"><History className="size-4" strokeWidth={1.75} /></Button>
            </CollapsibleTrigger>
            <Button type="button" size="icon-sm" variant="ghost" onClick={() => void fijar()} aria-pressed={fijado}
              aria-label={fijado ? 'Soltar: que una IA pueda ponerlo al día' : 'Fijar: que ninguna IA lo cambie'} title={fijado ? 'Soltar' : 'Fijar: que ninguna IA lo cambie'}
              className={cn('rounded-full hover:text-texto', fijado ? 'text-acento' : 'text-texto-3')}>{fijado ? <PinOff className="size-4" strokeWidth={1.75} /> : <Pin className="size-4" strokeWidth={1.75} />}</Button>
          </div>
        </div>
        <CollapsibleContent>
          {antes === null ? <p className="m-0 mt-1 text-[12.5px] text-texto-3">Buscando lo de antes…</p>
            : !antes.length ? <p className="m-0 mt-1 text-[12.5px] text-texto-3">Es lo primero que sabe de esto.</p>
            : (
              <ol aria-label="Lo que valía antes" className="m-0 mt-1.5 grid list-none gap-2 border-l border-linea py-0.5 pl-3.5">
                {antes.map((x) => (
                  <li key={x.n} className="grid gap-0.5">
                    <span className="text-[13.5px] leading-[1.45] text-texto-2">{x.texto}</span>
                    <span className="text-[11.5px] text-texto-3">{quienLoDijo(x, nombreIA)}; {comoAcabo(x, ahora)}</span>
                  </li>
                ))}
              </ol>
            )}
        </CollapsibleContent>
        {aviso && <p role="status" className="m-0 text-[12.5px] text-peligro">{aviso}</p>}
      </Collapsible>
    </li>
  )
}
