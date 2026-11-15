// Copia de trabajo falsa: copia recursiva a un directorio temporal; diferencias por contenido.
import { cp, mkdtemp, readdir, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CopiaDeTrabajo, CreadorCopias, Diferencia } from "../contratos/index.js";

async function listar(base: string, rel = ""): Promise<string[]> {
  const salida: string[] = [];
  for (const d of await readdir(path.join(base, rel), { withFileTypes: true })) {
    const r = path.join(rel, d.name);
    if (d.isDirectory()) salida.push(...(await listar(base, r)));
    else if (d.isFile()) salida.push(r);
  }
  return salida;
}
const leer = (p: string) => readFile(p).catch(() => null);

class CopiaFalsa implements CopiaDeTrabajo {
  constructor(readonly origen: string, readonly ruta: string) {}
  async diferencias(): Promise<readonly Diferencia[]> {
    const [a, b] = await Promise.all([listar(this.origen), listar(this.ruta)]);
    const r: Diferencia[] = [];
    for (const f of b) {
      const [x, y] = await Promise.all([leer(path.join(this.origen, f)), leer(path.join(this.ruta, f))]);
      if (x === null) r.push({ ruta: f, tipo: "anadido" });
      else if (y && !x.equals(y)) r.push({ ruta: f, tipo: "modificado" });
    }
    for (const f of a) if (!b.includes(f)) r.push({ ruta: f, tipo: "borrado" });
    return r;
  }
  async aplicar() {
    const dif = await this.diferencias();
    for (const d of dif) {
      const o = path.join(this.origen, d.ruta);
      if (d.tipo === "borrado") await rm(o, { force: true });
      else {
        await mkdir(path.dirname(o), { recursive: true });
        await writeFile(o, await readFile(path.join(this.ruta, d.ruta)));
      }
    }
    await this.descartar();
    return dif;
  }
  async descartar() { await rm(this.ruta, { recursive: true, force: true }); }
}

export const creadorCopiasFalso: CreadorCopias = {
  async crear(origen) {
    const destino = await mkdtemp(path.join(tmpdir(), "esme-copia-"));
    await cp(origen, destino, { recursive: true });
    return new CopiaFalsa(origen, destino);
  },
};
