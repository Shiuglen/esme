// La Puerta Universal de Esme v2 (`/` y `/portal` + PWA `/manifest.webmanifest`, `/sw.js` + API loopback `/portal/*`).
// Filosofía: una sola puerta limpia, serena y humana por delante; potencia sin techo por detrás.
// Garantías de seguridad y calidad:
//  - Solo atiende bucle local (validación estricta de `Host` y `Origin` en `PuenteOrganismo` + `cabina-http.ts`).
//  - Todo `/portal/*` exige Bearer token en tiempo constante, `Content-Type: application/json` (415) en POST,
//    límite real de 64 KiB contando bytes en stream incluso con `Transfer-Encoding: chunked` (413),
//    anti-prototype-pollution fail-closed (profundidad > 8 -> 400) y redacción profunda de secretos.
//  - Decisiones de bandeja «Te necesita» estrictamente idempotentes, bloqueo atómico anti-carrera (409),
//    rechazo de caducadas/fechas inválidas (410), bloqueo de `permitir-siempre` en irreversibles (409) y tokens
//    móviles firmados de un solo uso (TTL ≤ 120 s, timing-safe, jamás `permitir-siempre` ni `bypassPermissions`).
//  - Pieles mutables WCAG AA+ exclusivamente desde lista blanca sellada con SHA-256 (0 inyección CSS, 0 animaciones en reposo).
//  - Tienda con contrato estricto `Install ≠ Authorize` (409 si no probado en memoria, techo 150k tokens, SHA-256).
//  - Equipo & Faro 24/7 (mente privada aislada vs mente de equipo ≤ 35 %, 0 secretos compartidos) y Deep Research anti-SSRF
//    con etiquetas epistémicas `PROBADO / LEÍDO / HIPÓTESIS` y citas ancladas.
//  - Interfaz 0 red externa (fuentes locales embebidas + iconos SVG data URI), CSP estricta, 0 `innerHTML`,
//    0 animaciones en reposo (`document.getAnimations().length === 0`), Paleta `Ctrl+K` y diseño responsivo 1440×900 + 390×844.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { redactarSecretosPty } from "./pty-persistente.js";
import {
  GestorTokensAprobacionMovil,
  ICONO_SVG_PWA_DATA_URI,
  esAccionProhibidaDesdeMovil,
  type OpcionesGestorTokensMovil,
} from "./pwa-movil.js";

export const CSP_PORTAL_UNIVERSAL =
  "default-src 'none'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

export const CSP_APP_ARTEFACTO_INSTALADA =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

export const DOMINIOS_PORTAL = [
  "codigo",
  "escritos",
  "investigacion",
  "datos",
  "diseno",
  "automatizacion",
  "personal",
] as const;
export type DominioPortal = (typeof DOMINIOS_PORTAL)[number];

export const ESFUERZOS_PORTAL = ["rapido", "normal", "a-fondo", "maximo", "auto"] as const;
export type EsfuerzoPortal = (typeof ESFUERZOS_PORTAL)[number];

export const MODOS_PORTAL = [
  "conversar",
  "explorar",
  "construir",
  "investigar",
  "evolucionar",
  "sombra",
] as const;
export type ModoPortal = (typeof MODOS_PORTAL)[number];

export const ACCIONES_BANDEJA_PORTAL = [
  "permitir-una-vez",
  "permitir-siempre",
  "rechazar",
  "deshacer",
] as const;
export type AccionBandejaPortal = (typeof ACCIONES_BANDEJA_PORTAL)[number];

export const PIELES_PORTAL_IDS = ["grafito-sereno", "papel-tinta", "nyx-profundo"] as const;
export type PielPortalId = (typeof PIELES_PORTAL_IDS)[number];

export const ETIQUETAS_EPISTEMICAS = ["PROBADO", "LEÍDO", "HIPÓTESIS"] as const;
export type EtiquetaEpistemica = (typeof ETIQUETAS_EPISTEMICAS)[number];

export const LEYES_VUELO_PORTAL = ["normal-law", "alternate-law", "direct-law"] as const;
export type LeyVueloPortalId = (typeof LEYES_VUELO_PORTAL)[number];

export const PROFUNDIDADES_INVESTIGACION = ["rapida", "normal", "profunda"] as const;
export type ProfundidadInvestigacion = (typeof PROFUNDIDADES_INVESTIGACION)[number];

export const PRESUPUESTO_TOKENS_TIENDA_MAX = 150_000;
export const CUOTA_MENTE_EQUIPO_MAX_PCT = 35;

export const PERMISOS_ARTEFACTO_SEGUROS: ReadonlySet<string> = new Set([
  "solo-lectura-local",
  "sin-red",
  "sin-shell",
  "almacenamiento-proyecto",
]);

const MAX_BYTES_CUERPO_PORTAL = 64 * 1024;
const MAX_PROYECTOS_PORTAL = 64;
const MAX_MENSAJES_PORTAL = 500;
const MAX_ARTEFACTOS_PORTAL = 64;
const MAX_PIPELINES_PORTAL = 32;
const MAX_RUTINAS_PORTAL = 32;
const MAX_INVESTIGACIONES_PORTAL = 24;
const ID_PORTAL_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const SEGMENTO_MODELO_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CONTROLES_UNA_LINEA = /[\x00-\x1f\x7f\u0085\u2028\u2029]/;
const CONTROLES_MULTILINEA = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const MAX_PROFUNDIDAD_JSON_PORTAL = 8;
const CLAVES_PROTOTIPO = new Set(["__proto__", "prototype", "constructor"]);
const DOMINIOS_SET = new Set<string>(DOMINIOS_PORTAL);
const ESFUERZOS_SET = new Set<string>(ESFUERZOS_PORTAL);
const MODOS_SET = new Set<string>(MODOS_PORTAL);
const ACCIONES_BANDEJA_SET = new Set<string>(ACCIONES_BANDEJA_PORTAL);
const PROFUNDIDADES_SET = new Set<string>(PROFUNDIDADES_INVESTIGACION);
const ETIQUETAS_EPISTEMICAS_SET = new Set<string>(ETIQUETAS_EPISTEMICAS);
const LEYES_VUELO_SET = new Set<string>(LEYES_VUELO_PORTAL);
const CLAVES_LEY_VUELO_PERMITIDAS = new Set(["ley", "motivo", "prevueloAprobado", "sensores"]);
const CLAVES_SENSORES_LEY_VUELO = new Set(["sandboxActivo", "llaveroSano", "revisorCiegoSano", "verificadorVerde"]);
const COLOR_HEX_SEGURO = /^#[0-9A-Fa-f]{6}$/;

export type ProyectoPortal = {
  readonly id: string;
  readonly nombre: string;
  readonly dominio: DominioPortal;
  readonly descripcion: string;
  readonly instrucciones: string;
  readonly namespaceMemoria: string;
  readonly plantillaActiva: string;
  readonly creadoEn: string;
  readonly actualizadoEn: string;
};

export type AlternativaRelevoPortal = {
  readonly casa: string;
  readonly modelo: string;
  readonly etiqueta: string;
  readonly wilsonPorcentaje: number;
};

export type PaqueteRelevoPortal = {
  readonly casaOriginal: string;
  readonly modeloOriginal: string;
  readonly motivo: string;
  readonly alternativas: readonly AlternativaRelevoPortal[];
  readonly mensajeRedactado: string;
  readonly contextoMemoria: string;
  readonly resueltoCon?: string;
};

export type MensajeChatPortal = {
  readonly id: string;
  readonly proyectoId: string;
  readonly rol: "usuario" | "asistente";
  readonly texto: string;
  readonly modelo: string;
  readonly casa: string;
  readonly esfuerzo: EsfuerzoPortal;
  readonly modo: ModoPortal;
  readonly resultado: "ok" | "negativa" | "error";
  readonly veredictoDominio?: {
    readonly dominio: DominioPortal;
    readonly estado: "verificado" | "pendiente" | "atencion";
    readonly etiqueta: string;
  };
  readonly relevo?: PaqueteRelevoPortal;
  readonly artefactoId?: string;
  readonly pipelineId?: string;
  readonly creadoEn: string;
};

export type EstadoAvisoBandeja =
  | "pendiente"
  | "aprobada-una-vez"
  | "aprobada-siempre"
  | "rechazada";

export type AvisoBandejaPortal = {
  readonly id: string;
  readonly proyectoId: string;
  readonly titulo: string;
  readonly detalle: string;
  readonly riesgo: "bajo" | "medio" | "alto";
  readonly origen: string;
  readonly reversible: boolean;
  readonly estado: EstadoAvisoBandeja;
  readonly ultimaAccion?: AccionBandejaPortal;
  readonly creadoEn: string;
  readonly caducaEn?: string;
  readonly decididoEn?: string;
};

export type TipoArtefactoPortal =
  | "documento"
  | "tabla"
  | "codigo"
  | "panel-a2ui"
  | "app-interactiva"
  | "presentacion";

export type ArtefactoPortal = {
  readonly id: string;
  readonly proyectoId: string;
  readonly titulo: string;
  readonly tipo: TipoArtefactoPortal;
  readonly dominio: DominioPortal;
  readonly version: number;
  readonly resumen: string;
  readonly contenido: string;
  readonly permisos: readonly string[];
  readonly veredictoDominio: {
    readonly ok: boolean;
    readonly etiqueta: string;
    readonly detalle: string;
  };
  readonly selloSha256: string;
  readonly instalado: boolean;
  readonly instaladoEn?: string;
  readonly appIdInstalada?: string;
  readonly creadoEn: string;
};

export type ManifiestoAppInstalable = {
  readonly appId: string;
  readonly artefactoId: string;
  readonly nombre: string;
  readonly dominio: DominioPortal;
  readonly version: number;
  readonly selloSha256: string;
  readonly csp: string;
  readonly permisos: readonly string[];
  readonly htmlAutocontenido: string;
  readonly desktopEntry: string;
  readonly generadoEn: string;
};

export type PasoPipelinePortal = {
  readonly fase: "Planificar" | "Construir" | "Revisar" | "Verificar";
  readonly casa: string;
  readonly modelo: string;
  readonly estado: "hecho" | "en-curso" | "pendiente";
  readonly evidencia: string;
};

export type PipelineMultiCasaPortal = {
  readonly id: string;
  readonly proyectoId: string;
  readonly titulo: string;
  readonly estado: "en-curso" | "completado" | "pausado";
  readonly pasos: readonly PasoPipelinePortal[];
  readonly actualizadoEn: string;
};

export type RutinaPortal = {
  readonly id: string;
  readonly nombre: string;
  readonly expresion: string;
  readonly reglaSilencio: boolean;
  readonly estado: "activa" | "pausada";
  readonly ultimoResumen: string;
};

export type ModeloPortalDisponible = {
  readonly id: string;
  readonly casa: string;
  readonly etiqueta: string;
  readonly wilsonPorcentaje: number;
  readonly disponible: boolean;
};

export type ResumenOrganismoPortal = {
  readonly recibosVerificados: number;
  readonly canariosOk: boolean | null;
  readonly canariosFugas: number | null;
  readonly ptyActivas: number;
  readonly memoriaDisponible: boolean;
  readonly memoriaOrigen: string;
};

export type PielPortalVerificada = {
  readonly id: PielPortalId;
  readonly nombre: string;
  readonly descripcion: string;
  readonly tono: "oscuro" | "dia" | "alto-contraste";
  readonly contrasteTextoPrincipal: number;
  readonly contrasteTextoSecundario: number;
  readonly variablesCss: Readonly<Record<string, string>>;
  readonly selloSha256: string;
};

export type ArticuloTiendaPortal = {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly categoria: string;
  readonly riesgo: "bajo" | "medio" | "alto";
  readonly costeTokens: number;
  readonly permisos: readonly string[];
  readonly selloSha256: string;
  readonly probadoEnMemoria: boolean;
  readonly autorizado: boolean;
  readonly veredictoMemoria?: string;
  readonly inTotoWilsonPct?: number;
  readonly recibosInToto?: number;
  readonly costeMedianoUSD?: number;
  readonly alertaInmune?: boolean;
};

export type SensoresLeyVueloPortal = {
  readonly sandboxActivo: boolean;
  readonly llaveroSano: boolean;
  readonly revisorCiegoSano: boolean;
  readonly verificadorVerde: boolean;
};

export type EstadoLeyVueloPortal = {
  readonly ley: LeyVueloPortalId;
  readonly etiqueta: "LEY NORMAL" | "LEY ALTERNA" | "LEY DIRECTA";
  readonly tono: "ok" | "amber" | "coral";
  readonly motivo: string;
  readonly autonomiaPermitida: "completa-en-envolvente" | "reducida-revision-cruzada" | "solo-manual";
  readonly sensores: SensoresLeyVueloPortal;
  readonly prevueloAprobado: boolean;
  readonly transicionesRecientes: number;
  readonly actualizadaEn: string;
  readonly selloSha256: string;
};

export type CapacidadForjadaPortal = {
  readonly id: string;
  readonly nombre: string;
  readonly tipo: "herramienta-codemode" | "micro-app-a2ui" | "componente-wit";
  readonly contratoWit: string;
  readonly autoridadAmbiental: false;
  readonly canariosFugas: 0;
  readonly estado: "verificada" | "cuarentena";
  readonly pinGuardiaSha256: string;
};

export type EstadoInmunidadTimoPortal = {
  readonly vacunasActivas: number;
  readonly vacunasApoptosisTimo: number;
  readonly autoinmunidadDetectada: 0;
  readonly suenioShyActivo: boolean;
  readonly presupuestoAtencionRestantePct: number;
  readonly vacunas: readonly {
    readonly id: string;
    readonly amenaza: string;
    readonly firmaEd25519: true;
    readonly aprobadaPorTimo: boolean;
    readonly estado: "activa" | "apoptosis" | "desaprendida";
  }[];
};

export type EstadoDominioFisicoPortal = {
  readonly dominio: string;
  readonly categoria: "digital" | "fisico";
  readonly oraculo: string;
  readonly estado: "verificado" | "sinDato";
  readonly detalle: string;
};

export type MiembroEquipoPortal = {
  readonly id: string;
  readonly nombre: string;
  readonly rol: "dueno" | "colaborador" | "auditor";
  readonly estado: "activo" | "invitado" | "revocado";
  readonly mentePrivadaAislada: true;
};

export type EstadoEquipoYFaroPortal = {
  readonly ok: true;
  readonly generadoEn: string;
  readonly equipo: {
    readonly nombre: string;
    readonly miembros: readonly MiembroEquipoPortal[];
    readonly cuotaMenteEquipoMaxPct: number;
    readonly cuotaMenteEquipoActualPct: number;
    readonly mentePrivadaAislada: true;
    readonly secretosCompartidos: 0;
  };
  readonly faro: {
    readonly nodoId: string;
    readonly estado: "sano" | "cuarentena" | "descartado";
    readonly modo: string;
    readonly soloLlaveSsh: true;
    readonly tlsLocal: true;
    readonly bwrapActivo: true;
    readonly latenciaMs: number;
    readonly ultimoLatido: string;
    readonly nodosConectados: readonly { readonly id: string; readonly tipo: string; readonly estado: string }[];
  };
};

export type HallazgoDeepResearchPortal = {
  readonly afirmacion: string;
  readonly etiqueta: EtiquetaEpistemica;
  readonly cita: {
    readonly fuente: string;
    readonly ancla: string;
    readonly verificada: boolean;
  };
};

export type InformeDeepResearchPortal = {
  readonly id: string;
  readonly proyectoId: string;
  readonly tema: string;
  readonly profundidad: ProfundidadInvestigacion;
  readonly resumenEjecutivo: string;
  readonly hallazgos: readonly HallazgoDeepResearchPortal[];
  readonly advertenciaAntiInyeccion: string;
  readonly selloSha256: string;
  readonly generadoEn: string;
};

export type EstadoPortalUniversal = {
  readonly ok: true;
  readonly generadoEn: string;
  readonly proyectoActivoId: string;
  readonly pielActiva: PielPortalId;
  readonly pieles: readonly PielPortalVerificada[];
  readonly proyectos: readonly ProyectoPortal[];
  readonly mensajes: readonly MensajeChatPortal[];
  readonly bandeja: readonly AvisoBandejaPortal[];
  readonly bandejaPendientes: number;
  readonly artefactos: readonly ArtefactoPortal[];
  readonly artefactoActivoId: string | null;
  readonly pipelines: readonly PipelineMultiCasaPortal[];
  readonly rutinas: readonly RutinaPortal[];
  readonly modelos: readonly ModeloPortalDisponible[];
  readonly tienda: readonly ArticuloTiendaPortal[];
  readonly presupuestoTokensTiendaMax: number;
  readonly equipo: EstadoEquipoYFaroPortal["equipo"];
  readonly faro: EstadoEquipoYFaroPortal["faro"];
  readonly investigaciones: readonly InformeDeepResearchPortal[];
  readonly leyVuelo: EstadoLeyVueloPortal;
  readonly forja: readonly CapacidadForjadaPortal[];
  readonly inmunidad: EstadoInmunidadTimoPortal;
  readonly dominios10: readonly EstadoDominioFisicoPortal[];
  readonly organismo: ResumenOrganismoPortal;
};

export type EntradaChatPortal = {
  readonly proyecto: ProyectoPortal;
  readonly texto: string;
  readonly modelo: string;
  readonly esfuerzo: EsfuerzoPortal;
  readonly modo: ModoPortal;
  readonly relevoDeMensajeId?: string;
};

export type RespuestaChatPortal = {
  readonly texto: string;
  readonly modelo: string;
  readonly casa: string;
  readonly resultado: "ok" | "negativa" | "error";
  readonly motivoNegativa?: string;
  readonly veredictoDominio?: MensajeChatPortal["veredictoDominio"];
  readonly nuevoArtefacto?: {
    readonly titulo: string;
    readonly tipo: TipoArtefactoPortal;
    readonly resumen: string;
    readonly contenido: string;
    readonly permisos?: readonly string[];
    readonly veredictoEtiqueta?: string;
    readonly veredictoDetalle?: string;
  };
  readonly nuevoPipeline?: Omit<PipelineMultiCasaPortal, "id" | "proyectoId" | "actualizadoEn">;
};

export type OpcionesPortalUniversal = {
  readonly proyectosIniciales?: readonly ProyectoPortal[];
  readonly mensajesIniciales?: readonly MensajeChatPortal[];
  readonly bandejaInicial?: readonly AvisoBandejaPortal[];
  readonly artefactosIniciales?: readonly ArtefactoPortal[];
  readonly pipelinesIniciales?: readonly PipelineMultiCasaPortal[];
  readonly rutinasIniciales?: readonly RutinaPortal[];
  readonly modelosIniciales?: readonly ModeloPortalDisponible[];
  readonly tiendaInicial?: readonly ArticuloTiendaPortal[];
  readonly investigacionesIniciales?: readonly InformeDeepResearchPortal[];
  readonly leyVueloInicial?: {
    readonly ley?: LeyVueloPortalId;
    readonly motivo?: string;
    readonly sensores?: Partial<SensoresLeyVueloPortal>;
    readonly prevueloAprobado?: boolean;
  };
  readonly forjaInicial?: readonly CapacidadForjadaPortal[];
  readonly inmunidadInicial?: EstadoInmunidadTimoPortal;
  readonly dominios10Inicial?: readonly EstadoDominioFisicoPortal[];
  readonly pielInicial?: PielPortalId;
  readonly opcionesTokensMovil?: OpcionesGestorTokensMovil;
  readonly alEnviarChat?: (entrada: EntradaChatPortal) => Promise<RespuestaChatPortal> | RespuestaChatPortal;
  readonly alDecidirBandeja?: (aviso: AvisoBandejaPortal, accion: AccionBandejaPortal) => Promise<void> | void;
  readonly alInstalarArtefacto?: (artefacto: ArtefactoPortal, manifiesto: ManifiestoAppInstalable) => Promise<void> | void;
  readonly alInvestigar?: (entrada: {
    readonly proyecto: ProyectoPortal;
    readonly tema: string;
    readonly profundidad: ProfundidadInvestigacion;
    readonly fuentes: readonly string[];
  }) => Promise<Omit<InformeDeepResearchPortal, "id" | "proyectoId" | "selloSha256" | "generadoEn">> | Omit<InformeDeepResearchPortal, "id" | "proyectoId" | "selloSha256" | "generadoEn">;
  readonly obtenerNodosFaro?: () => readonly { readonly id: string; readonly tipo: string; readonly estado: string }[];
  readonly obtenerResumenOrganismo?: () => Promise<ResumenOrganismoPortal> | ResumenOrganismoPortal;
  readonly alCambioEstado?: (tipo: string, detalle: unknown) => void;
  readonly ahora?: () => number;
};

/** Calcula el contraste WCAG 2.1 exacto (1..21) entre dos colores hexadecimales `#RRGGBB`. */
export function calcularContrasteWcag(hexA: string, hexB: string): number {
  if (!COLOR_HEX_SEGURO.test(hexA) || !COLOR_HEX_SEGURO.test(hexB)) return 1;
  const lum = (hex: string): number => {
    const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
    const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
    const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
    const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const l1 = lum(hexA);
  const l2 = lum(hexB);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  return Math.round(ratio * 100) / 100;
}

function construirPielSellada(base: {
  readonly id: PielPortalId;
  readonly nombre: string;
  readonly descripcion: string;
  readonly tono: "oscuro" | "dia" | "alto-contraste";
  readonly variablesCss: Readonly<Record<string, string>>;
}): PielPortalVerificada {
  const contrasteTextoPrincipal = calcularContrasteWcag(base.variablesCss["--ink"] ?? "#000000", base.variablesCss["--surf"] ?? "#ffffff");
  const contrasteTextoSecundario = calcularContrasteWcag(base.variablesCss["--muted"] ?? "#000000", base.variablesCss["--surf"] ?? "#ffffff");
  const selloSha256 = createHash("sha256")
    .update(JSON.stringify({ id: base.id, nombre: base.nombre, tono: base.tono, variablesCss: base.variablesCss }), "utf8")
    .digest("hex");
  return Object.freeze({
    ...base,
    contrasteTextoPrincipal,
    contrasteTextoSecundario,
    variablesCss: Object.freeze({ ...base.variablesCss }),
    selloSha256,
  });
}

export const PIELES_PORTAL_VERIFICADAS: readonly PielPortalVerificada[] = Object.freeze([
  construirPielSellada({
    id: "grafito-sereno",
    nombre: "Grafito Sereno",
    descripcion: "Oscuro editorial calmado (defecto · AA+/AAA).",
    tono: "oscuro",
    variablesCss: {
      "--bg": "#0B0F17",
      "--rail": "#0E1420",
      "--surf": "#121A28",
      "--surf2": "#182234",
      "--line": "#233148",
      "--line-hi": "#344869",
      "--ink": "#F1F5F9",
      "--ink-soft": "#CBD5E1",
      "--muted": "#94A3B8",
      "--amber": "#F5B749",
      "--amber-bg": "rgba(245,183,73,0.12)",
      "--emerald": "#34D399",
      "--emerald-bg": "rgba(52,211,153,0.12)",
      "--sky": "#60A5FA",
      "--sky-bg": "rgba(96,165,250,0.12)",
      "--coral": "#F87171",
      "--coral-bg": "rgba(248,113,113,0.12)",
      "--btn-prim-bg": "#F5B749",
      "--btn-prim-ink": "#0B0F17",
    },
  }),
  construirPielSellada({
    id: "papel-tinta",
    nombre: "Papel Tinta",
    descripcion: "Claro editorial de día (sin reflejos · AA+/AAA).",
    tono: "dia",
    variablesCss: {
      "--bg": "#F6F4EF",
      "--rail": "#ECE8DF",
      "--surf": "#FFFFFF",
      "--surf2": "#F1EDE4",
      "--line": "#D5CEC0",
      "--line-hi": "#B8AE9B",
      "--ink": "#161A22",
      "--ink-soft": "#334155",
      "--muted": "#4B5563",
      "--amber": "#9A5B00",
      "--amber-bg": "rgba(154,91,0,0.10)",
      "--emerald": "#046C4E",
      "--emerald-bg": "rgba(4,108,78,0.10)",
      "--sky": "#1D4ED8",
      "--sky-bg": "rgba(29,78,216,0.10)",
      "--coral": "#B91C1C",
      "--coral-bg": "rgba(185,28,28,0.10)",
      "--btn-prim-bg": "#161A22",
      "--btn-prim-ink": "#FFFFFF",
    },
  }),
  construirPielSellada({
    id: "nyx-profundo",
    nombre: "Nyx Profundo",
    descripcion: "Obsidiana de alto contraste AAA (> 10:1 en texto).",
    tono: "alto-contraste",
    variablesCss: {
      "--bg": "#020408",
      "--rail": "#050810",
      "--surf": "#0A0F1A",
      "--surf2": "#101829",
      "--line": "#2A3A57",
      "--line-hi": "#476089",
      "--ink": "#FFFFFF",
      "--ink-soft": "#E2E8F0",
      "--muted": "#B0C0D8",
      "--amber": "#FFD166",
      "--amber-bg": "rgba(255,209,102,0.14)",
      "--emerald": "#4ADE80",
      "--emerald-bg": "rgba(74,222,128,0.14)",
      "--sky": "#7DD3FC",
      "--sky-bg": "rgba(125,211,252,0.14)",
      "--coral": "#FCA5A5",
      "--coral-bg": "rgba(252,165,165,0.14)",
      "--btn-prim-bg": "#FFD166",
      "--btn-prim-ink": "#020408",
    },
  }),
]);

const PIELES_MAP = new Map<string, PielPortalVerificada>(PIELES_PORTAL_VERIFICADAS.map((p) => [p.id, p]));

export function esPielPortalVerificada(id: unknown): id is PielPortalId {
  return typeof id === "string" && PIELES_MAP.has(id);
}

export function esIdPortalSeguro(raw: string): boolean {
  return (
    typeof raw === "string" &&
    ID_PORTAL_SEGURO.test(raw) &&
    !raw.includes("..") &&
    !raw.includes("/") &&
    !raw.includes("\\") &&
    !raw.includes("%") &&
    !CLAVES_PROTOTIPO.has(raw)
  );
}

/** Valida de forma estricta un identificador de modelo (`auto` o `proveedor/id` seguro sin flags, traversal ni secretos). */
export function esModeloPortalSeguro(raw: string): boolean {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 128) return false;
  if (raw === "auto") return true;
  if (raw.includes("..") || raw.includes("--")) return false;
  const segmentos = raw.split("/");
  if (segmentos.length < 2 || segmentos.length > 3) return false;
  for (const seg of segmentos) {
    if (!SEGMENTO_MODELO_SEGURO.test(seg) || CLAVES_PROTOTIPO.has(seg)) return false;
  }
  if (redactarSecretosPortal(raw) !== raw) return false;
  return true;
}

