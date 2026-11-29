// La vista de trabajo: un encargo entero en una pantalla. A la izquierda, la conversación tal como pasó (lo que pediste, lo que la IA
// hizo y dijo, lo que Esme comprobó) y la caja para seguir pidiendo. A la derecha, los cambios y la decisión: aplicarlos a tu
// carpeta o deshacerlos. En una ventana estrecha son dos pestañas.
import { ArrowLeft, ArrowUp, EllipsisVertical, Eye, FileText, LoaderCircle, PencilLine, RefreshCw, Square, Terminal, Undo2, Wrench } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Diff, Hunk, parseDiff } from "react-diff-view";
import { aplicar, cancelar, descartar, dirigir, queLoIntenteOtra, quitarDeCola, seguir, verificar } from "@/nucleo/acciones";
import { cliente, enMarcha, hayCopia, poner, useEsme, type Paso, type Sesion } from "@/nucleo/estado";
import { estadoDeIA, planDe } from "@/nucleo/comparar";
import { useAhora } from "@/nucleo/hooks";
import { nombreModelo } from "@/nucleo/proveedores";
import { dinero, duracion, ESTADO_EN_LLANO, hora, nombreCarpeta, plural, primeraLinea, TIPO_CAMBIO } from "@/nucleo/textos";
import type { Diferencia } from "@/nucleo/tipos";
import { Boton, Chip, cn } from "@/ui/base";
import { Logo } from "@/ui/Logo";
import { Sello } from "@/ui/Sello";
import { TarjetaNecesita } from "./Necesita";

type Accion = Extract<Paso, { t: "accion" }>;
const nombreIA = nombreModelo;
const CERRADOS = ["aplicada", "descartada", "cerrada"];

// ---- La conversación ---------------------------------------------------------------------------------------------------

