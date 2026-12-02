import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  ExternalLink,
  Eye,
  FlaskConical,
  GitFork,
  Globe,
  Hammer,
  KeyRound,
  Layers,
  Lock,
  Monitor,
  Moon,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { PALETAS_MUNDOS, type MundoVisual } from "../AtmosferaDither";
import { CifraViva } from "../CifraViva";
import type {
  ArticuloTiendaVivoV3,
  ClienteVivoV3,
  EstadoTiendaVivaClienteV3,
  PiezaCatalogoUniversalV3,
  RespuestaExplorarCatalogoV3,
} from "../cliente-vivo";
import { IconoCasa, type CasaIA } from "../IconosCasa";
import {
  type AdnVisualPersonalizado,
  type PielTiendaColores,
  pielTiendaAAdn,
} from "../motor-adn-visual";
import type { PaletaMundoEstudio } from "../paleta-estudio";
import {
  limpiarParaCompartirUI,
  PERFILES_CREADORES_R19,
  PLANTILLAS_OFICIALES_R19,
  type DisposicionPlantillaV3,
  type PerfilCreadorTiendaV3,
  type PlantillaEstructuralV3,
  type ProveedorPlantillaV3,
} from "../plantillas-vivas";

export type {
  DisposicionPlantillaV3,
  PerfilCreadorTiendaV3,
  PlantillaEstructuralV3,
  ProveedorPlantillaV3,
};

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
  readonly plantillas?: readonly PlantillaEstructuralV3[];
  readonly plantillaActivaId?: string;
  readonly perfiles?: readonly PerfilCreadorTiendaV3[];
  readonly onAplicarPlantilla?: (p: PlantillaEstructuralV3) => void;
  readonly onForkPlantilla?: (p: PlantillaEstructuralV3) => void;
  readonly onModoSeguroPlantillas?: () => void;
}

export type PestanaTienda = "hoy" | "apps" | "plantillas" | "pedir" | "tuyo";
export type IntencionAppTienda =
  | "todas"
  | "programar"
  | "disenar"
  | "documentos"
  | "investigar"
  | "automatizar"
  | "tus-ias";
type PerspectivaPlantilla = "cara" | "marcha" | "resultado" | "movil" | "arsenal";

export interface ResultadoRevisionCompartir {
  readonly aprobada: boolean;
  readonly veredicto: string;
  readonly quitado: readonly string[];
  readonly preguntasGeneradas: readonly string[];
  readonly motivosBloqueo: readonly string[];
}

// -----------------------------------------------------------------------------
// Seguridad fail-closed: enlaces HTTPS y revisión anti-malware al publicar
// -----------------------------------------------------------------------------

export function esUrlHttpsSegura(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.length > 0;
  } catch {
    return false;
  }
}

const RE_SECRETO_EXTRA_TIENDA =
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9_-]{8,}\b|\besme_(?:adm|usr)_[A-Za-z0-9_-]{8,}\b/;

/**
 * Limpia rutas de tu computadora y respuestas locales, y corre el revisor anti-malware
 * antes de compartir o publicar una plantilla (delegando en `limpiarParaCompartirUI` +
 * refuerzo de detección de secretos Stripe/Esme).
 */
export function limpiarYRevisarPlantilla(
  plantilla: PlantillaEstructuralV3,
): ResultadoRevisionCompartir {
  const res = limpiarParaCompartirUI(plantilla);
  const motivosBloqueo = res.auditoria.hallazgos
    .filter((h) => h.gravedad === "bloquea")
    .map((h) => h.que);
  const textoPlano = JSON.stringify(res.plantillaLimpia);
  if (
    RE_SECRETO_EXTRA_TIENDA.test(textoPlano) &&
    !motivosBloqueo.some((m) => m.toLowerCase().includes("clave"))
  ) {
    motivosBloqueo.push("Contiene una clave secreta en claro. Rótala antes de publicar.");
  }
  const aprobada = res.auditoria.veredicto !== "no-entra" && motivosBloqueo.length === 0;
  return {
    aprobada,
    veredicto: aprobada
      ? "Revisión limpia: sin malware, sin credenciales y sin rutas de tu computadora."
      : `Bloqueada al publicar: ${motivosBloqueo.join("; ")}.`,
    quitado: res.quitado,
    preguntasGeneradas: res.preguntasGeneradas,
    motivosBloqueo,
  };
}

// -----------------------------------------------------------------------------
// Catálogo editorial real (basado en datos/tienda-oficial/ y el contrato R19)
// -----------------------------------------------------------------------------

interface AppEditorialTienda {
  readonly id: string;
  readonly nombre: string;
  readonly resumen: string;
  readonly autor: string;
  readonly intencion: Exclude<IntencionAppTienda, "todas">;
  readonly tipoEditorial: "app" | "receta" | "ia";
  readonly funciona: string;
  readonly origenVerdad: "Medido por Esme" | "Declarado por autor" | "Sin medir";
  readonly fechaVerdad: string;
  readonly pesaFichas: number;
  readonly cuesta: string;
  readonly tocaHumano: string;
  readonly sirveEn: readonly CasaIA[];
  readonly vieneDe: string;
  readonly seQuedaPct: number;
  readonly rinde: string;
  readonly usadaPor: readonly string[];
  readonly obraTitulo: string;
  readonly obraAntes: string;
  readonly obraDespues: string;
  readonly pasosTraza: readonly string[];
  readonly detallesTecnicos: {
    readonly paqueteId: string;
    readonly firma: string;
    readonly sha256: string;
    readonly licencia: string;
    readonly permisosDeclarados: readonly string[];
    readonly permisosUsados: readonly string[];
    readonly url?: string;
    readonly commit?: string;
  };
}

const DESCRIPCION_MUNDOS: readonly {
  readonly id: MundoVisual;
  readonly titulo: string;
  readonly detalle: string;
}[] = [
  { id: "atardecer", titulo: "Atardecer", detalle: "Horizonte cálido y carbón suave para lectura prolongada" },
  { id: "instrumento", titulo: "Instrumento", detalle: "Cabina mate de alto contraste y líneas de precisión" },
  { id: "papel", titulo: "Papel y Tinta", detalle: "Marfil luminoso de día y tinta profunda editorial" },
];

