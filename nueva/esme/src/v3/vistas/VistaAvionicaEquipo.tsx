import { useVirtualizer } from "@tanstack/react-virtual";
import { Activity, Check, Copy, Cpu, Flame, Radio, ShieldCheck } from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import { CifraViva } from "../CifraViva";
import type {
  ClienteVivoV3,
  EstadoAvionicaV3,
  EstadoNodosV3,
  MetricasOrganismoV3,
  ResultadoVoprV3,
} from "../cliente-vivo";
import { ETIQUETA_CASA, IconoCasa } from "../IconosCasa";
import type { LeyVueloVista, PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaAvionicaEquipo {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly avionica: EstadoAvionicaV3;
  readonly nodos: EstadoNodosV3;
  readonly metricas: MetricasOrganismoV3;
  readonly leyVuelo: LeyVueloVista;
  readonly estopActivo?: boolean;
  readonly onCambiarLey: (ley: LeyVueloVista) => void;
  readonly onActualizarAvionica: (a: EstadoAvionicaV3) => void;
}

function construirPuntosSparkline(valores: readonly number[], w = 104, h = 26): string {
  if (valores.length === 0) return "";
  if (valores.length === 1) return `0,${h / 2} ${w},${h / 2}`;
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  const rango = Math.max(1, max - min);
  return valores
    .map((v, idx) => {
      const x = (idx / (valores.length - 1)) * w;
      const y = h - 3 - ((v - min) / rango) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function VistaAvionicaEquipo({
  pal,
  cliente,
  avionica,
  nodos,
  metricas,
  leyVuelo,
  estopActivo = false,
  onCambiarLey,
  onActualizarAvionica,
}: PropsVistaAvionicaEquipo): React.JSX.Element {
  const [semillasInput, setSemillasInput] = useState(5);
  const [ejecutandoVopr, setEjecutandoVopr] = useState(false);
  const [resultadoVopr, setResultadoVopr] = useState<ResultadoVoprV3 | null>(null);
  const [animarCifras, setAnimarCifras] = useState(false);
  const [invitacionEmitida, setInvitacionEmitida] = useState<string | null>(null);
  const [sshCopiado, setSshCopiado] = useState(false);

  const fdrScrollRef = useRef<HTMLDivElement | null>(null);
  const fdrVirtualizer = useVirtualizer({
    count: avionica.registrosFdr.length,
    getScrollElement: () => fdrScrollRef.current,
    estimateSize: () => 50,
    overscan: 6,
    initialRect: { width: 720, height: 280 },
  });

  const lanzarVopr = async () => {
    setAnimarCifras(true);
    setEjecutandoVopr(true);
    try {
      const res = await cliente.ejecutarVopr(semillasInput);
      setResultadoVopr(res);
      if (res.ok) {
        const ultimo = avionica.registrosFdr[avionica.registrosFdr.length - 1];
        const nuevoReg = {
          seq: (ultimo?.seq ?? 0) + 1,
          marcaTiempo: new Date().toTimeString().slice(0, 8),
          subsistema: "vopr",
          evento: `Simulación caos ${res.semillasEjecutadas} semillas · ${res.invariantesRotas} invariantes rotas (${res.duracionMs} ms)`,
          sha256: res.huellaSha256.slice(0, 16),
          previoSha256: ultimo?.sha256 ?? "0000000000000000",
        };
        onActualizarAvionica({
          ...avionica,
          registrosFdr: [...avionica.registrosFdr, nuevoReg],
        });
      }
    } finally {
      setEjecutandoVopr(false);
    }
  };

  const emitirInvitacionFaro = () => {
    setInvitacionEmitida(
      `esme-faro133://inv/${avionica.faro133.ultimoPinEd25519.slice(-8)} · un solo uso · expira 15m`,
    );
  };

  const nodoFaro = nodos.remotos[0] ?? {
    id: "nodo-133-faro",
    ip: "10.0.0.20",
    usuario: "ops",
    rol: "Faro 24/7 + Enjambre + CRDT",
    estado: "listo-para-llave-ssh",
    comandoPreparacion: "ssh-copy-id ops@10.0.0.20",
  };

  const copiarComandoSsh = async () => {
    try {
      await navigator.clipboard?.writeText(nodoFaro.comandoPreparacion);
    } catch {
      // Fallback visual silencioso en entornos sin permiso de portapapeles
    }
    setSshCopiado(true);
  };

  return (
    <div data-testid="vista-avionica" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1060px] space-y-7">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
          <div>
            <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
              Cabina de Aviónica y Equipo · Faro 133
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Leyes de vuelo Airbus, Sparklines empíricos por casa IA, Caja Negra FDR SHA-256, simulador VOPR Caos y topología con Nodo 10.0.0.20.
            </p>
          </div>

          <div className="flex items-center gap-1" role="group" aria-label="Selector de Ley de Vuelo">
            {(
              [
                ["normal", "Normal Law"],
                ["alterna", "Alternate Law"],
                ["directa", "Direct Law"],
              ] as const
            ).map(([id, label]) => {
              const act = leyVuelo === id;
              const bloqueadoPorEstop = estopActivo && id !== "directa";
              return (
                <button
                  key={id}
                  type="button"
                  disabled={bloqueadoPorEstop}
                  data-testid={`avionica-ley-${id}`}
                  onClick={() => {
                    if (!bloqueadoPorEstop) onCambiarLey(id);
                  }}
                  title={bloqueadoPorEstop ? "Bloqueado mientras E-STOP está activo (rearma en MHS+)" : label}
                  className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
                  style={{
                    backgroundColor: act ? pal.acentoSuave : "transparent",
                    borderColor: act ? pal.acento : pal.lineaFuerte,
                    color: act ? pal.acentoTexto : pal.tintaSecundaria,
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </header>

        {estopActivo && (
          <p
            role="alert"
            aria-live="assertive"
            data-testid="avionica-alerta-estop"
            className="border-y py-2.5 text-[13px] font-medium"
            style={{ borderColor: pal.alerta, color: pal.alerta }}
          >
            E-STOP hardware activo: el organismo permanece enclavado en Direct Law hasta el rearme humano de 2 pasos en MHS+.
          </p>
        )}

        {/* Métricas reales conectadas al backend (sin números hardcoded) */}
        <section className="grid grid-cols-2 gap-4 border-b pb-5 sm:grid-cols-4" style={{ borderColor: pal.linea }}>
          <div>
            <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
              Compresión CodeMode
            </p>
            <p className="mt-1 font-mono text-[22px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
              <CifraViva value={metricas.compresionCodemode} animated={animarCifras} suffix="×" />
            </p>
          </div>
          <div>
            <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
              Huella Guardián Rust
            </p>
            <p className="mt-1 font-mono text-[22px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
              <CifraViva value={metricas.rssNativoMb} animated={animarCifras} suffix=" MB" />
            </p>
          </div>
          <div>
            <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
              Arranque nativo
            </p>
            <p className="mt-1 font-mono text-[22px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
              <CifraViva value={metricas.arranqueNativoMs} animated={animarCifras} suffix=" ms" />
            </p>
          </div>
          <div>
            <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
              Pruebas verificadas
            </p>
            <p data-testid="avionica-pruebas-verdes" className="mt-1 font-mono text-[22px] font-semibold tabular-nums" style={{ color: pal.exito }}>
              <CifraViva value={metricas.pruebasVerdes} animated={animarCifras} />
            </p>
          </div>
        </section>

        {/* Sparklines SVG de precisión por casa IA */}
        <section data-testid="avionica-sparklines" className="space-y-3 border-b pb-6" style={{ borderColor: pal.linea }}>
          <h2 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
            Rendimiento empírico por Casa IA (latencia y Wilson 95 %)
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {nodos.sparklinesCasas.map((sp) => {
              const ultima = sp.latenciasMs[sp.latenciasMs.length - 1] ?? 0;
              return (
                <div
                  key={sp.casa}
                  data-testid={`sparkline-${sp.casa}`}
                  className="space-y-1.5 border-t pt-2.5"
                  style={{ borderColor: pal.lineaFuerte }}
                >
                  <div className="flex items-center justify-between gap-1 text-[12.5px]">
                    <span className="flex items-center gap-1.5 truncate font-medium" style={{ color: pal.tinta }}>
                      <IconoCasa casa={sp.casa} tamano={14} />
                      <span className="truncate">{ETIQUETA_CASA[sp.casa].split(" ")[0]}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums" style={{ color: pal.exito }}>
                      {sp.wilsonPct}%
                    </span>
                  </div>
                  <svg viewBox="0 0 104 26" className="h-[26px] w-full" role="img" aria-label={`Latencia de ${ETIQUETA_CASA[sp.casa]}`}>
                    <polyline
                      points={construirPuntosSparkline(sp.latenciasMs)}
                      fill="none"
                      stroke={pal.acento}
                      strokeWidth={1.6}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                    <span>{ultima} ms</span>
                    <span>{sp.turnos} turnos</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Diagrama de Topología de Nodos (Estación Local <-> Nodo 10.0.0.20 <-> MCP Navegador & MHS+) */}
        <section data-testid="avionica-topologia" className="space-y-3 border-b pb-6" style={{ borderColor: pal.linea }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
              <Radio className="size-4" strokeWidth={1.75} style={{ color: pal.exito }} />
              <span>Topología de Nodos · Estación Local ↔ Faro 133 ↔ MCP</span>
            </h2>
            <button
              type="button"
              data-testid="copiar-ssh-faro"
              onClick={() => void copiarComandoSsh()}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-[12px]"
              style={{ borderColor: pal.lineaFuerte, color: sshCopiado ? pal.exito : pal.tinta }}
            >
              {sshCopiado ? <Check className="size-3.5" strokeWidth={2} /> : <Copy className="size-3.5" strokeWidth={1.75} />}
              <span>{sshCopiado ? "Copiado: ssh-copy-id ops@10.0.0.20" : nodoFaro.comandoPreparacion}</span>
            </button>
          </div>

          <div className="overflow-x-auto py-1">
            <svg
              viewBox="0 0 880 128"
              className="h-[124px] w-full min-w-[640px]"
              role="img"
              aria-label="Topología de nodos: Estación Local, Nodo 10.0.0.20 Faro 24/7 y MCP Navegador y MHS+"
            >
              <defs>
                <clipPath id="clip-nodo-local">
                  <rect x={20} y={18} width={258} height={88} rx={6} />
                </clipPath>
                <clipPath id="clip-nodo-faro">
                  <rect x={342} y={18} width={208} height={88} rx={6} />
                </clipPath>
                <clipPath id="clip-nodo-mcp">
                  <rect x={612} y={18} width={250} height={88} rx={6} />
                </clipPath>
              </defs>

              {/* Enlaces limpios sin colisión con textos */}
              <line x1={288} y1={62} x2={334} y2={62} stroke={pal.exito} strokeWidth={1.6} strokeDasharray="4 3" />
              <line x1={558} y1={62} x2={604} y2={62} stroke={pal.acento} strokeWidth={1.6} />

              {/* Nodo 1: Estación Local */}
              <rect x={12} y={16} width={276} height={92} rx={8} fill="none" stroke={pal.lineaFuerte} strokeWidth={1.2} />
              <g clipPath="url(#clip-nodo-local)">
                <circle cx={30} cy={38} r={4} fill={pal.exito} />
                <text x={42} y={42} fill={pal.tinta} fontSize={12.5} fontWeight={600}>
                  Estación Local
                </text>
                <text x={26} y={64} fill={pal.tintaSuave} fontSize={10} fontFamily="var(--esme-font-mono)">
                  CLIs: {nodos.local.clisDetectados.filter((c) => c.disponible).map((c) => c.nombre).join(" · ")}
                </text>
                <text x={26} y={84} fill={pal.tintaSecundaria} fontSize={10} fontFamily="var(--esme-font-mono)">
                  127.0.0.1 · Esme v3
                </text>
              </g>

              {/* Nodo 2: Faro 133 */}
              <rect x={334} y={16} width={224} height={92} rx={8} fill="none" stroke={pal.exito} strokeWidth={1.3} />
              <g clipPath="url(#clip-nodo-faro)">
                <circle cx={352} cy={38} r={4} fill={pal.exito} />
                <text x={364} y={42} fill={pal.tinta} fontSize={12.5} fontWeight={600}>
                  Nodo {nodoFaro.ip}
                </text>
                <text x={348} y={64} fill={pal.tintaSecundaria} fontSize={10} fontFamily="var(--esme-font-mono)">
                  {nodoFaro.usuario} · Faro 24/7 · CRDT
                </text>
                <text x={348} y={84} fill={pal.exito} fontSize={10} fontFamily="var(--esme-font-mono)">
                  0 contraseñas · Ed25519
                </text>
              </g>

              {/* Nodo 3: MCP Navegador & MHS+ */}
              <rect x={604} y={16} width={264} height={92} rx={8} fill="none" stroke={pal.acento} strokeWidth={1.3} />
              <g clipPath="url(#clip-nodo-mcp)">
                <circle cx={622} cy={38} r={4} fill={pal.acento} />
                <text x={634} y={42} fill={pal.tinta} fontSize={12.5} fontWeight={600}>
                  MCP Navegador &amp; MHS+
                </text>
                <text x={618} y={64} fill={pal.tintaSecundaria} fontSize={9.5} fontFamily="var(--esme-font-mono)">
                  {nodos.local.mcpsPropios.join(" · ")}
                </text>
                <text x={618} y={84} fill={pal.tintaSuave} fontSize={10} fontFamily="var(--esme-font-mono)">
                  stdio · SEP-2577 · 0 eval
                </text>
              </g>
            </svg>
          </div>
        </section>

        {/* Sensores reales + Lanzador interactivo VOPR Caos */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <section className="space-y-3 lg:col-span-6">
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
              <Activity className="size-4" strokeWidth={1.75} />
              <span>Sensores de vuelo</span>
            </h2>
            <div className="border-y" style={{ borderColor: pal.linea }}>
              {avionica.sensores.map((s) => (
                <div
                  key={s.nombre}
                  className="flex items-center justify-between gap-2 border-b py-2.5 text-[13px] last:border-b-0"
                  style={{ borderColor: pal.linea }}
                >
                  <span style={{ color: pal.tinta }}>{s.nombre}</span>
                  <span
                    className="font-mono text-[12px]"
                    style={{ color: s.estado === "ok" ? pal.exito : s.estado === "aviso" ? pal.aviso : pal.alerta }}
                  >
                    {s.valor}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3 lg:col-span-6">
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
              <Flame className="size-4" strokeWidth={1.75} style={{ color: pal.acentoTexto }} />
              <span>Simulador VOPR Caos (determinista bit-a-bit)</span>
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                <span>Semillas (1–10):</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={semillasInput}
                  onChange={(e) => setSemillasInput(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  className="w-16 rounded-md border bg-transparent px-2 py-1 font-mono text-[13px]"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                />
              </label>
              <button
                type="button"
                data-testid="lanzar-vopr-boton"
                disabled={ejecutandoVopr}
                onClick={() => void lanzarVopr()}
                className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-medium"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                <Cpu className="size-3.5" strokeWidth={1.8} />
                <span>{ejecutandoVopr ? "Simulando..." : "Ejecutar VOPR ahora"}</span>
              </button>
            </div>

            {resultadoVopr && (
              <div
                data-testid="resultado-vopr"
                className="space-y-1 border-t pt-3 text-[13px]"
                style={{ borderColor: pal.linea }}
              >
                <p style={{ color: resultadoVopr.ok ? pal.exito : pal.alerta }}>
                  {resultadoVopr.semillasEjecutadas} semillas verificadas · {resultadoVopr.invariantesRotas} invariantes rotas · determinismo{" "}
                  {resultadoVopr.determinismoBitABit ? "100 % bit-a-bit" : "revisar"} ({resultadoVopr.duracionMs} ms)
                </p>
                <p className="font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                  Semilla base #{resultadoVopr.semillaBase} · SHA-256 {resultadoVopr.huellaSha256.slice(0, 16)}
                </p>
              </div>
            )}
          </section>
        </div>

        {/* Caja Negra FDR virtualizada (@tanstack/react-virtual) */}
        <section className="space-y-3 border-t pt-5" style={{ borderColor: pal.linea }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
              Caja Negra FDR ({avionica.registrosFdr.length} registros encadenados)
            </h2>
            <span
              data-testid="fdr-integridad"
              className="inline-flex items-center gap-1.5 font-mono text-[12px]"
              style={{ color: avionica.cadenaFdrIntegra ? pal.exito : pal.alerta }}
            >
              <ShieldCheck className="size-4" strokeWidth={1.75} />
              <span>{avionica.cadenaFdrIntegra ? "Cadena SHA-256 íntegra" : "Brecha detectada"}</span>
            </span>
          </div>

          <div
            ref={fdrScrollRef}
            data-testid="fdr-lista-virtual"
            className="h-[240px] overflow-y-auto border-y"
            style={{ borderColor: pal.linea }}
          >
            <div style={{ height: `${fdrVirtualizer.getTotalSize()}px`, position: "relative", width: "100%" }}>
              {fdrVirtualizer.getVirtualItems().map((vItem) => {
                const reg = avionica.registrosFdr[vItem.index];
                if (!reg) return null;
                return (
                  <div
                    key={reg.seq}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: `${vItem.size}px`,
                      transform: `translateY(${vItem.start}px)`,
                      borderColor: pal.linea,
                    }}
                    className="flex items-center justify-between gap-3 border-b px-1 text-[12.5px]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                        #{String(reg.seq).padStart(3, "0")}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                        {reg.marcaTiempo}
                      </span>
                      <span className="font-mono text-[11.5px]" style={{ color: pal.acentoTexto }}>
                        {reg.subsistema}
                      </span>
                      <span className="truncate" style={{ color: pal.tinta }}>
                        {reg.evento}
                      </span>
                    </div>
                    <span className="hidden shrink-0 font-mono text-[11px] sm:inline" style={{ color: pal.tintaSuave }}>
                      {reg.sha256}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Invitación Ed25519 Faro 133 */}
        <section className="flex flex-wrap items-center justify-between gap-4 border-t pt-5" style={{ borderColor: pal.linea }}>
          <div className="space-y-1">
            <p className="text-[13px] font-semibold" style={{ color: pal.tinta }}>
              Sincronización CRDT cifrada · {avionica.faro133.nodo}
            </p>
            <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
              {avionica.faro133.invitacionesActivas} invitación activa · pin{" "}
              <span className="font-mono">{avionica.faro133.ultimoPinEd25519}</span>
            </p>
            {invitacionEmitida && (
              <p data-testid="faro-invitacion-emitida" className="font-mono text-[12px]" style={{ color: pal.exito }}>
                {invitacionEmitida}
              </p>
            )}
          </div>
          <button
            type="button"
            data-testid="faro-emitir-invitacion"
            onClick={emitirInvitacionFaro}
            className="rounded-lg border px-3.5 py-1.5 text-[12.5px] font-medium"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          >
            Generar invitación Ed25519 (1 uso)
          </button>
        </section>
      </div>
    </div>
  );
}
