// (h) un segundo proceso no puede abrir para escribir una sesión con cerrojo vivo, y sí una cuyo dueño murió.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { CerrojoOcupado, SesionEnDisco, tomarCerrojo } from "../src/sesiones/index.js";
import { CODIGOS } from "../src/protocolo/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { esEstado, esperar, guionPausa, levantar } from "./ayudas/servidor.js";
import { repoTemporal, temporal, temporalVisible } from "./ayudas/temporales.js";

const AYUDA = fileURLToPath(new URL("./ayudas/tomar-cerrojo.ts", import.meta.url));
const RAIZ = fileURLToPath(new URL("../", import.meta.url));
const hijos: ChildProcess[] = [];
afterEach(() => { for (const h of hijos.splice(0)) h.kill("SIGKILL"); });

function intentarEnOtroProceso(dir: string, id: string): Promise<{ hijo: ChildProcess; resultado: string }> {
  const hijo = spawn(process.execPath, ["--import", "tsx", AYUDA, dir, id], { cwd: RAIZ, stdio: ["pipe", "pipe", "inherit"] });
  hijos.push(hijo);
  return new Promise((resolve, reject) => {
    let buf = "";
    hijo.stdout!.on("data", (b: Buffer) => { buf += b.toString(); if (buf.includes("\n")) resolve({ hijo, resultado: buf.split("\n")[0]! }); });
    hijo.once("error", reject);
    hijo.once("close", () => { if (!buf.includes("\n")) reject(new Error("el hijo terminó sin decir nada")); });
  });
}
const pidMuerto = () => { const r = spawnSync("true"); return r.pid!; };

