// Ronda 28 (`v3.28.0`) — Grafo Cognitivo Unificado en Vivo impulsado por Física Fruchterman-Reingold en Rust
// y Búsqueda Híbrida BM25F + Coseno RRF sobre la Memoria Persistente SQLite WAL de 4 niveles.
import { AlertTriangle, Cpu, RefreshCw, Search, ShieldCheck, ZoomIn, ZoomOut } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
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
  const luz = usarLuzEspecular(
    !pal.esClaro ? "rgba(240, 115, 54, 0.13)" : "rgba(194, 83, 35, 0.08)",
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
    if (filtroTipo === "todos") return datos.nodos;
    return datos.nodos.filter((n) => n.tipo === filtroTipo);
  }, [datos, filtroTipo]);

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

  return (
    <section
      data-testid="grafo-cognitivo-rust"
      aria-label="Grafo cognitivo SQLite WAL impulsado por Rust"
      onPointerMove={luz.onPointerMove}
      onPointerLeave={luz.onPointerLeave}
      style={{
        ...luz.estiloLuz,
        borderRadius: 16,
        border: `1px solid ${pal.lineaFuerte}`,
        backgroundColor: pal.fondoPanel,
        padding: "16px 18px",
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 14, color: pal.tinta }}>
            Constelación Cognitiva 4 Niveles (SQLite WAL)
          </strong>
          {datos && (
            <span
              data-testid="badge-fisica-rust-grafo"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "3px 9px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 600,
                background:
                  datos.motorFisica === "rust-nativo"
                    ? `${pal.exito}1c`
                    : pal.fondoActivo,
                color: datos.motorFisica === "rust-nativo" ? pal.exito : pal.tintaSecundaria,
                border: `1px solid ${datos.motorFisica === "rust-nativo" ? `${pal.exito}44` : pal.linea}`,
              }}
            >
              <Cpu size={12} />
              {datos.motorFisica === "rust-nativo"
                ? `Física Rust · ${datos.latenciaRustUs} µs`
                : `Layout TS · ${datos.latenciaRustUs} µs`}
            </span>
          )}
        </div>

        <form onSubmit={buscarHibrido} style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 10px",
              borderRadius: 999,
              border: `1px solid ${pal.linea}`,
              background: pal.fondoActivo,
            }}
          >
            <Search size={12} color={pal.tintaSecundaria} />
            <input
              type="search"
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              placeholder="Búsqueda híbrida BM25F + RRF…"
              aria-label="Buscar en grafo cognitivo con BM25F y RRF"
              style={{
                border: "none",
                outline: "none",
                background: "transparent",
                color: pal.tinta,
                fontSize: 12,
                width: 185,
              }}
            />
          </div>
          <button
            type="submit"
            disabled={cargando}
            style={{
              padding: "5px 11px",
              borderRadius: 999,
              border: "none",
              background: pal.acento,
              color: "#fff",
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {cargando ? "…" : "Buscar"}
          </button>
          <button
            type="button"
            aria-label="Alejar grafo"
            onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.15).toFixed(2)))}
            style={{
              padding: 5,
              borderRadius: 8,
              border: `1px solid ${pal.linea}`,
              background: pal.fondoActivo,
              color: pal.tinta,
              cursor: "pointer",
            }}
          >
            <ZoomOut size={13} />
          </button>
          <button
            type="button"
            aria-label="Acercar grafo"
            onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))}
            style={{
              padding: 5,
              borderRadius: 8,
              border: `1px solid ${pal.linea}`,
              background: pal.fondoActivo,
              color: pal.tinta,
              cursor: "pointer",
            }}
          >
            <ZoomIn size={13} />
          </button>
          <button
            type="button"
            aria-label="Refrescar grafo"
            onClick={() => {
              sonarDetent();
              void cargar(consulta.trim() || undefined);
            }}
            style={{
              padding: 5,
              borderRadius: 8,
              border: `1px solid ${pal.linea}`,
              background: pal.fondoActivo,
              color: pal.tinta,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={13} />
          </button>
        </form>
      </div>

      {/* Filtros por nivel cognitivo */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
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
            style={{
              padding: "3px 10px",
              borderRadius: 999,
              border: `1px solid ${filtroTipo === id ? pal.acento : pal.linea}`,
              background: filtroTipo === id ? `${pal.acento}20` : "transparent",
              color: filtroTipo === id ? pal.acento : pal.tintaSecundaria,
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
        {datos && (
          <span
            style={{
              marginLeft: "auto",
              fontSize: 11,
              color: pal.tintaSecundaria,
              fontFamily: "var(--font-mono)",
            }}
          >
            {datos.estadisticas.totalNodos} nodos · {datos.estadisticas.totalAristas} enlaces ·{" "}
            {datos.estadisticas.contradiccionesResueltas} contradicciones resueltas
          </span>
        )}
      </div>

      {/* Lienzo interactivo Fruchterman-Reingold + inspector lateral */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(300px, 1.8fr) minmax(220px, 1fr)",
          gap: 12,
          alignItems: "stretch",
        }}
      >
        <div
          style={{
            borderRadius: 12,
            border: `1px solid ${pal.linea}`,
            background: !pal.esClaro
              ? "radial-gradient(circle at 50% 45%, rgba(240,115,54,0.08), rgba(12,10,9,0.95) 75%)"
              : "radial-gradient(circle at 50% 45%, rgba(194,83,35,0.05), #faf7f2 75%)",
            overflow: "hidden",
            minHeight: 280,
          }}
        >
          <svg
            viewBox="-48 -24 856 420"
            width="100%"
            height="310"
            role="img"
            aria-label="Mapa de fuerzas de nodos cognitivos"
          >
            <g transform={`translate(${380 * (1 - zoom)}, ${180 * (1 - zoom)}) scale(${zoom})`}>
              {aristasVisibles.map((a, idx) => {
                const o = mapaPos.get(a.origen);
                const d = mapaPos.get(a.destino);
                if (!o || !d) return null;
                const esContra = a.tipo === "contradice";
                return (
                  <line
                    key={`${a.origen}-${a.destino}-${idx}`}
                    x1={o.x}
                    y1={o.y}
                    x2={d.x}
                    y2={d.y}
                    stroke={esContra ? pal.alerta : pal.lineaFuerte}
                    strokeWidth={esContra ? 1.8 : 1.1}
                    strokeDasharray={esContra ? "4 3" : undefined}
                    opacity={esContra ? 0.85 : 0.55}
                  />
                );
              })}
              {nodosFiltrados.map((n) => {
                const activo = nodoActivo?.id === n.id;
                const r = Math.max(7, Math.min(16, 7 + n.peso * 2.6));
                const col = colorNodo(n.tipo);
                return (
                  <g
                    key={n.id}
                    onClick={() => {
                      sonarDetent();
                      setSeleccionadoId(n.id);
                    }}
                    style={{ cursor: "pointer" }}
                  >
                    {activo && (
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={r + 6}
                        fill="none"
                        stroke={col}
                        strokeWidth="1.5"
                        opacity="0.6"
                      />
                    )}
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={r}
                      fill={col}
                      fillOpacity={n.activo ? 0.92 : 0.45}
                      stroke={pal.fondoApp}
                      strokeWidth="1.5"
                    />
                    <text
                      x={n.x}
                      y={n.y + r + 12}
                      textAnchor="middle"
                      fontSize="9.5"
                      fill={activo ? pal.tinta : pal.tintaSecundaria}
                      fontWeight={activo ? 650 : 450}
                    >
                      {n.titulo.length > 22 ? `${n.titulo.slice(0, 21)}…` : n.titulo}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        {/* Inspector del nodo seleccionado */}
        <div
          style={{
            borderRadius: 12,
            border: `1px solid ${pal.linea}`,
            background: pal.fondoActivo,
            padding: "12px 14px",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {nodoActivo ? (
            <>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 650,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: `${colorNodo(nodoActivo.tipo)}22`,
                    color: colorNodo(nodoActivo.tipo),
                  }}
                >
                  {ETIQUETA_TIPO[nodoActivo.tipo]}
                </span>
                <span style={{ fontSize: 10.5, color: pal.tintaSecundaria, fontFamily: "var(--font-mono)" }}>
                  {nodoActivo.dominio}
                </span>
              </div>
              <strong style={{ fontSize: 13, color: pal.tinta, lineHeight: 1.35 }}>
                {nodoActivo.titulo}
              </strong>
              <p style={{ margin: 0, fontSize: 12, color: pal.tintaSecundaria, lineHeight: 1.5 }}>
                {nodoActivo.detalle}
              </p>
              <div
                style={{
                  marginTop: "auto",
                  paddingTop: 8,
                  borderTop: `1px solid ${pal.linea}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                  fontSize: 11,
                  color: pal.tintaSecundaria,
                  fontFamily: "var(--font-mono)",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <ShieldCheck size={12} color={pal.exito} />
                  Wilson 95%: {(nodoActivo.confianzaWilson * 100).toFixed(1)}%
                </span>
                {typeof nodoActivo.puntajeRrf === "number" && (
                  <span>RRF híbrido: {nodoActivo.puntajeRrf.toFixed(4)}</span>
                )}
                {!nodoActivo.activo && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: pal.alerta }}>
                    <AlertTriangle size={12} />
                    Hecho sustituido por contradicción
                  </span>
                )}
                {datos && <span>SHA-256 {datos.selloSha256.slice(0, 14)}…</span>}
              </div>
            </>
          ) : (
            <p style={{ margin: 0, fontSize: 12, color: pal.tintaSecundaria }}>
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
