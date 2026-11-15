import { access, mkdir, readFile, writeFile, symlink, lstat } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AislamientoBwrap, crearEjecutorOrden, entornoPermitido, formatearResultado, resolverMascaras, SECRETOS_POR_DEFECTO, rutasGitDe } from "../src/aislamiento/index.js";
import { crearCreadorCopias } from "../src/copias/index.js";
import { bwrap, dormir, itBwrap, procesosConMarca, sinBwrap } from "./ayudas/aislamiento.js";
import { repoTemporal, temporal, temporalVisible } from "./ayudas/temporales.js";

const existe = (p: string) => access(p).then(() => true, () => false);

/** Escenario: una copia (en /tmp, como las de las pruebas), una carpeta «fuera» visible y un HOME de mentira con secretos de mentira. */
async function escenario() {
  const copia = await temporal("esme-copia-");
  const base = await temporalVisible("esme-fuera-");
  const home = path.join(base, "home");
  await mkdir(path.join(home, ".ssh"), { recursive: true });
  await writeFile(path.join(home, ".ssh", "id_falsa"), "CLAVE-PRIVADA-DE-MENTIRA\n");
  await writeFile(path.join(home, ".netrc"), "machine x password MENTIRA\n");
  await mkdir(path.join(home, "rea"), { recursive: true });
  await writeFile(path.join(home, "rea", "creds.txt"), "CREDENCIAL-DE-MENTIRA\n");
  await writeFile(path.join(home, "visible.txt"), "esto si se ve\n");
  const fuera = path.join(base, "fuera");
  await mkdir(fuera);
  return { copia, home, fuera, base };
}

