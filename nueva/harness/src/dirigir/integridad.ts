// «Nada fuera de la copia cambió»: la huella de la carpeta real antes y después del trabajo.
// Cuenta: los archivos de trabajo (contenido y permisos; en `node_modules` solo nombre, tamaño y fecha), los enlaces (con su destino,
// sin seguirlos) y, de git, el HEAD, las ramas y etiquetas (`refs`, `packed-refs`) y la configuración. NO cuenta lo que git escribe
// solo al crear o quitar una copia de trabajo (el registro del worktree, el índice, los objetos): eso es del motor, no de la persona.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readFile, readlink } from "node:fs/promises";
import path from "node:path";

export type HuellaIntegridad = { readonly sha256: string; readonly entradas: number; /** ruta → resumen de esa entrada (para decir QUÉ cambió entre dos huellas). */ readonly detalle: ReadonlyMap<string, string> };

const SOLO_ESTADO = new Set(["node_modules"]);
const hashArchivo = (p: string): Promise<string> => new Promise((res, rej) => {
  const h = createHash("sha256");
  createReadStream(p).on("data", (c) => h.update(c)).on("error", rej).on("end", () => res(h.digest("hex")));
});

const esRefPuntoEsme = (ref: string): boolean => ref === "refs/esme/puntos" || ref.startsWith("refs/esme/puntos/");

/**
 * Lee HEAD, config y todas las referencias reales (combinando `packed-refs` + `refs/` sueltas con precedencia suelta,
 * excluyendo `refs/esme/puntos/`). Así un `git pack-refs` o `git gc` que empaquete ramas existentes o puntos ocultos
 * de Esme nunca produce falsos positivos en `carpetaIntacta`.
 */
async function refsDeGit(gitDir: string, detalle: Map<string, string>): Promise<void> {
  for (const f of ["HEAD", "config"]) {
    const c = await readFile(path.join(gitDir, f), "utf8").catch(() => undefined);
    if (c !== undefined) detalle.set(`.git/${f}`, `G ${createHash("sha256").update(c).digest("hex")}`);
  }
  const refs = new Map<string, string>();
  const packed = await readFile(path.join(gitDir, "packed-refs"), "utf8").catch(() => undefined);
  if (packed !== undefined) {
    let ultimaRef: string | undefined;
    for (const linea of packed.split("\n")) {
      const l = linea.trim();
      if (!l || l.startsWith("#")) continue;
      if (l.startsWith("^")) {
        if (ultimaRef && !esRefPuntoEsme(ultimaRef)) {
          refs.set(ultimaRef, `${refs.get(ultimaRef) ?? ""}\n${l}`);
        }
        continue;
      }
      const sp = l.indexOf(" ");
      if (sp <= 0) continue;
      const oid = l.slice(0, sp).trim();
      const ref = l.slice(sp + 1).trim();
      ultimaRef = ref;
      if (!esRefPuntoEsme(ref)) refs.set(ref, oid);
    }
  }
  const rec = async (rel: string): Promise<void> => {
    const entradas = await readdir(path.join(gitDir, rel), { withFileTypes: true }).catch(() => []);
    for (const e of entradas.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const x = `${rel}/${e.name}`;
      if (esRefPuntoEsme(x)) continue;
      if (e.isDirectory()) await rec(x);
      else {
        const valor = (await readFile(path.join(gitDir, x), "utf8").catch(() => "")).trim();
        refs.set(x, valor);
      }
    }
  };
  await rec("refs");
  for (const [ref, valor] of [...refs].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    detalle.set(`.git/${ref}`, `G ${createHash("sha256").update(valor).digest("hex")}`);
  }
}

