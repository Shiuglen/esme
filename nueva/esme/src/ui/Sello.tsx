import { CircleHelp, OctagonX, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { cn } from "./base";
import type { Arreglo } from "@/nucleo/estado";
import type { ReciboVerificacion } from "@/nucleo/tipos";

const veces = (n: number) => `${n} ${n === 1 ? "intento" : "intentos"}`;

/**
 * El sello: lo dice Esme, no la IA. «Comprobado» solo si se ejecutó al menos una orden y todas pasaron. «No pasó» siempre a la vista.
 * Con el bucle cerrado dice además cómo se llegó: si la IA lo arregló sola, a qué intento, o por qué se atascó.
 */
export function Sello({ recibo, trabajando, plantilla, compacto, arreglo }: { recibo?: ReciboVerificacion | undefined; trabajando?: boolean; plantilla?: string | undefined; compacto?: boolean; arreglo?: Arreglo | undefined }) {
  const [ver, setVer] = useState(false);
  const v = recibo?.veredicto;
  const fallo = recibo?.comprobaciones.filter((c) => !c.paso) ?? [];
  const avisos = recibo?.avisos ?? [];
  const fin = arreglo?.fin;
  const base = !recibo
    ? { Icono: CircleHelp, titulo: trabajando ? "Se comprobará al terminar" : "Sin comprobar", detalle: trabajando ? "Esme ejecuta las comprobaciones de tu carpeta cuando la IA acaba." : "Todavía no se ha comprobado nada.", clase: "text-tinta-2" }
    : v === "comprobado" ? { Icono: ShieldCheck, titulo: "Comprobado", detalle: recibo.comprobaciones.length === 1 ? "Esme ejecutó la comprobación de tu carpeta y pasó." : recibo.comprobaciones.length > 1 ? `Esme ejecutó las ${recibo.comprobaciones.length} comprobaciones de tu carpeta y pasaron todas.` : recibo.resumen, clase: "text-vivo" }
    : v === "no-paso" ? { Icono: OctagonX, titulo: "No pasó", detalle: recibo.resumen, clase: "text-tinta" }
    : { Icono: CircleHelp, titulo: "Sin comprobar", detalle: recibo.resumen || "No había nada que comprobar en la carpeta.", clase: "text-tinta-2" };
  // El bucle cerrado manda sobre el título: cuenta cómo se llegó al resultado.
  const cuerpo = arreglo && !fin
    ? { Icono: RefreshCw, titulo: `Arreglándolo sola · intento ${arreglo.intento} de ${arreglo.de}`, detalle: `La comprobación no pasó${arreglo.fallan.length ? ` (${arreglo.fallan.join(", ")})` : ""}. Esme se lo devolvió a la IA con el fallo delante; no tienes que hacer nada.`, clase: "text-tinta" }
    : fin?.resultado === "comprobado" ? { Icono: ShieldCheck, titulo: `Comprobado al intento ${fin.intentos + 1}`, detalle: `No pasó a la primera. La IA lo arregló sola en ${veces(fin.intentos)} y Esme volvió a comprobarlo.`, clase: "text-vivo" }
    : fin?.resultado === "comprobado-con-aviso" ? { Icono: TriangleAlert, titulo: "Pasó, pero míralo antes de quedártelo", detalle: "Para que pasara, la IA tocó las pruebas o la configuración. Esme comprobó con las de tu carpeta, pero conviene que lo veas.", clase: "text-tinta" }
    : fin?.resultado === "atascado" ? { Icono: OctagonX, titulo: `Se atascó tras ${veces(fin.intentos)}`, detalle: /mismo fallo/i.test(fin.motivo) ? "Repitió el mismo fallo dos veces: seguir intentándolo no iba a servir. Tu carpeta no cambió." : "Se acabaron los intentos y sigue sin pasar. Tu carpeta no cambió.", clase: "text-tinta" }
    : base;
  const estadoBucle = !arreglo ? "ninguno" : fin ? fin.resultado : "arreglando";
  const fuerte = cuerpo.Icono === OctagonX || cuerpo.Icono === TriangleAlert;
  if (compacto) {
    return (
      <span data-testid="sello" data-veredicto={v ?? "ninguno"} data-bucle={estadoBucle} className={cn("inline-flex items-center gap-1.5 text-sm", cuerpo.clase, fuerte && "font-semibold")}>
        <cuerpo.Icono aria-hidden className="size-4 flex-none" />{cuerpo.titulo}
      </span>
    );
  }
  return (
    <div data-testid="sello" data-veredicto={v ?? "ninguno"} data-bucle={estadoBucle} className={cn("border-l-[3px] py-1 pl-4", fuerte ? "border-tinta" : v === "comprobado" || fin?.resultado === "comprobado" ? "border-vivo" : "border-raya-fuerte")}>
      <div className="flex items-start gap-3">
        <cuerpo.Icono aria-hidden className={cn("mt-1 size-6 flex-none", cuerpo.clase)} />
        <div className="min-w-0 flex-1">
          <div className={cn("titular text-[1.375rem]", cuerpo.clase)}>{cuerpo.titulo}</div>
          <div className="mt-1 max-w-[36rem] text-base leading-relaxed text-tinta-2">{cuerpo.detalle}</div>
          {plantilla && <div className="mt-1 text-xs text-tinta-3">Se comprueba con: {plantilla}</div>}
        </div>
        {v === "no-paso" && fallo.length > 0 && <button className="text-xs text-tinta-2 underline underline-offset-2 hover:text-tinta" onClick={() => setVer(!ver)}>{ver ? "Ocultar" : "Ver las 40 últimas líneas"}</button>}
      </div>
      {ver && <pre data-testid="sello-salida" className="mt-2 max-h-56 overflow-auto rounded-control bg-suelo p-2.5 font-mono text-xs whitespace-pre-wrap text-tinta-2">{fallo.map((c) => `$ ${c.orden}\n${c.salida.split("\n").slice(-40).join("\n")}`).join("\n\n")}</pre>}
      {avisos.map((a) => <div key={a} className="mt-2 flex gap-2 text-sm text-tinta"><TriangleAlert aria-hidden className="mt-0.5 size-4 flex-none" /><span>{a.replace(/^AVISO:\s*/, "")}</span></div>)}
    </div>
  );
}
