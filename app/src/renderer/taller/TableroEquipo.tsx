// El tablero del equipo (modo colaborador, C3), dentro de «Nueva tarea»: lo que pidió el equipo, quién está con qué y
// lo que se terminó esta semana. Recoger un encargo lo reserva para ti (nadie más lo coge) y lo arranca en TU Taller,
// con tus motores y tus claves; cuando la tarea acaba, la app le cuenta al equipo cómo terminó.
import { useCallback, useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { toast } from 'sonner'
import { bridge, type EncargoFuera, type Tablero } from '../lib/bridge'
import { haceDe } from './Repeticion'

const quien = (e: EncargoFuera) => e.origen.replace(/^equipo:/, '')

/** El tablero si estás en un equipo (null si no), y recargarlo. */
export function useTableroEquipo(): [Tablero | null, () => void] {
  const [t, setT] = useState<Tablero | null>(null)
  const cargar = useCallback(() => { void bridge.equipo.tablero().then((r) => setT(r.ok ? r.dato : null)).catch(() => setT(null)) }, [])
  useEffect(() => { cargar() }, [cargar])
  return [t, cargar]
}

export function TableroEquipo({ tablero, recargar, arrancar }: {
  tablero: Tablero; recargar(): void
  /** Crea la tarea en tu Taller con el origen del equipo; true si arrancó. */
  arrancar(e: EncargoFuera): Promise<boolean>
}) {
  const ahora = Date.now() / 1000
  const recoger = async (e: EncargoFuera) => {
    // primero se reserva (si otro se adelantó, el equipo lo dice), luego se arranca
    const r = await bridge.equipo.recoger(e.id)
    if (!r.ok) { toast.error(r.error); recargar(); return }
    if (await arrancar(e)) toast('Encargo recogido', { description: 'Está en marcha en tu Taller; al terminar, el equipo sabrá cómo acabó.' })
    else toast.error('Lo recogiste, pero la tarea no arrancó: elige un motor y vuelve a intentarlo desde aquí.')
    recargar()
  }
  if (!tablero.pendientes.length && !tablero.en_marcha.length && !tablero.hechos.length) return null
  return (
    <section aria-label="Tablero del equipo" className="mt-5 grid gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[13px] font-medium text-texto">Tablero del equipo</span>
        <span className="text-[12px] text-texto-3">Lo recoges tú y lo haces con tus motores; nadie más lo coge.</span>
      </div>
      {tablero.pendientes.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5">
          {tablero.pendientes.map((e) => (
            <div key={e.id} className="grid content-start gap-1.5 rounded-3 border border-linea-fuerte/40 bg-s1/60 p-3.5">
              <span className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-2 bg-acento-velo text-acento"><Users className="size-4" strokeWidth={1.75} /></span>
                <span className="text-[13.5px] font-medium text-texto">{e.titulo}</span>
              </span>
              <span className="text-[11px] text-texto-3">Lo pidió {quien(e)} · {haceDe(e.ts, ahora)}</span>
              <span className="line-clamp-3 text-[12.5px] leading-snug text-texto-2" title={e.texto}>{e.texto}</span>
              <button type="button" onClick={() => void recoger(e)}
                className="mt-1 w-fit rounded-full border border-linea px-2.5 py-1 text-[11.5px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">
                Recoger y arrancar
              </button>
            </div>
          ))}
        </div>
      )}
      {(tablero.en_marcha.length > 0 || tablero.hechos.length > 0) && (
        <ul className="m-0 grid list-none gap-1 p-0 text-[12.5px] text-texto-2">
          {tablero.en_marcha.map((e) => <li key={e.id}><span className="text-texto">{e.por}</span> está con «{e.titulo}» · {haceDe(e.respondido ?? e.ts, ahora)}</li>)}
          {tablero.hechos.map((e) => <li key={e.id} className="text-texto-3"><span className="text-texto-2">{e.por}</span> terminó «{e.titulo}»: {e.resumen}</li>)}
        </ul>
      )}
    </section>
  )
}
