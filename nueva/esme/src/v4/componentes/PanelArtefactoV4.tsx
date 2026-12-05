// Esme v4.1 — Lienzo Vivo de Artefactos: Multi-pestaña, Apuntar y editar (Manipulación Directa),
// Vista previa | Código | Cambios (diff v1→v2) | Iterar.
// Iframe aislado sandbox="allow-scripts" (origen opaco), vistaUrl per-nonce o srcDoc CSP script-src 'none' con punto fijo.
import { Check, Code2, Copy, Crosshair, Download, Eye, GitCompare, Layers, RotateCcw, Save, Send, Sparkles, X, Zap } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArtefactoV4, TemaV4 } from "../cliente-v4";
import { aplicarParcheQuirurgicoHtmlV4 } from "../parche-quirurgico-artefacto";
import { crearCanalInspectorV4, validarMensajeInspectorV4, type SeleccionInspectorV4 } from "../puente-inspector-artefacto";

export interface VersionArtefactoV4 {
  readonly version: number;
  readonly codigo: string;
  readonly lenguaje: string;
  readonly tipo: ArtefactoV4["tipo"];
  readonly vistaUrl?: string;
}

export interface ArtefactoPanelV4 {
  readonly id: string;
  readonly titulo: string;
  readonly tipo: ArtefactoV4["tipo"];
  readonly lenguaje: string;
  readonly versionActiva: number;
  readonly versiones: readonly VersionArtefactoV4[];
}

export interface PiezaArtefactoV4 {
  readonly id: string;
  readonly tipo: string;
  readonly etiqueta: string;
}

export interface PropsPanelArtefactoV4 {
  readonly artefacto: ArtefactoPanelV4;
  readonly artefactosAbiertos?: readonly ArtefactoPanelV4[];
  readonly tema: TemaV4;
  readonly generando?: boolean;
  readonly onSeleccionarPestana?: (id: string) => void;
  readonly onCerrarPestana?: (id: string) => void;
  readonly onCambiarVersion: (version: number) => void;
  readonly onGuardarNuevaVersion: (codigo: string) => void;
  readonly onIterar: (artefacto: ArtefactoPanelV4) => void;
  readonly onAplicarEdicionDirecta?: (artefacto: ArtefactoPanelV4, objetivo: string, instruccion: string) => void;
  readonly onCerrar: () => void;
}

const CSP_SRCDOC_V4 =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; img-src data:; style-src 'unsafe-inline';">`;

const NOMBRES_TAG_PIEZA: Readonly<Record<string, string>> = {
  h1: "Título",
  h2: "Sección",
  h3: "Subtítulo",
  h4: "Bloque",
  label: "Campo",
  button: "Acción",
  th: "Columna",
  text: "Etiqueta SVG",
};

export function esVistaUrlSeguraV4(url?: string): url is string {
  return (
    typeof url === "string" &&
    /^\/api\/v[34]\/(?:inteligencia\/)?artefactos\/[a-zA-Z0-9][a-zA-Z0-9_-]{3,79}\/vista(?:\?t=[a-f0-9]{48})?$/.test(url)
  );
}

