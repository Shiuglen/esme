// Adónde se fue el peso, por proveedor, y qué parte fue releer la conversación.
//
// Una tarea larga no gasta sobre todo en pensar: gasta en volver a leer. Cada llamada al modelo manda otra vez
// toda la conversación; la caché lo abarata, pero se paga en cada llamada. Aquí se ve cuánto pesa eso con cada
// proveedor. Presentación pura: los datos salen del registro de uso (main/uso/registro.ts).
import { Progress } from 'radix-ui'
import { fmtTokens, fmtUSD } from '../chat/formatos'
import { parteReleer, type ConPeso } from '../uso/vista'

export type FilaPeso = ConPeso & { proveedor: string; llamadas: number; costeUSD: number }

export function PesoPorProveedor({ filas }: { filas: FilaPeso[] }) {
  if (!filas.length) return null
  return (
    <section className="grid gap-3 rounded-3 vidrio halo border p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="m-0 text-[15px] font-semibold">Adónde se fue, por proveedor</h2>
        <span className="text-xs text-texto-3">la barra es la parte que fue releer la conversación</span>
      </div>
      <div className="grid gap-2.5">
        {filas.slice(0, 8).map((p) => {
          const parte = parteReleer(p), pct = parte.fraccion === null ? null : Math.round(parte.fraccion * 100)
          return (
            <div key={p.proveedor} className="grid gap-1">
              <div className="flex items-center gap-2 text-[13px]">
                <span className="truncate">{p.proveedor}</span>
                <span className="ml-auto shrink-0 text-xs text-texto-2 tabular-nums">
                  {p.llamadas} {p.llamadas === 1 ? 'llamada' : 'llamadas'} · peso {fmtTokens(p.peso)} · {parte.texto}{p.costeUSD > 0 ? ` · ${fmtUSD(p.costeUSD)}` : ''}
                </span>
              </div>
              <Progress.Root value={pct} aria-label={`${p.proveedor}: ${parte.texto}`} className="h-1 overflow-hidden rounded-full bg-s3">
                <Progress.Indicator className="block h-full rounded-full bg-atencion" style={{ width: `${pct ?? 0}%` }} />
              </Progress.Root>
            </div>
          )
        })}
      </div>
      <p className="m-0 text-xs text-texto-3">
        El peso pone todo en tokens de entrada nuevos: releer pesa 0,1 por token y la respuesta 5, o lo que marque el precio de cada modelo.
        No es dinero: con una suscripción no pagas por token, pero tu límite se gasta en esta proporción.
      </p>
    </section>
  )
}
