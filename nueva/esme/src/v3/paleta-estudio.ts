import type { MundoVisual } from "./AtmosferaDither";

export interface PaletaMundoEstudio {
  readonly esClaro: boolean;
  readonly fondoApp: string;
  readonly fondoRail: string;
  readonly fondoVeloActivo: string;
  readonly fondoPanel: string;
  readonly fondoComposer: string;
  readonly fondoPildoraPortada: string;
  readonly fondoHover: string;
  readonly fondoActivo: string;
  readonly fondoMenu: string;
  readonly linea: string;
  readonly lineaFuerte: string;
  readonly tinta: string;
  readonly tintaSecundaria: string;
  readonly tintaSuave: string;
  readonly tintaPortada: string;
  readonly tintaSobreAcento: string;
  readonly acento: string;
  readonly acentoSuave: string;
  readonly acentoTexto: string;
  readonly exito: string;
  readonly aviso: string;
  readonly alerta: string;
  readonly sombraComposer: string;
  readonly sombraPanel: string;
  readonly ledActivo: string;
  readonly ledInactivo: string;
}

/**
 * Paletas WCAG AA+ de los 3 Mundos Mutables para todas las 7 superficies de EsmeEstudioV3.
 * Reglas: 0 cajas anidadas; separación por filetes 1px (`linea`), espacio y contraste tipográfico.
 */
export const PALETAS_ESTUDIO: Readonly<Record<MundoVisual, PaletaMundoEstudio>> = Object.freeze({
  atardecer: Object.freeze({
    esClaro: false,
    fondoApp: "#120F0D",
    fondoRail: "rgba(17, 15, 14, 0.94)",
    fondoVeloActivo: "rgba(15, 13, 12, 0.90)",
    fondoPanel: "rgba(18, 16, 15, 0.96)",
    fondoComposer: "rgba(21, 18, 17, 0.93)",
    fondoPildoraPortada: "rgba(16, 14, 13, 0.78)",
    fondoHover: "rgba(255, 238, 224, 0.07)",
    fondoActivo: "rgba(255, 238, 224, 0.11)",
    fondoMenu: "#191614",
    linea: "rgba(255, 236, 220, 0.10)",
    lineaFuerte: "rgba(255, 236, 220, 0.18)",
    tinta: "#F6F1EC",
    tintaSecundaria: "#C9BEB4",
    tintaSuave: "#A6988B",
    tintaPortada: "#FAF6F1",
    tintaSobreAcento: "#140D0A",
    acento: "#F07336",
    acentoSuave: "rgba(240, 115, 54, 0.16)",
    acentoTexto: "#FF9B6B",
    exito: "#5BC98F",
    aviso: "#F2B449",
    alerta: "#F47B6A",
    sombraComposer: "0 20px 52px rgba(0, 0, 0, 0.52)",
    sombraPanel: "-14px 0 36px rgba(0, 0, 0, 0.42)",
    ledActivo: "#F07336",
    ledInactivo: "rgba(255, 236, 220, 0.22)",
  }),
  instrumento: Object.freeze({
    esClaro: false,
    fondoApp: "#0A0A0B",
    fondoRail: "#090A0C",
    fondoVeloActivo: "rgba(10, 10, 12, 0.88)",
    fondoPanel: "#0F1013",
    fondoComposer: "#131519",
    fondoPildoraPortada: "rgba(18, 20, 24, 0.90)",
    fondoHover: "rgba(255, 255, 255, 0.06)",
    fondoActivo: "rgba(255, 255, 255, 0.10)",
    fondoMenu: "#14161A",
    linea: "rgba(255, 255, 255, 0.11)",
    lineaFuerte: "rgba(255, 255, 255, 0.20)",
    tinta: "#F4F4F5",
    tintaSecundaria: "#B8B8C0",
    tintaSuave: "#94949E",
    tintaPortada: "#F7F8FA",
    tintaSobreAcento: "#0A0A0B",
    acento: "#FF6226",
    acentoSuave: "rgba(255, 98, 38, 0.16)",
    acentoTexto: "#FF8B5E",
    exito: "#3FD48E",
    aviso: "#F5B73B",
    alerta: "#FF6E5C",
    sombraComposer: "0 18px 44px rgba(0, 0, 0, 0.58)",
    sombraPanel: "-12px 0 32px rgba(0, 0, 0, 0.48)",
    ledActivo: "#FF6226",
    ledInactivo: "rgba(255, 255, 255, 0.20)",
  }),
  papel: Object.freeze({
    esClaro: true,
    fondoApp: "#F6F2EA",
    fondoRail: "#EFEAE0",
    fondoVeloActivo: "rgba(246, 242, 234, 0.90)",
    fondoPanel: "#FBF8F3",
    fondoComposer: "#FFFDF9",
    fondoPildoraPortada: "rgba(255, 253, 249, 0.88)",
    fondoHover: "rgba(26, 23, 20, 0.05)",
    fondoActivo: "rgba(26, 23, 20, 0.09)",
    fondoMenu: "#FFFDF9",
    linea: "rgba(26, 23, 20, 0.12)",
    lineaFuerte: "rgba(26, 23, 20, 0.20)",
    tinta: "#1A1714",
    tintaSecundaria: "#4B443D",
    tintaSuave: "#625A51",
    tintaPortada: "#1A1714",
    tintaSobreAcento: "#FBF8F3",
    acento: "#B84718",
    acentoSuave: "rgba(184, 71, 24, 0.12)",
    acentoTexto: "#9D3514",
    exito: "#1A6E47",
    aviso: "#8A5600",
    alerta: "#B42F22",
    sombraComposer: "0 14px 36px rgba(26, 23, 20, 0.09)",
    sombraPanel: "-12px 0 32px rgba(26, 23, 20, 0.08)",
    ledActivo: "#B84718",
    ledInactivo: "rgba(26, 23, 20, 0.20)",
  }),
});

export type SuperficieV3 =
  | "estudio"
  | "documentos"
  | "navegador"
  | "mente"
  | "forja"
  | "tienda"
  | "rutinas"
  | "avionica"
  | "mhs"
  | "enjambre";

export type ModoInterfazV3 = "simple" | "cabina";

export type LeyVueloApi = "normal-law" | "alternate-law" | "direct-law";
export type LeyVueloVista = "normal" | "alterna" | "directa";

export function leyApiAVista(ley: LeyVueloApi): LeyVueloVista {
  if (ley === "alternate-law") return "alterna";
  if (ley === "direct-law") return "directa";
  return "normal";
}

export function leyVistaAApi(ley: LeyVueloVista): LeyVueloApi {
  if (ley === "alterna") return "alternate-law";
  if (ley === "directa") return "direct-law";
  return "normal-law";
}
