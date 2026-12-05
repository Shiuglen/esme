// Esme v5.0 Lab — Dock flotante de Mission Control (hilos paralelos locales + ejecuciones persistentes AZARK).
// Permite saltar, detener o inyectar una redirección `Steer` en vivo sin abortar el trabajo en curso.
import { Activity, ArrowUpRight, CornerDownRight, Send, Square } from "lucide-react";
import type React from "react";
import { useState } from "react";
import type { ResumenEjecucionPersistenteV4 } from "../cliente-v4";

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
  readonly ejecucionesServidor?: readonly ResumenEjecucionPersistenteV4[];
  readonly hiloActivoId: string | null;
  readonly onAbrirHilo: (clave: string, hiloId: string | null) => void;
  readonly onDetener: (clave: string) => void;
  readonly onSteerServidor?: (ejecucionId: string, instruccion: string) => Promise<boolean> | void;
  readonly onDetenerServidor?: (ejecucionId: string) => void;
}

export function DockActividadV4({
  streams,
  ejecucionesServidor = [],
  hiloActivoId,
  onAbrirHilo,
  onDetener,
  onSteerServidor,
  onDetenerServidor,
}: PropsDockActividadV4): React.JSX.Element | null {
  const [steerAbiertoId, setSteerAbiertoId] = useState<string | null>(null);
  const [textoSteer, setTextoSteer] = useState("");
  const [steerEnviadoId, setSteerEnviadoId] = useState<string | null>(null);

  const activasAzark = ejecucionesServidor.filter((e) => e.estado === "ejecutando");
  const totalActivas = streams.length + activasAzark.length;
  if (totalActivas === 0) return null;

  const enviarSteer = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const limpia = textoSteer.trim();
    if (!limpia || !onSteerServidor) return;
    await onSteerServidor(id, limpia);
    setTextoSteer("");
    setSteerAbiertoId(null);
    setSteerEnviadoId(id);
    window.setTimeout(() => setSteerEnviadoId((prev) => (prev === id ? null : prev)), 2000);
  };

  return (
    <aside
      data-testid="v4-dock-actividad"
      aria-label="Tareas activas en segundo plano"
      className="v4-glass v4-hairline-strong fixed right-4 bottom-4 z-40 w-[332px] max-w-[calc(100vw-2rem)] rounded-2xl border p-2.5"
      style={{ boxShadow: "var(--v4-shadow)" }}
    >
      <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] font-medium" style={{ color: "var(--v4-text-3)" }}>
        <span className="inline-flex items-center gap-1.5" style={{ color: "var(--v4-accent-text)" }}>
          <Activity className="size-3.5" />
          <span>
            {totalActivas === 1 ? "1 ejecución activa" : `${totalActivas} ejecuciones en paralelo`}
          </span>
        </span>
        <span className="v4-mono text-[10px]">AZARK · Sin bloqueo</span>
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

        {activasAzark.map((ej) => (
          <div
            key={ej.id}
            data-testid={`v4-dock-azark-${ej.id}`}
            className="v4-hairline space-y-2 rounded-xl border px-2.5 py-2"
            style={{ backgroundColor: "var(--v4-surface)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: "var(--v4-ok)" }} />
                  <span className="truncate text-[12px] font-medium" style={{ color: "var(--v4-text)" }}>
                    {ej.titulo}
                  </span>
                </div>
                <p className="mt-0.5 truncate pl-3 text-[11px]" style={{ color: "var(--v4-text-3)" }}>
                  AZARK · {ej.pasoActual}
                  {steerEnviadoId === ej.id ? " · Steer en cola ✓" : ej.steersAplicados > 0 ? ` · ${ej.steersAplicados} steer` : ""}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {onSteerServidor && (
                  <button
                    type="button"
                    data-testid={`v4-dock-steer-toggle-${ej.id}`}
                    onClick={() => setSteerAbiertoId((prev) => (prev === ej.id ? null : ej.id))}
                    className="v4-btn v4-hairline inline-flex h-6 items-center gap-0.5 rounded-lg border px-2 text-[10.5px] font-medium"
                    style={{ color: "var(--v4-accent-text)" }}
                  >
                    <CornerDownRight className="size-3" />
                    <span>Steer</span>
                  </button>
                )}
                {onDetenerServidor && (
                  <button
                    type="button"
                    data-testid={`v4-dock-detener-azark-${ej.id}`}
                    aria-label={`Detener ${ej.titulo}`}
                    onClick={() => onDetenerServidor(ej.id)}
                    className="v4-btn v4-hairline inline-flex size-6 items-center justify-center rounded-lg border"
                    style={{ color: "var(--v4-text-2)" }}
                  >
                    <Square className="size-2.5 fill-current" />
                  </button>
                )}
              </div>
            </div>

            {steerAbiertoId === ej.id && onSteerServidor && (
              <form onSubmit={(e) => void enviarSteer(e, ej.id)} className="flex items-center gap-1.5">
                <input
                  type="text"
                  data-testid="v4-dock-steer-input"
                  value={textoSteer}
                  onChange={(e) => setTextoSteer(e.target.value)}
                  placeholder="Redirigir en vuelo sin abortar…"
                  className="v4-hairline flex-1 rounded-lg border bg-transparent px-2 py-1 text-[11.5px] outline-none"
                  style={{ color: "var(--v4-text)" }}
                />
                <button
                  type="submit"
                  data-testid="v4-dock-steer-enviar"
                  disabled={!textoSteer.trim()}
                  className="inline-flex h-6 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold disabled:opacity-40"
                  style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
                >
                  <Send className="size-2.5" />
                </button>
              </form>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}

export default DockActividadV4;
