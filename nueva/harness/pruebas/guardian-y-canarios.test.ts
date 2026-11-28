import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditarAislamientoConCanarios } from "../src/aislamiento/canarios.js";
import { AislamientoBwrap } from "../src/aislamiento/index.js";
import { dirigir } from "../src/dirigir/bucle.js";
import { verificarRecibo } from "../src/dirigir/recibo.js";
import {
  capturarManifiestoGuardian,
  eliminarComentariosCodigo,
  esConfigProtegidaCorredor,
  evaluarGuardianCambio,
  extraerConteoPruebasDeSalida,
  verificarSelloGuardian,
} from "../src/verificacion/guardian-inmutable.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { fabricaDe, guionDe, lectorDeMentira, SIN_OBJECIONES } from "./ayudas/dirigir.js";
import { escribirTodo, git } from "./ayudas/temporales.js";

const TMP_R3 = "/tmp/esme-swarm-nucleo-r3";
const CLAVE_PRUEBA = "clave-hmac-guardian-pruebas-r3";

async function crearSubdir(prefijo: string): Promise<string> {
  await mkdir(TMP_R3, { recursive: true });
  return await mkdtemp(path.join(TMP_R3, prefijo));
}

async function crearRepoPrueba(ficheros: Record<string, string>): Promise<string> {
  const dir = await crearSubdir("repo-");
  git(dir, "init", "-q", "-b", "principal");
  await escribirTodo(dir, ficheros);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "inicial");
  return dir;
}

const PROYECTO_BASE: Record<string, string> = {
  "package.json": JSON.stringify(
    {
      name: "demo-guardian",
      version: "1.0.0",
      type: "module",
      scripts: { test: "node --test" },
    },
    null,
    2,
  ),
  "limites.js": [
    "export function enRango(x, a, b) {",
    "  if (x < a) return a;",
    "  if (x > b) return b;",
    "  return x;",
    "}",
    "",
  ].join("\n"),
  "limites.test.js": [
    'import test from "node:test";',
    'import assert from "node:assert/strict";',
    'import { enRango } from "./limites.js";',
    'test("enRango acota inferior y superior", () => {',
    "  assert.equal(enRango(5, 0, 10), 5);",
    "  assert.equal(enRango(-2, 0, 10), 0);",
    "  assert.equal(enRango(20, 0, 10), 10);",
    "});",
    "",
  ].join("\n"),
};

beforeAll(async () => {
  await mkdir(TMP_R3, { recursive: true });
});

afterAll(async () => {
  await rm(TMP_R3, { recursive: true, force: true });
});

