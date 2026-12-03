// Ronda 35 (v3.35.0) — Panel de Artefacto Emergente (Claude Artifacts × ChatGPT Canvas):
// - Se abre automáticamente a la derecha con versiones v1 · v2 · v3
// - Pestañas Vista previa | Código con edición en vivo que genera v(N+1)
// - Iframe aislado sandbox="allow-scripts" (0 allow-same-origin, CSP estricta o vistaUrl per-nonce)
// - Copiar y Descargar en 1 clic
import { Check, Code2, Copy, Download, Eye, Layers, Save, ShieldCheck, X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { sonarDetent, sonarSelloVerificado } from "../acustica-tactil";
import {
  construirHtmlSeguroSrcDoc,
  type ArtefactoVersionadoV3,
} from "../extractor-artefactos-emergentes";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsPanelArtefactoEmergente {
  readonly artefacto: ArtefactoVersionadoV3;
  readonly pal: PaletaMundoEstudio;
  readonly onCambiarVersion: (version: number) => void;
  readonly onGuardarNuevaVersion: (nuevoCodigo: string, nota?: string) => void;
  readonly onCerrar: () => void;
}

function esVistaUrlPerNonceSegura(url?: string): url is string {
  return (
    typeof url === "string" &&
    /^\/api\/v3\/(?:inteligencia\/)?artefactos\/[a-zA-Z0-9][a-zA-Z0-9_-]{3,79}\/vista(?:\?t=[a-f0-9]{48})?$/.test(url)
  );
}

function extensionParaArtefacto(tipo: ArtefactoVersionadoV3["tipo"], lenguaje: string): string {
  if (tipo === "html-interactivo") return "html";
  if (tipo === "svg-diagrama") return "svg";
  if (tipo === "documento-md") return "md";
  return /^[a-z0-9]{1,8}$/i.test(lenguaje) ? lenguaje.toLowerCase() : "txt";
}

export function PanelArtefactoEmergente({
  artefacto,
  pal,
  onCambiarVersion,
  onGuardarNuevaVersion,
  onCerrar,
}: PropsPanelArtefactoEmergente): React.JSX.Element {
  const [pestana, setPestana] = useState<"vista" | "codigo">("vista");
  const [copiado, setCopiado] = useState(false);

  const versionActual = useMemo(
    () =>
      artefacto.versiones.find((v) => v.version === artefacto.versionActiva) ??
      artefacto.versiones[artefacto.versiones.length - 1]!,
    [artefacto],
  );

  const [borradorCodigo, setBorradorCodigo] = useState(versionActual.codigo);

  useEffect(() => {
    setBorradorCodigo(versionActual.codigo);
  }, [artefacto.id, versionActual.version, versionActual.codigo]);

  const hayCambios = borradorCodigo !== versionActual.codigo;
  const siguienteVersion = (artefacto.versiones[artefacto.versiones.length - 1]?.version ?? 1) + 1;

  const copiarCodigo = () => {
    sonarDetent();
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(versionActual.codigo).catch(() => {});
    }
    setCopiado(true);
    window.setTimeout(() => setCopiado(false), 1500);
  };

  const descargarArtefacto = () => {
    sonarDetent();
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const ext = extensionParaArtefacto(versionActual.tipo, versionActual.lenguaje);
    const slug = artefacto.titulo
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "artefacto-esme";
    try {
      const blob = new Blob([versionActual.codigo], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slug}-v${versionActual.version}.${ext}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Entornos sin Blob/URL en pruebas
    }
  };

  const guardarEdicion = () => {
    if (!hayCambios || !borradorCodigo.trim()) return;
    sonarSelloVerificado();
    onGuardarNuevaVersion(borradorCodigo, `Editado v${siguienteVersion}`);
    setPestana("vista");
  };

  const usarVistaUrl = esVistaUrlPerNonceSegura(versionActual.vistaUrl);

  return (
    <section
      data-testid="panel-artefacto-emergente"
      aria-label={`Artefacto ${artefacto.titulo}`}
      className="flex h-full min-h-[420px] flex-col overflow-hidden rounded-2xl border"
      style={{
        borderColor: pal.lineaFuerte,
        backgroundColor: pal.fondoPanel,
        color: pal.tinta,
      }}
    >
      {/* Cabecera limpia estilo Claude Artifacts */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: pal.linea }}>
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: pal.acentoSuave, color: pal.acentoTexto }}
          >
            <Layers className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[14px] font-semibold">{artefacto.titulo}</h2>
            <p className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
              {versionActual.tipo} · {versionActual.lenguaje.toUpperCase()} · v{versionActual.version}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="btn-copiar-artefacto"
            onClick={copiarCodigo}
            className="esme-control-tactil inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium"
            style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
          >
            {copiado ? <Check className="size-3.5" style={{ color: pal.exito }} /> : <Copy className="size-3.5" />}
            <span>{copiado ? "Copiado" : "Copiar"}</span>
          </button>
          <button
            type="button"
            data-testid="btn-descargar-artefacto"
            onClick={descargarArtefacto}
            className="esme-control-tactil inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium"
            style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
          >
            <Download className="size-3.5" />
            <span>Descargar</span>
          </button>
          <button
            type="button"
            data-testid="btn-cerrar-artefacto"
            aria-label="Cerrar panel de artefacto"
            onClick={() => {
              sonarDetent();
              onCerrar();
            }}
            className="inline-flex size-8 items-center justify-center rounded-lg transition-opacity hover:opacity-80"
            style={{ color: pal.tintaSuave }}
          >
            <X className="size-4" />
          </button>
        </div>
      </header>

      {/* Barra de pestañas Vista previa / Código + selector de versiones v1 · v2 · v3 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2" style={{ borderColor: pal.linea }}>
        <div className="inline-flex items-center gap-1 rounded-xl p-0.5" style={{ backgroundColor: pal.fondoHover }}>
          <button
            type="button"
            data-testid="artefacto-tab-vista"
            onClick={() => setPestana("vista")}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors"
            style={{
              backgroundColor: pestana === "vista" ? pal.fondoPanel : "transparent",
              color: pestana === "vista" ? pal.tinta : pal.tintaSuave,
            }}
          >
            <Eye className="size-3.5" />
            <span>Vista previa</span>
          </button>
          <button
            type="button"
            data-testid="artefacto-tab-codigo"
            onClick={() => setPestana("codigo")}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors"
            style={{
              backgroundColor: pestana === "codigo" ? pal.fondoPanel : "transparent",
              color: pestana === "codigo" ? pal.tinta : pal.tintaSuave,
            }}
          >
            <Code2 className="size-3.5" />
            <span>Código</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Versiones del artefacto">
          {artefacto.versiones.map((v) => {
            const act = v.version === versionActual.version;
            return (
              <button
                key={v.version}
                type="button"
                data-testid="artefacto-version-pill"
                data-version={v.version}
                aria-pressed={act}
                onClick={() => {
                  sonarDetent();
                  onCambiarVersion(v.version);
                }}
                className="rounded-lg border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors"
                style={{
                  borderColor: act ? pal.acento : pal.linea,
                  backgroundColor: act ? pal.acentoSuave : "transparent",
                  color: act ? pal.acentoTexto : pal.tintaSuave,
                }}
              >
                v{v.version}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cuerpo: Vista previa aislada o Editor en vivo */}
      <div className="flex-1 overflow-auto p-3.5">
        {pestana === "vista" ? (
          <div className="flex h-full flex-col gap-2">
            <div className="flex items-center justify-between text-[11px]" style={{ color: pal.tintaSuave }}>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="size-3.5" style={{ color: pal.exito }} />
                <span>
                  Aislado sandbox=&quot;allow-scripts&quot; · CSP estricta · 0 red externa
                </span>
              </span>
              {versionActual.sha256 && (
                <span className="font-mono text-[10.5px]">SHA {versionActual.sha256.slice(0, 10)}</span>
              )}
            </div>
            {usarVistaUrl ? (
              <iframe
                data-testid="artefacto-emergente-iframe"
                data-modo-vivo="per-nonce"
                title={`Vista previa de ${artefacto.titulo}`}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                src={versionActual.vistaUrl}
                className="min-h-[380px] w-full flex-1 rounded-xl border"
                style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoApp }}
              />
            ) : (
              <iframe
                data-testid="artefacto-emergente-iframe"
                title={`Vista previa de ${artefacto.titulo}`}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                srcDoc={construirHtmlSeguroSrcDoc(versionActual, !pal.esClaro)}
                className="min-h-[380px] w-full flex-1 rounded-xl border"
                style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoApp }}
              />
            )}
          </div>
        ) : (
          <div className="flex h-full flex-col gap-2.5">
            <textarea
              data-testid="artefacto-editor-codigo"
              aria-label="Código fuente del artefacto"
              value={borradorCodigo}
              onChange={(e) => setBorradorCodigo(e.target.value)}
              spellCheck={false}
              className="min-h-[340px] w-full flex-1 resize-none rounded-xl border bg-transparent p-3 font-mono text-[12.5px] leading-relaxed outline-none"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px]" style={{ color: pal.tintaSuave }}>
                {hayCambios
                  ? `Cambios sin guardar — se creará la versión v${siguienteVersion}`
                  : `Viendo versión v${versionActual.version} (${versionActual.nota ?? "guardada"})`}
              </span>
              <button
                type="button"
                data-testid="btn-guardar-nueva-version-artefacto"
                disabled={!hayCambios}
                onClick={guardarEdicion}
                className="esme-control-tactil inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold disabled:opacity-45"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                <Save className="size-3.5" />
                <span>Guardar como v{siguienteVersion}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export default PanelArtefactoEmergente;
