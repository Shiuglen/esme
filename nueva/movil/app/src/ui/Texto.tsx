import { Platform, Text, type TextProps } from "react-native";
import { useTema } from "./tema";

type Variante = "titulo" | "subtitulo" | "cuerpo" | "pie" | "etiqueta" | "mono";
const ESTILOS: Record<Variante, { fontSize: number; lineHeight: number; fontWeight?: "400" | "500" | "600" | "700" }> = {
  titulo: { fontSize: 28, lineHeight: 34, fontWeight: "700" },
  subtitulo: { fontSize: 20, lineHeight: 26, fontWeight: "600" },
  cuerpo: { fontSize: 17, lineHeight: 24, fontWeight: "400" },
  pie: { fontSize: 14, lineHeight: 20, fontWeight: "400" },
  etiqueta: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  mono: { fontSize: 13, lineHeight: 19, fontWeight: "400" },
};
export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "ui-monospace, SFMono-Regular, Menlo, monospace" });

export function Texto({ v = "cuerpo", suave, tenue, vivo, negrita, style, ...p }: TextProps & { v?: Variante; suave?: boolean; tenue?: boolean; vivo?: boolean; negrita?: boolean }) {
  const t = useTema();
  const color = vivo ? t.vivo : tenue ? t.tenue : suave ? t.suave : t.texto;
  const base = ESTILOS[v];
  // El tamaño sigue el ajuste de texto del sistema (Dynamic Type); a partir de 1,6 deja de crecer para no romper la pantalla.
  return <Text maxFontSizeMultiplier={1.6} {...p} style={[{ color, ...base, ...(negrita ? { fontWeight: "700" as const } : {}), ...(v === "mono" ? { fontFamily: MONO } : {}) }, style]} />;
}
