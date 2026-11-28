// Descubrimiento y configuración segura del motor Gemini CLI oficial en modo ACP (`gemini --acp`).
// Garantiza:
//  - nunca lee ni toca credenciales de la persona (la sesión vive en `~/.gemini`, montada dentro de la caja de Esme);
//  - la detección solo ejecuta `<gemini> --help` con entorno mínimo para comprobar si el binario admite `--acp`;
//  - los nombres de modelo pasan validación estricta para evitar inyección de flags en argv.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { chmod, lstat, mkdtemp, open, realpath, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { Aprobador, ColaRumbo, Politica, Sesion } from "../../contratos/index.js";
import type { ModoPermisos } from "../../politica/politica-real.js";
import { REGLAS_POR_DEFECTO, type ReglaPrefijo } from "../../politica/reglas.js";
import { buscarEjecutable, instalacionDe, type Lanzador } from "../aislar-motor.js";
import { entornoDeMotor } from "../entorno-motor.js";
import type { ActualizacionSesionHija, CapacidadesSesionAcp } from "./tipos.js";
import type { DependenciasAcp } from "./turno.js";

export const PROVEEDOR_GEMINI_CLI = "gemini-cli";
export const MODELOS_GEMINI_CLI = ["gemini-2.5-pro", "gemini-2.5-flash"] as const;

const MODELO_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;

export function validarModeloGemini(modelo: string): string {
  if (typeof modelo !== "string" || !MODELO_SEGURO.test(modelo) || modelo.startsWith("-") || modelo.includes("..")) {
    throw new Error(`nombre de modelo Gemini no válido: ${String(modelo)}`);
  }
  return modelo;
}

