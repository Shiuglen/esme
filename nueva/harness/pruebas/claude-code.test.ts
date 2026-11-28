// Claude por su programa oficial (Claude Code), con la sesión de la persona. Aquí se prueba TODO menos el modelo: un binario de
// mentira (`ayudas/claude-falso.mjs`) habla el mismo protocolo. Lo que se garantiza: Esme decide cada llamada con su política,
// el binario nunca recibe credenciales ni órdenes peligrosas, y los fallos del plan o de la sesión se dicen en llano.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ARGUMENTOS_PROHIBIDOS } from "../src/motores/claude-code/argumentos.js";
import { ficheroDeConversacion, idDeConversacion, llamadaParaEsme } from "../src/motores/claude-code/turno.js";
import { fabricaPorDefecto } from "../src/servidor/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { leerLog, levantar } from "./ayudas/servidor.js";
import { repoTemporal } from "./ayudas/temporales.js";

const FALSO = path.join(path.dirname(fileURLToPath(import.meta.url)), "ayudas", "claude-falso.mjs");
const FUERA = "/var/tmp/esme-claude-falso-FUERA.txt";
let casa: string;
beforeAll(() => { casa = mkdtempSync(path.join(tmpdir(), "esme-casa-")); });
afterAll(() => { rmSync(casa, { recursive: true, force: true }); rmSync(FUERA, { force: true }); });

