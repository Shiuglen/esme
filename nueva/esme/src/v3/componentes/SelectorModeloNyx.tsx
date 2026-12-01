import { Check, ChevronDown, Gauge, Search, Sparkles, Zap } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import { IconoCasa, type CasaIA } from "../IconosCasa";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface OpcionModeloV3 {
  readonly id: string;
  readonly casa: CasaIA;
  readonly etiqueta: string;
  readonly wilsonPct: number;
}

export type NivelEsfuerzoNyx = "bajo" | "medio" | "alto" | "maximo";
export type VelocidadNyx = "rapido" | "profundo";

export interface PropsSelectorModeloNyx {
  readonly modelos: readonly OpcionModeloV3[];
  readonly modeloId: string;
  readonly esfuerzo: NivelEsfuerzoNyx;
  readonly velocidad: VelocidadNyx;
  readonly paleta: PaletaMundoEstudio;
  readonly onCambiarModelo: (id: string) => void;
  readonly onCambiarEsfuerzo: (nivel: NivelEsfuerzoNyx) => void;
  readonly onCambiarVelocidad: (vel: VelocidadNyx) => void;
}

const CASAS_FILTRO: readonly { readonly id: "todas" | CasaIA; readonly nombre: string }[] = [
  { id: "todas", nombre: "Todas" },
  { id: "esme", nombre: "Auto" },
  { id: "anthropic", nombre: "Anthropic" },
  { id: "google", nombre: "Google" },
  { id: "deepseek", nombre: "DeepSeek" },
  { id: "openai", nombre: "OpenAI" },
  { id: "qwen", nombre: "Qwen" },
  { id: "xai", nombre: "xAI" },
];

const ESFUERZOS: readonly { readonly id: NivelEsfuerzoNyx; readonly label: string }[] = [
  { id: "bajo", label: "Bajo" },
  { id: "medio", label: "Medio" },
  { id: "alto", label: "Alto" },
  { id: "maximo", label: "Máx" },
];

/**
 * Selector cristalino estilo Nyx Plus: pestañas por casa IA, búsqueda instantánea,
 * selector táctil de razonamiento (Bajo/Medio/Alto/Máx) y modo Rápido/Profundo.
 */
