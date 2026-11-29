import { FlaskConical } from "lucide-react";
import { PROVEEDORES, esEnsayo, proveedorDe } from "@/nucleo/proveedores";
import { cn } from "./base";

/** Logo de una IA. En la interfaz va en monocromo (usa el color del texto); con `obra` va a color de marca (solo en la ficha de cada IA). */
export function Logo({ id, proveedor, obra, className }: { id: string; proveedor?: string; obra?: boolean; className?: string }) {
  const p = PROVEEDORES.find((x) => x.id === id) ?? proveedorDe(id, proveedor);
  if (esEnsayo(id) || !p) return <FlaskConical aria-hidden className={cn("size-[1.1em] flex-none", className)} />;
  if (obra) return <img data-obra src={p.color} alt="" className={cn("size-[1.1em] flex-none", className)} />;
  return <span aria-hidden className={cn("logo-mono size-[1.1em]", className)} style={{ ["--logo" as string]: `url("${p.mono}")` }} />;
}
