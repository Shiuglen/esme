// Política con reglas de verdad: lo que escribe fuera de la carpeta se deniega; leer y escribir dentro, se
// permite; ejecutar y red, se pregunta. Antes de decidir resuelve la ruta REAL (enlaces simbólicos y `..`
// con la semántica del sistema, componente a componente), de modo que ni un enlace ni una ruta relativa
// pueden sacar una escritura de la carpeta. Se comprueban también la lectura léxica de la ruta (la que haría
// una herramienta que normaliza) y la real; si cualquiera cae fuera, se deniega. `.git` no se escribe.
import { lstat, readlink, realpath } from "node:fs/promises";
import path from "node:path";
import type { ContextoPolitica, Decision, LlamadaEvaluable, Politica } from "../contratos/index.js";

/** Comparación léxica (sin tocar el disco). Se conserva para quien solo tiene texto. */
export const dentroDe = (carpeta: string, ruta: string): boolean => {
  const rel = path.relative(path.resolve(carpeta), path.resolve(carpeta, ruta));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

/** Ruta absoluta sin normalizar: lo que se le da a la política para que ella resuelva con la semántica del disco. */
export const rutaCruda = (carpeta: string, ruta: string): string => (path.isAbsolute(ruta) ? ruta : `${carpeta}${path.sep}${ruta}`);

/** Resuelve `ruta` como lo haría el sistema: sigue enlaces, aplica `..` tras seguirlos; admite que el final no exista. */
export async function resolverReal(ruta: string, profundidad = 0): Promise<string> {
  if (profundidad > 40) throw new Error("demasiados enlaces simbólicos");
  const partes = ruta.split(path.sep);
  let actual: string = path.sep;
  for (let i = 0; i < partes.length; i++) {
    const seg = partes[i]!;
    if (seg === "" || seg === ".") continue;
    if (seg === "..") { actual = path.dirname(actual); continue; }
    const siguiente = path.join(actual, seg);
    const s = await lstat(siguiente).catch(() => null);
    if (s?.isSymbolicLink()) {
      const destino = path.resolve(actual, await readlink(siguiente));
      actual = await resolverReal(destino, profundidad + 1);
    } else actual = siguiente;
  }
  return actual;
}

export const contenida = (raiz: string, destino: string) => {
  const rel = path.relative(raiz, destino);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

export async function problema(carpeta: string, ruta: string): Promise<string | undefined> {
  const raiz = await realpath(carpeta);
  const absoluta = path.isAbsolute(ruta) ? ruta : `${carpeta}${path.sep}${ruta}`;
  let real: string;
  try { real = await resolverReal(absoluta); } catch (e) { return `ruta no resoluble (${(e as Error).message}): ${ruta}`; }
  if (!contenida(raiz, real)) return `escribir fuera de la carpeta: ${ruta} → ${real}`;
  if (!dentroDe(carpeta, ruta)) return `escribir fuera de la carpeta: ${ruta}`;
  const primero = path.relative(raiz, real).split(path.sep)[0];
  if (primero === ".git") return `escribir en .git: ${ruta}`;
  // Un enlace duro no se ve en la ruta: el mismo contenido puede estar también fuera de la carpeta.
  const s = await lstat(real).catch(() => null);
  if (s?.isFile() && s.nlink > 1) return `escribir en un fichero con varios enlaces duros (puede ser también un fichero de fuera): ${ruta}`;
  return undefined;
}

export const politicaFalsa: Politica = {
  async decidir(llamada: LlamadaEvaluable, ctx: ContextoPolitica): Promise<Decision> {
    const escribe = llamada.efectos.includes("escribir");
    if (escribe) {
      for (const r of llamada.rutas) {
        const p = await problema(ctx.carpeta, r);
        if (p) return { accion: "denegar", perfil: "solo-lectura", motivo: p };
      }
    }
    if (llamada.efectos.includes("ejecutar") || llamada.efectos.includes("red")) {
      return { accion: "preguntar", perfil: "escritura-en-copia", motivo: "ejecutar o usar la red requiere permiso" };
    }
    if (escribe) return { accion: "permitir", perfil: "escritura-en-copia", motivo: "escritura dentro de la carpeta" };
    return { accion: "permitir", perfil: "solo-lectura", motivo: "lectura" };
  },
};
