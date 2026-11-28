// Otra IA por su programa oficial que habla ACP (OpenCode, Gemini CLI…). Se prueba todo menos el modelo, con un programa de mentira
// (`ayudas/acp-falso.mjs`). Lo que se garantiza: Esme decide los permisos, hablarle a media tarea la redirige sin perder la
// conversación, la conversación se retoma en el turno siguiente y los fallos se dicen en llano.
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { leerLlamadaAcp } from "../src/motores/acp/turno.js";
import { lanzadorDirecto } from "../src/motores/aislar-motor.js";
import { elegirModelosOpenCode, fabricaPorDefecto } from "../src/servidor/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { leerLog, levantar } from "./ayudas/servidor.js";
import { repoTemporal } from "./ayudas/temporales.js";

const FALSO = path.join(path.dirname(fileURLToPath(import.meta.url)), "ayudas", "acp-falso.mjs");
const FUERA = "/var/tmp/esme-acp-FUERA.txt";
afterAll(() => rmSync(FUERA, { force: true }));
const montar = async () => {
  const entorno = { PATH: process.env.PATH, HOME: process.env.HOME, ANTHROPIC_API_KEY: "no-debe-pasar", CLAUDECODE: "1", OPENROUTER_API_KEY: "tampoco" };
  const s = await levantar({ config: { fabrica: fabricaPorDefecto({ opencode: { ejecutable: FALSO, entorno, lanzador: lanzadorDirecto, modelos: ["opencode/deepseek-v4.1-flash-free", "x/no-existe"] } }) } });
  return { s, c: await s.conectar() };
};
const apuntes = (copia: string) => readFileSync(path.join(copia, ".acp-falso.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, any>);
const eventos = (datos: string, id: string) => leerLog(datos, id).map((x) => x.evento as any);
const paquete = { "package.json": JSON.stringify({ name: "p", scripts: { test: "node -e \"process.exit(0)\"" } }) };
const MODELO = "opencode-cli/opencode/deepseek-v4.1-flash-free";

describe("otra IA por su programa oficial (ACP)", () => {
  itBwrap("trabaja en la copia, Esme contesta sus permisos y el resultado se comprueba como con cualquier IA", async () => {
    const { s, c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete), tarea: "escribe una nota", modelo: MODELO, arreglar: 0 });
    const v = await c.esperarEvento(r.sesion, (e) => e.tipo === "verificacion.recibo", 60_000);
    expect((v.evento as any).recibo.veredicto).toBe("comprobado");
    const ev = eventos(s.datos, r.sesion);
    const llamada = ev.find((e) => e.tipo === "herramienta.llamada");
    expect(llamada).toMatchObject({ herramienta: "editar", parametros: { path: "nota.txt" } });
    expect(ev.find((e) => e.tipo === "herramienta.resultado")).toMatchObject({ idLlamada: llamada.idLlamada, ok: true });
    expect(ev.filter((e) => e.tipo === "modelo.texto").map((e) => e.texto)).toEqual(["Listo, lo hice con ACP de mentira."]); // los trozos, juntos
    expect(ev.find((e) => e.tipo === "recibo").recibo).toMatchObject({ resultado: "completado", herramientasUsadas: ["editar"], denegaciones: 0 });
    const copia = (r.copia as { ruta: string }).ruta;
    expect(existsSync(path.join(copia, "nota.txt"))).toBe(true);
    const a = apuntes(copia);
    expect(a[0]!.arranque).toEqual(["acp"]);
    expect((a[0]!.entorno as string[]).filter((k) => /^ANTHROPIC_|^CLAUDE|API_KEY|TOKEN/.test(k))).toEqual([]);
    expect(a.find((x) => x.modelo)!.modelo).toBe("opencode/deepseek-v4.1-flash-free"); // el modelo se le pide por su nombre en OpenCode
    expect(a.find((x) => x.prompt)!.prompt).toContain("npm run test"); // la primera vez van delante las instrucciones de Esme
    expect(a.find((x) => x.prompt)!.prompt).toMatch(/escribe una nota$/);
  }, 120_000);

  itBwrap("lo que quiere escribir fuera de la copia se le niega", async () => {
    rmSync(FUERA, { force: true });
    const { s, c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete), tarea: "escribe fuera", modelo: MODELO, arreglar: 0 });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo", 60_000);
    expect(existsSync(FUERA)).toBe(false);
    const ev = eventos(s.datos, r.sesion);
    const fuera = ev.find((e) => e.tipo === "herramienta.llamada" && String(e.parametros.path).includes("FUERA"));
    expect(ev.find((e) => e.tipo === "herramienta.resultado" && e.idLlamada === fuera.idLlamada)).toMatchObject({ ok: false });
    expect(ev.find((e) => e.tipo === "recibo").recibo.denegaciones).toBe(1);
  }, 120_000);

  itBwrap("hablarle mientras trabaja: corta lo que hacía y sigue con tu indicación, en la misma conversación", async () => {
    const { s, c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete), tarea: "hazlo lento", modelo: MODELO, arreglar: 0 });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "turno.inicio", 30_000);
    await new Promise((res) => setTimeout(res, 800)); // ya está «trabajando» (el falso espera a que lo corten)
    await c.llamar("sesion.dirigir", { sesion: r.sesion, texto: "mejor hazlo corto" });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo", 60_000);
    const ev = eventos(s.datos, r.sesion);
    expect(ev.find((e) => e.tipo === "rumbo.entregado")).toMatchObject({ texto: "mejor hazlo corto" });
    expect(ev.find((e) => e.tipo === "recibo").recibo).toMatchObject({ resultado: "completado", rumbo: [{ texto: "mejor hazlo corto" }] });
    expect(ev.filter((e) => e.tipo === "modelo.texto").at(-1).texto).toContain("Me dijiste: mejor hazlo corto");
    const a = apuntes((r.copia as { ruta: string }).ruta);
    expect(a.filter((x) => x.cancelado)).toHaveLength(1);
    const pedidos = a.filter((x) => x.prompt).map((x) => x.prompt as string);
    expect(pedidos).toHaveLength(2);
    expect(pedidos[0]).toMatch(/---\n\nhazlo lento$/);
    expect(pedidos[1]).toBe("mejor hazlo corto");
  }, 120_000);

  itBwrap("la petición siguiente retoma la conversación del programa (y no repite lo viejo en pantalla)", async () => {
    const { s, c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete), tarea: "escribe una nota", modelo: MODELO, arreglar: 0 });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "verificacion.recibo", 60_000);
    await c.llamar("sesion.seguir", { sesion: r.sesion, texto: "y ahora otra cosa" });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo" && (e as any).recibo.tarea === "y ahora otra cosa", 60_000);
    const a = apuntes((r.copia as { ruta: string }).ruta);
    expect(a.filter((x) => x.nueva)).toHaveLength(1);
    expect(a.filter((x) => x.retomada)).toEqual([{ retomada: "ses_falsa_1" }]);
    expect(a.filter((x) => x.prompt).at(-1)!.prompt).toBe("y ahora otra cosa"); // sin repetir las instrucciones
    expect(eventos(s.datos, r.sesion).filter((e) => e.tipo === "modelo.texto").map((e) => e.texto).join(" ")).not.toContain("TEXTO VIEJO");
  }, 120_000);

  itBwrap("si el modelo no existe en el programa, lo dice y la tarea queda en error", async () => {
    const { c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete), tarea: "escribe", modelo: "opencode-cli/x/no-existe" });
    const fin = await c.esperarEvento(r.sesion, (e) => e.tipo === "tarea.estado" && e.estado === "error", 60_000);
    expect((fin.evento as any).motivo).toMatch(/OpenCode no tiene disponible el modelo «x\/no-existe»/);
  }, 120_000);
});

