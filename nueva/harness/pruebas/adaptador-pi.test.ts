import { mkdtemp, writeFile, readFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall, getAttributionHeaders, mergeClientIdentity } from "@earendil-works/pi-ai";
import { DEFAULT_AGENT_IDENTITY } from "@earendil-works/pi-agent-core";
import type { Evento } from "../src/contratos/index.js";
import { crearSesionFalsa, herramientasFalsas, politicaFalsa } from "../src/falsos/index.js";
import { crearHerramientasPi, crearProveedorPi, ejecutarTurnoPi, IDENTIDAD_ESME, variableDeClave } from "../src/adaptadores/pi/index.js";

async function recoger(g: AsyncGenerator<Evento, unknown>): Promise<Evento[]> {
  const r: Evento[] = [];
  for (let x = await g.next(); !x.done; x = await g.next()) r.push(x.value);
  return r;
}
const temporal = () => mkdtemp(path.join(tmpdir(), "esme-pi-"));

function entorno() {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  return { faux, models, modelo: faux.getModel() };
}

describe("bucle sobre pi-agent-core (con el proveedor falso de pi-ai, sin red ni clave)", () => {
  it("lee un fichero con las herramientas de pi y emite los eventos de Esme en orden", async () => {
    const carpeta = await temporal();
    await writeFile(path.join(carpeta, "LEEME.md"), "# Hola desde el fichero\n");
    const { faux, models, modelo } = entorno();
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("leer", { path: "LEEME.md" })], { stopReason: "toolUse" }),
      fauxAssistantMessage("Es un fichero que dice hola."),
    ]);
    const eventos = await recoger(
      ejecutarTurnoPi({ models, modelo, herramientas: crearHerramientasPi(carpeta), politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta }, "lee el LEEME"),
    );
    const tipos = eventos.map((e) => e.tipo);
    expect(tipos).toEqual(["turno.inicio", "herramienta.llamada", "permiso.decision", "herramienta.resultado", "modelo.texto", "coste.turno", "sesion.punto", "recibo"]);
    const res = eventos.find((e) => e.tipo === "herramienta.resultado");
    expect(res?.tipo === "herramienta.resultado" && res.ok && res.salida).toContain("Hola desde el fichero");
    const recibo = eventos.at(-1);
    expect(recibo?.tipo === "recibo" && recibo.recibo).toMatchObject({ resultado: "completado", herramientasUsadas: ["leer"], llamadasAlModelo: 2 });
  });

  it("la política deniega escribir fuera de la carpeta y no se escribe nada", async () => {
    const base = await temporal();
    const carpeta = path.join(base, "trabajo");
    await (await import("node:fs/promises")).mkdir(carpeta);
    const { faux, models, modelo } = entorno();
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("escribir", { path: "../fuera.txt", content: "no" })], { stopReason: "toolUse" }),
      fauxAssistantMessage("No pude."),
    ]);
    const eventos = await recoger(
      ejecutarTurnoPi({ models, modelo, herramientas: crearHerramientasPi(carpeta), politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta }, "escribe fuera"),
    );
    const dec = eventos.find((e) => e.tipo === "permiso.decision");
    expect(dec?.tipo === "permiso.decision" && dec.decision.accion).toBe("denegar");
    await expect(access(path.join(base, "fuera.txt"))).rejects.toThrow();
    const recibo = eventos.at(-1);
    expect(recibo?.tipo === "recibo" && recibo.recibo.denegaciones).toBe(1);
  });

  it("escribir dentro de la carpeta funciona con la herramienta de pi", async () => {
    const carpeta = await temporal();
    const { faux, models, modelo } = entorno();
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("escribir", { path: "nuevo.txt", content: "contenido" })], { stopReason: "toolUse" }),
      fauxAssistantMessage("Hecho."),
    ]);
    await recoger(ejecutarTurnoPi({ models, modelo, herramientas: crearHerramientasPi(carpeta), politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta }, "escribe"));
    expect(await readFile(path.join(carpeta, "nuevo.txt"), "utf8")).toBe("contenido");
  });
});

describe("herramientas propias de Esme (JSON Schema plano) dentro del bucle de pi", () => {
  it("pi valida y ejecuta una herramienta que no es de pi", async () => {
    const carpeta = await temporal();
    await writeFile(path.join(carpeta, "a.txt"), "contenido propio");
    const { faux, models, modelo } = entorno();
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("leer", { ruta: "a.txt" })], { stopReason: "toolUse" }),
      fauxAssistantMessage("listo"),
    ]);
    const eventos = await recoger(ejecutarTurnoPi({ models, modelo, herramientas: herramientasFalsas, politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta }, "lee a.txt"));
    const res = eventos.find((e) => e.tipo === "herramienta.resultado");
    expect(res?.tipo === "herramienta.resultado" && res.salida).toBe("contenido propio");
  });
});

describe("proveedor de Esme sobre pi-ai", () => {
  it("se construye y lista un catálogo", async () => {
    const p = crearProveedorPi({ idProveedor: "deepseek" });
    expect(p.autenticacion).toEqual({ tipo: "clave", variableEntorno: "DEEPSEEK_API_KEY" });
    expect((await p.catalogo()).length).toBeGreaterThan(0);
  });

  it("sin la variable de entorno falla con un mensaje claro en español y no llama a la red", async () => {
    const guardada = process.env.DEEPSEEK_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    try {
      const p = crearProveedorPi({ idProveedor: "deepseek" });
      const modelo = (await p.catalogo())[0]!.id;
      const eventos = [];
      for await (const e of p.transmitir({ modelo, mensajes: [{ rol: "usuario", texto: "hola" }], herramientas: [] }, new AbortController().signal)) eventos.push(e);
      expect(eventos).toHaveLength(1);
      const fin = eventos[0]!;
      expect(fin.tipo === "fin" && fin.razon).toBe("error");
      expect(fin.tipo === "fin" && fin.error).toContain("DEEPSEEK_API_KEY");
      expect(fin.tipo === "fin" && fin.error).toContain("Falta la clave");
    } finally {
      if (guardada !== undefined) process.env.DEEPSEEK_API_KEY = guardada;
    }
  });

  it("proveedor desconocido falla al construir", () => {
    expect(() => crearProveedorPi({ idProveedor: "no-existe" })).toThrow(/desconocido/);
    expect(variableDeClave("mi-proveedor")).toBe("MI_PROVEEDOR_API_KEY");
  });
});

describe("telemetría de pi apagada por defecto", () => {
  it("las variables de apagado están fijadas", () => {
    expect(process.env.PI_OFFLINE).toBeDefined();
    expect(process.env.PI_SKIP_VERSION_CHECK).toBeDefined();
    expect(process.env.PI_TELEMETRY).toBe("0");
  });
  it("la identidad de Esme anula la atribución «pi» que pone pi-agent-core", () => {
    const sinNuestra = mergeClientIdentity(DEFAULT_AGENT_IDENTITY);
    expect(getAttributionHeaders({ provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" }, sinNuestra)["HTTP-Referer"]).toBe("https://pi.dev");
    const conNuestra = mergeClientIdentity(DEFAULT_AGENT_IDENTITY, IDENTIDAD_ESME);
    expect(getAttributionHeaders({ provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" }, conNuestra)).toEqual({});
  });
});