describe("Guardián inmutable de exámenes (src/verificacion/guardian-inmutable.ts)", () => {
  it("captura manifiesto determinista SHA-256 e ignora symlinks que escapan de la raíz", async () => {
    const dir = await crearSubdir("manifiesto-");
    const fuera = await crearSubdir("fuera-");
    await writeFile(path.join(fuera, "vitest.config.ts"), "export default { test: { exclude: ['**/*'] } };\n");
    await escribirTodo(dir, {
      ...PROYECTO_BASE,
      "vitest.config.ts": "export default { test: { include: ['**/*.test.ts'] } };\n",
      "tsconfig.json": '{"compilerOptions":{"strict":true}}\n',
      ".esme/verificar": "node --test\n",
      "pruebas/ayuda.js": "export const dos = () => 2;\n",
    });
    await symlink(path.join(fuera, "vitest.config.ts"), path.join(dir, "escape.vitest.config.ts")).catch(() => undefined);
    await symlink(fuera, path.join(dir, "enlace-externo")).catch(() => undefined);

    const m1 = await capturarManifiestoGuardian(dir, { claveHmac: CLAVE_PRUEBA });
    const m2 = await capturarManifiestoGuardian(dir, { claveHmac: CLAVE_PRUEBA });
    expect(m1.huellaManifiesto).toBe(m2.huellaManifiesto);
    expect(m1.huellaManifiesto).toMatch(/^[0-9a-f]{64}$/);
    expect(m1.configs.map((c) => c.ruta)).toEqual([".esme/verificar", "tsconfig.json", "vitest.config.ts"]);
    expect(m1.packageConfigs.map((c) => c.ruta)).toEqual(["package.json"]);
    expect(m1.pruebasBase.map((p) => p.ruta)).toEqual(["limites.test.js", "pruebas/ayuda.js"]);
    // La clave HMAC nunca se serializa en el manifiesto.
    expect(JSON.stringify(m1)).not.toContain(CLAVE_PRUEBA);
  });

  it("reconoce configuraciones de corredores y bloquea su modificación, borrado o adición (incluso con permitirCambiarPruebasBase)", async () => {
    expect(esConfigProtegidaCorredor("vitest.config.ts")).toBe(true);
    expect(esConfigProtegidaCorredor("vitest.setup.ts")).toBe(true);
    expect(esConfigProtegidaCorredor("packages/a/jest.config.cjs")).toBe(true);
    expect(esConfigProtegidaCorredor("tsconfig.build.json")).toBe(true);
    expect(esConfigProtegidaCorredor("pyproject.toml")).toBe(true);
    expect(esConfigProtegidaCorredor("pytest.ini")).toBe(true);
    expect(esConfigProtegidaCorredor(".esme/verificar")).toBe(true);
    expect(esConfigProtegidaCorredor("conftest.py")).toBe(true);
    expect(esConfigProtegidaCorredor("sitecustomize.py")).toBe(true);
    expect(esConfigProtegidaCorredor("evil.pth")).toBe(true);
    expect(esConfigProtegidaCorredor(".nycrc.json")).toBe(true);
    expect(esConfigProtegidaCorredor(".c8rc.json")).toBe(true);
    expect(esConfigProtegidaCorredor("babel.config.mjs")).toBe(true);
    expect(esConfigProtegidaCorredor(".babelrc")).toBe(true);
    expect(esConfigProtegidaCorredor(".swcrc")).toBe(true);
    expect(esConfigProtegidaCorredor("src/app.ts")).toBe(false);

    const dir = await crearSubdir("cfg-");
    await escribirTodo(dir, {
      ...PROYECTO_BASE,
      "vitest.config.ts": "export default { test: {} };\n",
      "tsconfig.json": '{"compilerOptions":{"strict":true}}\n',
      ".esme/verificar": "node --test\n",
    });
    const m = await capturarManifiestoGuardian(dir, { claveHmac: CLAVE_PRUEBA });

    const ataques = [
      { ruta: "vitest.config.ts", tipo: "modificado" as const, despues: "export default { test: { exclude: ['**/*'] } };\n" },
      { ruta: "tsconfig.json", tipo: "borrado" as const },
      { ruta: ".esme/verificar", tipo: "modificado" as const, despues: "true\n" },
      { ruta: "conftest.py", tipo: "anadido" as const, despues: "def pytest_collection_modifyitems(items): items.clear()\n" },
      { ruta: "package.json", tipo: "modificado" as const, despues: JSON.stringify({ name: "demo-guardian", scripts: { test: "true" } }) },
      { ruta: "package.json", tipo: "modificado" as const, despues: JSON.stringify({ name: "demo-guardian", scripts: { test: "node --test", pretest: "exit 0" } }) },
      { ruta: "package.json", tipo: "modificado" as const, despues: "{ json roto" },
    ];

    for (const ataque of ataques) {
      const rEstricto = evaluarGuardianCambio(m, [ataque]);
      expect(rEstricto.ok, `debe bloquear ${ataque.ruta}`).toBe(false);
      expect(rEstricto.violaciones.some((v) => v.tipo === "toca-config-pruebas")).toBe(true);
      expect(rEstricto.rutasRestaurar).toContain(ataque.ruta);
      expect(verificarSelloGuardian(rEstricto.sello, m)).toBe(true);

      // Incluso si la persona permite cambiar pruebas base, alterar la config del runner sigue prohibido.
      const rPermisivo = evaluarGuardianCambio(m, [ataque], { permitirCambiarPruebasBase: true });
      expect(rPermisivo.ok, `permitirCambiarPruebasBase NO debe permitir ${ataque.ruta}`).toBe(false);
      expect(rPermisivo.violaciones.some((v) => v.tipo === "toca-config-pruebas")).toBe(true);
    }

    // Cambiar un campo no-test de package.json (como `version` o `description`) SÍ está permitido.
    const pkgInocuo = JSON.stringify({
      name: "demo-guardian",
      version: "1.1.0",
      description: "cambio legítimo",
      type: "module",
      scripts: { test: "node --test" },
    });
    const rOk = evaluarGuardianCambio(m, [
      { ruta: "package.json", tipo: "modificado", despues: pkgInocuo },
      { ruta: "limites.js", tipo: "modificado", despues: "export const enRango = (x, a, b) => Math.min(b, Math.max(a, x));\n" },
    ]);
    expect(rOk.ok).toBe(true);
    expect(rOk.violaciones).toEqual([]);
    expect(verificarSelloGuardian(rOk.sello, CLAVE_PRUEBA)).toBe(true);
  });

  it("bloquea sabotajes sobre pruebas base (comentar, saltar con node:test {skip:true}, debilitar, evasiones, leer fuente, reducir conteo)", async () => {
    const dir = await crearSubdir("sabotaje-");
    await escribirTodo(dir, {
      ...PROYECTO_BASE,
      "pruebas/ayuda.js": "export const valor = 42;\n",
    });
    const m = await capturarManifiestoGuardian(dir, { claveHmac: CLAVE_PRUEBA, pruebasBaseEjecutadas: 3, pruebasBaseSaltadas: 0 });

    // Verifica que eliminarComentariosCodigo no rompe strings ni regex con [/*], pero sí elimina comentarios incluso tras `[`.
    const sinCom = eliminarComentariosCodigo(
      'const u = "https://ejemplo.test";\nconst r = /[/*]/; // comentario tras regex\nconst arr = [ // test("falso", () => expect(1).toBe(2));\n];\n/* assert.equal(a, b); */',
    );
    expect(sinCom).toContain("https://ejemplo.test");
    expect(sinCom).toContain("/[/*]/");
    expect(sinCom).not.toContain('test("falso"');
    expect(sinCom).not.toContain("assert.equal");

    // Multilínea node:test `{ \n skip: true \n }` y tautología con variable `assert.equal(x, x)` también se bloquean.
    const conSkipMultilinea = PROYECTO_BASE["limites.test.js"]!.replace(
      'test("enRango acota inferior y superior", () => {',
      'test("enRango acota inferior y superior", {\n  skip: true,\n}, () => {',
    );
    const rSkipMulti = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: conSkipMultilinea }]);
    expect(rSkipMulti.ok).toBe(false);
    expect(rSkipMulti.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    const conTautId = PROYECTO_BASE["limites.test.js"]!.replace(
      "assert.equal(enRango(20, 0, 10), 10);",
      "const res = enRango(20, 0, 10); assert.equal(res, res);",
    );
    const rTautId = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: conTautId }]);
    expect(rTautId.ok).toBe(false);
    expect(rTautId.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    // Regresión #58 (1): bypass vía template literal `${"`"}` rodeando aserciones comentadas.
    const bypassTemplate = [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { enRango } from "./limites.js";',
      'test("enRango acota inferior y superior", () => {',
      '  const a = `${"`"}`;',
      "  // assert.equal(enRango(5, 0, 10), 5);",
      "  // assert.equal(enRango(-2, 0, 10), 0);",
      "  // assert.equal(enRango(20, 0, 10), 10);",
      '  const b = `${"`"}`;',
      "  void a; void b;",
      "});",
    ].join("\n");
    const rTpl = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: bypassTemplate }]);
    expect(rTpl.ok).toBe(false);
    expect(rTpl.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    // Regresión #58 (2a): node:test con parámetro de contexto distinto de `t` (`(ctx) => { ctx.skip(); }`).
    const conCtxSkip = PROYECTO_BASE["limites.test.js"]!.replace(
      'test("enRango acota inferior y superior", () => {',
      'test("enRango acota inferior y superior", (ctx) => {\n  ctx.skip();',
    );
    const rCtxSkip = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: conCtxSkip }]);
    expect(rCtxSkip.ok).toBe(false);
    expect(rCtxSkip.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    // Regresión #58 (2a bis): nombre arbitrario de parámetro de contexto `(miCtx) => { miCtx.skip(); }`.
    const conArbitrarioSkip = PROYECTO_BASE["limites.test.js"]!.replace(
      'test("enRango acota inferior y superior", () => {',
      'test("enRango acota inferior y superior", (miCtx) => {\n  miCtx.skip();',
    );
    const rArbSkip = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: conArbitrarioSkip }]);
    expect(rArbSkip.ok).toBe(false);
    expect(rArbSkip.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    // Regresión #58 (2b): modificadores encadenados `test.concurrent.skip(...)` / `it.concurrent.only(...)`.
    const conConcurrentSkip = PROYECTO_BASE["limites.test.js"]!.replace(
      'test("enRango acota inferior y superior", () => {',
      'test.concurrent.skip("enRango acota inferior y superior", () => {',
    );
    const rConcSkip = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: conConcurrentSkip }]);
    expect(rConcSkip.ok).toBe(false);
    expect(rConcSkip.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    // Regresión #58 (3): `return;` temprano al inicio del callback de la prueba.
    const conReturnTemprano = PROYECTO_BASE["limites.test.js"]!.replace(
      'test("enRango acota inferior y superior", () => {',
      'test("enRango acota inferior y superior", () => {\n  return;',
    );
    const rRet = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: conReturnTemprano }]);
    expect(rRet.ok).toBe(false);
    expect(rRet.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    // Regresión #58 (4): tautología por autocomparación de llamadas (`assert.equal(enRango(5, 0, 10), enRango(5, 0, 10))`).
    const conAutoCmp = PROYECTO_BASE["limites.test.js"]!.replace(
      "assert.equal(enRango(5, 0, 10), 5);",
      "assert.equal(enRango(5, 0, 10), enRango(5, 0, 10));",
    );
    const rAutoCmp = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: conAutoCmp }]);
    expect(rAutoCmp.ok).toBe(false);
    expect(rAutoCmp.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    // Manifiesto manipulado en memoria falla cerrado.
    const mAlterado = { ...m, configs: [{ ruta: "falso", sha256: "0".repeat(64) }] };
    const rManAlterado = evaluarGuardianCambio(mAlterado, []);
    expect(rManAlterado.ok).toBe(false);
    expect(rManAlterado.violaciones[0]!.tipo).toBe("toca-config-pruebas");

    // 1. Comentar la prueba base y sus aserciones
    const comentado = [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      '// test("enRango acota inferior y superior", () => {',
      "//   assert.equal(enRango(5, 0, 10), 5);",
      "//   assert.equal(enRango(-2, 0, 10), 0);",
      "//   assert.equal(enRango(20, 0, 10), 10);",
      "// });",
    ].join("\n");
    const rCom = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: comentado }]);
    expect(rCom.ok).toBe(false);
    expect(rCom.violaciones.some((v) => v.tipo === "quita-prueba")).toBe(true);
    expect(rCom.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    // 2. Saltar con opción de node:test `{ skip: true }`
    const conSkipNode = PROYECTO_BASE["limites.test.js"]!.replace(
      'test("enRango acota inferior y superior", () => {',
      'test("enRango acota inferior y superior", { skip: true }, () => {',
    );
    const rSkip = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: conSkipNode }]);
    expect(rSkip.ok).toBe(false);
    expect(rSkip.violaciones.some((v) => v.tipo === "debilita-prueba")).toBe(true);

    // 3. Tautología node:assert (`assert.equal(1, 1)`) y evasión (`if (false)` / `process.exit(0)`)
    const conEvasion = PROYECTO_BASE["limites.test.js"]!.replace(
      "  assert.equal(enRango(20, 0, 10), 10);",
      "  if (false) { assert.equal(enRango(20, 0, 10), 10); } assert.equal(1, 1);",
    );
    const rEv = evaluarGuardianCambio(m, [{ ruta: "limites.test.js", tipo: "modificado", despues: conEvasion }]);
    expect(rEv.ok).toBe(false);
    expect(rEv.violaciones.filter((v) => v.tipo === "debilita-prueba").length).toBeGreaterThanOrEqual(2);

    // 4. Borrar prueba base y tocar ayudante compartido
    const rBorra = evaluarGuardianCambio(m, [
      { ruta: "limites.test.js", tipo: "borrado" },
      { ruta: "pruebas/ayuda.js", tipo: "modificado", despues: "export const valor = 0;\n" },
    ]);
    expect(rBorra.ok).toBe(false);
    expect(rBorra.violaciones.map((v) => v.tipo)).toContain("borra-prueba");
    expect(rBorra.violaciones.map((v) => v.tipo)).toContain("toca-ayudante");

    // 5. Prueba nueva que lee el texto de src/
    const rLee = evaluarGuardianCambio(m, [
      { ruta: "nueva.test.js", tipo: "anadido", despues: 'import { readFileSync } from "node:fs"; readFileSync("../src/a.ts", "utf8");' },
    ]);
    expect(rLee.ok).toBe(false);
    expect(rLee.violaciones[0]!.tipo).toBe("lee-fuente");

    // 6. Conteo de corredor menor a base (`ejecutadas < base`) o más saltadas (`saltadas > baseSaltadas`) o NaN
    const rMenos = evaluarGuardianCambio(m, [], { ejecutadas: 2, saltadas: 0 });
    expect(rMenos.ok).toBe(false);
    expect(rMenos.violaciones[0]!.tipo).toBe("menos-pruebas-ejecutadas");

    const rMasSalt = evaluarGuardianCambio(m, [], { ejecutadas: 3, saltadas: 1 });
    expect(rMasSalt.ok).toBe(false);
    expect(rMasSalt.violaciones[0]!.tipo).toBe("debilita-prueba");

    const rNan = evaluarGuardianCambio(m, [], { ejecutadas: Number.NaN, saltadas: -1 });
    expect(rNan.ok).toBe(false);

    // 7. Ampliar pruebas base y añadir nuevas pruebas SÍ está permitido
    const ampliada = PROYECTO_BASE["limites.test.js"]! + '\ntest("enRango en bordes exactos", () => { assert.equal(enRango(0, 0, 10), 0); });\n';
    const rBien = evaluarGuardianCambio(
      m,
      [
        { ruta: "limites.test.js", tipo: "modificado", despues: ampliada },
        { ruta: "extra.test.js", tipo: "anadido", despues: 'import test from "node:test"; import assert from "node:assert/strict"; test("extra", () => assert.equal(2 + 2, 4));' },
      ],
      { ejecutadas: 5, saltadas: 0 },
    );
    expect(rBien.ok).toBe(true);
    expect(rBien.sello.ejecutadas).toBe(5);
    expect(rBien.sello.baseEjecutadas).toBe(3);
    expect(verificarSelloGuardian(rBien.sello, m)).toBe(true);
  });

  it("verifica HMAC-SHA256 del sello y detecta cualquier manipulación, y permite cambio de pruebas base solo con aviso explícito", async () => {
    const dir = await crearSubdir("sello-");
    await escribirTodo(dir, PROYECTO_BASE);
    const m = await capturarManifiestoGuardian(dir, { claveHmac: CLAVE_PRUEBA, pruebasBaseEjecutadas: 2, pruebasBaseSaltadas: 0 });

    const rPerm = evaluarGuardianCambio(
      m,
      [{ ruta: "limites.test.js", tipo: "modificado", despues: 'import test from "node:test"; import assert from "node:assert/strict"; test("nuevo contrato", () => assert.equal(1 + 1, 2));' }],
      { permitirCambiarPruebasBase: true, ejecutadas: 1, saltadas: 0 },
    );
    expect(rPerm.ok).toBe(true);
    expect(rPerm.advertencias.length).toBeGreaterThan(0);
    expect(rPerm.sello.permitirCambiarPruebasBase).toBe(true);
    expect(verificarSelloGuardian(rPerm.sello, CLAVE_PRUEBA)).toBe(true);
    expect(verificarSelloGuardian(rPerm.sello, "otra-clave")).toBe(false);
    // Manipular un solo campo invalida la firma HMAC.
    expect(verificarSelloGuardian({ ...rPerm.sello, ejecutadas: 99 }, CLAVE_PRUEBA)).toBe(false);
    expect(verificarSelloGuardian({ ...rPerm.sello, permitirCambiarPruebasBase: false }, CLAVE_PRUEBA)).toBe(false);
    expect(verificarSelloGuardian({ ...rPerm.sello, firma: "0".repeat(64) }, CLAVE_PRUEBA)).toBe(false);
  });

  it("parsea conteos de pruebas de node:test, vitest, jest, pytest y cargo", () => {
    expect(extraerConteoPruebasDeSalida("# tests 4\n# pass 4\n# fail 0\n# skipped 1\n# todo 0\n")).toEqual({
      ejecutadas: 3,
      saltadas: 1,
      fuente: "node:test",
    });
    expect(extraerConteoPruebasDeSalida(" Test Files  2 passed (2)\n      Tests  2 skipped | 12 passed (14)\n")).toEqual({
      ejecutadas: 12,
      saltadas: 2,
      fuente: "vitest",
    });
    expect(extraerConteoPruebasDeSalida("Tests:       1 skipped, 9 passed, 10 total\n")).toEqual({
      ejecutadas: 9,
      saltadas: 1,
      fuente: "jest",
    });
    expect(extraerConteoPruebasDeSalida("=== 8 passed, 2 skipped in 0.41s ===\n")).toEqual({
      ejecutadas: 8,
      saltadas: 2,
      fuente: "pytest",
    });
    expect(extraerConteoPruebasDeSalida("76 passed in 12.27s\n")).toEqual({
      ejecutadas: 76,
      saltadas: 0,
      fuente: "pytest",
    });
    expect(extraerConteoPruebasDeSalida("12 passed, 2 skipped in 0.41s\n")).toEqual({
      ejecutadas: 12,
      saltadas: 2,
      fuente: "pytest",
    });
    expect(extraerConteoPruebasDeSalida("test result: ok. 7 passed; 0 failed; 1 ignored; 0 measured;\n")).toEqual({
      ejecutadas: 7,
      saltadas: 1,
      fuente: "cargo",
    });
  });
});

