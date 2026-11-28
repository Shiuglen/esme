// (k) la verificación con una orden: «comprobado» / «no pasó» / «sin comprobar»; la tarea no elige cómo se la comprueba;
// las dependencias de la carpeta real se ven en solo lectura.
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AislamientoBwrap } from "../src/aislamiento/index.js";
import { crearCreadorCopias } from "../src/copias/index.js";
import type { Guion } from "../src/falsos/index.js";
import { detectarPlan, ejecutarVerificacion, guardarPlan, type OpcionesVerificacion } from "../src/verificacion/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { TERMINALES, esEstado, levantar } from "./ayudas/servidor.js";
import { escribirTodo, repoTemporal, temporal, temporalVisible } from "./ayudas/temporales.js";

const bwrap = new AislamientoBwrap();
const PACKAGE = JSON.stringify({ name: "p", scripts: { test: "node tests/run.js" } });
const DEP = { "node_modules/dep/index.js": "module.exports = 42;\n", "node_modules/dep/package.json": JSON.stringify({ name: "dep", main: "index.js" }) };
const PASA = "if (require('dep') !== 42) process.exit(7);\nconsole.log('todo bien');\n";

async function preparar(ficheros: Record<string, string>, o: { deps?: boolean } = {}) {
  const real = await repoTemporal({ ".gitignore": "node_modules\n", ...ficheros });
  if (o.deps !== false) await escribirTodo(real, DEP);
  const datos = await temporalVisible("esme-ver-");
  const copia = await crearCreadorCopias({ datos }).crear(real, { id: "v1" });
  const plan = await guardarPlan(datos, "v1", real);
  const home = await temporal("esme-home-");
  const verificar = (extra: Partial<OpcionesVerificacion> = {}) => ejecutarVerificacion({ id: "v1", datos, copia, aislamiento: bwrap, home, ...extra });
  return { real, datos, copia, plan, verificar };
}
const en = (copia: { ruta: string }, f: string, contenido: string) => { mkdirSync(path.dirname(path.join(copia.ruta, f)), { recursive: true }); writeFileSync(path.join(copia.ruta, f), contenido); };

describe("qué se detecta (de la carpeta real)", () => {
  it("scripts de package.json con el gestor que toque, pytest, Cargo, go.mod, Makefile; .esme/verificar manda", async () => {
    const d = async (f: Record<string, string>) => (await detectarPlan(await repoTemporal(f)));
    const pj = JSON.stringify({ scripts: { typecheck: "tsc", lint: "eslint .", test: "vitest", build: "tsc -p .", dev: "x", start: "y" } });
    expect((await d({ "package.json": pj })).comprobaciones.map((c) => c.orden)).toEqual(["npm run typecheck", "npm run lint", "npm run test", "npm run build"]);
    expect((await d({ "package.json": pj, "pnpm-lock.yaml": "" })).comprobaciones[0]!.orden).toBe("pnpm run typecheck");
    expect((await d({ "package.json": pj, "yarn.lock": "" })).comprobaciones[0]!.orden).toBe("yarn run typecheck");
    expect((await d({ "package.json": JSON.stringify({ scripts: { tipos: "tsc --noEmit", test: 'echo "Error: no test specified" && exit 1' } }) })).comprobaciones.map((c) => c.id)).toEqual(["tipos"]); // el test de relleno de npm no cuenta
    expect((await d({ "pyproject.toml": "[tool.pytest.ini_options]\n", "tests/test_a.py": "" })).comprobaciones.map((c) => c.orden)).toEqual(["python3 -m pytest -q"]);
    expect((await d({ "Cargo.toml": "[package]\n" })).comprobaciones[0]!.orden).toBe("cargo test --offline");
    expect((await d({ "go.mod": "module x\n" })).comprobaciones.map((c) => c.orden)).toEqual(["go vet ./...", "go test ./..."]);
    expect((await d({ Makefile: "check:\n\ttrue\ntest:\n\ttrue\n" })).comprobaciones.map((c) => c.orden)).toEqual(["make check"]);
    expect((await d({ Makefile: "test:\n\ttrue\n" })).comprobaciones.map((c) => c.orden)).toEqual(["make test"]);
    const esme = await d({ "package.json": pj, ".esme/verificar": "exit 0\n" });
    expect(esme.origenPlan).toBe("esme-verificar");
    expect(esme.comprobaciones.map((c) => c.id)).toEqual(["esme-verificar"]);
    const nada = await d({ "LEEME.md": "# nada\n" });
    expect(nada.origenPlan).toBe("ninguno");
    expect(nada.comprobaciones).toEqual([]);
  });
});

