// Esme v4 — Barra lateral minimalista 248px colapsable (⌘B):
// Logo + "+ Nuevo chat", buscador, 3 puertas (Chats · Proyectos · Artefactos),
// hilos agrupados por fecha (Hoy / Ayer / Anteriores) y 1 sola fila al pie (Ajustes + conexión).
import {
  FolderKanban,
  GitBranch,
  Layers,
  MessageSquare,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import type { HiloResumenV4 } from "../cliente-v4";

export type VistaPrincipalV4 = "chats" | "proyectos" | "artefactos";

export interface PropsBarraLateralV4 {
  readonly abierta: boolean;
  readonly vista: VistaPrincipalV4;
  readonly hilos: readonly HiloResumenV4[];
  readonly hiloActivoId: string | null;
  readonly hilosEnCursoIds?: ReadonlySet<string>;
  readonly busqueda: string;
  readonly totalConectados: number;
  readonly conectadoServidor: boolean;
  readonly conteos: { readonly proyectos: number; readonly artefactos: number };
  readonly onColapsar: () => void;
  readonly onCambiarVista: (v: VistaPrincipalV4) => void;
  readonly onNuevoChat: () => void;
  readonly onSeleccionarHilo: (id: string) => void;
  readonly onEliminarHilo: (id: string) => void;
  readonly onBusquedaChange: (q: string) => void;
  readonly onAbrirAjustes: () => void;
  readonly onAbrirEsmeId?: () => void;
}

function clasificarGrupoFecha(iso: string, ahoraMs: number): "Hoy" | "Ayer" | "Anteriores" {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Hoy";
  const hoy = new Date(ahoraMs);
  const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()).getTime();
  if (ts >= inicioHoy) return "Hoy";
  if (ts >= inicioHoy - 86_400_000) return "Ayer";
  return "Anteriores";
}

