// Colores y medidas. Un solo color vivo (`vivo`): SOLO para lo que decide tu dedo (Permitir, Aplicar). Todo lo demás, tinta y papel.
import { createContext, useContext, type ReactNode } from "react";
import { useColorScheme } from "react-native";

export type Tema = {
  oscuro: boolean;
  fondo: string; superficie: string; superficie2: string; borde: string;
  texto: string; suave: string; tenue: string;
  vivo: string; sobreVivo: string; vivoSuave: string;
};

export const CLARO: Tema = {
  oscuro: false, fondo: "#F3F5F8", superficie: "#FFFFFF", superficie2: "#EAEEF3", borde: "#D9DFE7",
  texto: "#0B1220", suave: "#4A5666", tenue: "#6B7788", vivo: "#0A7F72", sobreVivo: "#FFFFFF", vivoSuave: "#DDF2EF",
};
export const OSCURO: Tema = {
  oscuro: true, fondo: "#0B1220", superficie: "#131C2E", superficie2: "#1B2640", borde: "#26334F",
  texto: "#EEF2F8", suave: "#A3AEC0", tenue: "#8794A9", vivo: "#2DD4BF", sobreVivo: "#04211D", vivoSuave: "#10313A",
};

const Contexto = createContext<Tema>(CLARO);
export function ProveedorTema({ children, forzar }: { children: ReactNode; forzar?: "claro" | "oscuro" }) {
  const sistema = useColorScheme();
  const oscuro = forzar ? forzar === "oscuro" : sistema === "dark";
  return <Contexto.Provider value={oscuro ? OSCURO : CLARO}>{children}</Contexto.Provider>;
}
export const useTema = (): Tema => useContext(Contexto);

export const ESPACIO = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32 } as const;
export const RADIO = { s: 10, m: 16, l: 22 } as const;
/** Lado mínimo de lo que se toca (Apple pide 44). */
export const TOQUE = 48;
