// Esme v4 — Compositor maestro (max-w-[720px], rounded-[22px], hairline border).
// Drag-and-drop de adjuntos, cápsula de voz discreta (Rust #14) y exactamente 4 controles:
// (+, Web, Modelo+Esfuerzo con IconosCasa, Mic + Enviar ↑ / Detener ■).
import {
  AlertTriangle,
  ArrowUp,
  Check,
  ChevronDown,
  FileText,
  Globe,
  KeyRound,
  Mic,
  MicOff,
  Plus,
  Square,
  X,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  etiquetaEstadoConexion,
  formatearContextoK,
  formatearCosto1M,
  obtenerEsfuerzosDeModelo,
  resolverEsfuerzoValidoDeModelo,
} from "../../v3/catalogo-modelos-ui";
import type { ResultadoPurificarVozV3 } from "../../v3/cliente/tipos-experiencia-r35";
import type { ModeloCentroV3 } from "../../v3/cliente/tipos-modelos-r34";
import { IconoCasa } from "../../v3/IconosCasa";
import { detenerTtsBargeIn, FRASE_DEMO_VOZ_AUTOCORRECCION, purificarIntencionVozLocal } from "../../v3/motor-voz-vivo";

export interface AdjuntoV4 {
  readonly id: string;
  readonly nombre: string;
  readonly contenido: string;
}

export interface PropsCompositorV4 {
  readonly valor: string;
  readonly onChange: (v: string) => void;
  readonly modelos: readonly ModeloCentroV3[];
  readonly modeloId: string;
  readonly esfuerzoId: string;
  readonly compararActivo?: boolean;
  readonly modeloCompararId?: string;
  readonly webActiva: boolean;
  readonly generando: boolean;
  readonly abrirMenuHaciaAbajo?: boolean;
  readonly adjuntos: readonly AdjuntoV4[];
  readonly onAdjuntosChange: (lista: readonly AdjuntoV4[]) => void;
  readonly onSeleccionarModelo: (modeloId: string, esfuerzoId: string) => void;
  readonly onToggleComparar?: () => void;
  readonly onSeleccionarModeloComparar?: (modeloId: string) => void;
  readonly onToggleWeb: () => void;
  readonly onEnviar: (textoOverride?: string) => void;
  readonly onDetener: () => void;
  readonly onPurificarVoz: (crudo: string) => Promise<ResultadoPurificarVozV3>;
  readonly onAbrirProveedores: () => void;
  readonly textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}

const MAX_BYTES_ADJUNTO_V4 = 128_000;

