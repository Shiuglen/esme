import { Check, ChevronRight, Cpu, Layers, ShieldCheck, Sparkles } from "lucide-react";
import type React from "react";
import { useState } from "react";
import type { MisionEnjambreV3 } from "../cliente-vivo";
import { ETIQUETA_CASA } from "../IconosCasa";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsMissionControlPanel {
  readonly mision: MisionEnjambreV3;
  readonly paleta: PaletaMundoEstudio;
}

interface OpcionDecision {
  readonly num: number;
  readonly titulo: string;
  readonly detalle: string;
  readonly recomendada?: boolean;
}

const OPCIONES_DECISION: readonly OpcionDecision[] = [
  {
    num: 1,
    titulo: "Publicar en Faro 133 con rollback automático",
    detalle: "Verifica firma Ed25519 + smoke test vivo; pausa < 2 s.",
    recomendada: true,
  },
  {
    num: 2,
    titulo: "Guardar solo como candidato en staging local",
    detalle: "Cero impacto en producción; listo para revisión manual.",
  },
  {
    num: 3,
    titulo: "Mantener ambos despliegues en paralelo (A/B)",
    detalle: "Permite comparar latencia y contraste real con el equipo.",
  },
];

/**
 * Mission Control vivo dentro de VistaEnjambreVivo:
 * 1) Treemap proporcional de la Ventana de Contexto con Compactación en 1 clic
 * 2) Timeline Gantt multi-agente con coste + popover de confianza del Enrutador
 * 3) Tarjeta de Decisión Táctil (1/2/3 + "Deslizar para aprobar")
 */