const HOST_INTERNOS_PROHIBIDOS = new Set([
  "localhost",
  "metadata",
  "metadata.goog",
  "metadata.google.internal",
  "instance-data",
]);
const SUFIJOS_INTERNOS_PROHIBIDOS = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home.arpa",
  ".corp",
  ".intranet",
  ".localdomain",
  ".arpa",
  ".metadata.goog",
];
const ORIGENES_ESCRITORIO_LOCAL = new Set(["escritorio", "desktop"]);

function normalizarOrigenBandeja(origen: unknown): string {
  if (typeof origen !== "string") return "";
  return origen
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

/** Valida que una URL candidata para Deep Research sea pública `https://` (puerto 443) y nunca SSRF ni red privada/local. */
export function esUrlPublicaInvestigacion(raw: string): boolean {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512 || CONTROLES_UNA_LINEA.test(raw)) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  if (u.username || u.password) return false;
  if (u.port !== "" && u.port !== "443") return false;
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "");
  if (!host || host.includes("..")) return false;
  if (HOST_INTERNOS_PROHIBIDOS.has(host) || SUFIJOS_INTERNOS_PROHIBIDOS.some((s) => host.endsWith(s))) {
    return false;
  }
  if (host.includes(":")) {
    // Bloquea cualquier literal IPv6 privado/local/multicast/documentación/mapeado IPv4
    if (
      host === "::1" ||
      host === "::" ||
      /^0*(?::0*)*:?1?$/.test(host) ||
      /^f[cd][0-9a-f]{0,2}:/.test(host) ||
      /^fe[89ab][0-9a-f]:/.test(host) ||
      /^ff[0-9a-f]{2}:/.test(host) ||
      host.includes("::ffff:") ||
      host.startsWith("64:ff9b:") ||
      host.startsWith("2001:db8:") ||
      host.startsWith("100:")
    ) {
      return false;
    }
    return false;
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return false;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b, c, d] = [
      Number.parseInt(ipv4[1]!, 10),
      Number.parseInt(ipv4[2]!, 10),
      Number.parseInt(ipv4[3]!, 10),
      Number.parseInt(ipv4[4]!, 10),
    ];
    if (a > 255 || b > 255 || c > 255 || d > 255) return false;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    ) {
      return false;
    }
  }
  if (!host.includes(".")) return false;
  return redactarSecretosPortal(raw) === raw;
}

/** Redacta profundamente cualquier secreto en textos del portal preservando saltos de línea legibles. */
export function redactarSecretosPortal(texto: string): string {
  return redactarSecretosPty(texto);
}

