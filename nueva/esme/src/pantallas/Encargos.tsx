import { useVirtualizer } from "@tanstack/react-virtual";
import { Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { seguir } from "@/nucleo/acciones";
import { abrirTrabajo, enMarcha, hayCopia, poner, useEsme, type Sesion } from "@/nucleo/estado";
import { nombreModelo } from "@/nucleo/proveedores";
import { dia, dinero, ESTADO_EN_LLANO, hora, plural } from "@/nucleo/textos";
import { Boton, Chip, Rotulo } from "@/ui/base";
import { Hoja } from "@/ui/Hoja";
import { Logo } from "@/ui/Logo";
import { Sello } from "@/ui/Sello";
import { Resultado, titularDe } from "./Resultado";

type Fila = { t: "dia"; texto: string } | { t: "visto" } | { t: "enc"; s: Sesion };

const estadoLlano = (s: Sesion) => (hayCopia(s) && s.estado === "terminada" ? "Pendiente de decidir" : ESTADO_EN_LLANO[s.estado] ?? s.estado);

/** El río: lo que pasa ahora arriba, y lo de antes agrupado por días, con una raya donde te fuiste. */
export function Encargos() {
  const [q, setQ] = useState("");
  const abierto = useEsme((e) => e.abrirEncargo);
  const visto = useEsme((e) => e.visto);
  const todas = useEsme((e) => [...e.sesiones.values()].filter((s) => s.tarea).sort((a, b) => b.actualizada - a.actualizada));
  const filtro = q.trim().toLowerCase();
  const coincide = (s: Sesion) => !filtro || `${s.tarea} ${s.textos.join(" ")} ${nombreModelo(s.modelo)}`.toLowerCase().includes(filtro);
  const ahora = todas.filter((s) => enMarcha(s) && coincide(s));
  const antes = todas.filter((s) => !enMarcha(s) && coincide(s));
  const filas = useMemo<Fila[]>(() => {
    const r: Fila[] = []; let ultimoDia = ""; let rayaPuesta = false;
    for (const s of antes) {
      const d = dia(s.actualizada);
      if (d !== ultimoDia) { r.push({ t: "dia", texto: d }); ultimoDia = d; }
      if (!rayaPuesta && visto && s.actualizada <= visto && antes.some((x) => x.actualizada > visto)) { r.push({ t: "visto" }); rayaPuesta = true; }
      r.push({ t: "enc", s });
    }
    return r;
  }, [antes, visto]);
  const cont = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({ count: filas.length, getScrollElement: () => cont.current, estimateSize: (i) => (filas[i]!.t === "enc" ? 84 : 36), overscan: 8 });

  const Linea = ({ s }: { s: Sesion }) => (
    <div className="flex items-center gap-3 rounded-tarjeta border border-raya bg-capa-2 p-3 hover:bg-capa-3">
      <button data-testid="encargo" data-sesion={s.id} onClick={() => abrirTrabajo(s.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <Logo id={s.modelo} className="size-5 flex-none text-tinta-2" />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{titularDe(s)}</span>
          <span className="cifra block truncate text-xs text-tinta-3">{nombreModelo(s.modelo)} · {plural(s.ficheros.length, "fichero", "ficheros")} · {dinero(s.coste)} · {hora(s.actualizada)}</span></span>
        <span className="hidden w-40 flex-none sm:block"><Sello recibo={s.verificacion} trabajando={enMarcha(s)} arreglo={s.arreglo} compacto /></span>
        <Chip vivo={hayCopia(s) && s.estado === "terminada"}>{estadoLlano(s)}</Chip>
      </button>
      {(s.estado === "cortada" || s.estado === "cancelada") && <Boton talla="s" tono="borde" onClick={() => void seguir(s.id)}>Retomar</Boton>}
    </div>
  );

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col gap-4 px-4 pt-5 pb-28 md:pb-6">
      <div className="relative">
        <Search aria-hidden className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-tinta-3" />
        <input aria-label="Buscar en tus encargos" data-testid="buscar-encargos" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en tus encargos" className="h-10 w-full rounded-control border border-raya-fuerte bg-capa-2 pr-3 pl-9 text-base outline-none focus:border-tinta" />
      </div>
      {ahora.length > 0 && (
        <section data-testid="encargos-ahora"><Rotulo>Ahora</Rotulo><div className="space-y-2">{ahora.map((s) => <Linea key={s.id} s={s} />)}</div></section>
      )}
      <section className="flex min-h-0 flex-1 flex-col" data-testid="encargos-antes">
        <Rotulo>Antes</Rotulo>
        {filas.length === 0 ? <p className="text-sm text-tinta-3">{filtro ? "Nada coincide con lo que buscas." : "Todavía no has encargado nada. Los encargos aparecen aquí, con su sello."}</p> : (
          <div ref={cont} className="min-h-0 flex-1 overflow-y-auto" style={{ contain: "strict", minHeight: 260 }}>
            <div style={{ height: virt.getTotalSize(), position: "relative" }}>
              {virt.getVirtualItems().map((v) => {
                const f = filas[v.index]!;
                return (
                  <div key={v.key} data-index={v.index} ref={virt.measureElement} style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${v.start}px)` }} className="pb-2">
                    {f.t === "dia" ? <h4 className="pt-3 text-sm font-medium text-tinta-2 capitalize">{f.texto}</h4> : f.t === "visto" ? <div data-testid="desde-que-te-fuiste" className="flex items-center gap-3 py-1 text-xs text-tinta-3"><span className="h-px flex-1 bg-raya-fuerte" />Desde que te fuiste<span className="h-px flex-1 bg-raya-fuerte" /></div> : <Linea s={f.s} />}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
      <Hoja abierta={!!abierto} alCerrar={() => poner("abrirEncargo", null)} titulo="Encargo">{abierto && <Resultado id={abierto} />}</Hoja>
    </div>
  );
}
