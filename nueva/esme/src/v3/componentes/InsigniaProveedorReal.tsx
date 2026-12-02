import type React from "react";
import { IconoCasa, type CasaIA } from "../IconosCasa";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsInsigniaProveedorReal {
  readonly casa: CasaIA;
  readonly etiqueta?: string;
  readonly rol?: string;
  readonly estado?: "activo" | "juez" | "listo" | "inactivo";
  readonly compacto?: boolean;
  readonly tamanoIcono?: number;
  readonly pal?: PaletaMundoEstudio;
  readonly className?: string;
}

export const NOMBRE_CORTO_PROVEEDOR: Readonly<Record<CasaIA, string>> = Object.freeze({
  anthropic: "Claude",
  google: "Gemini",
  openai: "ChatGPT",
  deepseek: "DeepSeek",
  qwen: "Qwen",
  xai: "Grok",
  mistral: "Mistral",
  groq: "Groq",
  openrouter: "OpenRouter",
  esme: "Esme",
});

const COLOR_CASA_OSCURO: Readonly<Record<CasaIA, string>> = Object.freeze({
  anthropic: "#F59E6C",
  google: "#60A5FA",
  openai: "#34D399",
  deepseek: "#818CF8",
  qwen: "#A78BFA",
  xai: "#E2E8F0",
  mistral: "#F97316",
  groq: "#FB7185",
  openrouter: "#38BDF8",
  esme: "#5B8CFF",
});

const COLOR_CASA_CLARO: Readonly<Record<CasaIA, string>> = Object.freeze({
  anthropic: "#B45309",
  google: "#1D4ED8",
  openai: "#047857",
  deepseek: "#4338CA",
  qwen: "#6D28D9",
  xai: "#1F2937",
  mistral: "#C2410C",
  groq: "#BE123C",
  openrouter: "#0369A1",
  esme: "#2553E8",
});

/**
 * Insignia vectorial auténtica por proveedor usando `@lobehub/icons-static-svg`
 * a través de `IconoCasa` (0 emojis, 0 iniciales planas, sin HTML crudo).
 */
export function InsigniaProveedorReal({
  casa,
  etiqueta,
  rol,
  estado = "listo",
  compacto = false,
  tamanoIcono,
  pal,
  className = "",
}: PropsInsigniaProveedorReal): React.JSX.Element {
  const esClaro = pal?.esClaro ?? false;
  const colorIcono = esClaro ? COLOR_CASA_CLARO[casa] : COLOR_CASA_OSCURO[casa];
  const nombreVisible = etiqueta ?? NOMBRE_CORTO_PROVEEDOR[casa];
  const tamano = tamanoIcono ?? (compacto ? 13 : 15);

  const borde =
    estado === "juez"
      ? (pal?.exito ?? "#34D399")
      : estado === "activo"
        ? (pal?.acento ?? "#5B8CFF")
        : (pal?.lineaFuerte ?? (esClaro ? "rgba(17,24,39,0.14)" : "rgba(241,245,255,0.16)"));

  const fondo = esClaro
    ? estado === "juez"
      ? "rgba(15, 118, 110, 0.08)"
      : "rgba(255, 255, 255, 0.86)"
    : estado === "juez"
      ? "rgba(52, 211, 153, 0.10)"
      : "rgba(14, 22, 46, 0.72)";

  return (
    <span
      data-testid={`insignia-proveedor-${casa}`}
      data-casa={casa}
      data-estado={estado}
      className={`esme-micro-eleva inline-flex items-center gap-1.5 rounded-full border align-middle ${
        compacto ? "px-2 py-0.5 text-[11.5px]" : "px-2.5 py-1 text-[12px]"
      } ${className}`}
      style={{
        borderColor: borde,
        backgroundColor: fondo,
        color: pal?.tinta ?? (esClaro ? "#111827" : "#F1F5FF"),
        opacity: estado === "inactivo" ? 0.55 : 1,
        boxShadow: esClaro
          ? "inset 0 1px 0 rgba(255,255,255,0.9)"
          : "inset 0 1px 0 rgba(255,255,255,0.10)",
      }}
    >
      <span className="inline-flex shrink-0" style={{ color: colorIcono }}>
        <IconoCasa casa={casa} tamano={tamano} />
      </span>
      <span className="font-medium leading-none">{nombreVisible}</span>
      {rol && (
        <span
          className="leading-none"
          style={{ color: estado === "juez" ? (pal?.exito ?? "#34D399") : (pal?.tintaSuave ?? "#8A9BC4") }}
        >
          · {rol}
        </span>
      )}
    </span>
  );
}
