// Caché incremental de mutación por huella: guarda y reutiliza veredictos de mutantes cuya clave determinista
// `sha256(contenidoArchivo + "\0" + rotura.id + "\0" + huellaArchivosPruebaDirectos)` coincide exactamente,
// evitando re-ejecutar mutantes sin cambios en rondas 2 y 3 de refuerzo con 100 % de exactitud.
// Garantiza:
//  - nunca cachea resultados transitorios (`tiempo`, `interrumpida`, `inestable`, `error`, `desfasada`);
//  - escrituras atómicas (temporal + rename) seguras frente a trabajadores concurrentes (`paralelo > 1`);
//  - si cambia el archivo fuente, cualquier prueba que lo alcance, sus ayudas importadas o la configuración de pruebas, invalida.
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { encontrarPruebasDirectas } from "./corredores.js";
import type { ResultadoRotura, Rotura } from "./tipos.js";

const IGNORAR_DIRS = new Set(["node_modules", ".git", "dist", "out", "build", ".next", ".cache"]);
const ES_CODIGO_JS = /\.(?:[cm]?[jt]sx?)$/;
const ES_DECLARACION_TS = /\.d\.[cm]?ts$/i;
const ES_PRUEBA_JS = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const PRIORIDAD_EXT = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"] as const;
const CONFIGS_RAIZ = [
  "package.json",
  "tsconfig.json",
  "vitest.config.ts",
  "vitest.config.js",
  "vitest.config.mjs",
  "vitest.config.mts",
  "vitest.config.cjs",
] as const;

const norm = (p: string) => p.split(path.sep).join("/");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Clave determinista obligatoria de un mutante: `sha256(contenidoArchivo + "\0" + roturaId + "\0" + huellaArchivosPruebaDirectos)`. */
export function claveMutante(contenidoArchivo: string, roturaId: string, huellaArchivosPruebaDirectos: string): string {
  return createHash("sha256")
    .update(contenidoArchivo)
    .update("\0")
    .update(roturaId)
    .update("\0")
    .update(huellaArchivosPruebaDirectos)
    .digest("hex");
}

export type HuellaPruebasArchivo = {
  /** Huella determinista de las pruebas y dependencias que cubren al archivo (va en `claveMutante`). */
  readonly huella: string;
  /** Huella del entorno base del archivo (configuración, dependencias locales del código, estrategia y apartadas). */
  readonly huellaBaseEntorno: string;
  /** Archivos de prueba directos que importan `archivo`. */
  readonly archivosPruebaDirectos: readonly string[];
  /** Todos los archivos de prueba que alcanzan `archivo` (directos y transitivos). */
  readonly archivosPruebaRelacionados: readonly string[];
  /** Huella individual (contenido + ayudas importadas) de cada archivo de prueba, para certificar `atrapada` al añadir tests nuevos. */
  readonly huellaPorPrueba: ReadonlyMap<string, string>;
};

export type OpcionesHuellaPruebas = {
  readonly estrategia?: "vitest-relacionadas" | "orden";
  readonly orden?: string;
  readonly apartadas?: readonly string[];
  readonly entorno?: Readonly<Record<string, string>>;
  readonly aislarHome?: boolean;
};

