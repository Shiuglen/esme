// Esme v5.1 Craft — Super-Navegador Espacial Integrado ("Esme Roam").
// Oficio visual fiel a un navegador espacial real (estilo Lily Browser + contención Synara):
// riel flotante izquierdo de herramientas, cables Bézier neutros con anclajes discretos,
// tarjetas limpias sin bordes neón ni textos de relleno, tirador circular "+" en el canto derecho
// para "pulling links out", auto-sleep 0 MB y omnibar flotante Liquid Glass.
import {
  ArrowUpRight,
  Columns2,
  Globe,
  Hand,
  Layers,
  Maximize,
  Minus,
  MousePointer2,
  Play,
  Plus,
  Search,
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
    titulo: "Spatial Browsing & Infinite Canvas Architecture",
    dominio: "youtube.com",
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    resumen: "14:22 · 4K · Arrastra la ventana o saca un enlace desde el borde derecho.",
    padreId: null,
    x: 96,
    y: 88,
    w: 356,
    enlacesSalientes: [
      { titulo: "dl.acm.org · Paper Orca", url: "https://dl.acm.org" },
      { titulo: "rauno.me · Craft", url: "https://rauno.me" },
    ],
  },
  {
    id: "roam-nota-agente",
    tipo: "nota",
    titulo: "Síntesis conectada",
    dominio: "nota · 2 fuentes",
    resumen: "1. Cada pestaña vive como superficie espacial.\n2. Nodos fuera de pantalla hibernan a 0 MB.\n3. Listo para contrastar en el Consejo ×3.",
    padreId: "roam-root-yt",
    x: 520,
    y: 118,
    w: 276,
    enlacesSalientes: [
      { titulo: "WebMCP W3C Spec", url: "https://webmachinelearning.github.io" },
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
  const [herramienta, setHerramienta] = useState<"cursor" | "mano">("cursor");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [videosActivos, setVideosActivos] = useState<Readonly<Record<string, boolean>>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);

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
      resumen: "Artefacto vinculado a tu sesión actual.",
      padreId: "roam-nota-agente",
      x: 520 + idx * 36,
      y: 340 + idx * 130,
      w: 276,
      enlacesSalientes: [],
    }));
    return [...nodos, ...extra];
  }, [artefactos, nodos]);

  const mapaNodos = useMemo(() => new Map(nodosConArtefactos.map((n) => [n.id, n])), [nodosConArtefactos]);

  const conexiones = useMemo(() => {
    const paths: { id: string; d: string; x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const n of nodosConArtefactos) {
      if (!n.padreId) continue;
      const p = mapaNodos.get(n.padreId);
      if (!p) continue;
      const x1 = p.x + p.w;
      const y1 = p.y + 94;
      const x2 = n.x;
      const y2 = n.y + 74;
      const cx = (x1 + x2) / 2;
      paths.push({ id: `${p.id}->${n.id}`, d: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`, x1, y1, x2, y2 });
    }
    return paths;
  }, [mapaNodos, nodosConArtefactos]);

  const agregarDestinoAlLienzo = async (entrada: string, padreId: string | null = null) => {
    const limpia = entrada.trim();
    if (!limpia) return;
    setCargando(true);
    const padre = padreId ? mapaNodos.get(padreId) : null;
    const x = padre ? padre.x + padre.w + 76 : 112 + (nodos.length % 3) * 360;
    const y = padre ? padre.y + ((nodos.length % 3) - 1) * 70 : 96 + Math.floor(nodos.length / 3) * 240;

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
          w: r.nodo.tipo === "youtube" ? 344 : 292,
          enlacesSalientes: r.nodo.enlacesSalientes,
        };
        setNodos((prev) => [...prev, nuevo]);
        setConsulta("");
        return;
      }
      const ytId = extraerYoutubeLocal(limpia);
      const esUrl = /^https?:\/\//i.test(limpia);
      const dom = esUrl ? (() => { try { return new URL(limpia).hostname; } catch { return "web"; } })() : "nota";
      const nuevo: NodoRoamV4 = {
        id: `roam-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        tipo: ytId ? "youtube" : esUrl ? "web" : "nota",
        titulo: ytId ? `YouTube · ${ytId}` : esUrl ? dom : limpia.slice(0, 64),
        dominio: dom,
        url: esUrl ? limpia : undefined,
        embedSeguroUrl: ytId ? `https://www.youtube-nocookie.com/embed/${ytId}` : undefined,
        resumen: ytId ? "Listo para reproducir en el lienzo." : "Superficie conectada en tu espacio.",
        padreId,
        x,
        y,
        w: ytId ? 344 : 292,
        enlacesSalientes: esUrl ? [{ titulo: dom, url: limpia }] : [],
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

  const agregarNotaRapida = (padreIdOverride?: string | null) => {
    const padreId = padreIdOverride !== undefined ? padreIdOverride : nodos[nodos.length - 1]?.id ?? null;
    const padre = padreId ? mapaNodos.get(padreId) : null;
    const nuevo: NodoRoamV4 = {
      id: `roam-nota-${Date.now()}`,
      tipo: "nota",
      titulo: `Nota #${nodos.length + 1}`,
      dominio: "nota",
      resumen: "Apunte conectado al hilo visual.",
      padreId,
      x: padre ? padre.x + padre.w + 68 : 160,
      y: padre ? padre.y + 40 : 320,
      w: 256,
      enlacesSalientes: [],
    };
    setNodos((prev) => [...prev, nuevo]);
  };

  const enviarGrafoAlConsejo = () => {
    const resumen = nodosConArtefactos
      .map((n, i) => `${i + 1}. [${n.tipo}] ${n.titulo} (${n.dominio})${n.url ? ` — ${n.url}` : ""}: ${n.resumen}`)
      .join("\n");
    onEnviarAConsejo(`Sintetiza y contrasta las fuentes conectadas en mi lienzo espacial:\n\n${resumen}`);
  };

  return (
    <section
      data-testid="v4-lienzo-roam"
      aria-label="Super-navegador espacial Esme Roam"
      onMouseMove={onMouseMoveLienzo}
      onMouseUp={() => { arrastreRef.current = null; }}
      onMouseLeave={() => { arrastreRef.current = null; }}
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest("[data-roam-card],[data-roam-ui]") && herramienta !== "mano") return;
        arrastreRef.current = { tipo: "pan", startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
      }}
      className={`v4-halftone-bg relative h-full min-h-0 flex-1 overflow-hidden select-none ${herramienta === "mano" ? "cursor-grab active:cursor-grabbing" : ""}`}
      style={{ backgroundColor: "var(--v4-bg)" }}
    >
      {/* Riel vertical izquierdo flotante estilo Lily Browser (minimalista, monocromo) */}
      <div
        data-roam-ui="1"
        className="v4-glass absolute top-1/2 left-4 z-20 flex -translate-y-1/2 flex-col items-center gap-1 rounded-2xl border p-1.5"
        style={{ borderColor: "var(--v4-border-strong)", boxShadow: "var(--v4-shadow)" }}
      >
        <button
          type="button"
          aria-label="Seleccionar y mover tarjetas"
          onClick={() => setHerramienta("cursor")}
          className="inline-flex size-7 items-center justify-center rounded-xl transition-colors"
          style={{
            backgroundColor: herramienta === "cursor" ? "var(--v4-active)" : "transparent",
            color: herramienta === "cursor" ? "var(--v4-text)" : "var(--v4-text-3)",
          }}
        >
          <MousePointer2 className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Desplazar lienzo"
          onClick={() => setHerramienta("mano")}
          className="inline-flex size-7 items-center justify-center rounded-xl transition-colors"
          style={{
            backgroundColor: herramienta === "mano" ? "var(--v4-active)" : "transparent",
            color: herramienta === "mano" ? "var(--v4-text)" : "var(--v4-text-3)",
          }}
        >
          <Hand className="size-3.5" />
        </button>
        <div className="my-0.5 h-px w-4" style={{ backgroundColor: "var(--v4-border)" }} />
        <button
          type="button"
          aria-label="Abrir URL en lienzo"
          onClick={() => inputRef.current?.focus()}
          className="v4-btn inline-flex size-7 items-center justify-center rounded-xl"
          style={{ color: "var(--v4-text-2)" }}
        >
          <Globe className="size-3.5" />
        </button>
        <button
          type="button"
          data-testid="v4-roam-nueva-nota"
          aria-label="Añadir nota conectada"
          onClick={() => agregarNotaRapida()}
          className="v4-btn inline-flex size-7 items-center justify-center rounded-xl"
          style={{ color: "var(--v4-text-2)" }}
        >
          <StickyNote className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Centrar vista"
          onClick={() => { setPan({ x: 0, y: 0 }); setZoom(1); }}
          className="v4-btn inline-flex size-7 items-center justify-center rounded-xl"
          style={{ color: "var(--v4-text-2)" }}
        >
          <Maximize className="size-3.5" />
        </button>
      </div>

      {/* Píldora discreta superior derecha (monocroma + única acción primaria) */}
      <div
        data-roam-ui="1"
        className="v4-glass absolute top-4 right-5 z-20 flex items-center gap-2 rounded-full border py-1 pr-1.5 pl-3"
        style={{ borderColor: "var(--v4-border-strong)" }}
      >
        <span className="size-1.5 rounded-full" style={{ backgroundColor: "var(--v4-ok)" }} />
        <span className="text-[11.5px] font-medium" style={{ color: "var(--v4-text-2)" }}>
          {nodosConArtefactos.length} superficies
        </span>
        <button
          type="button"
          data-testid="v4-roam-enviar-consejo"
          onClick={enviarGrafoAlConsejo}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
          style={{ backgroundColor: "var(--v4-text)", color: "var(--v4-bg)" }}
        >
          <Columns2 className="size-3" />
          <span>Consejo ×3</span>
        </button>
      </div>

      {/* Escenario transformable */}
      <div
        className="relative h-full w-full origin-top-left"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
      >
        {/* Cables Bézier sobrios con anclajes terminales */}
        <svg className="pointer-events-none absolute inset-0 h-[1600px] w-[2400px] overflow-visible" aria-hidden="true">
          {conexiones.map((c) => (
            <g key={c.id}>
              <path d={c.d} fill="none" stroke="var(--v4-wire)" strokeWidth="1.5" strokeLinecap="round" />
              <circle cx={c.x1} cy={c.y1} r="3" fill="var(--v4-surface)" stroke="var(--v4-wire)" strokeWidth="1.5" />
              <circle cx={c.x2} cy={c.y2} r="3" fill="var(--v4-surface)" stroke="var(--v4-wire)" strokeWidth="1.5" />
            </g>
          ))}
        </svg>

        {/* Tarjetas espaciales limpias (sin bordes neón ni cajas anidadas) */}
        {nodosConArtefactos.map((n) => {
          const dormida = n.x + pan.x < -380 || n.x + pan.x > 1380 || n.y + pan.y < -320 || n.y + pan.y > 900;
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
                backgroundColor: n.tipo === "nota" ? "var(--v4-surface-2)" : "var(--v4-surface)",
                borderColor: "var(--v4-border-strong)",
                boxShadow: "0 18px 44px rgba(0, 0, 0, 0.32), var(--v4-specular)",
              }}
              className="group absolute overflow-visible rounded-[16px] border"
            >
              {/* Escenario de video sin cajas anidadas cuando es YouTube */}
              {n.tipo === "youtube" && (
                <div className="relative overflow-hidden rounded-t-[15px]" style={{ backgroundColor: "#0a0c10" }}>
                  {videosActivos[n.id] && n.embedSeguroUrl && !dormida ? (
                    <iframe
                      title={n.titulo}
                      src={n.embedSeguroUrl}
                      sandbox="allow-scripts allow-presentation"
                      referrerPolicy="no-referrer"
                      className="h-[186px] w-full border-0"
                    />
                  ) : (
                    <button
                      type="button"
                      data-testid={`v4-roam-play-${n.id}`}
                      onClick={() => setVideosActivos((prev) => ({ ...prev, [n.id]: true }))}
                      className="relative flex h-[176px] w-full items-center justify-center overflow-hidden text-left"
                      style={{
                        background:
                          "radial-gradient(60% 70% at 50% 42%, rgba(255,255,255,0.08) 0%, rgba(15,18,24,0.96) 100%)",
                      }}
                    >
                      {/* Miniatura abstracta sobria de nube de nodos (homenaje limpio al lienzo espacial) */}
                      <svg viewBox="0 0 320 160" className="absolute inset-0 size-full opacity-55" aria-hidden="true">
                        <circle cx="118" cy="96" r="1.8" fill="#94a3b8" />
                        <circle cx="144" cy="84" r="2.2" fill="#cbd5e1" />
                        <circle cx="176" cy="76" r="2.6" fill="#e2e8f0" />
                        <circle cx="198" cy="88" r="2" fill="#94a3b8" />
                        <circle cx="212" cy="72" r="1.8" fill="#cbd5e1" />
                        <path d="M118 96 Q146 66 176 76 T212 72" fill="none" stroke="rgba(226,232,240,0.22)" strokeWidth="1" />
                      </svg>
                      <span
                        className="relative inline-flex size-11 items-center justify-center rounded-full border backdrop-blur-md transition-transform group-hover:scale-105"
                        style={{
                          borderColor: "rgba(255,255,255,0.24)",
                          backgroundColor: "rgba(15,23,42,0.72)",
                          color: "#f8fafc",
                        }}
                      >
                        <Play className="ml-0.5 size-4 fill-current" />
                      </span>
                      <span className="v4-mono absolute right-2.5 bottom-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-zinc-200">
                        {dormida ? "reposo 0 MB" : "youtube-nocookie"}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Contenido editorial limpio */}
              <div className="space-y-2 p-3.5">
                <div
                  onMouseDown={(e) => {
                    if (esArt || herramienta === "mano") return;
                    arrastreRef.current = { tipo: "nodo", id: n.id, startX: e.clientX, startY: e.clientY, origX: n.x, origY: n.y };
                  }}
                  className="flex cursor-grab items-center justify-between gap-2 active:cursor-grabbing"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px]" style={{ color: "var(--v4-text-3)" }}>
                    {n.tipo === "youtube" ? <Play className="size-3 shrink-0" /> : n.tipo === "artefacto" ? <Layers className="size-3 shrink-0" /> : n.tipo === "nota" ? <StickyNote className="size-3 shrink-0" /> : <Globe className="size-3 shrink-0" />}
                    <span className="truncate font-medium">{n.dominio}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span
                      title={dormida ? "Hibernado en 0 MB" : "Activo en lienzo"}
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: dormida ? "var(--v4-text-3)" : "var(--v4-ok)" }}
                    />
                    {!esArt && (
                      <button
                        type="button"
                        aria-label={`Cerrar tarjeta ${n.titulo}`}
                        onClick={() => setNodos((prev) => prev.filter((x) => x.id !== n.id))}
                        className="rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-75 hover:!opacity-100"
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

                <p className="text-[12px] leading-relaxed whitespace-pre-line" style={{ color: "var(--v4-text-2)" }}>
                  {n.resumen}
                </p>

                {/* Enlaces salientes sutiles para ramificar */}
                {n.enlacesSalientes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {n.enlacesSalientes.map((lnk, idx) => (
                      <button
                        key={`${n.id}-lnk-${idx}`}
                        type="button"
                        data-testid={`v4-roam-pull-${n.id}-${idx}`}
                        onClick={() => void agregarDestinoAlLienzo(lnk.url, n.id)}
                        className="v4-btn v4-hairline inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
                        style={{ backgroundColor: "var(--v4-bg)", color: "var(--v4-text-2)" }}
                      >
                        <ArrowUpRight className="size-3 shrink-0" style={{ color: "var(--v4-text-3)" }} />
                        <span className="truncate">{lnk.titulo}</span>
                      </button>
                    ))}
                  </div>
                )}

                {artMatch && (
                  <button
                    type="button"
                    onClick={() => onAbrirArtefacto(artMatch)}
                    className="v4-btn v4-hairline-strong rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                    style={{ color: "var(--v4-text)" }}
                  >
                    Abrir artefacto
                  </button>
                )}
              </div>

              {/* Tirador circular "+" en el borde derecho (estilo Lily Browser: ramificar al clic) */}
              <button
                type="button"
                aria-label={`Ramificar desde ${n.titulo}`}
                onClick={() => agregarNotaRapida(n.id)}
                className="absolute top-1/2 -right-3 flex size-6 -translate-y-1/2 items-center justify-center rounded-full border shadow-md transition-transform hover:scale-110"
                style={{
                  borderColor: "var(--v4-border-strong)",
                  backgroundColor: "var(--v4-surface)",
                  color: "var(--v4-text)",
                }}
              >
                <Plus className="size-3" />
              </button>
            </article>
          );
        })}
      </div>

      {/* Omnibar inferior flotante Liquid Glass (sobria, sin ruido) */}
      <form
        data-roam-ui="1"
        data-testid="v4-roam-omnibar"
        onSubmit={(e) => {
          e.preventDefault();
          void agregarDestinoAlLienzo(consulta, nodos[nodos.length - 1]?.id ?? null);
        }}
        className="v4-glass absolute bottom-5 left-1/2 z-20 flex w-[min(86%,460px)] -translate-x-1/2 items-center gap-2 rounded-full border py-1.5 pr-1.5 pl-4 shadow-2xl"
        style={{ borderColor: "var(--v4-border-strong)" }}
      >
        <Search className="size-3.5 shrink-0" style={{ color: "var(--v4-text-3)" }} />
        <input
          ref={inputRef}
          type="text"
          data-testid="v4-roam-input"
          aria-label="Abrir URL, YouTube o explorar tema en Esme Roam"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          placeholder="Search, open a site, or explore…"
          className="flex-1 bg-transparent text-[12.5px] outline-none"
          style={{ color: "var(--v4-text)" }}
        />
        <button
          type="submit"
          data-testid="v4-roam-explorar"
          disabled={cargando || !consulta.trim()}
          className="rounded-full px-3.5 py-1 text-[11.5px] font-semibold disabled:opacity-35"
          style={{ backgroundColor: "var(--v4-text)", color: "var(--v4-bg)" }}
        >
          {cargando ? "…" : "Abrir"}
        </button>
      </form>

      {/* Píldora de Zoom abajo a la izquierda */}
      <div
        data-roam-ui="1"
        className="v4-glass absolute bottom-5 left-4 z-20 inline-flex items-center gap-0.5 rounded-full border px-2 py-1"
        style={{ borderColor: "var(--v4-border)" }}
      >
        <button type="button" aria-label="Alejar lienzo" onClick={() => setZoom((z) => Math.max(0.45, Math.round((z - 0.15) * 100) / 100))} className="p-1" style={{ color: "var(--v4-text-3)" }}>
          <Minus className="size-3" />
        </button>
        <span data-testid="v4-roam-zoom" className="v4-mono min-w-[36px] text-center text-[11px]" style={{ color: "var(--v4-text-2)" }}>
          {Math.round(zoom * 100)}%
        </span>
        <button type="button" aria-label="Acercar lienzo" onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.15) * 100) / 100))} className="p-1" style={{ color: "var(--v4-text-3)" }}>
          <Plus className="size-3" />
        </button>
      </div>
    </section>
  );
}

export default LienzoEspacialRoamV4;
