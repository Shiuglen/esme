// Ronda 25 (v3.25.0) — Vista Editorial de Razonamiento Profundo Verificable (Lujo Silencioso).
// Muestra:
//  1) Línea de pensamiento colapsable sobria (pasos reales: Memoria, Sandbox Python/WASM/SQL, Búsqueda Web, Multi-IA).
//  2) Respuesta editorial limpia en Markdown + GFM + resaltado Prism con botón «Abrir en Laboratorio».
//  3) Tira discreta de citas web verificables [1]..[n] y declaración 100 % honesta de origen.
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import { Highlight, themes } from "prism-react-renderer";
import type React from "react";
import ReactMarkdown from "react-markdown";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import type {
  ArtefactoInteractivoClienteV3,
  RespuestaRazonamientoProfundoClienteV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsTarjetaRazonamientoProfundo {
  readonly resultado: RespuestaRazonamientoProfundoClienteV3;
  readonly pal: PaletaMundoEstudio;
  readonly onAbrirCodigoEnLaboratorio?: (
    lenguaje: "python" | "javascript" | "sql",
    codigo: string,
  ) => void;
  readonly onAbrirArtefactoEnLienzo?: (artefacto: ArtefactoInteractivoClienteV3) => void;
}

function etiquetaOrigen(origen: RespuestaRazonamientoProfundoClienteV3["origenInteligencia"]): string {
  if (origen === "modelos-reales") return "Modelos reales + comprobación";
  if (origen === "hibrido-verificado") return "Híbrido real + caja aislada";
  return "Verificación local + caja aislada";
}

export function esUrlHttpsSeguraCita(urlCruda: unknown): string | null {
  if (typeof urlCruda !== "string") return null;
  const limpia = urlCruda.trim();
  if (!limpia || /[\x00-\x1f\x7f\s]/.test(limpia)) return null;
  try {
    const parsed = new URL(limpia);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function TarjetaRazonamientoProfundo({
  resultado,
  pal,
  onAbrirCodigoEnLaboratorio,
  onAbrirArtefactoEnLienzo,
}: PropsTarjetaRazonamientoProfundo): React.JSX.Element {
  const ev = resultado.evidenciaEjecutable;
  const prismTheme = pal.esClaro ? themes.github : themes.nightOwl;

  const resumenPensamiento = [
    `${resultado.pasosPensamiento.length} pasos`,
    ev?.ejecutado ? `${ev.lenguaje === "python" ? "Python 3" : ev.lenguaje === "sql" ? "SQL" : "JS WASM"} (${ev.duracionMs} ms)` : null,
    resultado.citasWeb.length > 0 ? `${resultado.citasWeb.length} fuentes web` : null,
    resultado.recuerdosUsados.length > 0 ? `${resultado.recuerdosUsados.length} recuerdos` : null,
    `${resultado.duracionTotalMs} ms`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article
      data-testid="tarjeta-razonamiento-profundo"
      className="w-full space-y-5 py-2"
    >
      {/* 1. Línea de pensamiento colapsable estilo Claude Thinking / Linear (silencio y precisión) */}
      <details
        data-testid="pensamiento-colapsable-r25"
        className="group rounded-xl border transition-colors"
        style={{
          borderColor: pal.linea,
          backgroundColor: pal.esClaro ? "rgba(255,255,255,0.65)" : "rgba(18,18,22,0.72)",
        }}
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-[12.5px] [&::-webkit-details-marker]:hidden">
          <span className="inline-flex min-w-0 items-center gap-2">
            <ChevronRight
              className="size-3.5 shrink-0 transition-transform group-open:rotate-90"
              style={{ color: pal.tintaSuave }}
            />
            <span className="font-medium" style={{ color: pal.tinta }}>
              Razonamiento verificado
            </span>
            <span className="truncate font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
              {resumenPensamiento}
            </span>
          </span>
          <span
            className="shrink-0 text-[11px]"
            style={{ color: ev?.ok ? pal.exito : pal.tintaSuave }}
          >
            {etiquetaOrigen(resultado.origenInteligencia)}
          </span>
        </summary>

        <div className="space-y-2 border-t px-4 py-3" style={{ borderColor: pal.linea }}>
          {resultado.pasosPensamiento.map((paso) => (
            <div key={paso.id} className="flex items-start justify-between gap-3 text-[12.5px]">
              <div className="flex min-w-0 items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 size-3.5 shrink-0"
                  style={{ color: paso.estado === "completado" ? pal.exito : pal.tintaSuave }}
                />
                <div className="min-w-0">
                  <span className="font-medium" style={{ color: pal.tinta }}>
                    {paso.titulo}:
                  </span>{" "}
                  <span style={{ color: pal.tintaSecundaria }}>{paso.resumen}</span>
                </div>
              </div>
              <span className="esme-tabular shrink-0 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                {paso.duracionMs} ms
              </span>
            </div>
          ))}

          {(ev?.ejecutado && ev.codigoGenerado && onAbrirCodigoEnLaboratorio) ||
          (resultado.artefactoInteractivo && onAbrirArtefactoEnLienzo) ? (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {ev?.ejecutado && ev.codigoGenerado && onAbrirCodigoEnLaboratorio && (
                <button
                  type="button"
                  data-testid="btn-razonamiento-abrir-lab"
                  onClick={() => onAbrirCodigoEnLaboratorio(ev.lenguaje, ev.codigoGenerado)}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                >
                  <Terminal className="size-3.5" style={{ color: pal.tintaSecundaria }} />
                  <span>Abrir código ejecutado en Laboratorio ({ev.motor})</span>
                </button>
              )}
              {resultado.artefactoInteractivo && onAbrirArtefactoEnLienzo && (
                <button
                  type="button"
                  data-testid="btn-razonamiento-abrir-artefacto"
                  onClick={() => onAbrirArtefactoEnLienzo(resultado.artefactoInteractivo!)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: pal.esClaro ? "#16161A" : "#F6F1EA",
                    color: pal.esClaro ? "#FFFFFF" : "#120F0D",
                  }}
                >
                  <ShieldCheck className="size-3.5" />
                  <span>Abrir App Interactiva en Lienzo</span>
                </button>
              )}
            </div>
          ) : null}
        </div>
      </details>

      {/* 2. Respuesta editorial limpia en Markdown + GFM + bloques Prism (cero muros ni cajitas baratas) */}
      <div
        data-testid="razonamiento-markdown-cuerpo"
        className="space-y-4 text-[15px] leading-[1.72]"
        style={{ color: pal.tinta }}
      >
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: ({ children }) => (
              <h2 className="esme-editorial text-[24px] font-medium tracking-[-0.02em]" style={{ color: pal.tinta }}>
                {children}
              </h2>
            ),
            h2: ({ children }) => (
              <h3 className="pt-1 text-[18px] font-semibold tracking-[-0.015em]" style={{ color: pal.tinta }}>
                {children}
              </h3>
            ),
            h3: ({ children }) => (
              <h4 className="pt-1 text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                {children}
              </h4>
            ),
            p: ({ children }) => (
              <p className="max-w-[68ch] leading-[1.72]" style={{ color: pal.tintaSecundaria }}>
                {children}
              </p>
            ),
            ul: ({ children }) => <ul className="space-y-1.5 pl-4 list-disc">{children}</ul>,
            ol: ({ children }) => <ol className="space-y-1.5 pl-5 list-decimal">{children}</ol>,
            li: ({ children }) => (
              <li className="leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                {children}
              </li>
            ),
            strong: ({ children }) => (
              <strong className="font-semibold" style={{ color: pal.tinta }}>
                {children}
              </strong>
            ),
            a: ({ href, children }) => {
              const urlSegura = esUrlHttpsSeguraCita(href);
              if (!urlSegura) {
                return (
                  <span className="underline decoration-dotted" style={{ color: pal.tintaSecundaria }}>
                    {children}
                  </span>
                );
              }
              return (
                <a
                  href={urlSegura}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2"
                  style={{ color: pal.acentoTexto }}
                >
                  {children}
                </a>
              );
            },
            table: ({ children }) => (
              <div className="overflow-x-auto rounded-xl border" style={{ borderColor: pal.linea }}>
                <table className="w-full border-collapse text-left text-[13px]">{children}</table>
              </div>
            ),
            thead: ({ children }) => (
              <thead style={{ backgroundColor: pal.esClaro ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.03)" }}>
                {children}
              </thead>
            ),
            th: ({ children }) => (
              <th
                className="border-b px-3.5 py-2 font-medium"
                style={{ borderColor: pal.linea, color: pal.tinta }}
              >
                {children}
              </th>
            ),
            td: ({ children }) => (
              <td
                className="esme-tabular border-b px-3.5 py-2"
                style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
              >
                {children}
              </td>
            ),
            code: ({ className, children }) => {
              const match = /language-(\w+)/.exec(className || "");
              const texto = String(children).replace(/\n$/, "");
              if (!match) {
                return (
                  <code
                    className="rounded px-1.5 py-0.5 font-mono text-[13px]"
                    style={{
                      backgroundColor: pal.esClaro ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.08)",
                      color: pal.tinta,
                    }}
                  >
                    {children}
                  </code>
                );
              }
              const lang = match[1] === "py" ? "python" : match[1] === "js" ? "javascript" : match[1]!;
              const ejecutable: "python" | "javascript" | "sql" | null =
                lang === "python" ? "python" : lang === "javascript" || lang === "typescript" ? "javascript" : lang === "sql" ? "sql" : null;
              return (
                <div
                  className="overflow-hidden rounded-xl border"
                  style={{
                    borderColor: pal.linea,
                    backgroundColor: pal.esClaro ? "#F8FAFC" : "#0D0D11",
                  }}
                >
                  <div
                    className="flex items-center justify-between border-b px-3.5 py-1.5 font-mono text-[11px]"
                    style={{ borderColor: pal.linea, color: pal.tintaSuave }}
                  >
                    <span>{lang}</span>
                    <div className="flex items-center gap-2">
                      {ejecutable && onAbrirCodigoEnLaboratorio && (
                        <button
                          type="button"
                          onClick={() => onAbrirCodigoEnLaboratorio(ejecutable, texto)}
                          className="inline-flex items-center gap-1 hover:opacity-100"
                          style={{ color: pal.tinta }}
                        >
                          <Terminal className="size-3" />
                          <span>Correr</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(texto);
                          toast.success("Código copiado");
                        }}
                        className="inline-flex items-center gap-1 hover:opacity-100"
                        style={{ color: pal.tintaSecundaria }}
                      >
                        <Copy className="size-3" />
                        <span>Copiar</span>
                      </button>
                    </div>
                  </div>
                  <Highlight theme={prismTheme} code={texto} language={lang}>
                    {({ style, tokens, getLineProps, getTokenProps }) => (
                      <pre
                        className="overflow-x-auto p-3.5 font-mono text-[12.5px] leading-relaxed"
                        style={{ ...style, background: "transparent", margin: 0 }}
                      >
                        {tokens.map((line, i) => (
                          <div key={i} {...getLineProps({ line })}>
                            {line.map((token, key) => (
                              <span key={key} {...getTokenProps({ token })} />
                            ))}
                          </div>
                        ))}
                      </pre>
                    )}
                  </Highlight>
                </div>
              );
            },
          }}
        >
          {resultado.respuestaMarkdown}
        </ReactMarkdown>
      </div>

      {/* 2b. Traza de Autorreparación Real (Intento 1 falló -> Diagnóstico -> Parche -> Verificado) */}
      {resultado.intentosAutorreparacion && resultado.intentosAutorreparacion.length > 1 && (
        <section
          data-testid="traza-autorreparacion"
          aria-label="Traza de autorreparación en caja aislada"
          className="space-y-2.5 rounded-xl border p-4"
          style={{
            borderColor: pal.lineaFuerte,
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.72)" : "rgba(18,18,22,0.72)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
            <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: pal.tinta }}>
              <Wrench className="size-3.5" style={{ color: pal.tintaSecundaria }} />
              <span>Autorreparación verificada ({resultado.intentosAutorreparacion.length} intentos)</span>
            </span>
            <span className="font-mono text-[11px]" style={{ color: pal.exito }}>
              {resultado.convergioPorAutorreparacion || resultado.convergenciaAutorreparacion
                ? "Convergencia probada"
                : "Registrada"}
            </span>
          </div>
          <ol className="space-y-2">
            {resultado.intentosAutorreparacion.map((it) => (
              <li
                key={`rep-${it.intento}`}
                className="rounded-lg border px-3 py-2 text-[12px]"
                style={{ borderColor: pal.linea }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: pal.tinta }}>
                    {it.ok ? (
                      <CheckCircle2 className="size-3.5" style={{ color: pal.exito }} />
                    ) : (
                      <AlertTriangle className="size-3.5" style={{ color: pal.aviso }} />
                    )}
                    <span>
                      Intento {it.intento} ({it.lenguaje}) · {it.ok ? `Aprobado (${it.pruebasPasadas}/${Math.max(1, it.pruebasCorridas)})` : "Error detectado"}
                    </span>
                  </span>
                  <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                    {it.duracionMs} ms
                  </span>
                </div>
                {it.error && (
                  <p className="mt-1 font-mono text-[11px]" style={{ color: pal.aviso }}>
                    Error: {it.error}
                  </p>
                )}
                {it.diagnostico && (
                  <p className="mt-1 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                    Diagnóstico: {it.diagnostico}
                  </p>
                )}
                {it.parcheAplicado && (
                  <p className="mt-1 font-mono text-[11px]" style={{ color: pal.tinta }}>
                    Parche: {it.parcheAplicado}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* 2c. UI Generativa Automática (Recharts sobrio cuando el sandbox comprueba cifras comparables) */}
      {resultado.datosGrafico && resultado.datosGrafico.barras.length >= 2 && (
        <section
          data-testid="grafico-generativo-razonamiento"
          aria-label={resultado.datosGrafico.titulo}
          className="space-y-3 rounded-xl border p-4"
          style={{
            borderColor: pal.linea,
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.72)" : "rgba(18,18,22,0.72)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium" style={{ color: pal.tinta }}>
              <BarChart3 className="size-3.5" style={{ color: pal.tintaSuave }} />
              <span>{resultado.datosGrafico.titulo}</span>
            </span>
            <span className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
              {resultado.datosGrafico.unidad} · comprobado en sandbox
            </span>
          </div>
          <div className="h-[190px] w-full" style={{ minWidth: 220, minHeight: 180 }}>
            <ResponsiveContainer width="100%" height={190} minWidth={220} minHeight={180} initialDimension={{ width: 420, height: 190 }}>
              <BarChart
                data={[...resultado.datosGrafico.barras]}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={pal.esClaro ? "rgba(22,22,26,0.08)" : "rgba(244,244,246,0.08)"}
                />
                <XAxis
                  dataKey="etiqueta"
                  tick={{ fill: pal.tintaSuave, fontSize: 11.5 }}
                  axisLine={{ stroke: pal.linea }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: pal.tintaSuave, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={58}
                />
                <Tooltip
                  cursor={{ fill: pal.esClaro ? "rgba(22,22,26,0.04)" : "rgba(244,244,246,0.05)" }}
                  contentStyle={{
                    backgroundColor: pal.fondoMenu,
                    borderColor: pal.lineaFuerte,
                    borderRadius: 10,
                    fontSize: 12,
                    color: pal.tinta,
                  }}
                />
                <Bar
                  dataKey="valor"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={54}
                  fill={pal.esClaro ? "#1F2937" : "#D4D4DC"}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* 3. Citas web verificadas [1]..[n] */}
      {resultado.citasWeb.length > 0 && (
        <div data-testid="razonamiento-citas-web" className="space-y-2 border-t pt-4" style={{ borderColor: pal.linea }}>
          <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: pal.tintaSuave }}>
            <Globe className="size-3.5" />
            <span>Fuentes consultadas</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {resultado.citasWeb.map((c) => {
              const urlSegura = esUrlHttpsSeguraCita(c.url);
              const contenido = (
                <>
                  <div className="flex items-center justify-between gap-2 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                    <span className="truncate font-mono">
                      [{c.indice}] {c.dominio}
                    </span>
                    {urlSegura && <ExternalLink className="size-3 shrink-0" />}
                  </div>
                  <span className="line-clamp-1 text-[13px] font-medium" style={{ color: pal.tinta }}>
                    {c.titulo}
                  </span>
                  <span className="line-clamp-2 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                    {c.extracto}
                  </span>
                </>
              );
              const estiloCaja = {
                borderColor: pal.linea,
                backgroundColor: pal.esClaro ? "rgba(255,255,255,0.6)" : "rgba(18,18,22,0.65)",
              };
              if (!urlSegura) {
                return (
                  <div
                    key={c.id}
                    data-testid="cita-url-bloqueada"
                    className="flex flex-col gap-1 rounded-xl border p-3 text-left opacity-80"
                    style={estiloCaja}
                  >
                    {contenido}
                  </div>
                );
              }
              return (
                <a
                  key={c.id}
                  href={urlSegura}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col gap-1 rounded-xl border p-3 text-left transition-colors"
                  style={estiloCaja}
                >
                  {contenido}
                </a>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Recibo de Coste por Resultado Comprobado + Playbook ACE + Transparencia */}
      <footer
        data-testid="recibo-coste-prueba"
        className="space-y-2 border-t pt-3 text-[11.5px]"
        style={{ borderColor: pal.linea, color: pal.tintaSuave }}
      >
        {resultado.reciboCostePrueba && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
            <span className="inline-flex items-center gap-1" style={{ color: pal.exito }}>
              <ShieldCheck className="size-3.5" />
              <span>
                {resultado.reciboCostePrueba.verificadoPorSandbox ? "Resultado comprobado" : "Evaluado"}
              </span>
            </span>
            <span>· {resultado.duracionTotalMs} ms</span>
            <span>· ~${resultado.reciboCostePrueba.costeEstimadoUsd.toFixed(4)}</span>
            <span style={{ color: pal.tinta }}>
              · -{resultado.reciboCostePrueba.ahorroVsSesionLargaPct}% vs sesión larga
            </span>
            {resultado.reciboCostePrueba.reglasAceAplicadas > 0 && (
              <span className="inline-flex items-center gap-1" style={{ color: pal.tintaSecundaria }}>
                <BookOpen className="size-3" />
                <span>{resultado.reciboCostePrueba.reglasAceAplicadas} regla(s) ACE</span>
              </span>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{resultado.declaracionOrigen}</span>
          {resultado.reciboSha256 && (
            <span className="font-mono">recibo {resultado.reciboSha256.slice(0, 12)}</span>
          )}
        </div>
      </footer>
    </article>
  );
}

export default TarjetaRazonamientoProfundo;
