import type { CSSProperties } from "react"
import { motion } from "motion/react"
import { Package } from "lucide-react"
import { type App, tinteDe } from "@/datos/datos"
import { cn } from "@/lib/utils"

interface Props {
  app: App
  /** Lado en píxeles. */
  lado: number
  /** Comparte posición con el mismo icono en otra pantalla (de la lista a la ficha). */
  compartido?: boolean
  className?: string
}

/**
 * El icono de una app. Si el paquete trae imagen, es esa imagen y nada más;
 * si es una silueta sobre transparente, va sobre una placa lisa.
 * Si no trae imagen, la pieza neutra de la Tienda con el glifo de paquete: sin color propio, la misma app se ve siempre igual
 * y no se hace pasar por un logo.
 */
export function IconoApp({ app, lado, compartido, className }: Props) {
  const tinte = tinteDe(app)
  const estilo = {
    width: lado,
    height: lado,
    borderRadius: `calc(${lado}px * var(--icono-r))`,
    "--h": tinte.h,
  } as CSSProperties

  const clases = cn(
    "relative grid shrink-0 place-items-center overflow-hidden select-none",
    app.icono ? "icono-borde" : "mono",
    app.icono && tinte.logo && (tinte.claro ? "placa-oscura" : "placa-clara"),
    className,
  )

  const dentro = app.icono ? (
    <img
      src={app.icono}
      alt=""
      draggable={false}
      className={tinte.logo ? "size-[66%] object-contain" : "size-full object-cover"}
    />
  ) : (
    <Package aria-hidden="true" className="mono-glifo" />
  )

  if (compartido) {
    return (
      <motion.div
        layoutId={`icono-${app.id}`}
        transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.9 }}
        className={clases}
        style={estilo}
      >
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
