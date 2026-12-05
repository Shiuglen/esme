// Esme v5.0 Lab — Super-Navegador Espacial Integrado ("Esme Roam").
// Lienzo infinito punteado donde YouTube, sitios web, notas de agente y artefactos viven como tarjetas
// conectadas por cables Bézier: "pulling links out" para ramificar, auto-sleep de RAM fuera de vista,
// omnibar flotante Liquid Glass y puente directo hacia el Consejo ×3.
import {
  ArrowUpRight,
  Compass,
  Columns2,
  Globe,
  Layers,
  Minus,
  Moon,
  Play,
  Plus,
  Search,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react";
import type React from "react";
import { useMemo, useRef, useState } from "react";
import type { ArtefactoV4, ClienteV4 } from "../cliente-v4";

export interface NodoRoamV4 {
  readonly id: string;
  readonly tipo: "youtube" | "web" | "nota" | "artefacto";
  readonly titulo: string;
  readonly dominio: string;
  readonly url?: string;
  readonly embedSeguroUrl?: string;
  readonly resumen: string;
  readonly padreId: string | null;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly enlacesSalientes: readonly { readonly titulo: string; readonly url: string }[];
}

export interface PropsLienzoEspacialRoamV4 {
  readonly cliente: ClienteV4;
  readonly artefactos: readonly ArtefactoV4[];
  readonly onEnviarAConsejo: (prompt: string) => void;
  readonly onAbrirArtefacto: (art: ArtefactoV4) => void;
}

const NODOS_INICIALES: readonly NodoRoamV4[] = [
  {
    id: "roam-root-yt",
    tipo: "youtube",
    titulo: "Investigación Espacial · Video en Lienzo",
    dominio: "youtube.com",
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    resumen: "Cada pestaña es un lugar para deambular, no una parada fija. Arrastra esta tarjeta o saca enlaces hacia el lienzo.",
    padreId: null,
    x: 72,
    y: 78,
    w: 330,
    enlacesSalientes: [
      { titulo: "Paper ACM Orca · Malleable Spaces", url: "https://dl.acm.org" },
      { titulo: "Design Engineering Craft", url: "https://rauno.me" },
    ],
  },
  {
    id: "roam-nota-agente",
    tipo: "nota",
    titulo: "Síntesis del Agente Espacial",
    dominio: "esme.roam",
    resumen: "Los nodos fuera del viewport entran en auto-sleep automático (0 MB de iframe) y despiertan al volver. Puedes enviar todo el grafo al Consejo ×3.",
    padreId: "roam-root-yt",
    x: 470,
    y: 120,
    w: 295,
    enlacesSalientes: [
      { titulo: "Explorar WebMCP W3C", url: "https://webmachinelearning.github.io" },
    ],
  },
];

function extraerYoutubeLocal(raw: string): string | null {
  try {
    const u = new URL(raw);
    const h = u.hostname.toLowerCase();
    if (h === "youtu.be") {
      const id = u.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (h.endsWith("youtube.com") || h.endsWith("youtube-nocookie.com")) {
      const v = u.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = /^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/.exec(u.pathname);
      if (m?.[1]) return m[1];
    }
  } catch { /* no es URL */ }
  return null;
}

export function LienzoEspacialRoamV4({
  cliente,
  artefactos,
  onEnviarAConsejo,
  onAbrirArtefacto,
}: PropsLienzoEspacialRoamV4): React.JSX.Element {
  const [nodos, setNodos] = useState<readonly NodoRoamV4[]>(NODOS_INICIALES);
  const [consulta, setConsulta] = useState("");
  const [cargando, setCargando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [videosActivos, setVideosActivos] = useState<Readonly<Record<string, boolean>>>({});

  const arrastreRef = useRef<{
    tipo: "pan" | "nodo";
    id?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const nodosConArtefactos = useMemo<readonly NodoRoamV4[]>(() => {
    const extra: NodoRoamV4[] = artefactos.slice(0, 2).map((art, idx) => ({
      id: `roam-art-${art.id}`,
      tipo: "artefacto",
      titulo: art.titulo,
      dominio: `${art.tipo} · v${art.version ?? 1}`,
      resumen: "Artefacto vivo de tu sesión listo para abrir o comparar en el lienzo.",
      padreId: "roam-nota-agente",
      x: 470 + idx * 44,
      y: 345 + idx * 140,
      w: 295,
      enlacesSalientes: [],
    }));
    return [...nodos, ...extra];
  }, [artefactos, nodos]);

  const mapaNodos = useMemo(() => new Map(nodosConArtefactos.map((n) => [n.id, n])), [nodosConArtefactos]);

  const conexiones = useMemo(() => {
    const paths: { id: string; d: string }[] = [];
    for (const n of nodosConArtefactos) {
      if (!n.padreId) continue;
      const p = mapaNodos.get(n.padreId);
      if (!p) continue;
      const x1 = p.x + p.w;
      const y1 = p.y + 64;
      const x2 = n.x;
      const y2 = n.y + 64;
      const cx = (x1 + x2) / 2;
      paths.push({ id: `${p.id}->${n.id}`, d: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}` });
    }
    return paths;
  }, [mapaNodos, nodosConArtefactos]);

  const agregarDestinoAlLienzo = async (entrada: string, padreId: string | null = null, xSug?: number, ySug?: number) => {
    const limpia = entrada.trim();
    if (!limpia) return;
    setCargando(true);
    setAviso(null);
    const padre = padreId ? mapaNodos.get(padreId) : null;
    const x = xSug ?? (padre ? padre.x + padre.w + 88 : 110 + (nodos.length % 3) * 340);
    const y = ySug ?? (padre ? padre.y + ((nodos.length % 3) - 1) * 90 : 96 + Math.floor(nodos.length / 3) * 230);

    try {
      const r = await cliente.inspeccionarRoam(limpia);
      if (r.ok && r.nodo) {
        const nuevo: NodoRoamV4 = {
          id: `roam-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          tipo: r.nodo.tipo,
          titulo: r.nodo.titulo,
          dominio: r.nodo.dominio,
          url: r.nodo.url,
          embedSeguroUrl: r.nodo.embedSeguroUrl,
          resumen: r.nodo.resumen,
          padreId,
          x,
          y,
          w: r.nodo.tipo === "youtube" ? 340 : 305,
          enlacesSalientes: r.nodo.enlacesSalientes,
        };
        setNodos((prev) => [...prev, nuevo]);
        setConsulta("");
        return;
      }
      // Fallback local seguro sin red externa si Faro no está conectado
      const ytId = extraerYoutubeLocal(limpia);
      const esUrl = /^https?:\/\//i.test(limpia);
      const dom = esUrl ? (() => { try { return new URL(limpia).hostname; } catch { return "web"; } })() : "esme.roam";
      const nuevo: NodoRoamV4 = {
        id: `roam-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        tipo: ytId ? "youtube" : esUrl ? "web" : "nota",
        titulo: ytId ? `YouTube · ${ytId}` : esUrl ? dom : limpia.slice(0, 64),
        dominio: dom,
        url: esUrl ? limpia : undefined,
        embedSeguroUrl: ytId ? `https://www.youtube-nocookie.com/embed/${ytId}` : undefined,
        resumen: r.error || (ytId ? "Video fijado en el lienzo espacial." : "Tarjeta espacial lista para ramificar o enviar al Consejo ×3."),
        padreId,
        x,
        y,
        w: ytId ? 340 : 300,
        enlacesSalientes: esUrl ? [{ titulo: `Explorar sub-ruta en ${dom}`, url: limpia }] : [],
      };
      setNodos((prev) => [...prev, nuevo]);
      setConsulta("");
    } finally {
      setCargando(false);
    }
  };

  const onMouseMoveLienzo = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = arrastreRef.current;
    if (!a) return;
    const dx = (e.clientX - a.startX) / zoom;
    const dy = (e.clientY - a.startY) / zoom;
    if (a.tipo === "pan") {
      setPan({ x: a.origX + (e.clientX - a.startX), y: a.origY + (e.clientY - a.startY) });
    } else if (a.tipo === "nodo" && a.id) {
      setNodos((prev) => prev.map((n) => (n.id === a.id ? { ...n, x: Math.round(a.origX + dx), y: Math.round(a.origY + dy) } : n)));
    }
  };

  const enviarGrafoAlConsejo = () => {
    const resumen = nodosConArtefactos
      .map((n, i) => `${i + 1}. [${n.tipo}] ${n.titulo} (${n.dominio}): ${n.resumen}${n.url ? ` — ${n.url}` : ""}`)
      .join("\n");
    onEnviarAConsejo(`Sintetiza y conecta en profundidad las fuentes de mi lienzo espacial Esme Roam:\n\n${resumen}`);
  };

  const agregarNotaRapida = () => {
    const nuevo: NodoRoamV4 = {
      id: `roam-nota-${Date.now()}`,
      tipo: "nota",
      titulo: `Hipótesis de laboratorio #${nodos.length + 1}`,
      dominio: "nota.espacial",
      resumen: "Conecta esta hipótesis con un video o sitio web para contrastarla en el Consejo ×3.",
      padreId: nodos[nodos.length - 1]?.id ?? null,
      x: 160 + (nodos.length % 3) * 320,
      y: 330,
      w: 270,
      enlacesSalientes: [],
    };
    setNodos((prev) => [...prev, nuevo]);
  };

  return (
    <section
      data-testid="v4-lienzo-roam"
      aria-label="Super-navegador espacial Esme Roam"
      onMouseMove={onMouseMoveLienzo}
      onMouseUp={() => { arrastreRef.current = null; }}
      onMouseLeave={() => { arrastreRef.current = null; }}
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest("[data-roam-card],[data-roam-ui]")) return;
        arrastreRef.current = { tipo: "pan", startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
      }}
      className="v4-halftone-bg relative h-full min-h-0 flex-1 overflow-hidden select-none"
      style={{ backgroundColor: "var(--v4-bg)" }}
    >
      {/* Píldora flotante superior derecha: Agente Espacial + Consejo ×3 */}
      <div
        data-roam-ui="1"
        className="v4-glass absolute top-4 right-5 z-20 flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-1.5"
        style={{ borderColor: "var(--v4-border-strong)" }}
      >
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: "var(--v4-accent-text)" }}>
          <Compass className="size-3.5" />
          <span>Esme Roam · {nodosConArtefactos.length} nodos</span>
        </span>
        <button
          type="button"
          data-testid="v4-roam-nueva-nota"
          onClick={agregarNotaRapida}
          className="v4-btn v4-hairline inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
          style={{ color: "var(--v4-text-2)" }}
        >
          <StickyNote className="size-3" />
          <span>Nota</span>
        </button>
        <button
          type="button"
          data-testid="v4-roam-enviar-consejo"
          onClick={enviarGrafoAlConsejo}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
          style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
        >
          <Columns2 className="size-3" />
          <span>Enviar lienzo al Consejo ×3</span>
        </button>
      </div>

      {/* Escenario transformable (pan + zoom) */}
      <div
        className="relative h-full w-full origin-top-left"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
      >
        {/* Cables Bézier conectando tarjetas */}
        <svg className="pointer-events-none absolute inset-0 h-[1600px] w-[2400px] overflow-visible" aria-hidden="true">
          {conexiones.map((c) => (
            <path
              key={c.id}
              d={c.d}
              fill="none"
              stroke="var(--v4-accent)"
              strokeOpacity="0.55"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ))}
        </svg>

        {/* Tarjetas vivas del lienzo */}
        {nodosConArtefactos.map((n) => {
          const dormida = n.x + pan.x < -380 || n.x + pan.x > 1350 || n.y + pan.y < -320 || n.y + pan.y > 900;
          const esArt = n.tipo === "artefacto";
          const artMatch = esArt ? artefactos.find((a) => `roam-art-${a.id}` === n.id) : null;
          return (
            <article
              key={n.id}
              data-roam-card="1"
              data-testid={`v4-roam-nodo-${n.id}`}
              style={{
                left: `${n.x}px`,
                top: `${n.y}px`,
                width: `${n.w}px`,
                backgroundColor: "var(--v4-surface)",
                borderColor: n.tipo === "youtube" ? "var(--v4-accent)" : "var(--v4-border-strong)",
              }}
              className="absolute flex flex-col gap-2.5 rounded-2xl border p-3.5 shadow-xl"
            >
              {/* Barra de arrastre de tarjeta */}
              <div
                onMouseDown={(e) => {
                  if (esArt) return;
                  arrastreRef.current = { tipo: "nodo", id: n.id, startX: e.clientX, startY: e.clientY, origX: n.x, origY: n.y };
                }}
                className="flex cursor-grab items-center justify-between gap-2 active:cursor-grabbing"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium" style={{ color: "var(--v4-accent-text)" }}>
                  {n.tipo === "youtube" ? <Play className="size-3 shrink-0" /> : n.tipo === "artefacto" ? <Layers className="size-3 shrink-0" /> : n.tipo === "nota" ? <Sparkles className="size-3 shrink-0" /> : <Globe className="size-3 shrink-0" />}
                  <span className="v4-mono truncate">{n.dominio}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <span
                    className="v4-mono inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9.5px]"
                    style={{ backgroundColor: "var(--v4-surface-2)", color: dormida ? "var(--v4-text-3)" : "var(--v4-ok)" }}
                  >
                    {dormida && <Moon className="size-2.5" />}
                    <span>{dormida ? "reposo 0 MB" : "vivo"}</span>
                  </span>
                  {!esArt && (
                    <button
                      type="button"
                      aria-label={`Cerrar tarjeta ${n.titulo}`}
                      onClick={() => setNodos((prev) => prev.filter((x) => x.id !== n.id))}
                      className="rounded p-0.5 opacity-60 hover:opacity-100"
                      style={{ color: "var(--v4-text-3)" }}
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              </div>

              <h3 className="text-[13.5px] leading-snug font-semibold" style={{ color: "var(--v4-text)" }}>
                {n.titulo}
              </h3>

              {/* Vista previa YouTube segura con activación bajo demanda (0 MB en reposo) */}
              {n.tipo === "youtube" && (
                <div className="v4-hairline overflow-hidden rounded-xl border" style={{ backgroundColor: "var(--v4-surface-2)" }}>
                  {videosActivos[n.id] && n.embedSeguroUrl && !dormida ? (
                    <iframe
                      title={n.titulo}
                      src={n.embedSeguroUrl}
                      sandbox="allow-scripts allow-presentation"
                      referrerPolicy="no-referrer"
                      className="h-[172px] w-full border-0"
                    />
                  ) : (
                    <button
                      type="button"
                      data-testid={`v4-roam-play-${n.id}`}
                      onClick={() => setVideosActivos((prev) => ({ ...prev, [n.id]: true }))}
                      className="flex h-[132px] w-full flex-col items-center justify-center gap-2 text-[12px]"
                      style={{ color: "var(--v4-text-2)" }}
                    >
                      <span
                        className="inline-flex size-10 items-center justify-center rounded-full"
                        style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}
                      >
                        <Play className="size-4 fill-current" />
                      </span>
                      <span>Activar reproductor espacial (youtube-nocookie)</span>
                    </button>
                  )}
                </div>
              )}

              <p className="text-[12px] leading-relaxed" style={{ color: "var(--v4-text-2)" }}>
                {n.resumen}
              </p>

              {/* Pulling links out: sacar enlaces hacia nuevas tarjetas conectadas */}
              {n.enlacesSalientes.length > 0 && (
                <div className="space-y-1 border-t pt-2" style={{ borderColor: "var(--v4-border)" }}>
                  <div className="v4-mono text-[9.5px] uppercase tracking-wider" style={{ color: "var(--v4-text-3)" }}>
                    Sacar enlace al lienzo
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {n.enlacesSalientes.map((lnk, idx) => (
                      <button
                        key={`${n.id}-lnk-${idx}`}
                        type="button"
                        data-testid={`v4-roam-pull-${n.id}-${idx}`}
                        onClick={() => void agregarDestinoAlLienzo(lnk.url, n.id)}
                        className="v4-btn v4-hairline inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
                        style={{ backgroundColor: "var(--v4-surface-2)", color: "var(--v4-accent-text)" }}
                      >
                        <ArrowUpRight className="size-3 shrink-0" />
                        <span className="truncate">{lnk.titulo}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {artMatch && (
                <button
                  type="button"
                  onClick={() => onAbrirArtefacto(artMatch)}
                  className="v4-btn v4-hairline-strong self-start rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                  style={{ color: "var(--v4-accent-text)" }}
                >
                  Abrir artefacto vivo
                </button>
              )}
            </article>
          );
        })}
      </div>

      {/* Omnibar inferior flotante Liquid Glass */}
      <form
        data-roam-ui="1"
        data-testid="v4-roam-omnibar"
        onSubmit={(e) => {
          e.preventDefault();
          void agregarDestinoAlLienzo(consulta, nodos[nodos.length - 1]?.id ?? null);
        }}
        className="v4-glass absolute bottom-5 left-1/2 z-20 flex w-[min(86%,460px)] -translate-x-1/2 items-center gap-2 rounded-2xl border px-3.5 py-2 shadow-2xl"
        style={{ borderColor: "var(--v4-border-strong)" }}
      >
        <Search className="size-4 shrink-0" style={{ color: "var(--v4-accent)" }} />
        <input
          type="text"
          data-testid="v4-roam-input"
          aria-label="Abrir URL, YouTube o explorar tema en Esme Roam"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          placeholder="URL de YouTube, sitio web o tema…"
          className="flex-1 bg-transparent text-[13px] outline-none"
          style={{ color: "var(--v4-text)" }}
        />
        <button
          type="submit"
          data-testid="v4-roam-explorar"
          disabled={cargando || !consulta.trim()}
          className="rounded-xl px-3 py-1 text-[12px] font-semibold disabled:opacity-40"
          style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
        >
          {cargando ? "Abriendo…" : "Abrir"}
        </button>
      </form>

      {/* Píldora de Zoom abajo a la izquierda (libre del Dock AZARK) */}
      <div
        data-roam-ui="1"
        className="v4-glass absolute bottom-5 left-5 z-20 inline-flex items-center gap-1 rounded-xl border px-2 py-1"
        style={{ borderColor: "var(--v4-border)" }}
      >
        <button type="button" aria-label="Alejar lienzo" onClick={() => setZoom((z) => Math.max(0.45, Math.round((z - 0.15) * 100) / 100))} className="p-1" style={{ color: "var(--v4-text-2)" }}>
          <Minus className="size-3.5" />
        </button>
        <span data-testid="v4-roam-zoom" className="v4-mono min-w-[40px] text-center text-[11px]" style={{ color: "var(--v4-text)" }}>
          {Math.round(zoom * 100)}%
        </span>
        <button type="button" aria-label="Acercar lienzo" onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.15) * 100) / 100))} className="p-1" style={{ color: "var(--v4-text-2)" }}>
          <Plus className="size-3.5" />
        </button>
      </div>

      {aviso && (
        <div className="v4-glass absolute bottom-20 left-1/2 z-20 -translate-x-1/2 rounded-xl border px-3 py-1.5 text-[12px]" style={{ borderColor: "var(--v4-danger)", color: "var(--v4-danger)" }}>
          {aviso}
        </div>
      )}
    </section>
  );
}

export default LienzoEspacialRoamV4;