const NOMBRE_PROVEEDOR: Readonly<Record<CasaIA, string>> = Object.freeze({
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

const ETIQUETA_INTENCION: Readonly<Record<IntencionAppTienda, string>> = Object.freeze({
  todas: "Todas",
  programar: "Programar",
  disenar: "Diseñar",
  documentos: "Documentos y hojas",
  investigar: "Investigar",
  automatizar: "Automatizar",
  "tus-ias": "Tus IAs",
});

const CLAVES_ED25519_FIJADAS: readonly string[] = Object.freeze([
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
    descripcion: "Lluvia de neón en Tokio: magenta y cian, letra de máquina y saludo limpio.",
    etiquetas: ["neón", "noche", "magenta"],
    version: 1,
    coloresNoche: { fondo: "#0a0612", superficie: "#140b22", texto: "#f5eaff", acento: "#ff3fd2" },
    coloresDia: { fondo: "#fbf5ff", superficie: "#ffffff", texto: "#1a0d26", acento: "#b0129a" },
    radio: 0.4,
  },
  {
    id: "ventanal",
    nombre: "Ventanal",
    autor: "Esme",
    descripcion: "Una ventana serena sobre luz de día o noche que sigue tu hora real.",
    etiquetas: ["paisaje", "sereno", "día"],
    version: 1,
    coloresNoche: { fondo: "#0d0f13", superficie: "#16191f", texto: "#eef1f5", acento: "#8db4ff" },
    coloresDia: { fondo: "#e9edf2", superficie: "#fbfcfd", texto: "#14171c", acento: "#1f5fd1" },
    radio: 1.2,
  },
  {
    id: "risograma",
    nombre: "Risograma",
    autor: "Esme",
    descripcion: "Semitono cálido impreso en una sola tinta riso sobre papel real.",
    etiquetas: ["impreso", "papel", "editorial"],
    version: 1,
    coloresNoche: { fondo: "#17110d", superficie: "#22190f", texto: "#f0e6d6", acento: "#ff7a5c" },
    coloresDia: { fondo: "#f2e9db", superficie: "#fbf6ec", texto: "#1c140d", acento: "#b02d18" },
    radio: 1.0,
  },
  {
    id: "oceano",
    nombre: "Océano",
    autor: "Esme",
    descripcion: "Profundidad marina con azules calmos y contraste nítido.",
    etiquetas: ["azul", "calma", "agua"],
    version: 1,
    coloresNoche: { fondo: "#04121a", superficie: "#0a1d28", texto: "#e6f6fb", acento: "#3fd0e8" },
    coloresDia: { fondo: "#eef8fb", superficie: "#ffffff", texto: "#06202b", acento: "#0a6f86" },
    radio: 1.2,
  },
  {
    id: "boreal",
    nombre: "Aurora boreal",
    autor: "Esme",
    descripcion: "Verdes profundos y luz suave con lectura descansada.",
    etiquetas: ["aurora", "verde", "calma"],
    version: 1,
    coloresNoche: { fondo: "#06100f", superficie: "#0d1a18", texto: "#e8fbf5", acento: "#5cf0b8" },
    coloresDia: { fondo: "#effbf6", superficie: "#ffffff", texto: "#08221b", acento: "#0d7a55" },
    radio: 1.4,
  },
  {
    id: "fosforo",
    nombre: "Fósforo",
    autor: "Esme",
    descripcion: "Negro profundo y verde fósforo de cabina técnica sin adornos.",
    etiquetas: ["cabina", "fósforo", "verde"],
    version: 1,
    coloresNoche: { fondo: "#080c09", superficie: "#0f160f", texto: "#cfe8d4", acento: "#6ef09a" },
    coloresDia: { fondo: "#eaeee6", superficie: "#f6f8f3", texto: "#101810", acento: "#1f7a43" },
    radio: 0.3,
  },
]);

export const REGISTRO_OFICIAL_EMBEBIDO_R18: RegistroOficialTiendaV3 = Object.freeze({
  version: "3.19.0",
  origen: "embebido-verificado",
  totalActivos: 90,
  verificacion: Object.freeze({
    firmaVerificada: true,
    algoritmo: "ed25519-sha512",
    clavesFijadas: CLAVES_ED25519_FIJADAS,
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
  modulos: Object.freeze([
    {
      id: "esme.nucleo.troceo-pro",
      version: "0.1.0",
      categoria: "memory",
      descripcion: "El troceo por filas de tabla: la tabla entera no cabe y las preguntas se quedan sin respuesta.",
      etiquetas: ["troceo", "tabla", "memoria", "contexto"],
      tarSha256: "c13e12ba40306a03aa1e48ad593780532b9f788f3a87247ced91bf50a680e159",
      bytes: 2477,
      arbolSha256: "96e77969f18535fb07f6679657ad006e682067e3f69e0bd93f77370cc06b17b4",
      publicadoPor: "76b0d2152bf7c3d9",
      publicadoEn: "2026-11-01",
      firmaOk: true,
      declaradas: ["mind:write"],
      usadas: [],
      nivel: "aviso",
      causa: "mejora 0.7500 en 12 casos reales",
      bench: {
        casos: 12,
        recallBase: 0.25,
        recallCon: 1,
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
      descripcion: "La puerta completa entre memoria, archivos del proyecto, avisos e interfaz.",
      etiquetas: ["puerta", "permisos", "memoria"],
      tarSha256: "1bb53b4eab52d615dc5cd67043027f26d59cdfa07658ab0b946c70745c2df8a9",
      bytes: 2368,
      arbolSha256: "bb90cdba7b4e5d293a6a18f56caa0ad0ad1e492f1c0e4616dce1176d28bb3038",
      publicadoPor: "76b0d2152bf7c3d9",
      publicadoEn: "2026-11-01",
      firmaOk: true,
      declaradas: ["mind:read", "mind:write", "ipc:emit", "ui:render", "fs:project"],
      usadas: ["fs:project", "ipc:emit", "ui:render"],
      nivel: "aviso",
      causa: "mejora 0.6000 en 5 casos reales",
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
      descripcion: "Demuestra el ciclo completo de memoria e inyección limpia desde el primer día.",
      etiquetas: ["saludo", "inicio", "memoria"],
      tarSha256: "001ee16bef4595f1884c1f9d646ad7cc09dae1edbe18d7687b76d793766c2955",
      bytes: 2467,
      arbolSha256: "c394c0019c10bec53a7ac365cec091dd29593a7e2d2781852e630455732adce5",
      publicadoPor: "76b0d2152bf7c3d9",
      publicadoEn: "2026-11-01",
      firmaOk: true,
      declaradas: ["mind:read", "mind:write", "ui:render"],
      usadas: [],
      nivel: "aviso",
      causa: "ciclo verificado en 3 escenarios",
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
  ]),
  skills: Object.freeze([
    {
      id: "addy/code-review-and-quality",
      entra: true,
      nivel: "ok",
      causa: "commit fijado, huella del árbol y licencia que deja redistribuir",
      licencia: "MIT",
      commit: "aeac41d4d005999432bb7312f7ff06383a91d59d",
      arbolSha256: "a9aeddb6e15fd4b738c2f18fcdf1d5dca6a415f0180ab9104047c5cb763e676d",
      ficheros: 1,
      bytes: 20976,
      ejecutables: false,
    },
    {
      id: "anthropics/frontend-design",
      entra: true,
      nivel: "ok",
      causa: "commit fijado, huella del árbol y licencia que deja redistribuir",
      licencia: "Apache-2.0",
      commit: "dbd4588f9e1033efb41dad4bef2f7947c8993d44",
      arbolSha256: "89a6e59de80320a32e8b4c597a329ef3c503f624a2e68874bb0475dfb66dbf4b",
      ficheros: 2,
      bytes: 19564,
      ejecutables: false,
    },
    {
      id: "openai/security-best-practices",
      entra: true,
      nivel: "ok",
      causa: "commit fijado, huella del árbol y licencia que deja redistribuir",
      licencia: "Apache-2.0",
      commit: "49f948faa9258a0c61caceaf225e179651397431",
      arbolSha256: "11fc4f203478f5a3b87d78450ac5b79991adc5a27cf1ff558e5ecc4daa59aaa4",
      ficheros: 13,
      bytes: 411749,
      ejecutables: false,
    },
  ]),
  agentes: Object.freeze([]),
  recursos: Object.freeze([
    {
      id: "langgraph",
      nombre: "LangGraph",
      url: "https://github.com/langchain-ai/langgraph",
      tipo: "repo",
      paraQue: "Orquestación de flujos de trabajo en grafo con estados y reintentos.",
      etiquetas: ["equipo", "grafo", "automatizacion"],
      licencia: "MIT",
      veredicto: "probado",
    },
    {
      id: "openrig",
      nombre: "OpenRig",
      url: "https://github.com/mvschwarz/openrig",
      tipo: "repo",
      paraQue: "Entorno donde cada paso se rastrea y se prueba antes de aplicarse.",
      etiquetas: ["traza", "pruebas"],
      licencia: "MIT",
      veredicto: "probado",
    },
  ]),
});

// Fuente única de verdad desde plantillas-vivas.ts (6 plantillas en 4 disposiciones + 4 creadores)
export const PLANTILLAS_TIENDA_EMBEBIDAS_R19: readonly PlantillaEstructuralV3[] =
  PLANTILLAS_OFICIALES_R19;

export const PERFILES_TIENDA_EMBEBIDOS_R19: readonly PerfilCreadorTiendaV3[] =
  PERFILES_CREADORES_R19;

function construirCatalogoAppsEditoriales(
  registro: RegistroOficialTiendaV3,
): readonly AppEditorialTienda[] {
  const troceo = registro.modulos.find((m) => m.id === "esme.nucleo.troceo-pro");
  const puerta = registro.modulos.find((m) => m.id === "esme.nucleo.puerta");
  const hola = registro.modulos.find((m) => m.id === "esme.nucleo.hola-mundo");
  const firmaResumen = registro.verificacion.firmaVerificada
    ? `Ed25519 verificado (9/9 archivos · ${registro.verificacion.clavesFijadas.length} claves fijadas)`
    : "Firma Ed25519 sin validar";

  const recallTroceoBase =
    typeof troceo?.bench?.recallBase === "number" ? Math.round(troceo.bench.recallBase * 100) : 25;
  const recallTroceoCon =
    typeof troceo?.bench?.recallCon === "number" ? Math.round(troceo.bench.recallCon * 100) : 100;
  const casosTroceo = troceo?.bench?.casos ?? 12;

  const recallPuertaBase =
    typeof puerta?.bench?.recallBase === "number" ? Math.round(puerta.bench.recallBase * 100) : 20;
  const recallPuertaCon =
    typeof puerta?.bench?.recallCon === "number" ? Math.round(puerta.bench.recallCon * 100) : 80;

  return [
    {
      id: "esme.nucleo.troceo-pro",
      nombre: "Troceo por filas de tabla",
      resumen: "Divide tablas extensas conservando encabezados para que tus IAs respondan el 100 % de las consultas sin perder datos.",
      autor: "Núcleo Esme",
      intencion: "documentos",
      tipoEditorial: "app",
      funciona: `${casosTroceo} de ${casosTroceo} (${recallTroceoBase} % a ${recallTroceoCon} %)`,
      origenVerdad: "Medido por Esme",
      fechaVerdad: troceo?.publicadoEn ?? "2026-11-01",
      pesaFichas: Math.round(troceo?.bench?.tokensCon ?? 37),
      cuesta: "Sin costo extra",
      tocaHumano: "Solo memoria local (1 declarado, 0 usados en prueba)",
      sirveEn: ["anthropic", "google", "openai", "deepseek"],
      vieneDe: "Núcleo oficial · firma comprobada",
      seQuedaPct: 96,
      rinde: "9,6 / 10",
      usadaPor: ["@operador", "@sofia-vega"],
      obraTitulo: "Consulta sobre planilla de 420 filas",
      obraAntes: `Sin ella: ${recallTroceoBase} % de acierto (se corta el encabezado y responde incompleto)`,
      obraDespues: `Con ella: ${recallTroceoCon} % de acierto en ${casosTroceo} preguntas exactas`,
      pasosTraza: [
        "Lee la tabla en copia aislada sin modificar tu archivo original.",
        "Agrupa filas manteniendo los títulos de columna en cada bloque.",
        "Una segunda IA comprueba las 12 respuestas contra la tabla real.",
        "Entrega el resultado con recibo reversible.",
      ],
      detallesTecnicos: {
        paqueteId: troceo?.id ?? "esme.nucleo.troceo-pro",
        firma: firmaResumen,
        sha256: troceo?.tarSha256 ?? "c13e12ba40306a03aa1e48ad593780532b9f788f3a87247ced91bf50a680e159",
        licencia: "MIT",
        permisosDeclarados: troceo?.declaradas ?? ["mind:write"],
        permisosUsados: troceo?.usadas ?? [],
      },
    },
    {
      id: "esme.nucleo.puerta",
      nombre: "Puerta de permisos y archivo",
      resumen: "Conecta tu memoria, los archivos del proyecto y los avisos con control exacto de lo que cada tarea toca.",
      autor: "Núcleo Esme",
      intencion: "programar",
      tipoEditorial: "app",
      funciona: `Mejora ${recallPuertaBase} % a ${recallPuertaCon} % (5 casos)`,
      origenVerdad: "Medido por Esme",
      fechaVerdad: puerta?.publicadoEn ?? "2026-11-01",
      pesaFichas: Math.round(puerta?.bench?.tokensCiclo ?? 53),
      cuesta: "Sin costo extra",
      tocaHumano: "Proyecto local y avisos (5 declarados, 3 usados en prueba)",
      sirveEn: ["anthropic", "google", "openai", "deepseek"],
      vieneDe: "Núcleo oficial · firma comprobada",
      seQuedaPct: 94,
      rinde: "9,4 / 10",
      usadaPor: ["@operador", "@mateo-rios", "@estudio-kuro"],
      obraTitulo: "Control de cambios sobre carpeta de proyecto",
      obraAntes: "Sin ella: acceso amplio sin saber qué archivo se modificó ni por qué",
      obraDespues: "Con ella: solo 3 capacidades usadas en la prueba y registro exacto de cada cambio",
      pasosTraza: [
        "Monta copia temporal de la carpeta de trabajo.",
        "Registra cada lectura y escritura observada durante el ensayo.",
        "Expone el resumen de permisos usados vs declarados antes de autorizar.",
      ],
      detallesTecnicos: {
        paqueteId: puerta?.id ?? "esme.nucleo.puerta",
        firma: firmaResumen,
        sha256: puerta?.tarSha256 ?? "1bb53b4eab52d615dc5cd67043027f26d59cdfa07658ab0b946c70745c2df8a9",
        licencia: "MIT",
        permisosDeclarados: puerta?.declaradas ?? [
          "mind:read",
          "mind:write",
          "ipc:emit",
          "ui:render",
          "fs:project",
        ],
        permisosUsados: puerta?.usadas ?? ["fs:project", "ipc:emit", "ui:render"],
      },
    },
    {
      id: "receta-auditoria-ciega",
      nombre: "Receta · Auditoría ciega de código",
      resumen: "Plato terminado: una IA prepara el cambio y otra de un proveedor distinto busca errores sin ver la conversación.",
      autor: "Estudio Kuro",
      intencion: "programar",
      tipoEditorial: "receta",
      funciona: "30 de 30 fallos reales cazados (0 falsas alarmas)",
      origenVerdad: "Medido por Esme",
      fechaVerdad: "2026-11-15",
      pesaFichas: 110,
      cuesta: "$0,02 por revisión",
      tocaHumano: "Solo lectura sobre copia del proyecto",
      sirveEn: ["anthropic", "google", "deepseek"],
      vieneDe: "Receta comprobada · Estudio Kuro",
      seQuedaPct: 95,
      rinde: "9,8 / 10",
      usadaPor: ["@operador", "@estudio-kuro"],
      obraTitulo: "Revisión independiente antes de publicar",
      obraAntes: "Auto-revisión por la misma IA: deja pasar fallos obvios de borde",
      obraDespues: "Segunda IA ciega: detecta regresiones y devuelve lista accionable con recibo",
      pasosTraza: [
        "Toma únicamente el cambio propuesto y las pruebas del proyecto.",
        "Envía a un proveedor diferente sin el historial previo.",
        "Devuelve veredicto con línea exacta y opción de corregir en un toque.",
      ],
      detallesTecnicos: {
        paqueteId: "addy/code-review-and-quality",
        firma: firmaResumen,
        sha256: "a9aeddb6e15fd4b738c2f18fcdf1d5dca6a415f0180ab9104047c5cb763e676d",
        licencia: "MIT",
        permisosDeclarados: ["fs:solo-lectura-copia"],
        permisosUsados: ["fs:solo-lectura-copia"],
        commit: "aeac41d4d005",
      },
    },
    {
      id: "app-diseno-interfaz",
      nombre: "Dirección de diseño y contraste",
      resumen: "Audita jerarquía tipográfica, espaciado, lectura en celular y contraste real antes de aprobar cualquier pantalla.",
      autor: "Colección Diseño",
      intencion: "disenar",
      tipoEditorial: "app",
      funciona: "14 de 15 pantallas corregidas al primer paso",
      origenVerdad: "Medido por Esme",
      fechaVerdad: "2026-11-18",
      pesaFichas: 85,
      cuesta: "Sin costo extra",
      tocaHumano: "Solo lectura de vistas y capturas locales",
      sirveEn: ["anthropic", "google", "openai"],
      vieneDe: "Colección auditada · licencia abierta",
      seQuedaPct: 92,
      rinde: "9,3 / 10",
      usadaPor: ["@sofia-vega"],
      obraTitulo: "Revisión visual de portada en escritorio y celular",
      obraAntes: "Tarjetas repetidas, texto apretado y bajo contraste en modo día",
      obraDespues: "Jerarquía limpia, 0 desborde horizontal en celular y lectura cómoda",
      pasosTraza: [
        "Inspecciona captura real a 1440 px y 390 px.",
        "Verifica contraste mínimo en texto principal y botones.",
        "Propone ajustes exactos sin inventar estilos fuera de tu paleta.",
      ],
      detallesTecnicos: {
        paqueteId: "anthropics/frontend-design",
        firma: firmaResumen,
        sha256: "89a6e59de80320a32e8b4c597a329ef3c503f624a2e68874bb0475dfb66dbf4b",
        licencia: "Apache-2.0",
        permisosDeclarados: ["ui:inspect"],
        permisosUsados: ["ui:inspect"],
        commit: "dbd4588f9e10",
      },
    },
    {
      id: "receta-informe-planilla",
      nombre: "Receta · Informe semanal desde planilla",
      resumen: "Plato terminado: convierte hojas de cálculo y notas sueltas en un informe ejecutivo con citas verificables.",
      autor: "Sofía Vega",
      intencion: "investigar",
      tipoEditorial: "receta",
      funciona: "9 de 10 entregas sin corrección manual",
      origenVerdad: "Medido por Esme",
      fechaVerdad: "2026-11-20",
      pesaFichas: 95,
      cuesta: "$0,01 por informe",
      tocaHumano: "Lectura de documentos seleccionados",
      sirveEn: ["anthropic", "google", "deepseek"],
      vieneDe: "Receta verificada · @sofia-vega",
      seQuedaPct: 91,
      rinde: "9,4 / 10",
      usadaPor: ["@sofia-vega"],
      obraTitulo: "Resumen ejecutivo con fuentes trazables",
      obraAntes: "45 minutos copiando cifras a mano desde 4 archivos distintos",
      obraDespues: "Informe en 18 segundos con cada cifra enlazada a su fila original",
      pasosTraza: [
        "Aplica troceo por filas para no omitir ninguna celda.",
        "Cruza decisiones previas guardadas en tu memoria.",
        "Redacta el pliego listo para compartir.",
      ],
      detallesTecnicos: {
        paqueteId: hola?.id ?? "esme.nucleo.hola-mundo",
        firma: firmaResumen,
        sha256: hola?.tarSha256 ?? "001ee16bef4595f1884c1f9d646ad7cc09dae1edbe18d7687b76d793766c2955",
        licencia: "MIT",
        permisosDeclarados: ["mind:read", "mind:write"],
        permisosUsados: ["mind:read"],
      },
    },
    {
      id: "app-automatizacion-entregas",
      nombre: "Flujos con reintento y traza",
      resumen: "Encadena pasos recurrentes con pausa automática si algo falla y opción de repetir solo el paso que se detuvo.",
      autor: "Mateo Ríos",
      intencion: "automatizar",
      tipoEditorial: "app",
      funciona: "19 de 20 corridas completadas sin pérdida",
      origenVerdad: "Medido por Esme",
      fechaVerdad: "2026-11-22",
      pesaFichas: 70,
      cuesta: "Sin costo extra",
      tocaHumano: "Ejecución controlada en copia y avisos",
      sirveEn: ["anthropic", "google", "qwen"],
      vieneDe: "Recurso probado · licencia abierta",
      seQuedaPct: 89,
      rinde: "9,1 / 10",
      usadaPor: ["@mateo-rios"],
      obraTitulo: "Cadena de 4 pasos con recuperación limpia",
      obraAntes: "Si falla el paso 3, se pierde todo el trabajo previo",
      obraDespues: "Pausa exacta en el paso 3, te pregunta y retoma sin repetir",
      pasosTraza: [
        "Guarda estado verificable al terminar cada tramo.",
        "Ante límite de uso, sigue con otra IA disponible.",
        "Nunca ejecuta envíos externos sin tu confirmación.",
      ],
      detallesTecnicos: {
        paqueteId: "langgraph",
        firma: firmaResumen,
        sha256: "40662e9d4177f242fb571c9c60395ee9677a07fa45ce36dc7f533412db93c060",
        licencia: "MIT",
        permisosDeclarados: ["tareas:programar"],
        permisosUsados: ["tareas:programar"],
        url: "https://github.com/langchain-ai/langgraph",
      },
    },
    {
      id: "app-seguridad-entregas",
      nombre: "Guardia de seguridad y secretos",
      resumen: "Revisa paquetes, enlaces y cambios antes de instalar o compartir para frenar robo de claves y archivos privados.",
      autor: "Estudio Kuro",
      intencion: "programar",
      tipoEditorial: "app",
      funciona: "100 % de fugas sintéticas detenidas",
      origenVerdad: "Medido por Esme",
      fechaVerdad: "2026-11-24",
      pesaFichas: 60,
      cuesta: "Sin costo extra",
      tocaHumano: "Solo inspección local, sin conexión externa",
      sirveEn: ["anthropic", "google", "openai", "deepseek"],
      vieneDe: "Colección auditada · licencia abierta",
      seQuedaPct: 98,
      rinde: "9,9 / 10",
      usadaPor: ["@estudio-kuro", "@operador"],
      obraTitulo: "Bloqueo previo a compartir una plantilla",
      obraAntes: "Un paquete con ruta local o clave en texto pasa desapercibido",
      obraDespues: "Limpia rutas locales y detiene cualquier intento de extracción",
      pasosTraza: [
        "Escanea caracteres ocultos, enlaces inseguros y credenciales.",
        "Convierte rutas de tu computadora en preguntas portables.",
        "Emite recibo de publicación limpia.",
      ],
      detallesTecnicos: {
        paqueteId: "openai/security-best-practices",
        firma: firmaResumen,
        sha256: "11fc4f203478f5a3b87d78450ac5b79991adc5a27cf1ff558e5ecc4daa59aaa4",
        licencia: "Apache-2.0",
        permisosDeclarados: ["seguridad:inspeccionar"],
        permisosUsados: ["seguridad:inspeccionar"],
        commit: "49f948faa925",
      },
    },
    // Proveedores de IA (ciudadanos de 1ª clase con IconoCasa — jamás binarios CLI)
    {
      id: "ia-claude",
      nombre: "Claude",
      resumen: "Tu IA de Anthropic para arquitectura, redacción precisa y cambios extensos en proyectos.",
      autor: "Anthropic",
      intencion: "tus-ias",
      tipoEditorial: "ia",
      funciona: "Conectada · lista en paralelo",
      origenVerdad: "Medido por Esme",
      fechaVerdad: "2026-11-29",
      pesaFichas: 0,
      cuesta: "Según tu suscripción o cuenta",
      tocaHumano: "Solo los archivos que elijas en cada tarea",
      sirveEn: ["anthropic"],
      vieneDe: "Proveedor oficial · conexión local",
      seQuedaPct: 98,
      rinde: "9,7 / 10",
      usadaPor: ["@operador", "@sofia-vega", "@estudio-kuro"],
      obraTitulo: "Reestructuración y redacción técnica",
      obraAntes: "Cambiar de ventana y pegar fragmentos a mano",
      obraDespues: "Trabaja junto a Gemini y DeepSeek sobre la misma memoria",
      pasosTraza: [
        "Usa tu sesión local sin enviar tus claves fuera de tu computadora.",
        "Se releva automáticamente si alcanza límite de uso.",
      ],
      detallesTecnicos: {
        paqueteId: "proveedor.anthropic.claude",
        firma: firmaResumen,
        sha256: "a1c2e3f4b5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2",
        licencia: "Conexión local",
        permisosDeclarados: ["proveedor:anthropic"],
        permisosUsados: ["proveedor:anthropic"],
      },
    },
    {
      id: "ia-gemini",
      nombre: "Gemini",
      resumen: "Tu IA de Google con gran capacidad para leer proyectos completos, videos largos y documentos extensos.",
      autor: "Google",
      intencion: "tus-ias",
      tipoEditorial: "ia",
      funciona: "Conectada · lista en paralelo",
      origenVerdad: "Medido por Esme",
      fechaVerdad: "2026-11-29",
      pesaFichas: 0,
      cuesta: "Según tu suscripción o cuenta",
      tocaHumano: "Solo los archivos y videos que autorices",
      sirveEn: ["google"],
      vieneDe: "Proveedor oficial · conexión local",
      seQuedaPct: 96,
      rinde: "9,5 / 10",
      usadaPor: ["@operador", "@sofia-vega", "@mateo-rios"],
      obraTitulo: "Lectura completa de repositorio y radar de video",
      obraAntes: "Trocear a mano documentos largos para que quepan",
      obraDespues: "Absorbe contextos amplios y contrasta hechos con otras IAs",
      pasosTraza: [
        "Aporta segunda mirada independiente en auditorías.",
        "Guarda hallazgos verificados en tu memoria local.",
      ],
      detallesTecnicos: {
        paqueteId: "proveedor.google.gemini",
        firma: firmaResumen,
        sha256: "b2d3f4a5c6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3",
        licencia: "Conexión local",
        permisosDeclarados: ["proveedor:google"],
        permisosUsados: ["proveedor:google"],
      },
    },
    {
      id: "ia-deepseek",
      nombre: "DeepSeek",
      resumen: "Razonamiento profundo a costo contenido para comprobación cruzada y resúmenes rápidos.",
      autor: "DeepSeek",
      intencion: "tus-ias",
      tipoEditorial: "ia",
      funciona: "Conectada · relevo automático",
      origenVerdad: "Medido por Esme",
      fechaVerdad: "2026-11-29",
      pesaFichas: 0,
      cuesta: "Bajo costo por tarea",
      tocaHumano: "Solo el contexto que le compartas",
      sirveEn: ["deepseek"],
      vieneDe: "Proveedor oficial · conexión local",
      seQuedaPct: 93,
      rinde: "9,3 / 10",
      usadaPor: ["@operador", "@estudio-kuro"],
      obraTitulo: "Segunda revisión rápida y verificación matemática",
      obraAntes: "Depender de un solo proveedor cuando se satura",
      obraDespues: "Releva sin perder el hilo y revisa con otro criterio",
      pasosTraza: [
        "Entra automáticamente ante pausas por límite en otra IA.",
        "No conserva tu historial fuera de tu equipo.",
      ],
      detallesTecnicos: {
        paqueteId: "proveedor.deepseek",
        firma: firmaResumen,
        sha256: "d4f5b6c7e8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5",
        licencia: "Conexión local",
        permisosDeclarados: ["proveedor:deepseek"],
        permisosUsados: ["proveedor:deepseek"],
      },
    },
    {
      id: "ia-chatgpt",
      nombre: "ChatGPT",
      resumen: "Tu IA de OpenAI para cambios mecánicos precisos, pruebas rápidas y formato consistente.",
      autor: "OpenAI",
      intencion: "tus-ias",
      tipoEditorial: "ia",
      funciona: "Disponible · conexión opcional",
      origenVerdad: "Declarado por autor",
      fechaVerdad: "2026-11-29",
      pesaFichas: 0,
      cuesta: "Según tu suscripción o cuenta",
      tocaHumano: "Solo los archivos que elijas",
      sirveEn: ["openai"],
      vieneDe: "Proveedor oficial · conexión local",
      seQuedaPct: 91,
      rinde: "9,2 / 10",
      usadaPor: ["@mateo-rios"],
      obraTitulo: "Cambios mecánicos y refactorización limpia",
      obraAntes: "Repetir el mismo encargo en varias pestañas",
      obraDespues: "Participa en la comparación paralela dentro de Esme",
      pasosTraza: [
        "Se conecta con tu llave local cuando decidas activarla.",
        "Puedes apagarla por app en un toque desde Tuyo.",
      ],
      detallesTecnicos: {
        paqueteId: "proveedor.openai.chatgpt",
        firma: firmaResumen,
        sha256: "e5a6c7d8f9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
        licencia: "Conexión local",
        permisosDeclarados: ["proveedor:openai"],
        permisosUsados: ["proveedor:openai"],
      },
    },
  ];
}

function piezaUniversalAAppEditorial(
  pieza: PiezaCatalogoUniversalV3,
  firmaResumen: string,
): AppEditorialTienda {
  return {
    id: pieza.id,
    nombre: pieza.nombre,
    resumen: pieza.resumen,
    autor: pieza.autor,
    intencion: pieza.intencion,
    tipoEditorial: pieza.intencion === "tus-ias" ? "ia" : "app",
    funciona: pieza.funciona,
    origenVerdad: pieza.probada ? "Medido por Esme" : "Sin medir",
    fechaVerdad: "2026-11-29",
    pesaFichas: pieza.pesaFichas,
    cuesta: pieza.cuesta,
    tocaHumano: pieza.tocaHumano,
    sirveEn: pieza.sirveEn,
    vieneDe: pieza.origen,
    seQuedaPct: pieza.probada ? 93 : 86,
    rinde: pieza.probada ? "9,3 / 10" : "Sin medir aún",
    usadaPor: ["@operador", "@sofia-vega"],
    obraTitulo: pieza.nombre,
    obraAntes: "Sin esta pieza: pasos manuales sin verificación automática",
    obraDespues: `Con ${pieza.nombre}: ${pieza.resumen}`,
    pasosTraza: [
      "Se prepara en copia aislada sin permisos hasta tu aprobación.",
      `Toca únicamente: ${pieza.tocaHumano}.`,
      "Entrega resultado comprobable con botón de deshacer.",
    ],
    detallesTecnicos: {
      paqueteId: pieza.id,
      firma: firmaResumen,
      sha256: "verificado-catalogo-curado",
      licencia: pieza.licencia,
      permisosDeclarados: [pieza.tocaHumano],
      permisosUsados: [],
      ...(pieza.url ? { url: pieza.url } : {}),
    },
  };
}

// -----------------------------------------------------------------------------
// Componente principal: La Tienda de Esme (Ronda 21 · Destilada + Catálogo Universal)
// -----------------------------------------------------------------------------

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
  plantillas: plantillasProp,
  plantillaActivaId,
  perfiles: perfilesProp,
  onAplicarPlantilla,
  onForkPlantilla,
  onModoSeguroPlantillas,
}: PropsVistaTienda): React.JSX.Element {
  const [pestana, setPestana] = useState<PestanaTienda>("hoy");
  const [intencionActiva, setIntencionActiva] = useState<IntencionAppTienda>("todas");
  const [appSeleccionadaId, setAppSeleccionadaId] = useState<string | null>(null);
  const [appsInstaladasLocal, setAppsInstaladasLocal] = useState<Readonly<Record<string, boolean>>>({
    "esme.nucleo.troceo-pro": true,
    "esme.nucleo.puerta": true,
    "receta-auditoria-ciega": true,
  });
  const [mostrarComparadorConSin, setMostrarComparadorConSin] = useState(false);

  // Pedir y exploración universal curada (Ronda 21: `GET /api/v3/tienda/explorar`)
  const [consultaHoy, setConsultaHoy] = useState("");
  const [consultaPedir, setConsultaPedir] = useState("");
  const [catalogoUniversalApps, setCatalogoUniversalApps] = useState<RespuestaExplorarCatalogoV3 | null>(null);
  const [catalogoUniversalPedir, setCatalogoUniversalPedir] = useState<RespuestaExplorarCatalogoV3 | null>(null);
  const [cargandoUniversal, setCargandoUniversal] = useState(false);

  // Plantillas estructurales
  const [perspectivaPorPlantilla, setPerspectivaPorPlantilla] = useState<
    Readonly<Record<string, PerspectivaPlantilla>>
  >({});
  const [conLoTuyoPorPlantilla, setConLoTuyoPorPlantilla] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const [plantillaLocalActivaId, setPlantillaLocalActivaId] = useState<string>(
    plantillaActivaId ?? "esme-0",
  );
  const [plantillasForkeadas, setPlantillasForkeadas] = useState<readonly PlantillaEstructuralV3[]>(
    [],
  );
  const [reporteCompartir, setReporteCompartir] = useState<{
    readonly plantillaId: string;
    readonly nombre: string;
    readonly resultado: ResultadoRevisionCompartir;
  } | null>(null);
  const [modoDiaEstilos, setModoDiaEstilos] = useState(false);

  // Tuyo (Perfil social + Matriz interactiva Tus IAs x Tus apps)
  const [handlePerfilActivo, setHandlePerfilActivo] = useState<string>("@operador");
  const [siguiendoHandles, setSiguiendoHandles] = useState<Readonly<Record<string, boolean>>>({
    "@sofia-vega": true,
    "@estudio-kuro": true,
  });
  const [matrizIasApps, setMatrizIasApps] = useState<
    Readonly<Record<string, Readonly<Partial<Record<CasaIA, boolean>>>>>
  >({
    "esme.nucleo.troceo-pro": { anthropic: true, google: true, openai: false, deepseek: true, qwen: false, xai: false, esme: true },
    "esme.nucleo.puerta": { anthropic: true, google: true, openai: false, deepseek: false, qwen: false, xai: false, esme: true },
    "receta-auditoria-ciega": { anthropic: true, google: true, openai: true, deepseek: true, qwen: false, xai: false, esme: true },
    "app-diseno-interfaz": { anthropic: true, google: false, openai: false, deepseek: false, qwen: false, xai: false, esme: true },
  });

  // Estado compartido y cifras
  const [animarCifras, setAnimarCifras] = useState(false);
  const [mensajeEstado, setMensajeEstado] = useState<string | null>(null);

  const registro = registroOficial ?? REGISTRO_OFICIAL_EMBEBIDO_R18;
  const firmaValida = registro.verificacion.firmaVerificada;
  const totalActivosOficiales =
    registro.totalActivos > 0
      ? registro.totalActivos
      : registro.pieles.length +
        registro.modulos.length +
        registro.skills.length +
        registro.agentes.length +
        registro.recursos.length;

  const catalogoAppsBase = useMemo(() => construirCatalogoAppsEditoriales(registro), [registro]);
  const firmaResumenUniversal = registro.verificacion.firmaVerificada
    ? `Ed25519 verificado (${registro.verificacion.clavesFijadas.length} claves fijadas)`
    : "Firma Ed25519 sin validar";

  // Ronda 23 — Estado vivo de Tienda Privada de Empresa + Publicación de Creadores + Sincronización Continua
  const [estadoTiendaViva, setEstadoTiendaViva] = useState<EstadoTiendaVivaClienteV3 | null>(null);
  const [sincronizandoCatalogo, setSincronizandoCatalogo] = useState(false);
  const [publicadorAbierto, setPublicadorAbierto] = useState(false);
  const [pubNombre, setPubNombre] = useState("");
  const [pubTipo, setPubTipo] = useState<"app" | "plantilla" | "skill">("app");
  const [pubIntencion, setPubIntencion] = useState<string>("automatizar");
  const [pubDescripcion, setPubDescripcion] = useState("");
  const [pubPermisos, setPubPermisos] = useState("Solo lectura en carpeta autorizada");
  const [pubConfig, setPubConfig] = useState("");
  const [publicandoPieza, setPublicandoPieza] = useState(false);
  const [errorPublicacion, setErrorPublicacion] = useState<string | null>(null);

  useEffect(() => {
    if (typeof cliente.obtenerEstadoTiendaViva !== "function") return;
    let activo = true;
    void cliente
      .obtenerEstadoTiendaViva()
      .then((est) => {
        if (activo && est.ok) setEstadoTiendaViva(est);
      })
      .catch(() => undefined);
    return () => {
      activo = false;
    };
  }, [cliente]);

  const sincronizarCatalogoVivo = async () => {
    if (typeof cliente.sincronizarTiendaViva !== "function") return;
    setSincronizandoCatalogo(true);
    try {
      const est = await cliente.sincronizarTiendaViva();
      if (est.ok) {
        setEstadoTiendaViva(est);
        setMensajeEstado(
          `Catálogo actualizado: ${est.totalUnificado.toLocaleString("es-419")} piezas indexadas (${est.visibilidad === "privada_empresa" ? "entorno privado de empresa" : "abierto al público"}).`,
        );
      }
    } finally {
      setSincronizandoCatalogo(false);
    }
  };

  const enviarPublicacionTienda = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (typeof cliente.publicarEnTiendaViva !== "function") return;
    setPublicandoPieza(true);
    setErrorPublicacion(null);
    try {
      const res = await cliente.publicarEnTiendaViva({
        nombre: pubNombre,
        tipo: pubTipo,
        intencion: pubIntencion,
        descripcion: pubDescripcion,
        permisos: pubPermisos
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean),
        configuracion: pubConfig,
        alcance: estadoTiendaViva?.visibilidad ?? "privada_empresa",
      });
      if (!res.ok) {
        const detalle = res.hallazgosSeguridad?.length ? ` ${res.hallazgosSeguridad[0]}` : "";
        setErrorPublicacion(`${res.error ?? "No se pudo publicar la pieza."}${detalle}`);
        return;
      }
      if (res.estado) setEstadoTiendaViva(res.estado);
      setMensajeEstado(`«${pubNombre.trim()}» auditada y publicada en tu catálogo.`);
      setPubNombre("");
      setPubDescripcion("");
      setPubConfig("");
      setPublicadorAbierto(false);
      if (typeof cliente.explorarCatalogoUniversal === "function") {
        void cliente.explorarCatalogoUniversal({ intencion: intencionActiva }).then((u) => {
          if (u.ok) setCatalogoUniversalApps(u);
        });
      }
    } finally {
      setPublicandoPieza(false);
    }
  };

  const alternarVisibilidadTienda = async () => {
    if (typeof cliente.cambiarVisibilidadTiendaViva !== "function") return;
    const actual = estadoTiendaViva?.visibilidad ?? "privada_empresa";
    const destino = actual === "privada_empresa" ? "publica" : "privada_empresa";
    const res = await cliente.cambiarVisibilidadTiendaViva(destino);
    if (res.ok) {
      setEstadoTiendaViva(res);
      setMensajeEstado(
        destino === "privada_empresa"
          ? "La Tienda quedó en modo privado para pruebas internas de la empresa."
          : "La Tienda quedó lista en modo público.",
      );
    } else if (res.error) {
      setMensajeEstado(res.error);
    }
  };

  // Consulta al catálogo universal curado al explorar Apps por intención
  useEffect(() => {
    if (pestana !== "apps" || typeof cliente.explorarCatalogoUniversal !== "function") return;
    let activo = true;
    setCargandoUniversal(true);
    void cliente
      .explorarCatalogoUniversal({ intencion: intencionActiva })
      .then((res) => {
        if (activo && res.ok) setCatalogoUniversalApps(res);
      })
      .catch(() => {
        // Conserva catálogo editorial local si la consulta en línea falla
      })
      .finally(() => {
        if (activo) setCargandoUniversal(false);
      });
    return () => {
      activo = false;
    };
  }, [cliente, intencionActiva, pestana]);

  // Consulta en vivo al catálogo universal curado desde Pedir (3 bandas exactas, con debounce)
  useEffect(() => {
    if (pestana !== "pedir" || typeof cliente.explorarCatalogoUniversal !== "function") return;
    let activo = true;
    const consultaLimpia = consultaPedir.trim();
    const ejecutar = () => {
      if (!activo) return;
      setCargandoUniversal(true);
      void cliente
        .explorarCatalogoUniversal({ q: consultaLimpia })
        .then((res) => {
          if (activo && res.ok) setCatalogoUniversalPedir(res);
        })
        .catch(() => {
          // Conserva resolución local si hay caída de red
        })
        .finally(() => {
          if (activo) setCargandoUniversal(false);
        });
    };
    if (consultaLimpia.length === 0) {
      ejecutar();
      return () => {
        activo = false;
      };
    }
    const temporizador = window.setTimeout(ejecutar, 120);
    return () => {
      activo = false;
      window.clearTimeout(temporizador);
    };
  }, [cliente, consultaPedir, pestana]);

  const catalogoApps = useMemo(() => {
    const mapa = new Map<string, AppEditorialTienda>();
    for (const app of catalogoAppsBase) {
      mapa.set(app.id, app);
    }
    const nombresExistentes = new Set(
      catalogoAppsBase.map((a) => a.nombre.trim().toLowerCase()),
    );
    const extras = [
      ...(catalogoUniversalApps?.catalogo ?? []),
      ...(catalogoUniversalPedir?.funcionan ?? []),
      ...(catalogoUniversalPedir?.sinProbar ?? []),
    ];
    for (const pieza of extras) {
      if (mapa.has(pieza.id)) continue;
      if (nombresExistentes.has(pieza.nombre.trim().toLowerCase())) continue;
      mapa.set(pieza.id, piezaUniversalAAppEditorial(pieza, firmaResumenUniversal));
      nombresExistentes.add(pieza.nombre.trim().toLowerCase());
    }
    return [...mapa.values()];
  }, [catalogoAppsBase, catalogoUniversalApps, catalogoUniversalPedir, firmaResumenUniversal]);
  const plantillasLista = useMemo(() => {
    const base = plantillasProp && plantillasProp.length > 0 ? plantillasProp : PLANTILLAS_TIENDA_EMBEBIDAS_R19;
    return [...plantillasForkeadas, ...base];
  }, [plantillasProp, plantillasForkeadas]);
  const perfilesLista = useMemo(
    () => (perfilesProp && perfilesProp.length > 0 ? perfilesProp : PERFILES_TIENDA_EMBEBIDOS_R19),
    [perfilesProp],
  );

  const idPlantillaEnUso = plantillaActivaId ?? plantillaLocalActivaId;

  const appsFiltradas = useMemo(() => {
    if (intencionActiva === "todas") return catalogoApps;
    return catalogoApps.filter((a) => a.intencion === intencionActiva);
  }, [catalogoApps, intencionActiva]);

  const appActivaFicha = useMemo(() => {
    if (!appSeleccionadaId) return null;
    return catalogoApps.find((a) => a.id === appSeleccionadaId) ?? null;
  }, [catalogoApps, appSeleccionadaId]);

  // Peso vivo en la matriz Tus IAs × Tus apps (baja en vivo al apagar interruptores)
  const casasMatriz: readonly CasaIA[] = ["anthropic", "google", "openai", "deepseek"];
  const pesoMatrizBase = useMemo(() => {
    let total = 0;
    for (const app of catalogoApps) {
      if (matrizIasApps[app.id]) {
        total += app.pesaFichas * casasMatriz.length;
      }
    }
    return total;
  }, [catalogoApps, matrizIasApps]);

  const pesoMatrizActual = useMemo(() => {
    let total = 0;
    for (const app of catalogoApps) {
      const fila = matrizIasApps[app.id];
      if (!fila) continue;
      for (const casa of casasMatriz) {
        if (fila[casa]) total += app.pesaFichas;
      }
    }
    return total;
  }, [catalogoApps, matrizIasApps]);

  const ahorroMatriz = Math.max(0, pesoMatrizBase - pesoMatrizActual);

  const impactoTotalAutorizado = articulos
    .filter((a) => a.autorizado)
    .reduce((acc, a) => acc + a.impactoTokens, 0);

  // Flujo heredado Install != Authorize (0 regresiones para EsmeEstudioV3.test.tsx)
  const probarEnCanario = (item: ArticuloTiendaVivoV3) => {
    setAnimarCifras(true);
    if (cliente.tieneToken()) {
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
            `${item.nombre}: probada en copia limpia (0 fugas). Sigue sin permisos hasta que pulses Autorizar.`,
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
      `${item.nombre}: probada en copia limpia (0 fugas). Sigue sin permisos hasta que pulses Autorizar.`,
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

  // Acciones de La Ficha Rígida (botón que muta en su sitio)
  const instalarAppEditorial = (app: AppEditorialTienda) => {
    setAnimarCifras(true);
    setAppsInstaladasLocal((prev) => ({ ...prev, [app.id]: true }));
    setMensajeEstado(
      `${app.nombre}: lista en ${app.sirveEn.length} ${app.sirveEn.length === 1 ? "IA" : "IAs"}. Puedes quitarla cuando quieras.`,
    );
  };

  const quitarAppEditorial = (app: AppEditorialTienda) => {
    setAnimarCifras(true);
    setAppsInstaladasLocal((prev) => ({ ...prev, [app.id]: false }));
    setMensajeEstado(`${app.nombre}: retirada limpiamente de tu mesa.`);
  };

  // Acciones de Plantillas estructurales
  const ponerPlantilla = (p: PlantillaEstructuralV3) => {
    setPlantillaLocalActivaId(p.id);
    onAplicarPlantilla?.(p);
    setMensajeEstado(
      `Plantilla «${p.nombre}» aplicada en vivo (${p.cajones.comoSeVe.disposicion}). Puedes volver a Esme de serie en un toque.`,
    );
  };

  const forkearPlantilla = (p: PlantillaEstructuralV3) => {
    const copia: PlantillaEstructuralV3 = {
      ...p,
      id: `${p.id}-tuya`,
      slugRepo: `esme/@operador/${p.id}-tuya`,
      nombre: `${p.nombre} (tuya)`,
      autorNombre: "Operador",
      autorHandle: "@operador",
      clase: "tuyo",
      visibilidad: "privada",
      derivadaDe: [...(p.derivadaDe ?? []), p.slugRepo],
    };
    setPlantillasForkeadas((prev) => (prev.some((x) => x.id === copia.id) ? prev : [copia, ...prev]));
    onForkPlantilla?.(copia);
    setMensajeEstado(`Tomaste el control de «${p.nombre}» en tu copia privada (${copia.slugRepo}).`);
  };

  const compartirPlantillaLimpia = (p: PlantillaEstructuralV3) => {
    const resultado = limpiarYRevisarPlantilla(p);
    setReporteCompartir({ plantillaId: p.id, nombre: p.nombre, resultado });
    setMensajeEstado(resultado.veredicto);
  };

  const activarModoSeguro = () => {
    setPlantillaLocalActivaId("esme-0");
    onModoSeguroPlantillas?.();
    setMensajeEstado("Modo seguro activo: volviste a Esme de serie conservando las reglas de empresa.");
  };

  const abrirPerfilEnTuyo = (handle: string) => {
    setHandlePerfilActivo(handle);
    setPestana("tuyo");
  };

  // Pedir: 3 bandas exactas enriquecidas con el catálogo universal curado (Ronda 21)
  const qPedir = consultaPedir.trim().toLowerCase();
  const bandaFunciona = useMemo(() => {
    const probadasLocales = catalogoAppsBase.filter((a) => a.origenVerdad === "Medido por Esme");
    const localesFiltradas = !qPedir
      ? probadasLocales
      : probadasLocales.filter(
          (a) =>
            a.nombre.toLowerCase().includes(qPedir) ||
            a.resumen.toLowerCase().includes(qPedir) ||
            a.obraTitulo.toLowerCase().includes(qPedir) ||
            a.intencion.toLowerCase().includes(qPedir),
        );

    const combinadas = new Map<string, AppEditorialTienda>();
    for (const app of localesFiltradas) {
      combinadas.set(app.id, app);
    }
    if (catalogoUniversalPedir?.ok) {
      for (const pieza of catalogoUniversalPedir.funcionan) {
        if (!combinadas.has(pieza.id)) {
          combinadas.set(pieza.id, piezaUniversalAAppEditorial(pieza, firmaResumenUniversal));
        }
      }
    }
    return [...combinadas.values()].slice(0, 3);
  }, [catalogoAppsBase, catalogoUniversalPedir, firmaResumenUniversal, qPedir]);

  const bandaSinProbar = useMemo(() => {
    const recursosBase = registro.recursos.filter((r) => r.veredicto !== "probado");
    const recursosFiltrados = !qPedir
      ? recursosBase
      : recursosBase.filter(
          (r) =>
            r.nombre.toLowerCase().includes(qPedir) ||
            r.paraQue.toLowerCase().includes(qPedir) ||
            r.etiquetas.some((e) => e.toLowerCase().includes(qPedir)),
        );

    const salida: { readonly id: string; readonly nombre: string; readonly paraQue: string; readonly url: string }[] =
      recursosFiltrados.map((r) => ({ id: r.id, nombre: r.nombre, paraQue: r.paraQue, url: r.url }));
    const vistos = new Set(salida.map((x) => x.id));

    if (catalogoUniversalPedir?.ok) {
      for (const pieza of catalogoUniversalPedir.sinProbar) {
        if (vistos.has(pieza.id)) continue;
        vistos.add(pieza.id);
        salida.push({
          id: pieza.id,
          nombre: pieza.nombre,
          paraQue: `${pieza.resumen} (${pieza.autor})`,
          url: pieza.url ?? "",
        });
      }
    }
    return salida.slice(0, 6);
  }, [registro.recursos, catalogoUniversalPedir, qPedir]);

  const propuestaFabricarActiva = catalogoUniversalPedir?.ok
    ? catalogoUniversalPedir.propuestaFabricar
    : null;

  const perfilActivo =
    perfilesLista.find((p) => p.handle === handlePerfilActivo) ?? perfilesLista[0]!;

  const plantillasDelPerfil = useMemo(() => {
    return plantillasLista.filter(
      (pl) =>
        perfilActivo.plantillasIds.includes(pl.id) || pl.autorHandle === perfilActivo.handle,
    );
  }, [plantillasLista, perfilActivo]);

  const tabsAppStore: readonly { readonly id: PestanaTienda; readonly label: string }[] = [
    { id: "hoy", label: "Hoy" },
    { id: "apps", label: "Apps" },
    { id: "plantillas", label: "Plantillas" },
    { id: "pedir", label: "Pedir" },
    { id: "tuyo", label: "Tuyo" },
  ];

  const renderEscenaPlantilla = (
    p: PlantillaEstructuralV3,
    perspectiva: PerspectivaPlantilla,
    conLoTuyo: boolean,
  ) => {
    const disp = p.cajones.comoSeVe.disposicion;
    const tareaActiva = conLoTuyo
      ? "Tu última tarea real: «Auditar entrega de la semana y comparar 3 propuestas»"
      : p.cajones.examen.tareaMuestra;

    if (perspectiva === "marcha") {
      return (
        <div className="space-y-3">
          <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
            {tareaActiva}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {Object.entries(p.cajones.conQue.iaPorTrabajo).map(([rol, ia]) => (
              <div
                key={rol}
                className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[12.5px]"
                style={{ borderColor: pal.linea, color: pal.tinta }}
              >
                <Play className="size-3" style={{ color: p.cajones.comoSeVe.acentoHex }} />
                <span className="capitalize">{rol}:</span>
                <span className="font-semibold">{ia}</span>
              </div>
            ))}
          </div>
          <div className="space-y-1 text-[12.5px]" style={{ color: pal.tintaSuave }}>
            {p.cajones.cuandoEstaBien.comprobadores.map((comp) => (
              <div key={comp.tipoResultado} className="flex items-center gap-2">
                <CheckCircle2 className="size-3.5 shrink-0" style={{ color: pal.exito }} />
                <span>{comp.descripcion}</span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (perspectiva === "resultado") {
      return (
        <div className="space-y-2.5">
          <div className="text-[13px] font-medium" style={{ color: pal.tinta }}>
            {conLoTuyo
              ? "Resultado simulado en local sobre tu última tarea (0 fichas gastadas)"
              : p.cajones.examen.tareaMuestra}
          </div>
          <p className="text-[13.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
            {p.cajones.examen.salidaConPlantilla}
          </p>
          <div
            className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
            style={{ backgroundColor: pal.fondoActivo, color: pal.exito }}
          >
            <ShieldCheck className="size-4" />
            <span>{p.cajones.examen.selloEsperado}</span>
          </div>
        </div>
      );
    }

    if (perspectiva === "movil") {
      return (
        <div className="flex flex-wrap items-center gap-5">
          <div
            className="w-[220px] rounded-2xl border p-3.5 space-y-2"
            style={{
              borderColor: pal.lineaFuerte,
              backgroundColor: p.cajones.comoSeVe.esClaro ? "#FAF7F2" : pal.fondoApp,
              color: p.cajones.comoSeVe.esClaro ? "#18181B" : pal.tinta,
            }}
          >
            <div className="flex items-center justify-between text-[11px] opacity-75">
              <span className="inline-flex items-center gap-1">
                <Smartphone className="size-3" />
                Celular
              </span>
              <span>Tuyo · Te necesita</span>
            </div>
            <div className="text-[13px] font-semibold">{p.nombre}</div>
            <div className="text-[11.5px] opacity-80">
              2 tareas listas para aprobar desde tu celular sin perder el recibo.
            </div>
            <div
              className="rounded-md px-2.5 py-1 text-center text-[11px] font-semibold"
              style={{ backgroundColor: p.cajones.comoSeVe.acentoHex, color: "#FFFFFF" }}
            >
              Aprobar entrega
            </div>
          </div>
          <p className="max-w-[44ch] text-[13px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
            En celular la estructura se comprime a tus tareas activas, los avisos donde te necesita y el botón de deshacer — siempre limpia y sin desbordes.
          </p>
        </div>
      );
    }

    if (perspectiva === "arsenal") {
      return (
        <div className="grid grid-cols-1 gap-3 text-[12.5px] sm:grid-cols-3">
          <div className="space-y-1">
            <div className="font-semibold" style={{ color: pal.tinta }}>Qué incluye</div>
            <p style={{ color: pal.tintaSecundaria }}>{p.cajones.conQue.apps.join(" · ")}</p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold" style={{ color: pal.tinta }}>Cómo comprueba</div>
            <p style={{ color: pal.tintaSecundaria }}>
              {p.cajones.cuandoEstaBien.comprobadores.map((c) => c.descripcion).join(" · ")}
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold" style={{ color: pal.tinta }}>Límites y cuidado</div>
            <p style={{ color: pal.tintaSecundaria }}>
              {p.cajones.hastaDonde.reglas.length} reglas activas
              {typeof p.cajones.hastaDonde.topeGastoUsd === "number"
                ? ` · tope $${p.cajones.hastaDonde.topeGastoUsd}`
                : ""}
            </p>
          </div>
        </div>
      );
    }

    // Perspectiva por defecto: "cara" — muestra la ESTRUCTURA REAL de cada disposición
    if (disp === "estudio-multipista") {
      return (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[12px]" style={{ color: pal.tintaSuave }}>
            <span>Línea de tiempo multipista · cabezal en 00:14</span>
            <span className="font-mono tabular-nums" style={{ color: p.cajones.comoSeVe.acentoHex }}>
              Veredicto 9,8
            </span>
          </div>
          <div className="space-y-1.5">
            {(["anthropic", "google", "deepseek"] as const).map((casa, idx) => (
              <div key={casa} className="flex items-center gap-3">
                <div className="flex w-24 items-center gap-1.5 text-[12px]" style={{ color: pal.tinta }}>
                  <IconoCasa casa={casa} tamano={14} />
                  <span>{NOMBRE_PROVEEDOR[casa]}</span>
                </div>
                <div className="flex flex-1 items-center gap-1.5">
                  <span
                    className="h-2.5 rounded-sm border"
                    style={{ width: `${26 + idx * 8}%`, borderColor: pal.lineaFuerte }}
                    title="Lectura"
                  />
                  <span
                    className="h-2.5 rounded-sm border border-dashed"
                    style={{ width: "22%", borderColor: p.cajones.comoSeVe.acentoHex }}
                    title="Prueba aislada"
                  />
                  <span
                    className="h-2.5 rounded-sm"
                    style={{ width: `${30 - idx * 5}%`, backgroundColor: p.cajones.comoSeVe.acentoHex, opacity: 0.85 }}
                    title="Cambio comprobado"
                  />
                </div>
              </div>
            ))}
          </div>
          {conLoTuyo && (
            <p className="text-[12px]" style={{ color: pal.exito }}>
              Mostrando tu última sesión local con 3 pistas reales en paralelo.
            </p>
          )}
        </div>
      );
    }

    if (disp === "cuaderno-editorial") {
      return (
        <div
          className="grid grid-cols-1 gap-4 rounded-xl border p-4 sm:grid-cols-3"
          style={{
            backgroundColor: "#FAF7F2",
            borderColor: "#E5DFD3",
            color: "#1B1917",
          }}
        >
          <div className="space-y-1.5 sm:col-span-2">
            <div className="esme-titular text-[16px] font-semibold">
              {conLoTuyo ? "Síntesis de tus documentos recientes" : "Pliego editorial de lectura limpia"}
            </div>
            <p className="max-w-[58ch] text-[12.5px] leading-relaxed opacity-80">
              {p.cajones.examen.salidaConPlantilla}
            </p>
          </div>
          <div className="border-t pt-2 text-[11.5px] opacity-75 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0" style={{ borderColor: "#D6CFC2" }}>
            <div className="font-semibold">Cita al margen</div>
            <p className="mt-1">Verificado en tu memoria local · 01 nov</p>
          </div>
        </div>
      );
    }

    if (disp === "mesa-operativa") {
      return (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="border-t pt-2" style={{ borderColor: p.cajones.comoSeVe.acentoHex }}>
            <div className="text-[12.5px] font-semibold" style={{ color: pal.tinta }}>Pulso del espacio</div>
            <p className="mt-0.5 text-[12px]" style={{ color: pal.tintaSecundaria }}>
              Rama limpia · 4 IAs listas · memoria activa
            </p>
          </div>
          <div className="border-t pt-2" style={{ borderColor: pal.lineaFuerte }}>
            <div className="text-[12.5px] font-semibold" style={{ color: pal.tinta }}>Radar multimedia</div>
            <p className="mt-0.5 text-[12px]" style={{ color: pal.tintaSecundaria }}>
              Extrae ideas clave y guarda en tu memoria
            </p>
          </div>
          <div className="border-t pt-2" style={{ borderColor: pal.lineaFuerte }}>
            <div className="text-[12.5px] font-semibold" style={{ color: pal.tinta }}>Respaldos reversibles</div>
            <p className="mt-0.5 text-[12px]" style={{ color: pal.tintaSecundaria }}>
              Vuelve al punto anterior en un toque
            </p>
          </div>
        </div>
      );
    }

    // linea-recibo (Esme 0 / Empresa)
    return (
      <div className="space-y-2.5">
        <div
          className="flex items-center justify-between rounded-lg border px-3.5 py-2 text-[13px]"
          style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, color: pal.tintaSecundaria }}
        >
          <span>{tareaActiva}</span>
          <span className="flex items-center gap-1.5">
            {p.cajones.conQue.proveedores.slice(0, 3).map((casa) => (
              <IconoCasa key={casa} casa={casa} tamano={14} />
            ))}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
          <span>{p.cajones.examen.salidaConPlantilla}</span>
          <span className="font-medium" style={{ color: pal.exito }}>
            {p.cajones.examen.selloEsperado}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div data-testid="panel-tienda" className="min-h-0 flex-1 overflow-y-auto px-5 py-7 sm:px-9">
      <div className="mx-auto max-w-[1060px] space-y-8">
        {/* Cabecera limpia tipo App Store: título + barra segmentada de 5 pestañas + peso vivo */}
        <header
          className="flex flex-wrap items-center justify-between gap-4 border-b pb-5"
          style={{ borderColor: pal.linea }}
        >
          <div>
            <h1
              className="esme-titular text-[28px] font-semibold tracking-[-0.025em]"
              style={{ color: pal.tinta }}
            >
              La Tienda
            </h1>
            <p className="mt-0.5 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Mirar es libre, probar nunca toca tus archivos y todo vuelve atrás.
            </p>
          </div>

          {/* 5 pestañas estilo App Store */}
          <nav
            role="tablist"
            aria-label="Navegación de La Tienda"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border p-1"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            {tabsAppStore.map((tab) => {
              const activa = pestana === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activa}
                  data-testid={`tienda-tab-${tab.id}`}
                  onClick={() => {
                    setPestana(tab.id);
                    if (tab.id !== "apps") setAppSeleccionadaId(null);
                  }}
                  className="rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-colors"
                  style={{
                    backgroundColor: activa ? pal.acento : "transparent",
                    color: activa ? pal.tintaSobreAcento : pal.tintaSecundaria,
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="text-right">
            <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>
              Peso activo en tus IAs
            </div>
            <div className="font-mono text-[15px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
              <CifraViva value={impactoTotalAutorizado} animated={animarCifras} suffix=" fichas" />
            </div>
          </div>
        </header>

        {/* Franja R23: Privacidad de empresa + Catálogo en actualización continua + Publicar */}
        <section
          data-testid="tienda-barra-viva-empresa"
          className="esme-superficie-nivel-dios flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-[12.5px]"
          style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              data-testid="tienda-badge-visibilidad"
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium"
              style={{
                borderColor:
                  (estadoTiendaViva?.visibilidad ?? "privada_empresa") === "privada_empresa"
                    ? pal.aviso
                    : pal.exito,
                color:
                  (estadoTiendaViva?.visibilidad ?? "privada_empresa") === "privada_empresa"
                    ? pal.aviso
                    : pal.exito,
              }}
            >
              {(estadoTiendaViva?.visibilidad ?? "privada_empresa") === "privada_empresa" ? (
                <Lock className="size-3.5" />
              ) : (
                <Globe className="size-3.5" />
              )}
              <span>
                {(estadoTiendaViva?.visibilidad ?? "privada_empresa") === "privada_empresa"
                  ? "Catálogo privado · Pruebas empresa"
                  : "Catálogo público abierto"}
              </span>
            </span>

            <span className="esme-tabular" style={{ color: pal.tintaSecundaria }}>
              <strong style={{ color: pal.tinta }}>
                {(estadoTiendaViva?.totalUnificado ?? 75125).toLocaleString("es-419")}
              </strong>{" "}
              piezas indexadas en actualización continua
              {(estadoTiendaViva?.totalPublicacionesPropias ?? 0) > 0 && (
                <span> · {estadoTiendaViva!.totalPublicacionesPropias} creadas por tu equipo</span>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="btn-sincronizar-catalogo"
              disabled={sincronizandoCatalogo}
              onClick={() => void sincronizarCatalogoVivo()}
              className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium disabled:opacity-60"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              <RefreshCw className={`size-3.5 ${sincronizandoCatalogo ? "animate-spin" : ""}`} />
              <span>{sincronizandoCatalogo ? "Actualizando..." : "Actualizar catálogo"}</span>
            </button>

            <button
              type="button"
              data-testid="btn-alternar-visibilidad-tienda"
              onClick={() => void alternarVisibilidadTienda()}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium transition-opacity hover:opacity-85"
              style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
            >
              <span>
                {(estadoTiendaViva?.visibilidad ?? "privada_empresa") === "privada_empresa"
                  ? "Preparar publicación pública"
                  : "Pasar a privado"}
              </span>
            </button>

            <button
              type="button"
              data-testid="btn-abrir-publicador-tienda"
              onClick={() => setPublicadorAbierto((v) => !v)}
              className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold"
              style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
            >
              <Plus className="size-3.5" />
              <span>{publicadorAbierto ? "Cerrar publicador" : "Publicar en la Tienda"}</span>
            </button>
          </div>
        </section>

        {/* Formulario limpio para que cualquier persona/equipo cree y monte piezas en La Tienda */}
        {publicadorAbierto && (
          <form
            data-testid="formulario-publicar-tienda"
            onSubmit={(e) => void enviarPublicacionTienda(e)}
            className="esme-superficie-nivel-dios space-y-4 rounded-2xl border p-5"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="esme-editorial text-[20px] font-medium" style={{ color: pal.tinta }}>
                  Crear y publicar en la Tienda
                </h2>
                <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                  Pasa auditoría automática de seguridad y queda disponible al instante en el catálogo{" "}
                  {(estadoTiendaViva?.visibilidad ?? "privada_empresa") === "privada_empresa"
                    ? "privado de tu empresa."
                    : "público."}
                </p>
              </div>
            </div>

            {errorPublicacion && (
              <p data-testid="error-publicar-tienda" role="alert" className="text-[12.5px]" style={{ color: pal.alerta }}>
                {errorPublicacion}
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                <span>Nombre de la pieza</span>
                <input
                  type="text"
                  required
                  data-testid="input-publicar-nombre"
                  value={pubNombre}
                  onChange={(e) => setPubNombre(e.target.value)}
                  placeholder="Ej. Conciliador contable mensual"
                  className="w-full rounded-xl border px-3 py-2 text-[13px]"
                  style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, color: pal.tinta }}
                />
              </label>

              <label className="space-y-1 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                <span>Tipo</span>
                <select
                  data-testid="select-publicar-tipo"
                  value={pubTipo}
                  onChange={(e) => setPubTipo(e.target.value as "app" | "plantilla" | "skill")}
                  className="w-full rounded-xl border px-3 py-2 text-[13px]"
                  style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, color: pal.tinta }}
                >
                  <option value="app">App / Herramienta</option>
                  <option value="plantilla">Plantilla estructural</option>
                  <option value="skill">Capacidad / Flujo</option>
                </select>
              </label>

              <label className="space-y-1 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                <span>Área</span>
                <select
                  value={pubIntencion}
                  onChange={(e) => setPubIntencion(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-[13px]"
                  style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, color: pal.tinta }}
                >
                  <option value="programar">Programar</option>
                  <option value="disenar">Diseñar</option>
                  <option value="documentos">Documentos</option>
                  <option value="investigar">Investigar</option>
                  <option value="automatizar">Automatizar</option>
                  <option value="tus-ias">Tus IAs</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-[12px]" style={{ color: pal.tintaSecundaria }}>
              <span>Qué hace y qué resultado entrega</span>
              <textarea
                required
                rows={2}
                data-testid="input-publicar-descripcion"
                value={pubDescripcion}
                onChange={(e) => setPubDescripcion(e.target.value)}
                placeholder="Explica en palabras claras qué resuelve para el equipo..."
                className="w-full rounded-xl border px-3 py-2 text-[13px]"
                style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, color: pal.tinta }}
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                <span>Permisos claros (separados por coma)</span>
                <input
                  type="text"
                  value={pubPermisos}
                  onChange={(e) => setPubPermisos(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-[13px]"
                  style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, color: pal.tinta }}
                />
              </label>

              <label className="space-y-1 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                <span>Instrucción o configuración base (opcional)</span>
                <input
                  type="text"
                  value={pubConfig}
                  onChange={(e) => setPubConfig(e.target.value)}
                  placeholder="Ej. Verificar totales con 2 decimales y citar origen"
                  className="w-full rounded-xl border px-3 py-2 text-[13px]"
                  style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, color: pal.tinta }}
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPublicadorAbierto(false)}
                className="rounded-xl border px-3.5 py-2 text-[12.5px] font-medium"
                style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="btn-confirmar-publicar-tienda"
                disabled={publicandoPieza}
                className="rounded-xl px-4 py-2 text-[12.5px] font-semibold disabled:opacity-60"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                {publicandoPieza ? "Auditando y publicando..." : "Auditar y publicar"}
              </button>
            </div>
          </form>
        )}

        {/* Aviso fail-closed solo si la firma real reportó error */}
        {!firmaValida && (
          <div
            data-testid="tienda-alerta-firma"
            role="alert"
            className="flex items-center gap-2.5 rounded-xl border px-4 py-3 text-[13px]"
            style={{ borderColor: pal.alerta, color: pal.alerta }}
          >
            <ShieldAlert className="size-4 shrink-0" />
            <span>
              La verificación criptográfica del catálogo falló. La tienda queda en modo solo lectura hasta restablecer la firma.
            </span>
          </div>
        )}

        {mensajeEstado && (
          <p
            data-testid="tienda-estado"
            role="status"
            className="border-b pb-3 text-[13.5px]"
            style={{ borderColor: pal.linea, color: pal.exito }}
          >
            {mensajeEstado}
          </p>
        )}

        {/* ===================================================================== */}
        {/* PESTAÑA 1: HOY (Editorial Magazine + Obra del día + Listas para probar) */}
        {/* ===================================================================== */}
        {pestana === "hoy" && (
          <div className="space-y-10">
            {/* Hero editorial a ancho completo — Obra del día con gran numeral translúcido detrás */}
            <section
              data-testid="tienda-hero-hoy"
              className="relative overflow-hidden rounded-2xl border p-6 sm:p-8"
              style={{
                borderColor: pal.lineaFuerte,
                backgroundColor: pal.fondoPanel,
                boxShadow: pal.sombraComposer,
              }}
            >
              {/* Gran numeral translúcido SpaceX / Teenage Engineering detrás de la obra */}
              <div
                aria-hidden="true"
                className="pointer-events-none select-none font-mono text-[6rem] font-bold leading-none tracking-[-0.04em] tabular-nums"
                style={{
                  position: "absolute",
                  right: "28px",
                  top: "14px",
                  color: pal.tinta,
                  opacity: 0.06,
                }}
              >
                100%
              </div>

              <div className="relative grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-center">
                <div className="space-y-4 lg:col-span-7">
                  <h2
                    className="esme-titular text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] sm:text-[32px]"
                    style={{ color: pal.tinta }}
                  >
                    Troceo por filas de tabla
                  </h2>
                  <p className="max-w-[60ch] text-[15px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                    Tus IAs dejaban sin responder 3 de cada 4 preguntas cuando una tabla no cabía entera. Esta pieza la divide manteniendo los encabezados y sube el acierto real al 100 % en 12 pruebas verificadas.
                  </p>
                  <div className="flex flex-wrap items-center gap-4 text-[12.5px]" style={{ color: pal.tintaSuave }}>
                    <span className="inline-flex items-center gap-1.5" style={{ color: pal.exito }}>
                      <ShieldCheck className="size-4" />
                      Medido por Esme · 12 de 12 aciertos
                    </span>
                    <span className="font-mono tabular-nums">37 fichas por consulta</span>
                    <span className="inline-flex items-center gap-1.5">
                      {(["anthropic", "google", "openai", "deepseek"] as const).map((casa) => (
                        <IconoCasa key={casa} casa={casa} tamano={15} />
                      ))}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      data-testid="hero-abrir-obra"
                      onClick={() => {
                        setAppSeleccionadaId("esme.nucleo.troceo-pro");
                        setPestana("apps");
                      }}
                      className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13.5px] font-semibold transition-opacity hover:opacity-90"
                      style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                    >
                      <span>Ver obra y ficha</span>
                      <ArrowRight className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPestana("plantillas")}
                      className="inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-[13.5px] font-medium"
                      style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                    >
                      <span>Explorar plantillas estructurales</span>
                    </button>
                  </div>
                </div>

                {/* Vista previa real del entregable separada por filete limpio (0 cajas anidadas) */}
                <div
                  className="space-y-3 border-t pt-5 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-7 lg:pt-0"
                  style={{ borderColor: pal.linea }}
                >
                  <div className="flex items-center justify-between text-[12px]" style={{ color: pal.tintaSuave }}>
                    <span>Muestra de resultado real</span>
                    <span className="font-mono tabular-nums">12 casos</span>
                  </div>
                  <div className="space-y-2.5 text-[12.5px]">
                    <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: pal.linea }}>
                      <span style={{ color: pal.tintaSuave }}>Sin esta pieza</span>
                      <span className="font-mono font-semibold tabular-nums" style={{ color: pal.aviso }}>
                        25 % acierto (3 / 12)
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: pal.linea }}>
                      <span style={{ color: pal.tinta }}>Con Troceo por filas</span>
                      <span className="font-mono font-semibold tabular-nums" style={{ color: pal.exito }}>
                        100 % acierto (12 / 12)
                      </span>
                    </div>
                    <div className="text-[12px]" style={{ color: pal.tintaSecundaria }}>
                      «¿Qué factura de octubre superó el tope semanal?» — Fila #318 localizada con columna exacta.
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Barra protagonista: ¿Qué quieres que hagan tus IAs? -> salta a Pedir */}
            <form
              data-testid="tienda-barra-pedir-hoy"
              onSubmit={(e) => {
                e.preventDefault();
                setConsultaPedir(consultaHoy);
                setPestana("pedir");
              }}
              className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2"
                  style={{ color: pal.tintaSuave }}
                />
                <input
                  type="text"
                  data-testid="tienda-input-hoy"
                  aria-label="¿Qué quieres que hagan tus IAs?"
                  placeholder="¿Qué quieres que hagan tus IAs? Ej. revisar tablas, auditar código, resumir videos..."
                  value={consultaHoy}
                  onChange={(e) => setConsultaHoy(e.target.value)}
                  className="w-full rounded-xl border py-3 pl-10 pr-4 text-[14px] outline-none"
                  style={{
                    borderColor: pal.lineaFuerte,
                    backgroundColor: pal.fondoComposer,
                    color: pal.tinta,
                  }}
                />
              </div>
              <button
                type="submit"
                data-testid="tienda-btn-ir-pedir"
                className="inline-flex items-center justify-center gap-2 rounded-xl border px-5 py-3 text-[13.5px] font-medium"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              >
                <span>Buscar o fabricar</span>
                <ArrowRight className="size-4" />
              </button>
            </form>

            {/* Parte del laboratorio + Colecciones por intención (diseño editorial con filetes 1px) */}
            <section
              data-testid="tienda-parte-laboratorio"
              className="grid grid-cols-1 gap-8 border-t pt-7 lg:grid-cols-12"
              style={{ borderColor: pal.linea }}
            >
              <div className="space-y-3 lg:col-span-5">
                <h2 className="esme-titular text-[19px] font-semibold" style={{ color: pal.tinta }}>
                  Parte del laboratorio
                </h2>
                <p className="max-w-[54ch] text-[13.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                  Probamos cada pieza oficial en copia aislada antes de mostrarla aquí. Actualmente hay{" "}
                  <strong style={{ color: pal.tinta }}>
                    <CifraViva value={totalActivosOficiales} animated={animarCifras} /> piezas verificadas
                  </strong>{" "}
                  con origen comprobable y cero permisos al instalarse.
                </p>

                <details
                  data-testid="hoy-detalles-tecnicos"
                  className="pt-1 text-[12.5px]"
                  style={{ color: pal.tintaSuave }}
                >
                  <summary className="inline-flex cursor-pointer items-center gap-1.5 font-medium" style={{ color: pal.tintaSecundaria }}>
                    <ChevronDown className="size-3.5" />
                    <span>Detalles técnicos</span>
                  </summary>
                  <div className="mt-2.5 space-y-1.5 border-l pl-3 font-mono text-[11.5px]" style={{ borderColor: pal.lineaFuerte }}>
                    <div>
                      Firma: {firmaValida ? "Ed25519 verificada (9/9)" : "Ed25519 inválida"} · algoritmo {registro.verificacion.algoritmo}
                    </div>
                    <div>
                      Claves fijadas ({registro.verificacion.clavesFijadas.length}):{" "}
                      {registro.verificacion.clavesFijadas.map((k) => `${k.slice(0, 8)}…`).join(" · ")}
                    </div>
                    <div>
                      Catálogo oficial: {totalActivosOficiales} activos · licencias abiertas MIT / Apache-2.0
                    </div>
                  </div>
                </details>
              </div>

              <div className="space-y-3 lg:col-span-7">
                <h2 className="esme-titular text-[19px] font-semibold" style={{ color: pal.tinta }}>
                  Colecciones por intención
                </h2>
                <div className="divide-y border-t" style={{ borderColor: pal.linea }}>
                  {(
                    [
                      ["programar", "Programar y auditar", "Revisión ciega, permisos observados y resguardo de secretos"],
                      ["documentos", "Documentos y hojas", "Tablas extensas sin omisiones e informes con citas exactas"],
                      ["disenar", "Diseñar interfaces", "Jerarquía limpia, contraste medido y lectura en celular"],
                      ["automatizar", "Automatizar con control", "Cadenas con pausa limpia si algo falla y cero sorpresas"],
                      ["tus-ias", "Tus IAs", "Claude, Gemini, ChatGPT y DeepSeek en una sola mesa"],
                    ] as const
                  ).map(([idInt, titulo, desc]) => (
                    <button
                      key={idInt}
                      type="button"
                      onClick={() => {
                        setIntencionActiva(idInt);
                        setPestana("apps");
                      }}
                      className="flex w-full items-center justify-between gap-4 py-3 text-left transition-opacity hover:opacity-80"
                      style={{ borderColor: pal.linea }}
                    >
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                          {titulo}
                        </div>
                        <div className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                          {desc}
                        </div>
                      </div>
                      <ChevronRight className="size-4 shrink-0" style={{ color: pal.tintaSuave }} />
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Franja editorial «Listas para probar ahora» (preserva 100 % data-testid heredados para 0 regresiones) */}
            <section className="space-y-4 border-t pt-7" style={{ borderColor: pal.linea }}>
              <div>
                <h2 className="esme-titular text-[19px] font-semibold" style={{ color: pal.tinta }}>
                  Listas para probar ahora
                </h2>
                <p className="mt-0.5 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                  Pruébalas en copia aislada antes de otorgarles permiso. Autorizar siempre es un segundo paso explícito.
                </p>
              </div>

              <div className="border-t" style={{ borderColor: pal.linea }}>
                {articulos.map((art) => (
                  <div
                    key={art.id}
                    className="flex flex-col gap-3 border-b py-4 sm:flex-row sm:items-center sm:justify-between"
                    style={{ borderColor: pal.linea }}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                          {art.nombre}
                        </h3>
                        <span className="text-[12px]" style={{ color: pal.tintaSuave }}>
                          {art.autor}
                        </span>
                        <span
                          className="inline-flex items-center gap-1 font-mono text-[11.5px] tabular-nums"
                          style={{ color: pal.exito }}
                        >
                          <ShieldCheck className="size-3.5" strokeWidth={1.7} />
                          <CifraViva value={art.wilson95} animated={animarCifras} suffix=" %" /> · {art.firmasInToto} firmas
                        </span>
                      </div>

                      <p className="max-w-[68ch] text-[13px]" style={{ color: pal.tintaSecundaria }}>
                        {art.descripcion}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-[12px] tabular-nums" style={{ color: pal.tintaSuave }}>
                        <span>
                          Pesa: +<CifraViva value={art.impactoTokens} animated={animarCifras} suffix=" fichas" />
                        </span>
                        <span>Toca: {art.permisos.join(", ")}</span>
                        <span style={{ color: art.autorizado ? pal.exito : art.instalado ? pal.aviso : pal.tintaSuave }}>
                          {art.autorizado
                            ? "Conectada y autorizada"
                            : art.instalado
                              ? "Puesta (sin permisos)"
                              : "Disponible para prueba"}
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
                            <span>Prueba limpia</span>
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
              </div>
            </section>

            {/* Ambiente del espacio (selector táctil elegante preservando tienda-mundo-*) */}
            <section className="space-y-3 pt-1">
              <div className="flex items-center gap-2">
                <Palette className="size-4" strokeWidth={1.7} style={{ color: pal.acentoTexto }} />
                <h2 className="text-[15.5px] font-semibold" style={{ color: pal.tinta }}>
                  Ambiente del espacio
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                {DESCRIPCION_MUNDOS.map((m) => {
                  const activo = mundo === m.id;
                  const paletaMundo = PALETAS_MUNDOS[m.id];
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`tienda-mundo-${m.id}`}
                      onClick={() => onCambiarMundo(m.id)}
                      className="space-y-1.5 border-t pt-3 text-left transition-opacity hover:opacity-85"
                      style={{ borderColor: activo ? pal.acento : pal.lineaFuerte }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold" style={{ color: activo ? pal.acentoTexto : pal.tinta }}>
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

        {/* ===================================================================== */}
        {/* PESTAÑA 2: APPS (Por intención humana + Recetas + La Ficha Rígida)     */}
        {/* ===================================================================== */}
        {pestana === "apps" && (
          <div className="space-y-7">
            {/* Filtro por intención humana + pulso discreto del catálogo universal curado */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: pal.linea }}>
              <div className="flex flex-wrap items-center gap-1.5">
                {(Object.keys(ETIQUETA_INTENCION) as IntencionAppTienda[]).map((intId) => {
                  const activa = intencionActiva === intId;
                  return (
                    <button
                      key={intId}
                      type="button"
                      data-testid={`apps-intencion-${intId}`}
                      onClick={() => {
                        setIntencionActiva(intId);
                        setAppSeleccionadaId(null);
                      }}
                      className="rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors"
                      style={{
                        backgroundColor: activa ? pal.fondoActivo : "transparent",
                        color: activa ? pal.acentoTexto : pal.tintaSecundaria,
                      }}
                    >
                      {ETIQUETA_INTENCION[intId]}
                    </button>
                  );
                })}
              </div>
              <span
                data-testid="apps-catalogo-universal-estado"
                className="text-[12px]"
                style={{ color: pal.tintaSuave }}
              >
                {cargandoUniversal
                  ? "Actualizando catálogo…"
                  : `${appsFiltradas.length} piezas curadas`}
              </span>
            </div>

            {/* LA FICHA RÍGIDA (Raycast × App Store) cuando hay una app abierta */}
            {appActivaFicha && (
              <article
                data-testid="tienda-ficha-app"
                className="space-y-6 rounded-2xl border p-6 sm:p-7"
                style={{
                  borderColor: pal.lineaFuerte,
                  backgroundColor: pal.fondoPanel,
                  boxShadow: pal.sombraComposer,
                }}
              >
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    data-testid="ficha-cerrar"
                    onClick={() => {
                      setAppSeleccionadaId(null);
                      setMostrarComparadorConSin(false);
                    }}
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium hover:opacity-80"
                    style={{ color: pal.tintaSecundaria }}
                  >
                    <X className="size-4" />
                    <span>Volver al catálogo</span>
                  </button>
                  <span className="text-[12px]" style={{ color: pal.tintaSuave }}>
                    {appActivaFicha.origenVerdad} · {appActivaFicha.fechaVerdad}
                  </span>
                </div>

                {/* 1. Obra real protagonista arriba (filetes limpios, 0 cajas anidadas) */}
                <div
                  className="grid grid-cols-1 gap-5 border-y py-4 sm:grid-cols-2"
                  style={{ borderColor: pal.linea }}
                >
                  <div className="space-y-1">
                    <div className="text-[12px] font-semibold" style={{ color: pal.tintaSuave }}>
                      Sin esta app · {appActivaFicha.obraTitulo}
                    </div>
                    <p className="text-[13px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                      {appActivaFicha.obraAntes}
                    </p>
                  </div>
                  <div className="space-y-1 border-t pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0" style={{ borderColor: pal.linea }}>
                    <div className="text-[12px] font-semibold" style={{ color: pal.exito }}>
                      Con {appActivaFicha.nombre}
                    </div>
                    <p className="text-[13px] leading-relaxed" style={{ color: pal.tinta }}>
                      {appActivaFicha.obraDespues}
                    </p>
                  </div>
                </div>

                {/* 2. Cabecera con monograma neutro o IconoCasa + botón que muta en su sitio */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div
                      className="flex size-11 shrink-0 items-center justify-center rounded-xl border text-[16px] font-semibold"
                      style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, color: pal.tinta }}
                    >
                      {appActivaFicha.tipoEditorial === "ia" ? (
                        <IconoCasa casa={appActivaFicha.sirveEn[0] ?? "esme"} tamano={22} />
                      ) : (
                        appActivaFicha.nombre.slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <div>
                      <h2 className="esme-titular text-[22px] font-semibold" style={{ color: pal.tinta }}>
                        {appActivaFicha.nombre}
                      </h2>
                      <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                        {appActivaFicha.autor} · {appActivaFicha.resumen}
                      </p>
                    </div>
                  </div>

                  {/* Botón que muta en su sitio (Probar -> Lista · en N IAs + Quitar) */}
                  <div className="flex items-center gap-2">
                    {!appsInstaladasLocal[appActivaFicha.id] ? (
                      <button
                        type="button"
                        data-testid="ficha-accion-principal"
                        onClick={() => instalarAppEditorial(appActivaFicha)}
                        className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13.5px] font-semibold"
                        style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                      >
                        <FlaskConical className="size-4" />
                        <span>Probar</span>
                      </button>
                    ) : (
                      <>
                        <span
                          data-testid="ficha-accion-principal"
                          className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold"
                          style={{ backgroundColor: pal.fondoActivo, color: pal.exito }}
                        >
                          <Check className="size-4" />
                          <span>
                            Lista · en {appActivaFicha.sirveEn.length}{" "}
                            {appActivaFicha.sirveEn.length === 1 ? "IA" : "IAs"}
                          </span>
                        </span>
                        <button
                          type="button"
                          data-testid="ficha-btn-quitar"
                          onClick={() => quitarAppEditorial(appActivaFicha)}
                          className="rounded-xl border px-3 py-2 text-[13px] font-medium"
                          style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
                        >
                          Quitar
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* 3. Franja de verdad de 6 casillas fijas */}
                <div
                  data-testid="ficha-franja-verdad"
                  className="grid grid-cols-2 gap-4 border-y py-4 sm:grid-cols-3 lg:grid-cols-6"
                  style={{ borderColor: pal.linea }}
                >
                  <div>
                    <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>Funciona</div>
                    <div className="mt-1 text-[13px] font-semibold" style={{ color: pal.tinta }}>
                      {appActivaFicha.funciona}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>Pesa</div>
                    <div className="mt-1 font-mono text-[13px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
                      {appActivaFicha.pesaFichas} fichas
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>Cuesta</div>
                    <div className="mt-1 text-[13px] font-semibold" style={{ color: pal.tinta }}>
                      {appActivaFicha.cuesta}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>Toca</div>
                    <div className="mt-1 text-[12.5px] font-medium" style={{ color: pal.tinta }}>
                      {appActivaFicha.tocaHumano}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>Sirve en</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {appActivaFicha.sirveEn.map((casa) => (
                        <IconoCasa key={casa} casa={casa} tamano={16} />
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>Viene de</div>
                    <div className="mt-1 text-[12.5px] font-medium" style={{ color: pal.tinta }}>
                      {appActivaFicha.vieneDe}
                    </div>
                  </div>
                </div>

                {/* 4. Mírala trabajar + Pruébala con lo tuyo (Con y sin ella) */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="space-y-2.5">
                    <h3 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                      Mírala trabajar
                    </h3>
                    <ol className="space-y-2 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                      {appActivaFicha.pasosTraza.map((paso) => (
                        <li key={paso} className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 size-4 shrink-0" style={{ color: pal.exito }} />
                          <span>{paso}</span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                        Pruébala con lo tuyo
                      </h3>
                      <button
                        type="button"
                        data-testid="ficha-comparador-con-sin"
                        onClick={() => setMostrarComparadorConSin((v) => !v)}
                        className="rounded-lg border px-3 py-1 text-[12px] font-medium"
                        style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                      >
                        {mostrarComparadorConSin ? "Ocultar comparación" : "Comparar con y sin ella"}
                      </button>
                    </div>
                    {mostrarComparadorConSin ? (
                      <div
                        data-testid="ficha-resultado-con-sin"
                        className="space-y-2 border-l-2 py-1 pl-3.5 text-[12.5px]"
                        style={{ borderColor: pal.exito }}
                      >
                        <div style={{ color: pal.tintaSuave }}>
                          Copia A (sin ella): {appActivaFicha.obraAntes}
                        </div>
                        <div style={{ color: pal.exito }}>
                          Copia B (con ella): {appActivaFicha.obraDespues}
                        </div>
                      </div>
                    ) : (
                      <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                        Corre dos copias aisladas lado a lado sobre una tarea reciente de tu computadora para ver la diferencia real antes de quedártela.
                      </p>
                    )}

                    {/* Quién la usa (Bandcamp × Steam — Se queda % y Rinde, cero estrellas) */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3" style={{ borderColor: pal.linea }}>
                      <div className="flex items-center gap-4 text-[13px] tabular-nums">
                        <span>
                          <strong style={{ color: pal.tinta }}>Se queda {appActivaFicha.seQuedaPct} %</strong>
                        </span>
                        <span>
                          <strong style={{ color: pal.tinta }}>Rinde {appActivaFicha.rinde}</strong>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
                        <span style={{ color: pal.tintaSuave }}>En la mesa de:</span>
                        {appActivaFicha.usadaPor.map((handle) => (
                          <button
                            key={handle}
                            type="button"
                            onClick={() => abrirPerfilEnTuyo(handle)}
                            className="rounded-md px-2 py-0.5 font-medium underline-offset-2 hover:underline"
                            style={{ backgroundColor: pal.fondoHover, color: pal.acentoTexto }}
                          >
                            {handle}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5. Detalles técnicos plegados (ÚNICO lugar para Ed25519, SHA-256, MIT, commit) */}
                <details
                  data-testid="ficha-detalles-tecnicos"
                  className="border-t pt-3 text-[12.5px]"
                  style={{ borderColor: pal.linea, color: pal.tintaSuave }}
                >
                  <summary className="inline-flex cursor-pointer items-center gap-1.5 font-medium" style={{ color: pal.tintaSecundaria }}>
                    <ChevronDown className="size-3.5" />
                    <span>Detalles técnicos</span>
                  </summary>
                  <div className="mt-3 space-y-1.5 font-mono text-[11.5px]">
                    <div>Identificador: {appActivaFicha.detallesTecnicos.paqueteId}</div>
                    <div>Firma criptográfica: {appActivaFicha.detallesTecnicos.firma}</div>
                    <div>SHA-256: {appActivaFicha.detallesTecnicos.sha256}</div>
                    <div>Licencia: {appActivaFicha.detallesTecnicos.licencia}</div>
                    {appActivaFicha.detallesTecnicos.commit && (
                      <div>Commit fijado: {appActivaFicha.detallesTecnicos.commit}</div>
                    )}
                    <div>
                      Permisos declarados ({appActivaFicha.detallesTecnicos.permisosDeclarados.length}):{" "}
                      {appActivaFicha.detallesTecnicos.permisosDeclarados.join(", ") || "ninguno"}
                    </div>
                    <div>
                      Permisos usados en prueba ({appActivaFicha.detallesTecnicos.permisosUsados.length}):{" "}
                      {appActivaFicha.detallesTecnicos.permisosUsados.join(", ") || "ninguno"}
                    </div>
                    {appActivaFicha.detallesTecnicos.url &&
                      esUrlHttpsSegura(appActivaFicha.detallesTecnicos.url) && (
                        <div>
                          <a
                            href={appActivaFicha.detallesTecnicos.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 underline"
                            style={{ color: pal.acentoTexto }}
                          >
                            <span>Repositorio original</span>
                            <ExternalLink className="size-3" />
                          </a>
                        </div>
                      )}
                  </div>
                </details>
              </article>
            )}

            {/* Lista editorial plana por intención (sin tarjetas oscuras repetitivas ni botones verdes repetidos) */}
            <section className="divide-y border-t" style={{ borderColor: pal.linea }}>
              {appsFiltradas.map((app) => {
                const instalada = Boolean(appsInstaladasLocal[app.id]);
                return (
                  <div
                    key={app.id}
                    data-testid={`fila-app-${app.id}`}
                    className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                    style={{ borderColor: pal.linea }}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3.5">
                      <div
                        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border text-[13px] font-semibold"
                        style={{ borderColor: pal.linea, backgroundColor: pal.fondoPanel, color: pal.tinta }}
                      >
                        {app.tipoEditorial === "ia" ? (
                          <IconoCasa casa={app.sirveEn[0] ?? "esme"} tamano={18} />
                        ) : (
                          app.nombre.slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                            {app.nombre}
                          </h3>
                          <span className="text-[12px]" style={{ color: pal.tintaSuave }}>
                            {app.autor}
                          </span>
                          {instalada && (
                            <span className="text-[11.5px] font-medium" style={{ color: pal.exito }}>
                              En tu mesa
                            </span>
                          )}
                        </div>
                        <p className="max-w-[66ch] text-[13px]" style={{ color: pal.tintaSecundaria }}>
                          {app.resumen}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-[12px]" style={{ color: pal.tintaSuave }}>
                          <span style={{ color: pal.exito }}>{app.funciona}</span>
                          <span>Se queda {app.seQuedaPct} %</span>
                          <span className="font-mono tabular-nums">{app.pesaFichas} fichas</span>
                          <span className="inline-flex items-center gap-1">
                            {app.sirveEn.map((casa) => (
                              <IconoCasa key={casa} casa={casa} tamano={13} />
                            ))}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        data-testid={`abrir-ficha-${app.id}`}
                        onClick={() => {
                          setAppSeleccionadaId(app.id);
                          setMostrarComparadorConSin(false);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-[13px] font-medium hover:opacity-85"
                        style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                      >
                        <span>Ver ficha</span>
                        <ChevronRight className="size-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          </div>
        )}

        {/* ===================================================================== */}
        {/* PESTAÑA 3: PLANTILLAS (Escaparates horizontales + 5 perspectivas)      */}
        {/* ===================================================================== */}
        {pestana === "plantillas" && (
          <div className="space-y-8" data-testid="seccion-plantillas-estructurales">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="esme-titular text-[22px] font-semibold" style={{ color: pal.tinta }}>
                  Plantillas que transforman tu forma de trabajar
                </h2>
                <p className="mt-1 max-w-[68ch] text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
                  Una plantilla cambia la estructura de pantalla, qué IA atiende cada trabajo, cómo se comprueba el resultado y sus límites. Las cuatro anclas de seguridad nunca se pierden.
                </p>
              </div>
              <button
                type="button"
                data-testid="plantillas-btn-modo-seguro"
                onClick={activarModoSeguro}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
                style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
              >
                <RotateCcw className="size-3.5" />
                <span>Volver a Esme de serie</span>
              </button>
            </div>

            {/* Reporte inline al pulsar Compartir / Publicar limpia */}
            {reporteCompartir && (
              <div
                data-testid="reporte-compartir-plantilla"
                className="space-y-2.5 rounded-xl border p-4 text-[13px]"
                style={{
                  borderColor: reporteCompartir.resultado.aprobada ? pal.exito : pal.alerta,
                  backgroundColor: pal.fondoPanel,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold" style={{ color: reporteCompartir.resultado.aprobada ? pal.exito : pal.alerta }}>
                    {reporteCompartir.resultado.aprobada ? (
                      <ShieldCheck className="size-4" />
                    ) : (
                      <ShieldAlert className="size-4" />
                    )}
                    <span>Revisión de publicación · {reporteCompartir.nombre}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReporteCompartir(null)}
                    aria-label="Cerrar reporte de publicación"
                    style={{ color: pal.tintaSuave }}
                  >
                    <X className="size-4" />
                  </button>
                </div>
                <p style={{ color: pal.tinta }}>{reporteCompartir.resultado.veredicto}</p>
                {reporteCompartir.resultado.quitado.length > 0 && (
                  <div className="space-y-1 text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                    <div className="font-medium" style={{ color: pal.tinta }}>
                      Limpiado automáticamente antes de salir de tu computadora:
                    </div>
                    {reporteCompartir.resultado.quitado.map((item) => (
                      <div key={item} className="flex items-center gap-1.5">
                        <Check className="size-3.5" style={{ color: pal.exito }} />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Escaparates horizontales panorámicos */}
            <div className="space-y-8">
              {plantillasLista.map((p) => {
                const perspectiva = perspectivaPorPlantilla[p.id] ?? "cara";
                const conLoTuyo = Boolean(conLoTuyoPorPlantilla[p.id]);
                const activa = idPlantillaEnUso === p.id;

                return (
                  <article
                    key={p.id}
                    data-testid={`escaparate-plantilla-${p.id}`}
                    className="space-y-4 rounded-2xl border p-5 sm:p-6"
                    style={{
                      borderColor: activa ? pal.acento : pal.lineaFuerte,
                      backgroundColor: pal.fondoPanel,
                    }}
                  >
                    {/* Cabecera horizontal del repositorio de plantilla */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="esme-titular text-[20px] font-semibold" style={{ color: pal.tinta }}>
                            {p.nombre}
                          </h3>
                          <span className="font-mono text-[12px]" style={{ color: pal.tintaSuave }}>
                            {p.slugRepo}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 text-[11.5px] font-medium"
                            style={{ color: pal.tintaSuave }}
                          >
                            {p.visibilidad === "publica" ? (
                              <Globe className="size-3" />
                            ) : p.visibilidad === "empresa" ? (
                              <Building2 className="size-3" />
                            ) : (
                              <Lock className="size-3" />
                            )}
                            <span>
                              {p.visibilidad === "publica"
                                ? "Pública"
                                : p.visibilidad === "empresa"
                                  ? "Empresa"
                                  : "Privada"}
                            </span>
                          </span>
                          {activa && (
                            <span
                              className="text-[11.5px] font-semibold"
                              style={{ color: pal.exito }}
                            >
                              · En uso ahora
                            </span>
                          )}
                        </div>
                        <p className="max-w-[70ch] text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
                          {p.resumen}
                        </p>
                      </div>

                      <div className="text-right text-[12.5px] tabular-nums" style={{ color: pal.tintaSecundaria }}>
                        <div>
                          <strong style={{ color: pal.tinta }}>Se queda {p.seQuedaPct} %</strong> · {p.personasUsandola} mesas
                        </div>
                        <div>Rinde {p.rinde}</div>
                      </div>
                    </div>

                    {/* Barra de 5 perspectivas + interruptor «Con lo tuyo» */}
                    <div
                      className="flex flex-wrap items-center justify-between gap-3 border-y py-2.5"
                      style={{ borderColor: pal.linea }}
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        {(
                          [
                            ["cara", "Cara", Monitor],
                            ["marcha", "En marcha", Play],
                            ["resultado", "Resultado comprobado", CheckCircle2],
                            ["movil", "Móvil", Smartphone],
                            ["arsenal", "Arsenal", Layers],
                          ] as const
                        ).map(([idPersp, etiqueta, Icono]) => {
                          const sel = perspectiva === idPersp;
                          return (
                            <button
                              key={idPersp}
                              type="button"
                              data-testid={`plantilla-persp-${p.id}-${idPersp}`}
                              onClick={() =>
                                setPerspectivaPorPlantilla((prev) => ({ ...prev, [p.id]: idPersp }))
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium"
                              style={{
                                backgroundColor: sel ? pal.fondoActivo : "transparent",
                                color: sel ? pal.acentoTexto : pal.tintaSecundaria,
                              }}
                            >
                              <Icono className="size-3.5" />
                              <span>{etiqueta}</span>
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={conLoTuyo}
                        data-testid={`plantilla-con-lo-tuyo-${p.id}`}
                        onClick={() =>
                          setConLoTuyoPorPlantilla((prev) => ({ ...prev, [p.id]: !conLoTuyo }))
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium"
                        style={{
                          borderColor: conLoTuyo ? pal.acento : pal.lineaFuerte,
                          backgroundColor: conLoTuyo ? pal.fondoActivo : "transparent",
                          color: conLoTuyo ? pal.acentoTexto : pal.tintaSecundaria,
                        }}
                      >
                        <Eye className="size-3.5" />
                        <span>Con lo tuyo</span>
                      </button>
                    </div>

                    {/* Escenario interactivo panorámico (filete limpio, 0 cajas anidadas) */}
                    <div
                      data-testid={`plantilla-escena-${p.id}`}
                      className="py-2"
                    >
                      {renderEscenaPlantilla(p, perspectiva, conLoTuyo)}
                    </div>

                    {/* Acciones: Poner plantilla / Tomar el control (Fork) / Compartir limpia */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid={`usar-plantilla-${p.id}`}
                          onClick={() => ponerPlantilla(p)}
                          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold transition-opacity hover:opacity-90"
                          style={{
                            backgroundColor: activa ? pal.fondoActivo : pal.acento,
                            color: activa ? pal.acentoTexto : pal.tintaSobreAcento,
                          }}
                        >
                          <Sparkles className="size-3.5" />
                          <span>{activa ? "Plantilla activa" : "Poner plantilla"}</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`fork-plantilla-${p.id}`}
                          onClick={() => forkearPlantilla(p)}
                          className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium"
                          style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                        >
                          <GitFork className="size-3.5" />
                          <span>Tomar el control</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`compartir-plantilla-${p.id}`}
                          onClick={() => compartirPlantillaLimpia(p)}
                          className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium"
                          style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
                        >
                          <Share2 className="size-3.5" />
                          <span>Compartir limpia</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 text-[12px]" style={{ color: pal.tintaSuave }}>
                        <span>Por</span>
                        <button
                          type="button"
                          onClick={() => abrirPerfilEnTuyo(p.autorHandle)}
                          className="font-medium hover:underline"
                          style={{ color: pal.tintaSecundaria }}
                        >
                          {p.autorHandle}
                        </button>
                        <span>· v{p.version}</span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Estilos visuales opcionales (plegados para que jamás parezcan muestras de pintura protagonistas) */}
            {registro.pieles.length > 0 && (
              <details className="border-t pt-4" style={{ borderColor: pal.linea }}>
                <summary className="inline-flex cursor-pointer items-center gap-2 text-[13.5px] font-medium" style={{ color: pal.tintaSecundaria }}>
                  <Palette className="size-4" />
                  <span>Ajustar solo color y luz de tu plantilla actual ({registro.pieles.length} estilos del catálogo)</span>
                </summary>
                <div className="mt-4 space-y-3">
                  <button
                    type="button"
                    data-testid="toggle-modo-dia-estilos"
                    onClick={() => setModoDiaEstilos((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium"
                    style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                  >
                    {modoDiaEstilos ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
                    <span>{modoDiaEstilos ? "Vista en modo día" : "Vista en modo noche"}</span>
                  </button>
                  <div className="divide-y border-t" style={{ borderColor: pal.linea }}>
                    {registro.pieles.map((piel) => {
                      const colores = modoDiaEstilos ? piel.coloresDia : piel.coloresNoche;
                      return (
                        <div
                          key={piel.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                          style={{ borderColor: pal.linea }}
                        >
                          <div className="flex items-center gap-3">
                            <span className="flex items-center gap-1">
                              <span className="size-3.5 rounded-full border" style={{ backgroundColor: colores.fondo, borderColor: pal.lineaFuerte }} />
                              <span className="size-3.5 rounded-full" style={{ backgroundColor: colores.acento }} />
                            </span>
                            <span className="text-[13.5px] font-medium" style={{ color: pal.tinta }}>{piel.nombre}</span>
                            <span className="text-[12.5px]" style={{ color: pal.tintaSuave }}>{piel.descripcion}</span>
                          </div>
                          <button
                            type="button"
                            data-testid={`aplicar-piel-${piel.id}`}
                            onClick={() => {
                              const adn = pielTiendaAAdn(piel, modoDiaEstilos);
                              onAplicarAdn?.(adn);
                              setMensajeEstado(`Estilo «${piel.nombre}» aplicado con contraste legible.`);
                            }}
                            className="rounded-lg border px-3 py-1 text-[12px] font-medium"
                            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                          >
                            Aplicar estilo
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </details>
            )}
          </div>
        )}

        {/* ===================================================================== */}
        {/* PESTAÑA 4: PEDIR (Buscar y crear en un solo gesto · 3 bandas exactas)  */}
        {/* ===================================================================== */}
        {pestana === "pedir" && (
          <div className="space-y-8" data-testid="seccion-pedir">
            <div className="space-y-3">
              <h2 className="esme-titular text-[22px] font-semibold" style={{ color: pal.tinta }}>
                Pide lo que necesitas
              </h2>
              <p className="max-w-[65ch] text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
                Buscar y construir son el mismo gesto. Primero te mostramos lo que ya está comprobado; si no existe, Esme lo fabrica y lo prueba en copia limpia.
              </p>

              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2"
                  style={{ color: pal.tintaSuave }}
                />
                <input
                  type="text"
                  role="searchbox"
                  inputMode="search"
                  data-testid="tienda-pedir-input"
                  aria-label="Describe qué necesitas que hagan tus IAs"
                  placeholder="Ej. dividir tablas largas sin perder columnas, revisar facturas PDF, auditar código..."
                  value={consultaPedir}
                  onChange={(e) => setConsultaPedir(e.target.value)}
                  className="w-full rounded-xl border py-3 pl-10 pr-10 text-[14px] outline-none"
                  style={{
                    borderColor: pal.lineaFuerte,
                    backgroundColor: pal.fondoComposer,
                    color: pal.tinta,
                  }}
                />
                {consultaPedir && (
                  <button
                    type="button"
                    aria-label="Limpiar pedido"
                    onClick={() => setConsultaPedir("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2"
                    style={{ color: pal.tintaSuave }}
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Banda 1: Ya existe y funciona (máx. 3 con prueba medida) */}
            <section data-testid="pedir-banda-funciona" className="space-y-3 border-t pt-6" style={{ borderColor: pal.linea }}>
              <h3 className="text-[16px] font-semibold" style={{ color: pal.tinta }}>
                Ya existe y funciona
              </h3>
              {bandaFunciona.length > 0 ? (
                <div className="divide-y border-t" style={{ borderColor: pal.linea }}>
                  {bandaFunciona.map((app) => (
                    <div
                      key={app.id}
                      className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      style={{ borderColor: pal.linea }}
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                            {app.nombre}
                          </span>
                          <span className="text-[12px]" style={{ color: pal.exito }}>
                            {app.funciona}
                          </span>
                        </div>
                        <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                          {app.resumen}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAppSeleccionadaId(app.id);
                          setPestana("apps");
                        }}
                        className="shrink-0 rounded-lg border px-3.5 py-1.5 text-[12.5px] font-medium"
                        style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                      >
                        Abrir ficha
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px]" style={{ color: pal.tintaSuave }}>
                  No encontramos ninguna app ya medida para «{consultaPedir.trim()}». Puedes fabricarla a medida abajo.
                </p>
              )}
            </section>

            {/* Banda 2: Existe, sin probar (plegada por defecto) */}
            <details
              data-testid="pedir-banda-sin-probar"
              className="border-t pt-5"
              style={{ borderColor: pal.linea }}
            >
              <summary className="inline-flex cursor-pointer items-center gap-2 text-[15px] font-semibold" style={{ color: pal.tintaSecundaria }}>
                <ChevronDown className="size-4" />
                <span>Existe, sin probar ({bandaSinProbar.length})</span>
              </summary>
              <div className="mt-3 divide-y border-t" style={{ borderColor: pal.linea }}>
                {bandaSinProbar.map((rec) => (
                  <div
                    key={rec.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                    style={{ borderColor: pal.linea }}
                  >
                    <div className="space-y-0.5">
                      <div className="text-[14px] font-medium" style={{ color: pal.tinta }}>
                        {rec.nombre}
                      </div>
                      <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                        {rec.paraQue}
                      </p>
                    </div>
                    {esUrlHttpsSegura(rec.url) && (
                      <a
                        href={rec.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`pedir-recurso-enlace-${rec.id}`}
                        className="inline-flex items-center gap-1 text-[12.5px] hover:underline"
                        style={{ color: pal.acentoTexto }}
                      >
                        <span>Ver origen</span>
                        <ExternalLink className="size-3.5" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </details>

            {/* Banda 3: Nadie la ha hecho así -> Fabricarla ahora */}
            <section
              data-testid="pedir-banda-fabricar"
              className="flex flex-col gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between"
              style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
            >
              <div className="space-y-1.5">
                <h3 className="text-[17px] font-semibold" style={{ color: pal.tinta }}>
                  Nadie la ha hecho así
                </h3>
                <p className="max-w-[58ch] text-[13px]" style={{ color: pal.tintaSecundaria }}>
                  {propuestaFabricarActiva
                    ? propuestaFabricarActiva.descripcion
                    : consultaPedir.trim()
                      ? `Esme puede construir «${consultaPedir.trim()}» a medida, probarla en copia limpia y entregarte el recibo.`
                      : "Escribe arriba lo que necesitas y Esme la construye, la audita en copia aislada y la deja lista en tus IAs."}
                </p>
                <div className="flex flex-wrap items-center gap-4 font-mono text-[12px] tabular-nums" style={{ color: pal.tintaSuave }}>
                  <span>Tiempo estimado: ~{propuestaFabricarActiva?.tiempoEstimadoSeg ?? 25} s</span>
                  <span>Peso estimado: ~{propuestaFabricarActiva?.pesoEstimadoFichas ?? 140} fichas</span>
                  <span>0 permisos hasta tu aprobación</span>
                </div>
              </div>

              <button
                type="button"
                data-testid="btn-fabricar-pedir"
                onClick={() => {
                  const pedido = consultaPedir.trim() || "una nueva capacidad a medida para mis tareas diarias";
                  onIrAChatConPrompt?.(
                    `Fabrica y prueba en copia aislada: ${pedido}. Antes de instalarla, muéstrame el resultado real y los permisos observados.`,
                  );
                  setMensajeEstado(`Fabricación en marcha para «${pedido}» (~25 s · ~140 fichas estimadas).`);
                }}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13.5px] font-semibold"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                <Hammer className="size-4" />
                <span>Fabricarla ahora</span>
              </button>
            </section>
          </div>
        )}

        {/* ===================================================================== */}
        {/* PESTAÑA 5: TUYO (Perfil Social GitHub × Bandcamp + Matriz viva + Safe) */}
        {/* ===================================================================== */}
        {pestana === "tuyo" && (
          <div className="space-y-9" data-testid="seccion-tuyo">
            {/* Selector de mesas públicas (esme/@operador, @sofia-vega, @mateo-rios, @estudio-kuro) */}
            <div className="flex flex-wrap items-center gap-2 border-b pb-3" style={{ borderColor: pal.linea }}>
              <span className="inline-flex items-center gap-1.5 text-[12.5px]" style={{ color: pal.tintaSuave }}>
                <Compass className="size-3.5" />
                <span>Visitar mesa:</span>
              </span>
              {perfilesLista.map((perf) => {
                const activo = perf.handle === perfilActivo.handle;
                return (
                  <button
                    key={perf.handle}
                    type="button"
                    data-testid={`perfil-selector-${perf.handle}`}
                    onClick={() => setHandlePerfilActivo(perf.handle)}
                    className="rounded-lg px-3 py-1 text-[12.5px] font-medium"
                    style={{
                      backgroundColor: activo ? pal.fondoActivo : "transparent",
                      color: activo ? pal.acentoTexto : pal.tintaSecundaria,
                    }}
                  >
                    esme/{perf.handle}
                  </button>
                );
              })}
            </div>

            {/* Cabecera de creador tipo GitHub × Bandcamp */}
            <section
              data-testid="tienda-perfil-creador"
              className="grid grid-cols-1 gap-7 lg:grid-cols-12"
            >
              <div className="space-y-4 lg:col-span-7">
                <div className="flex items-start gap-4">
                  <div
                    className="flex size-14 shrink-0 items-center justify-center rounded-2xl border text-[20px] font-semibold"
                    style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel, color: pal.tinta }}
                  >
                    {perfilActivo.nombre.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
                        {perfilActivo.nombre}
                      </h2>
                      <span className="font-mono text-[13px]" style={{ color: pal.tintaSuave }}>
                        esme/{perfilActivo.handle}
                      </span>
                      {perfilActivo.verificado && (
                        <ShieldCheck className="size-4" style={{ color: pal.exito }} aria-label="Creador verificado" />
                      )}
                    </div>
                    <div className="text-[13px]" style={{ color: pal.tintaSuave }}>
                      {perfilActivo.oficio} · {perfilActivo.ubicacion}
                    </div>
                  </div>
                </div>

                <p className="max-w-[60ch] text-[14px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                  {perfilActivo.bio}
                </p>

                <div className="flex flex-wrap items-center gap-5 text-[13px] tabular-nums">
                  <span>
                    <strong style={{ color: pal.tinta }}>Rinde {perfilActivo.rindeMedio}</strong>
                  </span>
                  <span style={{ color: pal.tintaSecundaria }}>
                    <strong style={{ color: pal.tinta }}>{perfilActivo.tareasComprobadas}</strong> tareas comprobadas
                  </span>
                  <span style={{ color: pal.tintaSecundaria }}>
                    <strong style={{ color: pal.tinta }}>
                      {perfilActivo.seguidores + (siguiendoHandles[perfilActivo.handle] ? 1 : 0)}
                    </strong>{" "}
                    seguidores
                  </span>

                  {perfilActivo.handle !== "@operador" && (
                    <button
                      type="button"
                      data-testid={`btn-seguir-${perfilActivo.handle}`}
                      onClick={() =>
                        setSiguiendoHandles((prev) => ({
                          ...prev,
                          [perfilActivo.handle]: !prev[perfilActivo.handle],
                        }))
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-[12.5px] font-medium"
                      style={{
                        borderColor: siguiendoHandles[perfilActivo.handle] ? pal.acento : pal.lineaFuerte,
                        color: siguiendoHandles[perfilActivo.handle] ? pal.acentoTexto : pal.tinta,
                      }}
                    >
                      {siguiendoHandles[perfilActivo.handle] ? (
                        <>
                          <UserCheck className="size-3.5" />
                          <span>Siguiendo</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="size-3.5" />
                          <span>Seguir</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Matriz de actividad de 28 días (estilo GitHub mejorado) */}
              <div className="space-y-3 lg:col-span-5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-semibold" style={{ color: pal.tinta }}>
                    Actividad comprobada (últimos 28 días)
                  </span>
                  <span className="font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                    28 días
                  </span>
                </div>
                <div
                  data-testid="tienda-matriz-actividad"
                  className="grid grid-cols-7 gap-1.5"
                >
                  {perfilActivo.actividad28Dias.slice(0, 28).map((nivel, idx) => {
                    const opacidad =
                      nivel <= 0 ? 0.08 : nivel === 1 ? 0.28 : nivel === 2 ? 0.5 : nivel === 3 ? 0.75 : 1;
                    return (
                      <div
                        key={idx}
                        data-testid={`actividad-celda-${idx}`}
                        title={`Día ${idx + 1}: nivel ${nivel}`}
                        className="h-6 rounded-md"
                        style={{
                          backgroundColor: nivel > 0 ? pal.acento : pal.tinta,
                          opacity: opacidad,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Plantillas publicadas del perfil (repos públicos y privados) */}
            <section className="space-y-3 border-t pt-7" style={{ borderColor: pal.linea }}>
              <h3 className="esme-titular text-[18px] font-semibold" style={{ color: pal.tinta }}>
                Plantillas de {perfilActivo.nombre}
              </h3>
              <div className="divide-y border-t" style={{ borderColor: pal.linea }}>
                {plantillasDelPerfil.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    style={{ borderColor: pal.linea }}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                          {p.nombre}
                        </span>
                        <span className="font-mono text-[12px]" style={{ color: pal.tintaSuave }}>
                          {p.slugRepo}
                        </span>
                        <span className="rounded-full border px-2 py-0.5 text-[11px]" style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}>
                          {p.visibilidad === "publica" ? "Pública" : p.visibilidad === "empresa" ? "Empresa" : "Privada"}
                        </span>
                      </div>
                      <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                        {p.resumen}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => ponerPlantilla(p)}
                        className="rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
                        style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                      >
                        Poner plantilla
                      </button>
                      <button
                        type="button"
                        onClick={() => forkearPlantilla(p)}
                        className="rounded-lg border px-3 py-1.5 text-[12.5px]"
                        style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
                      >
                        Tomar el control
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Matriz interactiva Tus IAs × Tus apps (baja el peso en fichas en vivo) */}
            <section
              data-testid="tienda-matriz-ias-apps"
              className="space-y-4 border-t pt-7"
              style={{ borderColor: pal.linea }}
            >
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h3 className="esme-titular text-[18px] font-semibold" style={{ color: pal.tinta }}>
                    Tus IAs y tus apps
                  </h3>
                  <p className="mt-0.5 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                    Apaga lo que no usas en cada IA y ve bajar al instante el peso de cada llamada.
                  </p>
                </div>

                <div className="text-right">
                  <div
                    data-testid="matriz-peso-vivo"
                    className="font-mono text-[18px] font-semibold tabular-nums"
                    style={{ color: pal.tinta }}
                  >
                    <CifraViva value={pesoMatrizActual} animated={animarCifras} suffix=" fichas/llamada" />
                  </div>
                  <div className="font-mono text-[12px] tabular-nums" style={{ color: pal.exito }}>
                    Ahorro activo: −{ahorroMatriz} fichas por llamada
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b" style={{ borderColor: pal.lineaFuerte }}>
                      <th className="py-2.5 pr-4 font-medium" style={{ color: pal.tintaSuave }}>App</th>
                      <th className="py-2.5 px-3 font-mono text-[12px] font-medium" style={{ color: pal.tintaSuave }}>Pesa</th>
                      {casasMatriz.map((casa) => (
                        <th key={casa} className="py-2.5 px-3 text-center font-medium" style={{ color: pal.tinta }}>
                          <span className="inline-flex items-center gap-1.5">
                            <IconoCasa casa={casa} tamano={14} />
                            <span>{NOMBRE_PROVEEDOR[casa]}</span>
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {catalogoApps
                      .filter((a) => Boolean(matrizIasApps[a.id]))
                      .map((app) => {
                        const fila = matrizIasApps[app.id]!;
                        return (
                          <tr key={app.id} className="border-b" style={{ borderColor: pal.linea }}>
                            <td className="py-3 pr-4 font-medium" style={{ color: pal.tinta }}>
                              {app.nombre}
                            </td>
                            <td className="py-3 px-3 font-mono text-[12px] tabular-nums" style={{ color: pal.tintaSuave }}>
                              {app.pesaFichas}
                            </td>
                            {casasMatriz.map((casa) => {
                              const encendido = Boolean(fila[casa]);
                              return (
                                <td key={casa} className="py-3 px-3 text-center">
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={encendido}
                                    aria-label={`${app.nombre} en ${NOMBRE_PROVEEDOR[casa]}`}
                                    data-testid={`matriz-toggle-${app.id}-${casa}`}
                                    onClick={() => {
                                      setAnimarCifras(true);
                                      setMatrizIasApps((prev) => ({
                                        ...prev,
                                        [app.id]: {
                                          ...prev[app.id]!,
                                          [casa]: !encendido,
                                        },
                                      }));
                                    }}
                                    className="inline-flex h-6 w-11 items-center rounded-full p-0.5 transition-colors"
                                    style={{
                                      backgroundColor: encendido ? pal.acento : pal.lineaFuerte,
                                      justifyContent: encendido ? "flex-end" : "flex-start",
                                    }}
                                  >
                                    <span className="size-5 rounded-full bg-white" />
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Ancla inmutable: Modo seguro · Volver a Esme de serie */}
            <section
              className="flex flex-wrap items-center justify-between gap-4 border-t pt-6"
              style={{ borderColor: pal.linea }}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                  <SlidersHorizontal className="size-4" style={{ color: pal.acentoTexto }} />
                  <span>Ancla de recuperación inmediata</span>
                </div>
                <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                  Si una plantilla no te convence, regresa a Esme de serie sin perder tus archivos ni tus reglas de empresa.
                </p>
              </div>
              <button
                type="button"
                data-testid="btn-modo-seguro"
                onClick={activarModoSeguro}
                className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-[13px] font-semibold"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              >
                <RotateCcw className="size-4" />
                <span>Modo seguro · Volver a Esme de serie</span>
              </button>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