export function SelectorModeloNyx({
  modelos,
  modeloId,
  esfuerzo,
  velocidad,
  paleta,
  onCambiarModelo,
  onCambiarEsfuerzo,
  onCambiarVelocidad,
}: PropsSelectorModeloNyx): React.JSX.Element {
  const [abierto, setAbierto] = useState(false);
  const [casaFiltro, setCasaFiltro] = useState<"todas" | CasaIA>("todas");
  const [busqueda, setBusqueda] = useState("");

  const actual = modelos.find((m) => m.id === modeloId) ?? modelos[0]!;

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return modelos.filter((m) => {
      if (casaFiltro !== "todas" && m.casa !== casaFiltro) return false;
      if (q && !m.etiqueta.toLowerCase().includes(q) && !m.casa.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [modelos, casaFiltro, busqueda]);

  const etiquetaEsfuerzo = ESFUERZOS.find((e) => e.id === esfuerzo)?.label ?? "Alto";

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="selector-modelo"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium transition-colors"
        style={{
          borderColor: abierto ? paleta.acento : paleta.linea,
          backgroundColor: abierto ? paleta.acentoSuave : paleta.fondoHover,
          color: paleta.tinta,
        }}
      >
        <IconoCasa casa={actual.casa} tamano={14} />
        <span className="max-w-[130px] truncate">{actual.etiqueta}</span>
        <span
          className="hidden rounded-md px-1.5 py-0.5 text-[10px] sm:inline"
          style={{ backgroundColor: paleta.acentoSuave, color: paleta.acento }}
        >
          {etiquetaEsfuerzo}
        </span>
        <ChevronDown className="h-3 w-3 opacity-70" />
      </button>

      {abierto ? (
        <div
          role="menu"
          data-testid="menu-modelos"
          className="esme-cristal absolute bottom-10 right-0 z-40 w-[330px] overflow-hidden rounded-2xl border p-3"
          style={{
            backgroundColor: paleta.fondoMenu,
            borderColor: paleta.lineaFuerte,
            boxShadow: paleta.sombraPanel,
            color: paleta.tinta,
          }}
        >
          {/* Buscador */}
          <div
            className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5"
            style={{ borderColor: paleta.linea, backgroundColor: paleta.fondoHover }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: paleta.tintaSuave }} />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar modelo o casa IA…"
              className="w-full bg-transparent text-[12px] outline-none"
              style={{ color: paleta.tinta }}
            />
          </div>

          {/* Pestañas de iconos por casa IA */}
          <div className="mt-2.5 flex items-center gap-1 overflow-x-auto pb-1">
            {CASAS_FILTRO.map((c) => {
              const sel = casaFiltro === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  title={c.nombre}
                  onClick={() => setCasaFiltro(c.id)}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] shrink-0"
                  style={{
                    borderColor: sel ? paleta.acento : paleta.linea,
                    backgroundColor: sel ? paleta.acentoSuave : "transparent",
                    color: sel ? paleta.tinta : paleta.tintaSuave,
                  }}
                >
                  {c.id === "todas" ? (
                    <Sparkles className="h-3 w-3" />
                  ) : (
                    <IconoCasa casa={c.id} tamano={12} />
                  )}
                  {c.id === "todas" ? <span>Todas</span> : null}
                </button>
              );
            })}
          </div>

          {/* Lista de modelos */}
          <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
            {filtrados.map((m) => {
              const sel = m.id === actual.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCambiarModelo(m.id);
                    setAbierto(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] transition-colors"
                  style={{
                    backgroundColor: sel ? paleta.fondoActivo : "transparent",
                    color: paleta.tinta,
                  }}
                >
                  <span className="flex items-center gap-2 truncate">
                    <IconoCasa casa={m.casa} tamano={14} />
                    <span className="truncate font-medium">{m.etiqueta}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className="esme-mono-dato text-[11px]" style={{ color: paleta.tintaSuave }}>
                      {m.wilsonPct}%
                    </span>
                    {sel ? <Check className="h-3.5 w-3.5" style={{ color: paleta.acento }} /> : null}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Control táctil de Esfuerzo de Razonamiento */}
          <div className="mt-3 border-t pt-2.5" style={{ borderColor: paleta.linea }}>
            <div className="mb-1.5 flex items-center justify-between text-[11px]" style={{ color: paleta.tintaSuave }}>
              <span className="inline-flex items-center gap-1">
                <Gauge className="h-3 w-3" /> Esfuerzo de razonamiento
              </span>
              <span className="font-medium" style={{ color: paleta.tinta }}>
                {etiquetaEsfuerzo}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {ESFUERZOS.map((e) => {
                const act = esfuerzo === e.id;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onCambiarEsfuerzo(e.id)}
                    className="rounded-lg border py-1 text-[11px] font-medium transition-colors"
                    style={{
                      borderColor: act ? paleta.acento : paleta.linea,
                      backgroundColor: act ? paleta.acentoSuave : "transparent",
                      color: act ? paleta.tinta : paleta.tintaSuave,
                    }}
                  >
                    {e.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex gap-1">
                {(["rapido", "profundo"] as readonly VelocidadNyx[]).map((v) => {
                  const act = velocidad === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => onCambiarVelocidad(v)}
                      className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
                      style={{
                        borderColor: act ? paleta.acento : paleta.linea,
                        backgroundColor: act ? paleta.acentoSuave : "transparent",
                        color: act ? paleta.tinta : paleta.tintaSuave,
                      }}
                    >
                      <Zap className="h-3 w-3" />
                      {v === "rapido" ? "Rápido" : "Profundo"}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setAbierto(false)}
                className="text-[11px] font-medium"
                style={{ color: paleta.acento }}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
