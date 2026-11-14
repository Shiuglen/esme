// «Mientras no estabas», la tarjeta (las reglas, en casa/mientras.ts). Al volver, Inicio abre por ella: una frase con la
// cuenta entera y, debajo, cada cosa que acabó con quién la hizo, si pasó su prueba y a qué hora. Desde cada fila se abre
// su hoja o se ve cómo lo hizo (la película, v1/SalaPelicula.tsx) sin salir de Inicio. Lo que se cortó a medias y sigue
// esperando se retoma aquí mismo. Lo que pide permiso o falló no se repite: va justo debajo, en la bandeja. Entra una vez
// y se queda quieta; «Entendido» la quita hasta la próxima vez que vuelvas.
import { Check, Play, RotateCw, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useCallback, useState } from 'react'
import { bridge } from '../lib/bridge'
import { cn } from '../lib/cn'
import { Button } from '../ui/button'
import { duracionDicha } from '../v1/pelicula-hoja'
import { pedirPelicula, SalaPelicula } from '../v1/SalaPelicula'
import { horaDicha, type Acabada, type Vuelta } from './mientras'
import { IconoIA } from './TusIAs'

/** Las filas que se ven de entrada; el resto, tras «y N más». */
const FILAS = 4
const accion = 'h-7 shrink-0 gap-1.5 rounded-full px-2.5 text-[12.5px] font-normal text-texto-2 hover:text-texto'

export function MientrasNoEstabas({ v, ahora, onAbrir, onEntendido, pelicula = bridge.taller.pelicula, retomar = bridge.taller.retomar, className }: {
  v: Vuelta; ahora: number
  /** Abre la hoja de una tarea. */
  onAbrir(id: string): void
  onEntendido(): void
  /** «Cómo lo hizo»: de dónde sale la película (en el laboratorio, la de muestra). */
  pelicula?: typeof bridge.taller.pelicula
  /** Retoma una tarea que se cortó a medias, donde iba. */
  retomar?: typeof bridge.taller.retomar
  className?: string
}) {
  const [todas, setTodas] = useState(false)
  const [viendo, setViendo] = useState<Acabada | null>(null)
  const [retomando, setRetomando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cargar = useCallback(() => pelicula(viendo!.id), [pelicula, viendo])
  const filas = todas ? v.acabaron : v.acabaron.slice(0, FILAS)
  const resto = v.acabaron.length - filas.length
  const cortes = v.teNecesitan.filter((x) => x.motivo === 'corte')
  const seguir = async (id: string) => {
    setRetomando(id); setError(null)
    try { const r = await retomar(id); if (!r.ok) setError(r.error || 'No se pudo retomar.') }
    catch { setError('No se pudo retomar.') }
    finally { setRetomando(null) }
  }
  return (
    <>
    <motion.section aria-label="Mientras no estabas" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
      className={cn('rounded-4 border border-linea bg-s1', className)}>
      <div className="grid gap-3 px-5 pt-4 pb-3">
        <header className="flex items-baseline gap-2 text-[12.5px]">
          <span className="font-medium text-texto-2">Mientras no estabas</span>
          <span className="ml-auto shrink-0 text-texto-3 tabular-nums">{duracionDicha(v.fuera)} fuera</span>
        </header>
        <div className="grid gap-1.5">
          <p className="m-0 font-display text-[21px] leading-[1.25] tracking-[-0.01em] text-balance text-texto">{v.frase}</p>
          {v.nota && <p className="m-0 text-[13px] leading-[1.5] text-texto-2">{v.nota}</p>}
        </div>
        <div className="-mx-2 grid empty:hidden">
        {filas.length > 0 && (
          <ol aria-label="Lo que acabó" className="m-0 grid list-none p-0">
            {filas.map((a) => (
              <li key={a.id} className="flex min-w-0 items-center gap-1 rounded-2 transition-colors hover:bg-s2">
                <button type="button" onClick={() => onAbrir(a.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-2 px-2 py-1.5 text-left text-[13.5px]">
                  <IconoIA id={a.ia.id} nombre={a.ia.nombre} px={14} />
                  <span className="min-w-0 truncate text-texto">{a.titulo}</span>
                  {a.prueba === 'comprobado' && <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] text-exito"><Check aria-hidden className="size-3.5" />Comprobado</span>}
                  {a.prueba === 'falla' && <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] text-peligro"><X aria-hidden className="size-3.5" />Su prueba falla</span>}
                  <span className="ml-auto shrink-0 pl-2 text-[12px] text-texto-3 tabular-nums">{horaDicha(a.cuando, ahora)}</span>
                </button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setViendo(a)} onPointerEnter={() => void pedirPelicula()} onFocus={() => void pedirPelicula()} aria-label={`Ver cómo lo hizo: ${a.titulo}`} className={accion}>
                  <Play aria-hidden className="size-3" /><span className="max-sm:sr-only">Cómo lo hizo</span>
                </Button>
              </li>
            ))}
          </ol>
        )}
        {cortes.length > 0 && (
          <ol aria-label="Lo que se cortó a medias" className="m-0 grid list-none p-0">
            {cortes.map((c) => (
              <li key={c.id} className="flex min-w-0 items-center gap-1 rounded-2 transition-colors hover:bg-s2">
                <button type="button" onClick={() => onAbrir(c.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-2 px-2 py-1.5 text-left text-[13.5px]">
                  <span aria-hidden className="mx-1 size-1.5 shrink-0 rotate-45 bg-atencion" />
                  <span className="min-w-0 truncate text-texto">{c.titulo}</span>
                  <span className="shrink-0 text-[12.5px] text-atencion">Se cortó a medias</span>
                </button>
                <Button type="button" variant="ghost" size="sm" disabled={retomando !== null} onClick={() => void seguir(c.id)} className={accion}>
                  <RotateCw aria-hidden className={cn('size-3', retomando === c.id && 'animate-spin')} /><span className="max-sm:sr-only">Retomar</span>
                </Button>
              </li>
            ))}
          </ol>
        )}
        </div>
        {error && <p role="alert" className="m-0 text-[12.5px] text-peligro">{error}</p>}
        <footer className="flex items-center gap-2">
          {resto > 0 && <button type="button" onClick={() => setTodas(true)} className="text-[12.5px] text-texto-3 underline-offset-4 hover:text-texto hover:underline">y {resto} más</button>}
          <Button type="button" variant="ghost" size="sm" onClick={onEntendido} className="ml-auto rounded-full text-texto-2 hover:text-texto">Entendido</Button>
        </footer>
      </div>
    </motion.section>
    {/* fuera de la tarjeta: la sala es a pantalla completa y la tarjeta se mueve al entrar */}
    {viendo && <SalaPelicula titulo={viendo.titulo} cargar={cargar} onCerrar={() => setViendo(null)} volver="Volver a Inicio" />}
    </>
  )
}
