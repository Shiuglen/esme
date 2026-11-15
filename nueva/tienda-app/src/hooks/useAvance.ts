import { useEffect } from "react"
import type { CarouselApi } from "@/components/ui/carousel"

const entre = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/**
 * Le dice a cada tarjeta de un carrusel dónde está, con el dedo y sin él (el patrón «tween» de Embla:
 * se escucha su evento `scroll` y se escribe en cada diapositiva).
 *   --a: de -1 (sale por la izquierda) a 1 (entra por la derecha), 0 en el centro de la vista.
 *   --d: de 0 (en su sitio) a 1 (una tarjeta más allá); solo en pantallas estrechas, donde se ve una a la vez.
 * El CSS hace el resto (escala, paralaje y brillo). Sin desplazamiento no se escribe nada: en reposo, quieto.
 */
export function useAvance(api: CarouselApi) {
  useEffect(() => {
    if (!api) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    let nodos: HTMLElement[] = []
    let izquierdas: number[] = []
    let anchos: number[] = []
    let vista = 1
    let estrecha = false

    const pinta = () => {
      const x0 = api.internalEngine().location.get()
      nodos.forEach((nodo, i) => {
        const x = izquierdas[i] + x0
        const a = entre((x + anchos[i] / 2 - vista / 2) / (vista / 2), -1.4, 1.4)
        const d = estrecha ? entre(Math.abs(x) / anchos[i], 0, 1) : 0
        nodo.style.setProperty("--a", a.toFixed(3))
        nodo.style.setProperty("--d", d.toFixed(3))
      })
    }
    const mide = () => {
      nodos = api.slideNodes()
      const caja = api.rootNode().getBoundingClientRect()
      const x0 = api.internalEngine().location.get()
      vista = caja.width || 1
      estrecha = window.matchMedia("(max-width: 519px)").matches
      izquierdas = nodos.map((n) => n.getBoundingClientRect().left + (parseFloat(getComputedStyle(n).paddingLeft) || 0) - caja.left - x0)
      anchos = nodos.map((n) => Math.max(1, n.offsetWidth - (parseFloat(getComputedStyle(n).paddingLeft) || 0)))
      pinta()
    }

    api.on("scroll", pinta)
    api.on("reInit", mide)
    api.on("resize", mide)
    mide()
    return () => {
      api.off("scroll", pinta)
      api.off("reInit", mide)
      api.off("resize", mide)
      nodos.forEach((n) => {
        n.style.removeProperty("--a")
        n.style.removeProperty("--d")
      })
    }
  }, [api])
}
