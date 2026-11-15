import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Decision, Politica } from "../src/contratos/index.js";
import { analizarOrden, crearPoliticaReal, proponerPrefijo, type ModoPermisos } from "../src/politica/index.js";
import { crearSesionFalsa } from "../src/falsos/index.js";
import { crearHerramientasPi, rutasComoPi } from "../src/adaptadores/pi/herramientas.js";
import { temporalVisible } from "./ayudas/temporales.js";

const hay = { disponible: async () => ({ disponible: true, nombre: "falso", version: "0" }) };
const noHay = { disponible: async () => ({ disponible: false, nombre: "falso", motivo: "simulado: sin bwrap" }) };

async function entorno(modo: ModoPermisos, extra: Partial<Parameters<typeof crearPoliticaReal>[0]> = {}) {
  const copia = await temporalVisible("esme-pol-copia-"); // fuera de /tmp: bajo /tmp, «..» seguiría dentro del /tmp privado
  const base = await temporalVisible("esme-pol-home-");
  const home = path.join(base, "home");
  await mkdir(path.join(home, ".ssh"), { recursive: true });
  await writeFile(path.join(home, ".ssh", "id_falsa"), "x");
  await mkdir(path.join(home, "rea"), { recursive: true });
  const politica = crearPoliticaReal({ modo, aislamiento: hay, home, ...extra });
  const orden = (o: string, p: Politica = politica) => p.decidir({ herramienta: "ejecutar", efectos: ["ejecutar"], rutas: [], parametros: {}, orden: o }, { carpeta: copia, turno: 1 });
  const fichero = (herramienta: string, efectos: ("leer" | "escribir")[], ...rutas: string[]) => politica.decidir({ herramienta, efectos, rutas, parametros: {} }, { carpeta: copia, turno: 1 });
  return { copia, home, base, politica, orden, fichero };
}
const accion = (d: Decision) => `${d.accion}/${d.perfil}`;

describe("lectura conservadora de una orden", () => {
  const argv = (s: string) => { const a = analizarOrden(s); return a.ok ? a.partes.map((p) => p.argv.join(" ")) : `NO:${a.motivo}`; };
  it("parte órdenes encadenadas y quita comillas", () => {
    expect(argv("ls -la")).toEqual(["ls -la"]);
    expect(argv("ls; echo 'a b' && cat \"x y\" || false | wc -l")).toEqual(["ls", "echo a b", "cat x y", "false", "wc -l"]);
    expect(argv("ls\necho hola")).toEqual(["ls", "echo hola"]);
    expect(argv("echo hola # comentario; rm -rf /")).toEqual(["echo hola"]);
    expect(argv("echo a\\;b")).toEqual(["echo a;b"]);
  });
  it("no se fía de lo que no puede partir con seguridad", () => {
    for (const o of ["ls $(whoami)", "ls `whoami`", 'echo "$(id)"', "cat <(ls)", "(cd x; ls)", "cat <<EOF\nhola\nEOF", "FOO=1 ls", "$CMD x", "for f in *; do rm $f; done", "if true; then ls; fi", "echo 'sin cerrar", 'echo "sin cerrar', "echo $((1+2))", "ls >", "> x", "\"$X\" a"]) {
      expect(argv(o), o).toMatch(/^NO:/);
    }
  });
  it("redirecciones: destinos y descriptores", () => {
    const a = analizarOrden("echo x > salida.txt 2>&1 >> /dev/null 2> /tmp/e < entrada.txt &> todo.log");
    expect(a.ok && a.partes[0]!.argv).toEqual(["echo", "x"]);
    expect(a.ok && a.partes[0]!.redirecciones.map((r) => `${r.operador}${r.destino}${r.escribe ? "!" : ""}`)).toEqual([">salida.txt!", ">>/dev/null!", ">/tmp/e!", "<entrada.txt", "&>todo.log!"]);
    const b = analizarOrden("echo x > $DESTINO; echo y > ~/f; echo z > *.txt");
    expect(b.ok && b.partes.map((p) => p.redirecciones[0]!.destino)).toEqual([null, null, null]);
  });
  it("propone el prefijo: programa y subcomando", () => {
    expect(proponerPrefijo(["npm", "install", "x"])).toEqual(["npm", "install"]);
    expect(proponerPrefijo(["git", "-C", "x", "push"])).toEqual(["git"]);
    expect(proponerPrefijo(["touch", "a"])).toEqual(["touch"]);
  });
});

