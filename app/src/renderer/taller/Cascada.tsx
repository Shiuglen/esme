// La cascada de un turno (de tus marcadores: las trazas de @sergiorocaa y Rex/Charm): cada herramienta en su sitio y con
// su tamaño sobre el tiempo del turno; tu espera, rayada dentro de su barra; el proveedor y los atascos en su carril. Al
// pasar por una barra (o con el teclado) su ficha se lee abajo; sin nada elegido, la más lenta. Con muchas herramientas
// pasa a código de barras. Las barras nacen una vez, con muelle, y quietas si pides menos movimiento.
import { motion, useReducedMotion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import type { Cascada as DatosCascada } from '../../main/taller/traza'
import { cifra } from '../lib/cifras'
import { cn } from '../lib/cn'
import { duracionFina, geometriaCascada, nombreClase } from './leer-traza'

const COLOR_CLASE: Record<string, string> = {
  execute: 'bg-info', edit: 'bg-acento', read: 'bg-texto-3', search: 'bg-texto-3/70', fetch: 'bg-info/60',
  think: 'bg-acento/50', delete: 'bg-peligro/60', move: 'bg-texto-3/60',
}
const colorDe = (clase: string, estado: string) => (estado === 'failed' ? 'bg-peligro' : COLOR_CLASE[clase] ?? 'bg-texto-3/50')
const RAYADO = 'bg-[repeating-linear-gradient(135deg,var(--color-atencion)_0_3px,transparent_3px_6px)]'
const ESTADO: Record<string, string> = { completed: 'terminó', failed: 'falló', in_progress: 'en marcha', pending: 'esperando' }
const COMPACTA = 24   // con más barras, código de barras: sin nombres, la ficha abajo

/** Una fila: el nombre en una columna fija (para que el eje y los carriles casen con las barras) y su pista. */
function Fila({ compacta, etiqueta, children, alto }: { compacta: boolean; etiqueta?: ReactNode; children: ReactNode; alto: string }) {
  return (
    <div className={cn('grid items-center gap-2', compacta ? 'grid-cols-1' : 'grid-cols-[34%_minmax(0,1fr)]')}>
      {!compacta && <span className="truncate text-[11.5px] text-texto-2">{etiqueta}</span>}
      <span className={cn('relative block', alto)}>{children}</span>
    </div>
  )
}

export function Cascada({ c, n }: { c: DatosCascada; n: number }) {
  const g = geometriaCascada(c)
  const quieto = useReducedMotion()
  const [activa, setActiva] = useState<number | null>(null)
  const lenta = g.barras.reduce((m, b, i) => (b.ms > g.barras[m].ms ? i : m), 0)
  const i = activa ?? lenta
  const sel = g.barras[i]
  const compacta = g.barras.length > COMPACTA
  const espera = sel ? sel.esperas.reduce((s, e) => s + (e.ancho * sel.ms) / 100, 0) : 0
  const carril = g.esperas.length + g.proveedor.length + g.silencios.length > 0
  return (
    <figure className="m-0 grid grid-cols-1 gap-1.5" aria-label={`La cascada del turno ${n}`}>
      {carril && (
        <Fila compacta={compacta} etiqueta="Tú, el proveedor y los atascos" alto="h-2.5">
          {g.esperas.map((e, k) => <span key={`e${k}`} title="Esperándote" className={cn('absolute inset-y-0 rounded-full', RAYADO)} style={{ left: `${e.izq}%`, width: `${e.ancho}%` }} />)}
          {g.proveedor.map((e, k) => <span key={`p${k}`} title="Esperando al proveedor" className="absolute inset-y-0 rounded-full bg-texto-3/60" style={{ left: `${e.izq}%`, width: `${e.ancho}%` }} />)}
          {g.silencios.map((e, k) => <span key={`s${k}`} title="Sin señales: aquí se atascó" className="absolute inset-y-0 rounded-full border border-dashed border-atencion/80 bg-atencion-velo" style={{ left: `${e.izq}%`, width: `${e.ancho}%` }} />)}
        </Fila>
      )}
      <ol className={cn('m-0 grid list-none grid-cols-1 p-0', compacta ? 'gap-px' : 'gap-0.5')}>
        {g.barras.map((b, k) => (
          <li key={k}>
            <button type="button" onMouseEnter={() => setActiva(k)} onFocus={() => setActiva(k)} onClick={() => setActiva(k)}
              aria-label={`${b.titulo || nombreClase(b.clase)}: ${duracionFina(b.ms)}${b.estado === 'failed' ? ', falló' : ''}`}
              className={cn('block w-full rounded-1 px-0.5 text-left outline-none transition-colors focus-visible:ring-1 focus-visible:ring-acento', k === i ? 'bg-s2/70' : 'hover:bg-s2/40')}>
              <Fila compacta={compacta} etiqueta={b.titulo || nombreClase(b.clase)} alto={compacta ? 'h-1.5' : 'h-2.5'}>
                <motion.span className={cn('absolute inset-y-0 overflow-hidden rounded-full', colorDe(b.clase, b.estado))}
                  style={{ left: `${b.izq}%`, width: `${b.ancho}%`, originX: 0 }}
                  initial={quieto ? false : { scaleX: 0 }} animate={{ scaleX: 1 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 32, delay: Math.min(k * 0.012, 0.4) }}>
                  {b.esperas.map((e, m) => <span key={m} className={cn('absolute inset-y-0', RAYADO)} style={{ left: `${e.izq}%`, width: `${e.ancho}%` }} />)}
                </motion.span>
              </Fila>
            </button>
          </li>
        ))}
      </ol>
      <Fila compacta={compacta} alto="h-4">
        {g.marcas.map((m, k) => (
          <span key={k} className="absolute top-0 font-mono text-[10.5px] tabular-nums text-texto-3"
            style={{ left: `${m.pct}%`, transform: k === 0 ? 'none' : k === g.marcas.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)' }}>{m.texto}</span>
        ))}
      </Fila>
      <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-[11.5px] text-texto-3" aria-label="Qué es cada color">
        {Object.keys(COLOR_CLASE).filter((c) => g.barras.some((b) => b.clase === c && b.estado !== 'failed')).map((c) => (
          <li key={c} className="flex items-center gap-1.5"><span className={cn('size-2 rounded-full', COLOR_CLASE[c])} aria-hidden />{nombreClase(c)}</li>
        ))}
        {g.barras.some((b) => b.estado === 'failed') && <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-peligro" aria-hidden />Falló</li>}
        {g.esperas.length > 0 && <li className="flex items-center gap-1.5"><span className={cn('h-2 w-3.5 rounded-full', RAYADO)} aria-hidden />Te esperó</li>}
        {g.proveedor.length > 0 && <li className="flex items-center gap-1.5"><span className="h-2 w-3.5 rounded-full bg-texto-3/60" aria-hidden />El proveedor</li>}
        {g.silencios.length > 0 && <li className="flex items-center gap-1.5"><span className="h-2 w-3.5 rounded-full border border-dashed border-atencion/80" aria-hidden />Atasco</li>}
      </ul>
      {sel && (
        <figcaption className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-2 border border-linea/50 bg-s1/40 px-3 py-2 text-[12.5px]">
          <span className="text-texto">«{sel.titulo || nombreClase(sel.clase)}»</span>
          <span className="text-texto-3">{nombreClase(sel.clase)}</span>
          <span className="font-mono text-[11.5px] tabular-nums text-texto-2">{duracionFina(sel.ms)}{espera >= 500 ? ` · te esperó ${duracionFina(espera)}` : ''}</span>
          <span className={sel.estado === 'failed' ? 'text-peligro' : 'text-texto-3'}>{ESTADO[sel.estado] ?? sel.estado}</span>
          {sel.detalle && <code className="line-clamp-2 basis-full whitespace-pre-line font-mono text-[11px] text-texto-2">{sel.detalle}</code>}
        </figcaption>
      )}
      {c.omitidas > 0 && <p className="m-0 text-[11.5px] text-texto-3">Y {cifra(c.omitidas)} más, muy cortas: aquí están las {cifra(g.barras.length)} más largas.</p>}
    </figure>
  )
}
