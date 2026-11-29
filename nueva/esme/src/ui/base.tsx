import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { Tooltip } from "radix-ui";
import { extendTailwindMerge } from "tailwind-merge";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { EstadoConexion } from "@/nucleo/cliente";

// Los colores y radios son los nuestros: sin decírselo, la fusión de clases confunde `text-suelo` (un color) con un tamaño de letra
// y se queda con una sola de las dos (`text-base text-suelo` perdía el color).
const COLORES = ["suelo", "capa-1", "capa-2", "capa-3", "raya", "raya-fuerte", "tinta", "tinta-2", "tinta-3", "vivo", "sobre-vivo", "vivo-velo"];
const twMerge = extendTailwindMerge({ extend: { theme: { color: COLORES, radius: ["control", "tarjeta", "hoja"], shadow: ["hoja"] } } });
export const cn = (...c: ClassValue[]) => twMerge(clsx(c));

const boton = cva(
  "inline-flex items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45 select-none",
  {
    variants: {
      tono: {
        // El único color vivo: la decisión pendiente y lo principal.
        principal: "bg-vivo text-sobre-vivo hover:brightness-110",
        // Lo principal cuando algo no pasó: tinta fuerte, nunca el color vivo.
        fuerte: "bg-tinta text-suelo hover:opacity-90",
        suave: "bg-capa-3 text-tinta hover:bg-raya-fuerte",
        borde: "border border-raya-fuerte text-tinta hover:bg-capa-3",
        fantasma: "text-tinta-2 hover:bg-capa-3 hover:text-tinta",
      },
      talla: { m: "h-9 px-3.5 text-base", s: "h-8 px-3 text-sm", i: "h-9 w-9" },
    },
    defaultVariants: { tono: "suave", talla: "m" },
  },
);
type PropsBoton = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof boton>;
export function Boton({ tono, talla, className, type = "button", ...p }: PropsBoton) { return <button type={type} className={cn(boton({ tono, talla }), className)} {...p} />; }

export function Chip({ children, className, vivo }: { children: ReactNode; className?: string; vivo?: boolean }) {
  return <span className={cn("inline-flex items-center gap-1.5 rounded-full border border-raya px-2.5 py-0.5 text-xs text-tinta-2", vivo && "border-transparent bg-vivo-velo text-vivo", className)}>{children}</span>;
}
export const Tarjeta = ({ children, className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("rounded-tarjeta border border-raya bg-capa-2 p-4", className)} {...p}>{children}</div>;
export const Rotulo = ({ children, className }: { children: ReactNode; className?: string }) => <h3 className={cn("mb-2 text-base font-normal text-tinta-3", className)}>{children}</h3>;

/** El punto de la marca: quieto en reposo, respira mientras se trabaja, vivo cuando algo te necesita. */
export function PuntoMarca({ estado }: { estado: "reposo" | "trabajando" | "necesita" | "sin-conexion" }) {
  const t = { reposo: "bg-tinta-3", trabajando: "bg-tinta punto-trabaja", necesita: "bg-vivo", "sin-conexion": "border border-tinta-3" }[estado];
  return <span aria-hidden data-estado={estado} className={cn("inline-block size-2 rounded-full", t)} />;
}
export function Consejo({ texto, children }: { texto: string; children: ReactNode }) {
  return (
    <Tooltip.Root delayDuration={300}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal><Tooltip.Content sideOffset={6} className="z-[80] max-w-64 rounded-control border border-raya-fuerte bg-capa-1 px-2.5 py-1.5 text-xs text-tinta shadow-hoja">{texto}</Tooltip.Content></Tooltip.Portal>
    </Tooltip.Root>
  );
}
export const textoConexion = (c: EstadoConexion) => (c === "lista" ? "Conectado al harness" : c === "conectando" ? "Conectando…" : "Sin conexión: reintentando");