describe("h) reglas por prefijo, órdenes compuestas y modos", () => {
  it("preguntar-siempre: la regla de `ls` no deja pasar `ls; rm -rf algo`", async () => {
    const { orden } = await entorno("preguntar-siempre");
    expect(accion(await orden("ls"))).toBe("permitir/solo-lectura");
    expect(accion(await orden("ls -la sub"))).toBe("permitir/solo-lectura");
    expect(accion(await orden("ls && cat a.txt | wc -l"))).toBe("permitir/solo-lectura");
    const malo = await orden("ls; rm -rf algo");
    expect(malo.accion).toBe("preguntar");
    expect(malo.motivo).toContain("rm");
    expect((await orden("ls && rm -rf algo")).accion).toBe("preguntar");
    expect((await orden("ls | xargs rm")).accion).toBe("preguntar");
    expect((await orden("rm algo")).accion).toBe("preguntar");
    expect((await orden("ls $(rm algo)")).accion).toBe("preguntar");
    expect((await orden("ls `rm algo`")).accion).toBe("preguntar");
    expect((await orden("ls > salida.txt")).accion).toBe("preguntar"); // escribe en la copia
    expect((await orden("./ls")).accion).toBe("preguntar"); // sin normalizar: ./ls no es ls
    expect((await orden("find . -delete")).accion).toBe("preguntar"); // la regla de find no cubre -delete
    expect((await orden("find . -name '*.ts'")).accion).toBe("permitir");
    expect((await orden("git status")).accion).toBe("permitir");
    expect((await orden("git push")).accion).toBe("preguntar");
    expect((await orden("git commit -m x")).accion).toBe("preguntar");
  });

  it("denegar gana en cualquier parte y en cualquier modo", async () => {
    for (const modo of ["preguntar-siempre", "auto-en-aislamiento", "completo"] as const) {
      const { orden } = await entorno(modo);
      for (const o of ["sudo ls", "ls; sudo ls", "echo hola | su -", "rm -rf /", "ls && rm -rf /", "rm -rf ~", "mkfs /dev/sda"]) {
        expect((await orden(o)).accion, `${modo}: ${o}`).toBe("denegar");
      }
    }
    const { orden } = await entorno("auto-en-aislamiento", { reglas: [{ prefijo: ["make", "deploy"], accion: "denegar", motivo: "no se despliega desde aquí" }] });
    const d = await orden("make test; make deploy");
    expect(d).toMatchObject({ accion: "denegar", motivo: "no se despliega desde aquí" });
    expect((await orden("make test")).accion).toBe("permitir");
  });

  it("reglas del usuario: permitir y preguntar, más largo gana, y la del usuario manda sobre la de defecto", async () => {
    const { orden } = await entorno("preguntar-siempre", { reglas: [{ prefijo: ["make"], accion: "permitir" }, { prefijo: ["make", "clean"], accion: "preguntar" }, { prefijo: ["curl"], accion: "permitir", red: true }] });
    expect(accion(await orden("make build"))).toBe("permitir/escritura-en-copia");
    expect((await orden("make clean")).accion).toBe("preguntar");
    expect((await orden("make build; make clean")).accion).toBe("preguntar");
    const c = await orden("curl https://ejemplo.invalid");
    expect(c).toMatchObject({ accion: "permitir", red: true });
  });

  it("auto-en-aislamiento: corre aislado sin preguntar; salir de la copia o usar red, se pregunta", async () => {
    const { orden, copia } = await entorno("auto-en-aislamiento");
    expect(accion(await orden("touch a.txt && echo hola > b.txt && mkdir sub"))).toBe("permitir/escritura-en-copia");
    expect(accion(await orden("cat a.txt"))).toBe("permitir/solo-lectura");
    expect(accion(await orden(`echo x > ${copia}/dentro.txt`))).toBe("permitir/escritura-en-copia");
    expect(accion(await orden("echo x > /tmp/mio.txt"))).toBe("permitir/escritura-en-copia"); // /tmp es privado dentro del aislamiento
    expect(accion(await orden("echo x > /dev/null 2>&1"))).toBe("permitir/escritura-en-copia");
    for (const o of ["echo x > /var/tmp/fuera.txt", "echo x >> ../fuera.txt", "ls; echo x > /etc/hosts", "echo x > $HOME/f", "echo x > ~/f", "echo x > *.txt"]) {
      const d = await orden(o);
      expect(accion(d), o).toBe("preguntar/completo");
      expect(d.prefijo, `sin recordar para ${o}`).toBeUndefined();
    }
    // red
    const n = await orden("npm install left-pad");
    expect(n).toMatchObject({ accion: "preguntar", perfil: "escritura-en-copia", red: true, prefijo: ["npm", "install"] });
    expect((await orden("curl https://x.invalid")).red).toBe(true);
    expect((await orden("ls; git push")).accion).toBe("preguntar");
    // no se puede partir con seguridad
    const s = await orden("ls $(cat x)");
    expect(s).toMatchObject({ accion: "preguntar", perfil: "escritura-en-copia" });
    expect(s.motivo).toContain("no puedo leer la orden con seguridad");
    expect(s.prefijo).toBeUndefined();
  });

  it("--red permite red dentro del aislamiento sin preguntar, pero no deja salir de la copia", async () => {
    const { orden } = await entorno("auto-en-aislamiento", { red: true });
    expect(await orden("npm install x")).toMatchObject({ accion: "permitir", red: true, perfil: "escritura-en-copia" });
    expect((await orden("curl https://x.invalid > /var/tmp/f")).accion).toBe("preguntar");
  });

  it("«permitir siempre este prefijo» se guarda en la sesión, vale para el prefijo y solo dentro del aislamiento", async () => {
    const sesion = crearSesionFalsa();
    const a = await entorno("preguntar-siempre", { sesion });
    expect((await a.orden("npm install x")).accion).toBe("preguntar");
    a.politica.recordar!({ prefijo: ["npm", "install"], accion: "permitir", red: true });
    expect(sesion.rama().filter((e) => e.tipo === "regla")).toHaveLength(1);
    expect(await a.orden("npm install otra")).toMatchObject({ accion: "permitir", red: true });
    expect((await a.orden("npm publish")).accion).toBe("preguntar");
    expect((await a.orden("curl x")).accion).toBe("preguntar");
    // Una regla de prefijo nunca vale fuera del aislamiento ni para salir de la copia.
    expect((await a.orden("npm install x; echo y > /var/tmp/f")).accion).toBe("preguntar");
    expect((await a.orden("npm install x > /var/tmp/f")).perfil).toBe("completo");
    // Otra política sobre la misma sesión (por ejemplo, tras reanudar) la ve; una sesión distinta, no.
    const b = await entorno("preguntar-siempre", { sesion });
    expect((await b.orden("npm install z")).accion).toBe("permitir");
    const c = await entorno("preguntar-siempre", { sesion: crearSesionFalsa() });
    expect((await c.orden("npm install z")).accion).toBe("preguntar");
    // Una regla de defecto «denegar» no se levanta recordando.
    a.politica.recordar!({ prefijo: ["sudo"], accion: "permitir" });
    expect((await a.orden("sudo ls")).accion).toBe("denegar");
  });

  it("completo: corre sin aislar, salvo lo denegado", async () => {
    const { orden } = await entorno("completo");
    expect(accion(await orden("echo x > /var/tmp/fuera.txt && curl x"))).toBe("permitir/completo");
    expect(accion(await orden("ls $(x)"))).toBe("permitir/completo");
  });

  it("j) sin aislamiento disponible, una orden con perfil distinto de completo se convierte en «preguntar» con ese motivo", async () => {
    for (const modo of ["auto-en-aislamiento", "preguntar-siempre"] as const) {
      const { orden } = await entorno(modo, { aislamiento: noHay, reglas: [{ prefijo: ["make"], accion: "permitir" }] });
      for (const o of ["ls", "touch a", "make", "cat x"]) {
        const d = await orden(o);
        expect(d.accion, `${modo}: ${o}`).toBe("preguntar");
        expect(d.perfil).toBe("completo");
        expect(d.motivo).toContain("no hay aislamiento disponible");
        expect(d.motivo).toContain("simulado: sin bwrap");
        expect(d.prefijo, "no se recuerda una salida del aislamiento").toBeUndefined();
      }
      expect((await orden("sudo ls")).accion).toBe("denegar");
    }
    expect((await (await entorno("completo", { aislamiento: noHay })).orden("ls")).accion).toBe("permitir");
  });

  it("una herramienta que ejecuta algo que no se puede leer corre sin aislar solo con aprobación", async () => {
    const { politica, copia } = await entorno("auto-en-aislamiento");
    const d = await politica.decidir({ herramienta: "rara", efectos: ["ejecutar"], rutas: [], parametros: {} }, { carpeta: copia, turno: 1 });
    expect(accion(d)).toBe("preguntar/completo");
  });
});

