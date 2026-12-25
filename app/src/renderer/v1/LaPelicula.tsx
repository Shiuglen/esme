// «Cómo lo hizo»: la tarea como una película. Arrastras la línea de tiempo (o le das al play) y ves a tu IA trabajar otra
// vez: a la izquierda, lo que hacía en cada momento contado en una frase; a la derecha, el fichero que tocó tal como lo
// dejó; abajo, el pulso de la tarea con sus marcas (cada pedido, el relevo a otro proveedor, la memoria, el recibo, los
// fallos) y lo gastado hasta ese instante. Los datos los monta el proceso principal (main/taller/pelicula.ts).
//
// Reposo: nada se mueve si no le das al play o arrastras. El bucle de reproducción solo existe mientras reproduce y se
// para solo al llegar al final. Las piezas: el Slider de Radix (teclado y lector de pantalla), NumberFlow para las
// cifras, Shiki para el código y Motion para el guion; con «reducir movimiento», sin desplazamientos.
import NumberFlow from '@number-flow/react'
import { AnimatePresence, LayoutGroup, MotionConfig, motion, useReducedMotion } from 'motion/react'
import { Slider as SliderPrimitive } from 'radix-ui'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRightLeft, BookOpen, Brain, Check, CircleAlert, FilePen, FileSearch, Flag, Globe, Hourglass, Lightbulb, MessageSquare,
  Pause, Play, Quote, ReceiptText, RotateCcw, Search, ShieldCheck, SquareTerminal, TrendingUp, Wrench, X, type LucideIcon,
} from 'lucide-react'
import type { ClaseFotograma, Fotograma, Pelicula } from '../../main/taller/pelicula'
import { cn } from '../lib/cn'
import { useFocusTrap } from '../lib/hooks/use-focus-trap'
import { IconoIA } from '../casa/TusIAs'
import { lenguajeDe, resaltadorCon, resaltar, TEMA_RESALTADO, type Pieza } from '../taller/resaltado'
import { ShikiMagicMove } from '@shikijs/magic-move/react'
import '@shikijs/magic-move/style.css'
import { Aviso } from '../components/Pagina'
import { Segmentos } from '../components/Segmentos'
import { Kbd } from '../ui/kbd'
import { Skeleton } from '../ui/skeleton'
import {
  duracionDicha, ESPERA_QUE_SE_DICE_MS, ficheroEn, fraseDe, idDeProveedor, indiceEn, lineasDeCambio, marcasDe, momentoDe, primeraVezDe, reloj, velocidadPara, viajeDe,
  type Marca, type Momento,
} from './pelicula-hoja'

const ICONO_HERRAMIENTA: Record<string, LucideIcon> = { read: FileSearch, edit: FilePen, delete: FilePen, move: FilePen, execute: SquareTerminal, search: Search, fetch: Globe, think: Brain }
const ICONO: Record<ClaseFotograma, LucideIcon> = {
  pedido: MessageSquare, dijo: Quote, penso: Brain, herramienta: Wrench, plan: BookOpen, recuerdo: BookOpen, aprendido: Lightbulb,
  permiso: ShieldCheck, relevo: ArrowRightLeft, modelo: TrendingUp, recibo: ReceiptText, retomada: RotateCcw, fallo: CircleAlert, fin: Flag,
}
/** Lo que es cada paso, dicho en pequeño encima de su frase. */
const QUE: Record<ClaseFotograma, string> = {
  pedido: 'Le pediste', dijo: 'Te dijo', penso: 'Pensó', herramienta: 'Hizo', plan: 'Se hizo un plan', recuerdo: 'Se acordó', aprendido: 'Aprendió',
  permiso: 'Te pidió permiso', relevo: 'Cambió de manos', modelo: 'Cambió de modelo', recibo: 'Lo comprobó', retomada: 'Lo retomó', fallo: 'Falló', fin: 'Acabó el turno',
}
const QUE_HERRAMIENTA: Record<string, string> = { read: 'Leyó', edit: 'Cambió un fichero', delete: 'Borró', move: 'Movió', execute: 'Ejecutó', search: 'Buscó', fetch: 'Consultó', think: 'Pensó' }
const queDe = (f: { clase: ClaseFotograma; herramienta?: Fotograma['herramienta'] }) => (f.clase === 'herramienta' ? QUE_HERRAMIENTA[f.herramienta?.clase ?? ''] ?? 'Hizo' : QUE[f.clase])
const iconoDe = (f: Fotograma): LucideIcon => (f.clase === 'herramienta' ? ICONO_HERRAMIENTA[f.herramienta?.clase ?? ''] ?? Wrench : ICONO[f.clase])
const tonoDe = (f: { clase: ClaseFotograma; estado?: string }): string =>
  f.clase === 'fallo' || (f.clase === 'recibo' && f.estado === 'falla') || (f.clase === 'permiso' && f.estado === 'denegado') ? 'text-peligro'
  : f.clase === 'recibo' && f.estado === 'verificado' ? 'text-exito'
  : f.clase === 'relevo' || f.clase === 'modelo' ? 'text-acento'
  : f.clase === 'recuerdo' || f.clase === 'aprendido' ? 'text-memoria'
  : f.clase === 'pedido' ? 'text-texto' : 'text-texto-3'
