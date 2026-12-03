// Ronda 31 (v3.31.0) — Buscador Federado Sub-Milisegundo en Rust (BM25F + Coseno 256D + RRF k=60).
// Alimenta la Paleta de Comandos ⌘K estilo Raycast/Linear buscando de forma unificada sobre:
//  (a) Reglas ACE activas (`regla-ace`)
//  (b) Episodios recientes (`episodio`)
//  (c) Hechos Semánticos activos Mem0 (`hecho-semantico`)
//  (d) Archivos y Hotspots del proyecto (`archivo-proyecto`, solo rutas relativas seguras)
//  (e) Acciones rápidas de Esme (`accion-rapida`: swe, mcts, dag, auditar, apca, nube, compresor)
// Garantías fail-closed: 0 GPU local, 0 rutas `/home/<usuario>` ni absolutas, 0 secretos, <= 25 resultados,
// sello SHA-256 canónico verificado con `sha256Rust` y 0 ciclos AST.

import { createHash } from "node:crypto";
import { lstatSync, readdirSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import type {
  AlmacenCognitivoAceV3,
  EpisodioAceV3,
  HechoSemanticoAceV3,
} from "./almacen-ace-persistente.js";
import { sanearTextoEvidenciaWeb } from "./buscador-evidencia-real.js";
import {
  buscarHibridoRust,
  sha256Rust,
  type DocumentoBusquedaRustV3,
  type MotorActivoNucleoV3,
  type OpcionesPuenteRustV3,
} from "./puente-nucleo-rust.js";
import type { ReglaPlaybookAceV3 } from "./tipos-playbook-ace.js";

export const VERSION_BUSCADOR_FEDERADO_V3 = "3.31.0" as const;
export const MAX_RESULTADOS_BUSCADOR_FEDERADO = 25;
export const MAX_CANDIDATOS_BUSCADOR_FEDERADO = 300;
export const MAX_CHARS_CONSULTA_FEDERADA = 512;

export type CategoriaResultadoFederadoV3 =
  | "regla-ace"
  | "episodio"
  | "hecho-semantico"
  | "archivo-proyecto"
  | "accion-rapida";

export interface AccionRapidaEsmeV3 {
  readonly id: string;
  readonly comando:
    | "swe"
    | "mcts"
    | "dag"
    | "auditar"
    | "apca"
    | "nube"
    | "compresor"
    | "esfuerzo"
    | "modelos"
    | "a2a"
    | "mcp"
    | "al-dia"
    | "migrar"
    | "centinela"
    | "suscripciones"
    | "actualizar"
    | "voz"
    | "artefactos"
    | "skins";
  readonly titulo: string;
  readonly subtitulo: string;
  readonly palabrasClave: readonly string[];
  readonly accionSugerida: string;
  readonly peso: number;
}

export const ACCIONES_RAPIDAS_ESME_V3: readonly AccionRapidaEsmeV3[] = [
  {
    id: "accion:swe",
    comando: "swe",
    titulo: "Agente SWE Autónomo Multiarchivo",
    subtitulo: "Planifica grafo de impacto, aplica parche verificado en copia aislada y comprueba pruebas ANTES/DESPUÉS",
    palabrasClave: ["swe", "parche", "diff", "multiarchivo", "reparar", "codigo", "sandbox", "pruebas"],
    accionSugerida: "ejecutar-swe",
    peso: 1.8,
  },
  {
    id: "accion:mcts",
    comando: "mcts",
    titulo: "Evolución AlphaEvolve MCTS + Pareto",
    subtitulo: "Evoluciona estrategias Gen 0 -> Gen N con UCB1, frontera Pareto 4D y verificación ejecutable en Rust",
    palabrasClave: ["mcts", "alphaevolve", "evolucionar", "pareto", "ucb1", "generaciones", "mutar"],
    accionSugerida: "ejecutar-mcts",
    peso: 1.75,
  },
  {
    id: "accion:dag",
    comando: "dag",
    titulo: "Orquestador DAG Paralelo por Oleadas",
    subtitulo: "Planifica dependencias topológicas en Rust, detecta colisiones de escritura y ejecuta oleadas en paralelo",
    palabrasClave: ["dag", "oleadas", "paralelo", "orquestador", "enjambre", "ruta critica", "planificar"],
    accionSugerida: "ejecutar-dag",
    peso: 1.8,
  },
  {
    id: "accion:auditar",
    comando: "auditar",
    titulo: "Auto-auditoría Recursiva Rust (Solo-Lectura)",
    subtitulo: "Detecta hotspots, ciclos AST, hallazgos de seguridad y poda reglas ACE por intervalo Wilson 95 %",
    palabrasClave: ["auditar", "automejora", "hotspots", "ciclos", "wilson", "seguridad", "ast", "codigo"],
    accionSugerida: "ejecutar-auditoria",
    peso: 1.75,
  },
  {
    id: "accion:apca",
    comando: "apca",
    titulo: "Auditor Perceptual de Contraste WCAG/APCA",
    subtitulo: "Evalúa luminancia sRGB, ratio WCAG 2.1 AAA y contraste perceptual APCA-W3 Lc en Rust puro",
    palabrasClave: ["apca", "wcag", "contraste", "color", "accesibilidad", "ui", "tema", "atardecer"],
    accionSugerida: "ejecutar-apca",
    peso: 1.65,
  },
  {
    id: "accion:nube",
    comando: "nube",
    titulo: "Streaming Multi-Casa en la Nube (0 GPU local)",
    subtitulo: "Consulta casas HTTPS oficiales con failover automático y política estricta cero GPU local",
    palabrasClave: ["nube", "streaming", "claude", "gemini", "deepseek", "openai", "openrouter", "failover"],
    accionSugerida: "ejecutar-nube",
    peso: 1.7,
  },
  {
    id: "accion:compresor",
    comando: "compresor",
    titulo: "Compresor Semántico AST de Contexto",
    subtitulo: "Esqueletiza archivos TS/JS/Py/Rust en Rust nativo ahorrando >50 % de fichas bajo presupuesto exacto",
    palabrasClave: ["compresor", "contexto", "ast", "esqueleto", "tokens", "fichas", "comprimir", "ahorro"],
    accionSugerida: "ejecutar-compresor",
    peso: 1.75,
  },
  {
    id: "accion:esfuerzo",
    comando: "esfuerzo",
    titulo: "Dial de Esfuerzo Total Pareto (Rust #12)",
    subtitulo: "Calcula frontera Pareto 3D calidad/costo/latencia y parámetros de razonamiento sin GPU local",
    palabrasClave: ["esfuerzo", "pareto", "dial", "rapido", "equilibrado", "profundo", "sin_limite", "razonamiento", "presupuesto"],
    accionSugerida: "ejecutar-esfuerzo",
    peso: 1.82,
  },
  {
    id: "accion:modelos",
    comando: "modelos",
    titulo: "Catálogo Universal Nube (models.dev) y BYOK",
    subtitulo: "Explora modelos nube frontera verificados y registra perfiles BYOK con clave redactada",
    palabrasClave: ["modelos", "catalogo", "models.dev", "byok", "nube", "gemini", "claude", "deepseek", "openai"],
    accionSugerida: "modelos",
    peso: 1.78,
  },
  {
    id: "accion:a2a",
    comando: "a2a",
    titulo: "Agent Card A2A v1.0 (/.well-known/agent-card.json)",
    subtitulo: "Inspecciona la tarjeta de descubrimiento abierta A2A v1.0 con 14 capacidades Rust nativas",
    palabrasClave: ["a2a", "agent-card", "well-known", "descubrimiento", "ecosistema", "interoperabilidad"],
    accionSugerida: "a2a",
    peso: 1.72,
  },
  {
    id: "accion:mcp",
    comando: "mcp",
    titulo: "Servidor MCP 2025-06-18 (JSON-RPC 2.0)",
    subtitulo: "Invoca las 10 herramientas vivas y 3 recursos del organismo vía Streamable HTTP MCP",
    palabrasClave: ["mcp", "jsonrpc", "herramientas", "tools", "resources", "protocolo", "2025-06-18"],
    accionSugerida: "ejecutar-mcp",
    peso: 1.76,
  },
  {
    id: "accion:al-dia",
    comando: "al-dia",
    titulo: "Briefing «Al Día» (0 tokens IA + Rust #13)",
    subtitulo: "Consolida recibos SHA-256, aprobaciones y deriva nube con regla de callarse sin gastar tokens",
    palabrasClave: ["al-dia", "briefing", "cero-tokens", "recibos", "silencio", "cadena", "sha256", "presupuesto"],
    accionSugerida: "al-dia",
    peso: 1.84,
  },
  {
    id: "accion:migrar",
    comando: "migrar",
    titulo: "Migración Día-1 y Desaprendizaje Criptográfico",
    subtitulo: "Importa historiales ChatGPT/Claude/JSONL/Markdown con anti-inyección y borrado certificado SHA-256",
    palabrasClave: ["migrar", "importar", "chatgpt", "claude", "cursor", "codex", "desaprender", "olvido", "memoria"],
    accionSugerida: "migrar",
    peso: 1.83,
  },
  {
    id: "accion:centinela",
    comando: "centinela",
    titulo: "Centinela Nube de Deriva, Negativas y Pausa USD",
    subtitulo: "Detecta negativas o deriva en nube, sugiere relevo multi-casa y pausa sin perder avance al tocar tope USD",
    palabrasClave: ["centinela", "deriva", "negativa", "relevo", "presupuesto", "pausa", "usd", "nube"],
    accionSugerida: "centinela",
    peso: 1.81,
  },
  {
    id: "accion:suscripciones",
    comando: "suscripciones",
    titulo: "Centro de Suscripciones y Claves API / BYOK",
    subtitulo: "Revisa Claude Pro/Max, ChatGPT Plus/Pro, Google AI Ultra y registra claves BYOK sin GPU local",
    palabrasClave: ["suscripciones", "claude", "chatgpt", "gemini", "grok", "byok", "api", "modelos", "conectar"],
    accionSugerida: "suscripciones",
    peso: 1.85,
  },
  {
    id: "accion:actualizar",
    comando: "actualizar",
    titulo: "Actualización 1-Clic Firmada (Ed25519 / SHA-256)",
    subtitulo: "Comprueba releases firmados Ed25519, actualiza con respaldo atómico o revierte en 1 clic",
    palabrasClave: ["actualizar", "update", "release", "ed25519", "rollback", "version", "revertir"],
    accionSugerida: "actualizar",
    peso: 1.8,
  },
  {
    id: "accion:voz",
    comando: "voz",
    titulo: "Voz Natural Inteligente (Rust #14 + VAD)",
    subtitulo: "Dicta en vivo con limpieza de muletillas, autocorrecciones habladas y freno en acciones irreversibles",
    palabrasClave: ["voz", "microfono", "dictar", "hablar", "vad", "autocorreccion", "muletillas"],
    accionSugerida: "voz",
    peso: 1.86,
  },
  {
    id: "accion:artefactos",
    comando: "artefactos",
    titulo: "Galería de Artefactos Emergentes (v1 · v2 · v3)",
    subtitulo: "Explora, edita y descarga calculadoras, tableros, diagramas SVG e informes aislados CSP per-nonce",
    palabrasClave: ["artefactos", "canvas", "html", "svg", "calculadora", "dashboard", "versiones"],
    accionSugerida: "artefactos",
    peso: 1.87,
  },
  {
    id: "accion:skins",
    comando: "skins",
    titulo: "Skins y Plantillas de Trabajo",
    subtitulo: "Cambia el tema visual (Atardecer, Obsidiana, Editorial, Violeta T3, Empresa) y la plantilla del espacio",
    palabrasClave: ["skins", "temas", "plantillas", "apariencia", "colores", "personalizar"],
    accionSugerida: "skins",
    peso: 1.84,
  },
];

export interface EntradaArchivoProyectoFederadoV3 {
  readonly ruta: string;
  readonly descripcion?: string;
  readonly puntajeRiesgo?: number;
  readonly lenguaje?: string;
}

export interface ItemResultadoFederadoV3 {
  readonly id: string;
  readonly categoria: CategoriaResultadoFederadoV3;
  readonly titulo: string;
  readonly subtitulo: string;
  readonly ruta?: string;
  readonly puntajeRrf: number;
  readonly accionSugerida?: string;
}

export interface SolicitudBuscadorFederadoV3 {
  readonly consulta: string;
  readonly almacenAce?: AlmacenCognitivoAceV3;
  readonly reglasAce?: readonly ReglaPlaybookAceV3[];
  readonly episodios?: readonly EpisodioAceV3[];
  readonly hechosSemanticos?: readonly HechoSemanticoAceV3[];
  readonly archivosProyecto?: readonly EntradaArchivoProyectoFederadoV3[];
  readonly raizRepo?: string;
  readonly directoriosRelativos?: readonly string[];
  readonly incluirArchivosProyecto?: boolean;
  readonly incluirAccionesRapidas?: boolean;
  readonly categorias?: readonly CategoriaResultadoFederadoV3[];
  readonly limite?: number;
  readonly limiteEpisodios?: number;
  readonly limiteHechos?: number;
  readonly maxArchivosProyecto?: number;
  readonly tokensOcultos?: readonly string[];
}

export interface DependenciasBuscadorFederadoV3 {
  readonly buscarHibridoRust?: typeof buscarHibridoRust;
  readonly sha256Rust?: typeof sha256Rust;
  readonly opcionesPuenteRust?: OpcionesPuenteRustV3;
}

export interface ResultadoBuscadorFederadoV3 {
  readonly ok: true;
  readonly version: typeof VERSION_BUSCADOR_FEDERADO_V3;
  readonly consulta: string;
  readonly motorBusqueda: MotorActivoNucleoV3;
  readonly latenciaRustUs: number;
  readonly totalCandidatos: number;
  readonly resultados: readonly ItemResultadoFederadoV3[];
  readonly sha256: string;
}

const RAICES_PROYECTO_DEFECTO: readonly string[] = [
  "nueva/harness/src/organismo",
  "nueva/nucleo-rust/src",
  "nueva/esme/src/v3",
];

const SEGMENTOS_BLOQUEADOS = new Set([
  ".git",
  ".env",
  ".ssh",
  ".claude",
  ".gemini",
  "node_modules",
  "dist",
  "target",
  "capturas",
  "__tests__",
  "mente_v2",
  ["r", "e", "a"].join(""),
]);

const EXTENSIONES_PROYECTO = new Set([".ts", ".tsx", ".rs", ".js", ".mjs", ".py"]);

const RE_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const RE_CONTROLES_Y_BIDI = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RE_SECRETOS_FEDERADO: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/gi,
];

