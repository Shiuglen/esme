import { useMemo } from "react"
import { motion } from "motion/react"
import { ChevronRight } from "lucide-react"

import { type Fila, type Tipo, POR_TIPO, TIPOS, TOTAL, conImagen, destacadosDe, hoy } from "@/datos/catalogo"
import { miles, useNav } from "@/nav"
import { usePlantilla } from "@/plantillas/plantillas"
import { usePantallaAncha } from "@/hooks/usePantallaAncha"
import { CeldaCosa } from "@/components/CeldaCosa"
import { RejillaIconos } from "@/components/RejillaIconos"
import { Carousel, CarouselContent, CarouselItem } from "@/components/ui/carousel"

const POR_COLUMNA = 3

function baraja(texto: string): number {
  let h = 2166136261
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619)
  return h >>> 0
}

function Cabecera({ titulo, cuenta, onTodo }: { titulo: string; cuenta?: string; onTodo?: () => void }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-4">
      <h2 className="text-[22px] leading-7 md:text-[26px] md:leading-8">{titulo}</h2>
      {onTodo ? (
        <button type="button" onClick={onTodo} className="inline-flex shrink-0 items-center gap-0.5 rounded-full text-[15px] font-medium text-acento">
          {cuenta}
          <ChevronRight className="size-4" strokeWidth={2.4} />
        </button>
      ) : (
        cuenta && <span className="mono-fino shrink-0 text-[14px] text-tinta-2">{cuenta}</span>
      )}
    </div>
  )
}

/** Una lista como las del App Store: columnas de tres celdas que se deslizan de lado. */
function ListaTipo({ tipo, titulo, filas }: { tipo: Tipo; titulo: string; filas: Fila[] }) {
  const nav = useNav()
  const columnas = useMemo(() => {
    const c: Fila[][] = []
    for (let i = 0; i < filas.length; i += POR_COLUMNA) c.push(filas.slice(i, i + POR_COLUMNA))
    return c
  }, [filas])
  return (
    <section className="hueco">
      <Cabecera titulo={titulo} cuenta={`Ver los ${miles(POR_TIPO[tipo])}`} onTodo={() => nav.ir("buscar", { q: "", col: null, tipo })} />
      <Carousel opts={{ align: "start", dragFree: false, containScroll: "trimSnaps" }} className="sangra" aria-label={titulo}>
        <CarouselContent className="-ml-0 gap-6" viewportClassName="overflow-visible">
          {columnas.map((col, i) => (
            <CarouselItem key={i} className="basis-[88%] pl-0 md:basis-[46%] xl:basis-[31.5%]">
              {col.map((f, j) => (
                <CeldaCosa key={f[0]} fila={f} sinRaya={j === col.length - 1} />
              ))}
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
    </section>
  )
}

/** «Apps»: lo destacado, por tipo y por lo que quieres hacer. */
export function Apps() {
  const nav = useNav()
  const { activa } = usePlantilla()
  const ancha = usePantallaAncha()
  const listas = useMemo(
    () =>
      TIPOS.map((t) => {
        const todas = destacadosDe(t.tipo)
        // En los conectores, primero los que traen imagen y título propios.
        // Paquetes e IAs llegan por orden de fecha y de proveedor: se barajan con una semilla fija para que la lista sea variada y siempre la misma.
        const filas =
          t.tipo === "servidor"
            ? todas.filter((f) => f[9] && f[3]).slice(60, 75)
            : t.tipo === "skill"
              ? todas.slice(0, 15)
              : [...todas].sort((a, b) => baraja(a[0]) - baraja(b[0])).slice(0, 15)
        return { ...t, filas }
      }).filter((l) => l.filas.length > 0),
    [],
  )
  return (
    <main className="pagina mx-auto w-full max-w-[1240px] overflow-x-clip" style={{ paddingTop: "calc(var(--seguro-arriba) + var(--cabecera-corta))", paddingBottom: "calc(var(--seguro-abajo) + 128px)" }}>
      <header className="sobre-arte">
        <h1 className="text-[46px] leading-none md:text-[72px]">Apps</h1>
        <p className="mt-3 max-w-[44ch] text-[17px] leading-[1.45] text-tinta-2 md:text-[19px]">
          {miles(TOTAL)} cosas para tus IAs: {miles(POR_TIPO.servidor)} conectores, {miles(POR_TIPO.modelo)} IAs, {miles(POR_TIPO.paquete)} paquetes y {POR_TIPO.skill}{" "}
          skills.
        </p>
      </header>

      <section className="hueco">
        <Cabecera titulo="Destacadas" cuenta={`${conImagen.length} con imagen`} />
        <RejillaIconos filas={conImagen} lado={ancha ? 72 : 58} hileras={ancha ? 3 : 5} onAbrir={(f) => nav.abreCosa(f)} />
      </section>

      {listas.map((l) => (
        <ListaTipo key={l.tipo} tipo={l.tipo} titulo={l.varios} filas={l.filas} />
      ))}

      <section className="hueco">
        <Cabecera titulo="Por lo que quieres hacer" cuenta={`${hoy.colecciones.length} colecciones`} />
        <ul className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {hoy.colecciones.map((c) => (
            <li key={c.clave}>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={activa.muelle}
                onClick={() => nav.ir("buscar", { q: "", tipo: "todo", col: c.clave })}
                className="tarjeta flex h-full w-full flex-col p-4 text-left"
              >
                <span className="mono-fino text-[13px] leading-4 text-tinta-2">{miles(c.total)}</span>
                <span className="tit mt-1.5 text-[17px] leading-[1.2]">{c.titulo}</span>
              </motion.button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
