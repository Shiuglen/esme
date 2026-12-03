// Esme v4.1 — Portada Viva con Identidad Propia (Bricolage Grotesque + continuidad real + atajos de intención).
import { ArrowUpRight, BookmarkCheck, Columns2, FolderKanban, Globe, Layers, MessageSquare, X } from "lucide-react";
import type React from "react";
import type { HiloResumenV4, ProyectoV4 } from "../cliente-v4";
import { CompositorV4, type PropsCompositorV4 } from "./CompositorV4";

export interface PropsPortadaVivaV4 {
  readonly compositorProps: PropsCompositorV4;
  readonly totalConectados: number;
  readonly totalMemoriasActivas: number;
  readonly proyectoActivo: ProyectoV4 | null;
  readonly hilosRecientes: readonly HiloResumenV4[];
  readonly compararActivo: boolean;
  readonly webActiva: boolean;
  readonly onQuitarProyecto: () => void;
  readonly onAbrirProveedores: () => void;
  readonly onAbrirMemoria: () => void;
  readonly onToggleComparar: () => void;
  readonly onToggleWeb: () => void;
  readonly onIniciarArtefacto: () => void;
  readonly onSeleccionarHilo: (id: string) => void;
  readonly onEnfocarCompositor: () => void;
}

export function PortadaVivaV4({
  compositorProps,
  totalConectados,
  totalMemoriasActivas,
  proyectoActivo,
  hilosRecientes,
  compararActivo,
  webActiva,
  onQuitarProyecto,
  onAbrirProveedores,
  onAbrirMemoria,
  onToggleComparar,
  onToggleWeb,
  onIniciarArtefacto,
  onSeleccionarHilo,
  onEnfocarCompositor,
}: PropsPortadaVivaV4): React.JSX.Element {
  const recientes = hilosRecientes.slice(0, 3);

  return (
    <div className="v4-portada-lienzo flex flex-1 flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-[740px] space-y-6">
        {/* Franja superior de presencia real (sin jerga técnica) */}
        <div className="flex flex-wrap items-center justify-center gap-2 text-[12px]">
          <button
            type="button"
            data-testid="v4-portada-estado"
            onClick={onAbrirProveedores}
            className="v4-btn v4-hairline inline-flex items-center gap-2 rounded-full border px-3 py-1"
            style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text-2)" }}
          >
            <span
              className="size-1.5 rounded-full"
              style={{ backgroundColor: totalConectados > 0 ? "var(--v4-accent)" : "var(--v4-warn)" }}
            />
            <span>
              {totalConectados > 0
                ? `${totalConectados} ${totalConectados === 1 ? "proveedor listo" : "proveedores listos"}`
                : "Conectar proveedor de IA"}
            </span>
          </button>

          {totalMemoriasActivas > 0 && (
            <button
              type="button"
              data-testid="v4-portada-memoria-badge"
              onClick={onAbrirMemoria}
              className="v4-btn v4-hairline inline-flex items-center gap-1.5 rounded-full border px-3 py-1"
              style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-accent-text)" }}
            >
              <BookmarkCheck className="size-3.5" />
              <span>
                {totalMemoriasActivas} {totalMemoriasActivas === 1 ? "nota en memoria" : "notas en memoria"}
              </span>
            </button>
          )}

          {proyectoActivo && (
            <div
              className="v4-hairline-strong inline-flex items-center gap-1.5 rounded-full border px-3 py-1"
              style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)" }}
            >
              <FolderKanban className="size-3.5" style={{ color: "var(--v4-accent)" }} />
              <span>{proyectoActivo.nombre}</span>
              <button type="button" aria-label="Quitar proyecto" onClick={onQuitarProyecto}>
                <X className="size-3" />
              </button>
            </div>
          )}
        </div>

        {/* Titular Display propio en Bricolage Grotesque */}
        <div className="space-y-2 text-center">
          <h1
            data-testid="v4-portada-titulo"
            className="v4-display text-[36px] leading-[1.08] font-medium sm:text-[44px]"
          >
            ¿En qué trabajamos hoy?
          </h1>
        </div>

        {/* Compositor maestro */}
        <CompositorV4 {...compositorProps} abrirMenuHaciaAbajo={true} />

        {/* 4 atajos de intención real (activan modos reales del motor) */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            data-testid="v4-atajo-comparar"
            onClick={() => {
              if (!compararActivo) onToggleComparar();
              onEnfocarCompositor();
            }}
            className="v4-btn inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium"
            style={{
              borderColor: compararActivo ? "var(--v4-accent)" : "var(--v4-border)",
              backgroundColor: compararActivo ? "var(--v4-accent-soft)" : "var(--v4-surface)",
              color: compararActivo ? "var(--v4-accent-text)" : "var(--v4-text-2)",
            }}
          >
            <Columns2 className="size-3.5" />
            <span>Comparar 2 modelos</span>
          </button>

          <button
            type="button"
            data-testid="v4-atajo-artefacto"
            onClick={onIniciarArtefacto}
            className="v4-btn v4-hairline inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium"
            style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text-2)" }}
          >
            <Layers className="size-3.5" style={{ color: "var(--v4-accent)" }} />
            <span>Crear artefacto</span>
          </button>

          <button
            type="button"
            data-testid="v4-atajo-web"
            onClick={() => {
              if (!webActiva) onToggleWeb();
              onEnfocarCompositor();
            }}
            className="v4-btn inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium"
            style={{
              borderColor: webActiva ? "var(--v4-accent)" : "var(--v4-border)",
              backgroundColor: webActiva ? "var(--v4-accent-soft)" : "var(--v4-surface)",
              color: webActiva ? "var(--v4-accent-text)" : "var(--v4-text-2)",
            }}
          >
            <Globe className="size-3.5" />
            <span>Investigar en la web</span>
          </button>

          <button
            type="button"
            data-testid="v4-atajo-memoria"
            onClick={onAbrirMemoria}
            className="v4-btn v4-hairline inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium"
            style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text-2)" }}
          >
            <BookmarkCheck className="size-3.5" style={{ color: "var(--v4-accent)" }} />
            <span>Memoria portable</span>
          </button>
        </div>

        {/* Continuidad real: retomar últimos hilos sin buscar en el sidebar */}
        {recientes.length > 0 && (
          <div data-testid="v4-portada-retomar" className="pt-2">
            <p className="mb-2 px-1 text-[11px] font-medium tracking-wide uppercase" style={{ color: "var(--v4-text-3)" }}>
              Retomar
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              {recientes.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  data-testid={`v4-retomar-${h.id}`}
                  onClick={() => onSeleccionarHilo(h.id)}
                  className="v4-btn v4-hairline group flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left"
                  style={{ backgroundColor: "var(--v4-surface)" }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <MessageSquare className="size-3.5 shrink-0" style={{ color: "var(--v4-text-3)" }} />
                    <span className="truncate text-[12.5px] font-medium" style={{ color: "var(--v4-text)" }}>
                      {h.titulo || "Sin título"}
                    </span>
                  </span>
                  <ArrowUpRight className="size-3.5 shrink-0 opacity-40 transition-opacity group-hover:opacity-100" style={{ color: "var(--v4-accent)" }} />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default PortadaVivaV4;