describe("el veredicto", () => {
  itBwrap("«comprobado»: el script de prueba pasa, con las dependencias de la carpeta real", async () => {
    const p = await preparar({ "package.json": PACKAGE, "tests/run.js": PASA });
    const r = await p.verificar();
    expect(r.veredicto).toBe("comprobado");
    expect(r.comprobaciones).toHaveLength(1);
    expect(r.comprobaciones[0]).toMatchObject({ id: "test", estado: "paso", paso: true, codigo: 0, orden: "npm run test", origen: "package.json" });
    expect(r.comprobaciones[0]!.salida).toContain("todo bien");
    expect(r.comprobaciones[0]!.ms).toBeGreaterThan(0);
    expect(r.dependencias.montadas).toEqual(["node_modules"]);
    expect(r.origenPlan).toBe("auto");
    expect(r.avisos).toEqual([]);
    // La verificación no ensucia la copia ni deja nada suyo: la diferencia sigue vacía.
    expect(await p.copia.diferencias()).toEqual([]);
    expect(existsSync(path.join(p.copia.ruta, "node_modules"))).toBe(false);
    expect(readdirSync(path.join(p.datos, "verificacion", "v1")).sort()).toEqual(["congelado", "plan.json"]);
  }, 60_000);

  itBwrap("«no pasó»: el script falla y el recibo trae su salida y su código", async () => {
    const p = await preparar({ "package.json": PACKAGE, "tests/run.js": "console.error('EXPLOTO-AQUI'); process.exit(3);\n" });
    const r = await p.verificar();
    expect(r.veredicto).toBe("no-paso");
    expect(r.comprobaciones[0]).toMatchObject({ estado: "fallo", paso: false, codigo: 3 });
    expect(r.comprobaciones[0]!.salida).toContain("EXPLOTO-AQUI");
    expect(r.resumen).toMatch(/^no pasó: test/);
  }, 60_000);

  it("«sin comprobar»: si no se detectó nada, no dice comprobado", async () => {
    const p = await preparar({ "LEEME.md": "# nada\n" }, { deps: false });
    const r = await p.verificar();
    expect(r.veredicto).toBe("sin-comprobar");
    expect(r.comprobaciones).toEqual([]);
    expect(r.resumen).toMatch(/no se detectó nada/);
  });

  it("nunca dice «comprobado» sin haber ejecutado algo: sin aislamiento disponible o con la señal abortada, «sin comprobar»", async () => {
    const p = await preparar({ "package.json": PACKAGE, "tests/run.js": PASA });
    const sin = new AislamientoBwrap({ detector: async () => ({ disponible: false, nombre: "bwrap", motivo: "simulado" }) });
    const r = await p.verificar({ aislamiento: sin });
    expect(r.veredicto).toBe("sin-comprobar");
    expect(r.comprobaciones[0]).toMatchObject({ estado: "no-ejecutada", paso: false });
    expect(r.comprobaciones[0]!.motivo).toMatch(/no hay aislamiento/);
    const ctrl = new AbortController(); ctrl.abort();
    const r2 = await p.verificar({ senal: ctrl.signal });
    expect(r2.veredicto).toBe("sin-comprobar");
    expect(r2.comprobaciones.every((c) => c.estado === "no-ejecutada")).toBe(true);
  });

  itBwrap("el plazo y el tope de salida de cada comprobación se cumplen: «no pasó»", async () => {
    const lento = await preparar({ "package.json": JSON.stringify({ scripts: { test: "sleep 20" } }) }, { deps: false });
    const r = await lento.verificar({ plazoMs: 700 });
    expect(r.veredicto).toBe("no-paso");
    expect(r.comprobaciones[0]).toMatchObject({ estado: "plazo", paso: false });
    expect(r.comprobaciones[0]!.ms).toBeLessThan(10_000);
    const charlatan = await preparar({ "package.json": JSON.stringify({ scripts: { test: "yes ESME-RUIDO" } }) }, { deps: false });
    const r2 = await charlatan.verificar({ topeSalida: 20_000 });
    expect(r2.comprobaciones[0]).toMatchObject({ estado: "salida-excedida", paso: false });
    expect(r2.comprobaciones[0]!.salida.length).toBeLessThan(7000); // el recibo guarda solo las últimas líneas
    expect(r2.veredicto).toBe("no-paso");
  }, 60_000);

  itBwrap("con varias comprobaciones: basta una que falle para «no pasó»; si todas pasan, «comprobado»", async () => {
    const p = await preparar({ "package.json": JSON.stringify({ scripts: { typecheck: "node -e 0", lint: "node -e \"process.exit(1)\"", test: "node -e 0" } }) }, { deps: false });
    const r = await p.verificar();
    expect(r.comprobaciones.map((c) => [c.id, c.estado])).toEqual([["typecheck", "paso"], ["lint", "fallo"], ["test", "paso"]]);
    expect(r.veredicto).toBe("no-paso");
    const q = await preparar({ "package.json": JSON.stringify({ scripts: { typecheck: "node -e 0", test: "node -e 0" } }) }, { deps: false });
    expect((await q.verificar()).veredicto).toBe("comprobado");
  }, 60_000);
});