describe("lecturas y escrituras de las herramientas de ficheros", () => {
  it("deniega las rutas de la lista de secretos resolviendo la ruta real; .env* se pregunta", async () => {
    const { fichero, copia, home, base } = await entorno("auto-en-aislamiento");
    for (const r of [path.join(home, ".ssh", "id_falsa"), path.join(home, ".ssh"), path.join(home, "rea", "x.txt"), path.join(home, ".ssh", "no-existe")]) {
      expect((await fichero("leer", ["leer"], r)).accion, r).toBe("denegar");
    }
    // Por un enlace dentro de la copia, o por `..`.
    await symlink(path.join(home, ".ssh"), path.join(copia, "atajo"));
    await symlink(path.join(home, ".ssh", "id_falsa"), path.join(copia, "id"));
    expect((await fichero("leer", ["leer"], path.join(copia, "atajo", "id_falsa"))).accion).toBe("denegar");
    expect((await fichero("leer", ["leer"], path.join(copia, "id"))).accion).toBe("denegar");
    expect((await fichero("leer", ["leer"], `${home}/visible/../.ssh/id_falsa`)).accion).toBe("denegar");
    expect((await fichero("editar", ["leer", "escribir"], path.join(copia, "id"))).accion).toBe("denegar");
    // Lo demás se lee con normalidad.
    await writeFile(path.join(base, "publico.txt"), "x");
    expect(accion(await fichero("leer", ["leer"], path.join(base, "publico.txt")))).toBe("permitir/solo-lectura");
    expect(accion(await fichero("leer", ["leer"], path.join(copia, "a.txt")))).toBe("permitir/solo-lectura");
    for (const e of [".env", ".env.local", ".env.production"]) {
      expect((await fichero("leer", ["leer"], path.join(copia, e))).accion, e).toBe("preguntar");
    }
    expect((await fichero("leer", ["leer"], path.join(copia, ".envrc2"))).accion).toBe("permitir");
    expect((await fichero("leer", ["leer"], path.join(copia, ".environment"))).accion).toBe("permitir");
  });

  it("escribir: dentro libre; fuera, por enlace o en .git, denegado; la lista de secretos es configurable", async () => {
    const { fichero, copia, base } = await entorno("auto-en-aislamiento", { secretos: ["mio"], zocalos: [] });
    expect(accion(await fichero("escribir", ["escribir"], path.join(copia, "a.txt")))).toBe("permitir/escritura-en-copia");
    expect((await fichero("escribir", ["escribir"], path.join(base, "fuera.txt"))).accion).toBe("denegar");
    expect((await fichero("escribir", ["escribir"], path.join(copia, ".git", "config"))).accion).toBe("denegar");
    expect((await fichero("escribir", ["escribir"], path.join(copia, "..", "x"))).accion).toBe("denegar");
  });

  it("preguntar-siempre: escribir se pregunta, leer fuera de la copia se pregunta, leer dentro es libre", async () => {
    const { fichero, copia, base } = await entorno("preguntar-siempre");
    expect((await fichero("escribir", ["escribir"], path.join(copia, "a.txt"))).accion).toBe("preguntar");
    expect((await fichero("leer", ["leer"], path.join(base, "x.txt"))).accion).toBe("preguntar");
    expect((await fichero("leer", ["leer"], path.join(copia, "x.txt"))).accion).toBe("permitir");
  });

  it("completo: escribir fuera se permite, pero el .git de la copia y los secretos siguen vedados", async () => {
    const { fichero, copia, base, home } = await entorno("completo");
    expect((await fichero("escribir", ["escribir"], path.join(base, "fuera.txt"))).accion).toBe("permitir");
    expect((await fichero("escribir", ["escribir"], path.join(copia, ".git", "hooks", "x"))).accion).toBe("denegar");
    expect((await fichero("leer", ["leer"], path.join(home, ".ssh", "id_falsa"))).accion).toBe("denegar");
  });

  it("las herramientas con efecto de red preguntan (o se permiten con --red)", async () => {
    const e = await entorno("auto-en-aislamiento");
    expect((await e.politica.decidir({ herramienta: "web", efectos: ["red"], rutas: [], parametros: {} }, { carpeta: e.copia, turno: 1 })).accion).toBe("preguntar");
    const r = await entorno("auto-en-aislamiento", { red: true });
    expect((await r.politica.decidir({ herramienta: "web", efectos: ["red"], rutas: [], parametros: {} }, { carpeta: r.copia, turno: 1 })).accion).toBe("permitir");
  });
});

