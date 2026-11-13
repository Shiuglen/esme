// La barra de la casa: tus conversaciones ordenadas por lo que piden de ti (casa/barra.ts). Cada fila lleva el icono de la
// IA con la que trabaja y una marca pequeña: el punto ámbar de lo que te necesita, el que respira mientras trabaja, y el
// resultado de su prueba (comprobado o falla). Nada se mueve si nada trabaja.
import { Check, X } from 'lucide-react'
import { memo } from 'react'
import { cn } from '../lib/cn'
import { vocablo } from '../lib/vocabulario'
import { palabra, type CaracterOficio } from '../v1/caracter-oficio'
import type { FilaBarra, GrupoBarra, IdGrupo } from './barra'
import { IconoIA } from './TusIAs'

const DIAS: Record<'hoy' | 'ayer' | 'semana' | 'antes', string> = { hoy: 'Hoy', ayer: 'Ayer', semana: 'Esta semana', antes: 'Antes' }

function Marca({ f, nombres }: { f: FilaBarra; nombres: Record<'te-necesita' | 'trabajando', string> }) {
  if (f.estado === 'te-necesita') return <span role="img" aria-label={nombres['te-necesita']} className="size-1.5 shrink-0 rounded-full bg-atencion" />
  if (f.estado === 'trabajando') return <span role="img" aria-label={nombres.trabajando} className="size-1.5 shrink-0 rounded-full bg-acento motion-safe:animate-[respirar_1.6s_ease-in-out_infinite]" />
  if (f.prueba === 'comprobado') return <Check role="img" aria-label="Comprobado" className="size-3.5 shrink-0 text-exito" />
  if (f.prueba === 'falla') return <X role="img" aria-label="Su prueba falla" className="size-3.5 shrink-0 text-peligro" />
  return null
}

type Props = { grupos: GrupoBarra[]; car: CaracterOficio; abierta: string | null; onAbrir(id: string): void }

export const BarraDeLaCasa = memo(function BarraDeLaCasa({ grupos, car, abierta, onAbrir }: Props) {
  const nombres = { 'te-necesita': palabra(car, 'te-necesita'), trabajando: palabra(car, 'en-marcha') }
  const titulo = (id: IdGrupo) => id === 'te-necesita' || id === 'trabajando' ? nombres[id] : id === 'para-revisar' ? vocablo('paraRevisar') : DIAS[id]
  if (!grupos.length) return <p className="m-0 px-3 pt-4 text-[12.5px] leading-relaxed text-texto-3">Lo que empieces aparece aquí, ordenado por lo que te pide.</p>
  return (
    <>
      {grupos.map((g) => {
        const estado = g.id === 'te-necesita' || g.id === 'trabajando' || g.id === 'para-revisar'
        return (
          <section key={g.id} aria-label={titulo(g.id)} className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-px first:mt-1">
            <h3 className={cn('m-0 flex items-center gap-1.5 px-3 pb-1 text-[11.5px] font-normal', g.id === 'te-necesita' ? 'text-atencion' : 'text-texto-3')}>
              {titulo(g.id)}{estado && <span className="tabular-nums opacity-70">{g.filas.length}</span>}
            </h3>
            {g.filas.map((f) => (
              <button key={f.id} type="button" onClick={() => onAbrir(f.id)} aria-current={abierta === f.id ? 'page' : undefined} title={`${f.titulo} · ${f.ia.nombre}`}
                className={cn('group flex items-center gap-2.5 rounded-2 px-3 py-1.5 text-left text-[13.5px] transition-colors', abierta === f.id ? 'bg-s3 text-texto' : 'text-texto-2 hover:bg-s2 hover:text-texto')}>
                <IconoIA id={f.ia.id} nombre={f.ia.nombre} px={14} className="shrink-0 opacity-80 group-hover:opacity-100" />
                <span className="min-w-0 flex-1 truncate">{f.titulo}</span>
                <Marca f={f} nombres={nombres} />
              </button>
            ))}
          </section>
        )
      })}
    </>
  )
})