function escaparToml(valor: string): string {
  return valor
    .replace(/[\0\r\n]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"');
}

function validarRutaPolitica(rutaPolitica: string): string {
  if (
    typeof rutaPolitica !== "string" ||
    !rutaPolitica.trim() ||
    !path.isAbsolute(rutaPolitica) ||
    rutaPolitica.startsWith("-") ||
    /[\0\r\n]/.test(rutaPolitica) ||
    rutaPolitica.split(/[\\/]/).includes("..")
  ) {
    throw new Error(`ruta de política Gemini inválida: ${String(rutaPolitica)}`);
  }
  return rutaPolitica;
}

export type OpcionesPoliticaGemini = {
  readonly modo?: ModoPermisos;
  readonly red?: boolean;
  readonly reglas?: readonly ReglaPrefijo[];
  /** Carpeta base temporal para escribir el archivo `--policy` (por defecto `os.tmpdir()`). */
  readonly dirBase?: string;
};

export type ArchivoPoliticaGemini = {
  readonly ruta: string;
  readonly directorio: string;
  readonly contenido: string;
  readonly huellaSha256: string;
  limpiar(): Promise<void>;
};

/**
 * Genera el contenido TOML declarativo del Policy Engine de Gemini CLI (`--policy`), derivado de
 * las reglas de `politica-real` (`REGLAS_POR_DEFECTO` + reglas de usuario + bloqueo de secretos).
 */
export function generarTextoPoliticaGemini(o: OpcionesPoliticaGemini = {}): string {
  const modo = o.modo ?? "auto-en-aislamiento";
  const red = o.red === true;
  const todas: readonly ReglaPrefijo[] = [...(o.reglas ?? []), ...REGLAS_POR_DEFECTO];
  const lineas: string[] = [
    "# Política declarativa generada por Esme (derivada de politica-real.ts) para `gemini --acp --policy`",
    "",
  ];

  // 1. Bloqueo absoluto de rutas de secretos (prioridad 450)
  const patronesSecretos = ["\\.ssh", "\\.gnupg", "\\.aws", "\\.netrc", "\\.claude", "mente_v2", "\\.env(?:\\.|\\b)"];
  for (const patron of patronesSecretos) {
    lineas.push(
      "[[rule]]",
      'toolName = "*"',
      `argsPattern = "${escaparToml(patron)}"`,
      'decision = "deny"',
      "priority = 450",
      'deny_message = "Esme bloquea acceso a rutas de secretos o memoria protegida."',
      "",
    );
  }

  // 2. Reglas por prefijo de comando (denegar > preguntar > permitir)
  const vistos = new Set<string>();
  for (const r of todas) {
    if (r.prefijo.length === 0) continue;
    const cmdPrefix = r.prefijo.join(" ").trim();
    if (!cmdPrefix || /[\0\r\n]/.test(cmdPrefix)) continue;
    const clave = `${r.accion}:${cmdPrefix}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);

    if (r.accion === "denegar") {
      lineas.push(
        "[[rule]]",
        'toolName = "run_shell_command"',
        `commandPrefix = "${escaparToml(cmdPrefix)}"`,
        'decision = "deny"',
        "priority = 400",
        `deny_message = "${escaparToml(r.motivo ?? `Orden denegada por política Esme: ${cmdPrefix}`)}"`,
        "",
      );
    } else if (r.accion === "preguntar") {
      const decision = r.red && red && modo !== "preguntar-siempre" ? "allow" : "ask_user";
      lineas.push(
        "[[rule]]",
        'toolName = "run_shell_command"',
        `commandPrefix = "${escaparToml(cmdPrefix)}"`,
        `decision = "${decision}"`,
        "priority = 300",
        "",
      );
    } else if (r.accion === "permitir" && modo !== "preguntar-siempre" && !r.salvo) {
      // Las reglas con cláusula `salvo` (como `find -exec` o `sort -o`) quedan sujetas a la política en vivo de Esme.
      lineas.push(
        "[[rule]]",
        'toolName = "run_shell_command"',
        `commandPrefix = "${escaparToml(cmdPrefix)}"`,
        'decision = "allow"',
        "priority = 200",
        "",
      );
    }
  }

  if (modo === "preguntar-siempre") {
    lineas.push(
      "[[rule]]",
      'toolName = "run_shell_command"',
      'decision = "ask_user"',
      "priority = 150",
      "",
    );
  }

  return lineas.join("\n");
}

/**
 * Escribe un archivo temporal `--policy` en un subdirectorio privado `0700` bajo `/tmp` (o `dirBase`),
 * con permisos estrictos `0600` (`O_CREAT | O_EXCL | O_NOFOLLOW`) y función `limpiar()` idempotente.
 */
export async function crearArchivoPoliticaGemini(o: OpcionesPoliticaGemini = {}): Promise<ArchivoPoliticaGemini> {
  const baseRaw = o.dirBase ?? tmpdir();
  const baseReal = await realpath(baseRaw);
  const stBase = await lstat(baseReal);
  if (!stBase.isDirectory()) {
    throw new Error(`dirBase de política Gemini no es un directorio: ${baseRaw}`);
  }
  const directorio = await mkdtemp(path.join(baseReal, "esme-gemini-policy-"));
  await chmod(directorio, 0o700);
  const ruta = path.join(directorio, "esme-policy.toml");
  const contenido = generarTextoPoliticaGemini(o);
  const flags = fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const fh = await open(ruta, flags, 0o600);
  try {
    await fh.writeFile(contenido, "utf8");
    await fh.chmod(0o600);
  } finally {
    await fh.close();
  }
  const huellaSha256 = createHash("sha256").update(contenido, "utf8").digest("hex");
  let limpiado = false;
  return {
    ruta,
    directorio,
    contenido,
    huellaSha256,
    async limpiar(): Promise<void> {
      if (limpiado) return;
      limpiado = true;
      await rm(directorio, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

/** Argumentos de lanzamiento de Gemini CLI en modo ACP (`--acp`, no el obsoleto `--experimental-acp`). */
export function argumentosGeminiAcp(
  modelo?: string,
  opciones?: { readonly rutaPolitica?: string },
): string[] {
  const args = ["--acp"];
  if (modelo !== undefined) {
    args.push("--model", validarModeloGemini(modelo));
  }
  if (opciones?.rutaPolitica !== undefined) {
    args.push("--policy", validarRutaPolitica(opciones.rutaPolitica));
  }
  return args;
}

export type ResultadoDeteccionGeminiAcp = {
  readonly disponible: boolean;
  readonly ejecutable?: string;
  readonly soportaAcp: boolean;
  readonly motivo: string;
};

export type OpcionesDeteccionGeminiAcp = {
  readonly ejecutable?: string;
  readonly entorno?: NodeJS.ProcessEnv;
  /** Ejecutor inyectable para pruebas deterministas sin lanzar procesos reales. */
  readonly ejecutar?: (cmd: string, args: readonly string[]) => Promise<{ readonly ok: boolean; readonly salida: string }>;
};

const ejecutarAyuda = (cmd: string, args: readonly string[], env: NodeJS.ProcessEnv): Promise<{ ok: boolean; salida: string }> =>
  new Promise((res) => {
    execFile(cmd, [...args], { timeout: 10_000, encoding: "utf8", env, maxBuffer: 2_000_000 }, (err, so, se) => {
      res({ ok: !err, salida: `${so ?? ""}\n${se ?? ""}`.trim() });
    });
  });

/**
 * Comprueba de forma segura (`gemini --help`, sin tocar credenciales ni red) si Gemini CLI está instalado
 * y admite el modo oficial `--acp`.
 */
export async function detectarGeminiAcp(o: OpcionesDeteccionGeminiAcp = {}): Promise<ResultadoDeteccionGeminiAcp> {
  const origen = o.entorno ?? process.env;
  const exe = o.ejecutable ?? buscarEjecutable("gemini", origen.PATH ?? "");
  if (!exe) {
    return { disponible: false, soportaAcp: false, motivo: "no se encontró el ejecutable `gemini` en PATH" };
  }
  const envMinimo: NodeJS.ProcessEnv = {
    PATH: origen.PATH ?? "",
    HOME: origen.HOME ?? homedir(),
    LANG: origen.LANG ?? "C.UTF-8",
    NO_COLOR: "1",
  };
  const r = o.ejecutar ? await o.ejecutar(exe, ["--help"]) : await ejecutarAyuda(exe, ["--help"], envMinimo);
  if (!r.ok && !r.salida) {
    return { disponible: false, ejecutable: exe, soportaAcp: false, motivo: "no se pudo ejecutar `gemini --help`" };
  }
  const soportaAcp = /(?:^|\s)--acp(?:\s|$)/m.test(r.salida);
  if (!soportaAcp) {
    return {
      disponible: false,
      ejecutable: exe,
      soportaAcp: false,
      motivo: "el binario `gemini` encontrado no declara soporte para `--acp`",
    };
  }
  return {
    disponible: true,
    ejecutable: exe,
    soportaAcp: true,
    motivo: "Gemini CLI disponible con soporte oficial `--acp`",
  };
}

export type OpcionesDependenciasGeminiAcp = {
  readonly ejecutable: string;
  readonly modelo?: string;
  readonly sesion: Sesion;
  readonly carpeta: string;
  readonly politica: Politica;
  readonly aprobador?: Aprobador;
  readonly plazoAprobacionMs?: number;
  readonly lanzador: Lanzador;
  readonly entornoOrigen?: NodeJS.ProcessEnv;
  readonly sistema?: string;
  readonly rumbo?: ColaRumbo;
  /** Archivo `--policy` ya preparado (se monta en solo lectura en bwrap y se limpia en `alFinalizar`). */
  readonly politicaTemporal?: ArchivoPoliticaGemini;
  /** Ruta explícita a un archivo `--policy` declarativo. */
  readonly rutaPolitica?: string;
  readonly sesionOrigenFork?: string;
  readonly exigirFork?: boolean;
  readonly cerrarSesionAlTerminar?: boolean;
  readonly alActualizacionHija?: (evento: ActualizacionSesionHija) => void;
  readonly alCapacidades?: (caps: CapacidadesSesionAcp, sessionId: string) => void;
};

/** Construye las dependencias de `ejecutarTurnoAcp` para invocar Gemini CLI oficial aislado con su carpeta de estado `~/.gemini` y `--policy`. */
export function dependenciasGeminiAcp(o: OpcionesDependenciasGeminiAcp): DependenciasAcp {
  const origen = o.entornoOrigen ?? process.env;
  const home = origen.HOME ?? homedir();
  const nodo = buscarEjecutable("node", origen.PATH ?? "");
  const inst = [instalacionDe(o.ejecutable), ...(nodo ? [instalacionDe(nodo)] : [])];
  const { entorno } = entornoDeMotor(origen, { home });
  entorno.PATH = [...new Set([...inst.flatMap((i) => i.binarios), "/usr/local/bin", "/usr/bin", "/bin"])].join(path.delimiter);
  const rutaPolitica = o.politicaTemporal?.ruta ?? o.rutaPolitica;
  const modeloValidado = o.modelo !== undefined ? validarModeloGemini(o.modelo) : undefined;
  const lecturaExtra = rutaPolitica ? [rutaPolitica] : [];
  return {
    argv: [o.ejecutable, ...argumentosGeminiAcp(undefined, rutaPolitica ? { rutaPolitica } : undefined)],
    nombre: "Gemini",
    ...(modeloValidado ? { modelo: modeloValidado } : {}),
    sesion: o.sesion,
    carpeta: o.carpeta,
    politica: o.politica,
    ...(o.aprobador ? { aprobador: o.aprobador } : {}),
    ...(o.plazoAprobacionMs !== undefined ? { plazoAprobacionMs: o.plazoAprobacionMs } : {}),
    lanzador: o.lanzador,
    entorno,
    lectura: [...inst.flatMap((i) => i.lectura), ...lecturaExtra],
    estado: [path.join(home, ".gemini")],
    ...(o.sistema ? { sistema: o.sistema } : {}),
    ...(o.rumbo ? { rumbo: o.rumbo } : {}),
    ...(o.sesionOrigenFork ? { sesionOrigenFork: o.sesionOrigenFork } : {}),
    ...(o.exigirFork !== undefined ? { exigirFork: o.exigirFork } : {}),
    ...(o.cerrarSesionAlTerminar !== undefined ? { cerrarSesionAlTerminar: o.cerrarSesionAlTerminar } : {}),
    ...(o.alActualizacionHija ? { alActualizacionHija: o.alActualizacionHija } : {}),
    ...(o.alCapacidades ? { alCapacidades: o.alCapacidades } : {}),
    ...(o.politicaTemporal ? { alFinalizar: () => o.politicaTemporal!.limpiar() } : {}),
  };
}

/**
 * Genera el archivo declarativo `--policy` (`0600`, derivado de `politica-real`) y construye las dependencias ACP de Gemini CLI
 * con limpieza automática garantizada al finalizar el turno.
 */
export async function prepararDependenciasGeminiAcp(
  o: Omit<OpcionesDependenciasGeminiAcp, "politicaTemporal" | "rutaPolitica"> & {
    readonly opcionesPolitica?: OpcionesPoliticaGemini;
  },
): Promise<{ readonly dependencias: DependenciasAcp; readonly politicaTemporal: ArchivoPoliticaGemini }> {
  // Validar modelo ANTES de crear archivos temporales (evita fugas de directorios huérfanos)
  if (o.modelo !== undefined) validarModeloGemini(o.modelo);
  const modo = "modo" in o.politica ? (o.politica as { modo?: ModoPermisos }).modo : undefined;
  const politicaTemporal = await crearArchivoPoliticaGemini({
    ...(modo ? { modo } : {}),
    ...(o.opcionesPolitica ?? {}),
  });
  try {
    const dependencias = dependenciasGeminiAcp({ ...o, politicaTemporal });
    return { dependencias, politicaTemporal };
  } catch (err) {
    await politicaTemporal.limpiar();
    throw err;
  }
}
