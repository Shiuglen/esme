import { motion } from "motion/react"
import { ChevronRight } from "lucide-react"

import { type App, enUso, sinEstrenar, totales } from "@/datos/datos"
import { fraseCorta, plural } from "@/lib/texto"
import { IconoApp } from "@/components/IconoApp"

function FilaApp({ app, onAbrir }: { app: App; onAbrir: (id: string) => void }) {
  return (
    <motion.button
      type="button"
      onClick={() => onAbrir(app.id)}
      whileTap={{ scale: 0.98 }}
      transition={{ type: "spring", stiffness: 460, damping: 30 }}
      className="group flex w-full items-center gap-3.5 rounded-[18px] text-left"
    >
      <IconoApp app={app} lado={62} compartido />
      <span className="flex min-w-0 flex-1 items-center gap-3 self-stretch border-b border-linea py-3.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] leading-6 font-semibold tracking-[-0.01em]">{app.nombre}</span>
          <span className="line-clamp-2 text-[14px] leading-[19px] text-tinta-2">{fraseCorta(app.d_es || app.linea, 64)}</span>
        </span>
        {app.usos > 0 ? (
          <span className="shrink-0 rounded-full bg-superficie-2 px-3 py-1.5 text-[13px] leading-4 font-semibold">
            {app.usos} {plural(app.usos, "uso", "usos")}
          </span>
        ) : (
          <ChevronRight className="size-[18px] shrink-0 text-tinta-3" />
        )}
      </span>
    </motion.button>
  )
}

function Grupo({ titulo, cuenta, lista, onAbrir }: { titulo: string; cuenta: string; lista: App[]; onAbrir: (id: string) => void }) {
  if (!lista.length) return null
  return (
    <section className="mt-10">
      <div className="mb-1 flex items-baseline justify-between gap-4">
        <h2 className="text-[22px] leading-7 font-semibold tracking-[-0.02em]">{titulo}</h2>
        <span className="text-[15px] text-tinta-2">{cuenta}</span>
      </div>
      <ul className="grid grid-cols-1 gap-x-12 md:grid-cols-2 xl:grid-cols-3">
        {lista.map((a) => (
          <li key={a.id}>
            <FilaApp app={a} onAbrir={onAbrir} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** «Tuyo»: todo lo que tienes instalado, lo usado primero. */
export function Tuyo({ onAbrir }: { onAbrir: (id: string) => void }) {
  return (
    <main
      className="pagina mx-auto w-full max-w-[1240px]"
      style={{ paddingTop: "calc(var(--seguro-arriba) + var(--cabecera-corta))", paddingBottom: "calc(var(--seguro-abajo) + 128px)" }}
    >
      <header className="sobre-arte">
        <h1 className="text-[44px] leading-none font-semibold tracking-[-0.035em] md:text-[64px]">Tuyo</h1>
        <p className="mt-3 max-w-[40ch] text-[17px] leading-[1.45] text-tinta-2 md:text-[19px]">
          {totales.apps} paquetes y {totales.skills} capacidades en tu ordenador.{" "}
          {enUso.length > 0
            ? `Has estrenado ${enUso.length}.`
            : "Aún no has estrenado ninguno."}
        </p>
      </header>
      <Grupo titulo="En uso" cuenta={String(enUso.length)} lista={enUso} onAbrir={onAbrir} />
      <Grupo titulo="Sin estrenar" cuenta={String(sinEstrenar.length)} lista={sinEstrenar} onAbrir={onAbrir} />
    </main>
  )
}