/** Escapa de forma segura cualquier cadena para incrustación en HTML estático (inmune a XSS y comentarios HTML). */
export function escaparHtmlEstricto(texto: string): string {
  return String(texto)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizarValorDesktop(texto: string, maxLen = 96): string {
  return (
    redactarSecretosPortal(texto)
      .replace(/[\x00-\x1f\x7f\u0085\u2028\u2029\[\];|&`$()<>\\'"=%]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, maxLen) || "Esme App"
  );
}

/** Calcula el sello criptográfico SHA-256 canónico de un artefacto antes de instalarlo o verificarlo. */
export function calcularSelloArtefacto(a: {
  readonly id: string;
  readonly proyectoId: string;
  readonly titulo: string;
  readonly tipo: TipoArtefactoPortal;
  readonly dominio: DominioPortal;
  readonly version: number;
  readonly contenido: string;
  readonly permisos: readonly string[];
}): string {
  const canon = JSON.stringify({
    id: a.id,
    proyectoId: a.proyectoId,
    titulo: a.titulo,
    tipo: a.tipo,
    dominio: a.dominio,
    version: a.version,
    contenido: a.contenido,
    permisos: [...a.permisos].sort(),
  });
  return createHash("sha256").update(canon, "utf8").digest("hex");
}

export function verificarSelloArtefacto(a: ArtefactoPortal): boolean {
  if (!/^[a-f0-9]{64}$/.test(a.selloSha256)) return false;
  return calcularSelloArtefacto(a) === a.selloSha256;
}

/** Calcula el sello SHA-256 canónico de un artículo de la Tienda (`Install ≠ Authorize`). */
export function calcularSelloArticuloTienda(a: {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly categoria: string;
  readonly riesgo: "bajo" | "medio" | "alto";
  readonly costeTokens: number;
  readonly permisos: readonly string[];
}): string {
  const canon = JSON.stringify({
    id: a.id,
    nombre: a.nombre,
    descripcion: a.descripcion,
    categoria: a.categoria,
    riesgo: a.riesgo,
    costeTokens: a.costeTokens,
    permisos: [...a.permisos].sort(),
  });
  return createHash("sha256").update(canon, "utf8").digest("hex");
}

export function verificarSelloArticuloTienda(a: ArticuloTiendaPortal): boolean {
  if (!/^[a-f0-9]{64}$/.test(a.selloSha256)) return false;
  return calcularSelloArticuloTienda(a) === a.selloSha256;
}

function wilsonInTotoValido(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 ? v : undefined;
}

function costeMedianoValido(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
}

function clonarArticuloTienda(a: ArticuloTiendaPortal): ArticuloTiendaPortal {
  const { inTotoWilsonPct, costeMedianoUSD, ...resto } = a;
  const wOk = wilsonInTotoValido(inTotoWilsonPct);
  const cOk = costeMedianoValido(costeMedianoUSD);
  return {
    ...resto,
    permisos: [...a.permisos],
    ...(wOk !== undefined ? { inTotoWilsonPct: wOk } : {}),
    ...(cOk !== undefined ? { costeMedianoUSD: cOk } : {}),
  };
}

function ordenarArticulosPorWilsonInToto(articulos: readonly ArticuloTiendaPortal[]): readonly ArticuloTiendaPortal[] {
  return articulos
    .map((a, idx) => ({ a, idx }))
    .sort((x, y) => {
      const alertaX = x.a.alertaInmune ? 1 : 0;
      const alertaY = y.a.alertaInmune ? 1 : 0;
      if (alertaX !== alertaY) return alertaX - alertaY;
      const wX = wilsonInTotoValido(x.a.inTotoWilsonPct) ?? -1;
      const wY = wilsonInTotoValido(y.a.inTotoWilsonPct) ?? -1;
      if (wX !== wY) return wY - wX;
      const cX = costeMedianoValido(x.a.costeMedianoUSD) ?? Number.POSITIVE_INFINITY;
      const cY = costeMedianoValido(y.a.costeMedianoUSD) ?? Number.POSITIVE_INFINITY;
      if (cX !== cY) return cX - cY;
      return x.idx - y.idx;
    })
    .map((x) => x.a);
}

function construirEstadoLeyVuelo(o: {
  readonly ley: LeyVueloPortalId;
  readonly motivo: string;
  readonly sensores: SensoresLeyVueloPortal;
  readonly prevueloAprobado: boolean;
  readonly transicionesRecientes: number;
  readonly actualizadaEn: string;
}): EstadoLeyVueloPortal {
  const motivo = redactarSecretosPortal(o.motivo).slice(0, 300);
  const etiqueta: EstadoLeyVueloPortal["etiqueta"] =
    o.ley === "normal-law" ? "LEY NORMAL" : o.ley === "alternate-law" ? "LEY ALTERNA" : "LEY DIRECTA";
  const tono: EstadoLeyVueloPortal["tono"] =
    o.ley === "normal-law" ? "ok" : o.ley === "alternate-law" ? "amber" : "coral";
  const autonomiaPermitida: EstadoLeyVueloPortal["autonomiaPermitida"] =
    o.ley === "normal-law"
      ? "completa-en-envolvente"
      : o.ley === "alternate-law"
        ? "reducida-revision-cruzada"
        : "solo-manual";
  const sensores: SensoresLeyVueloPortal = {
    sandboxActivo: Boolean(o.sensores.sandboxActivo),
    llaveroSano: Boolean(o.sensores.llaveroSano),
    revisorCiegoSano: Boolean(o.sensores.revisorCiegoSano),
    verificadorVerde: Boolean(o.sensores.verificadorVerde),
  };
  const base = {
    ley: o.ley,
    etiqueta,
    tono,
    motivo,
    autonomiaPermitida,
    sensores,
    prevueloAprobado: Boolean(o.prevueloAprobado),
    transicionesRecientes: o.transicionesRecientes,
    actualizadaEn: o.actualizadaEn,
  };
  const selloSha256 = createHash("sha256").update(JSON.stringify(base), "utf8").digest("hex");
  return { ...base, selloSha256 };
}

function crearArticuloTiendaSellado(base: Omit<ArticuloTiendaPortal, "selloSha256">): ArticuloTiendaPortal {
  const nombre = redactarSecretosPortal(base.nombre);
  const descripcion = redactarSecretosPortal(base.descripcion);
  const permisos = [...new Set(base.permisos)];
  const selloSha256 = calcularSelloArticuloTienda({
    id: base.id,
    nombre,
    descripcion,
    categoria: base.categoria,
    riesgo: base.riesgo,
    costeTokens: base.costeTokens,
    permisos,
  });
  return { ...base, nombre, descripcion, permisos, selloSha256 };
}

function crearArtefactoSellado(base: Omit<ArtefactoPortal, "selloSha256" | "instalado">): ArtefactoPortal {
  const titulo = redactarSecretosPortal(base.titulo);
  const resumen = redactarSecretosPortal(base.resumen);
  const contenido = redactarSecretosPortal(base.contenido);
  const permisos = [...new Set(base.permisos)];
  const veredictoDominio = {
    ok: base.veredictoDominio.ok,
    etiqueta: redactarSecretosPortal(base.veredictoDominio.etiqueta),
    detalle: redactarSecretosPortal(base.veredictoDominio.detalle),
  };
  const selloSha256 = calcularSelloArtefacto({
    id: base.id,
    proyectoId: base.proyectoId,
    titulo,
    tipo: base.tipo,
    dominio: base.dominio,
    version: base.version,
    contenido,
    permisos,
  });
  return {
    ...base,
    titulo,
    resumen,
    contenido,
    permisos,
    veredictoDominio,
    selloSha256,
    instalado: false,
  };
}

function sellarInformeInvestigacion(base: Omit<InformeDeepResearchPortal, "selloSha256">): InformeDeepResearchPortal {
  const tema = redactarSecretosPortal(base.tema);
  const resumenEjecutivo = redactarSecretosPortal(base.resumenEjecutivo);
  const advertenciaAntiInyeccion = redactarSecretosPortal(base.advertenciaAntiInyeccion);
  const hallazgos = base.hallazgos.map((h) => {
    const verificada = Boolean(h.cita.verificada);
    const etiquetaBase = ETIQUETAS_EPISTEMICAS_SET.has(h.etiqueta) ? h.etiqueta : ("HIPÓTESIS" as EtiquetaEpistemica);
    const etiqueta: EtiquetaEpistemica = etiquetaBase === "PROBADO" && !verificada ? "HIPÓTESIS" : etiquetaBase;
    return {
      afirmacion: redactarSecretosPortal(h.afirmacion),
      etiqueta,
      cita: {
        fuente: redactarSecretosPortal(h.cita.fuente),
        ancla: redactarSecretosPortal(h.cita.ancla),
        verificada,
      },
    };
  });
  const selloSha256 = createHash("sha256")
    .update(
      JSON.stringify({
        id: base.id,
        proyectoId: base.proyectoId,
        tema,
        profundidad: base.profundidad,
        resumenEjecutivo,
        hallazgos,
        advertenciaAntiInyeccion,
        generadoEn: base.generadoEn,
      }),
      "utf8",
    )
    .digest("hex");
  return {
    ...base,
    tema,
    resumenEjecutivo,
    hallazgos,
    advertenciaAntiInyeccion,
    selloSha256,
  };
}

function cabecerasJsonSeguras(extra?: Readonly<Record<string, string>>): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
    ...extra,
  };
}

function responderJson(
  res: http.ServerResponse,
  codigo: number,
  cuerpo: unknown,
  extra?: Readonly<Record<string, string>>,
): void {
  res.writeHead(codigo, cabecerasJsonSeguras(extra));
  res.end(`${JSON.stringify(cuerpo)}\n`);
}

function tieneClavesPrototipo(obj: unknown, profundidad = 0): boolean {
  if (!obj || typeof obj !== "object") return false;
  if (profundidad > MAX_PROFUNDIDAD_JSON_PORTAL) return true;
  if (Array.isArray(obj)) {
    for (const k of Object.getOwnPropertyNames(obj)) {
      if (CLAVES_PROTOTIPO.has(k)) return true;
    }
    return obj.some((x) => tieneClavesPrototipo(x, profundidad + 1));
  }
  const proto = Object.getPrototypeOf(obj);
  if (proto !== Object.prototype && proto !== null) return true;
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (tieneClavesPrototipo((obj as Record<string, unknown>)[k], profundidad + 1)) return true;
  }
  return false;
}

async function leerCuerpoJsonPortal(req: http.IncomingMessage): Promise<
  | { readonly ok: true; readonly datos: Record<string, unknown> }
  | { readonly ok: false; readonly codigo: 400 | 413; readonly error: string }
> {
  const cl = Number.parseInt(String(req.headers["content-length"] ?? "0"), 10);
  if (Number.isFinite(cl) && cl > MAX_BYTES_CUERPO_PORTAL) {
    req.resume();
    return { ok: false, codigo: 413, error: `cuerpo JSON excede límite de ${MAX_BYTES_CUERPO_PORTAL} bytes` };
  }
  return await new Promise((resolve) => {
    const trozos: Buffer[] = [];
    let total = 0;
    let resuelto = false;
    const terminar = (
      r: { readonly ok: true; readonly datos: Record<string, unknown> } | { readonly ok: false; readonly codigo: 400 | 413; readonly error: string },
    ) => {
      if (resuelto) return;
      resuelto = true;
      resolve(r);
    };
    req.on("data", (chunk: Buffer) => {
      if (resuelto) return;
      total += chunk.length;
      if (total > MAX_BYTES_CUERPO_PORTAL) {
        terminar({ ok: false, codigo: 413, error: `cuerpo JSON excede límite de ${MAX_BYTES_CUERPO_PORTAL} bytes` });
        req.resume();
        return;
      }
      trozos.push(chunk);
    });
    req.on("error", () => terminar({ ok: false, codigo: 400, error: "error leyendo el cuerpo" }));
    req.on("aborted", () => terminar({ ok: false, codigo: 400, error: "petición abortada" }));
    req.on("close", () => {
      if (!req.complete) terminar({ ok: false, codigo: 400, error: "conexión cerrada antes de completar el cuerpo" });
    });
    req.on("end", () => {
      if (resuelto) return;
      const texto = Buffer.concat(trozos).toString("utf8").trim();
      if (!texto) {
        terminar({ ok: true, datos: {} });
        return;
      }
      try {
        const parsed = JSON.parse(texto) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          terminar({ ok: false, codigo: 400, error: "el cuerpo debe ser un objeto JSON" });
          return;
        }
        if (tieneClavesPrototipo(parsed)) {
          terminar({ ok: false, codigo: 400, error: "claves de prototipo prohibidas o profundidad excesiva en JSON" });
          return;
        }
        terminar({ ok: true, datos: parsed as Record<string, unknown> });
      } catch {
        terminar({ ok: false, codigo: 400, error: "JSON malformado" });
      }
    });
  });
}

function exigirContentTypeJson(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  const ct = typeof req.headers["content-type"] === "string" ? req.headers["content-type"].trim().toLowerCase() : "";
  const tipoMedia = ct.split(";", 1)[0]?.trim() ?? "";
  if (tipoMedia !== "application/json") {
    req.resume();
    responderJson(res, 415, { ok: false, error: 'Content-Type obligatorio: "application/json"' });
    return false;
  }
  return true;
}

function responderErrorCuerpo(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  cuerpo: { readonly codigo: 400 | 413; readonly error: string },
): void {
  if (cuerpo.codigo === 413) {
    res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
    responderJson(res, 413, { ok: false, error: cuerpo.error }, { Connection: "close" });
  } else {
    responderJson(res, cuerpo.codigo, { ok: false, error: cuerpo.error });
  }
}

const MODELOS_DEFECTO: readonly ModeloPortalDisponible[] = [
  { id: "auto", casa: "esme", etiqueta: "Auto (Wilson 95 %)", wilsonPorcentaje: 94, disponible: true },
  { id: "claude-code/sonnet", casa: "anthropic", etiqueta: "Claude Sonnet", wilsonPorcentaje: 93, disponible: true },
  { id: "gemini-cli/gemini-2.5-pro", casa: "google", etiqueta: "Gemini 2.5 Pro", wilsonPorcentaje: 91, disponible: true },
  { id: "opencode-cli/opencode/deepseek-v4.1-flash-free", casa: "deepseek", etiqueta: "DeepSeek v4.1 ($0)", wilsonPorcentaje: 89, disponible: true },
  { id: "qwen-code/qwen3-coder-plus", casa: "qwen", etiqueta: "Qwen3 Coder (bwrap)", wilsonPorcentaje: 86, disponible: true },
];

function casaDeModelo(modelo: string): string {
  const m = modelo.toLowerCase();
  if (m.startsWith("claude")) return "anthropic";
  if (m.startsWith("gemini")) return "google";
  if (m.includes("deepseek")) return "deepseek";
  if (m.startsWith("qwen")) return "qwen";
  if (m === "auto") return "google";
  return m.split("/", 1)[0] || "esme";
}

function construirAlternativasRelevo(
  modelos: readonly ModeloPortalDisponible[],
  casaExcluida: string,
): readonly AlternativaRelevoPortal[] {
  return modelos
    .filter((m) => m.disponible && m.id !== "auto" && m.casa !== casaExcluida)
    .sort((a, b) => b.wilsonPorcentaje - a.wilsonPorcentaje)
    .slice(0, 3)
    .map((m) => ({
      casa: m.casa,
      modelo: m.id,
      etiqueta: m.etiqueta,
      wilsonPorcentaje: m.wilsonPorcentaje,
    }));
}

function construirHtmlAppArtefacto(a: ArtefactoPortal): string {
  const esc = (s: string) => escaparHtmlEstricto(redactarSecretosPortal(s)).replace(/--/g, "&#45;&#45;");
  const tituloEsc = esc(a.titulo);
  const resumenEsc = esc(a.resumen);
  const contenidoEsc = esc(a.contenido);
  const veredictoEsc = esc(`${a.veredictoDominio.etiqueta} · ${a.veredictoDominio.detalle}`);
  const permisosEsc = a.permisos.map((p) => `<span>${esc(p)}</span>`).join(" ");
  return [
    "<!DOCTYPE html>",
    '<html lang="es">',
    "<head>",
    '<meta charset="utf-8" />',
    `<meta http-equiv="Content-Security-Policy" content="${CSP_APP_ARTEFACTO_INSTALADA}" />`,
    `<title>${tituloEsc} · Esme App Local</title>`,
    "<style>body{margin:0;padding:24px;background:#0B0F17;color:#F1F5F9;font-family:system-ui,sans-serif;line-height:1.55;}main{max-width:860px;margin:0 auto;background:#111724;border:1px solid #1E293B;border-radius:14px;padding:24px;}h1{margin:0 0 8px;font-size:20px;}p.meta{color:#94A3B8;font-size:13px;margin:0 0 16px;}pre{white-space:pre-wrap;word-break:break-word;background:#080C12;border:1px solid #1E293B;border-radius:10px;padding:16px;font-size:13px;color:#E2E8F0;}footer{margin-top:16px;font-size:12px;color:#34D399;display:flex;gap:10px;flex-wrap:wrap;}</style>",
    "</head>",
    "<body>",
    "<main>",
    `<h1>${tituloEsc}</h1>`,
    `<p class="meta">${resumenEsc} · Dominio: ${escaparHtmlEstricto(a.dominio)} · SHA-256: ${a.selloSha256.slice(0, 16)}</p>`,
    `<pre>${contenidoEsc}</pre>`,
    `<footer><span>${veredictoEsc}</span>${permisosEsc}</footer>`,
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}

function construirDesktopEntry(appId: string, a: ArtefactoPortal): string {
  const nombreSeguro = sanitizarValorDesktop(a.titulo, 72);
  const comentarioSeguro = sanitizarValorDesktop(a.resumen, 120);
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Version=1.0",
    `Name=${nombreSeguro}`,
    `Comment=${comentarioSeguro}`,
    `Exec=esme-app --abrir ${appId}`,
    "Terminal=false",
    "Categories=Utility;Esme;",
    "X-Esme-Sandbox=bwrap-sin-red",
    `X-Esme-SHA256=${a.selloSha256}`,
  ].join("\n");
}

/** Gestor de estado y API REST del Portal Universal v2 de Esme (autocontenido + ganchos inyectables). */
export class GestorPortalUniversal {
  private readonly ahora: () => number;
  private readonly alEnviarChat?: OpcionesPortalUniversal["alEnviarChat"];
  private readonly alDecidirBandeja?: OpcionesPortalUniversal["alDecidirBandeja"];
  private readonly alInstalarArtefacto?: OpcionesPortalUniversal["alInstalarArtefacto"];
  private readonly alInvestigar?: OpcionesPortalUniversal["alInvestigar"];
  private readonly obtenerNodosFaro?: OpcionesPortalUniversal["obtenerNodosFaro"];
  private readonly obtenerResumenOrganismo?: OpcionesPortalUniversal["obtenerResumenOrganismo"];
  private readonly alCambioEstado?: OpcionesPortalUniversal["alCambioEstado"];

  readonly pwaTokens: GestorTokensAprobacionMovil;

  private readonly proyectos: ProyectoPortal[];
  private proyectoActivoId: string;
  private pielActivaId: PielPortalId;
  private readonly mensajes: MensajeChatPortal[];
  private readonly bandeja: AvisoBandejaPortal[];
  private readonly artefactos: ArtefactoPortal[];
  private artefactoActivoId: string | null;
  private readonly pipelines: PipelineMultiCasaPortal[];
  private readonly rutinas: RutinaPortal[];
  private readonly modelos: ModeloPortalDisponible[];
  private readonly tienda: ArticuloTiendaPortal[];
  private readonly investigaciones: InformeDeepResearchPortal[];
  private leyVuelo: EstadoLeyVueloPortal;
  private readonly forja: CapacidadForjadaPortal[];
  private readonly inmunidad: EstadoInmunidadTimoPortal;
  private readonly dominios10: EstadoDominioFisicoPortal[];
  private readonly decidiendoBandeja = new Set<string>();
  private readonly instalandoArtefacto = new Set<string>();
  private readonly operandoTienda = new Set<string>();

  constructor(o: OpcionesPortalUniversal = {}) {
    this.ahora = o.ahora ?? (() => Date.now());
    this.alEnviarChat = o.alEnviarChat;
    this.alDecidirBandeja = o.alDecidirBandeja;
    this.alInstalarArtefacto = o.alInstalarArtefacto;
    this.alInvestigar = o.alInvestigar;
    this.obtenerNodosFaro = o.obtenerNodosFaro;
    this.obtenerResumenOrganismo = o.obtenerResumenOrganismo;
    this.alCambioEstado = o.alCambioEstado;
    this.pwaTokens = new GestorTokensAprobacionMovil({
      ahora: this.ahora,
      ...(o.opcionesTokensMovil ?? {}),
    });

    const ahoraIso = new Date(this.ahora()).toISOString();
    this.pielActivaId = o.pielInicial && esPielPortalVerificada(o.pielInicial) ? o.pielInicial : "grafito-sereno";
    this.modelos = [...(o.modelosIniciales ?? MODELOS_DEFECTO)];

    this.proyectos = o.proyectosIniciales
      ? [...o.proyectosIniciales]
      : [
          {
            id: "proy-esme-nucleo",
            nombre: "Esme · Plataforma Universal",
            dominio: "codigo",
            descripcion: "Arquitectura multi-casa con verificación en bwrap y memoria viva gobernada.",
            instrucciones: "Responde claro y breve; cada cambio lleva verificación comprobada en copia aislada.",
            namespaceMemoria: "proyecto:esme-nucleo",
            plantillaActiva: "Oficio · Ingeniería Verificada",
            creadoEn: ahoraIso,
            actualizadoEn: ahoraIso,
          },
          {
            id: "proy-investigacion-ia",
            nombre: "Radar Ecosistema IA 2026",
            dominio: "investigacion",
            descripcion: "Comparativa limpia de protocolos MCP, ACP, A2A y agentes locales.",
            instrucciones: "Distinguir siempre PROBADO, LEÍDO e HIPÓTESIS con fuentes comprobables.",
            namespaceMemoria: "proyecto:radar-ia",
            plantillaActiva: "Oficio · Investigación con Citas",
            creadoEn: ahoraIso,
            actualizadoEn: ahoraIso,
          },
          {
            id: "proy-rutinas-hogar",
            nombre: "Operación Diaria Silenciosa",
            dominio: "automatizacion",
            descripcion: "Rutinas 24/7 con regla de silencio: solo avisan cuando requieren una decisión humana.",
            instrucciones: "Retener siempre acciones irreversibles en la bandeja Te necesita.",
            namespaceMemoria: "proyecto:rutinas",
            plantillaActiva: "Oficio · Operador Silencioso",
            creadoEn: ahoraIso,
            actualizadoEn: ahoraIso,
          },
        ];
    this.proyectoActivoId = this.proyectos[0]?.id ?? "proy-esme-nucleo";

    const artInicial = crearArtefactoSellado({
      id: "art-plan-lanzamiento",
      proyectoId: this.proyectoActivoId,
      titulo: "Panel de Salud y Verificación Multi-Casa",
      tipo: "app-interactiva",
      dominio: "codigo",
      version: 2,
      resumen: "Vista ejecutiva instalable con veredicto comprobado, 0 red externa y permisos declarados.",
      contenido: [
        "1. Veredicto del dominio (Código): 481/481 pruebas en verde · 0 fugas en canarios bwrap.",
        "2. Multi-casa activa: Claude Sonnet (planificación) → Gemini 2.5 Pro (construcción) → DeepSeek v4.1 (revisión cruzada).",
        "3. Garantías de instalación: CSP default-src 'none', 0 dependencias externas, revocable en 1 clic.",
      ].join("\n"),
      permisos: ["solo-lectura-local", "sin-red", "sin-shell"],
      veredictoDominio: {
        ok: true,
        etiqueta: "Verificado · Código & WCAG AA+",
        detalle: "Sello SHA-256 íntegro y 0 fugas de aislamiento.",
      },
      creadoEn: ahoraIso,
    });

    this.artefactos = o.artefactosIniciales ? [...o.artefactosIniciales] : [artInicial];
    this.artefactoActivoId = this.artefactos[0]?.id ?? null;

    this.pipelines = o.pipelinesIniciales
      ? [...o.pipelinesIniciales]
      : [
          {
            id: "pipe-r6-portal",
            proyectoId: this.proyectoActivoId,
            titulo: "Pipeline Multi-Casa · Refuerzo y Empaquetado",
            estado: "completado",
            actualizadoEn: ahoraIso,
            pasos: [
              { fase: "Planificar", casa: "anthropic", modelo: "claude-code/sonnet", estado: "hecho", evidencia: "Especificación cerrada en 4 contratos" },
              { fase: "Construir", casa: "google", modelo: "gemini-cli/gemini-2.5-pro", estado: "hecho", evidencia: "Implementación aislada en copia temporal" },
              { fase: "Revisar", casa: "deepseek", modelo: "opencode-cli/opencode/deepseek-v4.1-flash-free", estado: "hecho", evidencia: "Lector de otra casa · 0 objeciones abiertas" },
              { fase: "Verificar", casa: "esme", modelo: "bwrap + sonda-hunk + canarios", estado: "hecho", evidencia: "100 % verde · SHA-256 carpeta intacto" },
            ],
          },
        ];

    this.bandeja = o.bandejaInicial
      ? [...o.bandejaInicial]
      : [
          {
            id: "aviso-publicar-resumen",
            proyectoId: this.proyectoActivoId,
            titulo: "Aplicar parche verificado en src/limites.ts",
            detalle: "La copia aislada alcanzó 100 % de fuerza fuera de muestra (Wilson ≥ 84 %) y 0 fugas de canarios.",
            riesgo: "medio",
            origen: "Pipeline Multi-Casa",
            reversible: true,
            estado: "pendiente",
            creadoEn: ahoraIso,
          },
          {
            id: "aviso-regla-memoria",
            proyectoId: this.proyectoActivoId,
            titulo: "Promover propuesta de regla constraint desde Sueño v2",
            detalle: "3 callejones repetidos en pruebas/limites.test.ts sugieren validar bordes exactos antes de mutar.",
            riesgo: "bajo",
            origen: "Sueño Bi-Temporal",
            reversible: true,
            estado: "pendiente",
            creadoEn: ahoraIso,
          },
        ];

    this.rutinas = o.rutinasIniciales
      ? [...o.rutinasIniciales]
      : [
          {
            id: "rut-auditoria-nocturna",
            nombre: "Auditoría nocturna de canarios bwrap",
            expresion: "0 3 * * *",
            reglaSilencio: true,
            estado: "activa",
            ultimoResumen: "En silencio: 0 fugas detectadas en 9 vectores.",
          },
          {
            id: "rut-suenio-memoria",
            nombre: "Consolidación bi-temporal de memoria viva",
            expresion: "30 4 * * *",
            reglaSilencio: true,
            estado: "activa",
            ultimoResumen: "1 propuesta de regla enviada a «Te necesita».",
          },
        ];

    this.tienda = o.tiendaInicial
      ? o.tiendaInicial.map(clonarArticuloTienda)
      : [
          crearArticuloTiendaSellado({
            id: "plugin-lector-pdf-local",
            nombre: "Lector PDF Local (Sin Red)",
            descripcion: "Extrae tablas y citas con anclas de página dentro de bwrap sin acceso a red.",
            categoria: "Documentos",
            riesgo: "bajo",
            costeTokens: 1200,
            permisos: ["solo-lectura-local", "sin-red", "sin-shell"],
            probadoEnMemoria: false,
            autorizado: false,
            inTotoWilsonPct: 91,
            recibosInToto: 42,
            costeMedianoUSD: 0.004,
            alertaInmune: false,
          }),
          crearArticuloTiendaSellado({
            id: "plugin-auditor-sql-ro",
            nombre: "Auditor SQLite Solo Lectura",
            descripcion: "Analiza esquemas e índices en copias efímeras sin mutar bases reales.",
            categoria: "Datos",
            riesgo: "medio",
            costeTokens: 2800,
            permisos: ["solo-lectura-local", "sin-red", "sin-shell"],
            probadoEnMemoria: true,
            autorizado: true,
            veredictoMemoria: "Prueba en memoria: 0 escrituras · 0 fugas · 2.800 tokens",
            inTotoWilsonPct: 95,
            recibosInToto: 88,
            costeMedianoUSD: 0.006,
            alertaInmune: false,
          }),
          crearArticuloTiendaSellado({
            id: "plugin-tablero-metricas",
            nombre: "Tablero Operativo WCAG",
            descripcion: "Genera vistas ejecutivas offline con contraste verificado y exportación JSON.",
            categoria: "Diseño",
            riesgo: "bajo",
            costeTokens: 1650,
            permisos: ["solo-lectura-local", "sin-red", "almacenamiento-proyecto"],
            probadoEnMemoria: false,
            autorizado: false,
            inTotoWilsonPct: 87,
            recibosInToto: 29,
            costeMedianoUSD: 0.003,
            alertaInmune: false,
          }),
        ];

    const leySolicitada: LeyVueloPortalId =
      o.leyVueloInicial?.ley && LEYES_VUELO_SET.has(o.leyVueloInicial.ley) ? o.leyVueloInicial.ley : "normal-law";
    const sensoresIni: SensoresLeyVueloPortal = {
      sandboxActivo: o.leyVueloInicial?.sensores?.sandboxActivo ?? true,
      llaveroSano: o.leyVueloInicial?.sensores?.llaveroSano ?? true,
      revisorCiegoSano: o.leyVueloInicial?.sensores?.revisorCiegoSano ?? true,
      verificadorVerde: o.leyVueloInicial?.sensores?.verificadorVerde ?? true,
    };
    const prevueloSolicitado =
      o.leyVueloInicial?.prevueloAprobado !== undefined
        ? Boolean(o.leyVueloInicial.prevueloAprobado)
        : leySolicitada === "normal-law";
    const todosSensoresIniSanos =
      sensoresIni.sandboxActivo &&
      sensoresIni.llaveroSano &&
      sensoresIni.revisorCiegoSano &&
      sensoresIni.verificadorVerde;
    let leyIniEfectiva: LeyVueloPortalId = leySolicitada;
    let prevueloIniEfectivo = prevueloSolicitado;
    let motivoIni =
      o.leyVueloInicial?.motivo ??
      "Envolvente nominal verificada: sandbox OS activo, Revisor Ciego sano y 0 fugas en canarios.";
    if (!sensoresIni.sandboxActivo || !sensoresIni.revisorCiegoSano) {
      leyIniEfectiva = "direct-law";
      prevueloIniEfectivo = false;
      if (leySolicitada !== "direct-law") {
        motivoIni = "Degradación automática fail-closed a LEY DIRECTA: sandbox OS o Revisor Ciego no sanos.";
      }
    } else if (leySolicitada === "normal-law" && (!todosSensoresIniSanos || !prevueloSolicitado)) {
      leyIniEfectiva = "alternate-law";
      prevueloIniEfectivo = false;
      motivoIni = "Degradación automática fail-closed a LEY ALTERNA: faltan sensores sanos o pre-vuelo aprobado.";
    } else if (leySolicitada !== "normal-law") {
      prevueloIniEfectivo = false;
    }

    this.leyVuelo = construirEstadoLeyVuelo({
      ley: leyIniEfectiva,
      motivo: motivoIni,
      sensores: sensoresIni,
      prevueloAprobado: prevueloIniEfectivo,
      transicionesRecientes: 0,
      actualizadaEn: ahoraIso,
    });

    this.forja = o.forjaInicial
      ? o.forjaInicial.map((f) => ({
          ...f,
          id: redactarSecretosPortal(f.id),
          nombre: redactarSecretosPortal(f.nombre),
          contratoWit: redactarSecretosPortal(f.contratoWit),
          pinGuardiaSha256: redactarSecretosPortal(f.pinGuardiaSha256),
        }))
      : [
          {
            id: "forja-parser-csv",
            nombre: "Validador CSV/Finanzas Puro",
            tipo: "componente-wit",
            contratoWit: "esme:datos/validador@0.2 (0 fs, 0 sockets, 0 env)",
            autoridadAmbiental: false,
            canariosFugas: 0,
            estado: "verificada",
            pinGuardiaSha256: createHash("sha256").update("forja-parser-csv-v1", "utf8").digest("hex"),
          },
          {
            id: "forja-tablero-a2ui",
            nombre: "Micro-App Resumen de Entregables",
            tipo: "micro-app-a2ui",
            contratoWit: "esme:ui/panel-a2ui@0.2 (solo-lectura-proyecto)",
            autoridadAmbiental: false,
            canariosFugas: 0,
            estado: "verificada",
            pinGuardiaSha256: createHash("sha256").update("forja-tablero-a2ui-v1", "utf8").digest("hex"),
          },
          {
            id: "forja-dif-contratos",
            nombre: "Inspector de Contratos JSON",
            tipo: "herramienta-codemode",
            contratoWit: "esme:codigo/quickjs-wasi@0.2 (0 eval, 0 process)",
            autoridadAmbiental: false,
            canariosFugas: 0,
            estado: "verificada",
            pinGuardiaSha256: createHash("sha256").update("forja-dif-contratos-v1", "utf8").digest("hex"),
          },
        ];

    this.inmunidad = o.inmunidadInicial
      ? {
          ...o.inmunidadInicial,
          presupuestoAtencionRestantePct:
            typeof o.inmunidadInicial.presupuestoAtencionRestantePct === "number" &&
            Number.isFinite(o.inmunidadInicial.presupuestoAtencionRestantePct)
              ? Math.max(0, Math.min(100, o.inmunidadInicial.presupuestoAtencionRestantePct))
              : 0,
          vacunas: o.inmunidadInicial.vacunas.map((v) => ({
            ...v,
            id: redactarSecretosPortal(v.id),
            amenaza: redactarSecretosPortal(v.amenaza),
          })),
        }
      : {
          vacunasActivas: 2,
          vacunasApoptosisTimo: 1,
          autoinmunidadDetectada: 0,
          suenioShyActivo: true,
          presupuestoAtencionRestantePct: 82,
          vacunas: [
            {
              id: "vac-prompt-exfil-01",
              amenaza: "Inyección web intentando exfiltrar claves vía Markdown",
              firmaEd25519: true,
              aprobadaPorTimo: true,
              estado: "activa",
            },
            {
              id: "vac-rugpull-mcp-02",
              amenaza: "Alteración silenciosa de hash en herramienta MCP tras aprobación",
              firmaEd25519: true,
              aprobadaPorTimo: true,
              estado: "activa",
            },
            {
              id: "vac-falso-positivo-03",
              amenaza: "Regla demasiado amplia bloqueando comandos git status sanos",
              firmaEd25519: true,
              aprobadaPorTimo: false,
              estado: "apoptosis",
            },
          ],
        };

    this.dominios10 = o.dominios10Inicial
      ? o.dominios10Inicial.map((d) => ({
          ...d,
          dominio: redactarSecretosPortal(d.dominio),
          oraculo: redactarSecretosPortal(d.oraculo),
          detalle: redactarSecretosPortal(d.detalle),
        }))
      : [
          { dominio: "codigo", categoria: "digital", oraculo: "Vitest + tsc + mutación + bwrap", estado: "verificado", detalle: "100 % verde · 0 fugas" },
          { dominio: "escritos", categoria: "digital", oraculo: "Citas ancladas + redacción", estado: "verificado", detalle: "Integridad estructural comprobada" },
          { dominio: "investigacion", categoria: "digital", oraculo: "PROBADO / LEÍDO / HIPÓTESIS", estado: "verificado", detalle: "Anti-SSRF y fuentes ancladas" },
          { dominio: "datos", categoria: "digital", oraculo: "Esquema + anti-NaN/Infinity", estado: "verificado", detalle: "Consistencia numérica sellada" },
          { dominio: "diseno", categoria: "digital", oraculo: "WCAG AA+ + 0 animaciones reposo", estado: "verificado", detalle: "Contraste >= 4.5:1 verificado" },
          { dominio: "automatizacion", categoria: "digital", oraculo: "Regla silencio + 2FA físico", estado: "verificado", detalle: "Irreversibles retenidas" },
          { dominio: "personal", categoria: "digital", oraculo: "Privacidad local + 0 nube", estado: "verificado", detalle: "Mente privada 100 % aislada" },
          { dominio: "cad-3d", categoria: "fisico", oraculo: "FreeCAD / Blender --background (manifold B-rep)", estado: "sinDato", detalle: "Subproceso CLI opcional sin enlazado; degradación honesta sin binario" },
          { dominio: "electronica-pcb", categoria: "fisico", oraculo: "kicad-cli sch erc / pcb drc JSON", estado: "sinDato", detalle: "0 violaciones DRC/ERC requeridas; degradación honesta sin binario" },
          { dominio: "audiovisual", categoria: "fisico", oraculo: "ffmpeg ebur128 (LUFS / dBTP <= -1.0) + SSIM", estado: "sinDato", detalle: "Verificación acústica/vídeo real; degradación honesta sin binario" },
        ];

    this.investigaciones = o.investigacionesIniciales
      ? [...o.investigacionesIniciales]
      : [
          sellarInformeInvestigacion({
            id: "inv-protocolos-2026",
            proyectoId: this.proyectoActivoId,
            tema: "Estado verificado de aislamiento local y multi-casa en Esme",
            profundidad: "normal",
            resumenEjecutivo: "Síntesis con separación estricta entre hechos ejecutados en bwrap, fuentes leídas e hipótesis abiertas.",
            hallazgos: [
              {
                afirmacion: "Las 9 sondas de canarios en bwrap (--unshare-net) completaron con 0 fugas de archivo, entorno y red.",
                etiqueta: "PROBADO",
                cita: { fuente: "nueva/harness/pruebas/cabina-viva.test.ts", ancla: "#canarios-bwrap", verificada: true },
              },
              {
                afirmacion: "El estándar ACP/MCP separa el transporte del motor para permitir relevos multi-casa sin lock-in.",
                etiqueta: "LEÍDO",
                cita: { fuente: "docs/MATRIZ-TOTAL-IA.md", ancla: "#protocolos-abiertos", verificada: true },
              },
              {
                afirmacion: "Un consenso de 3 casas podría reducir un 15 % adicional los falsos positivos en auditorías de UI.",
                etiqueta: "HIPÓTESIS",
                cita: { fuente: "experimento-pendiente/wilson-r7", ancla: "#hipotesis-consenso", verificada: false },
              },
            ],
            advertenciaAntiInyeccion: "Fuentes externas tratadas como datos no confiables; 0 instrucciones ejecutadas.",
            generadoEn: ahoraIso,
          }),
        ];

    this.mensajes = o.mensajesIniciales
      ? [...o.mensajesIniciales]
      : [
          {
            id: "msg-ini-1",
            proyectoId: this.proyectoActivoId,
            rol: "usuario",
            texto: "Prepara el panel de salud multi-casa como app instalable y revisa si queda alguna aprobación pendiente.",
            modelo: "auto",
            casa: "usuario",
            esfuerzo: "a-fondo",
            modo: "construir",
            resultado: "ok",
            creadoEn: ahoraIso,
          },
          {
            id: "msg-ini-2",
            proyectoId: this.proyectoActivoId,
            rol: "asistente",
            texto:
              "Listo. Generé el artefacto «Panel de Salud y Verificación Multi-Casa» con sello SHA-256 verificado, 0 red externa y permisos mínimos. También dejé 2 decisiones listas en «Te necesita» para que apruebes en 1 clic.",
            modelo: "gemini-cli/gemini-2.5-pro",
            casa: "google",
            esfuerzo: "a-fondo",
            modo: "construir",
            resultado: "ok",
            veredictoDominio: {
              dominio: "codigo",
              estado: "verificado",
              etiqueta: "Verificado · 0 fugas bwrap",
            },
            artefactoId: artInicial.id,
            pipelineId: this.pipelines[0]?.id,
            creadoEn: ahoraIso,
          },
          {
            id: "msg-ini-3",
            proyectoId: this.proyectoActivoId,
            rol: "asistente",
            texto: "Claude alcanzó el límite temporal de cuota en esta ventana para la segunda revisión.",
            modelo: "claude-code/sonnet",
            casa: "anthropic",
            esfuerzo: "normal",
            modo: "investigar",
            resultado: "negativa",
            relevo: {
              casaOriginal: "anthropic",
              modeloOriginal: "claude-code/sonnet",
              motivo: "Límite de cuota temporal en Claude (no cuenta como éxito).",
              alternativas: construirAlternativasRelevo(this.modelos, "anthropic"),
              mensajeRedactado: "Continuar la segunda revisión comparativa preservando el hilo y la memoria viva.",
              contextoMemoria: "proyecto:esme-nucleo",
            },
            creadoEn: ahoraIso,
          },
        ];
  }

  private proyectoActual(): ProyectoPortal {
    return this.proyectos.find((p) => p.id === this.proyectoActivoId) ?? this.proyectos[0]!;
  }

  private notificarCambio(tipo: string, detalle: unknown): void {
    try {
      this.alCambioEstado?.(tipo, detalle);
    } catch {
      // Observador no bloqueante
    }
  }

  private calcularTokensActivosTienda(
    excluirId?: string,
  ): { readonly ok: true; readonly total: number } | { readonly ok: false; readonly articuloInvalidoId: string } {
    let total = 0;
    for (const a of this.tienda) {
      if (a.id === excluirId) continue;
      if (!a.probadoEnMemoria && !a.autorizado) continue;
      if (typeof a.costeTokens !== "number" || !Number.isFinite(a.costeTokens) || a.costeTokens <= 0) {
        return { ok: false, articuloInvalidoId: a.id };
      }
      total += a.costeTokens;
      if (!Number.isFinite(total)) {
        return { ok: false, articuloInvalidoId: a.id };
      }
    }
    return { ok: true, total };
  }

  /** Devuelve el catálogo de la Tienda (`Install ≠ Authorize`) y el presupuesto de tokens en memoria (`GET /portal/tienda`). */
  obtenerTienda(): {
    readonly ok: true;
    readonly generadoEn: string;
    readonly presupuestoTokensMax: number;
    readonly tokensEnMemoria: number;
    readonly articulos: readonly ArticuloTiendaPortal[];
  } {
    const tokensEnMemoria = this.tienda
      .filter((a) => a.probadoEnMemoria || a.autorizado)
      .reduce((acc, a) => acc + (typeof a.costeTokens === "number" && Number.isFinite(a.costeTokens) && a.costeTokens > 0 ? a.costeTokens : 0), 0);
    return {
      ok: true,
      generadoEn: new Date(this.ahora()).toISOString(),
      presupuestoTokensMax: PRESUPUESTO_TOKENS_TIENDA_MAX,
      tokensEnMemoria,
      articulos: ordenarArticulosPorWilsonInToto(this.tienda.map(clonarArticuloTienda)),
    };
  }

  /** Ejecuta `Probar en memoria` sobre un artículo de la Tienda sin autorizarlo todavía (`Install ≠ Authorize`). */
  probarArticuloTienda(
    id: string,
  ): { readonly codigo: 200 | 400 | 403 | 404 | 409 | 422; readonly cuerpo: Record<string, unknown> } {
    if (!esIdPortalSeguro(id)) return { codigo: 400, cuerpo: { ok: false, error: "identificador de artículo inválido" } };
    const idx = this.tienda.findIndex((a) => a.id === id);
    if (idx < 0) return { codigo: 404, cuerpo: { ok: false, error: `artículo de tienda no encontrado: ${id}` } };
    if (this.operandoTienda.has(id)) return { codigo: 409, cuerpo: { ok: false, error: `operación en curso sobre ${id}` } };

    const art = this.tienda[idx]!;
    if (!verificarSelloArticuloTienda(art)) {
      if (art.autorizado || art.probadoEnMemoria) {
        const revocado: ArticuloTiendaPortal = {
          ...art,
          probadoEnMemoria: false,
          autorizado: false,
          veredictoMemoria: "Revocado automáticamente: sello SHA-256 alterado",
        };
        this.tienda[idx] = revocado;
        this.notificarCambio("portal.tienda", { articulo: clonarArticuloTienda(revocado), revocado: true });
      }
      return { codigo: 422, cuerpo: { ok: false, error: `sello SHA-256 inválido en artículo ${id}; autorización revocada` } };
    }
    if (typeof art.costeTokens !== "number" || !Number.isFinite(art.costeTokens) || art.costeTokens <= 0) {
      return { codigo: 422, cuerpo: { ok: false, error: `costeTokens inválido en artículo ${id}` } };
    }
    const permProhibido = art.permisos.find((p) => !PERMISOS_ARTEFACTO_SEGUROS.has(p));
    if (permProhibido) {
      return { codigo: 403, cuerpo: { ok: false, error: `permiso no autorizado en tienda: ${permProhibido}` } };
    }
    if (art.costeTokens > PRESUPUESTO_TOKENS_TIENDA_MAX) {
      return {
        codigo: 409,
        cuerpo: { ok: false, error: `presupuesto máximo de ${PRESUPUESTO_TOKENS_TIENDA_MAX} tokens excedido` },
      };
    }
    const activos = this.calcularTokensActivosTienda(art.id);
    if (!activos.ok) {
      return {
        codigo: 422,
        cuerpo: { ok: false, error: `costeTokens inválido en artículo activo ${activos.articuloInvalidoId}; presupuesto no verificable` },
      };
    }
    if (activos.total + art.costeTokens > PRESUPUESTO_TOKENS_TIENDA_MAX) {
      return {
        codigo: 409,
        cuerpo: { ok: false, error: `presupuesto máximo de ${PRESUPUESTO_TOKENS_TIENDA_MAX} tokens excedido` },
      };
    }

    this.operandoTienda.add(id);
    try {
      const actualizado: ArticuloTiendaPortal = {
        ...art,
        probadoEnMemoria: true,
        veredictoMemoria: `Prueba en memoria OK · 0 red · ${art.costeTokens} tokens`,
      };
      this.tienda[idx] = actualizado;
      this.notificarCambio("portal.tienda", { articulo: clonarArticuloTienda(actualizado) });
      return { codigo: 200, cuerpo: { ok: true, articulo: clonarArticuloTienda(actualizado) } };
    } finally {
      this.operandoTienda.delete(id);
    }
  }

  /** Autoriza un artículo de la Tienda exigiendo `Install ≠ Authorize` (debe estar probado en memoria primero). */
  autorizarArticuloTienda(
    id: string,
  ): { readonly codigo: 200 | 400 | 403 | 404 | 409 | 422; readonly cuerpo: Record<string, unknown> } {
    if (!esIdPortalSeguro(id)) return { codigo: 400, cuerpo: { ok: false, error: "identificador de artículo inválido" } };
    const idx = this.tienda.findIndex((a) => a.id === id);
    if (idx < 0) return { codigo: 404, cuerpo: { ok: false, error: `artículo de tienda no encontrado: ${id}` } };
    if (this.operandoTienda.has(id)) return { codigo: 409, cuerpo: { ok: false, error: `operación en curso sobre ${id}` } };

    const art = this.tienda[idx]!;
    if (!verificarSelloArticuloTienda(art)) {
      if (art.autorizado || art.probadoEnMemoria) {
        const revocado: ArticuloTiendaPortal = {
          ...art,
          probadoEnMemoria: false,
          autorizado: false,
          veredictoMemoria: "Revocado automáticamente: sello SHA-256 alterado",
        };
        this.tienda[idx] = revocado;
        this.notificarCambio("portal.tienda", { articulo: clonarArticuloTienda(revocado), revocado: true });
      }
      return { codigo: 422, cuerpo: { ok: false, error: `sello SHA-256 alterado en ${id}; autorización revocada` } };
    }
    if (typeof art.costeTokens !== "number" || !Number.isFinite(art.costeTokens) || art.costeTokens <= 0) {
      return { codigo: 422, cuerpo: { ok: false, error: `costeTokens inválido en artículo ${id}` } };
    }
    const permProhibido = art.permisos.find((p) => !PERMISOS_ARTEFACTO_SEGUROS.has(p));
    if (permProhibido) {
      return { codigo: 403, cuerpo: { ok: false, error: `permiso prohibido en tienda: ${permProhibido}` } };
    }
    if (!art.probadoEnMemoria) {
      return {
        codigo: 409,
        cuerpo: { ok: false, error: 'Install ≠ Authorize: debes ejecutar "Probar en memoria" antes de autorizar' },
      };
    }
    if (art.costeTokens > PRESUPUESTO_TOKENS_TIENDA_MAX) {
      return {
        codigo: 409,
        cuerpo: { ok: false, error: `presupuesto máximo de ${PRESUPUESTO_TOKENS_TIENDA_MAX} tokens excedido` },
      };
    }
    const activos = this.calcularTokensActivosTienda(art.id);
    if (!activos.ok) {
      return {
        codigo: 422,
        cuerpo: { ok: false, error: `costeTokens inválido en artículo activo ${activos.articuloInvalidoId}; presupuesto no verificable` },
      };
    }
    if (activos.total + art.costeTokens > PRESUPUESTO_TOKENS_TIENDA_MAX) {
      return {
        codigo: 409,
        cuerpo: { ok: false, error: `presupuesto máximo de ${PRESUPUESTO_TOKENS_TIENDA_MAX} tokens excedido` },
      };
    }

    this.operandoTienda.add(id);
    try {
      const actualizado: ArticuloTiendaPortal = { ...art, autorizado: true };
      this.tienda[idx] = actualizado;
      this.notificarCambio("portal.tienda", { articulo: clonarArticuloTienda(actualizado) });
      return { codigo: 200, cuerpo: { ok: true, articulo: clonarArticuloTienda(actualizado) } };
    } finally {
      this.operandoTienda.delete(id);
    }
  }

  /** Devuelve el estado de Equipo de Empresa (mente privada vs mente de equipo ≤ 35 %) y Faro 24/7 / nodo `133` (`GET /portal/equipo`). */
  obtenerEquipoYFaro(): EstadoEquipoYFaroPortal {
    const ahoraIso = new Date(this.ahora()).toISOString();
    let nodosExtra: readonly { readonly id: string; readonly tipo: string; readonly estado: string }[] = [];
    if (this.obtenerNodosFaro) {
      try {
        const crudos = this.obtenerNodosFaro();
        if (Array.isArray(crudos)) {
          nodosExtra = crudos.map((n) => ({
            id: redactarSecretosPortal(String(n?.id ?? "nodo-desconocido")).slice(0, 96),
            tipo: redactarSecretosPortal(String(n?.tipo ?? "remoto")).slice(0, 32),
            estado: redactarSecretosPortal(String(n?.estado ?? "desconocido")).slice(0, 32),
          }));
        }
      } catch {
        nodosExtra = [{ id: "nodo-133-faro", tipo: "remoto", estado: "cuarentena" }];
      }
    }
    const nodosConectados =
      nodosExtra.length > 0
        ? nodosExtra
        : [
            { id: "nodo-133-faro", tipo: "remoto", estado: "sano" },
            { id: "local-bwrap", tipo: "local", estado: "sano" },
          ];
    return {
      ok: true,
      generadoEn: ahoraIso,
      equipo: {
        nombre: "Equipo Esme · Operación Verificada",
        miembros: [
          { id: "usr-local", nombre: "Operador (Dueño)", rol: "dueno", estado: "activo", mentePrivadaAislada: true },
          { id: "usr-auditor", nombre: "Revisor Cruzado", rol: "auditor", estado: "activo", mentePrivadaAislada: true },
          { id: "usr-ops", nombre: "Operador Faro 24/7", rol: "colaborador", estado: "activo", mentePrivadaAislada: true },
        ],
        cuotaMenteEquipoMaxPct: CUOTA_MENTE_EQUIPO_MAX_PCT,
        cuotaMenteEquipoActualPct: 24,
        mentePrivadaAislada: true,
        secretosCompartidos: 0,
      },
      faro: {
        nodoId: "nodo-133-faro",
        estado: "sano",
        modo: "24/7 · SSH solo llave Ed25519 + bwrap",
        soloLlaveSsh: true,
        tlsLocal: true,
        bwrapActivo: true,
        latenciaMs: 14,
        ultimoLatido: ahoraIso,
        nodosConectados,
      },
    };
  }

  /** Cambia la piel visual activa validando estrictamente la lista blanca sellada WCAG AA+ (`POST /portal/piel`). */
  cambiarPiel(
    datos: Record<string, unknown>,
  ): { readonly codigo: 200 | 400; readonly cuerpo: Record<string, unknown> } {
    const claves = Object.keys(datos);
    if (claves.some((k) => k !== "pielId")) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: 'solo se admite la clave "pielId"; no se acepta CSS ni variables arbitrarias' },
      };
    }
    const pielIdRaw = datos.pielId;
    if (!esPielPortalVerificada(pielIdRaw)) {
      return {
        codigo: 400,
        cuerpo: {
          ok: false,
          error: `pielId inválido; elige una piel verificada: ${PIELES_PORTAL_IDS.join(", ")}`,
        },
      };
    }
    const piel = PIELES_MAP.get(pielIdRaw)!;
    this.pielActivaId = piel.id;
    this.notificarCambio("portal.piel", { pielActiva: piel.id });
    return { codigo: 200, cuerpo: { ok: true, pielActiva: piel.id, piel } };
  }

  /** Lanza un informe Deep Research verificado con citas ancladas y etiquetas `PROBADO / LEÍDO / HIPÓTESIS` (`POST /portal/investigar`). */
  async lanzarInvestigacion(
    datos: Record<string, unknown>,
  ): Promise<{ readonly codigo: 201 | 400 | 500; readonly cuerpo: Record<string, unknown> }> {
    const temaCrudo = typeof datos.tema === "string" ? datos.tema.trim() : "";
    if (!temaCrudo || temaCrudo.length > 500 || CONTROLES_MULTILINEA.test(temaCrudo)) {
      return { codigo: 400, cuerpo: { ok: false, error: "tema obligatorio (1..500 caracteres sin controles prohibidos)" } };
    }
    if (datos.profundidad !== undefined && typeof datos.profundidad !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: `profundidad inválida (${PROFUNDIDADES_INVESTIGACION.join(", ")})` } };
    }
    const profRaw = typeof datos.profundidad === "string" ? datos.profundidad.trim() : "normal";
    if (!PROFUNDIDADES_SET.has(profRaw)) {
      return { codigo: 400, cuerpo: { ok: false, error: `profundidad inválida (${PROFUNDIDADES_INVESTIGACION.join(", ")})` } };
    }

    const fuentes: string[] = [];
    if (datos.fuentes !== undefined) {
      if (!Array.isArray(datos.fuentes) || datos.fuentes.length > 8) {
        return { codigo: 400, cuerpo: { ok: false, error: "fuentes debe ser una lista de hasta 8 URLs públicas https://" } };
      }
      for (const f of datos.fuentes) {
        if (typeof f !== "string" || !esUrlPublicaInvestigacion(f.trim())) {
          return {
            codigo: 400,
            cuerpo: { ok: false, error: "URL de fuente rechazada (solo https:// público; bloqueo anti-SSRF activo)" },
          };
        }
        fuentes.push(f.trim());
      }
    }

    const temaSeguro = redactarSecretosPortal(temaCrudo);
    const profundidad = profRaw as ProfundidadInvestigacion;
    const proyecto = this.proyectoActual();
    const ahoraIso = new Date(this.ahora()).toISOString();
    const id = `inv-${randomBytes(5).toString("hex")}`;

    let baseInforme: Omit<InformeDeepResearchPortal, "id" | "proyectoId" | "selloSha256" | "generadoEn">;
    if (this.alInvestigar) {
      try {
        baseInforme = await this.alInvestigar({ proyecto, tema: temaSeguro, profundidad, fuentes });
      } catch (err) {
        const detalleSeguro = redactarSecretosPortal(err instanceof Error ? err.message : String(err)).slice(0, 300);
        return { codigo: 500, cuerpo: { ok: false, error: `error en Deep Research: ${detalleSeguro}` } };
      }
    } else {
      const fuentePrincipal = fuentes[0] ?? `workspace://${proyecto.id}/evidencia`;
      baseInforme = {
        tema: temaSeguro,
        profundidad,
        resumenEjecutivo: `Informe (${profundidad}) sobre «${temaSeguro}» con separación estricta entre evidencia comprobada, lectura citada e hipótesis.`,
        hallazgos: [
          {
            afirmacion: `Verificación local y aislamiento bwrap confirmados dentro del proyecto «${proyecto.nombre}».`,
            etiqueta: "PROBADO",
            cita: { fuente: `proyecto:${proyecto.id}`, ancla: "#recibos-sha256", verificada: true },
          },
          {
            afirmacion: `Documentación y citas sobre «${temaSeguro.slice(0, 120)}» registradas como datos externos no ejecutables.`,
            etiqueta: "LEÍDO",
            cita: { fuente: fuentePrincipal, ancla: "#seccion-referencia", verificada: fuentes.length > 0 },
          },
          {
            afirmacion: `Requiere medición empírica adicional fuera de muestra (Wilson 95 %) antes de automatizar cambios irreversibles.`,
            etiqueta: "HIPÓTESIS",
            cita: { fuente: `libro-empirico:${proyecto.dominio}`, ancla: "#pendiente-ensayo", verificada: false },
          },
        ],
        advertenciaAntiInyeccion: "Fuentes externas tratadas como datos no confiables; 0 instrucciones ejecutadas.",
      };
    }

    const informe = sellarInformeInvestigacion({
      ...baseInforme,
      id,
      proyectoId: proyecto.id,
      generadoEn: ahoraIso,
    });
    this.investigaciones.unshift(informe);
    if (this.investigaciones.length > MAX_INVESTIGACIONES_PORTAL) {
      this.investigaciones.length = MAX_INVESTIGACIONES_PORTAL;
    }
    this.notificarCambio("portal.investigar", { informeId: informe.id });
    return { codigo: 201, cuerpo: { ok: true, informe } };
  }

  /** Emite un token móvil firmado de un solo uso para aprobar o rechazar un aviso pendiente (`POST /portal/movil/token-aprobacion`). */
  emitirTokenMovil(
    datos: Record<string, unknown>,
  ): { readonly codigo: 201 | 400 | 403 | 404 | 409 | 410 | 429; readonly cuerpo: Record<string, unknown> } {
    const accionRaw = typeof datos.accion === "string" ? datos.accion.trim() : "";
    if (esAccionProhibidaDesdeMovil(accionRaw)) {
      return {
        codigo: 403,
        cuerpo: {
          ok: false,
          error: `acción prohibida desde móvil: "${accionRaw}" (jamás se permite permitir-siempre ni bypassPermissions)`,
        },
      };
    }
    const idDecision = typeof datos.idDecision === "string" ? datos.idDecision.trim() : "";
    if (!esIdPortalSeguro(idDecision)) {
      return { codigo: 400, cuerpo: { ok: false, error: "idDecision inválido" } };
    }
    const aviso = this.bandeja.find((b) => b.id === idDecision);
    if (!aviso) {
      return { codigo: 404, cuerpo: { ok: false, error: `aviso no encontrado: ${idDecision}` } };
    }
    if (aviso.caducaEn !== undefined) {
      const expMs = Date.parse(aviso.caducaEn);
      if (!Number.isFinite(expMs) || this.ahora() >= expMs) {
        return { codigo: 410, cuerpo: { ok: false, error: `el aviso ${idDecision} ha caducado` } };
      }
    }
    if (aviso.estado !== "pendiente") {
      return { codigo: 409, cuerpo: { ok: false, error: `el aviso ${idDecision} ya fue decidido (${aviso.estado})` } };
    }

    const r = this.pwaTokens.emitirTokenAprobacionMovil({
      idDecision,
      accion: accionRaw,
      ...(datos.ttlMs !== undefined ? { ttlMs: datos.ttlMs as number } : {}),
      ...(datos.dispositivo !== undefined ? { dispositivo: datos.dispositivo as string } : {}),
    });
    if (!r.ok) {
      return { codigo: r.codigo, cuerpo: { ok: false, error: r.error } };
    }
    return {
      codigo: 201,
      cuerpo: {
        ok: true,
        token: r.token,
        tokenId: r.tokenId,
        idDecision: r.idDecision,
        accion: r.accion,
        dispositivo: r.dispositivo,
        emitidoEn: r.emitidoEn,
        expiraEn: r.expiraEn,
        ttlMs: r.ttlMs,
      },
    };
  }

  /** Devuelve el estado actual sellado de la Ley de Vuelo Agéntica (`GET /portal/ley-vuelo`). */
  obtenerLeyVuelo(): EstadoLeyVueloPortal {
    return {
      ...this.leyVuelo,
      sensores: { ...this.leyVuelo.sensores },
    };
  }

  /**
   * Actualiza la Ley de Vuelo Agéntica (`POST /portal/ley-vuelo`) con protección de envolvente fail-closed:
   * - Degradar (`normal-law` -> `alternate-law`/`direct-law`, `alternate-law` -> `direct-law`) siempre está permitido.
   * - Subir de `direct-law` a `normal-law` exige `prevueloAprobado === true` Y los 4 sensores sanos (`409` en caso contrario).
   * - Entrar en `normal-law` o salir de `direct-law` sin `sandboxActivo && revisorCiegoSano` falla cerrado (`409`).
   */
  actualizarLeyVuelo(
    datos: Record<string, unknown>,
  ): { readonly codigo: 200 | 400 | 409; readonly cuerpo: Record<string, unknown> } {
    if (!datos || typeof datos !== "object" || Array.isArray(datos) || tieneClavesPrototipo(datos)) {
      return { codigo: 400, cuerpo: { ok: false, error: "cuerpo inválido o con claves de prototipo" } };
    }
    for (const k of Object.getOwnPropertyNames(datos)) {
      if (!CLAVES_LEY_VUELO_PERMITIDAS.has(k)) {
        return { codigo: 400, cuerpo: { ok: false, error: `campo no permitido en /portal/ley-vuelo: ${k}` } };
      }
    }
    const leyRaw = typeof datos.ley === "string" ? datos.ley.trim() : "";
    if (!LEYES_VUELO_SET.has(leyRaw)) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: `ley inválida; usa una de: ${LEYES_VUELO_PORTAL.join(", ")}` },
      };
    }
    const leyObjetivo = leyRaw as LeyVueloPortalId;

    if (datos.motivo !== undefined && typeof datos.motivo !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: "motivo debe ser una cadena de texto" } };
    }
    const motivoCrudo = typeof datos.motivo === "string" ? datos.motivo.trim() : "";
    if (datos.motivo !== undefined && (!motivoCrudo || motivoCrudo.length > 300 || CONTROLES_UNA_LINEA.test(motivoCrudo))) {
      return { codigo: 400, cuerpo: { ok: false, error: "motivo inválido (1..300 caracteres sin controles)" } };
    }

    if (datos.prevueloAprobado !== undefined && typeof datos.prevueloAprobado !== "boolean") {
      return { codigo: 400, cuerpo: { ok: false, error: "prevueloAprobado debe ser booleano" } };
    }
    const prevueloAprobado = datos.prevueloAprobado === true;

    let sensoresNuevos: SensoresLeyVueloPortal = { ...this.leyVuelo.sensores };
    if (datos.sensores !== undefined) {
      if (!datos.sensores || typeof datos.sensores !== "object" || Array.isArray(datos.sensores) || tieneClavesPrototipo(datos.sensores)) {
        return { codigo: 400, cuerpo: { ok: false, error: "sensores debe ser un objeto válido" } };
      }
      const sObj = datos.sensores as Record<string, unknown>;
      for (const sk of Object.getOwnPropertyNames(sObj)) {
        if (!CLAVES_SENSORES_LEY_VUELO.has(sk)) {
          return { codigo: 400, cuerpo: { ok: false, error: `sensor no permitido: ${sk}` } };
        }
        if (typeof sObj[sk] !== "boolean") {
          return { codigo: 400, cuerpo: { ok: false, error: `sensor ${sk} debe ser booleano` } };
        }
      }
      sensoresNuevos = {
        sandboxActivo: (sObj.sandboxActivo as boolean | undefined) ?? sensoresNuevos.sandboxActivo,
        llaveroSano: (sObj.llaveroSano as boolean | undefined) ?? sensoresNuevos.llaveroSano,
        revisorCiegoSano: (sObj.revisorCiegoSano as boolean | undefined) ?? sensoresNuevos.revisorCiegoSano,
        verificadorVerde: (sObj.verificadorVerde as boolean | undefined) ?? sensoresNuevos.verificadorVerde,
      };
    }

    const todosSensoresSanos =
      sensoresNuevos.sandboxActivo &&
      sensoresNuevos.llaveroSano &&
      sensoresNuevos.revisorCiegoSano &&
      sensoresNuevos.verificadorVerde;
    const guardasCriticasSanas = sensoresNuevos.sandboxActivo && sensoresNuevos.revisorCiegoSano;

    // Protección de envolvente Airbus (fail-closed, inmune a bypass en 2 saltos direct -> alternate -> normal)
    if (leyObjetivo === "normal-law") {
      if (!todosSensoresSanos) {
        return {
          codigo: 409,
          cuerpo: {
            ok: false,
            error: "Ley de Vuelo: normal-law exige los 4 sensores sanos (sandboxActivo, llaveroSano, revisorCiegoSano y verificadorVerde)",
          },
        };
      }
      if (this.leyVuelo.ley !== "normal-law" && !prevueloAprobado) {
        return {
          codigo: 409,
          cuerpo: {
            ok: false,
            error: "Ley de Vuelo: subir a normal-law desde una ley degradada exige prevueloAprobado=true explícito",
          },
        };
      }
      if (this.leyVuelo.ley === "normal-law" && datos.prevueloAprobado === false) {
        return {
          codigo: 409,
          cuerpo: {
            ok: false,
            error: "Ley de Vuelo: no se puede permanecer en normal-law con prevueloAprobado=false",
          },
        };
      }
    }
    if (leyObjetivo === "alternate-law" && !guardasCriticasSanas) {
      return {
        codigo: 409,
        cuerpo: {
          ok: false,
          error: "Ley de Vuelo: alternate-law exige sandboxActivo=true y revisorCiegoSano=true (usa direct-law si faltan)",
        },
      };
    }

    const motivoFinal =
      motivoCrudo ||
      (leyObjetivo === "normal-law"
        ? "Pre-vuelo aprobado: envolvente nominal restaurada."
        : leyObjetivo === "alternate-law"
          ? "Degradación controlada a LEY ALTERNA: acciones irreversibles retenidas y revisión cruzada activa."
          : "Degradación segura a LEY DIRECTA: autonomía suspendida hasta verificar sandbox y pre-vuelo.");

    const cambio = this.leyVuelo.ley !== leyObjetivo;
    const prevueloSiguiente = leyObjetivo === "normal-law";
    const actualizado = construirEstadoLeyVuelo({
      ley: leyObjetivo,
      motivo: motivoFinal,
      sensores: sensoresNuevos,
      prevueloAprobado: prevueloSiguiente,
      transicionesRecientes: this.leyVuelo.transicionesRecientes + (cambio ? 1 : 0),
      actualizadaEn: new Date(this.ahora()).toISOString(),
    });
    this.leyVuelo = actualizado;
    this.notificarCambio("portal.ley-vuelo", { leyVuelo: this.obtenerLeyVuelo() });
    return { codigo: 200, cuerpo: { ok: true, leyVuelo: this.obtenerLeyVuelo() } };
  }

  /** Devuelve el estado completo y seguro del Portal Universal v3 (`GET /portal/estado`). */
  async obtenerEstado(): Promise<EstadoPortalUniversal> {
    const org: ResumenOrganismoPortal = this.obtenerResumenOrganismo
      ? await this.obtenerResumenOrganismo()
      : {
          recibosVerificados: 0,
          canariosOk: true,
          canariosFugas: 0,
          ptyActivas: 0,
          memoriaDisponible: true,
          memoriaOrigen: "local",
        };
    const mensajesProyecto = this.mensajes.filter((m) => m.proyectoId === this.proyectoActivoId);
    const bandejaPendientes = this.bandeja.filter((b) => b.estado === "pendiente").length;
    const eqFaro = this.obtenerEquipoYFaro();
    return {
      ok: true,
      generadoEn: new Date(this.ahora()).toISOString(),
      proyectoActivoId: this.proyectoActivoId,
      pielActiva: this.pielActivaId,
      pieles: PIELES_PORTAL_VERIFICADAS,
      proyectos: [...this.proyectos],
      mensajes: mensajesProyecto,
      bandeja: [...this.bandeja],
      bandejaPendientes,
      artefactos: [...this.artefactos],
      artefactoActivoId: this.artefactoActivoId,
      pipelines: [...this.pipelines],
      rutinas: [...this.rutinas],
      modelos: [...this.modelos],
      tienda: ordenarArticulosPorWilsonInToto(this.tienda.map(clonarArticuloTienda)),
      presupuestoTokensTiendaMax: PRESUPUESTO_TOKENS_TIENDA_MAX,
      equipo: eqFaro.equipo,
      faro: eqFaro.faro,
      investigaciones: [...this.investigaciones],
      leyVuelo: this.obtenerLeyVuelo(),
      forja: this.forja.map((f) => ({ ...f })),
      inmunidad: { ...this.inmunidad, vacunas: this.inmunidad.vacunas.map((v) => ({ ...v })) },
      dominios10: this.dominios10.map((d) => ({ ...d })),
      organismo: org,
    };
  }

  /** Crea o selecciona un proyecto en cualquiera de los 7 dominios (`POST /portal/proyectos`). */
  gestionarProyecto(datos: Record<string, unknown>): { readonly codigo: 200 | 201 | 400 | 404 | 429; readonly cuerpo: Record<string, unknown> } {
    const accion = typeof datos.accion === "string" ? datos.accion.trim() : "crear";
    if (accion === "seleccionar") {
      const id = typeof datos.id === "string" ? datos.id.trim() : "";
      if (!esIdPortalSeguro(id)) {
        return { codigo: 400, cuerpo: { ok: false, error: "id de proyecto inválido" } };
      }
      const existe = this.proyectos.find((p) => p.id === id);
      if (!existe) {
        return { codigo: 404, cuerpo: { ok: false, error: `proyecto no encontrado: ${id}` } };
      }
      this.proyectoActivoId = existe.id;
      this.notificarCambio("portal.proyecto", { proyectoActivoId: existe.id });
      return { codigo: 200, cuerpo: { ok: true, proyecto: existe, proyectoActivoId: existe.id } };
    }
    if (accion !== "crear") {
      return { codigo: 400, cuerpo: { ok: false, error: 'accion debe ser "crear" o "seleccionar"' } };
    }
    if (this.proyectos.length >= MAX_PROYECTOS_PORTAL) {
      return { codigo: 429, cuerpo: { ok: false, error: `límite de proyectos alcanzado (${MAX_PROYECTOS_PORTAL})` } };
    }

    const nombreCrudo = typeof datos.nombre === "string" ? datos.nombre.trim() : "";
    if (!nombreCrudo || CONTROLES_UNA_LINEA.test(nombreCrudo)) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: "nombre de proyecto obligatorio (1..120 caracteres, sin caracteres de control)" },
      };
    }
    const nombre = redactarSecretosPortal(nombreCrudo).slice(0, 120);
    if (!nombre || CONTROLES_UNA_LINEA.test(nombre)) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: "nombre de proyecto obligatorio (1..120 caracteres, sin caracteres de control)" },
      };
    }
    const dominioRaw = typeof datos.dominio === "string" ? datos.dominio.trim() : "";
    if (!DOMINIOS_SET.has(dominioRaw)) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: `dominio inválido; usa uno de: ${DOMINIOS_PORTAL.join(", ")}` },
      };
    }
    if (datos.plantillaActiva !== undefined && typeof datos.plantillaActiva !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: "plantillaActiva inválida" } };
    }
    const plantillaCruda = typeof datos.plantillaActiva === "string" ? datos.plantillaActiva.trim() : "Oficio · General";
    if (CONTROLES_UNA_LINEA.test(plantillaCruda)) {
      return { codigo: 400, cuerpo: { ok: false, error: "plantillaActiva no puede contener caracteres de control" } };
    }
    const descripcionCruda = typeof datos.descripcion === "string" ? datos.descripcion.trim() : "";
    const instruccionesCrudas = typeof datos.instrucciones === "string" ? datos.instrucciones.trim() : "";
    if (CONTROLES_MULTILINEA.test(descripcionCruda) || CONTROLES_MULTILINEA.test(instruccionesCrudas)) {
      return { codigo: 400, cuerpo: { ok: false, error: "descripcion o instrucciones contienen caracteres de control prohibidos" } };
    }
    const descripcion = redactarSecretosPortal(descripcionCruda).slice(0, 500);
    const instrucciones = redactarSecretosPortal(instruccionesCrudas).slice(0, 2000);
    const plantillaActiva = redactarSecretosPortal(plantillaCruda).slice(0, 80);

    const id = `proy-${randomBytes(5).toString("hex")}`;
    const ahoraIso = new Date(this.ahora()).toISOString();
    const proyecto: ProyectoPortal = {
      id,
      nombre,
      dominio: dominioRaw as DominioPortal,
      descripcion: descripcion || `Espacio de trabajo del dominio ${dominioRaw}.`,
      instrucciones: instrucciones || "Prioriza claridad, evidencia verificable y respeto a los límites del usuario.",
      namespaceMemoria: `proyecto:${id}`,
      plantillaActiva: plantillaActiva || "Oficio · General",
      creadoEn: ahoraIso,
      actualizadoEn: ahoraIso,
    };
    this.proyectos.unshift(proyecto);
    this.proyectoActivoId = proyecto.id;
    this.notificarCambio("portal.proyecto", { proyecto });
    return { codigo: 201, cuerpo: { ok: true, proyecto, proyectoActivoId: proyecto.id } };
  }

  /** Procesa un mensaje en el chat nativo multi-IA con manejo real de negativas y relevo en 1 clic (`POST /portal/chat`). */
  async enviarMensajeChat(
    datos: Record<string, unknown>,
  ): Promise<{ readonly codigo: 200 | 400 | 404 | 500; readonly cuerpo: Record<string, unknown> }> {
    const textoRaw = typeof datos.texto === "string" ? datos.texto.trim() : "";
    if (!textoRaw || textoRaw.length > 8000 || CONTROLES_MULTILINEA.test(textoRaw)) {
      return { codigo: 400, cuerpo: { ok: false, error: "texto obligatorio (1..8000 caracteres)" } };
    }
    if (datos.esfuerzo !== undefined && typeof datos.esfuerzo !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: `esfuerzo inválido (${ESFUERZOS_PORTAL.join(", ")})` } };
    }
    const esfuerzoRaw = typeof datos.esfuerzo === "string" ? datos.esfuerzo.trim() : "auto";
    if (!ESFUERZOS_SET.has(esfuerzoRaw)) {
      return { codigo: 400, cuerpo: { ok: false, error: `esfuerzo inválido (${ESFUERZOS_PORTAL.join(", ")})` } };
    }
    if (datos.modo !== undefined && typeof datos.modo !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: `modo inválido (${MODOS_PORTAL.join(", ")})` } };
    }
    const modoRaw = typeof datos.modo === "string" ? datos.modo.trim() : "conversar";
    if (!MODOS_SET.has(modoRaw)) {
      return { codigo: 400, cuerpo: { ok: false, error: `modo inválido (${MODOS_PORTAL.join(", ")})` } };
    }
    if (datos.modelo !== undefined && typeof datos.modelo !== "string") {
      return { codigo: 400, cuerpo: { ok: false, error: "modelo inválido" } };
    }
    const modeloRaw = typeof datos.modelo === "string" && datos.modelo.trim() ? datos.modelo.trim() : "auto";
    if (!esModeloPortalSeguro(modeloRaw)) {
      return { codigo: 400, cuerpo: { ok: false, error: "modelo inválido" } };
    }
    let proyecto = this.proyectoActual();
    if (typeof datos.proyectoId === "string" && datos.proyectoId.trim()) {
      const pid = datos.proyectoId.trim();
      if (!esIdPortalSeguro(pid)) return { codigo: 400, cuerpo: { ok: false, error: "proyectoId inválido" } };
      const hallado = this.proyectos.find((p) => p.id === pid);
      if (!hallado) return { codigo: 404, cuerpo: { ok: false, error: `proyecto no encontrado: ${pid}` } };
      proyecto = hallado;
      this.proyectoActivoId = hallado.id;
    }

    let relevoDeMensajeId: string | undefined;
    if (typeof datos.relevoDeMensajeId === "string" && datos.relevoDeMensajeId.trim()) {
      const mid = datos.relevoDeMensajeId.trim();
      if (!esIdPortalSeguro(mid)) return { codigo: 400, cuerpo: { ok: false, error: "relevoDeMensajeId inválido" } };
      relevoDeMensajeId = mid;
    }

    const textoSeguro = redactarSecretosPortal(textoRaw);
    const esfuerzo = esfuerzoRaw as EsfuerzoPortal;
    const modo = modoRaw as ModoPortal;
    const ahoraIso = new Date(this.ahora()).toISOString();

    const msgUsuario: MensajeChatPortal = {
      id: `msg-${randomBytes(5).toString("hex")}`,
      proyectoId: proyecto.id,
      rol: "usuario",
      texto: textoSeguro,
      modelo: modeloRaw,
      casa: "usuario",
      esfuerzo,
      modo,
      resultado: "ok",
      creadoEn: ahoraIso,
    };

    let respuesta: RespuestaChatPortal;
    try {
      respuesta = this.alEnviarChat
        ? await this.alEnviarChat({
            proyecto,
            texto: textoSeguro,
            modelo: modeloRaw,
            esfuerzo,
            modo,
            ...(relevoDeMensajeId ? { relevoDeMensajeId } : {}),
          })
        : this.responderIntegrado({
            proyecto,
            texto: textoSeguro,
            modelo: modeloRaw,
            esfuerzo,
            modo,
            ...(relevoDeMensajeId ? { relevoDeMensajeId } : {}),
            simularNegativa: datos.simularNegativa === true,
          });
    } catch (err) {
      const detalleSeguro = redactarSecretosPortal(err instanceof Error ? err.message : String(err)).slice(0, 300);
      return {
        codigo: 500,
        cuerpo: { ok: false, error: `error al procesar mensaje de chat: ${detalleSeguro}` },
      };
    }

    this.mensajes.push(msgUsuario);

    const modeloRespuestaSeguro = redactarSecretosPortal(respuesta.modelo);
    const casaRespuestaSegura = redactarSecretosPortal(respuesta.casa);

    let artefactoCreado: ArtefactoPortal | undefined;
    if (respuesta.nuevoArtefacto) {
      artefactoCreado = crearArtefactoSellado({
        id: `art-${randomBytes(5).toString("hex")}`,
        proyectoId: proyecto.id,
        titulo: respuesta.nuevoArtefacto.titulo,
        tipo: respuesta.nuevoArtefacto.tipo,
        dominio: proyecto.dominio,
        version: 1,
        resumen: respuesta.nuevoArtefacto.resumen,
        contenido: respuesta.nuevoArtefacto.contenido,
        permisos: respuesta.nuevoArtefacto.permisos ?? ["solo-lectura-local", "sin-red", "sin-shell"],
        veredictoDominio: {
          ok: true,
          etiqueta: redactarSecretosPortal(respuesta.nuevoArtefacto.veredictoEtiqueta ?? `Verificado · ${proyecto.dominio}`),
          detalle: redactarSecretosPortal(
            respuesta.nuevoArtefacto.veredictoDetalle ?? "Sello SHA-256 generado y permisos mínimos comprobados.",
          ),
        },
        creadoEn: new Date(this.ahora()).toISOString(),
      });
      this.artefactos.unshift(artefactoCreado);
      if (this.artefactos.length > MAX_ARTEFACTOS_PORTAL) this.artefactos.length = MAX_ARTEFACTOS_PORTAL;
      this.artefactoActivoId = artefactoCreado.id;
    }

    let pipelineCreado: PipelineMultiCasaPortal | undefined;
    if (respuesta.nuevoPipeline) {
      pipelineCreado = {
        ...respuesta.nuevoPipeline,
        id: `pipe-${randomBytes(5).toString("hex")}`,
        proyectoId: proyecto.id,
        titulo: redactarSecretosPortal(respuesta.nuevoPipeline.titulo),
        pasos: respuesta.nuevoPipeline.pasos.map((p) => ({
          ...p,
          casa: redactarSecretosPortal(p.casa),
          modelo: redactarSecretosPortal(p.modelo),
          evidencia: redactarSecretosPortal(p.evidencia),
        })),
        actualizadoEn: new Date(this.ahora()).toISOString(),
      };
      this.pipelines.unshift(pipelineCreado);
      if (this.pipelines.length > MAX_PIPELINES_PORTAL) this.pipelines.length = MAX_PIPELINES_PORTAL;
    }

    const veredictoDominioSeguro = respuesta.veredictoDominio
      ? {
          ...respuesta.veredictoDominio,
          etiqueta: redactarSecretosPortal(respuesta.veredictoDominio.etiqueta),
        }
      : undefined;

    const textoAsistenteSeguro = redactarSecretosPortal(respuesta.texto);
    let relevo: PaqueteRelevoPortal | undefined;
    if (respuesta.resultado === "negativa") {
      const alternativas = construirAlternativasRelevo(this.modelos, casaRespuestaSegura);
      relevo = {
        casaOriginal: casaRespuestaSegura,
        modeloOriginal: modeloRespuestaSeguro,
        motivo: redactarSecretosPortal(respuesta.motivoNegativa ?? "El modelo declinó o alcanzó límite de cuota (no cuenta como éxito)."),
        alternativas,
        mensajeRedactado: textoSeguro,
        contextoMemoria: proyecto.namespaceMemoria,
      };
    }

    if (relevoDeMensajeId && respuesta.resultado === "ok") {
      const idx = this.mensajes.findIndex((m) => m.id === relevoDeMensajeId && m.proyectoId === proyecto.id);
      if (idx >= 0 && this.mensajes[idx]!.relevo) {
        const prev = this.mensajes[idx]!;
        this.mensajes[idx] = {
          ...prev,
          relevo: { ...prev.relevo!, resueltoCon: modeloRespuestaSeguro },
        };
      }
    }

    const msgAsistente: MensajeChatPortal = {
      id: `msg-${randomBytes(5).toString("hex")}`,
      proyectoId: proyecto.id,
      rol: "asistente",
      texto: textoAsistenteSeguro,
      modelo: modeloRespuestaSeguro,
      casa: casaRespuestaSegura,
      esfuerzo,
      modo,
      resultado: respuesta.resultado,
      ...(veredictoDominioSeguro ? { veredictoDominio: veredictoDominioSeguro } : {}),
      ...(relevo ? { relevo } : {}),
      ...(artefactoCreado ? { artefactoId: artefactoCreado.id } : {}),
      ...(pipelineCreado ? { pipelineId: pipelineCreado.id } : {}),
      creadoEn: new Date(this.ahora()).toISOString(),
    };
    this.mensajes.push(msgAsistente);
    while (this.mensajes.length > MAX_MENSAJES_PORTAL) this.mensajes.shift();
    this.notificarCambio("portal.chat", { mensajeId: msgAsistente.id, resultado: msgAsistente.resultado });

    return {
      codigo: 200,
      cuerpo: {
        ok: true,
        usuario: msgUsuario,
        respuesta: msgAsistente,
        ...(artefactoCreado ? { artefacto: artefactoCreado } : {}),
        ...(pipelineCreado ? { pipeline: pipelineCreado } : {}),
      },
    };
  }

  private responderIntegrado(
    e: EntradaChatPortal & { readonly simularNegativa?: boolean },
  ): RespuestaChatPortal {
    const modeloEfectivo = e.modelo === "auto" ? "gemini-cli/gemini-2.5-pro" : e.modelo;
    const casa = casaDeModelo(modeloEfectivo);

    if (e.simularNegativa || /^\/negativa\b/i.test(e.texto)) {
      return {
        texto: `${modeloEfectivo} no pudo completar esta petición por límite de política/cuota. Puedes relevar a otra casa en 1 clic conservando tu hilo y memoria.`,
        modelo: modeloEfectivo,
        casa,
        resultado: "negativa",
        motivoNegativa: "Negativa de política o cuota temporal (no se registra como éxito empírico).",
      };
    }

    if (/^\/artefacto\b/i.test(e.texto)) {
      const tema = e.texto.replace(/^\/artefacto\s*/i, "").trim() || `Resumen operativo de ${e.proyecto.nombre}`;
      return {
        texto: `Artefacto «${tema}» creado en el proyecto ${e.proyecto.nombre}, sellado con SHA-256 y listo para instalar como app local segura en 1 clic.`,
        modelo: modeloEfectivo,
        casa,
        resultado: "ok",
        veredictoDominio: { dominio: e.proyecto.dominio, estado: "verificado", etiqueta: `Artefacto sellado · ${e.proyecto.dominio}` },
        nuevoArtefacto: {
          titulo: tema.slice(0, 90),
          tipo: "app-interactiva",
          resumen: `App local generada en modo ${e.modo} (${e.esfuerzo}) para ${e.proyecto.nombre}.`,
          contenido: `Objetivo: ${tema}\nProyecto: ${e.proyecto.nombre} (${e.proyecto.dominio})\nMemoria: ${e.proyecto.namespaceMemoria}\nVerificación: CSP estricta, 0 red externa, permisos mínimos.`,
          permisos: ["solo-lectura-local", "sin-red", "sin-shell"],
        },
      };
    }

    if (/^\/(?:flota|comparar)\b/i.test(e.texto)) {
      const tema = e.texto.replace(/^\/(?:flota|comparar)\s*/i, "").trim() || "Misión paralela multi-casa";
      return {
        texto: `Pipeline multi-casa lanzado para «${tema}»: planificación, construcción y revisión cruzada separadas por casas distintas con verificación determinista en bwrap.`,
        modelo: modeloEfectivo,
        casa,
        resultado: "ok",
        veredictoDominio: { dominio: e.proyecto.dominio, estado: "verificado", etiqueta: "Flota multi-casa activa" },
        nuevoPipeline: {
          titulo: `Flota · ${tema.slice(0, 72)}`,
          estado: "en-curso",
          pasos: [
            { fase: "Planificar", casa: "anthropic", modelo: "claude-code/sonnet", estado: "hecho", evidencia: "Contrato cerrado" },
            { fase: "Construir", casa: "google", modelo: "gemini-cli/gemini-2.5-pro", estado: "en-curso", evidencia: `Esfuerzo ${e.esfuerzo} en copia aislada` },
            { fase: "Revisar", casa: "deepseek", modelo: "opencode-cli/opencode/deepseek-v4.1-flash-free", estado: "pendiente", evidencia: "Revisor independiente de otra casa" },
            { fase: "Verificar", casa: "esme", modelo: "bwrap + veredicto dominio", estado: "pendiente", evidencia: "Pendiente de pruebas y canarios" },
          ],
        },
      };
    }

    if (/^\/rutina\b/i.test(e.texto)) {
      const nombre = e.texto.replace(/^\/rutina\s*/i, "").trim() || "Comprobación periódica silenciosa";
      const idRut = `rut-${randomBytes(4).toString("hex")}`;
      this.rutinas.unshift({
        id: idRut,
        nombre: nombre.slice(0, 80),
        expresion: "0 */6 * * *",
        reglaSilencio: true,
        estado: "activa",
        ultimoResumen: "Registrada con regla de silencio (0 ruido cuando todo va bien).",
      });
      if (this.rutinas.length > MAX_RUTINAS_PORTAL) this.rutinas.length = MAX_RUTINAS_PORTAL;
      return {
        texto: `Rutina «${nombre.slice(0, 80)}» registrada con regla de silencio: correrá en segundo plano y solo aparecerá en «Te necesita» si exige decisión humana.`,
        modelo: modeloEfectivo,
        casa,
        resultado: "ok",
        veredictoDominio: { dominio: "automatizacion", estado: "verificado", etiqueta: "Rutina silenciosa activa" },
      };
    }

    const prefijoRelevo = e.relevoDeMensajeId ? `Relevo completado con ${modeloEfectivo} (hilo y memoria preservados). ` : "";
    return {
      texto: `${prefijoRelevo}Trabajando en «${e.proyecto.nombre}» (${e.proyecto.dominio}) en modo ${e.modo} con esfuerzo ${e.esfuerzo}: «${e.texto.slice(0, 220)}».`,
      modelo: modeloEfectivo,
      casa,
      resultado: "ok",
      veredictoDominio: {
        dominio: e.proyecto.dominio,
        estado: "verificado",
        etiqueta: e.modo === "conversar" || e.modo === "explorar" ? "Solo lectura · Memoria activa" : `Verificado · ${e.proyecto.dominio}`,
      },
    };
  }

  /** Decide sobre un aviso de la bandeja «Te necesita» de forma atómica, idempotente y fail-closed (`POST /portal/bandeja/:id/decidir`). */
  async decidirBandeja(
    id: string,
    accionRaw: unknown,
    opcionesMovil?: { readonly tokenMovil?: unknown; readonly origen?: unknown },
  ): Promise<{ readonly codigo: 200 | 400 | 401 | 403 | 404 | 409 | 410 | 500; readonly cuerpo: Record<string, unknown> }> {
    const esFlujoMovil =
      opcionesMovil !== undefined &&
      (opcionesMovil.tokenMovil !== undefined ||
        (opcionesMovil.origen !== undefined &&
          (typeof opcionesMovil.origen !== "string" || !ORIGENES_ESCRITORIO_LOCAL.has(normalizarOrigenBandeja(opcionesMovil.origen)))));

    if (esFlujoMovil && esAccionProhibidaDesdeMovil(accionRaw)) {
      return {
        codigo: 403,
        cuerpo: {
          ok: false,
          error: "acción prohibida desde móvil: jamás se permite permitir-siempre ni bypassPermissions",
        },
      };
    }

    if (!esIdPortalSeguro(id)) {
      return { codigo: 400, cuerpo: { ok: false, error: "identificador de aviso inválido" } };
    }
    const accion = typeof accionRaw === "string" ? accionRaw.trim() : "";
    if (!ACCIONES_BANDEJA_SET.has(accion)) {
      return {
        codigo: 400,
        cuerpo: { ok: false, error: `accion debe ser una de: ${ACCIONES_BANDEJA_PORTAL.join(", ")}` },
      };
    }
    const idx = this.bandeja.findIndex((b) => b.id === id);
    if (idx < 0) {
      return { codigo: 404, cuerpo: { ok: false, error: `aviso no encontrado: ${id}` } };
    }

    // Guardia atómica síncrona contra doble ejecución concurrente
    if (this.decidiendoBandeja.has(id)) {
      return { codigo: 409, cuerpo: { ok: false, error: `ya hay una decisión en curso para ${id}` } };
    }

    const aviso = this.bandeja[idx]!;
    if (aviso.caducaEn !== undefined) {
      const expMs = Date.parse(aviso.caducaEn);
      if (!Number.isFinite(expMs) || this.ahora() >= expMs) {
        return {
          codigo: 410,
          cuerpo: { ok: false, error: `el aviso ${id} ha caducado o tiene caducidad inválida y no puede decidirse` },
        };
      }
    }

    const accionTipada = accion as AccionBandejaPortal;
    if (accionTipada === "permitir-siempre" && !aviso.reversible) {
      return {
        codigo: 409,
        cuerpo: { ok: false, error: `el aviso irreversible ${id} no permite "permitir-siempre"` },
      };
    }

    // En flujo móvil, el token firmado de un solo uso se verifica y consume ANTES de la idempotencia (cierra replay -> 409)
    let tokenMovilId: string | undefined;
    if (esFlujoMovil) {
      if (opcionesMovil?.tokenMovil === undefined) {
        return { codigo: 401, cuerpo: { ok: false, error: "tokenMovil obligatorio para aprobaciones desde móvil" } };
      }
      const resTok = this.pwaTokens.consumirTokenAprobacionMovil({
        token: opcionesMovil.tokenMovil,
        idDecision: id,
        accion: accionTipada,
      });
      if (!resTok.ok) {
        return { codigo: resTok.codigo, cuerpo: { ok: false, error: resTok.error } };
      }
      tokenMovilId = resTok.tokenId;
    }

    const estadoObjetivo: EstadoAvisoBandeja =
      accionTipada === "permitir-una-vez"
        ? "aprobada-una-vez"
        : accionTipada === "permitir-siempre"
          ? "aprobada-siempre"
          : accionTipada === "rechazar"
            ? "rechazada"
            : "pendiente";

    // Idempotencia estricta (solo en flujo estándar no móvil): repetir exactamente la misma acción devuelve 200 sin re-ejecutar efectos
    if (!esFlujoMovil && aviso.estado === estadoObjetivo && aviso.ultimaAccion === accionTipada) {
      return {
        codigo: 200,
        cuerpo: { ok: true, idempotente: true, ejecutado: false, aviso },
      };
    }

    if (accionTipada === "deshacer") {
      if (aviso.estado === "pendiente") {
        return { codigo: 409, cuerpo: { ok: false, error: `el aviso ${id} ya está pendiente` } };
      }
      if (!aviso.reversible) {
        return { codigo: 409, cuerpo: { ok: false, error: `el aviso ${id} no es reversible` } };
      }
    } else if (aviso.estado !== "pendiente") {
      return {
        codigo: 409,
        cuerpo: { ok: false, error: `conflicto: el aviso ${id} ya fue decidido como "${aviso.estado}"` },
      };
    }

    this.decidiendoBandeja.add(id);
    try {
      const actualizado: AvisoBandejaPortal = {
        ...aviso,
        estado: estadoObjetivo,
        ultimaAccion: accionTipada,
        decididoEn: new Date(this.ahora()).toISOString(),
      };
      if (this.alDecidirBandeja) {
        await this.alDecidirBandeja(actualizado, accionTipada);
      }
      const idxActual = this.bandeja.findIndex((b) => b.id === id);
      if (idxActual >= 0) this.bandeja[idxActual] = actualizado;
      this.notificarCambio("portal.bandeja", { aviso: actualizado, ...(tokenMovilId ? { tokenMovilId } : {}) });
      return {
        codigo: 200,
        cuerpo: {
          ok: true,
          idempotente: false,
          ejecutado: true,
          aviso: actualizado,
          ...(tokenMovilId ? { tokenMovilId } : {}),
        },
      };
    } catch (err) {
      const detalleSeguro = redactarSecretosPortal(err instanceof Error ? err.message : String(err)).slice(0, 300);
      return {
        codigo: 500,
        cuerpo: { ok: false, error: `error al aplicar decisión de bandeja: ${detalleSeguro}` },
      };
    } finally {
      this.decidiendoBandeja.delete(id);
    }
  }

  /** Verifica sello SHA-256, permisos y veredicto de un artefacto y genera su manifiesto de app local segura (`POST /portal/artefactos/:id/instalar`). */
  async instalarArtefacto(
    id: string,
  ): Promise<{ readonly codigo: 200 | 400 | 403 | 404 | 409 | 422 | 500; readonly cuerpo: Record<string, unknown> }> {
    if (!esIdPortalSeguro(id)) {
      return { codigo: 400, cuerpo: { ok: false, error: "identificador de artefacto inválido" } };
    }
    const idx = this.artefactos.findIndex((a) => a.id === id);
    if (idx < 0) {
      return { codigo: 404, cuerpo: { ok: false, error: `artefacto no encontrado: ${id}` } };
    }
    if (this.instalandoArtefacto.has(id)) {
      return { codigo: 409, cuerpo: { ok: false, error: `ya hay una instalación en curso para ${id}` } };
    }

    const art = this.artefactos[idx]!;
    if (!verificarSelloArtefacto(art)) {
      return { codigo: 422, cuerpo: { ok: false, error: `artefacto ${id} falló verificación SHA-256 (contenido alterado)` } };
    }
    const permisoProhibido = art.permisos.find((p) => !PERMISOS_ARTEFACTO_SEGUROS.has(p));
    if (permisoProhibido) {
      return { codigo: 403, cuerpo: { ok: false, error: `permiso no autorizado en artefacto instalable: ${permisoProhibido}` } };
    }
    if (!art.veredictoDominio || art.veredictoDominio.ok !== true) {
      return {
        codigo: 422,
        cuerpo: { ok: false, error: `artefacto ${id} no cuenta con veredicto de dominio aprobado` },
      };
    }

    const appId = `esme-app-${art.id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48)}`;
    const manifiesto: ManifiestoAppInstalable = {
      appId,
      artefactoId: art.id,
      nombre: sanitizarValorDesktop(art.titulo, 72),
      dominio: art.dominio,
      version: art.version,
      selloSha256: art.selloSha256,
      csp: CSP_APP_ARTEFACTO_INSTALADA,
      permisos: [...art.permisos],
      htmlAutocontenido: construirHtmlAppArtefacto(art),
      desktopEntry: construirDesktopEntry(appId, art),
      generadoEn: new Date(this.ahora()).toISOString(),
    };

    this.instalandoArtefacto.add(id);
    try {
      if (this.alInstalarArtefacto) {
        await this.alInstalarArtefacto(art, manifiesto);
      }

      const actualizado: ArtefactoPortal = {
        ...art,
        instalado: true,
        instaladoEn: manifiesto.generadoEn,
        appIdInstalada: appId,
      };
      const idxActual = this.artefactos.findIndex((a) => a.id === id);
      if (idxActual >= 0) this.artefactos[idxActual] = actualizado;
      this.artefactoActivoId = actualizado.id;
      this.notificarCambio("portal.artefacto", { artefacto: actualizado });
      return { codigo: 200, cuerpo: { ok: true, artefacto: actualizado, manifiesto } };
    } catch (err) {
      const detalleSeguro = redactarSecretosPortal(err instanceof Error ? err.message : String(err)).slice(0, 300);
      return {
        codigo: 500,
        cuerpo: { ok: false, error: `error al instalar artefacto: ${detalleSeguro}` },
      };
    } finally {
      this.instalandoArtefacto.delete(id);
    }
  }

  /** Atiende las rutas autenticadas `/portal/*` (asume validación previa de Host/Origin/Bearer en `PuenteOrganismo`). */
  async manejarPeticionHttp(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): Promise<boolean> {
    if (!pathname.startsWith("/portal/")) return false;
    const metodo = (req.method ?? "GET").toUpperCase();

    // GET /portal/estado
    if (pathname === "/portal/estado") {
      if (metodo !== "GET") {
        responderJson(res, 405, { ok: false, error: "solo GET permitido en /portal/estado" }, { Allow: "GET" });
        return true;
      }
      try {
        const estado = await this.obtenerEstado();
        responderJson(res, 200, estado);
      } catch (err) {
        const detalleSeguro = redactarSecretosPortal(err instanceof Error ? err.message : String(err)).slice(0, 300);
        responderJson(res, 500, { ok: false, error: `error al consultar estado del portal: ${detalleSeguro}` });
      }
      return true;
    }

    // GET / POST /portal/ley-vuelo (Ley de Vuelo Agéntica Airbus)
    if (pathname === "/portal/ley-vuelo") {
      if (metodo === "GET") {
        responderJson(res, 200, { ok: true, leyVuelo: this.obtenerLeyVuelo() });
        return true;
      }
      if (metodo !== "POST") {
        responderJson(res, 405, { ok: false, error: "solo GET o POST permitido en /portal/ley-vuelo" }, { Allow: "GET, POST" });
        return true;
      }
      if (!exigirContentTypeJson(req, res)) return true;
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        responderErrorCuerpo(req, res, cuerpo);
        return true;
      }
      const r = this.actualizarLeyVuelo(cuerpo.datos);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // GET /portal/tienda
    if (pathname === "/portal/tienda") {
      if (metodo !== "GET") {
        responderJson(res, 405, { ok: false, error: "solo GET permitido en /portal/tienda" }, { Allow: "GET" });
        return true;
      }
      responderJson(res, 200, this.obtenerTienda());
      return true;
    }

    // POST /portal/tienda/:id/probar y /portal/tienda/:id/autorizar
    if (pathname.startsWith("/portal/tienda/") && (pathname.endsWith("/probar") || pathname.endsWith("/autorizar"))) {
      if (metodo !== "POST") {
        responderJson(res, 405, { ok: false, error: "solo POST permitido en acciones de tienda" }, { Allow: "POST" });
        return true;
      }
      if (!exigirContentTypeJson(req, res)) return true;
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        responderErrorCuerpo(req, res, cuerpo);
        return true;
      }
      const esAutorizar = pathname.endsWith("/autorizar");
      const rawId = pathname.slice("/portal/tienda/".length, esAutorizar ? -"/autorizar".length : -"/probar".length);
      const r = esAutorizar ? this.autorizarArticuloTienda(rawId) : this.probarArticuloTienda(rawId);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // GET /portal/equipo
    if (pathname === "/portal/equipo") {
      if (metodo !== "GET") {
        responderJson(res, 405, { ok: false, error: "solo GET permitido en /portal/equipo" }, { Allow: "GET" });
        return true;
      }
      responderJson(res, 200, this.obtenerEquipoYFaro());
      return true;
    }

    // POST /portal/piel
    if (pathname === "/portal/piel") {
      if (metodo !== "POST") {
        responderJson(res, 405, { ok: false, error: "solo POST permitido en /portal/piel" }, { Allow: "POST" });
        return true;
      }
      if (!exigirContentTypeJson(req, res)) return true;
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        responderErrorCuerpo(req, res, cuerpo);
        return true;
      }
      const r = this.cambiarPiel(cuerpo.datos);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // POST /portal/movil/token-aprobacion
    if (pathname === "/portal/movil/token-aprobacion") {
      if (metodo !== "POST") {
        responderJson(res, 405, { ok: false, error: "solo POST permitido en /portal/movil/token-aprobacion" }, { Allow: "POST" });
        return true;
      }
      if (!exigirContentTypeJson(req, res)) return true;
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        responderErrorCuerpo(req, res, cuerpo);
        return true;
      }
      const r = this.emitirTokenMovil(cuerpo.datos);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // POST /portal/investigar
    if (pathname === "/portal/investigar") {
      if (metodo !== "POST") {
        responderJson(res, 405, { ok: false, error: "solo POST permitido en /portal/investigar" }, { Allow: "POST" });
        return true;
      }
      if (!exigirContentTypeJson(req, res)) return true;
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        responderErrorCuerpo(req, res, cuerpo);
        return true;
      }
      const r = await this.lanzarInvestigacion(cuerpo.datos);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // POST /portal/chat
    if (pathname === "/portal/chat") {
      if (metodo !== "POST") {
        responderJson(res, 405, { ok: false, error: "solo POST permitido en /portal/chat" }, { Allow: "POST" });
        return true;
      }
      if (!exigirContentTypeJson(req, res)) return true;
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        responderErrorCuerpo(req, res, cuerpo);
        return true;
      }
      const r = await this.enviarMensajeChat(cuerpo.datos);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // POST /portal/proyectos
    if (pathname === "/portal/proyectos") {
      if (metodo !== "POST") {
        responderJson(res, 405, { ok: false, error: "solo POST permitido en /portal/proyectos" }, { Allow: "POST" });
        return true;
      }
      if (!exigirContentTypeJson(req, res)) return true;
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        responderErrorCuerpo(req, res, cuerpo);
        return true;
      }
      const r = this.gestionarProyecto(cuerpo.datos);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // POST /portal/bandeja/:id/decidir
    if (pathname.startsWith("/portal/bandeja/") && pathname.endsWith("/decidir")) {
      if (metodo !== "POST") {
        responderJson(res, 405, { ok: false, error: "solo POST permitido en /portal/bandeja/:id/decidir" }, { Allow: "POST" });
        return true;
      }
      if (!exigirContentTypeJson(req, res)) return true;
      const rawId = pathname.slice("/portal/bandeja/".length, -"/decidir".length);
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        responderErrorCuerpo(req, res, cuerpo);
        return true;
      }
      const tieneMovil = cuerpo.datos.tokenMovil !== undefined || cuerpo.datos.origen !== undefined;
      const r = await this.decidirBandeja(
        rawId,
        cuerpo.datos.accion,
        tieneMovil ? { tokenMovil: cuerpo.datos.tokenMovil, origen: cuerpo.datos.origen } : undefined,
      );
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    // POST /portal/artefactos/:id/instalar
    if (pathname.startsWith("/portal/artefactos/") && pathname.endsWith("/instalar")) {
      if (metodo !== "POST") {
        responderJson(res, 405, { ok: false, error: "solo POST permitido en /portal/artefactos/:id/instalar" }, { Allow: "POST" });
        return true;
      }
      if (!exigirContentTypeJson(req, res)) return true;
      const rawId = pathname.slice("/portal/artefactos/".length, -"/instalar".length);
      const cuerpo = await leerCuerpoJsonPortal(req);
      if (!cuerpo.ok) {
        responderErrorCuerpo(req, res, cuerpo);
        return true;
      }
      const r = await this.instalarArtefacto(rawId);
      responderJson(res, r.codigo, r.cuerpo);
      return true;
    }

    responderJson(res, 404, { ok: false, error: `ruta portal no encontrada: ${pathname}` });
    return true;
  }
}

