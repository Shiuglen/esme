import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react"

import { type Fila, type Tipo, TIPOS, cosaPorId, pideCatalogo, tinteCosa, useCatalogo } from "@/datos/catalogo"
import { type Tinte, appPorId, tinteDe } from "@/datos/datos"
import { historiaPorClave } from "@/datos/historias"
import { type Busqueda, type Nav, type Origen, type Vista, NOMBRE_VISTA, ProveedorNav, VISTAS } from "@/nav"
import { Fondo } from "@/plantillas/Fondo"
import { usePlantilla } from "@/plantillas/plantillas"
import { Apps } from "@/components/Apps"
import { BarraPestanas } from "@/components/BarraPestanas"
import { Buscar } from "@/components/Buscar"
import { Ficha } from "@/components/Ficha"
import { FichaBuscando, FichaCosa } from "@/components/FichaCosa"
import { Historia } from "@/components/Historia"
import { Hoy } from "@/components/Hoy"
import { Plantillas } from "@/components/Plantillas"
import { Tuyo } from "@/components/Tuyo"
import { Toaster } from "@/components/ui/sonner"

export interface Estado {
  vista: Vista
  /** La ficha abierta de algo instalado. */
  app: string | null
  /** La ficha abierta de algo del catálogo. */
  cosa: string | null
  /** La orden de esa cosa: true, ya copiada; false, se pidió y el navegador no dejó. */
  copiada?: boolean
  historia: string | null
  /** La tarjeta de la que nace la historia. */
  origen?: Origen
  /** Se llegó desde la lista «Tuyo»: el icono viaja de la fila a la cabecera. */
  viaLista: boolean
  busqueda: Busqueda
}

const esTipo = (t: string | null): t is Tipo => TIPOS.some((x) => x.tipo === t)

function leeUrl(): Estado {
  let c = new URLSearchParams()
  try {
    c = new URLSearchParams(window.location.search)
  } catch {
    /* sin URL legible: se abre la portada */
  }
  const pedida = c.get("vista") as Vista | null
  const vista = pedida && VISTAS.includes(pedida) ? pedida : "hoy"
  const tipo = c.get("tipo")
  return {
    vista,
    app: appPorId(c.get("app"))?.id ?? null,
    cosa: c.get("cosa"),
    historia: historiaPorClave(c.get("historia"))?.clave ?? null,
    viaLista: vista === "tuyo",
    busqueda: { q: c.get("q") ?? "", tipo: esTipo(tipo) ? tipo : "todo", col: c.get("col") },
  }
}

function apuntaUrl(e: Estado, reemplaza = false) {
  try {
    const c = new URLSearchParams()
    if (e.vista !== "hoy") c.set("vista", e.vista)
    if (e.vista === "buscar") {
      if (e.busqueda.q) c.set("q", e.busqueda.q)
      if (e.busqueda.tipo !== "todo") c.set("tipo", e.busqueda.tipo)
      if (e.busqueda.col) c.set("col", e.busqueda.col)
    }
    if (e.historia) c.set("historia", e.historia)
    if (e.app) c.set("app", e.app)
    if (e.cosa) c.set("cosa", e.cosa)
    const consulta = c.toString()
    const destino = consulta ? `?${consulta}` : window.location.pathname
    if (reemplaza) window.history.replaceState({ tienda: true }, "", destino)
    else window.history.pushState({ tienda: true }, "", destino)
  } catch {
    /* dentro de un marco sin historial la tienda funciona igual */
  }
}

const matices: Record<string, number> = { "--th": 255, "--th2": 295, "--th3": 220 }

/** El matiz gira por el camino corto para que el cambio no pase por todo el arcoíris. */
function gira(variable: string, destino: number) {
  const vuelta = Math.round((matices[variable] - destino) / 360)
  matices[variable] = destino + vuelta * 360
  document.documentElement.style.setProperty(variable, String(matices[variable]))
}

/** La página entera toma los colores del icono de la ficha abierta; sin ficha, manda la plantilla. */
export function aplicaTinte(t: Tinte | null) {
  const raiz = document.documentElement
  if (!t) {
    raiz.style.setProperty("--tc", "0")
    return
  }
  if (t.c > 0) {
    gira("--th", t.h)
    gira("--th2", t.h2)
    gira("--th3", t.h3)
  }
  raiz.style.setProperty("--tc", String(t.c))
}

export function tinteDelEstado(e: Estado): Tinte | null {
  const app = appPorId(e.app)
  if (app) return tinteDe(app)
  return e.cosa && cosaPorId(e.cosa) ? tinteCosa(e.cosa) : null
}

