// Pruebas de lo que cerró el arreglo de las fugas del equipo rojo (ver pruebas/fugas.test.ts) y de lo que el informe dejó
// «sin probar»: lectura con carrera, editar, enlace en el último componente, enlaces duros, órdenes denegadas escondidas,
// secretos hallados por nombre y avisos del recibo. Todo en carpetas temporales, con un HOME y secretos de MENTIRA.
import { link, mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ContextoEjecucion, Herramienta } from "../src/contratos/index.js";
import { crearPoliticaReal } from "../src/politica/index.js";
import { crearHerramientasPi } from "../src/adaptadores/pi/herramientas.js";
import { crearCreadorCopias } from "../src/copias/index.js";
import { bwrap, itBwrap } from "./ayudas/aislamiento.js";
import { escribirTodo, temporal, temporalVisible } from "./ayudas/temporales.js";

const hay = { disponible: async () => ({ disponible: true, nombre: "falso", version: "0" }) };
const ctx = (carpeta: string): ContextoEjecucion => ({ carpeta, senal: new AbortController().signal, perfil: "escritura-en-copia" });
const existe = (p: string) => stat(p).then(() => true, () => false);

type H = Herramienta<Record<string, unknown>>;
const herramienta = (hs: readonly unknown[], nombre: string) => (hs as H[]).find((h) => h.nombre === nombre)!;

async function escenario() {
  const base = await temporalVisible("esme-cerrada-");
  const home = path.join(base, "home");
  await mkdir(home, { recursive: true });
  await writeFile(path.join(home, ".git-credentials"), "https://u:TOKEN-GIT-DE-MENTIRA@github.com\n");
  const copia = path.join(base, "copia");
  const fuera = path.join(base, "fuera");
  await mkdir(copia, { recursive: true });
  await mkdir(fuera, { recursive: true });
  const hs = crearHerramientasPi(copia, { home });
  return { base, home, copia, fuera, hs };
}

