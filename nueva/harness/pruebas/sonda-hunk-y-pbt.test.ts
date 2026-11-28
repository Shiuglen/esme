// Pruebas exhaustivas de Ronda 5 — Palanca #3:
// 1. Sonda rápida `revert-hunk` (`src/fuerza/sonda-hunk.ts`) con git real + `AislamientoBwrap`:
//    hunk cubierto vs sin-cobertura, filtrado de tests/docs/binarios, carpeta fuente intacta,
//    bloqueo fail-closed de path traversal, rutas absolutas, `.git`, symlinks y errores de aislamiento.
// 2. `reAnclarCitasPorSnippet` (`resolve-anchors`) y `verificarCoberturaLectura` (`check-coverage`) en `src/dirigir/citas.ts`.
// 3. Motor PBT determinista con shrinking (`src/ensayo/oraculo-pbt.ts`): reproducibilidad por semilla,
//    shrinking mínimo, flotantes borde (-0/NaN/Infinity), cadenas Unicode, registroSeguro anti-__proto__,
//    propiedades estándar y sello SHA-256 verificable.
import { execFile as execFileCb } from "node:child_process";
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Aislamiento } from "../src/aislamiento/index.js";
import {
  reAnclarCitasPorSnippet,
  verificarCoberturaLectura,
} from "../src/dirigir/citas.js";
import {
  arreglo,
  booleano,
  cadenaUnicode,
  crearPrng,
  ejecutarPropiedadPbt,
  entero,
  flotanteBorde,
  idempotencia,
  idaYVuelta,
  igualdadProfundaPbt,
  monotonicidad,
  preservaLongitud,
  registroSeguro,
  tupla,
  unoDe,
  verificarSelloPbt,
} from "../src/ensayo/index.js";
import {
  aplicarHunkEnReversa,
  parsearHunksDiff,
  sondearHunksDiff,
  verificarSelloSondaHunks,
} from "../src/fuerza/index.js";

const execFile = promisify(execFileCb);
const RAIZ_TMP = "/tmp/esme-swarm-r5-ensayo";

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFile("git", [...args], {
    cwd,
    env: {
      PATH: process.env["PATH"] ?? "/usr/bin:/bin",
      GIT_AUTHOR_NAME: "Esme Test",
      GIT_AUTHOR_EMAIL: "esme@local.test",
      GIT_COMMITTER_NAME: "Esme Test",
      GIT_COMMITTER_EMAIL: "esme@local.test",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
    },
  });
  return stdout;
}

beforeAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
  await mkdir(RAIZ_TMP, { recursive: true });
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

// =====================================================================================================================
// 1. Sonda Rápida `revert-hunk` (`src/fuerza/sonda-hunk.ts`)
// =====================================================================================================================

