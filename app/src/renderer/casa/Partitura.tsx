// La partitura de tus IAs (salto de estructura, 13-nov): la casa como una lámina técnica de tu trabajo. Cada encargo es un
// carril en el tiempo: una línea de tinta por cada IA que lo llevó (con su icono donde empieza), el salto cuando una se
// quedó sin cuota y siguió otra, la subida de modelo cuando su prueba falló, los futuros del mismo encargo juntos, y al
// final el sello de lo que pasó. Lo que trabaja lleva su pulso del último minuto. En reposo no se mueve nada: solo
// respira el punto de lo que trabaja, y el reloj avanza cada 15 s mientras haya algo trabajando. El tiempo va en escala
// logarítmica (lo reciente tiene sitio y lo de ayer se comprime). El modelo: carriles.ts.
import { Check, ChevronsUp, X } from 'lucide-react'
import { memo, useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import type { TareaTaller } from '../lib/bridge'
import { cn } from '../lib/cn'
import { vocablo } from '../lib/vocabulario'
import { partituraDe, type FilaPartitura, type Final, type Tramo } from './carriles'
import { IconoIA } from './TusIAs'

const MIN = 60_000
const duracion = (ms: number) => (ms < MIN ? 'menos de 1 min' : ms < 60 * MIN ? `${Math.round(ms / MIN)} min` : `${Math.floor(ms / (60 * MIN))} h ${Math.round((ms % (60 * MIN)) / MIN)} min`)

/** Lo que dice el carril debajo de su título: su estado en las palabras de la barra, y el relevo si lo hubo. */
function subtitulo(f: FilaPartitura, motivo: string | undefined, n: number, sigue: boolean): string {
  const ias = [...new Set(f.tramos.map((x) => x.ia.nombre))]
  const quien = ias.join(' → ')
  const dura = duracion(f.tramos[f.tramos.length - 1].hasta - f.tramos[0].desde)
  const estado: Record<Final, string> = {
    'te-necesita': `${vocablo('teNecesita').toLowerCase()} · ${motivo ?? 'pide tu permiso'}`, fallo: `${vocablo('teNecesita').toLowerCase()} · no pudo seguir`,
    trabajando: `${vocablo('trabajando').toLowerCase()} · ${dura}`, comprobado: `comprobado · ${dura}`, falla: 'su prueba falla',
    revisar: vocablo('paraRevisar').toLowerCase(), aplicada: 'aplicado', parada: 'parada', terminada: `terminada · ${dura}`,
  }
  // los futuros de un mismo encargo: el primero dice cuántos corrieron a la vez; los demás, solo su IA y cómo acabó
  if (f.arena && f.tramos.at(-1)!.apartada) return sigue ? 'apartada: otra pasó antes' : `${quien} · apartada: otra pasó antes`
  if (f.arena) return [...(sigue ? [] : [quien]), estado[f.final], `de ${n} a la vez`].join(' · ')
  return [quien, estado[f.final]].join(' · ')
}

/** El sello del final del carril. */
function Sello({ final }: { final: Final }) {
  const base = 'absolute top-1/2 -translate-x-1/2 -translate-y-1/2'
  switch (final) {
    case 'trabajando': return <span aria-hidden className={cn(base, 'size-2.5 rounded-full bg-acento ring-4 ring-acento/15 motion-safe:animate-[respirar_1.6s_ease-in-out_infinite]')} />
    case 'te-necesita': return <span aria-hidden className={cn(base, 'size-2.5 rotate-45 bg-atencion ring-4 ring-atencion/15')} />
    case 'revisar': return <span aria-hidden className={cn(base, 'size-3 rounded-full border-2 border-atencion bg-fondo')} />
    case 'comprobado': return <span aria-hidden className={cn(base, 'grid size-4 place-items-center rounded-full bg-exito text-fondo')}><Check className="size-2.5" strokeWidth={3} /></span>
    case 'falla': case 'fallo': return <span aria-hidden className={cn(base, 'grid size-4 place-items-center rounded-full bg-peligro text-fondo')}><X className="size-2.5" strokeWidth={3} /></span>
    case 'aplicada': return <span aria-hidden className={cn(base, 'grid size-4 place-items-center rounded-full border border-texto-2 bg-fondo text-texto-2')}><Check className="size-2.5" strokeWidth={2.5} /></span>
    case 'parada': return <span aria-hidden className={cn(base, 'size-2 bg-texto-3')} />
    default: return <span aria-hidden className={cn(base, 'size-1.5 rounded-full bg-texto-2')} />
  }
}

const TINTA: Record<Final, string> = {
  trabajando: 'bg-acento', 'te-necesita': 'bg-atencion', fallo: 'bg-peligro', falla: 'bg-texto-2', revisar: 'bg-texto-2',
  comprobado: 'bg-texto-2', aplicada: 'bg-texto-3', parada: 'bg-texto-3', terminada: 'bg-texto-3',
}

/** Una línea de tinta por IA: su icono donde empieza, la subida de modelo si la hubo, y discontinua si quedó apartada. */
function Linea({ x, tramo, ultimo, final }: { x: (t: number) => number; tramo: Tramo; ultimo: boolean; final: Final }) {
  const a = x(tramo.desde), b = Math.max(x(tramo.hasta), a + 0.4)
  return (
    <>
      {tramo.apartada
        ? <span aria-hidden className="absolute top-1/2 h-0 -translate-y-1/2 border-t-2 border-dashed border-texto-3/70" style={{ left: `${a}%`, width: `${b - a}%` }} />
        : <span aria-hidden className={cn('absolute top-1/2 h-[2px] -translate-y-1/2 rounded-full', ultimo ? TINTA[final] : 'bg-texto-3')} style={{ left: `${a}%`, width: `${b - a}%` }} />}
      <span className="absolute top-1/2 grid size-[22px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-linea bg-fondo" style={{ left: `${a}%` }}
        title={`${tramo.ia.nombre}${tramo.modelo ? ` · ${tramo.modelo}` : ''}`}>
        <IconoIA id={tramo.ia.id} nombre={tramo.ia.nombre} px={12} />
      </span>
      {tramo.subidas > 0 && (
        <span className="absolute top-1/2 -translate-x-1/2 -translate-y-[155%] text-texto-3" style={{ left: `${(a + b) / 2}%` }} title={`Subió de modelo ${tramo.subidas === 1 ? 'una vez' : `${tramo.subidas} veces`} porque su prueba falló`}>
          <ChevronsUp className="size-3" strokeWidth={2} aria-hidden />
        </span>
      )}
    </>
  )
}

/** El pulso del último minuto (40 cubos de 1,5 s), como un sismógrafo pequeño sobre la línea, justo antes del punto. */
function Pulso({ en, cubos }: { en: number; cubos: number[] }) {
  const max = Math.max(1, ...cubos)
  return (
    <span aria-hidden className="absolute bottom-1/2 mb-1.5 flex h-3.5 w-14 -translate-x-full items-end gap-px pr-1.5" style={{ left: `${en}%` }}>
      {cubos.map((c, i) => <span key={i} className="w-px flex-1 rounded-full bg-acento/70" style={{ height: `${c ? 18 + (c / max) * 82 : 6}%`, opacity: c ? 1 : 0.35 }} />)}
    </span>
  )
}

export const Partitura = memo(function Partitura({ tareas, ahora, motivos, onAbrir }: {
  tareas: TareaTaller[]; ahora: number
  /** Por qué te necesita cada una (asuntos.ts), para decirlo en su carril. */
  motivos?: Readonly<Record<string, string>>
  onAbrir(id: string): void
}) {
  const trabaja = tareas.some((t) => t.estado === 'trabajando' || t.estado === 'preparando')
  // el reloj de la partitura: el de la casa, y cada 15 s mientras algo trabaja y se ve (las líneas crecen)
  const [reloj, setReloj] = useState(() => Math.max(ahora, Date.now()))
  useEffect(() => { setReloj(Math.max(ahora, Date.now())) }, [ahora, tareas])
  useEffect(() => {
    if (!trabaja) return
    const k = setInterval(() => { if (document.visibilityState === 'visible') setReloj(Date.now()) }, 15_000)
    return () => clearInterval(k)
  }, [trabaja])
  const p = useMemo(() => partituraDe(tareas, reloj), [tareas, reloj])
  if (!p.filas.length) return null
  const x = p.x
  const porArena = new Map<string, number>()
  for (const f of p.filas) if (f.arena) porArena.set(f.arena, (porArena.get(f.arena) ?? 0) + 1)

  return (
    <section aria-label="La partitura de tus IAs" className="grid gap-2">
      <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-linea pb-2">
        <h2 className="m-0 font-display text-[20px] leading-none font-normal text-texto">La partitura</h2>
        <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-texto-3">
          <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-acento" />trabaja</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2 rotate-45 bg-atencion" />te necesita</span>
          <span className="inline-flex items-center gap-1.5"><span className="grid size-3 place-items-center rounded-full bg-exito text-fondo"><Check className="size-2" strokeWidth={3} /></span>comprobado</span>
          <span className="inline-flex items-center gap-1.5"><ChevronsUp className="size-3" />subió de modelo</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-texto-3" />apartada</span>
        </p>
      </header>

      <div className="grid grid-cols-[minmax(0,13rem)_minmax(0,1fr)] gap-x-4 max-md:grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        {/* el eje: las horas, y «ahora» al final */}
        <div className="max-md:hidden" />
        <div className="relative h-6 max-md:hidden">
          <div className="absolute inset-y-0 right-8 left-3">
            {p.marcas.map((m) => (
              <span key={m.t} className="absolute bottom-1 -translate-x-1/2 font-mono text-[10.5px] whitespace-nowrap text-texto-3 tabular-nums" style={{ left: `${m.x}%` }}>{m.texto}</span>
            ))}
            <span className="absolute bottom-1 left-full ml-1 font-mono text-[10.5px] text-acento">ahora</span>
          </div>
        </div>

        {p.filas.map((f, i) => {
          // un futuro que sigue a otro del mismo encargo no repite el título: lleva el nombre de su IA
          const sigue = !!f.arena && p.filas[i - 1]?.arena === f.arena
          return (
          <motion.button key={f.abrir} layout="position" transition={{ type: 'spring', stiffness: 420, damping: 38 }} type="button" onClick={() => onAbrir(f.abrir)}
            className="col-span-2 grid grid-cols-subgrid items-center rounded-3 py-1.5 text-left transition-colors hover:bg-s1 focus-visible:bg-s1 focus-visible:outline-none max-md:col-span-1">
            <span className={cn('grid min-w-0 gap-0.5 px-3', f.arena && 'border-l-2 border-acento/40 pl-2.5')}>
              <span className={cn('truncate text-[13.5px]', sigue ? 'text-texto-2' : 'text-texto')}>{sigue ? f.tramos.at(-1)!.ia.nombre : f.titulo}</span>
              <span className="truncate text-[11.5px] text-texto-3">{subtitulo(f, motivos?.[f.abrir], porArena.get(f.arena ?? '') ?? 0, sigue)}</span>
            </span>
            <span className="relative h-9 max-md:hidden">
              <span className="absolute inset-y-0 right-8 left-3">
                {p.marcas.map((m) => <span key={m.t} aria-hidden className="absolute inset-y-0 w-px bg-linea/70" style={{ left: `${m.x}%` }} />)}
                <span aria-hidden className="absolute inset-y-0 left-full w-px bg-acento/30" />
                {f.tramos.map((tr, i) => <Linea key={tr.id} x={x} tramo={tr} ultimo={i === f.tramos.length - 1} final={f.final} />)}
                {f.pulso && <Pulso en={x(f.tramos[f.tramos.length - 1].hasta)} cubos={f.pulso} />}
                <span className="absolute inset-y-0" style={{ left: `${x(f.tramos[f.tramos.length - 1].hasta)}%` }}><Sello final={f.final} /></span>
              </span>
            </span>
          </motion.button>
          )
        })}
      </div>
      {p.fuera > 0 && <p className="m-0 px-3 text-[12px] text-texto-3">Y {p.fuera === 1 ? 'otra tarea' : `${p.fuera} tareas más`} en el lateral.</p>}
    </section>
  )
})