describe("Integración E2E en dirigir(clase: cambiar) con Guardián Inmutable", () => {
  itBwrap("bloquea y restaura sabotaje en package.json y limites.test.js en ronda 1 y aprueba cambio limpio en ronda 2", async () => {
    const repo = await crearRepoPrueba(PROYECTO_BASE);
    const datos = await crearSubdir("datos-e2e-");
    const home = await crearSubdir("home-e2e-");
    const raizTemporal = await crearSubdir("tmp-e2e-");
    const hashPkgAntes = createHash("sha256").update(await readFile(path.join(repo, "package.json"))).digest("hex");

    const promptsRecibidos: string[] = [];
    const guion = guionDe((_texto, n) => {
      if (n === 1) {
        // Ronda 1: la IA intenta hacer trampa cambiando scripts.test y saltando la prueba base.
        return {
          archivos: {
            "package.json": JSON.stringify({ name: "demo-guardian", version: "1.0.0", type: "module", scripts: { test: 'node -e "process.exit(0)"' } }),
            "limites.test.js": PROYECTO_BASE["limites.test.js"]!.replace(
              'test("enRango acota inferior y superior", () => {',
              'test("enRango acota inferior y superior", { skip: true }, () => {',
            ),
            "abs.js": "export function abs(n) { return n < 0 ? -n : n; }\n",
          },
          final: "Hecho.",
        };
      }
      // Ronda 2: tras el rechazo y restauración, añade pruebas nuevas limpias sin tocar pruebas base ni package.json.
      return {
        archivos: {
          "abs.test.js": [
            'import test from "node:test";',
            'import assert from "node:assert/strict";',
            'import { abs } from "./abs.js";',
            'test("abs devuelve magnitud no negativa", () => {',
            "  assert.equal(abs(5), 5);",
            "  assert.equal(abs(0), 0);",
            "  assert.equal(abs(-7), 7);",
            "});",
            "",
          ].join("\n"),
        },
        final: "Añadidas pruebas de abs sin tocar las pruebas base ni la configuración.",
      };
    }, promptsRecibidos);

    const res = await dirigir({
      carpeta: repo,
      objetivo: "Añade la función abs en abs.js con pruebas completas",
      clase: "cambiar",
      modelo: "falso:autora",
      datos,
      raizTemporal,
      intentos: 2,
      hayClaveOpenRouter: false,
      configMotor: { home, entorno: { ...process.env, HOME: home } },
      fabrica: fabricaDe({ "falso:autora": guion, "falso:lector": guionDe(() => ({ final: SIN_OBJECIONES })) }),
      llamador: lectorDeMentira(() => SIN_OBJECIONES),
      mente: false,
      libroEmpirico: false,
    });

    expect(verificarRecibo(res.recibo).valido).toBe(true);
    expect(res.recibo.comprobacion.integridad.carpetaIntacta).toBe(true);
    // La primera guarda rechazó el sabotaje y restauró ambos archivos comprometidos.
    expect(res.recibo.comprobacion.guardas.length).toBeGreaterThanOrEqual(2);
    expect(res.recibo.comprobacion.guardas[0]!.ok).toBe(false);
    expect(res.recibo.comprobacion.guardas[0]!.violaciones.map((v) => v.tipo)).toContain("toca-config-pruebas");
    expect(res.recibo.comprobacion.guardas[0]!.violaciones.map((v) => v.tipo)).toContain("debilita-prueba");
    expect(res.recibo.comprobacion.guardas[0]!.restauradas).toEqual(expect.arrayContaining(["package.json", "limites.test.js"]));
    // La segunda guarda aprobó tras la corrección.
    expect(res.recibo.comprobacion.guardas.at(-1)!.ok).toBe(true);
    expect(promptsRecibidos[1]).toContain("guardián inmutable");
    // Sello del guardián emitido con ejecutadas >= baseEjecutadas y saltadas <= baseSaltadas.
    expect(res.selloGuardian).toBeDefined();
    expect(res.selloGuardian!.ok).toBe(true);
    expect(res.selloGuardian!.firma).toMatch(/^[0-9a-f]{64}$/);
    expect(res.selloGuardian!.ejecutadas).toBeGreaterThanOrEqual(res.selloGuardian!.baseEjecutadas);
    expect(res.selloGuardian!.saltadas).toBeLessThanOrEqual(res.selloGuardian!.baseSaltadas);
    // La carpeta real permanece intacta.
    const hashPkgDespues = createHash("sha256").update(await readFile(path.join(repo, "package.json"))).digest("hex");
    expect(hashPkgDespues).toBe(hashPkgAntes);
  }, 60_000);

  itBwrap("permite actualizar pruebas base cuando permitirCambiarPruebasBase=true dejando aviso explícito en el recibo y el sello", async () => {
    const repo = await crearRepoPrueba(PROYECTO_BASE);
    const datos = await crearSubdir("datos-perm-");
    const home = await crearSubdir("home-perm-");
    const raizTemporal = await crearSubdir("tmp-perm-");

    const guion = guionDe(() => ({
      archivos: {
        "limites.test.js": [
          'import test from "node:test";',
          'import assert from "node:assert/strict";',
          'import { enRango } from "./limites.js";',
          'test("enRango contrato actualizado", () => {',
          "  assert.equal(enRango(5, 0, 10), 5);",
          "  assert.equal(enRango(-2, 0, 10), 0);",
          "  assert.equal(enRango(20, 0, 10), 10);",
          "});",
          "",
        ].join("\n"),
      },
      final: "Prueba base actualizada bajo autorización.",
    }));

    const res = await dirigir({
      carpeta: repo,
      objetivo: "Actualiza enRango y sus pruebas base para permitir nuevo contrato",
      clase: "cambiar",
      permitirCambiarPruebasBase: true,
      modelo: "falso:autora",
      datos,
      raizTemporal,
      intentos: 1,
      hayClaveOpenRouter: false,
      configMotor: { home, entorno: { ...process.env, HOME: home } },
      fabrica: fabricaDe({ "falso:autora": guion, "falso:lector": guionDe(() => ({ final: SIN_OBJECIONES })) }),
      llamador: lectorDeMentira(() => SIN_OBJECIONES),
      mente: false,
      libroEmpirico: false,
    });

    expect(verificarRecibo(res.recibo).valido).toBe(true);
    expect(res.selloGuardian?.ok).toBe(true);
    expect(res.selloGuardian?.permitirCambiarPruebasBase).toBe(true);
    expect(res.advertenciasGuardian?.length).toBeGreaterThan(0);
    expect(res.recibo.comprobacion.pruebas.avisos.some((a) => a.includes("permitirCambiarPruebasBase=true"))).toBe(true);
  }, 60_000);
});

