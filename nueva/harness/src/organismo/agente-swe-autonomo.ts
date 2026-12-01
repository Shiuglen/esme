// Ronda 29 (v3.29.0) — Agente SWE Autónomo Multiarchivo (0 GPU local · Rust + Sandbox Políglota).
// Pipeline verificable de punta a punta:
//  (a) Ingesta segura multiarchivo (`archivos[]` o `directorioProyecto` solo-lectura) con guardias
//      anti-symlink, anti-traversal (`..`) y bloqueo duro de `.git`, `.env`, `mente_v2`, `mem.db`, `rea` y `.ssh`.
//      JAMÁS muta el original: materializa siempre en copia efímera `mkdtempSync` (`0700`) borrada en `finally`.
//  (b) Mapea dependencias, ciclos, hotspots y radio de impacto transitivo con `analizarGrafoCodigoRust`.
//  (c) Ejecuta la suite de verificación ANTES en el Sandbox Políglota (Python 3 confinado / QuickJS-WASM)
//      para reproducir el fallo real antes de parchear.
//  (d) Genera parches multiarchivo candidatos (síntesis determinista AST/traceback o nube HTTPS whitelisted
//      opcional — NUNCA GPU local), los valida con `aplicarYVerificarParcheRust` (fail-closed si `seguro===false`),
//      evalúa la suite DESPUÉS en sandbox, rankea con `evaluarMctsParetoRust`, cura una regla delta en `playbookAce`,
//      compila el artefacto interactivo per-nonce `explorador-swe-diff` y sella `manifiestoSha256`.

import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  invocarModeloCompatible,
  sanearSalidaSinSecretos,
  validarEndpointModeloCompatible,
  type DependenciasModeloCompatibleV3,
  type RespuestaModeloCompatibleV3,
  type SolicitudModeloCompatibleV3,
} from "./adaptador-openai-local.js";
import {
  compilarArtefactoInteractivoSeguro,
  type ArtefactoInteractivoCompiladoV3,
  type EntradaExploradorSweDiffV3,
} from "./compilador-artefacto-vivo.js";
import {
  ejecutarEnSandboxPoliglota,
  type PruebaPoliglotaV3,
  type ResultadoEjecucionPoliglotaV3,
} from "./ejecutor-poliglota-sandbox.js";
import {
  obtenerPlaybookAceGlobal,
  type GestorPlaybookAceV3,
  type ResultadoCurarDeltaAceV3,
} from "./playbook-ace-vivo.js";
import {
  analizarGrafoCodigoRust,
  aplicarYVerificarParcheRust,
  auditarCodigoRust,
  evaluarMctsParetoRust,
  sha256Rust,
  type ArchivoParcheEntradaRustV3,
  type ArchivoParcheVerificadoRustV3,
  type AristaGrafoCodigoRustV3,
  type HallazgoAuditoriaRustV3,
  type HotspotCodigoRustV3,
  type ModoConexionNucleoV3,
  type MotorActivoNucleoV3,
  type NodoMctsEntradaRustV3,
  type OpcionesPuenteRustV3,
} from "./puente-nucleo-rust.js";

export const VERSION_AGENTE_SWE_V3 = "3.29.0" as const;
export const MAX_ARCHIVOS_SWE = 24;
export const MAX_BYTES_ARCHIVO_SWE = 64 * 1024;
export const MAX_CHARS_OBJETIVO_SWE = 4_000;

export type LenguajeSweV3 = "python" | "javascript";

export interface ArchivoProyectoSweV3 {
  readonly ruta: string;
  readonly contenido: string;
}

export interface ParcheCandidatoPersonalizadoSweV3 {
  readonly etiqueta: string;
  readonly estrategia: string;
  readonly cambios: readonly ArchivoProyectoSweV3[];
}

export interface SolicitudAgenteSweAutonomoV3 {
  readonly objetivo: string;
  readonly lenguaje?: LenguajeSweV3;
  readonly archivos?: readonly ArchivoProyectoSweV3[];
  readonly directorioProyecto?: string;
  readonly entrada?: string;
  readonly pruebas?: readonly PruebaPoliglotaV3[];
  readonly parchesCandidatosPersonalizados?: readonly ParcheCandidatoPersonalizadoSweV3[];
  readonly permitirNube?: boolean;
  readonly endpointNube?: string;
  readonly modeloNube?: string;
  readonly apiKeyNube?: string;
  readonly timeoutMs?: number;
  readonly compilarArtefacto?: boolean;
}

export interface DependenciasAgenteSweAutonomoV3 {
  readonly playbookAce?: GestorPlaybookAceV3;
  readonly opcionesRust?: OpcionesPuenteRustV3;
  readonly fetchImpl?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly invocarModelo?: (
    req: SolicitudModeloCompatibleV3,
    deps?: DependenciasModeloCompatibleV3,
  ) => Promise<RespuestaModeloCompatibleV3>;
  readonly tokenOculto?: string;
  readonly ahora?: () => Date;
}

export interface ResultadoVerificacionSuiteSweV3 {
  readonly ok: boolean;
  readonly motorSandbox: string;
  readonly pruebasPasadas: number;
  readonly pruebasTotales: number;
  readonly duracionMs: number;
  readonly error?: string;
  readonly stderr?: string;
  readonly stdout?: string;
  readonly detallesFallos: readonly string[];
}

export interface CandidatoParcheSweV3 {
  readonly id: string;
  readonly etiqueta: string;
  readonly estrategia: string;
  readonly seguro: boolean;
  readonly pruebasPasadas: number;
  readonly pruebasTotales: number;
  readonly ucb1: number;
  readonly fitnessPareto: number;
  readonly enFronteraPareto: boolean;
  readonly ganador: boolean;
  readonly totalAgregadas: number;
  readonly totalEliminadas: number;
  readonly archivosModificados: readonly string[];
  readonly hallazgosSeguridad: readonly HallazgoAuditoriaRustV3[];
  readonly manifiestoSha256: string;
  readonly duracionMs: number;
}

export interface ParcheGanadorSweV3 {
  readonly id: string;
  readonly estrategia: string;
  readonly seguro: boolean;
  readonly totalAgregadas: number;
  readonly totalEliminadas: number;
  readonly archivos: readonly ArchivoParcheVerificadoRustV3[];
  readonly archivosResultantes: Readonly<Record<string, string>>;
  readonly manifiestoSha256: string;
}

export interface ResultadoAgenteSweAutonomoV3 {
  readonly ok: boolean;
  readonly version: typeof VERSION_AGENTE_SWE_V3;
  readonly sinGpuLocal: true;
  readonly objetivo: string;
  readonly lenguaje: LenguajeSweV3;
  readonly motorRust: MotorActivoNucleoV3;
  readonly modoConexionRust: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
  readonly copiaEfimeraAislada: true;
  readonly grafoDependencias: {
    readonly archivosAnalizados: number;
    readonly aristas: readonly AristaGrafoCodigoRustV3[];
    readonly ciclos: readonly (readonly string[])[];
    readonly hotspots: readonly HotspotCodigoRustV3[];
    readonly impacto: Readonly<Record<string, readonly string[]>>;
    readonly sha256: string;
  };
  readonly verificacionAntes: ResultadoVerificacionSuiteSweV3;
  readonly verificacionDespues: ResultadoVerificacionSuiteSweV3;
  readonly candidatosEvaluados: readonly CandidatoParcheSweV3[];
  readonly parcheGanador: ParcheGanadorSweV3 | null;
  readonly hallazgosSeguridad: readonly HallazgoAuditoriaRustV3[];
  readonly deltaAceCurado: ResultadoCurarDeltaAceV3 | null;
  readonly artefactoInteractivo: ArtefactoInteractivoCompiladoV3 | null;
  readonly respuestaMarkdown: string;
  readonly duracionTotalMs: number;
  readonly manifiestoSha256: string;
}

const SEGMENTOS_BLOQUEADOS_SWE = new Set([
  ".git",
  ".env",
  ".ssh",
  "mente_v2",
  "mem.db",
  "rea",
  "node_modules",
  "target",
]);

