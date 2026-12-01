// Ronda 27 (v3.27.0) — Tarjeta de Escalera de Modelos Verificada (FrugalGPT / AutoMix) + Arena Best-of-N Ejecutable.
import {
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  Crown,
  ShieldCheck,
  Terminal,
  TrendingDown,
} from "lucide-react";
import type React from "react";
import type { ResultadoEscaleraClienteV3 } from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsTarjetaEscaleraBestOfN {
  readonly resultado: ResultadoEscaleraClienteV3;
  readonly pal: PaletaMundoEstudio;
  readonly onAbrirCodigoEnLaboratorio?: (
    lenguaje: "python" | "javascript" | "sql",
    codigo: string,
  ) => void;
}

export function TarjetaEscaleraBestOfN({
  resultado,
  pal,
  onAbrirCodigoEnLaboratorio,
}: PropsTarjetaEscaleraBestOfN): React.JSX.Element {
  return (
    <article
      data-testid="tarjeta-escalera-best-of-n"
      className="w-full space-y-5 rounded-2xl border p-5"
      style={{
        borderColor: pal.lineaFuerte,
        backgroundColor: pal.esClaro ? "rgba(255,255,255,0.86)" : "rgba(20,17,15,0.88)",
      }}
    >
      {/* Cabecera + Economía real de la Escalera */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-mono text-[11.5px] uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
            <TrendingDown className="size-3.5" style={{ color: pal.exito }} />
            <span>Escalera Verificada · Peldaño ganador {resultado.peldanoGanador} ({resultado.nombrePeldanoGanador})</span>
          </div>
          <h2 className="esme-editorial text-[21px] font-medium tracking-[-0.02em]" style={{ color: pal.tinta }}>
            {resultado.pregunta}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-right font-mono">
          <div>
            <span className="block text-[10.5px]" style={{ color: pal.tintaSuave }}>Coste real</span>
            <strong className="esme-tabular text-[18px]" style={{ color: pal.tinta }}>
              ${resultado.economia.costeRealUsd.toFixed(4)}
            </strong>
          </div>
          <div>
            <span className="block text-[10.5px]" style={{ color: pal.tintaSuave }}>Ahorro vs frontera</span>
            <strong className="esme-tabular text-[18px]" style={{ color: pal.exito }}>
              -{resultado.economia.ahorroPct}%
            </strong>
          </div>
        </div>
      </header>

      {/* Los 4 Peldaños de la Escalera */}
      <div className="space-y-2">
        <span className="font-mono text-[11px] uppercase" style={{ color: pal.tintaSuave }}>
          Traza de cascada guiada por verificador ejecutable
        </span>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {resultado.trazaEscalera.map((p) => {
            const aprobado = p.estado === "aprobado";
            const escalado = p.estado === "escalado";
            return (
              <div
                key={`peldano-${p.peldano}`}
                data-testid={`escalera-peldano-${p.peldano}`}
                className="flex flex-col justify-between gap-2 rounded-xl border p-3"
                style={{
                  borderColor: aprobado ? pal.exito : pal.linea,
                  backgroundColor: aprobado
                    ? pal.esClaro
                      ? "rgba(15,118,110,0.06)"
                      : "rgba(91,201,143,0.08)"
                    : "transparent",
                }}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                    <span style={{ color: pal.tintaSuave }}>Peldaño {p.peldano}</span>
                    {aprobado ? (
                      <CheckCircle2 className="size-3.5" style={{ color: pal.exito }} />
                    ) : escalado ? (
                      <ArrowUpRight className="size-3.5" style={{ color: pal.aviso }} />
                    ) : (
                      <CircleDashed className="size-3.5" style={{ color: pal.tintaSuave }} />
                    )}
                  </div>
                  <p className="text-[13px] font-semibold" style={{ color: pal.tinta }}>{p.nombre}</p>
                  <p className="text-[11.5px] leading-snug" style={{ color: pal.tintaSecundaria }}>{p.motivo}</p>
                </div>
                <div className="flex items-center justify-between border-t pt-2 font-mono text-[10.5px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
                  <span>${p.costeUsd.toFixed(4)}</span>
                  <span>{p.duracionMs} ms</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Arena Best-of-N Ejecutable */}
      {resultado.candidatosBestOfN.length > 0 && (
        <section data-testid="escalera-arena-best-of-n" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase" style={{ color: pal.tintaSuave }}>
              <ShieldCheck className="size-3.5" style={{ color: pal.exito }} />
              <span>Arena Best-of-N verificada ({resultado.candidatosBestOfN.length} candidatos en paralelo)</span>
            </span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {resultado.candidatosBestOfN.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between gap-2 rounded-xl border p-3.5"
                style={{
                  borderColor: c.ganador ? pal.acento : pal.linea,
                  backgroundColor: c.ganador
                    ? pal.esClaro
                      ? "rgba(240,115,54,0.07)"
                      : "rgba(240,115,54,0.09)"
                    : "transparent",
                }}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: pal.tinta }}>
                      {c.ganador && <Crown className="size-3.5" style={{ color: pal.acentoTexto }} />}
                      <span>{c.etiqueta}</span>
                    </span>
                    <span className="esme-tabular font-mono text-[12px] font-semibold" style={{ color: c.ganador ? pal.exito : pal.tintaSecundaria }}>
                      {c.puntajeVerificado}/100
                    </span>
                  </div>
                  <p className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                    {c.casa} · {c.pruebasPasadas}/{Math.max(1, c.pruebasCorridas)} pruebas · {c.duracionMs} ms
                  </p>
                  <p className="text-[12.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                    {c.respuestaResumen}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Acción rápida + pie */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-3" style={{ borderColor: pal.linea }}>
        {resultado.codigoGanador && onAbrirCodigoEnLaboratorio ? (
          <button
            type="button"
            data-testid="btn-escalera-abrir-lab"
            onClick={() => onAbrirCodigoEnLaboratorio(resultado.lenguajeGanador ?? "python", resultado.codigoGanador!)}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          >
            <Terminal className="size-3.5" />
            <span>Abrir solución ganadora en Laboratorio</span>
          </button>
        ) : (
          <span className="text-[12px]" style={{ color: pal.tintaSecundaria }}>
            {resultado.economia.peldanosAhorrados} peldaño(s) costoso(s) evitado(s) sin perder verificación
          </span>
        )}
        <span className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
          {resultado.duracionTotalMs} ms · recibo {resultado.reciboSha256.slice(0, 14)}
        </span>
      </footer>
    </article>
  );
}

export default TarjetaEscaleraBestOfN;
