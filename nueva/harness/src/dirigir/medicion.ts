// Lo que hace falta para medir un cambio sin tocar la carpeta real:
//  - la carpeta REAL con el cambio puesto (para medir la fuerza «después»): una copia de la real + lo que la tarea añadió o cambió;
//  - las líneas que el cambio tocó (para medir solo el código nuevo), leídas del parche;
//  - los textos de antes (de la real) y después (de la copia) para revisar lo que hizo la IA;
//  - devolver un archivo de la copia a como estaba en la real;
//  - la fuerza sin contar las roturas que dos IAs dan por equivalentes (siempre junto a la fuerza en bruto).
// La carpeta real solo se LEE. Nada sale de la copia ni del destino que se da.
import { cp, copyFile, lstat, mkdir, readFile, realpath, rm, stat, symlink } from "node:fs/promises";
import path from "node:path";
import { evaluarListon, resumirArchivo, type MedidaArchivo, type MedidaFuerza, type RangoLineas, type Rotura, type VeredictoListonMedida } from "../fuerza/index.js";
import { DIRECTORIOS_DEPENDENCIAS } from "../verificacion/detectar.js";
import type { CambioArchivo } from "./guardas.js";

export type Diferencia = { readonly ruta: string; readonly tipo: "anadido" | "modificado" | "borrado" };

const NO_SE_COPIA = new Set<string>(["node_modules", ".git", ...DIRECTORIOS_DEPENDENCIAS]);
const MAX_TEXTO = 1024 * 1024;

/** Una ruta relativa segura: sin «..», sin ser absoluta, sin entrar en dependencias ni en .git. `undefined` si no vale. */
function rutaSegura(ruta: string): string | undefined {
  if (ruta === "" || path.isAbsolute(ruta)) return undefined;
  const n = path.normalize(ruta);
  if (n.startsWith("..") || path.isAbsolute(n)) return undefined;
  if (NO_SE_COPIA.has(n.split(path.sep)[0]!)) return undefined;
  return n;
}

// ------------------------------------------------------------------------------------------------ el parche

type CuerpoParche = { ruta: string; anadidas: number[]; quitadas: number };

