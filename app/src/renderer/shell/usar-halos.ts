// Aparte de FondoVivo: los halos los usa toda la app, y el fondo (con sus shaders) solo la interfaz clásica.
import { useEffect } from 'react'

/** Un solo oyente para todos los halos: escribe la posición del cursor en la hoja que tiene debajo. */
export function useHalos() {
  useEffect(() => {
    const mover = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.('.halo') as HTMLElement | null
      if (!el) return
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
    addEventListener('pointermove', mover, { passive: true })
    return () => removeEventListener('pointermove', mover)
  }, [])
}