/** Lo que hizo la IA en un paso, dicho en pasado (o en curso si aún no hay resultado). */
export function fraseDeAccion(a: Accion): { Icono: typeof Eye; verbo: string; objeto: string } {
  const p = (a.parametros ?? {}) as Record<string, unknown>;
  const ruta = typeof p.path === "string" ? p.path.replace(/^\.\//, "") : "";
  const hecho = a.ok !== undefined;
  if (a.nombre === "leer") return { Icono: Eye, verbo: hecho ? "Leyó" : "Leyendo", objeto: ruta };
  if (a.nombre === "escribir") return { Icono: FileText, verbo: hecho ? "Escribió" : "Escribiendo", objeto: ruta };
  if (a.nombre === "editar") return { Icono: PencilLine, verbo: hecho ? "Cambió" : "Cambiando", objeto: ruta };
  if (a.nombre === "ejecutar") return { Icono: Terminal, verbo: hecho ? "Ejecutó" : "Ejecutando", objeto: typeof p.command === "string" ? p.command : "" };
  return { Icono: Wrench, verbo: hecho ? "Usó" : "Usando", objeto: a.nombre };
}

function LineaAccion({ a }: { a: Accion }) {
  const { Icono, verbo, objeto } = fraseDeAccion(a);
  const detalle = a.salida?.trim();
  return (
    <li data-testid="accion" data-ok={a.ok === undefined ? "en-curso" : String(a.ok)}>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-baseline gap-2 rounded-control py-1 text-sm hover:bg-capa-2 [&::-webkit-details-marker]:hidden">
          <Icono aria-hidden className="size-3.5 flex-none translate-y-0.5 text-tinta-3" />
          <span className="flex-none text-tinta-2">{verbo}</span>
          <span className="cifra min-w-0 flex-1 truncate text-tinta">{objeto}</span>
          {a.ok === undefined ? <LoaderCircle aria-label="en curso" className="size-3.5 flex-none translate-y-0.5 animate-spin text-tinta-3" /> : a.ok === false ? <span className="flex-none font-medium text-tinta">salió con error</span> : null}
        </summary>
        {detalle ? <pre className="mt-1 mb-2 ml-5 max-h-64 overflow-auto rounded-control bg-capa-2 p-2.5 font-mono text-xs whitespace-pre-wrap text-tinta-2">{detalle.length > 6000 ? `${detalle.slice(0, 6000)}\n…` : detalle}</pre> : null}
      </details>
    </li>
  );
}

/** El texto de la IA con lo justo de formato: párrafos, listas, `código` y bloques de código. Nada de HTML de fuera. */
export function TextoIA({ texto }: { texto: string }) {
  const enLinea = (t: string, k: string): ReactNode[] => t.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((x, i) =>
    x.startsWith("`") && x.endsWith("`") && x.length > 2 ? <code key={`${k}-${i}`} className="cifra rounded-[4px] bg-capa-2 px-1 py-px text-[0.92em]">{x.slice(1, -1)}</code>
      : x.startsWith("**") && x.endsWith("**") && x.length > 4 ? <strong key={`${k}-${i}`} className="font-semibold">{x.slice(2, -2)}</strong> : <Fragment key={`${k}-${i}`}>{x}</Fragment>);
  const bloques: ReactNode[] = [];
  const partes = texto.split(/```[^\n]*\n?/);
  partes.forEach((parte, i) => {
    if (i % 2 === 1) { bloques.push(<pre key={`c${i}`} className="overflow-x-auto rounded-control bg-capa-2 p-3 font-mono text-xs leading-relaxed">{parte.replace(/\n$/, "")}</pre>); return; }
    let lista: string[] = [];
    const cerrarLista = (k: string) => { if (lista.length) { const ls = lista; lista = []; bloques.push(<ul key={k} className="list-disc space-y-1 pl-5">{ls.map((l, j) => <li key={j}>{enLinea(l, `${k}-${j}`)}</li>)}</ul>); } };
    parte.split(/\n{2,}/).forEach((parrafo, j) => {
      const lineas = parrafo.split("\n").filter((l) => l.trim() !== "");
      if (lineas.length === 0) return;
      if (lineas.every((l) => /^\s*(?:[-*•]|\d+[.)])\s+/.test(l))) { lista.push(...lineas.map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""))); cerrarLista(`l${i}-${j}`); return; }
      cerrarLista(`l${i}-${j}`);
      bloques.push(<p key={`p${i}-${j}`}>{enLinea(lineas.join(" ").replace(/^#{1,6}\s+/, ""), `p${i}-${j}`)}</p>);
    });
  });
  return <div data-testid="texto-ia" className="max-w-[42rem] space-y-3 text-base leading-relaxed text-tinta">{bloques}</div>;
}

const CIERRE: Record<string, string> = {
  cancelada: "La paraste. Lo hecho hasta ahí sigue en la copia.", cortada: "Se quedó a medias porque Esme se cerró. Puedes pedirle que siga.",
  aplicada: "Aplicado a tu carpeta.", descartada: "Deshecho. Tu carpeta nunca se tocó.",
};

function Hilo({ s, carpeta, verCambios }: { s: Sesion; carpeta?: string | undefined; verCambios: () => void }) {
  const caja = useRef<HTMLDivElement>(null);
  const pegado = useRef(true);
  const marcha = enMarcha(s);
  const ahora = useAhora(marcha);
  const ultimo = s.hilo.at(-1);
  // El reloj cuenta desde la última petición, no desde que se creó el encargo.
  const desde = s.hilo.findLast((p) => p.t === "pedido")?.en ?? s.inicio ?? s.creada;
  const pulso = `${s.hilo.length}-${ultimo?.t === "accion" ? String(ultimo.ok) : ""}-${s.estado}-${s.aprobaciones.length}`;
  useEffect(() => { const el = caja.current; if (el && pegado.current) el.scrollTop = el.scrollHeight; }, [pulso]);
  // Las acciones seguidas van juntas, como una lista apretada.
  const grupos = useMemo(() => {
    const g: (Paso | Accion[])[] = [];
    for (const p of s.hilo) { const u = g.at(-1); if (p.t === "accion") { if (Array.isArray(u)) u.push(p); else g.push([p]); } else g.push(p); }
    return g;
  }, [s.hilo, pulso]);
  const plan = useEsme((e) => planDe(e.planes, s.modelo));
  const pendiente = hayCopia(s) && !marcha && s.estado !== "error";
  return (
    <div ref={caja} data-testid="hilo" onScroll={(e) => { const el = e.currentTarget; pegado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96; }} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-8">
      <div className="mx-auto max-w-[44rem] space-y-5">
        {s.hilo.length === 0 && <p className="text-base text-tinta-3">{marcha ? "Preparando la copia de tu carpeta…" : "Este encargo no tiene conversación guardada."}</p>}
        {grupos.map((g, i) => {
          if (Array.isArray(g)) return <ol key={`a${i}`} className="border-l border-raya pl-3">{g.map((a) => <LineaAccion key={a.id} a={a} />)}</ol>;
          switch (g.t) {
            case "pedido": return g.de === "esme" ? null : (
              <div key={i} data-testid="pedido" className={cn(i > 0 && "border-t border-raya pt-5")}>
                <p className="flex items-baseline gap-2 text-sm text-tinta-3"><span>Pediste</span><span className="cifra">{hora(g.en)}</span></p>
                <p className="titular mt-1 text-[1.3rem] leading-snug text-tinta">{g.texto}</p>
              </div>
            );
            case "nota": return <div key={i} data-testid="nota"><p className="text-sm text-tinta-3">Le dijiste mientras trabajaba</p><p className="titular mt-1 text-[1.1rem] leading-snug">{g.texto}</p></div>;
            case "texto": return <TextoIA key={i} texto={g.texto} />;
            case "reintento": return <p key={i} data-testid="reintento" className="flex items-start gap-2 text-sm text-tinta-2"><RefreshCw aria-hidden className="mt-0.5 size-3.5 flex-none" />{g.clase === "limite" ? "La IA estaba saturada." : "Falló la conexión con la IA."} Esme esperó y volvió a intentarlo ({g.intento} de {g.maximo}).</p>;
            case "comprobacion": return g.recibo.veredicto === "comprobado" ? <p key={i} data-testid="comprobacion" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base"><Sello recibo={g.recibo} compacto /><span className="text-tinta-2">Esme corrió {g.recibo.comprobaciones.length === 1 ? "la comprobación" : `las ${g.recibo.comprobaciones.length} comprobaciones`} de tu carpeta{g.recibo.comprobaciones[0] ? <> (<span className="cifra text-sm">{g.recibo.comprobaciones.map((c) => c.orden).join(", ")}</span>)</> : null}.</span></p> : <Sello key={i} recibo={g.recibo} />;
            case "arreglo": return <p key={i} data-testid="arreglo" className="flex items-start gap-2 text-base text-tinta"><RefreshCw aria-hidden className="mt-1 size-4 flex-none" /><span>Esme le devolvió el fallo a la IA para que lo arregle sola. Intento {g.intento} de {g.de}.</span></p>;
            case "arreglo-fin": return g.resultado === "atascado" ? <p key={i} className="text-base text-tinta">Esme dejó de insistir: {/mismo fallo/i.test(g.motivo) ? "la IA repitió el mismo fallo dos veces." : "se acabaron los intentos y sigue sin pasar."}</p> : null;
            case "cierre": return g.estado === "error" ? (
              <div key={i} data-testid="no-termino" className="border-l-[3px] border-tinta py-1 pl-4">
                <p className="titular text-[1.25rem]">No terminó</p>
                <p className="mt-1 max-w-[36rem] text-base leading-relaxed text-tinta-2">{g.motivo ?? "La IA devolvió un error."}</p>
                {i === grupos.length - 1 && <div className="mt-3 flex flex-wrap gap-2"><Boton tono="fuerte" talla="s" data-testid="otra" onClick={() => void queLoIntenteOtra(s.id)}>Que lo intente otra IA</Boton><Boton tono="borde" talla="s" onClick={() => void seguir(s.id, "Inténtalo otra vez.")}>Probar otra vez con la misma</Boton></div>}
              </div>
            ) : <p key={i} data-testid="cierre" className="text-base text-tinta-2">{g.estado === "aplicada" && carpeta ? `Aplicado a tu carpeta ${nombreCarpeta(carpeta)}.` : CIERRE[g.estado]}</p>;
          }
        })}
        {s.aprobaciones.map((a) => <TarjetaNecesita key={a.id} a={a} modelo={s.modelo} />)}
        {marcha && (
          <div data-testid="en-vivo" className="space-y-2">
            <p className="flex items-center gap-2 text-sm text-tinta-2"><span aria-hidden className="punto-trabaja inline-block size-2 rounded-full bg-tinta" />{nombreIA(s.modelo)}: {estadoDeIA(s).texto.replace(/^Pensando$/, "pensando")} <span className="cifra text-tinta-3">{duracion(ahora - desde)}</span></p>
            {plan && <p data-testid="plan" className="text-sm text-tinta-3">{plan}.</p>}
            {s.cola.map((c) => <p key={c.id} className="flex items-center gap-2 text-sm text-tinta-2"><span className="min-w-0 flex-1 truncate">Le dijiste: «{c.texto}». Lo leerá en cuanto termine el paso.</span><Boton tono="fantasma" talla="s" onClick={() => void quitarDeCola(s.id, c.id)}>Quitar</Boton></p>)}
          </div>
        )}
        {pendiente && <p className="text-base text-tinta-2 lg:hidden">Los cambios están en una copia, sin aplicar. <button className="font-medium text-tinta underline decoration-1 underline-offset-4" onClick={verCambios}>Ver los cambios y decidir</button>.</p>}
      </div>
    </div>
  );
}

/** La caja de abajo: con la IA trabajando, le hablas sin pararla; cuando acabó, pides lo siguiente sobre la misma tarea. */
function Componer({ s, carpeta }: { s: Sesion; carpeta?: string | undefined }) {
  const [texto, setTexto] = useState("");
  const marcha = enMarcha(s);
  if (CERRADOS.includes(s.estado)) {
    return (
      <div data-testid="componer-cerrado" className="flex flex-wrap items-center gap-3 border-t border-raya px-4 py-3 md:px-8">
        <p className="min-w-0 flex-1 text-sm text-tinta-2">Este encargo ya está cerrado.</p>
        <Boton tono="suave" talla="s" onClick={() => { if (carpeta) poner("carpeta", carpeta); poner("pantalla", "pedir"); }}>Pedir otra cosa{carpeta ? ` en ${nombreCarpeta(carpeta)}` : ""}</Boton>
      </div>
    );
  }
  const enviar = () => { const t = texto.trim(); if (!t) return; setTexto(""); void (marcha ? dirigir(s.id, t) : seguir(s.id, t)); };
  return (
    <form data-testid="componer" onSubmit={(e) => { e.preventDefault(); enviar(); }} className="border-t border-raya px-4 py-3 md:px-8">
      <div className="mx-auto flex max-w-[44rem] items-end gap-2">
        <textarea
          aria-label={marcha ? "Dile algo a la IA mientras trabaja" : "Pide algo más sobre esta tarea"} data-testid="componer-texto" rows={1} value={texto}
          onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }}
          placeholder={marcha ? "Dile algo mientras trabaja…" : "Pide algo más sobre esta tarea…"}
          className="max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-control border border-raya-fuerte bg-capa-1 px-3.5 py-2.5 text-base leading-snug outline-none [field-sizing:content] placeholder:text-tinta-3 focus:border-tinta"
        />
        {marcha && <Boton tono="borde" data-testid="parar" className="h-11" onClick={() => void cancelar(s.id)}><Square className="size-3.5" />Parar</Boton>}
        <Boton type="submit" tono="principal" aria-label="Enviar" data-testid="componer-enviar" disabled={!texto.trim()} className="size-11 px-0"><ArrowUp className="size-5" /></Boton>
      </div>
    </form>
  );
}

// ---- Los cambios y la decisión -------------------------------------------------------------------------------------

type Dif = { archivos: Diferencia[]; parche: string; truncado: boolean };

/** Pide la diferencia de la copia: al abrir, cada vez que la IA termina de tocar algo y cuando cambia el estado. */
function useDiferencia(s: Sesion): { d: Dif | null; avisos: string[] } {
  const [d, setD] = useState<Dif | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const tocadas = s.hilo.filter((p) => p.t === "accion" && p.ok !== undefined && p.nombre !== "leer").length;
  useEffect(() => {
    if (s.estado === "creando" || CERRADOS.includes(s.estado)) return; // sin copia todavía, o ya sin copia: se queda lo último visto
    let vivo = true;
    const t = setTimeout(() => {
      let c; try { c = cliente(); } catch { return; } // aún sin conexión: se pedirá al cambiar el estado
      void c.llamar("copia.diferencia", { sesion: s.id, maxParche: 120_000 }).then((a) => { if (vivo) setD(a as Dif); }).catch(() => undefined);
      void c.llamar("copia.avisos", { sesion: s.id }).then((b) => { if (vivo) setAvisos((b as { avisos: string[] }).avisos); }).catch(() => undefined);
    }, 150);
    return () => { vivo = false; clearTimeout(t); };
  }, [s.id, s.estado, tocadas]);
  return { d, avisos };
}

function Archivos({ d }: { d: Dif }) {
  const ficheros = useMemo(() => { try { return parseDiff(d.parche, { nearbySequences: "zip" }); } catch { return []; } }, [d.parche]);
  const tipoDe = (ruta: string) => d.archivos.find((a) => a.ruta === ruta)?.tipo;
  if (d.archivos.length === 0) return <p className="text-base text-tinta-3">Todavía no cambió ningún archivo.</p>;
  return (
    <div data-testid="archivos" className="space-y-3">
      {ficheros.map((f, i) => {
        const ruta = f.type === "delete" ? f.oldPath : f.newPath;
        const mas = f.hunks.reduce((n, h) => n + h.changes.filter((c) => c.type === "insert").length, 0);
        const menos = f.hunks.reduce((n, h) => n + h.changes.filter((c) => c.type === "delete").length, 0);
        const tipo = tipoDe(ruta);
        return (
          <details key={`${ruta}-${i}`} open={ficheros.length <= 4 || i === 0} data-testid="archivo" className="overflow-hidden rounded-control border border-raya bg-suelo">
            <summary className="flex cursor-pointer list-none items-center gap-2 bg-capa-2 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
              <span className="cifra min-w-0 flex-1 truncate text-tinta">{ruta}</span>
              {tipo && tipo !== "modificado" && <Chip>{TIPO_CAMBIO[tipo]}</Chip>}
              <span className="cifra flex-none text-xs text-tinta-2">+{mas} −{menos}</span>
            </summary>
            <div className="overflow-x-auto"><Diff viewType="unified" diffType={f.type} hunks={f.hunks}>{(hunks) => hunks.map((h) => <Hunk key={h.content} hunk={h} />)}</Diff></div>
          </details>
        );
      })}
      {ficheros.length === 0 && d.archivos.map((a) => <p key={a.ruta} className="cifra text-sm">{a.ruta} <span className="text-tinta-3">({TIPO_CAMBIO[a.tipo]})</span></p>)}
      {d.truncado && <p className="text-xs text-tinta-3">Los cambios son largos: se enseña solo el principio.</p>}
    </div>
  );
}

/** La decisión, dicha sin rodeos: dónde están los cambios ahora y qué pasa con cada botón. */
function Decision({ s, carpeta, cuantos }: { s: Sesion; carpeta?: string | undefined; cuantos: number }) {
  const marcha = enMarcha(s);
  const lugar = carpeta ? <span className="font-medium text-tinta">{nombreCarpeta(carpeta)}</span> : "tu carpeta";
  if (s.estado === "aplicada") return <p data-testid="decision" data-estado="aplicada" className="text-base text-tinta">Aplicado. Los cambios ya están en {lugar}.</p>;
  if (s.estado === "descartada") return <p data-testid="decision" data-estado="descartada" className="text-base text-tinta-2">Deshecho. {carpeta ? <>Tu carpeta {lugar}</> : "Tu carpeta"} nunca se tocó.</p>;
  if (marcha) return <p data-testid="decision" data-estado="en-marcha" className="text-base text-tinta-2">La IA trabaja en una copia. {carpeta ? <>Tu carpeta {lugar}</> : "Tu carpeta"} no se toca hasta que tú lo decidas.</p>;
  if (!hayCopia(s)) return null;
  const noPaso = s.verificacion?.veredicto === "no-paso";
  const sinCambios = cuantos === 0;
  return (
    <div data-testid="decision" data-estado="pendiente" className="space-y-3">
      <Sello recibo={s.verificacion} arreglo={s.arreglo} />
      <p className="text-base leading-relaxed text-tinta-2">{sinCambios ? <>No hay cambios que aplicar. {carpeta ? <>Tu carpeta {lugar}</> : "Tu carpeta"} sigue igual.</> : <>{plural(cuantos, "archivo cambiado", "archivos cambiados")} en una copia. {carpeta ? <>Tu carpeta {lugar}</> : "Tu carpeta"} sigue igual hasta que decidas.</>}</p>
      <div className="flex flex-wrap items-center gap-2" data-testid="botones">
        {!sinCambios && <Boton data-testid="quedarmelo" tono={noPaso ? "borde" : "principal"} onClick={() => void aplicar(s.id)}>Aplicar a mi carpeta</Boton>}
        <Boton data-testid="deshacer" tono="borde" onClick={() => void descartar(s.id)}><Undo2 className="size-4" />Deshacer</Boton>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild><Boton tono="fantasma" talla="i" aria-label="Más opciones"><EllipsisVertical className="size-4" /></Boton></DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={6} className="z-[80] min-w-56 rounded-control border border-raya-fuerte bg-capa-1 p-1 shadow-hoja">
              {([["Que lo intente otra IA", () => void queLoIntenteOtra(s.id)], ["Comprobar otra vez", () => void verificar(s.id)]] as const).map(([t, f]) => <DropdownMenu.Item key={t} onSelect={f} className="cursor-pointer rounded-[4px] px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-capa-3">{t}</DropdownMenu.Item>)}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      {noPaso && !sinCambios && <p className="text-sm text-tinta-2">La comprobación no pasó. Puedes aplicarlo igual, pero lo normal es pedirle abajo que lo arregle.</p>}
    </div>
  );
}

// ---- La pantalla ---------------------------------------------------------------------------------------------------

export function Trabajo({ id }: { id: string }) {
  const s = useEsme((e) => e.sesiones.get(id));
  const carpeta = useEsme((e) => e.meta[id]?.carpeta);
  const [pestana, setPestana] = useState<"hilo" | "cambios">("hilo");
  if (!s) return <div className="p-8"><p className="text-tinta-3">No encuentro ese encargo.</p><Boton className="mt-3" onClick={() => poner("pantalla", "encargos")}>Ver tus encargos</Boton></div>;
  return <Mesa s={s} carpeta={carpeta} pestana={pestana} setPestana={setPestana} />;
}

function Mesa({ s, carpeta, pestana, setPestana }: { s: Sesion; carpeta?: string | undefined; pestana: "hilo" | "cambios"; setPestana: (p: "hilo" | "cambios") => void }) {
  const { d, avisos } = useDiferencia(s);
  const marcha = enMarcha(s);
  const cuantos = d?.archivos.length ?? 0;
  const estado = marcha ? "Trabajando" : hayCopia(s) && s.estado === "terminada" ? "Pendiente de decidir" : ESTADO_EN_LLANO[s.estado] ?? s.estado;
  const tab = (p: "hilo" | "cambios", t: string) => <button role="tab" aria-selected={pestana === p} data-testid={`pestana-${p}`} onClick={() => setPestana(p)} className={cn("h-10 flex-1 border-b-2 text-base", pestana === p ? "border-tinta font-medium text-tinta" : "border-transparent text-tinta-2")}>{t}</button>;
  return (
    <div data-testid="trabajo" data-sesion={s.id} data-estado={s.estado} className="flex h-full min-h-0 flex-col pb-14 md:pb-0">
      <header className="flex flex-none items-center gap-3 border-b border-raya px-3 py-2.5 md:px-6">
        <Boton tono="fantasma" talla="i" aria-label="Volver a tus encargos" data-testid="volver" onClick={() => poner("pantalla", "encargos")}><ArrowLeft className="size-5" /></Boton>
        <div className="min-w-0 flex-1">
          <h1 data-testid="titulo-trabajo" className="truncate text-base font-medium text-tinta">{primeraLinea(s.tarea, 160) || "Encargo"}</h1>
          <p className="flex items-center gap-1.5 truncate text-sm text-tinta-2"><Logo id={s.modelo} className="size-3.5 flex-none" /><span className="truncate">{nombreIA(s.modelo)}{carpeta ? <> en una copia de <span className="text-tinta">{nombreCarpeta(carpeta)}</span></> : null}</span></p>
        </div>
        <span className="cifra hidden flex-none text-xs text-tinta-3 sm:block">{dinero(s.coste)}</span>
        <Chip vivo={estado === "Pendiente de decidir"} className="flex-none">{estado}</Chip>
      </header>
      <div role="tablist" className="flex flex-none border-b border-raya px-3 lg:hidden">{tab("hilo", "Conversación")}{tab("cambios", cuantos > 0 ? `Cambios (${cuantos})` : "Cambios")}</div>
      <div className="flex min-h-0 flex-1">
        <section aria-label="Conversación" className={cn("min-h-0 min-w-0 flex-1 flex-col", pestana === "hilo" ? "flex" : "hidden lg:flex")}>
          <Hilo s={s} carpeta={carpeta} verCambios={() => setPestana("cambios")} />
          <Componer s={s} carpeta={carpeta} />
        </section>
        <aside aria-label="Cambios" data-testid="panel-cambios" className={cn("min-h-0 w-full flex-none flex-col overflow-y-auto bg-capa-1 lg:w-[46%] lg:max-w-[52rem] lg:border-l lg:border-raya", pestana === "cambios" ? "flex" : "hidden lg:flex")}>
          <div className="space-y-5 px-4 py-5 md:px-6">
            <Decision s={s} carpeta={carpeta} cuantos={cuantos} />
            {avisos.map((a) => <p key={a} className="text-sm text-tinta">{a.replace(/^AVISO:\s*/, "")}</p>)}
            <div>
              <h2 className="mb-2 text-base text-tinta-3">{cuantos > 0 ? plural(cuantos, "archivo cambiado", "archivos cambiados") : "Cambios"}</h2>
              {d ? <Archivos d={d} /> : <p className="text-base text-tinta-3">{CERRADOS.includes(s.estado) ? "La copia de este encargo ya no existe: los cambios se aplicaron o se deshicieron." : "Aquí aparecen los archivos según la IA los cambia."}</p>}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
