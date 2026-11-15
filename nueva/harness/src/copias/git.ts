// Ejecuta git sin heredar variables que lo desvíen y sin ganchos del repositorio.
// Sobre una copia en la que la tarea pudo escribir, se pasa `gitDir` y `arbol` (guardados fuera de la copia al crearla):
// así git NO lee el fichero `.git` de la copia, que la tarea puede haber redirigido a una carpeta con configuración
// hostil (fsmonitor, ganchos, filtros, diff externo). Además se apagan fsmonitor y ganchos por línea de órdenes.
import { execFile } from "node:child_process";

const BASE = ["-c", "core.hooksPath=/dev/null", "-c", "core.autocrlf=false", "-c", "core.safecrlf=false", "-c", "core.quotepath=off", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false", "-c", "core.attributesFile=/dev/null"];
const VARIABLES_QUE_DESVIAN = [
  "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_COMMON_DIR", "GIT_CEILING_DIRECTORIES",
  "GIT_EXTERNAL_DIFF", "GIT_PAGER", "GIT_ASKPASS", "GIT_SSH", "GIT_SSH_COMMAND", "GIT_PROXY_COMMAND", "GIT_EXEC_PATH", "GIT_ATTR_SOURCE", "GIT_CONFIG", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT",
];

export type OpcionesGit = { cwd: string; techo?: string; gitDir?: string; arbol?: string };

// Sobre una copia, los atributos (`.gitattributes`) se leen de un árbol VACÍO, no del árbol de trabajo: así un
// `.gitattributes` escrito por la tarea no puede elegir filtros, diff externo ni textconv. Los atributos de la copia
// no cuentan para calcular la diferencia: se compara el contenido tal cual está en disco.
const ARBOL_VACIO: Readonly<Record<string, string>> = {
  sha1: "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
  sha256: "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321",
};
const formatos = new Map<string, Promise<string>>();
function arbolVacio(gitDir: string, env: NodeJS.ProcessEnv): Promise<string> {
  let p = formatos.get(gitDir);
  if (!p) {
    p = new Promise<string>((resolve) => {
      execFile("git", ["rev-parse", "--show-object-format"], { env: { ...env, GIT_DIR: gitDir }, encoding: "utf8" }, (err, so) => {
        resolve(ARBOL_VACIO[err ? "sha1" : so.trim()] ?? ARBOL_VACIO.sha1!);
      });
    });
    formatos.set(gitDir, p);
  }
  return p;
}

export async function git(args: readonly string[], opciones: OpcionesGit): Promise<Buffer> {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  for (const k of VARIABLES_QUE_DESVIAN) delete env[k];
  if (opciones.techo) env.GIT_CEILING_DIRECTORIES = opciones.techo;
  if (opciones.gitDir) {
    env.GIT_DIR = opciones.gitDir;
    env.GIT_WORK_TREE = opciones.arbol ?? opciones.cwd;
    env.GIT_ATTR_SOURCE = await arbolVacio(opciones.gitDir, env);
  }
  return new Promise((resolve, reject) => {
    execFile("git", [...BASE, ...args], { cwd: opciones.cwd, env, encoding: "buffer", maxBuffer: 1024 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`git ${args[0]} falló: ${stderr.toString("utf8").trim() || err.message}`));
      else resolve(stdout);
    });
  });
}