const montar = async () => {
  // El entorno trae a propósito credenciales y marcas de «otra sesión de Claude Code»: ninguna debe llegar al binario.
  const entorno = { PATH: process.env.PATH, HOME: casa, ANTHROPIC_API_KEY: "no-debe-pasar", ANTHROPIC_BASE_URL: "http://otro", CLAUDECODE: "1", CLAUDE_CODE_OAUTH_TOKEN: "no", OPENROUTER_API_KEY: "tampoco" };
  const s = await levantar({ config: { fabrica: fabricaPorDefecto({ claudeCode: { ejecutable: FALSO, entorno, sinSandboxBash: true } }) } });
  return { s, c: await s.conectar() };
};
const registro = (copia: string) => readFileSync(path.join(copia, ".claude-falso.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { argv: string[]; entorno: string[] });
const eventos = (datos: string, id: string) => leerLog(datos, id).map((x) => x.evento as any);
const paquete = (test: string) => ({ "package.json": JSON.stringify({ name: "p", scripts: { test } }) });
const PASA = "node -e \"process.exit(0)\"";

describe("Claude por su programa oficial", () => {
  itBwrap("trabaja en la copia, Esme decide cada llamada y el resultado se comprueba como con cualquier IA", async () => {
    const { s, c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete(PASA)), tarea: "escribe una nota", modelo: "claude-code/haiku", arreglar: 0 });
    const v = await c.esperarEvento(r.sesion, (e) => e.tipo === "verificacion.recibo", 60_000);
    expect((v.evento as any).recibo.veredicto).toBe("comprobado");
    const ev = eventos(s.datos, r.sesion);
    const llamada = ev.find((e) => e.tipo === "herramienta.llamada");
    expect(llamada).toMatchObject({ herramienta: "escribir", parametros: { path: "nota.txt" } }); // el nombre y la ruta de siempre
    expect(ev.find((e) => e.tipo === "herramienta.resultado")).toMatchObject({ idLlamada: llamada.idLlamada, ok: true });
    expect(ev.filter((e) => e.tipo === "modelo.texto").at(-1).texto).toMatch(/Claude de mentira/);
    // Lo que queda del plan llega como evento: ventana de 5 horas, 62 % gastado, y cuándo se renueva (en milisegundos).
    expect(ev.find((e) => e.tipo === "plan.ventana")).toMatchObject({ proveedor: "claude", ventana: "five_hour", estado: "aviso", usado: 0.62, renueva: 1_900_000_000_000 });
    // Y al empezar se le pregunta al programa cuánto lleva gastado de cada ventana (41 % de las 5 horas, 12 % de la semana).
    expect(ev.filter((e) => e.tipo === "plan.ventana" && e.usado !== 0.62).map((e) => [e.ventana, e.usado])).toEqual([["five_hour", 0.41], ["seven_day", 0.12]]);
    const recibo = ev.find((e) => e.tipo === "recibo").recibo;
    expect(recibo).toMatchObject({ resultado: "completado", herramientasUsadas: ["escribir"], denegaciones: 0 });
    expect(recibo.coste.total).toBe(0); // con la suscripción no se cobra por tarea: no se presenta gasto
    const copia = (r.copia as { ruta: string }).ruta;
    expect(existsSync(path.join(copia, "nota.txt"))).toBe(true);
    // Lo que recibió el binario: nada prohibido, la sesión nueva, el modelo pedido y las instrucciones de Esme añadidas.
    const { argv, entorno } = registro(copia)[0]!;
    for (const p of ARGUMENTOS_PROHIBIDOS) expect(argv).not.toContain(p);
    expect(argv).toEqual(expect.arrayContaining(["-p", "--permission-mode", "default", "--permission-prompt-tool", "stdio", "--strict-mcp-config", "--safe-mode", "--model", "haiku", "--session-id", idDeConversacion(r.sesion)]));
    expect(argv[argv.indexOf("--append-system-prompt") + 1]).toContain("npm run test");
    expect(entorno).toEqual(expect.arrayContaining(["HOME", "PATH"]));
    expect(entorno.filter((k) => /^ANTHROPIC_|^CLAUDE|API_KEY|TOKEN/.test(k))).toEqual([]);
  }, 120_000);

  itBwrap("lo que quiere escribir fuera de la copia no se hace: Esme lo niega y el binario recibe el «no»", async () => {
    rmSync(FUERA, { force: true });
    const { s, c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete(PASA)), tarea: "escribe fuera", modelo: "claude-code/haiku", arreglar: 0 });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo", 60_000);
    const ev = eventos(s.datos, r.sesion);
    expect(existsSync(FUERA)).toBe(false);
    const fuera = ev.find((e) => e.tipo === "herramienta.llamada" && String(e.parametros.path).includes("FUERA"));
    expect(ev.find((e) => e.tipo === "herramienta.resultado" && e.idLlamada === fuera.idLlamada)).toMatchObject({ ok: false });
    expect(ev.find((e) => e.tipo === "recibo").recibo.denegaciones).toBe(1);
  }, 120_000);

  itBwrap("si el plan llegó a su límite, lo dice en llano, avisa del corte y no da nada por terminado", async () => {
    const { s, c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete(PASA)), tarea: "cuota", modelo: "claude-code/haiku" });
    const fin = await c.esperarEvento(r.sesion, (e) => e.tipo === "tarea.estado" && e.estado === "error", 60_000);
    expect((fin.evento as any).motivo).toMatch(/plan de Claude llegó a su límite/);
    await s.servidor.cerrar();
    const tipos = eventos(s.datos, r.sesion).map((e) => e.tipo);
    expect(tipos).toContain("modelo.corte");
    expect(tipos.filter((t) => t === "verificacion.recibo" || t.startsWith("arreglo."))).toEqual([]);
  }, 120_000);

  itBwrap("sin sesión iniciada, dice cómo entrar (Esme nunca pide ni toca la credencial)", async () => {
    const { c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete(PASA)), tarea: "sin sesion", modelo: "claude-code/haiku" });
    const fin = await c.esperarEvento(r.sesion, (e) => e.tipo === "tarea.estado" && e.estado === "error", 60_000);
    expect((fin.evento as any).motivo).toMatch(/escribe «claude» y entra con tu cuenta/);
  }, 120_000);

  itBwrap("la segunda petición retoma la misma conversación de Claude Code, y el bucle de arreglo también funciona", async () => {
    const { s, c } = await montar();
    const falla = "node -e \"if(!require('fs').existsSync('b.txt')){console.error('falta b.txt');process.exit(3)}\"";
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete(falla)), tarea: "escribe una nota", modelo: "claude-code/sonnet" });
    const fin = await c.esperarEvento(r.sesion, (e) => e.tipo === "arreglo.fin", 90_000);
    expect(fin.evento).toMatchObject({ resultado: "comprobado", intentos: 1 });
    const veces = registro((r.copia as { ruta: string }).ruta);
    expect(veces).toHaveLength(2);
    expect(veces[0]!.argv).toContain("--session-id");
    expect(veces[1]!.argv).toEqual(expect.arrayContaining(["--resume", idDeConversacion(r.sesion)]));
    expect(veces[1]!.argv).not.toContain("--session-id");
    expect(existsSync(ficheroDeConversacion((r.copia as { ruta: string }).ruta, idDeConversacion(r.sesion), { HOME: casa }))).toBe(true);
    await s.servidor.cerrar();
  }, 150_000);
});

