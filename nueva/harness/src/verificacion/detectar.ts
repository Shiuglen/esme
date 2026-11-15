// Qué comprobar en una carpeta. Se lee SOLO de la carpeta REAL (el estado de antes de la tarea): la tarea no elige cómo se
// la comprueba. `.esme/verificar`, si existe, manda; si no, se deducen las comprobaciones de los ficheros conocidos.
import { lstat, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Comprobacion } from "./esquema.js";

export type PlanVerificacion = {
  readonly origenPlan: "auto" | "esme-verificar" | "ninguno";
  readonly comprobaciones: readonly Comprobacion[];
  /** Ficheros de configuración de la carpeta real que se congelan al crear la tarea (rutas relativas). */
  readonly congelados: readonly string[];
  readonly creado: number;
};

/** Carpetas de dependencias de la carpeta real que se montan en solo lectura dentro de la copia al comprobar. */
export const DIRECTORIOS_DEPENDENCIAS = ["node_modules", ".venv", "venv", "vendor"] as const;

// Ficheros de la raíz que cambian QUÉ se ejecuta o CÓMO (los de las herramientas, no solo los de las pruebas). Incluye lo que una
// herramienta lee ANTES que el fichero congelado (`GNUmakefile` y `makefile` ganan a `Makefile`; `.npmrc` y `.yarnrc` mandan sobre
// npm/yarn) y lo que suplanta a la herramienta (`pytest.py`, `sitecustomize.py`: `python3 -m pytest` pone la carpeta actual la primera).
const CONFIG_RAIZ = /^(package\.json|tsconfig(?:[.-][\w.-]*)?\.json|(?:vitest|vite|jest)\.config\.[cm]?[jt]s|\.eslintrc(?:\.[\w]+)?|eslint\.config\.[cm]?[jt]s|\.prettierrc(?:\.[\w]+)?|pyproject\.toml|pytest\.ini|\.pytest\.ini|pytest\.toml|setup\.cfg|tox\.ini|conftest\.py|noxfile\.py|pytest\.py|sitecustomize\.py|usercustomize\.py|Makefile|GNUmakefile|makefile|Cargo\.toml|rust-toolchain(?:\.toml)?|go\.mod|go\.work|\.npmrc|\.yarnrc(?:\.yml)?|\.pnpmfile\.c?js|bunfig\.toml|\.coveragerc|\.babelrc|babel\.config\.[cm]?[jt]s|\.mocharc(?:\.[\w]+)?)$/;
/** Carpetas de la raíz que son configuración entera (todo lo que haya dentro se congela o se quita). */
export const DIRECTORIOS_CONFIG = [".esme", ".cargo"] as const;
const PRUEBA = [
  /(^|\/)(tests?|__tests__|specs?)\//,
  /\.(test|spec)\.[cm]?[jt]sx?$/,
  /(^|\/)test_[^/]*\.py$/,
  /_test\.(py|go)$/,
  /(^|\/)conftest\.py$/,
];

/** ¿Es un fichero de configuración de la verificación? (de la raíz, o cualquiera de `.esme/`). */
export const esConfigVerificacion = (rel: string): boolean => (!rel.includes("/") && CONFIG_RAIZ.test(rel)) || DIRECTORIOS_CONFIG.some((d) => rel === d || rel.startsWith(`${d}/`));
export const esFicheroDePrueba = (rel: string): boolean => PRUEBA.some((r) => r.test(rel));

const LIMITE_FICHERO = 1024 * 1024;
const existe = (p: string) => stat(p).then(() => true, () => false);
const leer = (p: string) => readFile(p, "utf8").catch(() => undefined);

/**
 * Lo que de `dir` cuenta como configuración de la verificación. NUNCA sigue un enlace: un enlace en la raíz con nombre de
 * configuración, o `.esme`/`.cargo` convertidos en enlace (o en fichero), se listan ELLOS MISMOS (para quitarlos) y no se recorren;
 * dentro de esas carpetas se lista todo lo que no sea una carpeta (ficheros y enlaces) y las carpetas se recorren sin seguir enlaces.
 */
export async function listarConfig(dir: string): Promise<string[]> {
  const r: string[] = [];
  let entradas;
  try { entradas = await readdir(dir, { withFileTypes: true }); } catch { return r; }
  for (const e of entradas) if (!e.isDirectory() && CONFIG_RAIZ.test(e.name)) r.push(e.name);
  const rec = async (rel: string) => {
    if (r.length > 200) return;
    const s = await lstat(path.join(dir, rel)).catch(() => undefined);
    if (!s) return;
    if (!s.isDirectory()) { r.push(rel); return; } // un enlace o un fichero donde iría la carpeta: se lista él, no se recorre
    for (const e of await readdir(path.join(dir, rel), { withFileTypes: true }).catch(() => [])) {
      const x = `${rel}/${e.name}`;
      if (e.isDirectory()) await rec(x); else r.push(x);
    }
  };
  for (const d of DIRECTORIOS_CONFIG) await rec(d);
  return r.sort();
}


/**
 * Los ficheros de la carpeta REAL que las comprobaciones ejecutan o leen por su nombre (`node comprobar.mjs`, `sh scripts/check.sh`,
 * lo que cite `.esme/verificar`): también se congelan. Si no, una tarea podría reescribir el guion de comprobación y «pasar».
 * Solo ficheros normales de la carpeta (nunca enlaces, nada fuera, nada de dependencias), hasta 50.
 */
