// Ronda 35 (v3.35.0) — Galería limpia de Artefactos (puerta principal "Artefactos" del rail universal).
// Lista todas las apps HTML, diagramas SVG, documentos y módulos creados con versiones v1 · v2 · v3.
import { Check, Copy, Download, ExternalLink, Layers, Plus, Search, Trash2 } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import { sonarDetent } from "../acustica-tactil";
import type { TipoArtefactoEmergenteV3 } from "../cliente/tipos-experiencia-r35";
import type { ArtefactoVersionadoV3 } from "../extractor-artefactos-emergentes";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaGaleriaArtefactos {
  readonly pal: PaletaMundoEstudio;
  readonly artefactos: readonly ArtefactoVersionadoV3[];
  readonly onAbrirArtefacto: (art: ArtefactoVersionadoV3) => void;
  readonly onCrearEjemploRapido: () => void;
  readonly onEliminarArtefacto: (id: string) => void;
}

const FILTROS: readonly (readonly ["todos" | TipoArtefactoEmergenteV3, string])[] = [
  ["todos", "Todos"],
  ["html-interactivo", "Apps HTML"],
  ["svg-diagrama", "SVG"],
  ["documento-md", "Documentos"],
  ["codigo", "Código"],
];

export function VistaGaleriaArtefactos({
  pal,
  artefactos,
  onAbrirArtefacto,
  onCrearEjemploRapido,
  onEliminarArtefacto,
}: PropsVistaGaleriaArtefactos): React.JSX.Element {
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<"todos" | TipoArtefactoEmergenteV3>("todos");
  const [copiadoId, setCopiadoId] = useState<string | null>(null);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return artefactos.filter((a) => {
      if (filtro !== "todos" && a.tipo !== filtro) return false;
      if (q && !a.titulo.toLowerCase().includes(q) && !a.lenguaje.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [artefactos, busqueda, filtro]);

  const copiar = (art: ArtefactoVersionadoV3) => {
    sonarDetent();
    const ultima = art.versiones[art.versiones.length - 1];
    if (ultima && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(ultima.codigo).catch(() => {});
    }
    setCopiadoId(art.id);
    window.setTimeout(() => setCopiadoId((p) => (p === art.id ? null : p)), 1400);
  };

  const descargar = (art: ArtefactoVersionadoV3) => {
    sonarDetent();
    const ultima = art.versiones[art.versiones.length - 1];
    if (!ultima || typeof document === "undefined") return;
    try {
      const ext = art.tipo === "html-interactivo" ? "html" : art.tipo === "svg-diagrama" ? "svg" : "txt";
      const blob = new Blob([ultima.codigo], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${art.id}-v${ultima.version}.${ext}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignorar en jsdom
    }
  };

  return (
    <div data-testid="vista-galeria-artefactos" className="mx-auto max-w-[960px] space-y-6 px-6 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5" style={{ borderColor: pal.linea }}>
        <div className="space-y-1">
          <h1 className="esme-editorial text-[30px] font-medium tracking-[-0.025em]" style={{ color: pal.tinta }}>
            Artefactos
          </h1>
          <p className="text-[14px]" style={{ color: pal.tintaSecundaria }}>
            Aplicaciones interactivas, diagramas, documentos y código generados en tus conversaciones con historial de versiones.
          </p>
        </div>
        <button
          type="button"
          data-testid="btn-crear-artefacto-rapido"
          onClick={() => {
            sonarDetent();
            onCrearEjemploRapido();
          }}
          className="esme-control-tactil inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold"
          style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
        >
          <Plus className="size-4" />
          <span>Nuevo simulador interactivo</span>
        </button>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex min-w-[240px] flex-1 items-center gap-2 rounded-xl border px-3 py-2"
          style={{ borderColor: pal.linea, backgroundColor: pal.fondoPanel }}
        >
          <Search className="size-4 shrink-0" style={{ color: pal.tintaSuave }} />
          <input
            type="text"
            data-testid="buscar-artefactos-input"
            aria-label="Buscar artefactos"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por título o lenguaje…"
            className="w-full bg-transparent text-[13px] outline-none"
            style={{ color: pal.tinta }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrar por tipo de artefacto">
          {FILTROS.map(([id, label]) => {
            const act = filtro === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setFiltro(id)}
                className="rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors"
                style={{
                  borderColor: act ? pal.acento : pal.linea,
                  backgroundColor: act ? pal.acentoSuave : "transparent",
                  color: act ? pal.acentoTexto : pal.tintaSecundaria,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {filtrados.length === 0 ? (
        <div
          className="rounded-2xl border px-6 py-12 text-center"
          style={{ borderColor: pal.linea, backgroundColor: pal.fondoPanel }}
        >
          <Layers className="mx-auto size-8 opacity-60" style={{ color: pal.acentoTexto }} />
          <p className="mt-3 text-[15px] font-medium" style={{ color: pal.tinta }}>
            Aún no tienes artefactos en esta vista
          </p>
          <p className="mx-auto mt-1 max-w-[44ch] text-[13px]" style={{ color: pal.tintaSecundaria }}>
            Pídele a Esme en el chat una calculadora, un dashboard, una tabla o un diagrama SVG y aparecerá aquí automáticamente.
          </p>
        </div>
      ) : (
        <div className="divide-y rounded-2xl border" style={{ borderColor: pal.linea, backgroundColor: pal.fondoPanel }}>
          {filtrados.map((art) => (
            <div
              key={art.id}
              data-testid={`galeria-artefacto-${art.id}`}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
            >
              <button
                type="button"
                onClick={() => {
                  sonarDetent();
                  onAbrirArtefacto(art);
                }}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: pal.acentoSuave, color: pal.acentoTexto }}
                >
                  <Layers className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold" style={{ color: pal.tinta }}>
                    {art.titulo}
                  </span>
                  <span className="block font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                    {art.tipo} · {art.lenguaje.toUpperCase()} · {art.versiones.length}{" "}
                    {art.versiones.length === 1 ? "versión" : "versiones"} (v{art.versionActiva})
                  </span>
                </span>
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onAbrirArtefacto(art)}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[12px] font-medium"
                  style={{ borderColor: pal.lineaFuerte, color: pal.acentoTexto }}
                >
                  <ExternalLink className="size-3.5" />
                  <span>Abrir</span>
                </button>
                <button
                  type="button"
                  onClick={() => copiar(art)}
                  aria-label={`Copiar ${art.titulo}`}
                  className="inline-flex size-8 items-center justify-center rounded-lg border"
                  style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
                >
                  {copiadoId === art.id ? <Check className="size-3.5" style={{ color: pal.exito }} /> : <Copy className="size-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => descargar(art)}
                  aria-label={`Descargar ${art.titulo}`}
                  className="inline-flex size-8 items-center justify-center rounded-lg border"
                  style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
                >
                  <Download className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onEliminarArtefacto(art.id)}
                  aria-label={`Eliminar ${art.titulo}`}
                  className="inline-flex size-8 items-center justify-center rounded-lg border"
                  style={{ borderColor: pal.linea, color: pal.tintaSuave }}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default VistaGaleriaArtefactos;
