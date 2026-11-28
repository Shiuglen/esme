// Qué archivos de prueba deja fuera la orden de comprobación del proyecto. «Todas las pruebas pasan» solo vale para las que esa orden corre:
// si excluye archivos (porque no caben en el aislamiento, por ejemplo), el recibo lo dice en vez de dejar creer que se corrió todo.
import { readFile } from "node:fs/promises";
import path from "node:path";

/** Los patrones de `--exclude` / `--ignore` / `--deselect` que lleva un texto de órdenes. */
export function patronesExcluidos(texto: string): string[] {
  const r: string[] = [];
  const rx = /--(?:exclude|ignore|deselect)(?:=|\s+)(?:'([^'\n]+)'|"([^"\n]+)"|([^\s'"\\]+))/g;
  for (let m = rx.exec(texto); m; m = rx.exec(texto)) {
    const p = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (p && !r.includes(p)) r.push(p);
  }
  return r;
}

/** Los patrones que excluyen las órdenes de la comprobación, y los del script del proyecto (`.esme/verificar`, `scripts/*.sh`) si una orden lo ejecuta. */
export async function leerExcluidas(carpeta: string, ordenes: readonly string[]): Promise<string[]> {
  const textos = [...ordenes];
  for (const o of ordenes) {
    for (const m of o.matchAll(/(?:^|\s)(?:sh|bash|zsh|\.\/|\.)\s*((?:\.esme\/|scripts\/)?[\w./-]+)/g)) {
      const rel = path.normalize(m[1]!);
      if (path.isAbsolute(rel) || rel.startsWith("..")) continue;
      const t = await readFile(path.join(carpeta, rel), "utf8").catch(() => undefined);
      if (t !== undefined && t.length < 200_000) textos.push(t);
    }
  }
  const sinComentarios = textos.map((t) => t.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n"));
  return [...new Set(sinComentarios.flatMap(patronesExcluidos))];
}
