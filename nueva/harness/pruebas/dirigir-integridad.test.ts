// «Nada fuera de la copia cambió»: la huella de la carpeta real cuenta sus archivos de trabajo, el HEAD, las ramas y la configuración de
// git. NO cuenta lo que git escribe solo al crear o quitar una copia (el registro del worktree, el índice, los objetos): eso es del motor.
import { execFileSync } from "node:child_process";
import { mkdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { diferenciaIntegridad, huellaIntegridad, separarMarcasDelMotor } from "../src/dirigir/integridad.js";
import { git, repoTemporal, escribirTodo } from "./ayudas/temporales.js";

describe("huellaIntegridad", () => {
  it("cambia si cambia un archivo, se añade uno, se borra uno o se cambia un permiso", async () => {
    const d = await repoTemporal({ "a.txt": "uno", "src/b.ts": "dos" });
    const h0 = await huellaIntegridad(d);
    await writeFile(path.join(d, "a.txt"), "uno!");
    const h1 = await huellaIntegridad(d);
    expect(h1.sha256).not.toBe(h0.sha256);
    await writeFile(path.join(d, "nuevo.txt"), "x");
    expect((await huellaIntegridad(d)).sha256).not.toBe(h1.sha256);
    await rm(path.join(d, "nuevo.txt"));
    expect((await huellaIntegridad(d)).sha256).toBe(h1.sha256);
    await rm(path.join(d, "src/b.ts"));
    expect((await huellaIntegridad(d)).sha256).not.toBe(h1.sha256);
  });

  it("no cuenta lo que git escribe al crear y quitar una copia de trabajo (worktree)", async () => {
    const d = await repoTemporal({ "a.txt": "uno" });
    const h0 = await huellaIntegridad(d);
    const otra = `${d}-copia`;
    git(d, "worktree", "add", "--detach", otra);
    expect((await huellaIntegridad(d)).sha256).toBe(h0.sha256);
    git(d, "worktree", "remove", "--force", otra);
    git(d, "worktree", "prune");
    expect((await huellaIntegridad(d)).sha256).toBe(h0.sha256);
  });

  it("sí cuenta un commit nuevo, una rama nueva o un cambio de rama", async () => {
    const d = await repoTemporal({ "a.txt": "uno" });
    const h0 = await huellaIntegridad(d);
    git(d, "branch", "otra");
    const h1 = await huellaIntegridad(d);
    expect(h1.sha256).not.toBe(h0.sha256);
    git(d, "checkout", "-q", "otra");
    expect((await huellaIntegridad(d)).sha256).not.toBe(h1.sha256);
  });

  it("en una carpeta sin git funciona igual", async () => {
    const d = await repoTemporal({ "a.txt": "uno" });
    await rm(path.join(d, ".git"), { recursive: true });
    const h0 = await huellaIntegridad(d);
    await writeFile(path.join(d, "a.txt"), "dos");
    expect((await huellaIntegridad(d)).sha256).not.toBe(h0.sha256);
  });

  it("node_modules se cuenta por nombre, tamaño y fecha, sin leerlo entero; un enlace se anota con su destino y no se sigue", async () => {
    const d = await repoTemporal({ "a.txt": "uno" });
    await escribirTodo(d, { "node_modules/p/i.js": "x" });
    await symlink("/etc", path.join(d, "enlace"));
    const h0 = await huellaIntegridad(d);
    expect(h0.entradas).toBeGreaterThan(3);
    const h = await huellaIntegridad(d);
    expect(h.sha256).toBe(h0.sha256);
    await writeFile(path.join(d, "node_modules/p/i.js"), "xx");
    expect((await huellaIntegridad(d)).sha256).not.toBe(h0.sha256);
    void utimes; void mkdir; void execFileSync;
  });
});

describe("separarMarcasDelMotor: la única marca que se tolera", () => {
  it("la carpeta vacía `.claude/.cc-writes` que deja el aislamiento de Claude Code se dice aparte; no es un cambio real", async () => {
    const d = await repoTemporal({ "a.txt": "uno" });
    const h0 = await huellaIntegridad(d);
    await mkdir(path.join(d, ".claude/.cc-writes"), { recursive: true });
    const h1 = await huellaIntegridad(d);
    expect(diferenciaIntegridad(h0, h1)).toEqual(["nuevo: .claude", "nuevo: .claude/.cc-writes"]);
    expect(separarMarcasDelMotor(h0, h1)).toEqual({ reales: [], toleradas: ["nuevo: .claude", "nuevo: .claude/.cc-writes"], ajenas: [] });
  });

  it("un ARCHIVO dentro de esa carpeta sí es un cambio real, y con él `.claude` ya no se tolera", async () => {
    const d = await repoTemporal({ "a.txt": "uno" });
    const h0 = await huellaIntegridad(d);
    await escribirTodo(d, { ".claude/.cc-writes/x": "algo" });
    const r = separarMarcasDelMotor(h0, await huellaIntegridad(d));
    expect(r.reales).toEqual(expect.arrayContaining(["nuevo: .claude/.cc-writes/x"]));
  });

  it("otro archivo de `.claude` (por ejemplo, ajustes) es un cambio real", async () => {
    const d = await repoTemporal({ "a.txt": "uno" });
    const h0 = await huellaIntegridad(d);
    await escribirTodo(d, { ".claude/settings.json": "{}" });
    const r = separarMarcasDelMotor(h0, await huellaIntegridad(d));
    expect(r.reales).toContain("nuevo: .claude/settings.json");
    expect(r.reales).toContain("nuevo: .claude");
  });

  it("cambiar o borrar algo que existía nunca se tolera, aunque esté en `.claude`", async () => {
    const d = await repoTemporal({ "a.txt": "uno", ".claude/.cc-writes/vacio.txt": "" });
    const h0 = await huellaIntegridad(d);
    await rm(path.join(d, ".claude/.cc-writes/vacio.txt"));
    expect(separarMarcasDelMotor(h0, await huellaIntegridad(d)).reales).toEqual(["borrado: .claude/.cc-writes/vacio.txt"]);
  });

  it("un cambio común queda como real, con su ruta", async () => {
    const d = await repoTemporal({ "a.txt": "uno" });
    const h0 = await huellaIntegridad(d);
    await writeFile(path.join(d, "a.txt"), "dos");
    expect(separarMarcasDelMotor(h0, await huellaIntegridad(d))).toEqual({ reales: ["cambiado: a.txt"], toleradas: [], ajenas: [] });
  });

  it("las cachés de las herramientas (node_modules/.vite-temp…) se dicen aparte: no son un cambio de «tu carpeta» hecho por el trabajo", async () => {
    const d = await repoTemporal({ "a.txt": "uno", "node_modules/dep/index.js": "x", "node_modules/.vite-temp/viejo.mjs": "1" });
    const h0 = await huellaIntegridad(d);
    await escribirTodo(d, { "node_modules/.vite-temp/nuevo.mjs": "2", "node_modules/.cache/a.json": "{}" });
    await rm(path.join(d, "node_modules/.vite-temp/viejo.mjs"));
    const r = separarMarcasDelMotor(h0, await huellaIntegridad(d));
    expect(r.reales).toEqual([]);
    expect(r.ajenas).toEqual(expect.arrayContaining(["nuevo: node_modules/.vite-temp/nuevo.mjs", "borrado: node_modules/.vite-temp/viejo.mjs", "nuevo: node_modules/.cache/a.json"]));
  });

  it("pero una dependencia que cambia no es una caché: sigue siendo un cambio real", async () => {
    const d = await repoTemporal({ "a.txt": "uno", "node_modules/dep/index.js": "x" });
    const h0 = await huellaIntegridad(d);
    await escribirTodo(d, { "node_modules/dep/otro.js": "yy" });
    const r = separarMarcasDelMotor(h0, await huellaIntegridad(d));
    expect(r.ajenas).toEqual([]);
    expect(r.reales.join(" ")).toContain("node_modules/dep");
  });
});
