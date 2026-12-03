// Esme v4.1 — Hilo editorial de precisión (max-w-[740px]):
// Memoria portable visible por turno, pensamiento plegable, herramientas + citas seguras, GFM + Prism limpio,
// comparación 2-modelos con Síntesis unificada y acciones por turno (Copiar · Regenerar · Ramificar · Comparar · Fijar memoria).
import {
  AlertCircle,
  BookmarkPlus,
  BookmarkCheck,
  Check,
  ChevronRight,
  Columns2,
  Copy,
  ExternalLink,
  GitFork,
  Globe,
  KeyRound,
  Layers,
  Merge,
  Plus,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { Highlight, themes } from "prism-react-renderer";
import type React from "react";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ArtefactoV4, CategoriaMemoriaV4, MensajeV4, TemaV4, UsoTurnoV4 } from "../cliente-v4";

export type LadoComparacionV4 = "a" | "b" | "c";

export interface ColumnaComparacionV4 {
  readonly lado: LadoComparacionV4;
  readonly modeloId: string;
  readonly nombre: string;
  readonly contenido: string;
  readonly pensamiento: string;
  readonly uso: UsoTurnoV4 | null;
  readonly error?: string | null;
  readonly sinCredenciales?: string | null;
  readonly terminada: boolean;
}

export interface EstadoComparacionV4 {
  readonly prompt: string;
  readonly columnas: readonly ColumnaComparacionV4[];
}

export interface PropsHiloMensajesV4 {
  readonly mensajes: readonly MensajeV4[];
  readonly tema: TemaV4;
  readonly generando: boolean;
  readonly comparacion?: EstadoComparacionV4 | null;
  readonly onAbrirArtefacto: (art: ArtefactoV4) => void;
  readonly onAbrirCodigoComoArtefacto: (lang: string, codigo: string) => void;
  readonly onRegenerar: (mensajeId: string) => void;
  readonly onRamificar: (mensajeId: string) => void;
  readonly onCompararMensaje?: (mensajeId: string) => void;
  readonly onGuardarMemoria?: (contenido: string, categoria: CategoriaMemoriaV4, origenModelo?: string) => Promise<boolean>;
  readonly onAbrirMemoria?: () => void;
  readonly onAbrirProveedores: () => void;
  readonly onElegirComparacion?: (lado: LadoComparacionV4) => void;
  readonly onAgregarTercerModelo?: () => void;
  readonly onSintetizarComparacion?: () => void;
}

const RE_CTRL_BIDI_URL_V4 = /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const RE_BIDI_ENCODED_V4 = /%e2%80%(?:aa|ab|ac|ad|ae|8e|8f)|%e2%81%(?:a6|a7|a8|a9)/i;
const LANGS_PREVISUALIZABLES = new Set(["html", "svg", "md", "markdown", "jsx", "tsx"]);
const ETIQUETA_CAT_MEM: Readonly<Record<string, string>> = {
  decision: "Decisión",
  preferencia: "Preferencia",
  regla: "Regla",
  hecho: "Hecho",
};

export function esUrlHttpSegura(url?: string): url is string {
  if (typeof url !== "string") return false;
  if (RE_CTRL_BIDI_URL_V4.test(url)) return false;
  const limpia = url.trim();
  if (!limpia || RE_BIDI_ENCODED_V4.test(limpia)) return false;
  try {
    const u = new URL(limpia);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    return true;
  } catch {
    return false;
  }
}

function limpiarEtiquetaHerramienta(texto: string): string {
  return texto.replace(/-bwrap-rlimit\b/gi, "").replace(/\bbwrap-rlimit\b/gi, "").trim();
}

