// La línea de la bienvenida que invita a entrar con tu cuenta. Se puede saltar, y saltarla se recuerda: la cuenta no es
// obligatoria (CUENTA_OBLIGATORIA). Solo aparece si hay Faro y aún no has entrado: sin Faro no hay adónde entrar.
import { useEffect, useState } from 'react'
import { faro, type VistaCuenta } from '../lib/faro'
import { irA } from '../lib/ir'

/** Si algún día la cuenta fuera obligatoria, la bienvenida no dejaría saltarla. Hoy no lo es: Esme funciona entera sin ella. */
export const CUENTA_OBLIGATORIA = false
const SALTADA = 'esme.cuenta.invitacion-saltada'

const leerSaltada = () => { try { return localStorage.getItem(SALTADA) === '1' } catch { return false } }
const saltar = () => { try { localStorage.setItem(SALTADA, '1') } catch { /* sin almacenamiento, se vuelve a ver: no pasa nada */ } }

export function InvitacionCuenta() {
  const [cuenta, setCuenta] = useState<VistaCuenta | null>(null)
  const [saltada, setSaltada] = useState(() => !CUENTA_OBLIGATORIA && leerSaltada())
  useEffect(() => {
    if (saltada) return
    void faro.cuenta.estado().then(setCuenta)
    return faro.cuenta.onCambio(setCuenta)
  }, [saltada])
  if (saltada || cuenta?.estado !== 'fuera') return null
  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-texto-3">
      <button type="button" onClick={() => irA({ seccion: 'ajustes', pestana: 'cuenta' })}
        className="text-texto-2 underline decoration-linea-fuerte underline-offset-[3px] transition-colors hover:text-texto hover:decoration-acento">
        Entra con tu cuenta para recibir las versiones nuevas
      </button>
      {!CUENTA_OBLIGATORIA && <button type="button" onClick={() => { saltar(); setSaltada(true) }} className="hover:text-texto-2">Ahora no</button>}
    </p>
  )
}