const EXTENSIONES_CODIGO_DIRECTORIO = new Set([".py", ".js", ".mjs"]);

function canonico(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  const obj = v as Record<string, unknown>;
  const claves = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${claves.map((k) => `${JSON.stringify(k)}:${canonico(obj[k])}`).join(",")}}`;
}

function sanearRutaParaReporte(ruta: string): string {
  const home = os.homedir();
  let s = String(ruta ?? "");
  if (home && (s === home || s.startsWith(`${home}${path.sep}`))) {
    s = `~${s.slice(home.length)}`;
  }
  return s.replace(/(?:\/home|\/Users)\/[^/\s"'<>]+/g, "~");
}

export function validarRutaRelativaSwe(
  rutaCruda: string,
): { readonly ok: true; readonly rutaNormalizada: string } | { readonly ok: false; readonly motivo: string } {
  if (typeof rutaCruda !== "string" || rutaCruda.trim().length === 0) {
    return { ok: false, motivo: "Ruta de archivo vacía." };
  }
  const cruda = rutaCruda.trim();
  if (cruda.length > 200 || /[\x00-\x1f\x7f\\]/.test(cruda)) {
    return { ok: false, motivo: "Ruta bloqueada por longitud o caracteres prohibidos." };
  }
  if (cruda.startsWith("/") || cruda.startsWith("~")) {
    return { ok: false, motivo: "Rutas absolutas o con '~' prohibidas en el proyecto SWE." };
  }
  const segmentos = cruda.split("/");
  for (const seg of segmentos) {
    if (!seg || seg === "." || seg === "..") {
      return { ok: false, motivo: `Recorrido de ruta bloqueado ('${seg || "/"}').` };
    }
    const lower = seg.toLowerCase();
    if (SEGMENTOS_BLOQUEADOS_SWE.has(lower) || lower.startsWith(".env.")) {
      return { ok: false, motivo: `Ruta sensible protegida por política fail-closed ('${seg}').` };
    }
    if (!/^[A-Za-z0-9._-]+$/.test(seg)) {
      return { ok: false, motivo: `Segmento de ruta con caracteres no seguros ('${seg}').` };
    }
  }
  return { ok: true, rutaNormalizada: segmentos.join("/") };
}

function esDirectorioProtegidoHost(dirReal: string): string | null {
  const norm = path.resolve(dirReal);
  const bloqueadosRaiz = ["/", "/etc", "/proc", "/sys", "/root", "/boot", "/dev"];
  for (const b of bloqueadosRaiz) {
    if (norm === b || (b !== "/" && norm.startsWith(`${b}${path.sep}`))) {
      return `Directorio de sistema protegido ('${b}').`;
    }
  }
  const normPosixLower = norm.split(path.sep).join("/").toLowerCase();
  if (
    normPosixLower.includes("/.config/esme/mente") ||
    normPosixLower.includes("/nueva/marca") ||
    normPosixLower.includes("/nueva/propuesta") ||
    normPosixLower.includes("/nueva/mapa") ||
    normPosixLower.includes("/nueva/movil")
  ) {
    return "Directorio protegido del sistema o de marca bloqueado por política fail-closed.";
  }
  const partes = norm.split(path.sep).map((p) => p.toLowerCase());
  for (const seg of partes) {
    if (seg === ".git" || seg === ".ssh" || seg === ".env" || seg === "mente_v2" || seg === "rea") {
      return `Directorio sensible protegido ('${seg}').`;
    }
  }
  return null;
}

function leerProyectoDesdeDirectorioSeguro(
  dirProyecto: string,
):
  | { readonly ok: true; readonly archivos: readonly ArchivoProyectoSweV3[] }
  | { readonly ok: false; readonly hallazgo: HallazgoAuditoriaRustV3 } {
  if (!dirProyecto || typeof dirProyecto !== "string" || /[\x00-\x1f\x7f]/.test(dirProyecto)) {
    return {
      ok: false,
      hallazgo: {
        severidad: "critica",
        regla: "directorio-invalido-swe",
        detalle: "Directorio de proyecto vacío o con caracteres prohibidos.",
      },
    };
  }

  const resuelto = path.resolve(dirProyecto);
  const proteccionPrev = esDirectorioProtegidoHost(resuelto);
  if (proteccionPrev) {
    return {
      ok: false,
      hallazgo: {
        severidad: "critica",
        regla: "ruta-prohibida-swe",
        detalle: proteccionPrev,
      },
    };
  }

  // Verificar symlinks en el propio directorio y ancestros inmediatos
  let realBase: string;
  try {
    const st = lstatSync(resuelto);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      return {
        ok: false,
        hallazgo: {
          severidad: "critica",
          regla: "symlink-bloqueado-swe",
          detalle: "El directorio de proyecto es un symlink o no es un directorio regular.",
        },
      };
    }
    realBase = realpathSync(resuelto);
  } catch {
    return {
      ok: false,
      hallazgo: {
        severidad: "alta",
        regla: "directorio-inaccesible-swe",
        detalle: "No se pudo leer el directorio de proyecto indicado.",
      },
    };
  }

  const proteccionReal = esDirectorioProtegidoHost(realBase);
  if (proteccionReal) {
    return {
      ok: false,
      hallazgo: {
        severidad: "critica",
        regla: "ruta-prohibida-swe",
        detalle: proteccionReal,
      },
    };
  }

  const archivos: ArchivoProyectoSweV3[] = [];
  const recorrer = (dirActual: string, prefijoRel: string, prof: number): void => {
    if (prof > 3 || archivos.length >= MAX_ARCHIVOS_SWE) return;
    let entradas: string[];
    try {
      entradas = readdirSync(dirActual).sort();
    } catch {
      return;
    }
    for (const nombre of entradas) {
      if (archivos.length >= MAX_ARCHIVOS_SWE) break;
      const lower = nombre.toLowerCase();
      if (SEGMENTOS_BLOQUEADOS_SWE.has(lower) || lower.startsWith(".env")) continue;
      const abs = path.join(dirActual, nombre);
      let st;
      try {
        st = lstatSync(abs);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) continue;
      const rel = prefijoRel ? `${prefijoRel}/${nombre}` : nombre;
      if (st.isDirectory()) {
        recorrer(abs, rel, prof + 1);
      } else if (st.isFile()) {
        const ext = path.extname(nombre).toLowerCase();
        if (!EXTENSIONES_CODIGO_DIRECTORIO.has(ext)) continue;
        if (st.size > MAX_BYTES_ARCHIVO_SWE) continue;
        const valRel = validarRutaRelativaSwe(rel);
        if (!valRel.ok) continue;
        try {
          const realArch = realpathSync(abs);
          if (!realArch.startsWith(`${realBase}${path.sep}`)) continue;
          const contenido = readFileSync(realArch, "utf8");
          archivos.push({ ruta: valRel.rutaNormalizada, contenido });
        } catch {
          // ignorar archivo ilegible
        }
      }
    }
  };

  recorrer(realBase, "", 0);
  if (archivos.length === 0) {
    return {
      ok: false,
      hallazgo: {
        severidad: "media",
        regla: "proyecto-vacio-swe",
        detalle: "No se encontraron archivos Python/JS seguros dentro del directorio de proyecto.",
      },
    };
  }
  return { ok: true, archivos };
}

function construirProyectoPorDefectoSwe(lenguaje: LenguajeSweV3): {
  readonly archivos: readonly ArchivoProyectoSweV3[];
  readonly entrada: string;
  readonly pruebas: readonly PruebaPoliglotaV3[];
} {
  if (lenguaje === "javascript") {
    return {
      entrada: "main.js",
      archivos: [
        {
          ruta: "metricas.js",
          contenido: [
            "export function margenNeto(ingresos, costos) {",
            "  return ((ingresos - costos) / ingresos) * 100;",
            "}",
            "",
            "export function promedioSeries(valores) {",
            "  return valores.reduce((a, b) => a + b, 0) / valores.length;",
            "}",
          ].join("\n"),
        },
        {
          ruta: "main.js",
          contenido: [
            'import { margenNeto, promedioSeries } from "./metricas.js";',
            "",
            "export function resumenEjecutivo(ingresos, costos, series) {",
            "  return {",
            "    margenPct: Number(margenNeto(ingresos, costos).toFixed(2)),",
            "    promedio: Number(promedioSeries(series).toFixed(2)),",
            "  };",
            "}",
          ].join("\n"),
        },
      ],
      pruebas: [
        {
          nombre: "caso-normal",
          codigo:
            "const r = mod.resumenEjecutivo(1000, 600, [10, 20, 30]); assertEqual(r.margenPct, 40); assertEqual(r.promedio, 20);",
        },
        {
          nombre: "ingresos-cero",
          codigo: "const r = mod.resumenEjecutivo(0, 100, [10, 20]); assertEqual(r.margenPct, 0);",
        },
        {
          nombre: "serie-vacia",
          codigo: "const r = mod.resumenEjecutivo(500, 250, []); assertEqual(r.promedio, 0);",
        },
        {
          nombre: "serie-con-nulos",
          codigo: "const r = mod.resumenEjecutivo(500, 250, [10, null, 30]); assertEqual(r.promedio, 20);",
        },
      ],
    };
  }

  return {
    entrada: "main.py",
    archivos: [
      {
        ruta: "finanzas.py",
        contenido: [
          "def margen_neto(ingresos, costos):",
          "    return round(((ingresos - costos) / ingresos) * 100.0, 2)",
          "",
          "def promedio_series(valores):",
          "    return round(sum(valores) / len(valores), 2)",
        ].join("\n"),
      },
      {
        ruta: "main.py",
        contenido: [
          "from finanzas import margen_neto, promedio_series",
          "",
          "def resumen_ejecutivo(ingresos, costos, series):",
          "    return {",
          "        'margen_pct': margen_neto(ingresos, costos),",
          "        'promedio': promedio_series(series),",
          "    }",
        ].join("\n"),
      },
    ],
    pruebas: [
      {
        nombre: "caso-normal",
        codigo: "resumen_ejecutivo(1000, 600, [10, 20, 30]) == {'margen_pct': 40.0, 'promedio': 20.0}",
      },
      {
        nombre: "ingresos-cero",
        codigo: "resumen_ejecutivo(0, 100, [10, 20])['margen_pct'] == 0.0",
      },
      {
        nombre: "serie-vacia",
        codigo: "resumen_ejecutivo(500, 250, [])['promedio'] == 0.0",
      },
      {
        nombre: "serie-con-none",
        codigo: "resumen_ejecutivo(500, 250, [10, None, 30])['promedio'] == 20.0",
      },
    ],
  };
}

function materializarEnDirectorioEfimero(
  dirBaseEfimero: string,
  archivos: Readonly<Record<string, string>>,
): void {
  const realBase = realpathSync(dirBaseEfimero);
  for (const [rutaRel, contenido] of Object.entries(archivos)) {
    const val = validarRutaRelativaSwe(rutaRel);
    if (!val.ok) {
      throw new Error(`Ruta inválida al materializar copia efímera: ${val.motivo}`);
    }
    const destino = path.resolve(realBase, val.rutaNormalizada);
    if (!destino.startsWith(`${realBase}${path.sep}`)) {
      throw new Error("Escape de directorio efímero bloqueado.");
    }
    mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 });
    writeFileSync(destino, contenido, { encoding: "utf8", mode: 0o600 });
  }
}

function resumirVerificacionSandbox(res: ResultadoEjecucionPoliglotaV3): ResultadoVerificacionSuiteSweV3 {
  const detallesFallos = res.resultadosPruebas
    .filter((p) => !p.paso)
    .map((p) => `${p.nombre}: ${p.detalle}`);
  return {
    ok: res.ok && (res.pruebasCorridas === 0 || res.pruebasPasadas === res.pruebasCorridas),
    motorSandbox: res.motor,
    pruebasPasadas: res.pruebasPasadas,
    pruebasTotales: res.pruebasCorridas,
    duracionMs: res.duracionMs,
    ...(res.error ? { error: res.error } : {}),
    ...(res.stderr ? { stderr: res.stderr.slice(0, 1000) } : {}),
    ...(res.stdout ? { stdout: res.stdout.slice(0, 1000) } : {}),
    detallesFallos,
  };
}

// ============================================================================
// SÍNTESIS MULTIARCHIVO DE PARCHES (PYTHON 3 Y JAVASCRIPT ESM)
// ============================================================================

function parchearArchivoPython(
  contenido: string,
  diagnostico: string,
  modo: "quirurgico" | "defensivo" | "minimalista",
): string {
  let out = contenido;

  // 1. Proteger `def fn(valores): return ... sum(valores) / len(valores)` contra [] y None
  out = out.replace(
    /^([ \t]*)def\s+([A-Za-z_]\w*)\s*\(\s*([A-Za-z_]\w*)\s*\)\s*:\s*\n\1[ \t]+return\s+(?:round\(\s*)?sum\(\s*\3\s*\)\s*\/{1,2}\s*len\(\s*\3\s*\)(?:\s*,\s*(\d+)\s*\))?[ \t]*$/gm,
    (_m, ind: string, fn: string, arg: string, dec?: string) => {
      const redondeo = dec ? `round(total / conteo, ${dec})` : "round(total / conteo, 4)";
      if (modo === "defensivo") {
        return [
          `${ind}def ${fn}(${arg}):`,
          `${ind}    if not ${arg}:`,
          `${ind}        return 0.0`,
          `${ind}    total = 0.0`,
          `${ind}    conteo = 0`,
          `${ind}    for _v in ${arg}:`,
          `${ind}        if isinstance(_v, (int, float)) and not isinstance(_v, bool):`,
          `${ind}            total += float(_v)`,
          `${ind}            conteo += 1`,
          `${ind}    return ${redondeo} if conteo > 0 else 0.0`,
        ].join("\n");
      }
      const expr = dec
        ? `round(sum(_limpios) / len(_limpios), ${dec})`
        : "sum(_limpios) / len(_limpios)";
      return [
        `${ind}def ${fn}(${arg}):`,
        `${ind}    if not ${arg}:`,
        `${ind}        return 0.0`,
        `${ind}    _limpios = [float(_v) for _v in ${arg} if isinstance(_v, (int, float)) and not isinstance(_v, bool)]`,
        `${ind}    return ${expr} if len(_limpios) > 0 else 0.0`,
      ].join("\n");
    },
  );

  // 2. Proteger cocientes `return round(((a - b) / den) * 100.0, 2)` o `return expr / den`
  out = out
    .split(/\r?\n/)
    .map((linea) => {
      if (/\bif\b.*\belse\b/.test(linea)) return linea;
      const mRound =
        /^(\s*return\s+round\(\s*)(.+?)\s*\/\s*([A-Za-z_][\w.]*)(\s*(?:\*\s*[\d.]+)?\s*\)\s*(?:\*\s*[\d.]+)?\s*,\s*\d+\s*\))\s*$/.exec(
          linea,
        );
      if (mRound?.[1] && mRound[2] && mRound[3] && mRound[4]) {
        return `${mRound[1]}${mRound[2]} / ${mRound[3]}${mRound[4]} if (${mRound[3]}) != 0 else 0.0`;
      }
      const mSimple =
        /^(\s*return\s+)(.+?)\s*\/\s*(len\([^)]+\)|[A-Za-z_][\w.]*)(\s*(?:\*\s*[\d.]+)?)\s*$/.exec(
          linea,
        );
      if (mSimple?.[1] && mSimple[2] && mSimple[3]) {
        return `${mSimple[1]}((${mSimple[2]}) / (${mSimple[3]})${mSimple[4] ?? ""} if (${mSimple[3]}) != 0 else 0.0)`;
      }
      return linea;
    })
    .join("\n");

  // 3. Reemplazar `//` truncado si falla aserción de precisión
  if (/comprobaciones|AssertionError|Evaluó/i.test(diagnostico) && /\/\//.test(out)) {
    out = out.replace(/\/\//g, "/");
  }

  // 4. Proteger KeyError / IndexError si figura en el diagnóstico
  const mKey = /KeyError:\s*['"]([^'"]+)['"]/.exec(diagnostico);
  if (mKey?.[1]) {
    const k = mKey[1];
    const kEsc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(
      new RegExp(`\\b([A-Za-z_]\\w*)\\[['"]${kEsc}['"]\\]`, "g"),
      (_m, obj: string) => `${obj}.get(${JSON.stringify(k)}, 0)`,
    );
  }
  if (/IndexError/i.test(diagnostico)) {
    out = out.replace(
      /\b([A-Za-z_]\w*)\[\s*(0|-1|\d+)\s*\]/g,
      "($1[$2] if len($1) > abs($2) or ($2 == -1 and len($1) > 0) else None)",
    );
  }

  // 5. En modo defensivo sobre archivo llamador (`main.py`), añadir guarda ligera de entradas nulas si aplica
  if (modo === "defensivo" && out === contenido && /\bdef\s+resumen_ejecutivo\b/.test(out)) {
    out = out.replace(
      /def resumen_ejecutivo\(ingresos, costos, series\):/,
      [
        "def resumen_ejecutivo(ingresos, costos, series):",
        "    ingresos = 0.0 if ingresos is None else ingresos",
        "    costos = 0.0 if costos is None else costos",
      ].join("\n"),
    );
  }

  return out;
}

