import { useVirtualizer } from "@tanstack/react-virtual";
import { Brain, Minus, Moon, Plus, Search, ShieldCheck } from "lucide-react";
import type React from "react";
import { useCallback, useMemo, useRef, useState } from "react";
import type {
  ClienteVivoV3,
  GrafoMenteV3,
  NivelMemoriaV3,
  NodoMenteV3,
} from "../cliente-vivo";
import { GrafoCognitivoVivo } from "../componentes/GrafoCognitivoVivo";
import { PanelMigracionYDesaprendizaje } from "../componentes/PanelMigracionYDesaprendizaje";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaMenteViva {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly grafo: GrafoMenteV3;
  readonly onActualizarGrafo: (g: GrafoMenteV3) => void;
}

const ETIQUETA_NIVEL: Readonly<Record<NivelMemoriaV3, string>> = {
  hold: "Invariante (hold)",
  constraint: "Restricción (constraint)",
  context: "Contexto (context)",
};

function normalizarNivelSeguro(nivel: string): NivelMemoriaV3 {
  if (nivel === "hold" || nivel === "constraint" || nivel === "context") return nivel;
  return "context";
}

export function VistaMenteViva({
  pal,
  cliente,
  grafo,
  onActualizarGrafo,
}: PropsVistaMenteViva): React.JSX.Element {
  const [busqueda, setBusqueda] = useState("");
  const [dominioFiltro, setDominioFiltro] = useState<string>("todos");
  const [zoomPct, setZoomPct] = useState(100);
  const [nodoSeleccionadoId, setNodoSeleccionadoId] = useState<string>(grafo.nodos[0]?.id ?? "");
  const [nuevoTexto, setNuevoTexto] = useState("");
  const [nuevoNivel, setNuevoNivel] = useState<NivelMemoriaV3>("constraint");
  const [nuevoDominio, setNuevoDominio] = useState("proyecto");
  const [informeSuenio, setInformeSuenio] = useState<string | null>(null);
  const [ejecutandoSuenio, setEjecutandoSuenio] = useState(false);

  const listaRef = useRef<HTMLDivElement | null>(null);

  const dominiosUnicos = useMemo(() => {
    const set = new Set<string>();
    for (const n of grafo.nodos) set.add(n.dominio);
    return ["todos", ...Array.from(set)];
  }, [grafo.nodos]);

  const nodosVisiblesGrafo = useMemo(() => {
    if (dominioFiltro === "todos") return grafo.nodos;
    return grafo.nodos.filter((n) => n.dominio === dominioFiltro);
  }, [grafo.nodos, dominioFiltro]);

  const nodosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return nodosVisiblesGrafo.filter((n) => {
      if (!q) return true;
      return (
        n.texto.toLowerCase().includes(q) ||
        n.dominio.toLowerCase().includes(q) ||
        n.nivel.toLowerCase().includes(q)
      );
    });
  }, [nodosVisiblesGrafo, busqueda]);

  const virtualizer = useVirtualizer({
    count: nodosFiltrados.length,
    getScrollElement: () => listaRef.current,
    estimateSize: () => 78,
    overscan: 5,
    initialRect: { width: 640, height: 320 },
  });

  // Posicionamiento espacial tipo constelación sin solapamientos (arcos suaves por capa jerárquica)
  const posiciones = useMemo(() => {
    const mapa = new Map<string, { readonly x: number; readonly y: number }>();
    const porNivel: Record<NivelMemoriaV3, NodoMenteV3[]> = {
      hold: [],
      constraint: [],
      context: [],
    };
    for (const n of nodosVisiblesGrafo) {
      porNivel[normalizarNivelSeguro(n.nivel)].push(n);
    }
    const capas: readonly [NivelMemoriaV3, number, number][] = [
      ["hold", 64, 10],
      ["constraint", 158, -12],
      ["context", 248, 12],
    ];
    for (const [nivel, yBase, arco] of capas) {
      const lista = porNivel[nivel];
      const margenX = 96;
      const anchoUtil = 660 - margenX * 2;
      lista.forEach((n, idx) => {
        const frac = lista.length === 1 ? 0.5 : idx / (lista.length - 1);
        const x = Math.round(margenX + frac * anchoUtil);
        const curvaY = Math.round(Math.sin(frac * Math.PI) * arco);
        mapa.set(n.id, { x, y: yBase + curvaY });
      });
    }
    return mapa;
  }, [nodosVisiblesGrafo]);

  const nodoActivo =
    nodosVisiblesGrafo.find((n) => n.id === nodoSeleccionadoId) ?? nodosFiltrados[0] ?? grafo.nodos[0];

  const colorNivel = (nivel: string): string => {
    const seg = normalizarNivelSeguro(nivel);
    if (seg === "hold") return pal.aviso; // Ámbar brillante para invariantes hold
    if (seg === "constraint") return pal.exito; // Salvia/teal para restricciones
    return pal.tintaSecundaria; // Pizarra serena para contexto
  };

  const guardarRecuerdo = async (e: React.FormEvent) => {
    e.preventDefault();
    const limpio = nuevoTexto.trim();
    if (!limpio) return;
    try {
      const res = await cliente.recordar({ texto: limpio, nivel: nuevoNivel, dominio: nuevoDominio });
      if (!res.ok) {
        setInformeSuenio(res.nodo.texto || "El servidor rechazó guardar este recuerdo.");
        return;
      }
      if (cliente.tieneToken()) {
        const grafoVivo = await cliente.obtenerGrafoMente();
        if (grafoVivo.ok) onActualizarGrafo(grafoVivo);
      } else {
        const siguiente: GrafoMenteV3 = {
          ...grafo,
          nodos: [res.nodo, ...grafo.nodos],
          aristas: grafo.nodos[0]
            ? [...grafo.aristas, { origen: grafo.nodos[0].id, destino: res.nodo.id, tipo: "relaciona" }]
            : grafo.aristas,
        };
        onActualizarGrafo(siguiente);
      }
      setDominioFiltro("todos");
      setNodoSeleccionadoId(res.nodo.id);
      setNuevoTexto("");
    } catch {
      setInformeSuenio("No se pudo guardar el recuerdo en este momento.");
    }
  };

  const dispararAutoDream = async () => {
    setEjecutandoSuenio(true);
    try {
      const res = await cliente.ejecutarSuenio();
      setInformeSuenio(res.informe);
      if (res.ok) {
        if (cliente.tieneToken()) {
          const grafoVivo = await cliente.obtenerGrafoMente();
          if (grafoVivo.ok) onActualizarGrafo(grafoVivo);
        } else {
          onActualizarGrafo({ ...grafo, ultimoSuenio: "Recién completado · Auto-Dream 4 fases" });
        }
      }
    } finally {
      setEjecutandoSuenio(false);
    }
  };

  const obtenerGrafoCognitivoRust = useCallback(
    async (q?: string) => {
      if (!cliente.obtenerGrafoCognitivoRust) return null;
      return await cliente.obtenerGrafoCognitivoRust(q);
    },
    [cliente],
  );

  const escala = zoomPct / 100;
  const vbW = Math.round(660 / escala);
  const vbH = Math.round(310 / escala);
  const vbX = Math.round((660 - vbW) / 2);
  const vbY = Math.round((310 - vbH) / 2);

  return (
    <div data-testid="vista-mente-viva" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1060px] space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
          <div>
            <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
              Mente Viva · Constelación Bi-Temporal
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Jerarquía de precedencia <code className="font-mono">hold &gt; constraint &gt; context</code> con aristas Bézier direccionales, SHA-256 y Auto-Dream 4 fases.
            </p>
          </div>
          <button
            type="button"
            data-testid="boton-auto-dream"
            disabled={ejecutandoSuenio}
            onClick={() => void dispararAutoDream()}
            className="inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-medium"
            style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
          >
            <Moon className="size-4" strokeWidth={1.75} />
            <span>{ejecutandoSuenio ? "Consolidando 4 fases..." : "Ejecutar Auto-Dream (4 fases)"}</span>
          </button>
        </header>

        {informeSuenio && (
          <p data-testid="informe-auto-dream" className="border-b pb-3 text-[13px]" style={{ borderColor: pal.linea, color: pal.exito }}>
            {informeSuenio}
          </p>
        )}

        {/* Grafo Cognitivo 4 Niveles impulsado por Física Rust Fruchterman-Reingold y BM25F+RRF */}
        <GrafoCognitivoVivo pal={pal} obtenerGrafoCognitivo={obtenerGrafoCognitivoRust} />

        {/* Controles táctiles de zoom y filtro por dominio */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por dominio">
            {dominiosUnicos.map((dom) => {
              const act = dominioFiltro === dom;
              return (
                <button
                  key={dom}
                  type="button"
                  data-testid={`mente-dominio-${dom}`}
                  onClick={() => setDominioFiltro(dom)}
                  className="rounded-md border px-2.5 py-1 text-[12px] font-medium"
                  style={{
                    backgroundColor: act ? pal.fondoActivo : "transparent",
                    borderColor: act ? pal.acento : pal.lineaFuerte,
                    color: act ? pal.tinta : pal.tintaSecundaria,
                  }}
                >
                  {dom === "todos" ? `Todos (${grafo.nodos.length})` : dom}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1" role="group" aria-label="Zoom de la constelación">
            <button
              type="button"
              data-testid="mente-zoom-menos"
              aria-label="Alejar grafo"
              onClick={() => setZoomPct((z) => Math.max(70, z - 15))}
              className="rounded-md border p-1.5"
              style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
            >
              <Minus className="size-3.5" strokeWidth={1.8} />
            </button>
            <button
              type="button"
              data-testid="mente-zoom-reset"
              onClick={() => setZoomPct(100)}
              className="rounded-md border px-2 py-1 font-mono text-[11.5px] tabular-nums"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              {zoomPct} %
            </button>
            <button
              type="button"
              data-testid="mente-zoom-mas"
              aria-label="Acercar grafo"
              onClick={() => setZoomPct((z) => Math.min(145, z + 15))}
              className="rounded-md border p-1.5"
              style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
            >
              <Plus className="size-3.5" strokeWidth={1.8} />
            </button>
          </div>
        </div>

        {/* Constelación SVG espacial con Bézier direccionales + Inspector bi-temporal */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-2 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]" style={{ color: pal.tintaSuave }}>
              <span className="flex items-center gap-1.5">
                <Brain className="size-3.5" strokeWidth={1.7} />
                <span>Constelación espacial · haz clic en un nodo para inspeccionar su procedencia</span>
              </span>
              <span>{grafo.ultimoSuenio}</span>
            </div>

            <div className="overflow-x-auto border-y py-2" style={{ borderColor: pal.linea }}>
              <svg
                data-testid="grafo-mente-svg"
                viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
                className="h-[280px] w-full min-w-[440px]"
                role="img"
                aria-label="Constelación interactiva de memoria viva hold, constraint y context"
              >
                <defs>
                  <marker id="esme-flecha-base" viewBox="0 0 10 10" refX="14" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill={pal.tintaSuave} />
                  </marker>
                  <marker id="esme-flecha-reemplaza" viewBox="0 0 10 10" refX="14" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill={pal.alerta} />
                  </marker>
                  <marker id="esme-flecha-relaciona" viewBox="0 0 10 10" refX="14" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill={pal.exito} />
                  </marker>
                </defs>

                {/* Bandas guía sutiles por jerarquía */}
                <line x1={18} y1={64} x2={642} y2={64} stroke={pal.linea} strokeDasharray="2 5" />
                <line x1={18} y1={158} x2={642} y2={158} stroke={pal.linea} strokeDasharray="2 5" />
                <line x1={18} y1={248} x2={642} y2={248} stroke={pal.linea} strokeDasharray="2 5" />

                <text x={14} y={56} fill={pal.aviso} fontSize={10.5} fontFamily="var(--esme-font-mono)">
                  hold
                </text>
                <text x={14} y={150} fill={pal.exito} fontSize={10.5} fontFamily="var(--esme-font-mono)">
                  constraint
                </text>
                <text x={14} y={240} fill={pal.tintaSuave} fontSize={10.5} fontFamily="var(--esme-font-mono)">
                  context
                </text>

                {/* Aristas curvas Bézier con marcadores direccionales */}
                {grafo.aristas.map((ar, idx) => {
                  const p1 = posiciones.get(ar.origen);
                  const p2 = posiciones.get(ar.destino);
                  if (!p1 || !p2) return null;
                  const mx = (p1.x + p2.x) / 2 + (idx % 2 === 0 ? 22 : -22);
                  const my = (p1.y + p2.y) / 2;
                  const stroke =
                    ar.tipo === "reemplaza"
                      ? pal.alerta
                      : ar.tipo === "relaciona"
                        ? pal.exito
                        : pal.lineaFuerte;
                  const marker =
                    ar.tipo === "reemplaza"
                      ? "url(#esme-flecha-reemplaza)"
                      : ar.tipo === "relaciona"
                        ? "url(#esme-flecha-relaciona)"
                        : "url(#esme-flecha-base)";
                  return (
                    <path
                      key={`${ar.origen}-${ar.destino}-${idx}`}
                      d={`M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}`}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={ar.tipo === "sostiene" || ar.tipo === "relaciona" ? 1.55 : 1.25}
                      strokeDasharray={ar.tipo === "reemplaza" ? "4 3" : undefined}
                      markerEnd={marker}
                    />
                  );
                })}

                {/* Nodos constelación con halos diferenciados por jerarquía */}
                {nodosVisiblesGrafo.map((n) => {
                  const pos = posiciones.get(n.id);
                  if (!pos) return null;
                  const activo = nodoActivo?.id === n.id;
                  const col = colorNivel(n.nivel);
                  const nivelSeg = normalizarNivelSeguro(n.nivel);
                  return (
                    <g
                      key={n.id}
                      data-testid={`nodo-grafo-${n.id}`}
                      onClick={() => setNodoSeleccionadoId(n.id)}
                      style={{ cursor: "pointer" }}
                    >
                      {/* Halo sutil de jerarquía (más radiante al consolidar Auto-Dream) */}
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={ejecutandoSuenio ? 23 : nivelSeg === "hold" ? 20 : 17}
                        fill={col}
                        opacity={ejecutandoSuenio ? 0.22 : activo ? 0.18 : 0.08}
                      />
                      {activo && (
                        <circle cx={pos.x} cy={pos.y} r={19} fill="none" stroke={col} strokeWidth={1.5} opacity={0.75} />
                      )}
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={11.5}
                        fill={activo ? col : pal.fondoPanel}
                        stroke={col}
                        strokeWidth={2}
                      />
                      <text
                        x={pos.x}
                        y={pos.y + 32}
                        textAnchor="middle"
                        fill={activo ? pal.tinta : pal.tintaSecundaria}
                        fontSize={10.5}
                      >
                        {n.dominio}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </section>

          {/* Inspector bi-temporal */}
          <aside className="space-y-3 border-t pt-3 lg:col-span-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5" style={{ borderColor: pal.linea }}>
            {nodoActivo ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold" style={{ color: colorNivel(nodoActivo.nivel) }}>
                    {ETIQUETA_NIVEL[normalizarNivelSeguro(nodoActivo.nivel)]}
                  </span>
                  <span className="font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                    {(nodoActivo.confianza * 100).toFixed(0)} %
                  </span>
                </div>
                <p className="text-[14px] leading-relaxed" style={{ color: pal.tinta }}>
                  {nodoActivo.texto}
                </p>
                <div className="space-y-1.5 border-t pt-3 text-[12px]" style={{ borderColor: pal.linea }}>
                  <div className="flex justify-between">
                    <span style={{ color: pal.tintaSuave }}>Dominio</span>
                    <span style={{ color: pal.tinta }}>{nodoActivo.dominio}</span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: pal.tintaSuave }}>Válido desde</span>
                    <span className="font-mono tabular-nums" style={{ color: pal.tinta }}>
                      {nodoActivo.validoDesde}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: pal.tintaSuave }}>Estado</span>
                    <span style={{ color: nodoActivo.reemplazadoEn ? pal.aviso : pal.exito }}>
                      {nodoActivo.reemplazadoEn ? `Reemplazado (${nodoActivo.reemplazadoEn})` : "Vigente"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: pal.tintaSuave }}>Procedencia SHA-256</span>
                    <span className="inline-flex items-center gap-1 font-mono" style={{ color: pal.tinta }}>
                      <ShieldCheck className="size-3.5" strokeWidth={1.65} />
                      {nodoActivo.sha256.slice(0, 12)}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-[13px]" style={{ color: pal.tintaSuave }}>
                Sin nodos seleccionados.
              </p>
            )}
          </aside>
        </div>

        {/* Formulario "Recordar ahora" */}
        <form onSubmit={(e) => void guardarRecuerdo(e)} className="grid grid-cols-1 gap-2 border-y py-4 sm:grid-cols-12" style={{ borderColor: pal.linea }}>
          <input
            type="text"
            data-testid="mente-recordar-input"
            aria-label="Nuevo recuerdo o restricción para la memoria viva"
            value={nuevoTexto}
            onChange={(e) => setNuevoTexto(e.target.value)}
            placeholder="Recordar ahora una regla, decisión o contexto del proyecto..."
            className="rounded-lg border bg-transparent px-3 py-2 text-[13.5px] outline-none sm:col-span-6"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          />
          <select
            aria-label="Nivel de precedencia"
            value={nuevoNivel}
            onChange={(e) => setNuevoNivel(e.target.value as NivelMemoriaV3)}
            className="rounded-lg border bg-transparent px-2.5 py-2 text-[13px] sm:col-span-2"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          >
            <option value="hold" style={{ backgroundColor: pal.fondoMenu }}>hold</option>
            <option value="constraint" style={{ backgroundColor: pal.fondoMenu }}>constraint</option>
            <option value="context" style={{ backgroundColor: pal.fondoMenu }}>context</option>
          </select>
          <input
            type="text"
            aria-label="Dominio del recuerdo"
            value={nuevoDominio}
            onChange={(e) => setNuevoDominio(e.target.value)}
            className="rounded-lg border bg-transparent px-2.5 py-2 text-[13px] outline-none sm:col-span-2"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          />
          <button
            type="submit"
            data-testid="mente-recordar-boton"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium sm:col-span-2"
            style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
          >
            <Plus className="size-4" strokeWidth={2} />
            <span>Recordar</span>
          </button>
        </form>

        {/* Buscador instantáneo + Lista virtualizada (@tanstack/react-virtual) */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
              Memoria indexada ({nodosFiltrados.length})
            </h2>
            <div className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5" style={{ borderColor: pal.lineaFuerte }}>
              <Search className="size-3.5" strokeWidth={1.7} style={{ color: pal.tintaSuave }} />
              <input
                type="search"
                data-testid="mente-buscar-input"
                aria-label="Buscar recuerdos en la memoria viva"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Filtrar por texto, dominio o nivel..."
                className="w-52 bg-transparent text-[13px] outline-none"
                style={{ color: pal.tinta }}
              />
            </div>
          </div>

          <div
            ref={listaRef}
            data-testid="mente-lista-virtual"
            className="h-[260px] overflow-y-auto border-t"
            style={{ borderColor: pal.linea }}
          >
            <div style={{ height: `${Math.max(virtualizer.getTotalSize(), nodosFiltrados.length > 0 ? 78 : 0)}px`, position: "relative", width: "100%" }}>
              {(virtualizer.getVirtualItems().length > 0
                ? virtualizer.getVirtualItems()
                : nodosFiltrados.slice(0, 20).map((_, index) => ({ index, size: 78, start: index * 78 }))
              ).map((vItem) => {
                const nodo = nodosFiltrados[vItem.index];
                if (!nodo) return null;
                return (
                  <button
                    key={nodo.id}
                    type="button"
                    onClick={() => setNodoSeleccionadoId(nodo.id)}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: `${vItem.size}px`,
                      transform: `translateY(${vItem.start}px)`,
                      borderColor: pal.linea,
                      backgroundColor: nodoActivo?.id === nodo.id ? pal.fondoHover : "transparent",
                    }}
                    className="flex flex-col justify-center border-b px-2 text-left transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                        {nodo.texto}
                      </span>
                      <span className="shrink-0 font-mono text-[11px]" style={{ color: colorNivel(nodo.nivel) }}>
                        {nodo.nivel}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-3 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                      <span>{nodo.dominio}</span>
                      <span className="font-mono tabular-nums">{nodo.validoDesde}</span>
                      <span className="font-mono">{nodo.sha256.slice(0, 10)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Ronda 33: Migración Día-1 y Desaprendizaje Criptográfico SHA-256 (Rust #13) */}
        <PanelMigracionYDesaprendizaje
          cliente={cliente}
          pal={pal}
          onMemoriaActualizada={() => {
            if (!cliente.tieneToken()) return;
            void cliente
              .obtenerGrafoMente()
              .then((g) => {
                if (g.ok && Array.isArray(g.nodos)) onActualizarGrafo(g);
              })
              .catch(() => undefined);
          }}
        />
      </div>
    </div>
  );
}
