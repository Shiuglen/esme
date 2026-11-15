import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AnimatePresence, motion, useMotionValueEvent, useScroll, useTransform, type Variants } from "motion/react"
import { ArrowUpRight, Check, ChevronLeft, Copy, KeyRound, LoaderCircle } from "lucide-react"

import {
  type Fila,
  TIPOS,
  autorDe,
  clavesDe,
  coleccion,
  descripcionEsDe,
  descripcionOriginalDe,
  fuenteEnLlano,
  hoy,
  nombreDe,
  ordenDe,
  origenDe,
  parecidas,
  tipoDe,
  tipoEnLlano,
  useCatalogo,
  viaDe,
} from "@/datos/catalogo"
import { APPS_DEL_DIA, LINEAS } from "@/datos/voz"
import { dominio, fechaLarga, fraseCorta } from "@/lib/texto"
import { cn } from "@/lib/utils"
import { NOMBRE_VISTA, useNav } from "@/nav"
import { instala } from "@/components/CeldaCosa"
import { usePlantilla } from "@/plantillas/plantillas"
import { usePantallaAncha } from "@/hooks/usePantallaAncha"
import ActionSwap, { type ActionSwapState } from "@/components/arc/action-swap"
import { writeClipboard } from "@/components/arc/use-copy-feedback"
import { IconoCosa } from "@/components/IconoCosa"

const TITULO = "text-[22px] leading-7 md:text-[26px] md:leading-8"

const entra: Variants = {
  fuera: { opacity: 0, y: 14, transition: { duration: 0.16 } },
  dentro: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 32, delay: 0.08 } },
}
const aparece: Variants = {
  fuera: { opacity: 0, transition: { duration: 0.18 } },
  dentro: { opacity: 1, transition: { duration: 0.22 } },
}

type Paso = "obtener" | "copiada" | "otra"
const PASOS: ActionSwapState[] = [
  { id: "obtener", label: "Obtener", tone: "accent" },
  { id: "copiada", label: "Copiada", icon: <Check size={16} strokeWidth={2.4} />, tone: "success", holdFor: 2600 },
  { id: "otra", label: "Copiar otra vez", icon: <Copy size={15} strokeWidth={1.9} />, tone: "quiet" },
]

/** Qué hace la orden cuando la lanzas. No se dice más de lo que la orden deja ver. */
function queHaceLaOrden(orden: string): string {
  if (/^claude plugin install/.test(orden)) return "Instala el paquete en Claude Code."
  if (/^claude mcp add/.test(orden)) return "Añade el conector a Claude Code."
  return "Es la orden que arranca el conector: la que se le da a la IA que lo va a usar."
}

interface Props {
  fila: Fila
  /** La orden ya se copió en el toque que abrió la ficha. */
  copiada?: boolean
  /** Se abrió pidiendo la orden, pero el navegador no dejó copiarla. */
  pedida?: boolean
}