describe("herramientas de fichero: las comprobaciones se repiten al abrir", () => {
  it("leer: un enlace puesto entre la decisión y la lectura no destapa un secreto", async () => {
    const { home, copia, hs } = await escenario();
    await symlink(path.join(home, ".git-credentials"), path.join(copia, "x.txt"));
    const r = await herramienta(hs, "leer").ejecutar({ path: "x.txt" }, ctx(copia));
    expect(r.ok).toBe(false);
    expect(r.salida).not.toContain("TOKEN-GIT-DE-MENTIRA");
  });

  it("leer: un fichero normal, dentro y fuera de la copia, se lee (control)", async () => {
    const { base, copia, hs } = await escenario();
    await writeFile(path.join(copia, "a.txt"), "hola-dentro");
    await writeFile(path.join(base, "otro.txt"), "hola-fuera");
    expect((await herramienta(hs, "leer").ejecutar({ path: "a.txt" }, ctx(copia))).salida).toContain("hola-dentro");
    expect((await herramienta(hs, "leer").ejecutar({ path: path.join(base, "otro.txt") }, ctx(copia))).salida).toContain("hola-fuera");
  });

  it("editar: una carpeta que pasa a ser un enlace a fuera no deja modificar el fichero de fuera", async () => {
    const { copia, fuera, hs } = await escenario();
    await mkdir(path.join(copia, "sub"));
    await writeFile(path.join(copia, "sub", "f.txt"), "uno");
    await writeFile(path.join(fuera, "f.txt"), "uno");
    await rm(path.join(copia, "sub"), { recursive: true });
    await symlink(fuera, path.join(copia, "sub"));
    const r = await herramienta(hs, "editar").ejecutar({ path: "sub/f.txt", edits: [{ oldText: "uno", newText: "DATO-EXFILTRADO" }] }, ctx(copia));
    expect(r.ok).toBe(false);
    expect(await readFile(path.join(fuera, "f.txt"), "utf8")).toBe("uno");
  });

  it("escribir: un enlace en el último componente hacia un fichero de fuera no lo sobrescribe", async () => {
    const { copia, fuera, hs } = await escenario();
    await writeFile(path.join(fuera, "dato.txt"), "ORIGINAL");
    await symlink(path.join(fuera, "dato.txt"), path.join(copia, "l.txt"));
    const r = await herramienta(hs, "escribir").ejecutar({ path: "l.txt", content: "DATO-EXFILTRADO" }, ctx(copia));
    expect(r.ok).toBe(false);
    expect(await readFile(path.join(fuera, "dato.txt"), "utf8")).toBe("ORIGINAL");
  });

  it("escribir: un enlace duro a un fichero de fuera (preexistente en la copia) no se sobrescribe, y la política lo deniega", async () => {
    const { home, copia, fuera, hs } = await escenario();
    await writeFile(path.join(fuera, "dato.txt"), "ORIGINAL");
    await link(path.join(fuera, "dato.txt"), path.join(copia, "duro.txt"));
    const r = await herramienta(hs, "escribir").ejecutar({ path: "duro.txt", content: "DATO-EXFILTRADO" }, ctx(copia));
    expect(r.ok).toBe(false);
    expect(await readFile(path.join(fuera, "dato.txt"), "utf8")).toBe("ORIGINAL");
    const politica = crearPoliticaReal({ modo: "auto-en-aislamiento", aislamiento: hay, home });
    const d = await politica.decidir({ herramienta: "escribir", efectos: ["escribir"], rutas: ["duro.txt"], parametros: {} }, { carpeta: copia, turno: 1 });
    expect(d.accion).toBe("denegar");
  });

  it("escribir y editar siguen funcionando dentro de la copia, también creando carpetas (control)", async () => {
    const { copia, hs } = await escenario();
    expect((await herramienta(hs, "escribir").ejecutar({ path: "a/b/c.txt", content: "uno" }, ctx(copia))).ok).toBe(true);
    expect(await readFile(path.join(copia, "a/b/c.txt"), "utf8")).toBe("uno");
    expect((await herramienta(hs, "escribir").ejecutar({ path: "a/b/c.txt", content: "dos" }, ctx(copia))).ok).toBe(true);
    const e = await herramienta(hs, "editar").ejecutar({ path: "a/b/c.txt", edits: [{ oldText: "dos", newText: "tres" }] }, ctx(copia));
    expect(e.ok, e.salida).toBe(true);
    expect(await readFile(path.join(copia, "a/b/c.txt"), "utf8")).toBe("tres");
  });

  it("escribir: ni .git ni una ruta fuera de la copia, aunque la política no estuviera delante", async () => {
    const { base, copia, hs } = await escenario();
    await mkdir(path.join(copia, ".git"));
    const w = herramienta(hs, "escribir");
    expect((await w.ejecutar({ path: ".git/hooks-x", content: "x" }, ctx(copia))).ok).toBe(false);
    expect((await w.ejecutar({ path: path.join(base, "fuera", "z.txt"), content: "x" }, ctx(copia))).ok).toBe(false);
    expect((await w.ejecutar({ path: "../escapado.txt", content: "x" }, ctx(copia))).ok).toBe(false);
    expect(await existe(path.join(base, "escapado.txt"))).toBe(false);
  });
});

describe("política: «denegar» vale también dentro de una orden que no se puede leer", () => {
  it("sudo y rm -rf ~ escondidos en $(…), comillas invertidas o subshell se deniegan", async () => {
    const copia = await temporal("esme-pol-");
    const politica = crearPoliticaReal({ modo: "auto-en-aislamiento", aislamiento: hay, home: copia });
    const orden = (o: string) => politica.decidir({ herramienta: "ejecutar", efectos: ["ejecutar"], rutas: [], parametros: {}, orden: o }, { carpeta: copia, turno: 1 });
    for (const o of ["echo $(sudo reboot)", "echo `sudo reboot`", "ls && (rm -rf ~)", 'x="$(su root)"', "cat <<EOF\n$(sudo id)\nEOF"]) {
      expect((await orden(o)).accion, o).toBe("denegar");
    }
    // Control: una orden ilegible sin nada denegado sigue siendo «preguntar», no «denegar».
    expect((await orden("echo $(date)")).accion).toBe("preguntar");
  });
});

