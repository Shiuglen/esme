import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { motion, useMotionValueEvent, useScroll, useTransform, type Variants } from "motion/react"
import NumberFlow from "@number-flow/react"
import {
  ArrowUpRight,
  Bot,
  Cable,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  FileText,
  FlaskConical,
  Globe,
  Plus,
  SquareSlash,
  SquareTerminal,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react"

import { type App, type Capacidad, ambienteDe, capacidadesDe, generado, masApps, tinteDe } from "@/datos/datos"
import { dominio, fechaCorta, fechaLarga, fraseCorta, legible, limpiaLeeme, plural, usosEnLlano } from "@/lib/texto"
import { cn } from "@/lib/utils"
import { IconoApp } from "@/components/IconoApp"
import { useAvance } from "@/hooks/useAvance"
import { useMedia, usePantallaAncha } from "@/hooks/usePantallaAncha"
import { Hoja, type ContenidoHoja } from "@/components/Hoja"
import GlareAvance from "@/components/reactbits/GlareAvance"
import { Button } from "@/components/ui/button"
import { Carousel, type CarouselApi, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

const BotonVivo = motion.create(Button)

const MUELLE = { type: "spring", stiffness: 420, damping: 30 } as const
const TITULO = "text-[22px] leading-7 font-semibold tracking-[-0.02em] md:text-[26px] md:leading-8"

/* El texto entra un instante después: el icono que viaja desde la lista aterriza antes de que aparezca la frase. */
const entra: Variants = {
  fuera: { opacity: 0, y: 14, transition: { duration: 0.16 } },
  dentro: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 32, delay: 0.08 } },
}
const aparece: Variants = {
  fuera: { opacity: 0, transition: { duration: 0.18 } },
  dentro: { opacity: 1, transition: { duration: 0.22 } },
}

interface Props {
  app: App
  /** El icono de la cabecera viaja desde la lista (y vuelve a ella). */
  viaLista: boolean
  onVolver: () => void
  onAbrir: (id: string) => void
  /** A qué pestaña se vuelve. */
  rotuloVolver?: string
}

/** «Instalada» es un estado, no un botón: desde aquí no hay nada que abrir. */
function Instalada({ pequena }: { pequena?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-acento-velo font-semibold text-acento",
        pequena ? "h-8 px-3 text-[14px]" : "h-9 px-3.5 text-[15px] md:h-11 md:px-5 md:text-[17px]",
      )}
    >
      <Check className={pequena ? "size-4" : "size-[18px]"} strokeWidth={2.6} />
      Instalada
    </span>
  )
}

