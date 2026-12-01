// Ronda 31 (v3.31.0) — Visualizador de Plan DAG Paralelo en Oleadas + Ruta Crítica (CPM) + Detector de Colisiones Rust.
// Hoja editorial Material System v4 (0 tarjetas anidadas, hairlines 1px, 0 GPU local).
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  GitBranch,
  Play,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import { sonarDetent, sonarSelloVerificado } from "../acustica-tactil";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface NodoDagPlanUi {
  readonly id: string;
  readonly nombre: string;
  readonly motor: string;
  readonly oleada: number;
  readonly inicioTempranoMs: number;
  readonly finTempranoMs: number;
  readonly holguraMs: number;
  readonly enRutaCritica: boolean;
  readonly duracionRealMs?: number;
  readonly ok?: boolean;
  readonly resumen?: string;
}

export interface ResultadoEjecucionDagUi {
  readonly ok: boolean;
  readonly version: string;
  readonly motorPlanificacion: "rust-nativo" | "ts-respaldo";
  readonly latenciaPlanRustUs: number;
  readonly sinGpuLocal: true;
  readonly oleadas: readonly (readonly string[])[];
  readonly rutaCritica: readonly string[];
  readonly duracionCriticaEstimadaMs: number;
  readonly duracionSecuencialEstimadaMs: number;
  readonly duracionRealMs: number;
  readonly factorAceleracionTeorico: number;
  readonly factorAceleracionReal: number;
  readonly conflictosEscritura: readonly {
    readonly oleada: number;
    readonly tareaA: string;
    readonly tareaB: string;
    readonly rutaConflicto: string;
  }[];
  readonly nodos: readonly NodoDagPlanUi[];
  readonly reciboSha256: string;
  readonly error?: string;
}

export interface PropsPanelDagParaleloRust {
  readonly pal: PaletaMundoEstudio;
  readonly bloqueoLeyDirecta: boolean;
  readonly onEjecutarDag: (req: {
    readonly simularColision?: boolean;
    readonly permitirAutoSerializarConflictos?: boolean;
  }) => Promise<ResultadoEjecucionDagUi>;
}

