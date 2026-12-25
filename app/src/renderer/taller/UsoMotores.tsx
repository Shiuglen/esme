// El uso de tus motores, donde eliges motor (uso-motores.ts): lo que sabe Esme del que eliges y quién lo relevaría si se
// agota, en el mismo orden que el relevo de verdad. Sin historia todavía no dice nada: no hay nada cierto que contar.
import { Gauge } from 'lucide-react'
import { fraseUso, ordenRelevo, type UsoMotor } from './uso-motores'
import { nombreIA } from '../lib/nombre-ia'

// Un motor sin veredictos ordena con su neutro (0,5), pero se dice «sin probar»: un «50 %» parecería una tasa real.
const fiabilidad = (u: UsoMotor) => (u.veredictos ? `${Math.round(u.fiabilidad * 100)} %` : 'sin probar')

/** Pura (la usa también el laboratorio, ?pieza=uso). `elegido` null = Automático. */
export function LineaUso({ usos, elegido }: { usos: UsoMotor[]; elegido: string | null }) {
  if (!usos.some((u) => u.tareas > 0)) return null
  const u = elegido ? usos.find((x) => x.id === elegido) : undefined
  const relevo = ordenRelevo(usos, elegido).slice(0, 3)
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-linea px-3 py-2 text-[12.5px] text-texto-3">
      <Gauge className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
      {u ? (
        <span>
          <span className="text-texto-2">{nombreIA({ motor: u.id, motorNombre: u.nombre })}</span>: {fraseUso(u)}
          {relevo.length ? <>; si se agota, sigue <span className="text-texto-2">{nombreIA({ motor: relevo[0].id, motorNombre: relevo[0].nombre })}</span></> : '; si se agota, no queda otra IA lista'}
        </span>
      ) : (
        <span>
          {relevo.length ? <>Si una IA se agota, Esme sigue con {relevo.map((x, i) => (
            <span key={x.id}>{i === 0 ? '' : ', luego '}<span className="text-texto-2">{nombreIA({ motor: x.id, motorNombre: x.nombre })}</span> ({fiabilidad(x)})</span>
          ))}</> : 'Si una IA se agota, no queda otra lista: conecta otra.'}
        </span>
      )}
    </div>
  )
}
