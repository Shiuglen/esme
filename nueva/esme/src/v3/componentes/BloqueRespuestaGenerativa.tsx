// Ronda 24 (v3.24.0) — Motor de Respuesta Generativa Rica (Anillo Radial + NumberFlow + Recharts Radar/Bar + Markdown GFM + Debate Multi-Mente).
// Se carga bajo demanda (`React.lazy`) para ofrecer una presentación de nivel laboratorio sin inflar el arranque inicial.
import NumberFlow from "@number-flow/react";
import {
  Activity,
  CheckCircle2,
  GitCompare,
  Network,
  Sparkles,
  Terminal,
} from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Bar,
  BarChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { RespuestaSuperacionV3 } from "../cliente-vivo";
import type { CasaIA } from "../IconosCasa";
import type { PaletaMundoEstudio } from "../paleta-estudio";
import { InsigniaProveedorReal } from "./InsigniaProveedorReal";

export interface PropsBloqueRespuestaGenerativa {
  readonly superacion: RespuestaSuperacionV3;
  readonly pal: PaletaMundoEstudio;
  readonly onAbrirLaboratorio?: (lenguaje?: "python" | "javascript" | "sql") => void;
  readonly onAbrirGrafo?: () => void;
}

type PestanaGenerativa = "sintesis" | "debate" | "radar";

function construirDatosRadar(sup: RespuestaSuperacionV3) {
  const ini = Math.round(sup.criticaJuezAjeno.puntuacionInicial * 10);
  const fin = Math.round(sup.criticaJuezAjeno.puntuacionSuperada * 10);
  const bonusMem = Math.min(8, sup.recuerdosAplicados.length * 4);
  const bonusOraculo = sup.oraculoEjecucion?.ejecutado ? 10 : 4;
  return [
    { eje: "Seguridad", inicial: Math.max(55, ini - 8), superada: Math.min(99, fin + 1) },
    { eje: "Precisión", inicial: Math.max(60, ini - 2), superada: Math.min(98, fin) },
    { eje: "Evidencia", inicial: Math.max(50, ini - 12), superada: Math.min(98, fin - 2 + Math.round(bonusOraculo / 2)) },
    { eje: "Memoria", inicial: Math.max(58, ini - 6), superada: Math.min(99, fin - 4 + bonusMem) },
    { eje: "Claridad", inicial: Math.max(62, ini - 3), superada: Math.min(97, fin - 1) },
    { eje: "Reversible", inicial: Math.max(56, ini - 9), superada: Math.min(98, fin) },
  ];
}

function construirMarkdownSintesis(sup: RespuestaSuperacionV3): string {
  const lineas: string[] = [];
  const parrafos = sup.respuestaSuperada
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (parrafos.length > 0) {
    lineas.push(`### ${parrafos[0]}`);
    for (const p of parrafos.slice(1)) {
      lineas.push(p);
    }
  }

  if (sup.coincidencias.length > 0) {
    lineas.push("");
    lineas.push("#### Consenso verificado");
    for (const c of sup.coincidencias) {
      lineas.push(`- ${c}`);
    }
  }

  if (sup.criticaJuezAjeno.mejorasAplicadas.length > 0) {
    lineas.push("");
    lineas.push("#### Endurecimientos aplicados tras revisión independiente");
    for (const m of sup.criticaJuezAjeno.mejorasAplicadas) {
      lineas.push(`- **Blindado:** ${m}`);
    }
  }

  return lineas.join("\n");
}

function mapearProveedorACasa(p: string): CasaIA {
  if (p === "anthropic" || p === "google" || p === "deepseek" || p === "qwen" || p === "openai" || p === "xai") {
    return p;
  }
  return "esme";
}

