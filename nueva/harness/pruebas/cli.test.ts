import { spawnSync } from "node:child_process";
import { readFile, access } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { escribirTodo, repoTemporal, temporal, foto } from "./ayudas/temporales.js";

const esme = (datos: string, ...args: string[]) => {
  const r = spawnSync(path.resolve("node_modules/.bin/tsx"), [path.resolve("src/cli/esme-run.ts"), "--datos", datos, ...args], { encoding: "utf8" });
  return { codigo: r.status, salida: r.stdout + r.stderr };
};
const idDe = (s: string) => /Sesión (\w+) guardada/.exec(s)![1]!;

describe("esme-run con copia aislada (modelo falso)", () => {
  it("trabaja en la copia, enseña la diferencia, aplica, reanuda, lista y descarta", async () => {
    const origen = await repoTemporal({ "LEEME.md": "# hola\n" });
    const datos = await temporal("esme-datos-");
    const antes = await foto(origen);

    const a = esme(datos, "--falso", "--carpeta", origen, "primera tarea");
    expect(a.codigo).toBe(0);
    expect(a.salida).toContain("+ NOTA-ESME.md");
    expect(a.salida).toContain("PENDIENTE");
    expect(await foto(origen)).toEqual(antes);
    const id = idDe(a.salida);

    expect(esme(datos, "--sesiones").salida).toContain(`${id}`);
    expect(esme(datos, "--sesiones").salida).toContain("copia PENDIENTE");

    const b = esme(datos, "--falso", "--reanudar", id, "segunda tarea");
    expect(b.codigo).toBe(0);
    expect(b.salida).toContain("segunda tarea");

    const ap = esme(datos, "--aplicar", id);
    expect(ap.codigo).toBe(0);
    expect(await readFile(path.join(origen, "NOTA-ESME.md"), "utf8")).toBe("Tarea: segunda tarea\n");
    expect(esme(datos, "--aplicar", id).codigo).toBe(2); // ya no hay copia

    const c = esme(datos, "--falso", "--carpeta", origen, "tercera");
    const id2 = idDe(c.salida);
    expect(esme(datos, "--descartar", id2).codigo).toBe(0);
    await expect(access(path.join(datos, "copias", id2))).rejects.toThrow();
    expect(await readFile(path.join(origen, "NOTA-ESME.md"), "utf8")).toBe("Tarea: segunda tarea\n");
  }, 60_000);

  it("--reanudar con --volver restaura ficheros al punto, y --aplicar falla limpio si la carpeta cambió", async () => {
    const origen = await temporal("esme-cli-");
    await escribirTodo(origen, { "a.txt": "a\n" });
    const datos = await temporal("esme-datos-");
    const id = idDe(esme(datos, "--falso", "--carpeta", origen, "uno").salida);
    const sesion = (await readFile(path.join(datos, "sesiones", `${id}.jsonl`), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
    const inicio = sesion.find((l) => l.tipo === "punto" && l.etiqueta === "inicio").id;
    const v = esme(datos, "--reanudar", id, "--volver", inicio);
    expect(v.codigo).toBe(0);
    expect(esme(datos, "--diferencia", id).salida).toContain("0 fichero(s)");
    await escribirTodo(origen, { "otra.txt": "cambio manual\n" });
    esme(datos, "--reanudar", id, "dos");
    const ap = esme(datos, "--aplicar", id);
    expect(ap.codigo).toBe(1);
    expect(ap.salida).toContain("No se aplicó");
    await expect(access(path.join(origen, "NOTA-ESME.md"))).rejects.toThrow();
  }, 60_000);
});