const horaReal = (ms: number | null) => (ms === null ? null : new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }))
/** Cuánto se queda cada momento con la sala al reproducir (ms de verdad): lo justo para leerlo. */
const PAUSA: Record<Momento['tipo'], number> = { espera: 1_700, relevo: 2_400, recibo: 1_900, aprendido: 1_900 }

export function LaPelicula({ titulo, cargar, onCerrar, volver = 'Volver a la hoja' }: {
  titulo: string
  /** adónde vuelve al cerrar, dicho en el botón (desde Inicio, «Volver a Inicio») */
  volver?: string
  /** de dónde sale la película (bridge.taller.pelicula, o la del laboratorio) */
  cargar(): Promise<{ ok: true; pelicula: Pelicula } | { ok: false; error: string }>
  onCerrar(): void
}) {
  const [p, setP] = useState<Pelicula | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    void cargar().then((r) => { if (!vivo) return; if (r.ok) setP(r.pelicula); else setError(r.error) }).catch((e: unknown) => { if (vivo) setError(String(e)) })
    return () => { vivo = false }
  }, [cargar])
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onCerrar() } }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [onCerrar])
  // La sala se abre siempre desde un botón («Ver cómo lo hizo»), y el foco se quedaba en él, detrás: el espacio volvía a
  // pulsarlo en vez de reproducir. Al abrir, el foco pasa a la sala (no a un botón: así el espacio es el play); Tab no
  // sale de ella, y al cerrar vuelve a donde estaba.
  const sala = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const antes = document.activeElement instanceof HTMLElement ? document.activeElement : null
    sala.current?.focus({ preventScroll: true })
    return () => { if (antes?.isConnected) antes.focus({ preventScroll: true }) }
  }, [])
  useFocusTrap(true, sala)
  return (
    <MotionConfig reducedMotion="user">
      <motion.div ref={sala} tabIndex={-1} role="dialog" aria-modal aria-label={`Cómo lo hizo: ${titulo}`} initial={{ opacity: 0, scale: 0.985 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
        className="fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)_auto] bg-fondo text-texto outline-none">
        <header className="flex items-center gap-4 border-b border-linea px-6 py-3 max-md:px-4">
          <button type="button" onClick={onCerrar} className="inline-flex shrink-0 items-center gap-1.5 rounded-2 px-2 py-1 text-[13px] text-texto-2 transition-colors hover:bg-s2 hover:text-texto">
            <ArrowLeft className="size-3.5" aria-hidden />{volver}
          </button>
          <div className="grid min-w-0 flex-1 leading-tight">
            <span className="text-[12px] text-texto-3">Cómo lo hizo</span>
            <span className="truncate font-display text-[19px] text-texto">{titulo}</span>
          </div>
          {p && <Viaje p={p} />}
          <Kbd className="h-[20px] shrink-0 rounded-[5px] bg-s2 px-1.5 text-[11px] text-texto-3 max-md:hidden">Esc</Kbd>
        </header>
        {error ? <div className="grid place-items-start p-8"><Aviso tono={/escritorio/.test(error) ? 'info' : 'mal'} className="max-w-[640px]">{error}</Aviso></div>
          : !p ? <Cargando />
          : !p.fotogramas.length ? <div className="grid place-items-start p-8"><Aviso tono="info" className="max-w-[640px]">Esta tarea aún no tiene nada que enseñar: en cuanto trabaje, aquí verás cada paso.</Aviso></div>
          : <Sala p={p} />}
      </motion.div>
    </MotionConfig>
  )
}

/** Quiénes trabajaron, de uno a otro: «Claude · tu suscripción → OpenRouter · tu clave». */
function Viaje({ p }: { p: Pelicula }) {
  const v = useMemo(() => viajeDe(p.fotogramas), [p])
  return (
    <div className="flex shrink-0 items-center gap-1.5 text-[12.5px] text-texto-2 max-lg:hidden" aria-label="Quién trabajó">
      {v.map((x, k) => (
        <span key={`${x}-${k}`} className="inline-flex items-center gap-1.5">
          {k > 0 && <ArrowRightLeft className="size-3 text-acento" aria-hidden />}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-linea px-2 py-0.5"><IconoIA id={idDeProveedor(x)} nombre={x} px={13} />{x}</span>
        </span>
      ))}
    </div>
  )
}

function Cargando() {
  return (
    <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-6 p-8 max-lg:grid-cols-1" aria-busy aria-label="Montando la película">
      <div className="grid content-center gap-4"><Skeleton className="h-4 w-40" /><Skeleton className="h-9 w-[85%]" /><Skeleton className="h-9 w-[60%]" /></div>
      <Skeleton className="h-full min-h-60 rounded-4" />
    </div>
  )
}

function Sala({ p }: { p: Pelicula }) {
  const [t, setT] = useState(0)
  const [play, setPlay] = useState(false)
  const porDefecto = useMemo(() => velocidadPara(p.duracion), [p.duracion])
  const [vel, setVel] = useState(porDefecto)
  const fotos = p.fotogramas
  const i = indiceEn(fotos, t)
  const f = fotos[i]!

  // al reproducir, la película se detiene en lo que cuenta la historia: en cada fichero que cambia deja ver cómo se
  // reescribe, y en cada momento (la espera, el cambio de manos, el recibo, lo aprendido) le da la sala un instante.
  // Con «reducir movimiento», no se detiene: se ve y sigue. Cada parada pasa una vez; al buscar a mano se olvidan.
  const quieto = useReducedMotion()
  const momento = useMemo(() => momentoDe(p, i), [p, i])
  const [reescribe, setReescribe] = useState<number | null>(null)
  const [retenido, setRetenido] = useState<number | null>(null)
  const reteniendo = useRef(false)
  reteniendo.current = reescribe !== null || retenido !== null
  const vistas = useRef(new Set<number>())
  useEffect(() => {
    if (!play || quieto || vistas.current.has(i)) return
    if (fotos[i]?.cambios?.some((c) => c.antes !== undefined && c.despues !== undefined)) { vistas.current.add(i); setReescribe(i) }
    else if (momento) { vistas.current.add(i); setRetenido(i) }
  }, [i, play, quieto, fotos, momento])
  useEffect(() => {
    if (retenido === null) return
    const id = setTimeout(() => setRetenido(null), PAUSA[momento?.tipo ?? 'recibo'])
    return () => clearTimeout(id)
  }, [retenido])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!play) { setReescribe(null); setRetenido(null) } }, [play])
  /** Buscar a mano: se para, y lo que ya se ve al llegar no vuelve a detener la película. */
  const buscar = useCallback((x: number) => { setPlay(false); vistas.current = new Set([indiceEn(fotos, x)]); setT(x) }, [fotos])
  // el bucle de reproducción: solo existe mientras reproduce, y se para solo al final
  const ultimo = useRef<number | null>(null)
  useEffect(() => {
    if (!play) { ultimo.current = null; return }
    let id = 0
    const paso = (ahora: number) => {
      const antes = ultimo.current ?? ahora
      ultimo.current = ahora
      if (reteniendo.current) { id = requestAnimationFrame(paso); return }
      setT((x) => {
        const y = Math.min(p.duracion, x + (ahora - antes) * vel)
        if (y >= p.duracion) setPlay(false)
        return y
      })
      id = requestAnimationFrame(paso)
    }
    id = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(id)
  }, [play, vel, p.duracion])
  const irA = useCallback((k: number) => { const x = fotos[Math.max(0, Math.min(fotos.length - 1, k))]; if (x) buscar(x.t) }, [fotos, buscar])
  const alternar = useCallback(() => { setPlay((x) => { if (!x && t >= p.duracion) { setT(0); vistas.current.clear() } return !x }) }, [t, p.duracion])

  // el teclado de la sala: espacio reproduce, las flechas van de paso en paso, Inicio y Fin a los extremos
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const en = document.activeElement
      if (en instanceof HTMLInputElement || en instanceof HTMLTextAreaElement) return
      if (e.key === ' ' && !(en instanceof HTMLButtonElement)) { e.preventDefault(); alternar() }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); irA(i + (e.key === 'ArrowRight' ? 1 : -1)) }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); buscar(e.key === 'Home' ? 0 : p.duracion) }
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [alternar, irA, buscar, i, p.duracion])

  return (
    <>
      <div className="grid min-h-0 grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-0 max-lg:grid-cols-1 max-lg:grid-rows-[auto_minmax(0,1fr)]">
        <Guion fotos={fotos} i={i} onIr={irA} />
        <Fichero p={p} i={i} momento={momento} reescribe={reescribe} onReescrito={() => setReescribe(null)} onIr={irA} />
      </div>
      <Mando p={p} t={t} f={f} play={play} vel={vel} porDefecto={porDefecto} onT={buscar} onPlay={alternar} onVel={setVel} onIr={irA} />
    </>
  )
}

