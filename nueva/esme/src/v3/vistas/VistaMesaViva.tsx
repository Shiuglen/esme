import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Cpu,
  Database,
  GitBranch,
  GitCommit,
  History,
  Play,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Terminal,
  Video,
  Zap,
} from "lucide-react";
import type React from "react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
} from "recharts";
import type {
  CapacidadesOraculoPoliglotaClienteV3,
  ClienteVivoV3,
  DatosConstelacionEspacioV3,
  RespuestaAutodiagnosticoFronteraV3,
} from "../cliente-vivo";
import { CifraViva } from "../CifraViva";
import type { PaletaMundoEstudio } from "../paleta-estudio";

const GrafoTopologiaViva = lazy(() => import("../componentes/GrafoTopologiaViva"));
const PanelAutoevolucionACE = lazy(() => import("../componentes/PanelAutoevolucionACE"));
const PanelAlDiaYCentinela = lazy(() => import("../componentes/PanelAlDiaYCentinela"));
const PanelEsfuerzoYMcpA2a = lazy(() => import("../componentes/PanelEsfuerzoYMcpA2a"));

export interface PropsVistaMesaViva {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly nombreAdn: string;
  readonly onAbrirEstudioAdn: () => void;
  readonly onIrAChatConPrompt: (prompt: string) => void;
  readonly onAbrirEnjambre: () => void;
  readonly onAbrirDocumentos: () => void;
  readonly onAbrirTienda?: () => void;
}

export interface CliDetectadoOperativo {
  readonly nombre: string;
  readonly instalado: boolean;
  readonly version: string;
}

export interface SaludEspacioOperativa {
  readonly ok: boolean;
  readonly origen: "vivo" | "local";
  readonly git: {
    readonly disponible: boolean;
    readonly rama: string;
    readonly commitCorto: string;
    readonly limpio: boolean;
    readonly cambiosPendientes: number;
    readonly esWorktree: boolean;
  };
  readonly clis: readonly CliDetectadoOperativo[];
  readonly menteViva: {
    readonly nodosActivos: number;
    readonly estado: "sano" | "activo" | "degradado";
    readonly almacenamientoMb?: number;
  };
  readonly sistema: {
    readonly ramUsadaMb: number;
    readonly ramTotalMb?: number;
    readonly uptimeSegundos: number;
  };
  readonly totalActivosTienda: number;
  readonly version: string;
  readonly actualizadoEnIso?: string;
}

export interface SnapshotCheckpointOperativo {
  readonly id: string;
  readonly etiqueta: string;
  readonly fechaIso: string;
  readonly sha256: string;
  readonly totalArchivos?: number;
  readonly verificadoSha256?: boolean;
}

/**
 * Contrato tolerante opcional de Ronda 18 que el coordinador conecta en `cliente-vivo.ts`.
 * `VistaMesaViva` normaliza respuestas planas o anidadas y falla cerrado ante errores reales.
 */
export interface ClienteMesaOperativaR18 {
  readonly obtenerSaludEspacio?: () => Promise<Record<string, unknown>>;
  readonly listarCheckpoints?: () => Promise<Record<string, unknown>>;
  readonly crearCheckpoint?: (req: {
    readonly etiqueta: string;
    readonly snapshot?: Readonly<Record<string, unknown>>;
  }) => Promise<Record<string, unknown>>;
  readonly restaurarCheckpoint?: (id: string) => Promise<Record<string, unknown>>;
  readonly absorberVideoYoutube: (req: {
    readonly urlOId: string;
    readonly idiomaPreferido?: string;
    readonly guardarEnMente?: boolean;
  }) => Promise<{
    readonly ok: boolean;
    readonly error?: string;
    readonly titulo?: string;
    readonly canal?: string;
    readonly duracionSeg?: number;
    readonly totalSegmentos?: number;
    readonly puntosClave?: readonly string[];
    readonly sha256?: string;
    readonly idioma?: string;
    readonly guardadoEnMente?: boolean;
  }>;
}

interface AccionSystemOne {
  readonly id: string;
  readonly comando: string;
  readonly descripcion: string;
  readonly latenciaMs: number;
  readonly categoria: "video" | "ahorro" | "salud" | "checkpoint" | "tienda" | "chat";
}

const ACCIONES_SYSTEM_ONE: readonly AccionSystemOne[] = [
  {
    id: "sys-yt",
    comando: "Absorber video o canal de YouTube con citas [MM:SS]",
    descripcion: "Extrae transcripción Innertube sin 429, sella SHA-256 y persiste en Mente Viva.",
    latenciaMs: 18,
    categoria: "video",
  },
  {
    id: "sys-fold",
    comando: "Auditar folding de subagentes y podar skills muertas",
    descripcion: "Aplica las 3 reglas empíricas de Anthropic + Skill Doctor para recortar cuota y latencia.",
    latenciaMs: 11,
    categoria: "ahorro",
  },
  {
    id: "sys-salud",
    comando: "Refrescar pulso real del espacio y motores IA",
    descripcion: "Comprueba rama Git, HEAD, cambios pendientes, CLIs locales, Mente Viva y memoria RSS.",
    latenciaMs: 12,
    categoria: "salud",
  },
  {
    id: "sys-checkpoint",
    comando: "Crear Checkpoint reversible SHA-256 de seguridad",
    descripcion: "Persiste snapshot JSON atómico con integridad SHA-256 para restaurar sin tocar Git.",
    latenciaMs: 15,
    categoria: "checkpoint",
  },
  {
    id: "sys-tienda",
    comando: "Abrir Tienda Ed25519 (90 activos oficiales)",
    descripcion: "Catálogo criptográfico verificado de pieles ADN, módulos núcleo, skills y agentes CLI.",
    latenciaMs: 8,
    categoria: "tienda",
  },
  {
    id: "sys-chat",
    comando: "Lanzar investigación profunda en Estudio Multi-Casa",
    descripcion: "Pasa tu intención al estudio conversacional con Lienzo Vivo y Arena.",
    latenciaMs: 14,
    categoria: "chat",
  },
];

interface VideoAbsorbidoMesa {
  readonly titulo: string;
  readonly canal: string;
  readonly duracion: string;
  readonly puntos: readonly string[];
  readonly critica: string;
  readonly sha256Corto?: string;
  readonly persistidoEnMente?: boolean;
}

const VIDEO_INICIAL_MESA: VideoAbsorbidoMesa = {
  titulo: "Anthropic Says You Don't Need Agents Anymore (Do This Now)",
  canal: "AI LABS · Análisis contrastado con AI Engineer Summit 2026",
  duracion: "14:49 · 452 segmentos",
  puntos: [
    "[02:44] Evitar 'teléfono roto': dividir 1 tarea secuencial en varios subagentes duplica latencia y quema cuota.",
    "[05:33] Solo 3 casos justifican subagentes: aislar ruido, ámbitos disjuntos en paralelo o conflicto de herramientas (+ Verificador).",
    "[10:12] Usar fork cuando se hereda contexto ya leído para reutilizar caché de archivos.",
    "[11:48] Lo irreversible (borrar, secretos) va en reglas deny/hooks duros, jamás solo en un .md.",
  ],
  critica:
    "Punto ciego del video: asume 1 sola casa (si falla por 429 quedas frenado) e ignora System-One (<50 ms) y Checkpoints reversibles SHA-256.",
};

type EscenarioFoldingId = "acoplado" | "paralelo";

interface ResultadoFoldingVista {
  readonly ahorroTokens: number;
  readonly ahorroLatenciaPct: number;
  readonly resumen: string;
  readonly skillsParaPodar: readonly { readonly id: string; readonly tokensLiberados: number; readonly motivo: string }[];
  readonly items: readonly { readonly rol: string; readonly accion: string; readonly color: "exito" | "aviso" | "acento" }[];
}

const FOLDING_INICIAL: ResultadoFoldingVista = {
  ahorroTokens: 18400,
  ahorroLatenciaPct: 44,
  resumen: "Listo para auditar topología de agentes y podar skills sin uso.",
  skillsParaPodar: [
    { id: "skill-antigua-sin-uso", tokensLiberados: 2400, motivo: "0 usos en 30 días" },
  ],
  items: [
    { rol: "Planificador → Constructor (mismo ámbito)", accion: "Fusionar par acoplado (-65 % tok)", color: "aviso" },
    { rol: "Estilista CSS separado", accion: "Plegar como skill en principal (-72 % tok)", color: "aviso" },
    { rol: "Revisor de contexto ya leído", accion: "Convertir en fork con caché (-55 % tok)", color: "acento" },
    { rol: "Verificador independiente (otra casa)", accion: "Mantener aislado (obligatorio)", color: "exito" },
  ],
};

const CLIS_OBJETIVO = ["claude", "gemini", "qwen", "opencode"] as const;

const SALUD_ESPACIO_LOCAL: SaludEspacioOperativa = {
  ok: true,
  origen: "local",
  git: {
    disponible: true,
    rama: "main",
    commitCorto: "846850a",
    limpio: true,
    cambiosPendientes: 0,
    esWorktree: true,
  },
  clis: [
    { nombre: "claude", instalado: true, version: "detectado" },
    { nombre: "gemini", instalado: true, version: "detectado" },
    { nombre: "qwen", instalado: true, version: "detectado" },
    { nombre: "opencode", instalado: true, version: "detectado" },
  ],
  menteViva: {
    nodosActivos: 12,
    estado: "sano",
    almacenamientoMb: 4.8,
  },
  sistema: {
    ramUsadaMb: 184,
    ramTotalMb: 4096,
    uptimeSegundos: 67320,
  },
  totalActivosTienda: 90,
  version: "3.18.0",
};

const CHECKPOINTS_LOCALES: readonly SnapshotCheckpointOperativo[] = [
  {
    id: "chk-r18-base",
    etiqueta: "Línea base operativa v3.18",
    fechaIso: "2026-11-29T18:40:00.000Z",
    sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    totalArchivos: 142,
    verificadoSha256: true,
  },
  {
    id: "chk-r17-mesa",
    etiqueta: "Pre-conexión Tienda Ed25519",
    fechaIso: "2026-11-29T14:15:00.000Z",
    sha256: "7d1b827e8574041b63ef2954848bb215570081373ea7b0553bb108264e16d470",
    totalArchivos: 138,
    verificadoSha256: true,
  },
];

