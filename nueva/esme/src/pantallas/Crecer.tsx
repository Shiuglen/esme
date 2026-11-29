import { Check, Circle, Sparkles } from "lucide-react";
import { crecerPedir } from "@/nucleo/acciones";
import { useEsme, type PasoCrecer, type RunCrecer } from "@/nucleo/estado";
import { dinero } from "@/nucleo/textos";
import { Boton, Rotulo, cn } from "@/ui/base";

const hay = (r: RunCrecer, t: string) => r.pasos.find((p) => p.tipo === t);
type Paso = { clave: string; titulo: string; detalle?: string; hecho: boolean };

export function pasosDe(r: RunCrecer): Paso[] {
  const enc = hay(r, "crecer.encontrado"), rec = hay(r, "crecer.recibo"), gua = hay(r, "crecer.guardado"), des = hay(r, "crecer.descartado"), cre = hay(r, "crecer.creando");
  const pruebas = r.pasos.filter((p) => p.tipo === "crecer.probando");
  return [
    { clave: "busca", titulo: "Busca", detalle: hay(r, "crecer.buscando") ? `Mira en la Tienda y en lo que ya tienes: ${(hay(r, "crecer.buscando")!.palabras as string[]).slice(0, 5).join(", ")}` : undefined, hecho: !!hay(r, "crecer.buscando") },
    { clave: "encontro", titulo: enc ? `Encontró ${enc.candidatos.length}` : "Encuentra", detalle: enc ? (enc.candidatos as any[]).map((c) => `${c.nombre} (encaje ${Math.round(c.encaje * 100)} %${c.pide?.length ? `, pide: ${c.pide.join(", ")}` : ""})`).join(" · ") || enc.decision : cre ? "La está creando" : undefined, hecho: !!enc },
    { clave: "prueba", titulo: "Prueba", detalle: pruebas.map((p: PasoCrecer) => `${p.que === "sin" ? "sin la pieza" : p.que === "con" ? "con ella" : "en caja"}`).join(" · ") || undefined, hecho: pruebas.length > 0 },
    { clave: "recibo", titulo: "Recibo", detalle: rec ? `Con ella ${rec.recibo.con.pasa ? "pasa" : "no pasa"} · sin ella ${rec.recibo.sin.pasa ? "pasa" : "no pasa"} · ${rec.recibo.con.fichas} fichas (${dinero(rec.recibo.con.costeUsd)})` : undefined, hecho: !!rec },
    { clave: "fin", titulo: gua ? "Se queda" : des ? "No mejoraba: no queda nada" : "Decide", detalle: gua ? `${gua.nombre} · ${gua.etiqueta}${hay(r, "crecer.lista-para-compartir") ? " · Lista, sin publicar" : ""}` : des ? des.motivo : undefined, hecho: !!(gua || des) },
  ];
}

/** «Esme crece sola»: cuando un resultado no pasó, una sola pieza, «Aprender a hacerlo», y un recorrido de cinco pasos con los eventos reales. */
export function Crecer({ sesion }: { sesion: string }) {
  const run = useEsme((e) => (e.crecerPara === sesion ? e.crecer.at(-1) : undefined));
  const ocupado = useEsme((e) => !!e.crecer.at(-1) && !e.crecer.at(-1)!.fin && e.crecerPara !== null);
  if (!run) {
    return (
      <div data-testid="crecer-oferta" className="rounded-tarjeta border border-dashed border-raya-fuerte p-3.5">
        <div className="flex items-center gap-3"><Sparkles aria-hidden className="size-4 flex-none text-tinta-2" />
          <p className="flex-1 text-sm text-tinta-2">Esto no pasó. Esme puede buscar o crear la pieza que le falta, probarla con tu tarea y quedársela solo si mejora.</p>
          <Boton talla="s" tono="borde" disabled={ocupado} onClick={() => void crecerPedir(sesion)}>Aprender a hacerlo</Boton></div>
      </div>
    );
  }
  const pasos = pasosDe(run);
  return (
    <div data-testid="crecer" data-fin={run.fin ?? "en-curso"} className="rounded-tarjeta border border-raya bg-capa-2 p-3.5">
      <Rotulo>Esme aprende a hacerlo</Rotulo>
      <ol className="space-y-2.5">
        {pasos.map((p) => (
          <li key={p.clave} data-paso={p.clave} data-hecho={p.hecho} className="flex gap-2.5">
            {p.hecho ? <Check aria-hidden className="mt-0.5 size-4 flex-none text-vivo" /> : <Circle aria-hidden className="mt-0.5 size-4 flex-none text-tinta-3" />}
            <div className="min-w-0"><div className={cn("text-sm font-medium", !p.hecho && "text-tinta-3")}>{p.titulo}</div>{p.detalle && <div className="text-xs break-words text-tinta-2">{p.detalle}</div>}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}
