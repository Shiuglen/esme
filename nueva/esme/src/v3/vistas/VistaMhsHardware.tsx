import {
  Activity,
  AlertOctagon,
  Cpu,
  KeyRound,
  Play,
  ShieldCheck,
  Thermometer,
  Zap,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import { CifraViva } from "../CifraViva";
import type {
  ClienteVivoV3,
  DispositivoMhsV3,
  EstadoDispositivosMhsV3,
  RespuestaSimularMhsV3,
  Vec3Mm,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaMhsHardware {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly estadoMhs: EstadoDispositivosMhsV3;
  readonly onActualizarMhs: (e: EstadoDispositivosMhsV3) => void;
  readonly onActivarEstopGlobal: (motivo: string) => void;
  readonly onRearmeExitosoGlobal: () => void;
}

/** Proyección isométrica limpia normalizada entre `minLim` y `maxLim` (soporta ejes negativos como brazo 6-DOF [-400..400] mm). */
export function proyectarIso(
  p: Vec3Mm,
  minLim: Vec3Mm,
  maxLim: Vec3Mm,
): { readonly x: number; readonly y: number } {
  const rx = Math.max(1, maxLim[0] - minLim[0]);
  const ry = Math.max(1, maxLim[1] - minLim[1]);
  const rz = Math.max(1, maxLim[2] - minLim[2]);
  const nx = Math.max(0, Math.min(1, (p[0] - minLim[0]) / rx));
  const ny = Math.max(0, Math.min(1, (p[1] - minLim[1]) / ry));
  const nz = Math.max(0, Math.min(1, (p[2] - minLim[2]) / rz));
  const sx = 220 + (nx - ny) * 145;
  const sy = 215 + (nx + ny) * 48 - nz * 118;
  return { x: Number(sx.toFixed(1)), y: Number(sy.toFixed(1)) };
}

export function VistaMhsHardware({
  pal,
  cliente,
  estadoMhs,
  onActualizarMhs,
  onActivarEstopGlobal,
  onRearmeExitosoGlobal,
}: PropsVistaMhsHardware): React.JSX.Element {
  const [dispId, setDispId] = useState<string>(estadoMhs.dispositivos[0]?.id ?? "");
  const [destinoX, setDestinoX] = useState(195);
  const [destinoY, setDestinoY] = useState(145);
  const [destinoZ, setDestinoZ] = useState(175);
  const [simulando, setSimulando] = useState(false);
  const [ejecutando, setEjecutando] = useState(false);
  const [simulacion, setSimulacion] = useState<RespuestaSimularMhsV3 | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [animarCifras, setAnimarCifras] = useState(false);

  // Rearme humano en 2 factores
  const [operador, setOperador] = useState("operador-local");
  const [conf1, setConf1] = useState("");
  const [conf2, setConf2] = useState("");
  const [rearmando, setRearmando] = useState(false);

  const disp: DispositivoMhsV3 | undefined =
    estadoMhs.dispositivos.find((d) => d.id === dispId) ?? estadoMhs.dispositivos[0];

  const seleccionarDispositivo = (d: DispositivoMhsV3) => {
    setDispId(d.id);
    setSimulacion(null);
    setAviso(null);
    const [x, y, z] = d.telemetria.posicionMm;
    const [minX, minY, minZ] = d.envelope.limitesMm.min;
    const [maxX, maxY, maxZ] = d.envelope.limitesMm.max;
    setDestinoX(Math.max(minX + 10, Math.min(maxX - 10, Math.round(x + 30))));
    setDestinoY(Math.max(minY + 10, Math.min(maxY - 10, Math.round(y + 20))));
    setDestinoZ(Math.max(minZ + 10, Math.min(maxZ - 10, Math.round(z + 15))));
  };

  const simularGemelo = async () => {
    if (!disp) return;
    setAnimarCifras(true);
    setSimulando(true);
    try {
      const res = await cliente.simularMhs({
        dispositivoId: disp.id,
        comando: "mover_lineal",
        parametros: { x: destinoX, y: destinoY, z: destinoZ },
      });
      setSimulacion(res);
      if (!res.ok || !res.seguro) {
        setAviso(res.motivoRechazo ?? res.error ?? "Simulación rechazada por el Envelope 4D.");
      } else {
        setAviso(
          `Gemelo Digital aprobado · margen ${res.margenColisionMm} mm · Ticket ${res.sha256.slice(0, 12)} listo.`,
        );
      }
    } finally {
      setSimulando(false);
    }
  };

  const ejecutarConTicket = async () => {
    if (!disp || !simulacion || !simulacion.seguro || estadoMhs.estopActivo) return;
    setAnimarCifras(true);
    setEjecutando(true);
    try {
      const res = await cliente.ejecutarMhs({
        dispositivoId: disp.id,
        simulacionId: simulacion.simulacionId,
      });
      setAviso(res.mensaje);
      if (res.ok && res.ejecutado) {
        const nuevaPos: Vec3Mm = res.nuevaPosicionMm ?? [destinoX, destinoY, destinoZ];
        onActualizarMhs({
          ...estadoMhs,
          dispositivos: estadoMhs.dispositivos.map((d) =>
            d.id === disp.id
              ? { ...d, telemetria: { ...d.telemetria, posicionMm: nuevaPos } }
              : d,
          ),
        });
        // Ticket single-use consumido
        setSimulacion(null);
      }
    } finally {
      setEjecutando(false);
    }
  };

  const dispararEstop = async () => {
    const motivo = "Parada de emergencia E-STOP activada desde Cabina MHS+";
    onActivarEstopGlobal(motivo);
    setSimulacion(null);
    setAviso("E-STOP latched (< 1 ms): actuadores cortados y organismo en Direct Law.");
    try {
      const res = await cliente.activarEstopMhs({ motivo });
      if (!res.ok) {
        setAviso(
          `E-STOP activado localmente (Direct Law), pero el servidor reportó error: ${res.error ?? "fallo remoto"}. Verifica parada física del hardware.`,
        );
      }
    } catch {
      setAviso("E-STOP activado localmente (Direct Law), pero falló la confirmación del servidor. Verifica parada física.");
    }
  };

  const rearmarSistema = async (e: React.FormEvent) => {
    e.preventDefault();
    setRearmando(true);
    try {
      const res = await cliente.rearmarMhs({
        confirmacionHumana1: conf1,
        confirmacionHumana2: conf2,
        operador,
      });
      if (res.ok && !res.estopActivo) {
        onRearmeExitosoGlobal();
        setConf1("");
        setConf2("");
        setAviso(`Rearme humano 2FA validado por ${operador}. Envelope 4D operativo.`);
      } else {
        setAviso(res.error ?? "Rearme denegado: verifica las 2 confirmaciones explícitas distintas.");
      }
    } finally {
      setRearmando(false);
    }
  };

  const minLim: Vec3Mm = disp?.envelope.limitesMm.min ?? [0, 0, 0];
  const maxLim: Vec3Mm = disp?.envelope.limitesMm.max ?? [400, 400, 320];
  const pt = (p: Vec3Mm) => proyectarIso(p, minLim, maxLim);

  // Vértices del volumen seguro 3D desde minLim hasta maxLim (incluyendo ejes negativos)
  const v000 = pt([minLim[0], minLim[1], minLim[2]]);
  const v100 = pt([maxLim[0], minLim[1], minLim[2]]);
  const v010 = pt([minLim[0], maxLim[1], minLim[2]]);
  const v110 = pt([maxLim[0], maxLim[1], minLim[2]]);
  const v001 = pt([minLim[0], minLim[1], maxLim[2]]);
  const v101 = pt([maxLim[0], minLim[1], maxLim[2]]);
  const v011 = pt([minLim[0], maxLim[1], maxLim[2]]);
  const v111 = pt([maxLim[0], maxLim[1], maxLim[2]]);

  const posActualIso = disp ? pt(disp.telemetria.posicionMm) : v000;
  const puntosTrayectoria = (simulacion?.trayectoriaMm ?? []).map((p) => {
    const pr = pt(p);
    return `${pr.x},${pr.y}`;
  });

  const puedeEjecutar = Boolean(
    disp && simulacion && simulacion.ok && simulacion.seguro && !estadoMhs.estopActivo && !ejecutando,
  );

  return (
    <div data-testid="vista-mhs-hardware" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1060px] space-y-6">
        {/* Cabecera + Interruptor táctil prominente E-STOP */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
          <div>
            <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
              ESME MHS+ · Hardware y Envelope 4D
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Estándar abierto físico: pre-simulación obligatoria en Gemelo Digital (ticket SHA-256 single-use), zonas de exclusión AABB, watchdog y E-STOP latched.
            </p>
          </div>

          <button
            type="button"
            data-testid="mhs-estop-boton"
            onClick={() => void dispararEstop()}
            className="inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-[13.5px] font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: "#C81E1E",
              borderColor: "#FF6E5C",
              color: "#FFFDF9",
            }}
          >
            <AlertOctagon className="size-4" strokeWidth={2.2} />
            <span>{estadoMhs.estopActivo ? "E-STOP ACTIVO · DIRECT LAW" : "PARADA DE EMERGENCIA · E-STOP"}</span>
          </button>
        </header>

        {/* Panel de Rearme Humano 2FA cuando E-STOP está latched */}
        {estadoMhs.estopActivo && (
          <section
            role="alert"
            aria-live="assertive"
            data-testid="mhs-panel-rearme"
            className="space-y-3 border-y py-4"
            style={{ borderColor: pal.alerta, backgroundColor: pal.acentoSuave }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: pal.tinta }}>
                <KeyRound className="size-4" strokeWidth={1.9} style={{ color: pal.alerta }} />
                <span>Rearme humano obligatorio en 2 pasos (bloqueado para agentes vía MCP)</span>
              </p>
              <span className="font-mono text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
                {estadoMhs.motivoEstop ?? "E-STOP latched"}
              </span>
            </div>

            <form onSubmit={(e) => void rearmarSistema(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <input
                type="text"
                data-testid="mhs-rearme-operador"
                aria-label="Operador humano"
                value={operador}
                onChange={(e) => setOperador(e.target.value)}
                placeholder="Operador"
                className="rounded-lg border bg-transparent px-3 py-1.5 text-[13px] outline-none sm:col-span-3"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              />
              <input
                type="text"
                data-testid="mhs-rearme-conf1"
                aria-label="Primera confirmación física"
                value={conf1}
                onChange={(e) => setConf1(e.target.value)}
                placeholder="Factor 1 (ej. AREA-DESPEJADA)"
                className="rounded-lg border bg-transparent px-3 py-1.5 font-mono text-[12.5px] outline-none sm:col-span-3"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              />
              <input
                type="text"
                data-testid="mhs-rearme-conf2"
                aria-label="Segunda confirmación física"
                value={conf2}
                onChange={(e) => setConf2(e.target.value)}
                placeholder="Factor 2 (ej. LLAVE-FISICA-OK)"
                className="rounded-lg border bg-transparent px-3 py-1.5 font-mono text-[12.5px] outline-none sm:col-span-3"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              />
              <button
                type="submit"
                data-testid="mhs-rearmar-boton"
                disabled={rearmando}
                className="rounded-lg px-3 py-1.5 text-[13px] font-medium sm:col-span-3"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                {rearmando ? "Validando 2FA..." : "Rearmar sistema (2 pasos)"}
              </button>
            </form>
          </section>
        )}

        {/* Selector limpio de los 6 dispositivos MHS+ */}
        <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6" role="radiogroup" aria-label="Dispositivos MHS+">
          {estadoMhs.dispositivos.map((d) => {
            const act = disp?.id === d.id;
            return (
              <button
                key={d.id}
                type="button"
                role="radio"
                aria-checked={act}
                data-testid={`mhs-disp-${d.id}`}
                onClick={() => seleccionarDispositivo(d)}
                className="space-y-1 border-t pt-2.5 pb-1 text-left transition-opacity hover:opacity-90"
                style={{ borderColor: act ? pal.acento : pal.lineaFuerte }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[13px] font-semibold" style={{ color: act ? pal.acentoTexto : pal.tinta }}>
                    {d.nombre}
                  </span>
                  <span
                    className="size-2 shrink-0 rounded-full"
                    title={d.latidoOk ? "Latido dead-man OK" : "Latido vencido"}
                    style={{ backgroundColor: estadoMhs.estopActivo ? pal.alerta : d.latidoOk ? pal.exito : pal.aviso }}
                  />
                </div>
                <p className="truncate font-mono text-[10.5px]" style={{ color: pal.tintaSuave }}>
                  {d.firmaEd25519.slice(0, 16)}
                </p>
              </button>
            );
          })}
        </section>

        {disp && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Visualizador SVG Isométrico de precisión Teenage Engineering (Envelope 4D + Zonas AABB + Trayectoria) */}
            <section className="space-y-3 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                <span className="font-semibold" style={{ color: pal.tinta }}>
                  Envelope físico 4D · {disp.nombre}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px]" style={{ color: pal.exito }}>
                  <ShieldCheck className="size-3.5" strokeWidth={1.7} />
                  <span>{disp.firmaEd25519}</span>
                </span>
              </div>

              <div className="overflow-x-auto border-y py-2" style={{ borderColor: pal.linea }}>
                <svg
                  data-testid="mhs-envelope-svg"
                  viewBox="0 0 440 290"
                  className="h-[265px] w-full min-w-[340px]"
                  role="img"
                  aria-label={`Envelope de seguridad física 4D de ${disp.nombre}`}
                >
                  {/* Base y aristas del volumen seguro X/Y/Z */}
                  <polygon
                    points={`${v000.x},${v000.y} ${v100.x},${v100.y} ${v110.x},${v110.y} ${v010.x},${v010.y}`}
                    fill="none"
                    stroke={pal.lineaFuerte}
                    strokeWidth={1}
                  />
                  <polygon
                    points={`${v001.x},${v001.y} ${v101.x},${v101.y} ${v111.x},${v111.y} ${v011.x},${v011.y}`}
                    fill="none"
                    stroke={pal.linea}
                    strokeWidth={1}
                  />
                  <line x1={v000.x} y1={v000.y} x2={v001.x} y2={v001.y} stroke={pal.linea} strokeWidth={1} />
                  <line x1={v100.x} y1={v100.y} x2={v101.x} y2={v101.y} stroke={pal.linea} strokeWidth={1} />
                  <line x1={v010.x} y1={v010.y} x2={v011.x} y2={v011.y} stroke={pal.linea} strokeWidth={1} />
                  <line x1={v110.x} y1={v110.y} x2={v111.x} y2={v111.y} stroke={pal.lineaFuerte} strokeWidth={1} />

                  {/* Etiquetas de ejes */}
                  <text x={v100.x + 6} y={v100.y + 4} fill={pal.tintaSuave} fontSize={10} fontFamily="var(--esme-font-mono)">
                    X {maxLim[0]}mm
                  </text>
                  <text x={v010.x - 48} y={v010.y + 4} fill={pal.tintaSuave} fontSize={10} fontFamily="var(--esme-font-mono)">
                    Y {maxLim[1]}mm
                  </text>
                  <text x={v001.x - 24} y={v001.y - 6} fill={pal.tintaSuave} fontSize={10} fontFamily="var(--esme-font-mono)">
                    Z {maxLim[2]}mm
                  </text>

                  {/* Zonas de exclusión AABB en trazo discontinuo rojo señal */}
                  {disp.envelope.zonasExclusion.map((z) => {
                    const a = pt([z.minMm[0], z.minMm[1], z.minMm[2]]);
                    const b = pt([z.maxMm[0], z.minMm[1], z.minMm[2]]);
                    const c = pt([z.maxMm[0], z.maxMm[1], z.maxMm[2]]);
                    const d = pt([z.minMm[0], z.maxMm[1], z.maxMm[2]]);
                    return (
                      <g key={z.id}>
                        <polygon
                          points={`${a.x},${a.y} ${b.x},${b.y} ${c.x},${c.y} ${d.x},${d.y}`}
                          fill="rgba(244, 123, 106, 0.14)"
                          stroke={pal.alerta}
                          strokeWidth={1.4}
                          strokeDasharray="4 3"
                        />
                        <text
                          x={(a.x + c.x) / 2}
                          y={(a.y + c.y) / 2 - 4}
                          textAnchor="middle"
                          fill={pal.alerta}
                          fontSize={9.5}
                          fontFamily="var(--esme-font-mono)"
                        >
                          {z.etiqueta}
                        </text>
                      </g>
                    );
                  })}

                  {/* Trayectoria pre-simulada del Gemelo Digital */}
                  {puntosTrayectoria.length >= 2 && (
                    <polyline
                      data-testid="mhs-trayectoria-svg"
                      points={puntosTrayectoria.join(" ")}
                      fill="none"
                      stroke={simulacion?.seguro ? pal.exito : pal.alerta}
                      strokeWidth={2}
                      strokeDasharray={simulacion?.seguro ? undefined : "3 3"}
                    />
                  )}

                  {/* Posición actual del actuador */}
                  <circle cx={posActualIso.x} cy={posActualIso.y} r={9} fill="none" stroke={pal.acento} strokeWidth={1.2} opacity={0.55} />
                  <circle cx={posActualIso.x} cy={posActualIso.y} r={4.5} fill={estadoMhs.estopActivo ? pal.alerta : pal.acento} />
                </svg>
              </div>

              {/* Telemetría viva (°C, W, mm) con CifraViva */}
              <div className="grid grid-cols-3 gap-4 pt-1">
                <div>
                  <p className="flex items-center gap-1 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                    <Thermometer className="size-3.5" strokeWidth={1.7} />
                    <span>Temperatura</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[18px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
                    <CifraViva value={disp.telemetria.tempC} animated={animarCifras} suffix=" °C" />
                  </p>
                  <p className="font-mono text-[10.5px]" style={{ color: pal.tintaSuave }}>
                    máx {disp.envelope.maxTempC} °C
                  </p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                    <Zap className="size-3.5" strokeWidth={1.7} />
                    <span>Potencia</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[18px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
                    <CifraViva value={disp.telemetria.potenciaW} animated={animarCifras} suffix=" W" />
                  </p>
                  <p className="font-mono text-[10.5px]" style={{ color: pal.tintaSuave }}>
                    máx {disp.envelope.maxPotenciaW} W
                  </p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                    <Activity className="size-3.5" strokeWidth={1.7} />
                    <span>Posición XYZ</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
                    <CifraViva value={disp.telemetria.posicionMm[0]} animated={animarCifras} /> ·{" "}
                    <CifraViva value={disp.telemetria.posicionMm[1]} animated={animarCifras} /> ·{" "}
                    <CifraViva value={disp.telemetria.posicionMm[2]} animated={animarCifras} suffix=" mm" />
                  </p>
                  <p className="font-mono text-[10.5px]" style={{ color: pal.exito }}>
                    {disp.latidoOk ? "Dead-man OK" : "Sin latido"}
                  </p>
                </div>
              </div>
            </section>

            {/* Controles del Gemelo Digital -> Ticket SHA-256 -> Ejecución física */}
            <section className="space-y-4 border-t pt-4 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6" style={{ borderColor: pal.linea }}>
              <div>
                <h2 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                  Pre-simulación obligatoria en Gemelo Digital
                </h2>
                <p className="mt-1 text-[12.5px]" style={{ color: pal.tintaSuave }}>
                  {disp.protocolo} · categoría {disp.categoria}. Ningún actuador se mueve sin ticket SHA-256 aprobado.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["X (mm)", destinoX, setDestinoX, minLim[0], maxLim[0]],
                    ["Y (mm)", destinoY, setDestinoY, minLim[1], maxLim[1]],
                    ["Z (mm)", destinoZ, setDestinoZ, minLim[2], maxLim[2]],
                  ] as const
                ).map(([label, val, setter, limMin, limMax]) => (
                  <label key={label} className="space-y-1 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                    <span>{label}</span>
                    <input
                      type="number"
                      value={val}
                      onChange={(e) => {
                        setter(Number(e.target.value) || 0);
                        setSimulacion(null);
                      }}
                      max={limMax + 50}
                      min={limMin - 10}
                      className="w-full rounded-lg border bg-transparent px-2.5 py-1.5 font-mono text-[13px] outline-none"
                      style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                    />
                  </label>
                ))}
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  data-testid="mhs-simular-boton"
                  disabled={simulando}
                  onClick={() => void simularGemelo()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-[13px] font-medium"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                >
                  <Cpu className="size-4" strokeWidth={1.75} />
                  <span>{simulando ? "Simulando trayectoria 4D..." : "Simular en Gemelo Digital"}</span>
                </button>

                <button
                  type="button"
                  data-testid="mhs-ejecutar-boton"
                  disabled={!puedeEjecutar}
                  onClick={() => void ejecutarConTicket()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-45"
                  style={{
                    backgroundColor: puedeEjecutar ? pal.acento : pal.fondoActivo,
                    color: puedeEjecutar ? pal.tintaSobreAcento : pal.tintaSuave,
                  }}
                >
                  <Play className="size-3.5" strokeWidth={2} />
                  <span>{ejecutando ? "Ejecutando con ticket..." : "Ejecutar con Ticket SHA-256"}</span>
                </button>
              </div>

              {simulacion && (
                <div
                  data-testid="mhs-simulacion-resumen"
                  className="space-y-1 border-t pt-3 font-mono text-[12px]"
                  style={{ borderColor: pal.linea }}
                >
                  <p style={{ color: simulacion.seguro ? pal.exito : pal.alerta }}>
                    {simulacion.seguro
                      ? `Seguro · margen colisión ${simulacion.margenColisionMm} mm · ${simulacion.energiaEstimadaWh} Wh`
                      : `Bloqueado · ${simulacion.motivoRechazo ?? "Fuera de envelope"}`}
                  </p>
                  <p style={{ color: pal.tintaSuave }}>
                    Ticket {simulacion.simulacionId} · SHA-256 {simulacion.sha256.slice(0, 14)}
                  </p>
                </div>
              )}

              {aviso && (
                <p data-testid="mhs-aviso" className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                  {aviso}
                </p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