/** Cubre `from "./x"`, `import "./setup.js"` (side-effect), `import("./x")` y `require("./x")`. */
const RE_IMPORT_LOCAL = /(?:(?:from|import)\s+|(?:import|require)\s*\(\s*)["'](\.[^"']+)["']/g;

function extraerImportsRelativos(texto: string): string[] {
  const res: string[] = [];
  RE_IMPORT_LOCAL.lastIndex = 0;
  for (let m = RE_IMPORT_LOCAL.exec(texto); m; m = RE_IMPORT_LOCAL.exec(texto)) {
    if (m[1]) res.push(m[1]);
  }
  return res;
}

function resolverImportEnIndice(
  desdeRel: string,
  spec: string,
  indiceSinExt: ReadonlyMap<string, string>,
  todosSet: ReadonlySet<string>,
): string | undefined {
  const dir = path.posix.dirname(desdeRel);
  const unido = path.posix.normalize(dir === "." ? spec : `${dir}/${spec}`);
  if (unido.startsWith("..")) return undefined;
  if (todosSet.has(unido)) return unido;
  const sinExt = unido.replace(ES_CODIGO_JS, "");
  return indiceSinExt.get(sinExt) ?? indiceSinExt.get(`${sinExt}/index`);
}

async function listarArchivosProyecto(carpeta: string): Promise<string[]> {
  const raiz = path.resolve(carpeta);
  const lista: string[] = [];
  async function recorrer(dir: string): Promise<void> {
    const entradas = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entradas) {
      if (IGNORAR_DIRS.has(e.name) || e.name.startsWith(".esme-informe-")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { await recorrer(full); continue; }
      if (!e.isFile()) continue;
      lista.push(norm(path.relative(raiz, full)));
    }
  }
  await recorrer(raiz);
  lista.sort();
  return lista;
}

/**
 * Calcula la huella determinista de los archivos de prueba que ejercitan `archivo` en `carpeta`.
 * - En `vitest-relacionadas`: incluye pruebas directas, pruebas transitivas que importan `archivo`, ayudas locales importadas
 *   por esas pruebas, dependencias locales del archivo y ficheros de configuración (`package.json`, `vitest.config.*`, `tsconfig.json`).
 * - En `orden` (o cuando no hay importaciones JS/TS detectables): incluye la orden y el contenido de todos los archivos del
 *   proyecto salvo `archivo` mismo, garantizando 100 % de exactitud.
 */
export async function huellaPruebasDirectas(
  carpeta: string,
  archivo: string,
  o: OpcionesHuellaPruebas = {},
): Promise<HuellaPruebasArchivo> {
  const raiz = path.resolve(carpeta);
  const archivoNorm = norm(path.relative(raiz, path.resolve(raiz, archivo)));
  const estrategia = o.estrategia ?? "vitest-relacionadas";
  const orden = o.orden ?? "";
  const apartadas = [...(o.apartadas ?? [])].sort();

  const todosArchivos = await listarArchivosProyecto(raiz);
  const todosSet = new Set(todosArchivos);
  const archivosJs = todosArchivos.filter((f) => ES_CODIGO_JS.test(f) && !ES_DECLARACION_TS.test(f));
  const directos = await encontrarPruebasDirectas(raiz, archivoNorm);

  // Leemos una vez los archivos JS/TS para construir grafo local y hashes sin re-leer del disco.
  const contenidos = new Map<string, string>();
  const hashes = new Map<string, string>();

  await Promise.all(archivosJs.map(async (rel) => {
    const txt = await readFile(path.join(raiz, rel), "utf8").catch(() => "");
    contenidos.set(rel, txt);
    hashes.set(rel, sha256(txt));
  }));

  // Construcción determinista de `indiceSinExt` con prioridad explícita de extensiones (excluyendo `.d.ts`).
  const prioridadDe = (rel: string): number => {
    const ext = path.posix.extname(rel).toLowerCase();
    const idx = (PRIORIDAD_EXT as readonly string[]).indexOf(ext);
    return idx >= 0 ? idx : PRIORIDAD_EXT.length;
  };
  const indiceSinExt = new Map<string, string>();
  for (const rel of archivosJs) {
    const clave = rel.replace(ES_CODIGO_JS, "");
    const previo = indiceSinExt.get(clave);
    if (!previo || prioridadDe(rel) < prioridadDe(previo)) indiceSinExt.set(clave, rel);
  }

  const forward = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  for (const rel of archivosJs) {
    const deps = new Set<string>();
    for (const spec of extraerImportsRelativos(contenidos.get(rel) ?? "")) {
      const target = resolverImportEnIndice(rel, spec, indiceSinExt, todosSet);
      if (target && target !== rel) deps.add(target);
    }
    const lista = [...deps].sort();
    forward.set(rel, lista);
    for (const t of lista) {
      const rev = reverse.get(t);
      if (rev) rev.push(rel);
      else reverse.set(t, [rel]);
    }
  }

  const hashArchivo = async (rel: string): Promise<string | undefined> => {
    const ya = hashes.get(rel);
    if (ya !== undefined) return ya;
    const buf = await readFile(path.join(raiz, rel)).catch(() => undefined);
    if (!buf) return undefined;
    const h = createHash("sha256").update(buf).digest("hex");
    hashes.set(rel, h);
    return h;
  };

  // Configuraciones de raíz que pueden cambiar cómo corren las pruebas.
  const configHashes: string[] = [];
  for (const cfg of CONFIGS_RAIZ) {
    if (await stat(path.join(raiz, cfg)).then((s) => s.isFile(), () => false)) {
      const h = await hashArchivo(cfg);
      if (h) configHashes.push(`${cfg}:${h}`);
    }
  }

  // Dependencias locales del archivo fuente (excluyendo `archivoNorm`, que ya va en `contenidoArchivo`).
  const depsCodigo = new Set<string>();
  const colaCodigo = [...(forward.get(archivoNorm) ?? [])];
  while (colaCodigo.length > 0) {
    const cur = colaCodigo.shift()!;
    if (cur === archivoNorm || depsCodigo.has(cur)) continue;
    depsCodigo.add(cur);
    for (const nxt of forward.get(cur) ?? []) if (!depsCodigo.has(nxt) && nxt !== archivoNorm) colaCodigo.push(nxt);
  }
  const depsCodigoOrdenadas = [...depsCodigo].sort();

  // Entorno base compartido por el archivo (si cambia algo aquí, ninguna entrada previa ni certificada vale).
  const baseHash = createHash("sha256");
  const aislarHome = o.aislarHome ?? true;
  const envEntradas = Object.entries(o.entorno ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  baseHash.update(`estrategia:${estrategia}\0orden:${orden}\0aislarHome:${String(aislarHome)}\0apartadas:${apartadas.join(",")}\0`);
  for (const [k, v] of envEntradas) baseHash.update(`env:${k}=${v}\0`);
  for (const ch of configHashes) baseHash.update(`cfg:${ch}\0`);
  for (const d of depsCodigoOrdenadas) baseHash.update(`dep:${d}:${(await hashArchivo(d)) ?? ""}\0`);
  const huellaBaseEntorno = baseHash.digest("hex");

  // Pruebas que alcanzan `archivoNorm` (directas + transitivas en grafo inverso).
  const alcanzables = new Set<string>(directos);
  const visitadosRev = new Set<string>([archivoNorm]);
  const colaRev = [archivoNorm];
  while (colaRev.length > 0) {
    const cur = colaRev.shift()!;
    for (const imp of reverse.get(cur) ?? []) {
      if (visitadosRev.has(imp)) continue;
      visitadosRev.add(imp);
      if (ES_PRUEBA_JS.test(imp)) alcanzables.add(imp);
      colaRev.push(imp);
    }
  }
  const archivosPruebaRelacionados = [...alcanzables].sort();

  // Huella individual de cada archivo de prueba (su contenido + ayudas/módulos/fixtures locales importados, salvo `archivoNorm`).
  const huellaPorPrueba = new Map<string, string>();
  const depsDePrueba = (prueba: string): string[] => {
    const vis = new Set<string>([prueba]);
    const q = [...(forward.get(prueba) ?? [])];
    while (q.length > 0) {
      const cur = q.shift()!;
      if (cur === archivoNorm || vis.has(cur)) continue;
      vis.add(cur);
      for (const nxt of forward.get(cur) ?? []) if (nxt !== archivoNorm && !vis.has(nxt)) q.push(nxt);
    }
    return [...vis].sort();
  };
  for (const p of archivosPruebaRelacionados) {
    const h = createHash("sha256");
    for (const f of depsDePrueba(p)) h.update(`${f}\0${(await hashArchivo(f)) ?? ""}\n`);
    huellaPorPrueba.set(p, h.digest("hex"));
  }

  // Huella global de pruebas para `claveMutante`.
  const hPruebas = createHash("sha256");
  hPruebas.update(`base:${huellaBaseEntorno}\0`);
  if (estrategia === "orden" || archivosPruebaRelacionados.length === 0) {
    // Sin grafo de pruebas vitest, hasheamos todos los demás archivos del proyecto para exactitud 100 %.
    hPruebas.update("modo:proyecto-completo\0");
    for (const rel of todosArchivos) {
      if (rel === archivoNorm) continue;
      const h = await hashArchivo(rel);
      if (h) hPruebas.update(`${rel}\0${h}\n`);
    }
  } else {
    hPruebas.update("modo:relacionadas\0");
    for (const p of archivosPruebaRelacionados) {
      hPruebas.update(`${p}\0${huellaPorPrueba.get(p) ?? ""}\n`);
    }
  }

  return {
    huella: hPruebas.digest("hex"),
    huellaBaseEntorno,
    archivosPruebaDirectos: directos,
    archivosPruebaRelacionados,
    huellaPorPrueba,
  };
}

type EntradaCachePrimaria = {
  readonly version: 1;
  readonly roturaId: string;
  readonly estado: "atrapada" | "viva";
  readonly pruebasQueFallaron?: readonly string[];
};

type EntradaCacheCertificada = {
  readonly version: 1;
  readonly roturaId: string;
  readonly estado: "atrapada";
  readonly pruebasQueFallaron: readonly string[];
  /** Mapa `archivoDePrueba -> huellaPorPrueba` de las pruebas que atraparon este mutante. */
  readonly archivosCertificados: Readonly<Record<string, string>>;
};

export type EstadisticasCacheMutantes = {
  readonly carpeta: string;
  aciertos: number;
  fallos: number;
  guardados: number;
};

async function escribirJsonAtomico(destino: string, valor: unknown): Promise<void> {
  await mkdir(path.dirname(destino), { recursive: true });
  const tmp = `${destino}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  try {
    await writeFile(tmp, `${JSON.stringify(valor)}\n`, "utf8");
    await rename(tmp, destino);
  } catch {
    await rm(tmp, { force: true }).catch(() => undefined);
  }
}

function archivosDeFallos(pruebasQueFallaron: readonly string[]): string[] {
  const res = new Set<string>();
  for (const f of pruebasQueFallaron) {
    const idx = f.indexOf("::");
    if (idx <= 0) continue;
    const rel = norm(f.slice(0, idx));
    if (rel && !rel.startsWith("orden:")) res.add(rel);
  }
  return [...res].sort();
}

/** Almacén en disco de veredictos de mutantes indexado por huella determinista. */
export class CacheMutantes {
  constructor(readonly carpeta: string) {}

  private rutaPrimaria(clave: string): string {
    return path.join(this.carpeta, "v1", clave.slice(0, 2), `${clave}.json`);
  }

  private rutaCertificada(contenidoArchivo: string, roturaId: string, huellaBaseEntorno: string): string {
    const k = claveMutante(contenidoArchivo, roturaId, `cert:${huellaBaseEntorno}`);
    return path.join(this.carpeta, "v1", "cert", k.slice(0, 2), `${k}.json`);
  }

  async buscar(p: {
    readonly clave: string;
    readonly contenidoArchivo: string;
    readonly rotura: Rotura;
    readonly apartadas: ReadonlySet<string>;
    readonly huellaPruebas: HuellaPruebasArchivo;
  }): Promise<ResultadoRotura | undefined> {
    // 1) Búsqueda exacta por `claveMutante(contenidoArchivo, rotura.id, huellaArchivosPruebaDirectos)`.
    try {
      const crudo = await readFile(this.rutaPrimaria(p.clave), "utf8");
      const j = JSON.parse(crudo) as Partial<EntradaCachePrimaria>;
      if (j.version === 1 && j.roturaId === p.rotura.id && (j.estado === "atrapada" || j.estado === "viva")) {
        if (j.estado === "viva") return { rotura: p.rotura, estado: "viva", ms: 0 };
        const fallos = Array.isArray(j.pruebasQueFallaron) ? j.pruebasQueFallaron.filter((x): x is string => typeof x === "string" && !p.apartadas.has(x)) : [];
        if (fallos.length > 0) return { rotura: p.rotura, estado: "atrapada", pruebasQueFallaron: fallos, ms: 0 };
      }
    } catch { /* fallo de caché normal */ }

    // 2) Certificación incremental para mutantes ya `atrapada`: si se añadió un archivo de prueba nuevo sin tocar
    //    los archivos de prueba que ya atrapaban esta rotura (ni el código ni sus dependencias), sigue 100 % atrapada.
    if (p.huellaPruebas.huellaPorPrueba.size === 0) return undefined;
    try {
      const crudo = await readFile(this.rutaCertificada(p.contenidoArchivo, p.rotura.id, p.huellaPruebas.huellaBaseEntorno), "utf8");
      const c = JSON.parse(crudo) as Partial<EntradaCacheCertificada>;
      if (c.version !== 1 || c.estado !== "atrapada" || c.roturaId !== p.rotura.id) return undefined;
      if (!Array.isArray(c.pruebasQueFallaron) || !c.archivosCertificados || typeof c.archivosCertificados !== "object") return undefined;
      const entradas = Object.entries(c.archivosCertificados);
      if (entradas.length === 0) return undefined;
      for (const [rutaPrueba, huellaEsperada] of entradas) {
        if (p.huellaPruebas.huellaPorPrueba.get(rutaPrueba) !== huellaEsperada) return undefined;
      }
      const fallos = c.pruebasQueFallaron.filter((x): x is string => typeof x === "string" && !p.apartadas.has(x));
      if (fallos.length === 0) return undefined;
      return { rotura: p.rotura, estado: "atrapada", pruebasQueFallaron: fallos, ms: 0 };
    } catch {
      return undefined;
    }
  }

  async guardar(p: {
    readonly clave: string;
    readonly contenidoArchivo: string;
    readonly resultado: ResultadoRotura;
    readonly huellaPruebas: HuellaPruebasArchivo;
  }): Promise<boolean> {
    if (p.resultado.estado !== "atrapada" && p.resultado.estado !== "viva") return false;
    const primaria: EntradaCachePrimaria = {
      version: 1,
      roturaId: p.resultado.rotura.id,
      estado: p.resultado.estado,
      ...(p.resultado.estado === "atrapada" && p.resultado.pruebasQueFallaron ? { pruebasQueFallaron: [...p.resultado.pruebasQueFallaron] } : {}),
    };
    await escribirJsonAtomico(this.rutaPrimaria(p.clave), primaria);

    if (p.resultado.estado === "atrapada" && p.resultado.pruebasQueFallaron && p.resultado.pruebasQueFallaron.length > 0) {
      const archivos = archivosDeFallos(p.resultado.pruebasQueFallaron);
      if (archivos.length > 0 && archivos.every((a) => p.huellaPruebas.huellaPorPrueba.has(a))) {
        const archivosCertificados: Record<string, string> = {};
        for (const a of archivos) archivosCertificados[a] = p.huellaPruebas.huellaPorPrueba.get(a)!;
        const cert: EntradaCacheCertificada = {
          version: 1,
          roturaId: p.resultado.rotura.id,
          estado: "atrapada",
          pruebasQueFallaron: [...p.resultado.pruebasQueFallaron],
          archivosCertificados,
        };
        await escribirJsonAtomico(this.rutaCertificada(p.contenidoArchivo, p.resultado.rotura.id, p.huellaPruebas.huellaBaseEntorno), cert);
      }
    }
    return true;
  }
}
