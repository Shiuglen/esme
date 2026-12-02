import type React from "react";
import claudeRaw from "@lobehub/icons-static-svg/icons/claude.svg?raw";
import deepseekRaw from "@lobehub/icons-static-svg/icons/deepseek.svg?raw";
import geminiRaw from "@lobehub/icons-static-svg/icons/gemini.svg?raw";
import grokRaw from "@lobehub/icons-static-svg/icons/grok.svg?raw";
import groqRaw from "@lobehub/icons-static-svg/icons/groq.svg?raw";
import mistralRaw from "@lobehub/icons-static-svg/icons/mistral.svg?raw";
import openaiRaw from "@lobehub/icons-static-svg/icons/openai.svg?raw";
import openrouterRaw from "@lobehub/icons-static-svg/icons/openrouter.svg?raw";
import qwenRaw from "@lobehub/icons-static-svg/icons/qwen.svg?raw";

export type CasaIA =
  | "anthropic"
  | "google"
  | "openai"
  | "deepseek"
  | "qwen"
  | "xai"
  | "mistral"
  | "groq"
  | "openrouter"
  | "esme";

export const CASAS_IA: readonly CasaIA[] = [
  "anthropic",
  "google",
  "openai",
  "deepseek",
  "qwen",
  "xai",
  "mistral",
  "groq",
  "openrouter",
  "esme",
] as const;

export const ETIQUETA_CASA: Readonly<Record<CasaIA, string>> = Object.freeze({
  anthropic: "Claude (Anthropic)",
  google: "Gemini (Google)",
  openai: "OpenAI",
  deepseek: "DeepSeek",
  qwen: "Qwen",
  xai: "Grok (xAI)",
  mistral: "Mistral",
  groq: "Groq",
  openrouter: "OpenRouter",
  esme: "Esme",
});

export interface PropsIconoCasa {
  readonly casa: CasaIA;
  readonly tamano?: number;
  readonly className?: string;
}

type GeometriaSvg = {
  readonly viewBox: string;
  readonly paths: readonly string[];
};

/** Extrae únicamente `viewBox` y trazados `<path d="...">` de los SVG estáticos de `@lobehub/icons-static-svg` (0 `dangerouslySetInnerHTML`). */
function extraerGeometriaSvg(svgCrudo: string): GeometriaSvg {
  const vbMatch = /viewBox=["']([^"']+)["']/.exec(svgCrudo);
  const viewBox = vbMatch?.[1] ?? "0 0 24 24";
  const paths: string[] = [];
  const rxPath = /<path\b[^>]*\bd=["']([^"']+)["'][^>]*>/g;
  for (let m = rxPath.exec(svgCrudo); m; m = rxPath.exec(svgCrudo)) {
    if (m[1]) paths.push(m[1]);
  }
  return { viewBox, paths };
}

const GEOMETRIA_POR_CASA: Readonly<Record<Exclude<CasaIA, "esme">, GeometriaSvg>> = Object.freeze({
  anthropic: extraerGeometriaSvg(claudeRaw),
  google: extraerGeometriaSvg(geminiRaw),
  openai: extraerGeometriaSvg(openaiRaw),
  deepseek: extraerGeometriaSvg(deepseekRaw),
  qwen: extraerGeometriaSvg(qwenRaw),
  xai: extraerGeometriaSvg(grokRaw),
  mistral: extraerGeometriaSvg(mistralRaw),
  groq: extraerGeometriaSvg(groqRaw),
  openrouter: extraerGeometriaSvg(openrouterRaw),
});

function normalizarTamano(tamano: number | undefined, defecto: number): number {
  if (typeof tamano !== "number" || !Number.isFinite(tamano) || tamano <= 0) return defecto;
  return Math.min(256, Math.max(8, Math.round(tamano)));
}

/**
 * Icono SVG nítido de cada casa de IA usando los logos reales de `@lobehub/icons-static-svg` (MIT)
 * y un emblema geométrico propio para `esme` (0 emojis, 0 glyphs unicode, 0 `dangerouslySetInnerHTML`, 0 red externa).
 */
export function IconoCasa({
  casa,
  tamano = 18,
  className,
}: PropsIconoCasa): React.JSX.Element {
  const tamanoSeguro = normalizarTamano(tamano, 18);
  const casaSegura: CasaIA =
    casa === "esme" || Object.prototype.hasOwnProperty.call(GEOMETRIA_POR_CASA, casa) ? casa : "esme";
  const etiqueta = ETIQUETA_CASA[casaSegura];

  if (casaSegura === "esme") {
    return (
      <svg
        width={tamanoSeguro}
        height={tamanoSeguro}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
        role="img"
        aria-label={etiqueta}
        data-testid={`icono-casa-${casaSegura}`}
        data-casa={casaSegura}
        className={className}
        style={{ display: "inline-block", flex: "none", verticalAlign: "middle" }}
      >
        <title>{etiqueta}</title>
        <polygon points="12,2.2 15.6,8.4 12,11.2 8.4,8.4" />
        <polygon points="20.5,7.1 16.9,13.3 12.8,11.7 13.8,7.3" />
        <polygon points="20.5,16.9 13.8,16.7 12.8,12.3 16.9,10.7" />
        <polygon points="12,21.8 8.4,15.6 12,12.8 15.6,15.6" />
        <polygon points="3.5,16.9 7.1,10.7 11.2,12.3 10.2,16.7" />
        <polygon points="3.5,7.1 10.2,7.3 11.2,11.7 7.1,13.3" />
      </svg>
    );
  }

  const geom = GEOMETRIA_POR_CASA[casaSegura];
  return (
    <svg
      width={tamanoSeguro}
      height={tamanoSeguro}
      viewBox={geom.viewBox}
      fill="currentColor"
      fillRule="evenodd"
      role="img"
      aria-label={etiqueta}
      data-testid={`icono-casa-${casaSegura}`}
      data-casa={casaSegura}
      className={className}
      style={{ display: "inline-block", flex: "none", verticalAlign: "middle" }}
    >
      <title>{etiqueta}</title>
      {geom.paths.map((d, idx) => (
        <path key={idx} d={d} />
      ))}
    </svg>
  );
}
