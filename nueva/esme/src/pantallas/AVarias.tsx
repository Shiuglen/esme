// Comparar: la misma tarea pedida a varias IAs. Arriba, lo que se sabe en dos frases y la sugerencia de Esme (una regla a la vista);
// después cada IA con su estado en vivo; después, archivo por archivo, dónde hicieron lo mismo y dónde no, con los cambios lado a
// lado; y abajo la caja para decirles algo a todas, trabajen o hayan terminado.
import { ArrowUp, Square } from "lucide-react";
import { Tabs } from "radix-ui";
import { useEffect, useMemo, useState } from "react";
import { Diff, Hunk, parseDiff } from "react-diff-view";
import { cancelar, decirATodas, quedarmeConEsta } from "@/nucleo/acciones";
import { archivosComparados, cambiosDe, estadoDeIA, frases, planDe, sugerencia, type CambioDeArchivo, type Participante } from "@/nucleo/comparar";
import { abrirTrabajo, cliente, enMarcha, hayCopia, useEsme, type Grupo, type Sesion } from "@/nucleo/estado";
import { useAhora } from "@/nucleo/hooks";
import { comoSePaga, nombreModelo } from "@/nucleo/proveedores";
import { duracion, plural } from "@/nucleo/textos";
import { Boton, cn } from "@/ui/base";
import { Logo } from "@/ui/Logo";
import { TarjetaNecesita } from "./Necesita";
import { TextoIA } from "./Trabajo";

type Cambios = Record<string, { parche: string; cambios: CambioDeArchivo[] }>;

/** La diferencia de la copia de cada IA: se pide al abrir, cada vez que una termina de tocar algo y cuando cambia su estado. */
function useCambios(sesiones: readonly Sesion[]): Cambios {
  const [c, setC] = useState<Cambios>({});
  const pulso = sesiones.map((s) => `${s.id}:${s.estado}:${s.hilo.filter((p) => p.t === "accion" && p.ok !== undefined && p.nombre !== "leer").length}`).join("|");
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => {
      for (const s of sesiones) {
        if (s.estado === "creando" || ["aplicada", "descartada", "cerrada"].includes(s.estado)) continue;
        let cl; try { cl = cliente(); } catch { return; }
        void cl.llamar("copia.diferencia", { sesion: s.id, maxParche: 120_000 }).then((r) => { if (vivo) setC((a) => ({ ...a, [s.id]: { parche: (r as { parche: string }).parche, cambios: cambiosDe((r as { parche: string }).parche) } })); }).catch(() => undefined);
      }
    }, 200);
    return () => { vivo = false; clearTimeout(t); };
  }, [pulso]);
  return c;
}

const TONO: Readonly<Record<string, string>> = { vivo: "text-tinta", necesita: "font-medium text-vivo", bien: "text-vivo", mal: "font-medium text-tinta", quieto: "text-tinta-2" };

function Fila({ s, grupo, cambios, sugerida }: { s: Sesion; grupo: Grupo; cambios: CambioDeArchivo[] | undefined; sugerida: boolean }) {
  const marcha = enMarcha(s);
  const ahora = useAhora(marcha);
  const plan = useEsme((e) => planDe(e.planes, s.modelo));
  const e = estadoDeIA(s);
  const mas = (cambios ?? []).reduce((n, c) => n + c.mas, 0), menos = (cambios ?? []).reduce((n, c) => n + c.menos, 0);
  const desde = s.hilo.findLast((p) => p.t === "pedido")?.en ?? s.inicio ?? s.creada;
  return (
    <li data-testid="columna" data-sesion={s.id} data-sugerida={sugerida} className="border-t border-raya py-3 first:border-t-0">
      <div className="grid items-center gap-x-4 gap-y-1.5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.5fr)_minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-base font-medium text-tinta"><Logo id={s.modelo} className="size-4 flex-none" /><span className="truncate">{nombreModelo(s.modelo)}</span></p>
          <p className="truncate text-sm text-tinta-3">{comoSePaga(s.modelo)}</p>
        </div>
        <p data-testid="estado-ia" data-tono={e.tono} className={cn("flex min-w-0 items-center gap-2 text-base", TONO[e.tono])}>
          {marcha && <span aria-hidden className="punto-trabaja inline-block size-2 flex-none rounded-full bg-tinta" />}<span className="truncate">{e.texto}</span>
        </p>
        <p className="cifra text-sm text-tinta-2">
          {cambios && cambios.length > 0 ? <>{plural(cambios.length, "archivo", "archivos")}, +{mas} −{menos}</> : marcha ? "sin cambios todavía" : "sin cambios"}
          <span className="text-tinta-3"> · {marcha ? duracion(ahora - desde) : s.fin && s.inicio ? duracion(s.fin - s.inicio) : "—"}</span>
        </p>
        <div className="flex flex-wrap items-center gap-2 md:justify-end">
          {marcha && <Boton tono="borde" talla="s" onClick={() => void cancelar(s.id)}><Square className="size-3" />Parar</Boton>}
          {!marcha && hayCopia(s) && (cambios?.length ?? 0) > 0 && <Boton data-testid="quedarme-esta" tono={sugerida ? "principal" : "borde"} talla="s" onClick={() => void quedarmeConEsta(grupo, s.id)}>Aplicar esta</Boton>}
          <Boton tono="fantasma" talla="s" data-testid="abrir-ia" onClick={() => abrirTrabajo(s.id)}>Abrir</Boton>
        </div>
      </div>
      {s.estado === "error" && s.error && <p className="mt-1.5 max-w-[46rem] text-sm text-tinta-2">{s.error}</p>}
      {plan && <p data-testid="plan" className="mt-1 text-sm text-tinta-3">{plan}.</p>}
      {s.estado === "aplicada" && <p className="mt-1 text-sm text-tinta-2">Esta es la que aplicaste a tu carpeta.</p>}
      {s.aprobaciones.map((a) => <div key={a.id} className="mt-2"><TarjetaNecesita a={a} modelo={s.modelo} /></div>)}
    </li>
  );
}

