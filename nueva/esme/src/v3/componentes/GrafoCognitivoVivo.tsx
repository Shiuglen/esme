// Ronda 31 (`v3.31.0`) — Constelación Cognitiva 4 Niveles Interactivo (Pan + Drag de nodos + Wheel Zoom + Pin)
// impulsada por Física Fruchterman-Reingold en Rust, aristas Bézier curvas vivas y búsqueda híbrida BM25F+RRF.
import {
  AlertTriangle,
  Cpu,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sonarDetent } from "../acustica-tactil";
import { usarLuzEspecular } from "../fisica-tactil";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export type TipoNodoCognitivoRust =
  | "regla-ace"
  | "episodio"
  | "hecho-semantico"
  | "hecho-sustituido"
  | "memoria-viva";

export interface NodoCognitivoRustUi {
  readonly id: string;
  readonly tipo: TipoNodoCognitivoRust;
  readonly titulo: string;
  readonly detalle: string;
  readonly dominio: string;
  readonly x: number;
  readonly y: number;
  readonly peso: number;
  readonly confianzaWilson: number;
  readonly puntajeRrf?: number;
  readonly activo: boolean;
}

export interface AristaCognitivaRustUi {
  readonly origen: string;
  readonly destino: string;
  readonly tipo: "causa" | "contradice" | "refuerza" | "dominio";
  readonly peso: number;
}

export interface RespuestaGrafoCognitivoRustUi {
  readonly ok: boolean;
  readonly version: string;
  readonly motorFisica: "rust-nativo" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly consulta: string;
  readonly nodos: readonly NodoCognitivoRustUi[];
  readonly aristas: readonly AristaCognitivaRustUi[];
  readonly estadisticas: {
    readonly totalNodos: number;
    readonly totalAristas: number;
    readonly reglasAce: number;
    readonly episodios: number;
    readonly hechosActivos: number;
    readonly contradiccionesResueltas: number;
  };
  readonly selloSha256: string;
}

export interface PropsGrafoCognitivoVivo {
  readonly pal: PaletaMundoEstudio;
  readonly obtenerGrafoCognitivo: (consulta?: string) => Promise<RespuestaGrafoCognitivoRustUi | null>;
}

const ETIQUETA_TIPO: Readonly<Record<TipoNodoCognitivoRust, string>> = {
  "regla-ace": "Regla ACE",
  episodio: "Episodio",
  "hecho-semantico": "Hecho activo",
  "hecho-sustituido": "Sustituido",
  "memoria-viva": "Memoria viva",
};

interface PosicionManual {
  readonly x: number;
  readonly y: number;
}