async function referenciados(real: string, textos: readonly string[], yaCongelados: readonly string[]): Promise<string[]> {
  const r = new Set<string>(yaCongelados);
  const nuevos: string[] = [];
  for (const t of textos) {
    for (const crudo of t.split(/[\s;&|()<>"'`=,]+/)) {
      let x = crudo.replace(/^\.\//, "");
      if (!x || x.startsWith("/") || x.startsWith("~") || x.startsWith("-") || x.startsWith("$") || /\*|\.\.|^node_modules\/|^\.git\//.test(x)) continue;
      x = x.replace(/\/+$/, "");
      if (r.has(x) || nuevos.length >= 50) continue;
      const s = await lstat(path.join(real, x)).catch(() => undefined);
      if (s?.isFile() && s.size <= LIMITE_FICHERO) { r.add(x); nuevos.push(x); }
    }
  }
  return nuevos;
}

const PLACEHOLDER_NPM = /no test specified/i;

async function gestorDe(dir: string): Promise<string> {
  if (await existe(path.join(dir, "pnpm-lock.yaml"))) return "pnpm";
  if (await existe(path.join(dir, "yarn.lock"))) return "yarn";
  if (await existe(path.join(dir, "bun.lock")) || await existe(path.join(dir, "bun.lockb"))) return "bun";
  return "npm";
}

async function hayPytest(dir: string): Promise<boolean> {
  if (await existe(path.join(dir, "pytest.ini")) || await existe(path.join(dir, "conftest.py"))) return true;
  for (const f of ["pyproject.toml", "tox.ini", "setup.cfg"]) if (/pytest/.test((await leer(path.join(dir, f))) ?? "")) return true;
  const t = await readdir(path.join(dir, "tests")).catch(() => [] as string[]);
  return t.some((x) => /^test_.*\.py$/.test(x));
}

/** `congelarGuiones`: congelar también lo que ejecutan por su nombre los scripts de package.json (`node revisar.mjs`). En el Taller no
 *  (una tarea puede escribir y arreglar sus pruebas: se avisa); al probar una pieza de «Esme crece sola», sí (la pieza nunca elige cómo
 *  se la comprueba). */
export type OpcionesPlan = { readonly congelarGuiones?: boolean };

export async function detectarPlan(real: string, op: OpcionesPlan = {}): Promise<PlanVerificacion> {
  const congelados: string[] = [];
  for (const f of await listarConfig(real)) {
    const s = await lstat(path.join(real, f)).catch(() => undefined);
    if (s?.isFile() && s.size <= LIMITE_FICHERO) congelados.push(f); // solo ficheros normales: un enlace no se congela
  }
  const creado = Date.now();
  const c: Comprobacion[] = [];

  if (await existe(path.join(real, ".esme", "verificar"))) {
    c.push({ id: "esme-verificar", nombre: "verificar (.esme/verificar)", orden: "sh ./.esme/verificar", origen: ".esme/verificar" });
    congelados.push(...(await referenciados(real, [(await leer(path.join(real, ".esme", "verificar"))) ?? ""], congelados)));
    return { origenPlan: "esme-verificar", comprobaciones: c, congelados, creado };
  }

  const pj = await leer(path.join(real, "package.json"));
  if (pj !== undefined) {
    try {
      const scripts = (JSON.parse(pj) as { scripts?: Record<string, unknown> }).scripts ?? {};
      const gestor = await gestorDe(real);
      const usados: string[] = [];
      for (const nombre of ["typecheck", "tipos", "lint", "test", "build"]) {
        const s = scripts[nombre];
        if (typeof s === "string" && s.trim() !== "" && !PLACEHOLDER_NPM.test(s)) { c.push({ id: nombre, nombre: `${nombre} (${gestor} run ${nombre})`, orden: `${gestor} run ${nombre}`, origen: "package.json" }); usados.push(s); }
      }
      // Con `congelarGuiones`, lo que esos scripts ejecutan por su nombre (`node revisar.mjs`, `sh scripts/check.sh`) también se congela:
      // si no, una pieza podría reescribir el guion de la comprobación para que acabe en 0 y «pasar» (igual que con `.esme/verificar`).
      if (op.congelarGuiones) congelados.push(...(await referenciados(real, usados, congelados)));
    } catch { /* package.json ilegible: no se deduce nada de él */ }
  }
  if (await hayPytest(real)) {
    const py = (await existe(path.join(real, ".venv", "bin", "python"))) ? ".venv/bin/python" : "python3";
    c.push({ id: "pytest", nombre: "pytest", orden: `${py} -m pytest -q`, origen: "pytest" });
  }
  if (await existe(path.join(real, "Cargo.toml"))) c.push({ id: "cargo-test", nombre: "cargo test", orden: "cargo test --offline", origen: "Cargo.toml" });
  if (await existe(path.join(real, "go.mod"))) {
    c.push({ id: "go-vet", nombre: "go vet", orden: "go vet ./...", origen: "go.mod" }, { id: "go-test", nombre: "go test", orden: "go test ./...", origen: "go.mod" });
  }
  const mk = await leer(path.join(real, "Makefile"));
  if (mk !== undefined) {
    const objetivo = /^check\s*:/m.test(mk) ? "check" : /^test\s*:/m.test(mk) ? "test" : undefined;
    if (objetivo) c.push({ id: `make-${objetivo}`, nombre: `make ${objetivo}`, orden: `make ${objetivo}`, origen: "Makefile" });
  }
  return { origenPlan: c.length > 0 ? "auto" : "ninguno", comprobaciones: c, congelados, creado };
}
