// La huella de una carpeta: una cifra que cambia si cambia cualquier cosa de dentro. Con ella se comprueba, antes y después de medir,
// que la carpeta real quedó EXACTAMENTE igual.
// Garantiza: el contenido de los archivos se lee entero (y sus permisos); los enlaces se anotan con su destino y NO se siguen; en
// `node_modules` y `.git` (enormes) se anota nombre, tamaño y fecha de modificación sin leer el contenido, pero un archivo nuevo ahí
// cambia la huella igual.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readlink } from "node:fs/promises";
import path from "node:path";

export type Huella = {
  readonly sha256: string;
  /** Entradas anotadas (archivos, carpetas y enlaces). */
  readonly entradas: number;
  /** ruta → resumen de esa entrada (para decir QUÉ cambió entre dos huellas). */
  readonly detalle: ReadonlyMap<string, string>;
};

const SOLO_ESTADO = new Set(["node_modules", ".git"]);

const hashArchivo = (p: string): Promise<string> => new Promise((res, rej) => {
  const h = createHash("sha256");
  createReadStream(p).on("data", (c) => h.update(c)).on("error", rej).on("end", () => res(h.digest("hex")));
});

export async function huellaCarpeta(dir: string): Promise<Huella> {
  const detalle = new Map<string, string>();
  const recorrer = async (rel: string, soloEstado: boolean): Promise<void> => {
    const entradas = (await readdir(path.join(dir, rel), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entradas) {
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
  const h = createHash("sha256");
  for (const [ruta, d] of detalle) h.update(`${ruta}\u0000${d}\n`);
  return { sha256: h.digest("hex"), entradas: detalle.size, detalle };
}

/** Qué cambió entre dos huellas (hasta `tope` líneas). */
export function diferenciaHuellas(antes: Huella, despues: Huella, tope = 20): string[] {
  const r: string[] = [];
  for (const [ruta, d] of despues.detalle) {
    const a = antes.detalle.get(ruta);
    if (a === undefined) r.push(`nuevo: ${ruta}`);
    else if (a !== d) r.push(`cambiado: ${ruta}`);
  }
  for (const ruta of antes.detalle.keys()) if (!despues.detalle.has(ruta)) r.push(`borrado: ${ruta}`);
  return r.slice(0, tope);
}