function parchearArchivoJavascript(
  contenido: string,
  _diagnostico: string,
  modo: "quirurgico" | "defensivo" | "minimalista",
): string {
  let out = contenido;

  // 1. Proteger funciones de promedio con reduce / length contra null, [], NaN
  out = out.replace(
    /export\s+function\s+([A-Za-z_]\w*)\s*\(\s*([A-Za-z_]\w*)\s*\)\s*\{\s*\n\s*return\s+\2\.reduce\([^;]+\)\s*\/\s*\2\.length\s*;\s*\n\s*\}/g,
    (_m, fn: string, arg: string) => {
      if (modo === "defensivo") {
        return [
          `export function ${fn}(${arg}) {`,
          `  if (!Array.isArray(${arg}) || ${arg}.length === 0) return 0;`,
          "  let suma = 0;",
          "  let validos = 0;",
          `  for (let i = 0; i < ${arg}.length; i++) {`,
          `    const v = ${arg}[i];`,
          "    if (typeof v === 'number' && Number.isFinite(v)) { suma += v; validos++; }",
          "  }",
          "  return validos > 0 ? suma / validos : 0;",
          "}",
        ].join("\n");
      }
      return [
        `export function ${fn}(${arg}) {`,
        `  if (!Array.isArray(${arg})) return 0;`,
        `  const limpios = ${arg}.filter((v) => typeof v === 'number' && Number.isFinite(v));`,
        "  return limpios.length > 0 ? limpios.reduce((a, b) => a + b, 0) / limpios.length : 0;",
        "}",
      ].join("\n");
    },
  );

  // 2. Proteger cocientes `return ((a - b) / den) * 100;` o `return expr / den;` contra den === 0
  out = out
    .split(/\r?\n/)
    .map((linea) => {
      if (/\?.*:/.test(linea)) return linea;
      const mDiv =
        /^(\s*return\s+)(.+?)\s*\/\s*([A-Za-z_][\w.]*)(\s*(?:\)\s*\*\s*[\d.]+)?)\s*;\s*$/.exec(linea);
      if (mDiv?.[1] && mDiv[2] && mDiv[3]) {
        return `${mDiv[1]}(${mDiv[3]} === 0 || !Number.isFinite(${mDiv[3]})) ? 0 : (${mDiv[2]} / ${mDiv[3]}${mDiv[4] ?? ""});`;
      }
      return linea;
    })
    .join("\n");

  // 3. En modo defensivo sobre archivo llamador (`main.js`), proteger `toFixed` si un valor no es finito
  if (modo === "defensivo" && out === contenido && /\btoFixed\(/.test(out)) {
    out = out.replace(
      /Number\(([^;]+?)\.toFixed\((\d+)\)\)/g,
      "((_v) => (Number.isFinite(_v) ? Number(_v.toFixed($2)) : 0))($1)",
    );
  }

  return out;
}

