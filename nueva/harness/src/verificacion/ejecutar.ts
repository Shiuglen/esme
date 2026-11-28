// La verificación con una orden: «lo hecho pasa las comprobaciones del proyecto», comprobado por Esme y no por la IA.
// Garantiza:
//  - qué se comprueba sale de la carpeta REAL, congelada al crear la tarea (plan + copia de los ficheros de configuración);
//    en la copia de verificación esos ficheros se SOBRESCRIBEN con los congelados y los de configuración que añadió la
//    tarea se quitan: la tarea no elige cómo se la comprueba;
//  - corre dentro del aislamiento (bwrap), sin red, en una copia desechable de la copia (la diferencia no se ensucia);
//  - las dependencias de la carpeta real (node_modules, .venv…) se ven en SOLO LECTURA; si no existen o la copia pone un
//    enlace donde iría la carpeta, no se montan y el recibo lo dice;
//  - nunca dice «comprobado» sin haber ejecutado algo: solo si hay al menos una comprobación y TODAS pasaron.
import { cp, lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import type { Aislamiento } from "../aislamiento/index.js";
import type { CopiaAislada } from "../contratos/index.js";
import { type OpcionesPlan, DIRECTORIOS_DEPENDENCIAS, detectarPlan, esConfigVerificacion, esFicheroDePrueba, listarConfig, type PlanVerificacion } from "./detectar.js";
import type { ReciboComprobacion, ReciboVerificacion, Veredicto } from "./esquema.js";

/** Paquetes de Python que, puestos en la raíz de la copia, ganan a los instalados (`python -m` pone la carpeta actual la primera). */
const SUPLANTADORES_DIR = ["pytest", "_pytest", "pluggy", "iniconfig", "py"] as const;
const dirDe = (datos: string, id: string) => path.join(datos, "verificacion", id);

/** Congela el plan y los ficheros de configuración de la carpeta REAL. Se llama al crear la tarea, antes de que trabaje. */
export async function guardarPlan(datos: string, id: string, carpetaReal: string, op: OpcionesPlan = {}): Promise<PlanVerificacion> {
  const plan = await detectarPlan(carpetaReal, op);
  const dir = dirDe(datos, id);
  await mkdir(path.join(dir, "congelado"), { recursive: true, mode: 0o700 });
  for (const f of plan.congelados) {
    const destino = path.join(dir, "congelado", f);
    await mkdir(path.dirname(destino), { recursive: true, mode: 0o700 });
    await cp(path.join(carpetaReal, f), destino);
  }
  await writeFile(path.join(dir, "plan.json"), JSON.stringify(plan), { mode: 0o600 });
  return plan;
}

export async function leerPlan(datos: string, id: string): Promise<PlanVerificacion | undefined> {
  try { return JSON.parse(await readFile(path.join(dirDe(datos, id), "plan.json"), "utf8")) as PlanVerificacion; } catch { return undefined; }
}

export async function olvidarVerificacion(datos: string, id: string): Promise<void> { await rm(dirDe(datos, id), { recursive: true, force: true }); }

export type OpcionesVerificacion = {
  readonly id: string;
  readonly datos: string;
  readonly copia: CopiaAislada;
  readonly aislamiento: Aislamiento;
  readonly home?: string;
  readonly secretos?: readonly string[];
  readonly entorno?: NodeJS.ProcessEnv;
  readonly senal?: AbortSignal;
  /** Plazo de CADA comprobación. */
  readonly plazoMs?: number;
  /** Tope de salida de CADA comprobación (bytes). */
  readonly topeSalida?: number;
};

export const PLAZO_COMPROBACION_POR_DEFECTO_MS = 180_000;
export const TOPE_SALIDA_COMPROBACION = 512 * 1024;
const LINEAS_RECIBO = 40;
const BYTES_RECIBO = 6000;

const ENTORNO_COMPROBACION: Record<string, string> = {
  CI: "1", NO_COLOR: "1", PYTHONDONTWRITEBYTECODE: "1", PYTEST_ADDOPTS: "-p no:cacheprovider",
  XDG_CACHE_HOME: "/tmp/cache", npm_config_cache: "/tmp/npm-cache", npm_config_update_notifier: "false", npm_config_audit: "false",
  npm_config_fund: "false", npm_config_offline: "true",
  // El entorno manda sobre el `.npmrc` del proyecto: la tarea no cambia el intérprete de los scripts.
  npm_config_script_shell: "/bin/sh", MAKEFILES: "", CARGO_TARGET_DIR: "/tmp/cargo-target", GOCACHE: "/tmp/go-cache", GOFLAGS: "-mod=mod",
};

const sinColor = (s: string) => s.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
function ultimasLineas(s: string): string {
  const l = sinColor(s).replace(/\r/g, "").trimEnd().split("\n");
  let t = l.slice(-LINEAS_RECIBO).join("\n");
  if (t.length > BYTES_RECIBO) t = "…" + t.slice(-BYTES_RECIBO);
  return t;
}

async function avisosDeTocado(copia: CopiaAislada, dirCongelado: string): Promise<string[]> {
  const avisos: string[] = [];
  const cambiados = (await copia.diferencias()).map((d) => d.ruta);
  const tocados = cambiados.filter((r) => esFicheroDePrueba(r) || esConfigVerificacion(r));
  if (tocados.length > 0) {
    const lista = tocados.slice(0, 8).join(", ") + (tocados.length > 8 ? `, … (${tocados.length - 8} más)` : "");
    avisos.push(`AVISO: la tarea tocó ficheros de prueba o de verificación (${tocados.length}): ${lista}. La comprobación usó la configuración de la carpeta REAL, no la de la copia.`);
  }
  if (cambiados.includes("package.json")) {
    try {
      const antes = (JSON.parse(await readFile(path.join(dirCongelado, "package.json"), "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
      const ahora = (JSON.parse(await readFile(path.join(copia.ruta, "package.json"), "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
      const claves = [...new Set([...Object.keys(antes), ...Object.keys(ahora)])].filter((k) => antes[k] !== ahora[k]);
      if (claves.length > 0) avisos.push(`AVISO: la tarea cambió los scripts de package.json (${claves.slice(0, 6).map((k) => `«${k}»: ${antes[k] === undefined ? "nuevo" : `«${antes[k]}»`} → ${ahora[k] === undefined ? "borrado" : `«${ahora[k]}»`}`).join("; ")}). Se comprobó con los de la carpeta real.`);
    } catch { /* package.json ilegible en alguno de los lados: ya avisa la línea anterior */ }
  }
  return avisos;
}

export async function ejecutarVerificacion(o: OpcionesVerificacion): Promise<ReciboVerificacion> {
  const en = Date.now();
  const plan = await leerPlan(o.datos, o.id);
  const vacio = (resumen: string, extra: Partial<ReciboVerificacion> = {}): ReciboVerificacion => ({
    veredicto: "sin-comprobar", resumen, comprobaciones: [], avisos: [], ignoradas: [], dependencias: { montadas: [], omitidas: [] },
    origenPlan: plan?.origenPlan ?? "ninguno", en, ...extra,
  });
  if (!plan) return vacio("sin comprobar: no hay plan de verificación guardado para esta tarea (¿se creó con otra versión?)");
  const dirCongelado = path.join(dirDe(o.datos, o.id), "congelado");
  const avisos = await avisosDeTocado(o.copia, dirCongelado).catch((e: unknown) => [`AVISO: no se pudo mirar qué ficheros tocó la tarea: ${(e as Error).message}`]);
  if (plan.comprobaciones.length === 0) return vacio("sin comprobar: no se detectó nada que comprobar en la carpeta (ni scripts, ni pytest, ni Cargo, ni go.mod, ni Makefile, ni .esme/verificar)", { avisos });

  // Copia desechable de la copia, con la configuración REAL por encima.
  const trabajo = path.join(dirDe(o.datos, o.id), `trabajo-${randomBytes(4).toString("hex")}`);
  const ignoradas: string[] = [];
  const montadas: string[] = [];
  const omitidas: { ruta: string; motivo: string }[] = [];
  const comprobaciones: ReciboComprobacion[] = [];
  try {
    await mkdir(path.dirname(trabajo), { recursive: true, mode: 0o700 });
    await o.copia.capturar(trabajo);
    const congelados = new Set(plan.congelados);
    // `listarConfig` no sigue enlaces; `rm` tampoco: un enlace `.esme` hacia fuera se quita a él, nunca a lo que apunta.
    for (const f of await listarConfig(trabajo)) if (!congelados.has(f)) { await rm(path.join(trabajo, f), { recursive: true, force: true }); ignoradas.push(f); }
    // Lo que suplantaría a la herramienta de pruebas y la carpeta real no tiene: fuera.
    for (const d of SUPLANTADORES_DIR) {
      if (!(await lstat(path.join(trabajo, d)).catch(() => undefined))) continue;
      if (await lstat(path.join(o.copia.origen, d)).catch(() => undefined)) continue;
      await rm(path.join(trabajo, d), { recursive: true, force: true });
      ignoradas.push(`${d}/`);
    }
    for (const f of congelados) {
      const destino = path.join(trabajo, f);
      await rm(destino, { recursive: true, force: true });
      await mkdir(path.dirname(destino), { recursive: true });
      await cp(path.join(dirCongelado, f), destino);
    }
    if (ignoradas.length > 0) avisos.push(`AVISO: la tarea añadió configuración de verificación que NO se usó: ${ignoradas.join(", ")}.`);

    // Dependencias de la carpeta real, en solo lectura.
    const montajes: { desde: string; hasta: string }[] = [];
    for (const d of DIRECTORIOS_DEPENDENCIAS) {
      const real = path.join(o.copia.origen, d);
      const sr = await lstat(real).catch(() => undefined);
      if (!sr) {
        // No existe en la carpeta real: no hay nada que montar, y lo que la tarea haya puesto ahí (un corredor falso en
        // `node_modules/.bin`, un `.venv`) tampoco cuenta: las dependencias son las de la carpeta real o no son.
        if (await lstat(path.join(trabajo, d)).catch(() => undefined)) {
          await rm(path.join(trabajo, d), { recursive: true, force: true });
          omitidas.push({ ruta: d, motivo: "la copia traía esta carpeta pero la carpeta real no la tiene: no se usó" });
        }
        continue;
      }
      let destinoReal: string;
      try { destinoReal = await realpath(real); if (!(await stat(destinoReal)).isDirectory()) throw new Error("no es una carpeta"); }
      catch (e) { omitidas.push({ ruta: d, motivo: `en la carpeta real no es una carpeta utilizable (${(e as Error).message})` }); continue; }
      await rm(path.join(trabajo, d), { recursive: true, force: true }); // lo que la tarea haya puesto ahí (carpeta o enlace) no cuenta
      montajes.push({ desde: destinoReal, hasta: d });
      montadas.push(d);
    }

    for (const c of plan.comprobaciones) {
      const base = { id: c.id, nombre: c.nombre, orden: c.orden, origen: c.origen };
      if (o.senal?.aborted) { comprobaciones.push({ ...base, estado: "no-ejecutada", paso: false, codigo: null, ms: 0, salida: "", motivo: "verificación interrumpida" }); continue; }
      const r = await o.aislamiento.ejecutar(c.orden, "escritura-en-copia", {
        carpeta: trabajo, red: false, senal: o.senal, plazoMs: o.plazoMs ?? PLAZO_COMPROBACION_POR_DEFECTO_MS, topeSalida: o.topeSalida ?? TOPE_SALIDA_COMPROBACION,
        home: o.home, secretos: o.secretos, entorno: o.entorno, entornoExtra: ENTORNO_COMPROBACION, montajes,
      });
      const salida = ultimasLineas(r.salida);
      if (r.noEjecutada) comprobaciones.push({ ...base, estado: "no-ejecutada", paso: false, codigo: null, ms: r.ms, salida, motivo: r.noEjecutada });
      else if (r.abortado) comprobaciones.push({ ...base, estado: "no-ejecutada", paso: false, codigo: null, ms: r.ms, salida, motivo: "verificación interrumpida" });
      else if (r.vencio) comprobaciones.push({ ...base, estado: "plazo", paso: false, codigo: null, ms: r.ms, salida, motivo: `venció el plazo de ${Math.round((o.plazoMs ?? PLAZO_COMPROBACION_POR_DEFECTO_MS) / 1000)} s` });
      else if (r.truncada) comprobaciones.push({ ...base, estado: "salida-excedida", paso: false, codigo: null, ms: r.ms, salida, motivo: "la salida superó el tope y se cortó la orden" });
      else if (r.codigo === 0) comprobaciones.push({ ...base, estado: "paso", paso: true, codigo: 0, ms: r.ms, salida });
      else comprobaciones.push({ ...base, estado: "fallo", paso: false, codigo: r.codigo, ms: r.ms, salida, ...(r.senal ? { motivo: `señal ${r.senal}` } : {}) });
    }
    // Solo si algo falló: una carpeta sin dependencias cuyas pruebas pasan no necesita esta nota.
    if (montadas.length === 0 && comprobaciones.some((c) => c.origen === "package.json" && !c.paso)) {
      omitidas.push({ ruta: "node_modules", motivo: "la carpeta real no tiene dependencias instaladas: si la comprobación las necesita, falla por eso" });
    }
  } catch (e) {
    return vacio(`sin comprobar: no se pudo preparar la verificación (${(e as Error).message})`, { avisos, comprobaciones, ignoradas });
  } finally {
    await rm(trabajo, { recursive: true, force: true }).catch(() => undefined);
  }

  const fallan = comprobaciones.filter((c) => c.estado === "fallo" || c.estado === "plazo" || c.estado === "salida-excedida");
  const pasan = comprobaciones.filter((c) => c.paso);
  let veredicto: Veredicto;
  let resumen: string;
  if (fallan.length > 0) { veredicto = "no-paso"; resumen = `no pasó: ${fallan.map((c) => c.nombre).join(", ")} (${pasan.length} de ${comprobaciones.length} pasaron)`; }
  else if (pasan.length === comprobaciones.length && pasan.length > 0) { veredicto = "comprobado"; resumen = `comprobado: ${pasan.length === 1 ? "pasó la comprobación" : `pasaron las ${pasan.length} comprobaciones`} (${pasan.map((c) => c.nombre).join(", ")})`; }
  else { veredicto = "sin-comprobar"; const motivo = comprobaciones.find((c) => c.motivo)?.motivo; resumen = `sin comprobar: ${comprobaciones.length - pasan.length} comprobación(es) no se ejecutaron${motivo ? ` (${motivo})` : ""}`; }
  return { veredicto, resumen, comprobaciones, avisos, ignoradas, dependencias: { montadas, omitidas }, origenPlan: plan.origenPlan, en };
}
