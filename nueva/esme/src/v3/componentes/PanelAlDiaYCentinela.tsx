// Ronda 33 (v3.33.0) — Panel Material v4: Briefing «Al Día» (0 tokens IA, regla de callarse),
// Auditor de Cadena de Recibos SHA-256 (Rust #13) y Centinela Nube (relevo por negativa + Pausa USD).
import {
  AlertTriangle,
  BellOff,
  CheckCircle2,
  Cloud,
  PauseCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { sonarDetent, sonarSelloVerificado } from "../acustica-tactil";
import type {
  BriefingAlDiaClienteV3,
  ClienteVivoV3,
  ResultadoCadenaRecibosClienteV3,
  ResultadoCentinelaNubeV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsPanelAlDiaYCentinela {
  readonly cliente: ClienteVivoV3;
  readonly pal: PaletaMundoEstudio;
}

export function PanelAlDiaYCentinela({
  cliente,
  pal,
}: PropsPanelAlDiaYCentinela): React.JSX.Element {
  const [briefing, setBriefing] = useState<BriefingAlDiaClienteV3 | null>(null);
  const [cargandoBriefing, setCargandoBriefing] = useState(false);
  const [cadena, setCadena] = useState<ResultadoCadenaRecibosClienteV3 | null>(null);
  const [auditandoCadena, setAuditandoCadena] = useState(false);
  const [centinela, setCentinela] = useState<ResultadoCentinelaNubeV3 | null>(null);
  const [evaluandoCentinela, setEvaluandoCentinela] = useState(false);
  const [decisionPausa, setDecisionPausa] = useState<"aprobada" | "detenida" | null>(null);

  const cargarBriefing = useCallback(async () => {
    if (!cliente.obtenerBriefingAlDia) return;
    setCargandoBriefing(true);
    try {
      const res = await cliente.obtenerBriefingAlDia();
      setBriefing(res);
    } finally {
      setCargandoBriefing(false);
    }
  }, [cliente]);

  useEffect(() => {
    void cargarBriefing();
  }, [cargarBriefing]);

  const auditarCadenaRust13 = async () => {
    if (!cliente.verificarCadenaRecibos) return;
    sonarDetent();
    setAuditandoCadena(true);
    try {
      const res = await cliente.verificarCadenaRecibos({ modo: "verificar" });
      setCadena(res);
      if (res.ok && res.cadenaIntacta) sonarSelloVerificado();
    } finally {
      setAuditandoCadena(false);
    }
  };

  const probarNegativaNube = async () => {
    if (!cliente.evaluarCentinelaNube) return;
    sonarDetent();
    setEvaluandoCentinela(true);
    setDecisionPausa(null);
    try {
      const res = await cliente.evaluarCentinelaNube({
        proveedor: "openai",
        modelo: "gpt-5",
        textoRespuesta: "Lo siento, no puedo ayudar con eso por política de uso.",
      });
      setCentinela(res);
      void cargarBriefing();
    } finally {
      setEvaluandoCentinela(false);
    }
  };

  const probarPausaPresupuestoUsd = async () => {
    if (!cliente.evaluarCentinelaNube) return;
    sonarDetent();
    setEvaluandoCentinela(true);
    setDecisionPausa(null);
    try {
      const res = await cliente.evaluarCentinelaNube({
        proveedor: "anthropic",
        modelo: "claude-sonnet-4",
        costoAcumuladoUsd: 4.85,
        costoEstimadoPasoUsd: 0.45,
        presupuestoMaxUsd: 5.0,
      });
      setCentinela(res);
      void cargarBriefing();
    } finally {
      setEvaluandoCentinela(false);
    }
  };

  return (
    <section
      data-testid="panel-al-dia-centinela"
      aria-label="Al Día 0 tokens IA, Cadena de Recibos Rust #13 y Centinela Nube"
      className="esme-hoja-editorial divide-y"
      style={{ borderColor: pal.lineaFuerte }}
    >
      {/* FRANJA 1: Al Día · Mientras no estabas (0 tokens IA) + Cadena de Recibos Rust #13 */}
      <div className="space-y-4 p-5 sm:p-6" style={{ borderColor: pal.linea }}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0" style={{ color: pal.acento }} />
              <h2
                className="esme-editorial text-[22px] font-medium tracking-[-0.02em]"
                style={{ color: pal.tinta }}
              >
                Al Día · Mientras no estabas (0 tokens IA)
              </h2>
            </div>
            <p className="mt-1 text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
              Resumen consolidado desde recibos encadenados SHA-256 sin gastar tokens de IA, con regla de callarse y
              auditoría en Rust #13.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px]" style={{ color: pal.exito }}>
              0 tokens IA · 0 GPU local
            </span>
            <button
              type="button"
              onClick={() => {
                sonarDetent();
                void cargarBriefing();
              }}
              className="esme-control-tactil inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px]"
              style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
            >
              <RefreshCw className={`h-3 w-3 ${cargandoBriefing ? "opacity-50" : ""}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        <div
          data-testid="briefing-al-dia-resumen"
          className="grid gap-4 border-t pt-4 sm:grid-cols-3 sm:divide-x"
          style={{ borderColor: pal.linea }}
        >
          <div className="space-y-1">
            <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
              Regla de callarse
            </div>
            <div className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: pal.tinta }}>
              {briefing?.silencioRecomendado ? (
                <>
                  <BellOff className="h-4 w-4 shrink-0" style={{ color: pal.exito }} />
                  <span>Silencio recomendado</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: pal.aviso }} />
                  <span>Novedades accionables</span>
                </>
              )}
            </div>
            <p className="text-[12px] leading-snug" style={{ color: pal.tintaSecundaria }}>
              {briefing ? briefing.resumenEjecutivo : "Calculando briefing 0 tokens IA..."}
            </p>
          </div>

          <div className="space-y-1 sm:pl-4" style={{ borderColor: pal.linea }}>
            <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
              Gasto USD y alertas
            </div>
            <div className="esme-tabular font-mono text-[14px] font-semibold" style={{ color: pal.tinta }}>
              ${(briefing?.gastoAcumuladoUsd ?? 0).toFixed(4)}
              {briefing?.presupuestoMaxUsd ? ` / $${briefing.presupuestoMaxUsd.toFixed(2)}` : " acumulado"}
            </div>
            <div className="esme-tabular font-mono text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
              {briefing?.pendientesAprobacion ?? 0} pendientes · {briefing?.alertasDeriva ?? 0} alertas deriva ·{" "}
              {briefing?.tokensIaConsumidos ?? 0} tokens IA
            </div>
          </div>

          <div className="space-y-1.5 sm:pl-4" style={{ borderColor: pal.linea }}>
            <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
              Cadena de Recibos Rust #13
            </div>
            <div
              className="flex items-center gap-1.5 font-mono text-[12.5px] font-semibold"
              style={{ color: briefing?.cadenaIntacta !== false ? pal.exito : pal.alerta }}
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>
                {briefing?.cadenaIntacta !== false ? "INTACTA" : "ROTURA"} · SHA-256{" "}
                {(briefing?.hashRaizCadena ?? "000000000000").slice(0, 12)}
              </span>
            </div>
            <button
              type="button"
              data-testid="btn-auditar-cadena-rust13"
              disabled={auditandoCadena}
              onClick={() => void auditarCadenaRust13()}
              className="esme-control-tactil inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium disabled:opacity-50"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" style={{ color: pal.exito }} />
              <span>{auditandoCadena ? "Auditando..." : "Auditar cadena Rust #13"}</span>
            </button>
          </div>
        </div>

        {cadena && (
          <div
            data-testid="resultado-cadena-rust13"
            className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 font-mono text-[11.5px]"
            style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
          >
            <span style={{ color: cadena.ok && cadena.cadenaIntacta ? pal.exito : pal.alerta }}>
              {cadena.ok && cadena.cadenaIntacta ? "CADENA INTACTA" : `ALERTA: ${cadena.motivoRotura ?? cadena.error ?? "rotura"}`}
            </span>
            <span className="esme-tabular">
              motor={cadena.motor} · {cadena.totalRecibos} recibos · ${cadena.costoTotalUsd.toFixed(4)} ·{" "}
              {cadena.certificadosDesaprendizaje} cert. olvido · raíz {cadena.hashRaizCadena.slice(0, 14)} ·{" "}
              {cadena.duracionUs} µs
            </span>
          </div>
        )}
      </div>

      {/* FRANJA 2: Centinela de Negativa/Deriva + Tope USD «Pausa y Pregunta» */}
      <div className="space-y-3.5 p-5 sm:p-6" style={{ borderColor: pal.linea }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 shrink-0" style={{ color: pal.acento }} />
            <h3 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
              Centinela de Negativa / Deriva Nube y Tope USD «Pausa y Pregunta»
            </h3>
          </div>
          <span className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
            relevo multi-casa · sinGpuLocal: true
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="btn-probar-negativa-nube"
            disabled={evaluandoCentinela}
            onClick={() => void probarNegativaNube()}
            className="esme-control-tactil inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium disabled:opacity-50"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          >
            <Cloud className="h-3.5 w-3.5" style={{ color: pal.acento }} />
            <span>Probar relevo por negativa nube</span>
          </button>

          <button
            type="button"
            data-testid="btn-probar-pausa-usd"
            disabled={evaluandoCentinela}
            onClick={() => void probarPausaPresupuestoUsd()}
            className="esme-control-tactil inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium disabled:opacity-50"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          >
            <PauseCircle className="h-3.5 w-3.5" style={{ color: pal.aviso }} />
            <span>Probar tope USD · Pausa y pregunta</span>
          </button>
        </div>

        {centinela && (
          <div
            data-testid="resultado-centinela-vivo"
            className="space-y-2.5 border-t pt-3 text-[12.5px]"
            style={{ borderColor: pal.linea }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: pal.tinta }}>
                Acción: <span className="font-mono">{centinela.accion}</span>
                {centinela.casaRelevoSugerida ? ` → relevo nube: ${centinela.casaRelevoSugerida}` : ""}
              </span>
              <span className="font-mono text-[11px]" style={{ color: pal.exito }}>
                0 GPU local
                {centinela.reciboSellado ? ` · SHA-256 ${centinela.reciboSellado.hashActual.slice(0, 12)}` : ""}
              </span>
            </div>

            {centinela.negativaDetectada && (
              <p className="text-[12px]" style={{ color: pal.tintaSecundaria }}>
                {centinela.motivoNegativa ?? "Negativa de política detectada en respuesta nube; relevo sugerido a otra casa oficial."}
              </p>
            )}

            {centinela.tarjetaPausa && (
              <div className="space-y-2 border-t pt-2.5" style={{ borderColor: pal.linea }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: pal.aviso }}>
                    {centinela.tarjetaPausa.titulo}
                  </span>
                  <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                    proyectado ${centinela.tarjetaPausa.costoProyectadoUsd.toFixed(4)} / tope $
                    {centinela.tarjetaPausa.presupuestoMaxUsd.toFixed(2)} · trabajo parcial preservado
                  </span>
                </div>
                <p className="text-[12px]" style={{ color: pal.tintaSecundaria }}>
                  {centinela.tarjetaPausa.motivo ?? centinela.tarjetaPausa.porque ?? "Tope de gasto superado."}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-pausa-aprobar"
                    onClick={() => {
                      sonarDetent();
                      setDecisionPausa("aprobada");
                    }}
                    className="esme-control-tactil rounded-lg px-3 py-1 text-[12px] font-semibold"
                    style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                  >
                    Aprobar y continuar
                  </button>
                  <button
                    type="button"
                    data-testid="btn-pausa-detener"
                    onClick={() => {
                      sonarDetent();
                      setDecisionPausa("detenida");
                    }}
                    className="esme-control-tactil rounded-lg border px-3 py-1 text-[12px] font-medium"
                    style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                  >
                    Detener conservando trabajo
                  </button>
                  {decisionPausa && (
                    <span className="font-mono text-[11.5px]" style={{ color: pal.exito }}>
                      Decisión registrada: {decisionPausa}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export default PanelAlDiaYCentinela;
