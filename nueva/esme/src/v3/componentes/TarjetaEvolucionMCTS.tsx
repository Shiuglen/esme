// Ronda 30 (`v3.30.0`) — Hoja editorial arquitectónica AlphaEvolve + MCTS sobre Núcleo Nativo Rust.
// Cero tarjetas anidadas: curva Pareto flush, filas hairline de ramas UCB1 y apertura 1-clic al Lienzo Per-Nonce.
import { ArrowUpRight, Cpu, GitBranch, ShieldCheck, Sparkles, Trophy } from "lucide-react";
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
  const [vista, setVista] = useState<"ramas" | "codigo">("ramas");
  const [genActiva, setGenActiva] = useState<number | "todas">("todas");
  const luz = usarLuzEspecular(
    !pal.esClaro ? "rgba(240, 115, 54, 0.10)" : "rgba(194, 83, 35, 0.06)",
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
    return hist
      .map((g, idx) => {
        const x = hist.length === 1 ? 140 : 28 + (idx / (hist.length - 1)) * 224;
        const y = 56 - (Math.max(0, Math.min(100, g.mejorFitness)) / 100) * 44;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [resultado.historialGeneraciones]);

  const esRust = resultado.motorSeleccion === "rust-nativo";

  return (
    <section
      data-testid="tarjeta-evolucion-mcts"
      aria-label="Evolución AlphaEvolve MCTS"
      className="esme-hoja-editorial"
      onPointerMove={luz.onPointerMove}
      onPointerLeave={luz.onPointerLeave}
      style={luz.estiloLuz}
    >
      {/* 1. Cabecera editorial limpia */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
        style={{ borderBottom: `1px solid ${pal.linea}` }}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <GitBranch size={15} color={pal.acento} />
            <h3 className="esme-titular text-[16px] font-semibold" style={{ color: pal.tinta }}>
              AlphaEvolve MCTS ·{" "}
              <span style={{ color: pal.exito }}>{resultado.ganador.puntuacionFitness}/100</span>
              {resultado.mejoraNetoPts > 0 && (
                <span className="ml-2 font-mono text-[12px] font-medium" style={{ color: pal.acento }}>
                  +{resultado.mejoraNetoPts} pts (Gen 0→{resultado.ganador.generacion})
                </span>
              )}
            </h3>
          </div>
          <div
            className="esme-mono-dato flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]"
            style={{ color: pal.tintaSuave }}
          >
            <span data-testid="badge-motor-rust-mcts" className="inline-flex items-center gap-1" style={{ color: esRust ? pal.exito : pal.tintaSuave }}>
              <Cpu size={11.5} />
              {esRust
                ? `Núcleo Rust · ${resultado.latenciaRustUs} µs`
                : `Respaldo TS · ${resultado.latenciaRustUs} µs`}
            </span>
            <span>·</span>
            <span>
              {resultado.ganador.pruebasPasadas}/{resultado.ganador.pruebasTotales} tests ({resultado.ganador.lenguaje})
            </span>
            <span>·</span>
            <span>${resultado.costeUsd.toFixed(2)}</span>
            <span>·</span>
            <span>{resultado.duracionTotalMs} ms</span>
          </div>
        </div>

        {resultado.artefactoInteractivo && onAbrirArtefacto && (
          <button
            type="button"
            data-testid="boton-abrir-artefacto-mcts"
            onClick={() => {
              sonarDetent();
              onAbrirArtefacto(resultado.artefactoInteractivo!);
            }}
            className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold"
            style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
          >
            <span>Abrir Simulador Vivo</span>
            <ArrowUpRight size={13.5} />
          </button>
        )}
      </div>

      {/* 2. Franja de convergencia Pareto + ganador divididos por hairline 1px (0 tarjetas anidadas) */}
      <div
        className="grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0"
        style={{ borderBottom: `1px solid ${pal.linea}`, borderColor: pal.linea }}
      >
        <div className="px-5 py-3.5">
          <div className="mb-1 flex items-center justify-between text-[11px]" style={{ color: pal.tintaSuave }}>
            <span>Curva de convergencia Pareto ({resultado.generacionesEjecutadas} gen)</span>
            <span className="esme-mono-dato" style={{ color: pal.exito }}>
              máx {resultado.ganador.puntuacionFitness}
            </span>
          </div>
          <svg viewBox="0 0 280 68" width="100%" height="64" role="img" aria-label="Curva de aptitud por generación">
            <line x1="28" y1="56" x2="252" y2="56" stroke={pal.lineaFuerte} strokeWidth="1" />
            {puntosCurva && (
              <polyline
                fill="none"
                stroke={pal.acento}
                strokeWidth="2.2"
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
                  <circle cx={x} cy={y} r="3.8" fill={pal.exito} stroke={pal.fondoApp} strokeWidth="1.5" />
                  <text
                    x={x}
                    y={Math.max(11, y - 8)}
                    textAnchor="middle"
                    fontSize="9.5"
                    fill={pal.tinta}
                    fontFamily="var(--esme-font-mono)"
                  >
                    G{g.generacion}:{g.mejorFitness}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex flex-col justify-between gap-2 px-5 py-3.5" style={{ borderColor: pal.linea }}>
          <div className="flex items-center gap-2 text-[12.5px] font-semibold" style={{ color: pal.tinta }}>
            <Trophy size={13.5} color={pal.exito} />
            <span className="truncate">
              Ganador Gen {resultado.ganador.generacion}: {resultado.ganador.estrategia}
            </span>
          </div>
          <p className="esme-mono-dato line-clamp-2 text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
            {resultado.ganador.salidaVerificada}
          </p>
          <span className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: pal.tintaSuave }}>
            <ShieldCheck size={12} color={resultado.auditoriaRust.seguro ? pal.exito : pal.alerta} />
            Auditoría Rust: {resultado.auditoriaRust.seguro ? "Limpio" : `${resultado.auditoriaRust.hallazgosCount} alertas`} ·
            H={resultado.auditoriaRust.entropiaMaxima.toFixed(2)}
          </span>
        </div>
      </div>

      {/* 3. Barra de pestañas y filtro por generación */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5"
        style={{ borderBottom: `1px solid ${pal.linea}` }}
      >
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              sonarDetent();
              setVista("ramas");
            }}
            className="rounded-md px-2.5 py-1 text-[11.5px] font-medium"
            style={{
              backgroundColor: vista === "ramas" ? pal.fondoActivo : "transparent",
              color: vista === "ramas" ? pal.tinta : pal.tintaSuave,
            }}
          >
            Ramas MCTS ({resultado.candidatos.length})
          </button>
          <button
            type="button"
            onClick={() => {
              sonarDetent();
              setVista("codigo");
            }}
            className="rounded-md px-2.5 py-1 text-[11.5px] font-medium"
            style={{
              backgroundColor: vista === "codigo" ? pal.fondoActivo : "transparent",
              color: vista === "codigo" ? pal.tinta : pal.tintaSuave,
            }}
          >
            Código verificado
          </button>
        </div>

        {vista === "ramas" && (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setGenActiva("todas")}
              className="rounded-md px-2 py-0.5 text-[11px]"
              style={{
                backgroundColor: genActiva === "todas" ? pal.acentoSuave : "transparent",
                color: genActiva === "todas" ? pal.acentoTexto : pal.tintaSuave,
              }}
            >
              Todas
            </button>
            {resultado.historialGeneraciones.map((g) => (
              <button
                key={g.generacion}
                type="button"
                onClick={() => setGenActiva(g.generacion)}
                className="esme-mono-dato rounded-md px-2 py-0.5 text-[11px]"
                style={{
                  backgroundColor: genActiva === g.generacion ? pal.acentoSuave : "transparent",
                  color: genActiva === g.generacion ? pal.acentoTexto : pal.tintaSuave,
                }}
              >
                G{g.generacion}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 4. Filas hairline limpias (sin 6 cajas anidadas) o código verificado */}
      {vista === "ramas" ? (
        <div className="divide-y" style={{ borderColor: pal.linea }}>
          {candidatosVisibles.slice(0, 6).map((c) => {
            const pasoTodo = c.pruebasPasadas >= c.pruebasTotales;
            return (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2.5 text-[12px]"
                style={{ borderColor: pal.linea }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="esme-mono-dato text-[10.5px]" style={{ color: pal.tintaSuave }}>
                      G{c.generacion}
                    </span>
                    <span className="truncate font-medium" style={{ color: pal.tinta }}>
                      {c.estrategia}
                    </span>
                    {c.enFronteraPareto && (
                      <span className="font-mono text-[10px] font-semibold" style={{ color: pal.acento }}>
                        PARETO
                      </span>
                    )}
                  </div>
                  {(c.mutacionAplicada || c.errorDetectado) && (
                    <p
                      className="mt-0.5 truncate text-[11px]"
                      style={{ color: pasoTodo ? pal.tintaSuave : pal.alerta }}
                    >
                      {pasoTodo ? c.mutacionAplicada ?? c.errorDetectado : `Podado: ${c.errorDetectado}`}
                    </p>
                  )}
                </div>

                <div
                  className="esme-mono-dato flex shrink-0 items-center gap-3 text-[11px]"
                  style={{ color: pal.tintaSecundaria }}
                >
                  <span>UCB1 {c.ucb1.toFixed(2)}</span>
                  <span>
                    {c.pruebasPasadas}/{c.pruebasTotales} ok
                  </span>
                  <span>{c.latenciaSandboxMs} ms</span>
                  <strong style={{ color: c.puntuacionFitness >= 90 ? pal.exito : pal.aviso }}>
                    {c.puntuacionFitness}/100
                  </strong>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <pre
          className="esme-mono-dato m-0 overflow-x-auto px-5 py-3.5 text-[11.5px] leading-relaxed"
          style={{
            backgroundColor: !pal.esClaro ? "rgba(10, 8, 7, 0.56)" : "rgba(246, 244, 239, 0.72)",
            color: pal.tinta,
            maxHeight: 240,
          }}
        >
          {resultado.ganador.codigoVerificado}
        </pre>
      )}

      {/* 5. Pie arquitectónico */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-[11px]"
        style={{ borderTop: `1px solid ${pal.linea}`, color: pal.tintaSuave }}
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          <Sparkles size={12} color={pal.acento} />
          <span className="truncate">
            {resultado.reglaAceCurada
              ? `Regla ACE curada en SQLite WAL: ${resultado.reglaAceCurada}`
              : "Linaje evolutivo sellado en memoria cognitiva"}
          </span>
        </span>
        <span className="esme-mono-dato text-[10.5px]">
          SHA-256 {resultado.reciboSha256.slice(0, 14)}…
        </span>
      </div>
    </section>
  );
}

export default TarjetaEvolucionMCTS;
