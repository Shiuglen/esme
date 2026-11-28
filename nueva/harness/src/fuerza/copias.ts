// Las copias donde se rompe el código. Cada una es un directorio de trabajo propio: la copia del proyecto, su TMPDIR, su HOME y sus informes.
// Garantiza: nada se escribe en la carpeta real (solo se lee para copiarla); `node_modules` NO se copia ni se enlaza entero: se monta
// con un enlace por paquete y con sus cachés (`.vite`, `.vitest-cache`…) como carpetas propias de la copia, para que vitest no escriba
// en las de la carpeta real; el entorno de las pruebas no lleva claves y tiene su propio TMPDIR.
import { cp, lstat, mkdir, readdir, realpath, rm, symlink } from "node:fs/promises";
import path from "node:path";
import { entornoPermitido } from "../aislamiento/entorno.js";
import { DIRECTORIOS_DEPENDENCIAS } from "../verificacion/detectar.js";

export type CopiaDeMedicion = {
  readonly indice: number;
  /** El directorio de trabajo de la copia. */
  readonly raiz: string;
  /** La copia del proyecto (aquí se rompe y se prueba). */
  readonly proyecto: string;
  readonly tmp: string;
  readonly home: string;
};

const CACHES_PROPIAS = new Set([".vite", ".vite-temp", ".vitest-cache", ".cache", ".parcel-cache", ".turbo"]);
const NO_SE_COPIA = new Set(["node_modules", ".git"]);

async function existe(p: string): Promise<boolean> { return lstat(p).then(() => true, () => false); }

/** `node_modules` de la copia: un enlace por cada entrada de la real; las cachés, carpetas vacías y propias. */
async function montarNodeModules(real: string, destino: string): Promise<void> {
  const nm = path.join(real, "node_modules");
  const objetivo = await realpath(nm);
  await mkdir(destino, { recursive: true });
  for (const e of await readdir(objetivo)) {
    if (CACHES_PROPIAS.has(e)) await mkdir(path.join(destino, e), { recursive: true });
    else await symlink(path.join(objetivo, e), path.join(destino, e));
  }
}

export async function crearCopiaDeMedicion(carpetaReal: string, raiz: string, indice: number): Promise<CopiaDeMedicion> {
  const dir = path.join(raiz, `copia-${indice}`);
  const proyecto = path.join(dir, "proyecto");
  const tmp = path.join(dir, "tmp");
  const home = path.join(dir, "home");
  await mkdir(tmp, { recursive: true });
  await mkdir(home, { recursive: true });
  await cp(carpetaReal, proyecto, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (origen) => !NO_SE_COPIA.has(path.basename(origen)) || origen === carpetaReal,
  });
  for (const d of DIRECTORIOS_DEPENDENCIAS) {
    const real = path.join(carpetaReal, d);
    if (!(await existe(real))) continue;
    if (d === "node_modules") await montarNodeModules(carpetaReal, path.join(proyecto, d));
    else { await rm(path.join(proyecto, d), { recursive: true, force: true }); await symlink(await realpath(real), path.join(proyecto, d)); }
  }
  return { indice, raiz: dir, proyecto, tmp, home };
}

/**
 * El entorno de las pruebas: SOLO una lista blanca (PATH, idioma, usuario, terminal…, la misma que usa el aislamiento de órdenes), nunca el
 * entorno entero del proceso: así no llegan claves, sockets de agentes (SSH_AUTH_SOCK), cadenas de conexión (DATABASE_URL) ni variables de
 * otra ejecución de vitest. Tiene su propio TMPDIR. El HOME es el real salvo que se pida uno vacío de la copia (`aislarHome`): algunas
 * pruebas dependen de él, pero con un HOME real el código roto a propósito podría leer o escribir en la casa de la persona.
 */
export function entornoDeMedicion(copia: CopiaDeMedicion, extra: Readonly<Record<string, string>> = {}, aislarHome = false): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...entornoPermitido(process.env) };
  const hogar = aislarHome
    ? { HOME: copia.home, XDG_CACHE_HOME: path.join(copia.home, ".cache"), XDG_CONFIG_HOME: path.join(copia.home, ".config"), npm_config_cache: path.join(copia.home, ".npm") }
    : {};
  return {
    ...e, ...hogar,
    TMPDIR: copia.tmp,
    CI: "1", NO_COLOR: "1", FORCE_COLOR: "0", PYTHONDONTWRITEBYTECODE: "1",
    npm_config_update_notifier: "false", npm_config_audit: "false", npm_config_fund: "false",
    ...extra,
  };
}

export async function borrarDirectorio(dir: string): Promise<boolean> {
  await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined);
  return !(await existe(dir));
}
