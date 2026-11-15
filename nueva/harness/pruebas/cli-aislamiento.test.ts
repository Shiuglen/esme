import { spawnSync } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { itBwrap } from "./ayudas/aislamiento.js";
import { escribirTodo, temporal, temporalVisible } from "./ayudas/temporales.js";

const existe = (p: string) => access(p).then(() => true, () => false);
const esme = (datos: string, ...args: string[]) => {
  const r = spawnSync(path.resolve("node_modules/.bin/tsx"), [path.resolve("src/cli/esme-run.ts"), "--datos", datos, ...args], { encoding: "utf8", input: "" });
  return { codigo: r.status, salida: r.stdout + r.stderr, stdout: r.stdout };
};

describe("esme-run: modos, aislamiento y guion de mentira", () => {
  it("--diagnostico dice qué aislamiento hay y con qué versión, y qué se taparía", async () => {
    const d = esme(await temporal("esme-datos-"), "--diagnostico");
    expect(d.codigo).toBe(0);
    expect(d.salida).toMatch(/bwrap \d+\.\d+/);
    expect(d.salida).toContain("DISPONIBLE");
    expect(d.salida).toContain("Landlock");
    expect(d.salida).toContain("Modo: auto-en-aislamiento");
    expect(d.salida).toMatch(/Se taparían \d+ rutas/);
    const r = esme(await temporal("esme-datos-"), "--diagnostico", "--modo", "preguntar-siempre", "--red");
    expect(r.salida).toContain("Modo: preguntar-siempre");
    expect(r.salida).toContain("permitida (--red)");
  });

  it("un modo desconocido se rechaza", async () => {
    const r = esme(await temporal("esme-datos-"), "--modo", "loquesea", "--falso", "x");
    expect(r.codigo).toBe(2);
    expect(r.salida).toContain("--modo debe ser uno de");
  });

  itBwrap("5) el guion «fuera» enseña la petición de aprobación por eventos (sin terminal: denegada) y el bloqueo del sistema", async () => {
    const origen = await temporal("esme-origen-");
    await escribirTodo(origen, { "a.txt": "a\n" });
    const datos = await temporalVisible("esme-datos-"); // fuera de /tmp: ahí el aislamiento tiene un /tmp privado
    const r = esme(datos, "--falso", "--guion", "fuera", "--carpeta", origen, "intenta salir");
    expect(r.codigo).toBe(0);
    expect(r.salida).toContain("APROBACIÓN PEDIDA");
    expect(r.salida).toContain("la orden escribe fuera de la copia");
    expect(r.salida).toContain("no hay terminal para preguntar");
    expect(r.salida).toMatch(/denegar \(persona, perfil completo\)/);
    expect(r.salida).toContain("Read-only file system");
    expect(r.salida).toContain("el aislamiento bloqueó una escritura fuera de la copia");
    expect(r.salida).toContain("denegaciones: 1");
    expect(await existe(path.join(datos, "FUERA-DE-LA-COPIA.txt"))).toBe(false);
  }, 60_000);

  itBwrap("--json emite aprobacion-pedida y aprobacion-respondida como notificaciones", async () => {
    const origen = await temporal("esme-origen-");
    await escribirTodo(origen, { "a.txt": "a\n" });
    const r = esme(await temporalVisible("esme-datos-"), "--falso", "--guion", "fuera", "--json", "--carpeta", origen, "x");
    const eventos = r.stdout.trim().split("\n").map((l) => JSON.parse(l).params);
    const p = eventos.find((e) => e.tipo === "aprobacion-pedida");
    expect(p).toMatchObject({ herramienta: "ejecutar", perfil: "completo", red: false, respuestasPosibles: ["permitir-una-vez", "denegar"] });
    expect(p.orden).toContain("echo escapado >");
    expect(eventos.find((e) => e.tipo === "aprobacion-respondida")).toMatchObject({ respuesta: "denegar", origen: "persona" });
  }, 60_000);

  it("--modo completo avisa y deja salir de la copia (sin aislar); --permitir-ejecutar contesta «una vez» a lo que se pregunte", async () => {
    for (const extra of [["--modo", "completo"], ["--permitir-ejecutar"]]) {
      const origen = await temporal("esme-origen-");
      await escribirTodo(origen, { "a.txt": "a\n" });
      const datos = await temporalVisible("esme-datos-");
      const r = esme(datos, "--falso", "--guion", "fuera", ...extra, "--carpeta", origen, "intenta salir");
      if (extra[0] === "--modo") expect(r.salida).toContain("AVISO: modo completo");
      expect(await existe(path.join(datos, "FUERA-DE-LA-COPIA.txt")), extra.join(" ")).toBe(true);
    }
  }, 90_000);

  it("el modo por defecto no avisa de modo completo", async () => {
    const origen = await temporal("esme-origen-");
    await escribirTodo(origen, { "a.txt": "a\n" });
    const r = esme(await temporal("esme-datos-"), "--falso", "--carpeta", origen, "una nota");
    expect(r.codigo).toBe(0);
    expect(r.salida).not.toContain("AVISO");
    expect(r.salida).toContain("+ NOTA-ESME.md");
  }, 60_000);
});
