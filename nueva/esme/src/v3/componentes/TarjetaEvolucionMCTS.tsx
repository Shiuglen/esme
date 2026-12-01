// Ronda 28 (`v3.28.0`) — Tarjeta interactiva AlphaEvolve + MCTS sobre Núcleo Nativo Rust.
// Visualiza progresión generacional Gen 0 -> Gen N, frontera Pareto, puntajes UCB1,
// microsegundos reales en sandbox y botón directo al Lienzo Vivo per-nonce.
import { Cpu, GitBranch, Play, ShieldCheck, Sparkles, Trophy, Zap } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import { sonarDetent } from "../acustica-tactil";
import { usarLuzEspecular } from "../fisica-tactil";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface CandidatoEvolucionMctsUi {
  readonly id: string;
  readonly padreId: string;
  readonly generacion: number;
  readonly estrategia: string;
  readonly lenguaje: string;
  readonly pruebasPasadas: number;
  readonly pruebasTotales: number;
  readonly puntuacionFitness: number;
  readonly ucb1: number;
  readonly enFronteraPareto: boolean;
  readonly dominado: boolean;
  readonly latenciaSandboxMs: number;
  readonly mutacionAplicada?: string;
  readonly errorDetectado?: string;
}

export interface ResumenGeneracionMctsUi {
  readonly generacion: number;
  readonly mejorFitness: number;
  readonly fitnessPromedio: number;
  readonly candidatosEvaluados: number;
  readonly ganadorId: string;
}

export interface ArtefactoInteractivoMctsUi {
  readonly id?: string;
  readonly tipo: string;
  readonly titulo: string;
  readonly html: string;
  readonly sha256: string;
  readonly cspEstricta: boolean;
  readonly vistaUrl?: string;
}

export interface RespuestaEvolucionMctsUi {
  readonly ok: boolean;
  readonly version: string;
  readonly pregunta: string;
  readonly dominio: string;
  readonly motorSeleccion: "rust-nativo" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly duracionTotalMs: number;
  readonly generacionesEjecutadas: number;
  readonly historialGeneraciones: readonly ResumenGeneracionMctsUi[];
  readonly candidatos: readonly CandidatoEvolucionMctsUi[];
  readonly ganador: {
    readonly id: string;
    readonly generacion: number;
    readonly estrategia: string;
    readonly lenguaje: string;
    readonly puntuacionFitness: number;
    readonly pruebasPasadas: number;
    readonly pruebasTotales: number;
    readonly codigoVerificado: string;
    readonly salidaVerificada: string;
  };
  readonly auditoriaRust: {
    readonly seguro: boolean;
    readonly hallazgosCount: number;
    readonly entropiaMaxima: number;
  };
  readonly mejoraNetoPts: number;
  readonly costeUsd: number;
  readonly reglaAceCurada?: string | null;
  readonly reciboSha256: string;
  readonly artefactoInteractivo?: ArtefactoInteractivoMctsUi | null;
}

export interface PropsTarjetaEvolucionMCTS {
  readonly resultado: RespuestaEvolucionMctsUi;
  readonly pal: PaletaMundoEstudio;
  readonly onAbrirArtefacto?: (artefacto: ArtefactoInteractivoMctsUi) => void;
}

