// Esme v4 — Paleta Rápida ⌘K (< 180 L): Nuevo chat, Comparar 2 modelos, temas, hilos/proyectos/artefactos y Bóveda.
import { BookmarkCheck, Columns2, FolderKanban, KeyRound, Layers, MessageSquare, Palette, Plus, Search, X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import type { ArtefactoV4, HiloResumenV4, ProyectoV4, TemaV4 } from "../cliente-v4";

export interface PropsPaletaV4 {
  readonly abierta: boolean;
  readonly onCerrar: () => void;
  readonly hilos: readonly HiloResumenV4[];
  readonly proyectos: readonly ProyectoV4[];
  readonly artefactos: readonly ArtefactoV4[];
  readonly totalMemorias?: number;
  readonly onNuevoChat: () => void;
  readonly onToggleComparar: () => void;
  readonly onCambiarTema: (t: TemaV4) => void;
  readonly onSeleccionarHilo: (id: string) => void;
  readonly onIrAProyectos: () => void;
  readonly onAbrirArtefacto: (art: ArtefactoV4) => void;
  readonly onAbrirAjustes: () => void;
  readonly onAbrirMemoria?: () => void;
}

export function PaletaV4({
  abierta,
  onCerrar,
  hilos,
  proyectos,
  artefactos,
  totalMemorias = 0,
  onNuevoChat,
  onToggleComparar,
  onCambiarTema,
  onSeleccionarHilo,
  onIrAProyectos,
  onAbrirArtefacto,
  onAbrirAjustes,
  onAbrirMemoria,
}: PropsPaletaV4): React.JSX.Element | null {
  const [consulta, setConsulta] = useState("");

  useEffect(() => {
    if (!abierta) return;
    setConsulta("");
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCerrar(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abierta, onCerrar]);

  const items = useMemo(() => {
    const base: { readonly id: string; readonly grupo: string; readonly titulo: string; readonly icono: React.JSX.Element; readonly ejecutar: () => void }[] = [
      { id: "act-nuevo", grupo: "Acciones", titulo: "Nuevo chat", icono: <Plus className="size-3.5" />, ejecutar: onNuevoChat },
      { id: "act-comparar", grupo: "Acciones", titulo: "Comparar 2 modelos en vivo", icono: <Columns2 className="size-3.5" />, ejecutar: onToggleComparar },
      { id: "act-boveda", grupo: "Acciones", titulo: "Ajustes y proveedores de IA", icono: <KeyRound className="size-3.5" />, ejecutar: onAbrirAjustes },
      ...(onAbrirMemoria
        ? [{ id: "act-memoria", grupo: "Acciones", titulo: `Memoria portable (${totalMemorias})`, icono: <BookmarkCheck className="size-3.5" />, ejecutar: onAbrirMemoria }]
        : []),
      { id: "act-proy", grupo: "Acciones", titulo: `Ir a Proyectos (${proyectos.length})`, icono: <FolderKanban className="size-3.5" />, ejecutar: onIrAProyectos },
      { id: "tema-obs", grupo: "Tema", titulo: "Tema Obsidiana", icono: <Palette className="size-3.5" />, ejecutar: () => onCambiarTema("obsidiana") },
      { id: "tema-pie", grupo: "Tema", titulo: "Tema Piedra", icono: <Palette className="size-3.5" />, ejecutar: () => onCambiarTema("piedra") },
      { id: "tema-pap", grupo: "Tema", titulo: "Tema Alabastro", icono: <Palette className="size-3.5" />, ejecutar: () => onCambiarTema("papel") },
      ...hilos.slice(0, 6).map((h) => ({
        id: `hilo-${h.id}`,
        grupo: "Chats",
        titulo: h.titulo,
        icono: <MessageSquare className="size-3.5" />,
        ejecutar: () => onSeleccionarHilo(h.id),
      })),
      ...artefactos.slice(0, 5).map((a) => ({
        id: `art-${a.id}`,
        grupo: "Artefactos",
        titulo: a.titulo,
        icono: <Layers className="size-3.5" />,
        ejecutar: () => onAbrirArtefacto(a),
      })),
    ];
    const q = consulta.trim().toLowerCase();
    if (!q) return base;
    return base.filter((it) => it.titulo.toLowerCase().includes(q) || it.grupo.toLowerCase().includes(q));
  }, [consulta, hilos, proyectos.length, artefactos, totalMemorias, onNuevoChat, onToggleComparar, onAbrirAjustes, onAbrirMemoria, onIrAProyectos, onCambiarTema, onSeleccionarHilo, onAbrirArtefacto]);

  if (!abierta) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paleta rápida de Esme"
      data-testid="v4-paleta-cmdk"
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-sm"
    >
      <div
        className="v4-hairline-strong w-full max-w-[540px] overflow-hidden rounded-2xl border"
        style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)", boxShadow: "var(--v4-shadow)" }}
      >
        <div className="v4-hairline flex items-center gap-2.5 border-b px-4 py-3">
          <Search className="size-4 shrink-0" style={{ color: "var(--v4-text-3)" }} />
          <input
            type="text"
            autoFocus
            data-testid="v4-paleta-input"
            aria-label="Buscar comando, chat o artefacto"
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            placeholder="Ir a chat, cambiar tema, comparar modelos…"
            className="w-full bg-transparent text-[13.5px] outline-none"
          />
          <button type="button" aria-label="Cerrar paleta" onClick={onCerrar} className="v4-btn rounded-md p-1" style={{ color: "var(--v4-text-3)" }}>
            <X className="size-3.5" />
          </button>
        </div>

        <div className="v4-scroll max-h-[340px] space-y-0.5 overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="py-6 text-center text-[12.5px]" style={{ color: "var(--v4-text-3)" }}>Sin resultados.</p>
          ) : (
            items.map((it) => (
              <button
                key={it.id}
                type="button"
                data-testid={`v4-paleta-${it.id}`}
                onClick={() => {
                  it.ejecutar();
                  onCerrar();
                }}
                className="v4-btn flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px]"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span style={{ color: "var(--v4-text-3)" }}>{it.icono}</span>
                  <span className="truncate">{it.titulo}</span>
                </span>
                <span className="v4-mono shrink-0 text-[10.5px]" style={{ color: "var(--v4-text-3)" }}>
                  {it.grupo}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default PaletaV4;
