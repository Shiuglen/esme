// Ronda 31 (v3.31.0) — Isla Dinámica Viva de Esme (inspirada en muesca agéntica Agently / Linear / Raycast).
// Material System v4: cristal obsidiana ahumado, reflejo especular 1px, 0 animaciones infinitas en reposo.
import {
  ChevronDown,
  Cloud,
  Command as CommandIcon,
  Cpu,
  GitBranch,
  Layers,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import { sonarDetent } from "../acustica-tactil";
import type { PaletaMundoEstudio, SuperficieV3 } from "../paleta-estudio";

export interface PropsIslaDinamicaEsme {
  readonly pal: PaletaMundoEstudio;
  readonly trabajando: boolean;
  readonly estadoTexto: string;
  readonly superficie: SuperficieV3;
  readonly modoConexion: "vivo" | "demo";
  readonly leyCorta: string;
  readonly estopActivo: boolean;
  readonly latenciaRustUs?: number;
  readonly capacidadesRust?: number;
  readonly llavesNubeActivas?: number;
  readonly totalCasasNube?: number;
  readonly compacta?: boolean;
  readonly onAbrirPaleta: () => void;
  readonly onIrASuperficie: (s: SuperficieV3) => void;
}

export function IslaDinamicaEsme({
  pal,
  trabajando,
  estadoTexto,
  superficie,
  modoConexion,
  leyCorta,
  estopActivo,
  latenciaRustUs = 5,
  capacidadesRust = 14,
  llavesNubeActivas = 0,
  totalCasasNube = 5,
  compacta = false,
  onAbrirPaleta,
  onIrASuperficie,
}: PropsIslaDinamicaEsme): React.JSX.Element {
  const [expandida, setExpandida] = useState(false);

  const colorPulso = estopActivo
    ? pal.alerta
    : trabajando
      ? pal.acento
      : modoConexion === "vivo"
        ? pal.exito
        : pal.tintaSuave;

  const etiquetaCompacta = estopActivo
    ? "E-STOP · Ley Directa"
    : trabajando
      ? estadoTexto
      : compacta
        ? `Rust ${latenciaRustUs} µs · ${capacidadesRust} cap.`
        : `Rust ${latenciaRustUs} µs · ${capacidadesRust} cap. · 0 GPU`;

  return (
    <div
      data-testid="isla-dinamica-esme"
      data-expandida={expandida ? "true" : "false"}
      data-trabajando={trabajando ? "true" : "false"}
      className="relative hidden md:flex md:flex-col md:items-center"
    >
      <button
        type="button"
        data-testid="isla-dinamica-toggle"
        aria-expanded={expandida}
        aria-label="Estado vivo de Esme en Isla Dinámica"
        onClick={() => {
          sonarDetent();
          setExpandida((v) => !v);
        }}
        className="inline-flex h-8 items-center gap-2 rounded-full border px-3.5 text-[11.5px] font-medium backdrop-blur-xl transition-colors hover:opacity-95"
        style={{
          backgroundColor: pal.esClaro
            ? "rgba(255, 255, 255, 0.86)"
            : "rgba(18, 14, 12, 0.84)",
          borderColor: expandida
            ? `${pal.acento}66`
            : pal.esClaro
              ? pal.lineaFuerte
              : "rgba(255, 240, 228, 0.12)",
          color: pal.tinta,
          boxShadow: pal.esClaro
            ? "inset 0 1px 0 rgba(255,255,255,0.95), 0 8px 24px rgba(15,23,42,0.08)"
            : "inset 0 1px 0 rgba(255,236,220,0.10), 0 12px 32px rgba(0,0,0,0.52)",
        }}
      >
        <span
          className="size-2 shrink-0 rounded-full"
          style={{
            backgroundColor: colorPulso,
            boxShadow: trabajando || estopActivo ? `0 0 8px ${colorPulso}` : "none",
          }}
        />
        <span className="esme-tabular max-w-[260px] truncate font-mono text-[11px]">
          {etiquetaCompacta}
        </span>
        <ChevronDown
          className={`size-3 shrink-0 transition-transform ${expandida ? "rotate-180" : ""}`}
          style={{ color: pal.tintaSuave }}
        />
      </button>

      {expandida && (
        <div
          data-testid="isla-dinamica-popover"
          role="region"
          aria-label="Telemetría y acciones rápidas de la Isla Dinámica"
          className="esme-hoja-editorial top-10 left-1/2 z-40 w-[348px] -translate-x-1/2 rounded-2xl backdrop-blur-2xl"
          style={{
            position: "absolute",
            backgroundColor: pal.esClaro
              ? "rgba(255, 255, 255, 0.985)"
              : "rgba(18, 15, 13, 0.985)",
          }}
        >
          {/* Telemetría compacta 3 celdas sin cajas anidadas */}
          <div
            className="grid grid-cols-3 divide-x border-b text-left"
            style={{ borderColor: pal.linea }}
          >
            <div className="px-3.5 py-2.5" style={{ borderColor: pal.linea }}>
              <span className="inline-flex items-center gap-1 text-[10px]" style={{ color: pal.tintaSuave }}>
                <Cpu className="size-3" style={{ color: pal.exito }} />
                Rust
              </span>
              <p className="esme-tabular mt-0.5 font-mono text-[12px] font-semibold" style={{ color: pal.tinta }}>
                {latenciaRustUs} µs · {capacidadesRust}
              </p>
            </div>
            <div className="px-3.5 py-2.5" style={{ borderColor: pal.linea }}>
              <span className="inline-flex items-center gap-1 text-[10px]" style={{ color: pal.tintaSuave }}>
                <Cloud className="size-3" style={{ color: pal.acento }} />
                Nube
              </span>
              <p className="esme-tabular mt-0.5 font-mono text-[12px] font-semibold" style={{ color: pal.tinta }}>
                {llavesNubeActivas}/{totalCasasNube} · 0 GPU
              </p>
            </div>
            <div className="px-3.5 py-2.5" style={{ borderColor: pal.linea }}>
              <span className="inline-flex items-center gap-1 text-[10px]" style={{ color: pal.tintaSuave }}>
                <ShieldCheck className="size-3" style={{ color: estopActivo ? pal.alerta : pal.exito }} />
                Ley
              </span>
              <p className="mt-0.5 truncate font-mono text-[12px] font-semibold" style={{ color: pal.tinta }}>
                {estopActivo ? "Directa" : leyCorta}
              </p>
            </div>
          </div>

          {/* Estado actual y atajos directos */}
          <div className="space-y-2 px-3.5 py-3">
            <div className="flex items-center justify-between text-[11px]" style={{ color: pal.tintaSuave }}>
              <span className="truncate">Superficie: <strong style={{ color: pal.tinta }}>{superficie}</strong></span>
              <span className="font-mono text-[10.5px]" style={{ color: pal.exito }}>0 ciclos AST</span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                data-testid="isla-accion-paleta"
                onClick={() => {
                  sonarDetent();
                  setExpandida(false);
                  onAbrirPaleta();
                }}
                className="flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:opacity-90"
                style={{ borderColor: pal.linea, color: pal.tinta }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <CommandIcon className="size-3.5" style={{ color: pal.acento }} />
                  Paleta Viva
                </span>
                <kbd className="esme-tecla-fisica text-[9.5px]">⌘K</kbd>
              </button>

              <button
                type="button"
                data-testid="isla-accion-dag"
                onClick={() => {
                  sonarDetent();
                  setExpandida(false);
                  onIrASuperficie("enjambre");
                }}
                className="flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:opacity-90"
                style={{ borderColor: pal.linea, color: pal.tinta }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <GitBranch className="size-3.5" style={{ color: pal.exito }} />
                  DAG Paralelo
                </span>
                <kbd className="esme-tecla-fisica text-[9.5px]">⌥0</kbd>
              </button>

              <button
                type="button"
                data-testid="isla-accion-mesa"
                onClick={() => {
                  sonarDetent();
                  setExpandida(false);
                  onIrASuperficie("mesa");
                }}
                className="flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:opacity-90"
                style={{ borderColor: pal.linea, color: pal.tinta }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="size-3.5" style={{ color: pal.acento }} />
                  Bench 24/24
                </span>
                <kbd className="esme-tecla-fisica text-[9.5px]">⌥M</kbd>
              </button>

              <button
                type="button"
                data-testid="isla-accion-mente"
                onClick={() => {
                  sonarDetent();
                  setExpandida(false);
                  onIrASuperficie("mente");
                }}
                className="flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:opacity-90"
                style={{ borderColor: pal.linea, color: pal.tinta }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="size-3.5" style={{ color: pal.tintaSecundaria }} />
                  Mente Viva
                </span>
                <kbd className="esme-tecla-fisica text-[9.5px]">⌥3</kbd>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default IslaDinamicaEsme;
