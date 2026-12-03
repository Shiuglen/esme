// Esme v4.3 — Dock flotante de actividad concurrente:
// Permite ver, saltar o detener hilos agénticos corriendo en paralelo en segundo plano sin perder tokens.
import { Activity, ArrowUpRight, Square } from "lucide-react";
import type React from "react";

export interface StreamEnCursoV4 {
  readonly clave: string;
  readonly hiloId: string | null;
  readonly titulo: string;
  readonly modeloNombre: string;
  readonly pasoActual: string;
  readonly iniciadoEnMs: number;
}

export interface PropsDockActividadV4 {
  readonly streams: readonly StreamEnCursoV4[];
  readonly hiloActivoId: string | null;
  readonly onAbrirHilo: (clave: string, hiloId: string | null) => void;
  readonly onDetener: (clave: string) => void;
}

export function DockActividadV4({
  streams,
  hiloActivoId,
  onAbrirHilo,
  onDetener,
}: PropsDockActividadV4): React.JSX.Element | null {
  if (streams.length === 0) return null;

  return (
    <aside
      data-testid="v4-dock-actividad"
      aria-label="Tareas activas en segundo plano"
      className="v4-glass v4-hairline-strong fixed right-4 bottom-4 z-40 w-[312px] max-w-[calc(100vw-2rem)] rounded-2xl border p-2.5"
      style={{ boxShadow: "var(--v4-shadow)" }}
    >
      <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] font-medium" style={{ color: "var(--v4-text-3)" }}>
        <span className="inline-flex items-center gap-1.5" style={{ color: "var(--v4-accent-text)" }}>
          <Activity className="size-3.5" />
          <span>
            {streams.length === 1 ? "1 hilo en ejecución" : `${streams.length} hilos en paralelo`}
          </span>
        </span>
        <span>Sin bloqueo</span>
      </div>

      <div className="space-y-1.5">
        {streams.map((s) => {
          const esActual = Boolean(s.hiloId && s.hiloId === hiloActivoId);
          return (
            <div
              key={s.clave}
              data-testid={`v4-dock-item-${s.clave}`}
              className="v4-hairline flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2"
              style={{ backgroundColor: "var(--v4-surface)" }}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: "var(--v4-accent)" }} />
                  <span className="truncate text-[12px] font-medium" style={{ color: "var(--v4-text)" }}>
                    {s.titulo || "Nuevo hilo"}
                  </span>
                </div>
                <p className="mt-0.5 truncate pl-3 text-[11px]" style={{ color: "var(--v4-text-3)" }}>
                  {s.modeloNombre} · {s.pasoActual}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {!esActual && (
                  <button
                    type="button"
                    data-testid={`v4-dock-ir-${s.clave}`}
                    aria-label={`Abrir ${s.titulo}`}
                    onClick={() => onAbrirHilo(s.clave, s.hiloId)}
                    className="v4-btn v4-hairline inline-flex h-6 items-center gap-0.5 rounded-lg border px-2 text-[11px] font-medium"
                    style={{ color: "var(--v4-accent-text)" }}
                  >
                    <span>Ver</span>
                    <ArrowUpRight className="size-3" />
                  </button>
                )}
                <button
                  type="button"
                  data-testid={`v4-dock-detener-${s.clave}`}
                  aria-label={`Detener ${s.titulo}`}
                  onClick={() => onDetener(s.clave)}
                  className="v4-btn v4-hairline inline-flex size-6 items-center justify-center rounded-lg border"
                  style={{ color: "var(--v4-text-2)" }}
                >
                  <Square className="size-2.5 fill-current" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

export default DockActividadV4;