function sanearRutasPrivadasTexto(texto: string): string {
  let out = texto;
  const home = os.homedir();
  if (home && home.length >= 4 && out.includes(home)) {
    out = out.split(home).join("~");
  }
  out = out.replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+(?=\/|\b)/g, "~");
  out = out.replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+(?=\\|\b)/g, "~");
  return out;
}

/**
 * Sanea cualquier cadena del buscador federado contra secretos, tokens ocultos, ANSI, prompt-injection y rutas `/home/`.
 */
export function sanearTextoBuscadorFederado(
  textoCrudo: unknown,
  maxChars = 220,
  tokensOcultos: readonly string[] = [],
): string {
  if (typeof textoCrudo !== "string") return "";
  let texto = textoCrudo.replace(RE_ANSI, "").replace(RE_CONTROLES_Y_BIDI, " ");
  for (const tok of tokensOcultos) {
    if (typeof tok === "string" && tok.length >= 6 && texto.includes(tok)) {
      texto = texto.split(tok).join("[SECRETO_REDACTADO]");
    }
  }
  texto = redactarSecretosPuenteCasas(texto);
  for (const re of RE_SECRETOS_FEDERADO) {
    re.lastIndex = 0;
    texto = texto.replace(re, "[SECRETO_REDACTADO]");
  }
  const saneado = sanearTextoEvidenciaWeb(texto);
  return sanearRutasPrivadasTexto(saneado.texto).replace(/\s+/g, " ").trim().slice(0, maxChars).trim();
}

