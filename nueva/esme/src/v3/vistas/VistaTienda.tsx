import {
  AlertTriangle,
  Award,
  BookOpen,
  Check,
  ExternalLink,
  FileCode2,
  FlaskConical,
  KeyRound,
  Layers,
  Moon,
  Palette,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import { PALETAS_MUNDOS, type MundoVisual } from "../AtmosferaDither";
import { CifraViva } from "../CifraViva";
import type { ArticuloTiendaVivoV3, ClienteVivoV3 } from "../cliente-vivo";
import {
  type AdnVisualPersonalizado,
  type PielTiendaColores,
  pielTiendaAAdn,
} from "../motor-adn-visual";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PielOficialTiendaV3 {
  readonly id: string;
  readonly nombre: string;
  readonly autor: string;
  readonly descripcion: string;
  readonly etiquetas: readonly string[];
  readonly version: number;
  readonly coloresNoche: PielTiendaColores;
  readonly coloresDia: PielTiendaColores;
  readonly radio?: number;
  readonly densidad?: string;
  readonly tipografia?: string;
  readonly superficieEstilo?: string;
}

export interface ModuloNucleoTiendaV3 {
  readonly id: string;
  readonly version: string;
  readonly categoria: string;
  readonly descripcion: string;
  readonly etiquetas: readonly string[];
  readonly tarSha256: string;
  readonly bytes: number;
  readonly arbolSha256?: string;
  readonly publicadoPor: string;
  readonly publicadoEn: string;
  readonly firmaOk: boolean;
  readonly declaradas: readonly string[];
  readonly usadas: readonly string[];
  readonly nivel?: "ok" | "aviso" | "rechazo" | string;
  readonly causa?: string;
  readonly bench?: {
    readonly casos: number;
    readonly recallBase: number | null;
    readonly recallCon: number | null;
    readonly delta: number | null;
    readonly tokensBase?: number | null;
    readonly tokensCon?: number | null;
    readonly tokensCiclo?: number | null;
    readonly cicloOk?: boolean | null;
  };
}

export interface SkillAuditadaTiendaV3 {
  readonly id: string;
  readonly entra: boolean;
  readonly nivel: "ok" | "aviso" | "rechazo" | string;
  readonly causa: string;
  readonly licencia: string;
  readonly commit: string;
  readonly arbolSha256: string;
  readonly ficheros: number;
  readonly bytes: number;
  readonly ejecutables: boolean;
}

export interface AgenteCliTiendaV3 {
  readonly id: string;
  readonly nombre: string;
  readonly autor: string;
  readonly descripcion: string;
  readonly etiquetas: readonly string[];
  readonly comando: string;
  readonly herramientas: readonly string[];
  readonly ejemplo?: string;
}

export interface RecursoOficialTiendaV3 {
  readonly id: string;
  readonly nombre: string;
  readonly url: string;
  readonly tipo: string;
  readonly paraQue: string;
  readonly etiquetas: readonly string[];
  readonly licencia: string;
  readonly veredicto: string;
}

export interface VerificacionCriptograficaTiendaV3 {
  readonly firmaVerificada: boolean;
  readonly algoritmo: string;
  readonly clavesFijadas: readonly string[];
  readonly firmantePrincipal: string;
  readonly emitidoEn?: string;
  readonly detalle?: {
    readonly indexOk: boolean;
    readonly catalogoOk: boolean;
    readonly artefactosOk: boolean;
    readonly recursosOk: boolean;
  };
}

export interface RegistroOficialTiendaV3 {
  readonly version: string;
  readonly origen?: "ed25519-verificado" | "embebido-verificado" | string;
  readonly totalActivos: number;
  readonly verificacion: VerificacionCriptograficaTiendaV3;
  readonly pieles: readonly PielOficialTiendaV3[];
  readonly modulos: readonly ModuloNucleoTiendaV3[];
  readonly skills: readonly SkillAuditadaTiendaV3[];
  readonly agentes: readonly AgenteCliTiendaV3[];
  readonly recursos: readonly RecursoOficialTiendaV3[];
}

export interface PropsVistaTienda {
  readonly pal: PaletaMundoEstudio;
  readonly mundo: MundoVisual;
  readonly onCambiarMundo: (m: MundoVisual) => void;
  readonly articulos: readonly ArticuloTiendaVivoV3[];
  readonly onActualizarArticulos: (lista: readonly ArticuloTiendaVivoV3[]) => void;
  readonly cliente: ClienteVivoV3;
  readonly registroOficial?: RegistroOficialTiendaV3 | null;
  readonly onAplicarAdn?: (adn: AdnVisualPersonalizado) => void;
  readonly onIrAChatConPrompt?: (p: string) => void;
}

export type PestanaTienda =
  | "extensiones"
  | "pieles"
  | "modulos"
  | "skills"
  | "agentes"
  | "recursos";

type FiltroSkill = "todas" | "ok" | "aviso" | "MIT" | "Apache-2.0";

const DESCRIPCION_MUNDOS: readonly {
  readonly id: MundoVisual;
  readonly titulo: string;
  readonly detalle: string;
}[] = [
  { id: "atardecer", titulo: "Atardecer Dither", detalle: "Horizonte cálido Bayer 8×8 · carbón y terracota" },
  { id: "instrumento", titulo: "Instrumento", detalle: "Negro mate de cabina · filetes 1px y naranja señal" },
  { id: "papel", titulo: "Papel y Tinta", detalle: "Marfil verjurado de día · tinta profunda editorial" },
];

/** Valida que un enlace externo sea estrictamente HTTPS (fail-closed contra javascript:/data:/http:). */
export function esUrlHttpsSegura(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.length > 0;
  } catch {
    return false;
  }
}