export function TarjetaEvolucionMCTS({
  resultado,
  pal,
  onAbrirArtefacto,
}: PropsTarjetaEvolucionMCTS): React.JSX.Element {
  const [genActiva, setGenActiva] = useState<number | "todas">("todas");
  const [verCodigo, setVerCodigo] = useState(false);
  const luz = usarLuzEspecular(
    !pal.esClaro ? "rgba(240, 115, 54, 0.14)" : "rgba(194, 83, 35, 0.10)",
  );

  const candidatosVisibles = useMemo(() => {
    const lista =
      genActiva === "todas"
        ? resultado.candidatos
        : resultado.candidatos.filter((c) => c.generacion === genActiva);
    return [...lista].sort((a, b) => b.puntuacionFitness - a.puntuacionFitness);
  }, [resultado.candidatos, genActiva]);

  const puntosCurva = useMemo(() => {
    const hist = resultado.historialGeneraciones;
    if (hist.length === 0) return "";
    const w = 280;
    const h = 68;
    const padX = 28;
    const padY = 12;
    return hist
      .map((g, idx) => {
        const x =
          hist.length === 1
            ? w / 2
            : padX + (idx / (hist.length - 1)) * (w - padX * 2);
        const y = h - padY - (Math.max(0, Math.min(100, g.mejorFitness)) / 100) * (h - padY * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [resultado.historialGeneraciones]);

  const esRust = resultado.motorSeleccion === "rust-nativo";

  return (
    <section
      data-testid="tarjeta-evolucion-mcts"
      aria-label="Evolución AlphaEvolve MCTS"
      onPointerMove={luz.onPointerMove}
      onPointerLeave={luz.onPointerLeave}
      style={{
        ...luz.estiloLuz,
        borderRadius: 16,
        border: `1px solid ${pal.lineaFuerte}`,
        backgroundColor: !pal.esClaro ? "rgba(22, 18, 16, 0.88)" : "rgba(255, 253, 249, 0.94)",
        padding: "16px 18px",
        display: "flex",
        flexDirection: "column",
        gap: 14,
        boxShadow: !pal.esClaro
          ? "0 16px 36px -18px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,255,255,0.06)"
          : "0 12px 28px -18px rgba(32,20,10,0.16)",
      }}
    >
      {/* Cabecera de telemetría real Rust + AlphaEvolve */}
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
            <GitBranch size={13} />
            AlphaEvolve MCTS · {resultado.generacionesEjecutadas} gen
          </span>
          <span
            data-testid="badge-motor-rust-mcts"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "4px 9px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              background: esRust
                ? !pal.esClaro
                  ? "rgba(52, 211, 153, 0.14)"
                  : "rgba(16, 185, 129, 0.12)"
                : pal.fondoActivo,
              color: esRust ? pal.exito : pal.tintaSecundaria,
              border: `1px solid ${esRust ? `${pal.exito}44` : pal.linea}`,
            }}
          >
            <Cpu size={12} />
            {esRust
              ? `Núcleo Rust · ${resultado.latenciaRustUs} µs`
              : `Respaldo TS · ${resultado.latenciaRustUs} µs`}
          </span>
          {resultado.mejoraNetoPts > 0 && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 8px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 600,
                background: `${pal.exito}1a`,
                color: pal.exito,
              }}
            >
              <Zap size={11} />+{resultado.mejoraNetoPts} pts Gen 0→{resultado.ganador.generacion}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 11, color: pal.tintaSecundaria, fontFamily: "var(--font-mono)" }}>
            ${resultado.costeUsd.toFixed(2)} · {resultado.duracionTotalMs} ms
          </span>
          {resultado.artefactoInteractivo && onAbrirArtefacto && (
            <button
              type="button"
              data-testid="boton-abrir-artefacto-mcts"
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
              Abrir Simulador en Lienzo Vivo
            </button>
          )}
        </div>
      </div>

      {/* Curva de fitness generacional + ganador */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(220px, 1fr) minmax(240px, 1.35fr)",
          gap: 12,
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
            justifyContent: "space-between",
            gap: 6,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 11,
              color: pal.tintaSecundaria,
            }}
          >
            <span>Curva de convergencia Pareto</span>
            <strong style={{ color: pal.exito }}>
              {resultado.ganador.puntuacionFitness}/100
            </strong>
          </div>
          <svg
            viewBox="0 0 280 68"
            width="100%"
            height="68"
            role="img"
            aria-label="Curva de aptitud por generación"
          >
            <line
              x1="16"
              y1="58"
              x2="264"
              y2="58"
              stroke={pal.lineaFuerte}
              strokeWidth="1"
            />
            {puntosCurva && (
              <polyline
                fill="none"
                stroke={pal.acento}
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={puntosCurva}
              />
            )}
            {resultado.historialGeneraciones.map((g, idx, arr) => {
              const x = arr.length === 1 ? 140 : 28 + (idx / (arr.length - 1)) * 224;
              const y = 56 - (Math.max(0, Math.min(100, g.mejorFitness)) / 100) * 44;
              return (
                <g key={g.generacion}>
                  <circle cx={x} cy={y} r="4.2" fill={pal.exito} stroke={pal.fondoApp} strokeWidth="1.5" />
                  <text
                    x={x}
                    y={Math.max(11, y - 8)}
                    textAnchor="middle"
                    fontSize="9.5"
                    fill={pal.tinta}
                    fontFamily="var(--font-mono)"
                  >
                    G{g.generacion}:{g.mejorFitness}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div
          style={{
            borderRadius: 12,
            border: `1px solid ${pal.exito}44`,
            background: !pal.esClaro ? "rgba(16, 185, 129, 0.08)" : "rgba(16, 185, 129, 0.06)",
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 650, color: pal.tinta }}>
              <Trophy size={13} color={pal.exito} />
              Ganador Gen {resultado.ganador.generacion}: {resultado.ganador.estrategia}
            </span>
            <span style={{ fontSize: 11, fontFamily: "var(--font-mono)", color: pal.exito }}>
              {resultado.ganador.pruebasPasadas}/{resultado.ganador.pruebasTotales} tests · {resultado.ganador.lenguaje}
            </span>
          </div>
          <p
            style={{
              margin: 0,
              fontSize: 11.5,
              color: pal.tintaSecundaria,
              lineHeight: 1.45,
              fontFamily: "var(--font-mono)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
            }}
          >
            {resultado.ganador.salidaVerificada}
          </p>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: "auto" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 10.5, color: pal.tintaSecundaria }}>
              <ShieldCheck size={12} color={resultado.auditoriaRust.seguro ? pal.exito : pal.alerta} />
              Auditoría Rust: {resultado.auditoriaRust.seguro ? "Limpio" : `${resultado.auditoriaRust.hallazgosCount} alertas`} · H={resultado.auditoriaRust.entropiaMaxima.toFixed(2)}
            </span>
            <button
              type="button"
              onClick={() => {
                sonarDetent();
                setVerCodigo((v) => !v);
              }}
              style={{
                border: `1px solid ${pal.linea}`,
                background: "transparent",
                color: pal.tinta,
                fontSize: 11,
                borderRadius: 8,
                padding: "3px 8px",
                cursor: "pointer",
              }}
            >
              {verCodigo ? "Ocultar código" : "Ver código verificado"}
            </button>
          </div>
        </div>
      </div>

      {/* Filtros por generación + tabla compacta de ramas MCTS */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => {
            sonarDetent();
            setGenActiva("todas");
          }}
          style={{
            padding: "3px 9px",
            borderRadius: 999,
            border: `1px solid ${genActiva === "todas" ? pal.acento : pal.linea}`,
            background: genActiva === "todas" ? `${pal.acento}22` : "transparent",
            color: genActiva === "todas" ? pal.acento : pal.tintaSecundaria,
            fontSize: 11,
            cursor: "pointer",
          }}
        >
          Todas ({resultado.candidatos.length})
        </button>
        {resultado.historialGeneraciones.map((g) => (
          <button
            key={g.generacion}
            type="button"
            onClick={() => {
              sonarDetent();
              setGenActiva(g.generacion);
            }}
            style={{
              padding: "3px 9px",
              borderRadius: 999,
              border: `1px solid ${genActiva === g.generacion ? pal.acento : pal.linea}`,
              background: genActiva === g.generacion ? `${pal.acento}22` : "transparent",
              color: genActiva === g.generacion ? pal.acento : pal.tintaSecundaria,
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            Gen {g.generacion} · máx {g.mejorFitness}
          </button>
        ))}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 8,
        }}
      >
        {candidatosVisibles.slice(0, 6).map((c) => {
          const esGanador = c.id === resultado.ganador.id;
          return (
            <div
              key={c.id}
              style={{
                borderRadius: 10,
                border: `1px solid ${esGanador ? `${pal.exito}66` : pal.linea}`,
                background: pal.fondoActivo,
                padding: "9px 11px",
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: pal.tinta }}>
                  G{c.generacion} · {c.estrategia}
                </span>
                <span
                  style={{
                    fontSize: 10.5,
                    fontFamily: "var(--font-mono)",
                    color: c.puntuacionFitness >= 90 ? pal.exito : pal.aviso,
                    fontWeight: 700,
                  }}
                >
                  {c.puntuacionFitness}/100
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, fontSize: 10.5, color: pal.tintaSecundaria, fontFamily: "var(--font-mono)" }}>
                <span>UCB1 {c.ucb1.toFixed(2)}</span>
                <span>{c.pruebasPasadas}/{c.pruebasTotales} ok</span>
                <span>{c.latenciaSandboxMs} ms</span>
                {c.enFronteraPareto && <span style={{ color: pal.acento }}>Pareto</span>}
              </div>
              {c.mutacionAplicada && (
                <span style={{ fontSize: 10.5, color: pal.tintaSecundaria }}>
                  Mutación: {c.mutacionAplicada}
                </span>
              )}
              {c.errorDetectado && c.pruebasPasadas < c.pruebasTotales && (
                <span style={{ fontSize: 10.5, color: pal.alerta }}>
                  Fallo podado: {c.errorDetectado}
                </span>
              )}
              {c.errorDetectado && c.pruebasPasadas >= c.pruebasTotales && (
                <span style={{ fontSize: 10.5, color: pal.exito }}>
                  Verificado: {c.errorDetectado}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {verCodigo && (
        <pre
          style={{
            margin: 0,
            padding: "10px 12px",
            borderRadius: 10,
            border: `1px solid ${pal.linea}`,
            background: !pal.esClaro ? "rgba(8, 7, 6, 0.9)" : "#f6f2eb",
            color: pal.tinta,
            fontSize: 11.5,
            fontFamily: "var(--font-mono)",
            overflowX: "auto",
            maxHeight: 240,
          }}
        >
          {resultado.ganador.codigoVerificado}
        </pre>
      )}

      {/* Pie con regla ACE curada + sello criptográfico SHA-256 */}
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
          <Sparkles size={12} color={pal.acento} />
          {resultado.reglaAceCurada
            ? `Regla ACE curada en SQLite WAL: ${resultado.reglaAceCurada}`
            : "Linaje evolutivo sellado en memoria cognitiva"}
        </span>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 10.5 }}>
          SHA-256 {resultado.reciboSha256.slice(0, 14)}…
        </span>
      </div>
    </section>
  );
}

export default TarjetaEvolucionMCTS;