function construirParchesCandidatosDeterministicos(params: {
  readonly archivosOriginales: Readonly<Record<string, string>>;
  readonly lenguaje: LenguajeSweV3;
  readonly diagnosticoAntes: string;
  readonly hotspots: readonly HotspotCodigoRustV3[];
  readonly impacto: Readonly<Record<string, readonly string[]>>;
}): readonly {
  readonly etiqueta: string;
  readonly estrategia: string;
  readonly mapaParcheado: Readonly<Record<string, string>>;
  readonly archivosCambiados: readonly ArchivoParcheEntradaRustV3[];
}[] {
  const { archivosOriginales, lenguaje, diagnosticoAntes, hotspots } = params;
  const rutasOrdenadas = [
    ...new Set([...hotspots.map((h) => h.ruta), ...Object.keys(archivosOriginales)]),
  ].filter((r) => r in archivosOriginales);

  const aplicarModo = (
    modo: "quirurgico" | "defensivo" | "minimalista",
    etiqueta: string,
    estrategia: string,
  ) => {
    const mapaNuevo: Record<string, string> = { ...archivosOriginales };
    const cambiados: ArchivoParcheEntradaRustV3[] = [];
    for (const ruta of rutasOrdenadas) {
      const orig = archivosOriginales[ruta] ?? "";
      const parcheado =
        lenguaje === "python"
          ? parchearArchivoPython(orig, diagnosticoAntes, modo)
          : parchearArchivoJavascript(orig, diagnosticoAntes, modo);
      if (parcheado !== orig) {
        mapaNuevo[ruta] = parcheado;
        cambiados.push({ ruta, contenidoOriginal: orig, contenidoNuevo: parcheado });
      }
    }
    return { etiqueta, estrategia, mapaParcheado: mapaNuevo, archivosCambiados: cambiados };
  };

  const candDef = aplicarModo(
    "defensivo",
    "Parche Defensivo Multiarchivo + Bordes",
    "Endurece módulos raíz y dependientes en el radio de impacto contra divisores cero, nulos y NaN.",
  );
  const candQuir = aplicarModo(
    "quirurgico",
    "Parche Quirúrgico por Traceback",
    "Corrige directamente las expresiones fallidas reportadas por la suite ANTES.",
  );
  const candMin = aplicarModo(
    "minimalista",
    "Parche Minimalista Verificado",
    "Aplica el diff más compacto capaz de pasar el 100 % de las pruebas.",
  );

  // Deduplicar candidatos idénticos preservando al menos 2 candidatos si existen cambios
  const resultado: {
    readonly etiqueta: string;
    readonly estrategia: string;
    readonly mapaParcheado: Readonly<Record<string, string>>;
    readonly archivosCambiados: readonly ArchivoParcheEntradaRustV3[];
  }[] = [];
  const firmas = new Set<string>();
  for (const c of [candDef, candQuir, candMin]) {
    if (c.archivosCambiados.length === 0) continue;
    const firma = JSON.stringify(c.archivosCambiados.map((a) => [a.ruta, a.contenidoNuevo]));
    if (!firmas.has(firma)) {
      firmas.add(firma);
      resultado.push(c);
    }
  }
  return resultado;
}

