import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react"
import { motion, useInView } from "motion/react"
import NumberFlow from "@number-flow/react"
import { ChevronRight } from "lucide-react"

import { autorDe, fuenteEnLlano, hoy, nombreDe, ordenDe, tinteCosa, tipoDe, tipoEnLlano } from "@/datos/catalogo"
import { type Historia, historias } from "@/datos/historias"
import { fechaLarga } from "@/lib/texto"
import { cn } from "@/lib/utils"
import { miles, useNav } from "@/nav"
import { usePlantilla } from "@/plantillas/plantillas"
import { BotonCelda, CeldaCosa } from "@/components/CeldaCosa"
import { IconoApp } from "@/components/IconoApp"
import { IconoCosa } from "@/components/IconoCosa"
import { usePantallaAncha } from "@/hooks/usePantallaAncha"

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"]
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]

/** Una cifra que rueda hasta su valor la primera vez que se ve. */
export function Rueda({ valor, className }: { valor: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const visto = useInView(ref, { once: true, amount: 0.2 })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (visto) setN(valor)
  }, [visto, valor])
  // Si el navegador no avisa de que se ve, la cifra no se queda en cero.
  useEffect(() => {
    const t = window.setTimeout(() => setN(valor), 1400)
    return () => window.clearTimeout(t)
  }, [valor])
  return (
    <span ref={ref} className={className} aria-label={miles(valor)}>
      <NumberFlow value={n} locales="de-DE" aria-hidden="true" />
    </span>
  )
}

function abre(nav: ReturnType<typeof useNav>, h: Historia, el: HTMLElement | null) {
  const r = el?.getBoundingClientRect()
  nav.abreHistoria(h.clave, r ? { top: r.top, left: r.left, right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom } : undefined)
}

/** El titular de una historia. Solo la colección hace rodar su cifra: es el único número que se mueve en la portada. */
export function Titular({ h, rueda }: { h: Historia; rueda?: boolean }) {
  if (!rueda || !h.partes || h.cifra === undefined) return <>{h.titulo}</>
  return (
    <>
      {h.partes[0]}
      <Rueda valor={h.cifra} className="cifra-en-frase" />
      {h.partes[1]}
    </>
  )
}

/** Un dato de la ficha, en pequeño, sobre la tarjeta oscura. */
function DatoHeroe({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="rotulo heroe-2">{rotulo}</dt>
      <dd className="mt-1 truncate text-[15px] leading-5 font-semibold">{children}</dd>
    </div>
  )
}

/** La tarjeta grande: la app del día. Su icono es la obra y viaja a la ficha al abrirla. */
function TarjetaApp({ h, className }: { h: Historia; className?: string }) {
  const nav = useNav()
  const { activa } = usePlantilla()
  const caja = useRef<HTMLDivElement>(null)
  const fila = h.filas[0]
  const orden = ordenDe(fila)
  // Un solo icono (comparte su sitio con el de la ficha): en el móvil va en el hueco; en ancho, a la derecha.
  const ancha = usePantallaAncha()
  const icono = <IconoCosa fila={fila} lado={ancha ? 176 : 156} compartido className="heroe-icono" />
  return (
    <motion.div
      ref={caja}
      whileTap={{ scale: 0.985 }}
      transition={activa.muelle}
      className={cn("heroe r-tarjeta relative overflow-hidden", className)}
      style={{ "--h": tinteCosa(fila[0]).h } as CSSProperties}
    >
      <div className="heroe-tinte" />
      <div className="heroe-velo absolute inset-0" />
      <div className="relative grid grid-cols-1 gap-6 p-5 md:grid-cols-[1.1fr_1fr] md:gap-10 md:p-8">
        <div className="flex min-w-0 flex-col">
          <span className="rotulo heroe-2">{h.rotulo}</span>
          <h2 className="mt-2 max-w-[13ch] text-[36px] leading-[1.02] md:text-[56px] md:leading-[0.98]">
            <button type="button" onClick={() => abre(nav, h, caja.current)} className="rounded-[12px] text-left after:absolute after:inset-0">
              {h.titulo}
            </button>
          </h2>
          <p className="heroe-2 mt-3 max-w-[32ch] text-[16px] leading-[1.4] md:text-[19px]">{h.relato[0]}</p>
          {/* En el móvil el hueco es del icono, grande, como la ilustración de una historia. */}
          {!ancha && <div className="my-7">{icono}</div>}
          <div className="mt-auto flex items-center gap-3.5 md:pt-10">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[17px] leading-[22px] font-semibold">{nombreDe(fila)}</span>
              <span className="heroe-2 block truncate text-[14px] leading-5">{autorDe(fila) || "Sin autor declarado"}</span>
            </span>
            <span className="relative z-10 shrink-0">
              <BotonCelda fila={fila} sobreColor />
            </span>
          </div>
        </div>
        {/* En ancho, la otra mitad: el icono y lo que dice su ficha (la orden y tres datos). */}
        {ancha && (
        <div className="flex min-w-0 flex-col">
          {icono}
          {orden && (
            <pre className="orden heroe-orden mt-7 mb-0 line-clamp-2 whitespace-pre-wrap" aria-label="Su orden">
              {orden}
            </pre>
          )}
          <dl className="mt-6 grid grid-cols-3 gap-4">
            <DatoHeroe rotulo="Tipo">{tipoEnLlano(tipoDe(fila))}</DatoHeroe>
            <DatoHeroe rotulo="De">{autorDe(fila) || "Sin declarar"}</DatoHeroe>
            <DatoHeroe rotulo="Fuente">{fuenteEnLlano(fila[6])}</DatoHeroe>
          </dl>
        </div>
        )}
      </div>
    </motion.div>
  )
}

