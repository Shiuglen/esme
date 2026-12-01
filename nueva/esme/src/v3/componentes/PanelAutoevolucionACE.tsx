// Ronda 26 (v3.26.0) — Panel Vivo de Autoevolución ACE + Benchmark Frío + Descubrimiento de Motores Reales.
// Estética Lujo Silencioso (Obsidiana × Marfil): 0 neón, 0 animaciones infinitas, 100 % cifras verificadas.
import {
  BookOpen,
  CheckCircle2,
  Cpu,
  Database,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type {
  ClienteVivoV3,
  EstadoNucleoRustClienteV3,
  ReporteAutomejoraEsmeClienteV3,
  ResultadoAutoevolucionClienteV3,
  ResumenMemoriaCognitivaClienteV3,
  ResumenMotoresUniversalesClienteV3,
  ResumenPlaybookAceClienteV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsPanelAutoevolucionACE {
  readonly cliente: ClienteVivoV3;
  readonly pal: PaletaMundoEstudio;
}

function etiquetaOrigenRegla(origen: string): string {
  if (origen === "curada-por-autorreparacion") return "Curada por autorreparación";
  if (origen === "curada-por-benchmark") return "Curada por benchmark";
  return "Semilla verificada";
}

export function PanelAutoevolucionACE({
  cliente,
  pal,
}: PropsPanelAutoevolucionACE): React.JSX.Element {
  const [playbook, setPlaybook] = useState<ResumenPlaybookAceClienteV3 | null>(null);
  const [motores, setMotores] = useState<ResumenMotoresUniversalesClienteV3 | null>(null);
  const [memoriaCognitiva, setMemoriaCognitiva] = useState<ResumenMemoriaCognitivaClienteV3 | null>(null);
  const [estadoRust, setEstadoRust] = useState<EstadoNucleoRustClienteV3 | null>(null);
  const [benchmark, setBenchmark] = useState<ResultadoAutoevolucionClienteV3 | null>(null);
  const [automejora, setAutomejora] = useState<ReporteAutomejoraEsmeClienteV3 | null>(null);
  const [ejecutando, setEjecutando] = useState(false);
  const [automejorando, setAutomejorando] = useState(false);
  const [cargando, setCargando] = useState(false);

  const cargarEstado = useCallback(async () => {
    setCargando(true);
    try {
      const [pb, mot, mem, rust] = await Promise.all([
        cliente.obtenerPlaybookAce ? cliente.obtenerPlaybookAce() : Promise.resolve(null),
        cliente.obtenerMotoresReales ? cliente.obtenerMotoresReales() : Promise.resolve(null),
        cliente.obtenerMemoriaCognitiva ? cliente.obtenerMemoriaCognitiva() : Promise.resolve(null),
        cliente.obtenerEstadoRust ? cliente.obtenerEstadoRust() : Promise.resolve(null),
      ]);
      if (pb) setPlaybook(pb);
      if (mot) setMotores(mot);
      if (mem) setMemoriaCognitiva(mem);
      if (rust) setEstadoRust(rust);
    } finally {
      setCargando(false);
    }
  }, [cliente]);

  useEffect(() => {
    void cargarEstado();
  }, [cargarEstado]);

  const lanzarAutoevolucion = async () => {
    if (!cliente.ejecutarAutoevolucion || ejecutando) return;
    setEjecutando(true);
    try {
      const res = await cliente.ejecutarAutoevolucion();
      setBenchmark(res);
      if (res.playbookResumen) {
        setPlaybook(res.playbookResumen);
      }
      if (cliente.obtenerMemoriaCognitiva) {
        const memActual = await cliente.obtenerMemoriaCognitiva();
        setMemoriaCognitiva(memActual);
      }
      if (res.ok) {
        toast.success(`Autoevolución verificada: ${res.tareasAprobadas}/${res.tareasTotales} (${res.tasaExitoPct} %)`, {
          description: `${res.autorreparacionesExitosas} autorreparación(es) · ${res.deltasAceCurados} delta(s) ACE curado(s)`,
        });
      } else {
        toast.error(res.error ?? "No se pudo completar la autoevolución");
      }
    } finally {
      setEjecutando(false);
    }
  };

  const lanzarAutomejora = async () => {
    if (!cliente.ejecutarAutomejoraEsme || automejorando) return;
    setAutomejorando(true);
    try {
      const rep = await cliente.ejecutarAutomejoraEsme();
      setAutomejora(rep);
      if (rep.ok) {
        if (cliente.obtenerPlaybookAce) {
          const pb = await cliente.obtenerPlaybookAce();
          setPlaybook(pb);
        }
        toast.success(
          `Auto-auditoría Rust: ${rep.archivosAuditados} archivos · ${rep.ciclosDetectados} ciclos`,
          {
            description: `${rep.reglasSintetizadas.length} regla(s) sintetizada(s) · solo lectura sobre el repo`,
          },
        );
      } else {
        toast.error(rep.error ?? "No se pudo completar la auto-auditoría");
      }
    } finally {
      setAutomejorando(false);
    }
  };

  return (
    <section
      data-testid="panel-autoevolucion-ace"
      aria-label="Autoevolución ACE y Motores Reales"
      className="space-y-5 rounded-2xl border p-5"
      style={{
        borderColor: pal.linea,
        backgroundColor: pal.esClaro ? "rgba(255,255,255,0.72)" : "rgba(18,18,22,0.78)",
      }}
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4" style={{ color: pal.tinta }} />
            <h2 className="text-[16px] font-semibold tracking-[-0.015em]" style={{ color: pal.tinta }}>
              Autoevolución ACE y Benchmark en Frío
            </h2>
          </div>
          <p className="max-w-[66ch] text-[12.5px] leading-relaxed" style={{ color: pal.tintaSuave }}>
            Esme se examina sola en 12 tareas reales (finanzas, autorreparación, WASM, SQL, Red-Team, honestidad, SQLite ACE, Escalera + Co-STORM, Núcleo Rust, MCTS, Agente SWE multiarchivo y Automejora + Torneo Elo) sin usar GPU local.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void cargarEstado()}
            disabled={cargando}
            aria-label="Actualizar playbook y motores"
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
            style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
          >
            <RefreshCw className="size-3.5" />
            <span>Actualizar</span>
          </button>

          <button
            type="button"
            data-testid="btn-automejorar-esme"
            disabled={automejorando}
            onClick={() => void lanzarAutomejora()}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition-opacity hover:opacity-85 disabled:opacity-50"
            style={{ borderColor: `${pal.acento}55`, color: pal.acento, backgroundColor: pal.acentoSuave }}
          >
            <Sparkles className="size-3.5" />
            <span>{automejorando ? "Auditando código..." : "Auto-auditar y mejorar a Esme"}</span>
          </button>

          <button
            type="button"
            data-testid="btn-ejecutar-autoevolucion"
            disabled={ejecutando}
            onClick={() => void lanzarAutoevolucion()}
            className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-60"
            style={{
              backgroundColor: pal.esClaro ? "#16161A" : "#F4F4F6",
              color: pal.esClaro ? "#FFFFFF" : "#09090B",
            }}
          >
            <Play className="size-3.5" strokeWidth={2.2} />
            <span>{ejecutando ? "Evaluando en frío..." : "Ejecutar autoevolución"}</span>
          </button>
        </div>
      </div>

      {/* Núcleo Nativo Rust (`esme-nucleo-rs`) — Telemetría sub-milisegundo */}
      {estadoRust && (
        <div
          data-testid="panel-nucleo-rust-r28"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
          style={{
            borderColor: estadoRust.disponible ? `${pal.exito}44` : pal.linea,
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.78)" : "rgba(16,14,12,0.78)",
          }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <Cpu className="size-4" style={{ color: estadoRust.disponible ? pal.exito : pal.tintaSuave }} />
            <span className="text-[12.5px] font-semibold" style={{ color: pal.tinta }}>
              Núcleo Nativo Rust ({estadoRust.modoConexion ?? estadoRust.motorActivo})
            </span>
            <span
              className="esme-tabular rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
              style={{ backgroundColor: `${pal.exito}1c`, color: pal.exito }}
            >
              {estadoRust.latenciaRustUs} µs · SHA-256 {estadoRust.sha256Valido ? "NIST OK" : "pendiente"}
            </span>
          </div>
          <span className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
            {estadoRust.capacidades.join(" · ")}
          </span>
        </div>
      )}

      {/* Reporte de Automejora Recursiva Real sobre el código propio de Esme */}
      {automejora && automejora.ok && (
        <div
          data-testid="resultado-automejora-esme"
          className="space-y-3 rounded-xl border p-4"
          style={{
            borderColor: `${pal.acento}44`,
            backgroundColor: pal.esClaro ? "rgba(255,250,245,0.9)" : "rgba(24,18,14,0.82)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: pal.tinta }}>
              <Sparkles className="size-4" style={{ color: pal.acento }} />
              Auto-auditoría Rust ({automejora.motorRust} · {automejora.latenciaRustUs} µs)
            </span>
            <span className="font-mono text-[11px]" style={{ color: pal.exito }}>
              {automejora.archivosAuditados} archivos · {automejora.ciclosDetectados} ciclos · Reglas {automejora.reglasAntes} → {automejora.reglasDespues}
            </span>
          </div>
          {automejora.hotspotsCodigo.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {automejora.hotspotsCodigo.slice(0, 4).map((h) => (
                <div
                  key={h.ruta}
                  className="rounded-lg border px-3 py-2 text-[11.5px]"
                  style={{ borderColor: pal.linea, backgroundColor: pal.fondoActivo }}
                >
                  <div className="flex items-center justify-between gap-2 font-mono">
                    <span className="truncate font-semibold" style={{ color: pal.tinta }}>{h.ruta}</span>
                    <span style={{ color: pal.acento }}>{Math.round(h.puntajeRiesgo * 100)}%</span>
                  </div>
                  <p className="mt-0.5 text-[11px]" style={{ color: pal.tintaSuave }}>{h.motivo}</p>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: pal.tintaSuave }}>
            <span>Solo lectura sobre el repositorio · +{automejora.reglasSintetizadas.length} regla(s) ACE sintetizada(s)</span>
            <span className="font-mono">SHA-256 {automejora.selloSha256.slice(0, 14)}…</span>
          </div>
        </div>
      )}

      {/* Memoria Cognitiva Persistente 4 Niveles (SQLite WAL: Episódica · Semántica · Procedimental ACE) */}
      {memoriaCognitiva && (
        <div
          data-testid="panel-memoria-cognitiva-r27"
          className="grid grid-cols-2 gap-3 rounded-xl border p-3.5 sm:grid-cols-4"
          style={{
            borderColor: pal.linea,
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.75)" : "rgba(14,12,10,0.72)",
          }}
        >
          <div>
            <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: pal.tintaSuave }}>
              <Database className="size-3" />
              <span>Persistencia SQLite</span>
            </span>
            <p className="esme-tabular font-mono text-[14px] font-semibold" style={{ color: pal.exito }}>
              {memoriaCognitiva.motorPersistencia}
            </p>
          </div>
          <div>
            <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Memoria Episódica</span>
            <p className="esme-tabular font-mono text-[14px] font-semibold" style={{ color: pal.tinta }}>
              {memoriaCognitiva.totales.episodiosRegistrados} turnos · {memoriaCognitiva.totales.tasaExitoEpisodicaPct}% OK
            </p>
          </div>
          <div>
            <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Memoria Semántica</span>
            <p className="esme-tabular font-mono text-[14px] font-semibold" style={{ color: pal.tinta }}>
              {memoriaCognitiva.totales.hechosActivos} hechos · {memoriaCognitiva.totales.contradiccionesResueltas} conflictos resueltos
            </p>
          </div>
          <div>
            <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Playbook ACE</span>
            <p className="esme-tabular font-mono text-[14px] font-semibold" style={{ color: pal.tinta }}>
              {memoriaCognitiva.totales.reglasProcedimentales} reglas ({memoriaCognitiva.totales.curadasAutomaticamente} curadas)
            </p>
          </div>
        </div>
      )}

      {/* Resultado vivo del Benchmark frío */}
      {benchmark && (
        <div
          data-testid="resultado-autoevolucion-vivo"
          className="space-y-3 rounded-xl border p-4"
          style={{
            borderColor: pal.lineaFuerte,
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.9)" : "rgba(12,12,15,0.9)",
          }}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Tasa verificada</span>
              <p className="esme-tabular font-mono text-[20px] font-semibold" style={{ color: pal.tinta }}>
                {benchmark.tareasAprobadas}/{benchmark.tareasTotales} · {benchmark.tasaExitoPct}%
              </p>
            </div>
            <div>
              <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Autorreparación real</span>
              <p className="esme-tabular font-mono text-[20px] font-semibold" style={{ color: pal.exito }}>
                {benchmark.autorreparacionesExitosas} ciclo(s)
              </p>
            </div>
            <div>
              <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Deltas ACE curados</span>
              <p className="esme-tabular font-mono text-[20px] font-semibold" style={{ color: pal.tinta }}>
                +{benchmark.deltasAceCurados}
              </p>
            </div>
            <div>
              <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Ahorro vs sesión larga</span>
              <p className="esme-tabular font-mono text-[20px] font-semibold" style={{ color: pal.exito }}>
                -{benchmark.ahorroPromedioPct}%
              </p>
            </div>
          </div>

          <div className="divide-y border-t" style={{ borderColor: pal.linea }}>
            {benchmark.tareas.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 py-2 text-[12.5px]"
                style={{ borderColor: pal.linea }}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  {t.aprobada ? (
                    <CheckCircle2 className="size-3.5 shrink-0" style={{ color: pal.exito }} />
                  ) : (
                    <XCircle className="size-3.5 shrink-0" style={{ color: pal.alerta }} />
                  )}
                  <span className="shrink-0 font-medium" style={{ color: pal.tinta }}>{t.nombre}</span>
                  {(t.autorreparada || t.convergenciaAutorreparacion) && (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]"
                      style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
                    >
                      <Wrench className="size-2.5" />
                      autorreparada
                    </span>
                  )}
                  <span className="min-w-0 truncate text-[12px]" style={{ color: pal.tintaSuave }}>
                    — {t.resumen ?? t.detalle ?? ""}
                  </span>
                </span>
                <span className="esme-tabular shrink-0 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                  {t.duracionMs} ms
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
            <span>Duración total: {benchmark.duracionTotalMs} ms · Coste medio: ${benchmark.costePromedioUsd.toFixed(4)}</span>
            {benchmark.reciboSha256 && <span>sha256:{benchmark.reciboSha256.slice(0, 14)}</span>}
          </div>
        </div>
      )}

      {/* Dos columnas limpias: Playbook ACE Vivo + Motores Reales en Host */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Playbook ACE Vivo */}
        <div
          data-testid="lista-playbook-ace"
          className="space-y-2.5 rounded-xl border p-4"
          style={{
            borderColor: pal.linea,
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.65)" : "rgba(12,12,15,0.65)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: pal.tinta }}>
              <BookOpen className="size-3.5" />
              <span>Playbook ACE vivo</span>
            </span>
            {playbook && (
              <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                {playbook.totalReglas} reglas · {playbook.curadasAutomaticamente} curadas · {playbook.tasaExitoGlobalPct}%
              </span>
            )}
          </div>
          <div className="space-y-2">
            {[...(playbook?.reglas ?? [])]
              .sort((a, b) => {
                const aCurada = a.origen !== "semilla-verificada" ? 1 : 0;
                const bCurada = b.origen !== "semilla-verificada" ? 1 : 0;
                if (aCurada !== bCurada) return bCurada - aCurada;
                return b.exitos - a.exitos;
              })
              .slice(0, 5)
              .map((r) => (
              <div
                key={r.id}
                className="rounded-lg border px-3 py-2 text-[12px]"
                style={{ borderColor: pal.linea }}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: pal.tintaSuave }}>
                  <span className="font-mono uppercase">{r.dominio} · {etiquetaOrigenRegla(r.origen)}</span>
                  <span className="esme-tabular font-mono" style={{ color: pal.exito }}>{r.exitos} OK</span>
                </div>
                <p className="mt-1 leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                  {r.estrategia}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Motores Reales Descubiertos en esta Computadora */}
        <div
          data-testid="lista-motores-reales"
          className="space-y-2.5 rounded-xl border p-4"
          style={{
            borderColor: pal.linea,
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.65)" : "rgba(12,12,15,0.65)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: pal.tinta }}>
              <Cpu className="size-3.5" />
              <span>Motores reales en esta computadora</span>
            </span>
            {motores && (
              <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                {motores.totalListos} listo(s)
              </span>
            )}
          </div>

          {motores && (
            <div className="space-y-2.5 text-[12px]">
              <p className="text-[12px]" style={{ color: pal.tintaSecundaria }}>
                Ruta activa recomendada: <strong style={{ color: pal.tinta }}>{motores.motorRecomendado}</strong>
              </p>

              <div className="flex flex-wrap gap-1.5">
                {motores.motoresLocales.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px]"
                    style={{
                      borderColor: pal.linea,
                      color: m.disponible ? pal.tinta : pal.tintaSuave,
                    }}
                  >
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: m.disponible ? pal.exito : pal.tintaSuave }}
                    />
                    <span>{m.nombre}</span>
                  </span>
                ))}
                {motores.clisDetectados.map((c) => (
                  <span
                    key={c.id ?? c.nombre}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px]"
                    style={{
                      borderColor: pal.linea,
                      color: c.disponible ? pal.tinta : pal.tintaSuave,
                    }}
                  >
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: c.disponible ? pal.exito : pal.tintaSuave }}
                    />
                    <span>{c.nombre}</span>
                  </span>
                ))}
              </div>

              <div className="border-t pt-2" style={{ borderColor: pal.linea }}>
                <span className="text-[11px]" style={{ color: pal.tintaSuave }}>
                  Llaves API en entorno (solo presencia, 0 exposición de secretos):
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {motores.apisConfiguradas.map((api) => (
                    <span
                      key={api.variable}
                      className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-[10.5px]"
                      style={{
                        borderColor: pal.linea,
                        color: api.listo ? pal.tinta : pal.tintaSuave,
                      }}
                    >
                      <span
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: api.listo ? pal.exito : pal.tintaSuave }}
                      />
                      <span>{api.proveedor}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default PanelAutoevolucionACE;