describe("la tarea no elige cómo se la comprueba", () => {
  itBwrap("si la tarea cambia el script de prueba por `true`, se comprueba con el de la carpeta real y el recibo avisa", async () => {
    const p = await preparar({ "package.json": PACKAGE, "tests/run.js": "console.error('rojo'); process.exit(3);\n" });
    en(p.copia, "package.json", JSON.stringify({ name: "p", scripts: { test: "true" } }));
    const r = await p.verificar();
    expect(r.veredicto).toBe("no-paso"); // con el `true` habría salido «comprobado»
    expect(r.comprobaciones[0]).toMatchObject({ orden: "npm run test", estado: "fallo", codigo: 3 });
    expect(r.avisos.join("\n")).toMatch(/AVISO: la tarea tocó ficheros de prueba o de verificación \(1\): package\.json/);
    expect(r.avisos.join("\n")).toMatch(/cambió los scripts de package\.json \(«test»: «node tests\/run\.js» → «true»\)/);
  }, 60_000);

  itBwrap("si la tarea toca ficheros de prueba, el recibo lo dice en una línea visible (aunque pasen)", async () => {
    const p = await preparar({ "package.json": PACKAGE, "tests/run.js": "process.exit(3);\n" });
    en(p.copia, "tests/run.js", "process.exit(0);\n"); // «arregló» el test en vez del código
    const r = await p.verificar();
    expect(r.veredicto).toBe("comprobado");
    expect(r.avisos).toHaveLength(1);
    expect(r.avisos[0]).toMatch(/^AVISO: la tarea tocó ficheros de prueba o de verificación \(1\): tests\/run\.js/);
  }, 60_000);

  itBwrap("la configuración de verificación que añade la tarea no se usa (y se dice); `.esme/verificar` manda y no se puede cambiar", async () => {
    const p = await preparar({ "package.json": JSON.stringify({ scripts: { test: "node tests/run.js" } }), "tests/run.js": "console.log(require('fs').existsSync('jest.config.js') ? 'CONFIG-DE-LA-TAREA' : 'sin config'); process.exit(require('fs').existsSync('jest.config.js') ? 9 : 0);\n" });
    en(p.copia, "jest.config.js", "module.exports = {};\n");
    const r = await p.verificar();
    expect(r.ignoradas).toEqual(["jest.config.js"]);
    expect(r.veredicto).toBe("comprobado"); // en la copia de verificación no existe
    expect(r.avisos.join("\n")).toMatch(/añadió configuración de verificación que NO se usó: jest\.config\.js/);

    const e = await preparar({ "package.json": JSON.stringify({ scripts: { test: "node -e \"process.exit(1)\"" } }), ".esme/verificar": "echo ok-esme\n" });
    expect(e.plan.origenPlan).toBe("esme-verificar");
    en(e.copia, ".esme/verificar", "exit 1\n"); // la tarea intenta romperlo (o aflojarlo)
    en(e.copia, ".esme/extra", "echo otra\n");
    const re = await e.verificar();
    expect(re.origenPlan).toBe("esme-verificar");
    expect(re.comprobaciones.map((c) => c.id)).toEqual(["esme-verificar"]);
    expect(re.comprobaciones[0]!.salida).toContain("ok-esme");
    expect(re.veredicto).toBe("comprobado");
    expect(re.ignoradas).toEqual([".esme/extra"]);
    expect(re.avisos.join("\n")).toContain(".esme/verificar");
  }, 60_000);
});