export function Ficha({ app, viaLista, onVolver, onAbrir, rotuloVolver = "Tuyo" }: Props) {
  const caja = useRef<HTMLDivElement>(null)
  const [condensada, setCondensada] = useState(false)
  const [hoja, setHoja] = useState<ContenidoHoja | null>(null)

  const { scrollY } = useScroll({ container: caja })
  const velo = useTransform(scrollY, [8, 72], [0, 1])
  const titulo = useTransform(scrollY, [128, 184], [0, 1])
  const tituloY = useTransform(scrollY, [128, 184], [10, 0])
  useMotionValueEvent(scrollY, "change", (y) => setCondensada(y > 150))

  useLayoutEffect(() => {
    caja.current?.scrollTo({ top: 0 })
    setHoja(null)
  }, [app.id])

  const capacidades = useMemo(() => capacidadesDe(app), [app])
  const otras = useMemo(() => masApps(app), [app])
  const frase = fraseCorta(app.d_es || app.linea)
  const ambiente = ambienteDe(app)
  const ancha = usePantallaAncha()
  const dosColumnas = useMedia("(min-width: 1024px)")

  // Solo para las capturas de comprobación: ?ver=barra | hoja | todas abre la ficha en ese estado.
  useEffect(() => {
    let ver: string | null = null
    try {
      ver = new URLSearchParams(window.location.search).get("ver")
    } catch {
      return
    }
    if (ver === "barra") caja.current?.scrollTo({ top: 560 })
    if (ver === "hoja" && capacidades[0]) setHoja({ tipo: "capacidad", c: capacidades[0] })
    if (ver === "todas" && capacidades.length) setHoja({ tipo: "todas", capacidades })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <motion.div
      className="fixed inset-0 z-20"
      initial="fuera"
      animate="dentro"
      exit="fuera"
      role="region"
      aria-label={`Ficha de ${app.nombre}`}
    >
      <motion.div variants={aparece} className="absolute inset-0 bg-fondo" />

      <motion.div ref={caja} layoutScroll data-caja-ficha="" className="sin-barra relative h-full overflow-x-hidden overflow-y-auto overscroll-contain">
        {/* La cabecera toma el color del icono: sus propios colores, muy ampliados y difuminados, sobre las manchas del matiz. */}
        <motion.div
          variants={aparece}
          aria-hidden="true"
          className="ambiente-caja pointer-events-none absolute inset-x-0 top-0 h-[440px] overflow-hidden md:h-[540px]"
        >
          <div className="ambiente absolute inset-0" />
          {ambiente && (
            <>
              <img src={ambiente.claro} alt="" draggable={false} className="ambiente-foto ambiente-foto-claro" />
              <img src={ambiente.oscuro} alt="" draggable={false} className="ambiente-foto ambiente-foto-oscuro" />
            </>
          )}
        </motion.div>

        {/* Barra superior: al desplazar se condensa con el icono, el nombre y el estado. */}
        <div className="sticky top-0 z-30" style={{ paddingTop: "var(--seguro-arriba)" }}>
          <motion.div
            aria-hidden="true"
            style={{ opacity: velo }}
            className="vidrio-fondo absolute inset-0 border-b border-linea"
          />
          <div className="pagina relative mx-auto flex h-[52px] w-full max-w-[1080px] items-center">
            <BotonVivo
              variant="ghost"
              whileTap={{ scale: 0.94 }}
              transition={MUELLE}
              onClick={onVolver}
              className="relative z-10 -ml-2.5 h-10 gap-0.5 rounded-full px-2.5 text-[17px] font-medium text-acento hover:bg-acento-velo"
            >
              <ChevronLeft className="size-[22px]" strokeWidth={2.4} />
              {rotuloVolver}
            </BotonVivo>
            <motion.div
              style={{ opacity: titulo, y: tituloY }}
              aria-hidden={!condensada}
              className="pointer-events-none absolute inset-x-0 flex items-center justify-center gap-2.5 px-[124px]"
            >
              <IconoApp app={app} lado={30} />
              <span className="hidden min-w-0 truncate text-[16px] font-semibold min-[440px]:block">{app.nombre}</span>
            </motion.div>
            <motion.div style={{ opacity: titulo, y: tituloY }} aria-hidden={!condensada} className="ml-auto">
              <Instalada pequena />
            </motion.div>
          </div>
        </div>

        {/* Los carruseles sangran hasta el borde de la pantalla; este envoltorio corta ahí, sin crear desplazamiento. */}
        <div className="overflow-x-clip">
        <div
          className="pagina relative mx-auto w-full max-w-[1080px]"
          style={{ paddingBottom: "calc(var(--seguro-abajo) + 128px)" }}
        >
          {/* 1. Cabecera */}
          <header className="flex items-start gap-4 pt-2 md:gap-8 md:pt-8">
            <div
              className="shrink-0 rounded-[26px] md:rounded-[40px]"
              style={{ boxShadow: "0 22px 44px -18px var(--sombra-icono)" }}
            >
              <IconoApp key={app.id} app={app} lado={ancha ? 176 : 116} compartido={viaLista} />
            </div>
            <motion.div variants={entra} className="flex min-h-[116px] min-w-0 flex-1 flex-col md:min-h-[176px]">
              <h1 className="line-clamp-2 text-[29px] leading-[1.08] font-semibold tracking-[-0.028em] md:text-[52px] md:leading-[1.02] md:tracking-[-0.035em]">
                {app.nombre}
              </h1>
              <p className="mt-1 truncate text-[15px] leading-5 text-tinta-2 md:mt-2 md:text-[19px] md:leading-6">
                {app.autor ?? "Sin autor declarado"}
              </p>
              <p className="mt-3 hidden max-w-[46ch] text-[19px] leading-[1.35] font-medium text-tinta md:block">{frase}</p>
              <div className="mt-auto flex items-center gap-3 pt-3">
                <Instalada />
              </div>
            </motion.div>
          </header>

          <motion.div variants={entra}>
            <p className="mt-5 text-[19px] leading-[1.32] font-medium tracking-[-0.01em] text-tinta md:hidden">{frase}</p>

            {/* 2. Franja de datos */}
            <FranjaDatos app={app} />

            {/* 3. Cuándo entra en acción */}
            <Capacidades key={`capacidades-${app.id}`} app={app} capacidades={capacidades} onHoja={setHoja} />

            {/* 4 a 8: en el móvil, en el orden de la ficha; en pantalla ancha, a dos columnas. */}
            {dosColumnas ? (
              <div className="grid grid-cols-[minmax(0,1fr)_400px] gap-x-16">
                <div>
                  <QueHace key={`que-hace-${app.id}`} app={app} frase={frase} />
                  <Novedades app={app} />
                  <Probar />
                </div>
                <div>
                  <QueToca app={app} />
                  <DeDonde app={app} />
                </div>
              </div>
            ) : (
              <>
                <QueHace key={`que-hace-${app.id}`} app={app} frase={frase} />
                <QueToca app={app} />
                <DeDonde app={app} />
                <Novedades app={app} />
                <Probar />
              </>
            )}

            {/* 9. Más apps */}
            <MasApps key={`mas-apps-${app.id}`} otras={otras} lado={ancha ? 112 : 92} onAbrir={onAbrir} />

            <p className="mt-12 text-[13px] leading-[18px] text-tinta-2">
              Todo sale de lo que tienes instalado. Leído el {fechaLarga(generado)}.
            </p>
          </motion.div>
        </div>
        </div>
      </motion.div>

      <Hoja app={app} contenido={hoja} onCambiar={setHoja} onCerrar={() => setHoja(null)} />
    </motion.div>
  )
}

/* ───────────────────────── piezas ───────────────────────── */

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="mt-11 md:mt-14">
      <h2 className={cn(TITULO, "mb-4")}>{titulo}</h2>
      {children}
    </section>
  )
}

