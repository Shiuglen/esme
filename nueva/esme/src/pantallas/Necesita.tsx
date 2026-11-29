import { ShieldAlert } from "lucide-react";
import { motion } from "motion/react";
import { entrar } from "@/nucleo/movimiento";
import { useAhora } from "@/nucleo/hooks";
import { responder } from "@/nucleo/acciones";
import type { Aprob } from "@/nucleo/estado";
import { nombreModelo } from "@/nucleo/proveedores";
import { Boton } from "@/ui/base";

const DONDE: Record<string, string> = { "solo-lectura": "sin poder escribir nada", "escritura-en-copia": "dentro de una caja, solo en la copia", completo: "SIN la caja de seguridad" };
const etiqueta = (r: Aprob["respuestasPosibles"][number], a: Aprob) =>
  r === "permitir-una-vez" ? "Permitir una vez" : r === "permitir-prefijo" ? `Permitir siempre ${(a.prefijo ?? []).join(" ")} …` : "No";

/** Una cosa que necesita que decidas: en llano qué quiere hacer y dónde, el motivo y una cuenta atrás (al vencer se deniega sola). */
export function TarjetaNecesita({ a, modelo }: { a: Aprob; modelo?: string }) {
  const ahora = useAhora(true);
  const resta = Math.max(0, Math.round((a.vence - ahora) / 1000));
  const orden = a.orden ?? "";
  const botones = [...a.respuestasPosibles].sort((x, y) => (x === "permitir-una-vez" ? -1 : y === "permitir-una-vez" ? 1 : x === "denegar" ? 1 : -1));
  return (
    <motion.div {...entrar} data-testid="necesita-tarjeta" className="rounded-tarjeta border border-vivo/50 bg-vivo-velo p-3.5">
      <div className="flex items-start gap-2.5">
        <ShieldAlert aria-hidden className="mt-0.5 size-5 flex-none text-vivo" />
        <div className="min-w-0 flex-1">
          <div className="font-medium">{modelo ? `${nombreModelo(modelo)} quiere` : "Quiere"} {a.herramienta === "ejecutar" ? "ejecutar" : `usar «${a.herramienta}»`}</div>
          {orden && <code className="cifra mt-1 block rounded-control bg-suelo px-2.5 py-1.5 text-sm break-all">{orden}</code>}
          <p className="mt-1.5 text-sm text-tinta-2">{DONDE[a.perfil] ?? a.perfil}{a.red ? ", con acceso a internet" : ", sin internet"}. {a.motivo}</p>
          <p className="mt-1 text-xs text-tinta-3">Si no contestas en <span className="cifra">{resta} s</span> se deniega sola.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {botones.map((r) => <Boton key={r} data-testid={`resp-${r}`} tono={r === "permitir-una-vez" ? "principal" : r === "denegar" ? "borde" : "suave"} talla="s" onClick={() => void responder(a.sesion, a.id, r)}>{etiqueta(r, a)}</Boton>)}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
