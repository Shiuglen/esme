// Tus conexiones, al día, para lo que las enseña fuera del panel (tus IAs arriba). Se recargan cuando un programa dice algo
// de tu plan, cuando cambia lo instalado y al volver a la ventana; el reloj solo corre a la vista (casi 0 % en reposo).
import { useCallback, useEffect, useState } from 'react'
import type { Tarjeta } from '../../main/conexiones/componer'
import { bridge, EVENTO_MOTORES } from '../lib/bridge'

export function useTarjetas(): { tarjetas: Tarjeta[]; ahora: number } {
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([])
  const [ahora, setAhora] = useState(() => Date.now())
  const cargar = useCallback(() => { void bridge.conexiones.lista().then((t) => { setTarjetas(t); setAhora(Date.now()) }).catch(() => setTarjetas([])) }, [])
  useEffect(() => {
    cargar()
    const quitar = bridge.conexiones.onCambio(cargar)
    const alVolver = () => { if (!document.hidden) cargar() }
    document.addEventListener('visibilitychange', alVolver)
    addEventListener(EVENTO_MOTORES, cargar)
    const reloj = setInterval(() => { if (!document.hidden) setAhora(Date.now()) }, 60_000)
    return () => { quitar(); document.removeEventListener('visibilitychange', alVolver); removeEventListener(EVENTO_MOTORES, cargar); clearInterval(reloj) }
  }, [cargar])
  return { tarjetas, ahora }
}
