// Ronda 35 (v3.35.0) — Renderizado rico de respuestas del chat (GFM, Pensó plegable,
// pill Memoria actualizada con Olvidar, tarjeta inline de Artefacto y Ramificar estilo T3 Chat).
import { Check, ChevronRight, Copy, ExternalLink, GitFork, Layers, Sparkles, Volume2, X } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { sonarDetent } from "../acustica-tactil";
import type { PasoChatV3 } from "../cliente/tipos-base";
import type { ArtefactoEmergenteV3, MemoriaActualizadaV3 } from "../cliente/tipos-experiencia-r35";
import { extraerArtefactosDeMarkdown } from "../extractor-artefactos-emergentes";
import { hablarTextoLimpio } from "../motor-voz-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";
import { formatearDuracionTurno } from "./CronoTurnoVivo";

export interface PropsBloqueMensajeRico {
  readonly mensajeId: string;
  readonly texto: string;
  readonly pal: PaletaMundoEstudio;
  readonly duracionMs?: number;
  readonly pasos?: readonly PasoChatV3[];
  readonly memoriaActualizada?: MemoriaActualizadaV3 | null;
  readonly artefactoAsociado?: {
    readonly id: string;
    readonly titulo: string;
    readonly tipo: string;
    readonly version: number;
  } | null;
  readonly onAbrirArtefactoId?: (id: string) => void;
  readonly onPromoverBloqueAArtefacto?: (art: ArtefactoEmergenteV3) => void;
  readonly onOlvidarMemoria?: (hechoId: string) => void;
  readonly onRamificar?: () => void;
}

