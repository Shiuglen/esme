import { AnimatePresence, motion } from "motion/react"
import NumberFlow from "@number-flow/react"
import { LayoutGrid, Search, Shapes, Sun, UserRound, X, type LucideIcon } from "lucide-react"

import GradualBlur from "@/components/reactbits/GradualBlur"
import { usePantallaAncha } from "@/hooks/usePantallaAncha"
import { cn } from "@/lib/utils"
import { NOMBRE_VISTA, VISTAS, type Vista } from "@/nav"
import { PLANTILLAS, usePlantilla } from "@/plantillas/plantillas"

const ICONOS: Record<Vista, LucideIcon> = { hoy: Sun, apps: LayoutGrid, plantillas: Shapes, buscar: Search, tuyo: UserRound }

/** La cuenta atrás de una prueba, dentro del mismo vidrio de la barra: «Probando Seda · 7 s», «Ponerla» y el aspa. */
function CuentaAtras() {
  const { prueba, poner, volver, activa } = usePlantilla()
  const p = PLANTILLAS.find((x) => x.id === prueba?.id)
  if (!prueba || !p) return null
  return (
    <div role="status" className="relative flex h-[52px] items-center gap-1 pl-4">
      <span className="text-[14.5px] leading-5 whitespace-nowrap">
        Probando <span className="font-semibold">{p.nombre}</span>
        <span className="mono-fino ml-1.5 text-tinta-2" aria-label={`quedan ${prueba.quedan} segundos`}>
          <NumberFlow value={prueba.quedan} aria-hidden="true" />s
        </span>
      </span>
      <motion.button type="button" whileTap={{ scale: 0.94 }} transition={activa.muelle} onClick={() => poner(p.id)} className="ml-2 inline-flex h-11 items-center rounded-full bg-acento px-4 text-[15px] font-semibold text-acento-tinta">
        Ponerla
      </motion.button>
      <motion.button type="button" aria-label="Dejar de probarla" whileTap={{ scale: 0.9 }} transition={activa.muelle} onClick={volver} className="grid size-11 place-items-center rounded-full text-tinta-2">
        <X className="size-[18px]" strokeWidth={2.2} />
      </motion.button>
      <motion.span
        aria-hidden="true"
        className="hilo absolute inset-x-4 bottom-0"
        initial={{ scaleX: prueba.quedan / 10 }}
        animate={{ scaleX: 0 }}
        transition={{ duration: prueba.quedan, ease: "linear" }}
      />
    </div>
  )
}

/**
 * Las cinco pestañas de la Tienda. La marca de la pestaña abierta es lo único que se mueve: viaja de una a otra.
 * Con una historia o una ficha abierta, la barra se aparta. Mientras se prueba una plantilla fuera de «Plantillas»,
 * la barra misma se vuelve la cuenta atrás (en «Plantillas» la lleva el botón de su tarjeta) y vuelve al acabar.
 * En ancho va arriba, para no tapar las tarjetas.
 */
export function BarraPestanas({ vista, onVista, oculta }: { vista: Vista; onVista: (v: Vista) => void; oculta?: boolean }) {
  const { activa, prueba } = usePlantilla()
  const ancha = usePantallaAncha()
  const cuenta = !!prueba && vista !== "plantillas"
  return (
    <>
      {/* El contenido se deshace bajo la barra (desenfoque progresivo de React Bits): franja corta, ocho capas y
          curva exponencial, y se funde al color del fondo para que nada legible quede a medio desenfocar. */}
      {!ancha && !oculta && <GradualBlur target="page" position="bottom" height="4.75rem" strength={2} layers={8} curve="bezier" exponential tint="var(--funde)" zIndex={30} />}
      <motion.nav
        aria-label="Secciones de la Tienda"
        aria-hidden={oculta || undefined}
        inert={oculta}
        initial={false}
        animate={oculta ? { opacity: 0, y: ancha ? -28 : 28 } : { opacity: 1, y: 0 }}
        transition={activa.muelle}
        className="barra pointer-events-none fixed inset-x-0 z-40 flex justify-center"
        style={{ paddingLeft: "var(--margen-i)", paddingRight: "var(--margen-d)" }}
      >
        <motion.div
          layout
          transition={activa.muelle}
          className={cn("vidrio flex items-stretch overflow-hidden border border-linea p-1", !oculta && "pointer-events-auto")}
          style={{ boxShadow: "var(--sombra-flota)", borderRadius: "calc(var(--r-pildora) + 4px)" }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {cuenta ? (
              <motion.div key="cuenta" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
                <CuentaAtras />
              </motion.div>
            ) : (
              <motion.div key="pestanas" className="flex" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
                {VISTAS.map((v) => {
                  const Icono = ICONOS[v]
                  const abierta = v === vista
                  return (
                    <motion.button
                      key={v}
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      transition={activa.muelle}
                      aria-current={abierta ? "page" : undefined}
                      onClick={() => onVista(v)}
                      className={cn(
                        "relative flex h-[52px] w-[65px] flex-col items-center justify-center gap-[3px] rounded-full text-[11px] leading-none font-medium",
                        abierta ? "font-semibold text-acento" : "text-tinta-2",
                      )}
                    >
                      {abierta && <motion.span layoutId="pestana-abierta" transition={activa.muelle} className="absolute inset-0 rounded-full bg-acento-velo" />}
                      <Icono className="relative size-[22px]" strokeWidth={abierta ? 2.3 : 1.8} />
                      <span className="relative">{NOMBRE_VISTA[v]}</span>
                    </motion.button>
                  )
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </motion.nav>
    </>
  )
}
