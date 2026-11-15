import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { motion } from "motion/react"
import NumberFlow from "@number-flow/react"
import { ChevronLeft } from "lucide-react"

import { type Tipo, POR_TIPO, TIPOS, TOTAL, busca, coleccion, destacadosDe, hoy, pideCatalogo, terminosDe, useCatalogo } from "@/datos/catalogo"
import { miles, useNav } from "@/nav"
import { usePlantilla } from "@/plantillas/plantillas"
import { SearchField } from "@/components/arc/search-field"
import SegmentedControl from "@/components/arc/segmented-control"
import { CeldaCosa } from "@/components/CeldaCosa"

const TANDA = 30
const OPCIONES = [{ value: "todo", label: "Todo" }, ...TIPOS.map((t) => ({ value: t.tipo, label: t.varios }))]

/** «Buscar»: un campo grande sobre las 74.999 cosas. El catálogo entero se pide al tocar el campo. */
export function Buscar() {
  const nav = useNav()
  const { activa } = usePlantilla()
  const { q, tipo, col } = nav.busqueda
  const catalogo = useCatalogo()
  const pedida = useDeferredValue(q.trim())
  const [tope, setTope] = useState(TANDA)
  const centinela = useRef<HTMLDivElement>(null)

  // Buscar de verdad necesita el catálogo entero: se pide en cuanto hay algo escrito o un tipo elegido.
  useEffect(() => {
    if (pedida || tipo !== "todo") void pideCatalogo()
  }, [pedida, tipo])
  useEffect(() => setTope(TANDA), [pedida, tipo, col])

  const resultado = useMemo(
    () => (pedida ? busca(pedida, tipo, tope) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pedida, tipo, tope, catalogo.version],
  )
  const delTipo = useMemo(() => (!pedida && tipo !== "todo" ? destacadosDe(tipo) : null), [pedida, tipo])
  const coleccionAbierta = !pedida && tipo === "todo" ? coleccion(col) : undefined

  const filas = resultado?.filas ?? delTipo?.slice(0, tope) ?? coleccionAbierta?.filas ?? []
  const hayMas = resultado ? resultado.total > filas.length : delTipo ? delTipo.length > filas.length : false

  // No se pintan miles de filas: llegan de treinta en treinta según se acerca el final.
  useEffect(() => {
    const nodo = centinela.current
    if (!nodo || !hayMas) return
    const ojo = new IntersectionObserver(
      (e) => {
        if (e.some((x) => x.isIntersecting)) setTope((t) => t + TANDA)
      },
      { rootMargin: "600px 0px" },
    )
    ojo.observe(nodo)
    return () => ojo.disconnect()
  }, [hayMas, filas.length])

  const enTodo = catalogo.estado === "completo"
  const estado =
    catalogo.estado === "pidiendo"
      ? `Buscando en ${miles(catalogo.cargadas)} de ${miles(TOTAL)}…`
      : catalogo.estado === "fallo"
        ? `No se pudo traer el resto del catálogo. Se busca en las ${miles(catalogo.cargadas)} que ya están aquí.`
        : enTodo
          ? ""
          : `En las ${miles(catalogo.cargadas)} destacadas; el resto está llegando.`
  const nombreTipo = TIPOS.find((t) => t.tipo === tipo)

  return (
    <main className="pagina mx-auto w-full max-w-[1240px]" style={{ paddingTop: "calc(var(--seguro-arriba) + var(--cabecera-corta))", paddingBottom: "calc(var(--seguro-abajo) + 128px)" }}>
      <header className="sobre-arte">
        <h1 className="text-[46px] leading-none md:text-[72px]">Buscar</h1>
      </header>

      <div className="campo-grande mt-5 max-w-[760px]">
        <SearchField
          label={`En las ${miles(TOTAL)} cosas del catálogo`}
          value={q}
          onValueChange={(v) => nav.buscar({ q: v })}
          onFocus={() => void pideCatalogo()}
          placeholder="Figma, memoria, pagos…"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
        />
      </div>

      {(pedida || tipo !== "todo") && (
        // El filtro se desliza si no cabe, y el borde derecho se funde para que se vea que sigue.
        <div className="funde-d sin-barra mt-4 overflow-x-auto" style={{ marginRight: "calc(-1 * var(--margen-d))", paddingRight: "var(--margen-d)" }}>
          <SegmentedControl label="Tipo" options={OPCIONES} value={tipo} onValueChange={(v) => nav.buscar({ tipo: v as Tipo | "todo" })} />
        </div>
      )}

      {/* Con algo escrito: cuántas hay y dónde se ha buscado. */}
      {resultado && (
        <p className="mt-5 text-[15px] leading-6 text-tinta-2" aria-live="polite">
          <span className="tit text-[22px] text-tinta">
            <NumberFlow value={resultado.total} locales="de-DE" />
          </span>{" "}
          {resultado.total === 1 ? "resultado" : "resultados"}
          {nombreTipo ? ` en ${nombreTipo.varios.toLowerCase() === "ias" ? "IAs" : nombreTipo.varios.toLowerCase()}` : ""}
          {estado ? `. ${estado}` : ""}
        </p>
      )}
      {delTipo && nombreTipo && (
        <p className="mt-5 max-w-[60ch] text-[15px] leading-6 text-tinta-2">
          <span className="tit text-[22px] text-tinta">{miles(POR_TIPO[nombreTipo.tipo])}</span> {nombreTipo.varios === "IAs" ? "IAs" : nombreTipo.varios.toLowerCase()} en el
          catálogo. {delTipo.length < POR_TIPO[nombreTipo.tipo] ? `Aquí, ${miles(delTipo.length)} destacados. Escribe para buscar en todos.` : "Están todos aquí."}
        </p>
      )}

      {/* Una colección abierta: lo que mejor casa y sus palabras, para buscarlas de verdad. */}
      {coleccionAbierta && (
        <div className="mt-6">
          <button type="button" onClick={() => nav.buscar({ col: null })} className="-ml-1.5 inline-flex h-9 items-center gap-0.5 rounded-full px-1.5 text-[15px] font-medium text-acento">
            <ChevronLeft className="size-5" strokeWidth={2.4} />
            Colecciones
          </button>
          <h2 className="mt-2 text-[30px] leading-[1.08] md:text-[40px]">{coleccionAbierta.titulo}</h2>
          <p className="mt-2 max-w-[60ch] text-[15px] leading-6 text-tinta-2">
            {miles(coleccionAbierta.total)} en el catálogo. Aquí, las {coleccionAbierta.filas.length} que mejor casan. Para ver más, busca una de sus palabras:
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {terminosDe(coleccionAbierta.clave).map((t) => (
              <li key={t}>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  transition={activa.muelle}
                  onClick={() => nav.buscar({ q: t, col: null })}
                  className="inline-flex h-9 items-center rounded-full bg-superficie-2 px-3.5 text-[14.5px] font-medium"
                >
                  {t}
                </motion.button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {filas.length > 0 && (
        <ul className="mt-4 grid grid-cols-1 gap-x-12 md:grid-cols-2 xl:grid-cols-3">
          {filas.map((f) => (
            <li key={f[0]} className="perezosa">
              <CeldaCosa fila={f} />
            </li>
          ))}
        </ul>
      )}
      {hayMas && <div ref={centinela} aria-hidden="true" className="h-10" />}
      {resultado && resultado.total === 0 && (
        <p className="mt-8 max-w-[52ch] text-[17px] leading-[1.45]">
          Nada casa con «{pedida}»{enTodo ? "." : " en lo que ya ha llegado."} <span className="text-tinta-2">El catálogo está casi todo en inglés: prueba con la palabra en inglés.</span>
        </p>
      )}

      {/* Sin nada escrito: las colecciones como puntos de partida. */}
      {!pedida && tipo === "todo" && !coleccionAbierta && (
        <section className="hueco">
          <h2 className="text-[22px] leading-7 md:text-[26px] md:leading-8">Por dónde empezar</h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {hoy.colecciones.map((c) => (
              <li key={c.clave}>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  transition={activa.muelle}
                  onClick={() => nav.buscar({ col: c.clave, q: "", tipo: "todo" })}
                  className="tarjeta flex h-full w-full flex-col p-4 text-left"
                >
                  <span className="mono-fino text-[13px] leading-4 text-tinta-2">{miles(c.total)}</span>
                  <span className="tit mt-1.5 text-[17px] leading-[1.2]">{c.titulo}</span>
                </motion.button>
              </li>
            ))}
          </ul>
          <h2 className="hueco text-[22px] leading-7 md:text-[26px] md:leading-8">O por tipo</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {TIPOS.map((t) => (
              <li key={t.tipo}>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  transition={activa.muelle}
                  onClick={() => nav.buscar({ tipo: t.tipo, col: null })}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-superficie-2 px-4 text-[15px] font-medium"
                >
                  {t.varios}
                  <span className="mono-fino text-[13px] text-tinta-2">{miles(POR_TIPO[t.tipo])}</span>
                </motion.button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
