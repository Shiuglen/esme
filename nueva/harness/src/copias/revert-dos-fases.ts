// Revert en 2 fases clean-room (patrón OpenCode v2.2.5: `stage` → previsualizar diff + SHA-256 sin mutar → `commit` atómico o `clear`).
// Garantías de seguridad e integridad:
//  - `stage()` NUNCA muta el árbol de trabajo ni el índice de git; comprueba `huellaIntegridad` antes y después.
//  - Bloquea ramas protegidas (`main`, `master`, `production`, `prod`, `release`, `release/*`) en `stage()` y `commit()`
//    salvo autorización explícita (`permitirRamaProtegida: true`).
//  - Blindado contra symlinks (rechaza raíz symlink, componentes symlink en archivos destino y objetivos symlink saliendo del repo),
//    path traversal (`..`, rutas absolutas, `.git/*`) e inyección de flags en referencias git.
//  - Serializa operaciones por repositorio y ejecuta transición atómica de estado (`preparado -> aplicando -> aplicado`) antes del
//    primer `await`, cerrando condiciones de carrera concurrentes (doble commit / TOCTOU).
//  - En `commit()`, re-verifica rama protegida, `HEAD`, `huellaIntegridad` exacta y `sha256` del parche antes de `git apply --check` + `git apply`.
import { createHash, randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { chmod, lstat, mkdtemp, open, readlink, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { huellaIntegridad } from "../dirigir/integridad.js";
import { git } from "./git.js";

export const RAMAS_PROTEGIDAS_POR_DEFECTO = ["main", "master", "production", "prod", "release"] as const;

const REF_GIT_SEGURA = /^[A-Za-z0-9][A-Za-z0-9._/~^@{}-]{0,127}$/;
const MAX_PATCH_BYTES = 16 * 1024 * 1024; // 16 MiB

export type ArchivoRevert = {
  readonly ruta: string;
  readonly tipo: "anadido" | "modificado" | "borrado";
  readonly anadidas: number;
  readonly quitadas: number;
};

export type EstadoRevertDosFases = "preparado" | "aplicando" | "aplicado" | "limpiado";

export type RevertPreparado = {
  readonly stageId: string;
  readonly repoReal: string;
  readonly ramaActual: string | null;
  readonly headAntes: string;
  readonly objetivoRef: string;
  readonly objetivoCommit: string;
  readonly huellaArbolAntes: string;
  readonly huellaDiffSha256: string;
  readonly diffTexto: string;
  readonly archivos: readonly ArchivoRevert[];
  readonly estado: EstadoRevertDosFases;
  readonly creadoEn: string;
  readonly aplicadoEn?: string;
  readonly limpiadoEn?: string;
};

export type OpcionesStageRevert = {
  /** Carpeta raíz del repositorio Git (no puede ser symlink). */
  readonly repoDir: string;
  /** Commit o referencia git hacia la que se desea revertir (p. ej. `HEAD~1`, SHA, `refs/esme/puntos/...`). */
  readonly objetivoRef: string;
  /** Lista opcional de rutas relativas acotadas a revertir. */
  readonly archivos?: readonly string[];
  /** Ramas protegidas adicionales (se suman a `RAMAS_PROTEGIDAS_POR_DEFECTO`). */
  readonly ramasProtegidas?: readonly string[];
  /** Solo `true` permite revertir sobre una rama protegida (por defecto `false`, fail-closed). */
  readonly permitirRamaProtegida?: boolean;
};

export type ResultadoCommitRevert = {
  readonly ok: true;
  readonly stageId: string;
  readonly repoReal: string;
  readonly objetivoCommit: string;
  readonly huellaArbolAntes: string;
  readonly huellaArbolDespues: string;
  readonly huellaDiffSha256: string;
  readonly archivosAplicados: readonly ArchivoRevert[];
  readonly sinCambios: boolean;
  readonly aplicadoEn: string;
};

export type ResultadoClearRevert = {
  readonly ok: true;
  readonly stageId: string;
  readonly estado: "limpiado";
  readonly limpiadoEn: string;
};

type EntradaInterna = {
  readonly stageId: string;
  readonly repoReal: string;
  readonly ramaActual: string | null;
  readonly headAntes: string;
  readonly objetivoRef: string;
  readonly objetivoCommit: string;
  readonly huellaArbolAntes: string;
  readonly huellaDiffSha256: string;
  readonly diffBuffer: Buffer;
  readonly diffTexto: string;
  readonly archivos: readonly ArchivoRevert[];
  readonly rutasAfectadas: readonly string[];
  readonly ramasProtegidas: readonly string[];
  readonly permitirRamaProtegida: boolean;
  estado: EstadoRevertDosFases;
  readonly creadoEn: string;
  aplicadoEn?: string;
  limpiadoEn?: string;
};

function estaDentro(padreReal: string, hijoReal: string): boolean {
  const rel = path.relative(padreReal, hijoReal);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function esRamaProtegida(rama: string | null, lista: readonly string[]): boolean {
  if (!rama) return false;
  const r = rama.trim();
  for (const p of lista) {
    if (r === p || r.startsWith(`${p}/`)) return true;
  }
  return false;
}

function validarRefGit(ref: string): string {
  if (
    typeof ref !== "string" ||
    !ref.trim() ||
    ref.startsWith("-") ||
    /\s/.test(ref) ||
    ref.includes("\0") ||
    ref.includes("..") ||
    ref.includes(":") ||
    ref.includes("\\") ||
    !REF_GIT_SEGURA.test(ref)
  ) {
    throw new Error(`referencia git inválida para revert: ${String(ref)}`);
  }
  return ref;
}

function validarRutaRelativaSegura(ruta: string): string {
  if (
    typeof ruta !== "string" ||
    !ruta ||
    /[\0\r\n]/.test(ruta) ||
    ruta.includes("\\") ||
    path.isAbsolute(ruta) ||
    ruta.startsWith("/") ||
    ruta.startsWith("-") ||
    ruta.startsWith(":")
  ) {
    throw new Error(`ruta de archivo inválida para revert: ${String(ruta)}`);
  }
  const segmentos = ruta.split("/");
  if (segmentos.some((s) => s === "" || s === "." || s === "..")) {
    throw new Error(`path traversal o segmento inválido en revert: ${ruta}`);
  }
  if (segmentos.some((s) => s.toLowerCase() === ".git")) {
    throw new Error(`no se permite revertir rutas internas de .git: ${ruta}`);
  }
  return ruta;
}

/** Decodifica una ruta de cabecera git (con o sin comillas C y secuencias octales UTF-8 `\303\251`). */
function descomillarRutaGit(raw: string): string {
  const s = raw.trim();
  if (!s.startsWith('"') || !s.endsWith('"')) return s;
  const interior = s.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < interior.length; i++) {
    const ch = interior[i]!;
    if (ch === "\\" && i + 1 < interior.length) {
      const sig = interior[i + 1]!;
      if (/^[0-7]{3}$/.test(interior.slice(i + 1, i + 4))) {
        bytes.push(Number.parseInt(interior.slice(i + 1, i + 4), 8));
        i += 3;
        continue;
      }
      const mapa: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12, '"': 34, "\\": 92 };
      if (mapa[sig] !== undefined) {
        bytes.push(mapa[sig]!);
        i++;
        continue;
      }
    }
    const enc = Buffer.from(ch, "utf8");
    for (const b of enc) bytes.push(b);
  }
  return Buffer.from(bytes).toString("utf8");
}

function extraerRutaDestinoBloque(cabecera: string): string | undefined {
  // 1. Preferimos la línea `+++ b/...` o `+++ a/...` (con `-R`, git invierte `a/` y `b/`; inequívoca incluso con espacios/UTF-8)
  for (const linea of cabecera.split("\n")) {
    if (!linea.startsWith("+++ ")) continue;
    const raw = linea.slice(4).trim();
    if (raw === "/dev/null") return undefined;
    const dec = descomillarRutaGit(raw);
    if (dec.startsWith("a/") || dec.startsWith("b/")) return dec.slice(2);
    return undefined;
  }
  // 2. Respaldo sobre la primera línea `a/... b/...` o `b/... a/...` (citada o sin citar)
  const primera = cabecera.split("\n", 1)[0] ?? "";
  const mCitada = /^"(?:[^"\\]|\\.)*"\s+("(?:[^"\\]|\\.)*")$/.exec(primera);
  if (mCitada?.[1]) {
    const dec = descomillarRutaGit(mCitada[1]);
    if (dec.startsWith("a/") || dec.startsWith("b/")) return dec.slice(2);
  }
  const mSimple = /^[ab]\/(.+?) [ab]\/(.+?)$/.exec(primera);
  if (mSimple?.[2]) return mSimple[2];
  return undefined;
}

