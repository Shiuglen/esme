// El mundo de «Ventanal» detrás de la app (tinta/paisaje.ts). Se pinta una vez y solo se repinta si cambia el tamaño, el
// tema o el cuarto de hora: no hay bucle de animación, así que en reposo no gasta ni CPU ni GPU.
import { useEffect, useRef } from 'react'
import { dibujarPaisaje, horaDelPaisaje } from '../tinta/paisaje'

export function Paisaje({ tema }: { tema: 'noche' | 'dia' }) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = lienzo.current, ctx = c?.getContext('2d')
    if (!c || !ctx) return
    let pintada = ''
    const pintar = () => {
      const r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), hora = horaDelPaisaje(tema, new Date())
      const clave = `${r.width}x${r.height}@${dpr}·${hora}`
      if (clave === pintada || !r.width || !r.height) return
      pintada = clave
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      dibujarPaisaje(ctx, r.width, r.height, { hora, semilla: 11 })
    }
    pintar()
    const tamaño = new ResizeObserver(pintar); tamaño.observe(c)
    const reloj = setInterval(pintar, 60_000)   // comprueba el cuarto de hora; solo repinta si cambió
    return () => { tamaño.disconnect(); clearInterval(reloj) }
  }, [tema])
  return <canvas ref={lienzo} aria-hidden className="absolute inset-0 size-full" />
}
