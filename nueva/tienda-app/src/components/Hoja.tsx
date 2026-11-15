import { useRef } from "react"
import { ChevronRight } from "lucide-react"

import type { App, Capacidad } from "@/datos/datos"
import { fechaCorta, fraseCorta, legible, plural, usosEnLlano } from "@/lib/texto"
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"

export type ContenidoHoja =
  | { tipo: "capacidad"; c: Capacidad }
  | { tipo: "todas"; capacidades: Capacidad[] }
  | { tipo: "lista"; titulo: string; pie: string; filas: { n: string; d: string }[] }

interface Props {
  app: App
  contenido: ContenidoHoja | null
  onCambiar: (c: ContenidoHoja) => void
  onCerrar: () => void
}

/** La hoja inferior (Vaul): se arrastra con el dedo y enseña el detalle de lo que se tocó. */
export function Hoja({ app, contenido, onCambiar, onCerrar }: Props) {
  const ultimo = useRef(contenido)
  if (contenido) ultimo.current = contenido
  const c = contenido ?? ultimo.current

  return (
    <Drawer open={contenido !== null} onOpenChange={(abierta) => !abierta && onCerrar()}>
      <DrawerContent className="sm:mx-auto sm:max-w-[560px]">
        {c?.tipo === "capacidad" && (
          <>
            <DrawerHeader className="gap-1 px-5 pt-5 pb-0 text-left group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
              <DrawerTitle className="text-[24px] leading-[1.15] font-semibold tracking-[-0.022em] break-words">
                {legible(c.c.n)}
              </DrawerTitle>
              <DrawerDescription className="text-[15px] leading-5 text-tinta-2">Capacidad de {app.nombre}</DrawerDescription>
            </DrawerHeader>
            <div
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4"
              style={{ maxHeight: "calc(80dvh - 108px)", paddingBottom: "calc(var(--seguro-abajo) + 28px)" }}
            >
              <p className="text-[17px] leading-[1.5] break-words">{c.c.d || "Su autor no la describe."}</p>
              <dl className="mt-5 border-t border-linea">
                <div className="flex items-baseline justify-between gap-6 border-b border-linea py-3">
                  <dt className="text-[15px] text-tinta-2">Uso</dt>
                  <dd className="text-[15px] font-medium">{usosEnLlano(c.c.u)}</dd>
                </div>
                {c.c.ult && (
                  <div className="flex items-baseline justify-between gap-6 border-b border-linea py-3">
                    <dt className="text-[15px] text-tinta-2">Último uso</dt>
                    <dd className="text-[15px] font-medium">{fechaCorta(c.c.ult)}</dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-6 py-3">
                  <dt className="shrink-0 text-[15px] text-tinta-2">Se llama</dt>
                  <dd className="min-w-0 text-right text-[15px] font-medium break-all">{c.c.n}</dd>
                </div>
              </dl>
            </div>
          </>
        )}

        {c?.tipo === "todas" && (
          <>
            <DrawerHeader className="gap-1 px-5 pt-5 pb-3 text-left group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
              <DrawerTitle className="text-[24px] leading-[1.15] font-semibold tracking-[-0.022em]">
                {c.capacidades.length} {plural(c.capacidades.length, "capacidad", "capacidades")}
              </DrawerTitle>
              <DrawerDescription className="text-[15px] leading-5 text-tinta-2">Todo lo que trae {app.nombre}</DrawerDescription>
            </DrawerHeader>
            <ul
              className="max-h-[calc(86dvh-132px)] overflow-y-auto overscroll-contain border-t border-linea px-5"
              style={{ paddingBottom: "calc(var(--seguro-abajo) + 20px)" }}
            >
              {c.capacidades.map((s) => (
                <li key={s.n} className="border-b border-linea last:border-b-0">
                  <button
                    type="button"
                    onClick={() => onCambiar({ tipo: "capacidad", c: s })}
                    className="flex w-full items-center gap-3 py-3 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[17px] leading-6 font-medium break-words">{legible(s.n)}</span>
                      <span className="mt-0.5 line-clamp-2 text-[14px] leading-5 text-tinta-2">
                        {s.d ? fraseCorta(s.d, 120) : "Su autor no la describe."}
                      </span>
                    </span>
                    {s.u > 0 && <span className="shrink-0 text-[14px] font-semibold text-acento">{usosEnLlano(s.u)}</span>}
                    <ChevronRight className="size-[18px] shrink-0 text-tinta-3" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {c?.tipo === "lista" && (
          <>
            <DrawerHeader className="gap-1 px-5 pt-5 pb-3 text-left group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
              <DrawerTitle className="text-[24px] leading-[1.15] font-semibold tracking-[-0.022em]">
                {c.filas.length} {c.titulo.toLowerCase()}
              </DrawerTitle>
              <DrawerDescription className="text-[15px] leading-5 text-tinta-2">{c.pie}</DrawerDescription>
            </DrawerHeader>
            <ul
              className="max-h-[calc(86dvh-132px)] overflow-y-auto overscroll-contain border-t border-linea px-5"
              style={{ paddingBottom: "calc(var(--seguro-abajo) + 20px)" }}
            >
              {c.filas.map((f) => (
                <li key={f.n} className="border-b border-linea py-3 last:border-b-0">
                  <span className="block text-[17px] leading-6 font-medium break-words">{f.n}</span>
                  {f.d && <span className="mt-0.5 block text-[14px] leading-5 text-tinta-2">{f.d}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </DrawerContent>
    </Drawer>
  )
}
