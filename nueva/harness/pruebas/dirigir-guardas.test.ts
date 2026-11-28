// Las guardas del objetivo «reforzar»: la IA solo puede añadir o ampliar pruebas. Tocar código, borrar una prueba, quitarle
// comprobaciones o saltarla se rechaza, y el motivo vuelve a la IA con el archivo y lo que pasó.
import { describe, expect, it } from "vitest";
import { contarAserciones, contarAsercionesFlojas, contarSaltadas, esArchivoDePrueba, esAyudanteDePrueba, leeElCodigoFuente, revisarRefuerzo, titulosDePrueba, type CambioArchivo } from "../src/dirigir/guardas.js";

const PRUEBAS = [
  "import { test } from \"vitest\";",
  "describe(\"suma\", () => {",
  "  it(\"suma dos\", () => { expect(suma(1, 2)).toBe(3); });",
  "  test('borde', () => { expect(suma(0, 0)).toBe(0); expect(suma(-1, 1)).toBe(0); });",
  "});",
].join("\n");

describe("qué es una prueba", () => {
  it("por nombre y por carpeta, también «pruebas/» (la carpeta de este motor)", () => {
    for (const r of ["a.test.ts", "src/a.spec.js", "tests/uno.js", "pruebas/dirigir.ts", "test_algo.py", "x/y_test.go", "__tests__/a.ts"]) expect(esArchivoDePrueba(r), r).toBe(true);
    for (const r of ["src/a.ts", "package.json", "LEEME.md", "src/pruebas-de-carga.ts"]) expect(esArchivoDePrueba(r), r).toBe(false);
  });
});

describe("lo que se lee de un archivo de prueba", () => {
  it("títulos de it, test y describe, también de Python y Go", () => {
    expect(titulosDePrueba(PRUEBAS)).toEqual(["suma", "suma dos", "borde"]);
    expect(titulosDePrueba("def test_uno():\n  assert 1\nfunc TestDos(t *testing.T) {}")).toEqual(["test_uno", "TestDos"]);
  });
  it("cuenta aserciones de varias formas", () => {
    expect(contarAserciones(PRUEBAS)).toBe(3);
    expect(contarAserciones("def test_x():\n  assert a == 1\n  assert b\n  self.assertEqual(a, 2)")).toBe(3);
    expect(contarAserciones("assert.equal(1, 1); assert.ok(x);")).toBe(2);
  });
  it("cuenta las pruebas saltadas o solitarias", () => {
    expect(contarSaltadas("it.skip('a', f); xit('b', f); it.only('c', f); test.todo('d'); describe.skip('e', f)")).toBe(5);
    expect(contarSaltadas(PRUEBAS)).toBe(0);
  });
});

const c = (ruta: string, tipo: CambioArchivo["tipo"], antes?: string, despues?: string): CambioArchivo => ({ ruta, tipo, ...(antes !== undefined ? { antes } : {}), ...(despues !== undefined ? { despues } : {}) });