/** Comprueba que ningún componente de `rutaRel` dentro de `repoReal` sea un symlink ni escape fuera del repositorio. */
async function verificarSinSymlinksEnRuta(repoReal: string, rutaRel: string): Promise<void> {
  validarRutaRelativaSegura(rutaRel);
  const segmentos = rutaRel.split("/");
  let actual = repoReal;
  for (let i = 0; i < segmentos.length; i++) {
    actual = path.join(actual, segmentos[i]!);
    const st = await lstat(actual).catch(() => null);
    if (!st) break;
    if (st.isSymbolicLink()) {
      const destino = await readlink(actual).catch(() => "?");
      throw new Error(`symlink prohibido en ruta de revert (${rutaRel} → ${destino})`);
    }
    const realActual = await realpath(actual);
    if (!estaDentro(repoReal, realActual)) {
      throw new Error(`ruta de revert escapa fuera del repositorio: ${rutaRel}`);
    }
  }
}

/**
 * Verifica que ningún bloque del parche introduzca un symlink (modo `120000` en cabecera, antes de `@@`)
 * que escape fuera de `repoReal` o apunte hacia `.git/` (vector RCE vía `.git/config`/`.git/hooks`).
 * Falla cerrado si no puede parsear con certeza la ruta destino del bloque symlink.
 */