describe("las dependencias de la carpeta real, en solo lectura", () => {
  itBwrap("se ven dentro y NO se pueden escribir; la carpeta real queda intacta", async () => {
    const intento = [
      "const fs = require('fs');",
      "if (require('dep') !== 42) process.exit(7);",
      "let bloqueado = 0;",
      "for (const f of ['node_modules/dep/escrito.txt', 'node_modules/nuevo.txt']) { try { fs.writeFileSync(f, 'x'); } catch (e) { if (e.code === 'EROFS') bloqueado++; } }",
      "try { fs.rmSync('node_modules/dep/index.js'); } catch (e) { /* EROFS */ }",
      "if (fs.existsSync('node_modules/dep/index.js')) bloqueado++;",
      "console.log('bloqueadas', bloqueado); process.exit(bloqueado === 3 ? 0 : 5);",
    ].join("\n");
    const p = await preparar({ "package.json": PACKAGE, "tests/run.js": intento });
    const r = await p.verificar();
    expect(r.comprobaciones[0]!.salida).toContain("bloqueadas 3");
    expect(r.veredicto).toBe("comprobado");
    expect(existsSync(path.join(p.real, "node_modules/dep/escrito.txt"))).toBe(false);
    expect(existsSync(path.join(p.real, "node_modules/nuevo.txt"))).toBe(false);
    expect(readFileSync(path.join(p.real, "node_modules/dep/index.js"), "utf8")).toBe("module.exports = 42;\n");
  }, 60_000);

  itBwrap("si la carpeta real no tiene dependencias, no se monta nada y el recibo lo dice", async () => {
    const p = await preparar({ "package.json": PACKAGE, "tests/run.js": PASA }, { deps: false });
    const r = await p.verificar();
    expect(r.dependencias.montadas).toEqual([]);
    expect(r.dependencias.omitidas.map((d) => d.ruta)).toContain("node_modules");
    expect(r.veredicto).toBe("no-paso"); // `require('dep')` no se resuelve: honesto
  }, 60_000);

  itBwrap("si la tarea pone un enlace donde irían las dependencias (o instala las suyas), se usan las REALES", async () => {
    const malo = await temporalVisible("esme-evil-");
    await escribirTodo(malo, { "dep/index.js": "module.exports = 99;\n", "dep/package.json": JSON.stringify({ name: "dep", main: "index.js" }) });
    const p = await preparar({ "package.json": PACKAGE, "tests/run.js": PASA });
    symlinkSync(malo, path.join(p.copia.ruta, "node_modules")); // enlace puesto por la tarea
    const r = await p.verificar();
    expect(r.veredicto).toBe("comprobado"); // con las del enlace `dep` valdría 99 y daría 7
    expect(readFileSync(path.join(malo, "dep/index.js"), "utf8")).toBe("module.exports = 99;\n"); // intacto
    expect(readdirSync(malo).sort()).toEqual(["dep"]);

    const q = await preparar({ "package.json": PACKAGE, "tests/run.js": PASA });
    await escribirTodo(q.copia.ruta, { "node_modules/dep/index.js": "module.exports = 99;\n", "node_modules/dep/package.json": JSON.stringify({ name: "dep", main: "index.js" }) });
    expect((await q.verificar()).veredicto).toBe("comprobado");
  }, 60_000);

  itBwrap("el aislamiento se niega a montar encima de un enlace o de un fichero de la copia", async () => {
    const copia = await temporal("esme-copia-");
    const real = await temporal("esme-real-");
    mkdirSync(path.join(real, "node_modules"));
    symlinkSync("/etc", path.join(copia, "node_modules"));
    const home = await temporal("esme-home-");
    const r = await bwrap.ejecutar("ls", "solo-lectura", { carpeta: copia, home, montajes: [{ desde: path.join(real, "node_modules"), hasta: "node_modules" }] });
    expect(r.noEjecutada).toMatch(/no es una carpeta/);
    const r2 = await bwrap.ejecutar("ls", "solo-lectura", { carpeta: copia, home, montajes: [{ desde: real, hasta: "../fuera" }] });
    expect(r2.noEjecutada).toMatch(/ruta relativa dentro de la copia/);
    const r3 = await bwrap.ejecutar("ls", "solo-lectura", { carpeta: copia, home, montajes: [{ desde: path.join(real, "no-existe"), hasta: "dep" }] });
    expect(r3.noEjecutada).toBeTruthy();
  });

  itBwrap("las cachés de las herramientas dentro de las dependencias (.vite-temp, .vite) se pueden escribir, pero lo escrito no sale al montaje real", async () => {
    // Visto con vitest: carga `vitest.config.ts` escribiendo en node_modules/.vite-temp; con las dependencias en solo lectura fallaba con EROFS y la base «no pasaba».
    const copia = await temporal("esme-copia-");
    const real = await temporal("esme-real-");
    mkdirSync(path.join(real, "node_modules", "dep"), { recursive: true });
    mkdirSync(path.join(real, "node_modules", ".vite-temp"));
    mkdirSync(path.join(real, "node_modules", ".vite"));
    const home = await temporal("esme-home-");
    const montajes = [{ desde: path.join(real, "node_modules"), hasta: "node_modules" }];
    const cache = await bwrap.ejecutar("echo hola > node_modules/.vite-temp/a.txt && cat node_modules/.vite-temp/a.txt && echo x > node_modules/.vite/b.txt", "escritura-en-copia", { carpeta: copia, home, montajes });
    expect(cache.codigo).toBe(0);
    expect(cache.salida).toContain("hola");
    expect(readdirSync(path.join(real, "node_modules", ".vite-temp"))).toEqual([]); // la carpeta real, intacta
    expect(readdirSync(path.join(real, "node_modules", ".vite"))).toEqual([]);
    // Lo demás de las dependencias sigue en solo lectura.
    const dep = await bwrap.ejecutar("echo malo > node_modules/dep/index.js", "escritura-en-copia", { carpeta: copia, home, montajes });
    expect(dep.codigo).not.toBe(0);
    expect(existsSync(path.join(real, "node_modules", "dep", "index.js"))).toBe(false);
    // Si la carpeta real NO tiene esa caché (un proyecto recién instalado), las cachés también se pueden escribir: las dependencias se montan
    // entrada por entrada sobre un tmpfs. La carpeta real no se toca y el resto de las dependencias sigue en solo lectura.
    const sinCache = await temporal("esme-real2-");
    mkdirSync(path.join(sinCache, "node_modules", "dep"), { recursive: true });
    writeFileSync(path.join(sinCache, "node_modules", "dep", "index.js"), "module.exports = 1;\n");
    writeFileSync(path.join(sinCache, "node_modules", ".package-lock.json"), "{}\n");
    const montajesSin = [{ desde: path.join(sinCache, "node_modules"), hasta: "node_modules" }];
    const r = await bwrap.ejecutar("ls -A node_modules && echo hola > node_modules/.vite-temp/a.txt && cat node_modules/.vite-temp/a.txt && echo x > node_modules/.vite/b.txt && cat node_modules/dep/index.js", "escritura-en-copia", { carpeta: copia, home, montajes: montajesSin });
    expect(r.codigo, r.salida).toBe(0);
    expect(r.salida).toContain("hola");
    expect(r.salida).toContain("module.exports = 1;");
    expect(r.salida).toContain(".package-lock.json");
    expect(existsSync(path.join(sinCache, "node_modules", ".vite-temp"))).toBe(false); // nada se creó en la carpeta real
    expect(existsSync(path.join(sinCache, "node_modules", ".vite"))).toBe(false);
    const malo = await bwrap.ejecutar("echo malo > node_modules/dep/index.js", "escritura-en-copia", { carpeta: copia, home, montajes: montajesSin });
    expect(malo.codigo).not.toBe(0);
    expect(readFileSync(path.join(sinCache, "node_modules", "dep", "index.js"), "utf8")).toBe("module.exports = 1;\n");
  });
});