/** Los cambios de un archivo, IA por IA. Si hicieron lo mismo se enseña una sola vez. */
function ArchivoLadoALado({ ruta, sesiones, cambios, igual }: { ruta: string; sesiones: readonly Sesion[]; cambios: Cambios; igual: boolean }) {
  const partes = useMemo(() => sesiones.flatMap((s) => {
    const p = cambios[s.id]?.parche; if (!p) return [];
    try { const f = parseDiff(p, { nearbySequences: "zip" }).find((x) => (x.type === "delete" ? x.oldPath : x.newPath) === ruta); return f ? [{ s, f }] : []; } catch { return []; }
  }), [ruta, sesiones, cambios]);
  if (partes.length === 0) return <p className="text-base text-tinta-3">Sin cambios que enseñar.</p>;
  const ver = igual ? partes.slice(0, 1) : partes;
  return (
    <div>
      {igual && partes.length > 1 && <p className="mb-2 text-base text-tinta-2">Aquí {partes.length === 2 ? "las dos hicieron" : `las ${partes.length} hicieron`} exactamente lo mismo.</p>}
      <div className={cn("grid gap-3", ver.length > 1 && "lg:grid-cols-2")}>
        {ver.map(({ s, f }) => (
          <div key={s.id} data-testid="cambio-de-ia" className="min-w-0 overflow-hidden rounded-control border border-raya bg-suelo">
            {!igual && <p className="flex items-center gap-2 bg-capa-2 px-3 py-1.5 text-sm font-medium"><Logo id={s.modelo} className="size-3.5" />{nombreModelo(s.modelo)}</p>}
            <div className="overflow-x-auto"><Diff viewType="unified" diffType={f.type} hunks={f.hunks}>{(hunks) => hunks.map((h) => <Hunk key={h.content} hunk={h} />)}</Diff></div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AVarias({ grupo }: { grupo: Grupo }) {
  const sesiones = useEsme((e) => grupo.sesiones.map((id) => e.sesiones.get(id)).filter((s): s is Sesion => !!s));
  const cambios = useCambios(sesiones);
  const [texto, setTexto] = useState("");
  const participantes: Participante[] = sesiones.map((s) => ({
    id: s.id, nombre: nombreModelo(s.modelo), termino: !enMarcha(s) && s.estado !== "creando", veredicto: s.verificacion?.veredicto, conAviso: (s.verificacion?.avisos.length ?? 0) > 0,
    ms: s.fin && s.inicio ? s.fin - s.inicio : undefined, arreglos: s.arreglo?.fin?.intentos ?? 0, cambios: cambios[s.id]?.cambios ?? null, fallo: s.estado === "error" ? (s.error ?? "no terminó") : undefined,
  }));
  const todasListas = participantes.length > 0 && participantes.every((p) => p.termino);
  const esperandoCambios = todasListas && sesiones.some((s) => hayCopia(s) && !cambios[s.id]);
  const sug = todasListas && !esperandoCambios ? sugerencia(participantes) : { id: null, motivo: "" };
  const archivos = archivosComparados(participantes);
  const [abierto, setAbierto] = useState<string | undefined>(undefined);
  const elegido = archivos.find((a) => a.ruta === abierto) ?? archivos[0];
  const algunaViva = sesiones.some((s) => enMarcha(s) || (hayCopia(s) && s.estado !== "error"));
  const enviar = () => { const t = texto.trim(); if (!t) return; setTexto(""); void decirATodas(grupo, t); };

  return (
    <div data-testid="a-varias" className="space-y-8">
      <header data-testid="coinciden" className="space-y-2">
        <p className="titular text-[clamp(1.25rem,2vw,1.625rem)] leading-snug">{grupo.tarea}</p>
        <p className="max-w-[50rem] text-base leading-relaxed text-tinta-2">{esperandoCambios ? "Comparando los cambios…" : frases(participantes).join(" ")}</p>
        {sug.motivo && <p data-testid="sugerencia" className="max-w-[50rem] text-base leading-relaxed text-tinta"><span className="font-medium">{sug.id ? "Esme sugiere: " : ""}</span>{sug.motivo}{sug.id ? " Es una regla, no un juicio sobre la calidad: mira los cambios antes de aplicar." : ""}</p>}
      </header>

      <ul aria-label="Cada IA" className="border-y border-raya">{sesiones.map((s) => <Fila key={s.id} s={s} grupo={grupo} cambios={cambios[s.id]?.cambios} sugerida={sug.id === s.id} />)}</ul>

      {archivos.length > 0 && elegido && (
        <section data-testid="donde-difieren">
          <h2 className="mb-3 text-base text-tinta-3">{archivos.some((a) => !a.igual) ? "Dónde difieren" : "Los cambios"}</h2>
          <Tabs.Root value={elegido.ruta} onValueChange={setAbierto}>
            <Tabs.List aria-label="Archivos cambiados" className="sin-barra mb-3 flex gap-1 overflow-x-auto border-b border-raya">
              {archivos.map((a) => (
                <Tabs.Trigger key={a.ruta} value={a.ruta} data-testid="pestana-archivo" data-igual={a.igual} className="flex flex-none items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm text-tinta-2 data-[state=active]:border-tinta data-[state=active]:font-medium data-[state=active]:text-tinta">
                  <span className="cifra">{a.ruta}</span>
                  <span className={cn("text-xs", a.igual ? "text-tinta-3" : "text-tinta")}>{a.igual ? "igual" : a.todas ? "distinto" : `solo ${a.quienes.length === 1 ? nombreModelo(sesiones.find((s) => s.id === a.quienes[0])?.modelo ?? "") : `${a.quienes.length}`}`}</span>
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            {archivos.map((a) => <Tabs.Content key={a.ruta} value={a.ruta}><ArchivoLadoALado ruta={a.ruta} sesiones={sesiones} cambios={cambios} igual={a.igual} /></Tabs.Content>)}
          </Tabs.Root>
        </section>
      )}

      {sesiones.some((s) => s.textos.length > 0) && (
        <section data-testid="lo-que-dijeron">
          <h2 className="mb-3 text-base text-tinta-3">Lo que dijo cada una</h2>
          <div className={cn("grid gap-x-8 gap-y-5", sesiones.length > 1 && "lg:grid-cols-2")}>
            {sesiones.filter((s) => s.textos.length > 0).map((s) => (
              <div key={s.id} className="min-w-0">
                <p className="mb-1.5 flex items-center gap-2 text-sm font-medium text-tinta"><Logo id={s.modelo} className="size-3.5" />{nombreModelo(s.modelo)}</p>
                <TextoIA texto={s.textos[s.textos.length - 1]!} />
              </div>
            ))}
          </div>
        </section>
      )}

      {algunaViva && (
        <form data-testid="decir-a-todas" onSubmit={(e) => { e.preventDefault(); enviar(); }} className="sticky bottom-0 -mx-1 flex items-end gap-2 bg-suelo/95 px-1 py-3 backdrop-blur">
          <textarea aria-label="Diles algo a todas" data-testid="decir-texto" rows={1} value={texto} onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }}
            placeholder={sesiones.some(enMarcha) ? "Diles algo a todas mientras trabajan…" : "Pídeles algo más a todas…"}
            className="max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-control border border-raya-fuerte bg-capa-1 px-3.5 py-2.5 text-base leading-snug outline-none [field-sizing:content] placeholder:text-tinta-3 focus:border-tinta" />
          <Boton type="submit" tono="principal" aria-label="Enviar a todas" disabled={!texto.trim()} className="size-11 px-0"><ArrowUp className="size-5" /></Boton>
        </form>
      )}
    </div>
  );
}
