// Ajustes › Tu plan › Tu equipo (modo colaborador, fase C1): pegar una invitación ESMEQ- para entrar en la mente de
// un equipo, ver con qué nombre y papel estás dentro, y salir. Lo tuyo sigue en tu mente: al equipo sólo va lo que
// compartas. El token nunca llega a esta ventana: lo guarda el proceso principal en el llavero.
import { Aviso } from '../components/Pagina'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { bridge, type EstadoEquipo } from '../lib/bridge'

const PAPEL = { colaborador: 'colaborador', lector: 'solo lectura', 'dueño': 'dueño' } as const

export function TuEquipo() {
  const [estado, setEstado] = useState<EstadoEquipo | null>(null)
  const [codigo, setCodigo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [uniendo, setUniendo] = useState(false)
  useEffect(() => { void bridge.equipo.estado().then(setEstado) }, [])

  const unirse = async () => {
    setUniendo(true); setError(null)
    const r = await bridge.equipo.unirse(codigo)
    setUniendo(false); setEstado(r)
    if (!r.conectado) { setError(r.motivo ?? 'No se pudo entrar en el equipo.'); return }
    setCodigo(''); toast.success(`Ya estás en el equipo${r.equipo ? ` «${r.equipo}»` : ''} como ${r.miembro.nombre}`)
  }
  const salir = async () => { setEstado(await bridge.equipo.salir()); toast('Has salido del equipo. Tu memoria sigue igual.') }

  if (estado?.conectado) {
    return (
      <section className="hoja grid gap-1 rounded-4 border border-linea p-6" aria-label="Tu equipo">
        <p className="m-0 text-xs text-texto-3">Tu equipo</p>
        <p className="m-0 text-[17px] font-medium text-texto">{estado.equipo || 'Memoria del equipo'}</p>
        <p className="m-0 text-[15px] text-texto-2">
          Estás dentro como {estado.miembro.nombre}, {PAPEL[estado.miembro.papel] ?? estado.miembro.papel}
          {typeof estado.recuerdos === 'number' ? ` · la memoria del equipo tiene ${estado.recuerdos.toLocaleString('es-ES')} recuerdos` : ''}.
        </p>
        <p className="m-0 text-xs text-texto-3">{estado.url}</p>
        {estado.aviso && <p role="status" className="m-0 mt-1 text-sm text-atencion">{estado.aviso}</p>}
        <button type="button" onClick={salir} className="mt-2 justify-self-start text-sm text-texto-3 underline decoration-linea-fuerte underline-offset-4 hover:text-texto">Salir del equipo</button>
      </section>
    )
  }
  return (
    <section className="grid gap-2" aria-label="Tu equipo">
      <label htmlFor="codigo-equipo" className="text-sm font-medium text-texto">¿Te invitaron a un equipo?</label>
      <textarea id="codigo-equipo" value={codigo} onChange={(e) => { setCodigo(e.target.value); setError(null) }} rows={3} spellCheck={false}
        placeholder="Pega aquí la invitación: empieza por ESMEQ-"
        className="resize-none rounded-3 border border-linea bg-s1 px-3 py-2.5 font-mono text-[13px] text-texto outline-none placeholder:text-texto-3 focus:border-acento" />
      {error && <Aviso tono="mal">{error}</Aviso>}
      <button type="button" disabled={!codigo.trim() || uniendo} onClick={unirse}
        className="justify-self-start rounded-3 bg-acento px-4 py-2 text-sm font-medium text-sobre-acento transition-opacity disabled:opacity-40">
        {uniendo ? 'Entrando…' : 'Entrar en el equipo'}
      </button>
      <p className="m-0 text-xs text-texto-3">Tu memoria sigue siendo tuya: al equipo sólo va lo que decidas compartir. La invitación sirve una sola vez.</p>
    </section>
  )
}
