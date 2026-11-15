import { execFileSync } from "node:child_process";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SesionEnDisco } from "../src/sesiones/index.js";
import { temporal } from "./ayudas/temporales.js";

const usuario = (texto: string) => ({ tipo: "mensaje" as const, mensaje: { rol: "usuario" as const, texto } });

describe("sesión en disco", () => {
  it("cada entrada queda escrita en una línea JSONL antes de devolver y el fichero solo crece", async () => {
    const dir = await temporal();
    const s = SesionEnDisco.crear(dir, { id: "s1", origen: "/x" });
    const tamanos: number[] = [];
    for (const t of ["uno", "dos", "tres"]) {
      s.anadir(usuario(t));
      tamanos.push((await readFile(s.ruta)).length);
    }
    expect(tamanos[0]! < tamanos[1]! && tamanos[1]! < tamanos[2]!).toBe(true);
    const lineas = (await readFile(s.ruta, "utf8")).trim().split("\n").map((l) => JSON.parse(l));
    expect(lineas[0]).toMatchObject({ tipo: "sesion", version: 1, id: "s1", origen: "/x" });
    expect(lineas.slice(1).map((l) => [l.id, l.padre])).toEqual([["e1", null], ["e2", "e1"], ["e3", "e2"]]);
  });

  it("abrir de disco reproduce el árbol y la hoja, y se puede seguir", async () => {
    const dir = await temporal();
    const s = SesionEnDisco.crear(dir, { id: "s2" });
    s.anadir(usuario("a")); const p = s.marcarPunto("p"); s.anadir(usuario("b"));
    const t = SesionEnDisco.abrir(dir, "s2");
    expect(t.hoja()).toBe(s.hoja());
    expect(t.rama().map((e) => e.id)).toEqual(s.rama().map((e) => e.id));
    const nueva = t.anadir(usuario("c"));
    expect(nueva.padre).toBe(s.hoja());
    expect(nueva.id).toBe("e4");
    expect(SesionEnDisco.abrir(dir, "s2").rama().length).toBe(4);
    expect(p).toBe("e2");
  });

  it("volver atrás mueve la hoja, se guarda, y lo nuevo cuelga del punto sin borrar la otra rama", async () => {
    const dir = await temporal();
    const s = SesionEnDisco.crear(dir, { id: "s3" });
    s.anadir(usuario("a")); const p = s.marcarPunto("p"); s.anadir(usuario("rama-vieja"));
    s.volverA(p);
    expect(SesionEnDisco.abrir(dir, "s3").hoja()).toBe(p);
    const n = s.anadir(usuario("rama-nueva"));
    const t = SesionEnDisco.abrir(dir, "s3");
    expect(t.hoja()).toBe(n.id);
    expect(t.rama().map((e) => e.tipo === "mensaje" && e.mensaje.rol === "usuario" ? e.mensaje.texto : e.tipo)).toEqual(["a", "punto", "rama-nueva"]);
    expect(t.entradas.size).toBe(4); // la rama vieja sigue ahí
    expect(() => s.volverA("no-existe")).toThrow(/desconocida/);
    expect(() => t.volverA("no-existe")).toThrow(/desconocida/);
  });

  it("bifurcar crea otra sesión en disco sin alterar la original", async () => {
    const dir = await temporal();
    const s = SesionEnDisco.crear(dir, { id: "s4" });
    s.anadir(usuario("a")); const p = s.marcarPunto("p"); s.anadir(usuario("b"));
    const antes = await readFile(s.ruta, "utf8");
    const f = s.bifurcar(p) as SesionEnDisco;
    f.anadir(usuario("distinto"));
    expect(await readFile(s.ruta, "utf8")).toBe(antes);
    const g = SesionEnDisco.abrir(dir, f.id);
    expect(g.rama().length).toBe(3);
    expect(JSON.parse((await readFile(g.ruta, "utf8")).split("\n")[0]!).padreSesion).toEqual({ id: "s4", desde: p });
  });

  it("una última línea cortada por un fallo se ignora; una rota en medio, no", async () => {
    const dir = await temporal();
    const s = SesionEnDisco.crear(dir, { id: "s5" });
    s.anadir(usuario("a")); s.anadir(usuario("b"));
    await appendFile(s.ruta, '{"tipo":"mensaje","id":"e3","padre":"e2","en":1,"mensaje":{"rol":"usu');
    expect(SesionEnDisco.abrir(dir, "s5").rama().length).toBe(2);
    const roto = SesionEnDisco.crear(dir, { id: "s6" });
    roto.anadir(usuario("a")); roto.anadir(usuario("b"));
    const l = (await readFile(roto.ruta, "utf8")).split("\n");
    l[1] = "{no json";
    await writeFile(roto.ruta, l.join("\n"));
    expect(() => SesionEnDisco.abrir(dir, "s6")).toThrow(/no es JSON válido/);
  });

  it("rechaza ids con rutas y sesiones inexistentes; lista las sesiones", async () => {
    const dir = await temporal();
    expect(() => SesionEnDisco.abrir(dir, "../x")).toThrow(/no válido/);
    expect(() => SesionEnDisco.abrir(dir, "nada")).toThrow(/no existe/);
    const s = SesionEnDisco.crear(dir, { id: "lista1", origen: "/o" });
    s.anadir(usuario("mi tarea"));
    expect(SesionEnDisco.listar(dir)).toMatchObject([{ id: "lista1", origen: "/o", entradas: 1, primera: "mi tarea" }]);
  });

  it("sobrevive a cerrar y volver a abrir el proceso", async () => {
    const dir = await temporal();
    const salida = execFileSync(path.resolve("node_modules/.bin/tsx"), [path.resolve("pruebas/ayudas/escribir-sesion.ts"), dir, "hijo1"], { encoding: "utf8" });
    const { hoja, punto } = JSON.parse(salida.trim().split("\n").at(-1)!);
    const s = SesionEnDisco.abrir(dir, "hijo1"); // proceso distinto: solo ve lo que hay en disco
    expect(s.hoja()).toBe(hoja);
    expect(hoja).toBe(punto);
    expect(s.entradas.size).toBe(3);
    expect(s.origen).toBe("/algun/sitio");
    s.anadir(usuario("sigo aquí"));
    expect(SesionEnDisco.abrir(dir, "hijo1").rama().map((e) => e.tipo)).toEqual(["mensaje", "punto", "mensaje"]);
  });
});
