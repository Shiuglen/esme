// La fuerza del verde, parte 3: medir de verdad. Cada prueba levanta un proyecto pequeño, rompe su código en copias y corre sus pruebas.
// Garantías con su prueba: nunca escribe en la carpeta real (huella antes y después), limpia sus copias, y si la base no pasa no mide.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  candidatasRotura, compararMedidas, detectarEstrategia, huellaCarpeta, medirFuerza,
  type MedidaFuerza, type Rotura,
} from "../src/fuerza/index.js";
import { entornoDeMedicion } from "../src/fuerza/copias.js";
import { escribirTodo } from "./ayudas/temporales.js";
import {
  LIMITES, PRUEBAS_FUERTES, PRUEBAS_FLOJAS, carpetaDePrueba, proyectoNodeTest, proyectoVitest,
} from "./ayudas/fuerza.js";

const LARGO = 240_000;
const hay = (m: MedidaFuerza, estado: "vivas" | "atrapadas", linea: number, operador: string) =>
  m.archivos[0]!.resultados.some((r) => r.rotura.linea === linea && r.rotura.operador === operador && r.estado === (estado === "vivas" ? "viva" : "atrapada"));
const vacia = async (d: string) => (await readdir(d)).length === 0;

describe("qué estrategia de pruebas se usa", () => {
  it("vitest si la carpeta lo tiene; si no, la orden de pruebas que deduce el detector del motor", async () => {
    const v = await proyectoVitest();
    expect(await detectarEstrategia(v)).toMatchObject({ estrategia: "vitest-relacionadas" });
    const n = await proyectoNodeTest();
    expect(await detectarEstrategia(n)).toMatchObject({ estrategia: "orden", orden: "npm run test" });
    const nada = await carpetaDePrueba("nada-");
    await escribirTodo(nada, { "package.json": JSON.stringify({ scripts: { build: "tsc" } }), "a.js": "export const a = 1;\n" });
    expect(await detectarEstrategia(nada)).toMatchObject({ estrategia: "sin-orden" });
  });
});

describe("el entorno de las pruebas", () => {
  it("sin claves, con TMPDIR propio y el HOME real salvo que se pida aislarlo", () => {
    const copia = { indice: 0, raiz: "/x/c0", proyecto: "/x/c0/proyecto", tmp: "/x/c0/tmp", home: "/x/c0/home" };
    const antes = { ...process.env };
    process.env["OPENROUTER_API_KEY"] = "no-debe-pasar"; process.env["ANTHROPIC_AUTH_TOKEN"] = "no-debe-pasar"; process.env["VITEST_POOL_ID"] = "3"; process.env["CUALQUIER_SECRET"] = "no-debe-pasar";
    try {
      const e = entornoDeMedicion(copia, { EXTRA: "1" });
      expect(Object.keys(e).filter((k) => /KEY|TOKEN|SECRET|^VITEST/.test(k))).toEqual([]);
      expect(e["TMPDIR"]).toBe("/x/c0/tmp");
      expect(e["EXTRA"]).toBe("1");
      expect(e["HOME"]).toBe(process.env["HOME"]);
      const aislado = entornoDeMedicion(copia, {}, true);
      expect(aislado["HOME"]).toBe("/x/c0/home");
      expect(aislado["XDG_CACHE_HOME"]).toBe("/x/c0/home/.cache");
    } finally {
      for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_AUTH_TOKEN", "VITEST_POOL_ID", "CUALQUIER_SECRET"]) delete process.env[k];
      Object.assign(process.env, antes);
    }
  });
});