describe("hablarle a Claude mientras trabaja", () => {
  itBwrap("se interrumpe lo que hacía y sigue con tu indicación en la misma conversación; lo interrumpido no cuenta como fallo", async () => {
    const { s, c } = await montar();
    const r = await c.crearSesion({ carpeta: await repoTemporal(paquete(PASA)), tarea: "hazlo lento", modelo: "claude-code/haiku", arreglar: 0 });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "modelo.texto", 30_000);
    await c.llamar("sesion.dirigir", { sesion: r.sesion, texto: "mejor hazlo corto" });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo", 60_000);
    const ev = eventos(s.datos, r.sesion);
    expect(ev.find((e) => e.tipo === "rumbo.entregado")).toMatchObject({ texto: "mejor hazlo corto" });
    expect(ev.find((e) => e.tipo === "recibo").recibo).toMatchObject({ resultado: "completado", rumbo: [{ texto: "mejor hazlo corto" }] });
    expect(ev.filter((e) => e.tipo === "modelo.texto").at(-1).texto).toBe("Entendido: mejor hazlo corto");
    expect(registro((r.copia as { ruta: string }).ruta)).toHaveLength(1); // un solo proceso: la misma conversación
  }, 120_000);
});

describe("piezas de Claude Code", () => {
  it("el id de conversación es un UUID y siempre el mismo para la misma sesión", () => {
    const a = idDeConversacion("abc123");
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(idDeConversacion("abc123")).toBe(a);
    expect(idDeConversacion("abc124")).not.toBe(a);
  });
  it("las llamadas se enseñan con el nombre y la ruta de siempre, y el contenido largo se recorta", () => {
    expect(llamadaParaEsme("Read", { file_path: "/copia/src/a.js" }, "/copia")).toEqual({ herramienta: "leer", parametros: { path: "src/a.js" } });
    expect(llamadaParaEsme("Bash", { command: "npm test", description: "x" }, "/copia")).toEqual({ herramienta: "ejecutar", parametros: { command: "npm test" } });
    expect(llamadaParaEsme("Edit", { file_path: "/otra/b.js", old_string: "a", new_string: "b" }, "/copia")).toEqual({ herramienta: "editar", parametros: { path: "/otra/b.js" } });
    expect((llamadaParaEsme("Write", { file_path: "/copia/x", content: "y".repeat(9000) }, "/copia").parametros.content as string).length).toBeLessThan(4100);
    expect(llamadaParaEsme("WebSearch", { query: "q" }, "/copia")).toEqual({ herramienta: "WebSearch", parametros: { query: "q" } });
  });
  it("el catálogo ofrece Claude por su programa solo si está instalado", async () => {
    const con = await fabricaPorDefecto({ claudeCode: { ejecutable: FALSO } }).catalogo!({ buscar: "claude-code/" });
    expect(con.map((m) => m.id)).toEqual(["claude-code/haiku", "claude-code/sonnet", "claude-code/opus"]);
    expect(con[0]).toMatchObject({ proveedor: "claude-code" });
    expect(await fabricaPorDefecto({ claudeCode: false }).catalogo!({ buscar: "claude-code/" })).toEqual([]);
    expect(await fabricaPorDefecto({ claudeCode: { entorno: { PATH: "/no/existe" } } }).catalogo!({ buscar: "claude-code/" })).toEqual([]);
  });
});
