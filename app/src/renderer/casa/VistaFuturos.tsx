// La vista de los futuros (etapa 4, 13-nov): el mismo encargo hecho por varias IAs a la vez, lado a lado. Arriba, la frase
// del Taller (quién va arriba y por qué) y en qué se diferencian; debajo, una columna por IA con lo que se ve sin abrir
// nada: cómo acabó, cuánto tardó y costó, su recibo, lo que dijo y sus ficheros (los que solo tocó ella, marcados). Cada
// columna tiene «Quedarme con esta» con lo que pasa al pulsarlo. Con teclado: 1-3 o ←/→ eligen columna, ↵ arma y otro ↵
// confirma (descartar las otras no se hace de un golpe de tecla), Esc desarma. El modelo: futuros-vista.ts.
import { ArrowLeft, Check, CircleSlash, ReceiptText, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Futuros, TareaTaller } from '../lib/bridge'
import { usd } from '../../main/taller/formato'
import { cn } from '../lib/cn'
import { Button } from '../ui/button'
import { Kbd } from '../ui/kbd'
import { escribe } from './decisiones'
import { vistaDeFuturos, type Columna } from './futuros-vista'
import { IconoIA } from './TusIAs'

const ESCALON: Record<Columna['escalon'], { texto: string; tono: string }> = {
  comprobada: { texto: 'Comprobada', tono: 'text-exito' }, lista: { texto: 'Terminó', tono: 'text-texto-2' }, trabajando: { texto: 'Trabajando', tono: 'text-acento' },
  apartada: { texto: 'Apartada', tono: 'text-texto-3' }, falla: { texto: 'Su prueba falla', tono: 'text-peligro' }, 'no-termino': { texto: 'No terminó', tono: 'text-peligro' },
}
const tiempo = (ms: number | null) => (ms === null ? '—' : ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`)

function Sello({ e }: { e: Columna['escalon'] }) {
  const { texto, tono } = ESCALON[e]
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[12px] font-medium', tono)}>
      {e === 'comprobada' ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden />
        : e === 'falla' || e === 'no-termino' ? <X className="size-3.5" strokeWidth={2.5} aria-hidden />
        : e === 'apartada' ? <CircleSlash className="size-3.5" aria-hidden />
        : <span aria-hidden className={cn('size-1.5 rounded-full bg-current', e === 'trabajando' && 'motion-safe:animate-[respirar_1.6s_ease-in-out_infinite]')} />}
      {texto}
    </span>
  )
}

function Cifra({ etiqueta, valor }: { etiqueta: string; valor: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-[11px] text-texto-3">{etiqueta}</dt>
      <dd className="m-0 text-[14px] text-texto tabular-nums">{valor}</dd>
    </div>
  )
}

export function VistaFuturos({ arena, tareas, ahora, estado, onQuedarse, onAbrir, onVolver }: {
  arena: string; tareas: TareaTaller[]; ahora: number
  /** Lo que dice el Taller de esta arena (orden, coste y frase). Sin él, se ordena aquí. */
  estado?: () => Promise<Futuros | null>
  /** Se queda con una: la aplica si hay qué y descarta las demás. Devuelve el error, o null. */
  onQuedarse(id: string): Promise<string | null>
  onAbrir(id: string): void; onVolver(): void
}) {
  const [delTaller, setDelTaller] = useState<Futuros | null>(null)
  // la clave cambia con lo que importa de la arena (estado, prueba, ficheros), no con cada latido de actividad
  const clave = tareas.filter((t) => t.arena === arena).map((t) => `${t.id}:${t.estado}:${t.recibo?.estado ?? ''}:${t.cambios?.ficheros ?? 0}:${t.aplicada ? 1 : 0}`).join('|')
  const pedir = useRef(estado); pedir.current = estado
  useEffect(() => { let vivo = true; void pedir.current?.().then((f) => { if (vivo) setDelTaller(f) }); return () => { vivo = false } }, [arena, clave])
  const v = useMemo(() => vistaDeFuturos(arena, tareas, delTaller, ahora), [arena, tareas, delTaller, ahora])
  const [foco, setFoco] = useState(0)
  const [armada, setArmada] = useState<string | null>(null)
  const [ocupada, setOcupada] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const quedarse = async (c: Columna) => {
    setArmada(null); setError(null); setOcupada(c.tarea)
    try { const e = await onQuedarse(c.tarea); if (e) setError(e) } finally { setOcupada(null) }
  }
  const ultimo = useRef({ v, foco, armada, quedarse }); ultimo.current = { v, foco, armada, quedarse }
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const { v, foco, armada, quedarse } = ultimo.current
      if (!v || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || escribe(document.activeElement) || document.querySelector('[role="menu"],[role="dialog"]')) return
      const n = v.columnas.length
      const ir = (i: number) => { e.preventDefault(); setArmada(null); setFoco((i + n) % n) }
      if (/^[1-9]$/.test(e.key) && Number(e.key) <= n) ir(Number(e.key) - 1)
      else if (e.key === 'ArrowRight') ir(foco + 1)
      else if (e.key === 'ArrowLeft') ir(foco - 1)
      else if (e.key === 'Escape' && armada) { e.preventDefault(); setArmada(null) }
      else if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
        const c = v.columnas[foco]
        if (!c?.puede || v.elegida) return
        e.preventDefault()
        if (armada === c.tarea) void quedarse(c); else setArmada(c.tarea)
      }
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [])

  if (!v) return (
    <section className="mx-auto grid w-full max-w-[760px] gap-3 px-8 py-10">
      <p className="m-0 text-[14px] text-texto-3">Estos futuros ya no están: te quedaste con uno o se descartaron.</p>
      <Button type="button" variant="outline" size="sm" className="justify-self-start rounded-full" onClick={onVolver}>Volver a Inicio</Button>
    </section>
  )
  const n = v.columnas.length
  const cuantas = n === 2 ? 'Dos' : n === 3 ? 'Tres' : String(n)
  return (
    <section aria-label={`Los futuros de «${v.titulo}»`} className="mx-auto grid w-full max-w-[1120px] content-start gap-8 px-8 py-8 max-md:px-4">
      <header className="grid max-w-[760px] gap-3">
        <button type="button" onClick={onVolver} className="inline-flex items-center gap-1.5 justify-self-start text-[13px] text-texto-3 hover:text-texto">
          <ArrowLeft className="size-3.5" aria-hidden />Inicio
        </button>
        <h1 className="m-0 font-display text-[30px] leading-[1.12] font-normal tracking-[-0.015em] text-balance text-texto max-md:text-[24px]">{v.titulo}</h1>
        <p className="m-0 text-[15px] leading-[1.6] text-pretty text-texto-2">{cuantas} IAs hicieron esta tarea a la vez. {v.frase}</p>
        {v.diferencias.length > 0 && (
          <ul aria-label="En qué se diferencian" className="m-0 grid list-none gap-1 p-0 text-[13.5px] leading-[1.55] text-pretty text-texto-2">
            {v.diferencias.map((d) => <li key={d} className="flex gap-2"><span aria-hidden className="mt-[9px] size-1 shrink-0 rounded-full bg-texto-3" />{d}</li>)}
          </ul>
        )}
      </header>

      {/* Una hoja de comparar, no tres tarjetas: las filas (cifras, recibo, lo que dijo, ficheros, botón) van alineadas
          entre columnas con subgrid, así se compara de un vistazo de izquierda a derecha. Por debajo de lg, una tras otra. */}
      <div className={cn('grid overflow-hidden rounded-4 border border-linea max-lg:grid-cols-1 max-lg:divide-y lg:divide-x divide-linea',
        n === 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3')}>
        {v.columnas.map((c, i) => {
          const elegida = v.elegida === c.tarea, descartable = !!v.elegida && !elegida
          const fuera = c.escalon === 'apartada' || c.escalon === 'falla' || c.escalon === 'no-termino'
          return (
            <article key={c.tarea} aria-label={c.ia.nombre} onMouseEnter={() => { if (foco !== i) { setFoco(i); setArmada(null) } }}
              className={cn('grid content-start gap-4 p-5 transition-colors lg:row-span-6 lg:grid-rows-subgrid',
                c.arriba ? 'bg-s1' : 'bg-fondo', foco === i && 'ring-1 ring-inset ring-linea-fuerte', descartable && 'opacity-60')}>
              <header className="flex min-w-0 items-start gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-linea bg-fondo"><IconoIA id={c.ia.id} nombre={c.ia.nombre} px={16} /></span>
                <span className="grid min-w-0">
                  <span className="truncate text-[15px] text-texto">{c.ia.nombre}</span>
                  {c.modelo && <span className="truncate text-[12px] text-texto-3">{c.modelo}</span>}
                </span>
                <span className="mt-0.5 ml-auto shrink-0"><Sello e={c.escalon} /></span>
              </header>

              <dl className={cn('m-0 grid grid-cols-3 gap-3 border-y border-linea py-3', fuera && 'text-texto-2')}>
                <Cifra etiqueta="Tardó" valor={tiempo(c.ms)} />
                <Cifra etiqueta="Costó" valor={c.coste === null ? '—' : usd(c.coste)} />
                <Cifra etiqueta="Cambios" valor={c.ficheros.length ? <><span className="text-exito">+{c.mas}</span> <span className="text-peligro">−{c.menos}</span></> : '—'} />
              </dl>

              {c.recibo ? <p className="m-0 flex items-start gap-1.5 text-[13px] leading-[1.5] text-texto-2"><ReceiptText className="mt-[3px] size-3.5 shrink-0" aria-hidden />{c.recibo}</p> : <div aria-hidden />}
              {c.dijo ? <blockquote className="m-0 border-l-2 border-linea pl-3 text-[13.5px] leading-[1.6] text-pretty text-texto-2">{c.dijo}</blockquote> : <div aria-hidden />}
              {c.ficheros.length > 0 ? (
                <ul aria-label="Sus ficheros" className="m-0 grid list-none content-start gap-1 p-0 font-mono text-[12px] text-texto-2">
                  {c.ficheros.slice(0, 8).map((f) => (
                    <li key={f.ruta} className="flex min-w-0 items-baseline gap-2">
                      <span className="min-w-0 truncate">{f.ruta}</span>
                      {f.solo && <span className="shrink-0 rounded-full bg-acento-velo px-1.5 font-sans text-[10.5px] text-acento">solo esta</span>}
                      <span className="ml-auto shrink-0 tabular-nums"><span className="text-exito">+{f.mas}</span> <span className="text-peligro">−{f.menos}</span></span>
                    </li>
                  ))}
                  {c.ficheros.length > 8 && <li className="font-sans text-texto-3">y {c.ficheros.length - 8} más</li>}
                </ul>
              ) : <p className="m-0 text-[12.5px] text-texto-3">No cambió ningún fichero.</p>}

              <footer className="grid content-end gap-2 pt-1">
                {elegida ? <p className="m-0 inline-flex items-center gap-1.5 text-[13.5px] text-exito"><Check className="size-4" aria-hidden />Te quedaste con esta</p> : (
                  <>
                    <Button type="button" variant={c.arriba ? 'default' : 'ghost'} disabled={!c.puede || !!ocupada || descartable} onClick={() => void quedarse(c)}
                      className={cn('justify-center gap-2 rounded-full transition-transform active:scale-[0.97]', !c.arriba && 'bg-s3 text-texto hover:bg-s3/70')}>
                      {ocupada === c.tarea ? 'Quedándome con esta…' : armada === c.tarea ? `↵ otra vez para quedarte con ${c.ia.nombre}` : 'Quedarme con esta'}
                      {foco === i && c.puede && !ocupada && <Kbd className={cn('h-[18px] min-w-[18px] rounded-[5px] px-1 text-[11px]', c.arriba ? 'bg-sobre-acento/15 text-sobre-acento' : 'bg-s3 text-texto-2')}>↵</Kbd>}
                    </Button>
                    <p className="m-0 text-[12px] leading-[1.5] text-pretty text-texto-3">{c.consecuencia}</p>
                  </>
                )}
                <button type="button" onClick={() => onAbrir(c.tarea)} className="justify-self-start py-1 text-[12.5px] text-texto-3 underline-offset-4 hover:text-texto hover:underline">Leer su hoja</button>
              </footer>
            </article>
          )
        })}
      </div>
      {error && <p role="alert" className="m-0 text-[13px] text-peligro">{error}</p>}
      <p className="m-0 inline-flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-texto-3 max-md:hidden">
        <span className="inline-flex items-center gap-1"><Kbd className="h-[18px] rounded-[5px] bg-s3 px-1 text-[11px] text-texto-2">1</Kbd>–<Kbd className="h-[18px] rounded-[5px] bg-s3 px-1 text-[11px] text-texto-2">{n}</Kbd> o ←/→ eligen</span>
        <span className="inline-flex items-center gap-1"><Kbd className="h-[18px] rounded-[5px] bg-s3 px-1 text-[11px] text-texto-2">↵</Kbd> dos veces, quedarte con ella</span>
      </p>
    </section>
  )
}
