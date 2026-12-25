// El mundo de «Ventanal» detrás de la app (tinta/paisaje.ts). Se pinta una vez y solo se repinta si cambia el tamaño, el
// tema o el cuarto de hora: no hay bucle de animación, así que en reposo no gasta ni CPU ni GPU.
// En Esme Dev el cielo es siempre la hora azul: no sigue al reloj, así que ni siquiera hay reloj que mirar.
import { useEffect, useRef } from 'react'
import { faro } from '../lib/faro'
import { dibujarPaisaje, horaDelPaisaje } from '../tinta/paisaje'

export function Paisaje({ tema, horaAzul = faro.edicionAhora() === 'esme-dev' }: { tema: 'noche' | 'dia'; horaAzul?: boolean }) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = lienzo.current, ctx = c?.getContext('2d')
    if (!c || !ctx) return
    let pintada = ''
    const pintar = () => {
      const r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), hora = horaAzul ? -1 : horaDelPaisaje(tema, new Date())
      const clave = `${r.width}x${r.height}@${dpr}·${hora}`
      if (clave === pintada || !r.width || !r.height) return
      pintada = clave
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      dibujarPaisaje(ctx, r.width, r.height, { hora, semilla: 11, horaAzul })
    }
    pintar()
    const tamaño = new ResizeObserver(pintar); tamaño.observe(c)
    // comprueba el cuarto de hora; solo repinta si cambió (la hora azul no cambia: sin reloj)
    const reloj = horaAzul ? null : setInterval(pintar, 60_000)
    return () => { tamaño.disconnect(); if (reloj) clearInterval(reloj) }
  }, [tema, horaAzul])
  return <canvas ref={lienzo} aria-hidden className="absolute inset-0 size-full" />
}