describe("piezas de ACP", () => {
  it("de lo que ofrece OpenCode se enseñan los gratuitos (DeepSeek primero) y el Grok y el Gemini más recientes", () => {
    const todos = ["opencode/big-pickle", "opencode/beam-free", "opencode/deepseek-v4.1-flash-free", "opencode/iceman-free", "opencode/flint-40b-free", "openrouter/x-ai/grok-4.1", "openrouter/x-ai/grok-4.20", "openrouter/~x-ai/grok-latest", "openrouter/google/gemini-3.8-flash", "openrouter/google/gemini-4-neon", "openrouter/meta/llama"];
    expect(elegirModelosOpenCode(todos)).toEqual(["opencode/deepseek-v4.1-flash-free", "opencode/beam-free", "opencode/iceman-free", "openrouter/x-ai/grok-4.20", "openrouter/google/gemini-4-neon"]);
    expect(elegirModelosOpenCode(["openrouter/meta/llama"])).toEqual([]);
  });
  it("una llamada del programa se lee con el nombre y la ruta de siempre", () => {
    expect(leerLlamadaAcp({ toolCallId: "1", kind: "read", locations: [{ path: "/copia/src/a.js" }] }, "/copia")).toMatchObject({ herramienta: "leer", parametros: { path: "src/a.js" }, rutas: ["/copia/src/a.js"] });
    expect(leerLlamadaAcp({ toolCallId: "2", kind: "execute", title: "npm test", rawInput: { command: "npm test" } }, "/copia")).toMatchObject({ herramienta: "ejecutar", parametros: { command: "npm test" }, orden: "npm test" });
    expect(leerLlamadaAcp({ toolCallId: "3", kind: "edit", rawInput: { filePath: "/otra/b.js" } }, "/copia")).toMatchObject({ herramienta: "editar", parametros: { path: "/otra/b.js" }, rutas: ["/otra/b.js"] });
  });
  it("el catálogo ofrece OpenCode solo si está instalado", async () => {
    const con = await fabricaPorDefecto({ claudeCode: false, opencode: { ejecutable: FALSO, modelos: ["opencode/deepseek-v4.1-flash-free"] } }).catalogo!({ buscar: "opencode-cli/" });
    expect(con.map((m) => m.id)).toEqual(["opencode-cli/opencode/deepseek-v4.1-flash-free"]);
    expect(await fabricaPorDefecto({ claudeCode: false, opencode: false }).catalogo!({ buscar: "opencode-cli/" })).toEqual([]);
  });
});
