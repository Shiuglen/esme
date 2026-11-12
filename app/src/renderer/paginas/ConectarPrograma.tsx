// Conectar la suscripción o la cuenta de un proveedor por su puerta oficial: si su programa no está en tu equipo, Esme
// lo trae; después abre su propio inicio de sesión para que entres tú. Esme no ve tu contraseña ni guarda tu sesión.
// Reúne piezas que ya existían: «Usar mi cuenta de Claude» (v1/UsarClaude) y «Entrar…» (EntrarAgente).
import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bridge, type EstadoClaude, type MotorTaller } from '../lib/bridge'
import { UsarClaude } from '../v1/UsarClaude'
import { EntrarAgente } from './EntrarAgente'

/** Claude: «Usar mi cuenta de Claude» trae su programa y abre su entrada. Si ya está con tu sesión, no hay nada que hacer. */
function ConectarClaude() {
  const [estado, setEstado] = useState<EstadoClaude | null>(null)
  useEffect(() => { let vivo = true; void bridge.taller.claudeEstado().then((e) => { if (vivo) setEstado(e) }).catch(() => {}); return () => { vivo = false } }, [])
  return (
    <div className="grid gap-2">
      <UsarClaude />
      {estado?.instalado && estado.dentro !== false && <p className="m-0 text-[12.5px] text-texto-3">Su programa ya está en tu equipo{estado.dentro ? ' y con tu sesión' : ''}. Tu próxima tarea lo confirma y trae lo que queda de tu plan.</p>}
    </div>
  )
}

export function ConectarPrograma({ motores, proveedor, nombre, alTerminar }: { motores: readonly string[]; proveedor: string; nombre: string; alTerminar(): void }) {
  const [equipo, setEquipo] = useState<MotorTaller[] | null>(null)
  const [trayendo, setTrayendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { let vivo = true; void bridge.taller.motores().then((m) => { if (vivo) setEquipo(m) }).catch(() => { if (vivo) setEquipo([]) }); return () => { vivo = false } }, [])

  if (proveedor === 'claude') return <ConectarClaude />
  if (equipo === null) return <p className="m-0 text-[13px] text-texto-3">Mirando tu equipo…</p>

  const mios = motores.map((id) => equipo.find((m) => m.id === id)).filter((m): m is MotorTaller => !!m)
  const puesto = mios.find((m) => m.instalado)
  if (puesto) {
    return (
      <div className="grid gap-2">
        <p className="m-0 text-[13px] text-texto-2">El programa oficial de {nombre} ya está en tu equipo. Entra con tu cuenta: se abre su propio inicio de sesión.</p>
        <EntrarAgente motor={puesto.id} nombre={puesto.nombre} />
        {puesto.login && <p className="m-0 text-[12.5px] text-texto-3">{puesto.login}</p>}
      </div>
    )
  }
  const traible = mios.find((m) => m.instalacion)
  const traer = async (id: string) => {
    setTrayendo(true); setError(null)
    const r = await bridge.taller.instalarMotor(id)
    setTrayendo(false)
    if (!r.ok) { setError(r.error); return }
    setEquipo(await bridge.taller.motores().catch(() => equipo))
    alTerminar()
  }
  if (traible) {
    return (
      <div className="grid gap-2">
        <p className="m-0 text-[13px] text-texto-2">Para usar lo que ya pagas a {nombre}, Esme trae su programa oficial a tu equipo y después entras con tu cuenta.</p>
        {trayendo
          ? <p role="status" className="m-0 flex items-center gap-2 text-[13px] text-texto"><LoaderCircle className="size-4 animate-spin" aria-hidden />Trayendo el programa oficial de {nombre}…</p>
          : <button type="button" onClick={() => void traer(traible.id)} className="h-8 justify-self-start rounded-full bg-acento px-3.5 text-[13px] font-medium text-sobre-acento">Traer el programa de {nombre}</button>}
        {error && <p role="alert" className="m-0 text-[12.5px] text-peligro">{error}</p>}
      </div>
    )
  }
  const pista = mios.find((m) => m.login)?.login
  return (
    <div className="grid gap-1.5">
      <p className="m-0 text-[13px] text-texto-2">El programa oficial de {nombre} se instala desde su web: Esme aún no sabe traerlo por ti. En cuanto esté en tu equipo, aparece aquí.</p>
      {pista && <p className="m-0 text-[12.5px] text-texto-3">{pista}</p>}
    </div>
  )
}
