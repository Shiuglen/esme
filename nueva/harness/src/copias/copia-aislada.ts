// Copia aislada real. Dos modos con el mismo flujo:
//  - git: la carpeta es la raíz de un repositorio con HEAD. La copia es un worktree separado (sin rama),
//    al que se lleva lo no registrado (cambios sin commit y ficheros nuevos no ignorados).
//  - carpeta: copia de ficheros (sin node_modules, .git ni lo ignorado habitual) con un repositorio git
//    privado dentro de la copia, solo para calcular diferencias y parches.
// El estado inicial queda como un árbol git («base»). Aplicar = `git apply` del parche contra la carpeta
// real, tras comprobar que la carpeta real no cambió (huella de contenido).
import { createHash, randomBytes } from "node:crypto";
import { copyFile, lstat, mkdir, readdir, readFile, readlink, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CopiaAislada, CreadorCopiasAisladas, Diferencia, OpcionesCopia } from "../contratos/index.js";
import { rutasDeGitDir } from "../aislamiento/git-real.js";
import { avisosDeCopia } from "./avisos.js";
import { git } from "./git.js";

const IGNORADOS = new Set(["node_modules", ".git", ".DS_Store", "__pycache__", ".venv", ".next", ".cache"]);
const LIMITE_POR_DEFECTO = 256 * 1024 * 1024;
const ID_VALIDO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

type Meta = { id: string; origen: string; modo: "git" | "carpeta"; base: string; huella: string; creada: number; /** Carpeta de git de la copia, guardada fuera de ella al crearla. */ gitdir?: string };

const existe = (p: string) => lstat(p).then(() => true, () => false);

/** Ficheros y enlaces (no directorios) de `dir`, relativos. */
async function recorrer(dir: string, rel = "", excluir: (nombre: string) => boolean = () => false): Promise<string[]> {
  const salida: string[] = [];
  for (const d of await readdir(path.join(dir, rel), { withFileTypes: true })) {
    if (excluir(d.name)) continue;
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) salida.push(...(await recorrer(dir, r, excluir)));
    else salida.push(r);
  }
  return salida;
}

async function esRaizGit(origen: string): Promise<boolean> {
  try {
    const top = (await git(["rev-parse", "--show-toplevel"], { cwd: origen })).toString("utf8").trim();
    if ((await realpath(top)) !== origen) return false;
    await git(["rev-parse", "--verify", "-q", "HEAD"], { cwd: origen });
    return true;
  } catch {
    return false;
  }
}

async function ficherosDe(dir: string, modo: "git" | "carpeta"): Promise<string[]> {
  if (modo === "carpeta") return recorrer(dir, "", (n) => IGNORADOS.has(n));
  const lista = (await git(["ls-files", "-z", "-c", "-o", "--exclude-standard"], { cwd: dir })).toString("utf8").split("\0").filter(Boolean);
  const vistos: string[] = [];
  // Se saltan los borrados y los directorios (p. ej. submódulos, que git lista como una entrada).
  for (const f of new Set(lista)) {
    const s = await lstat(path.join(dir, f)).catch(() => null);
    if (s && !s.isDirectory()) vistos.push(f);
  }
  return vistos;
}

async function huella(dir: string, modo: "git" | "carpeta"): Promise<string> {
  const h = createHash("sha256");
  for (const f of (await ficherosDe(dir, modo)).sort()) {
    const p = path.join(dir, f);
    const s = await lstat(p);
    h.update(`${f}\0`);
    if (s.isSymbolicLink()) h.update(`l:${await readlink(p)}\0`);
    else if (s.isFile()) h.update(`f:${s.mode & 0o111 ? "x" : "-"}:${createHash("sha256").update(await readFile(p)).digest("hex")}\0`);
  }
  return h.digest("hex");
}

async function copiarUno(desde: string, hasta: string): Promise<void> {
  await mkdir(path.dirname(hasta), { recursive: true, mode: 0o700 });
  const s = await lstat(desde);
  await rm(hasta, { recursive: true, force: true });
  if (s.isSymbolicLink()) await symlink(await readlink(desde), hasta);
  else await copyFile(desde, hasta);
}

