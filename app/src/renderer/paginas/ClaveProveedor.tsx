// El campo para pegar la clave de un proveedor: Esme la limpia, le pregunta al proveedor si la acepta y la guarda cifrada
// en el llavero del sistema. Lo usan «Tus claves» (Ajustes) y las tarjetas de «Tus conexiones».
import { useState } from 'react'
import { toast } from 'sonner'
import { bridge, type ProviderView } from '../lib/bridge'
import { cn } from '../lib/cn'
import { BotonEstado } from '../ui/boton-estado'
import { Button } from '../ui/button'

// Lo que conviene saber antes de pegar la clave de algunos.
export const NOTA_CLAVE: Record<string, string> = {
  anthropic: 'Es la clave de la API de Anthropic, que se paga aparte. Tu suscripción de Claude (Pro o Max) no da clave: con ella se usa Claude Code, desde «Tu suscripción».',
  openrouter: 'Con una cuenta gratis ya hay modelos gratis, con un límite diario.',
  google: 'Google AI Studio da una clave gratis, con límite.',
}

export function Clave({ p, onCambio, sangria = true }: { p: ProviderView; onCambio(): void; sangria?: boolean }) {
  const [borrador, setBorrador] = useState('')
  const [enviando, setEnviando] = useState<'guardar' | 'probar' | null>(null)
  const [aviso, setAviso] = useState<{ mal: boolean; texto: string } | null>(null)
  const idAviso = `aviso-clave-${p.id}`
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!borrador.trim() || enviando) return
    setEnviando('guardar'); setAviso(null)
    const r = await bridge.keys.set(p.id, borrador)
    setEnviando(null)
    if (!r.ok) { setAviso({ mal: true, texto: r.error }); return }
    setBorrador('')
    toast.success(r.estado === 'valida' ? `Clave de ${p.label} comprobada y guardada` : `Clave de ${p.label} guardada sin comprobar`, { description: r.detalle })
    onCambio()
  }
  const probar = async () => {
    if (enviando) return
    setEnviando('probar'); setAviso(null)
    const r = await bridge.keys.probar(p.id)
    setEnviando(null)
    setAviso(r.ok ? { mal: r.estado === 'rechazada', texto: r.detalle } : { mal: true, texto: r.error })
    onCambio()
  }
  const quitar = async () => {
    const r = await bridge.keys.remove(p.id)
    if (!r.ok) { setAviso({ mal: true, texto: r.error ?? 'No se pudo quitar.' }); return }
    setAviso(null); toast(`Clave de ${p.label} quitada`); onCambio()
  }
  return (
    <div className={cn('grid gap-1.5', sangria && 'pl-11')}>
      <form className="flex flex-wrap gap-2" onSubmit={guardar}>
        <input type="password" autoComplete="off" spellCheck={false} value={borrador} onChange={(e) => { setBorrador(e.target.value); if (aviso?.mal) setAviso(null) }}
          placeholder={p.clave ? '•••••••• guardada · pega otra para cambiarla' : 'Pega tu clave'} aria-label={`Clave de ${p.label}`}
          aria-invalid={aviso?.mal || undefined} aria-describedby={aviso ? idAviso : undefined}
          className="h-8 min-w-[160px] flex-1 rounded-2 border border-linea bg-fondo px-3 text-[13px] outline-none placeholder:text-texto-3 focus-visible:border-linea-fuerte aria-[invalid=true]:border-peligro/60" />
        <BotonEstado type="submit" disabled={!borrador.trim() || !!enviando} estado={enviando === 'guardar' ? 'pendiente' : 'reposo'} textos={{ reposo: 'Guardar', pendiente: 'Comprobando' }} />
        {p.clave && p.clave !== 'ilegible' && <BotonEstado type="button" variant="outline" className="border-linea text-texto-2" onClick={() => void probar()} disabled={!!enviando} estado={enviando === 'probar' ? 'pendiente' : 'reposo'} textos={{ reposo: 'Probar', pendiente: 'Probando' }} />}
        {p.clave && <Button type="button" size="sm" variant="ghost" className="text-texto-2" onClick={() => void quitar()} disabled={!!enviando}>Quitar</Button>}
      </form>
      {aviso && <p id={idAviso} role={aviso.mal ? 'alert' : 'status'} className={cn('m-0 text-xs', aviso.mal ? 'text-peligro' : 'text-texto-2')}>{aviso.texto}</p>}
    </div>
  )
}