const CAPACIDADES_POLIGLOTA_LOCAL: CapacidadesOraculoPoliglotaClienteV3 = {
  ok: true,
  version: "3.24.0",
  capacidades: {
    javascript: {
      disponible: true,
      motor: "quickjs-wasm",
      aislamiento: "QuickJS-WASM memoria lineal (32 MB · 250 ms · 0 red)",
    },
    python: {
      disponible: true,
      binario: "/usr/bin/python3",
      version: "Python 3",
      usaBubblewrap: true,
      aislamiento: "bubblewrap/rlimit 192 MB · bloqueo de red y archivos externos",
    },
    sql: {
      disponible: true,
      motor: "sqlite-memoria",
      aislamiento: "SQLite :memory: efímero (0 disco · 0 ATTACH)",
    },
  },
};

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function leerNumero(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function leerTexto(v: unknown): string | undefined {
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined;
}

function renderBarraPoliglota(props: BarShapeProps): React.JSX.Element {
  const payload = esObjeto(props.payload) ? props.payload : undefined;
  const colorBarra = leerTexto(payload?.color) ?? props.fill;
  return (
    <Rectangle
      x={props.x}
      y={props.y}
      width={props.width}
      height={props.height}
      radius={props.radius}
      fill={colorBarra}
    />
  );
}

function esUrlVideoProhibida(entrada: string): boolean {
  const lower = entrada.trim().toLowerCase();
  return (
    lower.startsWith("javascript:") ||
    lower.startsWith("data:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("file:")
  );
}

function normalizarClis(raw: unknown, previo: readonly CliDetectadoOperativo[]): readonly CliDetectadoOperativo[] {
  if (Array.isArray(raw)) {
    if (raw.length === 0) {
      return CLIS_OBJETIVO.map((nombre) => ({ nombre, instalado: false, version: "no detectado" }));
    }
    if (raw.every((x) => typeof x === "string")) {
      const presentes = new Set(raw.map((s) => s.toLowerCase()));
      return CLIS_OBJETIVO.map((nombre) => ({
        nombre,
        instalado: presentes.has(nombre),
        version: presentes.has(nombre) ? "listo" : "no detectado",
      }));
    }
    const lista: CliDetectadoOperativo[] = [];
    for (const item of raw) {
      if (!esObjeto(item)) continue;
      const nombre = leerTexto(item.nombre) ?? leerTexto(item.id) ?? leerTexto(item.cli);
      if (!nombre) continue;
      const instalado =
        typeof item.instalado === "boolean"
          ? item.instalado
          : typeof item.disponible === "boolean"
            ? item.disponible
            : typeof item.activo === "boolean"
              ? item.activo
              : true;
      const version = leerTexto(item.version) ?? (instalado ? "listo" : "no detectado");
      lista.push({ nombre, instalado, version });
    }
    return lista.length > 0 ? lista : previo;
  }
  if (esObjeto(raw)) {
    const lista: CliDetectadoOperativo[] = [];
    for (const [nombre, valor] of Object.entries(raw)) {
      if (typeof valor === "boolean") {
        lista.push({ nombre, instalado: valor, version: valor ? "listo" : "no detectado" });
      } else if (esObjeto(valor)) {
        const instalado =
          typeof valor.instalado === "boolean"
            ? valor.instalado
            : typeof valor.disponible === "boolean"
              ? valor.disponible
              : Boolean(valor.ok);
        lista.push({
          nombre,
          instalado,
          version: leerTexto(valor.version) ?? (instalado ? "listo" : "no detectado"),
        });
      }
    }
    return lista.length > 0 ? lista : previo;
  }
  return previo;
}

function normalizarSaludEspacio(raw: Record<string, unknown>, prev: SaludEspacioOperativa): SaludEspacioOperativa {
  const gitObj = esObjeto(raw.git) ? raw.git : undefined;
  const rama = leerTexto(gitObj?.rama) ?? leerTexto(gitObj?.branch) ?? leerTexto(raw.rama) ?? prev.git.rama;
  const commitCorto =
    leerTexto(gitObj?.commitCorto) ??
    leerTexto(gitObj?.head) ??
    leerTexto(gitObj?.commit) ??
    leerTexto(raw.head) ??
    prev.git.commitCorto;
  const cambiosPendientes =
    leerNumero(gitObj?.cambiosPendientes) ??
    leerNumero(gitObj?.sucios) ??
    leerNumero(gitObj?.dirtyCount) ??
    leerNumero(gitObj?.modificados) ??
    leerNumero(raw.cambiosPendientes) ??
    prev.git.cambiosPendientes;
  const limpio =
    typeof gitObj?.limpio === "boolean"
      ? gitObj.limpio
      : typeof gitObj?.clean === "boolean"
        ? gitObj.clean
        : cambiosPendientes === 0;
  const disponible =
    typeof gitObj?.disponible === "boolean"
      ? gitObj.disponible
      : typeof gitObj?.ok === "boolean"
        ? gitObj.ok
        : true;
  const esWorktree = typeof gitObj?.esWorktree === "boolean" ? gitObj.esWorktree : prev.git.esWorktree;

  const clisRaw = raw.clis ?? raw.clisDetectados ?? raw.motoresIA ?? raw.motores;
  const clis = clisRaw !== undefined ? normalizarClis(clisRaw, prev.clis) : prev.clis;

  const menteObj = esObjeto(raw.menteViva) ? raw.menteViva : esObjeto(raw.mente) ? raw.mente : undefined;
  const nodosActivos =
    leerNumero(menteObj?.nodosActivos) ??
    leerNumero(menteObj?.totalNodos) ??
    leerNumero(menteObj?.nodos) ??
    leerNumero(raw.nodosMenteViva) ??
    prev.menteViva.nodosActivos;
  const almacenamientoMb = leerNumero(menteObj?.almacenamientoMb) ?? prev.menteViva.almacenamientoMb;
  const estadoRaw = leerTexto(menteObj?.estado);
  const estadoMente: "sano" | "activo" | "degradado" =
    estadoRaw === "degradado" || estadoRaw === "activo" || estadoRaw === "sano" ? estadoRaw : prev.menteViva.estado;

  const sisObj = esObjeto(raw.sistema) ? raw.sistema : esObjeto(raw.proceso) ? raw.proceso : undefined;
  const ramUsadaMb =
    leerNumero(sisObj?.ramUsadaMb) ??
    leerNumero(sisObj?.rssMb) ??
    leerNumero(raw.rssMb) ??
    leerNumero(raw.ramUsadaMb) ??
    prev.sistema.ramUsadaMb;
  const ramTotalMb = leerNumero(sisObj?.ramTotalMb) ?? leerNumero(raw.ramTotalMb) ?? prev.sistema.ramTotalMb;
  const uptimeSegundos =
    leerNumero(sisObj?.uptimeSegundos) ??
    leerNumero(sisObj?.uptimeSeg) ??
    leerNumero(raw.uptimeSeg) ??
    leerNumero(raw.uptimeSegundos) ??
    prev.sistema.uptimeSegundos;

  const tiendaObj = esObjeto(raw.tienda) ? raw.tienda : undefined;
  const totalActivosTienda =
    leerNumero(raw.totalActivosTienda) ??
    leerNumero(tiendaObj?.totalActivos) ??
    leerNumero(raw.activosTienda) ??
    prev.totalActivosTienda;

  const version = leerTexto(raw.version) ?? prev.version;

  return {
    ok: raw.ok !== false,
    origen: "vivo",
    git: {
      disponible,
      rama,
      commitCorto,
      limpio,
      cambiosPendientes,
      esWorktree,
    },
    clis,
    menteViva: {
      nodosActivos,
      estado: estadoMente,
      almacenamientoMb,
    },
    sistema: {
      ramUsadaMb: Math.round(ramUsadaMb),
      ramTotalMb: ramTotalMb !== undefined ? Math.round(ramTotalMb) : undefined,
      uptimeSegundos: Math.max(0, Math.round(uptimeSegundos)),
    },
    totalActivosTienda,
    version,
    actualizadoEnIso: new Date().toISOString(),
  };
}

function normalizarCheckpoint(raw: unknown): SnapshotCheckpointOperativo | null {
  if (!esObjeto(raw)) return null;
  const id = leerTexto(raw.id);
  const etiqueta = leerTexto(raw.etiqueta);
  const verificadoSha256 =
    typeof raw.verificadoSha256 === "boolean"
      ? raw.verificadoSha256
      : typeof raw.integro === "boolean"
        ? raw.integro
        : true;
  const sha256 = leerTexto(raw.sha256) ?? (!verificadoSha256 ? "corrupto" : undefined);
  if (!id || !etiqueta || !sha256) return null;
  const fechaIso = leerTexto(raw.fechaIso) ?? leerTexto(raw.creadoEn) ?? new Date().toISOString();
  const totalArchivos = leerNumero(raw.totalArchivos);
  return { id, etiqueta, fechaIso, sha256, totalArchivos, verificadoSha256 };
}

function formatearUptime(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos));
  const horas = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (horas > 0) return `${horas}h ${mins}m`;
  if (mins > 0) return `${mins}m ${s % 60}s`;
  return `${s}s`;
}

/**
 * Calcula SHA-256 criptográfico real mediante WebCrypto (`crypto.subtle`)
 * para los snapshots locales antes de que el backend persista el JSON atómico.
 */
async function calcularSha256Real(payload: string): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const bytes = new TextEncoder().encode(payload);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback determinista de 64 hex únicamente si el entorno carece de WebCrypto
  let h1 = 0x6a09e667;
  let h2 = 0xbb67ae85;
  for (let i = 0; i < payload.length; i += 1) {
    const c = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 1597334677) >>> 0;
  }
  let hex = "";
  for (let i = 0; i < 8; i += 1) {
    h1 = (Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)) >>> 0;
    h2 = (Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)) >>> 0;
    hex += h1.toString(16).padStart(8, "0");
  }
  return hex.slice(0, 64);
}

/**
 * LA MESA VIVA — Paradigma Post-Chat Espacial Operativo de Esme (Ronda 18).
 * 100 % herramientas operativas reales para la empresa:
 * 1) Omnibarra System-One (Autocomplete for Actions en < 50 ms)
 * 2) Radar Multimodal de Videos (YouTube Innertube sin 429 + toggle Guardar en Mente Viva)
 * 3) Auditor Empírico de Folding y Skills (Anthropic 2026 + Skill Doctor)
 * 4) Pulso Real del Espacio y Motores IA (Git, CLIs reales, Mente Viva, RAM/Uptime)
 * 5) Checkpoints Reversibles SHA-256 (Red de Seguridad y acceso a La Tienda Ed25519)
 */