export function CompositorV4({
  valor,
  onChange,
  modelos,
  modeloId,
  esfuerzoId,
  compararActivo = false,
  modeloCompararId = "openai/gpt-4.1",
  webActiva,
  generando,
  abrirMenuHaciaAbajo = false,
  adjuntos,
  onAdjuntosChange,
  onSeleccionarModelo,
  onToggleComparar,
  onSeleccionarModeloComparar,
  onToggleWeb,
  onEnviar,
  onDetener,
  onPurificarVoz,
  onAbrirProveedores,
  textareaRef,
}: PropsCompositorV4): React.JSX.Element {
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [busquedaModelo, setBusquedaModelo] = useState("");
  const [vozAbierta, setVozAbierta] = useState(false);
  const [vozCruda, setVozCruda] = useState("");
  const [vozRes, setVozRes] = useState<ResultadoPurificarVozV3 | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [avisoAdjunto, setAvisoAdjunto] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const modeloActivo = useMemo(
    () => modelos.find((m) => m.id === modeloId) ?? modelos[0]!,
    [modelos, modeloId],
  );
  const esfuerzos = useMemo(() => obtenerEsfuerzosDeModelo(modeloActivo), [modeloActivo]);
  const esfuerzoActivo = useMemo(
    () => resolverEsfuerzoValidoDeModelo(modeloActivo, esfuerzoId),
    [modeloActivo, esfuerzoId],
  );
  const modelosFiltrados = useMemo(() => {
    const q = busquedaModelo.trim().toLowerCase();
    if (!q) return modelos;
    return modelos.filter(
      (m) => m.nombre.toLowerCase().includes(q) || m.proveedorNombre.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
    );
  }, [modelos, busquedaModelo]);

  useEffect(() => {
    if (!menuAbierto) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuAbierto(false); };
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuAbierto(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [menuAbierto]);

  const cargarArchivos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAvisoAdjunto(null);
    const nuevos: AdjuntoV4[] = [];
    for (const f of Array.from(files).slice(0, 4)) {
      if (f.size > MAX_BYTES_ADJUNTO_V4) {
        setAvisoAdjunto(`«${f.name}» excede 128 KB.`);
        continue;
      }
      const texto = await f.text().catch(() => "");
      if (!texto.trim()) continue;
      nuevos.push({ id: `adj-${Date.now()}-${nuevos.length}`, nombre: f.name.slice(0, 80), contenido: texto.slice(0, 24_000) });
    }
    if (nuevos.length > 0) onAdjuntosChange([...adjuntos, ...nuevos].slice(0, 4));
  };

  const ejecutarPurificacionVoz = async (crudo: string) => {
    setVozCruda(crudo);
    const rapido = purificarIntencionVozLocal(crudo, "auto");
    setVozRes(rapido);
    if (!crudo.trim()) return;
    const res = await onPurificarVoz(crudo);
    setVozRes(res);
    if (res.ok && res.textoLimpio) onChange(res.textoLimpio);
  };

  const puedeEnviar = (valor.trim().length > 0 || adjuntos.length > 0) && !generando;

  return (
    <div
      data-testid="v4-compositor"
      data-streameando={generando ? "true" : "false"}
      onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }}
      onDragLeave={() => setArrastrando(false)}
      onDrop={(e) => {
        e.preventDefault();
        setArrastrando(false);
        void cargarArchivos(e.dataTransfer.files);
      }}
      className="v4-composer relative mx-auto w-full max-w-[720px] rounded-[22px]"
      style={{ borderColor: arrastrando ? "var(--v4-accent)" : undefined }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        data-testid="v4-file-input"
        accept=".txt,.md,.json,.csv,.ts,.tsx,.js,.py,.sql,.html,.css,.svg,.yaml,.yml"
        className="hidden"
        onChange={(e) => {
          void cargarArchivos(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Cápsula discreta de Voz Natural (Rust #14) */}
      {vozAbierta && (
        <div
          data-testid="v4-capsula-voz"
          className="v4-hairline space-y-2 border-b px-4 py-2.5 text-[12px]"
          style={{ backgroundColor: "var(--v4-surface-2)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium" style={{ color: "var(--v4-text)" }}>
              Voz natural
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="v4-voz-simular"
                onClick={() => {
                  detenerTtsBargeIn();
                  void ejecutarPurificacionVoz(FRASE_DEMO_VOZ_AUTOCORRECCION);
                }}
                className="v4-btn v4-hairline-strong rounded-lg border px-2 py-0.5 text-[11px]"
                style={{ color: "var(--v4-text-2)" }}
              >
                Probar autocorrección
              </button>
              <button
                type="button"
                aria-label="Cerrar voz"
                onClick={() => setVozAbierta(false)}
                className="v4-btn rounded-md p-1"
                style={{ color: "var(--v4-text-3)" }}
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              data-testid="v4-voz-input"
              aria-label="Dictado en bruto"
              value={vozCruda}
              onChange={(e) => {
                setVozCruda(e.target.value);
                setVozRes(e.target.value.trim() ? purificarIntencionVozLocal(e.target.value, "auto") : null);
              }}
              placeholder="Dicta o escribe con muletillas / autocorrecciones…"
              className="v4-hairline flex-1 rounded-lg border bg-transparent px-2.5 py-1 text-[12px] outline-none"
            />
            <button
              type="button"
              data-testid="v4-voz-purificar"
              disabled={!vozCruda.trim()}
              onClick={() => void ejecutarPurificacionVoz(vozCruda)}
              className="v4-btn v4-hairline-strong rounded-lg border px-2.5 py-1 text-[11.5px] font-medium disabled:opacity-40"
              style={{ color: "var(--v4-accent-text)" }}
            >
              Purificar
            </button>
          </div>
          {vozRes?.ok && vozRes.requiereConfirmacionHumana && (
            <div className="flex items-center gap-1.5 text-[11.5px]" style={{ color: "var(--v4-danger)" }}>
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>Acción irreversible detectada ({vozRes.motivoSeguridad}): confirma antes de enviar.</span>
            </div>
          )}
        </div>
      )}

      {/* Chips de adjuntos */}
      {(adjuntos.length > 0 || avisoAdjunto) && (
        <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3">
          {adjuntos.map((a) => (
            <span
              key={a.id}
              className="v4-hairline inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px]"
              style={{ backgroundColor: "var(--v4-surface-2)", color: "var(--v4-text-2)" }}
            >
              <FileText className="size-3" />
              <span className="max-w-[140px] truncate">{a.nombre}</span>
              <button
                type="button"
                aria-label={`Quitar ${a.nombre}`}
                onClick={() => onAdjuntosChange(adjuntos.filter((x) => x.id !== a.id))}
                className="opacity-70 hover:opacity-100"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          {avisoAdjunto && (
            <span className="text-[11.5px]" style={{ color: "var(--v4-danger)" }}>
              {avisoAdjunto}
            </span>
          )}
        </div>
      )}

      {/* Área de escritura limpia */}
      <div className="px-4 pt-3.5 pb-1.5">
        <textarea
          ref={textareaRef}
          data-testid="v4-input-mensaje"
          rows={2}
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (puedeEnviar) onEnviar();
            }
          }}
          aria-label="Escribe un mensaje para Esme"
          placeholder="Pregunta cualquier cosa…"
          className="w-full resize-none bg-transparent text-[15px] leading-relaxed outline-none placeholder:opacity-55"
          style={{ color: "var(--v4-text)" }}
        />
      </div>

      {/* Exactamente 4 controles abajo: (+, Web, Modelo+Esfuerzo, Mic + Enviar/Detener) */}
      <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-2.5">
        <div className="flex items-center gap-1">
          {/* Control 1: + Adjuntar */}
          <button
            type="button"
            data-testid="v4-btn-adjuntar"
            aria-label="Adjuntar archivo"
            title="Adjuntar archivo"
            onClick={() => fileInputRef.current?.click()}
            className="v4-btn inline-flex size-8 items-center justify-center rounded-xl"
            style={{ color: "var(--v4-text-2)" }}
          >
            <Plus className="size-4" />
          </button>

          {/* Control 2: Web */}
          <button
            type="button"
            data-testid="v4-toggle-web"
            aria-pressed={webActiva}
            onClick={onToggleWeb}
            className="v4-btn inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium"
            style={{
              borderColor: webActiva ? "var(--v4-accent)" : "transparent",
              backgroundColor: webActiva ? "var(--v4-accent-soft)" : "transparent",
              color: webActiva ? "var(--v4-accent-text)" : "var(--v4-text-2)",
            }}
          >
            <Globe className="size-3.5" />
            <span>Web</span>
          </button>

          {/* Control 3: Selector Modelo + Esfuerzo */}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              data-testid="v4-selector-modelo"
              aria-expanded={menuAbierto}
              onClick={() => setMenuAbierto((v) => !v)}
              className="v4-btn inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[12px] font-medium"
              style={{
                backgroundColor: menuAbierto ? "var(--v4-hover)" : "transparent",
                color: "var(--v4-text)",
              }}
            >
              <IconoCasa casa={modeloActivo.casa} tamano={14} />
              <span className="max-w-[130px] truncate">{modeloActivo.nombre}</span>
              {compararActivo && (
                <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}>
                  ×2
                </span>
              )}
              <span className="hidden rounded px-1.5 py-0.5 text-[10.5px] sm:inline" style={{ backgroundColor: "var(--v4-surface-2)", color: "var(--v4-text-2)" }}>
                {esfuerzoActivo.etiqueta}
              </span>
              <ChevronDown className="size-3 opacity-60" />
            </button>

            {menuAbierto && (
              <div
                role="menu"
                data-testid="v4-menu-modelos"
                className={`v4-popover left-0 z-40 w-[396px] max-w-[calc(100vw-2rem)] rounded-2xl p-2.5 text-left ${
                  abrirMenuHaciaAbajo ? "top-full mt-2" : "bottom-full mb-2"
                }`}
              >
                <input
                  type="text"
                  data-testid="v4-buscar-modelos"
                  value={busquedaModelo}
                  onChange={(e) => setBusquedaModelo(e.target.value)}
                  placeholder="Filtrar modelo…"
                  className="v4-hairline mb-2 w-full rounded-lg border bg-transparent px-2.5 py-1.5 text-[12px] outline-none"
                />
                <div className="v4-scroll max-h-48 space-y-0.5 overflow-y-auto">
                  {modelosFiltrados.map((m) => {
                    const sel = m.id === modeloActivo.id;
                    const conn = m.estadoConexion !== "sin-conectar";
                    return (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`v4-opcion-modelo-${m.id}`}
                        onClick={() => {
                          const esf = resolverEsfuerzoValidoDeModelo(m);
                          onSeleccionarModelo(m.id, esf.id);
                        }}
                        className="v4-btn flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12px]"
                        style={{ backgroundColor: sel ? "var(--v4-active)" : "transparent" }}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <IconoCasa casa={m.casa} tamano={14} />
                          <span className="truncate font-medium">{m.nombre}</span>
                        </span>
                        <span className="v4-mono flex shrink-0 items-center gap-1.5 text-[10.5px]" style={{ color: conn ? "var(--v4-ok)" : "var(--v4-text-3)" }}>
                          <span style={{ color: "var(--v4-text-3)" }}>{formatearContextoK(m.contextoK)}</span>
                          <span style={{ color: "var(--v4-text-3)" }}>· {formatearCosto1M(m.costoEntradaPor1M, m.costoSalidaPor1M)}</span>
                          <span>· {etiquetaEstadoConexion(m.estadoConexion)}</span>
                          {sel && <Check className="size-3.5" style={{ color: "var(--v4-accent)" }} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {modeloActivo.descripcionCorta && (
                  <p className="mt-1.5 px-1 text-[11px] leading-snug" style={{ color: "var(--v4-text-3)" }}>
                    {modeloActivo.descripcionCorta}
                  </p>
                )}
                <div className="v4-hairline mt-2 border-t pt-2">
                  <div className="mb-1.5 flex items-center justify-between text-[11px]" style={{ color: "var(--v4-text-3)" }}>
                    <span>Esfuerzo · {modeloActivo.nombre}</span>
                    <span className="v4-mono text-[10px]">{esfuerzoActivo.valorApi}</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {esfuerzos.map((e) => {
                      const act = e.id === esfuerzoActivo.id;
                      return (
                        <button
                          key={e.id}
                          type="button"
                          data-testid={`v4-esfuerzo-${e.id}`}
                          onClick={() => onSeleccionarModelo(modeloActivo.id, e.id)}
                          className="v4-btn flex-1 rounded-lg border px-2 py-1 text-[11px] font-medium"
                          style={{
                            borderColor: act ? "var(--v4-accent)" : "var(--v4-border)",
                            backgroundColor: act ? "var(--v4-accent-soft)" : "transparent",
                            color: act ? "var(--v4-text)" : "var(--v4-text-2)",
                          }}
                        >
                          {e.etiqueta}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {onToggleComparar && (
                  <div className="v4-hairline mt-2 space-y-1.5 border-t pt-2">
                    <label className="flex cursor-pointer items-center justify-between text-[11.5px]" style={{ color: "var(--v4-text-2)" }}>
                      <span>Comparar 2 modelos en vivo</span>
                      <input
                        type="checkbox"
                        data-testid="v4-toggle-comparar"
                        checked={compararActivo}
                        onChange={onToggleComparar}
                      />
                    </label>
                    {compararActivo && (
                      <select
                        data-testid="v4-selector-modelo-b"
                        aria-label="Segundo modelo para comparar"
                        value={modeloCompararId}
                        onChange={(e) => onSeleccionarModeloComparar?.(e.target.value)}
                        className="v4-hairline w-full rounded-lg border px-2 py-1 text-[11.5px] outline-none"
                        style={{ backgroundColor: "var(--v4-surface-2)", color: "var(--v4-text)" }}
                      >
                        {modelos.filter((m) => m.id !== modeloActivo.id).map((m) => (
                          <option key={m.id} value={m.id}>{m.nombre}</option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
                <div className="v4-hairline mt-2 flex items-center justify-between border-t pt-2">
                  <button
                    type="button"
                    data-testid="v4-menu-abrir-proveedores"
                    onClick={() => { setMenuAbierto(false); onAbrirProveedores(); }}
                    className="inline-flex items-center gap-1.5 text-[11.5px] font-medium"
                    style={{ color: "var(--v4-accent-text)" }}
                  >
                    <KeyRound className="size-3.5" />
                    <span>Conectar claves API…</span>
                  </button>
                  <button type="button" onClick={() => setMenuAbierto(false)} className="text-[11.5px]" style={{ color: "var(--v4-text-3)" }}>
                    Listo
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Control 4: Mic + botón circular Enviar ↑ / Detener ■ */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="v4-btn-mic"
            aria-label={vozAbierta ? "Ocultar voz" : "Dictar por voz"}
            aria-pressed={vozAbierta}
            onClick={() => setVozAbierta((v) => !v)}
            className="v4-btn inline-flex size-8 items-center justify-center rounded-full"
            style={{
              backgroundColor: vozAbierta ? "var(--v4-accent-soft)" : "transparent",
              color: vozAbierta ? "var(--v4-accent-text)" : "var(--v4-text-2)",
            }}
          >
            {vozAbierta ? <MicOff className="size-4" /> : <Mic className="size-4" />}
          </button>

          {generando ? (
            <button
              type="button"
              data-testid="v4-btn-detener"
              aria-label="Detener generación"
              onClick={onDetener}
              className="inline-flex size-8 items-center justify-center rounded-full transition-opacity hover:opacity-90"
              style={{ backgroundColor: "var(--v4-text)", color: "var(--v4-bg)" }}
            >
              <Square className="size-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="v4-btn-enviar"
              aria-label="Enviar mensaje"
              disabled={!puedeEnviar}
              onClick={() => onEnviar()}
              className="inline-flex size-8 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed"
              style={{
                backgroundColor: puedeEnviar ? "var(--v4-accent)" : "var(--v4-surface-2)",
                color: puedeEnviar ? "var(--v4-on-accent)" : "var(--v4-text-3)",
              }}
            >
              <ArrowUp className="size-4" strokeWidth={2.2} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default CompositorV4;