async function copiarArbol(desde: string, hasta: string, excluir: (nombre: string) => boolean): Promise<void> {
  await mkdir(hasta, { recursive: true, mode: 0o700 });
  for (const f of await recorrer(desde, "", excluir)) await copiarUno(path.join(desde, f), path.join(hasta, f));
}

async function tamano(dir: string, ficheros: readonly string[]): Promise<number> {
  let n = 0;
  for (const f of ficheros) n += (await lstat(path.join(dir, f))).size;
  return n;
}

class Copia implements CopiaAislada {
  constructor(private readonly meta: Meta, private readonly raiz: string, readonly ruta: string) {}
  get id() { return this.meta.id; }
  get origen() { return this.meta.origen; }
  get modo() { return this.meta.modo; }

  // Con `gitdir` de la meta (fuera de la copia), git no mira el `.git` de la copia: la tarea no puede redirigirlo.
  private g(args: string[]) { return git(args, { cwd: this.ruta, ...(this.meta.gitdir ? { gitDir: this.meta.gitdir, arbol: this.ruta } : {}) }); }

  /** Carpetas de git que el aislamiento debe mostrar en solo lectura (de fuente fiable: la meta, no el `.git` de la copia). */
  async rutasGit(): Promise<readonly string[]> { return this.meta.gitdir ? rutasDeGitDir(this.meta.gitdir) : []; }

  private async indexar() { await this.g(["add", "-A"]); }

  async diferencias(): Promise<readonly Diferencia[]> {
    await this.indexar();
    const partes = (await this.g(["diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-status", "-z", this.meta.base])).toString("utf8").split("\0").filter(Boolean);
    const r: Diferencia[] = [];
    for (let i = 0; i + 1 < partes.length; i += 2) {
      const e = partes[i]!;
      r.push({ ruta: partes[i + 1]!, tipo: e === "A" ? "anadido" : e === "D" ? "borrado" : "modificado" });
    }
    return r;
  }

  /** Avisos para el recibo: cosas de la diferencia que no son una fuga pero conviene mirar antes de aplicar. */
  async avisos(): Promise<readonly string[]> { return avisosDeCopia(this.ruta, await this.diferencias()); }

  private async parcheBuffer(): Promise<Buffer> {
    await this.indexar();
    return this.g(["diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--binary", this.meta.base]);
  }
  async parche(): Promise<string> { return (await this.parcheBuffer()).toString("utf8"); }

  async aplicar(): Promise<readonly Diferencia[]> {
    const ahora = await huella(this.meta.origen, this.meta.modo);
    if (ahora !== this.meta.huella) {
      throw new Error(`La carpeta real (${this.meta.origen}) cambió desde que se creó la copia: no se aplicó nada. La copia sigue pendiente.`);
    }
    const dif = await this.diferencias();
    const parche = await this.parcheBuffer();
    if (parche.length > 0) {
      const fichero = path.join(this.raiz, "aplicar.patch");
      await writeFile(fichero, parche, { mode: 0o600 });
      const opts = { cwd: this.meta.origen, techo: path.dirname(this.meta.origen) };
      const args = ["apply", "--binary", "--whitespace=nowarn"];
      await git([...args, "--check", fichero], opts);
      await git([...args, fichero], opts);
    }
    await this.descartar();
    return dif;
  }

  async descartar(): Promise<void> {
    if (this.meta.modo === "git") {
      await git(["worktree", "remove", "--force", this.ruta], { cwd: this.meta.origen }).catch(() => undefined);
      await git(["worktree", "prune"], { cwd: this.meta.origen }).catch(() => undefined);
    }
    await rm(this.raiz, { recursive: true, force: true });
  }

  async capturar(destino: string): Promise<void> {
    await rm(destino, { recursive: true, force: true });
    await copiarArbol(this.ruta, destino, (n) => n === ".git");
  }

  async restaurar(origen: string): Promise<void> {
    if (!(await existe(origen))) throw new Error(`no hay captura en ${origen}`);
    for (const d of await readdir(this.ruta)) if (d !== ".git") await rm(path.join(this.ruta, d), { recursive: true, force: true });
    await copiarArbol(origen, this.ruta, (n) => n === ".git");
  }
}

