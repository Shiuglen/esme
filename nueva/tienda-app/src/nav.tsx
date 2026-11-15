import { createContext, useContext } from "react"

import type { Fila, Tipo } from "@/datos/catalogo"

export type Vista = "hoy" | "apps" | "plantillas" | "buscar" | "tuyo"
export const VISTAS: Vista[] = ["hoy", "apps", "plantillas", "buscar", "tuyo"]
export const NOMBRE_VISTA: Record<Vista, string> = { hoy: "Hoy", apps: "Apps", plantillas: "Plantillas", buscar: "Buscar", tuyo: "Tuyo" }

export interface Busqueda {
  q: string
  tipo: Tipo | "todo"
  col: string | null
}

/** De dónde nace una pantalla que se abre: el rectángulo de la tarjeta que se tocó. */
export interface Origen {
  top: number
  left: number
  right: number
  bottom: number
}

export interface Nav {
  vista: Vista
  busqueda: Busqueda
  ir: (vista: Vista, busqueda?: Partial<Busqueda>) => void
  buscar: (cambio: Partial<Busqueda>) => void
  /** Abre la ficha de algo instalado. */
  abreApp: (id: string) => void
  /** Abre la ficha de algo del catálogo. Con `copiada`, la orden ya está en el portapapeles. */
  abreCosa: (fila: Fila, copiada?: boolean) => void
  abreHistoria: (clave: string, origen?: Origen) => void
  /** Cierra lo que esté encima. */
  cierra: () => void
}

const Ctx = createContext<Nav | null>(null)
export const ProveedorNav = Ctx.Provider
export function useNav(): Nav {
  const n = useContext(Ctx)
  if (!n) throw new Error("useNav fuera de la Tienda")
  return n
}

/** Miles con punto, también en los de cuatro cifras: 1.459. */
export function miles(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}
