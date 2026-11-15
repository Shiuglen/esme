import { mkdtemp, mkdir, readFile, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Evento } from "../src/contratos/index.js";
import { notificacionDeEvento } from "../src/contratos/index.js";
import { crearSesionFalsa, herramientasFalsas, politicaFalsa, proveedorFalso, guionLeerYResponder, extensionFalsa, creadorCopiasFalso } from "../src/falsos/index.js";
import { ejecutarTurno } from "../src/nucleo/index.js";

async function recoger(g: AsyncGenerator<Evento, unknown>): Promise<Evento[]> {
  const r: Evento[] = [];
  for (let x = await g.next(); !x.done; x = await g.next()) r.push(x.value);
  return r;
}
const carpetaTemporal = () => mkdtemp(path.join(tmpdir(), "esme-prueba-"));

describe("turno falso de punta a punta", () => {
  it("lee un fichero con permiso y emite los eventos en orden", async () => {
    const carpeta = await carpetaTemporal();
    await writeFile(path.join(carpeta, "LEEME.md"), "# Proyecto de prueba\nTexto.\n");
    const sesion = crearSesionFalsa();
    const eventos = await recoger(
      ejecutarTurno(
        { proveedor: proveedorFalso(guionLeerYResponder("LEEME.md")), modelo: "falso-1", herramientas: herramientasFalsas, politica: politicaFalsa, sesion, carpeta },
        "lee el LEEME y dime qué es",
      ),
    );
    const tipos = eventos.map((e) => e.tipo);
    expect(tipos).toEqual([
      "turno.inicio", "modelo.texto", "herramienta.llamada", "permiso.decision", "herramienta.resultado",
      "modelo.texto", "coste.turno", "sesion.punto", "recibo",
    ]);
    // Los cuatro del contrato, en orden relativo.
    const clave = tipos.filter((t) => ["turno.inicio", "herramienta.llamada", "coste.turno", "recibo"].includes(t));
    expect(clave).toEqual(["turno.inicio", "herramienta.llamada", "coste.turno", "recibo"]);
    // Numeración creciente y la herramienta de verdad leyó el fichero.
    expect(eventos.map((e) => e.n)).toEqual(eventos.map((_, i) => i + 1));
    const res = eventos.find((e) => e.tipo === "herramienta.resultado");
    expect(res && res.tipo === "herramienta.resultado" && res.ok && res.salida).toContain("Proyecto de prueba");
    const coste = eventos.find((e) => e.tipo === "coste.turno");
    expect(coste?.tipo === "coste.turno" && coste.coste.total).toBeGreaterThan(0);
    const recibo = eventos.at(-1);
    expect(recibo?.tipo === "recibo" && recibo.recibo).toMatchObject({ resultado: "completado", herramientasUsadas: ["leer"], denegaciones: 0, llamadasAlModelo: 2 });
    expect(recibo?.tipo === "recibo" && recibo.recibo.textoFinal).toContain("Proyecto de prueba");
    // Todo el flujo cabe en el cable JSON-RPC.
    expect(JSON.parse(JSON.stringify(notificacionDeEvento(eventos[0]!)))).toMatchObject({ jsonrpc: "2.0", method: "evento" });
  });

  it("deniega escribir fuera de la carpeta y se ve como evento", async () => {
    const base = await carpetaTemporal();
    const carpeta = path.join(base, "trabajo");
    await mkdir(carpeta);
    const guion = (_p: unknown, v: number) =>
      v === 0
        ? { llamadas: [{ id: "w1", herramienta: "escribir", parametros: { ruta: "../fuera.txt", contenido: "no" } }] }
        : { texto: "No pude escribir." };
    const eventos = await recoger(
      ejecutarTurno(
        { proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas: herramientasFalsas, politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta },
        "escribe fuera",
      ),
    );
    const dec = eventos.find((e) => e.tipo === "permiso.decision");
    expect(dec?.tipo === "permiso.decision" && dec.decision.accion).toBe("denegar");
    expect(dec?.tipo === "permiso.decision" && dec.decision.motivo).toContain("fuera de la carpeta");
    await expect(access(path.join(base, "fuera.txt"))).rejects.toThrow();
    const res = eventos.find((e) => e.tipo === "herramienta.resultado");
    expect(res?.tipo === "herramienta.resultado" && res.ok).toBe(false);
    const recibo = eventos.at(-1);
    expect(recibo?.tipo === "recibo" && recibo.recibo.denegaciones).toBe(1);
  });

  it("pregunta antes de ejecutar y respeta la respuesta de la persona", async () => {
    const carpeta = await carpetaTemporal();
    const ejecutarFalsa = { nombre: "ejecutar", descripcion: "x", parametros: { type: "object" as const, properties: {} }, efectos: ["ejecutar" as const], ejecutar: async () => ({ ok: true, salida: "hecho" }) };
    const guion = (_p: unknown, v: number) => (v === 0 ? { llamadas: [{ id: "x1", herramienta: "ejecutar", parametros: {} }] } : { texto: "fin" });
    const base = { proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas: [ejecutarFalsa] as never, politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta };
    const sinAprobar = await recoger(ejecutarTurno(base, "corre"));
    expect(sinAprobar.map((e) => e.tipo)).toContain("permiso.pedido");
    const r = sinAprobar.find((e) => e.tipo === "herramienta.resultado");
    expect(r?.tipo === "herramienta.resultado" && r.ok).toBe(false);
  });
});

describe("el resto de contratos falsos", () => {
  it("sesión: bifurcar, volver atrás y compactar", () => {
    const s = crearSesionFalsa();
    const a = s.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: "a" } });
    s.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: "b" } });
    const hija = s.bifurcar(a.id);
    hija.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: "c" } });
    expect(s.rama()).toHaveLength(2);
    expect(hija.rama()).toHaveLength(2);
    s.volverA(a.id);
    expect(s.rama()).toHaveLength(1);
    expect(() => s.volverA("nope")).toThrow();
    s.compactar("resumen", a.id);
    expect(s.rama().at(-1)?.tipo).toBe("compactacion");
  });

  it("copia de trabajo: diferencias, aplicar y descartar", async () => {
    const origen = await carpetaTemporal();
    await writeFile(path.join(origen, "a.txt"), "uno");
    const copia = await creadorCopiasFalso.crear(origen);
    await writeFile(path.join(copia.ruta, "a.txt"), "dos");
    await writeFile(path.join(copia.ruta, "b.txt"), "nuevo");
    expect(await readFile(path.join(origen, "a.txt"), "utf8")).toBe("uno");
    expect((await copia.diferencias()).map((d) => `${d.tipo}:${d.ruta}`).sort()).toEqual(["anadido:b.txt", "modificado:a.txt"]);
    await copia.aplicar();
    expect(await readFile(path.join(origen, "a.txt"), "utf8")).toBe("dos");
    const otra = await creadorCopiasFalso.crear(origen);
    await writeFile(path.join(otra.ruta, "a.txt"), "tres");
    await otra.descartar();
    expect(await readFile(path.join(origen, "a.txt"), "utf8")).toBe("dos");
  });

  it("extensión: manifiesto y contribuciones", async () => {
    const c = await extensionFalsa.activar({ version: "0", registrarAviso() {} });
    expect(c.herramientas?.[0]?.nombre).toBe("eco");
    expect(extensionFalsa.manifiesto.capacidades).toEqual([]);
  });
});