/** El guion: el paso de ahora en grande, los de antes y los de después pequeños y apagados, como un apuntador. */
function Guion({ fotos, i, onIr }: { fotos: readonly Fotograma[]; i: number; onIr(k: number): void }) {
  const ventana = fotos.slice(Math.max(0, i - 3), i + 4)
  return (
    <section aria-label="Lo que hacía" className="relative flex min-h-0 flex-col justify-center overflow-hidden border-r border-linea px-10 py-8 max-lg:border-r-0 max-lg:border-b max-lg:px-5 max-lg:py-5">
      {/* el borde de arriba y de abajo se funden con el fondo: el guion sigue, no se corta */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-fondo to-transparent" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-fondo to-transparent" />
      <LayoutGroup>
        <ol className="m-0 grid list-none gap-4 p-0" aria-live="polite">
          <AnimatePresence initial={false} mode="popLayout">
            {ventana.map((x) => {
              const ahora = x.n === i
              const Icono = iconoDe(x)
              return (
                <motion.li key={x.n} layout="position" initial={{ opacity: 0, y: 16 }} animate={{ opacity: ahora ? 1 : Math.max(0.34, 0.94 - Math.abs(x.n - i) * 0.22), y: 0 }} exit={{ opacity: 0, y: -16 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 38 }} aria-current={ahora ? 'step' : undefined}>
                  <button type="button" onClick={() => onIr(x.n)} tabIndex={ahora ? -1 : 0} className="grid w-full gap-1.5 text-left">
                    <span className={cn('inline-flex items-center gap-2 text-[12px]', ahora ? tonoDe(x) : 'text-texto-3')}>
                      <Icono className="size-3.5" aria-hidden />{queDe(x)}
                      {ahora && horaReal(x.real) && <span className="text-texto-3 tabular-nums">a las {horaReal(x.real)}, turno {x.turno}</span>}
                    </span>
                    <span className={cn('line-clamp-4 text-pretty', ahora ? 'font-display text-[clamp(22px,2.3vw,30px)] leading-[1.22] text-texto' : 'line-clamp-2 text-[14px] leading-snug text-texto-2')}>
                      {fraseDe(x) || queDe(x)}
                    </span>
                    {ahora && x.clase === 'herramienta' && x.herramienta?.orden && (
                      <code className="mt-1 block truncate rounded-2 bg-s1 px-2.5 py-1.5 font-mono text-[12.5px] text-texto-2">{x.herramienta.orden}</code>
                    )}
                  </button>
                </motion.li>
              )
            })}
          </AnimatePresence>
        </ol>
      </LayoutGroup>
    </section>
  )
}

/** El fichero que tocó, tal como lo dejó en ese paso; debajo, todos los que tocó en la tarea. */
function Fichero({ p, i, momento, reescribe, onReescrito, onIr }: { p: Pelicula; i: number; momento: Momento | null; reescribe: number | null; onReescrito(): void; onIr(k: number): void }) {
  const fotos = p.fotogramas
  const actual = ficheroEn(fotos, i)
  const primera = useMemo(() => primeraVezDe(fotos), [fotos])
  const lineas = useMemo(() => (actual ? lineasDeCambio(actual.cambio.antes, actual.cambio.despues) : []), [actual?.cambio])   // eslint-disable-line react-hooks/exhaustive-deps
  const [color, setColor] = useState<{ de: unknown; viejo: Pieza[][]; nuevo: Pieza[][] } | null>(null)
  useEffect(() => {
    if (!actual) return
    let vivo = true
    const { antes, despues, ruta } = actual.cambio
    const lenguaje = lenguajeDe(ruta)
    void Promise.all([resaltar((antes ?? '').split('\n'), lenguaje), resaltar((despues ?? '').split('\n'), lenguaje)])
      .then(([viejo, nuevo]) => { if (vivo) setColor({ de: actual.cambio, viejo, nuevo }) })
    return () => { vivo = false }
  }, [actual?.cambio])   // eslint-disable-line react-hooks/exhaustive-deps
  const caja = useRef<HTMLDivElement>(null)
  // al cambiar de fichero, a lo primero que cambió
  useEffect(() => { caja.current?.querySelector('[data-cambia]')?.scrollIntoView({ block: 'center' }) }, [actual?.cambio])   // eslint-disable-line react-hooks/exhaustive-deps
  const piezas = color && actual && color.de === actual.cambio ? color : null
  const dir = actual?.cambio.ruta.includes('/') ? actual.cambio.ruta.slice(0, actual.cambio.ruta.lastIndexOf('/') + 1) : ''

  return (
    <section aria-label="El fichero" className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-4 px-8 py-6 max-lg:px-4">
      {momento ? <Entreacto m={momento} f={fotos[i]!} moneda={p.coste?.moneda} /> : actual ? (
        <motion.div key={`${actual.foto}-${actual.cambio.ruta}`} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}
          className={cn('grid min-h-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-4 border bg-s1/70 transition-colors duration-500', actual.ahora ? 'border-acento/60' : 'border-linea')}>
          <div className="flex items-center gap-2.5 border-b border-linea px-4 py-2.5">
            <FilePen className={cn('size-3.5 shrink-0', actual.ahora ? 'text-acento' : 'text-texto-3')} aria-hidden />
            <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]"><span className="text-texto-3">{dir}</span><span className="text-texto">{actual.cambio.ruta.slice(dir.length)}</span></span>
            <span className="font-mono text-[12px] tabular-nums"><span className="text-exito">+{actual.cambio.mas}</span> <span className="text-peligro">−{actual.cambio.menos}</span></span>
            <span className={cn('text-[12px]', actual.ahora ? 'text-acento' : 'text-texto-3')}>{reescribe === actual.foto ? 'se reescribe' : actual.ahora ? 'cambia ahora' : 'como quedó'}</span>
          </div>
          {reescribe === actual.foto && actual.ahora ? (
            <Reescritura key={`${actual.foto}-${actual.cambio.ruta}`} antes={actual.cambio.antes ?? ''} despues={actual.cambio.despues ?? ''} ruta={actual.cambio.ruta} onFin={onReescrito} />
          ) : (
          <motion.div ref={caja} initial={{ opacity: 0.35 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }} className="min-h-0 overflow-auto font-mono text-[12.5px] leading-[21px]">
            <table className="w-full border-collapse">
              <tbody>
                {lineas.map((l, k) => l.tipo === 'pliegue' ? (
                  <tr key={k} className="text-texto-3"><td colSpan={3} className="bg-s2/40 px-4 py-0.5 font-sans text-[11.5px]">{l.lineas === 1 ? 'una línea igual' : `${l.lineas} líneas iguales`}</td></tr>
                ) : (
                  <tr key={k} {...(l.tipo !== 'igual' ? { 'data-cambia': true } : {})} className={cn(l.tipo === 'mas' && 'bg-exito-velo', l.tipo === 'menos' && 'bg-peligro-velo')}>
                    <td className="w-10 px-2 text-right text-texto-3 select-none">{l.n ?? ''}</td>
                    <td className={cn('w-4 select-none', l.tipo === 'mas' ? 'text-exito' : 'text-peligro')}>{l.tipo === 'mas' ? '+' : l.tipo === 'menos' ? '−' : ''}</td>
                    <td className="pr-4 whitespace-pre" style={{ color: 'var(--shiki-foreground)' }}>
                      {(() => {
                        const pz = piezas ? (l.tipo === 'menos' ? piezas.viejo[(l.a ?? 1) - 1] : piezas.nuevo[(l.n ?? 1) - 1]) : null
                        return pz ? pz.map((x, j) => <span key={j} style={{ color: x.color, fontStyle: x.cursiva ? 'italic' : undefined }}>{x.contenido}</span>) : (l.texto || ' ')
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {actual.cambio.recortado && <p className="m-0 border-t border-linea px-4 py-2 font-sans text-[12px] text-texto-3">El fichero es largo: aquí se ve su principio.</p>}
          </motion.div>
          )}
        </motion.div>
      ) : (
        <DeUnVistazo p={p} />
      )}
      {p.ficheros.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Ficheros que tocó">
          <span className="mr-1 text-[12px] text-texto-3">{p.ficheros.length === 1 ? 'Tocó un fichero' : `Tocó ${p.ficheros.length} ficheros`}</span>
          {p.ficheros.slice(0, 10).map((x) => (
            <button key={x.ruta} type="button" onClick={() => onIr(primera.get(x.ruta) ?? 0)}
              className={cn('inline-flex max-w-[260px] items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11.5px] transition-colors',
                actual?.cambio.ruta === x.ruta ? 'border-acento/60 text-texto' : 'border-linea text-texto-2 hover:border-linea-fuerte hover:text-texto')}>
              <span className="truncate">{x.ruta.split('/').pop()}</span>
              <span className="text-exito">+{x.mas}</span><span className="text-peligro">−{x.menos}</span>
            </button>
          ))}
          {p.ficheros.length > 10 && <span className="text-[12px] text-texto-3">y {p.ficheros.length - 10} más</span>}
        </div>
      )}
    </section>
  )
}

/** El fichero reescribiéndose de como estaba a como lo dejó: cada trozo de código se desliza a su sitio nuevo (Shiki Magic
 *  Move, transiciones CSS que acaban solas). Si no hay con qué pintarlo o tarda, se sigue sin esperar más de 3 s. */
function Reescritura({ antes, despues, ruta, onFin }: { antes: string; despues: string; ruta: string; onFin(): void }) {
  const [r, setR] = useState<Awaited<ReturnType<typeof resaltadorCon>>>(null)
  const [codigo, setCodigo] = useState(antes)
  const fin = useRef(onFin)
  fin.current = onFin
  useEffect(() => {
    let vivo = true
    void resaltadorCon(lenguajeDe(ruta)).then((x) => { if (!vivo) return; if (x) setR(x); else fin.current() })
    const tope = setTimeout(() => fin.current(), 3_000)
    return () => { vivo = false; clearTimeout(tope) }
  }, [ruta])
  // primero se pinta como estaba y, en el fotograma siguiente, como quedó: la diferencia es lo que se anima
  useEffect(() => { if (!r) return; const id = requestAnimationFrame(() => setCodigo(despues)); return () => cancelAnimationFrame(id) }, [r, despues])
  if (!r) return <div className="min-h-0" />
  return (
    <div className="min-h-0 overflow-hidden px-4 py-3 font-mono text-[12.5px] leading-[21px] [&_.shiki-magic-move-container]:bg-transparent!" style={{ color: 'var(--shiki-foreground)' }}>
      <ShikiMagicMove highlighter={r.resaltador} lang={r.lenguaje} theme={TEMA_RESALTADO} code={codigo}
        options={{ duration: 900, stagger: 0.25, lineNumbers: true, containerStyle: false }} onEnd={() => { if (codigo === despues) setTimeout(() => fin.current(), 450) }} />
    </div>
  )
}

/** Un momento de la historia que se queda con la sala, como un rótulo de cine: la espera que la película se salta, el
 *  cambio de manos de un proveedor a otro, el recibo y lo que aprendió. La frase entera está en el guion; aquí, lo que es. */
function Entreacto({ m, f, moneda }: { m: Momento; f: Fotograma; moneda?: string | undefined }) {
  const hora = horaReal(f.real)
  const gastado = f.coste !== undefined && moneda ? f.coste.toLocaleString('es-ES', { style: 'currency', currency: moneda, maximumFractionDigits: 3 }) : null
  const rotulo = 'm-0 font-display text-[clamp(30px,3.6vw,52px)] leading-[1.05] text-balance text-texto'
  const pie = 'm-0 max-w-[40ch] text-[14px] leading-relaxed text-pretty text-texto-2'
  return (
    <motion.div key={f.n} role="status" aria-label={m.tipo === 'espera' ? `${duracionDicha(m.ms)} después` : m.texto} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
      className="grid min-h-0 place-items-center rounded-4 border border-linea bg-s1/40 p-10 text-center max-lg:p-6">
      {m.tipo === 'espera' ? (
        <div className="grid justify-items-center gap-4">
          <Hourglass className="size-5 text-texto-3" aria-hidden />
          <p className={rotulo}>{duracionDicha(m.ms)} después</p>
          <p className={pie}>La película se salta la espera{hora ? (f.clase === 'pedido' ? `: volviste a las ${hora}` : `: siguió a las ${hora}`) : ''}.</p>
        </div>
      ) : m.tipo === 'relevo' ? (
        <div className="grid justify-items-center gap-7">
          <div className="flex items-start gap-4">
            <Quien nombre={m.de} sale />
            <div aria-hidden className="relative mt-8 h-px w-28 bg-linea-fuerte max-md:w-14">
              <motion.span initial={{ x: 0, opacity: 0 }} animate={{ x: '7rem', opacity: [0, 1, 1, 0] }} transition={{ duration: 1.1, delay: 0.3, ease: [0.4, 0, 0.2, 1] }}
                className="absolute -top-[3px] left-0 size-[7px] -translate-x-1/2 rounded-full bg-acento max-md:hidden" />
            </div>
            <Quien nombre={m.a} />
          </div>
          <div className="grid justify-items-center gap-2">
            <p className={rotulo}>Cambió de manos</p>
            <p className={pie}>La tarea sigue con otro proveedor{hora ? `, a las ${hora}` : ''}. Lo ya hecho va con ella.</p>
          </div>
        </div>
      ) : m.tipo === 'recibo' ? (
        <div className="grid justify-items-center gap-5">
          <Sello tono={m.estado === 'verificado' ? 'exito' : 'peligro'} icono={m.estado === 'verificado' ? Check : X} />
          <p className={rotulo}>{m.estado === 'verificado' ? 'Comprobado' : 'No pasó la comprobación'}</p>
          {gastado && <p className={pie}><span className="text-texto tabular-nums">{gastado}</span> gastados hasta este recibo.</p>}
        </div>
      ) : (
        <div className="grid justify-items-center gap-5">
          <Sello tono="memoria" icono={Lightbulb} />
          <p className={rotulo}>Se lo apuntó</p>
          <p className={pie}>Queda en tu memoria con esta tarea como fuente. Si no te sirve, lo deshaces en la hoja.</p>
        </div>
      )}
    </motion.div>
  )
}

/** Quién trabaja, en grande: su icono y cómo lo conoces. El que sale se apaga. */
function Quien({ nombre, sale = false }: { nombre: string; sale?: boolean }) {
  return (
    <span className={cn('grid w-36 justify-items-center gap-2.5 max-md:w-24', sale && 'opacity-55')}>
      <span className={cn('grid size-16 place-items-center rounded-full border bg-s1', sale ? 'border-linea' : 'border-acento/60')}><IconoIA id={idDeProveedor(nombre)} nombre={nombre} px={28} /></span>
      <span className="text-[12.5px] leading-snug text-pretty text-texto-2">{nombre}</span>
    </span>
  )
}

const TONO_SELLO = { exito: 'bg-exito-velo text-exito', peligro: 'bg-peligro-velo text-peligro', memoria: 'bg-memoria-velo text-memoria' } as const
function Sello({ tono, icono: Icono }: { tono: keyof typeof TONO_SELLO; icono: LucideIcon }) {
  return (
    <motion.span initial={{ scale: 0.7 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 20 }} className={cn('grid size-16 place-items-center rounded-full', TONO_SELLO[tono])}>
      <Icono className="size-7" strokeWidth={2.25} aria-hidden />
    </motion.span>
  )
}

/** Antes de que toque ningún fichero: la tarea de un vistazo, lo que vas a ver. */
function DeUnVistazo({ p }: { p: Pelicula }) {
  const trabajo = p.fotogramas.reduce((s, f) => s + (f.clase === 'fin' ? f.ms ?? 0 : 0), 0) || p.duracion
  const espera = p.cortes.reduce((s, c) => s + c.ms, 0)
  const relevos = p.fotogramas.filter((f) => f.clase === 'relevo').length
  const datos: [string, string][] = [
    [duracionDicha(trabajo), 'trabajando de verdad'],
    [String(p.turnos), p.turnos === 1 ? 'turno' : 'turnos'],
    [String(p.ficheros.length), p.ficheros.length === 1 ? 'fichero cambiado' : 'ficheros cambiados'],
    [String(p.fotogramas.length + p.omitidos), 'pasos'],
    ...(relevos ? [[String(relevos), relevos === 1 ? 'cambio de manos' : 'cambios de manos'] as [string, string]] : []),
    ...(p.coste ? [[p.coste.cantidad.toLocaleString('es-ES', { style: 'currency', currency: p.coste.moneda, maximumFractionDigits: 3 }), 'en total'] as [string, string]] : []),
  ]
  return (
    <div className="grid content-center gap-8 rounded-4 border border-linea bg-s1/40 p-10 max-lg:p-6">
      <div className="grid gap-1.5">
        <span className="text-[12.5px] text-texto-3">La tarea de un vistazo</span>
        <p className="m-0 max-w-[44ch] text-[14.5px] leading-relaxed text-pretty text-texto-2">
          Dale al play o arrastra la línea de abajo y la verás otra vez, paso a paso{espera > 0 ? `, sin los ${duracionDicha(espera)} en que estuvo esperando` : ''}.
        </p>
      </div>
      <dl className="m-0 grid grid-cols-3 gap-x-6 gap-y-6 max-xl:grid-cols-2">
        {datos.map(([v, q]) => (
          <div key={q} className="grid gap-0.5">
            <dt className="order-2 text-[12.5px] text-texto-3">{q}</dt>
            <dd className="order-1 m-0 font-display text-[30px] leading-none text-texto tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** El mando: el play, el pulso de la tarea con sus marcas y el cabezal, el reloj y lo gastado hasta aquí. */
function Mando({ p, t, f, play, vel, porDefecto, onT, onPlay, onVel, onIr }: {
  p: Pelicula; t: number; f: Fotograma; play: boolean; vel: number; porDefecto: number
  onT(t: number): void; onPlay(): void; onVel(v: number): void; onIr(k: number): void
}) {
  const marcas = useMemo(() => marcasDe(p), [p])
  const max = Math.max(1, ...p.densidad)
  const pos = p.duracion ? Math.min(1, t / p.duracion) : 0
  const velocidades = [...new Set([1, porDefecto, porDefecto * 4].filter((v) => v <= 512))]
  const barras = (clase: string) => (
    <svg viewBox={`0 0 ${p.densidad.length} 100`} preserveAspectRatio="none" className={cn('absolute inset-0 size-full', clase)} aria-hidden>
      {p.densidad.map((d, k) => { if (!d) return null; const h = Math.max(6, (100 * d) / max); return <rect key={k} x={k + 0.16} width={0.68} y={100 - h} height={h} rx={0.3} fill="currentColor" /> })}
      <rect x={0} width={p.densidad.length} y={99.4} height={0.6} fill="currentColor" opacity={0.5} />
    </svg>
  )
  return (
    <footer className="grid gap-3 border-t border-linea px-6 pt-4 pb-5 max-md:px-4">
      <div className="flex items-center gap-4">
        <button type="button" onClick={onPlay} aria-label={play ? 'Pausar' : 'Ver la película'}
          className="grid size-10 shrink-0 place-items-center rounded-full bg-acento text-sobre-acento transition-transform hover:scale-[1.04] active:scale-95">
          {play ? <Pause className="size-4" fill="currentColor" aria-hidden /> : <Play className="ml-0.5 size-4" fill="currentColor" aria-hidden />}
        </button>
        <div className="relative h-[84px] min-w-0 flex-1">
          {/* las marcas, encima del pulso */}
          <div className="absolute inset-x-0 top-0 h-[34px]">
            {filas(marcas.filter((m) => m.clase !== 'pedido')).map(({ m, fila }) => <MarcaEn key={`${m.foto}-${m.clase}`} m={m} fila={fila} onIr={onIr} />)}
          </div>
          <div className="absolute inset-x-0 top-[38px] bottom-0">
            {/* el pulso: cuánto pasaba en cada tramo (alto proporcional). Lo ya visto, encendido; lo que falta, más bajo de
                tono pero legible (3:1 de sobra contra el fondo, de noche y de día) */}
            <p className="sr-only">El pulso de la tarea: {p.fotogramas.length + p.omitidos} pasos en {p.turnos === 1 ? 'un turno' : `${p.turnos} turnos`}{p.cortes.length ? `, sin ${p.cortes.length === 1 ? 'una espera' : `${p.cortes.length} esperas`} que la película se salta` : ''}.</p>
            {barras('text-texto-3')}
            <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos * 100}% 0 0)` }}>{barras('text-texto')}</div>
            {/* cada pedido empieza un turno */}
            {marcas.filter((m) => m.clase === 'pedido' && m.pos > 0).map((m) => <span key={m.foto} aria-hidden className="absolute inset-y-0 w-px bg-texto-3/50" style={{ left: `${m.pos * 100}%` }} />)}
            {/* los silencios recortados: aquí pasó tiempo de verdad */}
            {p.cortes.map((c, k) => (
              <span key={k} title={`Aquí pasaron ${duracionDicha(c.ms)}`} className="absolute inset-y-1 w-[3px] -translate-x-1/2 rounded-full bg-fondo ring-1 ring-linea" style={{ left: `${(c.t / Math.max(1, p.duracion)) * 100}%` }}>
                {/* las esperas largas se dicen: la película las recorta, pero pasaron */}
                {c.ms >= ESPERA_QUE_SE_DICE_MS && <span className="absolute top-0 left-2 text-[10.5px] whitespace-nowrap text-texto-3">{duracionDicha(c.ms)} después</span>}
              </span>
            ))}
            <SliderPrimitive.Root value={[t]} min={0} max={Math.max(1, p.duracion)} step={100} onValueChange={(v) => onT(v[0] ?? 0)}
              aria-label="La línea de tiempo de la tarea" className="absolute inset-0 flex h-full touch-none items-center select-none">
              <SliderPrimitive.Track className="relative h-full grow"><SliderPrimitive.Range className="absolute h-full" /></SliderPrimitive.Track>
              <SliderPrimitive.Thumb aria-valuetext={`${reloj(t)} de ${reloj(p.duracion)}: ${fraseDe(f)}`}
                className="relative block h-[52px] w-[2px] cursor-grab rounded-full bg-acento outline-none before:absolute before:-top-1.5 before:left-1/2 before:size-3 before:-translate-x-1/2 before:rounded-full before:bg-acento before:ring-4 before:ring-fondo focus-visible:before:ring-acento/40 active:cursor-grabbing" />
            </SliderPrimitive.Root>
          </div>
        </div>
        <span className="shrink-0 font-mono text-[12.5px] text-texto-2 tabular-nums">{reloj(t)} <span className="text-texto-3">/ {reloj(p.duracion)}</span></span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pl-14 text-[12.5px] text-texto-3 max-md:pl-0">
        <span className="inline-flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <Cifra valor={f.fichas.nuevas} sufijo="fichas nuevas" />
          <Cifra valor={f.fichas.releidas} sufijo="releídas" />
          {f.coste !== undefined && p.coste && (
            <span className="text-texto-2"><NumberFlow value={f.coste} format={{ style: 'currency', currency: p.coste.moneda, maximumFractionDigits: 3 }} locales="es-ES" className="text-texto tabular-nums" /> hasta aquí</span>
          )}
          <span className="inline-flex items-center gap-1.5"><IconoIA id={idDeProveedor(f.proveedor)} nombre={f.proveedor} px={12} />{f.proveedor}</span>
        </span>
        <span className="inline-flex items-center gap-3">
          {p.cortes.length > 0 && <span>Sin los ratos de espera</span>}
          <Segmentos<string> id="velocidad-pelicula" etiqueta="Velocidad" compacto valor={String(vel)} onCambio={(v) => onVel(Number(v))}
            opciones={velocidades.map((v) => ({ id: String(v), texto: v === 1 ? 'Real' : `×${v}` }))} />
        </span>
      </div>
    </footer>
  )
}

function Cifra({ valor, sufijo }: { valor: number; sufijo: string }) {
  return <span><NumberFlow value={valor} locales="es-ES" className="text-texto tabular-nums" /> {sufijo}</span>
}

/** Las marcas que caen casi en el mismo sitio no se tapan: la segunda sube a otra fila. */
function filas(ms: Marca[]): { m: Marca; fila: 0 | 1 }[] {
  const ultimo: [number, number] = [-1, -1]
  return ms.map((m) => {
    const fila = m.pos - ultimo[0] >= 0.018 ? 0 : m.pos - ultimo[1] >= 0.018 ? 1 : 0
    ultimo[fila] = m.pos
    return { m, fila }
  })
}

function MarcaEn({ m, fila, onIr }: { m: Marca; fila: 0 | 1; onIr(k: number): void }) {
  const Icono = m.clase === 'recibo' ? (m.estado === 'verificado' ? Check : m.estado === 'falla' ? X : ReceiptText) : ICONO[m.clase]
  return (
    <button type="button" onClick={() => onIr(m.foto)} title={m.texto} aria-label={`${queDe(m)}: ${m.texto}`}
      className={cn('absolute grid size-[17px] -translate-x-1/2 place-items-center rounded-full bg-fondo ring-1 ring-linea transition-transform hover:scale-125', fila ? 'top-0' : 'top-[17px]', tonoDe(m))}
      style={{ left: `${m.pos * 100}%` }}>
      <Icono className="size-3" strokeWidth={2.25} aria-hidden />
    </button>
  )
}