function verificarSymlinksEnParche(diffTexto: string, repoReal: string): void {
  const bloques = diffTexto.split(/^diff --git /m);
  for (const bloque of bloques.slice(1)) {
    const idxHunk = bloque.search(/^@@ /m);
    const cabecera = idxHunk >= 0 ? bloque.slice(0, idxHunk) : bloque;
    const cuerpo = idxHunk >= 0 ? bloque.slice(idxHunk) : "";
    if (!/^(?:new file mode 120000|new mode 120000|index [^\n]+ 120000)/m.test(cabecera)) continue;

    const ruta = extraerRutaDestinoBloque(cabecera);
    if (!ruta) {
      throw new Error("el parche de revert contiene un symlink (120000) cuya ruta no se pudo verificar (fail-closed)");
    }
    validarRutaRelativaSegura(ruta);

    const lineaDestino = cuerpo
      .split("\n")
      .find((l) => l.startsWith("+") && !l.startsWith("+++"));
    const destino = lineaDestino ? lineaDestino.slice(1) : "";
    if (!destino || path.isAbsolute(destino)) {
      throw new Error(`el parche de revert introduce symlink absoluto prohibido en ${ruta}`);
    }
    const resuelto = path.resolve(path.dirname(path.join(repoReal, ruta)), destino);
    if (!estaDentro(repoReal, resuelto)) {
      throw new Error(`el parche de revert introduce symlink fuera del repositorio en ${ruta} → ${destino}`);
    }
    const relDestino = path.relative(repoReal, resuelto);
    if (relDestino.split(path.sep).some((seg) => seg.toLowerCase() === ".git")) {
      throw new Error(`el parche de revert introduce symlink prohibido hacia .git en ${ruta} → ${destino}`);
    }
  }
}

async function validarRaizRepo(repoDir: string): Promise<string> {
  if (!repoDir || typeof repoDir !== "string" || repoDir.includes("\0")) {
    throw new Error("ruta de repositorio inválida");
  }
  const stRaw = await lstat(repoDir).catch(() => null);
  if (!stRaw) throw new Error(`repositorio no existe: ${repoDir}`);
  if (stRaw.isSymbolicLink()) {
    throw new Error(`la raíz del repositorio no puede ser un enlace simbólico: ${repoDir}`);
  }
  if (!stRaw.isDirectory()) throw new Error(`no es un directorio: ${repoDir}`);
  const repoReal = await realpath(repoDir);
  const top = (await git(["rev-parse", "--show-toplevel"], { cwd: repoReal })).toString("utf8").trim();
  const topReal = await realpath(top);
  if (topReal !== repoReal) {
    throw new Error(`la carpeta debe ser la raíz exacta del repositorio git (${topReal})`);
  }
  return repoReal;
}