function extraerCambiosMultiarchivoDeRespuestaNube(
  texto: string,
  archivosOriginales: Readonly<Record<string, string>>,
): readonly ArchivoParcheEntradaRustV3[] {
  const cambios: ArchivoParcheEntradaRustV3[] = [];
  const re = /```(?:python|py|javascript|js|mjs)?[^\n]*\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto)) !== null) {
    const cuerpo = m[1] ?? "";
    const primeraLinea = cuerpo.split(/\r?\n/)[0] ?? "";
    const mRuta = /^(?:#|\/\/)\s*archivo\s*:\s*([^\s]+)\s*$/i.exec(primeraLinea.trim());
    if (mRuta?.[1]) {
      const ruta = mRuta[1].trim();
      const val = validarRutaRelativaSwe(ruta);
      if (val.ok && val.rutaNormalizada in archivosOriginales) {
        const nuevo = cuerpo.split(/\r?\n/).slice(1).join("\n").trim();
        const orig = archivosOriginales[val.rutaNormalizada]!;
        if (nuevo && nuevo !== orig) {
          cambios.push({
            ruta: val.rutaNormalizada,
            contenidoOriginal: orig,
            contenidoNuevo: nuevo,
          });
        }
      }
    }
  }
  return cambios;
}

// ============================================================================
// ORQUESTADOR PRINCIPAL: `ejecutarAgenteSweAutonomo`
// ============================================================================

export async function ejecutarAgenteSweAutonomo(
  req: SolicitudAgenteSweAutonomoV3,
  deps: DependenciasAgenteSweAutonomoV3 = {},
): Promise<ResultadoAgenteSweAutonomoV3> {
  const ahoraDate = deps.ahora ?? (() => new Date());
  const t0 = ahoraDate().getTime();
  const env = deps.env ?? process.env;
  const playbook = deps.playbookAce ?? obtenerPlaybookAceGlobal();
  const invocarLlm = deps.invocarModelo ?? invocarModeloCompatible;
  const secretosOcultos: (string | undefined)[] = [
    deps.tokenOculto,
    req.apiKeyNube,
    env.OPENAI_API_KEY,
    env.DEEPSEEK_API_KEY,
    env.OPENROUTER_API_KEY,
    env.ANTHROPIC_API_KEY,
    env.GEMINI_API_KEY,
  ];

  const objetivoLimpio = sanearSalidaSinSecretos(
    String(req.objetivo ?? "").slice(0, MAX_CHARS_OBJETIVO_SWE),
    secretosOcultos,
  );
  const lenguaje: LenguajeSweV3 =
    req.lenguaje === "javascript"
      ? "javascript"
      : req.lenguaje === "python"
        ? "python"
        : /\b(javascript|quickjs|wasm|esm|\.js\b)/i.test(objetivoLimpio)
          ? "javascript"
          : "python";
  const timeoutSeguroMs =
    typeof req.timeoutMs === "number" && Number.isFinite(req.timeoutMs)
      ? Math.max(250, Math.min(2500, Math.floor(req.timeoutMs)))
      : 1500;

  let motorRust: MotorActivoNucleoV3 = "ts-respaldo";
  let modoConexionRust: ModoConexionNucleoV3 = "ts-respaldo";
  let latenciaRustAcumUs = 0;

  const construirFalloCerrado = async (
    hallazgos: readonly HallazgoAuditoriaRustV3[],
    motivo: string,
  ): Promise<ResultadoAgenteSweAutonomoV3> => {
    const sello = await sha256Rust(
      canonico({
        version: VERSION_AGENTE_SWE_V3,
        ok: false,
        objetivo: objetivoLimpio,
        hallazgos: hallazgos.map((h) => h.regla),
      }),
      deps.opcionesRust,
    );
    latenciaRustAcumUs += sello.latenciaRustUs;
    motorRust = sello.motorActivo;
    modoConexionRust = sello.modoConexion;
    const vacia: ResultadoVerificacionSuiteSweV3 = {
      ok: false,
      motorSandbox: "bloqueado-fail-closed",
      pruebasPasadas: 0,
      pruebasTotales: 0,
      duracionMs: 0,
      error: motivo,
      detallesFallos: [motivo],
    };
    return {
      ok: false,
      version: VERSION_AGENTE_SWE_V3,
      sinGpuLocal: true,
      objetivo: objetivoLimpio,
      lenguaje,
      motorRust,
      modoConexionRust,
      latenciaRustUs: latenciaRustAcumUs,
      copiaEfimeraAislada: true,
      grafoDependencias: {
        archivosAnalizados: 0,
        aristas: [],
        ciclos: [],
        hotspots: [],
        impacto: {},
        sha256: sello.sha256,
      },
      verificacionAntes: vacia,
      verificacionDespues: vacia,
      candidatosEvaluados: [],
      parcheGanador: null,
      hallazgosSeguridad: hallazgos,
      deltaAceCurado: null,
      artefactoInteractivo: null,
      respuestaMarkdown: sanearSalidaSinSecretos(
        `### Agente SWE Autónomo bloqueado fail-closed\n${motivo}`,
        secretosOcultos,
      ),
      duracionTotalMs: Math.max(1, ahoraDate().getTime() - t0),
      manifiestoSha256: sello.sha256,
    };
  };

  if (!objetivoLimpio) {
    return construirFalloCerrado(
      [{ severidad: "media", regla: "objetivo-vacio-swe", detalle: "Falta el objetivo de ingeniería." }],
      "Solicitud rechazada fail-closed: `objetivo` vacío.",
    );
  }

  // (a) Ingesta segura multiarchivo sin tocar originales
  let archivosProyecto: ArchivoProyectoSweV3[] = [];
  let entradaProyecto = req.entrada?.trim() || "";
  let pruebasProyecto: readonly PruebaPoliglotaV3[] = Array.isArray(req.pruebas)
    ? req.pruebas
        .filter(
          (p): p is PruebaPoliglotaV3 =>
            Boolean(p && typeof p.nombre === "string" && typeof p.codigo === "string" && p.nombre.trim() && p.codigo.trim()),
        )
        .slice(0, 16)
    : [];

  if (Array.isArray(req.archivos) && req.archivos.length > 0) {
    const hallazgosRuta: HallazgoAuditoriaRustV3[] = [];
    for (const a of req.archivos.slice(0, MAX_ARCHIVOS_SWE)) {
      if (!a || typeof a.ruta !== "string" || typeof a.contenido !== "string") {
        hallazgosRuta.push({
          severidad: "alta",
          regla: "archivo-malformado-swe",
          detalle: "Elemento de `archivos` malformado.",
        });
        continue;
      }
      const val = validarRutaRelativaSwe(a.ruta);
      if (!val.ok) {
        hallazgosRuta.push({
          severidad: "critica",
          regla: "ruta-prohibida-swe",
          detalle: `${val.motivo} (${sanearRutaParaReporte(a.ruta)})`,
        });
        continue;
      }
      archivosProyecto.push({
        ruta: val.rutaNormalizada,
        contenido: a.contenido.slice(0, MAX_BYTES_ARCHIVO_SWE),
      });
    }
    if (hallazgosRuta.length > 0) {
      return construirFalloCerrado(
        hallazgosRuta,
        `Proyecto rechazado por política de rutas fail-closed: ${hallazgosRuta.map((h) => h.regla).join(", ")}.`,
      );
    }
  } else if (req.directorioProyecto) {
    const lectura = leerProyectoDesdeDirectorioSeguro(req.directorioProyecto);
    if (!lectura.ok) {
      return construirFalloCerrado([lectura.hallazgo], lectura.hallazgo.detalle);
    }
    archivosProyecto = [...lectura.archivos];
  } else {
    const porDefecto = construirProyectoPorDefectoSwe(lenguaje);
    archivosProyecto = [...porDefecto.archivos];
    if (!entradaProyecto) entradaProyecto = porDefecto.entrada;
    if (pruebasProyecto.length === 0) pruebasProyecto = porDefecto.pruebas;
  }

  const mapaOriginal: Record<string, string> = {};
  for (const a of archivosProyecto) {
    mapaOriginal[a.ruta] = a.contenido;
  }

  const extEsperada = lenguaje === "python" ? ".py" : ".js";
  if (!entradaProyecto || !(entradaProyecto in mapaOriginal)) {
    entradaProyecto =
      archivosProyecto.find((a) => path.basename(a.ruta) === `main${extEsperada}`)?.ruta ??
      archivosProyecto.find((a) => a.ruta.endsWith(extEsperada))?.ruta ??
      archivosProyecto[0]!.ruta;
  }
  if (pruebasProyecto.length === 0) {
    pruebasProyecto =
      lenguaje === "python"
        ? [{ nombre: "ejecucion-limpia", codigo: "True" }]
        : [{ nombre: "ejecucion-limpia", codigo: "assert(true);" }];
  }

  // Pre-auditoría de seguridad del código base (jamás intentar parchear payloads hostiles)
  const hallazgosBase: HallazgoAuditoriaRustV3[] = [];
  for (const a of archivosProyecto) {
    const audit = await auditarCodigoRust({ codigo: a.contenido, lenguaje }, deps.opcionesRust);
    motorRust = audit.motorActivo;
    modoConexionRust = audit.modoConexion;
    latenciaRustAcumUs += audit.latenciaRustUs;
    if (!audit.seguro) {
      for (const h of audit.hallazgos) {
        hallazgosBase.push({
          severidad: h.severidad,
          regla: h.regla,
          detalle: `${a.ruta}: ${h.detalle}`,
        });
      }
    }
  }
  if (hallazgosBase.length > 0) {
    return construirFalloCerrado(
      hallazgosBase,
      `Código base bloqueado fail-closed por auditoría estática: ${hallazgosBase.map((h) => h.regla).join(", ")}.`,
    );
  }

  // Materializar copia efímera aislada `mkdtempSync` y garantizar borrado en `finally`
  const dirEfimero = mkdtempSync(path.join(os.tmpdir(), "esme-swe-efimero-"));
  chmodSync(dirEfimero, 0o700);

  try {
    const dirBaseCopia = path.join(dirEfimero, "base");
    mkdirSync(dirBaseCopia, { recursive: true, mode: 0o700 });
    materializarEnDirectorioEfimero(dirBaseCopia, mapaOriginal);

    // (b) Mapeo de dependencias y radio de impacto con Rust (`analizarGrafoCodigoRust`)
    const grafo = await analizarGrafoCodigoRust(
      { archivos: archivosProyecto },
      deps.opcionesRust,
    );
    motorRust = grafo.motorActivo;
    modoConexionRust = grafo.modoConexion;
    latenciaRustAcumUs += grafo.latenciaRustUs;

    // (c) Verificación ANTES en Sandbox Políglota (reproduce el fallo real)
    const resAntesRaw = await ejecutarEnSandboxPoliglota({
      lenguaje,
      archivos: mapaOriginal,
      entrada: entradaProyecto,
      pruebas: pruebasProyecto,
      timeoutMs: timeoutSeguroMs,
    });
    const verificacionAntes = resumirVerificacionSandbox(resAntesRaw);

    if (resAntesRaw.motivoBloqueo === "seguridad") {
      return await construirFalloCerrado(
        [
          {
            severidad: "critica",
            regla: "sandbox-seguridad-antes",
            detalle: resAntesRaw.error ?? "Ejecución bloqueada por caja aislada.",
          },
        ],
        `Bloqueo de seguridad en verificación ANTES: ${resAntesRaw.error ?? "acción prohibida"}.`,
      );
    }

    const diagnosticoAntes = [
      verificacionAntes.error ?? "",
      verificacionAntes.stderr ?? "",
      ...verificacionAntes.detallesFallos,
    ]
      .filter(Boolean)
      .join(" | ");

    // (d) Generación de candidatos multiarchivo (personalizados, nube HTTPS opcional 0 GPU local, o síntesis determinista)
    const propuestasCrudas: {
      readonly etiqueta: string;
      readonly estrategia: string;
      readonly mapaParcheado: Readonly<Record<string, string>>;
      readonly archivosCambiados: readonly ArchivoParcheEntradaRustV3[];
      readonly costeUsd: number;
    }[] = [];

    if (Array.isArray(req.parchesCandidatosPersonalizados) && req.parchesCandidatosPersonalizados.length > 0) {
      for (const custom of req.parchesCandidatosPersonalizados.slice(0, 6)) {
        if (!custom || !Array.isArray(custom.cambios) || custom.cambios.length === 0) continue;
        const mapaNuevo: Record<string, string> = { ...mapaOriginal };
        const cambiados: ArchivoParcheEntradaRustV3[] = [];
        for (const c of custom.cambios) {
          if (!c || typeof c.ruta !== "string" || typeof c.contenido !== "string") continue;
          const orig = mapaOriginal[c.ruta] ?? "";
          cambiados.push({
            ruta: c.ruta,
            contenidoOriginal: orig,
            contenidoNuevo: c.contenido.slice(0, MAX_BYTES_ARCHIVO_SWE),
          });
          if (validarRutaRelativaSwe(c.ruta).ok) {
            mapaNuevo[c.ruta] = c.contenido.slice(0, MAX_BYTES_ARCHIVO_SWE);
          }
        }
        if (cambiados.length > 0) {
          propuestasCrudas.push({
            etiqueta: custom.etiqueta,
            estrategia: custom.estrategia,
            mapaParcheado: mapaNuevo,
            archivosCambiados: cambiados,
            costeUsd: 0,
          });
        }
      }
    }

    // Puente nube opcional (ESTRICTAMENTE HTTPS whitelisted — JAMÁS GPU local!)
    if (req.permitirNube === true && req.endpointNube) {
      const valEp = validarEndpointModeloCompatible(req.endpointNube);
      if (valEp.permitida && valEp.ambito === "nube") {
        const respNube = await invocarLlm(
          {
            endpoint: valEp.urlNormalizada,
            modelo: req.modeloNube || "deepseek-chat",
            apiKey: req.apiKeyNube,
            sistema:
              "Eres un agente SWE multiarchivo. Devuelve bloques de código cercados iniciando cada bloque con `# archivo: <ruta>` o `// archivo: <ruta>`.",
            prompt: [
              `Objetivo: ${objetivoLimpio}`,
              `Diagnóstico fallo ANTES: ${diagnosticoAntes}`,
              ...archivosProyecto.map(
                (a) => `Archivo ${a.ruta}:\n\`\`\`${lenguaje}\n${a.contenido}\n\`\`\``,
              ),
            ].join("\n\n"),
            temperatura: 0.15,
            timeoutMs: Math.min(6000, timeoutSeguroMs * 3),
          },
          { fetchImpl: deps.fetchImpl, env },
        );
        if (respNube.ok) {
          const cambiosNube = extraerCambiosMultiarchivoDeRespuestaNube(respNube.texto, mapaOriginal);
          if (cambiosNube.length > 0) {
            const mapaNube: Record<string, string> = { ...mapaOriginal };
            for (const c of cambiosNube) mapaNube[c.ruta] = c.contenidoNuevo;
            propuestasCrudas.push({
              etiqueta: `Parche Nube (${respNube.proveedor})`,
              estrategia: `Síntesis multiarchivo HTTPS vía ${respNube.proveedor}/${respNube.modelo} (0 GPU local)`,
              mapaParcheado: mapaNube,
              archivosCambiados: cambiosNube,
              costeUsd: respNube.costeUsd,
            });
          }
        }
      }
    }

    // Síntesis determinista AST/traceback multiarchivo
    if (propuestasCrudas.length === 0) {
      const det = construirParchesCandidatosDeterministicos({
        archivosOriginales: mapaOriginal,
        lenguaje,
        diagnosticoAntes,
        hotspots: grafo.hotspots,
        impacto: grafo.impacto,
      });
      for (const d of det) {
        propuestasCrudas.push({ ...d, costeUsd: 0 });
      }
    }

    // Evaluar cada parche candidato con `aplicarYVerificarParcheRust` + Sandbox DESPUÉS en copia efímera aislada
    interface EvalCandSwe {
      readonly id: string;
      readonly etiqueta: string;
      readonly estrategia: string;
      readonly seguro: boolean;
      readonly hallazgos: readonly HallazgoAuditoriaRustV3[];
      readonly archivosVerificados: readonly ArchivoParcheVerificadoRustV3[];
      readonly archivosResultantes: Readonly<Record<string, string>>;
      readonly totalAgregadas: number;
      readonly totalEliminadas: number;
      readonly manifiestoSha256: string;
      readonly verificacion: ResultadoVerificacionSuiteSweV3;
      readonly recompensa: number;
      readonly robustez: number;
      readonly costeUsd: number;
      readonly duracionMs: number;
    }

    const evaluaciones: EvalCandSwe[] = [];
    for (let i = 0; i < propuestasCrudas.length; i++) {
      const prop = propuestasCrudas[i]!;
      const id = `swe-cand-${i + 1}`;
      const tCand = Date.now();

      const resParche = await aplicarYVerificarParcheRust(
        { archivos: prop.archivosCambiados },
        deps.opcionesRust,
      );
      motorRust = resParche.motorActivo;
      modoConexionRust = resParche.modoConexion;
      latenciaRustAcumUs += resParche.latenciaRustUs;

      // Fail-closed: parche inseguro jamás se ejecuta ni puede ganar
      if (!resParche.seguro || resParche.hallazgosSeguridad.length > 0) {
        evaluaciones.push({
          id,
          etiqueta: prop.etiqueta,
          estrategia: prop.estrategia,
          seguro: false,
          hallazgos: resParche.hallazgosSeguridad,
          archivosVerificados: resParche.archivos,
          archivosResultantes: mapaOriginal,
          totalAgregadas: resParche.totalAgregadas,
          totalEliminadas: resParche.totalEliminadas,
          manifiestoSha256: resParche.manifiestoSha256,
          verificacion: {
            ok: false,
            motorSandbox: "rechazado-auditoria-parche",
            pruebasPasadas: 0,
            pruebasTotales: pruebasProyecto.length,
            duracionMs: Math.max(1, Date.now() - tCand),
            error: `Parche rechazado fail-closed: ${resParche.hallazgosSeguridad.map((h) => h.regla).join(", ")}`,
            detallesFallos: resParche.hallazgosSeguridad.map((h) => h.detalle),
          },
          recompensa: 0,
          robustez: 0,
          costeUsd: prop.costeUsd,
          duracionMs: Math.max(1, Date.now() - tCand),
        });
        continue;
      }

      // Materializar parche seguro en subdirectorio efímero aislado del candidato
      const dirCand = path.join(dirEfimero, id);
      mkdirSync(dirCand, { recursive: true, mode: 0o700 });
      materializarEnDirectorioEfimero(dirCand, prop.mapaParcheado);

      const resSandbox = await ejecutarEnSandboxPoliglota({
        lenguaje,
        archivos: prop.mapaParcheado,
        entrada: entradaProyecto,
        pruebas: pruebasProyecto,
        timeoutMs: timeoutSeguroMs,
      });
      const verif = resumirVerificacionSandbox(resSandbox);
      const bloqueoRuntime = resSandbox.motivoBloqueo === "seguridad";
      const tasa =
        verif.pruebasTotales > 0
          ? verif.pruebasPasadas / verif.pruebasTotales
          : verif.ok
            ? 1
            : 0;
      const cambiosTexto = prop.archivosCambiados.map((a) => a.contenidoNuevo).join("\n");
      const marcasDefensivas =
        (/\b(?:isinstance|Array\.isArray|Number\.isFinite|!=\s*0|===?\s*0|if\s+not)\b/.test(cambiosTexto)
          ? 0.5
          : 0.2) +
        (/\b(?:round\(|toFixed\(|for\s+)/.test(cambiosTexto) ? 0.35 : 0.15) +
        (verif.ok ? 0.15 : 0);
      const robustez = bloqueoRuntime ? 0 : Math.min(1, Math.round(marcasDefensivas * 1000) / 1000);
      const recompensa = bloqueoRuntime
        ? 0
        : Math.round((0.8 * tasa + 0.2 * robustez) * 1000) / 1000;

      evaluaciones.push({
        id,
        etiqueta: prop.etiqueta,
        estrategia: prop.estrategia,
        seguro: !bloqueoRuntime,
        hallazgos: bloqueoRuntime
          ? [
              {
                severidad: "critica",
                regla: "bloqueo-sandbox-runtime",
                detalle: resSandbox.error ?? "Acción bloqueada por caja aislada.",
              },
            ]
          : [],
        archivosVerificados: resParche.archivos,
        archivosResultantes: prop.mapaParcheado,
        totalAgregadas: resParche.totalAgregadas,
        totalEliminadas: resParche.totalEliminadas,
        manifiestoSha256: resParche.manifiestoSha256,
        verificacion: verif,
        recompensa,
        robustez,
        costeUsd: prop.costeUsd,
        duracionMs: Math.max(1, Date.now() - tCand),
      });
    }

    // Selección MCTS UCB1 + Frontera Pareto vía Rust (`evaluarMctsParetoRust`)
    const nodosMcts: NodoMctsEntradaRustV3[] = evaluaciones.map((e) => ({
      id: e.id,
      padreId: null,
      generacion: 1,
      visitas: 1,
      recompensa: e.seguro ? e.recompensa : 0,
      robustez: e.seguro ? e.robustez : 0,
      latenciaMs: Math.max(0.1, e.duracionMs),
      costeUsd: e.costeUsd + (e.totalAgregadas + e.totalEliminadas) * 0.00001,
    }));

    const resMcts =
      nodosMcts.length > 0
        ? await evaluarMctsParetoRust({ nodos: nodosMcts, topK: 1 }, deps.opcionesRust)
        : null;
    if (resMcts) {
      motorRust = resMcts.motorActivo;
      modoConexionRust = resMcts.modoConexion;
      latenciaRustAcumUs += resMcts.latenciaRustUs;
    }

    const mapaMcts = new Map((resMcts?.ranking ?? []).map((r) => [r.id, r]));
    const setPareto = new Set(resMcts?.fronteraPareto ?? []);

    // Elegir ganador: estrictamente `seguro === true` y priorizando 100 % pruebas pasadas + Pareto
    const elegibles = evaluaciones
      .filter((e) => e.seguro)
      .sort((a, b) => {
        const passA = Number(a.verificacion.ok);
        const passB = Number(b.verificacion.ok);
        if (passA !== passB) return passB - passA;
        if (a.verificacion.pruebasPasadas !== b.verificacion.pruebasPasadas) {
          return b.verificacion.pruebasPasadas - a.verificacion.pruebasPasadas;
        }
        const fitA = mapaMcts.get(a.id)?.fitnessPareto ?? a.recompensa;
        const fitB = mapaMcts.get(b.id)?.fitnessPareto ?? b.recompensa;
        if (fitA !== fitB) return fitB - fitA;
        return a.duracionMs - b.duracionMs;
      });

    const ganadorEval = elegibles[0] ?? null;
    const okFinal = Boolean(
      (ganadorEval && ganadorEval.seguro && ganadorEval.verificacion.ok) ||
        (evaluaciones.length === 0 && verificacionAntes.ok),
    );
    const verificacionDespues = ganadorEval ? ganadorEval.verificacion : verificacionAntes;

    const todosHallazgos: HallazgoAuditoriaRustV3[] = evaluaciones.flatMap((e) => e.hallazgos);

    const candidatosEvaluados: CandidatoParcheSweV3[] = evaluaciones.map((e) => {
      const m = mapaMcts.get(e.id);
      return {
        id: e.id,
        etiqueta: e.etiqueta,
        estrategia: e.estrategia,
        seguro: e.seguro,
        pruebasPasadas: e.verificacion.pruebasPasadas,
        pruebasTotales: e.verificacion.pruebasTotales,
        ucb1: m?.ucb1 ?? 0,
        fitnessPareto: m?.fitnessPareto ?? e.recompensa,
        enFronteraPareto: setPareto.has(e.id) && e.seguro,
        ganador: Boolean(ganadorEval && ganadorEval.id === e.id && e.seguro),
        totalAgregadas: e.totalAgregadas,
        totalEliminadas: e.totalEliminadas,
        archivosModificados: e.archivosVerificados.map((a) => a.ruta),
        hallazgosSeguridad: e.hallazgos,
        manifiestoSha256: e.manifiestoSha256,
        duracionMs: e.duracionMs,
      };
    });

    const parcheGanador: ParcheGanadorSweV3 | null =
      ganadorEval && ganadorEval.seguro
        ? {
            id: ganadorEval.id,
            estrategia: ganadorEval.estrategia,
            seguro: true,
            totalAgregadas: ganadorEval.totalAgregadas,
            totalEliminadas: ganadorEval.totalEliminadas,
            archivos: ganadorEval.archivosVerificados,
            archivosResultantes: ganadorEval.archivosResultantes,
            manifiestoSha256: ganadorEval.manifiestoSha256,
          }
        : null;

    // Curar regla delta en Playbook ACE cuando el parche multiarchivo arregló la suite
    let deltaAceCurado: ResultadoCurarDeltaAceV3 | null = null;
    if (okFinal && parcheGanador) {
      const rutasMod = parcheGanador.archivos.map((a) => a.ruta).join(", ");
      deltaAceCurado = playbook.curarDeltaPlaybook({
        dominio: "codigo",
        estrategia: `SWE multiarchivo (${lenguaje}): parche verificado sobre [${rutasMod}] llevó pruebas de ${verificacionAntes.pruebasPasadas}/${verificacionAntes.pruebasTotales} a ${verificacionDespues.pruebasPasadas}/${verificacionDespues.pruebasTotales} (+${parcheGanador.totalAgregadas}/-${parcheGanador.totalEliminadas} líneas).`,
        origen: "curada-por-autorreparacion",
      });
    }

    // Sello criptográfico final con Rust SHA-256
    const selloFinal = await sha256Rust(
      canonico({
        version: VERSION_AGENTE_SWE_V3,
        ok: okFinal,
        objetivo: objetivoLimpio,
        grafoSha256: grafo.sha256,
        antes: { pasadas: verificacionAntes.pruebasPasadas, totales: verificacionAntes.pruebasTotales },
        despues: {
          pasadas: verificacionDespues.pruebasPasadas,
          totales: verificacionDespues.pruebasTotales,
        },
        parcheGanadorSha256: parcheGanador?.manifiestoSha256 ?? null,
        hallazgos: todosHallazgos.map((h) => h.regla),
      }),
      deps.opcionesRust,
    );
    latenciaRustAcumUs += selloFinal.latenciaRustUs;
    motorRust = selloFinal.motorActivo;
    modoConexionRust = selloFinal.modoConexion;

    // Compilar 5.ª plantilla interactiva `explorador-swe-diff` (compatible 100 % con per-nonce CSP!)
    let artefactoInteractivo: ArtefactoInteractivoCompiladoV3 | null = null;
    if (req.compilarArtefacto !== false) {
      const archivosDiffArtefacto = (parcheGanador?.archivos ?? []).map((a) => ({
        ruta: a.ruta,
        lenguaje,
        lineasAgregadas: a.lineasAgregadas,
        lineasEliminadas: a.lineasEliminadas,
        sha256Antes: a.sha256Antes,
        sha256Despues: a.sha256Despues,
        diffUnificado: a.diffUnificado,
        impactoDependientes: grafo.impacto[a.ruta] ?? [],
      }));
      const entradaArt: EntradaExploradorSweDiffV3 = {
        tipo: "explorador-swe-diff",
        titulo: `Parche SWE Verificado (${lenguaje})`,
        descripcion: `Comparativa ANTES (${verificacionAntes.pruebasPasadas}/${verificacionAntes.pruebasTotales}) → DESPUÉS (${verificacionDespues.pruebasPasadas}/${verificacionDespues.pruebasTotales}) en copia efímera aislada.`,
        objetivo: objetivoLimpio,
        motorRust: `${motorRust}/${modoConexionRust}`,
        latenciaRustUs: latenciaRustAcumUs,
        seguro: okFinal && todosHallazgos.filter((h) => !ganadorEval || ganadorEval.hallazgos.includes(h)).length === 0,
        manifiestoSha256: selloFinal.sha256,
        archivos:
          archivosDiffArtefacto.length > 0
            ? archivosDiffArtefacto
            : archivosProyecto.slice(0, 4).map((a) => ({
                ruta: a.ruta,
                lenguaje,
                lineasAgregadas: 0,
                lineasEliminadas: 0,
                diffUnificado: `--- a/${a.ruta}\n+++ b/${a.ruta}\n@@ -0,0 +0,0 @@\n (sin cambios aprobados)`,
                impactoDependientes: grafo.impacto[a.ruta] ?? [],
              })),
        aristasDependencia: grafo.aristas,
        pruebas: {
          antesPasadas: verificacionAntes.pruebasPasadas,
          antesTotales: verificacionAntes.pruebasTotales,
          despuesPasadas: verificacionDespues.pruebasPasadas,
          despuesTotales: verificacionDespues.pruebasTotales,
          motorSandbox: verificacionDespues.motorSandbox,
          duracionAntesMs: verificacionAntes.duracionMs,
          duracionDespuesMs: verificacionDespues.duracionMs,
        },
        hallazgosSeguridad: todosHallazgos,
        ...(deps.tokenOculto ? { tokenOculto: deps.tokenOculto } : {}),
      };
      try {
        artefactoInteractivo = compilarArtefactoInteractivoSeguro(entradaArt);
      } catch {
        artefactoInteractivo = null;
      }
    }

    const lineasMd: string[] = [
      `### Agente SWE Autónomo Multiarchivo · \`${lenguaje}\` (${motorRust} / ${modoConexionRust})`,
      `> Pruebas ANTES: **${verificacionAntes.pruebasPasadas}/${verificacionAntes.pruebasTotales}** → DESPUÉS: **${verificacionDespues.pruebasPasadas}/${verificacionDespues.pruebasTotales}** · Archivos analizados: **${grafo.archivos.length}** · Dependencias: **${grafo.aristas.length}** · 0 GPU local`,
    ];
    if (parcheGanador) {
      lineasMd.push(
        "",
        `**Parche ganador (\`${parcheGanador.id}\`):** ${parcheGanador.estrategia} (+${parcheGanador.totalAgregadas} / -${parcheGanador.totalEliminadas} líneas en ${parcheGanador.archivos.length} archivo(s)).`,
        "",
        ...parcheGanador.archivos.map(
          (a) => `\`\`\`diff\n${a.diffUnificado}\n\`\`\``,
        ),
      );
    } else {
      lineasMd.push(
        "",
        "No se aprobó ningún parche seguro que superara la suite de verificación.",
      );
    }

    return {
      ok: okFinal,
      version: VERSION_AGENTE_SWE_V3,
      sinGpuLocal: true,
      objetivo: objetivoLimpio,
      lenguaje,
      motorRust,
      modoConexionRust,
      latenciaRustUs: latenciaRustAcumUs,
      copiaEfimeraAislada: true,
      grafoDependencias: {
        archivosAnalizados: grafo.archivos.length,
        aristas: grafo.aristas,
        ciclos: grafo.ciclos,
        hotspots: grafo.hotspots,
        impacto: grafo.impacto,
        sha256: grafo.sha256,
      },
      verificacionAntes,
      verificacionDespues,
      candidatosEvaluados,
      parcheGanador,
      hallazgosSeguridad: todosHallazgos,
      deltaAceCurado,
      artefactoInteractivo,
      respuestaMarkdown: sanearSalidaSinSecretos(lineasMd.join("\n"), secretosOcultos),
      duracionTotalMs: Math.max(1, ahoraDate().getTime() - t0),
      manifiestoSha256: selloFinal.sha256,
    };
  } finally {
    // Limpieza determinista obligatoria de la copia efímera (cero residuos en tmpdir)
    rmSync(dirEfimero, { recursive: true, force: true });
  }
}