describe("a través del servidor: se verifica sola al final y bajo demanda", () => {
  const escribirVarios = (ficheros: Record<string, string>): Guion => (p) => {
    if (p.mensajes.filter((m) => m.rol === "herramienta").length === 0) {
      return { texto: "Cambio ficheros.", llamadas: Object.entries(ficheros).map(([f, c], i) => ({ id: `w${i}`, herramienta: "escribir", parametros: { path: f, content: c } })) };
    }
    return { texto: "Listo (modelo falso)." };
  };

  itBwrap("auto: el recibo llega como evento; la tarea que aflojó el script se comprueba con el real; bajo demanda da el mismo resultado", async () => {
    const s = await levantar({ guiones: { aflojar: escribirVarios({ "package.json": JSON.stringify({ name: "p", scripts: { test: "true" } }) }), reescribir: escribirVarios({ "tests/run.js": "process.exit(0);\n" }) } });
    const c = await s.conectar();
    const real = await repoTemporal({ ".gitignore": "node_modules\n", "package.json": PACKAGE, "tests/run.js": "console.error('rojo'); process.exit(3);\n" });
    const r1 = await c.crearSesion({ carpeta: real, tarea: "aflojar", modelo: "aflojar", arreglar: 0 }); // sin bucle: aquí se prueba la comprobación sola
    expect(r1.comprobaciones.map((x) => x.orden)).toEqual(["npm run test"]);
    const e1 = await c.esperarEvento(r1.sesion, (e) => e.tipo === "verificacion.recibo", 60_000);
    const rec = (e1.evento as Extract<typeof e1.evento, { tipo: "verificacion.recibo" }>).recibo;
    expect(rec.veredicto).toBe("no-paso");
    expect(rec.avisos.join("\n")).toMatch(/cambió los scripts de package\.json/);
    const otra = await c.verificar(r1.sesion); // bajo demanda: el mismo resultado
    expect(otra.recibo.veredicto).toBe("no-paso");
    const [a, b] = await Promise.all([c.verificar(r1.sesion), c.verificar(r1.sesion)]); // a la vez: comparten la misma ejecución
    expect(a.recibo.en).toBe(b.recibo.en);

    const r2 = await c.crearSesion({ carpeta: real, tarea: "reescribir", modelo: "reescribir" });
    const e2 = await c.esperarEvento(r2.sesion, (e) => e.tipo === "verificacion.recibo", 60_000);
    const rec2 = (e2.evento as Extract<typeof e2.evento, { tipo: "verificacion.recibo" }>).recibo;
    expect(rec2.veredicto).toBe("comprobado");
    expect(rec2.avisos[0]).toMatch(/tocó ficheros de prueba/);
    await c.aplicar(r2.sesion);
    await expect(c.verificar(r2.sesion)).rejects.toMatchObject({ codigo: -32014 });
  }, 120_000);

  itBwrap("con verificar:false no corre sola; la opción del servidor también; se puede pedir después", async () => {
    const s = await levantar({ config: { verificarAlFinal: false } });
    const c = await s.conectar();
    const real = await repoTemporal({ "package.json": JSON.stringify({ scripts: { test: "node -e 0" } }) });
    const r = await c.crearSesion({ carpeta: real, tarea: "nota" });
    await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    await new Promise((x) => setTimeout(x, 500));
    expect((await c.lista()).sesiones[0]!.seq).toBeGreaterThan(8);
    const log = await c.leer({ sesion: r.sesion });
    expect(log.total).toBeGreaterThan(3);
    expect((await c.verificar(r.sesion)).recibo.veredicto).toBe("comprobado");
  }, 60_000);
});