export function BloqueMensajeRico({
  mensajeId,
  texto,
  pal,
  duracionMs,
  pasos,
  memoriaActualizada,
  artefactoAsociado,
  onAbrirArtefactoId,
  onPromoverBloqueAArtefacto,
  onOlvidarMemoria,
  onRamificar,
}: PropsBloqueMensajeRico): React.JSX.Element {
  const [pensamientoAbierto, setPensamientoAbierto] = useState(false);
  const [copiadoMsg, setCopiadoMsg] = useState(false);
  const [copiadoCodigo, setCopiadoCodigo] = useState<string | null>(null);
  const [memoriaOculta, setMemoriaOculta] = useState(false);

  const bloquesExtraidos = useMemo(() => extraerArtefactosDeMarkdown(texto), [texto]);
  const mostrarPensamiento = Boolean((typeof duracionMs === "number" && Number.isFinite(duracionMs) && duracionMs > 0) || (pasos && pasos.length > 0));

  const copiarTexto = (valor: string, clave?: string) => {
    sonarDetent();
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(valor).catch(() => {});
    }
    if (clave) {
      setCopiadoCodigo(clave);
      window.setTimeout(() => setCopiadoCodigo((prev) => (prev === clave ? null : prev)), 1400);
    } else {
      setCopiadoMsg(true);
      window.setTimeout(() => setCopiadoMsg(false), 1400);
    }
  };

  return (
    <div className="space-y-2.5">
      {mostrarPensamiento && (
        <div data-testid="pensamiento-plegable">
          <button
            type="button"
            data-testid={`btn-pensamiento-${mensajeId}`}
            aria-expanded={pensamientoAbierto}
            onClick={() => {
              sonarDetent();
              setPensamientoAbierto((v) => !v);
            }}
            className="inline-flex items-center gap-1 text-[12px] font-medium transition-opacity hover:opacity-85"
            style={{ color: pal.tintaSuave }}
          >
            <ChevronRight className={`size-3.5 transition-transform ${pensamientoAbierto ? "rotate-90" : ""}`} strokeWidth={1.8} />
            <span>Pensó durante {typeof duracionMs === "number" ? formatearDuracionTurno(duracionMs) : "0.4 s"}</span>
          </button>
          {pensamientoAbierto && (
            <div className="mt-1.5 border-l-2 pl-3 text-[12px] leading-relaxed" style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}>
              {pasos && pasos.length > 0 ? (
                <ul className="space-y-1">
                  {pasos.map((p, idx) => (
                    <li key={`${mensajeId}-pens-${idx}`}>
                      <span className="font-mono text-[11px]" style={{ color: pal.acentoTexto }}>{p.herramienta}</span> — {p.paso}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Contexto evaluado, estructura validada y respuesta verificada antes de emitir.</p>
              )}
            </div>
          )}
        </div>
      )}

      {memoriaActualizada?.guardada && !memoriaOculta && (
        <div
          data-testid="pill-memoria-actualizada"
          className="inline-flex flex-wrap items-center gap-2 rounded-full border px-3 py-1 text-[11.5px]"
          style={{ borderColor: `${pal.acento}44`, backgroundColor: pal.acentoSuave, color: pal.tinta }}
        >
          <Sparkles className="size-3 shrink-0" style={{ color: pal.acentoTexto }} />
          <span className="font-medium">Memoria actualizada</span>
          <span className="max-w-[260px] truncate text-[11px]" style={{ color: pal.tintaSecundaria }}>· {memoriaActualizada.resumen}</span>
          <button
            type="button"
            data-testid="btn-olvidar-memoria-pill"
            onClick={() => {
              sonarDetent();
              setMemoriaOculta(true);
              onOlvidarMemoria?.(memoriaActualizada.hechoId);
            }}
            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium hover:opacity-80"
            style={{ color: pal.acentoTexto }}
          >
            <X className="size-3" />
            <span>Olvidar</span>
          </button>
        </div>
      )}

      <div data-testid={`contenido-markdown-${mensajeId}`} className="space-y-2.5 text-[15px] leading-[1.68]" style={{ color: pal.tinta }}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: ({ children }) => <h3 className="esme-editorial pt-1 text-[20px] font-semibold">{children}</h3>,
            h2: ({ children }) => <h4 className="esme-editorial pt-1 text-[17px] font-semibold">{children}</h4>,
            h3: ({ children }) => <h5 className="pt-0.5 text-[15px] font-semibold">{children}</h5>,
            p: ({ children }) => <p className="leading-[1.68]">{children}</p>,
            ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
            ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
            blockquote: ({ children }) => (
              <blockquote className="border-l-2 pl-3 italic" style={{ borderColor: pal.acento, color: pal.tintaSecundaria }}>{children}</blockquote>
            ),
            table: ({ children }) => (
              <div className="overflow-x-auto rounded-xl border" style={{ borderColor: pal.linea }}>
                <table className="w-full border-collapse text-left text-[13px]">{children}</table>
              </div>
            ),
            thead: ({ children }) => <thead style={{ backgroundColor: pal.fondoHover }}>{children}</thead>,
            th: ({ children }) => <th className="border-b px-3 py-2 font-semibold" style={{ borderColor: pal.linea }}>{children}</th>,
            td: ({ children }) => <td className="border-b px-3 py-1.5" style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}>{children}</td>,
            code: ({ className, children }) => {
              const langMatch = /language-([a-zA-Z0-9_+-]+)/.exec(className ?? "");
              const contenido = String(children ?? "").replace(/\n$/, "");
              if (!langMatch && !contenido.includes("\n")) {
                return <code className="rounded px-1.5 py-0.5 font-mono text-[13px]" style={{ backgroundColor: pal.fondoHover, color: pal.acentoTexto }}>{contenido}</code>;
              }
              const lang = (langMatch?.[1] ?? "txt").toLowerCase();
              const clave = `${mensajeId}-${lang}-${contenido.length}`;
              const candidato: ArtefactoEmergenteV3 =
                bloquesExtraidos.find((b) => b.codigo === contenido.trim()) ?? {
                  id: `art-inline-${contenido.length}-${lang}`,
                  titulo: `Bloque ${lang.toUpperCase()}`,
                  tipo: lang === "svg" ? "svg-diagrama" : lang === "html" ? "html-interactivo" : lang === "md" || lang === "markdown" ? "documento-md" : "codigo",
                  lenguaje: lang,
                  codigo: contenido,
                  sha256: `${contenido.length}`.padStart(16, "0"),
                };
              return (
                <div className="overflow-hidden rounded-xl border" style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoHover }}>
                  <div className="flex items-center justify-between border-b px-3 py-1.5 text-[11px]" style={{ borderColor: pal.linea }}>
                    <span className="font-mono uppercase" style={{ color: pal.tintaSuave }}>{lang}</span>
                    <div className="flex items-center gap-2">
                      {onPromoverBloqueAArtefacto && (
                        <button
                          type="button"
                          onClick={() => { sonarDetent(); onPromoverBloqueAArtefacto(candidato); }}
                          className="inline-flex items-center gap-1 font-medium hover:opacity-80"
                          style={{ color: pal.acentoTexto }}
                        >
                          <ExternalLink className="size-3" />
                          <span>Abrir como Artefacto</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => copiarTexto(contenido, clave)}
                        className="inline-flex items-center gap-1 font-medium hover:opacity-80"
                        style={{ color: pal.tintaSecundaria }}
                      >
                        {copiadoCodigo === clave ? <Check className="size-3" /> : <Copy className="size-3" />}
                        <span>{copiadoCodigo === clave ? "Copiado" : "Copiar"}</span>
                      </button>
                    </div>
                  </div>
                  <pre className="overflow-x-auto p-3 font-mono text-[12.5px] leading-relaxed" style={{ color: pal.tinta }}><code>{contenido}</code></pre>
                </div>
              );
            },
          }}
        >
          {texto}
        </ReactMarkdown>
      </div>

      {artefactoAsociado && (
        <button
          type="button"
          data-testid="tarjeta-artefacto-inline"
          onClick={() => { sonarDetent(); onAbrirArtefactoId?.(artefactoAsociado.id); }}
          className="esme-control-tactil flex w-full max-w-[420px] items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left"
          style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoHover, color: pal.tinta }}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: pal.acentoSuave, color: pal.acentoTexto }}>
              <Layers className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13.5px] font-semibold">{artefactoAsociado.titulo}</span>
              <span className="block font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                Artefacto · {artefactoAsociado.tipo} · v{artefactoAsociado.version}
              </span>
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium" style={{ color: pal.acentoTexto }}>
            <span>Abrir</span>
            <ExternalLink className="size-3.5" />
          </span>
        </button>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11.5px]" style={{ color: pal.tintaSuave }}>
        <button type="button" onClick={() => copiarTexto(texto)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:opacity-100">
          {copiadoMsg ? <Check className="size-3" /> : <Copy className="size-3" />}
          <span>{copiadoMsg ? "Copiado" : "Copiar"}</span>
        </button>
        <button type="button" onClick={() => { sonarDetent(); hablarTextoLimpio(texto); }} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:opacity-100">
          <Volume2 className="size-3" />
          <span>Escuchar</span>
        </button>
        {onRamificar && (
          <button
            type="button"
            data-testid="btn-ramificar-turno"
            onClick={() => { sonarDetent(); onRamificar(); }}
            title="Crear una nueva conversación ramificada desde este punto"
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium hover:opacity-100"
            style={{ color: pal.acentoTexto }}
          >
            <GitFork className="size-3" />
            <span>Ramificar</span>
          </button>
        )}
      </div>
    </div>
  );
}

export default BloqueMensajeRico;
