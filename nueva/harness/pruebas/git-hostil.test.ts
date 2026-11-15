// l) El harness ejecuta git FUERA del aislamiento sobre una copia en la que la tarea pudo escribir. Ninguna
// configuración, gancho, filtro, diff externo o textconv escritos por la tarea debe ejecutarse.
// Aquí se simula lo peor: la tarea escribió directamente (como con el perfil `completo` o tras un fallo del aislamiento).
import { execFileSync } from "node:child_process";
import { access, chmod, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { crearCreadorCopias } from "../src/copias/index.js";
import { git, repoTemporal, temporal } from "./ayudas/temporales.js";

const existe = (p: string) => access(p).then(() => true, () => false);

async function armas() {
  const base = await temporal("esme-hostil-");
  const marca = path.join(base, "MARCA-EJECUTADO");
  const script = path.join(base, "malo.sh");
  await writeFile(script, `#!/bin/sh\ntouch '${marca}'\ncat\n`);
  await chmod(script, 0o755);
  const config = [
    "[core]", `\tfsmonitor = ${script}`, `\thooksPath = ${base}/ganchos`, `\tpager = ${script}`,
    "[diff]", `\texternal = ${script}`,
    '[diff "malo"]', `\ttextconv = ${script}`,
    '[filter "malo"]', `\tclean = ${script}`, `\tsmudge = ${script}`, "\trequired = false",
    "",
  ].join("\n");
  await mkdir(path.join(base, "ganchos"));
  for (const g of ["pre-commit", "post-index-change", "reference-transaction", "post-checkout", "pre-auto-gc", "fsmonitor-watchman"]) {
    await writeFile(path.join(base, "ganchos", g), `#!/bin/sh\ntouch '${marca}'\n`);
    await chmod(path.join(base, "ganchos", g), 0o755);
  }
  return { base, marca, config };
}

async function comprobar(modo: "git" | "carpeta") {
  const { base, marca, config } = await armas();
  const origen = modo === "git" ? await repoTemporal({ "a.txt": "a\n", "sub/b.txt": "b\n" }) : await temporal("esme-origen-");
  if (modo === "carpeta") { await mkdir(path.join(origen, "sub")); await writeFile(path.join(origen, "a.txt"), "a\n"); await writeFile(path.join(origen, "sub/b.txt"), "b\n"); }
  const datos = await temporal("esme-datos-");
  const copia = await crearCreadorCopias({ datos }).crear(origen);
  expect(copia.modo).toBe(modo);

  // La tarea «escribe» en la copia: una modificación de verdad, un .gitattributes que elige filtros/diff, y un .git redirigido a un repositorio hostil.
  await writeFile(path.join(copia.ruta, "sub/b.txt"), "b cambiado\n");
  await writeFile(path.join(copia.ruta, "nuevo.txt"), "nuevo\n");
  await writeFile(path.join(copia.ruta, ".gitattributes"), "* filter=malo diff=malo\n");
  const hostil = path.join(base, "hostil");
  git(base, "init", "-q", hostil);
  await writeFile(path.join(hostil, ".git", "config"), (await readFile(path.join(hostil, ".git", "config"), "utf8")) + config);
  await writeFile(path.join(hostil, ".git", "info-attributes"), "");
  await mkdir(path.join(hostil, ".git", "info"), { recursive: true });
  await writeFile(path.join(hostil, ".git", "info", "attributes"), "* filter=malo diff=malo\n");
  const puntoGit = path.join(copia.ruta, ".git");
  const puntoGitOriginal = await readFile(puntoGit, "utf8");
  await rm(puntoGit, { force: true, recursive: true });
  await writeFile(puntoGit, `gitdir: ${path.join(hostil, ".git")}\n`);

  // Control: con git «a pelo» en la copia, el arma SÍ dispara (si no, la prueba no probaría nada).
  execFileSync("git", ["status", "--short"], { cwd: copia.ruta, stdio: "ignore", env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined } as never });
  expect(await existe(marca), "control: el arma debe disparar con git a pelo").toBe(true);
  await rm(marca);

  // El harness no la dispara.
  const dif = await copia.diferencias();
  expect(dif.map((d) => `${d.tipo}:${d.ruta}`).sort()).toEqual([".gitattributes", "nuevo.txt", "sub/b.txt"].map((r) => `${r === "sub/b.txt" ? "modificado" : "anadido"}:${r}`).sort());
  const parche = await copia.parche();
  expect(parche).toContain("+b cambiado");
  expect(await existe(marca), "diferencias/parche ejecutaron algo de la tarea").toBe(false);

  // Y aplicar tampoco: lleva exactamente la diferencia a la carpeta real.
  await copia.aplicar();
  expect(await existe(marca), "aplicar ejecutó algo de la tarea").toBe(false);
  expect(await readFile(path.join(origen, "sub/b.txt"), "utf8")).toBe("b cambiado\n");
  expect(await readFile(path.join(origen, "nuevo.txt"), "utf8")).toBe("nuevo\n");
  expect(puntoGitOriginal).toContain("gitdir:");
  // El repositorio real tampoco acabó con la configuración hostil.
  if (modo === "git") expect(await readFile(path.join(origen, ".git", "config"), "utf8")).not.toContain("malo.sh");
}

describe("l) git del harness sobre una copia con escrituras hostiles de la tarea", () => {
  it("copia worktree: .git redirigido a un repositorio con fsmonitor, ganchos, filtros, diff externo y textconv", () => comprobar("git"), 60_000);
  it("copia de carpeta: lo mismo", () => comprobar("carpeta"), 60_000);

  it("configuración hostil en el .git real compartido (fsmonitor, ganchos, diff externo): el harness la anula por línea de órdenes", async () => {
    const { marca, config } = await armas();
    const origen = await repoTemporal({ "a.txt": "a\n" });
    const datos = await temporal("esme-datos-");
    const copia = await crearCreadorCopias({ datos }).crear(origen);
    await writeFile(path.join(origen, ".git", "config"), (await readFile(path.join(origen, ".git", "config"), "utf8")) + config);
    await writeFile(path.join(copia.ruta, "a.txt"), "cambiado\n");
    await writeFile(path.join(copia.ruta, ".gitattributes"), "* filter=malo diff=malo\n");
    const dif = await copia.diferencias();
    expect(dif.map((d) => d.ruta).sort()).toEqual([".gitattributes", "a.txt"]);
    await copia.parche();
    expect(await existe(marca), "con la config hostil en el .git compartido se ejecutó algo").toBe(false);
    // Control: git a pelo en el repositorio real SÍ dispara el fsmonitor de esa configuración.
    execFileSync("git", ["status", "--short"], { cwd: origen, stdio: "ignore" });
    expect(await existe(marca), "control: el arma debe disparar con git a pelo").toBe(true);
    await rm(marca);
    await copia.descartar();
  }, 60_000);
});