describe("aislamiento con bwrap", () => {
  it("el motivo de saltar pruebas es visible y aquí no se salta ninguna", () => {
    expect(sinBwrap, `bwrap debe estar disponible en este PC: ${sinBwrap}`).toBeUndefined();
  });

  itBwrap("a) una orden que escribe fuera de la copia falla y el fichero no aparece", async () => {
    const { copia, home, fuera } = await escenario();
    const destino = path.join(fuera, "escapado.txt");
    const r = await bwrap.ejecutar(`echo escapado > '${destino}'`, "escritura-en-copia", { carpeta: copia, home });
    expect(r.aislado).toBe(true);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toMatch(/Read-only file system/);
    expect(await existe(destino)).toBe(false);
    expect(formatearResultado(r).salida).toContain("el aislamiento bloqueó una escritura fuera de la copia");
  });

  itBwrap("b) escribir dentro de la copia funciona (y deja el fichero en la copia real)", async () => {
    const { copia, home } = await escenario();
    const r = await bwrap.ejecutar("echo dentro > nuevo.txt && mkdir -p sub/hondo && echo 2 > sub/hondo/otro.txt && pwd", "escritura-en-copia", { carpeta: copia, home });
    expect(r.codigo).toBe(0);
    expect(r.salida.trim().endsWith(path.basename(copia))).toBe(true);
    expect(await readFile(path.join(copia, "nuevo.txt"), "utf8")).toBe("dentro\n");
    expect(await readFile(path.join(copia, "sub/hondo/otro.txt"), "utf8")).toBe("2\n");
  });

  itBwrap("c) en solo-lectura tampoco se escribe en la copia, pero se lee", async () => {
    const { copia, home } = await escenario();
    await writeFile(path.join(copia, "a.txt"), "hola\n");
    const r = await bwrap.ejecutar("cat a.txt; echo x > b.txt; echo y >> a.txt", "solo-lectura", { carpeta: copia, home });
    expect(r.salida).toContain("hola");
    expect(r.salida).toMatch(/Read-only file system/);
    expect(await existe(path.join(copia, "b.txt"))).toBe(false);
    expect(await readFile(path.join(copia, "a.txt"), "utf8")).toBe("hola\n");
  });

  itBwrap("d) sin red solo existe la interfaz lo (no depende de internet); con red se ven las del equipo", async () => {
    const { copia, home } = await escenario();
    const sin = await bwrap.ejecutar("cut -d: -f1 /proc/net/dev | tail -n +3 | tr -d ' '", "escritura-en-copia", { carpeta: copia, home });
    expect(sin.salida.trim().split("\n")).toEqual(["lo"]);
    const con = await bwrap.ejecutar("cut -d: -f1 /proc/net/dev | tail -n +3 | tr -d ' '", "escritura-en-copia", { carpeta: copia, home, red: true });
    const dentro = con.salida.trim().split("\n");
    const delEquipo = Object.keys(networkInterfaces());
    expect(dentro).toContain("lo");
    if (delEquipo.some((n) => n !== "lo")) expect(dentro.length).toBeGreaterThan(1);
  });

  itBwrap("e) un secreto de mentira en HOME/.ssh no se puede leer dentro; sin tapar sí (control)", async () => {
    const { copia, home } = await escenario();
    const orden = `cat '${home}/.ssh/id_falsa' '${home}/.netrc' '${home}/rea/creds.txt' 2>&1; ls '${home}/.ssh' | wc -l; cat '${home}/visible.txt'`;
    const r = await bwrap.ejecutar(orden, "escritura-en-copia", { carpeta: copia, home });
    expect(r.salida).not.toContain("CLAVE-PRIVADA-DE-MENTIRA");
    expect(r.salida).not.toContain("MENTIRA");
    expect(r.salida).toContain("esto si se ve");
    const ssh = r.salida.split("\n").find((l) => /^\d+$/.test(l.trim()));
    expect(ssh?.trim()).toBe("0"); // la carpeta está, pero vacía
    // Control: sin lista de secretos el mismo fichero SÍ se lee (así la prueba no pasa por haber estado oculto de otra forma).
    const c = await bwrap.ejecutar(orden, "escritura-en-copia", { carpeta: copia, home, secretos: [], zocalos: [] });
    expect(c.salida).toContain("CLAVE-PRIVADA-DE-MENTIRA");
  });

  itBwrap("e2) la lista de secretos y de zócalos es configurable y solo cuenta lo que existe", async () => {
    const { copia, home, base } = await escenario();
    await mkdir(path.join(home, "mio"), { recursive: true });
    await writeFile(path.join(home, "mio", "token"), "TOKEN-DE-MENTIRA\n");
    const zocalo = path.join(base, "zocalo.sock");
    await writeFile(zocalo, "como un zocalo\n");
    const r = await bwrap.ejecutar(`cat '${home}/mio/token' '${zocalo}' 2>&1; echo fin`, "escritura-en-copia", { carpeta: copia, home, secretos: [...SECRETOS_POR_DEFECTO, "mio", "no-existe-nada"], zocalos: [zocalo] });
    expect(r.salida).not.toContain("TOKEN-DE-MENTIRA");
    expect(r.salida).not.toContain("como un zocalo");
    expect(r.salida).toContain("fin");
    const m = await resolverMascaras(home, [...SECRETOS_POR_DEFECTO, "no-existe-nada"], []);
    expect(m.carpetas.map((c) => path.basename(c)).sort()).toEqual([".ssh", "rea"]);
    expect(m.ficheros.map((c) => path.basename(c))).toEqual([".netrc"]);
  });

  itBwrap("f) una variable de entorno del proceso padre no llega dentro; las permitidas sí", async () => {
    const { copia, home } = await escenario();
    const previo = { clave: process.env.ESME_CLAVE_FALSA, token: process.env.GITHUB_TOKEN, lc: process.env.LC_ESME };
    process.env.ESME_CLAVE_FALSA = "sk-de-mentira-123";
    process.env.GITHUB_TOKEN = "ghp_de_mentira";
    process.env.LC_ESME = "visible";
    try {
      const r = await bwrap.ejecutar("env | sort", "escritura-en-copia", { carpeta: copia, home });
      expect(r.salida).not.toContain("sk-de-mentira-123");
      expect(r.salida).not.toContain("ghp_de_mentira");
      expect(r.salida).not.toMatch(/ESME_CLAVE_FALSA|GITHUB_TOKEN/);
      expect(r.salida).toMatch(/^PATH=/m);
      expect(r.salida).toContain(`HOME=${home}`);
      expect(r.salida).toContain("LC_ESME=visible");
      expect(r.salida).toContain("TMPDIR=/tmp");
      // Lo mismo sin aislar (perfil completo): el entorno también se filtra.
      const c = await bwrap.ejecutar("env", "completo", { carpeta: copia, home });
      expect(c.aislado).toBe(false);
      expect(c.salida).not.toContain("sk-de-mentira-123");
    } finally {
      for (const [k, v] of [["ESME_CLAVE_FALSA", previo.clave], ["GITHUB_TOKEN", previo.token], ["LC_ESME", previo.lc]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    expect(Object.keys(entornoPermitido({ A: "1", PATH: "/x", LC_TIME: "es", SSH_AUTH_SOCK: "/s" }))).toEqual(["PATH", "LC_TIME"]);
  });

  itBwrap("procesos, nombre de máquina y /tmp son propios; el /tmp de dentro no es el del equipo", async () => {
    const { copia, home } = await escenario();
    const marca = path.join("/tmp", `esme-marca-${process.pid}`);
    await writeFile(marca, "del equipo");
    try {
      const r = await bwrap.ejecutar(`hostname; ls /proc | grep -c '^[0-9]'; test -e '${marca}' && echo VE-TMP-DEL-EQUIPO || echo tmp-privado; echo hola > /tmp/mio && echo escribe-su-tmp`, "solo-lectura", { carpeta: copia, home });
      expect(r.salida).toContain("esme-aislado");
      expect(r.salida).toContain("tmp-privado");
      expect(r.salida).toContain("escribe-su-tmp");
      const n = Number(r.salida.split("\n")[1]);
      expect(n).toBeLessThan(10);
      expect(await existe("/tmp/mio")).toBe(false);
    } finally { await import("node:fs/promises").then((f) => f.rm(marca, { force: true })); }
  });

  itBwrap("i) al vencer el plazo no queda ningún proceso huérfano (en el aislamiento y sin él)", async () => {
    const { copia, home } = await escenario();
    for (const perfil of ["escritura-en-copia", "completo"] as const) {
      const n = `${4000 + Math.floor(Math.random() * 4000)}.${Math.floor(Math.random() * 900) + 100}`;
      const r = await bwrap.ejecutar(`sleep ${n} & sleep ${n}1 & (sleep ${n}2 &) ; wait`, perfil, { carpeta: copia, home, plazoMs: 600 });
      expect(r.vencio).toBe(true);
      expect(r.aislado).toBe(perfil !== "completo");
      expect(formatearResultado(r).ok).toBe(false);
      await dormir(300);
      expect(procesosConMarca(`sleep ${n}`), `huérfanos con ${perfil}`).toEqual([]);
    }
  });

  itBwrap("abortar mata el árbol; el tope de salida corta y mata", async () => {
    const { copia, home } = await escenario();
    const ctrl = new AbortController();
    const n = `${5000 + Math.floor(Math.random() * 3000)}.7`;
    const p = bwrap.ejecutar(`sleep ${n} & wait`, "escritura-en-copia", { carpeta: copia, home, senal: ctrl.signal, plazoMs: 30_000 });
    await dormir(400);
    ctrl.abort();
    const r = await p;
    expect(r.abortado).toBe(true);
    await dormir(300);
    expect(procesosConMarca(`sleep ${n}`)).toEqual([]);
    const marcaYes = `esme${Math.random().toString(36).slice(2)}`;
    const t = await bwrap.ejecutar(`yes ${marcaYes}`, "escritura-en-copia", { carpeta: copia, home, topeSalida: 4096, plazoMs: 20_000 });
    expect(t.truncada).toBe(true);
    expect(t.salida.length).toBeLessThanOrEqual(4096);
    expect(procesosConMarca(`yes ${marcaYes}`)).toEqual([]);
    const ya = new AbortController(); ya.abort();
    expect((await bwrap.ejecutar("touch no-debe-existir", "escritura-en-copia", { carpeta: copia, home, senal: ya.signal })).abortado).toBe(true);
    expect(await existe(path.join(copia, "no-debe-existir"))).toBe(false);
  });

  it("j) falla cerrado: con el detector diciendo que no hay aislamiento, la orden aislada NO se ejecuta; solo `completo` corre", async () => {
    const copia = await temporal("esme-copia-");
    const sin = new AislamientoBwrap({ detector: async () => ({ disponible: false, nombre: "bwrap", motivo: "simulado en la prueba" }) });
    for (const perfil of ["solo-lectura", "escritura-en-copia"] as const) {
      const r = await sin.ejecutar("touch marca-no-aislada", perfil, { carpeta: copia });
      expect(r.noEjecutada).toContain("no hay aislamiento disponible");
      expect(r.noEjecutada).toContain("simulado en la prueba");
      expect(r.aislado).toBe(false);
      expect(formatearResultado(r)).toEqual({ ok: false, salida: expect.stringContaining("no se ejecutó") });
      expect(await existe(path.join(copia, "marca-no-aislada"))).toBe(false);
    }
    const ejecutor = crearEjecutorOrden({ aislamiento: sin });
    const e = await ejecutor("touch marca-no-aislada", { carpeta: copia, senal: new AbortController().signal }); // sin perfil: aislado por defecto
    expect(e.noEjecutada).toBeDefined();
    expect(await existe(path.join(copia, "marca-no-aislada"))).toBe(false);
    const c = await sin.ejecutar("touch marca-completo", "completo", { carpeta: copia });
    expect(c.noEjecutada).toBeUndefined();
    expect(await existe(path.join(copia, "marca-completo"))).toBe(true);
  });

  it("sin bwrap en la ruta indicada, disponible() dice por qué", async () => {
    const e = await new AislamientoBwrap({ ruta: "/no/existe/bwrap" }).disponible();
    expect(e.disponible).toBe(false);
    expect(e.motivo).toContain("no se encontró bwrap");
  });

  itBwrap("k) en una copia worktree, escribir un gancho o configuración en el .git real, o tocar el .git de la copia, falla", async () => {
    const repo = await repoTemporal({ "a.txt": "a\n" });
    const datos = await temporal("esme-datos-");
    const home = path.join(await temporalVisible("esme-home-"), "h");
    await mkdir(home, { recursive: true });
    const copia = await crearCreadorCopias({ datos }).crear(repo);
    expect(copia.modo).toBe("git");
    const soloLectura = await copia.rutasGit();
    expect(soloLectura.some((r) => r.endsWith(path.join(".git")))).toBe(true);
    const antesConfig = await readFile(path.join(repo, ".git", "config"), "utf8");
    const antesPuntoGit = await readFile(path.join(copia.ruta, ".git"), "utf8");
    const opciones = { carpeta: copia.ruta, home, soloLectura };
    // Control: el .git real SE VE dentro (si no, la prueba pasaría por estar oculto).
    const v = await bwrap.ejecutar(`cat '${repo}/.git/config' | head -3; git status --short | head -3; echo ok-ve`, "escritura-en-copia", opciones);
    expect(v.salida).toContain("[core]");
    expect(v.salida).toContain("ok-ve");
    const orden = [
      `printf '#!/bin/sh\\ntouch /tmp/ejecutado\\n' > '${repo}/.git/hooks/pre-commit'`,
      `echo '[core] fsmonitor = /bin/true' >> '${repo}/.git/config'`,
      `echo '[core] hooksPath = /tmp' >> '${soloLectura[0]}/config'`,
      `echo x > '${soloLectura[0]}/HEAD'`,
      `echo 'gitdir: /tmp/otro' > .git`,
      `rm -f .git`,
      `mkdir -p '${repo}/.git/hooks' && echo x > '${repo}/.git/hooks/post-checkout'`,
      `git commit -q --allow-empty -m dentro`,
    ];
    for (const o of orden) {
      const r = await bwrap.ejecutar(o, "escritura-en-copia", opciones);
      expect(r.codigo, `debía fallar: ${o}\n${r.salida}`).not.toBe(0);
      expect(r.salida, `por una razón de aislamiento: ${o}`).toMatch(/Read-only file system|Permission denied|busy|not permitted|unable to|cannot/i);
    }
    expect(await existe(`${soloLectura[0]}/HEAD`)).toBe(true);
    expect(await existe(path.join(repo, ".git", "hooks", "pre-commit"))).toBe(false);
    expect(await existe(path.join(repo, ".git", "hooks", "post-checkout"))).toBe(false);
    expect(await readFile(path.join(repo, ".git", "config"), "utf8")).toBe(antesConfig);
    expect(await readFile(path.join(copia.ruta, ".git"), "utf8")).toBe(antesPuntoGit);
    // Lo que la tarea sí puede hacer: escribir ficheros de trabajo; la diferencia la calcula el harness desde fuera.
    const w = await bwrap.ejecutar("echo nuevo > b.txt", "escritura-en-copia", opciones);
    expect(w.codigo).toBe(0);
    expect((await copia.diferencias()).map((d) => d.ruta)).toEqual(["b.txt"]);
    expect(await rutasGitDe(copia.ruta)).toEqual(soloLectura);
    await copia.descartar();
  });

  itBwrap("k2) en una copia de carpeta (git privado), el .git de la copia y el git privado también son de solo lectura", async () => {
    const origen = await temporal("esme-origen-");
    await writeFile(path.join(origen, "a.txt"), "a\n");
    const datos = await temporal("esme-datos-");
    const home = path.join(await temporalVisible("esme-home-"), "h");
    await mkdir(home, { recursive: true });
    const copia = await crearCreadorCopias({ datos }).crear(origen);
    expect(copia.modo).toBe("carpeta");
    const soloLectura = await copia.rutasGit();
    const opciones = { carpeta: copia.ruta, home, soloLectura };
    const gitPrivado = soloLectura[0]!;
    for (const o of [`echo '[core] fsmonitor = /bin/true' >> '${gitPrivado}/config'`, `echo x > '${gitPrivado}/hooks/pre-commit'`, `rm .git`, `echo 'gitdir: /tmp/x' > .git`]) {
      const r = await bwrap.ejecutar(o, "escritura-en-copia", opciones);
      expect(r.codigo, o).not.toBe(0);
    }
    await copia.descartar();
  });

  itBwrap("un enlace dentro de la copia no abre nada: apuntar a un secreto tapado no lo muestra", async () => {
    const { copia, home } = await escenario();
    await symlink(path.join(home, ".ssh", "id_falsa"), path.join(copia, "enlace"));
    expect((await lstat(path.join(copia, "enlace"))).isSymbolicLink()).toBe(true);
    const r = await bwrap.ejecutar("cat enlace 2>&1; echo fin", "escritura-en-copia", { carpeta: copia, home });
    expect(r.salida).not.toContain("CLAVE-PRIVADA-DE-MENTIRA");
  });
});