function Dato({ rotulo, children, pie }: { rotulo: string; children: ReactNode; pie: string }) {
  return (
    <div className="flex w-[110px] shrink-0 flex-col items-center px-1.5 text-center md:w-auto md:flex-1 md:px-3">
      <dt className="text-[11px] leading-4 font-semibold tracking-[0.06em] text-tinta-3 uppercase">{rotulo}</dt>
      <dd className="mt-1 flex h-8 items-center text-[23px] leading-8 font-semibold tracking-[-0.02em] text-tinta">
        {children}
      </dd>
      <dd className="mt-0.5 text-[12.5px] leading-[18px] whitespace-nowrap text-tinta-2 md:text-[13px]">{pie}</dd>
    </div>
  )
}

function queTrae(app: App): { n: number; uno: string; varios: string } {
  if (app.skills.length) return { n: app.skills.length, uno: "capacidad", varios: "capacidades" }
  if (app.agentes.length) return { n: app.agentes.length, uno: "agente", varios: "agentes" }
  if (app.ordenes.length) return { n: app.ordenes.length, uno: "orden", varios: "órdenes" }
  if (app.servidores.length) return { n: app.servidores.length, uno: "conexión", varios: "conexiones" }
  return { n: 0, uno: "capacidad", varios: "capacidades" }
}

