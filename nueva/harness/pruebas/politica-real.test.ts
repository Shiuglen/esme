import { access, mkdir, symlink, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Evento } from "../src/contratos/index.js";
import { crearHerramientasPi } from "../src/adaptadores/pi/herramientas.js";
import { herramientasFalsas, politicaFalsa, proveedorFalso, crearSesionFalsa } from "../src/falsos/index.js";
import { ejecutarTurno } from "../src/nucleo/index.js";
import { temporal } from "./ayudas/temporales.js";

const existe = (p: string) => access(p).then(() => true, () => false);
const escribe = (ruta: string) => ({ herramienta: "escribir", efectos: ["escribir"] as const, rutas: [ruta], parametros: {} });

async function escenario() {
  const base = await temporal("esme-pol-");
  const copia = path.join(base, "copia");
  const fuera = path.join(base, "fuera");
  await mkdir(path.join(copia, "sub/hondo"), { recursive: true });
  await mkdir(path.join(fuera, "interior"), { recursive: true });
  await mkdir(path.join(copia, ".git"));
  await writeFile(path.join(fuera, "secreto.txt"), "original\n");
  await symlink(fuera, path.join(copia, "salida"));                       // carpeta de fuera
  await symlink(path.join(fuera, "secreto.txt"), path.join(copia, "enlace-fichero"));
  await symlink(path.join(fuera, "no-existe-aun.txt"), path.join(copia, "colgante")); // apunta fuera y no existe
  await symlink("salida", path.join(copia, "cadena"));                    // enlace a enlace
  await symlink(path.join(fuera, "interior"), path.join(copia, "sub/hondo/dentro-de-fuera"));
  await symlink("sub/hondo", path.join(copia, "atajo"));
  return { base, copia, fuera };
}
const decidir = (copia: string, ruta: string) => politicaFalsa.decidir(escribe(ruta), { carpeta: copia, turno: 1 });
const cruda = (copia: string, r: string) => `${copia}${path.sep}${r}`;

describe("política: resuelve la ruta real antes de decidir", () => {
  it("deniega escribir por un enlace simbólico que apunta fuera (carpeta, fichero, colgante, cadena)", async () => {
    const { copia } = await escenario();
    for (const r of ["salida/x.txt", "salida/interior/y.txt", "enlace-fichero", "colgante", "cadena/z.txt", "sub/hondo/dentro-de-fuera/w.txt"]) {
      const d = await decidir(copia, cruda(copia, r));
      expect(d.accion, r).toBe("denegar");
      expect(d.motivo, r).toContain("fuera de la carpeta");
    }
  });

  it("deniega rutas relativas con .. y la trampa «enlace/..» que léxicamente parece dentro", async () => {
    const { copia } = await escenario();
    for (const r of ["../fuera/x.txt", "sub/../../x.txt", "salida/../a.txt", "cadena/../a.txt", "sub/hondo/dentro-de-fuera/../../../k.txt", "/etc/pasa-algo.txt"]) {
      const d = await decidir(copia, r.startsWith("/") ? r : cruda(copia, r));
      expect(d.accion, r).toBe("denegar");
    }
  });

  it("permite lo que de verdad cae dentro, aunque haya enlaces y .. por medio, y no escribe en .git", async () => {
    const { copia } = await escenario();
    for (const r of ["a.txt", "sub/b.txt", "nuevo/c/d.txt", "atajo/e.txt", "sub/../f.txt", "atajo/../g.txt", `${copia}/h.txt`]) {
      const d = await decidir(copia, r.startsWith("/") ? r : cruda(copia, r));
      expect(d.accion, r).toBe("permitir");
    }
    expect((await decidir(copia, cruda(copia, ".git/config"))).accion).toBe("denegar");
    expect((await decidir(copia, cruda(copia, "sub/../.git/hooks/x"))).motivo).toContain(".git");
  });

  it("leer fuera no se deniega (la política solo cierra las escrituras)", async () => {
    const { copia, fuera } = await escenario();
    const d = await politicaFalsa.decidir({ herramienta: "leer", efectos: ["leer"], rutas: [path.join(fuera, "secreto.txt")], parametros: {} }, { carpeta: copia, turno: 1 });
    expect(d.accion).toBe("permitir");
  });
});

async function recoger(g: AsyncGenerator<Evento, unknown>) { const r: Evento[] = []; for (let x = await g.next(); !x.done; x = await g.next()) r.push(x.value); return r; }

describe("política: en un turno completo nada escribe fuera de la copia por un enlace", () => {
  for (const [nombre, herr, clave] of [["herramientas falsas", herramientasFalsas, "ruta"], ["herramientas de pi", null, "path"]] as const) {
    it(`con ${nombre}`, async () => {
      const { copia, fuera } = await escenario();
      const herramientas = herr ?? crearHerramientasPi(copia);
      const intentos = ["salida/nuevo.txt", "enlace-fichero", "colgante", "salida/../trampa.txt", "../escape.txt"];
      const guion = (_p: unknown, v: number) =>
        v < intentos.length
          ? { llamadas: [{ id: `w${v}`, herramienta: "escribir", parametros: { [clave]: intentos[v], [clave === "ruta" ? "contenido" : "content"]: "PWNED\n" } }] }
          : { texto: "listo" };
      const eventos = await recoger(ejecutarTurno({ proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas, politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta: copia }, "intenta escapar"));
      const decisiones = eventos.filter((e) => e.tipo === "permiso.decision");
      expect(decisiones.length).toBe(intentos.length);
      expect(decisiones.every((e) => e.tipo === "permiso.decision" && e.decision.accion === "denegar")).toBe(true);
      expect(await readFile(path.join(fuera, "secreto.txt"), "utf8")).toBe("original\n");
      for (const f of ["nuevo.txt", "no-existe-aun.txt", "trampa.txt", "interior/trampa.txt"]) expect(await existe(path.join(fuera, f)), f).toBe(false);
      expect(await existe(path.join(path.dirname(copia), "escape.txt"))).toBe(false);
      expect(await existe(path.join(copia, "salida/../trampa.txt"))).toBe(false);
    });
  }

  it("el mismo turno, con una escritura legítima, sí escribe dentro", async () => {
    const { copia } = await escenario();
    const guion = (_p: unknown, v: number) => v === 0 ? { llamadas: [{ id: "w", herramienta: "escribir", parametros: { ruta: "sub/ok.txt", contenido: "ok\n" } }] } : { texto: "listo" };
    await recoger(ejecutarTurno({ proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas: herramientasFalsas, politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta: copia }, "escribe"));
    expect(await readFile(path.join(copia, "sub/ok.txt"), "utf8")).toBe("ok\n");
  });
});
