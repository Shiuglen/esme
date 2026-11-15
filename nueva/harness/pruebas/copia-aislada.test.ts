import { execFileSync } from "node:child_process";
import { chmod, lstat, mkdir, readFile, readdir, rm, symlink, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { crearCreadorCopias } from "../src/copias/index.js";
import { escribirTodo, foto, git, repoTemporal, temporal } from "./ayudas/temporales.js";

const existe = (p: string) => access(p).then(() => true, () => false);

async function creador() {
  const datos = await temporal("esme-datos-");
  return { datos, copias: crearCreadorCopias({ datos }) };
}

describe.each([
  ["git", async () => repoTemporal({ "a.txt": "uno\n", "src/b.ts": "export const b = 1;\n", "borrar.txt": "adiós\n", ".gitignore": "ignorado.log\n" })],
  ["carpeta", async () => { const d = await temporal("esme-carp-"); await escribirTodo(d, { "a.txt": "uno\n", "src/b.ts": "export const b = 1;\n", "borrar.txt": "adiós\n" }); return d; }],
] as const)("copia aislada (%s)", (modo, hacerOrigen) => {
  it("escribir en la copia no cambia la carpeta real", async () => {
    const origen = await hacerOrigen();
    const { copias } = await creador();
    const antes = await foto(origen);
    const copia = await copias.crear(origen);
    expect(copia.modo).toBe(modo);
    expect(copia.ruta.startsWith(origen)).toBe(false);
    await writeFile(path.join(copia.ruta, "a.txt"), "dos\n");
    await writeFile(path.join(copia.ruta, "nuevo.txt"), "nuevo\n");
    await rm(path.join(copia.ruta, "borrar.txt"));
    expect(await foto(origen)).toEqual(antes);
    expect(await copia.diferencias()).toEqual(expect.arrayContaining([
      { ruta: "a.txt", tipo: "modificado" }, { ruta: "nuevo.txt", tipo: "anadido" }, { ruta: "borrar.txt", tipo: "borrado" },
    ]));
    expect((await copia.diferencias()).length).toBe(3);
  });

  it("aplicar lleva exactamente esa diferencia a la carpeta real y no deja copia", async () => {
    const origen = await hacerOrigen();
    const { copias, datos } = await creador();
    const copia = await copias.crear(origen);
    await writeFile(path.join(copia.ruta, "a.txt"), "dos\n");
    await writeFile(path.join(copia.ruta, "src/nuevo.ts"), "x\n");
    await writeFile(path.join(copia.ruta, "bin.dat"), Buffer.from([0, 1, 2, 255, 254, 0, 7]));
    await rm(path.join(copia.ruta, "borrar.txt"));
    const esperado = { ...(await foto(origen)), "a.txt": "dos\n", "src/nuevo.ts": "x\n", "bin.dat": Buffer.from([0, 1, 2, 255, 254, 0, 7]).toString("latin1") };
    delete (esperado as Record<string, string>)["borrar.txt"];
    const dif = await copia.aplicar();
    expect(dif.map((d) => d.ruta).sort()).toEqual(["a.txt", "bin.dat", "borrar.txt", "src/nuevo.ts"]);
    expect(await foto(origen)).toEqual(esperado);
    expect(await existe(path.join(datos, "copias", copia.id))).toBe(false);
    expect(await copias.listar()).toEqual([]);
  });

  it("descartar no deja rastro: ni carpeta, ni worktree, ni rama, y el origen queda intacto", async () => {
    const origen = await hacerOrigen();
    const { copias, datos } = await creador();
    const antes = await foto(origen);
    const ramasAntes = modo === "git" ? git(origen, "branch", "-a") : "";
    const copia = await copias.crear(origen);
    await writeFile(path.join(copia.ruta, "a.txt"), "dos\n");
    await copia.descartar();
    expect(await existe(copia.ruta)).toBe(false);
    expect(await existe(path.join(datos, "copias", copia.id))).toBe(false);
    expect(await foto(origen)).toEqual(antes);
    if (modo === "git") {
      expect(git(origen, "worktree", "list", "--porcelain").match(/^worktree /gm)?.length).toBe(1);
      expect(git(origen, "branch", "-a")).toBe(ramasAntes);
      expect(await readdir(path.join(origen, ".git")).then((l) => l.includes("worktrees") ? readdir(path.join(origen, ".git", "worktrees")) : [])).toEqual([]);
      expect(git(origen, "status", "--porcelain")).toBe("");
    }
  });

  it("aplicar falla limpio, sin tocar nada, si la carpeta real cambió", async () => {
    const origen = await hacerOrigen();
    const { copias } = await creador();
    const copia = await copias.crear(origen);
    await writeFile(path.join(copia.ruta, "a.txt"), "dos\n");
    await writeFile(path.join(copia.ruta, "nuevo.txt"), "n\n");
    await writeFile(path.join(origen, "src/b.ts"), "export const b = 2; // cambiado a mano\n");
    const antes = await foto(origen);
    await expect(copia.aplicar()).rejects.toThrow(/cambió/);
    expect(await foto(origen)).toEqual(antes);
    expect(await existe(path.join(origen, "nuevo.txt"))).toBe(false);
    // La copia sigue pendiente y con su trabajo.
    expect(await readFile(path.join(copia.ruta, "a.txt"), "utf8")).toBe("dos\n");
    expect((await copias.abrir(copia.id))?.id).toBe(copia.id);
  });

  it("aplicar también falla si aparece un fichero nuevo en la carpeta real", async () => {
    const origen = await hacerOrigen();
    const { copias } = await creador();
    const copia = await copias.crear(origen);
    await writeFile(path.join(copia.ruta, "nuevo.txt"), "de la copia\n");
    await writeFile(path.join(origen, "nuevo.txt"), "de la persona\n");
    await expect(copia.aplicar()).rejects.toThrow(/cambió/);
    expect(await readFile(path.join(origen, "nuevo.txt"), "utf8")).toBe("de la persona\n");
  });

  it("capturar y restaurar devuelven los ficheros de la copia a su estado", async () => {
    const origen = await hacerOrigen();
    const { copias, datos } = await creador();
    const copia = await copias.crear(origen);
    await writeFile(path.join(copia.ruta, "a.txt"), "v1\n");
    const snap = path.join(datos, "snap1");
    await copia.capturar(snap);
    const enPunto = await foto(copia.ruta);
    await writeFile(path.join(copia.ruta, "a.txt"), "v2\n");
    await writeFile(path.join(copia.ruta, "extra.txt"), "x\n");
    await rm(path.join(copia.ruta, "src"), { recursive: true });
    await copia.restaurar(snap);
    expect(await foto(copia.ruta)).toEqual(enPunto);
    expect((await copia.diferencias()).map((d) => d.ruta)).toEqual(["a.txt"]);
  });
});

describe("copia aislada: lo no registrado en git viaja a la copia", () => {
  it("cambios sin commit, preparados, ficheros nuevos y borrados; lo ignorado no", async () => {
    const origen = await repoTemporal({ "a.txt": "uno\n", "b.txt": "be\n", "c.txt": "ce\n", "d.sh": "#!/bin/sh\n", ".gitignore": "ignorado.log\n" });
    await writeFile(path.join(origen, "a.txt"), "uno cambiado sin commit\n");
    await writeFile(path.join(origen, "b.txt"), "be preparado\n");
    git(origen, "add", "b.txt");
    await rm(path.join(origen, "c.txt"));
    await writeFile(path.join(origen, "nuevo-sin-registrar.txt"), "nuevo\n");
    await mkdir(path.join(origen, "carpeta/nueva"), { recursive: true });
    await writeFile(path.join(origen, "carpeta/nueva/x.txt"), "x\n");
    await writeFile(path.join(origen, "ignorado.log"), "secreto local\n");
    await chmod(path.join(origen, "d.sh"), 0o755);
    await symlink("a.txt", path.join(origen, "enlace-interno"));
    const { copias } = await creador();
    const copia = await copias.crear(origen);
    expect(copia.modo).toBe("git");
    const f = await foto(copia.ruta);
    expect(f["a.txt"]).toBe("uno cambiado sin commit\n");
    expect(f["b.txt"]).toBe("be preparado\n");
    expect(f["c.txt"]).toBeUndefined();
    expect(f["nuevo-sin-registrar.txt"]).toBe("nuevo\n");
    expect(f["carpeta/nueva/x.txt"]).toBe("x\n");
    expect(f["ignorado.log"]).toBeUndefined();
    expect(f["enlace-interno"]).toBe("→a.txt");
    expect((await lstat(path.join(copia.ruta, "d.sh"))).mode & 0o111).not.toBe(0);
    // El estado inicial incluye todo eso: sin tocar nada, no hay diferencias.
    expect(await copia.diferencias()).toEqual([]);
    // La carpeta real conserva todo (también lo no registrado).
    expect(git(origen, "status", "--porcelain")).toContain("nuevo-sin-registrar.txt");
    await copia.descartar();
    expect(await readFile(path.join(origen, "ignorado.log"), "utf8")).toBe("secreto local\n");
  });
});

describe("copia aislada: carpeta sin git", () => {
  it("salta node_modules, .git y lo ignorado habitual", async () => {
    const origen = await temporal("esme-carp-");
    await escribirTodo(origen, { "a.txt": "a\n", "node_modules/pkg/i.js": "x", ".git/config": "[core]", "sub/.DS_Store": "x", "sub/ok.txt": "ok\n" });
    const { copias } = await creador();
    const copia = await copias.crear(origen);
    expect(Object.keys(await foto(copia.ruta)).sort()).toEqual(["a.txt", "sub/ok.txt"]);
    expect(await copia.diferencias()).toEqual([]);
  });

  it("respeta el límite de tamaño y no deja nada creado", async () => {
    const origen = await temporal("esme-carp-");
    await escribirTodo(origen, { "grande.bin": "x".repeat(5000) });
    const { copias, datos } = await creador();
    await expect(copias.crear(origen, { limiteBytes: 1000 })).rejects.toThrow(/supera el límite/);
    expect(await existe(path.join(datos, "copias"))).toBe(false);
  });

  it("una carpeta dentro de un repositorio ajeno se trata como carpeta y aplica bien", async () => {
    const repo = await repoTemporal({ "raiz.txt": "r\n", "sub/a.txt": "a\n" });
    const origen = path.join(repo, "sub");
    const { copias } = await creador();
    const copia = await copias.crear(origen);
    expect(copia.modo).toBe("carpeta");
    await writeFile(path.join(copia.ruta, "a.txt"), "cambiada\n");
    await copia.aplicar();
    expect(await readFile(path.join(origen, "a.txt"), "utf8")).toBe("cambiada\n");
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" })).toContain("sub/a.txt");
  });

  it("rechaza ids con rutas", async () => {
    const origen = await temporal("esme-carp-");
    const { copias } = await creador();
    await expect(copias.crear(origen, { id: "../fuera" })).rejects.toThrow(/id de copia/);
    expect(await copias.abrir("../fuera")).toBeUndefined();
  });
});