export function extraerPiezasArtefactoV4(ver: VersionArtefactoV4): readonly PiezaArtefactoV4[] {
  const out: PiezaArtefactoV4[] = [];
  const vistos = new Set<string>();
  const agregar = (tipo: string, texto: string) => {
    const limpio = texto.replace(/\s+/g, " ").trim().slice(0, 64);
    if (!limpio || out.length >= 8) return;
    const clave = `${tipo}:${limpio.toLowerCase()}`;
    if (vistos.has(clave)) return;
    vistos.add(clave);
    out.push({ id: `p-${out.length}`, tipo, etiqueta: limpio });
  };

  if (ver.tipo === "html-interactivo" || ver.tipo === "svg-diagrama") {
    const re = /<(h[1-4]|label|button|th|text)\b[^>]{0,200}>([^<]{1,120})<\/\1>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(ver.codigo)) !== null && out.length < 8) {
      const tag = (m[1] ?? "").toLowerCase();
      agregar(NOMBRES_TAG_PIEZA[tag] ?? "Bloque", m[2] ?? "");
    }
    if (out.length < 8) {
      const reLabel = /<label\b[^>]{0,120}>([^<]{2,64})/gi;
      while ((m = reLabel.exec(ver.codigo)) !== null && out.length < 8) {
        agregar("Campo", m[1] ?? "");
      }
    }
  } else if (ver.tipo === "documento-md") {
    for (const linea of ver.codigo.split("\n")) {
      const m = /^#{1,3}\s+(.{1,120})$/.exec(linea.trim());
      if (m?.[1]) agregar("Sección", m[1]);
      if (out.length >= 8) break;
    }
  } else {
    for (const linea of ver.codigo.split("\n")) {
      const m = /^(?:export\s+)?(?:async\s+)?(?:function|class|const|def)\s+([a-zA-Z0-9_]{2,60})/.exec(linea.trim());
      if (m?.[1]) agregar("Símbolo", m[1]);
      if (out.length >= 8) break;
    }
  }
  return out;
}

