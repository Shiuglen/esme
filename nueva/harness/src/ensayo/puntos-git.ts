// Puntos de control instantáneos sin copia en referencias ocultas de Git (`refs/esme/puntos/<sesion>/<paso>`).
// Captura el árbol completo de una carpeta git —incluidos archivos sin seguimiento (untracked)— usando un
// `GIT_INDEX_FILE` efímero en `/tmp` + `git add -A` + `git write-tree` + `git commit-tree` + `git update-ref`,
// sin tocar jamás el `.git/index` real, ni `HEAD`, ni las ramas de la persona.
// Todo comando git neutraliza ganchos, fsmonitor, filtros, atributos y configuración hostil.
import { execFile } from "node:child_process";
import { lstat, mkdtemp, readdir, realpath, rm, rmdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export const PREFIJO_REFS_PUNTOS = "refs/esme/puntos/";

const SEGMENTO_VALIDO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const OID_VALIDO = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

const ARGS_GIT_SEGUROS = [
  "-c", "core.hooksPath=/dev/null",
  "-c", "core.autocrlf=false",
  "-c", "core.safecrlf=false",
  "-c", "core.quotepath=off",
  "-c", "core.fsmonitor=false",
  "-c", "core.untrackedCache=false",
  "-c", "core.attributesFile=/dev/null",
  "-c", "core.pager=cat",
  "-c", "diff.external=",
  "-c", "commit.gpgsign=false",
  "-c", "user.name=Esme",
  "-c", "user.email=esme@local",
] as const;

const VARIABLES_QUE_DESVIAN = [
  "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_COMMON_DIR",
  "GIT_CEILING_DIRECTORIES", "GIT_EXTERNAL_DIFF", "GIT_PAGER", "GIT_ASKPASS",
  "GIT_SSH", "GIT_SSH_COMMAND", "GIT_PROXY_COMMAND", "GIT_EXEC_PATH", "GIT_ATTR_SOURCE",
  "GIT_CONFIG", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM",
] as const;

const ARBOL_VACIO: Readonly<Record<string, string>> = {
  sha1: "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
  sha256: "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321",
};

export type PuntoGit = {
  readonly ref: string;
  readonly sesion: string;
  readonly paso: string;
  readonly commit: string;
  readonly arbol: string;
  readonly padre: string | null;
  readonly creado: string;
  readonly mensaje: string;
};

export type OpcionesCrearPuntoGit = {
  readonly carpeta: string;
  readonly sesion: string;
  readonly paso: string | number;
  readonly mensaje?: string;
  /** Commit padre explícito; si se omite se intenta enlazar con `HEAD` si existe. Pasar `null` para commit raíz. */
  readonly padre?: string | null;
  /** Carpeta raíz para el `GIT_INDEX_FILE` efímero (por defecto `os.tmpdir()`). */
  readonly dirTemporal?: string;
};

export type ArchivoDiffPunto = {
  readonly ruta: string;
  readonly tipo: "anadido" | "modificado" | "borrado";
  readonly anadidas: number;
  readonly quitadas: number;
  readonly binario: boolean;
};

export type DiffPuntosGit = {
  readonly desde: string;
  readonly hasta: string;
  readonly archivos: readonly ArchivoDiffPunto[];
  readonly anadidas: number;
  readonly quitadas: number;
  readonly parche: string;
};

export type ReferenciaPunto =
  | string
  | { readonly sesion: string; readonly paso: string | number }
  | Pick<PuntoGit, "ref">;

export type OpcionesRestaurarPuntoGit = {
  /** Carpeta de destino a restaurar (por defecto la propia `carpeta` del repositorio). */
  readonly destino?: string;
  /** Carpeta raíz para el `GIT_INDEX_FILE` efímero (por defecto `os.tmpdir()`). */
  readonly dirTemporal?: string;
};

export type ResultadoRestauracionPunto = {
  readonly ref: string;
  readonly commit: string;
  readonly arbol: string;
  readonly destino: string;
  readonly eliminados: readonly string[];
  readonly restaurados: number;
  readonly duracionMs: number;
};

type OpcionesExecGit = {
  readonly cwd: string;
  readonly gitDir?: string;
  readonly workTree?: string;
  readonly indexFile?: string;
  readonly attrSource?: string;
  readonly input?: string;
};

function validarSegmento(valor: string | number, etiqueta: string): string {
  const s = typeof valor === "number"
    ? (Number.isInteger(valor) && valor >= 0 ? String(valor) : "")
    : valor;
  if (!SEGMENTO_VALIDO.test(s)) {
    throw new Error(`${etiqueta} no válido para referencia git: ${JSON.stringify(valor)}`);
  }
  return s;
}

export function construirRefPunto(sesion: string, paso: string | number): string {
  const s = validarSegmento(sesion, "sesion");
  const p = validarSegmento(paso, "paso");
  return `${PREFIJO_REFS_PUNTOS}${s}/${p}`;
}

function validarRefOOid(refOOid: string): string {
  if (OID_VALIDO.test(refOOid)) return refOOid;
  if (refOOid.startsWith(PREFIJO_REFS_PUNTOS)) {
    const resto = refOOid.slice(PREFIJO_REFS_PUNTOS.length);
    const partes = resto.split("/");
    if (partes.length === 2 && SEGMENTO_VALIDO.test(partes[0]!) && SEGMENTO_VALIDO.test(partes[1]!)) {
      return refOOid;
    }
  }
  throw new Error(`referencia de punto no válida o fuera de ${PREFIJO_REFS_PUNTOS}: ${JSON.stringify(refOOid)}`);
}

function resolverReferenciaPunto(ref: ReferenciaPunto): string {
  if (typeof ref === "string") return validarRefOOid(ref);
  if ("ref" in ref) return validarRefOOid(ref.ref);
  return construirRefPunto(ref.sesion, ref.paso);
}

function ejecutarGit(args: readonly string[], opciones: OpcionesExecGit): Promise<Buffer> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Esme",
    GIT_AUTHOR_EMAIL: "esme@local",
    GIT_COMMITTER_NAME: "Esme",
    GIT_COMMITTER_EMAIL: "esme@local",
  };
  for (const k of VARIABLES_QUE_DESVIAN) delete env[k];
  if (opciones.gitDir) env.GIT_DIR = opciones.gitDir;
  if (opciones.workTree) env.GIT_WORK_TREE = opciones.workTree;
  if (opciones.indexFile) env.GIT_INDEX_FILE = opciones.indexFile;
  if (opciones.attrSource) env.GIT_ATTR_SOURCE = opciones.attrSource;

  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      [...ARGS_GIT_SEGUROS, ...args],
      { cwd: opciones.cwd, env, encoding: "buffer", maxBuffer: 256 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const detalle = stderr.toString("utf8").trim() || err.message;
          reject(new Error(`git ${args[0] ?? ""} falló: ${detalle}`));
        } else {
          resolve(stdout);
        }
      },
    );
    if (opciones.input !== undefined && child.stdin) {
      child.stdin.end(opciones.input, "utf8");
    }
  });
}