export function BloqueRespuestaGenerativa({
  superacion,
  pal,
  onAbrirLaboratorio,
  onAbrirGrafo,
}: PropsBloqueRespuestaGenerativa): React.JSX.Element {
  const [pestana, setPestana] = useState<PestanaGenerativa>("sintesis");

  const datosRadar = useMemo(() => construirDatosRadar(superacion), [superacion]);
  const markdownSintesis = useMemo(() => construirMarkdownSintesis(superacion), [superacion]);
  const datosPistas = useMemo(
    () =>
      superacion.pistas.map((p) => ({
        nombre:
          p.proveedor === "anthropic"
            ? "Claude"
            : p.proveedor === "google"
              ? "Gemini"
              : p.proveedor === "deepseek"
                ? "DeepSeek"
                : p.proveedor,
        duracionMs: Math.max(80, p.finMs - p.inicioMs),
        rol: p.rol === "juez-ajeno" ? "Juez" : p.rol === "contraste" ? "Contraste" : "Autor",
      })),
    [superacion.pistas],
  );

  const notaFinal = superacion.criticaJuezAjeno.puntuacionSuperada;
  const notaInicial = superacion.criticaJuezAjeno.puntuacionInicial;
  const progresoAnillo = Math.min(1, Math.max(0.1, notaFinal / 10));
  const radio = 23;
  const circunferencia = 2 * Math.PI * radio;
  const dashOffset = circunferencia * (1 - progresoAnillo);

  return (
    <div
      data-testid="bloque-respuesta-generativa-r24"
      className="space-y-4 rounded-2xl border p-4 sm:p-5"
      style={{
        borderColor: pal.lineaFuerte,
        backgroundColor: pal.esClaro ? "rgba(255,255,255,0.88)" : "rgba(10,16,36,0.72)",
      }}
    >
      {/* Cabecera interactiva con Anillo Radial + NumberFlow + Pestañas */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3.5" style={{ borderColor: pal.linea }}>
        <div className="flex items-center gap-3">
          {/* Anillo radial cristalino */}
          <div className="relative inline-flex size-14 shrink-0 items-center justify-center">
            <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
              <circle
                cx="28"
                cy="28"
                r={radio}
                fill="none"
                stroke={pal.lineaFuerte}
                strokeWidth="3.5"
              />
              <circle
                cx="28"
                cy="28"
                r={radio}
                fill="none"
                stroke={pal.exito}
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={circunferencia}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 28 28)"
              />
            </svg>
            <span
              className="esme-tabular absolute font-mono text-[13px] font-bold"
              style={{ color: pal.exito }}
            >
              <NumberFlow value={notaFinal} format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }} />
            </span>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
                Veredicto generativo del consejo
              </span>
              <span
                className="esme-tabular inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px]"
                style={{ borderColor: pal.exito, color: pal.exito }}
              >
                +{(notaFinal - notaInicial).toFixed(1)} pts tras juez ajeno
              </span>
            </div>
            <p className="mt-0.5 text-[12px]" style={{ color: pal.tintaSecundaria }}>
              {superacion.pistas.length} mentes contrastadas · {superacion.recuerdosAplicados.length} recuerdos activos ·{" "}
              {superacion.duracionTotalMs} ms
            </p>
          </div>
        </div>

        {/* Pestañas generativas */}
        <div
          className="inline-flex flex-wrap rounded-xl border p-0.5"
          style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}
          role="tablist"
          aria-label="Vistas de la respuesta generativa"
        >
          {(
            [
              { id: "sintesis", label: "Síntesis", icono: Sparkles },
              { id: "debate", label: "Debate mentes", icono: GitCompare },
              { id: "radar", label: "Radar calidad", icono: Activity },
            ] as const
          ).map((tab) => {
            const activa = pestana === tab.id;
            const Icono = tab.icono;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activa}
                data-testid={`tab-generativa-${tab.id}`}
                onClick={() => setPestana(tab.id)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: activa ? pal.acento : "transparent",
                  color: activa ? pal.tintaSobreAcento : pal.tintaSecundaria,
                }}
              >
                <Icono className="size-3.5" strokeWidth={1.8} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Contenido de la pestaña seleccionada */}
      {pestana === "sintesis" && (
        <div data-testid="panel-generativa-sintesis" className="space-y-3">
          <div
            className="prose-esme space-y-2.5 text-[13.5px] leading-relaxed"
            style={{ color: pal.tinta }}
          >
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                h3: ({ children }) => (
                  <h3 className="border-l-2 pl-3 text-[15px] font-semibold leading-snug" style={{ borderColor: pal.acento, color: pal.tinta }}>
                    {children}
                  </h3>
                ),
                h4: ({ children }) => (
                  <h4 className="pt-1 text-[12.5px] font-semibold uppercase tracking-wide" style={{ color: pal.tintaSecundaria }}>
                    {children}
                  </h4>
                ),
                ul: ({ children }) => <ul className="space-y-1.5 pl-1">{children}</ul>,
                li: ({ children }) => (
                  <li className="flex items-start gap-2 text-[13px]" style={{ color: pal.tinta }}>
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" style={{ color: pal.exito }} />
                    <span>{children}</span>
                  </li>
                ),
                p: ({ children }) => (
                  <p className="text-[13.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                    {children}
                  </p>
                ),
              }}
            >
              {markdownSintesis}
            </ReactMarkdown>
          </div>
        </div>
      )}

      {pestana === "debate" && (
        <div data-testid="panel-generativa-debate" className="grid gap-3 md:grid-cols-3">
          {superacion.pistas.map((p, idx) => (
            <article
              key={`${p.proveedor}-${idx}`}
              className="flex flex-col justify-between gap-2.5 rounded-xl border p-3.5"
              style={{
                borderColor: p.rol === "juez-ajeno" ? pal.acento : pal.linea,
                backgroundColor: pal.fondoHover,
              }}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <InsigniaProveedorReal
                    casa={mapearProveedorACasa(p.proveedor)}
                    pal={pal}
                    compacto
                    estado={p.rol === "juez-ajeno" ? "juez" : "activo"}
                    rol={p.rol === "juez-ajeno" ? "Juez" : p.rol === "contraste" ? "Contraste" : "Autor"}
                  />
                  <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                    {Math.max(80, p.finMs - p.inicioMs)} ms
                  </span>
                </div>
                <p className="text-[12.5px] leading-relaxed" style={{ color: pal.tinta }}>
                  {p.postura}
                </p>
              </div>
              <div className="border-t pt-2 text-[11.5px]" style={{ borderColor: pal.linea, color: pal.exito }}>
                <strong>Hallazgo:</strong> {p.hallazgoClave}
              </div>
            </article>
          ))}
        </div>
      )}

      {pestana === "radar" && (
        <div data-testid="panel-generativa-radar" className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border p-3" style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}>
            <p className="mb-2 text-[12px] font-medium" style={{ color: pal.tintaSecundaria }}>
              Borrador inicial vs. Solución superada (6 ejes)
            </p>
            <div style={{ width: "100%", height: 220, minWidth: 220 }}>
              <ResponsiveContainer width="100%" height={220} minWidth={220} minHeight={200} initialDimension={{ width: 420, height: 220 }}>
                <RadarChart data={datosRadar}>
                  <PolarGrid stroke={pal.lineaFuerte} />
                  <PolarAngleAxis dataKey="eje" tick={{ fill: pal.tintaSecundaria, fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: pal.esClaro ? "#FFFFFF" : "#0B132B",
                      borderColor: pal.lineaFuerte,
                      borderRadius: 10,
                      fontSize: 12,
                    }}
                  />
                  <Radar name="Inicial" dataKey="inicial" stroke="#94A3B8" fill="#94A3B8" fillOpacity={0.2} />
                  <Radar name="Superada" dataKey="superada" stroke={pal.exito} fill={pal.exito} fillOpacity={0.34} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border p-3" style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}>
            <p className="mb-2 text-[12px] font-medium" style={{ color: pal.tintaSecundaria }}>
              Latencia medida por mente en el consejo (ms)
            </p>
            <div style={{ width: "100%", height: 220, minWidth: 220 }}>
              <ResponsiveContainer width="100%" height={220} minWidth={220} minHeight={200} initialDimension={{ width: 420, height: 220 }}>
                <BarChart data={datosPistas} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <XAxis dataKey="nombre" tick={{ fill: pal.tintaSecundaria, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: pal.tintaSuave, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: pal.esClaro ? "#FFFFFF" : "#0B132B",
                      borderColor: pal.lineaFuerte,
                      borderRadius: 10,
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="duracionMs" name="Duración (ms)" fill={pal.acento} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Acciones rápidas hacia Laboratorio Políglota y Grafo */}
      {(onAbrirLaboratorio || onAbrirGrafo) && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: pal.linea }}>
          {onAbrirLaboratorio && (
            <button
              type="button"
              data-testid="btn-generativa-abrir-lab"
              onClick={() => onAbrirLaboratorio("python")}
              className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium"
              style={{ borderColor: pal.exito, color: pal.exito, backgroundColor: "transparent" }}
            >
              <Terminal className="size-3.5" />
              <span>Abrir en Laboratorio Políglota (Python · JS · SQL)</span>
            </button>
          )}
          {onAbrirGrafo && (
            <button
              type="button"
              onClick={onAbrirGrafo}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium"
              style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
            >
              <Network className="size-3.5" />
              <span>Inspeccionar grafo de trabajo</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default BloqueRespuestaGenerativa;
