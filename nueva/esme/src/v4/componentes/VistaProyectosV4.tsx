// Esme v4 — Vista de Proyectos (instrucciones de sistema + archivos de contexto por proyecto).
import { FileText, FolderKanban, MessageSquare, Plus, Trash2, X } from "lucide-react";
import type React from "react";
import { useState } from "react";
import type { ProyectoV4 } from "../cliente-v4";

export interface PropsVistaProyectosV4 {
  readonly proyectos: readonly ProyectoV4[];
  readonly proyectoActivoId: string | null;
  readonly onCrearProyecto: (req: {
    readonly nombre: string;
    readonly descripcion?: string;
    readonly instrucciones?: string;
    readonly archivos?: readonly { readonly nombre: string; readonly contenido: string }[];
  }) => Promise<{ readonly ok: boolean; readonly error?: string }>;
  readonly onEliminarProyecto: (id: string) => Promise<void>;
  readonly onUsarProyectoEnChat: (proyecto: ProyectoV4) => void;
}

export function VistaProyectosV4({
  proyectos,
  proyectoActivoId,
  onCrearProyecto,
  onEliminarProyecto,
  onUsarProyectoEnChat,
}: PropsVistaProyectosV4): React.JSX.Element {
  const [creando, setCreando] = useState(false);
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [instrucciones, setInstrucciones] = useState("");
  const [archivoNombre, setArchivoNombre] = useState("");
  const [archivoContenido, setArchivoContenido] = useState("");
  const [archivos, setArchivos] = useState<readonly { readonly nombre: string; readonly contenido: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const agregarArchivo = () => {
    if (!archivoNombre.trim() || !archivoContenido.trim()) return;
    setArchivos((prev) => [...prev, { nombre: archivoNombre.trim().slice(0, 64), contenido: archivoContenido.trim().slice(0, 16_000) }].slice(0, 8));
    setArchivoNombre("");
    setArchivoContenido("");
  };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return;
    setGuardando(true);
    setError(null);
    try {
      const res = await onCrearProyecto({
        nombre: nombre.trim(),
        descripcion: descripcion.trim() || undefined,
        instrucciones: instrucciones.trim() || undefined,
        archivos: archivos.length > 0 ? archivos : undefined,
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo crear el proyecto.");
        return;
      }
      setNombre("");
      setDescripcion("");
      setInstrucciones("");
      setArchivos([]);
      setCreando(false);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div data-testid="v4-vista-proyectos" className="mx-auto w-full max-w-[820px] space-y-6 px-6 py-8">
      <header className="v4-hairline flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div>
          <h1 className="v4-serif text-[28px] font-medium tracking-[-0.02em]">Proyectos</h1>
          <p className="mt-1 text-[13.5px]" style={{ color: "var(--v4-text-2)" }}>
            Agrupa instrucciones propias y documentos de referencia para que cada conversación arranque con tu contexto.
          </p>
        </div>
        <button
          type="button"
          data-testid="v4-btn-nuevo-proyecto"
          onClick={() => setCreando((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold"
          style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
        >
          <Plus className="size-4" />
          <span>{creando ? "Cancelar" : "Nuevo proyecto"}</span>
        </button>
      </header>

      {creando && (
        <form
          onSubmit={(e) => void enviar(e)}
          data-testid="v4-form-proyecto"
          className="v4-hairline-strong space-y-3 rounded-2xl border p-5"
          style={{ backgroundColor: "var(--v4-surface)" }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              data-testid="v4-proyecto-nombre"
              aria-label="Nombre del proyecto"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Nombre (ej. Producto Q4)"
              required
              className="v4-hairline-strong rounded-xl border bg-transparent px-3 py-2 text-[13px] outline-none"
            />
            <input
              type="text"
              data-testid="v4-proyecto-descripcion"
              aria-label="Descripción breve"
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Descripción breve (opcional)"
              className="v4-hairline-strong rounded-xl border bg-transparent px-3 py-2 text-[13px] outline-none"
            />
          </div>
          <textarea
            data-testid="v4-proyecto-instrucciones"
            aria-label="Instrucciones del proyecto"
            rows={3}
            value={instrucciones}
            onChange={(e) => setInstrucciones(e.target.value)}
            placeholder="Instrucciones persistentes (tono, arquitectura, criterios de calidad…)"
            className="v4-hairline-strong w-full rounded-xl border bg-transparent p-3 text-[13px] outline-none"
          />
          <div className="v4-hairline space-y-2 border-t pt-3">
            <p className="text-[12px] font-medium" style={{ color: "var(--v4-text-2)" }}>
              Documentos de contexto ({archivos.length})
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={archivoNombre}
                onChange={(e) => setArchivoNombre(e.target.value)}
                placeholder="especificacion.md"
                className="v4-hairline w-[180px] rounded-lg border bg-transparent px-2.5 py-1 text-[12px] outline-none"
              />
              <input
                type="text"
                value={archivoContenido}
                onChange={(e) => setArchivoContenido(e.target.value)}
                placeholder="Contenido o notas clave…"
                className="v4-hairline flex-1 rounded-lg border bg-transparent px-2.5 py-1 text-[12px] outline-none"
              />
              <button type="button" onClick={agregarArchivo} className="v4-btn v4-hairline-strong rounded-lg border px-2.5 py-1 text-[12px]">
                Añadir
              </button>
            </div>
            {archivos.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {archivos.map((a, i) => (
                  <span key={`${a.nombre}-${i}`} className="v4-hairline inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11.5px]">
                    <FileText className="size-3" />
                    <span>{a.nombre}</span>
                    <button type="button" onClick={() => setArchivos((p) => p.filter((_, idx) => idx !== i))}>
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          {error && <p className="text-[12px]" style={{ color: "var(--v4-danger)" }}>{error}</p>}
          <div className="flex justify-end">
            <button
              type="submit"
              data-testid="v4-guardar-proyecto"
              disabled={guardando || !nombre.trim()}
              className="rounded-xl px-4 py-1.5 text-[12.5px] font-semibold disabled:opacity-45"
              style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
            >
              {guardando ? "Guardando…" : "Crear proyecto"}
            </button>
          </div>
        </form>
      )}

      {proyectos.length === 0 ? (
        <div className="v4-hairline rounded-2xl border px-6 py-12 text-center" style={{ backgroundColor: "var(--v4-surface)" }}>
          <FolderKanban className="mx-auto size-7 opacity-60" style={{ color: "var(--v4-accent)" }} />
          <p className="mt-3 text-[14.5px] font-medium">Aún no tienes proyectos</p>
          <p className="mt-1 text-[13px]" style={{ color: "var(--v4-text-2)" }}>
            Crea uno para dar instrucciones permanentes y documentación a tus chats.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {proyectos.map((p) => {
            const activo = p.id === proyectoActivoId;
            return (
              <div
                key={p.id}
                data-testid={`v4-proyecto-${p.id}`}
                className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                style={{
                  borderColor: activo ? "var(--v4-accent)" : "var(--v4-border)",
                  backgroundColor: "var(--v4-surface)",
                }}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-[14.5px] font-semibold">{p.nombre}</h2>
                    <button
                      type="button"
                      aria-label={`Eliminar proyecto ${p.nombre}`}
                      onClick={() => void onEliminarProyecto(p.id)}
                      className="v4-btn rounded-md p-1"
                      style={{ color: "var(--v4-text-3)" }}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                  {p.descripcion && <p className="text-[12.5px]" style={{ color: "var(--v4-text-2)" }}>{p.descripcion}</p>}
                  {p.instrucciones && (
                    <p className="line-clamp-2 text-[12px]" style={{ color: "var(--v4-text-3)" }}>
                      {p.instrucciones}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-between pt-1 text-[12px]">
                  <span className="v4-mono text-[11px]" style={{ color: "var(--v4-text-3)" }}>
                    {p.archivos?.length ?? 0} docs
                  </span>
                  <button
                    type="button"
                    data-testid={`v4-abrir-chat-proyecto-${p.id}`}
                    onClick={() => onUsarProyectoEnChat(p)}
                    className="v4-btn inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium"
                    style={{ color: "var(--v4-accent-text)" }}
                  >
                    <MessageSquare className="size-3.5" />
                    <span>Chatear aquí</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default VistaProyectosV4;