function leerParche(parche: string): CuerpoParche[] {
  const r: CuerpoParche[] = [];
  let actual: CuerpoParche | undefined;
  let nueva = 0, enHunk = false, antes: string | undefined;
  for (const linea of parche.split("\n")) {
    if (linea.startsWith("diff --git ")) { enHunk = false; actual = undefined; antes = undefined; continue; }
    if (!enHunk) {
      if (linea.startsWith("--- ")) { antes = linea.slice(4).replace(/^a\//, ""); continue; }
      if (linea.startsWith("+++ ")) {
        const d = linea.slice(4).replace(/^b\//, "");
        const ruta = d === "/dev/null" ? (antes ?? "") : d;
        actual = { ruta, anadidas: [], quitadas: 0 };
        r.push(actual);
        continue;
      }
    }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(linea);
    if (h) { nueva = Number(h[1]); enHunk = true; continue; }
    if (!enHunk || !actual) continue;
    if (linea.startsWith("+")) actual.anadidas.push(nueva++);
    else if (linea.startsWith("-")) actual.quitadas++;
    else if (linea.startsWith(" ")) nueva++;
  }
  return r;
}

/** Las líneas que el cambio añadió o cambió, por archivo, como rangos seguidos. */
export function rangosDeParche(parche: string): Record<string, RangoLineas[]> {
  const salida: Record<string, RangoLineas[]> = {};
  for (const f of leerParche(parche)) {
    if (f.anadidas.length === 0) continue;
    const rangos: RangoLineas[] = [];
    for (const n of f.anadidas) {
      const u = rangos.at(-1);
      if (u && u.hasta + 1 === n) rangos[rangos.length - 1] = { desde: u.desde, hasta: n };
      else rangos.push({ desde: n, hasta: n });
    }
    salida[f.ruta] = rangos;
  }
  return salida;
}

export function estadisticasDeParche(parche: string): { readonly archivos: readonly { ruta: string; anadidas: number; quitadas: number }[]; readonly anadidas: number; readonly quitadas: number } {
  const archivos = leerParche(parche).map((f) => ({ ruta: f.ruta, anadidas: f.anadidas.length, quitadas: f.quitadas }));
  return { archivos, anadidas: archivos.reduce((n, a) => n + a.anadidas, 0), quitadas: archivos.reduce((n, a) => n + a.quitadas, 0) };
}

// ------------------------------------------------------------------------------------------------ las carpetas

/**
 * La carpeta real CON el cambio puesto, en `destino` (que no puede estar dentro de la real): se copia la real (sin `.git` ni
 * dependencias, que se enlazan a las de la real) y encima se pone lo que la tarea añadió o cambió y se quita lo que borró.
 * Sirve para medir la fuerza del verde «después» con las mismas pruebas y el mismo entorno que la medida «antes».
 */
export async function prepararCarpetaConCambio(o: { readonly carpetaReal: string; readonly copiaRuta: string; readonly diferencias: readonly Diferencia[]; readonly destino: string }): Promise<void> {
  const real = path.resolve(o.carpetaReal);
  const destino = path.resolve(o.destino);
  const rel = path.relative(real, destino);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) throw new Error("el destino no puede estar dentro de la carpeta real");
  await mkdir(path.dirname(destino), { recursive: true });
  await cp(real, destino, { recursive: true, verbatimSymlinks: true, filter: (origen) => origen === real || !NO_SE_COPIA.has(path.basename(origen)) });
  for (const d of DIRECTORIOS_DEPENDENCIAS) {
    const dep = path.join(real, d);
    if (!(await lstat(dep).then(() => true, () => false))) continue;
    await rm(path.join(destino, d), { recursive: true, force: true });
    await symlink(await realpath(dep), path.join(destino, d));
  }
  for (const d of o.diferencias) {
    const r = rutaSegura(d.ruta);
    if (!r) continue;
    const fin = path.join(destino, r);
    if (d.tipo === "borrado") { await rm(fin, { recursive: true, force: true }); continue; }
    await mkdir(path.dirname(fin), { recursive: true });
    await rm(fin, { recursive: true, force: true });
    await copyFile(path.join(o.copiaRuta, r), fin);
  }
}

async function leerTexto(p: string): Promise<string | undefined> {
  try {
    const s = await stat(p);
    if (!s.isFile() || s.size > MAX_TEXTO) return undefined;
    const t = await readFile(p, "utf8");
    return t.includes("\u0000") ? undefined : t;
  } catch { return undefined; }
}

/** Los textos de antes (de la carpeta real) y después (de la copia) de cada archivo que cambió. */
export async function leerCambios(o: { readonly carpetaReal: string; readonly copiaRuta: string; readonly diferencias: readonly Diferencia[] }): Promise<CambioArchivo[]> {
  const r: CambioArchivo[] = [];
  for (const d of o.diferencias) {
    const n = path.normalize(d.ruta);
    const seguro = n !== "" && !path.isAbsolute(n) && !n.startsWith("..");
    const antes = d.tipo === "anadido" || !seguro ? undefined : await leerTexto(path.join(o.carpetaReal, n));
    const despues = d.tipo === "borrado" || !seguro ? undefined : await leerTexto(path.join(o.copiaRuta, n));
    r.push({ ruta: d.ruta, tipo: d.tipo, ...(antes !== undefined ? { antes } : {}), ...(despues !== undefined ? { despues } : {}) });
  }
  return r;
}

/** Devuelve, en la COPIA, cada archivo a como estaba en la real: lo cambiado y lo borrado se repone; lo añadido se quita. Nada sale de la copia. */
export async function restaurarDeLaReal(o: { readonly carpetaReal: string; readonly copiaRuta: string; readonly diferencias: readonly Diferencia[] }): Promise<string[]> {
  const hechos: string[] = [];
  for (const d of o.diferencias) {
    const r = rutaSegura(d.ruta);
    if (!r) continue;
    const enCopia = path.join(o.copiaRuta, r);
    if (d.tipo === "anadido") { await rm(enCopia, { recursive: true, force: true }); hechos.push(d.ruta); continue; }
    await mkdir(path.dirname(enCopia), { recursive: true });
    await rm(enCopia, { recursive: true, force: true });
    await copyFile(path.join(o.carpetaReal, r), enCopia);
    hechos.push(d.ruta);
  }
  return hechos;
}

// ------------------------------------------------------------------------------------------------ la fuerza

export type ArchivoAjustado = MedidaArchivo & { /** Roturas vivas que los dos dan por equivalentes y no cuentan. */ readonly equivalentes: number };

export type FuerzaAjustada = {
  /** Lo que midió el motor, tal cual. */
  readonly bruta: readonly MedidaArchivo[];
  /** Sin contar las vivas que la autora y el lector dan por equivalentes (hasta el tope). Solo INFORMA: el veredicto usa la bruta. */
  readonly ajustada: readonly ArchivoAjustado[];
  readonly equivalentes: readonly Rotura[];
  /** Equivalentes que se pidieron y no cuentan porque pasan del tope. */
  readonly pasanDelTope: readonly Rotura[];
  readonly veredicto: VeredictoListonMedida;
};

/** Cuántas roturas se pueden dar por equivalentes: como mucho la décima parte de las juzgadas (y siempre una). Sin tope, quien escribe las pruebas podría declarar equivalente todo lo que no atrapa. */
export const limiteDeEquivalentes = (juzgadas: number): number => Math.max(1, Math.floor(juzgadas / 10));

export function fuerzaAjustada(medida: Pick<MedidaFuerza, "archivos">, idsEquivalentes: ReadonlySet<string>, liston: number): FuerzaAjustada {
  const quitadas: Rotura[] = [], pasan: Rotura[] = [];
  const juzgadasTotal = medida.archivos.reduce((n, a) => n + a.juzgadas, 0);
  const tope = limiteDeEquivalentes(juzgadasTotal);
  const ajustada = medida.archivos.map((a): ArchivoAjustado => {
    const resultados = a.resultados.filter((r) => {
      const pedida = r.estado === "viva" && idsEquivalentes.has(r.rotura.id);
      if (!pedida) return true;
      if (quitadas.length >= tope) { pasan.push(r.rotura); return true; }
      quitadas.push(r.rotura);
      return false;
    });
    const m = resumirArchivo(a.archivo, resultados, { estado: a.estado, ...(a.motivo ? { motivo: a.motivo } : {}), ...(a.detalleMotivo ? { detalleMotivo: a.detalleMotivo } : {}), candidatas: a.candidatas, limitadoPorTope: a.limitadoPorTope });
    return { ...m, equivalentes: a.resultados.length - resultados.length };
  });
  return { bruta: medida.archivos, ajustada, equivalentes: quitadas, pasanDelTope: pasan, veredicto: evaluarListon({ archivos: ajustada }, liston) };
}

/** Archivos «medidos» cuya medición no se puede fiar: más de la cuarta parte de sus roturas quedó sin juzgar (plazo, inestable…).
 *  Con la máquina cargada se vio 16 de 16 juzgadas y 10 de 26 sin juzgar: el porcentaje se calculaba solo con las fáciles y parecía «llega». */
export const TOPE_SIN_JUZGAR = 0.25;
export function archivosPocoFiables(m: { readonly archivos: readonly Pick<MedidaArchivo, "archivo" | "estado" | "total" | "sinJuzgar" | "sinJuzgarPorMotivo">[] }): { archivo: string; total: number; sinJuzgar: number; porMotivo: Record<string, number> }[] {
  return m.archivos
    .filter((a) => a.estado === "medido" && a.total > 0 && a.sinJuzgar / a.total > TOPE_SIN_JUZGAR)
    .map((a) => ({ archivo: a.archivo, total: a.total, sinJuzgar: a.sinJuzgar, porMotivo: { ...a.sinJuzgarPorMotivo } }));
}
