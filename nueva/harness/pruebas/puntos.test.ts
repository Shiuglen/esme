import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { crearCreadorCopias } from "../src/copias/index.js";
import { SesionEnDisco, guardarPunto, volverAPunto } from "../src/sesiones/index.js";
import { escribirTodo, foto, repoTemporal, temporal } from "./ayudas/temporales.js";

describe("puntos de guardado con ficheros", () => {
  it("volver a un punto restaura los ficheros de la copia y la hoja de la sesión (también tras reabrir)", async () => {
    const origen = await repoTemporal({ "a.txt": "uno\n", "src/b.ts": "b\n" });
    const datos = await temporal("esme-datos-");
    const copias = crearCreadorCopias({ datos });
    const sesion = SesionEnDisco.crear(path.join(datos, "sesiones"), { id: "t1", origen });
    const copia = await copias.crear(origen, { id: "t1" });

    await writeFile(path.join(copia.ruta, "a.txt"), "dos\n");
    const p1 = await guardarPunto(sesion, copia, "tras-a");
    const estadoP1 = await foto(copia.ruta);

    await writeFile(path.join(copia.ruta, "a.txt"), "tres\n");
    await writeFile(path.join(copia.ruta, "nuevo.txt"), "n\n");
    await rm(path.join(copia.ruta, "src"), { recursive: true });
    const p2 = await guardarPunto(sesion, copia, "mucho-cambio");
    const estadoP2 = await foto(copia.ruta);
    expect(estadoP2).not.toEqual(estadoP1);

    await volverAPunto(sesion, copia, p1);
    expect(await foto(copia.ruta)).toEqual(estadoP1);
    expect(sesion.hoja()).toBe(p1);
    expect(sesion.entrada(p2)).toBeDefined(); // lo posterior no se borra

    // Desde otra sesión abierta de disco y otra copia abierta, también se puede ir al otro punto.
    const sesion2 = SesionEnDisco.abrir(path.join(datos, "sesiones"), "t1");
    const copia2 = (await copias.abrir("t1"))!;
    expect(sesion2.hoja()).toBe(p1);
    await volverAPunto(sesion2, copia2, p2);
    expect(await foto(copia2.ruta)).toEqual(estadoP2);
    expect(await readFile(path.join(origen, "a.txt"), "utf8")).toBe("uno\n"); // la real, intacta
  });

  it("rechaza puntos que no existen o que no guardaron ficheros", async () => {
    const origen = await temporal();
    await escribirTodo(origen, { "a.txt": "a\n" });
    const datos = await temporal("esme-datos-");
    const sesion = SesionEnDisco.crear(path.join(datos, "sesiones"), { id: "t2" });
    const copia = await crearCreadorCopias({ datos }).crear(origen, { id: "t2" });
    const solo = sesion.marcarPunto("sin-ficheros");
    const m = sesion.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: "x" } });
    await expect(volverAPunto(sesion, copia, solo)).rejects.toThrow(/no guardó ficheros/);
    await expect(volverAPunto(sesion, copia, m.id)).rejects.toThrow(/no es un punto/);
    await expect(volverAPunto(sesion, copia, "zzz")).rejects.toThrow(/no es un punto/);
  });
});