function formatearTelemetria(uso: UsoTurnoV4): string {
  const ttft = `${Math.round(uso.ttftMs)} ms`;
  const tps =
    uso.tokensPorSegundo > 0 && uso.tokensPorSegundo <= 5_000
      ? `${uso.tokensPorSegundo.toFixed(1)} tok/s`
      : `${uso.tokensSalida} tok`;
  const usd = uso.costoUsd > 0 ? `$${uso.costoUsd.toFixed(4)}` : "$0.0000";
  return `${ttft} · ${tps} · ${usd}`;
}

function extraerExtractoMemoria(contenido: string): string {
  const primera = contenido
    .replace(/```[\s\S]*?```/g, "")
    .split("\n")
    .map((l) => l.replace(/^[#>*\-\s]+/, "").trim())
    .find((l) => l.length >= 12);
  return (primera ?? contenido.trim()).slice(0, 180);
}

export function HiloMensajesV4({
  mensajes,
  tema,
  generando,
  comparacion,
  onAbrirArtefacto,
  onAbrirCodigoComoArtefacto,
  onRegenerar,
  onRamificar,
  onCompararMensaje,
  onGuardarMemoria,
  onAbrirMemoria,
  onAbrirProveedores,
  onElegirComparacion,
  onAgregarTercerModelo,
  onSintetizarComparacion,
}: PropsHiloMensajesV4): React.JSX.Element {
  const [pensamientosAbiertos, setPensamientosAbiertos] = useState<Readonly<Record<string, boolean>>>({});
  const [memoriasAbiertas, setMemoriasAbiertas] = useState<Readonly<Record<string, boolean>>>({});
  const [copiadoId, setCopiadoId] = useState<string | null>(null);
  const [fijandoMsgId, setFijandoMsgId] = useState<string | null>(null);
  const [textoMemoria, setTextoMemoria] = useState("");
  const [guardadaMsgId, setGuardadaMsgId] = useState<string | null>(null);
  const esClaro = tema === "papel";

  const copiar = (texto: string, id: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(texto).catch(() => {});
    }
    setCopiadoId(id);
    window.setTimeout(() => setCopiadoId((p) => (p === id ? null : p)), 1400);
  };

  const columnasListas = comparacion ? comparacion.columnas.filter((c) => c.terminada && Boolean(c.contenido)) : [];
  const ambasListasParaSintesis = columnasListas.length >= 2;
  const maxTtftConsejo = comparacion
    ? Math.max(1, ...comparacion.columnas.map((c) => c.uso?.ttftMs ?? 0))
    : 1;

  const esConsejoTres = Boolean(comparacion && comparacion.columnas.length >= 3);

  return (
    <div
      data-testid="v4-hilo-mensajes"
      className={`mx-auto w-full space-y-8 px-5 pt-6 pb-10 ${esConsejoTres ? "max-w-[1040px]" : "max-w-[740px]"}`}
    >
      {mensajes.map((m, idx) => {
        if (m.rol === "usuario") {
          return (
            <div key={m.id} data-testid={`v4-msg-usuario-${m.id}`} className="flex justify-end">
              <div
                className="v4-hairline max-w-[85%] rounded-2xl border px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap"
                style={{ backgroundColor: "var(--v4-surface-2)", color: "var(--v4-text)" }}
              >
                {m.contenido}
              </div>
            </div>
          );
        }

        const esUltimo = idx === mensajes.length - 1;
        const pensAbierto = Boolean(pensamientosAbiertos[m.id]);
        const memAbierta = Boolean(memoriasAbiertas[m.id]);

        return (
          <article key={m.id} data-testid={`v4-msg-asistente-${m.id}`} className="group space-y-3">
            {/* Memoria portable usada en este turno (visible y editable) */}
            {m.memoriasUsadas && m.memoriasUsadas.length > 0 && (
              <div data-testid="v4-memoria-usada">
                <button
                  type="button"
                  aria-expanded={memAbierta}
                  onClick={() => setMemoriasAbiertas((p) => ({ ...p, [m.id]: !p[m.id] }))}
                  className="v4-hairline inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition-colors"
                  style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}
                >
                  <BookmarkCheck className="size-3" />
                  <span>
                    Recordó {m.memoriasUsadas.length} {m.memoriasUsadas.length === 1 ? "nota" : "notas"}
                  </span>
                  <ChevronRight className={`size-3 transition-transform ${memAbierta ? "rotate-90" : ""}`} />
                </button>
                {memAbierta && (
                  <div
                    className="v4-hairline mt-2 space-y-1.5 rounded-xl border px-3 py-2.5 text-[12px]"
                    style={{ backgroundColor: "var(--v4-surface)" }}
                  >
                    {m.memoriasUsadas.map((item) => (
                      <div key={item.id} className="flex items-start gap-2">
                        <span className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium" style={{ backgroundColor: "var(--v4-surface-2)", color: "var(--v4-accent-text)" }}>
                          {ETIQUETA_CAT_MEM[item.categoria] ?? item.categoria}
                        </span>
                        <span style={{ color: "var(--v4-text-2)" }}>{item.contenido}</span>
                      </div>
                    ))}
                    {onAbrirMemoria && (
                      <button
                        type="button"
                        onClick={onAbrirMemoria}
                        className="pt-1 text-[11.5px] font-medium underline underline-offset-2"
                        style={{ color: "var(--v4-accent-text)" }}
                      >
                        Gestionar memoria portable
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Pensamiento plegable vivo */}
            {m.pensamiento && (
              <div data-testid="v4-pensamiento">
                <button
                  type="button"
                  aria-expanded={pensAbierto}
                  onClick={() => setPensamientosAbiertos((p) => ({ ...p, [m.id]: !p[m.id] }))}
                  className="inline-flex items-center gap-1 text-[12px] font-medium opacity-80 hover:opacity-100"
                  style={{ color: "var(--v4-text-3)" }}
                >
                  <ChevronRight className={`size-3.5 transition-transform ${pensAbierto ? "rotate-90" : ""}`} />
                  <span>{generando && esUltimo && !m.contenido ? "Pensando…" : "Pensamiento"}</span>
                </button>
                {pensAbierto && (
                  <div
                    className="v4-hairline-strong mt-1.5 border-l-2 pl-3 text-[12.5px] leading-relaxed whitespace-pre-wrap"
                    style={{ color: "var(--v4-text-2)" }}
                  >
                    {m.pensamiento}
                  </div>
                )}
              </div>
            )}

            {/* Pasos de herramientas reales + citas web clicables */}
            {m.herramientas && m.herramientas.length > 0 && (
              <div className="space-y-1.5">
                {m.herramientas.map((h) => (
                  <div
                    key={h.id}
                    data-testid={`v4-herramienta-${h.nombre}`}
                    className="v4-hairline rounded-xl border px-3 py-2 text-[12px]"
                    style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text-2)" }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: "var(--v4-text)" }}>
                        {h.nombre === "buscar_web" ? <Globe className="size-3.5" style={{ color: "var(--v4-accent)" }} /> : <Terminal className="size-3.5" style={{ color: "var(--v4-accent)" }} />}
                        <span>{limpiarEtiquetaHerramienta(h.nombre)}</span>
                        <span className="font-normal" style={{ color: "var(--v4-text-3)" }}>· {limpiarEtiquetaHerramienta(h.resumen)}</span>
                      </span>
                      <span className="v4-mono text-[10.5px]" style={{ color: h.estado === "error" ? "var(--v4-danger)" : h.estado === "ok" ? "var(--v4-ok)" : "var(--v4-accent-text)" }}>
                        {h.estado === "ejecutando" ? "en curso" : h.estado}
                      </span>
                    </div>
                    {h.citas && h.citas.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {h.citas.filter((c) => esUrlHttpSegura(c.url)).map((c, ci) => (
                          <a
                            key={`${h.id}-c-${ci}`}
                            href={c.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="v4-hairline inline-flex max-w-[220px] items-center gap-1 truncate rounded-md border px-2 py-0.5 text-[11px] hover:underline"
                            style={{ backgroundColor: "var(--v4-surface-2)", color: "var(--v4-text-2)" }}
                          >
                            <ExternalLink className="size-3 shrink-0" />
                            <span className="truncate">{c.titulo}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Tarjeta honesta sin_credenciales */}
            {m.sinCredenciales && (
              <div
                data-testid="v4-sin-credenciales"
                className="v4-hairline-strong space-y-2.5 rounded-2xl border p-4"
                style={{ backgroundColor: "var(--v4-surface)" }}
              >
                <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                  <KeyRound className="size-4" style={{ color: "var(--v4-accent)" }} />
                  <span>Conecta un proveedor de IA real</span>
                </div>
                <p className="text-[13px] leading-relaxed" style={{ color: "var(--v4-text-2)" }}>
                  {m.sinCredenciales.mensaje}
                </p>
                <button
                  type="button"
                  data-testid="v4-btn-conectar-proveedor"
                  onClick={onAbrirProveedores}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold"
                  style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
                >
                  <KeyRound className="size-3.5" />
                  <span>Conectar proveedor de IA</span>
                </button>
              </div>
            )}

            {/* Error real */}
            {m.error && (
              <div
                data-testid="v4-error-turno"
                className="flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[13px]"
                style={{ borderColor: "var(--v4-danger)", color: "var(--v4-danger)" }}
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{m.error}</span>
              </div>
            )}

            {/* Markdown GFM + Prism syntax highlight (inline code sobrio + botón honesto en bloques de código) */}
            {m.contenido && (
              <div className="space-y-3 text-[15.5px] leading-[1.72]" style={{ color: "var(--v4-text)" }}>
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    h1: ({ children }) => <h2 className="v4-display pt-1 text-[23px] font-medium">{children}</h2>,
                    h2: ({ children }) => <h3 className="v4-display pt-1 text-[19px] font-medium">{children}</h3>,
                    h3: ({ children }) => <h4 className="pt-0.5 text-[16px] font-semibold">{children}</h4>,
                    p: ({ children }) => <p className="leading-[1.72]">{children}</p>,
                    ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
                    ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
                    a: ({ href, children }) =>
                      esUrlHttpSegura(href) ? (
                        <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2" style={{ color: "var(--v4-accent-text)" }}>
                          {children}
                        </a>
                      ) : (
                        <span>{children}</span>
                      ),
                    table: ({ children }) => (
                      <div className="v4-hairline overflow-x-auto rounded-xl border">
                        <table className="w-full border-collapse text-left text-[13px]">{children}</table>
                      </div>
                    ),
                    thead: ({ children }) => <thead style={{ backgroundColor: "var(--v4-surface-2)" }}>{children}</thead>,
                    th: ({ children }) => <th className="v4-hairline border-b px-3 py-2 font-semibold">{children}</th>,
                    td: ({ children }) => <td className="v4-hairline border-b px-3 py-1.5" style={{ color: "var(--v4-text-2)" }}>{children}</td>,
                    pre: ({ children }) => <>{children}</>,
                    code: ({ className, children }) => {
                      const match = /language-([a-zA-Z0-9_+-]+)/.exec(className ?? "");
                      const codigo = String(children ?? "").replace(/\n$/, "");
                      if (!match && !codigo.includes("\n")) {
                        return (
                          <code
                            className="v4-mono v4-hairline rounded-md border px-1.5 py-0.5 text-[13px]"
                            style={{ backgroundColor: "var(--v4-surface-2)", color: "var(--v4-text)" }}
                          >
                            {codigo}
                          </code>
                        );
                      }
                      const lang = (match?.[1] ?? "text").toLowerCase();
                      if (
                        m.artefacto &&
                        ((m.artefacto.tipo === "html-interactivo" && lang === "html") ||
                          (m.artefacto.tipo === "svg-diagrama" && lang === "svg"))
                      ) {
                        return null;
                      }
                      const clave = `${m.id}-${lang}-${codigo.length}`;
                      const previsualizable = LANGS_PREVISUALIZABLES.has(lang);
                      return (
                        <div className="v4-hairline-strong max-w-full overflow-hidden rounded-xl border" style={{ backgroundColor: "var(--v4-surface)" }}>
                          <div className="v4-hairline flex items-center justify-between border-b px-3.5 py-1.5 text-[11px]">
                            <span className="v4-mono uppercase" style={{ color: "var(--v4-text-3)" }}>{lang}</span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                data-testid="v4-codigo-vista-previa"
                                onClick={() => onAbrirCodigoComoArtefacto(lang, codigo)}
                                className="inline-flex items-center gap-1 font-medium hover:opacity-80"
                                style={{ color: "var(--v4-accent-text)" }}
                              >
                                <ExternalLink className="size-3" />
                                <span>{previsualizable ? "Vista previa" : "Abrir en lienzo"}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => copiar(codigo, clave)}
                                className="inline-flex items-center gap-1 font-medium hover:opacity-80"
                                style={{ color: "var(--v4-text-2)" }}
                              >
                                {copiadoId === clave ? <Check className="size-3" /> : <Copy className="size-3" />}
                                <span>{copiadoId === clave ? "Copiado" : "Copiar"}</span>
                              </button>
                            </div>
                          </div>
                          <Highlight theme={esClaro ? themes.github : themes.vsDark} code={codigo} language={lang}>
                            {({ style, tokens, getLineProps, getTokenProps }) => (
                              <pre className="v4-mono overflow-x-auto px-4 py-3.5 text-[12.5px] leading-relaxed" style={{ ...style, background: "transparent", margin: 0 }}>
                                {tokens.map((line, i) => (
                                  <div key={i} {...getLineProps({ line })}>
                                    {line.map((token, key) => (
                                      <span key={key} {...getTokenProps({ token })} />
                                    ))}
                                  </div>
                                ))}
                              </pre>
                            )}
                          </Highlight>
                        </div>
                      );
                    },
                  }}
                >
                  {m.contenido}
                </ReactMarkdown>
              </div>
            )}

            {/* Tarjeta inline de Artefacto */}
            {m.artefacto && (
              <button
                type="button"
                data-testid="v4-tarjeta-artefacto"
                onClick={() => onAbrirArtefacto(m.artefacto!)}
                className="v4-btn v4-hairline-strong flex w-full max-w-[400px] items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left"
                style={{ backgroundColor: "var(--v4-surface)" }}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}>
                    <Layers className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold">{m.artefacto.titulo}</span>
                    <span className="v4-mono block text-[11px]" style={{ color: "var(--v4-text-3)" }}>
                      {m.artefacto.tipo} · v{m.artefacto.version ?? 1}
                    </span>
                  </span>
                </span>
                <ExternalLink className="size-3.5 shrink-0" style={{ color: "var(--v4-accent-text)" }} />
              </button>
            )}

            {/* Micro-editor inline para fijar nota en Memoria Portable */}
            {fijandoMsgId === m.id && onGuardarMemoria && (
              <form
                data-testid="v4-form-fijar-memoria"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const limpio = textoMemoria.trim();
                  if (!limpio) return;
                  const ok = await onGuardarMemoria(limpio, "decision", m.modeloId);
                  if (ok) {
                    setFijandoMsgId(null);
                    setGuardadaMsgId(m.id);
                    window.setTimeout(() => setGuardadaMsgId((p) => (p === m.id ? null : p)), 2000);
                  }
                }}
                className="v4-hairline flex flex-wrap items-center gap-2 rounded-xl border p-2.5"
                style={{ backgroundColor: "var(--v4-surface)" }}
              >
                <input
                  type="text"
                  data-testid="v4-input-fijar-memoria"
                  value={textoMemoria}
                  onChange={(e) => setTextoMemoria(e.target.value)}
                  placeholder="Nota portable para todos tus modelos…"
                  className="v4-hairline flex-1 rounded-lg border bg-transparent px-2.5 py-1 text-[12px] outline-none"
                />
                <button
                  type="submit"
                  data-testid="v4-confirmar-fijar-memoria"
                  className="rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                  style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
                >
                  Guardar
                </button>
                <button type="button" onClick={() => setFijandoMsgId(null)} className="text-[11.5px]" style={{ color: "var(--v4-text-3)" }}>
                  Cancelar
                </button>
              </form>
            )}

            {/* Barra hover: Copiar · Regenerar · Ramificar · Comparar · Memoria + Telemetría real */}
            {m.contenido && !(generando && esUltimo) && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11.5px] opacity-80 transition-opacity group-hover:opacity-100" style={{ color: "var(--v4-text-3)" }}>
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" onClick={() => copiar(m.contenido, m.id)} className="v4-btn inline-flex items-center gap-1 rounded-md px-1.5 py-0.5">
                    {copiadoId === m.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                    <span>{copiadoId === m.id ? "Copiado" : "Copiar"}</span>
                  </button>
                  <button type="button" data-testid="v4-btn-regenerar" onClick={() => onRegenerar(m.id)} className="v4-btn inline-flex items-center gap-1 rounded-md px-1.5 py-0.5">
                    <RefreshCw className="size-3" />
                    <span>Regenerar</span>
                  </button>
                  <button type="button" data-testid="v4-btn-ramificar" onClick={() => onRamificar(m.id)} className="v4-btn inline-flex items-center gap-1 rounded-md px-1.5 py-0.5">
                    <GitFork className="size-3" />
                    <span>Ramificar</span>
                  </button>
                  {onCompararMensaje && (
                    <button type="button" data-testid="v4-btn-comparar-msg" onClick={() => onCompararMensaje(m.id)} className="v4-btn inline-flex items-center gap-1 rounded-md px-1.5 py-0.5">
                      <Columns2 className="size-3" />
                      <span>Comparar</span>
                    </button>
                  )}
                  {onGuardarMemoria && (
                    <button
                      type="button"
                      data-testid="v4-btn-guardar-memoria"
                      onClick={() => {
                        setFijandoMsgId((p) => (p === m.id ? null : m.id));
                        setTextoMemoria(extraerExtractoMemoria(m.contenido));
                      }}
                      className="v4-btn inline-flex items-center gap-1 rounded-md px-1.5 py-0.5"
                      style={{ color: guardadaMsgId === m.id ? "var(--v4-ok)" : undefined }}
                    >
                      {guardadaMsgId === m.id ? <Check className="size-3" /> : <BookmarkPlus className="size-3" />}
                      <span>{guardadaMsgId === m.id ? "En memoria" : "Fijar"}</span>
                    </button>
                  )}
                </div>
                {m.uso && (
                  <span data-testid="v4-telemetria-turno" className="v4-mono text-[11px]">
                    {formatearTelemetria(m.uso)}
                  </span>
                )}
              </div>
            )}
          </article>
        );
      })}

      {/* Consejo Multi-Modelo ×2 / ×3 en Vivo + Barra de Carrera + Síntesis */}
      {comparacion && (
        <section data-testid="v4-comparacion-viva" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]" style={{ color: "var(--v4-text-3)" }}>
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: "var(--v4-accent-text)" }}>
              <Columns2 className="size-3.5" />
              <span>Consejo en vivo · {comparacion.columnas.length} modelos</span>
            </span>
            <div className="flex items-center gap-2">
              <span className="max-w-[320px] truncate font-medium" style={{ color: "var(--v4-text-2)" }}>
                {comparacion.prompt}
              </span>
              {comparacion.columnas.length < 3 && onAgregarTercerModelo && (
                <button
                  type="button"
                  data-testid="v4-consejo-agregar-tercero"
                  onClick={onAgregarTercerModelo}
                  className="v4-btn v4-hairline-strong inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium"
                  style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-accent-text)" }}
                >
                  <Plus className="size-3" />
                  <span>Añadir 3.er modelo</span>
                </button>
              )}
            </div>
          </div>
          <div className={`grid gap-3 ${comparacion.columnas.length >= 3 ? "lg:grid-cols-3" : "md:grid-cols-2"}`}>
            {comparacion.columnas.map((col) => {
              const pctVel = col.uso ? Math.max(12, Math.min(100, Math.round((col.uso.ttftMs / maxTtftConsejo) * 100))) : 0;
              return (
                <div
                  key={col.lado}
                  data-testid={`v4-comparacion-col-${col.lado}`}
                  className="v4-hairline-strong flex flex-col justify-between gap-3 rounded-2xl border p-4"
                  style={{ backgroundColor: "var(--v4-surface)" }}
                >
                  <div className="space-y-2.5">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold" style={{ color: "var(--v4-text)" }}>
                          {col.nombre}
                        </span>
                        <span className="v4-mono shrink-0 text-[10px] uppercase" style={{ color: "var(--v4-accent-text)" }}>
                          {col.terminada ? "listo" : "en vivo"}
                        </span>
                      </div>
                      {col.uso && (
                        <div className="space-y-1">
                          <span className="v4-mono block text-[10.5px]" style={{ color: "var(--v4-text-3)" }}>
                            {formatearTelemetria(col.uso)}
                          </span>
                          <div className="h-[3px] w-full overflow-hidden rounded-full" style={{ backgroundColor: "var(--v4-surface-2)" }}>
                            <div className="h-full rounded-full" style={{ width: `${pctVel}%`, backgroundColor: "var(--v4-accent)" }} />
                          </div>
                        </div>
                      )}
                    </div>
                    {col.sinCredenciales ? (
                      <p className="text-[12.5px]" style={{ color: "var(--v4-text-2)" }}>{col.sinCredenciales}</p>
                    ) : col.error ? (
                      <p className="text-[12.5px]" style={{ color: "var(--v4-danger)" }}>{col.error}</p>
                    ) : (
                      <div className="space-y-2 text-[13.5px] leading-relaxed" style={{ color: "var(--v4-text)" }}>
                        {col.contenido ? (
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{col.contenido}</ReactMarkdown>
                        ) : (
                          <span>{col.terminada ? "Sin respuesta." : "Generando…"}</span>
                        )}
                      </div>
                    )}
                  </div>
                  {col.terminada && col.contenido && onElegirComparacion && (
                    <button
                      type="button"
                      data-testid={`v4-elegir-comparacion-${col.lado}`}
                      onClick={() => onElegirComparacion(col.lado)}
                      className="v4-btn v4-hairline-strong self-start rounded-xl border px-3 py-1.5 text-[12px] font-medium"
                      style={{ color: "var(--v4-text)" }}
                    >
                      Seguir con esta
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {ambasListasParaSintesis && onSintetizarComparacion && (
            <div
              className="v4-hairline-strong flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3"
              style={{ backgroundColor: "var(--v4-accent-soft)" }}
            >
              <div className="text-[12.5px]">
                <span className="font-semibold" style={{ color: "var(--v4-text)" }}>
                  Fusionar respuestas
                </span>
                <span className="ml-1.5" style={{ color: "var(--v4-text-2)" }}>
                  Combina aciertos y señala discrepancias entre {columnasListas.map((c) => c.nombre).join(", ")}.
                </span>
              </div>
              <button
                type="button"
                data-testid="v4-sintetizar-comparacion"
                onClick={onSintetizarComparacion}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold"
                style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
              >
                <Merge className="size-3.5" />
                <span>{columnasListas.length >= 3 ? "Sintetizar lo mejor del consejo" : "Sintetizar lo mejor de ambos"}</span>
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default HiloMensajesV4;