export function construirSrcDocSeguroV4(ver: VersionArtefactoV4, claro: boolean): string {
  const fondo = claro ? "#f7f9fb" : "#0b0e14";
  const tinta = claro ? "#0f172a" : "#f1f5f9";
  let limpio = ver.codigo;
  if (ver.tipo === "html-interactivo" || ver.tipo === "svg-diagrama") {
    for (let i = 0; i < 12; i++) {
      const next = limpio
        .replace(/<!doctype[^>]*>/gi, "")
        .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "")
        .replace(/<meta\b[^>]*>/gi, "")
        .replace(/<base\b[^>]*>/gi, "")
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<\/?script\b[^>]*>/gi, "")
        .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, "")
        .replace(/<\/?foreignObject\b[^>]*>/gi, "")
        .replace(/[\s/]+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s>/]+)/gi, " ")
        .replace(/(?:javascript|vbscript)\s*:/gi, "blocked:")
        .replace(/data\s*:\s*text\/html/gi, "blocked:");
      if (next === limpio) break;
      limpio = next;
    }
    const extraCss =
      ver.tipo === "svg-diagrama"
        ? "min-height:100vh;display:grid;place-items:center;padding:16px;box-sizing:border-box}svg{max-width:100%;height:auto"
        : "padding:18px;font-family:system-ui,sans-serif";
    return `<!doctype html><html><head><meta charset="utf-8">${CSP_SRCDOC_V4}<style>body{margin:0;background:${fondo};color:${tinta};${extraCss}}</style></head><body>${limpio}</body></html>`;
  }
  const esc = ver.codigo.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html><head><meta charset="utf-8">${CSP_SRCDOC_V4}<style>body{margin:0;padding:16px;background:${fondo};color:${tinta};font-family:ui-monospace,monospace;font-size:12.5px;white-space:pre-wrap;line-height:1.55}</style></head><body>${esc}</body></html>`;
}

function calcularDiffLineas(anterior: string, actual: string): readonly { readonly tipo: "igual" | "mas" | "menos"; readonly texto: string }[] {
  const a = anterior.split("\n");
  const b = actual.split("\n");
  const max = Math.max(a.length, b.length);
  const out: { tipo: "igual" | "mas" | "menos"; texto: string }[] = [];
  for (let i = 0; i < max; i++) {
    const la = a[i];
    const lb = b[i];
    if (la === lb && la !== undefined) {
      out.push({ tipo: "igual", texto: la });
    } else {
      if (la !== undefined) out.push({ tipo: "menos", texto: la });
      if (lb !== undefined) out.push({ tipo: "mas", texto: lb });
    }
  }
  return out;
}

export function PanelArtefactoV4({
  artefacto,
  artefactosAbiertos = [],
  tema,
  generando = false,
  onSeleccionarPestana,
  onCerrarPestana,
  onCambiarVersion,
  onGuardarNuevaVersion,
  onIterar,
  onAplicarEdicionDirecta,
  onCerrar,
}: PropsPanelArtefactoV4): React.JSX.Element {
  const [pestana, setPestana] = useState<"vista" | "codigo" | "cambios">("vista");
  const [copiado, setCopiado] = useState(false);
  const [modoApuntar, setModoApuntar] = useState(false);
  const [piezaSel, setPiezaSel] = useState<string>("Todo el artefacto");
  const [seleccionViva, setSeleccionViva] = useState<SeleccionInspectorV4 | null>(null);
  const [instruccionDirecta, setInstruccionDirecta] = useState("");
  const [parcheTexto, setParcheTexto] = useState("");
  const [parcheColor, setParcheColor] = useState<string>("");
  const [parcheEscala, setParcheEscala] = useState<number>(100);
  const [parcheEstado, setParcheEstado] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const inputDirectaRef = useRef<HTMLInputElement | null>(null);
  const canalRef = useRef<string>(crearCanalInspectorV4());

  const sincronizarModoInspector = useCallback((activo: boolean) => {
    try {
      iframeRef.current?.contentWindow?.postMessage(
        { tipo: "esme:inspector-modo", activo, canal: canalRef.current },
        "*",
      );
    } catch { /* iframe aún sin ventana */ }
  }, []);

  useEffect(() => {
    sincronizarModoInspector(modoApuntar && pestana === "vista");
  }, [modoApuntar, pestana, sincronizarModoInspector]);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (iframeRef.current?.contentWindow && ev.source !== iframeRef.current.contentWindow) return;
      const sel = validarMensajeInspectorV4(ev.data, canalRef.current);
      if (!sel) return;
      setSeleccionViva(sel);
      setParcheTexto(sel.texto);
      setParcheColor("");
      setParcheEscala(100);
      setParcheEstado(null);
      setPiezaSel(`${sel.etiqueta}${sel.selector ? ` [${sel.selector}]` : ""}`);
      setModoApuntar(true);
      inputDirectaRef.current?.focus();
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  const verActiva = useMemo(
    () => artefacto.versiones.find((v) => v.version === artefacto.versionActiva) ?? artefacto.versiones[artefacto.versiones.length - 1]!,
    [artefacto],
  );
  const verPrevia = useMemo(() => {
    const idx = artefacto.versiones.findIndex((v) => v.version === verActiva.version);
    return idx > 0 ? artefacto.versiones[idx - 1]! : null;
  }, [artefacto.versiones, verActiva.version]);

  const piezas = useMemo(() => extraerPiezasArtefactoV4(verActiva), [verActiva]);

  const [borrador, setBorrador] = useState(verActiva.codigo);
  useEffect(() => {
    setBorrador(verActiva.codigo);
    setSeleccionViva(null);
    setPiezaSel(piezas[0] ? `${piezas[0].tipo}: ${piezas[0].etiqueta}` : "Todo el artefacto");
  }, [artefacto.id, verActiva.version, verActiva.codigo, piezas]);

  const diffLineas = useMemo(
    () => (verPrevia ? calcularDiffLineas(verPrevia.codigo, verActiva.codigo) : []),
    [verPrevia, verActiva.codigo],
  );

  const hayCambios = borrador !== verActiva.codigo;
  const sigVer = (artefacto.versiones[artefacto.versiones.length - 1]?.version ?? 1) + 1;

  const copiar = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(verActiva.codigo).catch(() => {});
    }
    setCopiado(true);
    window.setTimeout(() => setCopiado(false), 1400);
  };

  const descargar = () => {
    if (typeof document === "undefined") return;
    try {
      const ext = verActiva.tipo === "html-interactivo" ? "html" : verActiva.tipo === "svg-diagrama" ? "svg" : verActiva.lenguaje || "txt";
      const blob = new Blob([verActiva.codigo], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${artefacto.titulo.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "artefacto"}-v${verActiva.version}.${ext}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { /* entorno sin Blob */ }
  };

  const enviarEdicionDirecta = (e: React.FormEvent) => {
    e.preventDefault();
    const inst = instruccionDirecta.trim();
    if (!inst || generando || !onAplicarEdicionDirecta) return;
    onAplicarEdicionDirecta(artefacto, piezaSel, inst);
    setInstruccionDirecta("");
    setModoApuntar(false);
  };

  const aplicarParcheInstantaneo = () => {
    const res = aplicarParcheQuirurgicoHtmlV4({
      codigo: verActiva.codigo,
      tag: seleccionViva?.tag,
      selector: seleccionViva?.selector,
      textoActual: seleccionViva?.texto || piezas[0]?.etiqueta,
      nuevoTexto: parcheTexto.trim() || undefined,
      colorTexto: parcheColor || undefined,
      escalaPorcentaje: parcheEscala,
    });
    setParcheEstado(res.resumen);
    if (res.ok) {
      onGuardarNuevaVersion(res.codigoActualizado);
      setParcheColor("");
      setParcheEscala(100);
    }
  };

  return (
    <aside
      data-testid="v4-panel-artefacto"
      aria-label={`Artefacto ${artefacto.titulo}`}
      className="v4-panel-artefacto v4-hairline flex h-full min-h-0 flex-col border-l"
      style={{ backgroundColor: "var(--v4-surface)" }}
    >
      {/* Multi-pestaña de artefactos abiertos */}
      {artefactosAbiertos.length > 1 && onSeleccionarPestana && (
        <div
          data-testid="v4-art-pestanas"
          className="v4-scroll v4-hairline flex items-center gap-1 overflow-x-auto border-b px-3 py-1.5"
          style={{ backgroundColor: "var(--v4-sidebar)" }}
        >
          {artefactosAbiertos.map((tab) => {
            const act = tab.id === artefacto.id;
            return (
              <div
                key={tab.id}
                className="inline-flex max-w-[180px] shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11.5px]"
                style={{
                  borderColor: act ? "var(--v4-border-strong)" : "transparent",
                  backgroundColor: act ? "var(--v4-surface)" : "transparent",
                  color: act ? "var(--v4-text)" : "var(--v4-text-3)",
                }}
              >
                <button
                  type="button"
                  data-testid={`v4-art-pestana-${tab.id}`}
                  onClick={() => onSeleccionarPestana(tab.id)}
                  className="truncate font-medium"
                >
                  {tab.titulo}
                </button>
                {onCerrarPestana && (
                  <button
                    type="button"
                    aria-label={`Cerrar pestaña ${tab.titulo}`}
                    onClick={() => onCerrarPestana(tab.id)}
                    className="opacity-60 hover:opacity-100"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Cabecera limpia */}
      <div className="v4-hairline flex items-center justify-between gap-2 border-b px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Layers className="size-4 shrink-0" style={{ color: "var(--v4-accent)" }} />
          <span className="truncate text-[13.5px] font-semibold">{artefacto.titulo}</span>
        </div>
        <div className="flex items-center gap-1">
          {onAplicarEdicionDirecta && (
            <button
              type="button"
              data-testid="v4-art-modo-apuntar"
              aria-pressed={modoApuntar}
              title="Apuntar a una pieza y editarla directamente"
              onClick={() => setModoApuntar((v) => !v)}
              className="v4-btn inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11.5px] font-medium whitespace-nowrap"
              style={{
                borderColor: modoApuntar ? "var(--v4-accent)" : "var(--v4-border)",
                backgroundColor: modoApuntar ? "var(--v4-accent-soft)" : "transparent",
                color: modoApuntar ? "var(--v4-accent-text)" : "var(--v4-text-2)",
              }}
            >
              <Crosshair className="size-3 shrink-0" />
              <span>Apuntar</span>
            </button>
          )}
          <button
            type="button"
            data-testid="v4-art-iterar"
            onClick={() => onIterar(artefacto)}
            className="v4-btn inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11.5px] font-medium whitespace-nowrap"
            style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}
          >
            <Sparkles className="size-3" />
            <span>Iterar</span>
          </button>
          <button type="button" data-testid="v4-art-copiar" onClick={copiar} aria-label="Copiar código" className="v4-btn inline-flex size-7 items-center justify-center rounded-lg" style={{ color: "var(--v4-text-2)" }}>
            {copiado ? <Check className="size-3.5" style={{ color: "var(--v4-ok)" }} /> : <Copy className="size-3.5" />}
          </button>
          <button type="button" data-testid="v4-art-descargar" onClick={descargar} aria-label="Descargar artefacto" className="v4-btn inline-flex size-7 items-center justify-center rounded-lg" style={{ color: "var(--v4-text-2)" }}>
            <Download className="size-3.5" />
          </button>
          <button type="button" data-testid="v4-art-cerrar" onClick={onCerrar} aria-label="Cerrar panel" className="v4-btn inline-flex size-7 items-center justify-center rounded-lg" style={{ color: "var(--v4-text-3)" }}>
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Barra de Manipulación Directa (Apuntar a una pieza + instrucción quirúrgica inline) */}
      {modoApuntar && onAplicarEdicionDirecta && (
        <form
          data-testid="v4-art-barra-directa"
          onSubmit={enviarEdicionDirecta}
          className="v4-hairline space-y-2 border-b px-4 py-3"
          style={{ backgroundColor: "var(--v4-surface-2)" }}
        >
          {seleccionViva && (
            <div
              data-testid="v4-art-seleccion-viva"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px]"
              style={{ borderColor: "var(--v4-accent)", backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}
            >
              <span className="truncate font-medium">
                Señalado en vivo: {seleccionViva.etiqueta}
              </span>
              {seleccionViva.selector && (
                <span className="v4-mono text-[10px] opacity-80">{seleccionViva.selector}</span>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium" style={{ color: "var(--v4-text-3)" }}>
              {esVistaUrlSeguraV4(verActiva.vistaUrl) ? "Haz clic en el lienzo o elige:" : "Pieza:"}
            </span>
            {piezas.map((p, idx) => {
              const etiquetaCompleta = `${p.tipo}: ${p.etiqueta}`;
              const act = piezaSel === etiquetaCompleta;
              return (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`v4-art-pieza-${idx}`}
                  onClick={() => setPiezaSel(etiquetaCompleta)}
                  className="rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
                  style={{
                    borderColor: act ? "var(--v4-accent)" : "var(--v4-border)",
                    backgroundColor: act ? "var(--v4-accent-soft)" : "var(--v4-surface)",
                    color: act ? "var(--v4-accent-text)" : "var(--v4-text-2)",
                  }}
                >
                  {p.tipo} · {p.etiqueta}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="v4-art-pieza-todo"
              onClick={() => setPiezaSel("Todo el artefacto")}
              className="rounded-md border px-2 py-0.5 text-[11px] font-medium"
              style={{
                borderColor: piezaSel === "Todo el artefacto" ? "var(--v4-accent)" : "var(--v4-border)",
                backgroundColor: piezaSel === "Todo el artefacto" ? "var(--v4-accent-soft)" : "var(--v4-surface)",
                color: piezaSel === "Todo el artefacto" ? "var(--v4-accent-text)" : "var(--v4-text-2)",
              }}
            >
              Todo el artefacto
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={inputDirectaRef}
              type="text"
              data-testid="v4-art-instruccion-directa"
              aria-label="Instrucción directa sobre la pieza seleccionada"
              value={instruccionDirecta}
              onChange={(e) => setInstruccionDirecta(e.target.value)}
              placeholder={`¿Qué cambiamos en «${(seleccionViva?.etiqueta ?? piezaSel).slice(0, 42)}»?`}
              className="v4-hairline-strong flex-1 rounded-lg border px-2.5 py-1.5 text-[12px] outline-none"
              style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)" }}
            />
            <button
              type="submit"
              data-testid="v4-art-aplicar-edicion"
              disabled={!instruccionDirecta.trim() || generando}
              className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold disabled:opacity-40"
              style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
            >
              <Send className="size-3" />
              <span>Con IA</span>
            </button>
          </div>

          {/* Parche quirúrgico instantáneo (0 ms, 0 tokens LLM) sobre HTML/SVG */}
          {(verActiva.tipo === "html-interactivo" || verActiva.tipo === "svg-diagrama") && (
            <div
              data-testid="v4-art-parche-instantaneo"
              className="v4-hairline flex flex-wrap items-center gap-1.5 rounded-xl border px-2.5 py-2"
              style={{ backgroundColor: "var(--v4-surface)" }}
            >
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold" style={{ color: "var(--v4-accent-text)" }}>
                <Zap className="size-3" />
                <span>Parche 0 ms</span>
              </span>
              <input
                type="text"
                data-testid="v4-art-parche-texto"
                aria-label="Nuevo texto quirúrgico"
                value={parcheTexto}
                onChange={(e) => setParcheTexto(e.target.value)}
                placeholder="Texto directo del elemento…"
                className="v4-hairline min-w-[130px] flex-1 rounded-md border bg-transparent px-2 py-1 text-[11.5px] outline-none"
                style={{ color: "var(--v4-text)" }}
              />
              <div className="flex items-center gap-1">
                {["#f1f5f9", "#2dd4bf", "#fbbf24", "#f87171"].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color ${hex}`}
                    onClick={() => setParcheColor((c) => (c === hex ? "" : hex))}
                    className="size-4 rounded-full border"
                    style={{
                      backgroundColor: hex,
                      borderColor: parcheColor === hex ? "var(--v4-accent)" : "rgba(255,255,255,0.25)",
                      transform: parcheColor === hex ? "scale(1.18)" : undefined,
                    }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setParcheEscala((s) => Math.max(80, s - 10))}
                className="v4-hairline v4-mono rounded border px-1.5 py-0.5 text-[10px]"
                style={{ color: "var(--v4-text-2)" }}
              >
                A−
              </button>
              <button
                type="button"
                onClick={() => setParcheEscala((s) => Math.min(150, s + 10))}
                className="v4-hairline v4-mono rounded border px-1.5 py-0.5 text-[10px]"
                style={{ color: "var(--v4-text-2)" }}
              >
                A+
              </button>
              <button
                type="button"
                data-testid="v4-art-parche-aplicar"
                onClick={aplicarParcheInstantaneo}
                className="rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}
              >
                Aplicar 0 ms
              </button>
              {verPrevia && (
                <button
                  type="button"
                  data-testid="v4-art-deshacer"
                  onClick={() => onCambiarVersion(verPrevia.version)}
                  className="v4-btn v4-hairline inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
                  style={{ color: "var(--v4-text-2)" }}
                >
                  <RotateCcw className="size-3" />
                  <span>v{verPrevia.version}</span>
                </button>
              )}
              {parcheEstado && (
                <span data-testid="v4-art-parche-estado" className="v4-mono w-full text-[10.5px]" style={{ color: "var(--v4-ok)" }}>
                  {parcheEstado}
                </span>
              )}
            </div>
          )}
        </form>
      )}

      {/* Pestañas Vista previa | Código | Cambios + Selector versiones */}
      <div className="v4-hairline flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
        <div className="inline-flex items-center gap-1 rounded-lg p-0.5" style={{ backgroundColor: "var(--v4-surface-2)" }}>
          <button
            type="button"
            data-testid="v4-art-tab-vista"
            onClick={() => setPestana("vista")}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium"
            style={{ backgroundColor: pestana === "vista" ? "var(--v4-surface)" : "transparent", color: pestana === "vista" ? "var(--v4-text)" : "var(--v4-text-3)" }}
          >
            <Eye className="size-3" />
            <span>Vista previa</span>
          </button>
          <button
            type="button"
            data-testid="v4-art-tab-codigo"
            onClick={() => setPestana("codigo")}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium"
            style={{ backgroundColor: pestana === "codigo" ? "var(--v4-surface)" : "transparent", color: pestana === "codigo" ? "var(--v4-text)" : "var(--v4-text-3)" }}
          >
            <Code2 className="size-3" />
            <span>Código</span>
          </button>
          {artefacto.versiones.length >= 2 && (
            <button
              type="button"
              data-testid="v4-art-tab-cambios"
              onClick={() => setPestana("cambios")}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium"
              style={{ backgroundColor: pestana === "cambios" ? "var(--v4-surface)" : "transparent", color: pestana === "cambios" ? "var(--v4-text)" : "var(--v4-text-3)" }}
            >
              <GitCompare className="size-3" />
              <span>Cambios</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          {artefacto.versiones.map((v) => {
            const act = v.version === verActiva.version;
            return (
              <button
                key={v.version}
                type="button"
                data-testid="v4-art-version"
                onClick={() => onCambiarVersion(v.version)}
                className="v4-mono rounded-md border px-1.5 py-0.5 text-[11px]"
                style={{
                  borderColor: act ? "var(--v4-accent)" : "var(--v4-border)",
                  backgroundColor: act ? "var(--v4-accent-soft)" : "transparent",
                  color: act ? "var(--v4-accent-text)" : "var(--v4-text-3)",
                }}
              >
                v{v.version}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cuerpo */}
      <div className="v4-scroll flex-1 overflow-auto p-3.5">
        {pestana === "vista" && (
          esVistaUrlSeguraV4(verActiva.vistaUrl) ? (
            <iframe
              ref={iframeRef}
              data-testid="v4-artefacto-iframe"
              title={`Vista previa ${artefacto.titulo}`}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              src={verActiva.vistaUrl}
              onLoad={() => sincronizarModoInspector(modoApuntar)}
              className="v4-hairline-strong h-full min-h-[380px] w-full rounded-xl border"
            />
          ) : (
            <iframe
              ref={iframeRef}
              data-testid="v4-artefacto-iframe"
              title={`Vista previa ${artefacto.titulo}`}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              srcDoc={construirSrcDocSeguroV4(verActiva, tema === "papel")}
              className="v4-hairline-strong h-full min-h-[380px] w-full rounded-xl border"
            />
          )
        )}

        {pestana === "codigo" && (
          <div className="flex h-full flex-col gap-2.5">
            <textarea
              data-testid="v4-art-editor"
              aria-label="Código del artefacto"
              value={borrador}
              onChange={(e) => setBorrador(e.target.value)}
              spellCheck={false}
              className="v4-mono v4-hairline-strong min-h-[340px] w-full flex-1 resize-none rounded-xl border bg-transparent p-3 text-[12.5px] leading-relaxed outline-none"
            />
            <div className="flex items-center justify-end">
              <button
                type="button"
                data-testid="v4-art-guardar-version"
                disabled={!hayCambios || !borrador.trim()}
                onClick={() => {
                  onGuardarNuevaVersion(borrador);
                  setPestana("vista");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold disabled:opacity-40"
                style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
              >
                <Save className="size-3.5" />
                <span>Guardar como v{sigVer}</span>
              </button>
            </div>
          </div>
        )}

        {pestana === "cambios" && (
          <div data-testid="v4-art-diff" className="v4-mono space-y-0.5 text-[12px] leading-relaxed">
            {verPrevia ? (
              diffLineas.map((l, idx) => (
                <div
                  key={idx}
                  className="rounded px-2 py-0.5 whitespace-pre-wrap"
                  style={{
                    backgroundColor: l.tipo === "mas" ? "rgba(52,211,153,0.12)" : l.tipo === "menos" ? "rgba(248,113,113,0.12)" : "transparent",
                    color: l.tipo === "mas" ? "var(--v4-ok)" : l.tipo === "menos" ? "var(--v4-danger)" : "var(--v4-text-2)",
                  }}
                >
                  {l.tipo === "mas" ? "+ " : l.tipo === "menos" ? "- " : "  "}
                  {l.texto}
                </div>
              ))
            ) : (
              <p className="text-[12.5px]" style={{ color: "var(--v4-text-3)" }}>
                Selecciona v2 o superior para ver los cambios respecto a la versión anterior.
              </p>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

export default PanelArtefactoV4;
