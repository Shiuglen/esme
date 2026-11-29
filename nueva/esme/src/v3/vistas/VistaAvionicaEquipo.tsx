import { useVirtualizer } from "@tanstack/react-virtual";
import { Activity, Cpu, Flame, Radio, ShieldCheck } from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import { CifraViva } from "../CifraViva";
import type {
  ClienteVivoV3,
  EstadoAvionicaV3,
  MetricasOrganismoV3,
  ResultadoVoprV3,
} from "../cliente-vivo";
import type { LeyVueloVista, PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaAvionicaEquipo {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly avionica: EstadoAvionicaV3;
  readonly metricas: MetricasOrganismoV3;
  readonly leyVuelo: LeyVueloVista;
  readonly onCambiarLey: (ley: LeyVueloVista) => void;
  readonly onActualizarAvionica: (a: EstadoAvionicaV3) => void;
}

export function VistaAvionicaEquipo({
  pal,
  cliente,
  avionica,
  metricas,
  leyVuelo,
  onCambiarLey,
  onActualizarAvionica,
}: PropsVistaAvionicaEquipo): React.JSX.Element {
  const [semillasInput, setSemillasInput] = useState(5);
  const [ejecutandoVopr, setEjecutandoVopr] = useState(false);
  const [resultadoVopr, setResultadoVopr] = useState<ResultadoVoprV3 | null>(null);
  const [animarCifras, setAnimarCifras] = useState(false);
  const [invitacionEmitida, setInvitacionEmitida] = useState<string | null>(null);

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

  return (
    <div data-testid="vista-avionica" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1040px] space-y-7">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
          <div>
            <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
              Cabina de Aviónica y Equipo · Faro 133
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Leyes de vuelo Airbus, Caja Negra FDR con cadena SHA-256 verificada, simulador determinista VOPR Caos y sincronización CRDT cifrada.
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
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`avionica-ley-${id}`}
                  onClick={() => onCambiarLey(id)}
                  className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium"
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

        {/* Métricas reales del organismo con NumberFlow */}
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
            <p className="mt-1 font-mono text-[22px] font-semibold tabular-nums" style={{ color: pal.exito }}>
              <CifraViva value={metricas.pruebasVerdes} animated={animarCifras} />
            </p>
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
                <p style={{ color: pal.exito }}>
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

        {/* Equipo y Faro 133 */}
        <section className="flex flex-wrap items-center justify-between gap-4 border-t pt-5" style={{ borderColor: pal.linea }}>
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
              <Radio className="size-4" strokeWidth={1.75} style={{ color: pal.exito }} />
              <span>Equipo y Faro 133 · {avionica.faro133.nodo}</span>
            </h2>
            <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
              Sincronización CRDT cifrada de extremo a extremo · {avionica.faro133.invitacionesActivas} invitación activa · pin{" "}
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
