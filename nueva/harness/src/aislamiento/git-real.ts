// Rutas de git que un worktree o una copia necesitan ver (en solo lectura) dentro del aislamiento.
// Se calculan UNA vez, al crear o abrir la copia y antes de que la tarea escriba nada: lo que apunte el `.git`
// después es dato de la tarea, no se usa para decidir qué se monta.
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";

/** La carpeta de git y su carpeta común (si es un worktree). [] si no existe. */
export async function rutasDeGitDir(gitdir: string): Promise<string[]> {
  const salida = new Set<string>();
  try { salida.add(await realpath(gitdir)); } catch { return []; }
  try {
    const comun = (await readFile(path.join(gitdir, "commondir"), "utf8")).trim();
    salida.add(await realpath(path.resolve(gitdir, comun)));
  } catch { /* sin commondir: repositorio normal */ }
  return [...salida];
}

/** Lo mismo, partiendo del fichero `.git` de `carpeta` (úsalo solo antes de que la tarea escriba). [] si no es un fichero `.git`. */
export async function rutasGitDe(carpeta: string): Promise<string[]> {
  let texto: string;
  try { texto = await readFile(path.join(carpeta, ".git"), "utf8"); } catch { return []; }
  const m = /^gitdir:\s*(.+?)\s*$/m.exec(texto);
  if (!m) return [];
  return rutasDeGitDir(path.resolve(carpeta, m[1]!));
}
