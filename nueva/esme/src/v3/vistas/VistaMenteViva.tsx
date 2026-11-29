import { useVirtualizer } from "@tanstack/react-virtual";
import { Brain, Moon, Plus, Search, ShieldCheck } from "lucide-react";
import type React from "react";
import { useMemo, useRef, useState } from "react";
import type {
  ClienteVivoV3,
  GrafoMenteV3,
  NivelMemoriaV3,
  NodoMenteV3,
} from "../cliente-vivo";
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

export function VistaMenteViva({
  pal,
  cliente,
  grafo,
  onActualizarGrafo,
}: PropsVistaMenteViva): React.JSX.Element {
  const [busqueda, setBusqueda] = useState("");
  const [nodoSeleccionadoId, setNodoSeleccionadoId] = useState<string>(grafo.nodos[0]?.id ?? "");
  const [nuevoTexto, setNuevoTexto] = useState("");
  const [nuevoNivel, setNuevoNivel] = useState<NivelMemoriaV3>("constraint");
  const [nuevoDominio, setNuevoDominio] = useState("proyecto");
  const [informeSuenio, setInformeSuenio] = useState<string | null>(null);
  const [ejecutandoSuenio, setEjecutandoSuenio] = useState(false);

  const listaRef = useRef<HTMLDivElement | null>(null);

  const nodosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return grafo.nodos;
    return grafo.nodos.filter(
      (n) =>
        n.texto.toLowerCase().includes(q) ||
        n.dominio.toLowerCase().includes(q) ||
        n.nivel.toLowerCase().includes(q),
    );
  }, [grafo.nodos, busqueda]);

  const virtualizer = useVirtualizer({
    count: nodosFiltrados.length,
    getScrollElement: () => listaRef.current,
    estimateSize: () => 78,
    overscan: 5,
    initialRect: { width: 640, height: 320 },
  });

  // Posiciones deterministas en el grafo SVG por jerarquía hold (arriba) > constraint (medio) > context (abajo)
  const posiciones = useMemo(() => {
    const mapa = new Map<string, { readonly x: number; readonly y: number }>();
    const porNivel: Record<NivelMemoriaV3, NodoMenteV3[]> = {
      hold: [],
      constraint: [],
      context: [],
    };
    for (const n of grafo.nodos) {
      const nivelSeguro: NivelMemoriaV3 =
        n.nivel === "hold" || n.nivel === "constraint" || n.nivel === "context" ? n.nivel : "context";
      porNivel[nivelSeguro].push(n);
    }
    const filas: readonly [NivelMemoriaV3, number][] = [
      ["hold", 56],
      ["constraint", 145],
      ["context", 234],
    ];
    for (const [nivel, y] of filas) {
      const lista = porNivel[nivel];
      const paso = 640 / (lista.length + 1);
      lista.forEach((n, idx) => {
        mapa.set(n.id, { x: Math.round(paso * (idx + 1)), y });
      });
    }
    return mapa;
  }, [grafo.nodos]);

  const nodoActivo =
    grafo.nodos.find((n) => n.id === nodoSeleccionadoId) ?? nodosFiltrados[0] ?? grafo.nodos[0];

  const colorNivel = (nivel: NivelMemoriaV3): string => {
    if (nivel === "hold") return pal.acento;
    if (nivel === "constraint") return pal.exito;
    return pal.tintaSecundaria;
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
        if (grafoVivo.ok) {
          onActualizarGrafo(grafoVivo);
        }
      } else {
        const siguiente: GrafoMenteV3 = {
          ...grafo,
          nodos: [res.nodo, ...grafo.nodos],
          aristas: grafo.nodos[0]
            ? [...grafo.aristas, { origen: grafo.nodos[0].id, destino: res.nodo.id, tipo: "contexto" }]
            : grafo.aristas,
        };
        onActualizarGrafo(siguiente);
      }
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
          if (grafoVivo.ok) {
            onActualizarGrafo(grafoVivo);
          }
        } else {
          onActualizarGrafo({ ...grafo, ultimoSuenio: "Recién completado · Auto-Dream 4 fases" });
        }
      }
    } finally {
      setEjecutandoSuenio(false);
    }
  };

  return (
    <div data-testid="vista-mente-viva" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1040px] space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
          <div>
            <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
              Mente Viva · Grafo Bi-Temporal
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Jerarquía de precedencia <code className="font-mono">hold &gt; constraint &gt; context</code> con trazabilidad SHA-256 y consolidación Auto-Dream.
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
            <span>{ejecutandoSuenio ? "Consolidando..." : "Ejecutar Auto-Dream (4 fases)"}</span>
          </button>
        </header>

        {informeSuenio && (
          <p data-testid="informe-auto-dream" className="border-b pb-3 text-[13px]" style={{ borderColor: pal.linea, color: pal.exito }}>
            {informeSuenio}
          </p>
        )}

        {/* Grafo SVG espacial interactivo + Inspector del nodo seleccionado */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-2 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]" style={{ color: pal.tintaSuave }}>
              <span className="flex items-center gap-1.5">
                <Brain className="size-3.5" strokeWidth={1.7} />
                <span>Haz clic en cualquier nodo para inspeccionar su validez bi-temporal</span>
              </span>
              <span>{grafo.ultimoSuenio}</span>
            </div>

            <div className="overflow-x-auto border-y py-2" style={{ borderColor: pal.linea }}>
              <svg
                data-testid="grafo-mente-svg"
                viewBox="0 0 640 300"
                className="h-[268px] w-full min-w-[440px]"
                role="img"
                aria-label="Grafo interactivo de memoria viva hold, constraint y context"
              >
                {/* Etiquetas discretas de capas */}
                <text x={12} y={59} fill={pal.tintaSuave} fontSize={11} fontFamily="var(--esme-font-mono)">
                  hold
                </text>
                <text x={12} y={148} fill={pal.tintaSuave} fontSize={11} fontFamily="var(--esme-font-mono)">
                  constraint
                </text>
                <text x={12} y={237} fill={pal.tintaSuave} fontSize={11} fontFamily="var(--esme-font-mono)">
                  context
                </text>

                {/* Aristas de relación / reemplazo */}
                {grafo.aristas.map((ar, idx) => {
                  const p1 = posiciones.get(ar.origen);
                  const p2 = posiciones.get(ar.destino);
                  if (!p1 || !p2) return null;
                  return (
                      <line
                        key={`${ar.origen}-${ar.destino}-${idx}`}
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke={
                          ar.tipo === "reemplaza"
                            ? pal.alerta
                            : ar.tipo === "relaciona"
                              ? pal.exito
                              : pal.lineaFuerte
                        }
                        strokeWidth={ar.tipo === "sostiene" || ar.tipo === "relaciona" ? 1.6 : 1.2}
                        strokeDasharray={ar.tipo === "reemplaza" ? "4 3" : undefined}
                      />
                  );
                })}

                {/* Nodos clicables */}
                {grafo.nodos.map((n) => {
                  const pos = posiciones.get(n.id);
                  if (!pos) return null;
                  const activo = nodoActivo?.id === n.id;
                  const col = colorNivel(n.nivel);
                  return (
                    <g
                      key={n.id}
                      data-testid={`nodo-grafo-${n.id}`}
                      onClick={() => setNodoSeleccionadoId(n.id)}
                      style={{ cursor: "pointer" }}
                    >
                      {activo && (
                        <circle cx={pos.x} cy={pos.y} r={19} fill="none" stroke={col} strokeWidth={1.5} opacity={0.55} />
                      )}
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={12}
                        fill={activo ? col : pal.fondoPanel}
                        stroke={col}
                        strokeWidth={2}
                      />
                      <text
                        x={pos.x}
                        y={pos.y + 31}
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
                    {ETIQUETA_NIVEL[nodoActivo.nivel]}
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
            <div
              className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
              style={{ borderColor: pal.lineaFuerte }}
            >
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
            <div style={{ height: `${virtualizer.getTotalSize()}px`, position: "relative", width: "100%" }}>
              {virtualizer.getVirtualItems().map((vItem) => {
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
      </div>
    </div>
  );
}
