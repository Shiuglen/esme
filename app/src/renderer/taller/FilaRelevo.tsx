// «Conversación nueva con una nota»: el relevo por contexto, dicho donde ocurre (main/taller/relevo-contexto.ts), con su
// porqué y la cifra. Va con su interruptor: quien prefiera que la tarea siga siempre en la misma conversación lo dice aquí,
// y puede volver atrás. Sin `onCambiar` (la interfaz clásica ya lleva la opción arriba) es solo la línea.
// Con `clase="proveedor"` es el relevo antes del corte (main/taller/relevo-ventana.ts): el turno lo hizo otro proveedor
// porque al plan del anterior no le quedaba sitio. Su interruptor deja la tarea con el proveedor que tiene.
// Con `clase="escalera"` es la escalera de modelos (main/taller/escalera.ts): por qué modelo empezó o a cuál subió porque
// la comprobación falló. Su interruptor deja la tarea con el modelo que tiene.
import { ArrowLeftRight, ChevronsUp, MessageSquarePlus } from 'lucide-react'
import { useState } from 'react'

const BOTON = {
  conversacion: { apagar: 'No relevar esta tarea', encender: 'Volver al cambio de conversación automático', valor: 'nunca' },
  proveedor: { apagar: 'No cambiar más de proveedor', encender: 'Volver al cambio automático', valor: 'fijo' },
  escalera: { apagar: 'Quedarme con este modelo', encender: 'Volver al modelo automático', valor: 'fija' },
} as const
const ICONO = { conversacion: MessageSquarePlus, proveedor: ArrowLeftRight, escalera: ChevronsUp } as const

export function FilaRelevo({ texto, apagado, onCambiar, clase = 'conversacion' }: {
  texto: string; apagado: boolean; onCambiar?(valor: 'auto' | 'nunca' | 'fijo' | 'fija'): Promise<unknown> | void; clase?: keyof typeof BOTON
}) {
  const [cambiando, setCambiando] = useState(false)
  const boton = BOTON[clase]
  const cambiar = async () => { setCambiando(true); try { await onCambiar?.(apagado ? 'auto' : boton.valor) } finally { setCambiando(false) } }
  const Icono = ICONO[clase]
  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px] text-texto-3">
      <Icono className="size-3.5 shrink-0 translate-y-0.5" strokeWidth={1.5} aria-hidden />
      {/* un ancho mínimo: sin él, en una ventana estrecha el texto se encogía junto al botón en vez de bajar el botón */}
      <span className="min-w-[15rem] flex-1">{texto}</span>
      {onCambiar && (
        <button type="button" disabled={cambiando} onClick={() => void cambiar()}
          className="inline-flex items-center gap-1 rounded-full border border-linea px-2.5 py-0.5 text-[12px] text-texto-2 hover:border-linea-fuerte hover:text-texto disabled:opacity-50">
          {apagado ? boton.encender : boton.apagar}
        </button>
      )}
    </p>
  )
}
