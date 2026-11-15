import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { motion } from "motion/react"
import NumberFlow from "@number-flow/react"
import { Check, Search } from "lucide-react"

import { autorDe, coleccion, conImagen, nombreDe, tinteCosa } from "@/datos/catalogo"
import { historias } from "@/datos/historias"
import { usePantallaAncha } from "@/hooks/usePantallaAncha"
import { cn } from "@/lib/utils"
import { Fondo } from "@/plantillas/Fondo"
import { DE_SERIE, PLANTILLAS, type Plantilla, usePlantilla } from "@/plantillas/plantillas"
import { IconoCosa } from "@/components/IconoCosa"
import { Carousel, type CarouselApi, CarouselContent, CarouselItem } from "@/components/ui/carousel"

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"]
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]

/** Un dispositivo en miniatura: se dibuja a su tamaño de verdad y se reduce, así lleva los tipos y radios reales. */
function Marco({ ancho, k, children }: { ancho: number; k: number; children: ReactNode }) {
  return (
    <div className="absolute top-[42px] left-1/2" style={{ width: ancho, transform: `translateX(-50%) scale(${k})`, transformOrigin: "50% 0" }}>
      <div className="marco h-[640px] px-[18px] pt-[22px]">{children}</div>
    </div>
  )
}

function VistaPortada() {
  const app = historias().find((h) => h.clase === "app")
  const cifra = historias().find((h) => h.clase === "cifra")
  const hoy = new Date()
  const fila = app?.filas[0]
  return (
    <>
      <p className="rotulo">{DIAS[hoy.getDay()]}</p>
      <p className="tit mt-1 text-[32px] leading-none">
        {hoy.getDate()} de {MESES[hoy.getMonth()]}
      </p>
      {app && fila && (
        <div className="heroe relative mt-4 overflow-hidden p-4" style={{ borderRadius: "var(--r-tarjeta)", "--h": tinteCosa(fila[0]).h } as CSSProperties}>
          <div className="heroe-tinte" />
          <div className="relative">
            <p className="rotulo heroe-2">{app.rotulo}</p>
            <p className="tit mt-1.5 text-[25px] leading-[1.03]">{app.titulo}</p>
            <IconoCosa fila={fila} lado={84} className="heroe-icono mt-5" />
            <div className="mt-5 flex items-center gap-2.5">
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{nombreDe(fila)}</span>
              <span className="rounded-full bg-acento px-3 py-1.5 text-[12px] leading-none font-semibold text-acento-tinta">Obtener</span>
            </div>
          </div>
        </div>
      )}
      {cifra && (
        <div className="tarjeta mt-3 p-4">
          <p className="rotulo">{cifra.rotulo}</p>
          <p className="tit mt-2 text-[22px] leading-[1.15]">{cifra.titulo}</p>
        </div>
      )}
    </>
  )
}

function VistaFicha() {
  const fila = historias().find((h) => h.clase === "app")?.filas[0] ?? conImagen[0]
  return (
    <>
      <div className="flex items-start gap-3.5">
        <IconoCosa fila={fila} lado={86} />
        <div className="min-w-0 flex-1">
          <p className="tit text-[25px] leading-[1.05]">{nombreDe(fila)}</p>
          <p className="mt-0.5 truncate text-[13px] text-tinta-2">{autorDe(fila)}</p>
          <span className="mt-3 inline-block rounded-full bg-acento px-4 py-2 text-[13px] leading-none font-semibold text-acento-tinta">Obtener</span>
        </div>
      </div>
      <div className="mt-5 flex justify-between border-y border-linea py-3 text-center">
        {[
          ["Tipo", "Conector"],
          ["Se obtiene", "Remoto"],
          ["Te pide", "Nada"],
        ].map(([r, v]) => (
          <div key={r} className="flex-1">
            <p className="text-[9.5px] font-semibold tracking-[0.06em] text-tinta-3 uppercase">{r}</p>
            <p className="tit mt-0.5 text-[17px]">{v}</p>
          </div>
        ))}
      </div>
      <p className="tit mt-5 text-[19px]">Qué hace</p>
      <p className="mt-1.5 text-[13.5px] leading-[1.45] text-tinta-2">{historias().find((h) => h.clase === "app")?.relato.join(" ")}</p>
    </>
  )
}

