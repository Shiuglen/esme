// Ronda 30 (`v3.30.0`) — Hoja editorial arquitectónica del Agente SWE Autónomo Multiarchivo.
// Estética Linear × Raycast × Overmind: cero tarjetas anidadas, divisores hairline 1px,
// pestañas segmentadas (Diff verificado | Impacto AST | Resumen) y apertura 1-clic al Lienzo Per-Nonce.
import { ArrowUpRight, CheckCircle2, Cpu, FileDiff, GitPullRequest, ShieldCheck, Sparkles } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { sonarDetent } from "../acustica-tactil";
import { usarLuzEspecular } from "../fisica-tactil";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface ArchivoParcheSweUi {
  readonly ruta: string;
  readonly lineasAgregadas: number;
  readonly lineasEliminadas: number;
  readonly sha256Antes: string;
  readonly sha256Despues: string;
  readonly diffUnificado: string;
}

export interface ArtefactoSweUi {
  readonly id?: string;
  readonly tipo: string;
  readonly titulo: string;
  readonly html: string;
  readonly sha256: string;
  readonly cspEstricta: boolean;
  readonly vistaUrl?: string;
  readonly veredictoDominio?: string;
}

export interface RespuestaSweAutonomoUi {
  readonly ok: boolean;
  readonly version: string;
  readonly tarea: string;
  readonly lenguaje: string;
  readonly motorRust: "rust-nativo" | "ts-respaldo";
  readonly modoConexionRust?: "daemon-persistente" | "one-shot" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly duracionTotalMs: number;
  readonly sinGpuLocal: boolean;
  readonly copiaEfimeraAislada: boolean;
  readonly pruebasAntes: { readonly pasadas: number; readonly totales: number; readonly resumen: string };
  readonly pruebasDespues: { readonly pasadas: number; readonly totales: number; readonly resumen: string };
  readonly grafoImpacto: {
    readonly archivosAnalizados: number;
    readonly aristasDependencia: number;
    readonly ciclosDetectados: number;
    readonly archivosImpactados: readonly string[];
  };
  readonly parches: readonly ArchivoParcheSweUi[];
  readonly totalAgregadas: number;
  readonly totalEliminadas: number;
  readonly auditoriaSeguridad: { readonly seguro: boolean; readonly hallazgosCount: number };
  readonly reglaAceCurada?: string | null;
  readonly manifiestoSha256: string;
  readonly artefactoInteractivo?: ArtefactoSweUi | null;
  readonly error?: string;
}

export interface PropsTarjetaSweAutonomo {
  readonly resultado: RespuestaSweAutonomoUi;
  readonly pal: PaletaMundoEstudio;
  readonly onAbrirArtefacto?: (art: ArtefactoSweUi) => void;
}

