import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Play,
  ShieldCheck,
  Square,
  Users,
} from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import type {
  AgenteEnjambreV3,
  ClienteVivoV3,
  EstadoMisionEnjambreV3,
  MisionEnjambreV3,
} from "../cliente-vivo";
import { MissionControlPanel } from "../componentes/MissionControlPanel";
import { PanelDagParaleloRust } from "../componentes/PanelDagParaleloRust";
import { ETIQUETA_CASA, IconoCasa } from "../IconosCasa";
import type { LeyVueloVista, PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaEnjambreVivo {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly misiones: readonly MisionEnjambreV3[];
  readonly onActualizarMisiones: (misiones: readonly MisionEnjambreV3[]) => void;
  readonly leyVuelo: LeyVueloVista;
  readonly estopActivo: boolean;
  readonly usarMotorReal?: boolean;
}

function etiquetaEstadoMision(estado: EstadoMisionEnjambreV3): string {
  if (estado === "ejecutando") return "Ejecutando";
  if (estado === "verificando") return "Verificando";
  if (estado === "completada") return "Completada";
  if (estado === "cancelada") return "Cancelada";
  return "Fallida";
}

function colorEstado(estado: string, pal: PaletaMundoEstudio): string {
  if (estado === "aprobado" || estado === "completada") return pal.exito;
  if (estado === "cancelada" || estado === "fallida") return pal.alerta;
  if (estado === "verificando") return pal.aviso;
  return pal.acentoTexto;
}

export function VistaEnjambreVivo({
  pal,
  cliente,
  misiones,
  onActualizarMisiones,
  leyVuelo,
  estopActivo,
  usarMotorReal = false,
}: PropsVistaEnjambreVivo): React.JSX.Element {
  const [objetivo, setObjetivo] = useState("");
  const [numAgentes, setNumAgentes] = useState<2 | 3 | 4>(3);
  const [misionActivaId, setMisionActivaId] = useState<string | null>(misiones[0]?.id ?? null);
  const [lanzando, setLanzando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [aviso, setAviso] = useState<{ readonly texto: string; readonly esError: boolean } | null>(null);

  const tableroScrollRef = useRef<HTMLDivElement | null>(null);

  const bloqueoLeyDirecta = leyVuelo === "directa" || estopActivo;
  const misionActiva =
    misiones.find((m) => m.id === misionActivaId) ?? misiones[0] ?? null;

  const mensajes = misionActiva?.mensajes ?? [];
  const virtualizer = useVirtualizer({
    count: mensajes.length,
    getScrollElement: () => tableroScrollRef.current,
    estimateSize: () => 56,
    overscan: 6,
  });
  const filasVirtuales = virtualizer.getVirtualItems();
  const usarFallbackLista = filasVirtuales.length === 0 && mensajes.length > 0;

  const lanzarMision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bloqueoLeyDirecta) return;
    const limpio = objetivo.trim();
    if (!limpio) return;
    setLanzando(true);
    setAviso(null);
    try {
      const res = await cliente.lanzarMisionEnjambre({
        objetivo: limpio,
        numAgentes,
        usarMotoresReales: usarMotorReal,
      });
      if (!res.ok || !res.mision) {
        setAviso({
          texto: res.error ?? "No se pudo lanzar la misión en el enjambre.",
          esError: true,
        });
        return;
      }
      const nueva = res.mision;
      onActualizarMisiones([nueva, ...misiones.filter((m) => m.id !== nueva.id)]);
      setMisionActivaId(nueva.id);
      setObjetivo("");
      setAviso({
        texto: `Misión ${nueva.id} lanzada con ${nueva.agentes.length} ${nueva.agentes.length === 1 ? "subagente" : "subagentes"} de casas heterogéneas.`,
        esError: false,
      });
    } finally {
      setLanzando(false);
    }
  };

  const cancelarMision = async () => {
    if (!misionActiva) return;
    setCancelando(true);
    setAviso(null);
    try {
      const res = await cliente.cancelarMisionEnjambre({ misionId: misionActiva.id });
      if (!res.ok || !res.mision) {
        setAviso({
          texto: res.error ?? "No se pudo cancelar la misión activa.",
          esError: true,
        });
        return;
      }
      const actualizada = res.mision;
      const maxSeqPrevio = misionActiva.mensajes.reduce((acc, m) => Math.max(acc, m.seq), 0);
      const mensajesFusionados =
        actualizada.mensajes.length >= misionActiva.mensajes.length
          ? actualizada.mensajes
          : [
              ...misionActiva.mensajes,
              ...actualizada.mensajes.map((m, idx) => ({
                ...m,
                seq: m.seq > maxSeqPrevio ? m.seq : maxSeqPrevio + idx + 1,
              })),
            ];
      const fusionada: MisionEnjambreV3 = {
        ...misionActiva,
        ...actualizada,
        objetivo: actualizada.objetivo || misionActiva.objetivo,
        agentes:
          actualizada.agentes.length > 0
            ? actualizada.agentes
            : misionActiva.agentes.map((a) => ({ ...a, estado: "cancelada" })),
        mensajes: mensajesFusionados,
        estado: "cancelada",
      };
      onActualizarMisiones(misiones.map((m) => (m.id === fusionada.id ? fusionada : m)));
      setAviso({
        texto: `Misión ${fusionada.id} cancelada mediante AbortSignal real.`,
        esError: false,
      });
    } finally {
      setCancelando(false);
    }
  };

  const agentes = misionActiva?.agentes ?? [];
  const esRolVerificador = (a: AgenteEnjambreV3) =>
    a.rol.toLowerCase() === "verificador" || a.id.toLowerCase() === "verificador";
  const autores = agentes.filter((a) => !esRolVerificador(a));
  const agenteVerificador = agentes.find(esRolVerificador);
  const vc = misionActiva?.verificacionCruzada;
  const casasAutor = new Set(autores.map((a) => a.casa));
  const verificadorEsOtraCasa = vc ? !casasAutor.has(vc.casaVerificador) : false;
  const puedeCancelar =
    misionActiva !== null && (misionActiva.estado === "ejecutando" || misionActiva.estado === "verificando");

  // Layout geométrico limpio para el SVG de topología (920×alto, <clipPath> en cada caja)
  const altoSvg = Math.max(210, Math.max(1, autores.length) * 56 + 34);
  const centroY = Math.round(altoSvg / 2);

  return (
    <div
      data-testid="vista-enjambre-vivo"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-6 sm:px-8"
    >
      <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-6 pb-10">
        {/* Cabecera */}
        <header className="space-y-2 border-b pb-5" style={{ borderColor: pal.linea }}>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h1
              className="text-[22px] leading-tight font-semibold tracking-[-0.025em]"
              style={{
                color: pal.tinta,
                fontFamily: '"Bricolage Grotesque Variable", "Geist Variable", sans-serif',
              }}
            >
              Enjambre Nativo · Flota Multi-Casa
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-[12.5px]" style={{ color: pal.tintaSuave }}>
              <span className="inline-flex items-center gap-1.5">
                <GitBranch className="size-3.5" strokeWidth={1.7} />
                <span className="font-mono tabular-nums">{misiones.length}</span>
                <span>{misiones.length === 1 ? "misión" : "misiones"}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="size-3.5" strokeWidth={1.7} />
                <span className="font-mono tabular-nums">{agentes.length}</span>
                <span>{agentes.length === 1 ? "subagente" : "subagentes"}</span>
              </span>
            </div>
          </div>
          <p className="max-w-[74ch] text-[13.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
            Divide una tarea compleja entre casas de IA distintas con propiedad exclusiva disjunta, cancelación instantánea vía AbortSignal y verificación cruzada de otra casa independiente.
          </p>
        </header>

        {/* Ronda 31 — Orquestador DAG Paralelo Rust (Oleadas Kahn + Ruta Crítica CPM + Bloqueo de Colisiones) */}
        {cliente.ejecutarDagParalelo && (
          <PanelDagParaleloRust
            pal={pal}
            bloqueoLeyDirecta={bloqueoLeyDirecta}
            onEjecutarDag={(req) => cliente.ejecutarDagParalelo!(req)}
          />
        )}

        {/* Creador de misión en 1 línea */}
        <section aria-labelledby="enjambre-crear-titulo" className="space-y-2.5">
          <h2 id="enjambre-crear-titulo" className="sr-only">
            Crear misión en Enjambre Nativo
          </h2>
          <form onSubmit={(e) => void lanzarMision(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={objetivo}
              onChange={(e) => setObjetivo(e.target.value)}
              data-testid="enjambre-objetivo-input"
              aria-label="Objetivo de la misión del enjambre"
              placeholder="Describe un objetivo para repartir entre subagentes de distintas casas..."
              className="min-w-[240px] flex-1 rounded-lg border bg-transparent px-3.5 py-2 text-[13.5px] outline-none"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            />

            <div
              role="group"
              aria-label="Número de subagentes heterogéneos"
              className="inline-flex items-center rounded-lg p-0.5 text-[12.5px] font-medium"
              style={{ backgroundColor: pal.fondoHover }}
            >
              {([2, 3, 4] as const).map((n) => {
                const act = numAgentes === n;
                return (
                  <button
                    key={n}
                    type="button"
                    data-testid={`enjambre-num-${n}`}
                    aria-pressed={act}
                    onClick={() => setNumAgentes(n)}
                    className="rounded-md px-2.5 py-1.5 font-mono tabular-nums transition-colors"
                    style={{
                      backgroundColor: act ? pal.fondoActivo : "transparent",
                      color: act ? pal.tinta : pal.tintaSuave,
                    }}
                  >
                    {n} IAs
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              data-testid="enjambre-lanzar-boton"
              disabled={lanzando || bloqueoLeyDirecta || !objetivo.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-medium transition-opacity"
              style={{
                backgroundColor:
                  bloqueoLeyDirecta || !objetivo.trim() ? pal.fondoActivo : pal.acento,
                color:
                  bloqueoLeyDirecta || !objetivo.trim() ? pal.tintaSuave : pal.tintaSobreAcento,
                opacity: lanzando ? 0.65 : 1,
              }}
            >
              <Play className="size-3.5" strokeWidth={2} />
              <span>{lanzando ? "Lanzando..." : "Lanzar Enjambre"}</span>
            </button>
          </form>

          {bloqueoLeyDirecta && (
            <p
              data-testid="enjambre-bloqueo-direct-law"
              role="alert"
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium"
              style={{ color: pal.alerta }}
            >
              <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.8} />
              <span>Lanzamiento de enjambre bloqueado en Ley Directa / E-STOP.</span>
            </p>
          )}

          {aviso && (
            <p
              data-testid="enjambre-aviso"
              role={aviso.esError ? "alert" : "status"}
              className="text-[13px]"
              style={{ color: aviso.esError ? pal.alerta : pal.exito }}
            >
              {aviso.texto}
            </p>
          )}
        </section>

        {/* Selector de misiones recientes */}
        {misiones.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-y py-2.5" style={{ borderColor: pal.linea }}>
            {misiones.map((m) => {
              const sel = m.id === misionActiva?.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`enjambre-mision-tab-${m.id}`}
                  onClick={() => setMisionActivaId(m.id)}
                  className="inline-flex max-w-[260px] items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors"
                  style={{
                    backgroundColor: sel ? pal.fondoActivo : "transparent",
                    color: sel ? pal.tinta : pal.tintaSecundaria,
                  }}
                >
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: colorEstado(m.estado, pal) }}
                  />
                  <span className="truncate">{m.objetivo}</span>
                </button>
              );
            })}
          </div>
        )}

        {misionActiva && (
          <>
            {/* Barra de estado de la misión activa + Cancelar + Sello SHA-256 */}
            <section
              data-testid="enjambre-mision-activa"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-b py-3.5"
              style={{ borderColor: pal.linea }}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                    {misionActiva.objetivo}
                  </span>
                  <span
                    data-testid="enjambre-estado-badge"
                    className="rounded-md px-2 py-0.5 text-[11.5px] font-medium"
                    style={{
                      backgroundColor: pal.fondoHover,
                      color: colorEstado(misionActiva.estado, pal),
                    }}
                  >
                    {etiquetaEstadoMision(misionActiva.estado)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                  <span className="font-mono tabular-nums">{misionActiva.id}</span>
                  <span>Iniciada: {misionActiva.iniciadaEn}</span>
                  {misionActiva.reciboSha256 && (
                    <span
                      data-testid="enjambre-recibo-sha256"
                      className="inline-flex items-center gap-1 font-mono tabular-nums"
                      style={{ color: pal.tintaSecundaria }}
                    >
                      <ShieldCheck className="size-3.5" strokeWidth={1.7} style={{ color: pal.exito }} />
                      <span>sha256:{misionActiva.reciboSha256.slice(0, 16)}</span>
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                data-testid="enjambre-cancelar-boton"
                disabled={!puedeCancelar || cancelando}
                onClick={() => void cancelarMision()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-opacity"
                style={{
                  borderColor: puedeCancelar ? pal.alerta : pal.linea,
                  color: puedeCancelar ? pal.alerta : pal.tintaSuave,
                  opacity: puedeCancelar ? 1 : 0.5,
                }}
              >
                <Square className="size-3" strokeWidth={2} />
                <span>{cancelando ? "Cancelando..." : "Cancelar misión"}</span>
              </button>
            </section>

            {/* Diagrama SVG limpio de Topología Multi-Casa con <clipPath> + Roster con @lobehub/icons-static-svg */}
            <section aria-labelledby="enjambre-topo-titulo" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="enjambre-topo-titulo" className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                  Topología Multi-Casa en tiempo real
                </h2>
                {vc && (
                  <span
                    data-testid="enjambre-verificacion-cruzada"
                    className="inline-flex items-center gap-1.5 text-[12.5px]"
                    style={{ color: vc.aprobada ? pal.exito : pal.aviso }}
                  >
                    <CheckCircle2 className="size-3.5" strokeWidth={1.8} />
                    <span>
                      Verificación cruzada: {ETIQUETA_CASA[vc.casaVerificador]}{" "}
                      {verificadorEsOtraCasa ? "(casa independiente ≠ autores)" : "(en curso)"}
                    </span>
                  </span>
                )}
              </div>

              <div className="overflow-x-auto border-y py-3" style={{ borderColor: pal.linea }}>
                <svg
                  data-testid="enjambre-topologia-svg"
                  viewBox={`0 0 920 ${altoSvg}`}
                  role="img"
                  aria-label="Topología multi-casa del enjambre y flecha de verificación cruzada"
                  className="w-full min-w-[640px]"
                  style={{ height: altoSvg }}
                >
                  <defs>
                    <clipPath id="clip-enjambre-coord">
                      <rect x="16" y={centroY - 30} width="164" height="60" rx="8" />
                    </clipPath>
                    {autores.map((ag, idx) => {
                      const y = 18 + idx * 56;
                      return (
                        <clipPath key={`clip-${ag.id}`} id={`clip-ag-${idx}`}>
                          <rect x="268" y={y} width="336" height="46" rx="8" />
                        </clipPath>
                      );
                    })}
                    <clipPath id="clip-enjambre-verif">
                      <rect x="692" y={centroY - 36} width="212" height="72" rx="8" />
                    </clipPath>
                  </defs>

                  {/* Conexiones coordinador -> subagentes autores -> verificador multi-casa */}
                  {autores.map((ag, idx) => {
                    const yMid = 18 + idx * 56 + 23;
                    const strokeAg = colorEstado(ag.estado, pal);
                    return (
                      <g key={`edge-${ag.id}`}>
                        <path
                          d={`M 180 ${centroY} C 220 ${centroY}, 228 ${yMid}, 268 ${yMid}`}
                          fill="none"
                          stroke={pal.lineaFuerte}
                          strokeWidth="1.5"
                        />
                        {vc && (
                          <path
                            d={`M 604 ${yMid} C 646 ${yMid}, 652 ${centroY}, 692 ${centroY}`}
                            fill="none"
                            stroke={vc.aprobada ? pal.exito : strokeAg}
                            strokeWidth="1.6"
                            strokeDasharray="5 3"
                          />
                        )}
                      </g>
                    );
                  })}

                  {/* Nodo Coordinador Esme */}
                  <g>
                    <rect
                      x="16"
                      y={centroY - 30}
                      width="164"
                      height="60"
                      rx="8"
                      fill={pal.fondoComposer}
                      stroke={pal.acento}
                      strokeWidth="1.4"
                    />
                    <g clipPath="url(#clip-enjambre-coord)">
                      <text x="30" y={centroY - 4} fill={pal.tinta} fontSize="12.5" fontWeight="600">
                        Coordinador Esme
                      </text>
                      <text x="30" y={centroY + 14} fill={pal.tintaSuave} fontSize="11" fontFamily="monospace">
                        Ámbitos disjuntos
                      </text>
                    </g>
                  </g>

                  {/* Nodos Subagentes Autores Heterogéneos */}
                  {autores.map((ag, idx) => {
                    const y = 18 + idx * 56;
                    const stColor = colorEstado(ag.estado, pal);
                    const ambito = ag.propiedadExclusiva[0] ?? "ámbito asignado";
                    return (
                      <g key={ag.id}>
                        <rect
                          x="268"
                          y={y}
                          width="336"
                          height="46"
                          rx="8"
                          fill={pal.fondoPanel}
                          stroke={stColor}
                          strokeWidth="1.25"
                        />
                        <g clipPath={`url(#clip-ag-${idx})`}>
                          <circle cx="284" cy={y + 16} r="4" fill={stColor} />
                          <text x="296" y={y + 20} fill={pal.tinta} fontSize="12" fontWeight="600">
                            {ag.rol} · {ETIQUETA_CASA[ag.casa]}
                          </text>
                          <text x="280" y={y + 37} fill={pal.tintaSuave} fontSize="10.5" fontFamily="monospace">
                            {ambito} · {ag.estado}
                          </text>
                        </g>
                      </g>
                    );
                  })}

                  {/* Nodo Verificador Cruzado Multi-Casa */}
                  {vc && (
                    <g>
                      <rect
                        x="692"
                        y={centroY - 36}
                        width="212"
                        height="72"
                        rx="8"
                        fill={pal.fondoComposer}
                        stroke={vc.aprobada ? pal.exito : pal.aviso}
                        strokeWidth="1.5"
                      />
                      <g clipPath="url(#clip-enjambre-verif)">
                        <text x="706" y={centroY - 12} fill={vc.aprobada ? pal.exito : pal.aviso} fontSize="11.5" fontWeight="600">
                          Verificación Cruzada
                        </text>
                        <text x="706" y={centroY + 6} fill={pal.tinta} fontSize="12.5" fontWeight="600">
                          {ETIQUETA_CASA[vc.casaVerificador]}
                        </text>
                        <text x="706" y={centroY + 24} fill={pal.tintaSuave} fontSize="10.5" fontFamily="monospace">
                          {vc.aprobada ? "Aprobada · casa ≠ autor" : "Pendiente · casa ≠ autor"}
                        </text>
                      </g>
                    </g>
                  )}
                </svg>
              </div>

              {/* Roster detallado con marcas reales @lobehub/icons-static-svg */}
              <div className="border-t" style={{ borderColor: pal.linea }}>
                {autores.map((ag) => (
                  <div
                    key={`row-${ag.id}`}
                    data-testid={`enjambre-agente-${ag.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 border-b py-2.5 last:border-b-0"
                    style={{ borderColor: pal.linea }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <IconoCasa casa={ag.casa} tamano={17} />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                          {ag.rol} · <span style={{ color: pal.tintaSecundaria }}>{ETIQUETA_CASA[ag.casa]}</span>
                        </p>
                        <p className="truncate font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                          Propiedad exclusiva: {ag.propiedadExclusiva.join(", ")}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-4 font-mono text-[11.5px] tabular-nums">
                      <span style={{ color: pal.tintaSuave }}>{ag.duracionMs} ms</span>
                      <span style={{ color: pal.tintaSuave }}>{ag.tokens} tok</span>
                      <span style={{ color: colorEstado(ag.estado, pal) }}>{ag.estado}</span>
                    </div>
                  </div>
                ))}
                {vc && (
                  <div
                    data-testid="enjambre-verificador-fila"
                    className="flex flex-wrap items-center justify-between gap-3 border-t py-2.5"
                    style={{ borderColor: pal.linea }}
                  >
                    <div className="flex items-center gap-2.5">
                      <IconoCasa casa={vc.casaVerificador} tamano={17} />
                      <div>
                        <p className="text-[13px] font-medium" style={{ color: pal.tinta }}>
                          Verificador independiente · {ETIQUETA_CASA[vc.casaVerificador]}
                        </p>
                        <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
                          {vc.hallazgos.length === 0
                            ? "0 hallazgos pendientes · separación estricta de casa autora y casa verificadora."
                            : `${vc.hallazgos.length} ${vc.hallazgos.length === 1 ? "hallazgo" : "hallazgos"}: ${vc.hallazgos.join(" · ")}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-4 font-mono text-[11.5px] tabular-nums">
                      {agenteVerificador && (
                        <>
                          <span style={{ color: pal.tintaSuave }}>{agenteVerificador.duracionMs} ms</span>
                          <span style={{ color: pal.tintaSuave }}>{agenteVerificador.tokens} tok</span>
                        </>
                      )}
                      <span style={{ color: vc.aprobada ? pal.exito : pal.aviso }}>
                        {vc.aprobada ? "aprobada" : "en revisión"}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Mission Control vivo: Treemap de contexto, Gantt + afinidad y decisión táctil */}
            <MissionControlPanel mision={misionActiva} paleta={pal} />

            {/* Tablero virtualizado de mensajes del Enjambre (@tanstack/react-virtual) */}
            <section aria-labelledby="enjambre-tablero-titulo" className="space-y-2.5 border-t pt-5" style={{ borderColor: pal.linea }}>
              <div className="flex items-center justify-between gap-2">
                <h2 id="enjambre-tablero-titulo" className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                  Tablero de mensajes del enjambre
                </h2>
                <span className="font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                  {mensajes.length} {mensajes.length === 1 ? "mensaje" : "mensajes"}
                </span>
              </div>

              <div
                ref={tableroScrollRef}
                data-testid="enjambre-tablero-virtual"
                className="max-h-[260px] overflow-y-auto border-y"
                style={{ borderColor: pal.linea }}
              >
                {usarFallbackLista ? (
                  <div>
                    {mensajes.map((msg, idx) => (
                      <div
                        key={`fb-${msg.seq}-${idx}`}
                        className="flex flex-wrap items-baseline justify-between gap-2 border-b py-2.5 text-[13px] last:border-b-0"
                        style={{ borderColor: pal.linea }}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="mr-2 font-mono text-[11.5px] tabular-nums" style={{ color: pal.acentoTexto }}>
                            #{msg.seq}
                          </span>
                          <span className="mr-2 font-medium" style={{ color: pal.tinta }}>
                            {msg.agente}
                          </span>
                          <span style={{ color: pal.tintaSecundaria }}>{msg.texto}</span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                          {msg.en}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
                    {filasVirtuales.map((vItem) => {
                      const msg = mensajes[vItem.index]!;
                      return (
                        <div
                          key={vItem.key}
                          className="absolute top-0 left-0 flex w-full items-baseline justify-between gap-2 border-b py-2.5 text-[13px]"
                          style={{
                            borderColor: pal.linea,
                            transform: `translateY(${vItem.start}px)`,
                          }}
                        >
                          <div className="min-w-0 flex-1 truncate">
                            <span className="mr-2 font-mono text-[11.5px] tabular-nums" style={{ color: pal.acentoTexto }}>
                              #{msg.seq}
                            </span>
                            <span className="mr-2 font-medium" style={{ color: pal.tinta }}>
                              {msg.agente}
                            </span>
                            <span style={{ color: pal.tintaSecundaria }}>{msg.texto}</span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                            {msg.en}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
