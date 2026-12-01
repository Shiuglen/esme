// Ronda 29 (`v3.29.0`) — Tarjeta interactiva del Agente SWE Autónomo Multiarchivo.
// Muestra cartografía Rust de dependencias, pruebas ANTES -> DESPUÉS en sandbox aislado,
// diff unificado multiarchivo seguro (0 innerHTML) y apertura 1-clic del Lienzo Vivo per-nonce.
import { CheckCircle2, Cpu, FileDiff, GitPullRequest, Play, ShieldCheck, Sparkles } from "lucide-react";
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
  const [archivoActivoIdx, setArchivoActivoIdx] = useState(0);
  const luz = usarLuzEspecular(
    !pal.esClaro ? "rgba(240, 115, 54, 0.14)" : "rgba(194, 83, 35, 0.09)",
  );

  const parcheActivo = resultado.parches[archivoActivoIdx] ?? resultado.parches[0] ?? null;
  const esRust = resultado.motorRust === "rust-nativo";
  const lineasDiff = parcheActivo ? parcheActivo.diffUnificado.split("\n").slice(0, 48) : [];

  return (
    <section
      data-testid="tarjeta-swe-autonomo"
      aria-label="Agente SWE Autónomo Multiarchivo"
      onPointerMove={luz.onPointerMove}
      onPointerLeave={luz.onPointerLeave}
      style={{
        ...luz.estiloLuz,
        borderRadius: 16,
        border: `1px solid ${pal.lineaFuerte}`,
        backgroundColor: !pal.esClaro ? "rgba(22, 18, 16, 0.90)" : "rgba(255, 253, 249, 0.95)",
        padding: "16px 18px",
        display: "flex",
        flexDirection: "column",
        gap: 14,
        boxShadow: !pal.esClaro
          ? "0 16px 36px -18px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,255,255,0.06)"
          : "0 12px 28px -18px rgba(32,20,10,0.16)",
      }}
    >
      {/* Cabecera */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 10px",
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 650,
              background: !pal.esClaro ? "rgba(240,115,54,0.16)" : "rgba(194,83,35,0.12)",
              color: pal.acento,
              border: `1px solid ${pal.acento}44`,
            }}
          >
            <GitPullRequest size={13} />
            Agente SWE Multiarchivo · {resultado.parches.length} archivo(s)
          </span>
          <span
            data-testid="badge-rust-swe"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "4px 9px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              background: esRust ? `${pal.exito}1c` : pal.fondoActivo,
              color: esRust ? pal.exito : pal.tintaSecundaria,
              border: `1px solid ${esRust ? `${pal.exito}44` : pal.linea}`,
            }}
          >
            <Cpu size={12} />
            {esRust
              ? `Rust ${resultado.modoConexionRust === "daemon-persistente" ? "Daemon" : "Nativo"} · ${resultado.latenciaRustUs} µs`
              : `Respaldo TS · ${resultado.latenciaRustUs} µs`}
          </span>
          <span
            style={{
              padding: "4px 9px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              background: `${pal.exito}1a`,
              color: pal.exito,
              fontFamily: "var(--font-mono)",
            }}
          >
            {resultado.pruebasAntes.pasadas}/{resultado.pruebasAntes.totales} →{" "}
            {resultado.pruebasDespues.pasadas}/{resultado.pruebasDespues.totales} OK
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 11, color: pal.tintaSecundaria, fontFamily: "var(--font-mono)" }}>
            +{resultado.totalAgregadas} / -{resultado.totalEliminadas} · {resultado.duracionTotalMs} ms
          </span>
          {resultado.artefactoInteractivo && onAbrirArtefacto && (
            <button
              type="button"
              data-testid="boton-abrir-artefacto-swe"
              onClick={() => {
                sonarDetent();
                onAbrirArtefacto(resultado.artefactoInteractivo!);
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                borderRadius: 999,
                border: "none",
                background: pal.acento,
                color: "#fff",
                fontSize: 11.5,
                fontWeight: 650,
                cursor: "pointer",
              }}
            >
              <Play size={12} />
              Abrir Explorador SWE en Lienzo Vivo
            </button>
          )}
        </div>
      </div>

      {/* Comparativa ANTES vs DESPUÉS + Radio de impacto Rust */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 10,
        }}
      >
        <div
          style={{
            borderRadius: 12,
            border: `1px solid ${pal.linea}`,
            background: pal.fondoActivo,
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <span style={{ fontSize: 11, color: pal.tintaSecundaria }}>Reproducción inicial (ANTES)</span>
          <strong style={{ fontSize: 13, color: pal.alerta, fontFamily: "var(--font-mono)" }}>
            {resultado.pruebasAntes.pasadas}/{resultado.pruebasAntes.totales} pruebas
          </strong>
          <span style={{ fontSize: 11, color: pal.tintaSecundaria }}>{resultado.pruebasAntes.resumen}</span>
        </div>

        <div
          style={{
            borderRadius: 12,
            border: `1px solid ${pal.exito}44`,
            background: !pal.esClaro ? "rgba(16, 185, 129, 0.08)" : "rgba(16, 185, 129, 0.06)",
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, color: pal.exito }}>
            <CheckCircle2 size={12} />
            Verificación post-parche (DESPUÉS)
          </span>
          <strong style={{ fontSize: 13, color: pal.exito, fontFamily: "var(--font-mono)" }}>
            {resultado.pruebasDespues.pasadas}/{resultado.pruebasDespues.totales} aprobadas · copia efímera
          </strong>
          <span style={{ fontSize: 11, color: pal.tintaSecundaria }}>{resultado.pruebasDespues.resumen}</span>
        </div>

        <div
          style={{
            borderRadius: 12,
            border: `1px solid ${pal.linea}`,
            background: pal.fondoActivo,
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <span style={{ fontSize: 11, color: pal.tintaSecundaria }}>Cartografía AST Rust</span>
          <strong style={{ fontSize: 13, color: pal.tinta, fontFamily: "var(--font-mono)" }}>
            {resultado.grafoImpacto.archivosAnalizados} archivos · {resultado.grafoImpacto.aristasDependencia} enlaces ·{" "}
            {resultado.grafoImpacto.ciclosDetectados} ciclos
          </strong>
          <span style={{ fontSize: 11, color: pal.tintaSecundaria }}>
            Impacto: {resultado.grafoImpacto.archivosImpactados.join(", ") || "aislado"}
          </span>
        </div>
      </div>

      {/* Pestañas por archivo + Diff unificado seguro */}
      {resultado.parches.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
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
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "4px 10px",
                    borderRadius: 999,
                    border: `1px solid ${act ? pal.acento : pal.linea}`,
                    background: act ? `${pal.acento}20` : "transparent",
                    color: act ? pal.acento : pal.tintaSecundaria,
                    fontSize: 11,
                    fontFamily: "var(--font-mono)",
                    cursor: "pointer",
                  }}
                >
                  <FileDiff size={12} />
                  <span>{p.ruta}</span>
                  <span style={{ color: pal.exito }}>+{p.lineasAgregadas}</span>
                  <span style={{ color: pal.alerta }}>-{p.lineasEliminadas}</span>
                </button>
              );
            })}
          </div>

          {parcheActivo && (
            <div
              style={{
                borderRadius: 10,
                border: `1px solid ${pal.linea}`,
                background: !pal.esClaro ? "rgba(10, 8, 7, 0.92)" : "#f8f4ee",
                padding: "10px 12px",
                fontFamily: "var(--font-mono)",
                fontSize: 11.5,
                lineHeight: 1.5,
                overflowX: "auto",
                maxHeight: 220,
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
                        ? "rgba(16,185,129,0.10)"
                        : esMenos
                          ? "rgba(239,68,68,0.10)"
                          : "transparent",
                      paddingInline: 4,
                    }}
                  >
                    {ln}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Pie con sello de seguridad y regla ACE */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
          paddingTop: 6,
          borderTop: `1px solid ${pal.linea}`,
          fontSize: 11,
          color: pal.tintaSecundaria,
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <ShieldCheck size={12} color={resultado.auditoriaSeguridad.seguro ? pal.exito : pal.alerta} />
          {resultado.auditoriaSeguridad.seguro ? "Auditoría Rust limpia · 0 GPU local" : "Alerta de seguridad"}
          {resultado.reglaAceCurada && (
            <>
              <span>·</span>
              <Sparkles size={12} color={pal.acento} />
              <span>{resultado.reglaAceCurada}</span>
            </>
          )}
        </span>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 10.5 }}>
          Manifiesto SHA-256 {resultado.manifiestoSha256.slice(0, 14)}…
        </span>
      </div>
    </section>
  );
}

export default TarjetaSweAutonomo;