/** La franja abre por lo que tiene valor: una cifra. El examen, que hoy no existe en ninguna app, cierra la fila. */
function FranjaDatos({ app }: { app: App }) {
  const trae = queTrae(app)
  const piezas: Record<string, ReactNode> = {
    uso: (
      <Dato rotulo="Uso" pie={app.usos > 0 ? plural(app.usos, "uso", "usos") : "Sin estrenar"}>
        {app.usos > 0 ? <NumberFlow value={app.usos} locales="es-ES" /> : <CircleDashed className="size-6 text-tinta-3" />}
      </Dato>
    ),
    trae: (
      <Dato rotulo="Trae" pie={plural(trae.n, trae.uno, trae.varios)}>
        <NumberFlow value={trae.n} locales="es-ES" />
      </Dato>
    ),
    peso: (
      <Dato rotulo="Peso" pie="fichas por sesión">
        <NumberFlow value={app.peso} prefix="≈ " locales="es-ES" format={{ useGrouping: "always" }} />
      </Dato>
    ),
    version: (
      <Dato rotulo="Versión" pie={app.version ? (app.licencia ?? "instalada") : "Sin declarar"}>
        {app.version ? <span className="max-w-[8ch] truncate">{app.version}</span> : <CircleDashed className="size-6 text-tinta-3" />}
      </Dato>
    ),
    examen: (
      <Dato rotulo="Examen" pie="Sin examen todavía">
        <FlaskConical className="size-6 text-tinta-3" />
      </Dato>
    ),
  }
  const orden = app.usos > 0 ? ["uso", "trae", "peso", "version", "examen"] : ["trae", "peso", "version", "uso", "examen"]
  return (
    <div className="sangra sin-barra mt-6 overflow-x-auto md:mt-10">
      <dl className="flex min-w-max border-y border-linea py-3.5 md:min-w-0 md:py-5">
        {orden.map((clave, i) => (
          <Fragment key={clave}>
            {i > 0 && <div aria-hidden="true" className="my-auto h-9 w-px shrink-0 bg-linea" />}
            {piezas[clave]}
          </Fragment>
        ))}
      </dl>
    </div>
  )
}

/* 3 ─ Capacidades: lo que sustituye a las capturas de pantalla.
   Un solo material para todas (el matiz principal del icono, de claro a profundo); entre tarjetas solo cambia
   la luminosidad. La vida la da el dedo: el carrusel dice dónde está cada tarjeta (useAvance) y con eso
   se escalan, se desplaza su fondo en paralaje y el brillo las recorre. */

function TarjetaCapacidad({
  c,
  paso,
  amplia,
  sinTitulo,
  onAbrir,
}: {
  c: Capacidad
  /** 0, 1 o 2: un escalón de luminosidad dentro del mismo matiz. */
  paso: number
  amplia?: boolean
  /** La única capacidad se llama como la app: el nombre no se repite. */
  sinTitulo?: boolean
  onAbrir: () => void
}) {
  const usada = c.u > 0
  return (
    <div className="tarjeta-escala h-full">
      <motion.button
        type="button"
        onClick={onAbrir}
        whileTap={{ scale: 0.97 }}
        transition={MUELLE}
        aria-label={`${legible(c.n)}. ${usosEnLlano(c.u)}. Ver el detalle`}
        className={cn("campo relative block h-full w-full overflow-hidden rounded-[28px] text-left", amplia && "campo-quieta")}
        style={{ "--paso": paso } as CSSProperties}
      >
        <span aria-hidden="true" className="tarjeta-fondo absolute inset-0" />
        {!amplia && <GlareAvance />}
        <span className={cn("tarjeta-texto relative z-[3] flex flex-col p-5", amplia ? "min-h-[216px] md:min-h-[248px] md:p-8" : "h-[252px]")}>
          {!sinTitulo && (
            <span className="truncate text-[13px] leading-4 font-semibold tracking-[0.045em] uppercase">{legible(c.n)}</span>
          )}
          <span
            className={cn(
              "font-semibold tracking-[-0.022em] break-words",
              !sinTitulo && "mt-2.5",
              amplia ? "max-w-[30ch] text-[25px] leading-[1.18] md:text-[34px] md:leading-[1.12]" : "line-clamp-5 text-[21px] leading-[1.2]",
            )}
          >
            {c.d ? fraseCorta(c.d, amplia ? 150 : 92) : "Su autor no la describe."}
          </span>
          <span className="mt-auto flex items-end justify-between gap-3 pt-5">
            {usada ? (
              <span className="flex min-w-0 items-baseline gap-2">
                <NumberFlow value={c.u} locales="es-ES" className="text-[44px] leading-none font-semibold tracking-[-0.04em]" />
                <span className="campo-2 truncate text-[14px] leading-5">
                  {plural(c.u, "uso", "usos")}
                  {c.ult ? ` · último el ${fechaCorta(c.ult)}` : ""}
                </span>
              </span>
            ) : (
              <span className="campo-2 text-[14px] leading-8 font-medium">Sin estrenar</span>
            )}
            <span aria-hidden="true" className="tarjeta-mas grid size-8 shrink-0 place-items-center rounded-full">
              <Plus className="size-[18px]" strokeWidth={2.2} />
            </span>
          </span>
        </span>
      </motion.button>
    </div>
  )
}

