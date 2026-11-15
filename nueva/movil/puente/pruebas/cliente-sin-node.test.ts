// El cliente de la app (cliente-movil.ts) es TypeScript puro: ninguno de los ficheros que importa, directa o indirectamente,
// usa nada de Node (ni `node:`, ni Buffer, ni process, ni require, ni `ws`). Solo tweetnacl.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RAIZ_PUENTE } from "./ayudas/ayudas.js";

function alcanzables(entrada: string, vistos = new Set<string>()): string[] {
  const ruta = path.resolve(RAIZ_PUENTE, "src", entrada);
  if (vistos.has(ruta)) return [...vistos];
  vistos.add(ruta);
  const texto = readFileSync(ruta, "utf8");
  for (const m of texto.matchAll(/(?:import|export)[^;]*?from\s+"(\.[^"]+)"/g)) alcanzables(m[1]!.replace(/\.js$/, ".ts"), vistos);
  return [...vistos];
}

describe("cliente-movil.ts no depende de Node", () => {
  const ficheros = alcanzables("cliente-movil.ts");
  it("importa solo estos ficheros propios (ninguno de Node)", () => {
    expect(ficheros.map((f) => path.basename(f)).sort()).toEqual(["bytes.ts", "canal.ts", "cliente-movil.ts", "contenido-qr.ts", "lista-blanca.ts"]);
  });
  for (const f of ficheros) {
    it(`${path.basename(f)}: sin node:, Buffer, process, require, fs ni ws`, () => {
      const t = readFileSync(f, "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(t).not.toMatch(/from\s+"node:/);
      expect(t).not.toMatch(/\bBuffer\b/);
      expect(t).not.toMatch(/\bprocess\./);
      expect(t).not.toMatch(/\brequire\(/);
      expect(t).not.toMatch(/from\s+"(ws|fs|path|os|crypto|net|http|stream)"/);
      const externos = [...t.matchAll(/from\s+"([^."][^"]*)"/g)].map((m) => m[1]);
      expect(externos.every((x) => x === "tweetnacl")).toBe(true);
    });
  }
});