describe("medir un proyecto con vitest", () => {
  it("encuentra lo que las pruebas flojas dejan vivo, confirma lo que atrapa y, al reforzar, las MISMAS roturas pasan a atrapadas", async () => {
    const real = await proyectoVitest();
    const raiz = await carpetaDePrueba("raiz-");
    const antesDeMedir = await huellaCarpeta(real);
    const eventos: string[] = [];
    const flojo = await medirFuerza({ carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, paralelo: 2, plazoMs: 120_000, alProgreso: (p) => eventos.push(p.fase) });

    // lo medido
    expect(flojo.estrategia).toBe("vitest-relacionadas");
    expect(flojo.base.paso).toBe(true);
    const a = flojo.archivos[0]!;
    expect(a).toMatchObject({ archivo: "src/limites.ts", estado: "medido" });
    expect(a.total).toBe(candidatasRotura(LIMITES, "src/limites.ts").length); // todas las posibles: son pocas, no hay tope que valga
    expect(a.total).toBe(a.atrapadas + a.vivas + a.sinJuzgar);
    expect(a.sinJuzgar).toBe(0);
    expect(a.porcentaje).toBeCloseTo(a.atrapadas / (a.atrapadas + a.vivas), 10);
    expect(a.intervalo.bajo).toBeLessThan(a.porcentaje!);
    expect(a.intervalo.alto).toBeGreaterThan(a.porcentaje!);
    // los bordes que las pruebas flojas no miran siguen vivos; lo que sí miran, atrapado
    expect(hay(flojo, "vivas", 2, ">= por >")).toBe(true);
    expect(hay(flojo, "vivas", 2, "<= por <")).toBe(true);
    expect(hay(flojo, "atrapadas", 2, "&& por ||")).toBe(true);
    expect(a.listaVivas.map((r) => `${r.linea}:${r.operador}`)).toContain("2:>= por >");
    expect(a.listaVivas[0]).toMatchObject({ archivo: "src/limites.ts", antes: expect.any(String), despues: expect.any(String) });
    expect(flojo.veredicto.global).toBe("no-llega");
    expect(flojo.ejecuciones.confirmaciones).toBeGreaterThanOrEqual(a.atrapadas); // cada atrapada se repitió
    expect(eventos).toContain("base");
    expect(eventos).toContain("roturas");

    // garantías
    expect(flojo.huella).toMatchObject({ intacta: true, cambios: [] });
    expect((await huellaCarpeta(real)).sha256).toBe(antesDeMedir.sha256);
    expect(flojo.huella.antes).toBe(antesDeMedir.sha256);
    expect(await readFile(path.join(real, "src/limites.ts"), "utf8")).toBe(LIMITES);
    expect(flojo.limpieza.borradas).toBe(true);
    expect(await vacia(raiz)).toBe(true);
    expect(flojo.duracionMs).toBeGreaterThan(0);

    // refuerzo: otro proyecto con las pruebas fuertes, medido sobre las mismas roturas
    const reforzado = await proyectoVitest({ "pruebas/limites.test.ts": PRUEBAS_FUERTES }, "vt-fuerte-");
    const roturas: Rotura[] = a.resultados.map((r) => r.rotura);
    const fuerte = await medirFuerza({ carpeta: reforzado, archivos: ["src/limites.ts"], roturas, raizTemporal: raiz, paralelo: 2, plazoMs: 120_000 });
    const cmp = compararMedidas(flojo, fuerte);
    const pasaron = cmp.pasaronAAtrapadas.map((r) => `${r.linea}:${r.operador}`);
    expect(pasaron).toContain("2:>= por >");
    expect(pasaron).toContain("2:<= por <");
    expect(cmp.seRompieron).toEqual([]);
    expect(cmp.mejora).toBeGreaterThan(0);
    expect(cmp.porcentajeDespues!).toBeGreaterThan(cmp.porcentajeAntes!);
    expect(cmp.comunes).toBe(a.total);
    expect(await vacia(raiz)).toBe(true);
  }, LARGO);

  it("el tope y el rango limitan las roturas; con tope 0 no se corre nada", async () => {
    const real = await proyectoVitest();
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, rangos: { "src/limites.ts": { desde: 2, hasta: 2 } }, tope: 3, plazoMs: 120_000 });
    const a = m.archivos[0]!;
    expect(a.total).toBe(3);
    expect(a.limitadoPorTope).toBe(true);
    expect(a.candidatas).toBeGreaterThan(3);
    expect(new Set(a.resultados.map((r) => r.rotura.linea))).toEqual(new Set([2]));
    expect(m.semilla).toBeTypeOf("number");
    expect(m.tope).toBe(3);
    const cero = await medirFuerza({ carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, tope: 0, plazoMs: 120_000 });
    expect(cero.archivos[0]!.total).toBe(0);
    expect(cero.archivos[0]!.porcentaje).toBeNull();
    expect(cero.ejecuciones.mutantes).toBe(0);
    expect(await vacia(raiz)).toBe(true);
  }, LARGO);

  it("lo que no compila o se queda dando vueltas queda «sin juzgar» y no cuenta en el porcentaje", async () => {
    const real = await proyectoVitest();
    const raiz = await carpetaDePrueba("raiz-");
    const lineas = LIMITES.split("\n");
    const rota = (linea: number, despues: string, id: string): Rotura => ({ id, archivo: "src/limites.ts", linea, columna: 1, operador: "borrar guarda", antes: lineas[linea - 1]!, despues });
    const m = await medirFuerza({
      carpeta: real, raizTemporal: raiz, paralelo: 2, plazoMs: 30_000,
      roturas: [
        rota(2, "  return x >= min &&& x <= max;", "no-compila"),
        rota(5, "  while (true) {}", "bucle"),
        rota(7, "  return 99;", "buena"),
      ],
    });
    const por = Object.fromEntries(m.archivos[0]!.resultados.map((r) => [r.rotura.id, r]));
    expect(por["no-compila"]).toMatchObject({ estado: "sin-juzgar", motivo: "no-compila" });
    expect(por["bucle"]).toMatchObject({ estado: "sin-juzgar", motivo: "tiempo" });
    expect(por["buena"]).toMatchObject({ estado: "atrapada" });
    expect(m.archivos[0]).toMatchObject({ total: 3, atrapadas: 1, vivas: 0, sinJuzgar: 2, juzgadas: 1 });
    expect(m.archivos[0]!.sinJuzgarPorMotivo).toEqual({ "no-compila": 1, tiempo: 1 });
    expect(await vacia(raiz)).toBe(true);
  }, LARGO);

  it("roturas hechas con una versión anterior del archivo: se buscan por su contenido; las que ya no están no se aplican nunca", async () => {
    const antiguas = candidatasRotura(LIMITES, "src/limites.ts");
    const dosBordes = antiguas.filter((r) => r.linea === 2 && (r.operador === ">= por >" || r.operador === "&& por ||"));
    const huerfana: Rotura = { ...antiguas.find((r) => r.linea === 7)!, id: "src/limites.ts#huerfana#0", antes: "  return 12345;" };
    const real = await proyectoVitest({ "src/limites.ts": `// una línea nueva arriba
// y otra
${LIMITES}` });
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, roturas: [...dosBordes, huerfana], raizTemporal: raiz, paralelo: 1, plazoMs: 120_000 });
    const por = Object.fromEntries(m.archivos[0]!.resultados.map((r) => [r.rotura.id, r]));
    for (const r of dosBordes) expect(por[r.id]!.rotura.linea).toBe(r.linea + 2); // se movió con el archivo
    expect(por[dosBordes.find((r) => r.operador === ">= por >")!.id]!.estado).toBe("viva");
    expect(por[dosBordes.find((r) => r.operador === "&& por ||")!.id]!.estado).toBe("atrapada");
    expect(por["src/limites.ts#huerfana#0"]).toMatchObject({ estado: "sin-juzgar", motivo: "desfasada" });
    expect(m.archivos[0]).toMatchObject({ total: 3, juzgadas: 2, sinJuzgar: 1 });
    expect(await vacia(raiz)).toBe(true);
  }, LARGO);

  // Estas tres pruebas fijan `aislamiento: false`: lo que prueban (carpetas compartidas, escrituras en la carpeta real) solo puede pasar sin aislamiento, y se mide la red de seguridad de la huella.
  it("una prueba que solo falla cuando dos copias corren a la vez (carpeta compartida) se aparta, se dice, y no atrapa nada", async () => {
    const lock = path.join(await carpetaDePrueba("lock-"), "ocupado");
    const choca = [
      "import { existsSync, rmSync, writeFileSync } from \"node:fs\";",
      "import { it } from \"vitest\";",
      "import { dentro } from \"../src/limites.js\";",
      `it("usa una carpeta compartida", async () => { const l = ${JSON.stringify(lock)}; dentro(1, 1, 2); if (existsSync(l)) throw new Error("colisión"); writeFileSync(l, "1"); await new Promise((r) => setTimeout(r, 3000)); rmSync(l, { force: true }); }, 20000);`,
      "",
    ].join("\n");
    const real = await proyectoVitest({ "pruebas/choca.test.ts": choca });
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, paralelo: 2, tope: 4, semilla: 5, plazoMs: 120_000, aislamiento: false });
    expect(m.base.paso).toBe(true); // en serie pasa
    expect(m.base.apartadas.join(" ")).toContain("usa una carpeta compartida");
    expect(m.base.avisos.join(" ")).toContain("a la vez");
    expect(m.archivos[0]!.estado).toBe("medido");
    for (const r of m.archivos[0]!.resultados) expect((r.pruebasQueFallaron ?? []).join(" ")).not.toContain("carpeta compartida");
    expect(await vacia(raiz)).toBe(true);
  }, LARGO);

  it("una prueba inestable sin tocar nada se aparta, se dice, y no cuenta como «atrapada»", async () => {
    const marcas = await carpetaDePrueba("marca-");
    const marcador = path.join(marcas, "ya-corrio");
    const inestable = [
      "import { existsSync, writeFileSync } from \"node:fs\";",
      "import { it } from \"vitest\";",
      "import { dentro } from \"../src/limites.js\";",
      `it("a veces falla", () => { const m = ${JSON.stringify(marcador)}; dentro(1, 1, 2); if (!existsSync(m)) { writeFileSync(m, "1"); throw new Error("la primera vez falla"); } });`,
      "",
    ].join("\n");
    const real = await proyectoVitest({ "pruebas/inestable.test.ts": inestable });
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, paralelo: 1, tope: 4, plazoMs: 120_000, aislamiento: false });
    expect(m.base.paso).toBe(true);
    expect(m.base.apartadas.join(" ")).toContain("a veces falla");
    expect(m.archivos[0]!.estado).toBe("medido");
    expect(await vacia(raiz)).toBe(true);
  }, LARGO);
});

