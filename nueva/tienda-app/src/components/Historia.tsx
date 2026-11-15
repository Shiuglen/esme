import { type CSSProperties, useEffect, useRef } from "react"
import { motion } from "motion/react"
import { ChevronRight, X } from "lucide-react"

import { type Fila, descripcionOriginalDe, ordenDe, tinteCosa } from "@/datos/catalogo"
import type { App } from "@/datos/datos"
import type { Historia as Datos } from "@/datos/historias"
import { fraseCorta } from "@/lib/texto"
import { type Origen, miles, useNav } from "@/nav"
import { usePlantilla } from "@/plantillas/plantillas"
import { writeClipboard } from "@/components/arc/use-copy-feedback"
import { CeldaCosa } from "@/components/CeldaCosa"
import { Titular } from "@/components/Hoy"
import { IconoCosa } from "@/components/IconoCosa"
import { IconoApp } from "@/components/IconoApp"

function FilaTuya({ app }: { app: App }) {
  const nav = useNav()
  const { activa } = usePlantilla()
  return (
    <motion.button type="button" whileTap={{ scale: 0.985 }} transition={activa.muelle} onClick={() => nav.abreApp(app.id)} className="flex w-full items-center gap-3.5 text-left">
      <IconoApp app={app} lado={56} />
      <span className="celda flex min-w-0 flex-1 items-center gap-3 self-stretch border-b border-linea">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16.5px] leading-[22px] font-semibold tracking-[-0.01em]">{app.nombre}</span>
          <span className="line-clamp-2 text-[13.5px] leading-[18px] text-tinta-2">{fraseCorta(app.d_es || app.linea, 78)}</span>
        </span>
        <ChevronRight className="size-[18px] shrink-0 text-tinta-3" aria-hidden="true" />
      </span>
    </motion.button>
  )
}

/** Una historia a pantalla completa: nace de su tarjeta, cuenta lo suyo y acaba en un botón. */
export function Historia({ h, origen }: { h: Datos; origen?: Origen }) {
  const nav = useNav()
  const { activa } = usePlantilla()
  const caja = useRef<HTMLDivElement>(null)
  const fila: Fila | undefined = h.clase === "app" ? h.filas[0] : undefined

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") nav.cierra()
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  }, [nav])

  const accion = () => {
    const b = h.boton
    if (b.va === "tuyo") nav.ir("tuyo")
    else if (b.va === "coleccion") nav.ir("buscar", { q: "", tipo: "todo", col: b.dato ?? null })
    else if (b.va === "tipo") nav.ir("buscar", { q: "", col: null, tipo: (b.dato as "servidor" | "paquete") ?? "todo" })
    else if (fila) {
      const orden = ordenDe(fila)
      if (!orden) nav.abreCosa(fila)
      else
        writeClipboard(orden).then(
          () => nav.abreCosa(fila, true),
          () => nav.abreCosa(fila, false),
        )
    }
  }

  const cerrado = origen
    ? `inset(${origen.top}px ${origen.right}px ${origen.bottom}px ${origen.left}px round 26px)`
    : "inset(0px 0px 0px 0px round 0px)"
  return (
    <motion.div
      className="fixed inset-0 z-20"
      role="dialog"
      aria-modal="true"
      aria-label={h.titulo}
      initial={{ clipPath: cerrado, opacity: origen ? 1 : 0 }}
      animate={{ clipPath: "inset(0px 0px 0px 0px round 0px)", opacity: 1 }}
      exit={{ clipPath: cerrado, opacity: origen ? [1, 1, 0] : 0, transition: { duration: 0.28, ease: [0.4, 0, 0.2, 1] } }}
      transition={{ ...activa.muelle, opacity: { duration: 0.2 } }}
    >
      <div ref={caja} className="sin-barra absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain bg-fondo">
        <motion.div initial={{ y: origen ? origen.top : 0 }} animate={{ y: 0 }} exit={{ y: origen ? origen.top : 0, transition: { duration: 0.28, ease: [0.4, 0, 0.2, 1] } }} transition={activa.muelle}>
          {/* La portada de la historia: la misma que su tarjeta. */}
          {h.clase === "app" ? (
            <div className="heroe relative overflow-hidden" style={fila ? ({ "--h": tinteCosa(fila[0]).h } as CSSProperties) : undefined}>
              <div className="heroe-tinte" />
              <div className="heroe-velo absolute inset-0" />
              <div className="pagina relative mx-auto flex w-full max-w-[760px] flex-col pb-8" style={{ paddingTop: "calc(var(--seguro-arriba) + 72px)" }}>
                {/* El icono es la obra de la historia: grande, en el sitio de la ilustración. */}
                {fila && <IconoCosa fila={fila} lado={168} className="heroe-icono mb-8" />}
                <span className="rotulo heroe-2">{h.rotulo}</span>
                <h1 className="mt-2 max-w-[13ch] text-[40px] leading-[1.02] md:text-[64px] md:leading-[0.98]">{h.titulo}</h1>
              </div>
            </div>
          ) : (
            <div className="pagina mx-auto w-full max-w-[760px]" style={{ paddingTop: "calc(var(--seguro-arriba) + 76px)" }}>
              <span className="rotulo">{h.rotulo}</span>
              <h1 className="mt-3 max-w-[18ch] text-[36px] leading-[1.06] text-balance md:text-[52px]">
                <Titular h={h} rueda />
              </h1>
            </div>
          )}

          <div className="pagina mx-auto w-full max-w-[760px]" style={{ paddingBottom: "calc(var(--seguro-abajo) + 48px)" }}>
            <div className="mt-7 grid gap-3.5">
              {h.relato.map((p) => (
                <p key={p} className="max-w-[58ch] text-[19px] leading-[1.42] md:text-[21px]">
                  {p}
                </p>
              ))}
              {fila && descripcionOriginalDe(fila) && (
                <p lang="en" className="max-w-[58ch] text-[15px] leading-[1.5] text-tinta-2">
                  <span lang="es">En palabras de su autor: </span>
                  {descripcionOriginalDe(fila)}
                </p>
              )}
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={activa.muelle}
              onClick={accion}
              className="mt-7 inline-flex h-12 max-w-full items-center gap-1.5 rounded-full bg-acento px-6 text-[16px] font-semibold text-acento-tinta"
            >
              <span className="truncate">{h.boton.texto}</span>
              <ChevronRight className="size-[18px] shrink-0" strokeWidth={2.4} />
            </motion.button>

            <div className="mt-9">
              {h.apps ? h.apps.map((a) => <FilaTuya key={a.id} app={a} />) : h.filas.map((f) => <CeldaCosa key={f[0]} fila={f} nota={h.horas?.[f[0]]} />)}
            </div>
            {h.total !== undefined && h.total > (h.apps ?? h.filas).length && (
              <p className="mt-5 text-[13.5px] leading-5 text-tinta-2">
                Aquí hay {(h.apps ?? h.filas).length} de {miles(h.total)}.
              </p>
            )}
          </div>
        </motion.div>
      </div>

      <motion.button
        type="button"
        aria-label="Cerrar la historia"
        whileTap={{ scale: 0.9 }}
        transition={activa.muelle}
        onClick={nav.cierra}
        className="vidrio absolute z-10 grid size-11 place-items-center rounded-full border border-linea"
        style={{ top: "calc(var(--seguro-arriba) + 14px)", right: "var(--margen-d)" }}
      >
        <X className="size-5" strokeWidth={2.2} />
      </motion.button>
    </motion.div>
  )
}
