// El desglose de una tarea: en qué se fue el tiempo, qué herramientas usó (y cuáles fallaron) y qué gastó cada turno.
// La traza la calcula el Taller con su historial (main/taller/traza.ts): aquí solo llega el resumen. VistaDesglose pinta una
// traza (el laboratorio la usa sola); Desglose la pide y, mientras la tarea trabaja, se pone al día cada pocos segundos.
import { ChevronLeft, ChevronRight, Hourglass } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bridge, type TareaTaller, type TrazaTarea } from '../lib/bridge'
import { cifra } from '../lib/cifras'
import { cn } from '../lib/cn'
import { Cascada } from './Cascada'
import { finDeTurno, fraseDesglose, fraseTurno, nombreClase, repartoDe, type Parte } from './leer-traza'
import { activa, duracion } from './vista'

const COLOR: Record<Parte['clave'], string> = { modelo: 'bg-acento', herramientas: 'bg-info', espera: 'bg-atencion', proveedor: 'bg-texto-3' }
const TURNOS_VISIBLES = 8

export function VistaDesglose({ traza }: { traza: TrazaTarea }) {
  const partes = traza.tiempo ? repartoDe(traza.tiempo) : []
  const herramientas = traza.porClase.reduce((s, c) => s + c.veces, 0)
  const fallaron = traza.porClase.reduce((s, c) => s + c.fallidas, 0)
  const turnos = traza.turnos.slice(-TURNOS_VISIBLES)
  const conCascada = turnos.filter((tu) => tu.cascada)
  const [elegido, setElegido] = useState<number | null>(null)
  const visto = conCascada.find((tu) => tu.n === elegido) ?? conCascada[conCascada.length - 1]
  const pos = visto ? conCascada.indexOf(visto) : -1
  const frase = fraseDesglose(traza)
  return (
    <div className="grid grid-cols-1 gap-5 px-4 py-3">
      {frase && <p className="m-0 text-[14px] leading-relaxed text-texto">{frase}</p>}

      <section aria-labelledby="desglose-tiempo" className="grid grid-cols-1 gap-2">
        <h3 id="desglose-tiempo" className="m-0 text-[13px] font-medium text-texto">En qué se fue el tiempo</h3>
        {partes.length ? (
          <>
            <div className="flex h-2.5 gap-px overflow-hidden rounded-full bg-s2" aria-hidden>
              {partes.map((p) => <div key={p.clave} className={COLOR[p.clave]} style={{ width: `${p.pct}%` }} />)}
            </div>
            <ul className="m-0 grid list-none grid-cols-1 gap-1 p-0 text-[12.5px] text-texto-2">
              {partes.map((p) => (
                <li key={p.clave} className="flex items-center gap-2">
                  <span className={cn('size-2 shrink-0 rounded-full', COLOR[p.clave])} aria-hidden />
                  <span className="min-w-0 flex-1">{p.etiqueta}</span>
                  <span className="font-mono text-[11.5px] tabular-nums text-texto">{duracion(p.ms)}</span>
                  <span className="w-10 text-right font-mono text-[11.5px] tabular-nums text-texto-3">{p.pct} %</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="m-0 text-[12.5px] text-texto-3">
            {traza.conHoras ? 'Aún no hay tiempos que repartir.' : 'Esta tarea es de antes de que Esme guardara la hora: aquí están sus cuentas, no sus tiempos.'}
          </p>
        )}
        {traza.silencio && (
          <p className="m-0 flex items-center gap-2 text-[12.5px] text-atencion">
            <Hourglass className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
            El rato más largo sin señales: {duracion(traza.silencio.ms)}, después de {traza.silencio.despues}.
          </p>
        )}
      </section>

      {visto?.cascada && (
        <section aria-labelledby="desglose-cascada" className="grid grid-cols-1 gap-2">
          <div className="flex items-center gap-2">
            <h3 id="desglose-cascada" className="m-0 min-w-0 flex-1 truncate text-[13px] font-medium text-texto">
              La cascada del turno {visto.n}<span className="font-normal text-texto-3"> · {duracion(visto.cascada.total)}</span>
            </h3>
            {conCascada.length > 1 && (
              <span className="flex shrink-0 items-center gap-0.5">
                <button type="button" aria-label="Turno anterior" disabled={pos <= 0} onClick={() => setElegido(conCascada[pos - 1].n)}
                  className="grid size-7 place-items-center rounded-2 text-texto-2 transition-colors hover:bg-s2 hover:text-texto disabled:opacity-35 disabled:hover:bg-transparent"><ChevronLeft className="size-4" strokeWidth={1.75} /></button>
                <button type="button" aria-label="Turno siguiente" disabled={pos >= conCascada.length - 1} onClick={() => setElegido(conCascada[pos + 1].n)}
                  className="grid size-7 place-items-center rounded-2 text-texto-2 transition-colors hover:bg-s2 hover:text-texto disabled:opacity-35 disabled:hover:bg-transparent"><ChevronRight className="size-4" strokeWidth={1.75} /></button>
              </span>
            )}
          </div>
          <Cascada key={visto.n} c={visto.cascada} n={visto.n} />
        </section>
      )}

      {herramientas > 0 && (
        <section aria-labelledby="desglose-herramientas" className="grid grid-cols-1 gap-2">
          <h3 id="desglose-herramientas" className="m-0 text-[13px] font-medium text-texto">
            Herramientas <span className="font-mono text-[11.5px] font-normal tabular-nums text-texto-3">{cifra(herramientas)}{fallaron ? ` · ${cifra(fallaron)} ${fallaron === 1 ? 'falló' : 'fallaron'}` : ''}</span>
          </h3>
          <ul className="m-0 grid list-none grid-cols-1 gap-1 p-0 text-[12.5px]">
            {traza.porClase.map((c) => (
              <li key={c.clase} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 text-texto-2">{nombreClase(c.clase)}</span>
                {c.fallidas > 0 && <span className="text-[12px] text-peligro">{cifra(c.fallidas)} {c.fallidas === 1 ? 'falló' : 'fallaron'}</span>}
                <span className="w-14 text-right font-mono text-[11.5px] tabular-nums text-texto">{cifra(c.veces)}</span>
                {traza.conHoras && <span className="w-16 text-right font-mono text-[11.5px] tabular-nums text-texto-3">{c.ms !== null ? duracion(c.ms) : '—'}</span>}
              </li>
            ))}
          </ul>
          {traza.lentas.length > 0 && (
            <p className="m-0 text-[12px] text-texto-3">
              Las más lentas: {traza.lentas.map((l, i) => <span key={i}>{i > 0 && ' · '}<span className="text-texto-2">«{l.titulo || nombreClase(l.clase)}»</span> {duracion(l.ms)}</span>)}
            </p>
          )}
          {traza.fallidas.length > 0 && (
            <div className="grid grid-cols-1 gap-1">
              <p className="m-0 text-[12px] text-texto-3">Las que fallaron{fallaron > traza.fallidas.length ? ` (las primeras ${traza.fallidas.length})` : ''}:</p>
              <ul className="m-0 grid list-none grid-cols-1 gap-1 p-0">
                {traza.fallidas.map((f, i) => (
                  <li key={i} className="rounded-2 border border-peligro/25 bg-peligro-velo/40 px-2.5 py-1.5 text-[12.5px] text-texto">
                    «{f.titulo || nombreClase(f.clase)}»
                    {f.detalle && <code className="mt-0.5 line-clamp-2 block whitespace-pre-line font-mono text-[11px] text-texto-2" title={f.detalle.slice(0, 600)}>{f.detalle}</code>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {turnos.length > 0 && (
        <section aria-labelledby="desglose-turnos" className="grid grid-cols-1 gap-2">
          <h3 id="desglose-turnos" className="m-0 text-[13px] font-medium text-texto">
            Turnos{traza.turnos.length > turnos.length && <span className="font-normal text-texto-3"> · los últimos {turnos.length} de {cifra(traza.turnos.length)}</span>}
          </h3>
          <ol className="m-0 grid list-none grid-cols-1 gap-1.5 p-0">
            {turnos.map((tu) => {
              const fila = (
                <>
                  <span className="flex items-baseline gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-texto-3">{tu.n}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-texto" title={tu.pedido}>{tu.pedido || 'Sin mensaje'}</span>
                    <span className={cn('shrink-0 text-[12px]', tu.error ? 'text-peligro' : 'text-texto-3')} title={tu.error ?? undefined}>{finDeTurno(tu)}</span>
                  </span>
                  {fraseTurno(tu) && <span className="mt-0.5 block font-mono text-[11.5px] text-texto-2">{fraseTurno(tu)}</span>}
                </>
              )
              const caja = cn('block w-full rounded-2 border px-3 py-2 text-left', tu.n === visto?.n ? 'border-acento/40 bg-acento-velo/30' : 'border-linea/50 bg-s1/30')
              return (
                <li key={tu.n}>
                  {tu.cascada ? (
                    <button type="button" onClick={() => setElegido(tu.n)} aria-pressed={tu.n === visto?.n}
                      className={cn(caja, 'outline-none transition-colors hover:border-linea-fuerte focus-visible:ring-1 focus-visible:ring-acento')}>{fila}</button>
                  ) : <div className={caja}>{fila}</div>}
                </li>
              )
            })}
          </ol>
        </section>
      )}
    </div>
  )
}

export function Desglose({ t }: { t: TareaTaller }) {
  const [traza, setTraza] = useState<TrazaTarea | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setTraza(null); setError(null) }, [t.id])
  const enMarcha = activa(t)
  useEffect(() => {
    let vivo = true
    const pedir = () => {
      void bridge.taller.traza(t.id).then((r) => {
        if (!vivo) return
        if (r.ok) { setTraza(r.traza); setError(null) } else setError(r.error)
      })
    }
    pedir()
    // al abrirla, al acabar cada turno y al cambiar de estado; mientras trabaja, además cada 5 s
    const reloj = enMarcha ? window.setInterval(pedir, 5000) : undefined
    return () => { vivo = false; if (reloj !== undefined) window.clearInterval(reloj) }
  }, [t.id, t.turnos, t.estado, enMarcha])
  if (error) return <p className="m-0 px-4 py-3 text-[12.5px] text-peligro">No pude leer su historia: {error}</p>
  if (!traza) return <p className="m-0 px-4 py-3 text-[12.5px] text-texto-3">Leyendo su historia…</p>
  return <div className="h-full overflow-y-auto"><VistaDesglose traza={traza} /></div>
}