export async function huellaIntegridad(dir: string): Promise<HuellaIntegridad> {
  const detalle = new Map<string, string>();
  const recorrer = async (rel: string, soloEstado: boolean): Promise<void> => {
    const entradas = (await readdir(path.join(dir, rel), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entradas) {
      if (rel === "" && e.name === ".git") continue; // de git se cuenta solo lo que es de la persona (más abajo)
      const x = rel ? `${rel}/${e.name}` : e.name;
      const p = path.join(dir, x);
      const s = await lstat(p);
      const estado = soloEstado || SOLO_ESTADO.has(e.name);
      if (s.isSymbolicLink()) detalle.set(x, `L ${await readlink(p)}`);
      else if (s.isDirectory()) { detalle.set(x, "D"); await recorrer(x, estado); }
      else if (s.isFile()) detalle.set(x, estado ? `S ${s.size} ${Math.trunc(s.mtimeMs)}` : `F ${(s.mode & 0o777).toString(8)} ${await hashArchivo(p)}`);
      else detalle.set(x, `O ${s.mode.toString(8)}`);
    }
  };
  await recorrer("", false);
  const g = path.join(dir, ".git");
  const sg = await lstat(g).catch(() => undefined);
  if (sg?.isDirectory()) await refsDeGit(g, detalle);
  else if (sg?.isFile()) detalle.set(".git", `F ${(await readFile(g, "utf8").catch(() => "")).trim()}`);
  const h = createHash("sha256");
  for (const [ruta, d] of [...detalle].sort((a, b) => (a[0] < b[0] ? -1 : 1))) h.update(`${ruta}\u0000${d}\n`);
  return { sha256: h.digest("hex"), entradas: detalle.size, detalle };
}

/** Qué cambió entre dos huellas (hasta `tope` líneas). */
export function diferenciaIntegridad(antes: HuellaIntegridad, despues: HuellaIntegridad, tope = 20): string[] {
  const r: string[] = [];
  for (const [ruta, d] of despues.detalle) {
    const a = antes.detalle.get(ruta);
    if (a === undefined) r.push(`nuevo: ${ruta}`);
    else if (a !== d) r.push(`cambiado: ${ruta}`);
  }
  for (const ruta of antes.detalle.keys()) if (!despues.detalle.has(ruta)) r.push(`borrado: ${ruta}`);
  return r.slice(0, tope);
}

/**
 * La única marca del motor que se tolera, y solo si es una CARPETA VACÍA nueva: `.claude/.cc-writes`. La crea el aislamiento de Claude Code
 * en la raíz del repositorio cuando la copia de trabajo es un worktree de git (descubierto al probar «dirigir» con Claude de verdad). Ningún
 * archivo, ni siquiera dentro de esa carpeta, se tolera: un archivo ahí sí cuenta como un cambio de verdad.
 */
const CACHE_DE_HERRAMIENTA = /^(?:node_modules\/)?\.(?:vite-temp|vite|vitest-cache|cache|parcel-cache|turbo)(?:\/|$)/;

/**
 * Separa lo que cambió en tres: lo REAL (cuenta contra «tu carpeta no cambió»), las marcas del motor TOLERADAS y las cachés de herramientas AJENAS.
 *  - Marca tolerada: solo una CARPETA VACÍA nueva, `.claude/.cc-writes`. La crea el aislamiento de Claude Code en la raíz del repositorio cuando la
 *    copia de trabajo es un worktree de git (descubierto al probar «dirigir» con Claude de verdad). Ningún archivo, ni siquiera dentro de esa
 *    carpeta, se tolera: un archivo ahí sí cuenta como un cambio de verdad.
 *  - Caché ajena: `node_modules/.vite-temp`, `.vite`, `.vitest-cache`, `.cache`…: las escribe quien corre las pruebas en la carpeta real (la persona
 *    mientras Esme trabaja), no el cambio ni Esme. Se dicen aparte y no tumban la condición.
 */
export function separarMarcasDelMotor(antes: HuellaIntegridad, despues: HuellaIntegridad, tope = 20): { reales: string[]; toleradas: string[]; ajenas: string[] } {
  const reales: string[] = [], toleradas: string[] = [], ajenas: string[] = [];
  for (const c of diferenciaIntegridad(antes, despues, Number.MAX_SAFE_INTEGER)) {
    const [tipo, ruta] = [c.slice(0, c.indexOf(":")), c.slice(c.indexOf(":") + 2)];
    if (CACHE_DE_HERRAMIENTA.test(ruta)) { ajenas.push(c); continue; }
    const esMarca = tipo === "nuevo" && despues.detalle.get(ruta) === "D" && (ruta === ".claude" || ruta === ".claude/.cc-writes" || ruta.startsWith(".claude/.cc-writes/"));
    // `.claude` solo se tolera si dentro no hay nada más que esas carpetas vacías
    const contenido = ruta === ".claude" ? [...despues.detalle].filter(([k]) => k.startsWith(".claude/")).every(([k, v]) => v === "D" && (k === ".claude/.cc-writes" || k.startsWith(".claude/.cc-writes/"))) : true;
    (esMarca && contenido ? toleradas : reales).push(c);
  }
  return { reales: reales.slice(0, tope), toleradas: toleradas.slice(0, tope), ajenas: ajenas.slice(0, tope) };
}