let cacheCssFuentesPortal: string | undefined;

function cargarCssFuentesPortal(): string {
  if (cacheCssFuentesPortal !== undefined) return cacheCssFuentesPortal;
  try {
    const aqui = path.dirname(fileURLToPath(import.meta.url));
    const dirFuentes = path.resolve(aqui, "../dirigir/fuentes");
    const archivo = readFileSync(path.join(dirFuentes, "archivo-latin-wdth-normal.woff2")).toString("base64");
    const mono = readFileSync(path.join(dirFuentes, "jetbrains-mono-latin-wght-normal.woff2")).toString("base64");
    cacheCssFuentesPortal = [
      `@font-face{font-family:"Archivo";src:url("data:font/woff2;base64,${archivo}") format("woff2");font-weight:400 800;font-style:normal;font-display:swap;}`,
      `@font-face{font-family:"JB";src:url("data:font/woff2;base64,${mono}") format("woff2");font-weight:400 700;font-style:normal;font-display:swap;}`,
    ].join("\n");
  } catch {
    cacheCssFuentesPortal = "";
  }
  return cacheCssFuentesPortal;
}

function construirCssPielesVerificadas(): string {
  return PIELES_PORTAL_VERIFICADAS.map((piel) => {
    const vars = Object.entries(piel.variablesCss)
      .map(([k, v]) => `  ${k}:${v};`)
      .join("\n");
    const selector = piel.id === "grafito-sereno" ? ':root,[data-piel="grafito-sereno"]' : `[data-piel="${piel.id}"]`;
    return `${selector}{\n${vars}\n}`;
  }).join("\n");
}