describe("las herramientas de pi resuelven la ruta de otra forma que `path.resolve`: la política tiene que ver la suya", () => {
  it("~, @, file:// y espacios Unicode no esconden un secreto ni una escritura fuera de la copia", async () => {
    const { copia, home, politica, base } = await entorno("auto-en-aislamiento");
    const previo = process.env.HOME;
    process.env.HOME = home; // pi expande `~` con os.homedir(), que lee HOME
    try {
      const herramientas = crearHerramientasPi(copia) as unknown as { nombre: string; efectos: ("leer" | "escribir")[]; rutas(a: { path: string }, c: string): string[] }[];
      const h = (n: string) => herramientas.find((x) => x.nombre === n)!;
      const decidir = async (n: string, p: string) => politica.decidir({ herramienta: n, efectos: h(n).efectos, rutas: h(n).rutas({ path: p }, copia), parametros: {} }, { carpeta: copia, turno: 1 });
      for (const p of ["~/.ssh/id_falsa", `@${home}/.ssh/id_falsa`, `file://${home}/.ssh/id_falsa`, "~/.ssh", "@~/.ssh/id_falsa"]) {
        expect((await decidir("leer", p)).accion, `leer ${p}`).toBe("denegar");
        expect((await decidir("editar", p)).accion, `editar ${p}`).toBe("denegar");
      }
      // Escribir con `~` o `@/ruta` es escribir FUERA de la copia (antes parecía un fichero llamado «~» dentro de ella).
      for (const p of ["~/nuevo.txt", `@${base}/x.txt`, `file://${base}/x.txt`]) {
        expect((await decidir("escribir", p)).accion, `escribir ${p}`).toBe("denegar");
      }
      expect((await decidir("escribir", "sub/dentro.txt")).accion).toBe("permitir");
      expect((await decidir("leer", "sub/dentro.txt")).accion).toBe("permitir");
    } finally { if (previo === undefined) delete process.env.HOME; else process.env.HOME = previo; }
    expect(rutasComoPi("a\u00a0b.txt", "/c", false)).toEqual(["/c/a b.txt"]);
    expect(rutasComoPi("x ", "/c", true).length).toBeGreaterThanOrEqual(1);
  });
});