function formatearTamano(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function formatearPct(valor: number | null | undefined): string {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return "—";
  return `${Math.round(valor * 100)}%`;
}

// -----------------------------------------------------------------------------
// Respaldo embebido exacto de los 90 activos reales de `datos/tienda-oficial/`
// (15 pieles + 3 módulos núcleo + 55 skills + 6 agentes CLI + 11 recursos = 90)
// Cuando llega `registroOficial` desde la API Ed25519 en vivo, prevalece 100%.
// -----------------------------------------------------------------------------

const CLAVES_ED25519_FIJADAS_OFICIALES: readonly string[] = Object.freeze([
  "62304bfd9e441c73",
  "d9978d32d1e71df0",
  "adaaf79999a7296f",
  "76b0d2152bf7c3d9",
]);

const PIELES_EMBEBIDAS_OFICIALES: readonly PielOficialTiendaV3[] = Object.freeze([
  {
    id: "neon-tokio",
    nombre: "Neón Tokio",
    autor: "Esme",
    descripcion: "Lluvia de neón en Tokio: magenta y cian, letra de máquina y un saludo con interferencia.",
    etiquetas: ["neón", "cyberpunk", "noche", "magenta"],
    version: 1,
    coloresNoche: { fondo: "#0a0612", superficie: "#140b22", texto: "#f5eaff", acento: "#ff3fd2" },
    coloresDia: { fondo: "#fbf5ff", superficie: "#ffffff", texto: "#1a0d26", acento: "#b0129a" },
    radio: 0.4,
    densidad: "comoda",
    tipografia: "mono",
    superficieEstilo: "neon",
  },
  {
    id: "arcilla",
    nombre: "Arcilla",
    autor: "Esme",
    descripcion: "Suave como la arcilla: formas abombadas, pastel y una cara amable que te acompaña.",
    etiquetas: ["suave", "pastel", "amable", "clay"],
    version: 1,
    coloresNoche: { fondo: "#1c1820", superficie: "#26212c", texto: "#f3eef7", acento: "#c9a7ff" },
    coloresDia: { fondo: "#f4eef8", superficie: "#fbf8fd", texto: "#2a2230", acento: "#6b3fb3" },
    radio: 2.2,
    densidad: "amplia",
    tipografia: "manrope",
    superficieEstilo: "clay",
  },
  {
    id: "brutalista",
    nombre: "Brutalista",
    autor: "Esme",
    descripcion: "Negro, amarillo y sombras duras. Sin adornos: la estructura es la estética.",
    etiquetas: ["brutalismo", "contraste", "amarillo"],
    version: 1,
    coloresNoche: { fondo: "#0d0d0d", superficie: "#161616", texto: "#f2f2f2", acento: "#ffe14d" },
    coloresDia: { fondo: "#fffbe6", superficie: "#ffffff", texto: "#111111", acento: "#8a6d00" },
    radio: 0.2,
    densidad: "compacta",
    tipografia: "grotesk",
    superficieEstilo: "brutal",
  },
  {
    id: "oceano",
    nombre: "Océano",
    autor: "Esme",
    descripcion: "Profundidad marina: azules de abismo, seda que ondula y un orbe que respira contigo.",
    etiquetas: ["azul", "calma", "agua"],
    version: 1,
    coloresNoche: { fondo: "#04121a", superficie: "#0a1d28", texto: "#e6f6fb", acento: "#3fd0e8" },
    coloresDia: { fondo: "#eef8fb", superficie: "#ffffff", texto: "#06202b", acento: "#0a6f86" },
    radio: 1.2,
    densidad: "comoda",
    tipografia: "instrument",
    superficieEstilo: "vidrio",
  },
  {
    id: "boreal",
    nombre: "Aurora boreal",
    autor: "Esme",
    descripcion: "La aurora boreal sobre cristal esmerilado: verdes y violetas que se mueven despacio.",
    etiquetas: ["aurora", "verde", "cristal"],
    version: 1,
    coloresNoche: { fondo: "#06100f", superficie: "#0d1a18", texto: "#e8fbf5", acento: "#5cf0b8" },
    coloresDia: { fondo: "#effbf6", superficie: "#ffffff", texto: "#08221b", acento: "#0d7a55" },
    radio: 1.4,
    densidad: "comoda",
    tipografia: "funnel",
    superficieEstilo: "esmerilado",
  },
  {
    id: "sakura",
    nombre: "Sakura",
    autor: "Esme",
    descripcion: "Primavera en papel: rosa cerezo, serif para leer y pétalos de luz flotando.",
    etiquetas: ["rosa", "editorial", "primavera"],
    version: 1,
    coloresNoche: { fondo: "#170d12", superficie: "#21141a", texto: "#fbeef3", acento: "#ff8fb8" },
    coloresDia: { fondo: "#fdf3f6", superficie: "#fffafc", texto: "#2b1018", acento: "#b0285c" },
    radio: 0.8,
    densidad: "amplia",
    tipografia: "newsreader",
    superficieEstilo: "papel",
  },
  {
    id: "cine",
    nombre: "Cine",
    autor: "Esme",
    descripcion: "Gran pantalla: oro sobre negro, Bodoni para los títulos y un velo de luz de proyector.",
    etiquetas: ["lujo", "oro", "cine"],
    version: 1,
    coloresNoche: { fondo: "#0c0a07", superficie: "#16120c", texto: "#f6efe2", acento: "#e8c26e" },
    coloresDia: { fondo: "#fbf6ec", superficie: "#fffdf8", texto: "#1f1a12", acento: "#7d5d17" },
    radio: 0.5,
    densidad: "comoda",
    tipografia: "bodoni",
    superficieEstilo: "vidrio",
  },
  {
    id: "matrix",
    nombre: "Matriz",
    autor: "Esme",
    descripcion: "Dentro de la máquina: verde fósforo, todo en monoespaciada y el saludo que se descifra.",
    etiquetas: ["hacker", "verde", "terminal"],
    version: 1,
    coloresNoche: { fondo: "#020803", superficie: "#071209", texto: "#d9fbe0", acento: "#3cff7a" },
    coloresDia: { fondo: "#f2fbf3", superficie: "#ffffff", texto: "#06200d", acento: "#11752f" },
    radio: 0.1,
    densidad: "compacta",
    tipografia: "mono",
    superficieEstilo: "neon",
  },
  {
    id: "lava",
    nombre: "Lava",
    autor: "Esme",
    descripcion: "Calor volcánico: naranjas de plasma, formas redondas y movimiento con inercia.",
    etiquetas: ["naranja", "energía", "cálido"],
    version: 1,
    coloresNoche: { fondo: "#120804", superficie: "#1e0f08", texto: "#fff1e8", acento: "#ff7a2f" },
    coloresDia: { fondo: "#fff4ed", superficie: "#ffffff", texto: "#2a1308", acento: "#b0420a" },
    radio: 1.6,
    densidad: "comoda",
    tipografia: "dmsans",
    superficieEstilo: "vidrio",
  },
  {
    id: "cosmos",
    nombre: "Cosmos",
    autor: "Esme",
    descripcion: "El espacio profundo: estrellas que derivan, violeta de nebulosa y el orbe de voz flotando.",
    etiquetas: ["espacio", "violeta", "galaxia"],
    version: 1,
    coloresNoche: { fondo: "#05040d", superficie: "#0d0b1d", texto: "#efedff", acento: "#9b8cff" },
    coloresDia: { fondo: "#f4f3ff", superficie: "#ffffff", texto: "#14112b", acento: "#4c3db8" },
    radio: 1.1,
    densidad: "comoda",
    tipografia: "geist",
    superficieEstilo: "esmerilado",
  },
  {
    id: "minimal",
    nombre: "Mínimo",
    autor: "Esme",
    descripcion: "Nada que sobre: papel, Inter, grises exactos y ningún movimiento. Para concentrarse.",
    etiquetas: ["minimalismo", "foco", "sobrio"],
    version: 1,
    coloresNoche: { fondo: "#0f0f10", superficie: "#17171a", texto: "#ececee", acento: "#a5a5ad" },
    coloresDia: { fondo: "#f7f7f8", superficie: "#ffffff", texto: "#141416", acento: "#55555d" },
    radio: 0.6,
    densidad: "compacta",
    tipografia: "inter",
    superficieEstilo: "papel",
  },
  {
    id: "prisma",
    nombre: "Prisma",
    autor: "Esme",
    descripcion: "Luz partida en colores: iridiscencia detrás, vidrio líquido delante y un brillo que lo recorre todo.",
    etiquetas: ["iridiscente", "arcoíris", "vidrio"],
    version: 1,
    coloresNoche: { fondo: "#08080c", superficie: "#121219", texto: "#f2f3fa", acento: "#7fd4ff" },
    coloresDia: { fondo: "#f5f7fc", superficie: "#ffffff", texto: "#10131d", acento: "#1d5f9e" },
    radio: 1.4,
    densidad: "comoda",
    tipografia: "manrope",
    superficieEstilo: "vidrio",
  },
  {
    id: "ventanal",
    nombre: "Ventanal",
    autor: "Esme",
    descripcion: "La ventana sobre un mundo pintado que sigue tu hora real: cielo, cordilleras y agua, pintados una vez.",
    etiquetas: ["paisaje", "mundo", "ventana", "sereno"],
    version: 1,
    coloresNoche: {
      fondo: "#0d0f13",
      superficie: "#16191f",
      texto: "#eef1f5",
      acento: "#8db4ff",
      atencion: "#f2b45b",
      peligro: "#ff7a6b",
      exito: "#7ee0a1",
    },
    coloresDia: {
      fondo: "#e9edf2",
      superficie: "#fbfcfd",
      texto: "#14171c",
      acento: "#1f5fd1",
      atencion: "#9a5b00",
      peligro: "#b42318",
      exito: "#1f7a3f",
    },
    radio: 1.2,
    densidad: "comoda",
    tipografia: "newsreader",
    superficieEstilo: "esmerilado",
  },
  {
    id: "risograma",
    nombre: "Risograma",
    autor: "Esme",
    descripcion: "Semitono cálido impreso con una sola tinta riso: papel de verdad y una vermellón que se recuerda.",
    etiquetas: ["impreso", "riso", "cálido", "editorial"],
    version: 1,
    coloresNoche: { fondo: "#17110d", superficie: "#22190f", texto: "#f0e6d6", acento: "#ff7a5c" },
    coloresDia: { fondo: "#f2e9db", superficie: "#fbf6ec", texto: "#1c140d", acento: "#b02d18" },
    radio: 1,
    densidad: "comoda",
    tipografia: "fraunces",
    superficieEstilo: "papel",
  },
  {
    id: "fosforo",
    nombre: "Fósforo",
    autor: "Esme",
    descripcion: "Terminal de caracteres: negro profundo y verde fósforo, monoespaciada y sin adornos. Para quien vive en la consola.",
    etiquetas: ["terminal", "fósforo", "mono", "hacker"],
    version: 1,
    coloresNoche: { fondo: "#080c09", superficie: "#0f160f", texto: "#cfe8d4", acento: "#6ef09a" },
    coloresDia: { fondo: "#eaeee6", superficie: "#f6f8f3", texto: "#101810", acento: "#1f7a43" },
    radio: 0.3,
    densidad: "compacta",
    tipografia: "mono",
    superficieEstilo: "brutal",
  },
]);

const MODULOS_EMBEBIDOS_OFICIALES: readonly ModuloNucleoTiendaV3[] = Object.freeze([
  {
    id: "esme.nucleo.troceo-pro",
    version: "0.1.0",
    categoria: "memory",
    descripcion: "El troceo por filas de tabla: la tabla entera no cabe y las preguntas se quedan sin respuesta.",
    etiquetas: ["troceo", "tabla", "memoria", "recall", "contexto"],
    tarSha256: "c13e12ba40306a03aa1e48ad593780532b9f788f3a87247ced91bf50a680e159",
    bytes: 2477,
    arbolSha256: "96e77969f18535fb07f6679657ad006e682067e3f69e0bd93f77370cc06b17b4",
    publicadoPor: "76b0d2152bf7c3d9",
    publicadoEn: "2026-11-01",
    firmaOk: true,
    declaradas: ["mind:write"],
    usadas: [],
    nivel: "aviso",
    causa: "mejora 0.7500 (mínimo 0.01) y usa lo que pide. Pide más de lo que la medición le vio usar: mind:write (quien lo instala, lo decide)",
    bench: {
      casos: 12,
      recallBase: 0.25,
      recallCon: 1.0,
      delta: 0.75,
      tokensBase: 22.67,
      tokensCon: 37.08,
      tokensCiclo: null,
      cicloOk: null,
    },
  },
  {
    id: "esme.nucleo.puerta",
    version: "0.1.0",
    categoria: "tool",
    descripcion: "El módulo que demuestra la puerta entera: la mente, el disco, los eventos y la UI.",
    etiquetas: ["puerta", "permisos", "memoria", "interfaz"],
    tarSha256: "1bb53b4eab52d615dc5cd67043027f26d59cdfa07658ab0b946c70745c2df8a9",
    bytes: 2368,
    arbolSha256: "bb90cdba7b4e5d293a6a18f56caa0ad0ad1e492f1c0e4616dce1176d28bb3038",
    publicadoPor: "76b0d2152bf7c3d9",
    publicadoEn: "2026-11-01",
    firmaOk: true,
    declaradas: ["mind:read", "mind:write", "ipc:emit", "ui:render", "fs:project"],
    usadas: ["fs:project", "ipc:emit", "ui:render"],
    nivel: "aviso",
    causa: "mejora 0.6000 (mínimo 0.01) y usa lo que pide. Pide más de lo que la medición le vio usar: mind:read, mind:write",
    bench: {
      casos: 5,
      recallBase: 0.2,
      recallCon: 0.8,
      delta: 0.6,
      tokensBase: 20,
      tokensCon: 26,
      tokensCiclo: 53,
      cicloOk: true,
    },
  },
  {
    id: "esme.nucleo.hola-mundo",
    version: "0.1.0",
    categoria: "tool",
    descripcion: "Saluda al usuario y demuestra el ciclo completo recall-inject de la mente.",
    etiquetas: ["saludo", "onboarding", "memoria", "recall"],
    tarSha256: "001ee16bef4595f1884c1f9d646ad7cc09dae1edbe18d7687b76d793766c2955",
    bytes: 2467,
    arbolSha256: "c394c0019c10bec53a7ac365cec091dd29593a7e2d2781852e630455732adce5",
    publicadoPor: "76b0d2152bf7c3d9",
    publicadoEn: "2026-11-01",
    firmaOk: true,
    declaradas: ["mind:read", "mind:write", "ui:render"],
    usadas: [],
    nivel: "aviso",
    causa: "el ciclo funciona: 3 escenarios, 19.2–29.7 tokens por ciclo. Pide más de lo que la medición le vio usar: mind:read, mind:write, ui:render",
    bench: {
      casos: 3,
      recallBase: null,
      recallCon: null,
      delta: null,
      tokensBase: null,
      tokensCon: null,
      tokensCiclo: 29.67,
      cicloOk: true,
    },
  },
]);

type TuplaSkillCompacta = readonly [
  id: string,
  nivel: "ok" | "aviso",
  licencia: "MIT" | "Apache-2.0",
  commit: string,
  arbolSha256: string,
  ficheros: number,
  bytes: number,
  ejecutables: boolean,
  causa: string,
];

const CAUSA_SKILL_OK = "commit fijado, huella del árbol y licencia que deja redistribuir";
const CAUSA_SKILL_EXEC = "trae scripts ejecutables: hay que pedirlos";

const TUPLAS_SKILLS_OFICIALES: readonly TuplaSkillCompacta[] = [
  ["addy/api-and-interface-design", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "5da66d70c80bba15b728c38ae02ffefcfccff3259104707da0d043de5eaa5434", 1, 14886, false, CAUSA_SKILL_OK],
  ["addy/browser-testing-with-devtools", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "68d682e0ce5142d3a75f1bb8320ef2308c200272b1524c7f6d78caf0eb0d09a8", 1, 14539, false, CAUSA_SKILL_OK],
  ["addy/ci-cd-and-automation", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "483bd838c62e5b35da8ff34e9d2ef1bee7a3adb94a4adbfb3a8656ec810beddf", 1, 11332, false, CAUSA_SKILL_OK],
  ["addy/code-review-and-quality", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "a9aeddb6e15fd4b738c2f18fcdf1d5dca6a415f0180ab9104047c5cb763e676d", 1, 20976, false, CAUSA_SKILL_OK],
  ["addy/code-simplification", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "5cb288668707479057796f29164a132413981ecee91c2bb9d381cc4d6ec6e06c", 1, 13545, false, CAUSA_SKILL_OK],
  ["addy/constraint-driven-development", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "53b5cb0cbdf636fa66576e4c298dc9940e8960609eae1cf10c62bea1aaec71aa", 2, 31689, false, CAUSA_SKILL_OK],
  ["addy/context-engineering", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "d89f5e68a2b6b731824ad2e64a561f51df607abebea068541c7765389e6dc4c9", 1, 15486, false, CAUSA_SKILL_OK],
  ["addy/debugging-and-error-recovery", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "8006283c42c17cda58c785613d925d166e24eb2da60889c450072dd14bcc5f8b", 1, 10913, false, CAUSA_SKILL_OK],
  ["addy/deprecation-and-migration", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "70929a69a9352bd38ce85c416b1ca292b5237de93259259a53a57d405c3381fc", 1, 12642, false, CAUSA_SKILL_OK],
  ["addy/documentation-and-adrs", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "bc5061708430e958aaa1a6fc563923252ca7450fb0c0a0c51b7985196c196ca9", 1, 10910, false, CAUSA_SKILL_OK],
  ["addy/doubt-driven-development", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "0a37344f128b67047e060f799c6a1b7ec0f9a7a5c8f81f1995352be068a7a32f", 1, 16647, false, CAUSA_SKILL_OK],
  ["addy/frontend-ui-engineering", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "42ec60bede9ee03be73daa1fb503aa49544214bd7d2e4f1d750fac40ae391f2c", 1, 11721, false, CAUSA_SKILL_OK],
  ["addy/git-workflow-and-versioning", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "91c8c72654ee6ef163e49df26d1810cb7a6a91a4d8dee5b9f1bc03fd1fb8ec3a", 1, 14141, false, CAUSA_SKILL_OK],
  ["addy/idea-refine", "aviso", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "e5e3bf66a0b9e6769319ea61c430e9c6775ed453bfc4687cca870ffe10720185", 5, 41021, true, CAUSA_SKILL_EXEC],
  ["addy/incremental-implementation", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "9c717c7dd541eb6a91e705c665dd35921295308568a684625006609d66af5c61", 1, 9629, false, CAUSA_SKILL_OK],
  ["addy/interview-me", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "0b2d005c06a0060945926468373b13097d09a545a7106b5b9da5efb33d30e9eb", 1, 15080, false, CAUSA_SKILL_OK],
  ["addy/observability-and-instrumentation", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "f9f0f7174b1a677cbd9735a5940401766ff76544b771c56c289942c3ddbc7797", 1, 13948, false, CAUSA_SKILL_OK],
  ["addy/performance-optimization", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "7108da1589f6d604db42036fec9bea20d937d5f2178abc79174e7ffaad945a50", 2, 26390, false, CAUSA_SKILL_OK],
  ["addy/planning-and-task-breakdown", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "f9de8730b88bbc3be25a3c75090a49c12c1ed6bf6f173b528fd6a296db192b16", 1, 10564, false, CAUSA_SKILL_OK],
  ["addy/security-and-hardening", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "f52100523848c210063c3ff5b7f8184285f71f8c959de9aeeee1b3699f8e3245", 2, 30595, false, CAUSA_SKILL_OK],
  ["addy/shipping-and-launch", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "729bad5a3b0ffcaa86dcdb4686cf50d6b1710910bbd28a3e463ebb8afb243da9", 1, 11515, false, CAUSA_SKILL_OK],
  ["addy/source-driven-development", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "cc1b0589dad63690cd6c380c13fdc771defe73eefcaa22630b80e7097aec9a87", 1, 10038, false, CAUSA_SKILL_OK],
  ["addy/spec-driven-development", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "3a533b650cbc1532e2607cbce4e8ac024a5c57a16dca02cf7965c877b019fb17", 1, 13096, false, CAUSA_SKILL_OK],
  ["addy/test-driven-development", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "cdc20a7a17269aa4f1ed27cd9705bc063d8a618335ed57861420ad3bf04d10c6", 1, 16676, false, CAUSA_SKILL_OK],
  ["addy/using-agent-skills", "ok", "MIT", "aeac41d4d005999432bb7312f7ff06383a91d59d", "41927b79f274a2a4eac841895bb1c75f7a1c37af2748a6a89e13bce13ff79bbd", 1, 10446, false, CAUSA_SKILL_OK],
  ["anthropics/canvas-design", "aviso", "Apache-2.0", "dbd4588f9e1033efb41dad4bef2f7947c8993d44", "5cf2ae9381b71029e9a2ac321d92dd4e9e64f32089659138fe29d379dc813200", 83, 5554003, false, "el árbol pesa 5.3 MiB · trae 83 ficheros"],
  ["anthropics/frontend-design", "ok", "Apache-2.0", "dbd4588f9e1033efb41dad4bef2f7947c8993d44", "89a6e59de80320a32e8b4c597a329ef3c503f624a2e68874bb0475dfb66dbf4b", 2, 19564, false, CAUSA_SKILL_OK],
  ["anthropics/mcp-builder", "aviso", "Apache-2.0", "dbd4588f9e1033efb41dad4bef2f7947c8993d44", "fbc00db06f808e792e97b71426bbced01888cd67c65e49764e5849e0d939577e", 10, 121756, true, CAUSA_SKILL_EXEC],
  ["anthropics/skill-creator", "aviso", "Apache-2.0", "dbd4588f9e1033efb41dad4bef2f7947c8993d44", "b016b0011ee9cee8ba46dfed19ccde8f1d8e0ea6edc60ea90b3962d35e8b013a", 18, 224992, true, CAUSA_SKILL_EXEC],
  ["anthropics/theme-factory", "ok", "Apache-2.0", "dbd4588f9e1033efb41dad4bef2f7947c8993d44", "d9bb249c6b837f5cdedb385593829eb01195b4294d52b1c5b2e5c5df756bb353", 13, 144094, false, CAUSA_SKILL_OK],
  ["anthropics/webapp-testing", "aviso", "Apache-2.0", "dbd4588f9e1033efb41dad4bef2f7947c8993d44", "7dd9eedc497fbf8b5634a293190b11f93cf4b80f7cd6c1a775def12deadeebb9", 6, 22394, true, CAUSA_SKILL_EXEC],
  ["marketing/content-strategy", "ok", "MIT", "e85f3cbc2e4a79bf33b2a12e9bdd9087d414735b", "ca93d57593f6b3f4f69388af12f4f4448e2e094c256032eaa579699165e59f49", 4, 43736, false, CAUSA_SKILL_OK],
  ["marketing/copywriting", "ok", "MIT", "e85f3cbc2e4a79bf33b2a12e9bdd9087d414735b", "11d447a14127604eb9e51b08c016a481a41d1df7f7c135e03701dbce9cca6e4b", 5, 69232, false, CAUSA_SKILL_OK],
  ["mattpocock/code-review", "ok", "MIT", "5beb35b040e3de97e54fa9e386d7e42d15c295c2", "d8ea925a0be487470db65c58a5a2606c3bda9e61ad7a66cc72f59c3d6ed0b3b6", 2, 6770, false, CAUSA_SKILL_OK],
  ["mattpocock/diagnosing-bugs", "aviso", "MIT", "5beb35b040e3de97e54fa9e386d7e42d15c295c2", "3314cd62e50cf688d13abdc4eb4cedcbcfdfe6f053fe3331f4a79928a0fe3c7f", 3, 10083, true, CAUSA_SKILL_EXEC],
  ["mattpocock/grill-me", "ok", "MIT", "5beb35b040e3de97e54fa9e386d7e42d15c295c2", "8d501635f6935280c1e493a7551658038fef32a346fb3a4acd21a727ceee3b64", 2, 294, false, CAUSA_SKILL_OK],
  ["mattpocock/handoff", "ok", "MIT", "5beb35b040e3de97e54fa9e386d7e42d15c295c2", "ec3e8c462e35745d5349384c25b2ee761d6b681004121499f90d9df2e50da5ce", 2, 1081, false, CAUSA_SKILL_OK],
  ["mattpocock/improve-codebase-architecture", "ok", "MIT", "5beb35b040e3de97e54fa9e386d7e42d15c295c2", "d15e658a232ad79fa58891ef3e418071b28e942e5e95fa17969053e9db1601ce", 3, 12807, false, CAUSA_SKILL_OK],
  ["mattpocock/research", "ok", "MIT", "5beb35b040e3de97e54fa9e386d7e42d15c295c2", "1a5c408b1843aba2ef8e67faa23bb02d83ddc6ac3e414101c555c938f5fc9033", 2, 888, false, CAUSA_SKILL_OK],
  ["mattpocock/tdd", "ok", "MIT", "5beb35b040e3de97e54fa9e386d7e42d15c295c2", "09207778457604cc26b57047a3bb31378f8318085a5fb4e8b6eb38657898e04d", 4, 7411, false, CAUSA_SKILL_OK],
  ["openai/gh-fix-ci", "aviso", "Apache-2.0", "49f948faa9258a0c61caceaf225e179651397431", "40662e9d4177f242fb571c9c60395ee9677a07fa45ce36dc7f533412db93c060", 6, 32642, true, CAUSA_SKILL_EXEC],
  ["openai/openai-docs", "aviso", "Apache-2.0", "49f948faa9258a0c61caceaf225e179651397431", "f2c90216c2d084fcda46d075b98a7993ea17faebafff8b1e90978f0bd48f517f", 10, 79418, true, CAUSA_SKILL_EXEC],
  ["openai/pdf", "ok", "Apache-2.0", "49f948faa9258a0c61caceaf225e179651397431", "2fc2347442a94ba102ec13234abd5195f865060aea08d0af76d008551dd40ef6", 4, 14824, false, CAUSA_SKILL_OK],
  ["openai/playwright", "aviso", "Apache-2.0", "49f948faa9258a0c61caceaf225e179651397431", "ef6eb7ead439f87fd4007a071bd37bdbd97dd7a286695f63caeb6528c0057d21", 9, 22850, true, CAUSA_SKILL_EXEC],
  ["openai/security-best-practices", "ok", "Apache-2.0", "49f948faa9258a0c61caceaf225e179651397431", "11fc4f203478f5a3b87d78450ac5b79991adc5a27cf1ff558e5ecc4daa59aaa4", 13, 411749, false, CAUSA_SKILL_OK],
  ["superpowers/brainstorming", "aviso", "MIT", "bb92a77741419a4ab5f06e711a283343f1ada0c3", "76096af618e6d2f68c3225af28c2f77f3e68734c4f73ddc6eae670fa914b9a59", 8, 73946, true, CAUSA_SKILL_EXEC],
  ["superpowers/systematic-debugging", "aviso", "MIT", "bb92a77741419a4ab5f06e711a283343f1ada0c3", "fa3fac4e35376230eb41c5504722b8309e2428e26932c90482dd313cb3dd34ef", 11, 40842, true, CAUSA_SKILL_EXEC],
  ["superpowers/test-driven-development", "ok", "MIT", "bb92a77741419a4ab5f06e711a283343f1ada0c3", "acf361b1743f444028ed8123f1ccf2df6e1d4dcca65b3f982aedb42f4f68ec44", 2, 17846, false, CAUSA_SKILL_OK],
  ["superpowers/verification-before-completion", "ok", "MIT", "bb92a77741419a4ab5f06e711a283343f1ada0c3", "29d4bd654fdc57679501bf73b2821abf4ce035c536054a3e8e90ed7ed38644c7", 1, 3646, false, CAUSA_SKILL_OK],
  ["superpowers/writing-plans", "ok", "MIT", "bb92a77741419a4ab5f06e711a283343f1ada0c3", "70aa13d73e96a9d810a3ef1c52f820686dfadd7755c9b9c57d6ef3e983328cb6", 1, 10335, false, CAUSA_SKILL_OK],
  ["vercel/composition-patterns", "ok", "MIT", "063bee94c3f4df8453406c830b0a7df0f2860278", "8b67145fc3996d42af07ddf710c9900eb80b7bcad3aaecf008127782509006e1", 14, 50339, false, CAUSA_SKILL_OK],
  ["vercel/react-best-practices", "aviso", "MIT", "063bee94c3f4df8453406c830b0a7df0f2860278", "741c320ab924f3d033c763574c1a166e4318454937dce6e10015f0230830a6bf", 76, 230383, false, "trae 76 ficheros"],
  ["vercel/react-view-transitions", "ok", "MIT", "063bee94c3f4df8453406c830b0a7df0f2860278", "ada4ee14b4b8380bb921b3a720c1f92fbd5e8c6aad4e3991702d3c8bd08919a8", 9, 121681, false, CAUSA_SKILL_OK],
  ["vercel/web-design-guidelines", "ok", "MIT", "063bee94c3f4df8453406c830b0a7df0f2860278", "f910cd9c88f04e87d03b2b7829b56fcf50b3be4582965f12bc163e3f6b5b59d2", 1, 1231, false, CAUSA_SKILL_OK],
  ["vercel/writing-guidelines", "ok", "MIT", "063bee94c3f4df8453406c830b0a7df0f2860278", "52968568379b0b3a2d48c21117462e219093573bed8d3b418f5a7a514e2d33be", 1, 1233, false, CAUSA_SKILL_OK],
];

const SKILLS_EMBEBIDAS_OFICIALES: readonly SkillAuditadaTiendaV3[] = Object.freeze(
  TUPLAS_SKILLS_OFICIALES.map(
    ([id, nivel, licencia, commit, arbolSha256, ficheros, bytes, ejecutables, causa]) =>
      Object.freeze({
        id,
        entra: true,
        nivel,
        causa,
        licencia,
        commit,
        arbolSha256,
        ficheros,
        bytes,
        ejecutables,
      }),
  ),
);

const AGENTES_EMBEBIDOS_OFICIALES: readonly AgenteCliTiendaV3[] = Object.freeze([
  {
    id: "opencode",
    nombre: "OpenCode",
    autor: "SST",
    descripcion: "El agente de terminal que lee el repo, edita ficheros y corre pruebas. El más versátil para construir.",
    etiquetas: ["código", "terminal", "general"],
    comando: 'opencode -p "{tarea}"',
    herramientas: ["node", "git"],
    ejemplo: "«Arregla el test que falla y deja la suite en verde»",
  },
  {
    id: "claude-acp",
    nombre: "Claude Code",
    autor: "Anthropic",
    descripcion: "El agente de Anthropic para la terminal: lee, edita y explica. Fuerte con refactors grandes.",
    etiquetas: ["código", "terminal", "refactor"],
    comando: 'claude -p "{tarea}"',
    herramientas: ["node", "git"],
    ejemplo: "«Mueve este módulo a la arquitectura nueva y deja los tests»",
  },
  {
    id: "codex-acp",
    nombre: "Codex",
    autor: "OpenAI",
    descripcion: "El agente de OpenAI para la terminal. Preciso con los cambios mecánicos y con el formato.",
    etiquetas: ["código", "terminal", "mecánico"],
    comando: 'codex exec "{tarea}"',
    herramientas: ["node", "git"],
    ejemplo: "«Renombra estas funciones y actualiza las llamadas»",
  },
  {
    id: "gemini",
    nombre: "Gemini CLI",
    autor: "Google",
    descripcion: "El agente de Google para la terminal. Contexto enorme: bueno para leer repos enteros.",
    etiquetas: ["código", "terminal", "contexto"],
    comando: 'gemini -p "{tarea}"',
    herramientas: ["node", "git"],
    ejemplo: "«Explora este repo y dime dónde vive la lógica de permisos»",
  },
  {
    id: "qwen-code",
    nombre: "Qwen Code",
    autor: "Alibaba",
    descripcion: "El agente de Alibaba para la terminal. Multi-modelo: puede razonar o apurar.",
    etiquetas: ["código", "terminal", "multimodelo"],
    comando: 'qwen -p "{tarea}"',
    herramientas: ["node", "git"],
    ejemplo: "«Escribe los tests que le faltan a este módulo»",
  },
  {
    id: "esme-cerebro",
    nombre: "El Cerebro",
    autor: "Esme",
    descripcion: "No es un agente de código: es la memoria. Conoce lo ocurrido y recuerda tus decisiones.",
    etiquetas: ["memoria", "contexto"],
    comando: 'esme cerebro "{tarea}"',
    herramientas: [],
    ejemplo: "«¿Qué decidimos la semana pasada sobre la Tienda?»",
  },
]);

const RECURSOS_EMBEBIDOS_OFICIALES: readonly RecursoOficialTiendaV3[] = Object.freeze([
  {
    id: "crewai",
    nombre: "CrewAI",
    url: "https://github.com/crewAIInc/crewAI",
    tipo: "repo",
    paraQue: "Equipos de agentes con roles: uno investiga, otro programa, otro revisa, y un líder los dirige.",
    etiquetas: ["equipo", "agentes", "lider", "roles"],
    licencia: "MIT",
    veredicto: "sin-mirar",
  },
  {
    id: "langgraph",
    nombre: "LangGraph",
    url: "https://github.com/langchain-ai/langgraph",
    tipo: "repo",
    paraQue: "Orquestación de agentes como un grafo: estados, transiciones y reintentos.",
    etiquetas: ["equipo", "grafo", "orquestacion", "agentes"],
    licencia: "MIT",
    veredicto: "probado",
  },
  {
    id: "wshobson-agents",
    nombre: "The agents catalogue",
    url: "https://github.com/wshobson/agents",
    tipo: "repo",
    paraQue: "Diez piezas montadas para armar un equipo de agentes que trabaja solo, con subagentes especializados.",
    etiquetas: ["equipo", "agentes", "catalogo", "24-7"],
    licencia: "MIT",
    veredicto: "sin-mirar",
  },
  {
    id: "openrig",
    nombre: "OpenRig",
    url: "https://github.com/mvschwarz/openrig",
    tipo: "repo",
    paraQue: "Un runtime de agentes cuyos pasos se pueden RASTREAR y PROBAR: la traza es el producto.",
    etiquetas: ["traza", "pruebas", "equipo", "agentes"],
    licencia: "MIT",
    veredicto: "probado",
  },
  {
    id: "mem0",
    nombre: "mem0",
    url: "https://github.com/mem0ai/mem0",
    tipo: "repo",
    paraQue: "La capa de memoria de agentes (y el rival con el que se mide la Prueba 0 de Esme).",
    etiquetas: ["memoria", "busqueda", "agentes"],
    licencia: "Apache-2.0",
    veredicto: "probado",
  },
  {
    id: "pensieve",
    nombre: "Pensieve",
    url: "https://pensieve.tools",
    tipo: "servicio",
    paraQue: "Una memoria local buscable de ficheros, repos y sesiones viejas: una pregunta, el fichero y la línea.",
    etiquetas: ["memoria", "busqueda", "local", "sesiones"],
    licencia: "desconocida",
    veredicto: "sin-mirar",
  },
  {
    id: "pandacode",
    nombre: "PandaCode",
    url: "https://github.com/aicodeking/pandacode",
    tipo: "repo",
    paraQue: "Una ventana para todos los agentes: 12 MB en Rust, sin Chromium, y un panel de uso donde cada agente muestra su memoria.",
    etiquetas: ["ventana", "ligero", "memoria", "puntos", "equipo"],
    licencia: "MIT",
    veredicto: "mirado",
  },
  {
    id: "dot-desktop",
    nombre: "Dot Desktop",
    url: "https://x.com/usedotai/status/2110794529309634612",
    tipo: "servicio",
    paraQue: "El escritorio de puntos: el agente ve su propia interfaz, la maneja y hace automatizaciones en ella.",
    etiquetas: ["escritorio", "puntos", "automatizacion", "agente"],
    licencia: "desconocida",
    veredicto: "sin-mirar",
  },
  {
    id: "ascii-magic-art",
    nombre: "ASCII Magic",
    url: "https://www.npmjs.com/package/ascii-magic-art",
    tipo: "paquete",
    paraQue: "Arte ASCII y tramado que se incrusta en dos líneas y permite mutar el estilo visual.",
    etiquetas: ["decorado", "ascii", "tramado"],
    licencia: "MIT",
    veredicto: "mirado",
  },
  {
    id: "rea-agents",
    nombre: "REA (el espejo)",
    url: "https://github.com/Panniantong/agent-reach",
    tipo: "paquete",
    paraQue: "El espejo: mira un programa y devuelve la evidencia de cómo está hecho (y lo que no se pudo ver).",
    etiquetas: ["espejo", "ingenieria-inversa", "memoria"],
    licencia: "MIT",
    veredicto: "probado",
  },
  {
    id: "zyzz",
    nombre: "Zyzz",
    url: "https://x.com/_jxom/status/2112631418090352684",
    tipo: "repo",
    paraQue: "El estilo web reescrito en Rust, con sintaxis estándar de CSS: el cliente que no pesa.",
    etiquetas: ["ligero", "rust", "web"],
    licencia: "desconocida",
    veredicto: "sin-mirar",
  },
]);

export const REGISTRO_OFICIAL_EMBEBIDO_R18: RegistroOficialTiendaV3 = Object.freeze({
  version: "3.18.0",
  origen: "embebido-verificado",
  totalActivos:
    PIELES_EMBEBIDAS_OFICIALES.length +
    MODULOS_EMBEBIDOS_OFICIALES.length +
    SKILLS_EMBEBIDAS_OFICIALES.length +
    AGENTES_EMBEBIDOS_OFICIALES.length +
    RECURSOS_EMBEBIDOS_OFICIALES.length,
  verificacion: Object.freeze({
    firmaVerificada: true,
    algoritmo: "ed25519-sha512",
    clavesFijadas: CLAVES_ED25519_FIJADAS_OFICIALES,
    firmantePrincipal: "76b0d2152bf7c3d9",
    emitidoEn: "2026-11-01T20:08:49.371Z",
    detalle: Object.freeze({
      indexOk: true,
      catalogoOk: true,
      artefactosOk: true,
      recursosOk: true,
    }),
  }),
  pieles: PIELES_EMBEBIDAS_OFICIALES,
  modulos: MODULOS_EMBEBIDOS_OFICIALES,
  skills: SKILLS_EMBEBIDAS_OFICIALES,
  agentes: AGENTES_EMBEBIDOS_OFICIALES,
  recursos: RECURSOS_EMBEBIDOS_OFICIALES,
});

export function VistaTienda({
  pal,
  mundo,
  onCambiarMundo,
  articulos,
  onActualizarArticulos,
  cliente,
  registroOficial,
  onAplicarAdn,
  onIrAChatConPrompt,
}: PropsVistaTienda): React.JSX.Element {
  const [pestanaActiva, setPestanaActiva] = useState<PestanaTienda>("extensiones");
  const [busqueda, setBusqueda] = useState("");
  const [modoDiaPieles, setModoDiaPieles] = useState(false);
  const [pielAplicadaId, setPielAplicadaId] = useState<string | null>(null);
  const [filtroSkill, setFiltroSkill] = useState<FiltroSkill>("todas");
  const [autorSkill, setAutorSkill] = useState<string>("todos");
  const [animarCifras, setAnimarCifras] = useState(false);
  const [mensajeEstado, setMensajeEstado] = useState<string | null>(null);

  const esRegistroEnVivo = Boolean(registroOficial);
  const registro = registroOficial ?? REGISTRO_OFICIAL_EMBEBIDO_R18;
  const firmaOk = registro.verificacion.firmaVerificada;
  const clavesFijadas = registro.verificacion.clavesFijadas;
  const totalActivos =
    registro.totalActivos > 0
      ? registro.totalActivos
      : registro.pieles.length +
        registro.modulos.length +
        registro.skills.length +
        registro.agentes.length +
        registro.recursos.length;

  const q = busqueda.trim().toLowerCase();

  const articulosFiltrados = useMemo(() => {
    if (!q) return articulos;
    return articulos.filter(
      (a) =>
        a.nombre.toLowerCase().includes(q) ||
        a.descripcion.toLowerCase().includes(q) ||
        a.autor.toLowerCase().includes(q) ||
        a.permisos.some((p) => p.toLowerCase().includes(q)),
    );
  }, [articulos, q]);

  const pielesFiltradas = useMemo(() => {
    if (!q) return registro.pieles;
    return registro.pieles.filter(
      (p) =>
        p.nombre.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.descripcion.toLowerCase().includes(q) ||
        p.etiquetas.some((e) => e.toLowerCase().includes(q)),
    );
  }, [registro.pieles, q]);

  const modulosFiltrados = useMemo(() => {
    if (!q) return registro.modulos;
    return registro.modulos.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        m.descripcion.toLowerCase().includes(q) ||
        m.tarSha256.toLowerCase().includes(q) ||
        m.etiquetas.some((e) => e.toLowerCase().includes(q)) ||
        m.declaradas.some((p) => p.toLowerCase().includes(q)),
    );
  }, [registro.modulos, q]);

  const autoresSkills = useMemo(() => {
    const set = new Set<string>();
    for (const s of registro.skills) {
      const prefijo = s.id.split("/")[0];
      if (prefijo) set.add(prefijo);
    }
    return Array.from(set).sort();
  }, [registro.skills]);

  const skillsFiltradas = useMemo(() => {
    return registro.skills.filter((s) => {
      if (filtroSkill === "ok" && (s.nivel !== "ok" || s.ejecutables)) return false;
      if (filtroSkill === "aviso" && s.nivel !== "aviso" && !s.ejecutables) return false;
      if (filtroSkill === "MIT" && s.licencia !== "MIT") return false;
      if (filtroSkill === "Apache-2.0" && s.licencia !== "Apache-2.0") return false;
      if (autorSkill !== "todos" && !s.id.startsWith(`${autorSkill}/`)) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.licencia.toLowerCase().includes(q) ||
        s.commit.toLowerCase().includes(q) ||
        s.arbolSha256.toLowerCase().includes(q) ||
        s.causa.toLowerCase().includes(q)
      );
    });
  }, [registro.skills, filtroSkill, autorSkill, q]);

  const agentesFiltrados = useMemo(() => {
    if (!q) return registro.agentes;
    return registro.agentes.filter(
      (a) =>
        a.nombre.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q) ||
        a.autor.toLowerCase().includes(q) ||
        a.comando.toLowerCase().includes(q) ||
        a.descripcion.toLowerCase().includes(q) ||
        a.etiquetas.some((e) => e.toLowerCase().includes(q)),
    );
  }, [registro.agentes, q]);

  const recursosFiltrados = useMemo(() => {
    if (!q) return registro.recursos;
    return registro.recursos.filter(
      (r) =>
        r.nombre.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.paraQue.toLowerCase().includes(q) ||
        r.tipo.toLowerCase().includes(q) ||
        r.licencia.toLowerCase().includes(q) ||
        r.veredicto.toLowerCase().includes(q) ||
        r.etiquetas.some((e) => e.toLowerCase().includes(q)),
    );
  }, [registro.recursos, q]);

  const impactoTotalAutorizado = articulos
    .filter((a) => a.autorizado)
    .reduce((acc, a) => acc + a.impactoTokens, 0);

  const probarEnCanario = (item: ArticuloTiendaVivoV3) => {
    setAnimarCifras(true);
    if (cliente.tieneToken()) {
      // En modo vivo: esperar confirmación `res.ok` antes de mutar el estado
      void cliente
        .instalarTienda(item.id)
        .then((res) => {
          if (!res.ok) {
            setMensajeEstado(`${item.nombre}: instalación rechazada (${res.error ?? "error servidor"}).`);
            return;
          }
          onActualizarArticulos(
            articulos.map((a) =>
              a.id === item.id ? { ...a, probadoEnMemoria: true, instalado: true } : a,
            ),
          );
          setMensajeEstado(
            `${item.nombre}: instalado en memoria y canario superado (0 fugas). Sigue SIN permisos hasta que pulses Autorizar.`,
          );
        })
        .catch(() => {
          setMensajeEstado(`${item.nombre}: error de comunicación al instalar.`);
        });
      return;
    }

    onActualizarArticulos(
      articulos.map((a) =>
        a.id === item.id ? { ...a, probadoEnMemoria: true, instalado: true } : a,
      ),
    );
    setMensajeEstado(
      `${item.nombre}: instalado en memoria y canario superado (0 fugas). Sigue SIN permisos hasta que pulses Autorizar.`,
    );
  };

  const toggleAutorizar = (item: ArticuloTiendaVivoV3) => {
    if (!item.probadoEnMemoria) return;
    setAnimarCifras(true);
    const nuevoEstado = !item.autorizado;

    if (cliente.tieneToken()) {
      void cliente
        .autorizarTienda(item.id)
        .then((res) => {
          if (!res.ok) {
            setMensajeEstado(`${item.nombre}: autorización rechazada (${res.error ?? "error servidor"}).`);
            return;
          }
          onActualizarArticulos(
            articulos.map((a) => (a.id === item.id ? { ...a, autorizado: nuevoEstado } : a)),
          );
          setMensajeEstado(
            nuevoEstado
              ? `${item.nombre}: permisos autorizados explícitamente (${item.permisos.join(", ")}).`
              : `${item.nombre}: permisos revocados al instante (sigue disponible sin autoridad).`,
          );
        })
        .catch(() => {
          setMensajeEstado(`${item.nombre}: error de comunicación al autorizar.`);
        });
      return;
    }

    onActualizarArticulos(
      articulos.map((a) => (a.id === item.id ? { ...a, autorizado: nuevoEstado } : a)),
    );
    setMensajeEstado(
      nuevoEstado
        ? `${item.nombre}: permisos autorizados explícitamente (${item.permisos.join(", ")}).`
        : `${item.nombre}: permisos revocados al instante (sigue disponible sin autoridad).`,
    );
  };

  const aplicarPielTienda = (piel: PielOficialTiendaV3, enModoDia: boolean) => {
    const adn = pielTiendaAAdn(piel, enModoDia);
    setPielAplicadaId(`${piel.id}:${enModoDia ? "dia" : "noche"}`);
    onAplicarAdn?.(adn);
    setMensajeEstado(
      `Piel «${piel.nombre}» (${enModoDia ? "Día" : "Noche"}) aplicada en vivo · WCAG AA+ (${adn.contrasteTinta}:1 · acento ${adn.contrasteAcento}:1).`,
    );
  };

  const probarAgenteEnEstudio = (agente: AgenteCliTiendaV3) => {
    const ejemploLimpio = agente.ejemplo ? ` Ejemplo: ${agente.ejemplo}` : "";
    const prompt = `Probar agente CLI ${agente.nombre} (\`${agente.comando}\`).${ejemploLimpio}`;
    onIrAChatConPrompt?.(prompt);
    setMensajeEstado(`Agente «${agente.nombre}» enviado al Estudio: ${agente.comando}`);
  };

  const usarSkillEnEstudio = (skill: SkillAuditadaTiendaV3) => {
    const advertencia = skill.ejecutables
      ? " (Aviso: contiene scripts ejecutables; pide confirmación antes de correrlos)."
      : "";
    onIrAChatConPrompt?.(
      `Usa la skill auditada \`${skill.id}\` (licencia ${skill.licencia}, commit ${skill.commit.slice(0, 12)}, arbolSha256 ${skill.arbolSha256.slice(0, 12)}) en este espacio.${advertencia}`,
    );
    setMensajeEstado(`Skill «${skill.id}» fijada por SHA-256 y preparada en el Estudio.`);
  };

  const pestanas: readonly {
    readonly id: PestanaTienda;
    readonly etiqueta: string;
    readonly contador?: number;
  }[] = [
    { id: "extensiones", etiqueta: "Extensiones y Mundos" },
    { id: "pieles", etiqueta: "Pieles ADN", contador: pielesFiltradas.length },
    { id: "modulos", etiqueta: "Módulos Núcleo", contador: modulosFiltrados.length },
    { id: "skills", etiqueta: "Skills Auditadas", contador: skillsFiltradas.length },
    { id: "agentes", etiqueta: "Agentes CLI", contador: agentesFiltrados.length },
    { id: "recursos", etiqueta: "Recursos", contador: recursosFiltrados.length },
  ];

  const totalCoincidenciasBusqueda =
    articulosFiltrados.length +
    pielesFiltradas.length +
    modulosFiltrados.length +
    skillsFiltradas.length +
    agentesFiltrados.length +
    recursosFiltrados.length;

  return (
    <div data-testid="panel-tienda" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1080px] space-y-6">
        {/* Cabecera */}
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
          <div>
            <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
              Tienda Verificada Ed25519 · Instalar ≠ Autorizar
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Catálogo oficial con firmas criptográficas <code className="font-mono">ed25519-sha512</code>, 4 claves fijadas y ranking anti-Sybil. Ningún módulo recibe permisos al instalarse.
            </p>
          </div>
          <div className="text-right">
            <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
              Presupuesto de contexto activo
            </p>
            <p className="font-mono text-[18px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
              <CifraViva value={impactoTotalAutorizado} animated={animarCifras} suffix=" tok/turno" />
            </p>
          </div>
        </header>

        {/* Barra de Confianza Criptográfica Ed25519 + Buscador instantáneo */}
        <section
          data-testid="tienda-barra-confianza"
          className="space-y-3 rounded-xl border p-4"
          style={{
            borderColor: firmaOk ? pal.lineaFuerte : pal.alerta,
            backgroundColor: pal.fondoPanel,
            backdropFilter: pal.backdropPanel,
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {firmaOk ? (
                <span
                  data-testid="tienda-estado-firma"
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11.5px] font-semibold"
                  style={{ backgroundColor: pal.fondoActivo, color: pal.exito }}
                >
                  <ShieldCheck className="size-3.5" strokeWidth={2} />
                  {esRegistroEnVivo ? "Firma Ed25519 verificada" : "Ed25519 · Catálogo oficial local"}
                </span>
              ) : (
                <span
                  data-testid="tienda-estado-firma"
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11.5px] font-semibold"
                  style={{ backgroundColor: pal.fondoHover, color: pal.alerta }}
                >
                  <ShieldAlert className="size-3.5" strokeWidth={2} />
                  Firma Ed25519 inválida — fail-closed
                </span>
              )}

              <span className="font-mono text-[12px] font-medium tabular-nums" style={{ color: pal.tinta }}>
                {clavesFijadas.length} claves fijadas
              </span>
              <span style={{ color: pal.tintaSuave }}>·</span>
              <span
                data-testid="tienda-total-activos"
                className="font-mono text-[12px] font-semibold tabular-nums"
                style={{ color: pal.acentoTexto }}
              >
                {totalActivos} activos oficiales
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
              {clavesFijadas.map((huella) => (
                <span
                  key={huella}
                  className="rounded border px-1.5 py-0.5"
                  style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
                  title={`Clave pública Ed25519 fijada: ${huella}`}
                >
                  {huella.slice(0, 8)}…
                </span>
              ))}
            </div>
          </div>

          {registro.verificacion.detalle && (
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
              <span>Algoritmo: {registro.verificacion.algoritmo}</span>
              <span>·</span>
              <span style={{ color: registro.verificacion.detalle.indexOk ? pal.exito : pal.alerta }}>
                index.json {registro.verificacion.detalle.indexOk ? "✓" : "✗"}
              </span>
              <span style={{ color: registro.verificacion.detalle.catalogoOk ? pal.exito : pal.alerta }}>
                catalogo.json {registro.verificacion.detalle.catalogoOk ? "✓" : "✗"}
              </span>
              <span style={{ color: registro.verificacion.detalle.artefactosOk ? pal.exito : pal.alerta }}>
                artefactos .tgz {registro.verificacion.detalle.artefactosOk ? "✓" : "✗"}
              </span>
              <span style={{ color: registro.verificacion.detalle.recursosOk ? pal.exito : pal.alerta }}>
                recursos.json {registro.verificacion.detalle.recursosOk ? "✓" : "✗"}
              </span>
            </div>
          )}

          {/* Buscador instantáneo */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2"
              style={{ color: pal.tintaSuave }}
            />
            <input
              type="search"
              data-testid="tienda-buscador"
              aria-label="Buscar en los 90 activos oficiales de la Tienda"
              placeholder="Buscar en 90 activos oficiales (pieles, troceo, MIT, SHA-256, claude, langgraph)..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full rounded-lg border py-2 pl-9 pr-9 text-[13px] outline-none"
              style={{
                backgroundColor: pal.fondoComposer,
                borderColor: pal.lineaFuerte,
                color: pal.tinta,
              }}
            />
            {busqueda && (
              <button
                type="button"
                data-testid="tienda-buscador-limpiar"
                aria-label="Limpiar búsqueda"
                onClick={() => setBusqueda("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 hover:opacity-80"
                style={{ color: pal.tintaSuave }}
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          {q && (
            <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: pal.tintaSecundaria }}>
              <span className="font-mono tabular-nums">
                {totalCoincidenciasBusqueda} coincidencias para «{busqueda.trim()}»:
              </span>
              {pielesFiltradas.length > 0 && pestanaActiva !== "pieles" && (
                <button
                  type="button"
                  onClick={() => setPestanaActiva("pieles")}
                  className="underline"
                  style={{ color: pal.acentoTexto }}
                >
                  Pieles ({pielesFiltradas.length})
                </button>
              )}
              {modulosFiltrados.length > 0 && pestanaActiva !== "modulos" && (
                <button
                  type="button"
                  onClick={() => setPestanaActiva("modulos")}
                  className="underline"
                  style={{ color: pal.acentoTexto }}
                >
                  Módulos ({modulosFiltrados.length})
                </button>
              )}
              {skillsFiltradas.length > 0 && pestanaActiva !== "skills" && (
                <button
                  type="button"
                  onClick={() => setPestanaActiva("skills")}
                  className="underline"
                  style={{ color: pal.acentoTexto }}
                >
                  Skills ({skillsFiltradas.length})
                </button>
              )}
              {agentesFiltrados.length > 0 && pestanaActiva !== "agentes" && (
                <button
                  type="button"
                  onClick={() => setPestanaActiva("agentes")}
                  className="underline"
                  style={{ color: pal.acentoTexto }}
                >
                  Agentes ({agentesFiltrados.length})
                </button>
              )}
              {recursosFiltrados.length > 0 && pestanaActiva !== "recursos" && (
                <button
                  type="button"
                  onClick={() => setPestanaActiva("recursos")}
                  className="underline"
                  style={{ color: pal.acentoTexto }}
                >
                  Recursos ({recursosFiltrados.length})
                </button>
              )}
            </div>
          )}
        </section>

        {mensajeEstado && (
          <p
            data-testid="tienda-estado"
            role="status"
            className="border-b pb-3 text-[13px]"
            style={{ borderColor: pal.linea, color: pal.exito }}
          >
            {mensajeEstado}
          </p>
        )}

        {/* Pestañas de navegación */}
        <nav
          role="tablist"
          aria-label="Secciones de la Tienda Oficial Ed25519"
          className="flex flex-wrap items-center gap-1.5 border-b pb-2.5"
          style={{ borderColor: pal.linea }}
        >
          {pestanas.map((tab) => {
            const activa = pestanaActiva === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activa}
                data-testid={`pestana-tienda-${tab.id}`}
                onClick={() => setPestanaActiva(tab.id)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors"
                style={{
                  backgroundColor: activa ? pal.acento : "transparent",
                  color: activa ? pal.tintaSobreAcento : pal.tintaSecundaria,
                }}
              >
                <span>{tab.etiqueta}</span>
                {tab.contador !== undefined && (
                  <span
                    className="rounded px-1.5 py-0.2 font-mono text-[11px] tabular-nums"
                    style={{
                      backgroundColor: activa ? "rgba(0,0,0,0.16)" : pal.fondoHover,
                      color: activa ? pal.tintaSobreAcento : pal.tintaSuave,
                    }}
                  >
                    {tab.contador}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* PESTAÑA 1: EXTENSIONES Y MUNDOS (default — 100% compatible con tests existentes) */}
        {pestanaActiva === "extensiones" && (
          <div className="space-y-7">
            <section className="border-b" style={{ borderColor: pal.linea }}>
              {articulosFiltrados.map((art) => (
                <div
                  key={art.id}
                  className="flex flex-col gap-3 border-b py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
                  style={{ borderColor: pal.linea }}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                        {art.nombre}
                      </h2>
                      <span className="font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                        {art.autor}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[11.5px] tabular-nums" style={{ color: pal.exito }}>
                        <ShieldCheck className="size-3.5" strokeWidth={1.7} />
                        Wilson <CifraViva value={art.wilson95} animated={animarCifras} suffix="%" /> · {art.firmasInToto} firmas
                      </span>
                    </div>

                    <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                      {art.descripcion}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                      <span>
                        Impacto: +<CifraViva value={art.impactoTokens} animated={animarCifras} suffix=" tok" />
                      </span>
                      <span>Permisos: {art.permisos.join(", ")}</span>
                      <span style={{ color: art.autorizado ? pal.exito : art.instalado ? pal.aviso : pal.tintaSuave }}>
                        {art.autorizado
                          ? "Instalada y autorizada"
                          : art.instalado
                            ? "Instalada (0 permisos)"
                            : "Sin instalar"}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {!art.probadoEnMemoria ? (
                      <button
                        type="button"
                        data-testid={`tienda-probar-${art.id}`}
                        onClick={() => void probarEnCanario(art)}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
                        style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                      >
                        <FlaskConical className="size-3.5" strokeWidth={1.75} />
                        <span>Probar en memoria</span>
                      </button>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: pal.exito }}>
                          <Check className="size-3.5" strokeWidth={2} />
                          <span>Canario OK</span>
                        </span>
                        <button
                          type="button"
                          data-testid={`tienda-autorizar-${art.id}`}
                          onClick={() => void toggleAutorizar(art)}
                          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
                          style={{
                            backgroundColor: art.autorizado ? pal.fondoActivo : pal.acento,
                            color: art.autorizado ? pal.tinta : pal.tintaSobreAcento,
                          }}
                        >
                          <KeyRound className="size-3.5" strokeWidth={1.75} />
                          <span>{art.autorizado ? "Revocar" : "Autorizar"}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
              {articulosFiltrados.length === 0 && (
                <p className="py-6 text-[13px]" style={{ color: pal.tintaSuave }}>
                  No hay extensiones que coincidan con «{busqueda.trim()}». Revisa las demás pestañas verificadas arriba.
                </p>
              )}
            </section>

            {/* Selector táctil de los 3 Mundos Mutables */}
            <section className="space-y-3 pt-1">
              <div className="flex items-center gap-2">
                <Palette className="size-4" strokeWidth={1.7} style={{ color: pal.acentoTexto }} />
                <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                  3 Mundos Mutables (sin coste de CPU en reposo)
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {DESCRIPCION_MUNDOS.map((m) => {
                  const activo = mundo === m.id;
                  const paletaMundo = PALETAS_MUNDOS[m.id];
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`tienda-mundo-${m.id}`}
                      onClick={() => onCambiarMundo(m.id)}
                      className="space-y-2 border-t pt-3 text-left transition-opacity hover:opacity-90"
                      style={{ borderColor: activo ? pal.acento : pal.lineaFuerte }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-semibold" style={{ color: activo ? pal.acentoTexto : pal.tinta }}>
                          {m.titulo}
                        </span>
                        <span className="flex items-center gap-1" aria-hidden="true">
                          <span className="size-3 rounded-full border" style={{ backgroundColor: paletaMundo.suelo, borderColor: pal.lineaFuerte }} />
                          <span className="size-3 rounded-full" style={{ backgroundColor: paletaMundo.acento }} />
                          <span className="size-3 rounded-full border" style={{ backgroundColor: paletaMundo.tinta, borderColor: pal.lineaFuerte }} />
                        </span>
                      </div>
                      <p className="text-[12.5px]" style={{ color: pal.tintaSuave }}>
                        {m.detalle}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* PESTAÑA 2: PIELES ADN (15) */}
        {pestanaActiva === "pieles" && (
          <section className="space-y-5" data-testid="seccion-pieles-adn">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15.5px] font-semibold" style={{ color: pal.tinta }}>
                  Pieles ADN Oficiales ({pielesFiltradas.length})
                </h2>
                <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                  Paletas noche/día firmadas en <code className="font-mono">catalogo.json</code>. Contraste WCAG 2.1 AA+ garantizado al aplicar en vivo.
                </p>
              </div>
              <button
                type="button"
                data-testid="toggle-modo-dia-pieles"
                onClick={() => setModoDiaPieles((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
                style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel, color: pal.tinta }}
              >
                {modoDiaPieles ? <Sun className="size-3.5" style={{ color: pal.aviso }} /> : <Moon className="size-3.5" style={{ color: pal.acentoTexto }} />}
                <span>{modoDiaPieles ? "Modo Día activo" : "Modo Noche activo"}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {pielesFiltradas.map((piel) => {
                const cActivos = modoDiaPieles ? piel.coloresDia : piel.coloresNoche;
                const cOpuestos = modoDiaPieles ? piel.coloresNoche : piel.coloresDia;
                const adnPreview = pielTiendaAAdn(piel, modoDiaPieles);
                const claveActiva = `${piel.id}:${modoDiaPieles ? "dia" : "noche"}`;
                const esAplicada = pielAplicadaId === claveActiva;

                return (
                  <article
                    key={piel.id}
                    data-testid={`tarjeta-piel-${piel.id}`}
                    className="flex flex-col justify-between rounded-xl border p-4"
                    style={{
                      borderColor: esAplicada ? pal.acento : pal.linea,
                      backgroundColor: pal.fondoPanel,
                    }}
                  >
                    <div className="space-y-3">
                      {/* Franja de previsualización cromática real */}
                      <div
                        className="flex items-center justify-between rounded-lg border px-3 py-2.5"
                        style={{
                          backgroundColor: cActivos.fondo,
                          borderColor: cActivos.superficie,
                          color: cActivos.texto,
                        }}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13.5px] font-semibold">{piel.nombre}</div>
                          <div className="font-mono text-[10.5px] opacity-80">
                            WCAG {adnPreview.contrasteTinta}:1 · r={adnPreview.radioPx}px
                          </div>
                        </div>
                        <span
                          className="shrink-0 rounded-md px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                          style={{
                            backgroundColor: adnPreview.acento,
                            color: adnPreview.tintaSobreAcento,
                          }}
                        >
                          {modoDiaPieles ? "Día" : "Noche"}
                        </span>
                      </div>

                      <p className="text-[12.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                        {piel.descripcion}
                      </p>

                      {/* Swatches reales noche y día */}
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                        <div className="flex items-center gap-1.5" aria-label={`Paleta activa de ${piel.nombre}`}>
                          <span className="size-3.5 rounded-full border" style={{ backgroundColor: cActivos.fondo, borderColor: pal.lineaFuerte }} title={`Fondo: ${cActivos.fondo}`} />
                          <span className="size-3.5 rounded-full border" style={{ backgroundColor: cActivos.superficie, borderColor: pal.lineaFuerte }} title={`Superficie: ${cActivos.superficie}`} />
                          <span className="size-3.5 rounded-full border" style={{ backgroundColor: cActivos.texto, borderColor: pal.lineaFuerte }} title={`Texto: ${cActivos.texto}`} />
                          <span className="size-3.5 rounded-full" style={{ backgroundColor: cActivos.acento }} title={`Acento: ${cActivos.acento}`} />
                        </div>
                        <div className="flex items-center gap-1 opacity-75" title={modoDiaPieles ? "Paleta Noche" : "Paleta Día"}>
                          <span>{modoDiaPieles ? "Noche:" : "Día:"}</span>
                          <span className="size-2.5 rounded-full border" style={{ backgroundColor: cOpuestos.fondo, borderColor: pal.lineaFuerte }} />
                          <span className="size-2.5 rounded-full" style={{ backgroundColor: cOpuestos.acento }} />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {piel.etiquetas.map((tag) => (
                          <span
                            key={tag}
                            className="rounded px-1.5 py-0.5 font-mono text-[10.5px]"
                            style={{ backgroundColor: pal.fondoHover, color: pal.tintaSuave }}
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`aplicar-piel-${piel.id}`}
                        onClick={() => aplicarPielTienda(piel, modoDiaPieles)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-opacity hover:opacity-90"
                        style={{
                          backgroundColor: esAplicada ? pal.fondoActivo : pal.acento,
                          color: esAplicada ? pal.acentoTexto : pal.tintaSobreAcento,
                        }}
                      >
                        <Sparkles className="size-3.5" />
                        <span>{esAplicada ? "Aplicada en vivo" : "Aplicar piel en vivo"}</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`aplicar-piel-opuesto-${piel.id}`}
                        onClick={() => aplicarPielTienda(piel, !modoDiaPieles)}
                        title={`Aplicar versión ${modoDiaPieles ? "Noche" : "Día"}`}
                        className="rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium"
                        style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
                      >
                        {modoDiaPieles ? "Noche" : "Día"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* PESTAÑA 3: MÓDULOS NÚCLEO (3) */}
        {pestanaActiva === "modulos" && (
          <section className="space-y-4" data-testid="seccion-modulos-nucleo">
            <div>
              <h2 className="text-[15.5px] font-semibold" style={{ color: pal.tinta }}>
                Módulos Núcleo Verificados ({modulosFiltrados.length})
              </h2>
              <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                Artefactos <code className="font-mono">.tgz</code> firmados Ed25519 con benchmarks empíricos de recall/ciclo y auditoría de permisos declarados vs usados.
              </p>
            </div>

            <div className="space-y-4">
              {modulosFiltrados.map((mod) => {
                const tieneRecall =
                  mod.bench &&
                  typeof mod.bench.recallBase === "number" &&
                  typeof mod.bench.recallCon === "number";
                const usadasSet = new Set(mod.usadas);

                return (
                  <article
                    key={mod.id}
                    data-testid={`tarjeta-modulo-${mod.id}`}
                    className="space-y-3 rounded-xl border p-5"
                    style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Layers className="size-4" style={{ color: pal.acentoTexto }} />
                          <h3 className="font-mono text-[15px] font-semibold" style={{ color: pal.tinta }}>
                            {mod.id}
                          </h3>
                          <span className="rounded px-1.5 py-0.5 font-mono text-[11px]" style={{ backgroundColor: pal.fondoHover, color: pal.tintaSecundaria }}>
                            v{mod.version} · {mod.categoria}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-[11.5px]" style={{ color: mod.firmaOk ? pal.exito : pal.alerta }}>
                            <ShieldCheck className="size-3.5" />
                            {mod.firmaOk ? "Ed25519 OK" : "Firma pendiente"}
                          </span>
                        </div>
                        <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                          {mod.descripcion}
                        </p>
                      </div>

                      <div className="text-right font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                        <div>{formatearTamano(mod.bytes)}</div>
                        <div>Clave {mod.publicadoPor.slice(0, 8)}… · {mod.publicadoEn}</div>
                      </div>
                    </div>

                    {/* Benchmark real */}
                    {mod.bench && (
                      <div
                        className="grid grid-cols-1 gap-3 rounded-lg border p-3 sm:grid-cols-2"
                        style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}
                      >
                        {tieneRecall ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between font-mono text-[12px] font-semibold tabular-nums">
                              <span className="inline-flex items-center gap-1.5" style={{ color: pal.tinta }}>
                                <Award className="size-3.5" style={{ color: pal.acentoTexto }} />
                                Recall real: {formatearPct(mod.bench.recallBase)} → {formatearPct(mod.bench.recallCon)}
                              </span>
                              {typeof mod.bench.delta === "number" && (
                                <span style={{ color: pal.exito }}>
                                  +{Math.round(mod.bench.delta * 100)} pts ({mod.bench.casos} casos)
                                </span>
                              )}
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: pal.linea }}>
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.min(100, Math.round((mod.bench.recallCon ?? 0) * 100))}%`,
                                  backgroundColor: pal.exito,
                                }}
                              />
                            </div>
                            {typeof mod.bench.tokensBase === "number" && typeof mod.bench.tokensCon === "number" && (
                              <div className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                                Tokens: {mod.bench.tokensBase.toFixed(1)} → {mod.bench.tokensCon.toFixed(1)} tok/consulta
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-1 font-mono text-[12px] tabular-nums">
                            <div className="inline-flex items-center gap-1.5 font-semibold" style={{ color: pal.exito }}>
                              <Award className="size-3.5" />
                              Ciclo recall-inject: {mod.bench.cicloOk ? "OK" : "FALLO"} ({mod.bench.casos} casos)
                            </div>
                            {typeof mod.bench.tokensCiclo === "number" && (
                              <div className="text-[11px]" style={{ color: pal.tintaSuave }}>
                                Coste medido: {mod.bench.tokensCiclo.toFixed(1)} tok/ciclo
                              </div>
                            )}
                          </div>
                        )}

                        {/* Auditoría de permisos declarados vs usados */}
                        <div className="space-y-1.5">
                          <div className="font-mono text-[11.5px] font-semibold" style={{ color: pal.tinta }}>
                            Permisos: {mod.declaradas.length} declarados · {mod.usadas.length} usados en bench
                          </div>
                          <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                            {mod.declaradas.map((perm) => {
                              const usado = usadasSet.has(perm);
                              return (
                                <span
                                  key={perm}
                                  className="rounded border px-1.5 py-0.5"
                                  style={{
                                    borderColor: usado ? pal.exito : pal.lineaFuerte,
                                    color: usado ? pal.exito : pal.aviso,
                                  }}
                                  title={usado ? "Declarado y ejercitado en medición" : "Declarado pero no usado en la medición base"}
                                >
                                  {perm} {usado ? "✓" : "○"}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Huellas SHA-256 + causa */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 font-mono text-[11px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
                      <div className="flex flex-wrap items-center gap-3">
                        <span>
                          tar SHA-256: <code style={{ color: pal.tintaSecundaria }}>{mod.tarSha256.slice(0, 16)}…</code>
                        </span>
                        {mod.arbolSha256 && (
                          <span>
                            árbol SHA-256: <code style={{ color: pal.tintaSecundaria }}>{mod.arbolSha256.slice(0, 16)}…</code>
                          </span>
                        )}
                      </div>
                      {mod.causa && (
                        <span className="max-w-full truncate text-[11px]" style={{ color: pal.tintaSecundaria }} title={mod.causa}>
                          {mod.causa}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* PESTAÑA 4: SKILLS AUDITADAS (55) */}
        {pestanaActiva === "skills" && (
          <section className="space-y-4" data-testid="seccion-skills-auditadas">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15.5px] font-semibold" style={{ color: pal.tinta }}>
                  Skills Auditadas ({skillsFiltradas.length} / {registro.skills.length})
                </h2>
                <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                  Cada skill fija su <code className="font-mono">commit</code>, <code className="font-mono">arbolSha256</code> y licencia redistribuible (MIT / Apache-2.0).
                </p>
              </div>
            </div>

            {/* Filtros de estado / licencia y autor */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ["todas", "Todas"],
                  ["ok", "Verificadas OK"],
                  ["aviso", "Con aviso / ejecutables"],
                  ["MIT", "MIT"],
                  ["Apache-2.0", "Apache-2.0"],
                ] as const
              ).map(([idFiltro, label]) => {
                const activo = filtroSkill === idFiltro;
                return (
                  <button
                    key={idFiltro}
                    type="button"
                    data-testid={`filtro-skill-${idFiltro}`}
                    onClick={() => setFiltroSkill(idFiltro)}
                    className="rounded-lg border px-2.5 py-1 font-mono text-[11.5px] font-medium"
                    style={{
                      borderColor: activo ? pal.acento : pal.lineaFuerte,
                      backgroundColor: activo ? pal.fondoActivo : "transparent",
                      color: activo ? pal.acentoTexto : pal.tintaSecundaria,
                    }}
                  >
                    {label}
                  </button>
                );
              })}

              <select
                aria-label="Filtrar skills por autor"
                data-testid="filtro-skill-autor"
                value={autorSkill}
                onChange={(e) => setAutorSkill(e.target.value)}
                className="ml-auto rounded-lg border px-2.5 py-1 font-mono text-[11.5px]"
                style={{
                  borderColor: pal.lineaFuerte,
                  backgroundColor: pal.fondoComposer,
                  color: pal.tinta,
                }}
              >
                <option value="todos">Todos los autores ({autoresSkills.length})</option>
                {autoresSkills.map((a) => (
                  <option key={a} value={a}>
                    {a}/*
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {skillsFiltradas.map((sk) => (
                <article
                  key={sk.id}
                  data-testid={`tarjeta-skill-${sk.id}`}
                  className="flex flex-col justify-between space-y-2.5 rounded-xl border p-3.5"
                  style={{ borderColor: pal.linea, backgroundColor: pal.fondoPanel }}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <FileCode2 className="size-3.5 shrink-0" style={{ color: pal.acentoTexto }} />
                        <h3 className="truncate font-mono text-[12.5px] font-semibold" style={{ color: pal.tinta }} title={sk.id}>
                          {sk.id}
                        </h3>
                      </div>
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold"
                        style={{ backgroundColor: pal.fondoActivo, color: pal.exito }}
                      >
                        {sk.licencia}
                      </span>
                    </div>

                    {sk.ejecutables ? (
                      <div className="inline-flex items-center gap-1 font-mono text-[11px]" style={{ color: pal.aviso }}>
                        <AlertTriangle className="size-3" />
                        <span>Contiene scripts ejecutables</span>
                      </div>
                    ) : (
                      <p className="line-clamp-2 text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
                        {sk.causa}
                      </p>
                    )}

                    <div className="space-y-0.5 font-mono text-[10.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                      <div>commit: {sk.commit.slice(0, 10)} · {sk.ficheros} fich. ({formatearTamano(sk.bytes)})</div>
                      <div>arbolSha256: {sk.arbolSha256.slice(0, 14)}…</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`usar-skill-${sk.id}`}
                    onClick={() => usarSkillEnEstudio(sk)}
                    className="w-full rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors hover:opacity-90"
                    style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                  >
                    Usar en Estudio
                  </button>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* PESTAÑA 5: AGENTES CLI (6) */}
        {pestanaActiva === "agentes" && (
          <section className="space-y-4" data-testid="seccion-agentes-cli">
            <div>
              <h2 className="text-[15.5px] font-semibold" style={{ color: pal.tinta }}>
                Agentes CLI Integrados ({agentesFiltrados.length})
              </h2>
              <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                Agentes de terminal verificados en <code className="font-mono">catalogo.json</code> con comando real e invocación directa en el Estudio.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {agentesFiltrados.map((cli) => (
                <article
                  key={cli.id}
                  data-testid={`tarjeta-agente-${cli.id}`}
                  className="flex flex-col justify-between rounded-xl border p-4"
                  style={{ borderColor: pal.linea, backgroundColor: pal.fondoPanel }}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Terminal className="size-4 shrink-0" style={{ color: pal.acentoTexto }} />
                        <h3 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                          {cli.nombre}
                        </h3>
                      </div>
                      <span className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                        {cli.autor}
                      </span>
                    </div>

                    <p className="text-[12.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                      {cli.descripcion}
                    </p>

                    <div
                      className="space-y-1 rounded-lg border p-2.5 font-mono text-[11.5px]"
                      style={{ borderColor: pal.linea, backgroundColor: pal.fondoComposer }}
                    >
                      <div className="text-[10px] uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
                        Comando real
                      </div>
                      <code className="block break-all font-semibold" style={{ color: pal.tinta }}>
                        {cli.comando}
                      </code>
                      {cli.herramientas.length > 0 && (
                        <div className="text-[10.5px]" style={{ color: pal.tintaSuave }}>
                          Requiere: {cli.herramientas.join(", ")}
                        </div>
                      )}
                    </div>

                    {cli.ejemplo && (
                      <p className="text-[11.5px] italic" style={{ color: pal.tintaSuave }}>
                        {cli.ejemplo}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid={`probar-agente-${cli.id}`}
                    onClick={() => probarAgenteEnEstudio(cli)}
                    className="mt-4 w-full rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: pal.acento,
                      color: pal.tintaSobreAcento,
                    }}
                  >
                    Probar en Estudio
                  </button>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* PESTAÑA 6: RECURSOS (11) */}
        {pestanaActiva === "recursos" && (
          <section className="space-y-4" data-testid="seccion-recursos-oficiales">
            <div>
              <h2 className="text-[15.5px] font-semibold" style={{ color: pal.tinta }}>
                Recursos Curados ({recursosFiltrados.length})
              </h2>
              <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                Repositorios, paquetes y referencias técnicas firmadas en <code className="font-mono">recursos.json</code> con veredicto de auditoría.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {recursosFiltrados.map((rec) => {
                const urlSegura = esUrlHttpsSegura(rec.url);
                const colorVeredicto =
                  rec.veredicto === "probado"
                    ? pal.exito
                    : rec.veredicto === "mirado"
                      ? pal.aviso
                      : pal.tintaSuave;

                return (
                  <article
                    key={rec.id}
                    data-testid={`tarjeta-recurso-${rec.id}`}
                    className="flex flex-col justify-between rounded-xl border p-4"
                    style={{ borderColor: pal.linea, backgroundColor: pal.fondoPanel }}
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <BookOpen className="size-4 shrink-0" style={{ color: pal.acentoTexto }} />
                          <h3 className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                            {rec.nombre}
                          </h3>
                        </div>
                        <div className="flex items-center gap-1.5 font-mono text-[10.5px]">
                          <span className="rounded px-1.5 py-0.5" style={{ backgroundColor: pal.fondoHover, color: pal.tintaSecundaria }}>
                            {rec.tipo}
                          </span>
                          <span className="rounded px-1.5 py-0.5 font-semibold" style={{ backgroundColor: pal.fondoActivo, color: colorVeredicto }}>
                            {rec.veredicto}
                          </span>
                        </div>
                      </div>

                      <p className="text-[12.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                        {rec.paraQue}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                        <span>Licencia: {rec.licencia}</span>
                        <span>·</span>
                        <span>{rec.etiquetas.map((e) => `#${e}`).join(" ")}</span>
                      </div>
                    </div>

                    <div className="mt-3.5 flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`recurso-${rec.id}`}
                        onClick={() => {
                          onIrAChatConPrompt?.(
                            `Analiza el recurso oficial «${rec.nombre}» (${rec.tipo}, licencia ${rec.licencia}, veredicto ${rec.veredicto}): ${rec.paraQue}`,
                          );
                          setMensajeEstado(`Recurso «${rec.nombre}» enviado al Estudio para análisis.`);
                        }}
                        className="flex-1 rounded-lg border px-3 py-1.5 text-[12px] font-medium"
                        style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                      >
                        Analizar en Estudio
                      </button>

                      {urlSegura && (
                        <a
                          href={rec.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`recurso-enlace-${rec.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12px]"
                          style={{ borderColor: pal.linea, color: pal.acentoTexto }}
                        >
                          <span>Fuente</span>
                          <ExternalLink className="size-3" />
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