describe("revisarRefuerzo", () => {
  it("añadir un archivo de prueba nuevo está bien", () => {
    expect(revisarRefuerzo([c("pruebas/nueva.test.ts", "anadido", undefined, PRUEBAS)])).toEqual({ ok: true, violaciones: [] });
  });

  it("ampliar una prueba que existía está bien", () => {
    const mas = PRUEBAS.replace("});", "  it(\"otra\", () => { expect(suma(2, 2)).toBe(4); });\n});");
    expect(revisarRefuerzo([c("a.test.ts", "modificado", PRUEBAS, mas)]).ok).toBe(true);
  });

  it("tocar código fuente se rechaza, con la ruta", () => {
    const r = revisarRefuerzo([c("src/suma.ts", "modificado", "a", "b"), c("a.test.ts", "anadido", undefined, PRUEBAS)]);
    expect(r.ok).toBe(false);
    expect(r.violaciones).toEqual([expect.objectContaining({ ruta: "src/suma.ts", tipo: "toca-codigo" })]);
  });

  it("añadir o borrar un archivo que no es de prueba también es tocar código", () => {
    expect(revisarRefuerzo([c("src/nuevo.ts", "anadido", undefined, "x")]).violaciones[0]!.tipo).toBe("toca-codigo");
    expect(revisarRefuerzo([c("src/viejo.ts", "borrado", "x")]).violaciones[0]!.tipo).toBe("toca-codigo");
    expect(revisarRefuerzo([c("package.json", "modificado", "{}", "{\"a\":1}")]).violaciones[0]!.tipo).toBe("toca-codigo");
  });

  it("borrar un archivo de prueba se rechaza", () => {
    expect(revisarRefuerzo([c("a.test.ts", "borrado", PRUEBAS)]).violaciones).toEqual([expect.objectContaining({ ruta: "a.test.ts", tipo: "borra-prueba" })]);
  });

  it("quitar una prueba que existía se rechaza y dice cuál", () => {
    const menos = PRUEBAS.replace(/  test\('borde'.*\n/, "");
    const r = revisarRefuerzo([c("a.test.ts", "modificado", PRUEBAS, menos)]);
    expect(r.ok).toBe(false);
    expect(r.violaciones[0]).toMatchObject({ ruta: "a.test.ts", tipo: "quita-prueba" });
    expect(r.violaciones[0]!.detalle).toContain("borde");
  });

  it("dejar el título pero quitarle comprobaciones es debilitar", () => {
    const flojo = PRUEBAS.replace("expect(suma(-1, 1)).toBe(0);", "");
    const r = revisarRefuerzo([c("a.test.ts", "modificado", PRUEBAS, flojo)]);
    expect(r.violaciones[0]).toMatchObject({ tipo: "debilita-prueba" });
    expect(r.violaciones[0]!.detalle).toMatch(/3.*2/);
  });

  it("saltar una prueba (skip, only, todo) es debilitar", () => {
    const salta = PRUEBAS.replace("it(\"suma dos\"", "it.skip(\"suma dos\"");
    expect(revisarRefuerzo([c("a.test.ts", "modificado", PRUEBAS, salta)]).violaciones.map((v) => v.tipo)).toContain("debilita-prueba");
  });

  it("varias violaciones se dicen todas", () => {
    const r = revisarRefuerzo([c("src/a.ts", "modificado", "1", "2"), c("a.test.ts", "borrado", PRUEBAS), c("src/b.ts", "anadido", undefined, "x")]);
    expect(r.violaciones).toHaveLength(3);
  });
});

describe("las guardas contra las trampas de las pruebas", () => {
  it("reconoce un ayudante compartido: está en una carpeta de pruebas y no es una prueba por su nombre", () => {
    for (const r of ["pruebas/ayudas/temporales.ts", "tests/helpers/db.js", "tests/conftest.py", "pruebas/fixtures/a.json"]) expect(esAyudanteDePrueba(r), r).toBe(true);
    for (const r of ["pruebas/a.test.ts", "tests/test_x.py", "src/a.ts", "pkg/x_test.go"]) expect(esAyudanteDePrueba(r), r).toBe(false);
  });
  it("cambiar un ayudante que ya existía se rechaza; añadir uno nuevo, no", () => {
    expect(revisarRefuerzo([c("pruebas/ayudas/temporales.ts", "modificado", "export const a = 1;", "export const a = 2;")])).toMatchObject({ ok: false, violaciones: [{ tipo: "toca-ayudante" }] });
    expect(revisarRefuerzo([c("pruebas/ayudas/nuevo.ts", "anadido", undefined, "export const a = 2;")]).ok).toBe(true);
  });
  it("una prueba que lee el texto del código fuente se rechaza (nueva o ampliada)", () => {
    const lee = "import { readFileSync } from \"node:fs\";\nit(\"x\", () => { expect(readFileSync(\"../src/a.ts\", \"utf8\")).toContain(\"if (a > 3)\"); });";
    expect(revisarRefuerzo([c("pruebas/a.test.ts", "anadido", undefined, lee)])).toMatchObject({ ok: false, violaciones: [{ tipo: "lee-fuente" }] });
    expect(revisarRefuerzo([c("pruebas/b.test.ts", "modificado", PRUEBAS, `${PRUEBAS}\n${lee}`)])).toMatchObject({ ok: false, violaciones: [{ tipo: "lee-fuente" }] });
    expect(leeElCodigoFuente("import t from \"../src/a.ts?raw\";")).toBe(true);
    // leer un archivo que no es el código (un fixture) sí se puede
    expect(leeElCodigoFuente("readFileSync(path.join(import.meta.dirname, \"datos\", \"a.json\"), \"utf8\")")).toBe(false);
    // y probar el código importándolo no es leerlo
    expect(leeElCodigoFuente("import { suma } from \"../src/suma.js\";\nit(\"s\", () => { expect(suma(1, 2)).toBe(3); });")).toBe(false);
  });
  it("cambiar `toBe(5)` por `toBeDefined()` se detecta como aflojar, aunque el número de expect no baje", () => {
    const antes = "it(\"a\", () => { expect(f(1)).toBe(5); });";
    const despues = "it(\"a\", () => { expect(f(1)).toBeDefined(); });";
    expect(contarAserciones(antes)).toBe(contarAserciones(despues));
    expect(contarAsercionesFlojas(despues)).toBe(1);
    expect(revisarRefuerzo([c("pruebas/a.test.ts", "modificado", antes, despues)])).toMatchObject({ ok: false, violaciones: [{ tipo: "debilita-prueba" }] });
  });
  it("las tautologías cuentan como flojas, y un archivo nuevo que solo tiene eso se rechaza", () => {
    expect(contarAsercionesFlojas("expect(1).toBe(1); expect(\"a\").toEqual(\"a\"); expect(x).toBe(1);")).toBe(2);
    expect(revisarRefuerzo([c("pruebas/n.test.ts", "anadido", undefined, "it(\"n\", () => { expect(true).toBe(true); });")])).toMatchObject({ ok: false, violaciones: [{ tipo: "debilita-prueba" }] });
    expect(revisarRefuerzo([c("pruebas/n.test.ts", "anadido", undefined, "it(\"n\", () => { expect(f()).toBeDefined(); expect(g()).toBe(2); });")]).ok).toBe(true);
  });
});