const TOPE_CARRUSEL = 10
const llano = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "")

function Capacidades({
  app,
  capacidades,
  onHoja,
}: {
  app: App
  capacidades: Capacidad[]
  onHoja: (h: ContenidoHoja) => void
}) {
  const [api, setApi] = useState<CarouselApi>()
  useAvance(api)

  const extras: { icono: LucideIcon; n: number; titulo: string; pie: string; hoja: ContenidoHoja }[] = []
  if (app.agentes.length)
    extras.push({
      icono: Bot,
      n: app.agentes.length,
      titulo: `${app.agentes.length} ${plural(app.agentes.length, "agente", "agentes")}`,
      pie: "Ayudantes para partes del trabajo",
      hoja: { tipo: "lista", titulo: "Agentes", pie: "Ayudantes a los que pasa partes del trabajo.", filas: app.agentes },
    })
  if (app.ordenes.length)
    extras.push({
      icono: SquareSlash,
      n: app.ordenes.length,
      titulo: `${app.ordenes.length} ${plural(app.ordenes.length, "orden", "órdenes")}`,
      pie: "Las escribes tú para ponerla en marcha",
      hoja: {
        tipo: "lista",
        titulo: "Órdenes",
        pie: "Las escribes tú para ponerla en marcha.",
        filas: app.ordenes.map((o) => ({ n: `/${o}`, d: "" })),
      },
    })
  if (app.servidores.length)
    extras.push({
      icono: Cable,
      n: app.servidores.length,
      titulo: `${app.servidores.length} ${plural(app.servidores.length, "conexión", "conexiones")}`,
      pie: "Servicios de fuera con los que habla",
      hoja: {
        tipo: "lista",
        titulo: "Conexiones",
        pie: "Servicios de fuera con los que habla.",
        filas: app.servidores.map((s) => ({ n: s, d: "" })),
      },
    })

  // Todas las tarjetas toman el matiz principal del icono; --hx y --cx bajan desde la sección.
  const tinte = tinteDe(app)
  const enCarrusel = capacidades.slice(0, TOPE_CARRUSEL)
  const sobran = capacidades.length - enCarrusel.length
  const unica = capacidades.length === 1 ? capacidades[0] : null
  const mismoNombre = unica !== null && (llano(unica.n) === llano(app.id) || llano(unica.n) === llano(app.nombre))

  return (
    <section className="mt-11 md:mt-14" style={{ "--hx": tinte.h, "--cx": tinte.c } as CSSProperties}>
      {capacidades.length === 0 ? (
        <>
          <h2 className={cn(TITULO, "mb-4")}>Cuándo entra en acción</h2>
          <p className="max-w-[60ch] text-[17px] leading-[1.5] text-tinta-2">
            No trae capacidades que entren solas. {extras.length ? "Lo que trae está aquí debajo." : ""}
          </p>
        </>
      ) : unica ? (
        <>
          <h2 className={cn(TITULO, "mb-4")}>Cuándo entra en acción</h2>
          <TarjetaCapacidad amplia sinTitulo={mismoNombre} c={unica} paso={0} onAbrir={() => onHoja({ tipo: "capacidad", c: unica })} />
        </>
      ) : (
        <Carousel setApi={setApi} opts={{ align: "start", dragFree: true, containScroll: "trimSnaps" }} className="sangra">
          <div className="mb-4 flex items-baseline justify-between gap-4">
            <h2 className={TITULO}>Cuándo entra en acción</h2>
            <div className="flex shrink-0 items-baseline gap-4">
              {capacidades.length > 3 && (
                <button
                  type="button"
                  onClick={() => onHoja({ tipo: "todas", capacidades })}
                  className="relative rounded text-[15px] font-medium text-acento after:absolute after:-inset-3"
                >
                  Ver las {capacidades.length}
                </button>
              )}
              <div className="hidden items-center gap-2 self-center md:flex">
                <CarouselPrevious variant="secondary" className="static size-9 translate-y-0 border-0 shadow-none" />
                <CarouselNext variant="secondary" className="static size-9 translate-y-0 border-0 shadow-none" />
              </div>
            </div>
          </div>
          <CarouselContent viewportClassName="overflow-visible" className="-ml-3">
            {enCarrusel.map((c, i) => (
              <CarouselItem key={c.n} className="basis-[82%] pl-3 min-[520px]:basis-[316px]">
                <TarjetaCapacidad c={c} paso={i % 3} onAbrir={() => onHoja({ tipo: "capacidad", c })} />
              </CarouselItem>
            ))}
            {sobran > 0 && (
              <CarouselItem className="basis-[62%] pl-3 min-[520px]:basis-[240px]">
                <div className="tarjeta-escala h-full">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    transition={MUELLE}
                    onClick={() => onHoja({ tipo: "todas", capacidades })}
                    className="flex h-[252px] w-full flex-col justify-end rounded-[28px] bg-superficie-2 p-5 text-left"
                  >
                    <span className="text-[44px] leading-none font-semibold tracking-[-0.04em]">+{sobran}</span>
                    <span className="mt-2 text-[15px] leading-5 text-tinta-2">Ver todas las capacidades</span>
                  </motion.button>
                </div>
              </CarouselItem>
            )}
          </CarouselContent>
        </Carousel>
      )}

      {extras.length > 0 && (
        <ul className="mt-5 overflow-hidden rounded-[22px] bg-superficie md:max-w-[520px]">
          {extras.map((e, i) => (
            <li key={e.titulo}>
              <button
                type="button"
                onClick={() => onHoja(e.hoja)}
                className="flex w-full items-center gap-3.5 py-0 pr-4 pl-4 text-left transition-colors active:bg-superficie-2"
              >
                <e.icono className="size-[22px] shrink-0 text-acento" strokeWidth={1.9} />
                <span className={cn("flex min-w-0 flex-1 items-center gap-3 py-3.5", i > 0 && "border-t border-linea")}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[17px] leading-6 font-medium">{e.titulo}</span>
                    <span className="block truncate text-[14px] leading-5 text-tinta-2">{e.pie}</span>
                  </span>
                  <ChevronRight className="size-[18px] shrink-0 text-tinta-3" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/* 4 ─ Qué hace. La frase de la cabecera no se repite: aquí va lo que sigue. */

function restoDe(descripcion: string, frase: string): string {
  if (frase.endsWith("…") || !descripcion.startsWith(frase)) return descripcion
  const r = descripcion.slice(frase.length).replace(/^[\s:;,.—–-]+/, "").trim()
  return r ? r.charAt(0).toUpperCase() + r.slice(1) : ""
}

function QueHace({ app, frase }: { app: App; frase: string }) {
  const [abierto, setAbierto] = useState(false)
  const leeme = useMemo(() => (app.leeme ? limpiaLeeme(app.leeme, app.id) : ""), [app])
  const texto = useMemo(() => restoDe(app.d_es || app.descripcion, frase), [app, frase])
  const original = app.d_es && app.descripcion !== app.d_es ? app.descripcion : ""
  const hayLeeme = leeme.length > 40
  if (!texto && !hayLeeme && !original) return null
  const mas = <CollapsibleTrigger className="rounded font-semibold text-acento">más</CollapsibleTrigger>
  return (
    <Seccion titulo="Qué hace">
      <Collapsible open={abierto} onOpenChange={setAbierto}>
        {!texto && <p className="mb-1.5 text-[13px] leading-[18px] font-semibold text-tinta-2">Del léeme del paquete</p>}
        {texto ? (
          <p className="max-w-[64ch] text-[17px] leading-[1.5] break-words">
            {texto}
            {hayLeeme && !abierto && <> {mas}</>}
          </p>
        ) : (
          !abierto && (
            <p className="max-w-[64ch] text-[17px] leading-[1.5] break-words">
              {fraseCorta(leeme, 150)} {mas}
            </p>
          )
        )}
        {original && (
          <p lang="en" className="mt-3 max-w-[64ch] text-[15px] leading-[1.5] break-words text-tinta-2">
            <span lang="es">En palabras de su autor: </span>
            {original}
          </p>
        )}
        {hayLeeme && (
          <CollapsibleContent className="plegable overflow-hidden">
            {texto && <p className="mt-5 text-[13px] leading-[18px] font-semibold text-tinta-2">Del léeme del paquete</p>}
            <p className={cn("max-w-[64ch] break-words", texto ? "mt-1.5 text-[16px] leading-[1.5] text-tinta-2" : "text-[17px] leading-[1.5]")}>
              {leeme}
            </p>
            <CollapsibleTrigger className="mt-2 rounded text-[17px] font-semibold text-acento">menos</CollapsibleTrigger>
          </CollapsibleContent>
        )}
      </Collapsible>
    </Seccion>
  )
}

/* 5 ─ Qué puede tocar: etiquetas al estilo de las de privacidad. */

const ICONO_TOCA: Record<string, LucideIcon> = {
  programas: SquareTerminal,
  hooks: Zap,
  servicios: Globe,
  herramientas: Wrench,
  solo_texto: FileText,
}

function QueToca({ app }: { app: App }) {
  return (
    <Seccion titulo="Qué puede tocar">
      {app.toca.length === 0 ? (
        <p className="text-[17px] leading-[1.5] text-tinta-2">No declara nada.</p>
      ) : (
        <ul className="overflow-hidden rounded-[22px] bg-superficie">
          {app.toca.map((t, i) => {
            const Icono = ICONO_TOCA[t.clave] ?? FileText
            return (
              <li key={t.clave + i} className="flex gap-3.5 pl-4">
                <span className="mt-4 grid size-10 shrink-0 place-items-center rounded-full bg-acento-velo text-acento">
                  <Icono className="size-5" strokeWidth={1.9} />
                </span>
                <div className={cn("min-w-0 flex-1 py-4 pr-4", i > 0 && "border-t border-linea")}>
                  <p className="text-[17px] leading-[1.3] font-semibold">{t.texto}</p>
                  {t.detalle && <p className="mt-1 line-clamp-3 text-[14px] leading-5 break-words text-tinta-2">{t.detalle}</p>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Seccion>
  )
}

/* 6 ─ De dónde viene */

function Fila({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-linea py-3 last:border-b-0">
      <dt className="shrink-0 text-[15px] leading-6 text-tinta-2">{rotulo}</dt>
      <dd className="min-w-0 text-right text-[15px] leading-6 font-medium break-words">{children}</dd>
    </div>
  )
}

function Enlace({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex max-w-full items-center gap-1 rounded text-acento underline-offset-4 hover:underline"
    >
      <span className="truncate">{dominio(url)}</span>
      <ArrowUpRight className="size-4 shrink-0" />
    </a>
  )
}

function DeDonde({ app }: { app: App }) {
  const repoAparte = app.repositorio && app.repositorio !== app.web
  return (
    <Seccion titulo="De dónde viene">
      <dl>
        <Fila rotulo="Origen">{app.origen}</Fila>
        <Fila rotulo="Autor">{app.autor ?? <span className="font-normal text-tinta-2">No lo declara</span>}</Fila>
        <Fila rotulo="Licencia">{app.licencia ?? <span className="font-normal text-tinta-2">No la declara</span>}</Fila>
        <Fila rotulo="Versión">{app.version ?? <span className="font-normal text-tinta-2">No la declara</span>}</Fila>
        {app.web && (
          <Fila rotulo="Web">
            <Enlace url={app.web} />
          </Fila>
        )}
        {repoAparte && app.repositorio && (
          <Fila rotulo="Código">
            <Enlace url={app.repositorio} />
          </Fila>
        )}
        <Fila rotulo="Firma">
          <span className="font-normal text-tinta-2">Sin verificar todavía</span>
        </Fila>
      </dl>
    </Seccion>
  )
}

/* 7 ─ Novedades, solo si el paquete las trae escritas. */

function Novedades({ app }: { app: App }) {
  const n = app.novedades
  if (!n || !n.texto.trim()) return null
  const sinPublicar = /unreleased/i.test(n.version)
  return (
    <Seccion titulo="Novedades">
      <p className="text-[15px] leading-5 text-tinta-2">{sinPublicar ? "Cambios aún sin publicar" : `Versión ${n.version}`}</p>
      <p className="mt-2 max-w-[64ch] text-[17px] leading-[1.5] break-words">{n.texto}</p>
    </Seccion>
  )
}

/* 8 ─ Probar con una tarea tuya: llega pronto y no finge funcionar. */

function Probar() {
  return (
    <Seccion titulo="Probar con una tarea tuya">
      <div className="flex items-center gap-4 rounded-[22px] bg-superficie p-5">
        <p className="min-w-0 flex-1 text-[17px] leading-[1.4]">
          Le darás una tarea de las tuyas y verás qué hace con ella antes de fiarte.
        </p>
        <span className="inline-flex h-7 shrink-0 items-center rounded-full bg-superficie-2 px-3 text-[13px] font-semibold text-tinta-2">
          Llega pronto
        </span>
      </div>
    </Seccion>
  )
}

/* 9 ─ Más apps */

function MasApps({ otras, lado, onAbrir }: { otras: App[]; lado: number; onAbrir: (id: string) => void }) {
  if (!otras.length) return null
  return (
    <section className="mt-11 md:mt-14">
      <Carousel opts={{ align: "start", dragFree: true, containScroll: "trimSnaps" }} className="sangra">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className={TITULO}>Más apps</h2>
          <div className="hidden shrink-0 items-center gap-2 md:flex">
            <CarouselPrevious variant="secondary" className="static size-9 translate-y-0 border-0 shadow-none" />
            <CarouselNext variant="secondary" className="static size-9 translate-y-0 border-0 shadow-none" />
          </div>
        </div>
        <CarouselContent viewportClassName="overflow-visible" className="-ml-4">
          {otras.map((a) => (
            <CarouselItem key={a.id} className="basis-auto pl-4">
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                transition={MUELLE}
                onClick={() => onAbrir(a.id)}
                className="block rounded-[20px] text-left"
                style={{ width: lado }}
              >
                <IconoApp app={a} lado={lado} />
                <span className="mt-2 block truncate text-[13px] leading-[17px] font-semibold">{a.nombre}</span>
                <span className="mt-0.5 block truncate text-[12px] leading-4 text-tinta-2">{usosEnLlano(a.usos)}</span>
              </motion.button>
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
    </section>
  )
}