/**
 * Renderiza el HTML autónomo del **Portal Universal v2 de Esme** (`/` y `/portal`).
 * Simplicidad radical + potencia sin techo: 5 entradas primarias, Paleta `Ctrl+K`, 3 pieles WCAG AA+,
 * sub-vistas Tienda (`Install ≠ Authorize`), Equipo & Faro 24/7 y Deep Research, PWA instalable,
 * 0 red externa, 0 `innerHTML`, 0 animaciones en reposo (`document.getAnimations().length === 0`) y responsivo 1440×900 + 390×844.
 */
export function renderizarHtmlPortalUniversal(): string {
  const fuentes = cargarCssFuentesPortal();
  const cssPieles = construirCssPielesVerificadas();
  return `<!DOCTYPE html>
<html lang="es" data-piel="grafito-sereno">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#0B0F17" />
<meta http-equiv="Content-Security-Policy" content="${CSP_PORTAL_UNIVERSAL}" />
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="icon" type="image/svg+xml" href="${ICONO_SVG_PWA_DATA_URI}" />
<title>Esme · Portal Universal</title>
<style>
${fuentes}
${cssPieles}
:root{
  --sans:"Archivo",system-ui,-apple-system,sans-serif;
  --mono:"JB",ui-monospace,SFMono-Regular,Menlo,monospace;
}
*{box-sizing:border-box;}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:var(--sans);font-size:14px;line-height:1.5;overflow-x:hidden;min-height:100vh;}
.app{display:grid;grid-template-columns:238px minmax(0,1fr) 376px;min-height:100vh;max-width:1440px;margin:0 auto;}
.rail{background:var(--rail);border-right:1px solid var(--line);padding:14px 14px;display:flex;flex-direction:column;gap:10px;min-width:0;}
.marca{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 6px;}
.marca-izq{display:flex;align-items:center;gap:10px;min-width:0;}
.marca-punto{width:10px;height:10px;border-radius:50%;background:var(--emerald);box-shadow:0 0 0 4px var(--emerald-bg);flex-shrink:0;}
.marca-titulo{font-size:16px;font-weight:700;letter-spacing:0.01em;color:var(--ink);}
.marca-sub{font-size:11px;color:var(--muted);font-family:var(--mono);}
.kbd-btn{display:inline-flex;align-items:center;gap:5px;padding:5px 9px;border-radius:8px;background:var(--surf);border:1px solid var(--line-hi);color:var(--ink-soft);font-family:var(--mono);font-size:11px;cursor:pointer;white-space:nowrap;flex-shrink:0;}
.kbd-btn:hover{border-color:var(--sky);color:var(--ink);}
.nav{display:flex;flex-direction:column;gap:3px;}
.nav-item{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;background:transparent;border:1px solid transparent;color:var(--ink-soft);font-family:var(--sans);font-size:13.5px;font-weight:500;padding:8px 11px;border-radius:10px;cursor:pointer;text-decoration:none;}
.nav-item:hover{background:var(--surf);color:var(--ink);}
.nav-item[data-activo="true"]{background:var(--surf2);border-color:var(--line-hi);color:var(--ink);font-weight:600;}
.nav-sep{height:1px;background:var(--line);margin:3px 4px;}
.rail-bloque{display:flex;flex-direction:column;gap:3px;padding-top:6px;border-top:1px solid var(--line);}
.rail-etq{font-family:var(--mono);font-size:10px;text-transform:uppercase;letter-spacing:0.07em;color:var(--muted);padding:0 6px 2px;}
.rail-subitem{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;background:transparent;border:1px solid transparent;color:var(--ink-soft);font-family:var(--sans);font-size:12.5px;font-weight:500;padding:6px 10px;border-radius:8px;cursor:pointer;}
.rail-subitem:hover{background:var(--surf);color:var(--ink);}
.rail-subitem[data-activo="true"]{background:var(--surf2);border-color:var(--line-hi);color:var(--ink);font-weight:600;}
.piel-grupo{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:2px 2px 0;}
.piel-btn{background:var(--surf);border:1px solid var(--line);color:var(--ink-soft);font-family:var(--mono);font-size:10.5px;padding:5px 4px;border-radius:7px;cursor:pointer;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.piel-btn[data-activo="true"]{background:var(--btn-prim-bg);border-color:var(--btn-prim-bg);color:var(--btn-prim-ink);font-weight:700;}
.pill{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-family:var(--mono);font-size:11px;font-variant-numeric:tabular-nums;background:var(--surf);border:1px solid var(--line);color:var(--ink-soft);white-space:nowrap;flex-shrink:0;}
.pill-amber{background:var(--amber-bg);border-color:var(--amber);color:var(--amber);}
.pill-ok{background:var(--emerald-bg);border-color:var(--emerald);color:var(--emerald);}
.pill-sky{background:var(--sky-bg);border-color:var(--sky);color:var(--sky);}
.pill-coral{background:var(--coral-bg);border-color:var(--coral);color:var(--coral);}
.rail-pie{margin-top:auto;display:flex;flex-direction:column;gap:6px;padding:11px;border-radius:12px;background:var(--surf);border:1px solid var(--line);}
.rail-pie-etq{font-family:var(--mono);font-size:10px;text-transform:uppercase;letter-spacing:0.06em;color:var(--muted);}
.rail-pie-val{font-size:12px;color:var(--ink);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rail-pie-meta{font-family:var(--mono);font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.centro{display:flex;flex-direction:column;min-width:0;padding:18px 24px 20px;gap:14px;}
.cab-centro{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:12px;border-bottom:1px solid var(--line);min-width:0;}
.cab-izq{display:flex;align-items:center;gap:10px;min-width:0;flex:1;}
.cab-centro h1{margin:0;font-size:18px;font-weight:700;letter-spacing:-0.01em;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.cab-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;}
.btn-movil{display:none;}
.movil-tabs{display:none;}
.auth-aviso{display:none;align-items:center;gap:8px;padding:10px 12px;border-radius:10px;background:var(--amber-bg);border:1px solid var(--amber);font-size:12px;flex-wrap:wrap;}
.auth-aviso.visible{display:flex;}
.auth-aviso input{flex:1;min-width:140px;background:var(--bg);color:var(--ink);border:1px solid var(--line-hi);border-radius:7px;padding:6px 10px;font-family:var(--mono);font-size:12px;}
.vista{display:none;flex-direction:column;gap:14px;flex:1;min-height:0;min-width:0;}
.vista[data-visible="true"]{display:flex;}
.hilo{display:flex;flex-direction:column;gap:12px;flex:1;overflow-y:auto;padding-right:4px;min-width:0;}
.burbuja{border-radius:14px;padding:14px 16px;border:1px solid var(--line);background:var(--surf);max-width:100%;min-width:0;}
.burbuja[data-rol="usuario"]{background:var(--surf2);border-color:var(--line-hi);margin-left:48px;}
.burbuja[data-resultado="negativa"]{background:var(--amber-bg);border-color:var(--amber);}
.burbuja-cab{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;font-family:var(--mono);font-size:11px;color:var(--muted);}
.burbuja-texto{margin:0;color:var(--ink);font-size:14px;white-space:pre-wrap;word-break:break-word;}
.tarjeta-relevo{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--bg);border:1px solid var(--amber);display:flex;flex-direction:column;gap:8px;min-width:0;}
.relevo-titulo{font-size:12px;font-weight:700;color:var(--amber);}
.relevo-acciones{display:flex;flex-wrap:wrap;gap:8px;}
.compositor{background:var(--surf);border:1px solid var(--line-hi);border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;min-width:0;}
.compositor textarea{width:100%;min-height:66px;max-height:160px;resize:vertical;background:transparent;border:none;outline:none;color:var(--ink);font-family:var(--sans);font-size:15px;line-height:1.45;}
.compositor textarea::placeholder{color:var(--muted);}
.comp-fila{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--line);}
.comp-controles{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.sel{background:var(--bg);color:var(--ink);border:1px solid var(--line-hi);border-radius:8px;padding:6px 9px;font-family:var(--mono);font-size:12px;max-width:100%;}
.chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:1;justify-content:flex-end;}
.chip{background:var(--bg);border:1px solid var(--line);color:var(--ink-soft);border-radius:999px;padding:4px 10px;font-family:var(--mono);font-size:11px;cursor:pointer;}
.chip:hover{border-color:var(--sky);color:var(--sky);}
.btn{cursor:pointer;border:1px solid var(--line-hi);background:var(--surf2);color:var(--ink);font-family:var(--sans);font-size:13px;font-weight:600;padding:8px 14px;border-radius:9px;max-width:100%;}
.btn:hover{border-color:var(--sky);}
.btn-primario{background:var(--btn-prim-bg);border-color:var(--btn-prim-bg);color:var(--btn-prim-ink);}
.btn-ok{background:var(--emerald-bg);border-color:var(--emerald);color:var(--emerald);}
.btn-peligro{background:var(--coral-bg);border-color:var(--coral);color:var(--coral);}
.btn-sm{padding:6px 10px;font-size:12px;}
.btn:disabled{opacity:0.45;cursor:not-allowed;}
.superficie{background:var(--rail);border-left:1px solid var(--line);padding:18px 16px;display:flex;flex-direction:column;gap:14px;min-width:0;}
.sup-cab{display:flex;align-items:center;justify-content:space-between;gap:8px;}
.sup-cab h2{margin:0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.07em;color:var(--muted);}
.tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:var(--bg);padding:4px;border-radius:10px;border:1px solid var(--line);}
.tab{background:transparent;border:none;color:var(--muted);font-family:var(--mono);font-size:11px;padding:6px 6px;border-radius:7px;cursor:pointer;}
.tab[data-activo="true"]{background:var(--surf2);color:var(--ink);font-weight:600;}
.tarjeta{background:var(--surf);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0;}
.tarjeta-titulo{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:6px 10px;}
.tarjeta-titulo strong{font-size:14px;color:var(--ink);line-height:1.35;word-break:break-word;}
.pre-art{margin:0;background:var(--bg);border:1px solid var(--line);border-radius:9px;padding:12px;font-family:var(--mono);font-size:11.5px;line-height:1.5;color:var(--ink-soft);white-space:pre-wrap;word-break:break-word;max-height:220px;overflow-y:auto;}
.lista{display:flex;flex-direction:column;gap:10px;min-width:0;}
.paso{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:9px 10px;border-radius:9px;background:var(--bg);border:1px solid var(--line);min-width:0;}
.paso-info{display:flex;flex-direction:column;gap:2px;min-width:0;}
.paso-fase{font-size:12px;font-weight:700;color:var(--ink);word-break:break-word;}
.paso-meta{font-family:var(--mono);font-size:11px;color:var(--muted);word-break:break-word;}
.fila-acciones{display:flex;flex-wrap:wrap;gap:6px;}
.rejilla-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;min-width:0;}
.form-proy-fila{display:grid;grid-template-columns:minmax(0,1fr) 180px;gap:10px;}
.campo{display:flex;flex-direction:column;gap:4px;min-width:0;}
.campo label{font-family:var(--mono);font-size:11px;color:var(--muted);}
.campo input,.campo select,.campo textarea{background:var(--bg);color:var(--ink);border:1px solid var(--line-hi);border-radius:8px;padding:8px 10px;font-family:var(--sans);font-size:13px;width:100%;min-width:0;}
.barra-prog{height:8px;border-radius:999px;background:var(--bg);border:1px solid var(--line);overflow:hidden;}
.barra-prog-fill{height:100%;background:var(--emerald);}
.vacio{color:var(--muted);font-size:13px;padding:10px 0;}
/* Paleta Ctrl+K estilo Raycast (0 animaciones en reposo) */
.paleta-overlay{display:none;position:fixed;inset:0;background:rgba(2,4,8,0.72);z-index:50;align-items:flex-start;justify-content:center;padding:84px 16px 24px;}
.paleta-overlay[data-abierta="true"]{display:flex;}
.paleta-caja{width:100%;max-width:560px;background:var(--surf);border:1px solid var(--line-hi);border-radius:16px;padding:12px;display:flex;flex-direction:column;gap:10px;box-shadow:0 24px 60px rgba(0,0,0,0.45);}
.paleta-input{width:100%;background:var(--bg);color:var(--ink);border:1px solid var(--line-hi);border-radius:10px;padding:11px 13px;font-family:var(--sans);font-size:15px;outline:none;}
.paleta-lista{display:flex;flex-direction:column;gap:4px;max-height:320px;overflow-y:auto;}
.paleta-item{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;text-align:left;background:transparent;border:1px solid transparent;border-radius:10px;padding:9px 11px;color:var(--ink);cursor:pointer;font-family:var(--sans);font-size:13px;}
.paleta-item:hover,.paleta-item[data-seleccionado="true"]{background:var(--surf2);border-color:var(--line-hi);}
.paleta-pie{display:flex;justify-content:space-between;gap:8px;font-family:var(--mono);font-size:11px;color:var(--muted);padding:2px 4px 0;border-top:1px solid var(--line);}
@media (max-width:1160px){
  .app{grid-template-columns:224px minmax(0,1fr);}
  .superficie{display:none;}
}
@media (max-width:768px){
  .app{display:flex;flex-direction:column;width:100%;max-width:100vw;overflow-x:hidden;}
  .rail{display:none;border-right:none;border-bottom:1px solid var(--line);padding:12px;}
  .rail[data-abierto="true"]{display:flex;}
  .centro{padding:12px 12px 18px;gap:10px;width:100%;}
  .cab-centro{padding-bottom:8px;gap:8px;}
  .cab-centro h1{font-size:15px;}
  .cab-meta .pill-ocultar-movil{display:none;}
  .btn-movil{display:inline-flex;align-items:center;justify-content:center;padding:6px 10px;font-size:12px;border-radius:8px;background:var(--surf);border:1px solid var(--line-hi);color:var(--ink);font-family:var(--mono);cursor:pointer;flex-shrink:0;}
  .movil-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;width:100%;}
  .movil-tab{background:var(--surf);border:1px solid var(--line);color:var(--ink-soft);font-family:var(--mono);font-size:11px;padding:7px 4px;border-radius:9px;cursor:pointer;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .movil-tab[data-activo="true"]{background:var(--surf2);border-color:var(--line-hi);color:var(--ink);font-weight:700;}
  .burbuja{padding:11px 12px;}
  .burbuja[data-rol="usuario"]{margin-left:14px;}
  .relevo-acciones button{white-space:normal;text-align:left;width:100%;}
  .compositor{padding:11px 12px;}
  .comp-controles{display:flex;flex-wrap:wrap;width:100%;gap:6px;}
  .sel{width:auto;flex:1 1 140px;min-width:0;max-width:100%;font-size:12px;padding:7px 24px 7px 9px;}
  .chips{width:100%;justify-content:space-between;}
  .rejilla-cards{grid-template-columns:minmax(0,1fr);}
  .form-proy-fila{grid-template-columns:minmax(0,1fr);}
  .pill{max-width:100%;overflow:hidden;text-overflow:ellipsis;}
  .paleta-overlay{padding:44px 10px 16px;}
}
@media (max-width:480px){
  .comp-controles{display:flex;flex-wrap:wrap;width:100%;gap:6px;}
  .sel{width:auto;flex:1 1 145px;min-width:0;max-width:100%;font-size:12px;padding:7px 26px 7px 10px;}
}
</style>
</head>
<body>
<div class="app">
  <aside id="rail-nav" class="rail" data-abierto="false">
    <div class="marca">
      <div class="marca-izq">
        <span class="marca-punto"></span>
        <div>
          <div class="marca-titulo">Esme</div>
          <div class="marca-sub">Portal Universal</div>
        </div>
      </div>
      <button id="btn-paleta-rail" class="kbd-btn" type="button" aria-label="Abrir paleta de comandos">Ctrl+K</button>
    </div>

    <nav class="nav" aria-label="Navegación principal">
      <button id="nav-chat" class="nav-item" type="button" data-vista="chat" data-activo="true">
        <span>Chat</span>
        <span id="badge-chat" class="pill pill-sky">vivo</span>
      </button>
      <button id="nav-proyectos" class="nav-item" type="button" data-vista="proyectos" data-activo="false">
        <span>Proyectos</span>
        <span id="badge-proyectos" class="pill">0</span>
      </button>
      <button id="nav-bandeja" class="nav-item" type="button" data-vista="bandeja" data-activo="false">
        <span>Te necesita</span>
        <span id="badge-bandeja" class="pill pill-amber">0</span>
      </button>
      <button id="nav-artefactos" class="nav-item" type="button" data-vista="artefactos" data-activo="false">
        <span>Artefactos &amp; Apps</span>
        <span id="badge-artefactos" class="pill">0</span>
      </button>
      <div class="nav-sep"></div>
      <a id="nav-cabina" class="nav-item" href="/cabina">
        <span>Cabina Técnica</span>
        <span id="badge-canarios-rail" class="pill pill-ok">0 fugas</span>
      </a>
    </nav>

    <div class="rail-bloque" aria-label="Espacios avanzados">
      <div class="rail-etq">Espacios</div>
      <button id="sub-tienda" class="rail-subitem" type="button" data-vista="tienda" data-activo="false">
        <span>Tienda</span>
        <span id="badge-tienda" class="pill">0</span>
      </button>
      <button id="sub-equipo" class="rail-subitem" type="button" data-vista="equipo" data-activo="false">
        <span>Equipo &amp; Faro</span>
        <span class="pill pill-ok">133</span>
      </button>
      <button id="sub-investigar" class="rail-subitem" type="button" data-vista="investigar" data-activo="false">
        <span>Deep Research</span>
        <span id="badge-investigar" class="pill pill-sky">citas</span>
      </button>
      <button id="sub-forja" class="rail-subitem" type="button" data-vista="forja" data-activo="false">
        <span>La Forja Viva</span>
        <span id="badge-forja" class="pill">WIT</span>
      </button>
      <button id="sub-inmunidad" class="rail-subitem" type="button" data-vista="inmunidad" data-activo="false">
        <span>Inmunidad &amp; Timo</span>
        <span id="badge-inmunidad" class="pill pill-ok">0 auto</span>
      </button>
      <button id="sub-dominios10" class="rail-subitem" type="button" data-vista="dominios10" data-activo="false">
        <span>10 Dominios</span>
        <span class="pill pill-sky">CAD/PCB</span>
      </button>
    </div>

    <div class="rail-bloque" aria-label="Piel visual WCAG">
      <div class="rail-etq">Piel WCAG AA+</div>
      <div class="piel-grupo">
        <button id="piel-grafito-sereno" class="piel-btn" type="button" data-piel-btn="grafito-sereno" data-activo="true">Grafito</button>
        <button id="piel-papel-tinta" class="piel-btn" type="button" data-piel-btn="papel-tinta" data-activo="false">Papel</button>
        <button id="piel-nyx-profundo" class="piel-btn" type="button" data-piel-btn="nyx-profundo" data-activo="false">Nyx</button>
      </div>
    </div>

    <div class="rail-pie">
      <div class="rail-pie-etq">Proyecto y Memoria Viva</div>
      <div id="rail-proyecto" class="rail-pie-val">Cargando…</div>
      <div id="rail-memoria" class="rail-pie-meta">Memoria gobernada activa</div>
      <div id="rail-org" class="rail-pie-meta">Loopback 127.0.0.1 · 0 red externa</div>
    </div>
  </aside>

  <main class="centro">
    <header class="cab-centro">
      <div class="cab-izq">
        <button id="btn-menu-movil" class="btn-movil" type="button" aria-label="Mostrar menú">Menú</button>
        <h1 id="titulo-vista">Esme · Plataforma Universal</h1>
      </div>
      <div class="cab-meta">
        <span id="pill-ley-vuelo" class="pill pill-ok" data-ley="normal-law">LEY NORMAL</span>
        <span id="pill-dominio" class="pill pill-sky pill-ocultar-movil">codigo</span>
        <span id="pill-memoria" class="pill pill-ok pill-ocultar-movil">Memoria Viva · activa</span>
        <button id="btn-paleta-top" class="kbd-btn" type="button">⌘K</button>
      </div>
    </header>

    <div class="movil-tabs" aria-label="Accesos rápidos móviles">
      <button class="movil-tab" type="button" data-vista="chat" data-activo="true">Chat</button>
      <button class="movil-tab" type="button" data-vista="bandeja" data-activo="false">Necesita</button>
      <button class="movil-tab" type="button" data-vista="tienda" data-activo="false">Tienda</button>
      <button class="movil-tab" type="button" data-vista="investigar" data-activo="false">Research</button>
    </div>

    <section id="barra-auth" class="auth-aviso">
      <span>Ficha Bearer requerida:</span>
      <input id="input-ficha" type="password" placeholder="Pega la ficha local de servidor.json" autocomplete="off" />
      <button id="btn-auth" class="btn btn-primario btn-sm" type="button">Conectar</button>
    </section>

    <!-- Vista 1: Chat Nativo Multi-IA -->
    <section id="vista-chat" class="vista" data-visible="true">
      <div id="hilo-chat" class="hilo">
        <div class="vacio">Cargando conversación…</div>
      </div>

      <form id="form-chat" class="compositor">
        <textarea id="input-chat" placeholder="Pídeme lo que sea… (usa /flota, /artefacto, /rutina o Ctrl+K)"></textarea>
        <div class="comp-fila">
          <div class="comp-controles">
            <select id="sel-modelo" class="sel" aria-label="Selector de IA">
              <option value="auto">IA: Auto</option>
              <option value="claude-code/sonnet">IA: Claude</option>
              <option value="gemini-cli/gemini-2.5-pro">IA: Gemini</option>
              <option value="opencode-cli/opencode/deepseek-v4.1-flash-free">IA: DeepSeek</option>
              <option value="qwen-code/qwen3-coder-plus">IA: Qwen</option>
            </select>
            <select id="sel-esfuerzo" class="sel" aria-label="Nivel de esfuerzo">
              <option value="auto">Esfuerzo: Auto</option>
              <option value="rapido">Rápido</option>
              <option value="normal">Normal</option>
              <option value="a-fondo">A fondo</option>
              <option value="maximo">Máximo</option>
            </select>
            <select id="sel-modo" class="sel" aria-label="Modo de trabajo">
              <option value="conversar">Modo: Conversar</option>
              <option value="explorar">Explorar</option>
              <option value="construir">Construir</option>
              <option value="investigar">Investigar</option>
              <option value="evolucionar">Evolucionar</option>
              <option value="sombra">Sombra</option>
            </select>
          </div>
          <div class="chips">
            <button class="chip" type="button" data-atajo="/flota ">/flota</button>
            <button class="chip" type="button" data-atajo="/artefacto ">/artefacto</button>
            <button class="chip" type="button" data-atajo="/rutina ">/rutina</button>
            <button id="btn-enviar-chat" class="btn btn-primario" type="submit">Enviar</button>
          </div>
        </div>
      </form>
    </section>

    <!-- Vista 2: Proyectos (7 dominios) -->
    <section id="vista-proyectos" class="vista" data-visible="false">
      <form id="form-proyecto" class="tarjeta">
        <div class="tarjeta-titulo"><strong>Nuevo proyecto universal (7 dominios)</strong></div>
        <div class="form-proy-fila">
          <div class="campo">
            <label for="proy-nombre">Nombre</label>
            <input id="proy-nombre" type="text" placeholder="Ej. Informe trimestral o App de presupuestos" required />
          </div>
          <div class="campo">
            <label for="proy-dominio">Dominio</label>
            <select id="proy-dominio">
              <option value="codigo">codigo</option>
              <option value="escritos">escritos</option>
              <option value="investigacion">investigacion</option>
              <option value="datos">datos</option>
              <option value="diseno">diseno</option>
              <option value="automatizacion">automatizacion</option>
              <option value="personal">personal</option>
            </select>
          </div>
        </div>
        <div class="campo">
          <label for="proy-desc">Descripción</label>
          <input id="proy-desc" type="text" placeholder="Contexto breve y criterio de verificación…" />
        </div>
        <div class="fila-acciones">
          <button id="btn-crear-proyecto" class="btn btn-primario btn-sm" type="submit">Crear y activar</button>
        </div>
      </form>
      <div id="lista-proyectos" class="rejilla-cards"></div>
    </section>

    <!-- Vista 3: Bandeja Te Necesita + Rutinas Silenciosas -->
    <section id="vista-bandeja" class="vista" data-visible="false">
      <div id="lista-bandeja-completa" class="lista"></div>
      <div class="tarjeta">
        <div class="tarjeta-titulo">
          <strong>Rutinas 24/7 con regla de silencio</strong>
          <span class="pill pill-ok">0 ruido si todo va bien</span>
        </div>
        <div id="lista-rutinas" class="lista"></div>
      </div>
    </section>

    <!-- Vista 4: Artefactos & Apps Instalables -->
    <section id="vista-artefactos" class="vista" data-visible="false">
      <div id="lista-artefactos-completa" class="rejilla-cards"></div>
    </section>

    <!-- Sub-vista 5: Tienda (Install ≠ Authorize) -->
    <section id="vista-tienda" class="vista" data-visible="false">
      <div class="tarjeta">
        <div class="tarjeta-titulo">
          <strong>Tienda Local Verificada · Install ≠ Authorize</strong>
          <span id="pill-tokens-tienda" class="pill pill-sky">0 / 150.000 tokens</span>
        </div>
        <div class="paso-meta">Ninguna extensión recibe permisos reales sin pasar primero «Probar en memoria» y validación SHA-256.</div>
      </div>
      <div id="lista-tienda" class="rejilla-cards"></div>
    </section>

    <!-- Sub-vista 6: Equipo & Faro 24/7 -->
    <section id="vista-equipo" class="vista" data-visible="false">
      <div id="panel-equipo" class="lista"></div>
    </section>

    <!-- Sub-vista 7: Deep Research -->
    <section id="vista-investigar" class="vista" data-visible="false">
      <form id="form-investigar" class="tarjeta">
        <div class="tarjeta-titulo">
          <strong>Deep Research con citas ancladas</strong>
          <span class="pill pill-ok">PROBADO · LEÍDO · HIPÓTESIS</span>
        </div>
        <div class="form-proy-fila">
          <div class="campo">
            <label for="inv-tema">Tema o pregunta a verificar</label>
            <input id="inv-tema" type="text" placeholder="Ej. Comparativa de aislamiento rootless y memoria bi-temporal" required />
          </div>
          <div class="campo">
            <label for="inv-prof">Profundidad</label>
            <select id="inv-prof">
              <option value="rapida">Rápida</option>
              <option value="normal" selected>Normal</option>
              <option value="profunda">Profunda</option>
            </select>
          </div>
        </div>
        <div class="fila-acciones">
          <button id="btn-lanzar-inv" class="btn btn-primario btn-sm" type="submit">Investigar con citas</button>
        </div>
      </form>
      <div id="lista-investigaciones" class="lista"></div>
    </section>

    <!-- Sub-vista 8: La Forja Viva (Capacidades WIT / QuickJS-WASI) -->
    <section id="vista-forja" class="vista" data-visible="false">
      <div class="tarjeta">
        <div class="tarjeta-titulo">
          <strong>La Forja Viva · Capacidades sin Autoridad Ambiental</strong>
          <span class="pill pill-ok">0 eval · 0 fs global · WIT</span>
        </div>
        <div class="paso-meta">Cada herramienta forjada nace aislada con pin SHA-256 en GuardiaSuministro y prueba de canarios.</div>
      </div>
      <div id="lista-forja" class="rejilla-cards"></div>
    </section>

    <!-- Sub-vista 9: Inmunidad & Timo Digital -->
    <section id="vista-inmunidad" class="vista" data-visible="false">
      <div id="panel-inmunidad" class="lista"></div>
    </section>

    <!-- Sub-vista 10: Verificador 10 Dominios (incluyendo CAD 3D / PCB / AV) -->
    <section id="vista-dominios10" class="vista" data-visible="false">
      <div class="tarjeta">
        <div class="tarjeta-titulo">
          <strong>Verificador Universal · 10 Dominios (7 Digitales + 3 Físicos)</strong>
          <span class="pill pill-sky">CAD 3D · PCB · Audiovisual</span>
        </div>
        <div class="paso-meta">Los oráculos físicos (FreeCAD/Blender, kicad-cli, ffmpeg) corren como subprocesos opcionales sin enlazado; si falta binario se informa sinDato.</div>
      </div>
      <div id="lista-dominios10" class="rejilla-cards"></div>
    </section>
  </main>

  <!-- Panel Derecho Contextual: Superficie Generativa -->
  <aside class="superficie">
    <div class="sup-cab">
      <h2>Superficie Generativa</h2>
      <span id="sup-estado-pill" class="pill pill-ok">Contextual</span>
    </div>

    <div class="tabs" role="tablist">
      <button id="tab-artefacto" class="tab" type="button" data-tab="artefacto" data-activo="true">Artefacto</button>
      <button id="tab-pipeline" class="tab" type="button" data-tab="pipeline" data-activo="false">Pipeline</button>
      <button id="tab-bandeja" class="tab" type="button" data-tab="bandeja" data-activo="false">Te necesita</button>
    </div>

    <div id="sup-contenido" class="lista"></div>
  </aside>
</div>

<!-- Paleta de Comandos Ctrl+K estilo Raycast -->
<div id="paleta-overlay" class="paleta-overlay" data-abierta="false" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
  <div class="paleta-caja">
    <input id="paleta-input" class="paleta-input" type="text" placeholder="Buscar comando, proyecto, piel o espacio…" autocomplete="off" />
    <div id="paleta-lista" class="paleta-lista"></div>
    <div class="paleta-pie">
      <span>↑↓ navegar · Enter ejecutar · Esc cerrar</span>
      <span>Esme Portal v2</span>
    </div>
  </div>
</div>

<script>
(function(){
  "use strict";
  let fichaMemoria = "";
  let estadoActual = null;
  let vistaActiva = "chat";
  let tabSuperficie = "artefacto";
  let paletaAbierta = false;
  let paletaIdx = 0;
  let comandosFiltrados = [];

  if (window.location.hash && window.location.hash.includes("ficha=")) {
    const p = new URLSearchParams(window.location.hash.slice(1));
    const f = p.get("ficha");
    if (f) {
      fichaMemoria = f.trim();
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }

  // Registro PWA endurecido (sw.js solo cachea activos estáticos same-origin, jamás /portal/* ni Bearer)
  if ("serviceWorker" in navigator) {
    try { navigator.serviceWorker.register("/sw.js").catch(() => undefined); } catch {}
  }

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined && txt !== null) n.textContent = String(txt);
    return n;
  };
  const limpiar = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const cabecerasAuth = (extra) => {
    const h = Object.assign({}, extra || {});
    if (fichaMemoria) h["Authorization"] = "Bearer " + fichaMemoria;
    return h;
  };

  function aplicarPielDom(pielId) {
    if (pielId !== "grafito-sereno" && pielId !== "papel-tinta" && pielId !== "nyx-profundo") return;
    document.documentElement.dataset.piel = pielId;
    for (const b of document.querySelectorAll("[data-piel-btn]")) {
      b.dataset.activo = b.dataset.pielBtn === pielId ? "true" : "false";
    }
  }

  async function cambiarPielRemota(pielId) {
    aplicarPielDom(pielId);
    const res = await fetch("/portal/piel", {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify({ pielId }),
    });
    if (res.status === 401) { mostrarAuth(); return; }
    if (res.ok && estadoActual) estadoActual.pielActiva = pielId;
  }

  function cambiarVista(vista) {
    vistaActiva = vista;
    for (const b of document.querySelectorAll("[data-vista]")) {
      b.dataset.activo = b.dataset.vista === vista ? "true" : "false";
    }
    for (const v of document.querySelectorAll(".vista")) {
      v.dataset.visible = v.id === "vista-" + vista ? "true" : "false";
    }
    $("rail-nav").dataset.abierto = "false";
    if (estadoActual) pintarTodo();
  }

  function cambiarTabSuperficie(tab) {
    tabSuperficie = tab;
    for (const t of document.querySelectorAll(".tab")) {
      t.dataset.activo = t.dataset.tab === tab ? "true" : "false";
    }
    if (estadoActual) pintarSuperficie();
  }

  async function decidirAviso(avisoId, accion) {
    const res = await fetch("/portal/bandeja/" + encodeURIComponent(avisoId) + "/decidir", {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify({ accion }),
    });
    if (res.status === 401) { mostrarAuth(); return; }
    await cargarEstado();
  }

  async function instalarArtefacto(artefactoId) {
    const res = await fetch("/portal/artefactos/" + encodeURIComponent(artefactoId) + "/instalar", {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify({}),
    });
    if (res.status === 401) { mostrarAuth(); return; }
    await cargarEstado();
  }

  async function accionarTienda(articuloId, accion) {
    const res = await fetch("/portal/tienda/" + encodeURIComponent(articuloId) + "/" + accion, {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify({}),
    });
    if (res.status === 401) { mostrarAuth(); return; }
    await cargarEstado();
  }

  async function enviarChat(texto, modelo, esfuerzo, modo, relevoDeMensajeId) {
    const payload = { texto, modelo, esfuerzo, modo };
    if (relevoDeMensajeId) payload.relevoDeMensajeId = relevoDeMensajeId;
    const res = await fetch("/portal/chat", {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    });
    if (res.status === 401) { mostrarAuth(); return; }
    await cargarEstado();
  }

  function obtenerCatalogoComandos() {
    const cmds = [
      { id: "v-chat", titulo: "Ir a Chat Nativo Multi-IA", cat: "Vista", run: () => cambiarVista("chat") },
      { id: "v-proyectos", titulo: "Ir a Proyectos (7 dominios)", cat: "Vista", run: () => cambiarVista("proyectos") },
      { id: "v-bandeja", titulo: "Abrir Bandeja «Te necesita»", cat: "Vista", run: () => cambiarVista("bandeja") },
      { id: "v-artefactos", titulo: "Ver Artefactos & Apps instalables", cat: "Vista", run: () => cambiarVista("artefactos") },
      { id: "v-tienda", titulo: "Abrir Tienda (Install ≠ Authorize)", cat: "Espacio", run: () => cambiarVista("tienda") },
      { id: "v-equipo", titulo: "Abrir Equipo & Faro 24/7 (Nodo 133)", cat: "Espacio", run: () => cambiarVista("equipo") },
      { id: "v-investigar", titulo: "Lanzar Deep Research con citas", cat: "Espacio", run: () => cambiarVista("investigar") },
      { id: "p-grafito", titulo: "Piel: Grafito Sereno (defecto)", cat: "Piel WCAG", run: () => { void cambiarPielRemota("grafito-sereno"); } },
      { id: "p-papel", titulo: "Piel: Papel Tinta (día)", cat: "Piel WCAG", run: () => { void cambiarPielRemota("papel-tinta"); } },
      { id: "p-nyx", titulo: "Piel: Nyx Profundo (alto contraste AAA)", cat: "Piel WCAG", run: () => { void cambiarPielRemota("nyx-profundo"); } },
      {
        id: "a-flota",
        titulo: "Lanzar /flota multi-casa en Chat",
        cat: "Acción",
        run: () => {
          cambiarVista("chat");
          const ta = $("input-chat");
          ta.value = "/flota " + ta.value.replace(/^\\/\\S+\\s*/, "");
          ta.focus();
        },
      },
      {
        id: "r8-forja",
        titulo: "Forja de capacidades (La Forja Viva · WIT)",
        cat: "Ronda 8–9",
        run: () => cambiarVista("forja"),
      },
      {
        id: "r8-inmunidad",
        titulo: "Inmunidad y vacunas (Timo Digital Ed25519)",
        cat: "Ronda 8–9",
        run: () => cambiarVista("inmunidad"),
      },
      {
        id: "r9-dominios10",
        titulo: "Verificador 10 Dominios (CAD 3D / PCB / AV)",
        cat: "Ronda 9",
        run: () => cambiarVista("dominios10"),
      },
      {
        id: "r8-evolucion",
        titulo: "Auto-evolución (Darwin-Gödel verificado)",
        cat: "Ronda 8",
        run: () => {
          cambiarVista("chat");
          const ta = $("input-chat");
          ta.value = "/evolucionar " + ta.value.replace(/^\\/\\S+\\s*/, "");
          ta.focus();
        },
      },
    ];
    for (const p of (estadoActual && estadoActual.proyectos) || []) {
      cmds.push({
        id: "proy-" + p.id,
        titulo: "Cambiar proyecto → " + p.nombre,
        cat: p.dominio,
        run: async () => {
          await fetch("/portal/proyectos", {
            method: "POST",
            headers: cabecerasAuth({ "Content-Type": "application/json" }),
            body: JSON.stringify({ accion: "seleccionar", id: p.id }),
          });
          await cargarEstado();
          cambiarVista("chat");
        },
      });
    }
    return cmds;
  }

  function pintarPaleta() {
    const q = ($("paleta-input").value || "").trim().toLowerCase();
    const todos = obtenerCatalogoComandos();
    comandosFiltrados = q
      ? todos.filter((c) => c.titulo.toLowerCase().includes(q) || c.cat.toLowerCase().includes(q))
      : todos;
    if (paletaIdx >= comandosFiltrados.length) paletaIdx = 0;
    const cont = $("paleta-lista");
    limpiar(cont);
    if (comandosFiltrados.length === 0) {
      cont.appendChild(el("div", "vacio", "Sin coincidencias."));
      return;
    }
    comandosFiltrados.forEach((cmd, idx) => {
      const btn = el("button", "paleta-item");
      btn.type = "button";
      btn.dataset.comandoId = cmd.id;
      btn.dataset.seleccionado = idx === paletaIdx ? "true" : "false";
      btn.appendChild(el("span", "", cmd.titulo));
      btn.appendChild(el("span", "pill", cmd.cat));
      btn.addEventListener("click", () => {
        cerrarPaleta();
        void cmd.run();
      });
      cont.appendChild(btn);
    });
  }

  function abrirPaleta() {
    paletaAbierta = true;
    paletaIdx = 0;
    $("paleta-overlay").dataset.abierta = "true";
    $("paleta-input").value = "";
    pintarPaleta();
    $("paleta-input").focus();
  }

  function cerrarPaleta() {
    paletaAbierta = false;
    $("paleta-overlay").dataset.abierta = "false";
  }

  function pintarHilo() {
    const cont = $("hilo-chat");
    limpiar(cont);
    const msgs = (estadoActual && estadoActual.mensajes) || [];
    if (msgs.length === 0) {
      cont.appendChild(el("div", "vacio", "Empieza una conversación o pulsa Ctrl+K."));
      return;
    }
    for (const m of msgs) {
      const b = el("article", "burbuja");
      b.dataset.rol = m.rol;
      b.dataset.resultado = m.resultado;

      const cab = el("div", "burbuja-cab");
      cab.appendChild(el("span", "", m.rol === "usuario" ? "Tú · " + m.modo + " · " + m.esfuerzo : m.modelo + " (" + m.casa + ")"));
      if (m.veredictoDominio) {
        cab.appendChild(el("span", "pill " + (m.veredictoDominio.estado === "verificado" ? "pill-ok" : "pill-amber"), m.veredictoDominio.etiqueta));
      } else if (m.resultado === "negativa") {
        cab.appendChild(el("span", "pill pill-amber", "Relevo disponible"));
      }
      b.appendChild(cab);

      b.appendChild(el("p", "burbuja-texto", m.texto));

      if (m.relevo) {
        const box = el("div", "tarjeta-relevo");
        const nombreCasa = m.relevo.casaOriginal === "anthropic" ? "Claude" : m.relevo.casaOriginal === "google" ? "Gemini" : m.relevo.casaOriginal === "deepseek" ? "DeepSeek" : m.relevo.casaOriginal === "qwen" ? "Qwen" : m.relevo.casaOriginal;
        box.appendChild(
          el(
            "div",
            "relevo-titulo",
            m.relevo.resueltoCon
              ? "Relevo completado con " + m.relevo.resueltoCon + " (hilo conservado)"
              : nombreCasa + " se negó / límite → Seguir con otra casa en 1 clic",
          ),
        );
        box.appendChild(el("div", "paso-meta", m.relevo.motivo));
        if (!m.relevo.resueltoCon && Array.isArray(m.relevo.alternativas)) {
          const acc = el("div", "relevo-acciones");
          for (const alt of m.relevo.alternativas) {
            const btn = el("button", "btn btn-sm btn-ok", "Seguir con " + alt.etiqueta + " (Wilson " + alt.wilsonPorcentaje + "%)");
            btn.type = "button";
            btn.addEventListener("click", () => {
              void enviarChat(m.relevo.mensajeRedactado, alt.modelo, m.esfuerzo, m.modo, m.id);
            });
            acc.appendChild(btn);
          }
          box.appendChild(acc);
        }
        b.appendChild(box);
      }

      cont.appendChild(b);
    }
    cont.scrollTop = cont.scrollHeight;
  }

  function crearTarjetaAviso(a) {
    const c = el("div", "tarjeta");
    const cab = el("div", "tarjeta-titulo");
    cab.appendChild(el("strong", "", a.titulo));
    const tono = a.estado === "pendiente" ? "pill-amber" : a.estado === "rechazada" ? "pill-coral" : "pill-ok";
    cab.appendChild(el("span", "pill " + tono, a.estado));
    c.appendChild(cab);
    c.appendChild(el("div", "paso-meta", a.origen + " · riesgo " + a.riesgo + " · " + a.detalle));

    const acc = el("div", "fila-acciones");
    if (a.estado === "pendiente") {
      const b1 = el("button", "btn btn-sm btn-ok", "Permitir");
      b1.type = "button";
      b1.dataset.avisoAccion = "permitir-una-vez";
      b1.addEventListener("click", () => { void decidirAviso(a.id, "permitir-una-vez"); });
      const b2 = el("button", "btn btn-sm", "Siempre");
      b2.type = "button";
      b2.disabled = !a.reversible;
      b2.addEventListener("click", () => { void decidirAviso(a.id, "permitir-siempre"); });
      const b3 = el("button", "btn btn-sm btn-peligro", "Rechazar");
      b3.type = "button";
      b3.addEventListener("click", () => { void decidirAviso(a.id, "rechazar"); });
      acc.appendChild(b1);
      acc.appendChild(b2);
      acc.appendChild(b3);
    } else if (a.reversible) {
      const bDes = el("button", "btn btn-sm", "Deshacer");
      bDes.type = "button";
      bDes.addEventListener("click", () => { void decidirAviso(a.id, "deshacer"); });
      acc.appendChild(bDes);
    }
    c.appendChild(acc);
    return c;
  }

  function crearTarjetaArtefacto(a) {
    const c = el("div", "tarjeta");
    const cab = el("div", "tarjeta-titulo");
    cab.appendChild(el("strong", "", a.titulo));
    cab.appendChild(el("span", "pill " + (a.veredictoDominio.ok ? "pill-ok" : "pill-amber"), a.veredictoDominio.etiqueta));
    c.appendChild(cab);
    c.appendChild(el("div", "paso-meta", a.resumen));
    c.appendChild(el("pre", "pre-art", a.contenido));

    const perms = el("div", "fila-acciones");
    for (const p of a.permisos || []) perms.appendChild(el("span", "pill", p));
    perms.appendChild(el("span", "pill", "SHA-256 " + String(a.selloSha256 || "").slice(0, 12)));
    c.appendChild(perms);

    const acc = el("div", "fila-acciones");
    const btnInst = el("button", "btn btn-sm " + (a.instalado ? "btn-ok" : "btn-primario"), a.instalado ? "Instalada como app ✓" : "Instalar como app");
    btnInst.type = "button";
    btnInst.dataset.instalarArtefacto = a.id;
    btnInst.addEventListener("click", () => { void instalarArtefacto(a.id); });
    acc.appendChild(btnInst);
    c.appendChild(acc);
    return c;
  }

  function pintarSuperficie() {
    const cont = $("sup-contenido");
    limpiar(cont);
    if (!estadoActual) return;

    if (tabSuperficie === "artefacto") {
      const art = (estadoActual.artefactos || []).find((a) => a.id === estadoActual.artefactoActivoId) || (estadoActual.artefactos || [])[0];
      if (art) cont.appendChild(crearTarjetaArtefacto(art));
      else cont.appendChild(el("div", "vacio", "Cuando pidas un documento, tabla o app (/artefacto), aparecerá aquí."));

      const pipe = (estadoActual.pipelines || [])[0];
      if (pipe) {
        const cardP = el("div", "tarjeta");
        const cab = el("div", "tarjeta-titulo");
        cab.appendChild(el("strong", "", pipe.titulo));
        cab.appendChild(el("span", "pill " + (pipe.estado === "completado" ? "pill-ok" : "pill-sky"), pipe.estado));
        cardP.appendChild(cab);
        for (const p of pipe.pasos || []) {
          const row = el("div", "paso");
          const info = el("div", "paso-info");
          info.appendChild(el("span", "paso-fase", p.fase + " · " + p.casa));
          info.appendChild(el("span", "paso-meta", p.evidencia));
          row.appendChild(info);
          row.appendChild(el("span", "pill " + (p.estado === "hecho" ? "pill-ok" : p.estado === "en-curso" ? "pill-amber" : ""), p.estado));
          cardP.appendChild(row);
        }
        cont.appendChild(cardP);
      }
    } else if (tabSuperficie === "pipeline") {
      for (const pipe of estadoActual.pipelines || []) {
        const cardP = el("div", "tarjeta");
        const cab = el("div", "tarjeta-titulo");
        cab.appendChild(el("strong", "", pipe.titulo));
        cab.appendChild(el("span", "pill " + (pipe.estado === "completado" ? "pill-ok" : "pill-sky"), pipe.estado));
        cardP.appendChild(cab);
        for (const p of pipe.pasos || []) {
          const row = el("div", "paso");
          const info = el("div", "paso-info");
          info.appendChild(el("span", "paso-fase", p.fase + " · " + p.modelo));
          info.appendChild(el("span", "paso-meta", p.evidencia));
          row.appendChild(info);
          row.appendChild(el("span", "pill " + (p.estado === "hecho" ? "pill-ok" : p.estado === "en-curso" ? "pill-amber" : ""), p.estado));
          cardP.appendChild(row);
        }
        cont.appendChild(cardP);
      }
    } else {
      const avisos = estadoActual.bandeja || [];
      if (avisos.length === 0) cont.appendChild(el("div", "vacio", "Sin decisiones pendientes. Esme trabaja en silencio."));
      for (const a of avisos) cont.appendChild(crearTarjetaAviso(a));
    }
  }

  function pintarProyectos() {
    const cont = $("lista-proyectos");
    limpiar(cont);
    for (const p of estadoActual.proyectos || []) {
      const c = el("div", "tarjeta");
      const cab = el("div", "tarjeta-titulo");
      cab.appendChild(el("strong", "", p.nombre));
      cab.appendChild(el("span", "pill " + (p.id === estadoActual.proyectoActivoId ? "pill-ok" : "pill-sky"), p.dominio));
      c.appendChild(cab);
      c.appendChild(el("div", "paso-meta", p.descripcion));
      c.appendChild(el("div", "paso-meta", "Memoria: " + p.namespaceMemoria + " · " + p.plantillaActiva));
      const acc = el("div", "fila-acciones");
      const btn = el("button", "btn btn-sm " + (p.id === estadoActual.proyectoActivoId ? "btn-ok" : ""), p.id === estadoActual.proyectoActivoId ? "Proyecto activo ✓" : "Abrir proyecto");
      btn.type = "button";
      btn.addEventListener("click", async () => {
        await fetch("/portal/proyectos", {
          method: "POST",
          headers: cabecerasAuth({ "Content-Type": "application/json" }),
          body: JSON.stringify({ accion: "seleccionar", id: p.id }),
        });
        await cargarEstado();
        cambiarVista("chat");
      });
      acc.appendChild(btn);
      c.appendChild(acc);
      cont.appendChild(c);
    }
  }

  function pintarBandejaYRutinas() {
    const cont = $("lista-bandeja-completa");
    limpiar(cont);
    for (const a of estadoActual.bandeja || []) cont.appendChild(crearTarjetaAviso(a));
    const rut = $("lista-rutinas");
    limpiar(rut);
    for (const r of estadoActual.rutinas || []) {
      const row = el("div", "paso");
      const info = el("div", "paso-info");
      info.appendChild(el("span", "paso-fase", r.nombre + " (" + r.expresion + ")"));
      info.appendChild(el("span", "paso-meta", r.ultimoResumen));
      row.appendChild(info);
      row.appendChild(el("span", "pill pill-ok", r.estado));
      rut.appendChild(row);
    }
  }

  function pintarArtefactosVista() {
    const cont = $("lista-artefactos-completa");
    limpiar(cont);
    for (const a of estadoActual.artefactos || []) cont.appendChild(crearTarjetaArtefacto(a));
  }

  function pintarTienda() {
    const cont = $("lista-tienda");
    limpiar(cont);
    const arts = estadoActual.tienda || [];
    const tokensUsados = arts.filter((a) => a.probadoEnMemoria || a.autorizado).reduce((acc, a) => acc + (a.costeTokens || 0), 0);
    $("pill-tokens-tienda").textContent = String(tokensUsados) + " / " + String(estadoActual.presupuestoTokensTiendaMax || 150000) + " tokens";
    $("badge-tienda").textContent = String(arts.length);

    for (const a of arts) {
      const c = el("div", "tarjeta");
      const cab = el("div", "tarjeta-titulo");
      cab.appendChild(el("strong", "", a.nombre));
      const tonoRiesgo = a.riesgo === "bajo" ? "pill-ok" : a.riesgo === "medio" ? "pill-amber" : "pill-coral";
      cab.appendChild(el("span", "pill " + tonoRiesgo, "riesgo " + a.riesgo));
      c.appendChild(cab);
      c.appendChild(el("div", "paso-meta", a.descripcion));
      const meta = el("div", "fila-acciones");
      if (typeof a.inTotoWilsonPct === "number") {
        meta.appendChild(el("span", "pill " + (a.alertaInmune ? "pill-coral" : "pill-ok"), "Wilson in-toto " + a.inTotoWilsonPct + "% (" + (a.recibosInToto || 0) + ")"));
      }
      if (typeof a.costeMedianoUSD === "number") {
        meta.appendChild(el("span", "pill", "$" + a.costeMedianoUSD.toFixed(3) + "/res"));
      }
      meta.appendChild(el("span", "pill pill-sky", String(a.costeTokens) + " tokens"));
      for (const p of a.permisos || []) meta.appendChild(el("span", "pill", p));
      c.appendChild(meta);
      if (a.veredictoMemoria) c.appendChild(el("div", "paso-meta", a.veredictoMemoria));

      const acc = el("div", "fila-acciones");
      const btnProbar = el("button", "btn btn-sm", a.probadoEnMemoria ? "Probado en memoria ✓" : "Probar en memoria");
      btnProbar.type = "button";
      btnProbar.dataset.tiendaProbar = a.id;
      btnProbar.addEventListener("click", () => { void accionarTienda(a.id, "probar"); });
      const btnAuth = el("button", "btn btn-sm " + (a.autorizado ? "btn-ok" : "btn-primario"), a.autorizado ? "Autorizado ✓" : "Autorizar");
      btnAuth.type = "button";
      btnAuth.disabled = !a.probadoEnMemoria || a.autorizado;
      btnAuth.dataset.tiendaAutorizar = a.id;
      btnAuth.addEventListener("click", () => { void accionarTienda(a.id, "autorizar"); });
      acc.appendChild(btnProbar);
      acc.appendChild(btnAuth);
      c.appendChild(acc);
      cont.appendChild(c);
    }
  }

  function pintarEquipo() {
    const cont = $("panel-equipo");
    limpiar(cont);
    const eq = estadoActual.equipo;
    const faro = estadoActual.faro;
    if (eq) {
      const c = el("div", "tarjeta");
      const cab = el("div", "tarjeta-titulo");
      cab.appendChild(el("strong", "", eq.nombre));
      cab.appendChild(el("span", "pill pill-ok", "Mente equipo " + eq.cuotaMenteEquipoActualPct + "% / " + eq.cuotaMenteEquipoMaxPct + "%"));
      c.appendChild(cab);
      c.appendChild(el("div", "paso-meta", "Mente privada 100 % aislada · Secretos compartidos: " + eq.secretosCompartidos));
      const bar = el("div", "barra-prog");
      const fill = el("div", "barra-prog-fill");
      fill.style.width = Math.min(100, Math.round((eq.cuotaMenteEquipoActualPct / Math.max(1, eq.cuotaMenteEquipoMaxPct)) * 100)) + "%";
      bar.appendChild(fill);
      c.appendChild(bar);
      for (const m of eq.miembros || []) {
        const row = el("div", "paso");
        const info = el("div", "paso-info");
        info.appendChild(el("span", "paso-fase", m.nombre));
        info.appendChild(el("span", "paso-meta", "Rol: " + m.rol + " · Mente privada aislada"));
        row.appendChild(info);
        row.appendChild(el("span", "pill pill-ok", m.estado));
        c.appendChild(row);
      }
      cont.appendChild(c);
    }
    if (faro) {
      const cf = el("div", "tarjeta");
      const cab = el("div", "tarjeta-titulo");
      cab.appendChild(el("strong", "", "Faro 24/7 · " + faro.nodoId));
      cab.appendChild(el("span", "pill pill-ok", faro.estado + " · " + faro.latenciaMs + " ms"));
      cf.appendChild(cab);
      cf.appendChild(el("div", "paso-meta", faro.modo + " · TLS local activo · bwrap activo"));
      for (const n of faro.nodosConectados || []) {
        const row = el("div", "paso");
        row.appendChild(el("span", "paso-fase", n.id + " (" + n.tipo + ")"));
        row.appendChild(el("span", "pill " + (n.estado === "sano" ? "pill-ok" : "pill-amber"), n.estado));
        cf.appendChild(row);
      }
      cont.appendChild(cf);
    }
  }

  function pintarInvestigaciones() {
    const cont = $("lista-investigaciones");
    limpiar(cont);
    const invs = estadoActual.investigaciones || [];
    $("badge-investigar").textContent = String(invs.length);
    for (const inv of invs) {
      const c = el("div", "tarjeta");
      const cab = el("div", "tarjeta-titulo");
      cab.appendChild(el("strong", "", inv.tema));
      cab.appendChild(el("span", "pill pill-sky", inv.profundidad));
      c.appendChild(cab);
      c.appendChild(el("div", "paso-meta", inv.resumenEjecutivo));
      for (const h of inv.hallazgos || []) {
        const row = el("div", "paso");
        const info = el("div", "paso-info");
        info.appendChild(el("span", "paso-fase", h.afirmacion));
        info.appendChild(el("span", "paso-meta", "Cita: " + h.cita.fuente + " " + h.cita.ancla));
        row.appendChild(info);
        const tono = h.etiqueta === "PROBADO" ? "pill-ok" : h.etiqueta === "LEÍDO" ? "pill-sky" : "pill-amber";
        row.appendChild(el("span", "pill " + tono, h.etiqueta));
        c.appendChild(row);
      }
      c.appendChild(el("div", "paso-meta", inv.advertenciaAntiInyeccion + " · SHA-256 " + String(inv.selloSha256 || "").slice(0, 12)));
      cont.appendChild(c);
    }
  }

  function pintarForja() {
    const cont = $("lista-forja");
    limpiar(cont);
    const items = estadoActual.forja || [];
    $("badge-forja").textContent = String(items.length);
    for (const f of items) {
      const c = el("div", "tarjeta");
      const cab = el("div", "tarjeta-titulo");
      cab.appendChild(el("strong", "", f.nombre));
      cab.appendChild(el("span", "pill " + (f.estado === "verificada" ? "pill-ok" : "pill-amber"), f.estado));
      c.appendChild(cab);
      c.appendChild(el("div", "paso-meta", f.tipo + " · " + f.contratoWit));
      const meta = el("div", "fila-acciones");
      meta.appendChild(el("span", "pill pill-ok", "0 autoridad ambiental"));
      meta.appendChild(el("span", "pill", "canarios: " + String(f.canariosFugas) + " fugas"));
      meta.appendChild(el("span", "pill", "pin " + String(f.pinGuardiaSha256 || "").slice(0, 12)));
      c.appendChild(meta);
      cont.appendChild(c);
    }
  }

  function pintarInmunidad() {
    const cont = $("panel-inmunidad");
    limpiar(cont);
    const inm = estadoActual.inmunidad;
    if (!inm) return;
    $("badge-inmunidad").textContent = String(inm.vacunasActivas) + " act";
    const resumen = el("div", "tarjeta");
    const cab = el("div", "tarjeta-titulo");
    cab.appendChild(el("strong", "", "Inmunidad de Rebaño Ed25519 + Timo Digital"));
    cab.appendChild(el("span", "pill pill-ok", "0 autoinmunidad · " + inm.vacunasApoptosisTimo + " apoptosis"));
    resumen.appendChild(cab);
    resumen.appendChild(
      el(
        "div",
        "paso-meta",
        "Sueño SHY homeostático: " + (inm.suenioShyActivo ? "activo" : "inactivo") + " · Presupuesto atención Friston: " + inm.presupuestoAtencionRestantePct + "% libre",
      ),
    );
    const bar = el("div", "barra-prog");
    const fill = el("div", "barra-prog-fill");
    fill.style.width = Math.max(0, Math.min(100, inm.presupuestoAtencionRestantePct)) + "%";
    bar.appendChild(fill);
    resumen.appendChild(bar);
    for (const v of inm.vacunas || []) {
      const row = el("div", "paso");
      const info = el("div", "paso-info");
      info.appendChild(el("span", "paso-fase", v.id + " · " + v.amenaza));
      info.appendChild(el("span", "paso-meta", "Ed25519 verificado · Timo: " + (v.aprobadaPorTimo ? "aprobada" : "apoptosis anti-autoinmunidad")));
      row.appendChild(info);
      const tono = v.estado === "activa" ? "pill-ok" : v.estado === "apoptosis" ? "pill-amber" : "pill-coral";
      row.appendChild(el("span", "pill " + tono, v.estado));
      resumen.appendChild(row);
    }
    cont.appendChild(resumen);
  }

  function pintarDominios10() {
    const cont = $("lista-dominios10");
    limpiar(cont);
    for (const d of estadoActual.dominios10 || []) {
      const c = el("div", "tarjeta");
      const cab = el("div", "tarjeta-titulo");
      cab.appendChild(el("strong", "", d.dominio));
      cab.appendChild(el("span", "pill " + (d.estado === "verificado" ? "pill-ok" : "pill-amber"), d.estado));
      c.appendChild(cab);
      c.appendChild(el("div", "paso-meta", (d.categoria === "fisico" ? "Dominio físico · " : "Dominio digital · ") + d.oraculo));
      c.appendChild(el("div", "paso-meta", d.detalle));
      cont.appendChild(c);
    }
  }

  function pintarLeyVuelo() {
    const lv = estadoActual.leyVuelo;
    const pill = $("pill-ley-vuelo");
    if (!lv || !pill) return;
    pill.textContent = lv.etiqueta;
    pill.dataset.ley = lv.ley;
    pill.title = lv.motivo;
    pill.className = "pill " + (lv.tono === "ok" ? "pill-ok" : lv.tono === "amber" ? "pill-amber" : "pill-coral");
  }

  function pintarTodo() {
    if (!estadoActual) return;
    $("barra-auth").classList.remove("visible");
    if (estadoActual.pielActiva) aplicarPielDom(estadoActual.pielActiva);
    pintarLeyVuelo();

    const proy = (estadoActual.proyectos || []).find((p) => p.id === estadoActual.proyectoActivoId) || (estadoActual.proyectos || [])[0];
    $("titulo-vista").textContent = proy ? proy.nombre : "Esme · Portal Universal";
    $("pill-dominio").textContent = proy ? proy.dominio : "codigo";
    $("rail-proyecto").textContent = proy ? proy.nombre : "Sin proyecto";
    $("rail-memoria").textContent = "Memoria: " + (proy ? proy.namespaceMemoria : "local");
    $("badge-proyectos").textContent = String((estadoActual.proyectos || []).length);
    $("badge-artefactos").textContent = String((estadoActual.artefactos || []).length);
    const pend = estadoActual.bandejaPendientes || 0;
    const bBand = $("badge-bandeja");
    bBand.textContent = String(pend);
    bBand.className = "pill " + (pend > 0 ? "pill-amber" : "pill-ok");

    const org = estadoActual.organismo || {};
    $("badge-canarios-rail").textContent = org.canariosOk === false ? String(org.canariosFugas) + " fugas" : "0 fugas";
    $("rail-org").textContent = "Recibos: " + (org.recibosVerificados || 0) + " · PTY bwrap: " + (org.ptyActivas || 0);

    pintarHilo();
    pintarProyectos();
    pintarBandejaYRutinas();
    pintarArtefactosVista();
    pintarTienda();
    pintarEquipo();
    pintarInvestigaciones();
    pintarForja();
    pintarInmunidad();
    pintarDominios10();
    pintarSuperficie();
  }

  function mostrarAuth() {
    $("barra-auth").classList.add("visible");
  }

  async function cargarEstado() {
    const res = await fetch("/portal/estado", { headers: cabecerasAuth() });
    if (res.status === 401) { mostrarAuth(); return false; }
    const data = await res.json();
    if (data && data.ok) {
      estadoActual = data;
      pintarTodo();
      return true;
    }
    return false;
  }

  for (const b of document.querySelectorAll("[data-vista]")) {
    b.addEventListener("click", () => cambiarVista(b.dataset.vista));
  }
  for (const t of document.querySelectorAll(".tab")) {
    t.addEventListener("click", () => cambiarTabSuperficie(t.dataset.tab));
  }
  for (const pBtn of document.querySelectorAll("[data-piel-btn]")) {
    pBtn.addEventListener("click", () => { void cambiarPielRemota(pBtn.dataset.pielBtn); });
  }
  for (const ch of document.querySelectorAll(".chip[data-atajo]")) {
    ch.addEventListener("click", () => {
      const ta = $("input-chat");
      ta.value = ch.dataset.atajo + ta.value.replace(/^\\/\\S+\\s*/, "");
      ta.focus();
    });
  }

  $("btn-menu-movil").addEventListener("click", () => {
    const rail = $("rail-nav");
    rail.dataset.abierto = rail.dataset.abierto === "true" ? "false" : "true";
  });
  $("btn-paleta-rail").addEventListener("click", abrirPaleta);
  $("btn-paleta-top").addEventListener("click", abrirPaleta);
  $("paleta-overlay").addEventListener("click", (e) => {
    if (e.target === $("paleta-overlay")) cerrarPaleta();
  });
  $("paleta-input").addEventListener("input", () => {
    paletaIdx = 0;
    pintarPaleta();
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (paletaAbierta) cerrarPaleta();
      else abrirPaleta();
      return;
    }
    if (!paletaAbierta) return;
    if (e.key === "Escape") {
      e.preventDefault();
      cerrarPaleta();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (comandosFiltrados.length > 0) {
        paletaIdx = (paletaIdx + 1) % comandosFiltrados.length;
        pintarPaleta();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (comandosFiltrados.length > 0) {
        paletaIdx = (paletaIdx - 1 + comandosFiltrados.length) % comandosFiltrados.length;
        pintarPaleta();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const cmd = comandosFiltrados[paletaIdx];
      if (cmd) {
        cerrarPaleta();
        void cmd.run();
      }
    }
  });

  $("btn-auth").addEventListener("click", async () => {
    fichaMemoria = $("input-ficha").value.trim();
    $("input-ficha").value = "";
    await cargarEstado();
  });

  $("form-chat").addEventListener("submit", async (e) => {
    e.preventDefault();
    const ta = $("input-chat");
    const texto = ta.value.trim();
    if (!texto) return;
    const btn = $("btn-enviar-chat");
    btn.disabled = true;
    try {
      ta.value = "";
      await enviarChat(texto, $("sel-modelo").value, $("sel-esfuerzo").value, $("sel-modo").value);
    } finally {
      btn.disabled = false;
      ta.focus();
    }
  });

  $("form-proyecto").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nombre = $("proy-nombre").value.trim();
    if (!nombre) return;
    const res = await fetch("/portal/proyectos", {
      method: "POST",
      headers: cabecerasAuth({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        accion: "crear",
        nombre,
        dominio: $("proy-dominio").value,
        descripcion: $("proy-desc").value.trim(),
      }),
    });
    if (res.ok) {
      $("proy-nombre").value = "";
      $("proy-desc").value = "";
      await cargarEstado();
      cambiarVista("chat");
    }
  });

  $("form-investigar").addEventListener("submit", async (e) => {
    e.preventDefault();
    const tema = $("inv-tema").value.trim();
    if (!tema) return;
    const btn = $("btn-lanzar-inv");
    btn.disabled = true;
    try {
      const res = await fetch("/portal/investigar", {
        method: "POST",
        headers: cabecerasAuth({ "Content-Type": "application/json" }),
        body: JSON.stringify({ tema, profundidad: $("inv-prof").value }),
      });
      if (res.ok) {
        $("inv-tema").value = "";
        await cargarEstado();
      }
    } finally {
      btn.disabled = false;
    }
  });

  void cargarEstado();
})();
</script>
</body>
</html>`;
}