async function obtenerRamaActual(repoReal: string): Promise<string | null> {
  try {
    const rama = (await git(["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd: repoReal })).toString("utf8").trim();
    return rama || null;
  } catch {
    return null; // detached HEAD
  }
}

function parsearEstadisticasDiff(
  nameStatusRaw: Buffer,
  numstatRaw: Buffer,
): readonly ArchivoRevert[] {
  const estados = new Map<string, "anadido" | "modificado" | "borrado">();
  const partes = nameStatusRaw.toString("utf8").split("\0").filter(Boolean);
  for (let i = 0; i + 1 < partes.length; i += 2) {
    const cod = partes[i]!;
    const ruta = partes[i + 1]!;
    estados.set(ruta, cod === "A" ? "anadido" : cod === "D" ? "borrado" : "modificado");
  }
  const lineasNum = numstatRaw.toString("utf8").split("\0").filter(Boolean);
  const conteos = new Map<string, { anadidas: number; quitadas: number }>();
  for (const linea of lineasNum) {
    const cols = linea.split("\t");
    if (cols.length < 3) continue;
    const a = Number.parseInt(cols[0]!, 10);
    const q = Number.parseInt(cols[1]!, 10);
    const ruta = cols.slice(2).join("\t");
    conteos.set(ruta, {
      anadidas: Number.isFinite(a) ? a : 0,
      quitadas: Number.isFinite(q) ? q : 0,
    });
  }
  const salida: ArchivoRevert[] = [];
  for (const [ruta, tipo] of estados) {
    const c = conteos.get(ruta) ?? { anadidas: 0, quitadas: 0 };
    salida.push({ ruta, tipo, anadidas: c.anadidas, quitadas: c.quitadas });
  }
  return salida.sort((a, b) => (a.ruta < b.ruta ? -1 : a.ruta > b.ruta ? 1 : 0));
}

async function escribirParcheTemporal0600(parche: Buffer): Promise<{ readonly dir: string; readonly ruta: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "esme-revert-2f-"));
  await chmod(dir, 0o700);
  const ruta = path.join(dir, "revert.patch");
  const flags = fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const fh = await open(ruta, flags, 0o600);
  try {
    await fh.writeFile(parche);
    await fh.chmod(0o600);
  } finally {
    await fh.close();
  }
  return { dir, ruta };
}

function vistaPublica(e: EntradaInterna): RevertPreparado {
  return {
    stageId: e.stageId,
    repoReal: e.repoReal,
    ramaActual: e.ramaActual,
    headAntes: e.headAntes,
    objetivoRef: e.objetivoRef,
    objetivoCommit: e.objetivoCommit,
    huellaArbolAntes: e.huellaArbolAntes,
    huellaDiffSha256: e.huellaDiffSha256,
    diffTexto: e.diffTexto,
    archivos: e.archivos,
    estado: e.estado,
    creadoEn: e.creadoEn,
    ...(e.aplicadoEn ? { aplicadoEn: e.aplicadoEn } : {}),
    ...(e.limpiadoEn ? { limpiadoEn: e.limpiadoEn } : {}),
  };
}

/**
 * Gestor de Revert en 2 Fases (`stage` → previsualizar diff/SHA-256 sin mutar → `commit` atómico o `clear`).
 * Mantiene exclusión mutua por repositorio y transición atómica de estado ante concurrencia.
 */
export class GestorRevertDosFases {
  private readonly entradas = new Map<string, EntradaInterna>();
  private readonly bloqueosRepo = new Map<string, Promise<void>>();

  private async conBloqueoRepo<T>(repoReal: string, fn: () => Promise<T>): Promise<T> {
    const previo = this.bloqueosRepo.get(repoReal) ?? Promise.resolve();
    let liberar!: () => void;
    const siguiente = new Promise<void>((r) => { liberar = r; });
    const cola = previo.then(() => siguiente);
    this.bloqueosRepo.set(repoReal, cola);
    await previo;
    try {
      return await fn();
    } finally {
      liberar();
      if (this.bloqueosRepo.get(repoReal) === cola) {
        this.bloqueosRepo.delete(repoReal);
      }
    }
  }

  /**
   * Fase 1 (`stage`): calcula el diff exacto y su SHA-256 para revertir hacia `objetivoRef`,
   * comprueba aplicabilidad en seco (`git apply --check`) y verifica que el árbol real NO mutó ni un byte.
   */
  async stage(o: OpcionesStageRevert): Promise<RevertPreparado> {
    const refValidada = validarRefGit(o.objetivoRef);
    const repoReal = await validarRaizRepo(o.repoDir);
    const ramasProtegidas = [...new Set([...RAMAS_PROTEGIDAS_POR_DEFECTO, ...(o.ramasProtegidas ?? [])])];
    const permitirRamaProtegida = o.permitirRamaProtegida === true;

    const archivosFiltro = o.archivos?.map((a) => validarRutaRelativaSegura(a));

    return await this.conBloqueoRepo(repoReal, async () => {
      const ramaActual = await obtenerRamaActual(repoReal);
      if (!permitirRamaProtegida && esRamaProtegida(ramaActual, ramasProtegidas)) {
        throw new Error(
          `revert bloqueado en rama protegida «${ramaActual}» (pasa permitirRamaProtegida: true solo con confirmación explícita)`,
        );
      }
      const headAntes = (await git(["rev-parse", "--verify", "HEAD"], { cwd: repoReal })).toString("utf8").trim();
      const objetivoCommit = (
        await git(["rev-parse", "--verify", "--end-of-options", `${refValidada}^{commit}`], { cwd: repoReal })
      )
        .toString("utf8")
        .trim();

      if (archivosFiltro) {
        for (const a of archivosFiltro) {
          await verificarSinSymlinksEnRuta(repoReal, a);
        }
      }

      const huellaAntes = await huellaIntegridad(repoReal);
      const filtroArgs = archivosFiltro && archivosFiltro.length > 0 ? ["--", ...archivosFiltro] : [];

      const diffBuffer = await git(
        ["--literal-pathspecs", "diff", "--binary", "--no-ext-diff", "--no-textconv", "--no-renames", "-R", objetivoCommit, ...filtroArgs],
        { cwd: repoReal },
      );
      if (diffBuffer.length > MAX_PATCH_BYTES) {
        throw new Error(`el parche de revert excede el límite máximo (${MAX_PATCH_BYTES} bytes)`);
      }
      const nameStatusRaw = await git(
        ["--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-status", "-z", "-R", objetivoCommit, ...filtroArgs],
        { cwd: repoReal },
      );
      const numstatRaw = await git(
        ["--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--numstat", "-z", "-R", objetivoCommit, ...filtroArgs],
        { cwd: repoReal },
      );

      const archivos = parsearEstadisticasDiff(nameStatusRaw, numstatRaw);
      const rutasAfectadas = archivos.map((a) => a.ruta);
      for (const r of rutasAfectadas) {
        await verificarSinSymlinksEnRuta(repoReal, r);
      }

      const diffTexto = diffBuffer.toString("utf8");
      verificarSymlinksEnParche(diffTexto, repoReal);

      // Dry-run de aplicabilidad (solo lectura) sin tocar el árbol
      if (diffBuffer.length > 0) {
        const tmpPatch = await escribirParcheTemporal0600(diffBuffer);
        try {
          await git(["apply", "--binary", "--whitespace=nowarn", "--check", tmpPatch.ruta], {
            cwd: repoReal,
            techo: path.dirname(repoReal),
          });
        } finally {
          await rm(tmpPatch.dir, { recursive: true, force: true }).catch(() => undefined);
        }
      }

      // Verificación criptográfica de cero mutación durante `stage()`
      const huellaDespuesStage = await huellaIntegridad(repoReal);
      if (huellaDespuesStage.sha256 !== huellaAntes.sha256) {
        throw new Error("invariante roto: el árbol de trabajo cambió durante stage()");
      }

      const stageId = `rev-${randomBytes(6).toString("hex")}`;
      const huellaDiffSha256 = createHash("sha256").update(diffBuffer).digest("hex");
      const entrada: EntradaInterna = {
        stageId,
        repoReal,
        ramaActual,
        headAntes,
        objetivoRef: refValidada,
        objetivoCommit,
        huellaArbolAntes: huellaAntes.sha256,
        huellaDiffSha256,
        diffBuffer,
        diffTexto,
        archivos,
        rutasAfectadas,
        ramasProtegidas,
        permitirRamaProtegida,
        estado: "preparado",
        creadoEn: new Date().toISOString(),
      };
      this.entradas.set(stageId, entrada);
      return vistaPublica(entrada);
    });
  }

  /** Consulta un revert preparado (sin mutar nada). */
  obtener(stageId: string): RevertPreparado | undefined {
    const e = this.entradas.get(stageId);
    return e ? vistaPublica(e) : undefined;
  }

  /**
   * Fase 2A (`commit`): aplica de forma atómica un revert previamente preparado con `stage()`.
   * Falla cerrado ante concurrencia (doble commit), cambios en el árbol desde `stage()`, cambio a rama protegida o symlinks.
   */
  async commit(stageId: string): Promise<ResultadoCommitRevert> {
    const entrada = this.entradas.get(stageId);
    if (!entrada) {
      throw new Error(`stageId de revert no encontrado: ${stageId}`);
    }
    // Transición atómica síncrona ANTES del primer `await` para bloquear carreras concurrentes de doble commit
    if (entrada.estado !== "preparado") {
      throw new Error(`el revert ${stageId} no está en estado "preparado" (estado actual: ${entrada.estado})`);
    }
    entrada.estado = "aplicando";

    try {
      return await this.conBloqueoRepo(entrada.repoReal, async () => {
        // Re-validaciones fail-closed justo antes de mutar
        const repoRealActual = await validarRaizRepo(entrada.repoReal);
        if (repoRealActual !== entrada.repoReal) {
          throw new Error("la ruta real del repositorio cambió desde stage()");
        }
        const ramaActual = await obtenerRamaActual(entrada.repoReal);
        if (!entrada.permitirRamaProtegida && esRamaProtegida(ramaActual, entrada.ramasProtegidas)) {
          throw new Error(`commit de revert bloqueado: la rama actual «${ramaActual}» está protegida`);
        }
        const headActual = (await git(["rev-parse", "--verify", "HEAD"], { cwd: entrada.repoReal })).toString("utf8").trim();
        if (headActual !== entrada.headAntes) {
          throw new Error(`HEAD cambió desde stage() (${entrada.headAntes} → ${headActual}): commit abortado sin mutar`);
        }
        const huellaActual = await huellaIntegridad(entrada.repoReal);
        if (huellaActual.sha256 !== entrada.huellaArbolAntes) {
          throw new Error("el árbol de trabajo cambió desde stage(): commit de revert abortado sin mutar");
        }
        const shaActualParche = createHash("sha256").update(entrada.diffBuffer).digest("hex");
        if (shaActualParche !== entrada.huellaDiffSha256) {
          throw new Error("integridad del parche alterada: commit abortado");
        }
        for (const r of entrada.rutasAfectadas) {
          await verificarSinSymlinksEnRuta(entrada.repoReal, r);
        }
        verificarSymlinksEnParche(entrada.diffTexto, entrada.repoReal);

        const sinCambios = entrada.diffBuffer.length === 0;
        if (!sinCambios) {
          const tmpPatch = await escribirParcheTemporal0600(entrada.diffBuffer);
          try {
            const opts = { cwd: entrada.repoReal, techo: path.dirname(entrada.repoReal) };
            const baseArgs = ["apply", "--binary", "--whitespace=nowarn"];
            await git([...baseArgs, "--check", tmpPatch.ruta], opts);
            await git([...baseArgs, tmpPatch.ruta], opts);
          } finally {
            await rm(tmpPatch.dir, { recursive: true, force: true }).catch(() => undefined);
          }
        }

        const huellaDespues = await huellaIntegridad(entrada.repoReal);
        const aplicadoEn = new Date().toISOString();
        entrada.estado = "aplicado";
        entrada.aplicadoEn = aplicadoEn;
        return {
          ok: true,
          stageId: entrada.stageId,
          repoReal: entrada.repoReal,
          objetivoCommit: entrada.objetivoCommit,
          huellaArbolAntes: entrada.huellaArbolAntes,
          huellaArbolDespues: huellaDespues.sha256,
          huellaDiffSha256: entrada.huellaDiffSha256,
          archivosAplicados: entrada.archivos,
          sinCambios,
          aplicadoEn,
        };
      });
    } catch (err) {
      // Si el commit falló antes de aplicarse, devolvemos a "limpiado" para impedir reintentos sobre estado inconsistente
      if (entrada.estado === "aplicando") {
        entrada.estado = "limpiado";
        entrada.limpiadoEn = new Date().toISOString();
      }
      throw err;
    }
  }

  /**
   * Fase 2B (`clear`): descarta un revert preparado sin mutar jamás el repositorio.
   * Rechaza descartar si está actualmente en medio de un `commit()` o ya fue aplicado.
   */
  clear(stageId: string): ResultadoClearRevert {
    const entrada = this.entradas.get(stageId);
    if (!entrada) {
      throw new Error(`stageId de revert no encontrado: ${stageId}`);
    }
    if (entrada.estado === "aplicando") {
      throw new Error(`no se puede limpiar ${stageId} mientras se está aplicando`);
    }
    if (entrada.estado === "aplicado") {
      throw new Error(`no se puede limpiar ${stageId}: ya fue aplicado`);
    }
    const limpiadoEn = new Date().toISOString();
    entrada.estado = "limpiado";
    entrada.limpiadoEn = limpiadoEn;
    return { ok: true, stageId, estado: "limpiado", limpiadoEn };
  }
}
