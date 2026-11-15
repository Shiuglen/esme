import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"

export type PlantillaId = "cielo" | "seda" | "ocaso" | "grabado"

export interface Plantilla {
  id: PlantillaId
  nombre: string
  /** Qué arte lleva detrás. */
  arte: string
  /** Una línea: cómo es. */
  linea: string
  tipografia: string
  /** El muelle de sus gestos: cada plantilla se mueve a su manera. */
  muelle: { type: "spring"; stiffness: number; damping: number; mass?: number }
  serie?: boolean
}

export const PLANTILLAS: Plantilla[] = [
  {
    id: "cielo",
    nombre: "Cielo",
    arte: "Un cielo de puntos que se abre al tocarlo",
    linea: "Casi negra, un solo color para lo que decides y nada más en movimiento.",
    tipografia: "Geist",
    muelle: { type: "spring", stiffness: 440, damping: 32 },
    serie: true,
  },
  {
    id: "seda",
    nombre: "Seda",
    arte: "Una tela que cuelga y cede bajo el dedo",
    linea: "Serifa fina, esquinas muy redondas y más aire entre las cosas. Se mueve despacio.",
    tipografia: "Instrument Serif y Geist",
    muelle: { type: "spring", stiffness: 240, damping: 30, mass: 1.1 },
  },
  {
    id: "ocaso",
    nombre: "Ocaso",
    arte: "Una puesta de sol impresa con trama de puntos",
    linea: "Cálida y compacta, con titulares anchos. Bajo el dedo, una lupa de imprenta.",
    tipografia: "Bricolage Grotesque y Geist",
    muelle: { type: "spring", stiffness: 520, damping: 34 },
  },
  {
    id: "grabado",
    nombre: "Grabado",
    arte: "Curvas de nivel a línea fina",
    linea: "Papel, tinta y un bermellón. Esquinas vivas, filas juntas y gestos secos.",
    tipografia: "Newsreader y Geist",
    muelle: { type: "spring", stiffness: 760, damping: 54 },
  },
]
export const DE_SERIE: PlantillaId = "cielo"
export const plantillaPorId = (id: string | null | undefined) => PLANTILLAS.find((p) => p.id === id)

const CLAVE = "esme-tienda-plantilla"
const PRUEBA_MS = 10_000

function recordada(): PlantillaId {
  try {
    const consulta = new URLSearchParams(window.location.search)
    const pedida = plantillaPorId(consulta.get("plantilla"))
    if (pedida) return pedida.id
  } catch {
    /* sin URL legible */
  }
  try {
    return plantillaPorId(window.localStorage.getItem(CLAVE))?.id ?? DE_SERIE
  } catch {
    return DE_SERIE
  }
}

/** Lo primero que hace la página: nace ya con su plantilla. */
export function plantillaInicial(): PlantillaId {
  const id = recordada()
  document.documentElement.dataset.plantilla = id
  return id
}

interface Contexto {
  /** La que se ve ahora (la de prueba, si hay una en marcha). */
  activa: Plantilla
  /** La que se queda. */
  puesta: PlantillaId
  /** Prueba en marcha: cuál y cuántos segundos le quedan. */
  prueba: { id: PlantillaId; quedan: number } | null
  probar: (id: PlantillaId) => void
  poner: (id: PlantillaId) => void
  quitar: () => void
  /** Corta la prueba y vuelve a la puesta. */
  volver: () => void
}
const Ctx = createContext<Contexto | null>(null)

export function usePlantilla(): Contexto {
  const c = useContext(Ctx)
  if (!c) throw new Error("usePlantilla fuera de <Plantillas>")
  return c
}

/** Cambia las variables de la raíz con un fundido de la página entera donde el navegador lo sabe hacer. */
function aplica(id: PlantillaId) {
  const raiz = document.documentElement
  if (raiz.dataset.plantilla === id) return
  const cambia = () => {
    raiz.dataset.plantilla = id
  }
  const calmo = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  const doc = document as Document & { startViewTransition?: (f: () => void) => unknown }
  if (!calmo && typeof doc.startViewTransition === "function") {
    try {
      doc.startViewTransition(cambia)
      return
    } catch {
      /* se cambia sin fundido */
    }
  }
  cambia()
}

export function ProveedorPlantilla({ inicial, children }: { inicial: PlantillaId; children: ReactNode }) {
  const [puesta, setPuesta] = useState<PlantillaId>(inicial)
  const [prueba, setPrueba] = useState<{ id: PlantillaId; hasta: number } | null>(null)
  const [quedan, setQuedan] = useState(0)
  const reloj = useRef<number>(0)

  const activaId = prueba?.id ?? puesta
  useLayoutEffect(() => {
    aplica(activaId)
  }, [activaId])

  useEffect(() => {
    if (!prueba) return
    const tic = () => {
      const resto = Math.max(0, Math.ceil((prueba.hasta - Date.now()) / 1000))
      setQuedan(resto)
      if (resto <= 0) setPrueba(null)
    }
    tic()
    reloj.current = window.setInterval(tic, 200)
    return () => window.clearInterval(reloj.current)
  }, [prueba])

  const probar = useCallback((id: PlantillaId) => {
    setQuedan(PRUEBA_MS / 1000)
    setPrueba({ id, hasta: Date.now() + PRUEBA_MS })
  }, [])
  const guarda = (id: PlantillaId) => {
    try {
      if (id === DE_SERIE) window.localStorage.removeItem(CLAVE)
      else window.localStorage.setItem(CLAVE, id)
    } catch {
      /* sin almacén: la plantilla dura lo que dure la página */
    }
  }
  const poner = useCallback((id: PlantillaId) => {
    setPrueba(null)
    setPuesta(id)
    guarda(id)
  }, [])
  const quitar = useCallback(() => {
    setPrueba(null)
    setPuesta(DE_SERIE)
    guarda(DE_SERIE)
  }, [])
  const volver = useCallback(() => setPrueba(null), [])

  // Solo para las capturas: ?prueba=<id> arranca una prueba al cargar.
  useEffect(() => {
    try {
      const p = plantillaPorId(new URLSearchParams(window.location.search).get("prueba"))
      if (p) probar(p.id)
    } catch {
      /* nada */
    }
  }, [probar])

  const valor = useMemo<Contexto>(
    () => ({
      activa: plantillaPorId(activaId) ?? PLANTILLAS[0],
      puesta,
      prueba: prueba ? { id: prueba.id, quedan } : null,
      probar,
      poner,
      quitar,
      volver,
    }),
    [activaId, puesta, prueba, quedan, probar, poner, quitar, volver],
  )
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}