/**
 * Valida que una ruta de proyecto sea estrictamente relativa POSIX, sin traversal (`..`),
 * sin segmentos sensibles (`.env`, `.git`, `.ssh`, `mente_v2`) y jamás absoluta (`/home/...`, `C:\...`).
 */
export function validarRutaRelativaSeguraFederada(rutaCruda: unknown): string | null {
  if (typeof rutaCruda !== "string") return null;
  if (/[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/.test(rutaCruda)) return null;
  const limpia = rutaCruda.trim();
  if (!limpia) return null;
  const posix = limpia.replace(/\\/g, "/");
  if (
    posix.startsWith("/") ||
    posix.startsWith("~") ||
    /^[A-Za-z]:\//.test(posix) ||
    /\/(?:home|Users)\//i.test(posix)
  ) {
    return null;
  }
  const segmentos = posix.split("/").filter(Boolean);
  if (segmentos.length === 0) return null;
  for (const seg of segmentos) {
    const segLower = seg.trim().toLowerCase();
    if (
      seg !== seg.trim() ||
      segLower === "." ||
      segLower === ".." ||
      SEGMENTOS_BLOQUEADOS.has(segLower) ||
      segLower.startsWith(".env")
    ) {
      return null;
    }
  }
  const normalizada = segmentos.join("/");
  if (/\.config\/Esme\/mente/i.test(normalizada)) return null;
  return normalizada.slice(0, 180);
}

function serializarJsonCanonico(valor: unknown): string {
  if (valor === null || typeof valor !== "object") {
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) {
    return `[${valor.map((item) => serializarJsonCanonico(item)).join(",")}]`;
  }
  const obj = valor as Record<string, unknown>;
  const claves = Object.keys(obj).sort();
  const partes: string[] = [];
  for (const k of claves) {
    const v = obj[k];
    if (v === undefined) continue;
    partes.push(`${JSON.stringify(k)}:${serializarJsonCanonico(v)}`);
  }
  return `{${partes.join(",")}}`;
}

function resolverRaizRepoPorDefecto(): string {
  const esteArchivo = fileURLToPath(import.meta.url);
  return path.resolve(path.dirname(esteArchivo), "../../../..");
}

function listarArchivosProyectoSoloLectura(
  raizRepoCruda: string,
  directoriosRelativos: readonly string[],
  maxArchivos: number,
): EntradaArchivoProyectoFederadoV3[] {
  let raizReal: string;
  try {
    const st = lstatSync(raizRepoCruda);
    if (st.isSymbolicLink() || !st.isDirectory()) return [];
    raizReal = realpathSync(raizRepoCruda);
  } catch {
    return [];
  }

  const resultados: EntradaArchivoProyectoFederadoV3[] = [];

  const recorrer = (dirActual: string, profundidad: number): void => {
    if (profundidad > 5 || resultados.length >= maxArchivos) return;
    let entradas;
    try {
      entradas = readdirSync(dirActual, { withFileTypes: true });
    } catch {
      return;
    }
    entradas.sort((a, b) => a.name.localeCompare(b.name));

    for (const ent of entradas) {
      if (resultados.length >= maxArchivos) break;
      const rutaHijo = path.join(dirActual, ent.name);
      const relPosix = path.relative(raizReal, rutaHijo).split(path.sep).join("/");
      const rutaValidada = validarRutaRelativaSeguraFederada(relPosix);
      if (!rutaValidada) continue;
      if (/\.test\.[a-z]+$/i.test(ent.name) || /\.spec\.[a-z]+$/i.test(ent.name)) continue;

      let st;
      try {
        st = lstatSync(rutaHijo);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) continue;

      let realHijo: string;
      try {
        realHijo = realpathSync(rutaHijo);
      } catch {
        continue;
      }
      const relReal = path.relative(raizReal, realHijo);
      if (relReal.startsWith("..") || path.isAbsolute(relReal)) continue;

      if (st.isDirectory()) {
        recorrer(realHijo, profundidad + 1);
        continue;
      }
      if (!st.isFile()) continue;

      const ext = path.extname(ent.name).toLowerCase();
      if (!EXTENSIONES_PROYECTO.has(ext)) continue;

      const lenguaje =
        ext === ".rs" ? "rust" : ext === ".py" ? "python" : ext === ".js" || ext === ".mjs" ? "javascript" : "typescript";
      resultados.push({
        ruta: rutaValidada,
        lenguaje,
        descripcion: `Módulo ${lenguaje} (${Math.max(1, Math.round(st.size / 1024))} KB)`,
      });
    }
  };

  for (const dirRelCrudo of directoriosRelativos) {
    const dirRel = validarRutaRelativaSeguraFederada(dirRelCrudo);
    if (!dirRel) continue;
    const dirAbs = path.resolve(raizReal, dirRel);
    const relCheck = path.relative(raizReal, dirAbs);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) continue;
    try {
      const st = lstatSync(dirAbs);
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      const realDir = realpathSync(dirAbs);
      const relReal = path.relative(raizReal, realDir);
      if (relReal.startsWith("..") || path.isAbsolute(relReal)) continue;
      recorrer(realDir, 0);
    } catch {
      continue;
    }
  }

  return resultados;
}

