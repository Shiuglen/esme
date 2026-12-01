// Ronda 27 (v3.27.0) — Tarjeta Co-STORM Multi-Perspectiva + Detector de Contradicciones + Lanzador de Artefacto Vivo.
import {
  AlertTriangle,
  Compass,
  ExternalLink,
  Globe,
  Layers,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import type {
  ArtefactoInteractivoClienteV3,
  ResultadoInvestigacionStormClienteV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";
import { esUrlHttpsSeguraCita } from "./TarjetaRazonamientoProfundo";

export interface PropsTarjetaInvestigacionStorm {
  readonly resultado: ResultadoInvestigacionStormClienteV3;
  readonly pal: PaletaMundoEstudio;
  readonly onAbrirArtefactoEnLienzo?: (artefacto: ArtefactoInteractivoClienteV3) => void;
}

export function TarjetaInvestigacionStorm({
  resultado,
  pal,
  onAbrirArtefactoEnLienzo,
}: PropsTarjetaInvestigacionStorm): React.JSX.Element {
  const [perspectivaActivaId, setPerspectivaActivaId] = useState<string>(
    resultado.perspectivas[0]?.id ?? "",
  );
  const perspectivaActual =
    resultado.perspectivas.find((p) => p.id === perspectivaActivaId) ?? resultado.perspectivas[0];

  return (
    <article
      data-testid="tarjeta-investigacion-storm"
      className="w-full space-y-5 rounded-2xl border p-5"
      style={{
        borderColor: pal.lineaFuerte,
        backgroundColor: pal.esClaro ? "rgba(255,255,255,0.86)" : "rgba(20,17,15,0.88)",
      }}
    >
      {/* Cabecera */}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-4" style={{ borderColor: pal.linea }}>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: pal.tintaSuave }}>
            <Compass className="size-3.5" style={{ color: pal.acentoTexto }} />
            <span className="font-mono uppercase tracking-wide">Investigación Co-STORM · 4 Perspectivas</span>
            <span>· {resultado.duracionTotalMs} ms</span>
            <span>· {resultado.estadoWeb === "web-vivo" ? `${resultado.citasWeb.length} fuentes en vivo` : "Análisis estructural sin-red"}</span>
          </div>
          <h2 className="esme-editorial text-[22px] font-medium tracking-[-0.02em]" style={{ color: pal.tinta }}>
            {resultado.tema}
          </h2>
        </div>

        {resultado.artefactoInteractivo && onAbrirArtefactoEnLienzo && (
          <button
            type="button"
            data-testid="btn-storm-abrir-artefacto"
            onClick={() => onAbrirArtefactoEnLienzo(resultado.artefactoInteractivo!)}
            className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-semibold"
            style={{
              backgroundColor: pal.esClaro ? "#16161A" : "#F6F1EA",
              color: pal.esClaro ? "#FFFFFF" : "#120F0D",
            }}
          >
            <Sparkles className="size-3.5" />
            <span>Abrir Explorador Interactivo</span>
          </button>
        )}
      </header>

      {/* Pestañas interactivas de las 4 Perspectivas Ortogonales */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Perspectivas Co-STORM">
          {resultado.perspectivas.map((p) => {
            const activa = p.id === perspectivaActual?.id;
            return (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={activa}
                data-testid={`storm-tab-${p.enfoque}`}
                onClick={() => setPerspectivaActivaId(p.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors"
                style={{
                  borderColor: activa ? pal.lineaFuerte : pal.linea,
                  backgroundColor: activa ? pal.fondoActivo : "transparent",
                  color: activa ? pal.tinta : pal.tintaSecundaria,
                }}
              >
                <Layers className="size-3.5 opacity-75" />
                <span>{p.rol}</span>
              </button>
            );
          })}
        </div>

        {perspectivaActual && (
          <div
            data-testid="storm-panel-perspectiva"
            className="space-y-3 rounded-xl border p-4"
            style={{
              borderColor: pal.linea,
              backgroundColor: pal.esClaro ? "rgba(255,255,255,0.7)" : "rgba(14,12,10,0.7)",
            }}
          >
            <div className="space-y-1">
              <span className="font-mono text-[11px] uppercase" style={{ color: pal.tintaSuave }}>
                Preguntas formuladas por {perspectivaActual.rol}
              </span>
              <ul className="space-y-1 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                {perspectivaActual.preguntasClave.map((q, idx) => (
                  <li key={`q-${idx}`}>• {q}</li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5 border-t pt-3" style={{ borderColor: pal.linea }}>
              <span className="font-mono text-[11px] uppercase" style={{ color: pal.tintaSuave }}>
                Hallazgos verificables
              </span>
              <ul className="space-y-2 text-[14px] leading-relaxed" style={{ color: pal.tinta }}>
                {perspectivaActual.hallazgos.map((h, idx) => (
                  <li key={`h-${idx}`} className="flex items-start gap-2">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0" style={{ color: pal.exito }} />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* Detector Explícito de Contradicciones */}
      {resultado.contradiccionesDetectadas.length > 0 && (
        <section
          data-testid="storm-contradicciones"
          aria-label="Contradicciones detectadas entre fuentes"
          className="space-y-2.5 rounded-xl border p-4"
          style={{
            borderColor: pal.aviso,
            backgroundColor: pal.esClaro ? "rgba(254,243,199,0.28)" : "rgba(242,180,73,0.06)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: pal.tinta }}>
              <AlertTriangle className="size-4" style={{ color: pal.aviso }} />
              <span>Contradicciones y discrepancias aisladas ({resultado.contradiccionesDetectadas.length})</span>
            </span>
          </div>
          <div className="space-y-2.5">
            {resultado.contradiccionesDetectadas.map((c) => (
              <div key={c.id} className="space-y-1.5 rounded-lg border p-3 text-[12.5px]" style={{ borderColor: pal.linea }}>
                <div className="flex items-center justify-between gap-2">
                  <strong style={{ color: pal.tinta }}>{c.tema}</strong>
                  <span className="font-mono text-[10.5px] uppercase" style={{ color: pal.aviso }}>
                    Severidad {c.severidad}
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-md border px-2.5 py-2" style={{ borderColor: pal.linea }}>
                    <span className="font-mono text-[10.5px]" style={{ color: pal.tintaSuave }}>{c.fuenteA}</span>
                    <p className="mt-0.5" style={{ color: pal.tintaSecundaria }}>{c.posturaA}</p>
                  </div>
                  <div className="rounded-md border px-2.5 py-2" style={{ borderColor: pal.linea }}>
                    <span className="font-mono text-[10.5px]" style={{ color: pal.tintaSuave }}>{c.fuenteB}</span>
                    <p className="mt-0.5" style={{ color: pal.tintaSecundaria }}>{c.posturaB}</p>
                  </div>
                </div>
                <p className="text-[12px]" style={{ color: pal.tinta }}>
                  <strong>Criterio de resolución:</strong> {c.criterioResolucion}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Citas HTTPS verificadas */}
      {resultado.citasWeb.length > 0 && (
        <div className="space-y-2 border-t pt-3" style={{ borderColor: pal.linea }}>
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium" style={{ color: pal.tintaSuave }}>
            <Globe className="size-3.5" />
            <span>Fuentes citadas [{resultado.citasWeb.length}]</span>
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            {resultado.citasWeb.map((c) => {
              const hrefSeguro = esUrlHttpsSeguraCita(c.url);
              const cuerpo = (
                <>
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                    <span className="truncate">[{c.indice}] {c.dominio}</span>
                    {hrefSeguro && <ExternalLink className="size-3 shrink-0" />}
                  </div>
                  <span className="line-clamp-1 text-[13px] font-medium" style={{ color: pal.tinta }}>{c.titulo}</span>
                  <span className="line-clamp-2 text-[12px]" style={{ color: pal.tintaSecundaria }}>{c.extracto}</span>
                </>
              );
              if (!hrefSeguro) {
                return (
                  <div key={c.id} data-testid="cita-url-bloqueada" className="rounded-xl border p-3 opacity-80" style={{ borderColor: pal.linea }}>
                    {cuerpo}
                  </div>
                );
              }
              return (
                <a
                  key={c.id}
                  href={hrefSeguro}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col gap-1 rounded-xl border p-3 transition-opacity hover:opacity-90"
                  style={{ borderColor: pal.linea }}
                >
                  {cuerpo}
                </a>
              );
            })}
          </div>
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 font-mono text-[11px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
        <span>Co-STORM v{resultado.version} · Transparencia total de fuentes y discrepancias</span>
        <span>recibo {resultado.reciboSha256.slice(0, 14)}</span>
      </footer>
    </article>
  );
}

export default TarjetaInvestigacionStorm;
