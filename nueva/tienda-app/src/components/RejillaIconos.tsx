import { useCallback, useLayoutEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"

import { type Fila, nombreDe } from "@/datos/catalogo"
import { usePlantilla } from "@/plantillas/plantillas"
import { IconoCosa } from "@/components/IconoCosa"

const HUECO = 14

interface Centro {
  x: number
  y: number
}

/**
 * La rejilla de iconos con su gesto: bajo el dedo o el puntero, el icono se eleva, sale su nombre y los vecinos
 * se apartan. Al soltar (o al pulsar), se abre. El dedo puede seguir desplazando la página en vertical.
 * Es propia: cada icono reacciona a su distancia al que está bajo el dedo (en dos dimensiones) y el movimiento
 * lo lleva el muelle de Motion de la plantilla puesta.
 */
export function RejillaIconos({ filas: todas, lado, hileras, onAbrir }: { filas: Fila[]; lado: number; hileras: number; onAbrir: (fila: Fila) => void }) {
  const { activa } = usePlantilla()
  const caja = useRef<HTMLDivElement>(null)
  const rotulo = useRef<HTMLSpanElement>(null)
  const centros = useRef<Centro[]>([])
  const abajo = useRef(false)
  const [activo, setActivo] = useState<number | null>(null)
  const [paso, setPaso] = useState(lado + 16)
  const [izquierda, setIzquierda] = useState(0)
  // Solo hileras completas: cuántas columnas caben se mide, no se supone.
  const [columnas, setColumnas] = useState(5)
  useLayoutEffect(() => {
    const nodo = caja.current
    if (!nodo) return
    const cuenta = () => {
      setColumnas(Math.max(1, Math.floor((nodo.clientWidth + HUECO) / (lado + HUECO))))
      centros.current = []
    }
    cuenta()
    const ojo = new ResizeObserver(cuenta)
    ojo.observe(nodo)
    return () => ojo.disconnect()
  }, [lado])
  const filas = todas.slice(0, columnas * hileras)

  const mide = useCallback(() => {
    const nodos = caja.current?.querySelectorAll<HTMLElement>("[data-i]")
    if (!nodos) return
    centros.current = [...nodos].map((n) => ({ x: n.offsetLeft + n.offsetWidth / 2, y: n.offsetTop + n.offsetHeight / 2 }))
    if (centros.current.length > 1) setPaso(Math.max(lado, Math.abs(centros.current[1].x - centros.current[0].x)))
  }, [lado])

  const bajo = (x: number, y: number): number | null => {
    const nodo = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-i]")
    return nodo && caja.current?.contains(nodo) ? Number(nodo.dataset.i) : null
  }
  const enciende = (i: number | null) => {
    if (i !== null && !centros.current.length) mide()
    setActivo(i)
  }

  // El nombre va centrado bajo su icono (no tapa la fila de arriba), pero nunca se sale de la rejilla.
  useLayoutEffect(() => {
    if (activo === null || !rotulo.current || !caja.current) return
    const c = centros.current[activo]
    if (!c) return
    const w = rotulo.current.offsetWidth
    setIzquierda(Math.min(Math.max(c.x - w / 2, 0), caja.current.clientWidth - w))
  }, [activo])

  // Solo para las capturas de comprobación: ?ver=gesto deja el gesto puesto sobre un icono.
  useLayoutEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get("ver") !== "gesto") return
    } catch {
      return
    }
    mide()
    setActivo(columnas + 2)
  }, [columnas, mide])

  const c0 = activo !== null ? centros.current[activo] : undefined
  return (
    <div
      ref={caja}
      className="rejilla relative grid justify-between gap-y-4"
      style={{ gridTemplateColumns: `repeat(auto-fill, ${lado}px)`, columnGap: HUECO }}
      onPointerEnter={mide}
      onPointerDown={(e) => {
        mide()
        abajo.current = true
        enciende(bajo(e.clientX, e.clientY))
      }}
      onPointerMove={(e) => {
        if (e.pointerType === "mouse" || abajo.current) {
          const i = bajo(e.clientX, e.clientY)
          if (i !== activo) enciende(i)
        }
      }}
      onPointerUp={(e) => {
        const i = abajo.current ? bajo(e.clientX, e.clientY) : null
        abajo.current = false
        if (e.pointerType !== "mouse") setActivo(null)
        if (i !== null && filas[i]) onAbrir(filas[i])
      }}
      onPointerCancel={() => {
        abajo.current = false
        setActivo(null)
      }}
      onPointerLeave={() => {
        abajo.current = false
        setActivo(null)
      }}
    >
      {filas.map((f, i) => {
        const c = centros.current[i]
        let x = 0
        let y = 0
        let escala = 1
        if (c0 && c) {
          if (i === activo) {
            escala = 1.26
            y = -7
          } else {
            const dx = c.x - c0.x
            const dy = c.y - c0.y
            const d = Math.hypot(dx, dy) || 1
            const fuerza = Math.max(0, 1 - d / (paso * 2.3))
            x = (dx / d) * 13 * fuerza
            y = (dy / d) * 13 * fuerza
            escala = 1 - 0.07 * fuerza
          }
        }
        return (
          <motion.button
            key={f[0]}
            type="button"
            data-i={i}
            aria-label={nombreDe(f)}
            animate={{ x, y, scale: escala }}
            transition={activa.muelle}
            style={{ zIndex: i === activo ? 2 : 1, width: lado, height: lado, borderRadius: `calc(${lado}px * var(--icono-r))` }}
            onFocus={() => enciende(i)}
            onBlur={() => setActivo((a) => (a === i ? null : a))}
            onClick={(e) => {
              // El ratón y el dedo abren al soltar; aquí solo llega el teclado.
              if (e.detail === 0) onAbrir(f)
            }}
            className="relative block"
          >
            <IconoCosa fila={f} lado={lado} />
          </motion.button>
        )
      })}
      <AnimatePresence>
        {activo !== null && c0 && filas[activo] && (
          <motion.span
            key="nombre"
            ref={rotulo}
            aria-hidden="true"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4, transition: { duration: 0.12 } }}
            transition={activa.muelle}
            className="rejilla-nombre"
            style={{ left: izquierda, top: c0.y + lado / 2 + 16, bottom: "auto", transform: "none", zIndex: 3 }}
          >
            {nombreDe(filas[activo])}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  )
}