export function estadoInicial(): Estado {
  return leeUrl()
}

export default function App({ inicial }: { inicial: Estado }) {
  const [estado, setEstado] = useState<Estado>(inicial)
  const { activa } = usePlantilla()
  const catalogo = useCatalogo()
  const ultimo = useRef(estado)
  ultimo.current = estado

  const app = appPorId(estado.app)
  const cosa: Fila | undefined = app ? undefined : cosaPorId(estado.cosa)
  const historia = historiaPorClave(estado.historia)
  const encima = !!app || !!estado.cosa || !!historia

  // Una ficha pedida por su dirección que no está en lo destacado: se pide el catálogo y aparece al llegar.
  useEffect(() => {
    if (estado.cosa && !cosa && !app) void pideCatalogo()
  }, [estado.cosa, cosa, app])

  useLayoutEffect(() => {
    aplicaTinte(tinteDelEstado(estado))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado.app, estado.cosa, catalogo.version])

  // Con algo abierto encima, la página de debajo no se desplaza.
  useEffect(() => {
    document.documentElement.style.overflow = encima ? "hidden" : ""
  }, [encima])

  useEffect(() => {
    const alVolver = () => setEstado(leeUrl())
    window.addEventListener("popstate", alVolver)
    return () => window.removeEventListener("popstate", alVolver)
  }, [])

  const pon = useCallback((cambio: (antes: Estado) => Estado, reemplaza = false) => {
    const nuevo = cambio(ultimo.current)
    ultimo.current = nuevo
    apuntaUrl(nuevo, reemplaza)
    setEstado(nuevo)
  }, [])

  const nav = useMemo<Nav>(
    () => ({
      vista: estado.vista,
      busqueda: estado.busqueda,
      ir: (vista, busqueda) => {
        window.scrollTo({ top: 0 })
        pon((a) => ({ ...a, vista, app: null, cosa: null, historia: null, origen: undefined, viaLista: vista === "tuyo", busqueda: busqueda ? { ...a.busqueda, ...busqueda } : a.busqueda }))
      },
      buscar: (cambio) => pon((a) => ({ ...a, busqueda: { ...a.busqueda, ...cambio } }), true),
      abreApp: (id) => pon((a) => ({ ...a, app: id, cosa: null, viaLista: a.vista === "tuyo" && !a.historia && !a.app })),
      abreCosa: (fila, copiada) => pon((a) => ({ ...a, cosa: fila[0], app: null, copiada })),
      abreHistoria: (clave, origen) => pon((a) => ({ ...a, historia: clave, origen })),
      cierra: () => pon((a) => (a.app || a.cosa ? { ...a, app: null, cosa: null, copiada: undefined } : { ...a, historia: null })),
    }),
    [estado.vista, estado.busqueda, pon],
  )

  return (
    <MotionConfig reducedMotion="user">
      <ProveedorNav value={nav}>
        <LayoutGroup>
          <div className="relative" inert={encima} aria-hidden={encima}>
            {/* El arte de la plantilla, detrás de la cabecera de cada pantalla. Solo se mueve al tocarlo. */}
            <div className="lienzo">
              <Fondo plantilla={activa.id} vivo={!encima} />
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={estado.vista}
                className="relative"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] } }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
              >
                {estado.vista === "hoy" && <Hoy />}
                {estado.vista === "apps" && <Apps />}
                {estado.vista === "plantillas" && <Plantillas />}
                {estado.vista === "buscar" && <Buscar />}
                {estado.vista === "tuyo" && <Tuyo onAbrir={nav.abreApp} />}
              </motion.div>
            </AnimatePresence>
          </div>
          <AnimatePresence initial={false}>
            {historia && (
              <div key="historia" inert={!!app || !!estado.cosa}>
                <Historia h={historia} origen={estado.origen} />
              </div>
            )}
          </AnimatePresence>
          <AnimatePresence initial={false}>
            {app && <Ficha key="ficha" app={app} viaLista={estado.viaLista} rotuloVolver={NOMBRE_VISTA[estado.vista]} onVolver={nav.cierra} onAbrir={nav.abreApp} />}
            {!app && cosa && <FichaCosa key="cosa" fila={cosa} copiada={estado.copiada === true} pedida={estado.copiada === false} />}
            {!app && !cosa && estado.cosa && <FichaBuscando key="buscando" id={estado.cosa} />}
          </AnimatePresence>
        </LayoutGroup>
        <BarraPestanas vista={estado.vista} onVista={(v) => nav.ir(v)} oculta={encima} />
        <Toaster />
      </ProveedorNav>
    </MotionConfig>
  )
}
