import type { MundoVisual } from "./AtmosferaDither";

export type DensidadAdn = "compacta" | "equilibrada" | "editorial";
export type CristalAdn = "optico" | "suave" | "solido";
export type TipografiaAdn = "editorial" | "tecnica" | "geometrica";

export interface AdnVisualPersonalizado {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly mundoBase: MundoVisual;
  readonly esClaro: boolean;
  readonly suelo: string;
  readonly rail: string;
  readonly superficie: string;
  readonly superficieAlta: string;
  readonly tinta: string;
  readonly tintaSecundaria: string;
  readonly tintaSuave: string;
  readonly acento: string;
  readonly acentoSecundario: string;
  readonly tintaSobreAcento: string;
  readonly exito: string;
  readonly aviso: string;
  readonly alerta: string;
  readonly densidad: DensidadAdn;
  readonly cristal: CristalAdn;
  readonly tipografia: TipografiaAdn;
  readonly radioPx: number;
  readonly contrasteTinta: number;
  readonly contrasteAcento: number;
  readonly wcagAA: boolean;
  readonly origenPrompt?: string;
}

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function hexARgb(hex: string): Rgb {
  const limpio = hex.replace("#", "").trim();
  const full = limpio.length === 3
    ? limpio.split("").map((c) => c + c).join("")
    : limpio.padEnd(6, "0").slice(0, 6);
  const n = Number.parseInt(full, 16);
  if (Number.isNaN(n)) return { r: 12, g: 16, b: 30 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function luminanciaRelativa(hex: string): number {
  const { r, g, b } = hexARgb(hex);
  const canal = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}

/** Contraste WCAG 2.1 exacto (1.0 a 21.0). */
export function calcularContrasteWcag(hexA: string, hexB: string): number {
  const l1 = luminanciaRelativa(hexA);
  const l2 = luminanciaRelativa(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

export function hexARgba(hex: string, alpha: number): string {
  const { r, g, b } = hexARgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function elegirTintaSobreAcento(acentoHex: string): string {
  const cOscuro = calcularContrasteWcag(acentoHex, "#070B16");
  const cClaro = calcularContrasteWcag(acentoHex, "#F8FAFC");
  return cClaro >= cOscuro ? "#F8FAFC" : "#070B16";
}

function construirAdn(base: Omit<AdnVisualPersonalizado, "tintaSobreAcento" | "contrasteTinta" | "contrasteAcento" | "wcagAA">): AdnVisualPersonalizado {
  const tintaSobreAcento = elegirTintaSobreAcento(base.acento);
  const contrasteTinta = calcularContrasteWcag(base.tinta, base.suelo);
  const contrasteAcento = calcularContrasteWcag(base.acento, tintaSobreAcento);
  return Object.freeze({
    ...base,
    tintaSobreAcento,
    contrasteTinta,
    contrasteAcento,
    wcagAA: contrasteTinta >= 4.5 && contrasteAcento >= 4.5,
  });
}

const RE_HEX_COLOR = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function normalizarHexSeguro(hex: string, respaldo: string): string {
  const limpio = typeof hex === "string" ? hex.trim() : "";
  const match = RE_HEX_COLOR.exec(limpio);
  if (!match) return respaldo;
  const cuerpo = match[1]!;
  const expandido =
    cuerpo.length === 3
      ? cuerpo
          .split("")
          .map((c) => c + c)
          .join("")
      : cuerpo;
  return `#${expandido.toLowerCase()}`;
}

function mezclarHex(hexA: string, hexB: string, pesoA: number): string {
  const p = Math.max(0, Math.min(1, pesoA));
  const rgbA = hexARgb(hexA);
  const rgbB = hexARgb(hexB);
  const r = Math.round(rgbA.r * p + rgbB.r * (1 - p));
  const g = Math.round(rgbA.g * p + rgbB.g * (1 - p));
  const b = Math.round(rgbA.b * p + rgbB.b * (1 - p));
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

function ajustarContrasteMinimo(
  colorHex: string,
  contraHex: string,
  objetivoHex: string,
  contrasteMinimo: number,
): string {
  if (calcularContrasteWcag(colorHex, contraHex) >= contrasteMinimo) {
    return colorHex;
  }
  for (let paso = 1; paso <= 20; paso++) {
    const candidato = mezclarHex(objetivoHex, colorHex, paso / 20);
    if (calcularContrasteWcag(candidato, contraHex) >= contrasteMinimo) {
      return candidato;
    }
  }
  return objetivoHex;
}

function garantizarContrasteAcento(acentoHex: string): string {
  const tintaInicial = elegirTintaSobreAcento(acentoHex);
  if (calcularContrasteWcag(acentoHex, tintaInicial) >= 4.5) {
    return acentoHex;
  }
  // Si la tinta sobre acento es clara (#F8FAFC), oscurecemos levemente el acento;
  // si es oscura (#070B16), lo aclaramos levemente hasta superar 4.55:1.
  const objetivo = tintaInicial === "#F8FAFC" ? "#070B16" : "#F8FAFC";
  for (let paso = 1; paso <= 25; paso++) {
    const candidato = mezclarHex(objetivo, acentoHex, paso / 25);
    const tintaCand = elegirTintaSobreAcento(candidato);
    if (calcularContrasteWcag(candidato, tintaCand) >= 4.55) {
      return candidato;
    }
  }
  return tintaInicial === "#F8FAFC" ? "#2553e8" : "#7fd4ff";
}

function normalizarRadioPx(radio: number | undefined): number {
  if (typeof radio !== "number" || !Number.isFinite(radio) || radio < 0) return 14;
  // En catalogo.json Ed25519 el radio viene en factor rem (0.1..3.0); valores >= 4 ya están en px.
  const px = radio <= 3.5 ? Math.round(radio * 12) : Math.round(radio);
  return Math.max(2, Math.min(28, px));
}

function inferirMundoBasePiel(id: string, esClaro: boolean, acentoHex: string): MundoVisual {
  if (esClaro) return "marfil";
  const idL = id.toLowerCase();
  if (
    /(boreal|matrix|fosforo|fósforo|jade|menta|botanica|botánica|esmeralda|verde)/.test(idL)
  ) {
    return "jade";
  }
  if (
    /(lava|sakura|cine|risograma|atardecer|ambar|ámbar|termica|térmica|papel|oro)/.test(idL)
  ) {
    return "atardecer";
  }
  if (/(brutalista|neon-tokio|tokio|prisma|minimal|grafito|rubi|rubí|cian)/.test(idL)) {
    return "prisma";
  }
  if (/(oceano|océano|cosmos|arcilla|ventanal|nyx|amatista)/.test(idL)) {
    return "nyx";
  }
  const { r, g, b } = hexARgb(acentoHex);
  if (g > r + 25 && g >= b) return "jade";
  if (r > b + 35 && r > g) return "atardecer";
  return "nyx";
}

export interface PielTiendaColores {
  readonly fondo: string;
  readonly superficie: string;
  readonly texto: string;
  readonly acento: string;
  readonly atencion?: string;
  readonly peligro?: string;
  readonly exito?: string;
}

export interface PielTiendaEntrada {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly coloresNoche: PielTiendaColores;
  readonly coloresDia: PielTiendaColores;
  readonly radio?: number;
  readonly densidad?: string;
  readonly tipografia?: string;
  readonly superficieEstilo?: string;
}

/**
 * Convierte una piel firmada de la Tienda Oficial Ed25519 en un AdnVisualPersonalizado
 * usando `construirAdn` con saneamiento fail-closed de hex y contraste WCAG 2.1 AA+ automático.
 */
export function pielTiendaAAdn(
  piel: {
    readonly id: string;
    readonly nombre: string;
    readonly descripcion: string;
    readonly coloresNoche: PielTiendaColores;
    readonly coloresDia: PielTiendaColores;
    readonly radio?: number;
    readonly densidad?: string;
    readonly tipografia?: string;
    readonly superficieEstilo?: string;
  },
  modoDia?: boolean,
): AdnVisualPersonalizado {
  const paleta = modoDia ? piel.coloresDia : piel.coloresNoche;
  const esClaroPreferido = Boolean(modoDia);

  const sueloCrudo = normalizarHexSeguro(paleta.fondo, esClaroPreferido ? "#f6f6f2" : "#080a14");
  const esClaro = modoDia !== undefined ? esClaroPreferido : luminanciaRelativa(sueloCrudo) > 0.45;
  const objetivoTinta = esClaro ? "#070b16" : "#f8fafc";
  const respaldoSuelo = esClaro ? "#f6f6f2" : "#080a14";
  // Si un tema malformado pasa un fondo gris intermedio sin contraste alcanzable, ajustamos el suelo al rango WCAG AA+.
  const suelo = ajustarContrasteMinimo(sueloCrudo, objetivoTinta, respaldoSuelo, 4.7);
  const superficie = normalizarHexSeguro(
    paleta.superficie,
    esClaro ? "#ffffff" : "#121626",
  );
  const tintaCruda = normalizarHexSeguro(paleta.texto, esClaro ? "#111827" : "#f1f5ff");
  const acentoCrudo = normalizarHexSeguro(paleta.acento, esClaro ? "#2553e8" : "#5b8cff");

  const tinta = ajustarContrasteMinimo(tintaCruda, suelo, objetivoTinta, 4.6);
  const acento = garantizarContrasteAcento(acentoCrudo);

  const tintaSecundaria = ajustarContrasteMinimo(
    mezclarHex(tinta, suelo, 0.78),
    suelo,
    objetivoTinta,
    4.5,
  );
  const tintaSuave = ajustarContrasteMinimo(
    mezclarHex(tinta, suelo, 0.58),
    suelo,
    objetivoTinta,
    3.2,
  );
  const rail = esClaro
    ? mezclarHex(suelo, superficie, 0.72)
    : mezclarHex(suelo, superficie, 0.55);
  const superficieAlta = esClaro
    ? mezclarHex(suelo, tinta, 0.93)
    : mezclarHex(superficie, tinta, 0.90);
  const acentoSecundario = mezclarHex(acento, tinta, 0.78);

  const idL = piel.id.toLowerCase();
  const densidad: DensidadAdn =
    piel.densidad === "compacta" || /(brutalista|matrix|fosforo|fósforo|minimal)/.test(idL)
      ? "compacta"
      : piel.densidad === "amplia" || /(arcilla|sakura|risograma)/.test(idL)
        ? "editorial"
        : "equilibrada";

  const cristal: CristalAdn =
    piel.superficieEstilo === "brutal" || /(brutalista|fosforo|fósforo|minimal)/.test(idL)
      ? "solido"
      : piel.superficieEstilo === "papel" ||
          piel.superficieEstilo === "clay" ||
          /(arcilla|sakura|risograma)/.test(idL) ||
          esClaro
        ? "suave"
        : "optico";

  const tipografia: TipografiaAdn =
    piel.tipografia === "mono" || /(neon-tokio|brutalista|matrix|fosforo|fósforo)/.test(idL)
      ? "tecnica"
      : /(sakura|cine|ventanal|risograma)/.test(idL)
        ? "editorial"
        : "geometrica";

  const exito = normalizarHexSeguro(paleta.exito ?? "", esClaro ? "#0f766e" : "#34d399");
  const aviso = normalizarHexSeguro(paleta.atencion ?? "", esClaro ? "#a16207" : "#fbbf24");
  const alerta = normalizarHexSeguro(paleta.peligro ?? "", esClaro ? "#be123c" : "#fb7185");

  return construirAdn({
    id: `tienda-${piel.id}-${esClaro ? "dia" : "noche"}`,
    nombre: esClaro ? `${piel.nombre} (Día)` : piel.nombre,
    descripcion: piel.descripcion,
    mundoBase: inferirMundoBasePiel(piel.id, esClaro, acento),
    esClaro,
    suelo,
    rail,
    superficie,
    superficieAlta,
    tinta,
    tintaSecundaria,
    tintaSuave,
    acento,
    acentoSecundario,
    exito,
    aviso,
    alerta,
    densidad,
    cristal,
    tipografia,
    radioPx: normalizarRadioPx(piel.radio),
  });
}

/**
 * 5 Mundos Radicalmente Distintos de Esme v4 (Ronda 16).
 * Rompe la monocultura naranja/negro: cada mundo posee su propia física cromática,
 * atmósfera dither/óptica, cristalización y personalidad espacial.
 */
export const PRESETS_ADN_ESME: readonly AdnVisualPersonalizado[] = Object.freeze([
  construirAdn({
    id: "nyx",
    nombre: "Nyx Obsidiana",
    descripcion: "Obsidiana mineral pura, grafito arquitectónico de 1 px y destello cristalino silencioso.",
    mundoBase: "nyx",
    esClaro: false,
    suelo: "#09090B",
    rail: "#0C0C0F",
    superficie: "#121216",
    superficieAlta: "#1A1A20",
    tinta: "#F4F4F6",
    tintaSecundaria: "#B8B8C2",
    tintaSuave: "#8F8F9C",
    acento: "#93C5FD",
    acentoSecundario: "#C4B5FD",
    exito: "#34D399",
    aviso: "#FBBF24",
    alerta: "#FB7185",
    densidad: "equilibrada",
    cristal: "optico",
    tipografia: "geometrica",
    radioPx: 14,
  }),
  construirAdn({
    id: "jade",
    nombre: "Estanque Jade",
    descripcion: "Agua abisal esmeralda con ondas zen orgánicas, calma profunda y acento jade vivo.",
    mundoBase: "jade",
    esClaro: false,
    suelo: "#051413",
    rail: "#081C1A",
    superficie: "#0D2623",
    superficieAlta: "#143531",
    tinta: "#ECFDF7",
    tintaSecundaria: "#AEE2D3",
    tintaSuave: "#7DB6A7",
    acento: "#2ED8A3",
    acentoSecundario: "#5EEAD4",
    exito: "#4ADE80",
    aviso: "#FACC15",
    alerta: "#F87171",
    densidad: "editorial",
    cristal: "optico",
    tipografia: "editorial",
    radioPx: 16,
  }),
  construirAdn({
    id: "prisma",
    nombre: "Prisma Obsidiana",
    descripcion: "Matriz óptica de semitonos, grafito puro de precisión y luz prismática cian-lavanda.",
    mundoBase: "prisma",
    esClaro: false,
    suelo: "#08090E",
    rail: "#0D0F17",
    superficie: "#131622",
    superficieAlta: "#1B2030",
    tinta: "#F5F7FF",
    tintaSecundaria: "#B9C0D4",
    tintaSuave: "#8D95AE",
    acento: "#38BDF8",
    acentoSecundario: "#C084FC",
    exito: "#34D399",
    aviso: "#F59E0B",
    alerta: "#F43F5E",
    densidad: "compacta",
    cristal: "suave",
    tipografia: "tecnica",
    radioPx: 10,
  }),
  construirAdn({
    id: "marfil",
    nombre: "Galería Marfil",
    descripcion: "Luz arquitectónica de museo, tinta azul-grafito y acento ultramar editorial.",
    mundoBase: "marfil",
    esClaro: true,
    suelo: "#F6F6F2",
    rail: "#EEEFE9",
    superficie: "#FFFFFF",
    superficieAlta: "#E5E7DF",
    tinta: "#111827",
    tintaSecundaria: "#374151",
    tintaSuave: "#5B6472",
    acento: "#2553E8",
    acentoSecundario: "#0891B2",
    exito: "#0F766E",
    aviso: "#A16207",
    alerta: "#BE123C",
    densidad: "editorial",
    cristal: "suave",
    tipografia: "editorial",
    radioPx: 14,
  }),
  construirAdn({
    id: "atardecer",
    nombre: "Atardecer Clásico",
    descripcion: "Horizonte cálido dithered Bayer 8×8 de la colección original Esme.",
    mundoBase: "atardecer",
    esClaro: false,
    suelo: "#120F0D",
    rail: "#171311",
    superficie: "#1F1916",
    superficieAlta: "#29211C",
    tinta: "#F6F1EA",
    tintaSecundaria: "#C9BEB2",
    tintaSuave: "#A6988B",
    acento: "#F07336",
    acentoSecundario: "#F2B449",
    exito: "#5BC98F",
    aviso: "#F2B449",
    alerta: "#F47B6A",
    densidad: "equilibrada",
    cristal: "suave",
    tipografia: "editorial",
    radioPx: 14,
  }),
]);

export const MAPA_PRESETS_ADN: Readonly<Record<string, AdnVisualPersonalizado>> = Object.freeze(
  Object.fromEntries(PRESETS_ADN_ESME.map((p) => [p.id, p])),
);

export function obtenerPresetAdn(mundo: MundoVisual | string): AdnVisualPersonalizado {
  if (mundo === "instrumento") return MAPA_PRESETS_ADN["prisma"]!;
  if (mundo === "papel") return MAPA_PRESETS_ADN["marfil"]!;
  return MAPA_PRESETS_ADN[mundo] ?? PRESETS_ADN_ESME[0]!;
}

/**
 * Generador instantáneo de ADN visual a partir de lenguaje natural ("hazla como...").
 * 100 % determinista, offline, auditado WCAG AA+ automáticamente.
 */
export function generarAdnDesdePrompt(promptLibre: string): AdnVisualPersonalizado {
  const q = promptLibre.trim().toLowerCase();
  if (!q) return PRESETS_ADN_ESME[0]!;

  const quiereClaro = /\b(claro|blanco|papel|luz|dia|día|marfil|suizo|galeria|galería|editorial|minimalista claro|light)\b/.test(q);
  const quiereCompacto = /\b(compact|denso|ide|terminal|pro|codigo|código|linear|raycast)\b/.test(q);
  const quiereSolido = /\b(solido|sólido|brutal|mate|sin cristal|plano)\b/.test(q);
  const quiereTecnico = /\b(mono|tecnic|técnic|cyber|hacker|codigo|código|prisma|terminal)\b/.test(q);

  let suelo = quiereClaro ? "#F6F7FB" : "#070B16";
  let rail = quiereClaro ? "#ECEFF6" : "#0B1122";
  let superficie = quiereClaro ? "#FFFFFF" : "#111A33";
  let superficieAlta = quiereClaro ? "#E2E8F4" : "#1A2748";
  let tinta = quiereClaro ? "#0F172A" : "#F3F6FF";
  let tintaSecundaria = quiereClaro ? "#334155" : "#BCC7E2";
  let tintaSuave = quiereClaro ? "#526074" : "#8D9BBF";
  let acento = quiereClaro ? "#2553E8" : "#5B8CFF";
  let acentoSecundario = quiereClaro ? "#0891B2" : "#A78BFA";
  let mundoBase: MundoVisual = quiereClaro ? "marfil" : "nyx";
  let etiqueta = "ADN Personalizado";

  if (/\b(verde|bosque|jade|esmeralda|koi|estanque|selva|menta|naturaleza)\b/.test(q)) {
    mundoBase = quiereClaro ? "marfil" : "jade";
    etiqueta = quiereClaro ? "Botánica Clara" : "Bosque Esmeralda";
    suelo = quiereClaro ? "#F3F8F5" : "#051412";
    rail = quiereClaro ? "#E7F1EC" : "#081E1B";
    superficie = quiereClaro ? "#FFFFFF" : "#0E2B26";
    superficieAlta = quiereClaro ? "#DCEAE3" : "#163B34";
    tinta = quiereClaro ? "#0D241E" : "#ECFFF8";
    tintaSecundaria = quiereClaro ? "#2E4F46" : "#A7DDD0";
    tintaSuave = quiereClaro ? "#4B6D63" : "#7CB3A5";
    acento = quiereClaro ? "#0F766E" : "#2ED8A3";
    acentoSecundario = /\b(oro|dorado|gold)\b/.test(q) ? "#EAB308" : "#5EEAD4";
  } else if (/\b(rojo|carmesi|carmesí|rubi|rubí|tokio|suizo|editorial rojo|crimson|aster)\b/.test(q)) {
    mundoBase = quiereClaro ? "marfil" : "prisma";
    etiqueta = quiereClaro ? "Editorial Suizo Carmesí" : "Rubí Nocturno";
    suelo = quiereClaro ? "#FAF7F5" : "#12080B";
    rail = quiereClaro ? "#F2ECE8" : "#1A0C10";
    superficie = quiereClaro ? "#FFFFFF" : "#241117";
    superficieAlta = quiereClaro ? "#E7DFDA" : "#321820";
    tinta = quiereClaro ? "#181012" : "#FFF3F5";
    tintaSecundaria = quiereClaro ? "#4A353A" : "#DEC1C8";
    tintaSuave = quiereClaro ? "#695157" : "#B4929B";
    acento = quiereClaro ? "#C81E3A" : "#FB4D6A";
    acentoSecundario = "#F59E0B";
  } else if (/\b(violeta|morado|amatista|purpura|púrpura|nyx|galaxia|cosmos|espacio|noche|linear)\b/.test(q)) {
    mundoBase = "nyx";
    etiqueta = "Nyx Amatista";
    suelo = quiereClaro ? "#F6F4FB" : "#080818";
    rail = quiereClaro ? "#EDE9F7" : "#0E0D26";
    superficie = quiereClaro ? "#FFFFFF" : "#151436";
    superficieAlta = quiereClaro ? "#E3DCF5" : "#211F4D";
    tinta = quiereClaro ? "#18132B" : "#F5F3FF";
    tintaSecundaria = quiereClaro ? "#453B66" : "#C8BFEA";
    tintaSuave = quiereClaro ? "#625884" : "#9A90C4";
    acento = quiereClaro ? "#6D28D9" : "#9D7BFF";
    acentoSecundario = "#38BDF8";
  } else if (/\b(cian|cyan|hielo|polar|glaciar|cyber|neon|neón|prisma|agua|océano|oceano|azul)\b/.test(q)) {
    mundoBase = quiereClaro ? "marfil" : "prisma";
    etiqueta = quiereClaro ? "Cobalto Polar" : "Cian Glaciar";
    suelo = quiereClaro ? "#F4F8FC" : "#050D17";
    rail = quiereClaro ? "#E9F1FA" : "#081524";
    superficie = quiereClaro ? "#FFFFFF" : "#0E2036";
    superficieAlta = quiereClaro ? "#DCE8F7" : "#152E4D";
    tinta = quiereClaro ? "#0B1B30" : "#EFF8FF";
    tintaSecundaria = quiereClaro ? "#2D4766" : "#B0CEE8";
    tintaSuave = quiereClaro ? "#4D6887" : "#7FA4C7";
    acento = quiereClaro ? "#0369A1" : "#38BDF8";
    acentoSecundario = "#60A5FA";
  } else if (/\b(oro|dorado|gold|lujo|obsidiana|champagne|champán|ambar|ámbar)\b/.test(q)) {
    mundoBase = quiereClaro ? "marfil" : "atardecer";
    etiqueta = quiereClaro ? "Marfil y Oro" : "Obsidiana y Oro";
    suelo = quiereClaro ? "#FBF9F2" : "#0C0B08";
    rail = quiereClaro ? "#F3EFE2" : "#14120D";
    superficie = quiereClaro ? "#FFFFFF" : "#1D1A12";
    superficieAlta = quiereClaro ? "#EAE3CF" : "#2A2519";
    tinta = quiereClaro ? "#1C180D" : "#FCF8EC";
    tintaSecundaria = quiereClaro ? "#4E452F" : "#D6CAA8";
    tintaSuave = quiereClaro ? "#6E634A" : "#A89B78";
    acento = quiereClaro ? "#9A6700" : "#F5C249";
    acentoSecundario = "#FB923C";
  }

  return construirAdn({
    id: `custom-${Math.abs(Array.from(q).reduce((acc, ch) => ((acc << 5) - acc + ch.charCodeAt(0)) | 0, 7)).toString(36)}`,
    nombre: etiqueta,
    descripcion: `Generado en vivo desde: "${promptLibre.trim().slice(0, 72)}"`,
    mundoBase,
    esClaro: quiereClaro,
    suelo,
    rail,
    superficie,
    superficieAlta,
    tinta,
    tintaSecundaria,
    tintaSuave,
    acento,
    acentoSecundario,
    exito: quiereClaro ? "#0F766E" : "#34D399",
    aviso: quiereClaro ? "#A16207" : "#FBBF24",
    alerta: quiereClaro ? "#BE123C" : "#FB7185",
    densidad: quiereCompacto ? "compacta" : quiereClaro ? "editorial" : "equilibrada",
    cristal: quiereSolido ? "solido" : "optico",
    tipografia: quiereTecnico ? "tecnica" : quiereClaro ? "editorial" : "geometrica",
    radioPx: quiereCompacto ? 10 : 15,
    origenPrompt: promptLibre.trim().slice(0, 140),
  });
}

export function serializarSkinAdn(adn: AdnVisualPersonalizado): string {
  return JSON.stringify(
    {
      formato: "esme.adn-visual.v1",
      ...adn,
    },
    null,
    2,
  );
}