export function MissionControlPanel({
  mision,
  paleta,
}: PropsMissionControlPanel): React.JSX.Element {
  const [compactado, setCompactado] = useState(false);
  const [subSeleccionado, setSubSeleccionado] = useState<string | null>(null);
  const [opcionElegida, setOpcionElegida] = useState<number>(1);
  const [progresoSlide, setProgresoSlide] = useState<number>(0);
  const [aprobado, setAprobado] = useState<boolean>(false);

  const tokensConversacion = compactado ? 18.4 : 47.4;
  const tokensArchivos = compactado ? 16.2 : 31.5;
  const tokensHerramientas = compactado ? 9.8 : 24.6;
  const tokensTotal = 200;
  const tokensUsados = Math.round((tokensConversacion + tokensArchivos + tokensHerramientas) * 10) / 10;
  const pctUsado = Math.round((tokensUsados / tokensTotal) * 100);
  const tokensLibres = Math.max(0, Math.round((tokensTotal - tokensUsados) * 10) / 10);

  const bloquesTreemap = [
    { id: "conv", label: "Conversación", k: tokensConversacion, color: paleta.acento },
    { id: "arch", label: "Archivos", k: tokensArchivos, color: paleta.acentoSecundario },
    { id: "herr", label: "Herramientas", k: tokensHerramientas, color: paleta.aviso },
    { id: "lib", label: "Libre", k: tokensLibres, color: paleta.lineaFuerte },
  ];

  const subagentes = mision.agentes.length > 0
    ? mision.agentes.map((a) => ({
        id: a.id,
        rol: a.rol,
        nombreCasa: ETIQUETA_CASA[a.casa] ?? a.casa,
        propiedadExclusiva: a.propiedadExclusiva,
        tokensUsados: a.tokens,
        duracionMs: a.duracionMs,
      }))
    : [
        {
          id: "sub-arq",
          rol: "Arquitecto",
          nombreCasa: "DeepSeek",
          propiedadExclusiva: ["docs/arquitectura"],
          tokensUsados: 145,
          duracionMs: 1200,
        },
        {
          id: "sub-con",
          rol: "Constructor",
          nombreCasa: "Claude",
          propiedadExclusiva: ["src/nucleo"],
          tokensUsados: 210,
          duracionMs: 2800,
        },
      ];

  const maxMs = Math.max(1200, ...subagentes.map((s) => Math.max(400, s.duracionMs || 1400)));

  return (
    <section
      data-testid="mission-control-panel"
      className="grid grid-cols-1 gap-4 lg:grid-cols-12"
      aria-label="Mission Control de contexto, Gantt y decisiones táctiles"
    >
      {/* Columna izquierda (7 cols): Treemap Contexto + Timeline Gantt + Popover de Confianza */}
      <div className="space-y-4 lg:col-span-7">
        {/* 1. Treemap de Ventana de Contexto */}
        <div
          className="esme-cristal rounded-2xl border p-4"
          style={{ borderColor: paleta.linea, backgroundColor: paleta.fondoPanel }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-[13px] font-medium" style={{ color: paleta.tinta }}>
                <Cpu className="h-3.5 w-3.5" style={{ color: paleta.acento }} />
                Ventana de contexto en vivo
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="esme-titular text-[22px] esme-tabular" style={{ color: paleta.tinta }}>
                  {pctUsado}%
                </span>
                <span className="esme-mono-dato text-[11.5px]" style={{ color: paleta.tintaSuave }}>
                  {tokensUsados}k / {tokensTotal}k tokens · {compactado ? "compactado (-57%)" : "listo para compactar"}
                </span>
              </div>
            </div>
            <button
              type="button"
              data-testid="btn-compactar-contexto"
              onClick={() => setCompactado((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium transition-colors"
              style={{
                borderColor: compactado ? paleta.exito : paleta.lineaFuerte,
                backgroundColor: compactado ? `${paleta.exito}20` : paleta.acentoSuave,
                color: compactado ? paleta.exito : paleta.tinta,
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {compactado ? "Compactado ✓" : "Compactar"}
            </button>
          </div>

          {/* Bloques proporcionales reales */}
          <div className="mt-3 flex h-14 w-full gap-1.5 overflow-hidden rounded-xl">
            {bloquesTreemap.map((b) => {
              const pct = Math.max(8, Math.round((b.k / tokensTotal) * 100));
              return (
                <div
                  key={b.id}
                  style={{
                    width: `${pct}%`,
                    backgroundColor: b.id === "lib" ? paleta.fondoHover : `${b.color}28`,
                    borderColor: b.id === "lib" ? paleta.linea : `${b.color}88`,
                  }}
                  className="flex flex-col justify-between overflow-hidden rounded-lg border px-2 py-1.5"
                >
                  <span className="truncate text-[10px] font-medium" style={{ color: paleta.tinta }}>
                    {b.label}
                  </span>
                  <span className="esme-mono-dato text-[10.5px]" style={{ color: paleta.tintaSecundaria }}>
                    {b.k}k
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 2. Timeline Gantt Multi-Agente + Popover de Confianza del Enrutador */}
        <div
          className="esme-cristal rounded-2xl border p-4"
          style={{ borderColor: paleta.linea, backgroundColor: paleta.fondoPanel }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-medium" style={{ color: paleta.tinta }}>
              <Layers className="h-3.5 w-3.5" style={{ color: paleta.acento }} />
              Cronograma Gantt · Enrutador con afinidad
            </div>
            <span className="esme-mono-dato text-[11px]" style={{ color: paleta.tintaSuave }}>
              Clic en una barra para inspeccionar afinidad
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {subagentes.map((s, idx) => {
              const dur = Math.max(450, s.duracionMs || (idx + 1) * 900);
              const anchoPct = Math.min(92, Math.max(22, Math.round((dur / maxMs) * 78)));
              const inicioPct = Math.min(24, idx * 8);
              const coste = `$${((s.tokensUsados || 145) * 0.00018).toFixed(2)}`;
              const abierto = subSeleccionado === s.id;
              const afinidades = [
                { casa: s.nombreCasa, pct: 94 - idx * 3, color: paleta.exito },
                { casa: "Gemini 2.5", pct: 68 - idx * 4, color: paleta.acento },
                { casa: "DeepSeek v4", pct: 41 + idx * 5, color: paleta.acentoSecundario },
              ];

              return (
                <div key={s.id} className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setSubSeleccionado(abierto ? null : s.id)}
                    className="grid w-full grid-cols-12 items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors"
                    style={{
                      backgroundColor: abierto ? paleta.fondoActivo : paleta.fondoHover,
                    }}
                  >
                    <div className="col-span-4 truncate">
                      <div className="truncate text-[12px] font-medium" style={{ color: paleta.tinta }}>
                        {s.rol} · {s.nombreCasa}
                      </div>
                      <div className="esme-mono-dato truncate text-[10px]" style={{ color: paleta.tintaSuave }}>
                        {s.propiedadExclusiva[0] ?? "ámbito propio"}
                      </div>
                    </div>
                    <div className="col-span-6">
                      <div className="relative h-3 w-full rounded-full" style={{ backgroundColor: paleta.fondoApp }}>
                        <div
                          className="absolute top-0 h-3 rounded-full transition-all"
                          style={{
                            left: `${inicioPct}%`,
                            width: `${anchoPct}%`,
                            background: `linear-gradient(90deg, ${paleta.acento}, ${paleta.exito})`,
                          }}
                        />
                      </div>
                    </div>
                    <div className="col-span-2 text-right esme-mono-dato text-[11px]" style={{ color: paleta.tintaSecundaria }}>
                      {(dur / 1000).toFixed(1)}s · {coste}
                    </div>
                  </button>

                  {abierto ? (
                    <div
                      data-testid="popover-afinidad-router"
                      className="rounded-xl border p-3 text-[11.5px]"
                      style={{ borderColor: paleta.lineaFuerte, backgroundColor: paleta.fondoComposer }}
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <span className="font-medium" style={{ color: paleta.tinta }}>
                          Puntuación del Enrutador para «{s.rol}»
                        </span>
                        <span className="esme-mono-dato text-[10.5px]" style={{ color: paleta.exito }}>
                          casa ≠ verificador
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {afinidades.map((af) => (
                          <div key={af.casa} className="grid grid-cols-12 items-center gap-2">
                            <span className="col-span-4 truncate" style={{ color: paleta.tintaSecundaria }}>
                              {af.casa}
                            </span>
                            <div className="col-span-6 h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: paleta.fondoHover }}>
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${af.pct}%`, backgroundColor: af.color }}
                              />
                            </div>
                            <span className="col-span-2 text-right esme-mono-dato text-[10.5px]" style={{ color: paleta.tinta }}>
                              {af.pct}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Columna derecha (5 cols): Tarjeta de Decisión Táctil + Slide-to-Approve */}
      <div
        className="esme-cristal flex flex-col justify-between rounded-2xl border p-4 lg:col-span-5"
        style={{ borderColor: paleta.lineaFuerte, backgroundColor: paleta.fondoPanel }}
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium" style={{ color: paleta.tintaSecundaria }}>
              Te necesita · Decisión guiada
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
              style={{
                backgroundColor: aprobado ? `${paleta.exito}22` : `${paleta.aviso}22`,
                color: aprobado ? paleta.exito : paleta.aviso,
              }}
            >
              <ShieldCheck className="h-3 w-3" />
              {aprobado ? "Aprobada y sellada" : "Reversible · 1 acción"}
            </span>
          </div>

          <h3 className="mt-2 text-[15px] font-semibold leading-snug" style={{ color: paleta.tinta }}>
            ¿Cómo promovemos el resultado verificado de esta misión?
          </h3>

          <div className="mt-3 space-y-2">
            {OPCIONES_DECISION.map((op) => {
              const sel = opcionElegida === op.num;
              return (
                <button
                  key={op.num}
                  type="button"
                  onClick={() => {
                    setOpcionElegida(op.num);
                    setAprobado(false);
                    setProgresoSlide(0);
                  }}
                  className="flex w-full items-start gap-2.5 rounded-xl border p-3 text-left transition-colors"
                  style={{
                    borderColor: sel ? paleta.acento : paleta.linea,
                    backgroundColor: sel ? paleta.acentoSuave : paleta.fondoHover,
                  }}
                >
                  <span
                    className="esme-mono-dato mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold"
                    style={{
                      backgroundColor: sel ? paleta.acento : paleta.fondoComposer,
                      color: sel ? paleta.tintaSobreAcento : paleta.tintaSecundaria,
                    }}
                  >
                    {op.num}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5 text-[12.5px] font-medium" style={{ color: paleta.tinta }}>
                      <span className="truncate">{op.titulo}</span>
                      {op.recomendada ? (
                        <span
                          className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{ backgroundColor: `${paleta.exito}24`, color: paleta.exito }}
                        >
                          Recomendada
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[11.5px]" style={{ color: paleta.tintaSuave }}>
                      {op.detalle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Control táctil "Deslizar para aprobar" */}
        <div className="mt-4 space-y-2 border-t pt-3" style={{ borderColor: paleta.linea }}>
          <div className="flex items-center justify-between text-[11.5px]" style={{ color: paleta.tintaSecundaria }}>
            <span>Desliza hasta el final para aprobar opción {opcionElegida}</span>
            <span className="esme-mono-dato" style={{ color: aprobado ? paleta.exito : paleta.acento }}>
              {aprobado ? "100% ✓" : `${progresoSlide}%`}
            </span>
          </div>
          <div
            className="relative flex h-10 items-center rounded-full border px-2"
            style={{
              borderColor: aprobado ? paleta.exito : paleta.lineaFuerte,
              backgroundColor: aprobado ? `${paleta.exito}22` : paleta.fondoComposer,
            }}
          >
            <input
              type="range"
              min={0}
              max={100}
              value={aprobado ? 100 : progresoSlide}
              aria-label="Deslizar para aprobar acción crítica"
              data-testid="slider-aprobar-mision"
              onChange={(e) => {
                const v = Number(e.target.value);
                setProgresoSlide(v);
                if (v >= 95) setAprobado(true);
                else setAprobado(false);
              }}
              className="relative z-10 h-full w-full cursor-pointer opacity-0"
            />
            <div
              className="pointer-events-none absolute left-1.5 flex h-7 w-7 items-center justify-center rounded-full transition-all"
              style={{
                left: `calc(${aprobado ? 100 : progresoSlide}% - ${(aprobado ? 100 : progresoSlide) * 0.34}px + 4px)`,
                backgroundColor: aprobado ? paleta.exito : paleta.acento,
                color: paleta.tintaSobreAcento,
              }}
            >
              {aprobado ? <Check className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </div>
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center whitespace-nowrap pl-6 text-[12px] font-medium"
              style={{ color: aprobado ? paleta.exito : paleta.tintaSecundaria }}
            >
              {aprobado ? `Opción ${opcionElegida} aprobada con sello SHA-256` : "Deslizar para ejecutar →"}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