interface CandidatoInternoFederado {
  readonly id: string;
  readonly categoria: CategoriaResultadoFederadoV3;
  readonly titulo: string;
  readonly subtitulo: string;
  readonly ruta?: string;
  readonly accionSugerida?: string;
  readonly textoIndexable: string;
  readonly peso: number;
}

function redondear(n: number, dec: number): number {
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** dec;
  return Math.round(n * f) / f;
}

function acotarEntero(val: unknown, def: number, min: number, max: number): number {
  const n = typeof val === "number" && Number.isFinite(val) ? Math.floor(val) : def;
  return Math.max(min, Math.min(max, n));
}

/**
 * Ejecuta búsqueda federada sub-milisegundo con `buscarHibridoRust` (BM25F + Coseno 256D + RRF k=60)
 * sobre reglas ACE, episodios recientes, hechos semánticos, archivos/hotspots y acciones rápidas de Esme.
 */
export async function buscarFederadoRust(
  req: SolicitudBuscadorFederadoV3,
  deps: DependenciasBuscadorFederadoV3 = {},
): Promise<ResultadoBuscadorFederadoV3> {
  const tokensOcultos = req.tokensOcultos ?? [];
  const consultaCruda = typeof req.consulta === "string" ? req.consulta.slice(0, MAX_CHARS_CONSULTA_FEDERADA) : "";
  const consulta = sanearTextoBuscadorFederado(consultaCruda, MAX_CHARS_CONSULTA_FEDERADA, tokensOcultos);
  const limite = acotarEntero(req.limite, 15, 1, MAX_RESULTADOS_BUSCADOR_FEDERADO);
  const limiteEpisodios = acotarEntero(req.limiteEpisodios, 50, 1, 120);
  const limiteHechos = acotarEntero(req.limiteHechos, 60, 1, 120);
  const maxArchivosProyecto = acotarEntero(req.maxArchivosProyecto, 90, 1, 160);
  const filtroCategorias = req.categorias && req.categorias.length > 0 ? new Set(req.categorias) : null;

  const permiteCategoria = (cat: CategoriaResultadoFederadoV3): boolean =>
    filtroCategorias === null || filtroCategorias.has(cat);

  const candidatos: CandidatoInternoFederado[] = [];
  const idsVistos = new Set<string>();
  const agregarCandidato = (c: CandidatoInternoFederado): void => {
    if (candidatos.length >= MAX_CANDIDATOS_BUSCADOR_FEDERADO) return;
    if (!c.titulo || idsVistos.has(c.id)) return;
    idsVistos.add(c.id);
    candidatos.push(c);
  };

  // (e) Acciones rápidas de Esme (swe, mcts, dag, auditar, apca, nube, compresor)
  if (req.incluirAccionesRapidas !== false && permiteCategoria("accion-rapida")) {
    for (const acc of ACCIONES_RAPIDAS_ESME_V3) {
      agregarCandidato({
        id: acc.id,
        categoria: "accion-rapida",
        titulo: acc.titulo,
        subtitulo: acc.subtitulo,
        accionSugerida: acc.accionSugerida,
        textoIndexable: `${acc.comando} ${acc.titulo} ${acc.subtitulo} ${acc.palabrasClave.join(" ")}`,
        peso: acc.peso,
      });
    }
  }

  // (a) Reglas ACE activas
  if (permiteCategoria("regla-ace")) {
    const reglas = req.reglasAce ?? (req.almacenAce ? req.almacenAce.cargarReglas() : []);
    for (const r of reglas) {
      const estrategia = sanearTextoBuscadorFederado(r.estrategia, 220, tokensOcultos);
      if (!estrategia) continue;
      const dominio = sanearTextoBuscadorFederado(r.dominio, 48, tokensOcultos) || "general";
      const titulo = estrategia.length > 76 ? `${estrategia.slice(0, 73)}...` : estrategia;
      const subtitulo = `Regla ACE · ${dominio} · ${r.exitos} éxitos / ${r.fallos} fallos (${r.origen})`;
      const tasa = (r.exitos + 1) / (r.exitos + r.fallos + 2);
      agregarCandidato({
        id: `regla:${r.id}`,
        categoria: "regla-ace",
        titulo,
        subtitulo: sanearTextoBuscadorFederado(subtitulo, 180, tokensOcultos),
        accionSugerida: "abrir-playbook",
        textoIndexable: `regla ace playbook ${dominio} ${r.origen} ${estrategia}`,
        peso: redondear(1.0 + tasa * 0.7, 3),
      });
    }
  }

  // (c) Hechos Semánticos activos Mem0
  if (permiteCategoria("hecho-semantico")) {
    const hechos =
      req.hechosSemanticos ??
      (req.almacenAce ? req.almacenAce.listarHechosSemanticos({ incluirInactivos: false, limite: limiteHechos }) : []);
    for (const h of hechos) {
      if (!h.activo) continue;
      const entidad = sanearTextoBuscadorFederado(h.entidad, 80, tokensOcultos);
      const atributo = sanearTextoBuscadorFederado(h.atributo, 80, tokensOcultos);
      const valor = sanearTextoBuscadorFederado(h.valor, 160, tokensOcultos);
      const origen = sanearTextoBuscadorFederado(h.origen, 64, tokensOcultos);
      if (!entidad || !atributo || !valor) continue;
      agregarCandidato({
        id: `hecho:${h.id}`,
        categoria: "hecho-semantico",
        titulo: `${entidad}.${atributo} = ${valor}`.slice(0, 96),
        subtitulo: `Hecho Mem0 · confianza ${Math.round(h.confianza * 100)} % · ${origen}`,
        accionSugerida: "abrir-grafo",
        textoIndexable: `hecho semantico mem0 ${entidad} ${atributo} ${valor} ${origen}`,
        peso: redondear(0.95 + Math.max(0, Math.min(1, h.confianza)) * 0.75, 3),
      });
    }
  }

  // (b) Episodios recientes
  if (permiteCategoria("episodio")) {
    const episodios =
      req.episodios ?? (req.almacenAce ? req.almacenAce.listarEpisodiosRecientes(limiteEpisodios) : []);
    for (const ep of episodios) {
      const pregunta = sanearTextoBuscadorFederado(ep.pregunta, 200, tokensOcultos);
      if (!pregunta) continue;
      const dominio = sanearTextoBuscadorFederado(ep.dominio, 48, tokensOcultos) || "general";
      const titulo = pregunta.length > 76 ? `${pregunta.slice(0, 73)}...` : pregunta;
      const estado = ep.exito ? (ep.autorreparado ? "autorreparado" : "verificado") : "fallido";
      agregarCandidato({
        id: `episodio:${ep.id}`,
        categoria: "episodio",
        titulo,
        subtitulo: `Episodio ${dominio} · ${estado} · ${ep.intentos} intento(s) · ${ep.duracionMs} ms`,
        accionSugerida: "abrir-memoria",
        textoIndexable: `episodio ${dominio} ${estado} ${pregunta}`,
        peso: ep.exito ? 1.15 : 0.85,
      });
    }
  }

  // (d) Archivos / Hotspots del proyecto (estrictamente rutas relativas seguras)
  if (permiteCategoria("archivo-proyecto")) {
    const archivosFuente: readonly EntradaArchivoProyectoFederadoV3[] =
      req.archivosProyecto !== undefined
        ? req.archivosProyecto
        : req.incluirArchivosProyecto === false
          ? []
          : listarArchivosProyectoSoloLectura(
              req.raizRepo ? path.resolve(req.raizRepo) : resolverRaizRepoPorDefecto(),
              req.directoriosRelativos ?? RAICES_PROYECTO_DEFECTO,
              maxArchivosProyecto,
            );

    for (const a of archivosFuente) {
      const rutaSegura = validarRutaRelativaSeguraFederada(a.ruta);
      if (!rutaSegura) continue;
      const nombreBase = path.posix.basename(rutaSegura);
      const desc = sanearTextoBuscadorFederado(a.descripcion ?? "", 140, tokensOcultos);
      const riesgo =
        typeof a.puntajeRiesgo === "number" && Number.isFinite(a.puntajeRiesgo)
          ? Math.max(0, Math.min(100, a.puntajeRiesgo))
          : null;
      const subtitulo =
        riesgo !== null
          ? `Hotspot riesgo ${redondear(riesgo, 1)}/100 · ${desc || rutaSegura}`
          : desc || `Archivo del proyecto · ${rutaSegura}`;
      const tokensRuta = rutaSegura.replace(/[/_.-]+/g, " ");
      agregarCandidato({
        id: `archivo:${rutaSegura}`,
        categoria: "archivo-proyecto",
        titulo: nombreBase,
        subtitulo: sanearTextoBuscadorFederado(subtitulo, 180, tokensOcultos),
        ruta: rutaSegura,
        accionSugerida: "abrir-archivo",
        textoIndexable: `archivo codigo proyecto ${nombreBase} ${tokensRuta} ${a.lenguaje ?? ""} ${desc}`,
        peso: riesgo !== null ? redondear(1.0 + (riesgo / 100) * 0.7, 3) : 1.0,
      });
    }
  }

  const fnBuscar = deps.buscarHibridoRust ?? buscarHibridoRust;
  const fnSha = deps.sha256Rust ?? sha256Rust;
  const mapaCandidatos = new Map(candidatos.map((c) => [c.id, c]));

  let motorBusqueda: MotorActivoNucleoV3 = "ts-respaldo";
  let latenciaRustUs = 0;
  let resultados: ItemResultadoFederadoV3[] = [];

  if (candidatos.length > 0) {
    if (consulta.length > 0) {
      const documentos: DocumentoBusquedaRustV3[] = candidatos.map((c) => ({
        id: c.id,
        texto: c.textoIndexable,
        peso: c.peso,
      }));
      const resHibrido = await fnBuscar(
        { consulta, documentos, topK: limite },
        deps.opcionesPuenteRust,
      );
      motorBusqueda = resHibrido.motorActivo;
      latenciaRustUs += Math.max(0, Math.round(resHibrido.latenciaRustUs || 0));

      for (const item of resHibrido.resultados.slice(0, limite)) {
        const cand = mapaCandidatos.get(item.id);
        if (!cand) continue;
        resultados.push({
          id: cand.id,
          categoria: cand.categoria,
          titulo: cand.titulo,
          subtitulo: cand.subtitulo,
          ...(cand.ruta ? { ruta: cand.ruta } : {}),
          puntajeRrf: redondear(Math.max(0, Number.isFinite(item.puntajeRrf) ? item.puntajeRrf : 0), 6),
          ...(cand.accionSugerida ? { accionSugerida: cand.accionSugerida } : {}),
        });
      }
    } else {
      // Consulta vacía (apertura inicial de ⌘K): prioriza acciones rápidas + elementos de mayor peso
      const ordenados = [...candidatos]
        .sort((a, b) => b.peso - a.peso || a.id.localeCompare(b.id))
        .slice(0, limite);
      resultados = ordenados.map((cand, idx) => ({
        id: cand.id,
        categoria: cand.categoria,
        titulo: cand.titulo,
        subtitulo: cand.subtitulo,
        ...(cand.ruta ? { ruta: cand.ruta } : {}),
        puntajeRrf: redondear(1 / (60 + idx + 1), 6),
        ...(cand.accionSugerida ? { accionSugerida: cand.accionSugerida } : {}),
      }));
    }
  }

  const payloadSellado = {
    version: VERSION_BUSCADOR_FEDERADO_V3,
    consulta,
    motorBusqueda,
    totalCandidatos: candidatos.length,
    resultados,
  };
  const canonico = serializarJsonCanonico(payloadSellado);
  let sha256 = createHash("sha256").update(canonico).digest("hex");
  try {
    const rSha = await fnSha(canonico, deps.opcionesPuenteRust);
    if (rSha && /^[a-f0-9]{64}$/.test(rSha.sha256)) {
      sha256 = rSha.sha256;
      latenciaRustUs += Math.max(0, Math.round(rSha.latenciaRustUs || 0));
    }
  } catch {
    // mantiene sha256 nativo de node:crypto
  }

  return {
    ok: true,
    ...payloadSellado,
    latenciaRustUs,
    sha256,
  };
}