export function BarraLateralV4({
  abierta,
  vista,
  hilos,
  hiloActivoId,
  hilosEnCursoIds,
  busqueda,
  totalConectados,
  conectadoServidor,
  conteos,
  onColapsar,
  onCambiarVista,
  onNuevoChat,
  onSeleccionarHilo,
  onEliminarHilo,
  onBusquedaChange,
  onAbrirAjustes,
  onAbrirEsmeId,
}: PropsBarraLateralV4): React.JSX.Element | null {
  const grupos = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const filtrados = q ? hilos.filter((h) => h.titulo.toLowerCase().includes(q)) : hilos;
    const ahora = Date.now();
    const mapa: Record<"Hoy" | "Ayer" | "Anteriores", HiloResumenV4[]> = {
      Hoy: [],
      Ayer: [],
      Anteriores: [],
    };
    for (const h of filtrados) {
      mapa[clasificarGrupoFecha(h.actualizadaEnIso, ahora)].push(h);
    }
    return (["Hoy", "Ayer", "Anteriores"] as const)
      .map((etiqueta) => ({ etiqueta, items: mapa[etiqueta] }))
      .filter((g) => g.items.length > 0);
  }, [hilos, busqueda]);

  if (!abierta) return null;

  const puertas: readonly {
    readonly id: VistaPrincipalV4;
    readonly etiqueta: string;
    readonly icono: React.ComponentType<{ className?: string }>;
    readonly cuenta?: number;
  }[] = [
    { id: "chats", etiqueta: "Chats", icono: MessageSquare },
    { id: "proyectos", etiqueta: "Proyectos", icono: FolderKanban, cuenta: conteos.proyectos },
    { id: "artefactos", etiqueta: "Artefactos", icono: Layers, cuenta: conteos.artefactos },
  ];

  const estadoColor =
    conectadoServidor && totalConectados > 0
      ? "var(--v4-ok)"
      : conectadoServidor
        ? "var(--v4-warn)"
        : "var(--v4-text-3)";
  const estadoTexto =
    conectadoServidor && totalConectados > 0
      ? `${totalConectados} conectados`
      : conectadoServidor
        ? "Conectar IA"
        : "Sin servidor";

  return (
    <aside
      data-testid="v4-barra-lateral"
      aria-label="Navegación principal"
      className="v4-hairline flex h-full w-[248px] shrink-0 flex-col border-r select-none"
      style={{ backgroundColor: "var(--v4-sidebar)" }}
    >
      {/* Cabecera: isotipo óptico Esme + botón colapsar */}
      <div className="flex items-center justify-between px-3.5 pt-3.5 pb-2">
        <div className="flex items-center gap-2">
          <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="var(--v4-surface-2)" />
            <path d="M16 6L25 16L16 26L7 16Z" fill="none" stroke="var(--v4-accent)" strokeWidth="2.1" strokeLinejoin="round" />
            <circle cx="16" cy="16" r="2.8" fill="var(--v4-text)" />
          </svg>
          <span className="v4-display text-[16px] font-semibold tracking-[-0.03em]">esme</span>
        </div>
        <button
          type="button"
          data-testid="v4-colapsar-barra"
          onClick={onColapsar}
          aria-label="Ocultar barra lateral"
          title="Ocultar barra lateral (⌘B)"
          className="v4-btn inline-flex size-7 items-center justify-center rounded-lg"
          style={{ color: "var(--v4-text-3)" }}
        >
          <PanelLeftClose className="size-4" />
        </button>
      </div>

      {/* Acción principal: + Nuevo chat */}
      <div className="px-3 pb-2.5">
        <button
          type="button"
          data-testid="v4-nuevo-chat"
          onClick={onNuevoChat}
          className="v4-btn v4-hairline-strong flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-medium"
          style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)" }}
        >
          <Plus className="size-4" style={{ color: "var(--v4-accent)" }} />
          <span>Nuevo chat</span>
        </button>
      </div>

      {/* Buscador de hilos */}
      <div className="px-3 pb-2.5">
        <div
          className="v4-hairline flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
          style={{ backgroundColor: "var(--v4-surface)" }}
        >
          <Search className="size-3.5 shrink-0" style={{ color: "var(--v4-text-3)" }} />
          <input
            type="text"
            data-testid="v4-buscar-hilos"
            aria-label="Buscar conversaciones"
            value={busqueda}
            onChange={(e) => onBusquedaChange(e.target.value)}
            placeholder="Buscar chats…"
            className="w-full bg-transparent text-[12.5px] outline-none placeholder:opacity-60"
            style={{ color: "var(--v4-text)" }}
          />
        </div>
      </div>

      {/* 3 puertas limpias: Chats · Proyectos · Artefactos */}
      <nav className="space-y-0.5 px-2.5 pb-2" aria-label="Secciones">
        {puertas.map((p) => {
          const Icono = p.icono;
          const activo = vista === p.id;
          return (
            <button
              key={p.id}
              type="button"
              data-testid={`v4-puerta-${p.id}`}
              onClick={() => onCambiarVista(p.id)}
              className="v4-btn flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px] font-medium"
              style={{
                backgroundColor: activo ? "var(--v4-active)" : "transparent",
                color: activo ? "var(--v4-text)" : "var(--v4-text-2)",
              }}
            >
              <span className="flex items-center gap-2.5">
                <Icono className="size-4" />
                <span>{p.etiqueta}</span>
              </span>
              {typeof p.cuenta === "number" && p.cuenta > 0 && (
                <span className="v4-mono text-[11px]" style={{ color: "var(--v4-text-3)" }}>
                  {p.cuenta}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Lista de hilos agrupados por fecha */}
      <div className="v4-scroll v4-hairline flex-1 overflow-y-auto border-t px-2.5 py-2.5">
        {grupos.length === 0 ? (
          <div className="space-y-1.5 px-2 py-3 text-[12px]" style={{ color: "var(--v4-text-3)" }}>
            <p>{busqueda.trim() ? "Sin coincidencias." : "Tus hilos aparecerán aquí."}</p>
            {!busqueda.trim() && (
              <p className="flex items-center gap-1.5 text-[11px] opacity-80">
                <span className="v4-mono v4-hairline rounded border px-1 py-0.5 text-[10px]">⌘K</span>
                <span>para saltar o comparar</span>
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {grupos.map((g) => (
              <div key={g.etiqueta} data-testid={`v4-grupo-${g.etiqueta.toLowerCase()}`}>
                <p className="px-2 pb-1 text-[11px] font-medium" style={{ color: "var(--v4-text-3)" }}>
                  {g.etiqueta}
                </p>
                <div className="space-y-0.5">
                  {g.items.map((h) => {
                    const sel = vista === "chats" && hiloActivoId === h.id;
                    return (
                      <div key={h.id} className="group flex items-center gap-1">
                        <button
                          type="button"
                          data-testid={`v4-hilo-${h.id}`}
                          onClick={() => onSeleccionarHilo(h.id)}
                          className="v4-btn flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px]"
                          style={{
                            backgroundColor: sel ? "var(--v4-active)" : "transparent",
                            color: sel ? "var(--v4-text)" : "var(--v4-text-2)",
                          }}
                        >
                          {h.padreHiloId && <GitBranch className="size-3 shrink-0" style={{ color: "var(--v4-accent)" }} />}
                          <span className="min-w-0 flex-1 truncate">{h.titulo || "Sin título"}</span>
                          {hilosEnCursoIds?.has(h.id) && (
                            <span
                              data-testid={`v4-hilo-encurso-${h.id}`}
                              className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium"
                              style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}
                            >
                              <span className="size-1.5 rounded-full" style={{ backgroundColor: "var(--v4-accent)" }} />
                              <span>Activo</span>
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          data-testid={`v4-eliminar-hilo-${h.id}`}
                          aria-label={`Eliminar ${h.titulo}`}
                          onClick={() => onEliminarHilo(h.id)}
                          className="rounded-md p-1 opacity-0 transition-opacity group-hover:opacity-80 focus:opacity-100"
                          style={{ color: "var(--v4-text-3)" }}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pie limpio: Ajustes + Credencial Soberana Esme ID con estado AZARK */}
      <div className="v4-hairline flex items-center justify-between gap-2 border-t px-3 py-2.5">
        <button
          type="button"
          data-testid="v4-abrir-ajustes"
          onClick={onAbrirAjustes}
          className="v4-btn inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-medium"
          style={{ color: "var(--v4-text-2)" }}
        >
          <Settings className="size-3.5" />
          <span>Ajustes</span>
        </button>
        {onAbrirEsmeId ? (
          <button
            type="button"
            data-testid="v4-abrir-esme-id"
            onClick={onAbrirEsmeId}
            title="Abrir credencial soberana Esme ID"
            className="v4-btn v4-hairline inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium"
            style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text-2)" }}
          >
            <span className="size-1.5 rounded-full" style={{ backgroundColor: estadoColor }} />
            <ShieldCheck className="size-3" style={{ color: "var(--v4-accent)" }} />
            <span data-testid="v4-estado-conexion">{estadoTexto}</span>
          </button>
        ) : (
          <span
            data-testid="v4-estado-conexion"
            className="inline-flex items-center gap-1.5 text-[11px]"
            style={{ color: "var(--v4-text-3)" }}
          >
            <span className="size-1.5 rounded-full" style={{ backgroundColor: estadoColor }} />
            <span>{estadoTexto}</span>
          </span>
        )}
      </div>
    </aside>
  );
}

export default BarraLateralV4;
