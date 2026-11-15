import { useCallback, useSyncExternalStore } from "react"

/** Sigue una consulta de medios. Sirve para pintar una sola variante (un icono, un orden) y no dos. */
export function useMedia(consulta: string): boolean {
  const suscribe = useCallback(
    (aviso: () => void) => {
      const m = window.matchMedia(consulta)
      m.addEventListener("change", aviso)
      return () => m.removeEventListener("change", aviso)
    },
    [consulta],
  )
  return useSyncExternalStore(
    suscribe,
    () => window.matchMedia(consulta).matches,
    () => false,
  )
}

/** Verdadero de tableta para arriba. */
export function usePantallaAncha(): boolean {
  return useMedia("(min-width: 768px)")
}