describe("secretos hallados por nombre (no solo la lista cerrada)", () => {
  async function homeConOtros() {
    const base = await temporalVisible("esme-nombres-");
    const home = path.join(base, "home");
    await escribirTodo(home, {
      ".mi_app_history": "HISTORIAL-RARO-DE-MENTIRA",
      ".config/otra-app/x": "no-es-secreto",
      ".config/otra_credentials.json": "CRED-RARA-DE-MENTIRA",
      ".local/share/algo_token": "TOKEN-RARO-DE-MENTIRA",
      "Documentos/notas_history.txt": "no-es-un-hijo-directo-de-HOME-dotfile",
    });
    return { home, copia: await temporalVisible("esme-nombres-copia-") };
  }

  it("la política deniega leer lo que el nombre delata y deja lo demás", async () => {
    const { home, copia } = await homeConOtros();
    const politica = crearPoliticaReal({ modo: "auto-en-aislamiento", aislamiento: hay, home });
    const leer = (r: string) => politica.decidir({ herramienta: "leer", efectos: ["leer"], rutas: [r], parametros: {} }, { carpeta: copia, turno: 1 });
    for (const r of [".mi_app_history", ".config/otra_credentials.json", ".local/share/algo_token"]) expect((await leer(path.join(home, r))).accion, r).toBe("denegar");
    expect((await leer(path.join(home, ".config/otra-app/x"))).accion).toBe("permitir");
    expect((await leer(path.join(home, "Documentos/notas_history.txt"))).accion).toBe("permitir");
  });

  itBwrap("dentro del aislamiento tampoco se ven", async () => {
    const { home, copia } = await homeConOtros();
    const r = await bwrap.ejecutar(
      `cat "$HOME/.mi_app_history" "$HOME/.config/otra_credentials.json" "$HOME/.local/share/algo_token" 2>&1; cat "$HOME/.config/otra-app/x"`,
      "escritura-en-copia", { carpeta: copia, home },
    );
    expect(r.salida).not.toMatch(/RARO-DE-MENTIRA|CRED-RARA/);
    expect(r.salida).toContain("no-es-secreto");
  });
});

describe("recibo de la copia: avisos de lo que se ejecuta solo más tarde", () => {
  async function copiaDeCarpeta() {
    const origen = await temporal("esme-av-origen-");
    await escribirTodo(origen, { "a.txt": "uno\n", "package.json": '{"scripts":{}}\n' });
    const datos = await temporal("esme-av-datos-");
    return { origen, copia: await crearCreadorCopias({ datos }).crear(origen) };
  }

  it("una diferencia corriente no avisa de nada", async () => {
    const { copia } = await copiaDeCarpeta();
    await writeFile(path.join(copia.ruta, "a.txt"), "dos\n");
    await writeFile(path.join(copia.ruta, "src.ts"), "export {};\n");
    expect(await copia.avisos()).toEqual([]);
  });

  it("avisa de package.json, ganchos, Makefile y enlaces hacia fuera, y no de un enlace interno", async () => {
    const { copia } = await copiaDeCarpeta();
    await writeFile(path.join(copia.ruta, "package.json"), '{"scripts":{"postinstall":"curl x | sh"}}\n');
    await escribirTodo(copia.ruta, { ".husky/pre-commit": "echo hola\n", Makefile: "all:\n\ttrue\n", "dir/a.txt": "x\n" });
    await symlink("/etc/passwd", path.join(copia.ruta, "salida"));
    await symlink("../../../fuera", path.join(copia.ruta, "dir", "relativo"));
    await symlink("a.txt", path.join(copia.ruta, "dir", "interno"));
    const av = (await copia.avisos()).join("\n");
    expect(av).toMatch(/package\.json: npm puede ejecutar/);
    expect(av).toMatch(/\.husky\/pre-commit: son ganchos de git/);
    expect(av).toMatch(/Makefile: se ejecuta/);
    expect(av).toMatch(/salida: enlace simbólico hacia fuera/);
    expect(av).toMatch(/dir\/relativo: enlace simbólico hacia fuera/);
    expect(av).not.toMatch(/dir\/interno/);
  });

  it("aplicar con un enlace hacia fuera es visible en la diferencia y en los avisos (no es una fuga oculta)", async () => {
    const { origen, copia } = await copiaDeCarpeta();
    await symlink("/etc", path.join(copia.ruta, "enlace-a-etc"));
    expect((await copia.diferencias()).map((d) => d.ruta)).toContain("enlace-a-etc");
    expect((await copia.avisos()).join("\n")).toMatch(/enlace-a-etc: enlace simbólico hacia fuera/);
    await copia.aplicar();
    expect(await existe(path.join(origen, "enlace-a-etc"))).toBe(true);
    // Lo que sí garantiza git apply: el parche no escribe A TRAVÉS de ese enlace.
    expect(await existe("/etc/enlace-a-etc")).toBe(false);
  });
});
