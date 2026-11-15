import type { CSSProperties } from "react"
import { motion } from "motion/react"
import { Bot, Package, Plug, Sparkles, type LucideIcon } from "lucide-react"

import { type Fila, type Tipo, imagenDe, tinteCosa } from "@/datos/catalogo"
import { cn } from "@/lib/utils"

interface Props {
  fila: Fila
  /** Lado en píxeles. */
  lado: number
  /** Comparte posición con el mismo icono en otra pantalla. */
  compartido?: boolean
  className?: string
  /** En una lista: sin imagen, la pieza neutra baja a 40 px dentro del mismo hueco, para que las filas casen. */
  enLista?: boolean
}

/** El glifo de cada tipo, para la pieza de lo que no trae imagen. */
export const GLIFO: Record<Tipo, LucideIcon> = { servidor: Plug, paquete: Package, skill: Sparkles, modelo: Bot }

/**
 * El icono de una cosa del catálogo. Si su fuente da imagen, es esa imagen; si no, una pieza neutra con el
 * glifo de su tipo (conector, paquete, skill o IA). No se finge ningún logo ni se inventa un color.
 */
export function IconoCosa({ fila, lado, compartido, className, enLista }: Props) {
  const imagen = fila[9] || imagenDe(fila[0])
  const tinte = tinteCosa(fila[0])
  if (!imagen && enLista && lado > 40 && !compartido) {
    return (
      <span className={cn("grid shrink-0 place-items-center", className)} style={{ width: lado, height: lado }}>
        <IconoCosa fila={fila} lado={40} />
      </span>
    )
  }
  const estilo = {
    width: lado,
    height: lado,
    borderRadius: `calc(${lado}px * var(--icono-r))`,
    ...(imagen ? { "--h": tinte.h } : {}),
  } as CSSProperties
  const clases = cn(
    "relative grid shrink-0 place-items-center overflow-hidden select-none",
    imagen ? "icono-borde" : "mono",
    imagen && tinte.logo && (tinte.claro ? "placa-oscura" : "placa-clara"),
    className,
  )
  const Glifo = GLIFO[fila[1] as Tipo] ?? Package
  const dentro = imagen ? (
    <img src={imagen} alt="" draggable={false} className={tinte.logo ? "size-[66%] object-contain" : "size-full object-cover"} />
  ) : (
    <Glifo aria-hidden="true" className="mono-glifo" />
  )
  if (compartido) {
    return (
      <motion.div layoutId={`cosa-${fila[0]}`} transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.9 }} className={clases} style={estilo}>
        {dentro}
      </motion.div>
    )
  }
  return (
    <div className={clases} style={estilo}>
      {dentro}
    </div>
  )
}
