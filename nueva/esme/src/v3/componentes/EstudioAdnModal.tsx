import { Check, Copy, RotateCcw, ShieldCheck, Sparkles, Wand2, X } from "lucide-react";
import type React from "react";
import { useState } from "react";
import {
  generarAdnDesdePrompt,
  PRESETS_ADN_ESME,
  serializarSkinAdn,
  type AdnVisualPersonalizado,
  type CristalAdn,
  type DensidadAdn,
  type TipografiaAdn,
} from "../motor-adn-visual";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsEstudioAdnModal {
  readonly abierto: boolean;
  readonly adnActual: AdnVisualPersonalizado;
  readonly adnAnterior: AdnVisualPersonalizado | null;
  readonly paleta: PaletaMundoEstudio;
  readonly onAplicarAdn: (nuevo: AdnVisualPersonalizado) => void;
  readonly onCerrar: () => void;
}

const PROMPTS_RAPIDOS = [
  "Bosque esmeralda con oro y cristal óptico",
  "Editorial suizo claro con carmesí y espacio",
  "Cian glaciar compacto estilo cabina técnica",
  "Nyx amatista profundo con contraste alto",
  "Obsidiana y oro lujo arquitectónico",
] as const;

export function EstudioAdnModal({
  abierto,
  adnActual,
  adnAnterior,
  paleta,
  onAplicarAdn,
  onCerrar,
}: PropsEstudioAdnModal): React.JSX.Element | null {
  const [prompt, setPrompt] = useState(adnActual.origenPrompt ?? "");
  const [copiado, setCopiado] = useState(false);

  if (!abierto) return null;

  const aplicarDesdePrompt = (texto: string): void => {
    const limpio = texto.trim();
    if (!limpio) return;
    setPrompt(limpio);
    onAplicarAdn(generarAdnDesdePrompt(limpio));
  };

  const actualizarRasgo = (
    parcial: Partial<Pick<AdnVisualPersonalizado, "densidad" | "cristal" | "tipografia">>,
  ): void => {
    onAplicarAdn({
      ...adnActual,
      ...parcial,
      radioPx:
        parcial.densidad === "compacta"
          ? 10
          : parcial.densidad === "editorial"
            ? 16
            : adnActual.radioPx,
    });
  };

  const copiarSkin = async (): Promise<void> => {
    const json = serializarSkinAdn(adnActual);
    try {
      await navigator.clipboard?.writeText(json);
    } catch {
      // entorno sin portapapeles
    }
    setCopiado(true);
    window.setTimeout(() => setCopiado(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Estudio de ADN Visual de Esme"
      data-testid="estudio-adn-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(3, 6, 16, 0.72)", backdropFilter: "blur(10px)" }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCerrar();
      }}
    >
      <div
        className="esme-cristal flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: paleta.fondoMenu,
          borderColor: paleta.lineaFuerte,
          boxShadow: paleta.sombraPanel,
          color: paleta.tinta,
        }}
      >
        <div
          className="flex items-center justify-between gap-3 border-b px-6 py-4"
          style={{ borderColor: paleta.linea }}
        >
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4" style={{ color: paleta.acento }} />
            <div>
              <h2 className="esme-titular text-[18px]">Estudio de ADN Visual · Pieles Vivas</h2>
              <p className="text-[12px]" style={{ color: paleta.tintaSuave }}>
                Cambia colores, atmósfera, cristalización, tipografía y densidad al instante o descríbelo en español.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar estudio de ADN"
            className="flex h-8 w-8 items-center justify-center rounded-lg border"
            style={{ borderColor: paleta.linea, color: paleta.tintaSecundaria }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* 1. Generador en vivo por prompt */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-medium" style={{ color: paleta.tinta }}>
                Generar ADN describiéndolo («hazla como…»)
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium esme-tabular"
                style={{
                  backgroundColor: paleta.acentoSuave,
                  color: adnActual.wcagAA ? paleta.exito : paleta.aviso,
                }}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                WCAG {adnActual.contrasteTinta.toFixed(1)}:1 · {adnActual.wcagAA ? "AA+ verificado" : "revisar"}
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                aplicarDesdePrompt(prompt);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ej: bosque esmeralda con oro, editorial suizo blanco y carmesí, cian glaciar…"
                data-testid="input-prompt-adn"
                className="h-10 flex-1 rounded-xl border bg-transparent px-3.5 text-[13px] outline-none"
                style={{ borderColor: paleta.lineaFuerte, color: paleta.tinta }}
              />
              <button
                type="submit"
                data-testid="btn-generar-adn"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-[12.5px] font-medium transition-opacity hover:opacity-90"
                style={{ backgroundColor: paleta.acento, color: paleta.tintaSobreAcento }}
              >
                <Wand2 className="h-3.5 w-3.5" />
                Mutar ADN
              </button>
            </form>

            <div className="flex flex-wrap gap-1.5">
              {PROMPTS_RAPIDOS.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => aplicarDesdePrompt(sug)}
                  className="rounded-full border px-2.5 py-1 text-[11px] transition-colors"
                  style={{
                    borderColor: paleta.linea,
                    color: paleta.tintaSecundaria,
                    backgroundColor: paleta.fondoHover,
                  }}
                >
                  {sug}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Galería de 5 mundos curados */}
          <div className="space-y-2">
            <div className="text-[12.5px] font-medium" style={{ color: paleta.tinta }}>
              5 Mundos de Colección
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {PRESETS_ADN_ESME.map((preset) => {
                const activo = adnActual.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`preset-adn-${preset.id}`}
                    onClick={() => onAplicarAdn(preset)}
                    className="group flex flex-col gap-2 rounded-xl border p-3 text-left transition-transform hover:-translate-y-0.5"
                    style={{
                      borderColor: activo ? preset.acento : paleta.linea,
                      backgroundColor: activo ? paleta.fondoActivo : paleta.fondoHover,
                    }}
                  >
                    {/* Mini vista previa fiel del mundo */}
                    <div
                      className="relative h-14 w-full overflow-hidden rounded-lg border"
                      style={{
                        background: `radial-gradient(circle at 80% 20%, ${preset.acento}55, transparent 58%), radial-gradient(circle at 20% 85%, ${preset.acentoSecundario}44, transparent 52%), ${preset.suelo}`,
                        borderColor: "rgba(255,255,255,0.12)",
                      }}
                    >
                      <div
                        className="absolute bottom-2 left-2 right-2 flex items-center justify-between rounded-md px-2 py-1 text-[10px]"
                        style={{
                          backgroundColor: `${preset.superficie}cc`,
                          color: preset.tinta,
                          backdropFilter: "blur(8px)",
                        }}
                      >
                        <span className="font-medium">{preset.nombre}</span>
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: preset.acento }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[12.5px] font-medium">
                        <span>{preset.nombre}</span>
                        {activo ? <Check className="h-3.5 w-3.5" style={{ color: preset.acento }} /> : null}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px]" style={{ color: paleta.tintaSuave }}>
                        {preset.descripcion}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Estructura táctil: Densidad, Cristal y Tipografía */}
          <div className="grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-3" style={{ borderColor: paleta.linea }}>
            <div className="space-y-1.5">
              <div className="text-[11.5px] font-medium" style={{ color: paleta.tintaSecundaria }}>
                Cristalización
              </div>
              <div className="flex gap-1">
                {(["optico", "suave", "solido"] as readonly CristalAdn[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => actualizarRasgo({ cristal: c })}
                    className="flex-1 rounded-lg border py-1.5 text-[11px] capitalize"
                    style={{
                      borderColor: adnActual.cristal === c ? paleta.acento : paleta.linea,
                      backgroundColor: adnActual.cristal === c ? paleta.acentoSuave : "transparent",
                      color: adnActual.cristal === c ? paleta.tinta : paleta.tintaSuave,
                    }}
                  >
                    {c === "optico" ? "Óptico" : c === "solido" ? "Sólido" : "Suave"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11.5px] font-medium" style={{ color: paleta.tintaSecundaria }}>
                Densidad
              </div>
              <div className="flex gap-1">
                {(["compacta", "equilibrada", "editorial"] as readonly DensidadAdn[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => actualizarRasgo({ densidad: d })}
                    className="flex-1 rounded-lg border py-1.5 text-[11px] capitalize"
                    style={{
                      borderColor: adnActual.densidad === d ? paleta.acento : paleta.linea,
                      backgroundColor: adnActual.densidad === d ? paleta.acentoSuave : "transparent",
                      color: adnActual.densidad === d ? paleta.tinta : paleta.tintaSuave,
                    }}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11.5px] font-medium" style={{ color: paleta.tintaSecundaria }}>
                Voz tipográfica
              </div>
              <div className="flex gap-1">
                {(["geometrica", "editorial", "tecnica"] as readonly TipografiaAdn[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => actualizarRasgo({ tipografia: t })}
                    className="flex-1 rounded-lg border py-1.5 text-[11px] capitalize"
                    style={{
                      borderColor: adnActual.tipografia === t ? paleta.acento : paleta.linea,
                      backgroundColor: adnActual.tipografia === t ? paleta.acentoSuave : "transparent",
                      color: adnActual.tipografia === t ? paleta.tinta : paleta.tintaSuave,
                    }}
                  >
                    {t === "geometrica" ? "Geo" : t === "tecnica" ? "Técnica" : "Editorial"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-6 py-3"
          style={{ borderColor: paleta.linea }}
        >
          <div className="flex items-center gap-2">
            {adnAnterior && adnAnterior.id !== adnActual.id ? (
              <button
                type="button"
                data-testid="btn-adn-antes"
                onClick={() => onAplicarAdn(adnAnterior)}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px]"
                style={{ borderColor: paleta.linea, color: paleta.tintaSecundaria }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Volver a «{adnAnterior.nombre}»
              </button>
            ) : (
              <span className="text-[11.5px]" style={{ color: paleta.tintaSuave }}>
                Activo: <strong style={{ color: paleta.tinta }}>{adnActual.nombre}</strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void copiarSkin()}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px]"
              style={{ borderColor: paleta.linea, color: paleta.tintaSecundaria }}
            >
              {copiado ? <Check className="h-3.5 w-3.5" style={{ color: paleta.exito }} /> : <Copy className="h-3.5 w-3.5" />}
              {copiado ? "Skin JSON copiada" : "Exportar Skin JSON"}
            </button>
            <button
              type="button"
              onClick={onCerrar}
              className="rounded-lg px-4 py-1.5 text-[12px] font-medium"
              style={{ backgroundColor: paleta.acento, color: paleta.tintaSobreAcento }}
            >
              Listo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
