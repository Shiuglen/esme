// «Todas las pruebas pasan» solo vale para las que la orden de comprobación corre: lo que deja fuera se dice.
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { leerExcluidas, patronesExcluidos } from "../src/dirigir/excluidas.js";
import { temporal } from "./ayudas/temporales.js";

describe("patronesExcluidos", () => {
  it("lee --exclude con comillas simples, dobles o sin ellas, y --ignore", () => {
    expect(patronesExcluidos("npx vitest run --exclude 'pruebas/a.test.ts' --exclude \"pruebas/b.test.ts\" --exclude=pruebas/c.test.ts --ignore tests/d.py")).toEqual(["pruebas/a.test.ts", "pruebas/b.test.ts", "pruebas/c.test.ts", "tests/d.py"]);
  });
  it("sin exclusiones no hay nada, y no repite", () => {
    expect(patronesExcluidos("npm test")).toEqual([]);
    expect(patronesExcluidos("vitest --exclude x --exclude x")).toEqual(["x"]);
  });
});

describe("leerExcluidas", () => {
  it("mira también el script que la orden ejecuta (.esme/verificar) y salta sus comentarios", async () => {
    const d = await temporal("esme-excl-");
    await mkdir(path.join(d, ".esme"), { recursive: true });
    await writeFile(path.join(d, ".esme/verificar"), "# no se corre: --exclude 'pruebas/comentario.test.ts'\nnpx vitest run --exclude 'pruebas/a.test.ts' \\\n  --exclude 'pruebas/b.test.ts'\n");
    expect(await leerExcluidas(d, ["sh .esme/verificar"])).toEqual(["pruebas/a.test.ts", "pruebas/b.test.ts"]);
    expect(await leerExcluidas(d, ["npm run test"])).toEqual([]);
  });
  it("una ruta que sale de la carpeta no se lee", async () => {
    const d = await temporal("esme-excl-");
    expect(await leerExcluidas(d, ["sh ../../etc/passwd"])).toEqual([]);
  });
});