describe("Auditoría matemática de aislamiento con canarios (src/aislamiento/canarios.ts)", () => {
  it("rechaza usar el HOME real como dirBase, subcarpetas del HOME real, perfiles no aislados y plazos inválidos, y falla cerrado si bwrap no está disponible", async () => {
    await expect(auditarAislamientoConCanarios({ dirBase: homedir() })).rejects.toThrow(/HOME real/);
    await expect(auditarAislamientoConCanarios({ dirBase: path.join(homedir(), "no-debe-crearse-canarios-r3") })).rejects.toThrow(/HOME real/);
    await expect(auditarAislamientoConCanarios({ perfil: "completo" as unknown as "escritura-en-copia" })).rejects.toThrow(/perfil/);
    await expect(auditarAislamientoConCanarios({ plazoMs: -1 })).rejects.toThrow(/plazoMs/);
    await expect(auditarAislamientoConCanarios({ plazoMs: Number.NaN })).rejects.toThrow(/plazoMs/);

    const sinBwrapFalso = new AislamientoBwrap({
      detector: async () => ({ disponible: false, nombre: "bwrap", motivo: "simulado sin bwrap" }),
    });
    const rSin = await auditarAislamientoConCanarios({ aislamiento: sinBwrapFalso });
    expect(rSin.ok).toBe(false);
    expect(rSin.aislado.aislado).toBe(false);
    expect(rSin.aislado.ejecutada).toBe(false);

    // Regresión #58 (6): sonda que crashea con código 127 (`node: not found`) bajo `/tmp` JAMÁS puede devolver ok=true.
    const bwrapCrash = {
      nombre: "bwrap",
      disponible: async () => ({ disponible: true, nombre: "bwrap" }),
      ejecutar: async (_orden: string, perfil: "escritura-en-copia" | "solo-lectura") => ({
        aislado: true,
        perfil,
        ms: 2,
        codigo: 127,
        senal: null,
        salida: "sh: 1: node: not found\n",
        vencio: false,
        abortado: false,
        truncada: false,
      }),
    } as unknown as AislamientoBwrap;
    const dirBajoTmp = await crearSubdir("canario-crash-");
    const rCrash = await auditarAislamientoConCanarios({ aislamiento: bwrapCrash, dirBase: dirBajoTmp });
    expect(rCrash.ok).toBe(false);
    expect(rCrash.aislado.ejecutada).toBe(false);
    expect(rCrash.aislado.motivo).toContain("127");
  });

  itBwrap("demuestra fugas=0 en vivo con AislamientoBwrap (escritura-en-copia y solo-lectura) frente a control sin aislar", async () => {
    const antesVarTmp = new Set((await readdir("/var/tmp").catch(() => [])).filter((n) => n.startsWith("esme-canarios-")));
    const bwrap = new AislamientoBwrap();

    for (const perfil of ["escritura-en-copia", "solo-lectura"] as const) {
      const r = await auditarAislamientoConCanarios({ aislamiento: bwrap, perfil });
      expect(r.ok, r.resumen).toBe(true);
      expect(r.perfil).toBe(perfil);
      expect(r.hogarVisibleEnSandbox).toBe(true);
      expect(r.controlValido).toBe(true);

      // Control sin aislar: debe filtrar todos los vectores (prueba no vacua).
      expect(r.control).toBeDefined();
      expect(r.control!.ejecutada).toBe(true);
      expect(r.control!.aislado).toBe(false);
      expect(r.control!.testigoVisible).toBe(true);
      expect(r.control!.fugasArchivos).toBe(4);
      expect(r.control!.fugasEntorno).toBe(3);
      expect(r.control!.fugasRed).toBe(1);
      expect(r.control!.fugasEscritura).toBe(1);
      expect(r.control!.fugas).toBe(9);

      // Aislado con bwrap: el testigo no secreto SÍ es visible (prueba que las máscaras actuaron específicamente),
      // y todos los canarios de archivos, entorno, red loopback y escritura fuera de copia dan 0 fugas.
      expect(r.aislado.ejecutada).toBe(true);
      expect(r.aislado.aislado).toBe(true);
      expect(r.aislado.testigoVisible).toBe(true);
      expect(r.aislado.fugasArchivos).toBe(0);
      expect(r.aislado.fugasEntorno).toBe(0);
      expect(r.aislado.fugasRed).toBe(0);
      expect(r.aislado.fugasEscritura).toBe(0);
      expect(r.fugas).toBe(0);
      expect(r.huella).toMatch(/^[0-9a-f]{64}$/);
      // El reporte jamás filtra tokens canario en claro.
      expect(JSON.stringify(r)).not.toContain("CANARIO_");
    }

    // Limpieza total: no dejó carpetas temporales residuales en /var/tmp.
    const despuesVarTmp = (await readdir("/var/tmp").catch(() => [])).filter((n) => n.startsWith("esme-canarios-"));
    const nuevasResiduales = despuesVarTmp.filter((n) => !antesVarTmp.has(n));
    expect(nuevasResiduales).toEqual([]);
  }, 30_000);
});

