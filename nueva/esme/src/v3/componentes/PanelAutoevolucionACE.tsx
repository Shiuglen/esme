// Ronda 30 (v3.30.0) — Panel Vivo de Autoevolución ACE + APCA Rust + Nube 0-GPU + Benchmark Frío 14/14.
// Sistema Material v4 (Linear × Raycast × Overmind): 0 tarjetas anidadas, hairlines 1px, 0 animaciones en reposo.
import {
  BookOpen,
  CheckCircle2,
  Cloud,
  Contrast,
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
  EstadoNubeProveedoresClienteV3,
  EstadoNucleoRustClienteV3,
  ReporteAutomejoraEsmeClienteV3,
  ResultadoAutoevolucionClienteV3,
  ResultadoContrasteUiRustClienteV3,
  ResumenMemoriaCognitivaClienteV3,
  ResumenMotoresUniversalesClienteV3,
  ResumenPlaybookAceClienteV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsPanelAutoevolucionACE {
  readonly cliente: ClienteVivoV3;
  readonly pal: PaletaMundoEstudio;
}

const REGEX_HEX_SOLIDO = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function hexSeguro(valor: string, respaldo: string): string {
  const limpio = valor.trim();
  return REGEX_HEX_SOLIDO.test(limpio) ? limpio : respaldo;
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
  const [estadoNube, setEstadoNube] = useState<EstadoNubeProveedoresClienteV3 | null>(null);
  const [contrasteUi, setContrasteUi] = useState<ResultadoContrasteUiRustClienteV3 | null>(null);
  const [benchmark, setBenchmark] = useState<ResultadoAutoevolucionClienteV3 | null>(null);
  const [automejora, setAutomejora] = useState<ReporteAutomejoraEsmeClienteV3 | null>(null);
  const [ejecutando, setEjecutando] = useState(false);
  const [automejorando, setAutomejorando] = useState(false);
  const [cargando, setCargando] = useState(false);

  const cargarEstado = useCallback(async () => {
    setCargando(true);
    try {
      const fondoBase = hexSeguro(pal.fondoApp, pal.esClaro ? "#F8F6F2" : "#120F0D");
      const paresActivos = [
        {
          id: "texto-principal",
          frente: hexSeguro(pal.tinta, pal.esClaro ? "#181512" : "#F6F1EA"),
          fondo: fondoBase,
          esGrande: false,
        },
        {
          id: "texto-secundario",
          frente: hexSeguro(pal.tintaSecundaria, pal.esClaro ? "#453E38" : "#C9BEB4"),
          fondo: fondoBase,
          esGrande: false,
        },
        {
          id: "acento-cobre",
          frente: hexSeguro(pal.acento, "#F07336"),
          fondo: fondoBase,
          esGrande: true,
        },
        {
          id: "senial-exito",
          frente: hexSeguro(pal.exito, "#5BC98F"),
          fondo: fondoBase,
          esGrande: true,
        },
      ];

      const [pb, mot, mem, rust, nube, contraste] = await Promise.all([
        cliente.obtenerPlaybookAce ? cliente.obtenerPlaybookAce() : Promise.resolve(null),
        cliente.obtenerMotoresReales ? cliente.obtenerMotoresReales() : Promise.resolve(null),
        cliente.obtenerMemoriaCognitiva ? cliente.obtenerMemoriaCognitiva() : Promise.resolve(null),
        cliente.obtenerEstadoRust ? cliente.obtenerEstadoRust() : Promise.resolve(null),
        cliente.obtenerEstadoNube ? cliente.obtenerEstadoNube() : Promise.resolve(null),
        cliente.auditarContrasteRust
          ? cliente.auditarContrasteRust({ pares: paresActivos })
          : Promise.resolve(null),
      ]);
      if (pb) setPlaybook(pb);
      if (mot) setMotores(mot);
      if (mem) setMemoriaCognitiva(mem);
      if (rust) setEstadoRust(rust);
      if (nube) setEstadoNube(nube);
      if (contraste) setContrasteUi(contraste);
    } finally {
      setCargando(false);
    }
  }, [cliente, pal.acento, pal.esClaro, pal.exito, pal.fondoApp, pal.tinta, pal.tintaSecundaria]);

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

  const parPrincipal = contrasteUi?.resultados?.[0] ?? null;
  const lineaSuave = pal.esClaro ? pal.linea : "rgba(255, 240, 228, 0.08)";

  return (
    <section
      data-testid="panel-autoevolucion-ace"
      aria-label="Autoevolución ACE y Motores Reales"
      className="esme-hoja-editorial overflow-hidden rounded-2xl"
      style={{
        backgroundColor: pal.esClaro ? "rgba(255,255,255,0.82)" : "rgba(18, 15, 13, 0.80)",
      }}
    >
      {/* Cabecera editorial flush sin tarjetas anidadas */}
      <header className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="size-4" style={{ color: pal.acento }} />
            <h2 className="text-[16px] font-semibold tracking-[-0.02em]" style={{ color: pal.tinta }}>
              Autoevolución ACE y Benchmark en Frío
            </h2>
            <span
              className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium"
              style={{ backgroundColor: pal.acentoSuave, color: pal.acento }}
            >
              0 GPU local
            </span>
          </div>
          <p className="max-w-[70ch] text-[12.5px] leading-relaxed" style={{ color: pal.tintaSuave }}>
            Esme se examina sola en 16 tareas reales (finanzas, autorreparación, WASM, SQL, Red-Team, honestidad, SQLite ACE, Escalera + Co-STORM, Núcleo Rust, MCTS, SWE multiarchivo, Automejora + Torneo Elo, 0 ciclos AST, APCA + Nube 0-GPU, DAG Paralelo + Compresor AST y Búsqueda Federada).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void cargarEstado()}
            disabled={cargando}
            aria-label="Actualizar playbook y motores"
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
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
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-opacity hover:opacity-85 disabled:opacity-50"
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
            className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-60"
            style={{
              backgroundColor: pal.esClaro ? "#16161A" : "#F6F1EA",
              color: pal.esClaro ? "#FFFFFF" : "#120F0D",
            }}
          >
            <Play className="size-3.5" strokeWidth={2.2} />
            <span>{ejecutando ? "Evaluando en frío..." : "Ejecutar autoevolución"}</span>
          </button>
        </div>
      </header>

      {/* Banda hairline 1 — Núcleo Nativo Rust (`esme-nucleo-rs`) */}
      {estadoRust && (
        <div
          data-testid="panel-nucleo-rust-r28"
          className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3"
          style={{
            borderColor: lineaSuave,
            backgroundColor: pal.esClaro ? "rgba(0,0,0,0.015)" : "rgba(255, 248, 240, 0.02)",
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
            {estadoRust.capacidades.length} capacidades · {estadoRust.capacidades.join(" · ")}
          </span>
        </div>
      )}

      {/* Banda hairline 2 — Telemetría R30: Contraste Perceptual APCA Rust + Router Nube 0-GPU */}
      {(contrasteUi || estadoNube) && (
        <div
          data-testid="panel-apca-y-nube-r30"
          className="grid border-t sm:grid-cols-2 sm:divide-x"
          style={{ borderColor: lineaSuave }}
        >
          {contrasteUi && (
            <div className="flex flex-col gap-1.5 px-5 py-3" style={{ borderColor: lineaSuave }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Contrast className="size-3.5 shrink-0" style={{ color: pal.acento }} />
                  <span className="text-[12px] font-semibold" style={{ color: pal.tinta }}>
                    Contraste APCA Rust
                  </span>
                </div>
                {parPrincipal && (
                  <span
                    className="esme-tabular rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                    style={{ backgroundColor: `${pal.exito}1a`, color: pal.exito }}
                  >
                    Lc {Math.round(parPrincipal.apcaLc)} · {parPrincipal.ratioWcag.toFixed(1)}:1 {parPrincipal.aprobadoAaa ? "AAA" : parPrincipal.aprobadoAa ? "AA" : "revisar"}
                  </span>
                )}
              </div>
              <span className="esme-tabular font-mono text-[10.5px]" style={{ color: pal.tintaSuave }}>
                {contrasteUi.tasaAprobacionPct}% aprobados ({contrasteUi.aprobadosApca}/{contrasteUi.totalPares} pares activos) · {contrasteUi.latenciaUs} µs
              </span>
            </div>
          )}

          {estadoNube && (
            <div className="flex flex-col gap-1.5 border-t px-5 py-3 sm:border-t-0" style={{ borderColor: lineaSuave }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cloud className="size-3.5 shrink-0" style={{ color: pal.exito }} />
                  <span className="text-[12px] font-semibold" style={{ color: pal.tinta }}>
                    Router Nube Multi-Casa
                  </span>
                </div>
                <span
                  className="esme-tabular rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                  style={{ backgroundColor: `${pal.exito}1a`, color: pal.exito }}
                >
                  {estadoNube.totalListos}/{estadoNube.proveedores.length} llaves · 0 GPU
                </span>
              </div>
              <span className="font-mono text-[10.5px]" style={{ color: pal.tintaSuave }}>
                {estadoNube.proveedores.map((p) => p.proveedor).join(" · ")}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Reporte de Automejora Recursiva Real sobre el código propio de Esme */}
      {automejora && automejora.ok && (
        <div
          data-testid="resultado-automejora-esme"
          className="space-y-3 border-t px-5 py-4"
          style={{
            borderColor: lineaSuave,
            backgroundColor: pal.esClaro ? "rgba(255,248,242,0.78)" : "rgba(240, 115, 54, 0.04)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: pal.tinta }}>
              <Sparkles className="size-4" style={{ color: pal.acento }} />
              Auto-auditoría Rust ({automejora.motorRust} · {automejora.latenciaRustUs} µs)
            </span>
            <span className="esme-tabular font-mono text-[11px] font-semibold" style={{ color: pal.exito }}>
              {automejora.archivosAuditados} archivos · {automejora.ciclosDetectados} ciclos · Reglas {automejora.reglasAntes} → {automejora.reglasDespues}
            </span>
          </div>
          {automejora.hotspotsCodigo.length > 0 && (
            <div className="divide-y border-t" style={{ borderColor: lineaSuave }}>
              {automejora.hotspotsCodigo.slice(0, 4).map((h) => (
                <div
                  key={h.ruta}
                  className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-[11.5px]"
                  style={{ borderColor: lineaSuave }}
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-mono font-semibold" style={{ color: pal.tinta }}>{h.ruta}</span>
                    <span className="ml-2 text-[11px]" style={{ color: pal.tintaSuave }}>— {h.motivo}</span>
                  </div>
                  <span className="esme-tabular font-mono font-semibold" style={{ color: pal.acento }}>
                    {Math.round(h.puntajeRiesgo * 100)}%
                  </span>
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

      {/* Banda hairline 3 — Memoria Cognitiva Persistente 4 Niveles (SQLite WAL) */}
      {memoriaCognitiva && (
        <div
          data-testid="panel-memoria-cognitiva-r27"
          className="grid grid-cols-2 border-t sm:grid-cols-4 sm:divide-x"
          style={{ borderColor: lineaSuave }}
        >
          <div className="px-5 py-3" style={{ borderColor: lineaSuave }}>
            <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: pal.tintaSuave }}>
              <Database className="size-3" />
              <span>Persistencia SQLite</span>
            </span>
            <p className="esme-tabular mt-0.5 font-mono text-[13.5px] font-semibold" style={{ color: pal.exito }}>
              {memoriaCognitiva.motorPersistencia}
            </p>
          </div>
          <div className="px-5 py-3" style={{ borderColor: lineaSuave }}>
            <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Memoria Episódica</span>
            <p className="esme-tabular mt-0.5 font-mono text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
              {memoriaCognitiva.totales.episodiosRegistrados} turnos · {memoriaCognitiva.totales.tasaExitoEpisodicaPct}% OK
            </p>
          </div>
          <div className="border-t px-5 py-3 sm:border-t-0" style={{ borderColor: lineaSuave }}>
            <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Memoria Semántica</span>
            <p className="esme-tabular mt-0.5 font-mono text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
              {memoriaCognitiva.totales.hechosActivos} hechos · {memoriaCognitiva.totales.contradiccionesResueltas} conflictos
            </p>
          </div>
          <div className="border-t px-5 py-3 sm:border-t-0" style={{ borderColor: lineaSuave }}>
            <span className="text-[11px]" style={{ color: pal.tintaSuave }}>Playbook ACE</span>
            <p className="esme-tabular mt-0.5 font-mono text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
              {memoriaCognitiva.totales.reglasProcedimentales} reglas ({memoriaCognitiva.totales.curadasAutomaticamente} curadas)
            </p>
          </div>
        </div>
      )}

      {/* Resultado vivo del Benchmark frío */}
      {benchmark && (
        <div
          data-testid="resultado-autoevolucion-vivo"
          className="space-y-3 border-t px-5 py-4"
          style={{
            borderColor: lineaSuave,
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.62)" : "rgba(12, 10, 9, 0.52)",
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

          <div className="divide-y border-t" style={{ borderColor: lineaSuave }}>
            {benchmark.tareas.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 py-2 text-[12.5px]"
                style={{ borderColor: lineaSuave }}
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

      {/* Dos columnas flush divididas por hairline 1px (0 tarjetas anidadas) */}
      <div className="grid border-t lg:grid-cols-2 lg:divide-x" style={{ borderColor: lineaSuave }}>
        {/* Playbook ACE Vivo */}
        <div
          data-testid="lista-playbook-ace"
          className="space-y-3 px-5 py-4"
          style={{ borderColor: lineaSuave }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: pal.tinta }}>
              <BookOpen className="size-3.5" style={{ color: pal.acento }} />
              <span>Playbook ACE vivo</span>
            </span>
            {playbook && (
              <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                {playbook.totalReglas} reglas · {playbook.curadasAutomaticamente} curadas · {playbook.tasaExitoGlobalPct}%
              </span>
            )}
          </div>
          <div className="divide-y border-t" style={{ borderColor: lineaSuave }}>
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
                className="py-2.5 text-[12px]"
                style={{ borderColor: lineaSuave }}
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
          className="space-y-3 border-t px-5 py-4 lg:border-t-0"
          style={{ borderColor: lineaSuave }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: pal.tinta }}>
              <Cpu className="size-3.5" style={{ color: pal.exito }} />
              <span>Motores reales en esta computadora</span>
            </span>
            {motores && (
              <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                {motores.totalListos} listo(s)
              </span>
            )}
          </div>

          {motores && (
            <div className="space-y-3 text-[12px]">
              <p className="text-[12px]" style={{ color: pal.tintaSecundaria }}>
                Ruta activa recomendada: <strong style={{ color: pal.tinta }}>{motores.motorRecomendado}</strong>
              </p>

              <div className="flex flex-wrap gap-1.5">
                {motores.motoresLocales.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px]"
                    style={{
                      borderColor: lineaSuave,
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
                      borderColor: lineaSuave,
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

              <div className="border-t pt-2.5" style={{ borderColor: lineaSuave }}>
                <span className="text-[11px]" style={{ color: pal.tintaSuave }}>
                  Llaves API en entorno (solo presencia, 0 exposición de secretos, 0 GPU local):
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {motores.apisConfiguradas.map((api) => (
                    <span
                      key={api.variable}
                      className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10.5px]"
                      style={{
                        borderColor: lineaSuave,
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
