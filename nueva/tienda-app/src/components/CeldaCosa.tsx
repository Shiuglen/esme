import { motion } from "motion/react"

import { type Fila, descripcionDe, nombreDe, ordenDe, tipoDe, tipoEnLlano } from "@/datos/catalogo"
import { appPorId } from "@/datos/datos"
import { LINEAS } from "@/datos/voz"
import { fraseCorta } from "@/lib/texto"
import { cn } from "@/lib/utils"
import { useNav } from "@/nav"
import { usePlantilla } from "@/plantillas/plantillas"
import { writeClipboard } from "@/components/arc/use-copy-feedback"
import { IconoCosa } from "@/components/IconoCosa"

/** Si la orden da de alta la cosa en una IA (Claude Code). Las demás solo arrancan un servidor. */
export const instala = (orden: string) => /^claude\s/.test(orden.trim())

/** El paquete del catálogo que ya está instalado en este ordenador, si lo está. */
export function instalada(fila: Fila) {
  return tipoDe(fila) === "paquete" ? appPorId(fila[2]) : undefined
}

/**
 * El botón de una celda. «Obtener» copia la orden real en el mismo toque y abre la ficha, que la enseña;
 * si la cosa no trae orden, «Ver» abre la ficha, que lleva a su origen. Lo instalado dice «Abrir».
 */
export function BotonCelda({ fila, sobreColor }: { fila: Fila; sobreColor?: boolean }) {
  const nav = useNav()
  const { activa } = usePlantilla()
  const orden = ordenDe(fila)
  const app = instalada(fila)
  const nombre = nombreDe(fila)
  // 32 px a la vista y 44 de toque: la zona crece con un pseudo-elemento, sin mover la fila.
  const base =
    "relative inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-[14px] leading-none font-semibold before:absolute before:-inset-x-1 before:-inset-y-1.5 before:rounded-full"
  const gesto = { whileTap: { scale: 0.93 }, transition: activa.muelle }
  if (app) {
    return (
      <motion.button type="button" {...gesto} onClick={() => nav.abreApp(app.id)} aria-label={`Abrir ${nombre}, que ya tienes`} className={cn(base, "bg-superficie-2 text-tinta")}>
        Abrir
      </motion.button>
    )
  }
  // Sin orden, o con una orden que solo arranca un servidor (no lo da de alta en ninguna IA), «Ver»: la ficha explica.
  if (!orden || !instala(orden)) {
    return (
      <motion.button type="button" {...gesto} onClick={() => nav.abreCosa(fila)} aria-label={`Ver ${nombre}`} className={cn(base, "bg-superficie-2 text-tinta")}>
        Ver
      </motion.button>
    )
  }
  return (
    <motion.button
      type="button"
      {...gesto}
      aria-label={`Obtener ${nombre}: copia su orden`}
      onClick={() => {
        // La copia va dentro del toque; si el navegador no deja, la ficha enseña la orden para copiarla a mano.
        writeClipboard(orden).then(
          () => nav.abreCosa(fila, true),
          () => nav.abreCosa(fila, false),
        )
      }}
      className={cn(base, sobreColor ? "bg-acento text-acento-tinta" : "bg-acento-velo text-acento")}
    >
      Obtener
    </motion.button>
  )
}

/** Una celda de lista: icono, nombre, una línea y el botón. */
export function CeldaCosa({ fila, lado = 56, sinRaya, nota }: { fila: Fila; lado?: number; sinRaya?: boolean; nota?: string }) {
  const nav = useNav()
  const { activa } = usePlantilla()
  const app = instalada(fila)
  const linea = LINEAS[fila[0]] ?? descripcionDe(fila)
  return (
    <motion.div whileTap={{ scale: 0.985 }} transition={activa.muelle} className="relative flex items-center gap-3.5">
      <IconoCosa fila={fila} lado={lado} enLista />
      <div className={cn("celda flex min-w-0 flex-1 items-center gap-3 self-stretch", !sinRaya && "border-b border-linea")}>
        {/* El botón de la fila cubre la celda entera (icono incluido); el de «Obtener» queda por encima. */}
        <button
          type="button"
          onClick={() => (app ? nav.abreApp(app.id) : nav.abreCosa(fila))}
          className="min-w-0 flex-1 rounded-[10px] text-left after:absolute after:inset-0"
        >
          <span className="flex items-baseline gap-2">
            <span className="line-clamp-2 text-[16.5px] leading-[22px] font-semibold tracking-[-0.01em]">{nombreDe(fila)}</span>
            {nota && <span className="mono-fino shrink-0 text-[12px] leading-4 text-tinta-2">{nota}</span>}
          </span>
          <span className="line-clamp-1 text-[13.5px] leading-[18px] text-tinta-2">
            {linea ? fraseCorta(linea, 78) : tipoEnLlano(tipoDe(fila))}
          </span>
        </button>
        <span className="relative z-10 shrink-0">
          <BotonCelda fila={fila} />
        </span>
      </div>
    </motion.div>
  )
}
