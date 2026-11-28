// La orden `esme-dirigir`: de verdad, como proceso, con los modelos de ensayo de la fábrica por defecto (sin red ni clave).
import { spawnSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deducirClase } from "../src/dirigir/clase.js";
import { clavesDeTexto } from "../src/dirigir/claves.js";
import { verificarRecibo } from "../src/dirigir/recibo.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { RAIZ_DIRIGIR_PRUEBAS, datosDePrueba, proyectoLimites } from "./ayudas/dirigir.js";
import { RAIZ_HARNESS } from "./ayudas/servidor.js";

describe("deducirClase", () => {
  it("lo que habla de pruebas y de su fuerza es «reforzar»; lo demás, «cambiar»", () => {
    for (const t of ["Sube la fuerza de las pruebas de src/a.ts", "Refuerza las pruebas de permisos", "Añade más pruebas a limites.js", "Mejora las pruebas", "Pruebas para la función signo"]) expect(deducirClase(t), t).toBe("reforzar");
    for (const t of ["Añade una función abs", "Cambia el color del botón", "Arregla el error de redondeo"]) expect(deducirClase(t), t).toBe("cambiar");
  });
});

describe("claves.env", () => {
  it("solo toma variables de proveedores conocidos y no pisa lo que ya está en el entorno; nunca devuelve más que lo que va a poner", () => {
    const r = clavesDeTexto(["# comentario", "export OPENROUTER_API_KEY='valor-de-mentira'", "PATH=/malo", "OPENAI_API_KEY=otro", "DEEPSEEK_API_KEY="].join("\n"), { OPENAI_API_KEY: "ya-puesta" });
    expect(Object.keys(r)).toEqual(["OPENROUTER_API_KEY"]);
  });
});

const dirigirCli = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, ["--import", "tsx", path.join(RAIZ_HARNESS, "src/cli/esme-dirigir.ts"), ...args], {
  cwd: RAIZ_HARNESS, encoding: "utf8", timeout: 240_000, env: { ...process.env, ...env },
});

describe("la orden", () => {
  it("sin argumentos enseña la ayuda con la sintaxis pedida y las subórdenes", () => {
    const r = dirigirCli([]);
    expect(r.status).toBe(2);
    for (const t of ["--carpeta", "--objetivo", "--clase reforzar o cambiar".split(" ")[0]!, "--archivo", "--liston", "--intentos", "--plazo-prueba", "--orden-fuerza", "--medir-sin-aislar", "--medir-con-hogar-real", "--paralelo", "--modelo", "--salida", "aplicar", "descartar", "reforzar", "otra", "verificar"]) expect(r.stdout).toContain(t);
  });

  it("pide lo que falta con un mensaje claro", () => {
    expect(dirigirCli(["aplicar"]).stderr).toMatch(/Falta el identificador/);
    const r = dirigirCli(["--carpeta", "/tmp", "--objetivo", "x", "--liston", "500"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/--liston/);
  });

  it("--plazo-prueba es un número de segundos entre 10 y 3600 (con proyectos grandes la base de la medición pasaba de los 120 s por defecto)", () => {
    for (const malo of ["0", "5", "-3", "abc", "7200"]) {
      const r = dirigirCli(["--carpeta", "/tmp", "--objetivo", "x", `--plazo-prueba=${malo}`]);
      expect(r.status, malo).toBe(2);
      expect(r.stderr, malo).toMatch(/--plazo-prueba/);
    }
  }, 60_000);

  itBwrap("de punta a punta con un modelo de ensayo: deja el recibo (JSON, página y .diff), cierra en pocas líneas y no aplica nada", async () => {
    const carpeta = await proyectoLimites();
    const { datos } = await datosDePrueba();
    const r = dirigirCli(["--falso", "--carpeta", carpeta, "--datos", datos, "--objetivo", "Añade un archivo de notas", "--clase", "cambiar", "--modelo", "falso:nota", "--intentos", "1"], { ESME_DIRIGIR_TMP: RAIZ_DIRIGIR_PRUEBAS });
    // «falso:nota» escribe un archivo de texto: pasa las pruebas, pero no hay código que medir ni lector de otra casa: «verde flojo» (1)
    expect(r.status, r.stderr + r.stdout).toBe(1);
    expect(r.stdout).toMatch(/COMPROBADO, VERDE FLOJO/);
    expect(r.stdout).toMatch(/Encargado a falso:nota/);
    expect(r.stdout).toMatch(/No apliqué nada/);
    const m = /Recibo: (\S+recibo\.html)/.exec(r.stdout)!;
    expect(m).toBeTruthy();
    const dir = path.dirname(m[1]!);
    for (const f of ["recibo.json", "recibo.html", "cambio.diff"]) expect((await stat(path.join(dir, f))).size).toBeGreaterThan(0);
    const rec = JSON.parse(await readFile(path.join(dir, "recibo.json"), "utf8"));
    expect(verificarRecibo(rec).valido).toBe(true);
    expect(rec.rastro.datos).toBe(datos);
    expect(rec.decisiones[0].orden).toContain(`--datos "${datos}"`);
    expect(r.stdout.split("\n").length).toBeLessThan(26);
    await expect(stat(path.join(carpeta, "NOTA-ESME.md"))).rejects.toThrow();

    // y las subórdenes, con el id
    const v = dirigirCli(["verificar", rec.id, "--datos", datos]);
    expect(v.status, v.stderr).toBe(0);
    expect(v.stdout).toMatch(/huella correcta/);
    const a = dirigirCli(["--falso", "aplicar", rec.id, "--datos", datos]);
    expect(a.status, a.stderr + a.stdout).toBe(0);
    expect(a.stdout).toMatch(/Aplicado/);
    expect((await stat(path.join(carpeta, "NOTA-ESME.md"))).size).toBeGreaterThan(0);
    const otra = dirigirCli(["--falso", "descartar", rec.id, "--datos", datos]);
    expect(otra.status).toBe(2);
    expect(otra.stderr).toMatch(/ya se aplicó/);
  }, 300_000);
});