/** La ficha de algo que no está instalado: el mismo esqueleto que la de lo instalado, con «Obtener». */
export function FichaCosa({ fila, copiada, pedida }: Props) {
  const nav = useNav()
  const { activa } = usePlantilla()
  const caja = useRef<HTMLDivElement>(null)
  const [condensada, setCondensada] = useState(false)
  const { scrollY } = useScroll({ container: caja })
  const velo = useTransform(scrollY, [8, 72], [0, 1])
  const titulo = useTransform(scrollY, [128, 184], [0, 1])
  const tituloY = useTransform(scrollY, [128, 184], [10, 0])
  useMotionValueEvent(scrollY, "change", (y) => setCondensada(y > 150))

  const id = fila[0]
  const nombre = nombreDe(fila)
  const autor = autorDe(fila)
  const orden = ordenDe(fila)
  const origen = origenDe(fila)
  const claves = useMemo(() => clavesDe(orden), [orden])
  const voz = APPS_DEL_DIA.find((a) => a.id === id)?.voz
  const enEspanol = voz ? voz.relato.join(" ") : LINEAS[id] || descripcionEsDe(fila) || undefined
  const descripcion = descripcionOriginalDe(fila)
  const frase = enEspanol ? fraseCorta(enEspanol, 120) : fraseCorta(descripcion, 120)
  const otras = useMemo(() => parecidas(fila), [fila])
  const col = hoy.colecciones.find((c) => c.filas.some((x) => x[0] === id))
  const ancha = usePantallaAncha()

  const [paso, setPaso] = useState<Paso>(copiada ? "copiada" : "obtener")
  const [aLaVista, setALaVista] = useState(!!copiada || !!pedida)
  const [fallo, setFallo] = useState(!!pedida && !copiada)

  useLayoutEffect(() => {
    caja.current?.scrollTo({ top: 0 })
    setPaso(copiada ? "copiada" : "obtener")
    setALaVista(!!copiada || !!pedida)
    setFallo(!!pedida && !copiada)
  }, [id, copiada, pedida])

  // Solo para las capturas de comprobación: ?ver=orden abre la ficha con la orden a la vista y la marca puesta.
  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get("ver") === "orden" && orden) {
        setALaVista(true)
        setPaso("copiada")
      }
    } catch {
      /* nada */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const boton = orden ? (
    <ActionSwap
      size={ancha ? "lg" : "md"}
      states={PASOS}
      value={paso}
      failureLabel="No se pudo copiar"
      onValueChange={(v) => setPaso(v === "obtener" ? "copiada" : (v as Paso))}
      onAction={(siguiente) => {
        if (siguiente.id === "otra") return
        setALaVista(true)
        return writeClipboard(orden).then(
          () => setFallo(false),
          (e) => {
            setFallo(true)
            throw e
          },
        )
      }}
    />
  ) : origen ? (
    <a
      href={origen}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-10 items-center gap-1.5 rounded-full bg-acento px-5 text-[15px] font-semibold text-acento-tinta md:h-[46px] md:px-6 md:text-[16px]"
    >
      Ver en su origen
      <ArrowUpRight className="size-[18px]" strokeWidth={2.2} />
    </a>
  ) : (
    <span className="inline-flex h-10 items-center rounded-full bg-superficie-2 px-4 text-[15px] font-medium text-tinta-2">Sin orden ni página de origen</span>
  )

  return (
    <motion.div className="fixed inset-0 z-20" initial="fuera" animate="dentro" exit="fuera" role="region" aria-label={`Ficha de ${nombre}`}>
      <motion.div variants={aparece} className="absolute inset-0 bg-fondo" />
      <motion.div ref={caja} layoutScroll data-caja-ficha="" className="sin-barra relative h-full overflow-x-hidden overflow-y-auto overscroll-contain">
        <motion.div variants={aparece} aria-hidden="true" className="ambiente-caja pointer-events-none absolute inset-x-0 top-0 h-[440px] overflow-hidden md:h-[540px]">
          <div className="ambiente absolute inset-0" />
        </motion.div>

        <div className="sticky top-0 z-30" style={{ paddingTop: "var(--seguro-arriba)" }}>
          <motion.div aria-hidden="true" style={{ opacity: velo }} className="vidrio-fondo absolute inset-0 border-b border-linea" />
          <div className="pagina relative mx-auto flex h-[52px] w-full max-w-[1080px] items-center">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              transition={activa.muelle}
              onClick={nav.cierra}
              className="relative z-10 -ml-2.5 inline-flex h-10 items-center gap-0.5 rounded-full px-2.5 text-[17px] font-medium text-acento hover:bg-acento-velo"
            >
              <ChevronLeft className="size-[22px]" strokeWidth={2.4} />
              {NOMBRE_VISTA[nav.vista]}
            </motion.button>
            <motion.div
              style={{ opacity: titulo, y: tituloY }}
              aria-hidden={!condensada}
              className="pointer-events-none absolute inset-x-0 flex items-center justify-center gap-2.5 px-[124px]"
            >
              <IconoCosa fila={fila} lado={30} />
              <span className="hidden min-w-0 truncate text-[16px] font-semibold min-[440px]:block">{nombre}</span>
            </motion.div>
          </div>
        </div>

        <div className="overflow-x-clip">
          <div className="pagina relative mx-auto w-full max-w-[1080px]" style={{ paddingBottom: "calc(var(--seguro-abajo) + 128px)" }}>
            {/* 1. Cabecera: el icono es el ancla. La marca de «copiada» se posa sobre él. */}
            <header className="flex items-start gap-4 pt-2 md:gap-8 md:pt-8">
              <div className="relative shrink-0" style={{ borderRadius: `calc(${ancha ? 176 : 116}px * var(--icono-r))`, boxShadow: "0 22px 44px -18px var(--sombra-icono)" }}>
                <IconoCosa key={id} fila={fila} lado={ancha ? 176 : 116} compartido />
                <AnimatePresence>
                  {paso === "copiada" && (
                    <motion.span
                      key="sello"
                      className="sello size-9 md:size-12"
                      initial={{ scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.6, opacity: 0, transition: { duration: 0.18 } }}
                      transition={{ type: "spring", stiffness: 520, damping: 22 }}
                    >
                      <Check className="size-5 md:size-7" strokeWidth={3} />
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
              <motion.div variants={entra} className="flex min-h-[116px] min-w-0 flex-1 flex-col md:min-h-[176px]">
                <h1 className="line-clamp-2 text-[29px] leading-[1.08] md:text-[52px] md:leading-[1.02]">{nombre}</h1>
                <p className="mt-1 truncate text-[15px] leading-5 text-tinta-2 md:mt-2 md:text-[19px] md:leading-6">{autor || "Sin autor declarado"}</p>
                <p className="mt-3 hidden max-w-[46ch] text-[19px] leading-[1.35] font-medium text-tinta md:block">{frase}</p>
                <div className="mt-auto flex items-center gap-3 pt-3">{boton}</div>
              </motion.div>
            </header>

            <motion.div variants={entra}>
              {/* 2. La orden, en el mismo sitio: nace bajo el icono al tocar «Obtener». */}
              <AnimatePresence initial={false}>
                {aLaVista && orden && (
                  <motion.div
                    key="orden"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={activa.muelle}
                    className="overflow-hidden"
                  >
                    <div className="pt-5">
                      <p className="rotulo mb-2">{fallo
                          ? "Tócala para seleccionarla y cópiala"
                          : instala(orden)
                            ? "Copiada. Pégala en tu terminal"
                            : "Copiada. Es la orden de arranque: va en la configuración de tu IA"}</p>
                      <pre className="orden m-0 whitespace-pre-wrap" tabIndex={0} aria-label={instala(orden) ? "Orden de instalación" : "Orden de arranque"}>
                        {orden}
                      </pre>
                      <p className="mt-2 text-[13.5px] leading-[19px] text-tinta-2">
                        {queHaceLaOrden(orden)} La Tienda no instala nada: la orden la lanzas tú.
                        {claves.length > 0 && " Antes, cambia lo que va entre ángulos por tu clave."}
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <p className="mt-5 text-[19px] leading-[1.32] font-medium tracking-[-0.01em] text-tinta md:hidden">{frase}</p>

              {/* 3. Franja de datos */}
              <dl className="sin-barra sangra mt-7 flex overflow-x-auto border-y border-linea py-4 md:mt-10">
                <Dato rotulo="Tipo" pie={fuenteEnLlano(fila[6])}>
                  {tipoEnLlano(tipoDe(fila))}
                </Dato>
                <Raya />
                <Dato rotulo="Se obtiene" pie={orden ? "con una orden" : origen ? "desde su página" : "sin datos"}>
                  {viaDe(fila) || (orden ? "Orden" : "A mano")}
                </Dato>
                {orden && (
                  <>
                    <Raya />
                    <Dato rotulo="Te pide" pie={claves.length === 1 ? "clave tuya" : claves.length ? "claves tuyas" : "ninguna clave"}>
                      {claves.length || "Nada"}
                    </Dato>
                  </>
                )}
                {col && (
                  <>
                    <Raya />
                    <Dato rotulo="Colección" pie={`${col.total} en el catálogo`}>
                      <span className="max-w-[150px] truncate text-[17px]">{col.titulo}</span>
                    </Dato>
                  </>
                )}
              </dl>

              <div className="grid gap-x-16 lg:grid-cols-[minmax(0,1fr)_400px]">
                <div>
                  <Seccion titulo="Qué hace">
                    {enEspanol && <p className="max-w-[62ch] text-[17px] leading-[1.5]">{enEspanol}</p>}
                    {descripcion ? (
                      <p lang="en" className={cn("max-w-[62ch] leading-[1.5]", enEspanol ? "mt-3 text-[15px] text-tinta-2" : "text-[17px]")}>
                        {enEspanol && <span lang="es">En palabras de su autor: </span>}
                        {descripcion}
                      </p>
                    ) : (
                      !enEspanol && <p className="text-[17px] text-tinta-2">Su fuente no trae descripción.</p>
                    )}
                  </Seccion>

                  {claves.length > 0 && (
                    <Seccion titulo="Qué te pide">
                      <ul className="grid gap-2.5">
                        {claves.map((c) => (
                          <li key={c} className="flex items-center gap-3">
                            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-superficie-2 text-tinta-2">
                              <KeyRound className="size-[18px]" strokeWidth={1.8} />
                            </span>
                            <span className="min-w-0">
                              <span className="mono-fino block truncate text-[14px] leading-5">{c}</span>
                              <span className="block text-[13.5px] leading-[18px] text-tinta-2">La pones tú. Aquí nunca hay un valor.</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </Seccion>
                  )}
                </div>

                <Seccion titulo="De dónde sale">
                  <dl>
                    <Linea rotulo="Identificador">
                      <span className="mono-fino text-[13.5px] break-all">{fila[2]}</span>
                    </Linea>
                    {autor && <Linea rotulo="Lo firma">{autor}</Linea>}
                    <Linea rotulo="Fuente">{fuenteEnLlano(fila[6])}</Linea>
                    {origen && (
                      <Linea rotulo="Origen">
                        <a href={origen} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 rounded text-acento underline-offset-4 hover:underline">
                          <span className="truncate">{dominio(origen)}</span>
                          <ArrowUpRight className="size-4 shrink-0" />
                        </a>
                      </Linea>
                    )}
                    <Linea rotulo="Catálogo leído">{fechaLarga(hoy.generado.replace("Z", ""))} UTC</Linea>
                  </dl>
                </Seccion>
              </div>

              {/* Más para saltar */}
              {otras.length > 0 && (
                <Seccion titulo={col ? `También en ${coleccion(col.clave)?.titulo ?? "su colección"}` : `Más de lo destacado en ${TIPOS.find((t) => t.tipo === tipoDe(fila))?.varios ?? "el catálogo"}`}>
                  <ul className="sin-barra sangra flex gap-4 overflow-x-auto pb-2">
                    {otras.map((o) => (
                      <li key={o[0]} className="w-[92px] shrink-0 md:w-[112px]">
                        <motion.button type="button" whileTap={{ scale: 0.95 }} transition={activa.muelle} onClick={() => nav.abreCosa(o)} className="block w-full text-left">
                          <IconoCosa fila={o} lado={ancha ? 112 : 92} />
                          <span className="mt-2 line-clamp-2 text-[13.5px] leading-[18px] font-medium">{nombreDe(o)}</span>
                        </motion.button>
                      </li>
                    ))}
                  </ul>
                </Seccion>
              )}

              <p className="mt-12 max-w-[70ch] text-[13px] leading-[18px] text-tinta-2">
                Nombre, descripción, firma y orden son los de su fuente. La Tienda no añade valoraciones, precios ni cifras de uso, porque el catálogo no las trae.
              </p>
            </motion.div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  )
}

/** Mientras llega del catálogo una ficha que no está en lo destacado. */
export function FichaBuscando({ id }: { id: string }) {
  const nav = useNav()
  const { estado } = useCatalogo()
  const acabo = estado === "completo" || estado === "fallo"
  return (
    <motion.div className="fixed inset-0 z-20 grid place-items-center bg-fondo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} role="region" aria-label="Ficha">
      <div className="pagina max-w-[420px] text-center">
        {!acabo && <LoaderCircle className="mx-auto mb-4 size-7 animate-spin text-tinta-3" />}
        <p className="text-[19px] font-semibold">{acabo ? "No está en el catálogo" : "Buscándola en el catálogo"}</p>
        <p className="mono-fino mt-2 text-[13px] break-all text-tinta-2">{id}</p>
        {estado === "fallo" && <p className="mt-2 text-[15px] text-tinta-2">No se pudo traer el catálogo entero.</p>}
        <button type="button" onClick={nav.cierra} className="mt-6 inline-flex h-10 items-center rounded-full bg-superficie-2 px-5 text-[15px] font-semibold">
          Volver
        </button>
      </div>
    </motion.div>
  )
}

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="mt-11 md:mt-14">
      <h2 className={cn(TITULO, "mb-4")}>{titulo}</h2>
      {children}
    </section>
  )
}
function Raya() {
  return <span aria-hidden="true" className="my-1 w-px shrink-0 bg-linea" />
}
function Dato({ rotulo, children, pie }: { rotulo: string; children: ReactNode; pie: string }) {
  return (
    <div className="flex min-w-[112px] shrink-0 flex-col items-center px-2 text-center md:flex-1 md:px-3">
      <dt className="text-[11px] leading-4 font-semibold tracking-[0.06em] text-tinta-3 uppercase">{rotulo}</dt>
      <dd className="tit mt-1 flex h-8 items-center text-[22px] leading-8 text-tinta">{children}</dd>
      <dd className="mt-0.5 text-[12.5px] leading-[18px] whitespace-nowrap text-tinta-2 md:text-[13px]">{pie}</dd>
    </div>
  )
}
function Linea({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-linea py-3 last:border-b-0">
      <dt className="shrink-0 text-[15px] leading-6 text-tinta-2">{rotulo}</dt>
      <dd className="min-w-0 text-right text-[15px] leading-6 font-medium break-words">{children}</dd>
    </div>
  )
}