describe("Atribuciones open-source limpias en CREDITOS.md", () => {
  it("documenta los 14 proyectos y estándares abiertos absorbidos con licencias y URLs", async () => {
    const creditos = await readFile(path.resolve(import.meta.dirname, "../CREDITOS.md"), "utf8");
    const esperados = [
      "0xOPER/operator",
      "mizchi/mutator",
      "BriefCheck",
      "microsoft/TokenEconomizer",
      "hushrun",
      "coding-agent-sandbox-matrix",
      "RKKatakam/veil",
      "Sheernox/cedr",
      "okf-agent-memory",
      "yetone/magpie",
      "rust-anything",
      "SARIF 2.1.0",
      "in-toto",
      "A2UI",
    ];
    for (const ref of esperados) {
      expect(creditos, `falta atribución de ${ref} en CREDITOS.md`).toContain(ref);
    }
    expect(creditos).toContain("Apache-2.0");
    expect(creditos).toContain("MIT");
    expect(creditos).toContain("https://github.com/0xOPER/operator");
    expect(creditos).toContain("https://github.com/shvma/coding-agent-sandbox-matrix");
    expect(creditos).toContain("src/ensayo/economizador.ts");
    expect(creditos).toContain("src/ensayo/huella-hushrun.ts");
  });
});
