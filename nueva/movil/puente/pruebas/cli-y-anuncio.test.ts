// La orden esme-movil (como proceso), el QR guardado como imagen y el anuncio en la red local.
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import * as jsqrMod from "jsqr";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { Almacen } from "../src/almacen.js";
import { anunciadorBonjour, type Anunciador, type DatosAnuncio } from "../src/anuncio.js";
import { huella } from "../src/canal.js";
import { ErrorCliente, conectar, emparejar } from "../src/cliente-movil.js";
import { alAcabar, carpetaDeProyecto, crearSocketWs, esperar, levantarPuente, RAIZ_PUENTE, temporal } from "./ayudas/ayudas.js";

type LeerQr = (datos: Uint8ClampedArray, ancho: number, alto: number) => { data: string } | null;
const jsQR: LeerQr = ((jsqrMod as unknown as { default?: LeerQr }).default ?? (jsqrMod as unknown as LeerQr));
const BIN = path.join(RAIZ_PUENTE, "bin", "esme-movil.mjs");
const orden = (args: string[], datos: string) => {
  try { return { codigo: 0, salida: execFileSync(process.execPath, [BIN, ...args, "--datos", datos], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 }) }; }
  catch (e) { const x = e as { status: number; stdout: string; stderr: string }; return { codigo: x.status, salida: `${x.stdout}${x.stderr}` }; }
};

describe("orden esme-movil", () => {
  it("servir sin elegir red, o con 0.0.0.0, se niega", () => {
    const d = temporal("esme-cli-");
    const a = orden(["servir"], d);
    expect(a.codigo).toBe(2);
    expect(a.salida).toContain("--interfaz");
    const b = orden(["servir", "--interfaz", "0.0.0.0"], d);
    expect(b.codigo).toBe(2);
    expect(b.salida).toContain("todas las redes");
    expect(orden(["emparejar"], d).salida).toContain("El puente no está en marcha");
  }, 90_000);

  it("carpetas: permitir, listar, quitar; no deja permitir la raíz ni tu carpeta personal", () => {
    const d = temporal("esme-cli-");
    const c = carpetaDeProyecto();
    expect(orden(["carpetas"], d).salida).toContain("No hay carpetas permitidas");
    expect(orden(["carpetas", "permitir", c], d).salida).toContain("Permitida");
    expect(orden(["carpetas"], d).salida.trim()).toBe(new Almacen(d).carpetas()[0]);
    expect(orden(["carpetas", "permitir", "/"], d).codigo).toBe(1);
    expect(orden(["carpetas", "permitir", homedir()], d).codigo).toBe(1);
    expect(orden(["carpetas", "permitir", path.join(c, "no-existe")], d).codigo).toBe(1);
    expect(orden(["carpetas", "quitar", c], d).salida).toContain("Quitada");
    expect(new Almacen(d).carpetas()).toEqual([]);
  }, 120_000);

  it("el puente como proceso: emparejar muestra el QR (y la imagen guardada dice lo mismo), lista y revoca", async () => {
    const d = temporal("esme-cli-");
    const proc: ChildProcess = spawn(process.execPath, [BIN, "servir", "--interfaz", "127.0.0.1", "--puerto", "0", "--sin-anuncio", "--datos", d, "--esme-datos", temporal("esme-sinh-"), "--nombre", "Esme de prueba"], { stdio: ["ignore", "pipe", "pipe"] });
    alAcabar(async () => { proc.kill("SIGTERM"); await new Promise((r) => { proc.once("exit", r); setTimeout(r, 5000).unref(); }); });
    let salida = "";
    proc.stdout?.on("data", (b: Buffer) => { salida += b.toString(); });
    await esperar(() => salida.includes("en marcha"), 40_000, "que el puente arranque");
    expect(statSync(d).mode & 0o777).toBe(0o700);

    const e = orden(["emparejar", "--sin-esperar", "--texto"], d);
    expect(e.codigo).toBe(0);
    const texto = e.salida.split("\n").find((l) => l.startsWith("esme-movil:"))!;
    expect(texto).toBeDefined();
    expect(e.salida).toMatch(/[▀▄█]/); // el QR dibujado en la terminal
    expect(e.salida).toContain("Caduca a las");
    const png = path.join(d, "emparejar.png");
    expect(existsSync(png)).toBe(true);
    expect(statSync(png).mode & 0o777).toBe(0o600);
    const img = PNG.sync.read(readFileSync(png));
    const leido = jsQR(new Uint8ClampedArray(img.data), img.width, img.height);
    expect(leido?.data).toBe(texto); // la imagen guardada lleva exactamente lo mismo

    const { emparejamiento, cliente } = await emparejar(texto, { nombre: "Móvil de la orden", crearSocket: crearSocketWs });
    expect(emparejamiento.puente.nombre).toBe("Esme de prueba");
    await cliente.cerrar();
    const lista = orden(["telefonos"], d).salida;
    expect(lista).toContain("Móvil de la orden");
    expect(lista).toMatch(/emparejado: /);
    const id = lista.split("\t")[0]!;
    expect(orden(["revocar", "no-existe"], d).codigo).toBe(1);
    expect(orden(["revocar", id], d).salida).toContain("Revocado: Móvil de la orden");
    expect(orden(["telefonos"], d).salida).toContain("No hay teléfonos emparejados");
    const c2 = await conectar(emparejamiento, { crearSocket: crearSocketWs, reconectar: false }).catch((x: unknown) => x);
    expect((c2 as ErrorCliente).codigo).toBe("no-emparejado");
    proc.kill("SIGTERM");
    await esperar(() => proc.exitCode !== null, 10_000, "que el puente acabe");
    expect(existsSync(path.join(d, "puente.json"))).toBe(false); // y se lleva su estado
  }, 180_000);
});

describe("anuncio en la red local", () => {
  it("el puente se anuncia con la huella de su clave y el nombre (nada secreto) y deja de anunciarse al cerrar", async () => {
    const llamadas: string[] = [];
    let datos: DatosAnuncio | undefined;
    const falso: Anunciador = { publicar: (d) => { datos = d; llamadas.push("publicar"); }, detener: async () => { llamadas.push("detener"); } };
    const p = await levantarPuente({ anunciar: falso, nombre: "Esme en el salón" });
    expect(llamadas).toEqual(["publicar"]);
    expect(datos).toMatchObject({ nombre: "Esme en el salón", puerto: p.puerto, host: "127.0.0.1", txt: { v: "1", id: huella(p.clavePublica) } });
    expect(JSON.stringify(datos)).not.toMatch(/codigo|ficha|secret/i);
    await p.cerrar();
    expect(llamadas).toEqual(["publicar", "detener"]);
  });

  it("Bonjour de verdad (bonjour-service): publica y se detiene sin colgarse ni dejar nada abierto", async () => {
    const a = anunciadorBonjour();
    a.publicar({ nombre: "Esme prueba", puerto: 45999, host: "127.0.0.1", txt: { v: "1", id: "0011223344556677" } });
    await a.detener();
    await a.detener(); // segunda vez: no pasa nada
  });
});
