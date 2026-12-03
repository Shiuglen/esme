// Esme v4 — Galería limpia de Artefactos generados y guardados.
import { Check, Copy, Download, ExternalLink, Layers, Search } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import type { ArtefactoV4 } from "../cliente-v4";

export interface PropsVistaArtefactosV4 {
  readonly artefactos: readonly ArtefactoV4[];
  readonly onAbrirArtefacto: (art: ArtefactoV4) => void;
}

export function VistaArtefactosV4({
  artefactos,
  onAbrirArtefacto,
}: PropsVistaArtefactosV4): React.JSX.Element {
  const [busqueda, setBusqueda] = useState("");
  const [copiadoId, setCopiadoId] = useState<string | null>(null);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return artefactos;
    return artefactos.filter(
      (a) => a.titulo.toLowerCase().includes(q) || a.lenguaje.toLowerCase().includes(q) || a.tipo.toLowerCase().includes(q),
    );
  }, [artefactos, busqueda]);

  const copiar = (art: ArtefactoV4) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(art.codigo).catch(() => {});
    }
    setCopiadoId(art.id);
    window.setTimeout(() => setCopiadoId((p) => (p === art.id ? null : p)), 1400);
  };

  const descargar = (art: ArtefactoV4) => {
    if (typeof document === "undefined") return;
    try {
      const ext = art.tipo === "html-interactivo" ? "html" : art.tipo === "svg-diagrama" ? "svg" : art.lenguaje || "txt";
      const blob = new Blob([art.codigo], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${art.titulo.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "artefacto"}.${ext}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { /* entorno sin Blob */ }
  };

  return (
    <div data-testid="v4-vista-artefactos" className="mx-auto w-full max-w-[820px] space-y-6 px-6 py-8">
      <header className="v4-hairline flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div>
          <h1 className="v4-serif text-[28px] font-medium tracking-[-0.02em]">Artefactos</h1>
          <p className="mt-1 text-[13.5px]" style={{ color: "var(--v4-text-2)" }}>
            Aplicaciones HTML, diagramas SVG, documentos y código interactivo creados en tus chats.
          </p>
        </div>
        <div
          className="v4-hairline flex w-[240px] items-center gap-2 rounded-xl border px-3 py-1.5"
          style={{ backgroundColor: "var(--v4-surface)" }}
        >
          <Search className="size-3.5 shrink-0" style={{ color: "var(--v4-text-3)" }} />
          <input
            type="text"
            data-testid="v4-buscar-artefactos"
            aria-label="Buscar artefactos"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Filtrar artefactos…"
            className="w-full bg-transparent text-[12.5px] outline-none"
          />
        </div>
      </header>

      {filtrados.length === 0 ? (
        <div className="v4-hairline rounded-2xl border px-6 py-12 text-center" style={{ backgroundColor: "var(--v4-surface)" }}>
          <Layers className="mx-auto size-7 opacity-60" style={{ color: "var(--v4-accent)" }} />
          <p className="mt-3 text-[14.5px] font-medium">Sin artefactos todavía</p>
          <p className="mt-1 text-[13px]" style={{ color: "var(--v4-text-2)" }}>
            Pide una app HTML, un diagrama SVG o código en el chat y aparecerá aquí automáticamente.
          </p>
        </div>
      ) : (
        <div className="v4-hairline divide-y rounded-2xl border" style={{ backgroundColor: "var(--v4-surface)" }}>
          {filtrados.map((art) => (
            <div key={art.id} data-testid={`v4-art-item-${art.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <button type="button" onClick={() => onAbrirArtefacto(art)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}>
                  <Layers className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-semibold">{art.titulo}</span>
                  <span className="v4-mono block text-[11px]" style={{ color: "var(--v4-text-3)" }}>
                    {art.tipo} · {art.lenguaje.toUpperCase()} · v{art.version ?? 1}
                  </span>
                </span>
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onAbrirArtefacto(art)}
                  className="v4-btn v4-hairline-strong inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[12px] font-medium"
                  style={{ color: "var(--v4-accent-text)" }}
                >
                  <ExternalLink className="size-3.5" />
                  <span>Abrir</span>
                </button>
                <button type="button" onClick={() => copiar(art)} aria-label={`Copiar ${art.titulo}`} className="v4-btn v4-hairline inline-flex size-7 items-center justify-center rounded-lg border" style={{ color: "var(--v4-text-2)" }}>
                  {copiadoId === art.id ? <Check className="size-3.5" style={{ color: "var(--v4-ok)" }} /> : <Copy className="size-3.5" />}
                </button>
                <button type="button" onClick={() => descargar(art)} aria-label={`Descargar ${art.titulo}`} className="v4-btn v4-hairline inline-flex size-7 items-center justify-center rounded-lg border" style={{ color: "var(--v4-text-2)" }}>
                  <Download className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default VistaArtefactosV4;
