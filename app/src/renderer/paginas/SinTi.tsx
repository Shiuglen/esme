// Cuando cierras Esme: qué hace sin la ventana (seguir, retomar lo cortado, no dejar dormir al ordenador, avisarte) y cómo
// va ahora mismo. Una sola sección con cinco decisiones, cada una con su frase; el estado de verdad viene del proceso
// principal (bridge.fondo) y se repinta cuando cambia.
import { Moon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { EstadoFondo } from '../../main/fondo/servicio'
import type { PreferenciasFondo } from '../../main/fondo/preferencias'
import { bridge } from '../lib/bridge'
import { Aviso, Seccion } from '../components/Pagina'
import { Segmentos } from '../components/Segmentos'
import { Switch } from '../ui/switch'
import { toast } from 'sonner'

const AL_CERRAR: Record<PreferenciasFondo['alCerrar'], string> = {
  auto: 'Si hay tareas trabajando o programadas, Esme se queda junto al reloj para terminarlas. Si no, se cierra.',
  siempre: 'Esme se queda junto al reloj al cerrar la ventana. Para cerrarla del todo, «Salir del todo» en su icono.',
  nunca: 'Esme se cierra del todo, aunque haya tareas programadas: no se harán hasta que la abras.',
}
const CON_EL_ORDENADOR: Record<PreferenciasFondo['conElOrdenador'], string> = {
  auto: 'Arranca sin ventana al encender el ordenador solo si hay algo programado o a medias.',
  siempre: 'Arranca sin ventana cada vez que enciendes el ordenador.',
  nunca: 'Solo arranca cuando la abres tú.',
}

/** Una decisión: qué es, qué significa lo elegido y, a la derecha (o debajo, si no cabe), cómo se cambia. */
export function Fila({ titulo, frase, children }: { titulo: string; frase: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3.5">
      <div className="grid min-w-[16rem] flex-1 gap-0.5">
        <span className="text-[14px] text-texto">{titulo}</span>
        <span className="text-[12.5px] leading-snug text-pretty text-texto-3">{frase}</span>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

export function SinTi() {
  const [e, setE] = useState<EstadoFondo | null | undefined>(undefined)
  useEffect(() => {
    let vivo = true
    void bridge.fondo.estado().then((x) => { if (vivo) setE(x) }).catch(() => { if (vivo) setE(null) })
    const quitar = bridge.fondo.onCambio((x) => setE(x))
    return () => { vivo = false; quitar() }
  }, [])
  const poner = async (c: Partial<PreferenciasFondo>) => {
    setE((x) => (x ? { ...x, preferencias: { ...x.preferencias, ...c } } : x))
    const r = await bridge.fondo.ajustar(c)
    if (!r.ok) { toast.error(r.error); void bridge.fondo.estado().then(setE) }
  }
  if (e === undefined) return null
  if (e === null) return (
    <Seccion titulo="Cuando cierras Esme">
      <Aviso tono="info" icono={Moon}>Seguir con la ventana cerrada, retomar lo cortado y avisarte se ajusta en la app de escritorio.</Aviso>
    </Seccion>
  )
  const p = e.preferencias
  return (
    <Seccion titulo="Cuando cierras Esme">
      <div className="grid divide-y divide-linea rounded-4 border border-linea bg-s1/40">
        <p role="status" className="m-0 flex items-start gap-2.5 px-4 py-3 text-[13px] leading-snug text-texto-2">
          <Moon aria-hidden className="mt-0.5 size-4 shrink-0 text-texto-3" strokeWidth={1.75} />
          <span>{e.resumen}{e.despierto && ' Mientras tanto, el ordenador no se duerme.'}</span>
        </p>
        <Fila titulo="Al cerrar la ventana" frase={AL_CERRAR[p.alCerrar]}>
          <Segmentos<PreferenciasFondo['alCerrar']> id="al-cerrar" etiqueta="Al cerrar la ventana" valor={p.alCerrar} onCambio={(v) => void poner({ alCerrar: v })}
            opciones={[{ id: 'auto', texto: 'Si hay trabajo' }, { id: 'siempre', texto: 'Quedarse' }, { id: 'nunca', texto: 'Cerrarse' }]} />
        </Fila>
        <Fila titulo="Al encender el ordenador" frase={e.arranque.disponible ? CON_EL_ORDENADOR[p.conElOrdenador] : (e.arranque.motivo ?? 'Aquí no se puede.')}>
          {e.arranque.disponible && (
            <Segmentos<PreferenciasFondo['conElOrdenador']> id="con-el-ordenador" etiqueta="Al encender el ordenador" valor={p.conElOrdenador} onCambio={(v) => void poner({ conElOrdenador: v })}
              opciones={[{ id: 'auto', texto: 'Si hay algo' }, { id: 'siempre', texto: 'Siempre' }, { id: 'nunca', texto: 'Nunca' }]} />
          )}
        </Fila>
        <Fila titulo="Retomar lo que se cortó" frase={p.retomar === 'si' ? 'Si Esme se cierra, se cae o el ordenador se apaga a mitad de una tarea, sigue sola donde iba.' : 'Lo cortado te espera: lo retomas tú desde su hoja.'}>
          <Switch aria-label="Retomar lo que se cortó" checked={p.retomar === 'si'} onCheckedChange={(v) => void poner({ retomar: v ? 'si' : 'no' })} />
        </Fila>
        <Fila titulo="Que no se duerma mientras trabaja" frase={p.despierto === 'trabajando' ? 'Mientras una tarea trabaja, el ordenador no entra en reposo. Con la tapa cerrada manda el sistema.' : 'El ordenador se duerme cuando le toca, aunque haya una tarea a medias.'}>
          <Switch aria-label="Que el ordenador no se duerma mientras trabaja" checked={p.despierto === 'trabajando'} onCheckedChange={(v) => void poner({ despierto: v ? 'trabajando' : 'nunca' })} />
        </Fila>
        <Fila titulo="Avisos fuera de Esme" frase={p.avisos === 'todo' ? 'Te avisa cuando algo te necesita y cuando termina.' : p.avisos === 'te-necesita' ? 'Solo cuando algo te necesita.' : 'Ninguno: lo verás al abrir Esme.'}>
          <Segmentos<PreferenciasFondo['avisos']> id="avisos" etiqueta="Avisos fuera de Esme" valor={p.avisos} onCambio={(v) => void poner({ avisos: v })}
            opciones={[{ id: 'todo', texto: 'Todo' }, { id: 'te-necesita', texto: 'Lo que te necesita' }, { id: 'nada', texto: 'Nada' }]} />
        </Fila>
      </div>
    </Seccion>
  )
}