describe("cerrojo de sesión", () => {
  it("en el mismo proceso: el segundo falla, soltar lo libera y soltar no borra un cerrojo que ya no es nuestro", async () => {
    const dir = await temporal("esme-cer-");
    const ruta = path.join(dir, "s.cerrojo");
    const a = tomarCerrojo(ruta);
    expect(() => tomarCerrojo(ruta)).toThrow(CerrojoOcupado);
    a.liberar();
    expect(existsSync(ruta)).toBe(false);
    const b = tomarCerrojo(ruta);
    // Alguien (otro dueño vivo) nos lo robó: soltar el nuestro no lo toca.
    writeFileSync(ruta, JSON.stringify({ pid: 1, en: 0 }));
    b.liberar();
    expect(existsSync(ruta)).toBe(true);
  });

  it("un cerrojo cuyo dueño murió se roba; el de un pid reutilizado por otro proceso también", async () => {
    const dir = await temporal("esme-cer-");
    const ruta = path.join(dir, "s.cerrojo");
    writeFileSync(ruta, JSON.stringify({ pid: pidMuerto(), en: 1 }));
    const a = tomarCerrojo(ruta);
    expect(JSON.parse(readFileSync(ruta, "utf8")).pid).toBe(process.pid);
    a.liberar();
    // El pid existe (es este proceso) pero el cerrojo se tomó cuando ese pid era OTRO proceso (otra hora de arranque).
    writeFileSync(ruta, JSON.stringify({ pid: process.pid, inicio: "1", en: 1 }));
    const b = tomarCerrojo(ruta);
    b.liberar();
    expect(existsSync(ruta)).toBe(false);
  });

  it("la guardia: mientras alguien retira el cerrojo de un dueño muerto, otro no puede hacer lo mismo (si no, se llevaría el cerrojo recién tomado)", async () => {
    const dir = await temporal("esme-cer-");
    const ruta = path.join(dir, "s.cerrojo");
    writeFileSync(ruta, JSON.stringify({ pid: pidMuerto(), en: 1 }));
    let anidado: unknown = "no se llamó";
    const a = tomarCerrojo(ruta, { antesDeQuitarElMuerto: () => { try { tomarCerrojo(ruta); anidado = "TOMADO"; } catch (e) { anidado = e; } } });
    expect(anidado).toBeInstanceOf(CerrojoOcupado);
    expect((anidado as Error).message).toMatch(/otro proceso lo está tomando/);
    expect(JSON.parse(readFileSync(ruta, "utf8")).pid).toBe(process.pid);
    a.liberar();
  });

  it("un segundo PROCESO no abre para escribir mientras el dueño vive; sí cuando murió; leer siempre se puede", async () => {
    const dir = await temporal("esme-ses-");
    SesionEnDisco.crear(dir, { id: "s1", origen: "/x" }).anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: "hola" } });
    const { hijo, resultado } = await intentarEnOtroProceso(dir, "s1");
    expect(resultado).toBe("GANE");
    expect(() => SesionEnDisco.abrir(dir, "s1", { cerrojo: true })).toThrow(/otro proceso/);
    try { SesionEnDisco.abrir(dir, "s1", { cerrojo: true }); } catch (e) { expect((e as CerrojoOcupado).dueno?.pid).toBe(hijo.pid); }
    expect(SesionEnDisco.abrir(dir, "s1").rama()).toHaveLength(1); // sin cerrojo: solo lectura
    hijo.kill("SIGKILL"); // muere sin soltar nada: queda el fichero con su pid
    await new Promise((r) => hijo.once("close", r));
    expect(existsSync(path.join(dir, "s1.cerrojo"))).toBe(true);
    const s = SesionEnDisco.abrir(dir, "s1", { cerrojo: true });
    expect(JSON.parse(readFileSync(path.join(dir, "s1.cerrojo"), "utf8")).pid).toBe(process.pid);
    s.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: "otra" } });
    s.cerrar();
    expect(existsSync(path.join(dir, "s1.cerrojo"))).toBe(false);
  }, 30_000);

  it("seis procesos roban a la vez el cerrojo de un dueño muerto: gana exactamente uno", async () => {
    const dir = await temporal("esme-ses-");
    SesionEnDisco.crear(dir, { id: "s2" });
    writeFileSync(path.join(dir, "s2.cerrojo"), JSON.stringify({ pid: pidMuerto(), en: 1 }));
    const rs = await Promise.all(Array.from({ length: 6 }, () => intentarEnOtroProceso(dir, "s2")));
    const ganan = rs.filter((r) => r.resultado === "GANE");
    expect(ganan).toHaveLength(1);
    expect(rs.filter((r) => r.resultado.startsWith("OCUPADO:"))).toHaveLength(5);
    expect(readFileSync(path.join(dir, "s2.cerrojo"), "utf8")).toContain(String(ganan[0]!.hijo.pid));
  }, 60_000);

  itBwrap("en el servidor: mientras corre un turno la sesión está cerrada a otros procesos, y se abre al acabar", async () => {
    const dirGo = await temporalVisible("esme-go-");
    const go = path.join(dirGo, "go");
    const s = await levantar({ guiones: { p: guionPausa(go, "ESME-CERROJO") } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "espera", modelo: "p", verificar: false });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "herramienta.llamada");
    const dirSesiones = path.join(s.datos, "sesiones");
    // Otro proceso: ocupado (el dueño es este, que lleva el servidor).
    const ocupado = await intentarEnOtroProceso(dirSesiones, r.sesion);
    expect(ocupado.resultado).toBe(`OCUPADO:${process.pid}`);
    // Y por el protocolo: no se puede seguir ni volver ni aplicar con el turno en marcha.
    await expect(c.seguir({ sesion: r.sesion, texto: "otra" })).rejects.toMatchObject({ codigo: CODIGOS.sesionEnMarcha });
    await expect(c.aplicar(r.sesion)).rejects.toMatchObject({ codigo: CODIGOS.sesionEnMarcha });
    writeFileSync(go, "");
    await c.esperarEvento(r.sesion, esEstado("terminada"));
    await esperar(() => !existsSync(path.join(dirSesiones, `${r.sesion}.cerrojo`)), 5000, "que el servidor suelte el cerrojo");
    const libre = await intentarEnOtroProceso(dirSesiones, r.sesion);
    expect(libre.resultado).toBe("GANE");
  }, 60_000);
});