function VistaBuscar() {
  const col = coleccion("memoria")
  return (
    <>
      <p className="tit text-[32px] leading-none">Buscar</p>
      <div className="mt-3.5 flex h-11 items-center gap-2 border border-linea bg-superficie px-3 text-[15px]" style={{ borderRadius: "var(--r-control)" }}>
        <Search className="size-4 text-tinta-3" />
        memory
      </div>
      <div className="mt-2.5">
        {col?.filas.slice(0, 4).map((f) => (
          <div key={f[0]} className="flex items-center gap-3">
            <IconoCosa fila={f} lado={40} />
            <div className="celda flex min-w-0 flex-1 items-center gap-2 border-b border-linea">
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{nombreDe(f)}</span>
              <span className="rounded-full bg-acento-velo px-2.5 py-1.5 text-[11px] leading-none font-semibold text-acento">Obtener</span>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

function VistaAncha() {
  const col = coleccion("navegador")
  return (
    <>
      <p className="tit text-[40px] leading-none">Apps</p>
      <div className="mt-5 flex justify-between">
        {conImagen.slice(0, 9).map((f) => (
          <IconoCosa key={f[0]} fila={f} lado={52} />
        ))}
      </div>
      <div className="mt-6 grid grid-cols-3 gap-x-6">
        {col?.filas.slice(0, 9).map((f) => (
          <div key={f[0]} className="flex items-center gap-2.5">
            <IconoCosa fila={f} lado={34} />
            <span className="celda min-w-0 flex-1 truncate border-b border-linea text-[13px] font-semibold">{nombreDe(f)}</span>
          </div>
        ))}
      </div>
    </>
  )
}

const VISTAS: { nombre: string; ancho: number; pinta: () => ReactNode }[] = [
  { nombre: "La portada", ancho: 320, pinta: () => <VistaPortada /> },
  { nombre: "Una ficha", ancho: 320, pinta: () => <VistaFicha /> },
  { nombre: "La búsqueda", ancho: 320, pinta: () => <VistaBuscar /> },
  { nombre: "En ancho", ancho: 660, pinta: () => <VistaAncha /> },
]

/** La tarjeta apaisada de una plantilla: su arte de fondo y, deslizando, cuatro vistas de la Tienda con ella puesta. */
function Muestra({ p }: { p: Plantilla }) {
  const caja = useRef<HTMLDivElement>(null)
  const [ancho, setAncho] = useState(358)
  const [api, setApi] = useState<CarouselApi>()
  const [vista, setVista] = useState(0)
  const ancha = usePantallaAncha()

  useLayoutEffect(() => {
    const nodo = caja.current
    if (!nodo) return
    const mide = () => setAncho(nodo.clientWidth)
    mide()
    const ojo = new ResizeObserver(mide)
    ojo.observe(nodo)
    return () => ojo.disconnect()
  }, [])
  useEffect(() => {
    if (!api) return
    const al = () => setVista(api.selectedScrollSnap())
    api.on("select", al)
    return () => {
      api.off("select", al)
    }
  }, [api])
  // Solo para las capturas: ?cara=2 abre las tarjetas en esa vista.
  useEffect(() => {
    if (!api) return
    try {
      const cara = Number(new URLSearchParams(window.location.search).get("cara"))
      if (cara > 0) api.scrollTo(cara, true)
    } catch {
      /* nada */
    }
  }, [api])

  return (
    <div ref={caja} data-plantilla={p.id} className="muestra" role="group" aria-label={`Muestra de ${p.nombre}: ${VISTAS.map((v) => v.nombre.toLowerCase()).join(", ")}`}>
      <div className="muestra-arte">
        <Fondo plantilla={p.id} fino />
      </div>
      <Carousel setApi={setApi} opts={{ align: "start" }} className="absolute inset-0">
        <CarouselContent className="-ml-0 h-full" viewportClassName="h-full">
          {VISTAS.map((v) => (
            <CarouselItem key={v.nombre} className="relative h-full basis-[84%] overflow-hidden pl-0 md:basis-full" aria-label={v.nombre}>
              <div aria-hidden="true">
                <Marco ancho={v.ancho} k={v.ancho > 400 ? (ancho * (ancha ? 0.88 : 0.76)) / v.ancho : Math.min(0.66, (ancho * (ancha ? 0.5 : 0.56)) / v.ancho)}>
                  {v.pinta()}
                </Marco>
              </div>
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-3.5">
        <span className="rotulo">{VISTAS[vista].nombre}</span>
        <span className="pointer-events-auto flex gap-1.5">
          {VISTAS.map((v, i) => (
            <button
              key={v.nombre}
              type="button"
              aria-label={`Ver ${v.nombre.toLowerCase()}`}
              aria-current={i === vista}
              onClick={() => api?.scrollTo(i)}
              className="grid size-6 place-items-center"
            >
              <span className={cn("block h-1.5 rounded-full transition-all duration-200", i === vista ? "w-4 bg-tinta" : "w-1.5 bg-tinta-3")} />
            </button>
          ))}
        </span>
      </div>
    </div>
  )
}

function Tarjeta({ p }: { p: Plantilla }) {
  const { puesta, prueba, probar, poner, quitar, volver, activa } = usePlantilla()
  const esPuesta = puesta === p.id
  const probando = prueba?.id === p.id
  return (
    <li>
      <Muestra p={p} />
      <div className="mt-4 flex items-baseline gap-3">
        <h2 className="text-[26px] leading-8 md:text-[30px]">{p.nombre}</h2>
        {p.serie && <span className="rotulo">De serie</span>}
      </div>
      <p className="mt-1 max-w-[52ch] text-[15.5px] leading-[1.45] text-tinta-2">
        {p.arte}. {p.linea}
      </p>
      <p className="mono-fino mt-1.5 text-[12.5px] leading-5 text-tinta-2">{p.tipografia}</p>
      <div className="mt-4 flex min-h-11 flex-wrap items-center gap-2.5">
        {esPuesta && !prueba ? (
          <>
            <span className="inline-flex h-11 items-center gap-1.5 rounded-full bg-acento-velo px-4 text-[15px] font-semibold text-acento">
              <Check className="size-[18px]" strokeWidth={2.6} />
              Puesta
            </span>
            {p.id !== DE_SERIE && (
              <motion.button type="button" whileTap={{ scale: 0.95 }} transition={activa.muelle} onClick={quitar} className="inline-flex h-11 items-center rounded-full px-4 text-[15px] font-semibold text-tinta-2">
                Quitar
              </motion.button>
            )}
          </>
        ) : (
          <>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              transition={activa.muelle}
              onClick={() => poner(p.id)}
              className="inline-flex h-11 items-center rounded-full bg-acento px-5 text-[15px] font-semibold text-acento-tinta"
            >
              Ponerla
            </motion.button>
            {/* «Probar 10 s» se vuelve, en su sitio, la cuenta atrás con su hilo dentro; tocarla corta la prueba. */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              transition={activa.muelle}
              onClick={() => (probando ? volver() : probar(p.id))}
              aria-label={probando ? `Probando ${p.nombre}, quedan ${prueba?.quedan ?? 0} segundos. Toca para dejar de probarla` : undefined}
              className="relative inline-flex h-11 items-center overflow-hidden rounded-full bg-superficie-2 px-5 text-[15px] font-semibold"
            >
              {probando && prueba ? (
                <>
                  <span aria-hidden="true">
                    Probando · <NumberFlow value={prueba.quedan} /> s
                  </span>
                  <motion.span
                    aria-hidden="true"
                    className="hilo absolute inset-x-0 bottom-0"
                    initial={{ scaleX: prueba.quedan / 10 }}
                    animate={{ scaleX: 0 }}
                    transition={{ duration: prueba.quedan, ease: "linear" }}
                  />
                </>
              ) : (
                "Probar 10 s"
              )}
            </motion.button>
          </>
        )}
      </div>
    </li>
  )
}

/** «Plantillas»: cuatro caras de verdad. Se prueban diez segundos sobre la Tienda entera o se quedan puestas. */
export function Plantillas() {
  return (
    <main className="pagina mx-auto w-full max-w-[1240px]" style={{ paddingTop: "calc(var(--seguro-arriba) + var(--cabecera))", paddingBottom: "calc(var(--seguro-abajo) + 148px)" }}>
      <header className="sobre-arte">
        <h1 className="text-[46px] leading-none md:text-[72px]">Plantillas</h1>
        <p className="mt-3 max-w-[46ch] text-[17px] leading-[1.45] text-tinta-2 md:text-[19px]">
          Cuatro caras para la misma Tienda. Cambian el color, la letra, las esquinas, el aire, el gesto y el arte de fondo.
        </p>
      </header>
      <ul className="mt-8 grid gap-x-8 gap-y-12 md:mt-12 md:grid-cols-2">
        {PLANTILLAS.map((p) => (
          <Tarjeta key={p.id} p={p} />
        ))}
      </ul>
    </main>
  )
}