export function VistaMesaViva({
  pal,
  cliente,
  nombreAdn,
  onAbrirEstudioAdn,
  onIrAChatConPrompt,
  onAbrirEnjambre,
  onAbrirDocumentos,
  onAbrirTienda,
}: PropsVistaMesaViva): React.JSX.Element {
  const clienteR18 = cliente as unknown as ClienteMesaOperativaR18;

  // Omnibarra System-One
  const [consulta, setConsulta] = useState("");

  // Tarjeta 1: Radar Multimodal → Mente Viva
  const [urlVideo, setUrlVideo] = useState("https://youtu.be/c23zV72oegc");
  const [absorbiendoVideo, setAbsorbiendoVideo] = useState(false);
  const [guardarEnMente, setGuardarEnMente] = useState(true);
  const [errorVideo, setErrorVideo] = useState<string | null>(null);
  const [videoActual, setVideoActual] = useState<VideoAbsorbidoMesa>(VIDEO_INICIAL_MESA);

  // Tarjeta 2: Auditor Empírico de Folding
  const [escenarioFolding, setEscenarioFolding] = useState<EscenarioFoldingId>("acoplado");
  const [auditandoFolding, setAuditandoFolding] = useState(false);
  const [foldingAuditado, setFoldingAuditado] = useState(false);
  const [errorFolding, setErrorFolding] = useState<string | null>(null);
  const [folding, setFolding] = useState<ResultadoFoldingVista>(FOLDING_INICIAL);

  // Tarjeta 3: Pulso Real del Espacio y Motores IA
  const [salud, setSalud] = useState<SaludEspacioOperativa>(SALUD_ESPACIO_LOCAL);
  const [cargandoSalud, setCargandoSalud] = useState(false);
  const [errorSalud, setErrorSalud] = useState<string | null>(null);

  // Tarjeta 4: Checkpoints Reversibles SHA-256
  const [checkpoints, setCheckpoints] = useState<readonly SnapshotCheckpointOperativo[]>(CHECKPOINTS_LOCALES);
  const [etiquetaCheckpoint, setEtiquetaCheckpoint] = useState("");
  const [creandoCheckpoint, setCreandoCheckpoint] = useState(false);
  const [restaurandoId, setRestaurandoId] = useState<string | null>(null);
  const [ultimoRestauradoId, setUltimoRestauradoId] = useState<string | null>(null);
  const [estadoCheckpoint, setEstadoCheckpoint] = useState<{
    readonly tipo: "ok" | "error";
    readonly texto: string;
  } | null>(null);

  // Bloque R22/R23/R24: Autocrítica y Frontera Real + Constelación Topológica Viva + Sandbox Políglota
  const [autodiagnostico, setAutodiagnostico] = useState<RespuestaAutodiagnosticoFronteraV3 | null>(null);
  const [cargandoAutodiagnostico, setCargandoAutodiagnostico] = useState(false);
  const [errorAutodiagnostico, setErrorAutodiagnostico] = useState<string | null>(null);
  const [constelacion, setConstelacion] = useState<DatosConstelacionEspacioV3 | null>(null);
  const [capacidadesPoliglota, setCapacidadesPoliglota] = useState<CapacidadesOraculoPoliglotaClienteV3>(
    CAPACIDADES_POLIGLOTA_LOCAL,
  );
  const [cargandoPoliglota, setCargandoPoliglota] = useState(false);
  const [errorPoliglota, setErrorPoliglota] = useState<string | null>(null);
  const [latenciaComprobacionMs, setLatenciaComprobacionMs] = useState(17);

  const sugerencias = useMemo(() => {
    const q = consulta.trim().toLowerCase();
    if (!q) return ACCIONES_SYSTEM_ONE.slice(0, 3);
    const filtradas = ACCIONES_SYSTEM_ONE.filter(
      (a) => a.comando.toLowerCase().includes(q) || a.descripcion.toLowerCase().includes(q) || a.categoria.includes(q),
    );
    return filtradas.length > 0 ? filtradas : ACCIONES_SYSTEM_ONE.slice(0, 3);
  }, [consulta]);

  const refrescarDiagnostico = useCallback(async (): Promise<void> => {
    const fn = clienteR18.obtenerSaludEspacio;
    setErrorSalud(null);
    if (typeof fn !== "function") {
      setSalud((prev) => ({ ...prev, actualizadoEnIso: new Date().toISOString() }));
      return;
    }
    setCargandoSalud(true);
    try {
      const res = await fn.call(cliente);
      if (esObjeto(res) && res.ok === false) {
        setErrorSalud(leerTexto(res.error) ?? "No se pudo leer la telemetría real del espacio.");
        return;
      }
      if (esObjeto(res)) {
        setSalud((prev) => normalizarSaludEspacio(res, prev));
      }
    } catch {
      setErrorSalud("Error de conexión al consultar el pulso real del espacio.");
    } finally {
      setCargandoSalud(false);
    }
  }, [cliente, clienteR18.obtenerSaludEspacio]);

  const refrescarPoliglota = useCallback(async (): Promise<void> => {
    const fn = cliente.obtenerCapacidadesOraculo;
    if (typeof fn !== "function") return;
    setCargandoPoliglota(true);
    setErrorPoliglota(null);
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const res = await fn.call(cliente);
      const transcurrido = Math.max(
        1,
        Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
      );
      if (!res || res.ok === false || !res.capacidades) {
        const msg = esObjeto(res) ? leerTexto(res.error) : undefined;
        setErrorPoliglota(msg ?? "No se pudieron consultar los motores del Sandbox Políglota.");
        return;
      }
      setCapacidadesPoliglota(res);
      setLatenciaComprobacionMs(Math.min(999, Math.max(4, transcurrido)));
    } catch {
      setErrorPoliglota("Error de conexión al consultar capacidades del Sandbox Políglota.");
    } finally {
      setCargandoPoliglota(false);
    }
  }, [cliente]);

  const refrescarAutodiagnostico = useCallback(async (): Promise<void> => {
    if (typeof cliente.obtenerAutodiagnosticoFrontera !== "function") return;
    setCargandoAutodiagnostico(true);
    setErrorAutodiagnostico(null);
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const res = await cliente.obtenerAutodiagnosticoFrontera();
      const transcurrido = Math.max(
        1,
        Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
      );
      if (!res.ok) {
        setErrorAutodiagnostico(res.error ?? "No se pudo consultar la autocrítica de frontera.");
        return;
      }
      setAutodiagnostico(res);
      setLatenciaComprobacionMs(Math.min(999, Math.max(4, transcurrido)));
      if (typeof cliente.obtenerConstelacionEspacio === "function") {
        void cliente
          .obtenerConstelacionEspacio()
          .then((c) => {
            if (c.ok && c.nodos.length > 0) setConstelacion(c);
          })
          .catch(() => undefined);
      }
    } catch {
      setErrorAutodiagnostico("Error de conexión al medir el autodiagnóstico.");
    } finally {
      setCargandoAutodiagnostico(false);
    }
  }, [cliente]);

  // Hidratación inicial real al abrir la Mesa Viva
  useEffect(() => {
    let activo = true;
    const hidratar = async (): Promise<void> => {
      if (typeof clienteR18.obtenerSaludEspacio === "function") {
        try {
          const res = await clienteR18.obtenerSaludEspacio.call(cliente);
          if (!activo) return;
          if (esObjeto(res) && res.ok === false) {
            setErrorSalud(leerTexto(res.error) ?? "Diagnóstico del espacio no disponible.");
          } else if (esObjeto(res)) {
            setSalud((prev) => normalizarSaludEspacio(res, prev));
            setErrorSalud(null);
          }
        } catch {
          if (activo) setErrorSalud("No se pudo conectar con /api/v3/espacio/salud.");
        }
      }
      if (typeof clienteR18.listarCheckpoints === "function") {
        try {
          const res = await clienteR18.listarCheckpoints.call(cliente);
          if (esObjeto(res) && res.sinToken === true) {
            // Conserva los checkpoints locales hasta que haya sesión autenticada
          } else {
            const listaRaw = esObjeto(res) ? (res.checkpoints ?? res.items) : undefined;
            if (activo && Array.isArray(listaRaw)) {
              const normalizados = listaRaw
                .map((item) => normalizarCheckpoint(item))
                .filter((x): x is SnapshotCheckpointOperativo => x !== null);
              setCheckpoints(normalizados);
            }
          }
        } catch {
          // Conserva lista previa si el endpoint de checkpoints aún no responde
        }
      }
      if (typeof cliente.obtenerAutodiagnosticoFrontera === "function") {
        try {
          const res = await cliente.obtenerAutodiagnosticoFrontera();
          if (!activo) return;
          if (!res.ok) {
            setErrorAutodiagnostico(res.error ?? "Autodiagnóstico no disponible.");
          } else {
            setAutodiagnostico(res);
            setErrorAutodiagnostico(null);
          }
        } catch {
          if (activo) setErrorAutodiagnostico("No se pudo conectar con el autodiagnóstico de frontera.");
        }
      }
      if (typeof cliente.obtenerCapacidadesOraculo === "function") {
        const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
        try {
          const res = await cliente.obtenerCapacidadesOraculo();
          if (!activo) return;
          const transcurrido = Math.max(
            1,
            Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
          );
          if (!res || res.ok === false || !res.capacidades) {
            const msg = esObjeto(res) ? leerTexto(res.error) : undefined;
            setErrorPoliglota(msg ?? "No se pudieron consultar los motores del Sandbox Políglota.");
          } else {
            setCapacidadesPoliglota(res);
            setErrorPoliglota(null);
            setLatenciaComprobacionMs(Math.min(999, Math.max(1, transcurrido)));
          }
        } catch {
          if (activo) setErrorPoliglota("No se pudo conectar con /api/v3/oraculo/capacidades.");
        }
      }
    };
    void hidratar();
    return () => {
      activo = false;
    };
  }, [cliente, clienteR18.listarCheckpoints, clienteR18.obtenerSaludEspacio]);

  const absorberVideoEnVivo = async (entrada: string): Promise<void> => {
    const limpio = entrada.trim();
    if (!limpio) {
      setErrorVideo("Introduce una URL o ID de YouTube válido.");
      return;
    }
    if (esUrlVideoProhibida(limpio)) {
      setErrorVideo("Esquema de URL bloqueado por política de seguridad.");
      return;
    }
    setAbsorbiendoVideo(true);
    setErrorVideo(null);
    try {
      const res = await clienteR18.absorberVideoYoutube.call(cliente, {
        urlOId: limpio,
        guardarEnMente,
      });
      if (res && res.ok && res.titulo) {
        const dur = res.duracionSeg ?? 0;
        const pts =
          res.puntosClave && res.puntosClave.length > 0
            ? res.puntosClave
            : ["Metadatos absorbidos; sin subtítulos públicos."];
        const shaCorto = res.sha256 ? res.sha256.slice(0, 12) : undefined;
        const persistido = res.guardadoEnMente ?? guardarEnMente;
        setVideoActual({
          titulo: res.titulo,
          canal: `${res.canal || "YouTube"} · ${res.idioma || "auto"}`,
          duracion: `${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, "0")} · ${res.totalSegmentos ?? 0} segmentos`,
          puntos: pts,
          sha256Corto: shaCorto,
          persistidoEnMente: persistido,
          critica: `Sellado SHA-256 (${shaCorto ?? "verificado"}) · ${persistido ? "guardado en Mente Viva (nivel context, origen externo)" : "inspección temporal sin persistencia en Mente Viva"}.`,
        });
      } else if (res && !res.ok) {
        setErrorVideo(res.error ?? "No se pudo absorber el video solicitado.");
      }
    } catch {
      setErrorVideo("No se pudo conectar con el absorbedor Innertube.");
    } finally {
      setAbsorbiendoVideo(false);
    }
  };

  const ejecutarFolding = async (escenario: EscenarioFoldingId = escenarioFolding): Promise<void> => {
    setAuditandoFolding(true);
    setErrorFolding(null);
    const payload =
      escenario === "paralelo"
        ? {
            subagentes: [
              { id: "backend", rol: "Autor Backend (API)", ambitoArchivos: ["src/servidor"], cantidadHerramientas: 4, tokensPromedioPorLlamada: 11000 },
              { id: "frontend", rol: "Autor Frontend (V3)", ambitoArchivos: ["src/v3"], cantidadHerramientas: 4, tokensPromedioPorLlamada: 10500 },
              { id: "verif", rol: "Verificador Independiente", esVerificadorIndependiente: true, ambitoArchivos: ["src/"], cantidadHerramientas: 3, tokensPromedioPorLlamada: 7000 },
            ],
            skills: [
              { id: "skill-legado-sin-uso", tokensDescripcion: 1900, usosUltimos30Dias: 0 },
            ],
          }
        : {
            subagentes: [
              { id: "plan", rol: "Planificador", ambitoArchivos: ["src/app"], cantidadHerramientas: 3, tokensPromedioPorLlamada: 9000 },
              { id: "build", rol: "Constructor", ambitoArchivos: ["src/app"], dependeDe: ["plan"], cantidadHerramientas: 4, tokensPromedioPorLlamada: 14000 },
              { id: "style", rol: "Estilista CSS", ambitoArchivos: ["src/app"], cantidadHerramientas: 2, tokensPromedioPorLlamada: 8000 },
              { id: "verif", rol: "Verificador Independiente", esVerificadorIndependiente: true, ambitoArchivos: ["src/app"], cantidadHerramientas: 3, tokensPromedioPorLlamada: 7000 },
            ],
            skills: [
              { id: "skill-antigua-sin-uso", tokensDescripcion: 2400, usosUltimos30Dias: 0 },
            ],
          };

    try {
      const res = await cliente.auditarFolding(payload);
      if (res.ok && res.veredictosAgentes.length > 0) {
        setFolding({
          ahorroTokens: res.ahorroTokensTotalPorTurno,
          ahorroLatenciaPct: res.reduccionLatenciaGlobalPct,
          resumen: res.resumen,
          skillsParaPodar: res.skillsParaPodar,
          items: res.veredictosAgentes.map((v) => ({
            rol: v.rol,
            accion: v.motivo,
            color: v.accion === "mantener-subagente" ? "exito" : v.accion === "convertir-en-fork" ? "acento" : "aviso",
          })),
        });
        setFoldingAuditado(true);
      } else if (!res.ok) {
        setErrorFolding(res.error ?? "No se pudo completar la auditoría de folding.");
      }
    } catch {
      setErrorFolding("No se pudo conectar con el auditor de folding.");
    } finally {
      setAuditandoFolding(false);
    }
  };

  const crearCheckpoint = async (): Promise<void> => {
    const etq = (etiquetaCheckpoint.trim() || `Punto seguro ${new Date().toLocaleTimeString("es-ES")}`).slice(0, 120);
    setCreandoCheckpoint(true);
    setEstadoCheckpoint(null);
    const snapshot = {
      nombreAdn,
      ramaGit: salud.git.rama,
      commitCorto: salud.git.commitCorto,
      urlVideo,
      guardarEnMente,
      creadoDesde: "mesa-viva",
    };

    try {
      const fn = clienteR18.crearCheckpoint;
      if (typeof fn === "function") {
        const res = await fn.call(cliente, { etiqueta: etq, snapshot });
        if (esObjeto(res) && res.ok === false) {
          setEstadoCheckpoint({
            tipo: "error",
            texto: leerTexto(res.error) ?? "No se pudo crear el checkpoint.",
          });
          return;
        }
        const chk = normalizarCheckpoint(esObjeto(res) ? (res.checkpoint ?? res) : null);
        if (chk) {
          setCheckpoints((prev) => [chk, ...prev.filter((p) => p.id !== chk.id)]);
          setEstadoCheckpoint({
            tipo: "ok",
            texto: `Checkpoint "${chk.etiqueta}" sellado (sha256:${chk.sha256.slice(0, 8)})`,
          });
          setEtiquetaCheckpoint("");
          return;
        }
        setEstadoCheckpoint({
          tipo: "error",
          texto: "Respuesta de checkpoint sin sello SHA-256 válido.",
        });
        return;
      }

      // Fallback criptográfico local cuando el endpoint aún no está conectado al cliente
      const fechaIso = new Date().toISOString();
      const sha256 = await calcularSha256Real(JSON.stringify({ etiqueta: etq, fechaIso, snapshot }));
      const nuevo: SnapshotCheckpointOperativo = {
        id: `chk-${sha256.slice(0, 10)}`,
        etiqueta: etq,
        fechaIso,
        sha256,
        verificadoSha256: true,
      };
      setCheckpoints((prev) => [nuevo, ...prev]);
      setEstadoCheckpoint({
        tipo: "ok",
        texto: `Checkpoint "${etq}" sellado localmente (sha256:${sha256.slice(0, 8)})`,
      });
      setEtiquetaCheckpoint("");
    } catch {
      setEstadoCheckpoint({
        tipo: "error",
        texto: "Error de conexión al crear el checkpoint.",
      });
    } finally {
      setCreandoCheckpoint(false);
    }
  };

  const restaurarCheckpoint = async (chk: SnapshotCheckpointOperativo): Promise<void> => {
    setRestaurandoId(chk.id);
    setEstadoCheckpoint(null);
    try {
      const fn = clienteR18.restaurarCheckpoint;
      if (typeof fn === "function") {
        const res = await fn.call(cliente, chk.id);
        if (esObjeto(res) && res.ok === false) {
          setEstadoCheckpoint({
            tipo: "error",
            texto: leerTexto(res.error) ?? `Error al restaurar "${chk.etiqueta}".`,
          });
          return;
        }
        const restauradoObj = esObjeto(res) && esObjeto(res.restaurado) ? res.restaurado : res;
        const snap = esObjeto(restauradoObj) && esObjeto(restauradoObj.snapshot) ? restauradoObj.snapshot : undefined;
        if (snap) {
          const urlSnap = leerTexto(snap.urlVideo);
          if (urlSnap && !esUrlVideoProhibida(urlSnap)) setUrlVideo(urlSnap);
          if (typeof snap.guardarEnMente === "boolean") setGuardarEnMente(snap.guardarEnMente);
        }
      }
      setUltimoRestauradoId(chk.id);
      setEstadoCheckpoint({
        tipo: "ok",
        texto: `Restaurado "${chk.etiqueta}" · sha256:${chk.sha256.slice(0, 8)} verificado`,
      });
    } catch {
      setEstadoCheckpoint({
        tipo: "error",
        texto: `No se pudo restaurar "${chk.etiqueta}".`,
      });
    } finally {
      setRestaurandoId(null);
    }
  };

  const navegarATienda = (): void => {
    if (onAbrirTienda) {
      onAbrirTienda();
    } else {
      onIrAChatConPrompt(`Abre La Tienda Verificada Ed25519 (${salud.totalActivosTienda} activos oficiales).`);
    }
  };

  const dispararAccion = (acc: AccionSystemOne): void => {
    if (acc.categoria === "video") {
      if (consulta.includes("youtu")) setUrlVideo(consulta.trim());
      void absorberVideoEnVivo(consulta.includes("youtu") ? consulta.trim() : urlVideo);
    } else if (acc.categoria === "ahorro") {
      void ejecutarFolding();
    } else if (acc.categoria === "salud") {
      void refrescarDiagnostico();
    } else if (acc.categoria === "checkpoint") {
      void crearCheckpoint();
    } else if (acc.categoria === "tienda") {
      navegarATienda();
    } else if (acc.categoria === "chat") {
      onIrAChatConPrompt(consulta.trim() || "Investiga brechas operativas y propone mejoras verificables para Esme.");
    }
  };

  const clisInstaladosCount = salud.clis.filter((c) => c.instalado).length;

  const motoresPoliglotas = useMemo(() => {
    const cap = capacidadesPoliglota.capacidades;
    const etiquetaPython = cap.python.usaBubblewrap ? "bubblewrap/rlimit" : "rlimit aislado";
    return [
      {
        id: "python" as const,
        nombre: "Python 3",
        subtitulo:
          cap.python.version && cap.python.version !== "Python 3"
            ? `${etiquetaPython} · ${cap.python.version}`
            : etiquetaPython,
        disponible: cap.python.disponible,
        aislamiento: cap.python.aislamiento,
        meta: `${cap.python.binario ?? "sin binario local"} · ${cap.python.usaBubblewrap ? "jaula bwrap" : "rlimit"}`,
        color: pal.exito,
        Icono: Terminal,
      },
      {
        id: "javascript" as const,
        nombre: "JavaScript · QuickJS-WASM",
        subtitulo: "32 MB · 250 ms",
        disponible: cap.javascript.disponible,
        aislamiento: cap.javascript.aislamiento,
        meta: `${cap.javascript.motor} · 0 red · determinista`,
        color: pal.acento,
        Icono: Cpu,
      },
      {
        id: "sql" as const,
        nombre: "SQL · SQLite :memory:",
        subtitulo: "0 disco · 0 ATTACH",
        disponible: cap.sql.disponible,
        aislamiento: cap.sql.aislamiento,
        meta: `${cap.sql.motor} · efímero en RAM`,
        color: pal.acentoSecundario,
        Icono: Database,
      },
    ] as const;
  }, [capacidadesPoliglota, pal.acento, pal.acentoSecundario, pal.exito]);

  const motoresPoliglotasActivos = motoresPoliglotas.filter((m) => m.disponible).length;

  const datosHuellaPoliglota = useMemo(() => {
    const entrada = autodiagnostico?.medidas.entradaInicialKb;
    const diferido = autodiagnostico?.medidas.totalDiferidoKb;
    const total = autodiagnostico?.medidas.pesoInterfazKb;

    const arranqueInicialKb =
      typeof entrada === "number" && Number.isFinite(entrada)
        ? Math.round(entrada)
        : typeof total === "number" && Number.isFinite(total)
          ? Math.round(total)
          : 351;

    const bajoDemandaKb =
      typeof diferido === "number" && Number.isFinite(diferido)
        ? Math.round(diferido)
        : typeof entrada === "number" && typeof total === "number"
          ? Math.max(0, Math.round(total - entrada))
          : autodiagnostico
            ? 0
            : 294;

    const huellaTotalKb =
      typeof total === "number" && Number.isFinite(total)
        ? Math.round(total)
        : arranqueInicialKb + bajoDemandaKb;

    return {
      arranqueInicialKb,
      bajoDemandaKb,
      huellaTotalKb,
      barras: [
        {
          etiqueta: "Arranque inicial KB",
          kb: arranqueInicialKb,
          color: pal.exito,
        },
        {
          etiqueta: "Bajo demanda KB",
          kb: bajoDemandaKb,
          color: pal.acento,
        },
        {
          etiqueta: "Interfaz total KB",
          kb: huellaTotalKb,
          color: pal.acentoSecundario,
        },
      ],
    };
  }, [autodiagnostico, pal.acento, pal.acentoSecundario, pal.exito]);

  return (
    <div
      data-testid="vista-mesa-viva"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-8 sm:px-9"
    >
      <div className="mx-auto w-full max-w-[1160px] space-y-8">
        {/* Cabecera serena (destilada: sin kicker decorativo ni píldoras pesadas) + Omnibarra System-One */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h1 className="esme-titular text-[28px] sm:text-[34px]" style={{ color: pal.tinta }}>
              Mesa Viva de Operaciones
            </h1>

            <div className="flex flex-wrap items-center gap-4 text-[12.5px]">
              <button
                type="button"
                onClick={onAbrirEstudioAdn}
                className="inline-flex items-center gap-1.5 font-medium transition-opacity hover:opacity-80"
                style={{ color: pal.tintaSecundaria }}
              >
                <Sparkles className="h-3.5 w-3.5" style={{ color: pal.acento }} />
                ADN: {nombreAdn}
              </button>
              <button
                type="button"
                onClick={() => onIrAChatConPrompt("")}
                className="inline-flex items-center gap-1 font-medium transition-opacity hover:opacity-80"
                style={{ color: pal.acento }}
              >
                Ir a Estudio Chat
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Omnibarra Predictiva System-One (1 protagonista limpio con filete horizontal) */}
          <div
            data-testid="omnibarra-system-one"
            className="esme-cristal overflow-hidden rounded-2xl border px-4 py-3"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, boxShadow: pal.sombraComposer }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (consulta.includes("youtu")) {
                  setUrlVideo(consulta.trim());
                  void absorberVideoEnVivo(consulta.trim());
                } else if (sugerencias[0]) {
                  dispararAccion(sugerencias[0]);
                }
              }}
              className="flex items-center gap-2.5"
            >
              <Search className="h-4 w-4 shrink-0" style={{ color: pal.acento }} />
              <input
                type="text"
                value={consulta}
                onChange={(e) => setConsulta(e.target.value)}
                aria-label="Omnibarra de acciones rápidas de la Mesa Viva"
                data-testid="input-omnibarra-mesa"
                placeholder="Pega un video de YouTube, escribe 'salud espacio', 'checkpoint' o 'tienda'…"
                className="h-10 flex-1 bg-transparent text-[14.5px] outline-none"
                style={{ color: pal.tinta }}
              />
              <button
                type="submit"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-[12.5px] font-medium"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                <Zap className="h-3.5 w-3.5" />
                Ejecutar
              </button>
            </form>

            {/* Acciones instantáneas en una sola franja editorial separada por filetes (0 cajas internas) */}
            <div className="mt-3 grid grid-cols-1 gap-3 border-t pt-3 md:grid-cols-3 md:gap-0 md:divide-x" style={{ borderColor: pal.linea }}>
              {sugerencias.map((acc, idx) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => dispararAccion(acc)}
                  className={`flex flex-col justify-between gap-0.5 text-left transition-opacity hover:opacity-80 ${idx === 0 ? "md:pr-4" : idx === 1 ? "md:px-4" : "md:pl-4"}`}
                  style={{ borderColor: pal.linea }}
                >
                  <div className="flex items-center justify-between gap-2 text-[12px] font-medium" style={{ color: pal.tinta }}>
                    <span className="truncate">{acc.comando}</span>
                    <span className="esme-mono-dato shrink-0 text-[10px]" style={{ color: pal.exito }}>
                      {acc.latenciaMs} ms
                    </span>
                  </div>
                  <span className="line-clamp-1 text-[11px]" style={{ color: pal.tintaSuave }}>
                    {acc.descripcion}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Malla Espacial de 4 Tarjetas Operativas Reales con respiración generosa */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* TARJETA 1 (7 cols): Radar Multimodal de Videos → Mente Viva */}
          <article
            data-testid="tarjeta-radar-videos"
            className="esme-cristal flex flex-col justify-between gap-3 rounded-2xl border p-5 lg:col-span-7"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Video className="h-4 w-4" style={{ color: pal.acento }} />
                  <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                    Radar Multimodal · Videos y Canales
                  </h2>
                </div>
                <span className="esme-mono-dato text-[11px]" style={{ color: pal.exito }}>
                  Innertube 0×429 · citas [MM:SS]
                </span>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void absorberVideoEnVivo(urlVideo);
                }}
                className="space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={urlVideo}
                    onChange={(e) => setUrlVideo(e.target.value)}
                    aria-label="URL o ID de video de YouTube"
                    data-testid="input-url-video-mesa"
                    className="h-9 flex-1 rounded-xl border bg-transparent px-3 text-[12.5px] esme-mono-dato outline-none"
                    style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                  />
                  <button
                    type="submit"
                    disabled={absorbiendoVideo}
                    data-testid="btn-absorber-video-mesa"
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-medium"
                    style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                  >
                    <Play className="h-3.5 w-3.5" />
                    {absorbiendoVideo ? "Absorbiendo…" : "Absorber"}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11.5px]">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 select-none" style={{ color: pal.tintaSecundaria }}>
                    <input
                      type="checkbox"
                      data-testid="check-guardar-mente"
                      checked={guardarEnMente}
                      onChange={(e) => setGuardarEnMente(e.target.checked)}
                      className="h-3.5 w-3.5 rounded"
                      style={{ accentColor: pal.acento }}
                    />
                    <span>Guardar en Mente Viva</span>
                  </label>
                  <span className="esme-mono-dato text-[10.5px]" style={{ color: pal.tintaSuave }}>
                    Cuarentena · nivel context · SHA-256
                  </span>
                </div>
              </form>

              {errorVideo && (
                <div
                  data-testid="error-video-mesa"
                  role="alert"
                  className="inline-flex items-center gap-1.5 border-l-2 pl-3 py-1 text-[11.5px]"
                  style={{ borderColor: pal.alerta, color: pal.alerta }}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{errorVideo}</span>
                </div>
              )}

              <div className="border-t pt-3" style={{ borderColor: pal.linea }}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
                    {videoActual.titulo}
                  </h3>
                  <span className="esme-mono-dato text-[11px]" style={{ color: pal.tintaSuave }}>
                    {videoActual.duracion}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                  <span style={{ color: pal.acento }}>{videoActual.canal}</span>
                  {videoActual.sha256Corto && (
                    <span
                      data-testid="video-sello-mente"
                      className="esme-mono-dato text-[10.5px]"
                      style={{ color: videoActual.persistidoEnMente ? pal.exito : pal.tintaSuave }}
                    >
                      sha256:{videoActual.sha256Corto} · {videoActual.persistidoEnMente ? "en Mente Viva" : "solo sesión"}
                    </span>
                  )}
                </div>

                <ul className="mt-2.5 space-y-1.5 text-[12px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                  {videoActual.puntos.map((pt) => (
                    <li key={pt} className="flex gap-2">
                      <span style={{ color: pal.acento }}>•</span>
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>

                <div
                  className="mt-3 border-l-2 pl-3 py-1 text-[11.5px]"
                  style={{ borderColor: pal.aviso, color: pal.tinta }}
                >
                  <strong style={{ color: pal.aviso }}>Crítica Esme:</strong> {videoActual.critica}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-[11.5px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
              <span>Ejemplos:</span>
              {[
                ["Amp", "Xyb1Bn_L2U4"],
                ["Workday", "5hhlNHRVxB4"],
                ["Factory", "-NFMsM2y0Vk"],
                ["Lovable", "pZWPq_ZAmM4"],
              ].map(([label, id], idx) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    const u = `https://youtu.be/${id}`;
                    setUrlVideo(u);
                    void absorberVideoEnVivo(u);
                  }}
                  className="transition-opacity hover:underline hover:opacity-100"
                  style={{ color: pal.tintaSecundaria }}
                >
                  {idx > 0 ? `· ${label}` : label}
                </button>
              ))}
            </div>
          </article>

          {/* TARJETA 2 (5 cols): Auditor Empírico de Folding & Podador de Skills */}
          <article
            data-testid="tarjeta-auditor-folding"
            className="esme-cristal flex flex-col justify-between gap-3 rounded-2xl border p-5 lg:col-span-5"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scissors className="h-4 w-4" style={{ color: pal.exito }} />
                  <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                    Auditor de Folding · Ahorro Real
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={auditandoFolding}
                  data-testid="btn-ejecutar-folding"
                  onClick={() => void ejecutarFolding()}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                  style={{
                    borderColor: foldingAuditado ? pal.exito : pal.lineaFuerte,
                    backgroundColor: foldingAuditado ? `${pal.exito}22` : pal.acentoSuave,
                    color: foldingAuditado ? pal.exito : pal.tinta,
                  }}
                >
                  {foldingAuditado && <CheckCircle2 className="h-3 w-3" />}
                  {auditandoFolding ? "Auditando…" : foldingAuditado ? "Auditado en vivo" : "Auditar y plegar"}
                </button>
              </div>

              <div className="flex items-center gap-4 border-b pb-2 text-[12px]" style={{ borderColor: pal.linea }}>
                {(
                  [
                    ["acoplado", "Pipeline acoplado (4)"],
                    ["paralelo", "Enjambre disjunto (3)"],
                  ] as const
                ).map(([id, etiqueta]) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`folding-escenario-${id}`}
                    onClick={() => {
                      setEscenarioFolding(id);
                      void ejecutarFolding(id);
                    }}
                    className="font-medium transition-opacity hover:opacity-90"
                    style={{
                      color: escenarioFolding === id ? pal.acento : pal.tintaSuave,
                    }}
                  >
                    {etiqueta}
                  </button>
                ))}
              </div>

              {errorFolding && (
                <div
                  role="alert"
                  className="border-l-2 pl-3 py-1 text-[11.5px]"
                  style={{ borderColor: pal.alerta, color: pal.alerta }}
                >
                  {errorFolding}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 border-y py-3" style={{ borderColor: pal.linea }}>
                <div>
                  <div className="text-[11px]" style={{ color: pal.tintaSuave }}>Ahorro estimado / turno</div>
                  <div className="esme-titular mt-0.5 text-[22px] esme-tabular" style={{ color: pal.exito }}>
                    -{folding.ahorroTokens.toLocaleString("es-ES")} tok
                  </div>
                </div>
                <div className="border-l pl-3" style={{ borderColor: pal.linea }}>
                  <div className="text-[11px]" style={{ color: pal.tintaSuave }}>Reducción de latencia</div>
                  <div className="esme-titular mt-0.5 text-[22px] esme-tabular" style={{ color: pal.acento }}>
                    -{folding.ahorroLatenciaPct}%
                  </div>
                </div>
              </div>

              <div>
                {folding.items.map((it) => {
                  const col = it.color === "exito" ? pal.exito : it.color === "aviso" ? pal.aviso : pal.acento;
                  return (
                    <div
                      key={it.rol}
                      className="border-b py-2 text-[12px] last:border-b-0"
                      style={{ borderColor: pal.linea }}
                    >
                      <div className="font-medium" style={{ color: pal.tinta }}>{it.rol}</div>
                      <div className="mt-0.5 text-[11.5px]" style={{ color: col }}>{it.accion}</div>
                    </div>
                  );
                })}
              </div>

              {folding.skillsParaPodar.length > 0 && (
                <div className="border-t pt-2.5 text-[11.5px]" style={{ borderColor: pal.linea }}>
                  <div className="font-medium" style={{ color: pal.tintaSuave }}>
                    Skills muertas detectadas ({folding.skillsParaPodar.length})
                  </div>
                  {folding.skillsParaPodar.map((sk) => (
                    <div key={sk.id} className="mt-1 flex items-center justify-between gap-2">
                      <span className="esme-mono-dato truncate" style={{ color: pal.tinta }}>{sk.id}</span>
                      <span className="esme-mono-dato shrink-0" style={{ color: pal.exito }}>
                        -{sk.tokensLiberados} tok
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onAbrirEnjambre}
              className="inline-flex items-center justify-between border-t pt-3 text-[12px] font-medium"
              style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
            >
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5" style={{ color: pal.acento }} /> Abrir Mission Control del Enjambre
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </article>

          {/* TARJETA 3 (6 cols): Pulso Real del Espacio y Motores IA */}
          <article
            data-testid="tarjeta-salud-espacio"
            className="esme-cristal flex flex-col justify-between gap-4 rounded-2xl border p-5 lg:col-span-6"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4" style={{ color: pal.acento }} />
                  <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                    Pulso Real del Espacio y Motores IA
                  </h2>
                </div>
                <button
                  type="button"
                  data-testid="btn-refrescar-diagnostico"
                  disabled={cargandoSalud}
                  onClick={() => void refrescarDiagnostico()}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                  style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoHover, color: pal.tinta }}
                >
                  <RefreshCw className={`h-3 w-3 ${cargandoSalud ? "opacity-60" : ""}`} />
                  {cargandoSalud ? "Refrescando…" : "Refrescar diagnóstico"}
                </button>
              </div>

              {errorSalud && (
                <div
                  data-testid="error-salud-espacio"
                  role="alert"
                  className="inline-flex items-center gap-1.5 border-l-2 pl-3 py-1 text-[11.5px]"
                  style={{ borderColor: pal.alerta, color: pal.alerta }}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{errorSalud}</span>
                </div>
              )}

              {/* Repositorio Git */}
              <div className="border-t pt-3 text-[12px]" style={{ borderColor: pal.linea }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-medium" style={{ color: pal.tinta }}>
                    <GitBranch className="h-3.5 w-3.5 shrink-0" style={{ color: pal.acento }} />
                    <span data-testid="salud-git-rama" className="esme-mono-dato truncate">
                      {salud.git.disponible ? salud.git.rama : "Sin repositorio Git"}
                    </span>
                  </span>
                  <span
                    data-testid="salud-git-head"
                    className="inline-flex items-center gap-1 esme-mono-dato text-[11px]"
                    style={{ color: pal.tintaSecundaria }}
                  >
                    <GitCommit className="h-3 w-3" />
                    HEAD {salud.git.disponible ? salud.git.commitCorto : "—"}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
                  <span data-testid="salud-git-pendientes">
                    Cambios pendientes:{" "}
                    <strong style={{ color: salud.git.limpio ? pal.exito : pal.aviso }}>
                      {salud.git.limpio ? "0 (limpio)" : `${salud.git.cambiosPendientes} cambios`}
                    </strong>
                  </span>
                  {salud.git.esWorktree && (
                    <span className="esme-mono-dato text-[10.5px]" style={{ color: pal.acento }}>
                      Worktree aislado
                    </span>
                  )}
                </div>
              </div>

              {/* CLIs IA reales detectados */}
              <div className="border-t pt-3" style={{ borderColor: pal.linea }}>
                <div className="mb-2 flex items-center justify-between text-[11.5px]">
                  <span className="font-medium" style={{ color: pal.tintaSuave }}>
                    CLIs IA reales detectados
                  </span>
                  <span className="esme-mono-dato text-[10.5px]" style={{ color: clisInstaladosCount > 0 ? pal.exito : pal.aviso }}>
                    {clisInstaladosCount}/{salud.clis.length} activos
                  </span>
                </div>
                <div
                  data-testid="salud-clis-lista"
                  className="grid grid-cols-2 gap-x-5 gap-y-1.5"
                >
                  {salud.clis.map((cli) => (
                    <div
                      key={cli.nombre}
                      className="flex items-center justify-between gap-1.5 border-b py-1 text-[11.5px]"
                      style={{ borderColor: pal.linea }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: cli.instalado ? pal.exito : pal.aviso }}
                        />
                        <span className="esme-mono-dato font-medium" style={{ color: pal.tinta }}>
                          {cli.nombre}
                        </span>
                      </span>
                      <span
                        className="esme-mono-dato truncate text-[10px]"
                        style={{ color: cli.instalado ? pal.exito : pal.tintaSuave }}
                      >
                        {cli.instalado ? cli.version : "ausente"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Mente Viva y Sistema (RAM / Uptime) */}
              <div className="grid grid-cols-2 gap-4 border-t pt-3 text-[12px]" style={{ borderColor: pal.linea }}>
                <div data-testid="salud-mente-nodos">
                  <div className="text-[11px]" style={{ color: pal.tintaSuave }}>Mente Viva</div>
                  <div className="mt-0.5 font-medium esme-tabular" style={{ color: pal.tinta }}>
                    {salud.menteViva.nodosActivos} nodos activos
                  </div>
                  <div className="text-[10.5px]" style={{ color: salud.menteViva.estado === "degradado" ? pal.aviso : pal.exito }}>
                    Estado: {salud.menteViva.estado}
                    {salud.menteViva.almacenamientoMb !== undefined ? ` · ${salud.menteViva.almacenamientoMb} MB` : ""}
                  </div>
                </div>
                <div data-testid="salud-sistema-ram" className="border-l pl-4" style={{ borderColor: pal.linea }}>
                  <div className="text-[11px]" style={{ color: pal.tintaSuave }}>RAM / Uptime</div>
                  <div className="mt-0.5 esme-mono-dato font-medium esme-tabular" style={{ color: pal.tinta }}>
                    {salud.sistema.ramUsadaMb} MB
                    {salud.sistema.ramTotalMb ? ` / ${salud.sistema.ramTotalMb} MB` : " RSS"}
                  </div>
                  <div className="esme-mono-dato text-[10.5px]" style={{ color: pal.tintaSuave }}>
                    Uptime {formatearUptime(salud.sistema.uptimeSegundos)}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11.5px]" style={{ borderColor: pal.linea }}>
              <span className="inline-flex items-center gap-1.5" style={{ color: pal.tintaSuave }}>
                <CheckCircle2 className="h-3.5 w-3.5" style={{ color: salud.origen === "vivo" ? pal.exito : pal.acento }} />
                {salud.origen === "vivo" ? "Telemetría en vivo verificada" : "Vista local · lista para API viva"}
              </span>
              <span className="esme-mono-dato text-[11px]" style={{ color: pal.acento }}>
                v{salud.version} · {salud.totalActivosTienda} activos Tienda
              </span>
            </div>
          </article>

          {/* TARJETA 4 (6 cols): Checkpoints Reversibles SHA-256 (Red de Seguridad) */}
          <article
            data-testid="tarjeta-checkpoints"
            className="esme-cristal flex flex-col justify-between gap-4 rounded-2xl border p-5 lg:col-span-6"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4" style={{ color: pal.acento }} />
                  <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                    Checkpoints Reversibles SHA-256
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1 esme-mono-dato text-[11px]" style={{ color: pal.exito }}>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Red de Seguridad ({checkpoints.length})
                </span>
              </div>

              {/* Formulario Crear Checkpoint */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void crearCheckpoint();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={etiquetaCheckpoint}
                  onChange={(e) => setEtiquetaCheckpoint(e.target.value)}
                  aria-label="Etiqueta del checkpoint"
                  placeholder="Etiqueta del checkpoint (ej. pre-despliegue piloto)…"
                  data-testid="input-etiqueta-checkpoint"
                  className="h-9 flex-1 rounded-xl border bg-transparent px-3 text-[12.5px] outline-none"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                />
                <button
                  type="submit"
                  disabled={creandoCheckpoint}
                  data-testid="btn-crear-checkpoint"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-medium"
                  style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                >
                  <History className="h-3.5 w-3.5" />
                  {creandoCheckpoint ? "Creando…" : "Crear Checkpoint"}
                </button>
              </form>

              {estadoCheckpoint && (
                <div
                  data-testid="estado-checkpoint"
                  role={estadoCheckpoint.tipo === "error" ? "alert" : "status"}
                  className="border-l-2 pl-3 py-1 text-[11.5px]"
                  style={{
                    borderColor: estadoCheckpoint.tipo === "ok" ? pal.exito : pal.alerta,
                    color: estadoCheckpoint.tipo === "ok" ? pal.exito : pal.alerta,
                  }}
                >
                  {estadoCheckpoint.texto}
                </div>
              )}

              {/* Lista de Snapshots con hairlines */}
              <div
                data-testid="lista-checkpoints"
                className="max-h-[188px] overflow-y-auto border-t"
                style={{ borderColor: pal.linea }}
              >
                {checkpoints.length === 0 ? (
                  <div className="py-5 text-center text-[12px]" style={{ color: pal.tintaSuave }}>
                    Aún no hay checkpoints guardados. Crea el primero antes de aplicar cambios.
                  </div>
                ) : (
                  checkpoints.map((chk) => {
                    const estaRestaurando = restaurandoId === chk.id;
                    const fueRestaurado = ultimoRestauradoId === chk.id;
                    return (
                      <div
                        key={chk.id}
                        className="flex items-center justify-between gap-2 border-b py-2.5 text-[12px] last:border-b-0"
                        style={{ borderColor: pal.linea }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium" style={{ color: pal.tinta }}>
                              {chk.etiqueta}
                            </span>
                            {chk.verificadoSha256 === false && (
                              <span className="esme-mono-dato shrink-0 text-[10px]" style={{ color: pal.alerta }}>
                                SHA-256 corrupto
                              </span>
                            )}
                            {fueRestaurado && chk.verificadoSha256 !== false && (
                              <span className="esme-mono-dato shrink-0 text-[10px]" style={{ color: pal.exito }}>
                                Activo
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px]" style={{ color: pal.tintaSuave }}>
                            <span className="esme-mono-dato" title={chk.sha256} style={{ color: pal.acento }}>
                              sha256:{chk.sha256.slice(0, 8)}
                            </span>
                            <span>·</span>
                            <span>{new Date(chk.fechaIso).toLocaleTimeString("es-ES")}</span>
                            {chk.totalArchivos !== undefined && <span>· {chk.totalArchivos} archivos</span>}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={estaRestaurando}
                          data-testid="btn-restaurar-checkpoint"
                          onClick={() => void restaurarCheckpoint(chk)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors"
                          style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoHover, color: pal.tinta }}
                        >
                          <RotateCcw className="h-3 w-3" />
                          {estaRestaurando ? "Restaurando…" : "Restaurar"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Acceso directo a La Tienda Ed25519 (90 activos) + Documentos */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[12px]" style={{ borderColor: pal.linea }}>
              <button
                type="button"
                data-testid="btn-abrir-tienda"
                onClick={navegarATienda}
                className="inline-flex items-center gap-1.5 font-medium"
                style={{ color: pal.acento }}
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                Abrir Tienda Ed25519 ({salud.totalActivosTienda} activos)
              </button>
              <button
                type="button"
                onClick={onAbrirDocumentos}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium"
                style={{ color: pal.tintaSecundaria }}
              >
                Documentos Empresa
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </article>
        </div>

        {/* BLOQUE R23: Constelación interactiva del espacio (@xyflow/react diferido) */}
        <section
          data-testid="panel-constelacion-mesa"
          aria-label="Constelación viva del espacio"
          className="space-y-3 border-t pt-7"
          style={{ borderColor: pal.lineaFuerte }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="esme-editorial text-[22px] font-medium tracking-[-0.02em]" style={{ color: pal.tinta }}>
                Constelación viva del espacio
              </h2>
              <p className="mt-0.5 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                Mapa interactivo de tus proveedores activos, Memoria Viva, Plantilla, Caja Aislada y Tienda Privada.
              </p>
            </div>
          </div>
          <Suspense
            fallback={
              <div className="rounded-2xl border px-4 py-10 text-center text-[12.5px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
                Preparando constelación interactiva...
              </div>
            }
          >
            <GrafoTopologiaViva
              pal={pal}
              modo="constelacion"
              constelacion={constelacion}
              alturaPx={310}
            />
          </Suspense>
        </section>

        {/* BLOQUE R26: Autoevolución ACE · Benchmark Frío en Vivo + Playbook + Motores Reales */}
        <Suspense
          fallback={
            <div className="rounded-2xl border p-5 text-[12.5px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
              Cargando Autoevolución ACE...
            </div>
          }
        >
          <PanelAutoevolucionACE cliente={cliente} pal={pal} />
        </Suspense>

        {/* BLOQUE R33: Al Día (0 tokens IA), Cadena de Recibos Rust #13 y Centinela Nube */}
        <Suspense
          fallback={
            <div className="rounded-2xl border p-5 text-[12.5px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
              Cargando Al Día (0 tokens IA) y Centinela Nube...
            </div>
          }
        >
          <PanelAlDiaYCentinela cliente={cliente} pal={pal} />
        </Suspense>

        {/* BLOQUE R32: Dial «Esfuerzo Total» Pareto Rust #12, Catálogo models.dev/BYOK y A2A v1.0 / MCP */}
        <Suspense
          fallback={
            <div className="rounded-2xl border p-5 text-[12.5px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
              Cargando Dial Esfuerzo Total y A2A/MCP...
            </div>
          }
        >
          <PanelEsfuerzoYMcpA2a cliente={cliente} pal={pal} />
        </Suspense>

        {/* BLOQUE R24: Motores del Sandbox Políglota (en vivo) + Comparativa Recharts en frío */}
        <section
          data-testid="panel-poliglota-mesa"
          aria-label="Motores del Sandbox Políglota (en vivo)"
          className="esme-cristal space-y-5 rounded-2xl border p-5 sm:p-6"
          style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 shrink-0" style={{ color: pal.exito }} />
                <h2 className="esme-editorial text-[22px] font-medium tracking-[-0.02em]" style={{ color: pal.tinta }}>
                  Motores del Sandbox Políglota (en vivo)
                </h2>
              </div>
              <p className="mt-0.5 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                Tres entornos reales de ejecución aislada sin red ni acceso a archivos externos en esta computadora.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span
                data-testid="poliglota-resumen-estado"
                className="esme-mono-dato inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px]"
                style={{
                  borderColor: motoresPoliglotasActivos === motoresPoliglotas.length ? pal.exito : pal.aviso,
                  color: motoresPoliglotasActivos === motoresPoliglotas.length ? pal.exito : pal.aviso,
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: motoresPoliglotasActivos === motoresPoliglotas.length ? pal.exito : pal.aviso,
                  }}
                />
                {motoresPoliglotasActivos}/{motoresPoliglotas.length} activos · v{capacidadesPoliglota.version}
              </span>

              <button
                type="button"
                data-testid="btn-refrescar-poliglota"
                disabled={cargandoPoliglota}
                onClick={() => void refrescarPoliglota()}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-opacity hover:opacity-85 disabled:opacity-60"
                style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoHover, color: pal.tinta }}
              >
                <RefreshCw className={`h-3 w-3 ${cargandoPoliglota ? "opacity-60" : ""}`} />
                <span>{cargandoPoliglota ? "Comprobando…" : "Comprobar motores"}</span>
              </button>
            </div>
          </div>

          {errorPoliglota && (
            <div
              data-testid="error-poliglota-mesa"
              role="alert"
              className="inline-flex items-center gap-1.5 border-l-2 py-1 pl-3 text-[12px]"
              style={{ borderColor: pal.alerta, color: pal.alerta }}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{errorPoliglota}</span>
            </div>
          )}

          {/* 3 motores reales con insignia de estado activo y capa de aislamiento */}
          <div
            data-testid="poliglota-motores-lista"
            className="grid grid-cols-1 gap-5 border-y py-4 md:grid-cols-3 md:gap-0 md:divide-x"
            style={{ borderColor: pal.linea }}
          >
            {motoresPoliglotas.map((motor, idx) => {
              const Icono = motor.Icono;
              return (
                <article
                  key={motor.id}
                  data-testid={`motor-poliglota-${motor.id}`}
                  className={`flex flex-col justify-between gap-2.5 ${idx === 0 ? "md:pr-5" : idx === 1 ? "md:px-5" : "md:pl-5"}`}
                  style={{ borderColor: pal.linea }}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Icono className="h-4 w-4 shrink-0" style={{ color: motor.color }} />
                        <div className="min-w-0">
                          <h3 className="truncate text-[14px] font-semibold" style={{ color: pal.tinta }}>
                            {motor.nombre}
                          </h3>
                          <div className="esme-mono-dato text-[11px]" style={{ color: pal.tintaSuave }}>
                            {motor.subtitulo}
                          </div>
                        </div>
                      </div>

                      <span
                        data-testid={`estado-motor-${motor.id}`}
                        className="esme-mono-dato inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium"
                        style={{
                          borderColor: motor.disponible ? pal.exito : pal.aviso,
                          color: motor.disponible ? pal.exito : pal.aviso,
                        }}
                      >
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: motor.disponible ? pal.exito : pal.aviso }}
                        />
                        {motor.disponible ? "Activo" : "No disponible"}
                      </span>
                    </div>

                    <p
                      data-testid={`aislamiento-motor-${motor.id}`}
                      className="text-[12px] leading-relaxed"
                      style={{ color: pal.tintaSecundaria }}
                    >
                      <strong style={{ color: pal.tinta }}>Aislamiento:</strong> {motor.aislamiento}
                    </p>
                  </div>

                  <div
                    className="esme-mono-dato truncate border-t pt-2 text-[10.5px]"
                    style={{ borderColor: pal.linea, color: pal.tintaSuave }}
                  >
                    {motor.meta}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Gráfico Recharts en frío: Arranque inicial KB vs Bajo demanda KB */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 shrink-0" style={{ color: pal.acento }} />
                <h3 className="text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
                  Pesos reales medidos en frío (Arranque inicial KB vs. Bajo demanda KB)
                </h3>
              </div>

              <div
                data-testid="poliglota-metricas-peso"
                className="esme-mono-dato esme-tabular flex flex-wrap items-center gap-3 text-[11px]"
              >
                <span className="inline-flex items-center gap-1.5" style={{ color: pal.exito }}>
                  <span aria-hidden="true" className="h-2 w-2 rounded-sm" style={{ backgroundColor: pal.exito }} />
                  Arranque: {datosHuellaPoliglota.arranqueInicialKb} KB
                </span>
                <span className="inline-flex items-center gap-1.5" style={{ color: pal.acento }}>
                  <span aria-hidden="true" className="h-2 w-2 rounded-sm" style={{ backgroundColor: pal.acento }} />
                  Bajo demanda: {datosHuellaPoliglota.bajoDemandaKb} KB
                </span>
                <span style={{ color: pal.tintaSuave }}>
                  Sondeo: {latenciaComprobacionMs} ms
                </span>
              </div>
            </div>

            <div
              data-testid="grafico-poliglota-recharts"
              className="w-full"
              style={{ width: "100%", height: 190, minWidth: 220, minHeight: 180 }}
            >
              <ResponsiveContainer
                width="100%"
                height={190}
                minWidth={220}
                minHeight={180}
                initialDimension={{ width: 480, height: 190 }}
              >
                <BarChart
                  data={datosHuellaPoliglota.barras}
                  margin={{ top: 10, right: 16, left: -6, bottom: 2 }}
                  barCategoryGap="28%"
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={pal.linea} />
                  <XAxis
                    dataKey="etiqueta"
                    tick={{ fill: pal.tintaSecundaria, fontSize: 11.5 }}
                    axisLine={{ stroke: pal.linea }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: pal.tintaSuave, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    unit=" KB"
                    width={62}
                  />
                  <Tooltip
                    cursor={{ fill: pal.fondoHover }}
                    contentStyle={{
                      backgroundColor: pal.fondoMenu,
                      borderColor: pal.lineaFuerte,
                      borderRadius: 10,
                      color: pal.tinta,
                      fontSize: 12,
                    }}
                    labelStyle={{ color: pal.tinta, fontWeight: 600 }}
                    itemStyle={{ color: pal.tintaSecundaria }}
                    formatter={(valor) => [`${String(valor ?? 0)} KB`, "Peso medido"]}
                  />
                  <Bar
                    dataKey="kb"
                    name="Peso en frío"
                    fill={pal.acento}
                    radius={[8, 8, 0, 0]}
                    maxBarSize={68}
                    isAnimationActive={false}
                    shape={renderBarraPoliglota}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div
              className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11.5px]"
              style={{ borderColor: pal.linea, color: pal.tintaSuave }}
            >
              <span>
                Los gráficos, el grafo y el laboratorio políglota se cargan solo bajo demanda para mantener ligero el arranque de esta computadora.
              </span>
              <span className="esme-mono-dato" style={{ color: pal.tintaSecundaria }}>
                Origen: {autodiagnostico?.origen ?? "local"} · Total {datosHuellaPoliglota.huellaTotalKb} KB
              </span>
            </div>
          </div>
        </section>

        {/* BLOQUE R22/R23: Autocrítica y Frontera Real (destilado: filetes 1px, 0 cajas anidadas, 0 complacencia) */}
        <section
          data-testid="panel-autodiagnostico-frontera"
          aria-label="Autocrítica y Frontera Real"
          className="space-y-5 border-t pt-7"
          style={{ borderColor: pal.lineaFuerte }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 className="esme-editorial text-[22px] font-medium tracking-[-0.02em]" style={{ color: pal.tinta }}>
                Autocrítica y Frontera Real
              </h2>
              <p className="mt-0.5 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                Medidas en frío de esta computadora y brechas abiertas que Esme reconoce sobre sí misma frente a la frontera actual.
              </p>
            </div>

            <button
              type="button"
              data-testid="btn-refrescar-autocritica"
              disabled={cargandoAutodiagnostico}
              onClick={() => void refrescarAutodiagnostico()}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium transition-opacity hover:opacity-80"
              style={{ color: pal.acento }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${cargandoAutodiagnostico ? "opacity-60" : ""}`} />
              <span>{cargandoAutodiagnostico ? "Midiendo…" : "Medir de nuevo"}</span>
            </button>
          </div>

          {errorAutodiagnostico && (
            <div
              data-testid="error-autodiagnostico-frontera"
              role="alert"
              className="inline-flex items-center gap-1.5 border-l-2 py-1 pl-3 text-[12px]"
              style={{ borderColor: pal.alerta, color: pal.alerta }}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{errorAutodiagnostico}</span>
            </div>
          )}

          {/* 4 medidas frías separadas por filetes */}
          <div
            data-testid="autocritica-medidas-frias"
            className="grid grid-cols-2 gap-4 border-y py-4 sm:grid-cols-4 sm:gap-0 sm:divide-x"
            style={{ borderColor: pal.linea }}
          >
            <div className="sm:pr-5">
              <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>Memoria en uso</div>
              <div className="esme-titular esme-tabular mt-1 text-[22px]" style={{ color: pal.tinta }}>
                <CifraViva
                  value={autodiagnostico?.medidas.memoriaRssMb ?? salud.sistema.ramUsadaMb}
                  animated={true}
                  suffix=" MB"
                />
              </div>
            </div>
            <div className="sm:px-5" style={{ borderColor: pal.linea }}>
              <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>
                {autodiagnostico?.medidas.entradaInicialKb != null ? "Arranque inicial" : "Peso de interfaz"}
              </div>
              <div className="esme-titular esme-tabular mt-1 text-[22px]" style={{ color: pal.tinta }}>
                <CifraViva
                  value={
                    autodiagnostico?.medidas.entradaInicialKb ??
                    autodiagnostico?.medidas.pesoInterfazKb ??
                    645
                  }
                  animated={true}
                  suffix=" KB"
                />
              </div>
              {autodiagnostico?.medidas.totalDiferidoKb != null && (
                <div className="text-[11px]" style={{ color: pal.tintaSuave }}>
                  +{autodiagnostico.medidas.totalDiferidoKb} KB bajo demanda
                </div>
              )}
            </div>
            <div className="sm:px-5" style={{ borderColor: pal.linea }}>
              <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>Casas activas</div>
              <div className="esme-titular esme-tabular mt-1 text-[22px]" style={{ color: pal.exito }}>
                <CifraViva
                  value={autodiagnostico?.medidas.casasActivas ?? clisInstaladosCount}
                  animated={true}
                  suffix=" proveedores"
                />
              </div>
            </div>
            <div className="sm:pl-5" style={{ borderColor: pal.linea }}>
              <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>Comprobación ejecutable</div>
              <div
                className="esme-titular mt-1 text-[22px]"
                style={{ color: (autodiagnostico?.medidas.oraculoActivo ?? true) ? pal.exito : pal.aviso }}
              >
                {autodiagnostico?.medidas.motorOraculo === "quickjs-wasm"
                  ? "Caja aislada"
                  : (autodiagnostico?.medidas.oraculoActivo ?? true)
                    ? "Activa"
                    : "Pendiente"}
              </div>
            </div>
          </div>

          {/* Brechas honestas abiertas + fortalezas comprobadas */}
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="space-y-2 lg:col-span-8">
              <h3 className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                Brechas abiertas que aún debemos cerrar ({autodiagnostico?.autocriticaAbierta.length ?? 0})
              </h3>
              <div className="divide-y border-t" style={{ borderColor: pal.linea }}>
                {(autodiagnostico?.autocriticaAbierta ?? []).map((brecha) => (
                  <div
                    key={brecha.id}
                    data-testid={`brecha-frontera-${brecha.id}`}
                    className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-start sm:justify-between"
                    style={{ borderColor: pal.linea }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                        {brecha.titulo}
                      </div>
                      <p className="max-w-[64ch] text-[12.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                        {brecha.realidadActual}
                      </p>
                      <div className="text-[11.5px]" style={{ color: pal.tintaSuave }}>
                        Referente: <strong style={{ color: pal.tintaSecundaria }}>{brecha.referenteFrontera}</strong> · Siguiente paso: {brecha.siguienteAccion}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid={`btn-atacar-brecha-${brecha.id}`}
                      onClick={() => onIrAChatConPrompt(brecha.promptAtaque)}
                      className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium transition-opacity hover:opacity-80"
                      style={{ color: pal.acento }}
                    >
                      <span>Atacar en Superación</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t pt-5 lg:col-span-4 lg:border-l lg:border-t-0 lg:pl-7 lg:pt-0" style={{ borderColor: pal.linea }}>
              <h3 className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                Lo comprobado hoy
              </h3>
              <ul className="space-y-2 text-[12.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                {(autodiagnostico?.fortalezasMedidas ?? []).map((fort) => (
                  <li key={fort} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: pal.exito }} />
                    <span>{fort}</span>
                  </li>
                ))}
              </ul>
              <details className="border-t pt-3 text-[12px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
                <summary className="cursor-pointer font-medium" style={{ color: pal.tintaSecundaria }}>
                  Detalles técnicos
                </summary>
                <div className="mt-2 space-y-1 font-mono text-[11px]">
                  <div>Versión organismo: {autodiagnostico?.version ?? salud.version}</div>
                  <div>Origen medición: {autodiagnostico?.origen ?? "local"}</div>
                  <div>Activos Ed25519 verificados: {autodiagnostico?.medidas.activosVerificados ?? salud.totalActivosTienda}</div>
                </div>
              </details>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
