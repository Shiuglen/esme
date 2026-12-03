// Esme v4.3 — Mapa Visual de Ramas: árbol interactivo SVG Bézier para explorar, saltar y bifurcar hilos.
import { ArrowUpRight, GitBranch, GitFork, MessageSquare, X } from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import type { HiloResumenV4 } from "../cliente-v4";

export interface PropsMapaRamasV4 {
  readonly hilos: readonly HiloResumenV4[];
  readonly hiloActivoId: string | null;
  readonly onSeleccionarHilo: (id: string) => void;
  readonly onBifurcarHilo: (id: string) => void;
  readonly onCerrar: () => void;
}

interface FamiliaRamas {
  readonly raiz: HiloResumenV4;
  readonly ramas: readonly HiloResumenV4[];
}

export function MapaRamasV4({
  hilos,
  hiloActivoId,
  onSeleccionarHilo,
  onBifurcarHilo,
  onCerrar,
}: PropsMapaRamasV4): React.JSX.Element {
  const familias = useMemo<readonly FamiliaRamas[]>(() => {
    const porId = new Map(hilos.map((h) => [h.id, h]));
    const hijosPorRaiz = new Map<string, HiloResumenV4[]>();
    const raices: HiloResumenV4[] = [];

    for (const h of hilos) {
      if (h.padreHiloId && porId.has(h.padreHiloId)) {
        const lista = hijosPorRaiz.get(h.padreHiloId) ?? [];
        lista.push(h);
        hijosPorRaiz.set(h.padreHiloId, lista);
      } else {
        raices.push(h);
      }
    }

    const todas = raices.map((raiz) => ({
      raiz,
      ramas: (hijosPorRaiz.get(raiz.id) ?? []).sort((a, b) => a.actualizadaEnIso.localeCompare(b.actualizadaEnIso)),
    }));

    // Priorizar la familia del hilo activo y luego familias con ramas
    return todas.sort((a, b) => {
      const aAct = a.raiz.id === hiloActivoId || a.ramas.some((r) => r.id === hiloActivoId) ? 1 : 0;
      const bAct = b.raiz.id === hiloActivoId || b.ramas.some((r) => r.id === hiloActivoId) ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      if (a.ramas.length !== b.ramas.length) return b.ramas.length - a.ramas.length;
      return b.raiz.actualizadaEnIso.localeCompare(a.raiz.actualizadaEnIso);
    });
  }, [hilos, hiloActivoId]);

  return (
    <section
      data-testid="v4-mapa-ramas"
      aria-label="Mapa visual de ramas de conversación"
      className="v4-portada-lienzo mx-auto w-full max-w-[960px] space-y-6 px-6 py-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-[12px] font-medium" style={{ color: "var(--v4-accent-text)" }}>
            <GitBranch className="size-3.5" />
            <span>Árbol de pensamiento</span>
          </div>
          <h2 className="v4-display mt-1 text-[26px] font-medium">Mapa de ramas</h2>
          <p className="text-[13px]" style={{ color: "var(--v4-text-2)" }}>
            Explora caminos paralelos de tus conversaciones, salta entre ramas o abre una bifurcación nueva en un clic.
          </p>
        </div>
        <button
          type="button"
          data-testid="v4-mapa-cerrar"
          onClick={onCerrar}
          className="v4-btn v4-hairline-strong inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12.5px] font-medium"
          style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)" }}
        >
          <X className="size-3.5" />
          <span>Volver al estudio</span>
        </button>
      </div>

      {familias.length === 0 ? (
        <div
          className="v4-hairline rounded-2xl border p-8 text-center text-[13.5px]"
          style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text-2)" }}
        >
          Todavía no hay conversaciones registradas. Empieza un hilo y usa «Ramificar» para explorar enfoques paralelos.
        </div>
      ) : (
        <div className="space-y-6">
          {familias.slice(0, 6).map(({ raiz, ramas }) => {
            const raizActiva = raiz.id === hiloActivoId;
            return (
              <div
                key={raiz.id}
                className="v4-hairline-strong rounded-2xl border p-5"
                style={{ backgroundColor: "var(--v4-surface)" }}
              >
                {/* Nodo raíz */}
                <div className="grid gap-4 md:grid-cols-[290px_48px_1fr] md:items-center">
                  <div
                    data-testid={`v4-mapa-nodo-${raiz.id}`}
                    className="space-y-3 rounded-xl border p-3.5"
                    style={{
                      borderColor: raizActiva ? "var(--v4-accent)" : "var(--v4-border-strong)",
                      backgroundColor: raizActiva ? "var(--v4-accent-soft)" : "var(--v4-bg)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="v4-mono font-medium" style={{ color: "var(--v4-accent-text)" }}>
                        RAÍZ
                      </span>
                      <span className="v4-mono" style={{ color: "var(--v4-text-3)" }}>
                        {raiz.totalMensajes ?? 0} msgs
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[13.5px] font-semibold">{raiz.titulo || "Sin título"}</p>
                    <p className="v4-mono truncate text-[11px]" style={{ color: "var(--v4-text-3)" }}>
                      {raiz.modeloId ?? "esme/auto"}
                    </p>
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        data-testid={`v4-mapa-abrir-${raiz.id}`}
                        onClick={() => onSeleccionarHilo(raiz.id)}
                        className="v4-btn v4-hairline-strong inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                        style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)" }}
                      >
                        <span>Abrir</span>
                        <ArrowUpRight className="size-3" />
                      </button>
                      <button
                        type="button"
                        data-testid={`v4-mapa-bifurcar-${raiz.id}`}
                        onClick={() => onBifurcarHilo(raiz.id)}
                        className="v4-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-medium"
                        style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}
                      >
                        <GitFork className="size-3" />
                        <span>Bifurcar</span>
                      </button>
                    </div>
                  </div>

                  {/* Conectores SVG Bézier */}
                  <div className="hidden h-full min-h-[84px] items-center justify-center md:flex" aria-hidden="true">
                    <svg width="48" height={Math.max(84, ramas.length * 76)} viewBox={`0 0 48 ${Math.max(84, ramas.length * 76)}`} className="overflow-visible">
                      {ramas.length === 0 ? (
                        <path d="M 0 42 C 20 42, 28 42, 48 42" fill="none" stroke="var(--v4-border-strong)" strokeWidth="1.5" strokeDasharray="3 3" />
                      ) : (
                        ramas.map((r, idx) => {
                          const totalH = Math.max(84, ramas.length * 76);
                          const yStart = totalH / 2;
                          const yEnd = ((idx + 0.5) * totalH) / ramas.length;
                          const esAct = r.id === hiloActivoId;
                          return (
                            <path
                              key={r.id}
                              d={`M 0 ${yStart} C 24 ${yStart}, 24 ${yEnd}, 48 ${yEnd}`}
                              fill="none"
                              stroke={esAct ? "var(--v4-accent)" : "var(--v4-border-strong)"}
                              strokeWidth={esAct ? "2.2" : "1.6"}
                            />
                          );
                        })
                      )}
                    </svg>
                  </div>

                  {/* Ramas hijas */}
                  {ramas.length === 0 ? (
                    <div
                      className="v4-hairline flex items-center justify-between gap-3 rounded-xl border border-dashed p-3.5 text-[12.5px]"
                      style={{ color: "var(--v4-text-3)" }}
                    >
                      <span>Sin ramas paralelas aún.</span>
                      <button
                        type="button"
                        onClick={() => onBifurcarHilo(raiz.id)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                        style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
                      >
                        <GitFork className="size-3" />
                        <span>Crear primera rama</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {ramas.map((r, idx) => {
                        const sel = r.id === hiloActivoId;
                        return (
                          <div
                            key={r.id}
                            data-testid={`v4-mapa-nodo-${r.id}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5"
                            style={{
                              borderColor: sel ? "var(--v4-accent)" : "var(--v4-border)",
                              backgroundColor: sel ? "var(--v4-accent-soft)" : "var(--v4-bg)",
                            }}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-[11px]">
                                <span className="v4-mono font-medium" style={{ color: "var(--v4-accent-text)" }}>
                                  Rama {idx + 1}
                                </span>
                                <span className="inline-flex items-center gap-1" style={{ color: "var(--v4-text-3)" }}>
                                  <MessageSquare className="size-3" />
                                  {r.totalMensajes ?? 0}
                                </span>
                                <span className="v4-mono truncate" style={{ color: "var(--v4-text-3)" }}>
                                  · {r.modeloId ?? "esme/auto"}
                                </span>
                              </div>
                              <p className="mt-0.5 truncate text-[13px] font-medium">{r.titulo || `Rama ${idx + 1}`}</p>
                            </div>
                            <button
                              type="button"
                              data-testid={`v4-mapa-abrir-${r.id}`}
                              onClick={() => onSeleccionarHilo(r.id)}
                              className="v4-btn v4-hairline-strong inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                              style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)" }}
                            >
                              <span>Abrir</span>
                              <ArrowUpRight className="size-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default MapaRamasV4;
