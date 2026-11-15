/*
 * Adaptado de GlareHover (React Bits, https://reactbits.dev/r/GlareHover-TS-TW.json, MIT + Commons Clause).
 * Del original se conservan el perfil del brillo (variante «sheen», 33 paradas con smootherstep), la geometría
 * de la banda girada y el filo que se enciende a su paso (rim glint). Lo que cambia: el original mueve la banda
 * con el puntero y un bucle de fotogramas; aquí la mueve la posición de la tarjeta en el carrusel (la variable
 * --a que escribe useAvance), así que responde al dedo y no gasta nada en reposo.
 */
import { useEffect, useRef, type CSSProperties } from "react"

const smootherstep = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

const bump = (t: number, center: number, half: number) => {
  const distance = Math.abs(t - center)
  return distance >= half ? 0 : smootherstep(1 - distance / half)
}

const sheen = (t: number, softness: number) => 0.55 * bump(t, 0.5, 0.25 + 0.25 * softness) + 0.3 * bump(t, 0.5, 0.5)

const gradient = (color: string, opacity: number, softness: number) => {
  const stops = Array.from({ length: 33 }, (_, index) => {
    const t = index / 32
    const alpha = Math.round(Math.min(1, sheen(t, softness) * opacity) * 1000) / 10
    return `color-mix(in srgb, ${color} ${alpha}%, transparent) ${(t * 100).toFixed(1)}%`
  })
  return `linear-gradient(90deg, ${stops.join(", ")})`
}

const RIM_MASK: CSSProperties = {
  WebkitMaskImage: "linear-gradient(#000 0 0), linear-gradient(#000 0 0)",
  WebkitMaskClip: "content-box, border-box",
  WebkitMaskComposite: "xor",
  maskImage: "linear-gradient(#000 0 0), linear-gradient(#000 0 0)",
  maskClip: "content-box, border-box",
  maskComposite: "exclude",
}

interface Props {
  glareColor?: string
  glareOpacity?: number
  glareAngle?: number
  /** Ancho de la banda, en % de la diagonal de la tarjeta. */
  glareSize?: number
  softness?: number
}

export default function GlareAvance({
  glareColor = "#ffffff",
  glareOpacity = 0.17,
  glareAngle = -32,
  glareSize = 52,
  softness = 0.7,
}: Props) {
  const raiz = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const glare = raiz.current
    const caja = glare?.parentElement
    if (!glare || !caja) return
    const measure = () => {
      const width = caja.clientWidth
      const height = caja.clientHeight
      const radians = (glareAngle * Math.PI) / 180
      const ux = Math.sin(radians)
      const uy = -Math.cos(radians)
      const diagonal = Math.hypot(width, height)
      const band = Math.max(8, (diagonal * glareSize) / 100)
      const reach = (Math.abs(width * ux) + Math.abs(height * uy)) / 2 + band / 2 + 2
      glare.style.setProperty("--banda", `${band.toFixed(1)}px`)
      glare.style.setProperty("--largo", `${(diagonal + band).toFixed(1)}px`)
      glare.style.setProperty("--alcance", `${reach.toFixed(1)}px`)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(caja)
    measure()
    return () => observer.disconnect()
  }, [glareAngle, glareSize])

  const band: CSSProperties = {
    width: "var(--banda, 160px)",
    height: "var(--largo, 520px)",
    transform: `translate(-50%, -50%) rotate(${glareAngle - 90}deg) translateX(calc(var(--a, 0) * var(--alcance, 220px) * 0.82))`,
  }

  return (
    <span
      ref={raiz}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[2] overflow-hidden rounded-[inherit]"
      style={{ mixBlendMode: "screen" }}
    >
      <span className="absolute top-1/2 left-1/2" style={{ ...band, background: gradient(glareColor, glareOpacity, softness) }} />
      <span className="absolute inset-0 rounded-[inherit] p-px" style={RIM_MASK}>
        <span
          className="absolute top-1/2 left-1/2"
          style={{ ...band, background: gradient(glareColor, Math.min(1, glareOpacity * 2.4), softness) }}
        />
      </span>
    </span>
  )
}