export function crearCreadorCopias(opciones: { datos?: string; limiteBytes?: number } = {}): CreadorCopiasAisladas {
  const datos = opciones.datos ?? path.join(tmpdir(), "esme-harness-datos");
  const dirCopias = path.join(datos, "copias");
  const abrir = async (id: string): Promise<CopiaAislada | undefined> => {
    if (!ID_VALIDO.test(id)) return undefined;
    const raiz = path.join(dirCopias, id);
    let meta: Meta;
    try { meta = JSON.parse(await readFile(path.join(raiz, "meta.json"), "utf8")) as Meta; } catch { return undefined; }
    const trabajo = path.join(raiz, "trabajo");
    if (!(await existe(trabajo))) return undefined;
    return new Copia(meta, raiz, await realpath(trabajo));
  };
  return {
    abrir,
    async listar() {
      try { return (await readdir(dirCopias)).filter((d) => ID_VALIDO.test(d)).sort(); } catch { return []; }
    },
    async crear(origen: string, opc: OpcionesCopia = {}): Promise<CopiaAislada> {
      const id = opc.id ?? randomBytes(4).toString("hex");
      if (!ID_VALIDO.test(id)) throw new Error(`id de copia no válido: ${id}`);
      const real = await realpath(origen);
      if (!(await stat(real)).isDirectory()) throw new Error(`no es una carpeta: ${origen}`);
      const raiz = path.join(dirCopias, id);
      if (await existe(raiz)) throw new Error(`ya existe una copia con id ${id}`);
      const modo = (await esRaizGit(real)) ? "git" : "carpeta";
      const ficheros = await ficherosDe(real, modo);
      const limite = opc.limiteBytes ?? opciones.limiteBytes ?? LIMITE_POR_DEFECTO;
      const peso = await tamano(real, ficheros);
      if (peso > limite) throw new Error(`la carpeta pesa ${peso} bytes y supera el límite de ${limite}: no se copia`);
      const trabajo = path.join(raiz, "trabajo");
      await mkdir(raiz, { recursive: true, mode: 0o700 }); // la carpeta de copias y la de cada copia: solo del dueño
      try {
        if (modo === "git") {
          await git(["worktree", "add", "--detach", "--quiet", trabajo, "HEAD"], { cwd: real });
          // Lo que la carpeta real tiene y el worktree no (o distinto), y viceversa.
          const enWorktree = new Set(await ficherosDe(trabajo, "git"));
          const enReal = new Set(ficheros);
          for (const f of enWorktree) if (!enReal.has(f)) await rm(path.join(trabajo, f), { force: true });
          for (const f of ficheros) await copiarUno(path.join(real, f), path.join(trabajo, f));
        } else {
          await mkdir(trabajo, { recursive: true, mode: 0o700 });
          await git(["init", "-q", "--separate-git-dir", path.join(raiz, "git"), trabajo], { cwd: raiz });
          for (const f of ficheros) await copiarUno(path.join(real, f), path.join(trabajo, f));
        }
        // La carpeta de git se anota ahora, antes de que la tarea escriba nada, y se guarda fuera de la copia.
        const gitdir = modo === "git"
          ? (await git(["rev-parse", "--absolute-git-dir"], { cwd: trabajo })).toString("utf8").trim()
          : path.join(raiz, "git");
        const conGit = { cwd: trabajo, gitDir: gitdir, arbol: trabajo };
        await git(["add", "-A"], conGit);
        const base = (await git(["write-tree"], conGit)).toString("utf8").trim();
        const meta: Meta = { id, origen: real, modo, base, huella: await huella(real, modo), creada: Date.now(), gitdir };
        await writeFile(path.join(raiz, "meta.json"), JSON.stringify(meta), { mode: 0o600 });
        return new Copia(meta, raiz, await realpath(trabajo));
      } catch (e) {
        if (modo === "git") {
          await git(["worktree", "remove", "--force", trabajo], { cwd: real }).catch(() => undefined);
          await git(["worktree", "prune"], { cwd: real }).catch(() => undefined);
        }
        await rm(raiz, { recursive: true, force: true });
        throw e;
      }
    },
  };
}