export function PanelDagParaleloRust({
  pal,
  bloqueoLeyDirecta,
  onEjecutarDag,
}: PropsPanelDagParaleloRust): React.JSX.Element {
  const [ejecutando, setEjecutando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoEjecucionDagUi | null>(null);
  const lineaSuave = pal.esClaro ? pal.linea : "rgba(255, 240, 228, 0.08)";

  const correr = async (simularColision = false) => {
    if (bloqueoLeyDirecta || ejecutando) return;
    sonarDetent();
    setEjecutando(true);
    try {
      const res = await onEjecutarDag({
        simularColision,
        permitirAutoSerializarConflictos: false,
      });
      setResultado(res);
      if (res.ok) sonarSelloVerificado();
    } finally {
      setEjecutando(false);
    }
  };

  const mapaNodos = new Map<string, NodoDagPlanUi>();
  for (const n of resultado?.nodos ?? []) mapaNodos.set(n.id, n);

  return (
    <section
      data-testid="panel-dag-paralelo-rust"
      aria-label="Orquestador DAG Paralelo Rust con Ruta Crítica CPM"
      className="esme-hoja-editorial overflow-hidden rounded-2xl"
      style={{
        backgroundColor: pal.esClaro ? "rgba(255,255,255,0.84)" : "rgba(18, 15, 13, 0.82)",
      }}
    >
      {/* Cabecera hairline */}
      <header className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <GitBranch className="size-4" style={{ color: pal.acento }} />
            <h2 className="text-[15.5px] font-semibold tracking-[-0.02em]" style={{ color: pal.tinta }}>
              Orquestador DAG Paralelo Rust · Oleadas y Ruta Crítica (CPM)
            </h2>
            <span
              className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
              style={{ backgroundColor: pal.acentoSuave, color: pal.acento }}
            >
              0 GPU local
            </span>
          </div>
          <p className="max-w-[70ch] text-[12px] leading-relaxed" style={{ color: pal.tintaSuave }}>
            Planifica topología Kahn en Rust nativo, calcula la ruta crítica con holguras, bloquea colisiones de escritura entre archivos y ejecuta cada oleada en paralelo real sobre los motores verificados de Esme.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="btn-probar-colision-dag"
            disabled={bloqueoLeyDirecta || ejecutando}
            onClick={() => void correr(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
            style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
          >
            <ShieldAlert className="size-3.5" style={{ color: pal.aviso }} />
            <span>Probar bloqueo colisión</span>
          </button>

          <button
            type="button"
            data-testid="btn-ejecutar-dag-rust"
            disabled={bloqueoLeyDirecta || ejecutando}
            onClick={() => void correr(false)}
            className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-50"
            style={{
              backgroundColor: pal.acento,
              color: pal.tintaSobreAcento,
            }}
          >
            <Play className="size-3.5" />
            <span>{ejecutando ? "Ejecutando oleadas..." : "Ejecutar DAG Paralelo"}</span>
          </button>
        </div>
      </header>

      {/* Caso fail-closed: colisión de escritura detectada */}
      {resultado && !resultado.ok && (
        <div
          data-testid="dag-colision-bloqueada"
          className="space-y-2 border-t px-5 py-3.5"
          style={{
            borderColor: lineaSuave,
            backgroundColor: pal.esClaro ? "rgba(254,242,242,0.8)" : "rgba(244, 123, 106, 0.08)",
          }}
        >
          <div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: pal.alerta }}>
            <AlertTriangle className="size-4 shrink-0" />
            <span>Bloqueo fail-closed del planificador Rust: {resultado.error}</span>
          </div>
          {resultado.conflictosEscritura.length > 0 && (
            <div className="space-y-1 font-mono text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
              {resultado.conflictosEscritura.map((c, idx) => (
                <p key={`${c.tareaA}-${c.tareaB}-${idx}`}>
                  Oleada {c.oleada}: <strong>{c.tareaA}</strong> ✕ <strong>{c.tareaB}</strong> colisionan en{" "}
                  <code style={{ color: pal.acento }}>{c.rutaConflicto}</code>
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Resultado exitoso: telemetría CPM + columnas flush por oleada */}
      {resultado && resultado.ok && (
        <>
          <div
            data-testid="dag-telemetria-cpm"
            className="grid grid-cols-2 border-t sm:grid-cols-4 sm:divide-x"
            style={{ borderColor: lineaSuave }}
          >
            <div className="px-5 py-3" style={{ borderColor: lineaSuave }}>
              <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: pal.tintaSuave }}>
                <Cpu className="size-3" style={{ color: pal.exito }} />
                Planificador Rust
              </span>
              <p className="esme-tabular mt-0.5 font-mono text-[13.5px] font-semibold" style={{ color: pal.exito }}>
                {resultado.latenciaPlanRustUs} µs · {resultado.oleadas.length} oleadas
              </p>
            </div>
            <div className="px-5 py-3" style={{ borderColor: lineaSuave }}>
              <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: pal.tintaSuave }}>
                <Zap className="size-3" style={{ color: pal.acento }} />
                Aceleración paralela
              </span>
              <p className="esme-tabular mt-0.5 font-mono text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
                {resultado.factorAceleracionTeorico.toFixed(2)}× CPM · {resultado.duracionRealMs} ms real
              </p>
            </div>
            <div className="border-t px-5 py-3 sm:border-t-0" style={{ borderColor: lineaSuave }}>
              <span className="text-[10.5px]" style={{ color: pal.tintaSuave }}>Ruta Crítica</span>
              <p className="mt-0.5 truncate font-mono text-[12.5px] font-semibold" style={{ color: pal.acento }}>
                {resultado.rutaCritica.join(" → ")}
              </p>
            </div>
            <div className="border-t px-5 py-3 sm:border-t-0" style={{ borderColor: lineaSuave }}>
              <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: pal.tintaSuave }}>
                <ShieldCheck className="size-3" style={{ color: pal.exito }} />
                Colisiones de escritura
              </span>
              <p className="esme-tabular mt-0.5 font-mono text-[13.5px] font-semibold" style={{ color: pal.exito }}>
                0 conflictos · SHA-256
              </p>
            </div>
          </div>

          {/* Oleadas paralelas en columnas flush divididas por hairline 1px */}
          <div
            data-testid="dag-oleadas-grid"
            className="grid border-t md:divide-x"
            style={{
              borderColor: lineaSuave,
              gridTemplateColumns: `repeat(${Math.max(1, resultado.oleadas.length)}, minmax(0, 1fr))`,
            }}
          >
            {resultado.oleadas.map((idsOleada, idxOleada) => (
              <div key={`oleada-${idxOleada}`} className="flex flex-col" style={{ borderColor: lineaSuave }}>
                <div
                  className="flex items-center justify-between border-b px-4 py-2 font-mono text-[10.5px] uppercase"
                  style={{ borderColor: lineaSuave, color: pal.tintaSuave }}
                >
                  <span>Oleada {idxOleada + 1}</span>
                  <span>{idsOleada.length} en paralelo</span>
                </div>
                <div className="divide-y" style={{ borderColor: lineaSuave }}>
                  {idsOleada.map((id) => {
                    const nodo = mapaNodos.get(id);
                    if (!nodo) return null;
                    return (
                      <div
                        key={id}
                        className="space-y-1 px-4 py-3 text-[12px]"
                        style={{
                          borderColor: lineaSuave,
                          backgroundColor: nodo.enRutaCritica
                            ? pal.esClaro
                              ? "rgba(240, 115, 54, 0.06)"
                              : "rgba(240, 115, 54, 0.05)"
                            : "transparent",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: pal.tinta }}>
                            <CheckCircle2
                              className="size-3.5 shrink-0"
                              style={{ color: nodo.ok !== false ? pal.exito : pal.alerta }}
                            />
                            <span className="truncate">{nodo.nombre}</span>
                          </span>
                          <span
                            className="esme-tabular shrink-0 font-mono text-[10px] font-semibold"
                            style={{ color: nodo.enRutaCritica ? pal.acento : pal.tintaSuave }}
                          >
                            {nodo.enRutaCritica ? "CRÍTICA" : `+${Math.round(nodo.holguraMs)}ms`}
                          </span>
                        </div>
                        <p className="truncate text-[11px]" style={{ color: pal.tintaSuave }}>
                          {nodo.resumen ?? `Motor ${nodo.motor}`}
                        </p>
                        <div className="flex items-center justify-between font-mono text-[10px]" style={{ color: pal.tintaSuave }}>
                          <span>{nodo.motor}</span>
                          <span>{nodo.duracionRealMs ?? Math.round(nodo.finTempranoMs - nodo.inicioTempranoMs)} ms</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <footer
            className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-2.5 font-mono text-[10.5px]"
            style={{ borderColor: lineaSuave, color: pal.tintaSuave }}
          >
            <span>Secuencial est.: {Math.round(resultado.duracionSecuencialEstimadaMs)} ms → Crítica: {Math.round(resultado.duracionCriticaEstimadaMs)} ms</span>
            <span>SHA-256 {resultado.reciboSha256.slice(0, 16)}…</span>
          </footer>
        </>
      )}
    </section>
  );
}

export default PanelDagParaleloRust;