export function GrafoCognitivoVivo({
  pal,
  obtenerGrafoCognitivo,
}: PropsGrafoCognitivoVivo): React.JSX.Element {
  const [datos, setDatos] = useState<RespuestaGrafoCognitivoRustUi | null>(null);
  const [cargando, setCargando] = useState(false);
  const [consulta, setConsulta] = useState("");
  const [filtroTipo, setFiltroTipo] = useState<TipoNodoCognitivoRust | "todos">("todos");
  const [seleccionadoId, setSeleccionadoId] = useState<string>("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ readonly x: number; readonly y: number }>({ x: 0, y: 0 });
  const [posManual, setPosManual] = useState<Readonly<Record<string, PosicionManual>>>({});
  const [fijados, setFijados] = useState<Readonly<Record<string, boolean>>>({});

  const svgRef = useRef<SVGSVGElement | null>(null);
  const arrastreRef = useRef<
    | { readonly modo: "pan"; readonly x0: number; readonly y0: number; readonly pan0: { x: number; y: number } }
    | { readonly modo: "nodo"; readonly id: string; readonly x0: number; readonly y0: number; readonly nodo0: { x: number; y: number } }
    | null
  >(null);

  const luz = usarLuzEspecular(
    !pal.esClaro ? "rgba(240, 115, 54, 0.09)" : "rgba(194, 83, 35, 0.05)",
  );

  const cargar = useCallback(
    async (q?: string) => {
      setCargando(true);
      try {
        const res = await obtenerGrafoCognitivo(q);
        if (res && res.ok) {
          setDatos(res);
          setSeleccionadoId((prev) =>
            prev && res.nodos.some((n) => n.id === prev) ? prev : (res.nodos[0]?.id ?? ""),
          );
        }
      } finally {
        setCargando(false);
      }
    },
    [obtenerGrafoCognitivo],
  );

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const nodosFiltrados = useMemo(() => {
    if (!datos) return [];
    const base = filtroTipo === "todos" ? datos.nodos : datos.nodos.filter((n) => n.tipo === filtroTipo);
    return base.map((n) => {
      const m = posManual[n.id];
      return m ? { ...n, x: m.x, y: m.y } : n;
    });
  }, [datos, filtroTipo, posManual]);

  const idsVisibles = useMemo(() => new Set(nodosFiltrados.map((n) => n.id)), [nodosFiltrados]);

  const aristasVisibles = useMemo(() => {
    if (!datos) return [];
    return datos.aristas.filter((a) => idsVisibles.has(a.origen) && idsVisibles.has(a.destino));
  }, [datos, idsVisibles]);

  const mapaPos = useMemo(() => {
    const m = new Map<string, NodoCognitivoRustUi>();
    for (const n of nodosFiltrados) m.set(n.id, n);
    return m;
  }, [nodosFiltrados]);

  const nodoActivo =
    nodosFiltrados.find((n) => n.id === seleccionadoId) ?? nodosFiltrados[0] ?? null;

  const colorNodo = (tipo: TipoNodoCognitivoRust): string => {
    if (tipo === "regla-ace") return pal.acento;
    if (tipo === "hecho-semantico") return pal.exito;
    if (tipo === "hecho-sustituido") return pal.alerta;
    if (tipo === "episodio") return pal.aviso;
    return pal.tintaSecundaria;
  };

  const buscarHibrido = (e: React.FormEvent) => {
    e.preventDefault();
    sonarDetent();
    void cargar(consulta.trim() || undefined);
  };

  const escalaSvgPorPx = (): number => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 1;
    return 856 / rect.width;
  };

  const iniciarPan = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest("[data-nodo-grafo='true']")) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    arrastreRef.current = { modo: "pan", x0: e.clientX, y0: e.clientY, pan0: { ...pan } };
  };

  const iniciarArrastreNodo = (e: React.PointerEvent<SVGGElement>, nodo: NodoCognitivoRustUi) => {
    e.stopPropagation();
    sonarDetent();
    setSeleccionadoId(nodo.id);
    svgRef.current?.setPointerCapture?.(e.pointerId);
    arrastreRef.current = {
      modo: "nodo",
      id: nodo.id,
      x0: e.clientX,
      y0: e.clientY,
      nodo0: { x: nodo.x, y: nodo.y },
    };
  };

  const moverArrastre = (e: React.PointerEvent<SVGSVGElement>) => {
    const a = arrastreRef.current;
    if (!a) return;
    const factor = escalaSvgPorPx();
    const dx = (e.clientX - a.x0) * factor;
    const dy = (e.clientY - a.y0) * factor;
    if (a.modo === "pan") {
      setPan({ x: a.pan0.x + dx, y: a.pan0.y + dy });
    } else {
      const nx = Math.max(-20, Math.min(780, a.nodo0.x + dx / zoom));
      const ny = Math.max(0, Math.min(365, a.nodo0.y + dy / zoom));
      setPosManual((prev) => ({ ...prev, [a.id]: { x: nx, y: ny } }));
      setFijados((prev) => ({ ...prev, [a.id]: true }));
    }
  };

  const terminarArrastre = (e: React.PointerEvent<SVGSVGElement>) => {
    if (arrastreRef.current) {
      svgRef.current?.releasePointerCapture?.(e.pointerId);
      arrastreRef.current = null;
    }
  };

  const manejarRuedaZoom = (e: React.WheelEvent<SVGSVGElement>) => {
    if (!e.ctrlKey && Math.abs(e.deltaY) < 4) return;
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    setZoom((z) => Math.max(0.55, Math.min(2.2, +(z + delta).toFixed(2))));
  };

  const reiniciarVista = () => {
    sonarDetent();
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setPosManual({});
    setFijados({});
  };

  const alternarPinActivo = () => {
    if (!nodoActivo) return;
    sonarDetent();
    const estaba = Boolean(fijados[nodoActivo.id]);
    setFijados((prev) => ({ ...prev, [nodoActivo.id]: !estaba }));
    if (estaba) {
      setPosManual((prev) => {
        const copia = { ...prev };
        delete copia[nodoActivo.id];
        return copia;
      });
    }
  };

  return (
    <section
      data-testid="grafo-cognitivo-rust"
      aria-label="Grafo cognitivo SQLite WAL impulsado por Rust"
      className="esme-hoja-editorial"
      onPointerMove={luz.onPointerMove}
      onPointerLeave={luz.onPointerLeave}
      style={luz.estiloLuz}
    >
      {/* Cabecera hairline */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
        style={{ borderBottom: `1px solid ${pal.linea}` }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="esme-titular text-[15px] font-semibold" style={{ color: pal.tinta }}>
            Constelación Cognitiva 4 Niveles (SQLite WAL)
          </h2>
          {datos && (
            <span
              data-testid="badge-fisica-rust-grafo"
              className="esme-mono-dato inline-flex items-center gap-1.5 text-[11px] font-medium"
              style={{ color: datos.motorFisica === "rust-nativo" ? pal.exito : pal.tintaSuave }}
            >
              <Cpu size={12} />
              {datos.motorFisica === "rust-nativo"
                ? `Física Rust · ${datos.latenciaRustUs} µs`
                : `Layout TS · ${datos.latenciaRustUs} µs`}
            </span>
          )}
        </div>

        <form onSubmit={buscarHibrido} className="flex items-center gap-1.5">
          <div
            className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1"
            style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}
          >
            <Search size={12} color={pal.tintaSuave} />
            <input
              type="search"
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              placeholder="Búsqueda híbrida BM25F + RRF…"
              aria-label="Buscar en grafo cognitivo con BM25F y RRF"
              className="w-[180px] border-none bg-transparent text-[12px] outline-none"
              style={{ color: pal.tinta }}
            />
          </div>
          <button
            type="submit"
            disabled={cargando}
            className="rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
            style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
          >
            {cargando ? "…" : "Buscar"}
          </button>
          <button
            type="button"
            aria-label="Alejar grafo"
            onClick={() => setZoom((z) => Math.max(0.55, +(z - 0.15).toFixed(2)))}
            className="rounded-lg border p-1.5"
            style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
          >
            <ZoomOut size={12.5} />
          </button>
          <button
            type="button"
            aria-label="Acercar grafo"
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            className="rounded-lg border p-1.5"
            style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
          >
            <ZoomIn size={12.5} />
          </button>
          <button
            type="button"
            data-testid="btn-reiniciar-vista-grafo"
            aria-label="Centrar y soltar nodos fijados"
            title="Centrar vista y soltar nodos fijados"
            onClick={reiniciarVista}
            className="rounded-lg border p-1.5"
            style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
          >
            <RotateCcw size={12.5} />
          </button>
          <button
            type="button"
            aria-label="Recargar constelación Rust"
            onClick={() => {
              sonarDetent();
              void cargar(consulta.trim() || undefined);
            }}
            className="rounded-lg border p-1.5"
            style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
          >
            <RefreshCw size={12.5} />
          </button>
        </form>
      </div>

      {/* Filtros segmentados + telemetría inline */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5"
        style={{ borderBottom: `1px solid ${pal.linea}` }}
      >
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ["todos", "Todos"],
              ["regla-ace", "Reglas ACE"],
              ["episodio", "Episodios"],
              ["hecho-semantico", "Hechos"],
              ["hecho-sustituido", "Contradicciones"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                sonarDetent();
                setFiltroTipo(id);
              }}
              className="rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors"
              style={{
                backgroundColor: filtroTipo === id ? pal.fondoActivo : "transparent",
                color: filtroTipo === id ? pal.tinta : pal.tintaSuave,
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {datos && (
          <span className="esme-mono-dato text-[11px]" style={{ color: pal.tintaSuave }}>
            {datos.estadisticas.totalNodos} nodos · {datos.estadisticas.totalAristas} enlaces · arrastra fondo o nodos · {Math.round(zoom * 100)}%
          </span>
        )}
      </div>

      {/* Constelación SVG Bézier interactiva (pan + drag + pin) + Inspector editorial flush */}
      <div className="grid divide-y lg:grid-cols-[1.85fr_1fr] lg:divide-x lg:divide-y-0" style={{ borderColor: pal.linea }}>
        <div
          style={{
            background: !pal.esClaro
              ? "radial-gradient(circle at 50% 48%, rgba(240,115,54,0.09), rgba(12,9,8,0.75) 74%)"
              : "radial-gradient(circle at 50% 48%, rgba(194,83,35,0.05), rgba(250,247,242,0.85) 74%)",
            minHeight: 310,
          }}
        >
          <svg
            ref={svgRef}
            data-testid="svg-grafo-cognitivo-interactivo"
            viewBox="-48 -24 856 420"
            width="100%"
            height="320"
            role="img"
            aria-label="Mapa de fuerzas interactivo de nodos cognitivos"
            onPointerDown={iniciarPan}
            onPointerMove={moverArrastre}
            onPointerUp={terminarArrastre}
            onPointerCancel={terminarArrastre}
            onWheel={manejarRuedaZoom}
            style={{ cursor: "grab", touchAction: "none" }}
          >
            {/* Guías orbitales sutiles */}
            <circle cx="380" cy="180" r="110" fill="none" stroke={pal.linea} strokeDasharray="2 6" />
            <circle cx="380" cy="180" r="215" fill="none" stroke={pal.linea} strokeDasharray="2 8" opacity="0.65" />

            <g transform={`translate(${380 * (1 - zoom) + pan.x}, ${180 * (1 - zoom) + pan.y}) scale(${zoom})`}>
              {aristasVisibles.map((a, idx) => {
                const o = mapaPos.get(a.origen);
                const d = mapaPos.get(a.destino);
                if (!o || !d) return null;
                const esContra = a.tipo === "contradice";
                const mx = (o.x + d.x) / 2;
                const my = (o.y + d.y) / 2 - (esContra ? 22 : 14);
                return (
                  <path
                    key={`${a.origen}-${a.destino}-${idx}`}
                    d={`M ${o.x} ${o.y} Q ${mx} ${my} ${d.x} ${d.y}`}
                    fill="none"
                    stroke={esContra ? pal.alerta : pal.lineaFuerte}
                    strokeWidth={esContra ? 1.8 : 1.15}
                    strokeDasharray={esContra ? "4 3" : undefined}
                    opacity={esContra ? 0.88 : 0.62}
                  />
                );
              })}
              {nodosFiltrados.map((n, idxNodo) => {
                const activo = nodoActivo?.id === n.id;
                const estaFijado = Boolean(fijados[n.id]);
                const r = Math.max(7, Math.min(15, 7 + n.peso * 2.4));
                const col = colorNodo(n.tipo);
                const vecinosCercanosAntes = nodosFiltrados
                  .slice(0, idxNodo)
                  .filter((otro) => Math.abs(otro.x - n.x) < 118 && Math.abs(otro.y - n.y) < 30).length;
                const etiquetaArriba = vecinosCercanosAntes % 2 === 1;
                const yEtiqueta = etiquetaArriba
                  ? n.y - r - 7
                  : n.y + r + 13 + Math.floor(vecinosCercanosAntes / 2) * 12;
                const etiquetaCorta =
                  n.titulo.length > 18 ? `${n.titulo.slice(0, 17)}…` : n.titulo;
                return (
                  <g
                    key={n.id}
                    data-nodo-grafo="true"
                    data-testid={`nodo-grafo-${n.id}`}
                    onPointerDown={(e) => iniciarArrastreNodo(e, n)}
                    onClick={() => {
                      sonarDetent();
                      setSeleccionadoId(n.id);
                    }}
                    style={{ cursor: "move" }}
                  >
                    {activo && (
                      <>
                        <circle cx={n.x} cy={n.y} r={r + 11} fill={col} opacity="0.14" />
                        <circle cx={n.x} cy={n.y} r={r + 5} fill="none" stroke={col} strokeWidth="1.4" opacity="0.8" />
                      </>
                    )}
                    {estaFijado && (
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={r + 3}
                        fill="none"
                        stroke={pal.tinta}
                        strokeWidth="1"
                        strokeDasharray="2 2"
                        opacity="0.7"
                      />
                    )}
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={r}
                      fill={col}
                      fillOpacity={n.activo ? 0.94 : 0.42}
                      stroke={pal.fondoApp}
                      strokeWidth="1.6"
                    />
                    <text
                      x={n.x}
                      y={yEtiqueta}
                      textAnchor="middle"
                      fontSize="9.6"
                      fill={activo ? pal.tinta : pal.tintaSecundaria}
                      fontWeight={activo ? 650 : 450}
                      style={{ userSelect: "none" }}
                    >
                      {etiquetaCorta}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        {/* Inspector flush lateral con Pin/Unpin */}
        <div className="flex flex-col justify-between gap-4 px-5 py-4" style={{ borderColor: pal.linea }}>
          {nodoActivo ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold" style={{ color: colorNodo(nodoActivo.tipo) }}>
                    {ETIQUETA_TIPO[nodoActivo.tipo]}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="esme-mono-dato" style={{ color: pal.tintaSuave }}>
                      {nodoActivo.dominio}
                    </span>
                    <button
                      type="button"
                      data-testid="btn-pin-nodo-grafo"
                      onClick={alternarPinActivo}
                      title={fijados[nodoActivo.id] ? "Soltar posición fijada" : "Fijar posición del nodo"}
                      className="rounded border p-1 transition-opacity hover:opacity-85"
                      style={{ borderColor: pal.linea, color: fijados[nodoActivo.id] ? pal.acento : pal.tintaSuave }}
                    >
                      {fijados[nodoActivo.id] ? <PinOff size={11} /> : <Pin size={11} />}
                    </button>
                  </div>
                </div>
                <h3 className="esme-titular text-[14.5px] font-semibold leading-snug" style={{ color: pal.tinta }}>
                  {nodoActivo.titulo}
                </h3>
                <p className="text-[12.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                  {nodoActivo.detalle}
                </p>
              </div>

              <div
                className="esme-mono-dato space-y-1.5 border-t pt-3 text-[11px]"
                style={{ borderColor: pal.linea, color: pal.tintaSuave }}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck size={12} color={pal.exito} />
                    Wilson 95 %
                  </span>
                  <strong style={{ color: pal.tinta }}>{(nodoActivo.confianzaWilson * 100).toFixed(1)}%</strong>
                </div>
                {typeof nodoActivo.puntajeRrf === "number" && (
                  <div className="flex items-center justify-between">
                    <span>RRF híbrido</span>
                    <span style={{ color: pal.tinta }}>{nodoActivo.puntajeRrf.toFixed(4)}</span>
                  </div>
                )}
                {!nodoActivo.activo && (
                  <p className="inline-flex items-center gap-1.5" style={{ color: pal.alerta }}>
                    <AlertTriangle size={12} />
                    Hecho sustituido por contradicción
                  </p>
                )}
                {datos && <p className="text-[10.5px]">SHA-256 {datos.selloSha256.slice(0, 14)}…</p>}
              </div>
            </>
          ) : (
            <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
              {cargando
                ? "Calculando constelación en Rust…"
                : "Sin nodos coincidentes con el filtro actual."}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export default GrafoCognitivoVivo;
