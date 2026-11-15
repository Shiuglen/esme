// Ayudas de prueba: todo se crea en carpetas temporales propias; jamás sobre carpetas reales.
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readdir, readFile, writeFile, lstat, readlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vitest";
import { rm } from "node:fs/promises";

const creadas: string[] = [];
afterAll(async () => { for (const d of creadas.splice(0)) await rm(d, { recursive: true, force: true }); });

export async function temporal(prefijo = "esme-t-"): Promise<string> {
  const d = await mkdtemp(path.join(tmpdir(), prefijo));
  creadas.push(d);
  return d;
}

export async function escribirTodo(base: string, ficheros: Record<string, string>) {
  for (const [r, c] of Object.entries(ficheros)) {
    await mkdir(path.dirname(path.join(base, r)), { recursive: true });
    await writeFile(path.join(base, r), c);
  }
}

export const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined } as never });

/** Repositorio git temporal con ficheros ya confirmados. */
export async function repoTemporal(ficheros: Record<string, string>): Promise<string> {
  const d = await temporal("esme-repo-");
  git(d, "init", "-q", "-b", "principal");
  await escribirTodo(d, ficheros);
  git(d, "add", "-A");
  git(d, "commit", "-q", "-m", "inicial");
  return d;
}

/** Foto del contenido de una carpeta (sin .git): ruta → contenido o «→destino» si es enlace. */
export async function foto(dir: string): Promise<Record<string, string>> {
  const r: Record<string, string> = {};
  const rec = async (rel: string) => {
    for (const d of await readdir(path.join(dir, rel), { withFileTypes: true })) {
      if (d.name === ".git") continue;
      const x = rel ? `${rel}/${d.name}` : d.name;
      const p = path.join(dir, x);
      if ((await lstat(p)).isSymbolicLink()) r[x] = `→${await readlink(p)}`;
      else if (d.isDirectory()) await rec(x);
      else r[x] = (await readFile(p)).toString("latin1");
    }
  };
  await rec("");
  return r;
}

/** Carpeta temporal FUERA de /tmp (en /var/tmp): dentro del aislamiento /tmp es privado, y para probar que algo está
 *  tapado o en solo lectura hay que usar rutas que de otro modo se verían. */
export async function temporalVisible(prefijo = "esme-v-"): Promise<string> {
  const d = await mkdtemp(path.join("/var/tmp", prefijo));
  creadas.push(d);
  return d;
}
