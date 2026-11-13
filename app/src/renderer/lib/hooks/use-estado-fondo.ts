// El estado de Esme sin ti (main/fondo/servicio.ts), al día: se pide al montar y se repinta con cada cambio que manda el
// proceso principal (bridge.fondo.onCambio), sin mirar nada en bucle. `elegir` se queda con lo que usa quien lo pinta e
// `igual` evita repintar si eso no cambió (el fondo avisa con cada cambio de cada tarea). En el navegador, null.
import { useEffect, useRef, useState } from 'react'
import type { EstadoFondo } from '../../../main/fondo/servicio'
import { bridge } from '../bridge'

export function useEstadoFondo<T>(elegir: (e: EstadoFondo) => T, igual: (a: T | null, b: T | null) => boolean): T | null {
  const [valor, setValor] = useState<T | null>(null)
  const f = useRef({ elegir, igual })
  f.current = { elegir, igual }
  useEffect(() => {
    let vivo = true
    const poner = (e: EstadoFondo | null) => {
      if (!vivo) return
      const x = e ? f.current.elegir(e) : null
      setValor((antes) => (f.current.igual(antes, x) ? antes : x))
    }
    bridge.fondo.estado().then(poner, () => poner(null))
    const quitar = bridge.fondo.onCambio(poner)
    return () => { vivo = false; quitar() }
  }, [])
  return valor
}
