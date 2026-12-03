import type { MundoVisual } from "./AtmosferaDither";
import {
  hexARgba,
  obtenerPresetAdn,
  type AdnVisualPersonalizado,
} from "./motor-adn-visual";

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
  readonly acentoSecundario: string;
  readonly acentoSuave: string;
  readonly acentoTexto: string;
  readonly exito: string;
  readonly aviso: string;
  readonly alerta: string;
  readonly sombraComposer: string;
  readonly sombraPanel: string;
  readonly ledActivo: string;
  readonly ledInactivo: string;
  readonly backdropPanel: string;
  readonly radioPx: number;
}

/**
 * Convierte cualquier AdnVisualPersonalizado (preset o generado en vivo desde prompt)
 * en una PaletaMundoEstudio lista para todas las superficies de EsmeEstudioV3.
 */
export function adnAPaletaEstudio(adn: AdnVisualPersonalizado): PaletaMundoEstudio {
  const esClaro = adn.esClaro;
  const esOptico = adn.cristal === "optico";
  const esSuave = adn.cristal === "suave";
  const opRail = esOptico ? (esClaro ? 0.78 : 0.72) : esSuave ? (esClaro ? 0.90 : 0.86) : 0.99;
  const opPanel = esOptico ? (esClaro ? 0.84 : 0.74) : esSuave ? (esClaro ? 0.94 : 0.90) : 0.99;
  const opComposer = esOptico ? (esClaro ? 0.90 : 0.78) : esSuave ? (esClaro ? 0.96 : 0.92) : 1;
  const opVelo = esOptico ? (esClaro ? 0.62 : 0.56) : esSuave ? (esClaro ? 0.82 : 0.78) : 0.96;
  const backdropPanel = esOptico
    ? "blur(22px) saturate(150%)"
    : esSuave
      ? "blur(12px) saturate(120%)"
      : "none";

  return Object.freeze({
    esClaro,
    fondoApp: adn.suelo,
    fondoRail: hexARgba(adn.rail, opRail),
    fondoVeloActivo: hexARgba(adn.suelo, opVelo),
    fondoPanel: hexARgba(adn.superficie, opPanel),
    fondoComposer: hexARgba(adn.superficie, opComposer),
    fondoPildoraPortada: hexARgba(adn.superficieAlta, esOptico ? 0.72 : 0.90),
    fondoHover: esClaro ? hexARgba(adn.tinta, 0.05) : hexARgba(adn.tinta, 0.07),
    fondoActivo: esClaro ? hexARgba(adn.tinta, 0.065) : hexARgba(adn.tinta, 0.085),
    fondoMenu: adn.superficie,
    linea: esClaro ? hexARgba(adn.tinta, 0.10) : hexARgba(adn.tinta, 0.10),
    lineaFuerte: esClaro ? hexARgba(adn.tinta, 0.18) : hexARgba(adn.tinta, 0.18),
    tinta: adn.tinta,
    tintaSecundaria: adn.tintaSecundaria,
    tintaSuave: adn.tintaSuave,
    tintaPortada: adn.tinta,
    tintaSobreAcento: adn.tintaSobreAcento,
    acento: adn.acento,
    acentoSecundario: adn.acentoSecundario,
    acentoSuave: hexARgba(adn.acento, esClaro ? 0.11 : 0.15),
    acentoTexto: adn.acento,
    exito: adn.exito,
    aviso: adn.aviso,
    alerta: adn.alerta,
    sombraComposer: esClaro
      ? "0 14px 36px rgba(15, 23, 42, 0.07), 0 1px 0 rgba(255,255,255,0.92) inset"
      : "0 24px 64px rgba(0, 0, 0, 0.62), 0 1px 0 rgba(255, 255, 255, 0.06) inset",
    sombraPanel: esClaro
      ? "-14px 0 38px rgba(15, 23, 42, 0.09)"
      : "-16px 0 42px rgba(0, 0, 0, 0.52)",
    ledActivo: adn.acento,
    ledInactivo: hexARgba(adn.tinta, 0.22),
    backdropPanel,
    radioPx: adn.radioPx,
  });
}

/**
 * Paletas WCAG AA+ de los 5 Mundos Mutables + alias retrocompatibles (`instrumento`, `papel`).
 */
export const PALETAS_ESTUDIO: Readonly<Record<MundoVisual, PaletaMundoEstudio>> = Object.freeze({
  nyx: adnAPaletaEstudio(obtenerPresetAdn("nyx")),
  jade: adnAPaletaEstudio(obtenerPresetAdn("jade")),
  prisma: adnAPaletaEstudio(obtenerPresetAdn("prisma")),
  marfil: adnAPaletaEstudio(obtenerPresetAdn("marfil")),
  atardecer: adnAPaletaEstudio(obtenerPresetAdn("atardecer")),
  instrumento: adnAPaletaEstudio(obtenerPresetAdn("prisma")),
  papel: adnAPaletaEstudio(obtenerPresetAdn("marfil")),
});

export type SuperficieV3 =
  | "plantilla"
  | "mesa"
  | "estudio"
  | "artefactos"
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