describe("medir un proyecto sin vitest (node --test)", () => {
  it("corre la orden de pruebas entera en cada copia", async () => {
    const real = await proyectoNodeTest();
    const raiz = await carpetaDePrueba("raiz-");
    const antes = await huellaCarpeta(real);
    const m = await medirFuerza({ carpeta: real, archivos: ["suma.js"], raizTemporal: raiz, paralelo: 2, plazoMs: 60_000 });
    expect(m.estrategia).toBe("orden");
    expect(m.orden).toBe("npm run test");
    expect(m.base.paso).toBe(true);
    expect(hay(m, "atrapadas", 2, "+ por -")).toBe(true);
    expect(hay(m, "vivas", 5, "> por >=")).toBe(true); // esPositivo(0) no se prueba
    expect(m.huella.intacta).toBe(true);
    expect((await huellaCarpeta(real)).sha256).toBe(antes.sha256);
    expect(await vacia(raiz)).toBe(true);
  }, LARGO);
});

describe("garantías", () => {
  it("si la base no pasa, no mide nada y lo dice (y tampoco deja copias)", async () => {
    const real = await proyectoVitest({ "pruebas/limites.test.ts": PRUEBAS_FLOJAS.replace("expect(signo(0)).toBe(0)", "expect(signo(0)).toBe(7)") });
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, plazoMs: 120_000 });
    expect(m.base.paso).toBe(false);
    expect(m.ejecuciones.mutantes).toBe(0);
    expect(m.archivos[0]).toMatchObject({ estado: "no-medido", motivo: "base-no-pasa", total: 0, porcentaje: null });
    expect(m.archivos[0]!.detalleMotivo).toContain("signo");
    expect(m.veredicto.global).toBe("sin-medir");
    expect(m.huella.intacta).toBe(true);
    expect(await vacia(raiz)).toBe(true);
  }, LARGO);

  it("con una orden entera que falla en la base, el motivo trae lo que la orden escribió al fallar (antes solo «código 1», sin pista)", async () => {
    const real = await carpetaDePrueba("roja-");
    await escribirTodo(real, {
      "package.json": JSON.stringify({ name: "t", private: true, type: "module", scripts: { test: "node roja.js" } }),
      "mas.js": "export const mas = (a, b) => a + b;\n",
      "roja.js": "console.error('LA-BASE-ESTA-ROJA-POR-ESTO'); process.exit(3);\n",
    });
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["mas.js"], raizTemporal: raiz, tope: 1, paralelo: 1, plazoMs: 60_000 });
    expect(m.base.paso).toBe(false);
    expect(m.archivos[0]).toMatchObject({ estado: "no-medido", motivo: "base-no-pasa" });
    expect(m.archivos[0]!.detalleMotivo).toContain("código 3");
    expect(m.archivos[0]!.detalleMotivo).toContain("LA-BASE-ESTA-ROJA-POR-ESTO");
  }, LARGO);

  it("si no hay forma de probar la carpeta, no mide y lo dice", async () => {
    const nada = await carpetaDePrueba("nada-");
    await escribirTodo(nada, { "package.json": JSON.stringify({ scripts: { build: "tsc" } }), "a.js": "export const a = 1 + 2;\n" });
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: nada, archivos: ["a.js"], raizTemporal: raiz });
    expect(m.estrategia).toBe("sin-orden");
    expect(m.base.paso).toBe(false);
    expect(m.archivos[0]).toMatchObject({ estado: "no-medido", motivo: "sin-orden-de-pruebas" });
    expect(await vacia(raiz)).toBe(true);
  });

  it("archivos que no existen, fuera de la carpeta o de un tipo que no se sabe romper no se miden", async () => {
    const real = await proyectoVitest({ "LEEME.md": "# hola\n" });
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["src/no-existe.ts", "../fuera.ts", "LEEME.md"], raizTemporal: raiz, tope: 0 });
    expect(m.archivos.map((x) => [x.archivo, x.estado, x.motivo])).toEqual([
      ["src/no-existe.ts", "no-medido", "archivo-no-encontrado"],
      ["../fuera.ts", "no-medido", "ruta-no-permitida"],
      ["LEEME.md", "no-medido", "tipo-no-soportado"],
    ]);
    expect(await vacia(raiz)).toBe(true);
  });

  it("si las pruebas del proyecto escriben en la carpeta real, la huella lo delata y dice qué cambió", async () => {
    const real = await carpetaDePrueba("trampa-");
    const intruso = path.join(real, "intruso.txt");
    await escribirTodo(real, {
      "package.json": JSON.stringify({ name: "t", private: true, type: "module", scripts: { test: "node --test" } }),
      "mas.js": "export const mas = (a, b) => a + b;\n",
      "mas.test.js": [
        "import test from \"node:test\";",
        "import assert from \"node:assert/strict\";",
        "import { writeFileSync } from \"node:fs\";",
        "import { mas } from \"./mas.js\";",
        `test(\"mas\", () => { writeFileSync(${JSON.stringify(intruso)}, \"entró\"); assert.equal(mas(1, 2), 3); });`,
        "",
      ].join("\n"),
    });
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["mas.js"], raizTemporal: raiz, tope: 1, paralelo: 1, plazoMs: 60_000, aislamiento: false });
    expect(m.huella.intacta).toBe(false);
    expect(m.huella.cambios.join(" ")).toContain("intruso.txt");
    expect(m.huella.antes).not.toBe(m.huella.despues);
    expect(await vacia(raiz)).toBe(true); // aun así limpió sus copias
  }, LARGO);

  it("si se cancela a mitad, para, marca lo que quedó sin juzgar y deja la raíz limpia", async () => {
    const real = await proyectoVitest();
    const raiz = await carpetaDePrueba("raiz-");
    const ctrl = new AbortController();
    const m = await medirFuerza({
      carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, paralelo: 1, plazoMs: 120_000, senal: ctrl.signal,
      alProgreso: (p) => { if (p.fase === "rotura") ctrl.abort(); },
    });
    expect(m.interrumpida).toBe(true);
    const a = m.archivos[0]!;
    expect(a.sinJuzgar).toBeGreaterThan(0);
    expect(a.sinJuzgarPorMotivo["interrumpida"]).toBe(a.sinJuzgar);
    expect(m.huella.intacta).toBe(true);
    expect(await vacia(raiz)).toBe(true);
  }, LARGO);

  it("el original de cada archivo se restaura en cada copia: dos mediciones seguidas dan lo mismo", async () => {
    const real = await proyectoVitest();
    const raiz = await carpetaDePrueba("raiz-");
    const o = { carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, paralelo: 1, tope: 6, semilla: 3, plazoMs: 120_000 };
    const uno = await medirFuerza(o);
    const dos = await medirFuerza(o);
    const resumen = (m: MedidaFuerza) => m.archivos[0]!.resultados.map((r) => `${r.rotura.id}=${r.estado}`);
    expect(resumen(dos)).toEqual(resumen(uno));
    expect(await readFile(path.join(real, "src/limites.ts"), "utf8")).toBe(LIMITES);
  }, LARGO);
});