type ContextoRepo = {
  readonly raiz: string;
  readonly gitDir: string;
  readonly arbolVacio: string;
};

async function abrirRepoGit(carpeta: string): Promise<ContextoRepo> {
  const real = await realpath(carpeta);
  const info = await stat(real);
  if (!info.isDirectory()) throw new Error(`no es una carpeta: ${carpeta}`);

  const top = (await ejecutarGit(["rev-parse", "--show-toplevel"], { cwd: real })).toString("utf8").trim();
  const topReal = await realpath(top);
  if (topReal !== real) {
    throw new Error(`la carpeta debe ser la raíz del repositorio git (esperado ${topReal}, recibido ${real})`);
  }

  const gitDir = (await ejecutarGit(["rev-parse", "--absolute-git-dir"], { cwd: real })).toString("utf8").trim();
  let formato = "sha1";
  try {
    formato = (await ejecutarGit(["rev-parse", "--show-object-format"], { cwd: real, gitDir })).toString("utf8").trim();
  } catch {
    formato = "sha1";
  }
  return { raiz: real, gitDir, arbolVacio: ARBOL_VACIO[formato] ?? ARBOL_VACIO.sha1! };
}

async function conIndiceEfimero<T>(
  dirTemporal: string | undefined,
  fn: (rutaIndice: string) => Promise<T>,
): Promise<T> {
  const base = dirTemporal ?? tmpdir();
  const dir = await mkdtemp(path.join(base, "esme-punto-idx-"));
  // El fichero NO debe existir todavía: git exige ausencia para inicializar un índice vacío.
  const rutaIndice = path.join(dir, "index");
  try {
    return await fn(rutaIndice);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Captura una instantánea completa del árbol de trabajo (incluyendo archivos sin seguimiento) en una referencia
 * oculta `refs/esme/puntos/<sesion>/<paso>` sin modificar `.git/index`, `HEAD` ni ninguna rama visible.
 */
export async function crearPuntoGit(opciones: OpcionesCrearPuntoGit): Promise<PuntoGit> {
  const sesion = validarSegmento(opciones.sesion, "sesion");
  const paso = validarSegmento(opciones.paso, "paso");
  const ref = construirRefPunto(sesion, paso);
  const repo = await abrirRepoGit(opciones.carpeta);
  const mensaje = (opciones.mensaje?.trim() || `esme:punto ${sesion}/${paso}`).replace(/[\r\n]+/g, " ");

  let padre: string | null = null;
  if (opciones.padre === null) {
    padre = null;
  } else if (opciones.padre !== undefined) {
    const validado = validarRefOOid(opciones.padre);
    padre = (await ejecutarGit(["rev-parse", "--verify", "--quiet", `${validado}^{commit}`], {
      cwd: repo.raiz,
      gitDir: repo.gitDir,
    })).toString("utf8").trim();
  } else {
    try {
      padre = (await ejecutarGit(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], {
        cwd: repo.raiz,
        gitDir: repo.gitDir,
      })).toString("utf8").trim();
    } catch {
      padre = null;
    }
  }

  return conIndiceEfimero(opciones.dirTemporal, async (indexFile) => {
    const ctx: OpcionesExecGit = {
      cwd: repo.raiz,
      gitDir: repo.gitDir,
      workTree: repo.raiz,
      indexFile,
      attrSource: repo.arbolVacio,
    };

    await ejecutarGit(["add", "-A"], ctx);
    const arbol = (await ejecutarGit(["write-tree"], ctx)).toString("utf8").trim();
    const argsCommit = padre
      ? ["commit-tree", arbol, "-p", padre, "-m", mensaje]
      : ["commit-tree", arbol, "-m", mensaje];
    const commit = (await ejecutarGit(argsCommit, {
      cwd: repo.raiz,
      gitDir: repo.gitDir,
      attrSource: repo.arbolVacio,
    })).toString("utf8").trim();

    await ejecutarGit(["update-ref", "--", ref, commit], {
      cwd: repo.raiz,
      gitDir: repo.gitDir,
    });

    const creado = (await ejecutarGit(
      ["show", "-s", "--format=%cI", commit],
      { cwd: repo.raiz, gitDir: repo.gitDir },
    )).toString("utf8").trim();

    return { ref, sesion, paso, commit, arbol, padre, creado, mensaje };
  });
}

/** Lista todos los puntos de control ocultos bajo `refs/esme/puntos/` (o filtrados por `sesion`). */
export async function listarPuntosGit(carpeta: string, sesion?: string): Promise<readonly PuntoGit[]> {
  const repo = await abrirRepoGit(carpeta);
  const prefijo = sesion !== undefined
    ? `${PREFIJO_REFS_PUNTOS}${validarSegmento(sesion, "sesion")}/`
    : PREFIJO_REFS_PUNTOS;

  const formato = "%(refname)%1f%(objectname)%1f%(tree)%1f%(parent)%1f%(committerdate:iso-strict)%1f%(subject)%1e";
  const salida = (await ejecutarGit(
    ["for-each-ref", "--sort=committerdate", `--format=${formato}`, prefijo],
    { cwd: repo.raiz, gitDir: repo.gitDir },
  )).toString("utf8");

  const puntos: PuntoGit[] = [];
  for (const registro of salida.split("\x1e")) {
    const limpio = registro.replace(/^\r?\n/, "");
    if (!limpio) continue;
    const campos = limpio.split("\x1f");
    if (campos.length < 6) continue;
    const [ref, commit, arbol, padreCrudo, creado, mensaje] = campos;
    if (!ref || !commit || !arbol || !ref.startsWith(PREFIJO_REFS_PUNTOS)) continue;
    const resto = ref.slice(PREFIJO_REFS_PUNTOS.length);
    const partes = resto.split("/");
    if (partes.length !== 2) continue;
    const primerPadre = padreCrudo ? padreCrudo.split(" ")[0] || null : null;
    puntos.push({
      ref,
      sesion: partes[0]!,
      paso: partes[1]!,
      commit,
      arbol,
      padre: primerPadre,
      creado: creado ?? "",
      mensaje: mensaje ?? "",
    });
  }
  return puntos;
}

/** Elimina un punto de control oculto concreto (`git update-ref -d`). */
export async function eliminarPuntoGit(carpeta: string, punto: ReferenciaPunto): Promise<boolean> {
  const repo = await abrirRepoGit(carpeta);
  const ref = resolverReferenciaPunto(punto);
  if (!ref.startsWith(PREFIJO_REFS_PUNTOS)) {
    throw new Error(`solo se pueden eliminar referencias bajo ${PREFIJO_REFS_PUNTOS}`);
  }
  try {
    await ejecutarGit(["rev-parse", "--verify", "--quiet", ref], { cwd: repo.raiz, gitDir: repo.gitDir });
  } catch {
    return false;
  }
  await ejecutarGit(["update-ref", "-d", "--", ref], { cwd: repo.raiz, gitDir: repo.gitDir });
  return true;
}

/** Calcula el diff exacto (archivos, líneas añadidas/quitadas y parche binario) entre dos puntos. */
export async function diffPuntosGit(
  carpeta: string,
  desde: ReferenciaPunto,
  hasta: ReferenciaPunto,
): Promise<DiffPuntosGit> {
  const repo = await abrirRepoGit(carpeta);
  const refDesde = resolverReferenciaPunto(desde);
  const refHasta = resolverReferenciaPunto(hasta);

  const commitDesde = (await ejecutarGit(
    ["rev-parse", "--verify", "--quiet", `${refDesde}^{tree}`],
    { cwd: repo.raiz, gitDir: repo.gitDir },
  )).toString("utf8").trim();
  const commitHasta = (await ejecutarGit(
    ["rev-parse", "--verify", "--quiet", `${refHasta}^{tree}`],
    { cwd: repo.raiz, gitDir: repo.gitDir },
  )).toString("utf8").trim();

  const ctxDiff: OpcionesExecGit = { cwd: repo.raiz, gitDir: repo.gitDir, attrSource: repo.arbolVacio };
  const baseArgs = ["diff-tree", "-r", "--no-renames", "--no-ext-diff", "--no-textconv"];

  const nameStatusRaw = (await ejecutarGit([...baseArgs, "--name-status", "-z", commitDesde, commitHasta], ctxDiff)).toString("utf8");
  const numstatRaw = (await ejecutarGit([...baseArgs, "--numstat", "-z", commitDesde, commitHasta], ctxDiff)).toString("utf8");
  const parche = (await ejecutarGit(
    ["diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--binary", commitDesde, commitHasta, "--"],
    ctxDiff,
  )).toString("utf8");

  const tipos = new Map<string, "anadido" | "modificado" | "borrado">();
  const tokensEstado = nameStatusRaw.split("\0").filter(Boolean);
  for (let i = 0; i + 1 < tokensEstado.length; i += 2) {
    const codigo = tokensEstado[i]!;
    const ruta = tokensEstado[i + 1]!;
    tipos.set(ruta, codigo === "A" ? "anadido" : codigo === "D" ? "borrado" : "modificado");
  }

  const archivos: ArchivoDiffPunto[] = [];
  let totalAnadidas = 0;
  let totalQuitadas = 0;
  for (const entrada of numstatRaw.split("\0").filter(Boolean)) {
    const m = /^(-|\d+)\t(-|\d+)\t(.+)$/s.exec(entrada);
    if (!m) continue;
    const binario = m[1] === "-" || m[2] === "-";
    const anadidas = binario ? 0 : Number.parseInt(m[1]!, 10);
    const quitadas = binario ? 0 : Number.parseInt(m[2]!, 10);
    const ruta = m[3]!;
    totalAnadidas += anadidas;
    totalQuitadas += quitadas;
    archivos.push({
      ruta,
      tipo: tipos.get(ruta) ?? "modificado",
      anadidas,
      quitadas,
      binario,
    });
  }
  archivos.sort((a, b) => (a.ruta < b.ruta ? -1 : a.ruta > b.ruta ? 1 : 0));

  return {
    desde: refDesde,
    hasta: refHasta,
    archivos,
    anadidas: totalAnadidas,
    quitadas: totalQuitadas,
    parche,
  };
}

async function podarDirectoriosVacios(raiz: string, rutaRelativa: string): Promise<void> {
  let actual = path.dirname(path.join(raiz, rutaRelativa));
  while (actual !== raiz && actual.startsWith(`${raiz}${path.sep}`)) {
    const entradas = await readdir(actual).catch(() => null);
    if (!entradas || entradas.length > 0) break;
    await rmdir(actual).catch(() => undefined);
    actual = path.dirname(actual);
  }
}

/**
 * Restaura una carpeta de trabajo (la misma u otra copia) al árbol exacto de un punto en milisegundos,
 * sin alterar `HEAD`, ramas, ni el `.git/index` real, y preservando ficheros ignorados por `.gitignore`.
 */
export async function restaurarPuntoGit(
  carpeta: string,
  punto: ReferenciaPunto,
  opciones: OpcionesRestaurarPuntoGit = {},
): Promise<ResultadoRestauracionPunto> {
  const inicio = performance.now();
  const repo = await abrirRepoGit(carpeta);
  const ref = resolverReferenciaPunto(punto);
  const destino = opciones.destino ? await realpath(opciones.destino) : repo.raiz;
  if (!(await stat(destino)).isDirectory()) {
    throw new Error(`el destino de restauración no es una carpeta: ${destino}`);
  }

  const commit = (await ejecutarGit(
    ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`],
    { cwd: repo.raiz, gitDir: repo.gitDir },
  )).toString("utf8").trim();
  const arbol = (await ejecutarGit(
    ["rev-parse", "--verify", "--quiet", `${commit}^{tree}`],
    { cwd: repo.raiz, gitDir: repo.gitDir },
  )).toString("utf8").trim();

  const ficherosObjetivo = (await ejecutarGit(
    ["ls-tree", "-r", "-z", "--name-only", arbol],
    { cwd: repo.raiz, gitDir: repo.gitDir },
  )).toString("utf8").split("\0").filter(Boolean);
  const conjuntoObjetivo = new Set(ficherosObjetivo);

  const eliminados: string[] = [];

  await conIndiceEfimero(opciones.dirTemporal, async (indexFile) => {
    const ctxDestino: OpcionesExecGit = {
      cwd: destino,
      gitDir: repo.gitDir,
      workTree: destino,
      indexFile,
      attrSource: repo.arbolVacio,
    };

    // 1. Enumerar ficheros actualmente presentes (rastreados y sin seguimiento, respetando .gitignore)
    //    con el índice efímero vacío para no leer `.git/index` real ni crear blobs huérfanos en `.git/objects`.
    const ficherosActuales = (await ejecutarGit(["ls-files", "--others", "--exclude-standard", "-z"], ctxDestino))
      .toString("utf8")
      .split("\0")
      .filter(Boolean);

    // 2. Eliminar lo que sobra respecto al punto capturado.
    for (const rel of ficherosActuales) {
      if (conjuntoObjetivo.has(rel)) continue;
      if (rel === ".git" || rel.startsWith(".git/")) continue;
      const abs = path.join(destino, rel);
      await rm(abs, { recursive: true, force: true });
      await podarDirectoriosVacios(destino, rel);
      eliminados.push(rel);
    }

    // 3. Resolver posibles conflictos archivo↔directorio antes de volcar el árbol.
    const directoriosObjetivo = new Set<string>();
    for (const rel of ficherosObjetivo) {
      let dir = path.dirname(rel);
      while (dir !== "." && dir !== "") {
        directoriosObjetivo.add(dir);
        dir = path.dirname(dir);
      }
      const abs = path.join(destino, rel);
      const st = await lstat(abs).catch(() => null);
      if (st?.isDirectory()) {
        await rm(abs, { recursive: true, force: true });
      }
    }
    const directoriosOrdenados = [...directoriosObjetivo].sort(
      (a, b) => a.split("/").length - b.split("/").length || (a < b ? -1 : a > b ? 1 : 0),
    );
    for (const dir of directoriosOrdenados) {
      const abs = path.join(destino, dir);
      const st = await lstat(abs).catch(() => null);
      if (st && !st.isDirectory()) {
        await rm(abs, { force: true });
      }
    }

    // 4. Cargar el árbol del punto en el índice efímero y volcarlo en disco.
    await ejecutarGit(["read-tree", "--reset", arbol], ctxDestino);
    if (ficherosObjetivo.length > 0) {
      await ejecutarGit(["checkout-index", "--all", "--force"], ctxDestino);
    }
  });

  eliminados.sort();
  return {
    ref,
    commit,
    arbol,
    destino,
    eliminados,
    restaurados: ficherosObjetivo.length,
    duracionMs: Math.max(0, Math.round((performance.now() - inicio) * 100) / 100),
  };
}