/** Una tarjeta que se abre en su historia: rótulo, titular con su cifra y lo que lleve dentro. */
function Tarjeta({ h, className, rueda, grande, children, pie }: { h: Historia; className?: string; rueda?: boolean; grande?: boolean; children: ReactNode; pie: string }) {
  const nav = useNav()
  const { activa } = usePlantilla()
  const caja = useRef<HTMLDivElement>(null)
  return (
    <motion.div ref={caja} whileTap={{ scale: 0.99 }} transition={activa.muelle} className={cn("tarjeta relative flex flex-col p-5 md:p-6", className)}>
      <span className="rotulo">{h.rotulo}</span>
      <h2 className={cn("mt-2 text-balance", grande ? "max-w-[20ch] text-[30px] leading-[1.06] md:text-[46px] md:leading-[1.02]" : "max-w-[24ch] text-[21px] leading-[1.18] md:text-[23px]")}>
        <button type="button" onClick={() => abre(nav, h, caja.current)} className="rounded-[10px] text-left after:absolute after:inset-0">
          <Titular h={h} rueda={rueda} />
        </button>
      </h2>
      {children}
      <span className="mt-auto flex items-center gap-1 pt-4 text-[14px] leading-5 font-semibold text-tinta-2">
        {pie}
        <ChevronRight className="size-4" aria-hidden="true" />
      </span>
    </motion.div>
  )
}

/** «Hoy»: la portada. Cinco piezas, tres formatos, una sola cifra que rueda. Todo con datos de verdad. */
export function Hoy() {
  const ahora = new Date()
  const lista = historias()
  const de = (clave: string) => lista.find((h) => h.clave === clave)
  const app = lista.find((h) => h.clase === "app")
  const llegadas = de("llegadas")
  const col = lista.find((h) => h.clave.startsWith("col-"))
  const tuyo = de("sin-estrenar")
  const oficiales = de("anthropic")
  // En el muro, cada nombre una vez (dos «Lsp» de autores distintos se leerían como un error).
  const muro = col ? col.filas.filter((f, i, todas) => todas.findIndex((g) => nombreDe(g).toLowerCase() === nombreDe(f).toLowerCase()) === i).slice(0, 18) : null
  return (
    <main className="pagina mx-auto w-full max-w-[1240px]" style={{ paddingTop: "calc(var(--seguro-arriba) + var(--cabecera))", paddingBottom: "calc(var(--seguro-abajo) + 128px)" }}>
      <header className="sobre-arte">
        <p className="rotulo">{DIAS[ahora.getDay()]}</p>
        <h1 className="mt-1.5 text-[46px] leading-[0.98] md:text-[84px]">
          {ahora.getDate()} de {MESES[ahora.getMonth()]}
        </h1>
      </header>

      <div className="mt-7 grid grid-cols-1 gap-3.5 md:mt-10 md:grid-cols-2 md:gap-4">
        {app && <TarjetaApp h={app} className="md:col-span-2" />}

        {/* Dos listas de tres celdas reales: lo último que llegó y lo de Anthropic. */}
        {llegadas && (
          <Tarjeta h={llegadas} pie={`Las ${llegadas.filas.length} últimas`}>
            <div className="mt-4">
              {llegadas.filas.slice(0, 3).map((f, i) => (
                <CeldaCosa key={f[0]} fila={f} lado={48} sinRaya={i === 2} />
              ))}
            </div>
          </Tarjeta>
        )}
        {oficiales && (
          <Tarjeta h={oficiales} pie="Verlos todos">
            <div className="mt-4">
              {oficiales.filas.slice(0, 3).map((f, i) => (
                <CeldaCosa key={f[0]} fila={f} lado={48} sinRaya={i === 2} />
              ))}
            </div>
          </Tarjeta>
        )}

        {/* Una colección a todo el ancho: la cifra dentro de la frase y los nombres reales de lo que reúne. */}
        {col && muro && (
          <Tarjeta h={col} rueda grande className="md:col-span-2" pie={`Abrir ${col.rotulo}`}>
            <p className="muro mt-5 text-[19px] leading-[1.3] md:text-[24px]" aria-label={`Entre ellas: ${muro.map(nombreDe).join(", ")}`}>
              {muro.map((f, i) => (
                <span key={f[0]} aria-hidden="true" className={i % 3 === 0 ? "text-tinta" : "text-tinta-2"}>
                  {nombreDe(f)}
                  {i < muro.length - 1 && <span className="text-tinta-3"> · </span>}
                </span>
              ))}
            </p>
          </Tarjeta>
        )}

        {/* Lo tuyo: una fila de sus iconos de verdad. */}
        {tuyo?.apps && (
          <Tarjeta h={tuyo} className="md:col-span-2" pie="Ver todo lo tuyo">
            <div className="funde-d mt-5 flex gap-3 overflow-hidden" aria-hidden="true">
              {tuyo.apps.map((a) => (
                <IconoApp key={a.id} app={a} lado={56} />
              ))}
            </div>
          </Tarjeta>
        )}
      </div>

      <p className="mt-10 max-w-[64ch] text-[13px] leading-[18px] text-tinta-2">
        {miles(hoy.total)} cosas en el catálogo, leído el {fechaLarga(hoy.generado.replace("Z", ""))} UTC. Las cifras son recuentos de ese catálogo y de lo
        que tienes instalado.
      </p>
    </main>
  )
}