describe("1. Sonda rápida revert-hunk con git real + AislamientoBwrap", () => {
  it("distingue hunk cubierto vs hunk sin-cobertura sin mutar la carpeta fuente e ignora hunks de tests/docs/binarios", async () => {
    const repo = path.join(RAIZ_TMP, "repo-hunks");
    const tmpCopias = path.join(RAIZ_TMP, "tmp-copias");
    await mkdir(path.join(repo, "src"), { recursive: true });
    await mkdir(path.join(repo, "tests"), { recursive: true });

    await git(repo, ["init", "-q"]);
    await writeFile(
      path.join(repo, "src/calc.mjs"),
      [
        "export function calcularDescuento(precio, porcentaje) {",
        "  return precio - (precio * porcentaje) / 100;",
        "}",
        "",
        "export function formatearEtiqueta(nombre) {",
        "  return nombre;",
        "}",
        "",
        "export function utilidadSinPruebas(x) {",
        "  return x + 1;",
        "}",
        "",
      ].join("\n"),
    );
    await writeFile(
      path.join(repo, "tests/calc.test.mjs"),
      [
        "import test from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { calcularDescuento } from '../src/calc.mjs';",
        "",
        "test('descuento válido', () => {",
        "  assert.equal(calcularDescuento(100, 10), 90);",
        "});",
        "",
      ].join("\n"),
    );
    await writeFile(path.join(repo, "README.md"), "# Calc\n");
    await git(repo, ["add", "-A"]);
    await git(repo, ["commit", "-q", "-m", "base"]);

    // Modificar 2 hunks separados en `src/calc.mjs` (uno SÍ probado, otro NO probado) + test + README
    const calcModificado = [
      "export function calcularDescuento(precio, porcentaje) {",
      "  if (porcentaje < 0 || porcentaje > 100) throw new RangeError('porcentaje inválido');",
      "  return precio - (precio * porcentaje) / 100;",
      "}",
      "",
      "export function formatearEtiqueta(nombre) {",
      "  return nombre;",
      "}",
      "",
      "export function utilidadSinPruebas(x) {",
      "  return x * 2 + 1;",
      "}",
      "",
    ].join("\n");
    await writeFile(path.join(repo, "src/calc.mjs"), calcModificado);
    await writeFile(
      path.join(repo, "tests/calc.test.mjs"),
      [
        "import test from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { calcularDescuento } from '../src/calc.mjs';",
        "",
        "test('descuento válido', () => {",
        "  assert.equal(calcularDescuento(100, 10), 90);",
        "});",
        "test('rechaza porcentaje negativo', () => {",
        "  assert.throws(() => calcularDescuento(100, -5), RangeError);",
        "});",
        "",
      ].join("\n"),
    );
    await writeFile(path.join(repo, "README.md"), "# Calc\nCon validación de porcentaje.\n");

    const diffReal = await git(repo, ["diff", "-U1"]);
    const diffConBinario = `${diffReal}diff --git a/assets/logo.png b/assets/logo.png\nBinary files a/assets/logo.png and b/assets/logo.png differ\n`;

    const res = await sondearHunksDiff({
      carpeta: repo,
      diff: diffConBinario,
      orden: "node --test tests/calc.test.mjs",
      raizTemporal: tmpCopias,
    });

    expect(res.carpetaIntacta).toBe(true);
    expect(res.basePaso).toBe(true);
    expect(res.aislamiento.aislado).toBe(true);
    expect(res.aislamiento.nombre).toBe("bwrap");
    expect(res.hunksTotales).toBe(2);
    expect(res.hunksCubiertos).toBe(1);
    expect(res.hunksSinCobertura).toBe(1);
    expect(res.hunksNoAplicables).toBe(0);
    expect(res.hunksErrorAislamiento).toBe(0);
    expect(res.tasaCobertura).toBe(0.5);

    // Hunk 1 (validación RangeError) está cubierto; Hunk 2 (utilidadSinPruebas) queda sin cobertura
    expect(res.resultados[0]!.estado).toBe("cubierto");
    expect(res.resultados[1]!.estado).toBe("sin-cobertura");

    // Ignorados: tests, README y binario
    const motivosIgn = new Set(res.hunksIgnorados.map((x) => x.motivo));
    expect(motivosIgn.has("prueba")).toBe(true);
    expect(motivosIgn.has("documentacion")).toBe(true);
    expect(motivosIgn.has("binario")).toBe(true);

    // Sello SHA-256 íntegro y sensible a alteraciones
    expect(res.selloSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(verificarSelloSondaHunks(res)).toEqual({ valido: true });
    expect(verificarSelloSondaHunks({ ...res, hunksCubiertos: 2 }).valido).toBe(false);

    // El archivo fuente en el repo original NO fue modificado jamás
    expect(await readFile(path.join(repo, "src/calc.mjs"), "utf8")).toBe(calcModificado);
  });

  it("bloquea fail-closed path traversal (`..`), rutas absolutas, `.git/` y symlinks", async () => {
    const diffTraversal = [
      "diff --git a/../escape.ts b/../escape.ts",
      "--- a/../escape.ts",
      "+++ b/../escape.ts",
      "@@ -1,1 +1,1 @@",
      "-a",
      "+b",
    ].join("\n");
    expect(() => parsearHunksDiff(diffTraversal)).toThrow(/path traversal/i);

    const diffAbsoluto = [
      "--- /etc/passwd",
      "+++ /etc/passwd",
      "@@ -1,1 +1,1 @@",
      "-root",
      "+x",
    ].join("\n");
    expect(() => parsearHunksDiff(diffAbsoluto)).toThrow(/absoluta/i);

    const diffGit = [
      "--- a/.git/config",
      "+++ b/.git/config",
      "@@ -1,1 +1,1 @@",
      "-a",
      "+b",
    ].join("\n");
    expect(() => parsearHunksDiff(diffGit)).toThrow(/\.git/i);

    // Symlink en la carpeta objetivo debe rechazarse antes de tocar nada
    const repoSym = path.join(RAIZ_TMP, "repo-sym");
    await mkdir(path.join(repoSym, "src"), { recursive: true });
    const afuera = path.join(RAIZ_TMP, "fuera-sonda.txt");
    await writeFile(afuera, "secreto\n");
    await symlink(afuera, path.join(repoSym, "src/link.mjs"));

    const diffSym = [
      "--- a/src/link.mjs",
      "+++ b/src/link.mjs",
      "@@ -1,1 +1,1 @@",
      "-viejo",
      "+secreto",
    ].join("\n");
    await expect(
      sondearHunksDiff({
        carpeta: repoSym,
        diff: diffSym,
        orden: "node -e 'process.exit(0)'",
        raizTemporal: path.join(RAIZ_TMP, "tmp-sym"),
      }),
    ).rejects.toThrow(/enlace simbólico/i);
  });

  it("falla cerrado como `error-aislamiento` (jamás `cubierto`) si bwrap no está disponible o el entorno crashea (exit 127/137/timeout)", async () => {
    const repo = path.join(RAIZ_TMP, "repo-failclosed");
    await mkdir(path.join(repo, "src"), { recursive: true });
    await writeFile(path.join(repo, "src/a.mjs"), "export const x = 2;\n");

    const diff = [
      "--- a/src/a.mjs",
      "+++ b/src/a.mjs",
      "@@ -1,1 +1,1 @@",
      "-export const x = 1;",
      "+export const x = 2;",
    ].join("\n");

    // 1. Aislamiento no disponible -> error-aislamiento (0 cubiertos)
    const sinBwrap: Aislamiento = {
      nombre: "bwrap-falso",
      disponible: async () => ({ disponible: false, nombre: "bwrap-falso", motivo: "sin userns" }),
      ejecutar: async () => {
        throw new Error("no debe ejecutarse");
      },
    };
    const resSin = await sondearHunksDiff({
      carpeta: repo,
      diff,
      orden: "node -e 'process.exit(0)'",
      raizTemporal: path.join(RAIZ_TMP, "tmp-sin-bwrap"),
      aislamiento: sinBwrap,
    });
    expect(resSin.hunksCubiertos).toBe(0);
    expect(resSin.hunksErrorAislamiento).toBe(1);
    expect(resSin.resultados[0]!.estado).toBe("error-aislamiento");

    // 2. Crash de entorno (código 127 / SIGKILL 137) tras base verde -> error-aislamiento, JAMÁS cubierto
    let llamada = 0;
    const bwrapCrash: Aislamiento = {
      nombre: "bwrap-mock",
      disponible: async () => ({ disponible: true, nombre: "bwrap-mock", version: "0.11" }),
      ejecutar: async (_orden, perfil) => {
        llamada++;
        if (llamada === 1) {
          return { aislado: true, perfil, ms: 5, codigo: 0, senal: null, salida: "ok", vencio: false, abortado: false, truncada: false };
        }
        return { aislado: true, perfil, ms: 5, codigo: 137, senal: null, salida: "Killed", vencio: false, abortado: false, truncada: false };
      },
    };
    const resCrash = await sondearHunksDiff({
      carpeta: repo,
      diff,
      orden: "node --test",
      raizTemporal: path.join(RAIZ_TMP, "tmp-crash"),
      aislamiento: bwrapCrash,
    });
    expect(resCrash.basePaso).toBe(true);
    expect(resCrash.hunksCubiertos).toBe(0);
    expect(resCrash.hunksErrorAislamiento).toBe(1);
    expect(resCrash.resultados[0]!.estado).toBe("error-aislamiento");

    // 3. Hunk desfasado respecto al archivo en disco -> `no-aplicable`
    const parsed = parsearHunksDiff(diff);
    const revDesfasado = aplicarHunkEnReversa("export const x = 999;\n", parsed.hunks[0]!);
    expect(revDesfasado.ok).toBe(false);
  });
});

// =====================================================================================================================
// 2. `reAnclarCitasPorSnippet` (`resolve-anchors`) y `verificarCoberturaLectura` (`check-coverage`)
// =====================================================================================================================

describe("2. Citas: reAnclarCitasPorSnippet y verificarCoberturaLectura", () => {
  it("re-ancla citas desplazadas ±3 líneas por snippet único y rechaza fail-closed snippets ambiguos, falsos o fuera de ventana", async () => {
    const dir = path.join(RAIZ_TMP, "citas-anchors");
    await mkdir(path.join(dir, "src"), { recursive: true });
    await writeFile(
      path.join(dir, "src/motor.ts"),
      [
        "export function iniciar(x: number) {",     // 1
        "  if (x < 0) return null;",                // 2
        "  const ajustado = x * 2;",                // 3
        "  if (ajustado > 100) return null;",       // 4
        "  const resultadoUnico = ajustado + 7;",   // 5
        "  return resultadoUnico;",                 // 6
        "}",                                        // 7
        "export function cerrar() {",               // 8
        "  return 'fin-exacto';",                   // 9
        "}",                                        // 10
      ].join("\n") + "\n",
    );

    const diff = [
      "--- a/src/motor.ts",
      "+++ b/src/motor.ts",
      "@@ -1,3 +1,6 @@",
      "+  const resultadoUnico = ajustado + 7;",
    ].join("\n");

    const res = await reAnclarCitasPorSnippet({
      carpeta: dir,
      diff,
      ventana: 5,
      objeciones: [
        // Desplazada +3 líneas (declarada en 8, real en 5) -> re-ancla a 5 con `reAnclada: true`
        { id: "O1", archivo: "src/motor.ts", linea: 8, fragmento: "const resultadoUnico = ajustado + 7;", texto: "falta cota superior" },
        // Exacta en línea 9 -> `anclada-exacta`, `reAnclada: false`
        { id: "O2", archivo: "src/motor.ts", linea: 9, fragmento: "return 'fin-exacto';", texto: "constante mágica" },
        // Ambigua: `return null;` aparece en líneas 2 y 4 dentro de ±5 de línea 3 -> rechazada
        { id: "O3", archivo: "src/motor.ts", linea: 3, fragmento: "return null;", texto: "ambiguo" },
        // Alucinada: snippet inexistente -> rechazada
        { id: "O4", archivo: "src/motor.ts", linea: 5, fragmento: "const fantasma = 42;", texto: "alucinación" },
        // Path traversal -> rechazada
        { id: "O5", archivo: "../etc/passwd", linea: 1, fragmento: "root:", texto: "escape" },
      ],
    });

    expect(res.validas.map((v) => ({ id: v.id, linea: v.linea }))).toEqual([
      { id: "O1", linea: 5 },
      { id: "O2", linea: 9 },
    ]);
    expect(res.reAncladas).toHaveLength(1);
    expect(res.reAncladas[0]).toMatchObject({
      lineaOriginal: 8,
      lineaFinal: 5,
      desplazamiento: -3,
      reAnclada: true,
      estado: "re-anclada",
      enDiff: true,
    });
    expect(res.detalle[1]).toMatchObject({ estado: "anclada-exacta", reAnclada: false });
    expect(res.descartadas.map((d) => ({ id: d.objecion.id, estado: d.estado }))).toEqual([
      { id: "O3", estado: "fragmento-ambiguo" },
      { id: "O4", estado: "fragmento-inexistente" },
      { id: "O5", estado: "archivo-inexistente" },
    ]);
  });

  it("bloquea aprobaciones ciegas cuando el lector no leyó todos los archivos del diff o la lectura falló", () => {
    const archivosDiff = ["src/a.ts", "src/b.ts"];

    // 1. Aprobación ciega: 0 lecturas (solo modelo.texto o bash) -> bloqueada
    const ciega = verificarCoberturaLectura({
      archivosDiff,
      eventos: [
        { tipo: "modelo.texto" },
        { tipo: "herramienta.llamada", idLlamada: "c1", herramienta: "bash", parametros: { path: "src/a.ts" } },
      ],
    });
    expect(ciega.aprobacionPermitida).toBe(false);
    expect(ciega.archivosFaltantes).toEqual(["src/a.ts", "src/b.ts"]);
    expect(ciega.tasaCobertura).toBe(0);

    // 2. Cobertura parcial + lectura fallida (`ok: false` en herramienta.resultado) -> bloqueada
    const parcial = verificarCoberturaLectura({
      archivosDiff,
      carpeta: "/tmp/copia-lector",
      eventos: [
        { tipo: "herramienta.llamada", idLlamada: "c1", herramienta: "read_file", parametros: { path: "/tmp/copia-lector/src/a.ts" } },
        { tipo: "herramienta.resultado", idLlamada: "c1", ok: true },
        { tipo: "herramienta.llamada", idLlamada: "c2", herramienta: "read_file", parametros: { path: "src/b.ts" } },
        { tipo: "herramienta.resultado", idLlamada: "c2", ok: false },
      ],
    });
    expect(parcial.aprobacionPermitida).toBe(false);
    expect(parcial.archivosCubiertos).toEqual(["src/a.ts"]);
    expect(parcial.archivosFaltantes).toEqual(["src/b.ts"]);
    expect(parcial.llamadasDescartadasPorFallo).toBe(1);
    expect(parcial.tasaCobertura).toBe(0.5);

    // 3. Cobertura completa con evidencia real en ambos archivos -> permitida
    const completa = verificarCoberturaLectura({
      archivosDiff,
      carpeta: "/tmp/copia-lector",
      exigirResultadoExitoso: true,
      eventos: [
        { tipo: "herramienta.llamada", idLlamada: "c1", herramienta: "read", parametros: { file_path: "/tmp/copia-lector/src/a.ts" } },
        { tipo: "herramienta.resultado", idLlamada: "c1", ok: true },
        { tipo: "herramienta.llamada", idLlamada: "c2", herramienta: "fs.read_file", parametros: JSON.stringify({ ruta: "./src/b.ts" }) },
        { tipo: "herramienta.resultado", idLlamada: "c2", ok: true },
      ],
    });
    expect(completa.aprobacionPermitida).toBe(true);
    expect(completa.coberturaCompleta).toBe(true);
    expect(completa.archivosFaltantes).toEqual([]);
    expect(completa.tasaCobertura).toBe(1);
  });
});

// =====================================================================================================================
// 3. Motor PBT Determinista con Shrinking (`src/ensayo/oraculo-pbt.ts`)
// =====================================================================================================================

describe("3. Motor PBT determinista con shrinking y sello SHA-256", () => {
  it("descubre un bug oculto en enteros/arreglos y reduce (shrink) hasta el contraejemplo mínimo reproducible por semilla", async () => {
    // Bug oculto: falla cuando un arreglo contiene al menos un número >= 17 y suma > 30
    const opciones = {
      nombre: "suma-sin-desbordamiento",
      arbitrario: arreglo(entero({ min: 0, max: 1000 }), { minLongitud: 0, maxLongitud: 15 }),
      propiedad: (xs: readonly number[]) => {
        const hayGrande = xs.some((x) => x >= 17);
        const suma = xs.reduce((a, b) => a + b, 0);
        return !(hayGrande && suma > 30);
      },
      semilla: "esme-r5-semilla-42",
      iteraciones: 200,
    };

    const r1 = await ejecutarPropiedadPbt(opciones);
    const r2 = await ejecutarPropiedadPbt(opciones);

    expect(r1.paso).toBe(false);
    expect(r1.pasosShrink).toBeGreaterThan(0);
    // Contraejemplo mínimo exacto para `x >= 17 && suma > 30` es `[31]` (longitud 1, valor mínimo 31)
    expect(r1.contraejemploMinimo).toEqual([31]);
    // 100 % determinista y reproducible con la misma semilla
    expect(r2).toEqual(r1);
    expect(r1.selloSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(verificarSelloPbt(r1)).toEqual({ valido: true });
    expect(verificarSelloPbt({ ...r1, paso: true }).valido).toBe(false);
  });

  it("ejercita bordes IEEE-754 (-0/NaN/Infinity), Unicode (NFC/NFD/emoji/rutas), registroSeguro anti-__proto__ y propiedades estándar", async () => {
    // 1. Flotante borde descubre bug clásico de `-0` o `NaN`
    const resFloat = await ejecutarPropiedadPbt({
      nombre: "float-sin-nan-ni-inf",
      arbitrario: flotanteBorde(),
      propiedad: (x) => x === x && !Object.is(x, -0), // falla con NaN o -0
      semilla: 12345,
      iteraciones: 120,
    });
    expect(resFloat.paso).toBe(false);
    expect(Number.isNaN(resFloat.contraejemploMinimo) || Object.is(resFloat.contraejemploMinimo, -0)).toBe(true);
    expect(verificarSelloPbt(resFloat).valido).toBe(true);

    // 2. Cadena Unicode descubre bug NFC vs NFD (y shrink conserva contraejemplo)
    const resUnicode = await ejecutarPropiedadPbt({
      nombre: "unicode-nfc-igual-nfd",
      arbitrario: cadenaUnicode({ maxLongitud: 20 }),
      propiedad: (s) => s.normalize("NFC") === s,
      semilla: "unicode-seed",
      iteraciones: 150,
    });
    expect(resUnicode.paso).toBe(false);
    expect(typeof resUnicode.contraejemploMinimo).toBe("string");
    expect(resUnicode.contraejemploMinimo!.normalize("NFC")).not.toBe(resUnicode.contraejemploMinimo);

    // 3. registroSeguro rechaza claves de prototipo y genera registros limpios
    expect(() =>
      registroSeguro({ ["__proto__"]: entero() } as Record<string, ReturnType<typeof entero>>),
    ).toThrow(/prototipo/i);
    expect(() =>
      registroSeguro({ constructor: entero() } as Record<string, ReturnType<typeof entero>>),
    ).toThrow(/prototipo/i);

    const arbReg = registroSeguro({
      activo: booleano(),
      nivel: entero({ min: 1, max: 10 }),
      etiqueta: cadenaUnicode({ minLongitud: 1, maxLongitud: 8, incluirControl: false }),
    });
    const resReg = await ejecutarPropiedadPbt({
      nombre: "registro-seguro-limpio",
      arbitrario: arbReg,
      propiedad: (r) =>
        Object.getPrototypeOf(r) === Object.prototype &&
        typeof r.activo === "boolean" &&
        r.nivel >= 1 &&
        r.nivel <= 10 &&
        Array.from(r.etiqueta).length >= 1,
      semilla: 77,
      iteraciones: 80,
    });
    expect(resReg.paso).toBe(true);

    // 4. Propiedades estándar: idempotencia, idaYVuelta, monotonicidad, preservaLongitud
    const rIdemp = await ejecutarPropiedadPbt({
      nombre: "nfc-idempotente",
      arbitrario: cadenaUnicode({ maxLongitud: 16 }),
      propiedad: idempotencia((s) => s.normalize("NFC")),
      semilla: 1,
      iteraciones: 100,
    });
    expect(rIdemp.paso).toBe(true);

    const rRoundTrip = await ejecutarPropiedadPbt({
      nombre: "base64-roundtrip",
      arbitrario: cadenaUnicode({ maxLongitud: 24 }),
      propiedad: idaYVuelta(
        (s) => Buffer.from(s, "utf8").toString("base64"),
        (b) => Buffer.from(b, "base64").toString("utf8"),
      ),
      semilla: 2,
      iteraciones: 100,
    });
    expect(rRoundTrip.paso).toBe(true);

    const rMono = await ejecutarPropiedadPbt({
      nombre: "doble-monotonico",
      arbitrario: tupla(entero({ min: -500, max: 500 }), entero({ min: -500, max: 500 })),
      propiedad: monotonicidad((x: number) => x * 2 + 5),
      semilla: 3,
      iteraciones: 100,
    });
    expect(rMono.paso).toBe(true);

    const rLen = await ejecutarPropiedadPbt({
      nombre: "map-preserva-longitud",
      arbitrario: arreglo(entero({ min: -10, max: 10 }), { maxLongitud: 12 }),
      propiedad: preservaLongitud((xs) => xs.map((x) => x * x)),
      semilla: 4,
      iteraciones: 80,
    });
    expect(rLen.paso).toBe(true);

    // 5. PRNG reproducible y `igualdadProfundaPbt` distingue -0 vs +0 e iguala NaN
    const p1 = crearPrng("misma");
    const p2 = crearPrng("misma");
    expect([p1.siguienteUint32(), p1.enteroEn(-100, 100)]).toEqual([p2.siguienteUint32(), p2.enteroEn(-100, 100)]);
    expect(igualdadProfundaPbt(-0, 0)).toBe(false);
    expect(igualdadProfundaPbt(Number.NaN, Number.NaN)).toBe(true);
  });

  // ===================================================================================================================
  // 4. Regresiones de auditoría Red-Team (#94: 5 hallazgos cerrados fail-closed)
  // ===================================================================================================================

  it("Red-Team #94-1: diff plano sin `diff --git` resetea `esBinario` y `verificarSelloSondaHunks` cubre carpeta/tasaCobertura/aislamiento", async () => {
    const diffPlano = [
      "--- a/assets/logo.png",
      "+++ b/assets/logo.png",
      "Binary files a/assets/logo.png and b/assets/logo.png differ",
      "--- a/src/real.mjs",
      "+++ b/src/real.mjs",
      "@@ -1,1 +1,1 @@",
      "-export const v = 1;",
      "+export const v = 2;",
    ].join("\n");
    const parsed = parsearHunksDiff(diffPlano);
    expect(parsed.hunks).toHaveLength(1);
    expect(parsed.hunks[0]!.archivo).toBe("src/real.mjs");
    expect(parsed.ignorados.some((x) => x.archivo === "assets/logo.png" && x.motivo === "binario")).toBe(true);

    // Sello SHA-256 rechaza mutaciones en tasaCobertura, carpeta o aislamiento.nombre
    const repo = path.join(RAIZ_TMP, "rt94-sello");
    await mkdir(path.join(repo, "src"), { recursive: true });
    await writeFile(path.join(repo, "src/real.mjs"), "export const v = 2;\n");
    const resSonda = await sondearHunksDiff({
      carpeta: repo,
      diff: diffPlano,
      orden: "node -e 'process.exit(0)'",
      raizTemporal: path.join(RAIZ_TMP, "tmp-rt94-sello"),
    });
    expect(resSonda.tasaCobertura).toBe(0);
    expect(verificarSelloSondaHunks(resSonda).valido).toBe(true);
    expect(verificarSelloSondaHunks({ ...resSonda, tasaCobertura: 1 }).valido).toBe(false);
    expect(verificarSelloSondaHunks({ ...resSonda, carpeta: "/etc" }).valido).toBe(false);
    expect(
      verificarSelloSondaHunks({
        ...resSonda,
        aislamiento: { ...resSonda.aislamiento, nombre: "alterado" },
      }).valido,
    ).toBe(false);
  });

  it("Red-Team #94-2: bloquea aprobación ciega en diffs de borrado/rutas octales y llamadas `permiso.denegado`, y rechaza re-anclaje trivial de 1 char", async () => {
    // 2A. Diff de solo borrado + ruta git con escape octal UTF-8 (`\303\251` -> `é`)
    const diffBorrado = [
      "--- a/src/auth.ts",
      "+++ /dev/null",
      "@@ -1,2 +0,0 @@",
      "-export const check = () => true;",
      "--- \"a/src/caf\\303\\251.ts\"",
      "+++ \"b/src/caf\\303\\251.ts\"",
      "@@ -1,1 +1,1 @@",
      "-export const x = 1;",
      "+export const x = 2;",
    ].join("\n");
    const covCiega = verificarCoberturaLectura({ diff: diffBorrado, eventos: [] });
    expect(covCiega.aprobacionPermitida).toBe(false);
    expect(covCiega.archivosRequeridos).toEqual(["src/auth.ts", "src/café.ts"]);

    // 2B. Llamada de lectura seguida de `permiso.denegado` o `permiso.decision: denegar` NO cuenta como lectura válida
    const covDenegada = verificarCoberturaLectura({
      archivosDiff: ["src/auth.ts"],
      eventos: [
        { tipo: "herramienta.llamada", idLlamada: "call-denied", herramienta: "read_file", parametros: { path: "src/auth.ts" } },
        { tipo: "permiso.denegado", idLlamada: "call-denied" },
      ],
    });
    expect(covDenegada.aprobacionPermitida).toBe(false);
    expect(covDenegada.llamadasLecturaValidas).toBe(0);
    expect(covDenegada.llamadasDescartadasPorFallo).toBe(1);

    const covDecisionDenegar = verificarCoberturaLectura({
      archivosDiff: ["src/auth.ts"],
      eventos: [
        { tipo: "herramienta.llamada", idLlamada: "call-dec", herramienta: "read_file", parametros: { path: "src/auth.ts" } },
        { tipo: "permiso.decision", idLlamada: "call-dec", decision: "denegar" },
      ],
    });
    expect(covDecisionDenegar.aprobacionPermitida).toBe(false);

    // 2C. Fragmento trivial de 1 carácter (`"x"`) NO hace match substring contra `"export"`
    const dir = path.join(RAIZ_TMP, "rt94-anchors");
    await mkdir(path.join(dir, "src"), { recursive: true });
    await writeFile(path.join(dir, "src/m.ts"), "export function alpha() {\n  return 1;\n}\n");
    const reAncl = await reAnclarCitasPorSnippet({
      carpeta: dir,
      objeciones: [{ archivo: "src/m.ts", linea: 2, fragmento: "x", texto: "trivial" }],
    });
    expect(reAncl.validas).toEqual([]);
    expect(reAncl.descartadas[0]!.estado).toBe("fragmento-inexistente");
  });

  it("Red-Team #94-3/4/5: `unoDe` preserva tipos al reducir, `flotanteBorde` no desborda [-1e308,1e308] y `monotonicidad` falla ante NaN", async () => {
    // #3: `unoDe` heterogéneo NUNCA corrompe tipos al reducir
    const union = unoDe<number | string | number[] | { a: number }>([
      entero({ min: 0, max: 100 }),
      cadenaUnicode({ minLongitud: 1, maxLongitud: 10 }),
      arreglo(entero({ min: 0, max: 10 }), { minLongitud: 1, maxLongitud: 5 }),
      registroSeguro({ a: entero({ min: 0, max: 10 }) }),
    ]);
    const redStr = [...union.reducir("hola")];
    expect(redStr.length).toBeGreaterThan(0);
    expect(redStr.every((x) => typeof x === "string")).toBe(true);

    const redNum = [...union.reducir(42)];
    expect(redNum.length).toBeGreaterThan(0);
    expect(redNum.every((x) => typeof x === "number")).toBe(true);

    const redObj = [...union.reducir({ a: 8 })];
    expect(redObj.length).toBeGreaterThan(0);
    expect(redObj.every((x) => typeof x === "object" && x !== null && !Array.isArray(x))).toBe(true);

    // #4: `flotanteBorde` con rango [-1e308, 1e308] y flags false jamás produce Infinity ni NaN
    const arbExtremo = flotanteBorde({ min: -1e308, max: 1e308, incluirNaN: false, incluirInfinito: false });
    const resExtremo = await ejecutarPropiedadPbt({
      nombre: "flotante-extremo-finito",
      arbitrario: arbExtremo,
      propiedad: (x) => Number.isFinite(x) && x >= -1e308 && x <= 1e308,
      semilla: "rt94-float-overflow",
      iteraciones: 500,
    });
    expect(resExtremo.paso).toBe(true);

    // #5: `monotonicidad` que devuelve NaN DEBE fallar (`paso: false`)
    const resMonoNan = await ejecutarPropiedadPbt({
      nombre: "monotonicidad-con-nan-falla",
      arbitrario: tupla(entero({ min: -10, max: 10 }), entero({ min: -10, max: 10 })),
      propiedad: monotonicidad((_x: number) => Number.NaN),
      semilla: "rt94-mono-nan",
      iteraciones: 20,
    });
    expect(resMonoNan.paso).toBe(false);
  });
});