export function TarjetaSweAutonomo({
  resultado,
  pal,
  onAbrirArtefacto,
}: PropsTarjetaSweAutonomo): React.JSX.Element {
  const [vista, setVista] = useState<"diff" | "impacto" | "resumen">("diff");
  const [archivoActivoIdx, setArchivoActivoIdx] = useState(0);
  const luz = usarLuzEspecular(
    !pal.esClaro ? "rgba(240, 115, 54, 0.10)" : "rgba(194, 83, 35, 0.06)",
  );

  const parcheActivo = resultado.parches[archivoActivoIdx] ?? resultado.parches[0] ?? null;
  const esRust = resultado.motorRust === "rust-nativo";
  const lineasDiff = parcheActivo ? parcheActivo.diffUnificado.split("\n").slice(0, 56) : [];

  return (
    <section
      data-testid="tarjeta-swe-autonomo"
      aria-label="Agente SWE Autónomo Multiarchivo"
      className="esme-hoja-editorial"
      onPointerMove={luz.onPointerMove}
      onPointerLeave={luz.onPointerLeave}
      style={luz.estiloLuz}
    >
      {/* 1. Cabecera editorial limpia (sin cajas anidadas) */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
        style={{ borderBottom: `1px solid ${pal.linea}` }}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <GitPullRequest size={15} color={pal.acento} />
            <h3 className="esme-titular text-[16px] font-semibold" style={{ color: pal.tinta }}>
              Parche verificado · {resultado.pruebasAntes.pasadas}/{resultado.pruebasAntes.totales} →{" "}
              <span style={{ color: pal.exito }}>
                {resultado.pruebasDespues.pasadas}/{resultado.pruebasDespues.totales} aprobadas
              </span>
            </h3>
          </div>
          <div
            className="esme-mono-dato flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]"
            style={{ color: pal.tintaSuave }}
          >
            <span data-testid="badge-rust-swe" className="inline-flex items-center gap-1" style={{ color: esRust ? pal.exito : pal.tintaSuave }}>
              <Cpu size={11.5} />
              {esRust
                ? `Rust ${resultado.modoConexionRust === "daemon-persistente" ? "Daemon" : "Nativo"} · ${resultado.latenciaRustUs} µs`
                : `Respaldo TS · ${resultado.latenciaRustUs} µs`}
            </span>
            <span>·</span>
            <span>{resultado.parches.length} archivo(s)</span>
            <span>·</span>
            <span>
              <span style={{ color: pal.exito }}>+{resultado.totalAgregadas}</span> /{" "}
              <span style={{ color: pal.alerta }}>-{resultado.totalEliminadas}</span>
            </span>
            <span>·</span>
            <span>{resultado.duracionTotalMs} ms</span>
            <span>·</span>
            <span>0 GPU local</span>
          </div>
        </div>

        {resultado.artefactoInteractivo && onAbrirArtefacto && (
          <button
            type="button"
            data-testid="boton-abrir-artefacto-swe"
            onClick={() => {
              sonarDetent();
              onAbrirArtefacto(resultado.artefactoInteractivo!);
            }}
            className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold"
            style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
          >
            <span>Abrir Explorador SWE</span>
            <ArrowUpRight size={13.5} />
          </button>
        )}
      </div>

      {/* 2. Barra de pestañas segmentadas + archivos (hairline, 0 bordes pesados) */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5"
        style={{ borderBottom: `1px solid ${pal.linea}` }}
      >
        <div className="inline-flex items-center gap-1" role="tablist" aria-label="Vistas SWE">
          {(
            [
              ["diff", "Diff verificado"],
              ["impacto", `Impacto AST (${resultado.grafoImpacto.archivosAnalizados})`],
              ["resumen", "Antes / Después"],
            ] as const
          ).map(([id, label]) => {
            const act = vista === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={act}
                onClick={() => {
                  sonarDetent();
                  setVista(id);
                }}
                className="rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors"
                style={{
                  backgroundColor: act ? pal.fondoActivo : "transparent",
                  color: act ? pal.tinta : pal.tintaSuave,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {vista === "diff" && resultado.parches.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {resultado.parches.map((p, idx) => {
              const act = idx === archivoActivoIdx;
              return (
                <button
                  key={p.ruta}
                  type="button"
                  onClick={() => {
                    sonarDetent();
                    setArchivoActivoIdx(idx);
                  }}
                  className="esme-mono-dato inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] transition-colors"
                  style={{
                    backgroundColor: act ? pal.acentoSuave : "transparent",
                    color: act ? pal.acentoTexto : pal.tintaSuave,
                  }}
                >
                  <FileDiff size={11.5} />
                  <span>{p.ruta}</span>
                  <span style={{ color: pal.exito }}>+{p.lineasAgregadas}</span>
                  <span style={{ color: pal.alerta }}>-{p.lineasEliminadas}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Contenido principal limpio sin cajas anidadas */}
      {vista === "diff" && parcheActivo && (
        <div
          className="esme-mono-dato overflow-x-auto px-5 py-3.5 text-[11.5px] leading-[1.58]"
          style={{
            backgroundColor: !pal.esClaro ? "rgba(10, 8, 7, 0.56)" : "rgba(246, 244, 239, 0.72)",
            maxHeight: 245,
          }}
        >
          {lineasDiff.map((ln, i) => {
            const esMas = ln.startsWith("+") && !ln.startsWith("+++");
            const esMenos = ln.startsWith("-") && !ln.startsWith("---");
            const esHunk = ln.startsWith("@@");
            return (
              <div
                key={`${parcheActivo.ruta}-${i}`}
                style={{
                  whiteSpace: "pre",
                  color: esMas
                    ? pal.exito
                    : esMenos
                      ? pal.alerta
                      : esHunk
                        ? pal.acento
                        : pal.tintaSecundaria,
                  backgroundColor: esMas
                    ? "rgba(91, 201, 143, 0.09)"
                    : esMenos
                      ? "rgba(244, 123, 106, 0.09)"
                      : "transparent",
                  paddingInline: 6,
                }}
              >
                {ln}
              </div>
            );
          })}
        </div>
      )}

      {vista === "impacto" && (
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-3">
          <div>
            <p className="text-[11px]" style={{ color: pal.tintaSuave }}>Archivos analizados</p>
            <p className="esme-mono-dato mt-1 text-[20px] font-semibold" style={{ color: pal.tinta }}>
              {resultado.grafoImpacto.archivosAnalizados}
            </p>
          </div>
          <div>
            <p className="text-[11px]" style={{ color: pal.tintaSuave }}>Enlaces · Ciclos Tarjan</p>
            <p className="esme-mono-dato mt-1 text-[20px] font-semibold" style={{ color: pal.tinta }}>
              {resultado.grafoImpacto.aristasDependencia} ·{" "}
              <span style={{ color: resultado.grafoImpacto.ciclosDetectados === 0 ? pal.exito : pal.aviso }}>
                {resultado.grafoImpacto.ciclosDetectados}
              </span>
            </p>
          </div>
          <div>
            <p className="text-[11px]" style={{ color: pal.tintaSuave }}>Radio de impacto</p>
            <p className="esme-mono-dato mt-1 text-[12px]" style={{ color: pal.tintaSecundaria }}>
              {resultado.grafoImpacto.archivosImpactados.join(" → ") || "aislado"}
            </p>
          </div>
        </div>
      )}

      {vista === "resumen" && (
        <div className="grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0" style={{ borderColor: pal.linea }}>
          <div className="space-y-1 px-5 py-4">
            <p className="text-[11px] font-medium" style={{ color: pal.alerta }}>
              Reproducción inicial · {resultado.pruebasAntes.pasadas}/{resultado.pruebasAntes.totales}
            </p>
            <p className="esme-mono-dato text-[12px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
              {resultado.pruebasAntes.resumen}
            </p>
          </div>
          <div className="space-y-1 px-5 py-4" style={{ borderColor: pal.linea }}>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium" style={{ color: pal.exito }}>
              <CheckCircle2 size={12} />
              Post-parche en copia efímera · {resultado.pruebasDespues.pasadas}/{resultado.pruebasDespues.totales}
            </p>
            <p className="esme-mono-dato text-[12px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
              {resultado.pruebasDespues.resumen}
            </p>
          </div>
        </div>
      )}

      {/* 4. Pie arquitectónico con sello SHA-256 + regla ACE */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-[11px]"
        style={{ borderTop: `1px solid ${pal.linea}`, color: pal.tintaSuave }}
      >
        <span className="inline-flex items-center gap-2">
          <ShieldCheck size={12.5} color={resultado.auditoriaSeguridad.seguro ? pal.exito : pal.alerta} />
          <span>{resultado.auditoriaSeguridad.seguro ? "Auditoría Rust limpia · copia efímera" : "Alerta de seguridad"}</span>
          {resultado.reglaAceCurada && (
            <span className="hidden items-center gap-1 md:inline-flex">
              <span>·</span>
              <Sparkles size={11.5} color={pal.acento} />
              <span className="max-w-[44ch] truncate">{resultado.reglaAceCurada}</span>
            </span>
          )}
        </span>
        <span className="esme-mono-dato text-[10.5px]">
          SHA-256 {resultado.manifiestoSha256.slice(0, 14)}…
        </span>
      </div>
    </section>
  );
}

export default TarjetaSweAutonomo;
