// Operaciones de fichero seguras ante enlaces para las herramientas leer/escribir/editar de pi.
// Estas herramientas corren FUERA del aislamiento y la política decide antes de ejecutar: entre decidir y escribir, una orden
// aislada del mismo lote puede cambiar `copia/sub` por un enlace a una carpeta de fuera (pi ejecuta el lote en paralelo:
// todas las decisiones, luego todas las herramientas). Por eso la comprobación se repite AL ABRIR, sobre el fichero ya abierto:
//  - escribir: se recorren las carpetas desde la raíz real de la copia SIN seguir enlaces (un enlace en medio = rechazo);
//    el fichero se abre con O_NOFOLLOW y SIN truncar; la ruta real del descriptor abierto (/proc/self/fd) debe caer dentro de la
//    copia y fuera de `.git`, y no puede tener varios enlaces duros; solo entonces se trunca y se escribe. Si algo falla y el
//    fichero lo creó esta llamada, se borra.
//  - leer: se abre y se mira la ruta real del descriptor: si es un secreto o un zócalo, se rechaza (un enlace puesto entre
//    decidir y leer no esquiva la lista).
// Código propio. Límite: /proc/self/fd solo existe en Linux; en otros sistemas se usa realpath (ventana mínima, ver LEEME).
import { constants as C } from "node:fs";
import { access, lstat, mkdir, open, readlink, realpath, unlink, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { contenida } from "../../falsos/politica-falsa.js";

export class RutaNoSegura extends Error {
  constructor(motivo: string) { super(motivo); this.name = "RutaNoSegura"; }
}

/** Parte `abs` en (carpeta real de la copia, segmentos): rechaza lo que caiga fuera de la copia. */
async function dentroDeLaCopia(carpeta: string, abs: string): Promise<{ raiz: string; segmentos: string[] }> {
  const raiz = await realpath(carpeta);
  let rel = path.relative(carpeta, abs);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) rel = path.relative(raiz, abs);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new RutaNoSegura(`escribir fuera de la copia: ${abs}`);
  const segmentos = rel.split(path.sep).filter((s) => s !== "" && s !== ".");
  if (segmentos.includes("..")) throw new RutaNoSegura(`ruta con «..»: ${abs}`);
  return { raiz, segmentos };
}

/** Recorre las carpetas de `segmentos` desde `raiz` sin seguir enlaces; con `crear`, las que falten se crean una a una. */
async function recorrer(raiz: string, segmentos: readonly string[], crear: boolean): Promise<string> {
  let actual = raiz;
  for (const seg of segmentos) {
    const siguiente = path.join(actual, seg);
    let s = await lstat(siguiente).catch(() => null);
    if (!s) {
      if (!crear) throw new RutaNoSegura(`no existe: ${siguiente}`);
      await mkdir(siguiente).catch((e: NodeJS.ErrnoException) => { if (e.code !== "EEXIST") throw e; });
      s = await lstat(siguiente);
    }
    if (s.isSymbolicLink()) throw new RutaNoSegura(`enlace simbólico en la ruta: ${siguiente}`);
    if (!s.isDirectory()) throw new RutaNoSegura(`no es una carpeta: ${siguiente}`);
    actual = siguiente;
  }
  return actual;
}

const rutaDelDescriptor = (fd: number): Promise<string | undefined> => readlink(`/proc/self/fd/${fd}`).catch(() => undefined);

/** `mkdir -p` de pi, sin seguir enlaces y solo dentro de la copia. */
export function crearCarpetaSegura(carpeta: string) {
  return async (dir: string): Promise<void> => {
    const { raiz, segmentos } = await dentroDeLaCopia(carpeta, dir);
    if (segmentos[0] === ".git") throw new RutaNoSegura(`escribir en .git: ${dir}`);
    await recorrer(raiz, segmentos, true);
  };
}

/** Escribe `contenido` en `abs` (dentro de la copia) sin poder salir de ella por un enlace. */
export function escribirSeguro(carpeta: string) {
  return async (abs: string, contenido: string): Promise<void> => {
    const { raiz, segmentos } = await dentroDeLaCopia(carpeta, abs);
    if (segmentos.length === 0) throw new RutaNoSegura(`es la carpeta de la copia: ${abs}`);
    if (segmentos[0] === ".git") throw new RutaNoSegura(`escribir en .git: ${abs}`);
    const padre = await recorrer(raiz, segmentos.slice(0, -1), false);
    const destino = path.join(padre, segmentos[segmentos.length - 1]!);
    const base = C.O_WRONLY | C.O_NOFOLLOW;
    let creado = false;
    let fh: FileHandle | undefined;
    try {
      fh = await open(destino, base | C.O_CREAT | C.O_EXCL, 0o666);
      creado = true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw (e as NodeJS.ErrnoException).code === "ELOOP" ? new RutaNoSegura(`el fichero es un enlace simbólico: ${destino}`) : e;
      try { fh = await open(destino, base); } catch (e2) {
        throw (e2 as NodeJS.ErrnoException).code === "ELOOP" ? new RutaNoSegura(`el fichero es un enlace simbólico: ${destino}`) : e2;
      }
    }
    let real: string | undefined;
    const abierto = fh;
    try {
      real = (await rutaDelDescriptor(abierto.fd)) ?? (await realpath(destino));
      const s = await abierto.stat();
      if (!s.isFile()) throw new RutaNoSegura(`no es un fichero normal: ${destino}`);
      if (s.nlink > 1) throw new RutaNoSegura(`fichero con varios enlaces duros (puede ser también un fichero de fuera): ${destino}`);
      if (!contenida(raiz, real)) throw new RutaNoSegura(`la escritura saldría de la copia: ${destino} → ${real}`);
      if (path.relative(raiz, real).split(path.sep)[0] === ".git") throw new RutaNoSegura(`escribir en .git: ${destino}`);
      await abierto.truncate(0);
      await abierto.writeFile(contenido, "utf8");
    } catch (e) {
      await abierto.close().catch(() => undefined);
      if (creado && real) await unlink(real).catch(() => undefined);
      throw e;
    }
    await abierto.close();
  };
}

/** Lee `abs` (se admite fuera de la copia, como la política) rechazando lo que sea un secreto o un zócalo una vez abierto. */
export function leerSeguro(esSecreto: (ruta: string) => Promise<string | undefined>) {
  return async (abs: string): Promise<Buffer> => {
    const fh = await open(abs, C.O_RDONLY);
    try {
      const real = (await rutaDelDescriptor(fh.fd)) ?? (await realpath(abs));
      const protegida = await esSecreto(real);
      if (protegida) throw new RutaNoSegura(`ruta protegida (secretos): ${abs}`);
      return await fh.readFile();
    } finally {
      await fh.close().catch(() => undefined);
    }
  };
}

/** `access` de pi para editar: el fichero existe, no es un enlace y se puede leer y escribir. */
export function accesoSeguro(carpeta: string) {
  return async (abs: string): Promise<void> => {
    const { raiz, segmentos } = await dentroDeLaCopia(carpeta, abs);
    await recorrer(raiz, segmentos.slice(0, -1), false);
    const s = await lstat(abs);
    if (s.isSymbolicLink()) throw new RutaNoSegura(`el fichero es un enlace simbólico: ${abs}`);
    await access(abs, C.R_OK | C.W_OK);
  };
}

