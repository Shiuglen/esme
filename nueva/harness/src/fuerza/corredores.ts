// Cómo se prueba una copia. Dos estrategias:
//  - «vitest-relacionadas»: `vitest related <archivo>` (solo las pruebas que importan el archivo roto) con informe JSON, para saber
//    qué pruebas fallaron, apartar las inestables y repetir solo lo que falló;
//  - «orden»: la orden de pruebas que deduce el detector del motor (`npm run test`, pytest, cargo test, go test, make…), entera.
// Un corredor devuelve una `Ejecucion`; decidir si la rotura quedó atrapada, viva o sin juzgar es cosa de `medir.ts`.
import { readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { detectarPlan } from "../verificacion/detectar.js";
import { lanzarEnCopia } from "./aislar.js";
import type { Aislamiento } from "../aislamiento/index.js";
import type { CopiaDeMedicion } from "./copias.js";
import type { Estrategia } from "./tipos.js";

export type EstadoEjecucion = "paso" | "fallo" | "no-compila" | "tiempo" | "sin-pruebas" | "interrumpida" | "error";

export type Ejecucion = {
  readonly estado: EstadoEjecucion;
  /** Pruebas que fallaron: «archivo de prueba::nombre»; si es una orden entera, «orden: código N». */
  readonly fallos: readonly string[];
  /** Archivos de prueba con algún fallo (para repetir solo esos). */
  readonly ficheros: readonly string[];
  readonly pruebas: number;
  readonly ms: number;
  readonly detalle?: string;
};

export type ContextoCorredor = {
  readonly copia: CopiaDeMedicion;
  readonly plazoMs: number;
  readonly entorno: Readonly<Record<string, string>>;
  readonly trabajadores: number;
  readonly aislarHome?: boolean;
  /** Con aislamiento, las pruebas corren dentro (sin red, con el sistema en solo lectura y HOME vacío). */
  readonly aislamiento?: Aislamiento;
  readonly dependenciasReales?: readonly string[];
  readonly senal?: AbortSignal;
};

export type Corredor = {
  readonly nombre: Exclude<Estrategia, "sin-orden">;
  /** Corre las pruebas que miran a `archivo` (o todas, con una orden). Con `parar`, se detiene en el primer fallo (más rápido, informa de uno solo). */
  correr(archivo: string, c: ContextoCorredor, o?: { readonly parar?: boolean }): Promise<Ejecucion>;
  /** Repite SOLO lo que falló en `previa`. */
  repetir(archivo: string, previa: Ejecucion, c: ContextoCorredor): Promise<Ejecucion>;
};

export type EstrategiaDetectada =
  | { readonly estrategia: "vitest-relacionadas"; readonly motivo: string }
  | { readonly estrategia: "orden"; readonly orden: string; readonly motivo: string }
  | { readonly estrategia: "sin-orden"; readonly motivo: string };

const SINTAXIS = /Transform failed|SyntaxError|ParseError|PARSE_ERROR|Parse failure|Unexpected (?:token|identifier|end of|keyword|character)|Failed to parse|Cannot parse|Parse error/i;
const IDS_ORDEN_DE_PRUEBAS = new Set(["test", "pytest", "cargo-test", "go-test", "make-test", "make-check", "esme-verificar"]);

async function existe(p: string): Promise<boolean> { return stat(p).then(() => true, () => false); }

/** Qué estrategia usar en una carpeta: vitest si lo tiene, si no la orden de pruebas del detector del motor. */
export async function detectarEstrategia(carpeta: string, o: { estrategia?: "auto" | "vitest-relacionadas" | "orden"; orden?: string } = {}): Promise<EstrategiaDetectada> {
  const eleccion = o.estrategia ?? "auto";
  if (eleccion === "orden" && o.orden) return { estrategia: "orden", orden: o.orden, motivo: "orden dada por quien pide la medición" };
  if (eleccion !== "orden") {
    let usaVitest = false;
    try {
      const pj = JSON.parse(await readFile(path.join(carpeta, "package.json"), "utf8")) as { dependencies?: object; devDependencies?: object; scripts?: Record<string, string> };
      usaVitest = "vitest" in (pj.dependencies ?? {}) || "vitest" in (pj.devDependencies ?? {}) || Object.values(pj.scripts ?? {}).some((s) => /\bvitest\b/.test(s));
    } catch { /* sin package.json legible */ }
    if (usaVitest && (await existe(path.join(carpeta, "node_modules", ".bin", "vitest")))) return { estrategia: "vitest-relacionadas", motivo: "el proyecto usa vitest y lo tiene instalado: se corren solo las pruebas relacionadas con el archivo" };
    if (eleccion === "vitest-relacionadas") return { estrategia: "sin-orden", motivo: "se pidió vitest y la carpeta no lo tiene instalado" };
  }
  if (o.orden) return { estrategia: "orden", orden: o.orden, motivo: "orden dada por quien pide la medición" };
  const plan = await detectarPlan(carpeta);
  const pruebas = plan.comprobaciones.filter((c) => IDS_ORDEN_DE_PRUEBAS.has(c.id));
  if (pruebas.length === 0) return { estrategia: "sin-orden", motivo: "no se detectó ninguna orden de pruebas (ni script «test», ni pytest, ni cargo, ni go, ni make, ni .esme/verificar)" };
  return { estrategia: "orden", orden: pruebas.map((c) => c.orden).join(" && "), motivo: `la orden de pruebas que detecta el motor (${pruebas.map((c) => c.origen).join(", ")})` };
}

// ------------------------------------------------------------------------------------------------ vitest

type InformeVitest = {
  numTotalTests?: number;
  testResults?: { name: string; status: string; message?: string; assertionResults?: { fullName?: string; title?: string; status: string; failureMessages?: string[] }[] }[];
};

let contador = 0;

async function correrVitest(args: readonly string[], c: ContextoCorredor): Promise<Ejecucion> {
  // el informe va DENTRO de la copia del proyecto: dentro del aislamiento es lo único que se puede escribir
  const informe = path.join(c.copia.proyecto, `.esme-informe-${process.pid}-${++contador}.json`);
  await rm(informe, { force: true });
  const bin = path.join(c.copia.proyecto, "node_modules", ".bin", "vitest");
  const r = await lanzarEnCopia(
    [bin, ...args, "--reporter=json", `--outputFile=${informe}`, "--fsModuleCache=false", `--maxWorkers=${c.trabajadores}`], c,
  );
  if (r.abortado) return { estado: "interrumpida", fallos: [], ficheros: [], pruebas: 0, ms: r.ms };
  if (r.vencio) return { estado: "tiempo", fallos: [], ficheros: [], pruebas: 0, ms: r.ms, detalle: `pasó del plazo de ${Math.round(c.plazoMs / 1000)} s` };
  if (r.errorAlLanzar) return { estado: "error", fallos: [], ficheros: [], pruebas: 0, ms: r.ms, detalle: r.errorAlLanzar };
  let j: InformeVitest;
  try { j = JSON.parse(await readFile(informe, "utf8")) as InformeVitest; }
  catch {
    if (/No test files found|no test files/i.test(r.salida)) return { estado: "sin-pruebas", fallos: [], ficheros: [], pruebas: 0, ms: r.ms, detalle: "ninguna prueba importa este archivo" };
    return { estado: SINTAXIS.test(r.salida) ? "no-compila" : "error", fallos: [], ficheros: [], pruebas: 0, ms: r.ms, detalle: r.salida.slice(-400) };
  } finally { await rm(informe, { force: true }); }

  const fallos: string[] = [], ficheros = new Set<string>();
  let noCompila = false;
  for (const t of j.testResults ?? []) {
    const rel = path.relative(c.copia.proyecto, t.name);
    const casos = t.assertionResults ?? [];
    for (const a of casos) if (a.status === "failed") { fallos.push(`${rel}::${a.fullName ?? a.title ?? "?"}`); ficheros.add(rel); }
    if (t.status === "failed" && casos.length === 0) { // el archivo de prueba ni cargó
      fallos.push(`${rel}::(no carga)`);
      ficheros.add(rel);
      if (SINTAXIS.test(t.message ?? "")) noCompila = true;
    }
  }
  const pruebas = j.numTotalTests ?? 0;
  if (fallos.length > 0) return { estado: noCompila ? "no-compila" : "fallo", fallos, ficheros: [...ficheros], pruebas, ms: r.ms };
  // Sin ninguna prueba fallida en el informe pero con vitest terminando mal: el proceso de pruebas murió (una rotura que lo mata, una señal) o no pudo
  // correr. No es una prueba que atrapa la rotura ni un verde: no se puede juzgar, y se dice.
  if (r.codigo !== 0) return { estado: "error", fallos: [], ficheros: [], pruebas, ms: r.ms, detalle: `vitest terminó con ${r.senal ? `la señal ${r.senal}` : `código ${r.codigo}`} sin informar de ninguna prueba fallida: el proceso de pruebas murió o no pudo correr` };
  if (pruebas === 0) return { estado: "sin-pruebas", fallos: [], ficheros: [], pruebas, ms: r.ms, detalle: "ninguna prueba importa este archivo" };
  return { estado: "paso", fallos: [], ficheros: [], pruebas, ms: r.ms };
}

const IGNORAR_BUSQUEDA = new Set(["node_modules", ".git", "dist", "out", "build", ".next", ".cache"]);
const ES_PRUEBA_JS = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

/**
 * Busca pruebas que importan DIRECTAMENTE `archivo` (por ruta relativa resuelta o por nombre del módulo).
 * En proyectos grandes `vitest related` arrastra decenas de pruebas transitivas (20+ s por mutante); correr primero
 * las directas mata ~80-95 % de los mutantes en ~1 s, y si sobreviven se cae a `vitest related` sin perder ninguna cobertura.
 */
export async function encontrarPruebasDirectas(carpeta: string, archivo: string): Promise<string[]> {
  const raiz = path.resolve(carpeta);
  const objetivoAbs = path.resolve(raiz, archivo);
  const objetivoSinExt = objetivoAbs.replace(/\.[cm]?[jt]sx?$/, "");
  const directas: string[] = [];

  async function recorrer(dir: string): Promise<void> {
    const entradas = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const ent of entradas) {
      if (IGNORAR_BUSQUEDA.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { await recorrer(full); continue; }
      if (!ent.isFile() || !ES_PRUEBA_JS.test(ent.name)) continue;
      const txt = await readFile(full, "utf8").catch(() => "");
      if (!txt) continue;
      const re = /(?:from\s+|import\s*\(\s*)["'](\.[^"']+)["']/g;
      for (let m = re.exec(txt); m; m = re.exec(txt)) {
        const spec = m[1]!;
        const resuelto = path.resolve(path.dirname(full), spec).replace(/\.[cm]?[jt]sx?$/, "");
        if (resuelto === objetivoSinExt || path.join(resuelto, "index") === objetivoSinExt) {
          directas.push(path.relative(raiz, full).split(path.sep).join("/"));
          break;
        }
      }
    }
  }
  await recorrer(raiz);
  directas.sort();
  return directas;
}

const cacheDirectas = new WeakMap<CopiaDeMedicion, Map<string, string[]>>();

async function directasCacheadas(archivo: string, c: ContextoCorredor): Promise<string[]> {
  let porArchivo = cacheDirectas.get(c.copia);
  if (!porArchivo) { porArchivo = new Map(); cacheDirectas.set(c.copia, porArchivo); }
  let lista = porArchivo.get(archivo);
  if (!lista) {
    lista = await encontrarPruebasDirectas(c.copia.proyecto, archivo);
    porArchivo.set(archivo, lista);
  }
  return lista;
}

export const corredorVitest: Corredor = {
  nombre: "vitest-relacionadas",
  correr: async (archivo, c, o) => {
    if (o?.parar) {
      const directas = await directasCacheadas(archivo, c);
      if (directas.length > 0) {
        const rapida = await correrVitest(["run", ...directas, "--bail=1"], c);
        if (rapida.estado === "fallo" || rapida.estado === "no-compila" || rapida.estado === "interrumpida") return rapida;
      }
    }
    return correrVitest(["related", archivo, "--run", ...(o?.parar ? ["--bail=1"] : [])], c);
  },
  repetir: (_archivo, previa, c) => correrVitest(["run", ...previa.ficheros], c),
};

// ------------------------------------------------------------------------------------------------ orden entera

export function corredorOrden(orden: string): Corredor {
  const una = async (c: ContextoCorredor): Promise<Ejecucion> => {
    const r = await lanzarEnCopia(orden, c);
    if (r.abortado) return { estado: "interrumpida", fallos: [], ficheros: [], pruebas: 0, ms: r.ms };
    if (r.vencio) return { estado: "tiempo", fallos: [], ficheros: [], pruebas: 0, ms: r.ms, detalle: `pasó del plazo de ${Math.round(c.plazoMs / 1000)} s` };
    if (r.errorAlLanzar) return { estado: "error", fallos: [], ficheros: [], pruebas: 0, ms: r.ms, detalle: r.errorAlLanzar };
    if (r.codigo === 0) return { estado: "paso", fallos: [], ficheros: [], pruebas: 0, ms: r.ms };
    const resto = r.salida.slice(-400);
    if (SINTAXIS.test(r.salida)) return { estado: "no-compila", fallos: [`orden: código ${r.codigo ?? r.senal}`], ficheros: [], pruebas: 0, ms: r.ms, detalle: resto };
    return { estado: "fallo", fallos: [`orden: código ${r.codigo ?? r.senal}`], ficheros: [], pruebas: 0, ms: r.ms, detalle: resto };
  };
  return { nombre: "orden", correr: (_a, c) => una(c), repetir: (_a, _p, c) => una(c) };
}
