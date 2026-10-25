// El uso de tus motores, donde eliges motor (uso-motores.ts): lo que sabe Esme del que eliges y quién lo relevaría si se
// agota, en el mismo orden que el relevo de verdad. Sin historia todavía no dice nada: no hay nada cierto que contar.
import { Gauge } from 'lucide-react'
import { fraseUso, ordenRelevo, type UsoMotor } from './uso-motores'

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
          <span className="text-texto-2">{u.nombre}</span>: {fraseUso(u)}
          {relevo.length ? <>; si se agota, sigue <span className="text-texto-2">{relevo[0].nombre}</span></> : '; si se agota, no queda otro motor listo'}
        </span>
      ) : (
        <span>
          {relevo.length ? <>Si un motor se agota, el relevo sigue por {relevo.map((x, i) => (
            <span key={x.id}>{i === 0 ? '' : ', luego '}<span className="text-texto-2">{x.nombre}</span> ({fiabilidad(x)})</span>
          ))}</> : 'Si un motor se agota, no queda otro listo: entra en otro de tus motores.'}
        </span>
      )}
    </div>
  )
}
