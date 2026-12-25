// «Usar mi cuenta de Claude»: instala el Claude Code oficial y abre su entrada con tu suscripción, sin terminal.
// En la bienvenida, para quien paga Claude pero no tiene Claude Code (la mayoría de la etapa 1): antes acababa en «pega
// una clave». También avisa si Claude Code está instalado pero sin sesión: si no, la primera tarea fallaría después.
import { Check, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bridge, type EstadoClaude } from '../lib/bridge'
import { pasoClaude, type PasoClaude } from './usar-claude'

export function UsarClaude({ soloSiFaltaEntrar = false }: { soloSiFaltaEntrar?: boolean }) {
  const [estado, setEstado] = useState<EstadoClaude | null>(null)
  const [paso, setPaso] = useState<PasoClaude>('listo')
  const [enlace, setEnlace] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    void bridge.taller.claudeEstado().then((e) => { if (vivo) setEstado(e) }).catch(() => {})
    const quitar = bridge.taller.onClaude((p) => { if (p.fase === 'entrando') setEnlace(p.enlace) })
    return () => { vivo = false; quitar() }
  }, [])

  const accion = pasoClaude(estado, soloSiFaltaEntrar)
  if (paso === 'hecho') return <p role="status" className="m-0 flex items-center gap-2 text-[14px] text-texto"><Check className="size-4 text-exito" />Ya puedes empezar tareas con tu suscripción de Claude.</p>
  if (accion === null && paso === 'listo') return null

  const empezar = async () => {
    setError(null); setEnlace(null)
    if (accion === 'instalar') {
      setPaso('instalando')
      const r = await bridge.taller.claudeInstalar()
      if (!r.ok) { setError(r.error); setPaso('listo'); return }
    }
    setPaso('entrando')
    const r = await bridge.taller.claudeEntrar()
    if (!r.ok) { setError(r.error); setPaso('listo'); setEstado(await bridge.taller.claudeEstado().catch(() => estado)); return }
    setPaso('hecho')
  }

  return (
    <div className="grid gap-2">
      {paso === 'listo' ? (
        <button type="button" onClick={() => void empezar()} className="justify-self-start rounded-full bg-acento px-5 py-2.5 text-[14px] font-medium text-sobre-acento">
          {accion === 'instalar' ? 'Usar mi cuenta de Claude' : 'Entrar con mi cuenta de Claude'}
        </button>
      ) : (
        <p role="status" className="m-0 flex items-center gap-2 text-[14px] text-texto">
          <LoaderCircle className="size-4 animate-spin" />
          {paso === 'instalando' ? 'Instalando Claude Code, el oficial de Anthropic. Tarda menos de un minuto…' : 'En tu navegador: entra con tu cuenta de Claude y vuelve aquí.'}
        </p>
      )}
      {paso === 'entrando' && enlace && <a href={enlace} target="_blank" rel="noreferrer" className="text-[13px] text-acento underline">¿No se abrió el navegador? Abre la página para entrar</a>}
      {error && <p role="alert" className="m-0 text-[13.5px] text-peligro">{error}</p>}
      {paso === 'listo' && <p className="m-0 text-[12.5px] text-texto-3">Con un plan Pro, Max, Team o Enterprise. Tu sesión la guarda Claude Code, no Esme.</p>}
    </div>
  )
}
