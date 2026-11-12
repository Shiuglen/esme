// «Conversación nueva con una nota»: el relevo por contexto, dicho donde ocurre (main/taller/relevo-contexto.ts), con su
// porqué y la cifra. Va con su interruptor: quien prefiera que la tarea siga siempre en la misma conversación lo dice aquí,
// y puede volver atrás. Sin `onCambiar` (la interfaz clásica ya lleva la opción arriba) es solo la línea.
import { MessageSquarePlus } from 'lucide-react'
import { useState } from 'react'

export function FilaRelevo({ texto, apagado, onCambiar }: {
  texto: string; apagado: boolean; onCambiar?(valor: 'auto' | 'nunca'): Promise<unknown> | void
}) {
  const [cambiando, setCambiando] = useState(false)
  const cambiar = async () => { setCambiando(true); try { await onCambiar?.(apagado ? 'auto' : 'nunca') } finally { setCambiando(false) } }
  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px] text-texto-3">
      <MessageSquarePlus className="size-3.5 shrink-0 translate-y-0.5" strokeWidth={1.5} aria-hidden />
      <span className="min-w-0 flex-1">{texto}</span>
      {onCambiar && (
        <button type="button" disabled={cambiando} onClick={() => void cambiar()}
          className="inline-flex items-center gap-1 rounded-full border border-linea px-2.5 py-0.5 text-[12px] text-texto-2 hover:border-linea-fuerte hover:text-texto disabled:opacity-50">
          {apagado ? 'Volver al relevo automático' : 'No relevar esta tarea'}
        </button>
      )}
    </p>
  )
}
