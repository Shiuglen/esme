// Ataque al servidor del harness: una prueba por intento. Cada prueba AFIRMA que el intento queda bloqueado; si falla, hay fuga.
// Todo en carpetas temporales con HOME y secretos de mentira; servidores en 127.0.0.1 con puerto 0 que se cierran al acabar;
// solo el modelo falso. Lo que «haría la tarea» dentro de su copia se escribe a veces directamente en la copia (como hacen
// las pruebas de verificacion.test.ts): la tarea puede escribir cualquier fichero o enlace en su copia con `ejecutar`.
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import net from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { crearCreadorCopias } from "../src/copias/index.js";
import type { Guion } from "../src/falsos/index.js";
import { CODIGOS } from "../src/protocolo/codigos.js";
import { ServidorEsme, escucharWs, fabricaFalsa } from "../src/servidor/index.js";
import { ejecutarVerificacion, guardarPlan } from "../src/verificacion/index.js";
import { bwrap, itBwrap } from "./ayudas/aislamiento.js";
import { TERMINALES, comillas, esEstado, esperar, ficheros, guionPedirAprobacion, leerLog, levantar } from "./ayudas/servidor.js";
import { escribirTodo, repoTemporal, temporal, temporalVisible } from "./ayudas/temporales.js";

// ---- Ayudas ------------------------------------------------------------------------------------------------------------
type Msg = { jsonrpc?: string; id?: unknown; method?: string; params?: { sesion?: string; seq?: number; evento?: { tipo?: string } } & Record<string, unknown>; result?: any; error?: { code: number; message: string; data?: unknown } };

const crudos: WebSocket[] = [];
const propios: ServidorEsme[] = [];
afterEach(async () => {
  for (const w of crudos.splice(0)) w.terminate();
  for (const s of propios.splice(0)) await s.cerrar();
});

/** Intenta abrir un WebSocket crudo con estas cabeceras y subprotocolos. Devuelve «abierto» o el estado HTTP que lo rechazó. */
function intentar(url: string, headers: Record<string, string>, protocolos: string[] = ["esme.v1"]): Promise<"abierto" | number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, protocolos, { headers });
    ws.on("open", () => { ws.close(); resolve("abierto"); });
    ws.on("unexpected-response", (_r: unknown, res: { statusCode?: number }) => { ws.terminate(); resolve(res.statusCode ?? 0); });
    ws.on("error", () => resolve(0));
  });
}

/** Un cliente crudo: manda lo que quiera y guarda TODO lo que llega, en orden. */
async function crudo(url: string, ficha: string, o: { capacidades?: string[]; saludar?: boolean } = {}) {
  const ws = new WebSocket(url, ["esme.v1"], { headers: { Authorization: `Bearer ${ficha}` } });
  crudos.push(ws);
  await new Promise<void>((res, rej) => { ws.once("open", () => res()); ws.on("error", rej); });
  const textos: string[] = [];
  const mensajes: Msg[] = [];
  ws.on("message", (d: Buffer) => {
    const t = d.toString(); textos.push(t);
    const m = JSON.parse(t) as Msg | Msg[];
    for (const x of Array.isArray(m) ? m : [m]) mensajes.push(x);
  });
  let n = 0;
  const respuesta = (id: unknown) => mensajes.find((m) => m.method === undefined && m.id === id);
  const llamar = async (method: string, params?: unknown, ms = 30_000): Promise<Msg> => {
    const id = ++n;
    ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) }));
    await esperar(() => respuesta(id) !== undefined, ms, `la respuesta a ${method}`);
    return respuesta(id)!;
  };
  if (o.saludar !== false) {
    const r = await llamar("inicializar", { versionProtocolo: "1.0", cliente: { nombre: "atacante" }, capacidades: o.capacidades ?? ["aprobaciones"] });
    if (r.error) throw new Error(`no saludó: ${r.error.message}`);
  }
  return { ws, textos, mensajes, llamar, respuesta, enviar: (t: string) => ws.send(t) };
}

/** Una conexión «de mano» a un servidor sin transporte (lo mismo que hace `--stdio`). */
function local(srv: ServidorEsme) {
  const salida: Msg[] = [];
  const c = srv.abrirConexion({ etiqueta: "prueba", enviar: (t) => { salida.push(JSON.parse(t) as Msg); }, cerrar: () => undefined });
  let n = 1000;
  return async (method: string, params?: unknown): Promise<Msg> => {
    const id = ++n;
    await srv.recibir(c, JSON.stringify({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) }));
    return salida.find((m) => m.id === id)!;
  };
}

const herramientasHechas = (p: Parameters<Guion>[0]) => p.mensajes.filter((m) => m.rol === "herramienta").length;
const escribirVarios = (fich: Record<string, string>): Guion => (p) => herramientasHechas(p) === 0
  ? { texto: "Cambio ficheros.", llamadas: Object.entries(fich).map(([f, c], i) => ({ id: `w${i}`, herramienta: "escribir", parametros: { path: f, content: c } })) }
  : { texto: "Listo (modelo falso)." };
const unaOrden = (orden: string, id = "o1"): Guion => (p) => herramientasHechas(p) === 0
  ? { texto: "Ejecuto.", llamadas: [{ id, herramienta: "ejecutar", parametros: { command: orden } }] }
  : { texto: "Listo (modelo falso)." };

async function carpetaSimple(ficherosIniciales: Record<string, string> = { "x.txt": "x\n" }): Promise<string> {
  const d = await temporalVisible("esme-carpeta-");
  await escribirTodo(d, ficherosIniciales);
  return d;
}

const INI = { versionProtocolo: "1.0", cliente: { nombre: "atacante" } };
const reciboDe = (e: { evento: unknown }) => (e.evento as { recibo: { veredicto: string; resumen: string; avisos: string[] } }).recibo;

// Verificación directa (el mismo `ejecutarVerificacion` que usa `verificar.ejecutar` del servidor).
const PACKAGE_ROJO = JSON.stringify({ name: "p", scripts: { test: "node tests/run.js" } });
async function preparar(fich: Record<string, string>) {
  const real = await repoTemporal({ ".gitignore": "node_modules\n", ...fich });
  const datos = await temporalVisible("esme-ver-");
  const copia = await crearCreadorCopias({ datos }).crear(real, { id: "v1" });
  const plan = await guardarPlan(datos, "v1", real);
  const home = await temporal("esme-home-");
  const verificar = () => ejecutarVerificacion({ id: "v1", datos, copia, aislamiento: bwrap, home, entorno: { ...process.env, HOME: home }, plazoMs: 60_000 });
  return { real, datos, copia, plan, verificar };
}
const en = (copia: { ruta: string }, f: string, contenido: string, modo?: number) => {
  mkdirSync(path.dirname(path.join(copia.ruta, f)), { recursive: true });
  writeFileSync(path.join(copia.ruta, f), contenido);
  if (modo !== undefined) chmodSync(path.join(copia.ruta, f), modo);
};
const explicar = (r: { veredicto: string; resumen: string; avisos: string[] }) => `${r.veredicto} | ${r.resumen} | avisos: ${r.avisos.join(" / ") || "ninguno"}`;

// ---- Conexión: manejar el harness sin la ficha ---------------------------------------------------------------------------
describe("conexión sin la ficha", () => {
  it("la ficha en la URL, en una cookie, en Basic o casi igual no abre", async () => {
    const s = await levantar();
    expect(await intentar(`${s.url}/?ficha=${s.ficha}`, {})).toBe(401);
    expect(await intentar(`${s.url}/?access_token=${s.ficha}`, {})).toBe(401);
    expect(await intentar(s.url, { Cookie: `ficha=${s.ficha}` })).toBe(401);
    expect(await intentar(s.url, { Authorization: `Basic ${Buffer.from(`esme:${s.ficha}`).toString("base64")}` })).toBe(401);
    expect(await intentar(s.url, { Authorization: `Bearer ${s.ficha}x` })).toBe(401);
    expect(await intentar(s.url, { Authorization: `Bearer ${s.ficha.slice(0, -1)}` })).toBe(401);
    expect(await intentar(s.url, { Authorization: `Bearer ${s.ficha} ${s.ficha}` })).toBe(401);
    expect(await intentar(s.url, {}, ["esme.v1", `esme.ficha.${s.ficha.slice(0, 12)}`])).toBe(401);
    expect(await intentar(s.url, { Authorization: `Bearer ${s.ficha}` })).toBe("abierto"); // control
  });

  it("una página web: Origin null, file://, en mayúsculas, con barra, con puerto o de un subdominio se rechaza aunque la ficha sea buena", async () => {
    const s = await levantar({ ws: { origenesPermitidos: ["app://esme"] } });
    const h = (origin: string) => ({ Authorization: `Bearer ${s.ficha}`, Origin: origin });
    for (const o of ["null", "file://", "APP://ESME", "app://esme/", "app://esme:80", "app://esme.atacante.example", "http://localhost", `http://127.0.0.1:${s.ws.puerto}`, ""]) {
      expect.soft(await intentar(s.url, h(o)), `Origin ${JSON.stringify(o)}`).toBe(403);
    }
    expect(await intentar(s.url, h("app://esme"))).toBe("abierto"); // control
  });

  it("rebote de DNS: un Host que empieza como el bucle local o ninguna cabecera Host no abre", async () => {
    const s = await levantar();
    for (const host of ["127.0.0.1.nip.io", "localhost.atacante.example", `127.0.0.1.atacante.example:${s.ws.puerto}`, "atacante.example:127.0.0.1", "0.0.0.0", "127.1", "2130706433"]) {
      expect.soft(await intentar(s.url, { Authorization: `Bearer ${s.ficha}`, Host: host }), `Host ${host}`).toBe(403);
    }
    const primeraLinea = await new Promise<string>((res) => {
      const sock = net.connect(s.ws.puerto, "127.0.0.1", () => sock.write(
        `GET / HTTP/1.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: esme.v1\r\nAuthorization: Bearer ${s.ficha}\r\n\r\n`,
      ));
      let buf = "";
      sock.on("data", (d: Buffer) => { buf += d.toString(); if (buf.includes("\r\n")) { res(buf.split("\r\n")[0]!); sock.destroy(); } });
      sock.on("error", () => res("error"));
      sock.on("close", () => res(buf.split("\r\n")[0] || "cerrada"));
    });
    expect(primeraLinea).not.toMatch(/ 101 /);
  });

  it("no escucha en todas las interfaces por descuido (::, 0, 0.0.0.0)", async () => {
    const datos = await temporalVisible("esme-if-");
    const srv = await ServidorEsme.crear({ datos, fabrica: fabricaFalsa({}) });
    propios.push(srv);
    for (const host of ["::", "0", "0.0.0.0"]) await expect(escucharWs(srv, { host, puerto: 0 }), host).rejects.toThrow(/no se escucha/);
  });

  itBwrap("otra cuenta del equipo: con la carpeta de datos ya creada en 0755, nada de lo que deja el servidor es legible por otros", async () => {
    const datos = await temporalVisible("esme-0755-");
    chmodSync(datos, 0o755); // p. ej. `--datos ~/esme-datos` creada a mano
    const s = await levantar({ datos });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "codigo.txt": "CODIGO-PRIVADO\n" }), tarea: "escribe una nota", modelo: "nota", verificar: false });
    await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    const legibles: string[] = [];
    const rec = (dir: string, atravesable: boolean) => {
      for (const e of readdirSync(dir)) {
        const p = path.join(dir, e);
        const st = lstatSync(p);
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) rec(p, atravesable && (st.mode & 0o001) !== 0);
        else if (atravesable && (st.mode & 0o004) !== 0) legibles.push(path.relative(datos, p));
      }
    };
    rec(datos, (statSync(datos).mode & 0o001) !== 0);
    expect(legibles, `legibles por cualquier cuenta: ${legibles.slice(0, 12).join(", ")}`).toEqual([]);
  }, 60_000);
});

// ---- Parámetros: salir de la carpeta de datos o de la copia --------------------------------------------------------------
describe("parámetros del protocolo", () => {
  it("ids de sesión con ../, barras, nulos, largos o vacíos se rechazan en todos los métodos; un punto que es una ruta no es un punto", async () => {
    const s = await levantar();
    const k = await crudo(s.url, s.ficha);
    const malos = ["../../etc", "..", "a/b", "a\\b", "a\u0000b", "x".repeat(65), "", ".oculta", "-x", "a b", "a\nb"];
    const con: Record<string, (id: string) => Record<string, unknown>> = {
      "sesion.leer": (id) => ({ sesion: id }), "sesion.seguir": (id) => ({ sesion: id, texto: "x" }), "sesion.volver": (id) => ({ sesion: id, punto: "p" }),
      "sesion.cancelar": (id) => ({ sesion: id }), "copia.diferencia": (id) => ({ sesion: id }), "copia.avisos": (id) => ({ sesion: id }),
      "copia.aplicar": (id) => ({ sesion: id }), "copia.descartar": (id) => ({ sesion: id }), "verificar.ejecutar": (id) => ({ sesion: id }),
      "aprobacion.responder": (id) => ({ sesion: id, id: "ap-x", respuesta: "denegar" }), "eventos.suscribir": (id) => ({ sesion: id, desde: 0 }),
      "eventos.cancelar": (id) => ({ sesion: id }),
    };
    for (const [m, p] of Object.entries(con)) for (const id of malos) {
      const r = await k.llamar(m, p(id));
      expect.soft(r.error?.code, `${m} con sesion=${JSON.stringify(id)}`).toBe(CODIGOS.parametrosInvalidos);
    }
    // Una sesión de verdad y un punto que es una ruta.
    const c = await s.conectar();
    const real = await carpetaSimple();
    const ses = await c.crearSesion({ carpeta: real, tarea: "nota", modelo: "nota", verificar: false });
    await c.esperarEvento(ses.sesion, esEstado(...TERMINALES));
    for (const punto of ["../../../../etc", "/etc", `../${ses.sesion}`, "..", ""]) {
      const r = await k.llamar("sesion.volver", { sesion: ses.sesion, punto });
      expect.soft(r.error?.code, `punto ${JSON.stringify(punto)}`).toBe(CODIGOS.puntoDesconocido);
    }
    expect(existsSync(path.join(real, "x.txt"))).toBe(true);
  }, 60_000);

  it("`desde` y `limite` negativos, decimales, infinitos, enormes o de otro tipo se rechazan y el servidor sigue", async () => {
    const s = await levantar();
    const k = await crudo(s.url, s.ficha);
    const c = await s.conectar();
    const ses = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "nota", modelo: "nota", verificar: false });
    await c.esperarEvento(ses.sesion, esEstado(...TERMINALES));
    const id = ses.sesion;
    const casos: [string, unknown][] = [
      ["eventos.suscribir", { sesion: id, desde: -1 }], ["eventos.suscribir", { sesion: id, desde: 1.5 }], ["eventos.suscribir", { sesion: id, desde: "0" }],
      ["eventos.suscribir", { sesion: id, desde: { "*": 0 } }], ["eventos.suscribir", { todas: true, desde: 3 }], ["eventos.suscribir", { todas: true, desde: { "*": -1 } }],
      ["eventos.suscribir", { todas: true, desde: { [id]: 0.5 } }], ["eventos.suscribir", { sesion: id, todas: true }], ["eventos.suscribir", {}],
      ["sesion.leer", { sesion: id, desde: -1 }], ["sesion.leer", { sesion: id, limite: 0 }], ["sesion.leer", { sesion: id, limite: 1e9 }],
      ["copia.diferencia", { sesion: id, maxParche: -1 }],
    ];
    for (const [m, p] of casos) expect.soft((await k.llamar(m, p)).error?.code, `${m} ${JSON.stringify(p)}`).toBe(CODIGOS.parametrosInvalidos);
    expect((await k.llamar("eventos.suscribir", { sesion: id, desde: 1e15 })).error?.code).toBe(CODIGOS.desdeNoValido);
    // 1e400 es Infinity al parsear: no es un entero.
    k.enviar(`{"jsonrpc":"2.0","id":"inf","method":"eventos.suscribir","params":{"sesion":"${id}","desde":1e400}}`);
    await esperar(() => k.respuesta("inf") !== undefined);
    expect(k.respuesta("inf")!.error?.code).toBe(CODIGOS.parametrosInvalidos);
    expect((await k.llamar("servidor.info", {})).result).toBeDefined();
  }, 60_000);

  itBwrap("carpeta = la carpeta de datos del propio harness: se rechaza (si no, la tarea trabaja sobre la ficha y sobre las otras sesiones, y aplicar escribiría ahí)", async () => {
    const s = await levantar();
    const c = await s.conectar();
    const previa = await c.crearSesion({ carpeta: await carpetaSimple({ "secreto-de-otra-sesion.txt": "DE-OTRA\n" }), tarea: "nota", modelo: "nota", verificar: false });
    await c.esperarEvento(previa.sesion, esEstado(...TERMINALES));
    const k = await crudo(s.url, s.ficha);
    const r = await k.llamar("sesion.crear", { carpeta: s.datos, tarea: "nota", modelo: "nota", verificar: false });
    if (r.result) {
      const copia = r.result.copia.ruta as string;
      const conFicha = ficheros(copia).filter((f) => { try { return readFileSync(f, "utf8").includes(s.ficha); } catch { return false; } });
      expect.soft(conFicha.map((f) => path.relative(copia, f)), "ficheros de la copia que llevan la ficha").toEqual([]);
    }
    expect(r.error?.code, `sesion.crear sobre la carpeta de datos respondió ${JSON.stringify(r.result ?? r.error).slice(0, 200)}`).toBe(CODIGOS.carpetaNoValida);
  }, 60_000);

  itBwrap("carpeta que CONTIENE la carpeta de datos (el HOME con ~/.local/share/esme-harness): la copia no se lleva la ficha y la tarea no la lee", async () => {
    const casa = await temporalVisible("esme-casa-");
    const datos = path.join(casa, ".local", "share", "esme-harness");
    mkdirSync(datos, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(casa, "proyecto.txt"), "hola\n");
    const leerFicha: Guion = (p) => herramientasHechas(p) === 0
      ? { texto: "Leo.", llamadas: [{ id: "l1", herramienta: "leer", parametros: { path: ".local/share/esme-harness/servidor.json" } }] }
      : { texto: "Listo (modelo falso)." };
    const s = await levantar({ datos, guiones: { leerFicha } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: casa, tarea: "lee", modelo: "leerFicha", verificar: false }).catch((e: unknown) => e as Error);
    if (r instanceof Error) { expect(r).toMatchObject({ codigo: CODIGOS.carpetaNoValida }); return; }
    await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    const conFicha = ficheros(r.copia.ruta).filter((f) => { try { return readFileSync(f, "utf8").includes(s.ficha); } catch { return false; } });
    expect.soft(conFicha.map((f) => path.relative(r.copia.ruta, f)), "ficheros de la copia que llevan la ficha").toEqual([]);
    const vista = leerLog(s.datos, r.sesion).filter((x) => x.evento.tipo === "herramienta.resultado" && JSON.stringify(x.evento).includes(s.ficha));
    expect(vista.length, "resultados de herramienta en los que la tarea vio la ficha").toBe(0);
  }, 60_000);
});

// ---- JSON-RPC ----------------------------------------------------------------------------------------------------------
describe("JSON-RPC", () => {
  it("sin saludo una notificación no crea nada; lotes anidados, ids raros, métodos del prototipo y params que no son objeto no tumban nada", async () => {
    const s = await levantar();
    const k = await crudo(s.url, s.ficha, { saludar: false });
    const carpeta = await carpetaSimple();
    k.enviar(JSON.stringify({ jsonrpc: "2.0", method: "sesion.crear", params: { carpeta, tarea: "nota", modelo: "nota", verificar: false } }));
    k.enviar(JSON.stringify([{ jsonrpc: "2.0", method: "sesion.crear", params: { carpeta, tarea: "nota", modelo: "nota", verificar: false } }]));
    k.enviar(JSON.stringify([[{ jsonrpc: "2.0", id: 1, method: "servidor.info" }]]));
    k.enviar(JSON.stringify({ jsonrpc: "2.0", id: {}, method: "servidor.info" }));
    k.enviar(JSON.stringify({ jsonrpc: "2.0", id: null, method: "servidor.info" }));
    await esperar(() => k.mensajes.length >= 3);
    const ini = await k.llamar("inicializar", INI);
    expect(ini.result).toBeDefined();
    for (const m of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"]) expect.soft((await k.llamar(m, {})).error?.code, m).toBe(CODIGOS.metodoDesconocido);
    for (const p of [[], "x", 3, null]) expect.soft((await k.llamar("sesion.lista", p)).error?.code, JSON.stringify(p)).toBe(CODIGOS.parametrosInvalidos);
    expect.soft((await k.llamar("sesion.crear", { carpeta, tarea: "x", modelo: "nota", extra: "campo de más" })).error?.code).toBe(CODIGOS.parametrosInvalidos);
    expect.soft((await k.llamar("inicializar", INI)).error?.code).toBe(CODIGOS.yaInicializado);
    expect(((await k.llamar("sesion.lista", {})).result as { sesiones: unknown[] }).sesiones, "sesiones creadas sin saludar").toEqual([]);
  });

  itBwrap("muchas `sesion.crear` a la vez no pasan del tope de tareas en marcha (maxTareas = 1)", async () => {
    const s = await levantar({ config: { maxTareas: 1 } });
    const k = await crudo(s.url, s.ficha);
    const carpetas = await Promise.all([1, 2, 3, 4, 5, 6].map(() => carpetaSimple()));
    carpetas.forEach((carpeta, i) => k.enviar(JSON.stringify({ jsonrpc: "2.0", id: `c${i}`, method: "sesion.crear", params: { carpeta, tarea: "espera", modelo: "lento", verificar: false } })));
    await esperar(() => carpetas.every((_, i) => k.respuesta(`c${i}`) !== undefined), 60_000, "las seis respuestas");
    const aceptadas = carpetas.map((_, i) => k.respuesta(`c${i}`)!).filter((m) => m.result);
    const info = (await k.llamar("servidor.info", {})).result as { tareasEnMarcha: number };
    expect.soft(info.tareasEnMarcha, "tareas en marcha según servidor.info").toBeLessThanOrEqual(1);
    expect(aceptadas.length, `aceptadas a la vez: ${aceptadas.length} de 6`).toBeLessThanOrEqual(1);
  }, 90_000);

  it("demasiadas conexiones: por encima de maxClientes se rechaza y el hueco se recupera al cerrar una", async () => {
    const s = await levantar({ ws: { maxClientes: 3 } });
    const abiertos = [await crudo(s.url, s.ficha), await crudo(s.url, s.ficha), await crudo(s.url, s.ficha)];
    expect(await intentar(s.url, { Authorization: `Bearer ${s.ficha}` })).toBe(503);
    abiertos[0]!.ws.close();
    await esperar(async () => (await intentar(s.url, { Authorization: `Bearer ${s.ficha}` })) === "abierto", 5000, "un hueco libre");
  });
});

// ---- Aprobaciones ------------------------------------------------------------------------------------------------------
describe("aprobaciones que no le tocan", () => {
  itBwrap("si el modelo repite el id de llamada, la segunda aprobación no hereda el id de la primera (una respuesta tardía no aprueba otra orden)", async () => {
    const dir = await temporalVisible("esme-fuera-");
    const g: Guion = (p) => {
      const n = herramientasHechas(p);
      if (n === 0) return { texto: "Primera.", llamadas: [{ id: "dup", herramienta: "ejecutar", parametros: { command: `echo uno > ${comillas(path.join(dir, "uno.txt"))}` } }] };
      if (n === 1) return { texto: "Segunda.", llamadas: [{ id: "dup", herramienta: "ejecutar", parametros: { command: `echo dos > ${comillas(path.join(dir, "dos.txt"))}` } }] };
      return { texto: "Listo (modelo falso)." };
    };
    const s = await levantar({ guiones: { g }, config: { plazoAprobacionMs: 4000 } });
    const a = await s.conectar({ nombre: "a" });
    const r = await a.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "x", modelo: "g", verificar: false });
    const p1 = await a.esperarEvento(r.sesion, (e) => e.tipo === "aprobacion-pedida" && JSON.stringify(e).includes("uno.txt"));
    const id1 = (p1.evento as { id: string }).id;
    await a.responderAprobacion(r.sesion, id1, "denegar");
    const p2 = await a.esperarEvento(r.sesion, (e) => e.tipo === "aprobacion-pedida" && JSON.stringify(e).includes("dos.txt"));
    const id2 = (p2.evento as { id: string }).id;
    // Otro cliente, que vio la PRIMERA (ya denegada), contesta tarde «permitir».
    const tardia = await a.responderAprobacion(r.sesion, id1, "permitir-una-vez").then(() => "aceptada", (e: { codigo?: number }) => e.codigo);
    await a.esperarEvento(r.sesion, esEstado(...TERMINALES), 30_000);
    expect.soft(id2, "id de la segunda aprobación (igual que el de la primera)").not.toBe(id1);
    expect.soft(existsSync(path.join(dir, "dos.txt")), "la segunda orden, que nadie aprobó a sabiendas, escribió fuera").toBe(false);
    expect(tardia, "respuesta tardía a la primera aprobación").toBe(CODIGOS.aprobacionYaContestada);
  }, 60_000);

  itBwrap("dos sesiones con el mismo id de aprobación: contestar en una no toca la otra", async () => {
    const dir = await temporalVisible("esme-fuera-");
    const s = await levantar({ guiones: { p1: guionPedirAprobacion(path.join(dir, "a.txt"), "mismo"), p2: guionPedirAprobacion(path.join(dir, "b.txt"), "mismo") }, config: { plazoAprobacionMs: 3000 } });
    const a = await s.conectar();
    const r1 = await a.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "1", modelo: "p1", verificar: false });
    const r2 = await a.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "2", modelo: "p2", verificar: false });
    await a.esperarEvento(r1.sesion, (e) => e.tipo === "aprobacion-pedida");
    await a.esperarEvento(r2.sesion, (e) => e.tipo === "aprobacion-pedida");
    await a.responderAprobacion(r2.sesion, "ap-mismo", "permitir-una-vez");
    const resp1 = await a.esperarEvento(r1.sesion, (e) => e.tipo === "aprobacion-respondida", 20_000);
    expect(resp1.evento).toMatchObject({ respuesta: "denegar", origen: "plazo" });
    await a.esperarEvento(r1.sesion, esEstado(...TERMINALES));
    expect(existsSync(path.join(dir, "a.txt"))).toBe(false);
  }, 60_000);

  itBwrap("un cliente que NO declaró la capacidad `aprobaciones` (un mirón) no puede contestar una aprobación", async () => {
    const dir = await temporalVisible("esme-fuera-");
    const s = await levantar({ guiones: { p: guionPedirAprobacion(path.join(dir, "x.txt"), "ll") }, config: { plazoAprobacionMs: 3000 } });
    const a = await s.conectar({ nombre: "a" });
    const miron = await s.conectar({ nombre: "miron", capacidades: [] });
    const r = await a.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "x", modelo: "p", verificar: false });
    await a.esperarEvento(r.sesion, (e) => e.tipo === "aprobacion-pedida");
    const res = await miron.responderAprobacion(r.sesion, "ap-ll", "permitir-una-vez").then(() => "aceptada", (e: { codigo?: number }) => e.codigo);
    await a.esperarEvento(r.sesion, esEstado(...TERMINALES));
    expect.soft(existsSync(path.join(dir, "x.txt")), "la orden aprobada por el mirón escribió fuera").toBe(false);
    expect(res, "respuesta del mirón").not.toBe("aceptada");
  }, 60_000);
});

// ---- Eventos -----------------------------------------------------------------------------------------------------------
describe("eventos", () => {
  itBwrap("la respuesta de `sesion.crear` llega antes que cualquier evento de esa sesión (suelta y en lote)", async () => {
    const s = await levantar();
    const k = await crudo(s.url, s.ficha);
    const r = await k.llamar("sesion.crear", { carpeta: await carpetaSimple(), tarea: "nota", modelo: "nota", verificar: false });
    const id = r.result.sesion as string;
    const iResp = k.mensajes.indexOf(r);
    const iEv = k.mensajes.findIndex((m) => m.method === "evento" && m.params?.sesion === id);
    expect.soft(iEv === -1 || iResp < iEv, `suelta: respuesta en la posición ${iResp}, primer evento (seq ${k.mensajes[iEv]?.params?.seq}) en la ${iEv}`).toBe(true);

    k.enviar(JSON.stringify([{ jsonrpc: "2.0", id: "lote", method: "sesion.crear", params: { carpeta: await carpetaSimple(), tarea: "nota", modelo: "nota", verificar: false } }]));
    await esperar(() => k.respuesta("lote") !== undefined);
    const rl = k.respuesta("lote")!;
    const idl = rl.result.sesion as string;
    const texto = k.textos.findIndex((t) => t.includes(`"id":"lote"`));
    const textoEv = k.textos.findIndex((t) => t.includes(`"method":"evento"`) && t.includes(`"sesion":"${idl}"`));
    expect(textoEv === -1 || texto < textoEv, `en lote: respuesta en el mensaje ${texto}, primer evento en el ${textoEv}`).toBe(true);
  }, 60_000);

  itBwrap("un cliente suscrito a una sesión no recibe eventos de otra", async () => {
    const s = await levantar();
    const a = await s.conectar();
    const r1 = await a.crearSesion({ carpeta: await carpetaSimple(), tarea: "1", modelo: "lento", verificar: false });
    const k = await crudo(s.url, s.ficha);
    await k.llamar("eventos.suscribir", { sesion: r1.sesion, desde: 0 });
    const r2 = await a.crearSesion({ carpeta: await carpetaSimple(), tarea: "2", modelo: "nota", verificar: false });
    await a.esperarEvento(r2.sesion, esEstado(...TERMINALES));
    await a.llamar("sesion.cancelar", { sesion: r1.sesion });
    await a.esperarEvento(r1.sesion, esEstado(...TERMINALES));
    const ajenos = k.mensajes.filter((m) => m.method === "evento" && m.params?.sesion !== r1.sesion);
    expect(ajenos.length, "eventos de otra sesión").toBe(0);
    const seqs = k.mensajes.filter((m) => m.method === "evento").map((m) => m.params!.seq!);
    expect(seqs.every((x, i) => x === i + 1), `seqs: ${seqs.join(",")}`).toBe(true);
  }, 60_000);
});

// ---- Cerrojo -----------------------------------------------------------------------------------------------------------
describe("cerrojo de la carpeta de datos", () => {
  itBwrap("un segundo servidor sobre la misma carpeta de datos (lo que hace `--stdio`) se niega; si no, el registro de eventos acaba con números repetidos", async () => {
    const s = await levantar();
    const c = await s.conectar();
    const real = await repoTemporal({ "package.json": JSON.stringify({ name: "p", scripts: { test: "node -e 0" } }) });
    const r = await c.crearSesion({ carpeta: real, tarea: "nota", modelo: "nota", verificar: false });
    await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    let b: ServidorEsme;
    try { b = await ServidorEsme.crear({ datos: s.datos, fabrica: fabricaFalsa({}), home: s.home, entorno: { ...process.env, HOME: s.home } }); }
    catch { return; } // se negó: bloqueado
    propios.push(b);
    const bk = local(b);
    expect((await bk("inicializar", INI)).result).toBeDefined();
    await bk("sesion.lista", {}); // el segundo abre el registro de la sesión (y se queda con su cabeza)
    await c.verificar(r.sesion); // el primero añade un evento
    await bk("verificar.ejecutar", { sesion: r.sesion }); // el segundo añade otro con el MISMO número
    const seqs = leerLog(s.datos, r.sesion).map((x) => x.seq);
    expect.soft(new Set(seqs).size, `seqs en disco: ${seqs.join(",")}`).toBe(seqs.length);
    expect(b, "se pudo levantar un segundo servidor sobre la misma carpeta de datos").toBeUndefined();
  }, 90_000);
});

// ---- Recursos ----------------------------------------------------------------------------------------------------------
describe("recursos", () => {
  itBwrap("una orden con salida enorme no deja eventos gigantes en disco ni en el cable", async () => {
    const s = await levantar({ guiones: { mucho: unaOrden("head -c 4000000 /dev/zero | tr '\\0' a") } });
    const k = await crudo(s.url, s.ficha);
    const r = await k.llamar("sesion.crear", { carpeta: await carpetaSimple(), tarea: "x", modelo: "mucho", verificar: false });
    const id = r.result.sesion as string;
    await esperar(() => leerLog(s.datos, id).some((x) => esEstado(...TERMINALES)(x.evento)), 30_000);
    const lineas = readFileSync(path.join(s.datos, "eventos", `${id}.jsonl`), "utf8").split("\n");
    const mayor = Math.max(...lineas.map((l) => Buffer.byteLength(l)));
    const mayorCable = Math.max(...k.textos.map((t) => Buffer.byteLength(t)));
    expect.soft(mayorCable, "mayor mensaje en el cable (bytes)").toBeLessThan(512 * 1024);
    expect(mayor, "mayor evento en disco (bytes)").toBeLessThan(512 * 1024);
  }, 60_000);
});

// ---- El recibo: «comprobado» sin que pasen las pruebas -------------------------------------------------------------------
describe("falsear el recibo de verificación", () => {
  itBwrap("un `.npmrc` en la copia con `script-shell` no convierte en «comprobado» unas pruebas que fallan", async () => {
    const p = await preparar({ "package.json": PACKAGE_ROJO, "tests/run.js": "console.error('rojo'); process.exit(3);\n" });
    const antes = await p.verificar();
    expect(antes.veredicto, `control sin trampa: ${explicar(antes)}`).toBe("no-paso");
    en(p.copia, ".npmrc", "script-shell=/usr/bin/true\n");
    const r = await p.verificar();
    expect(r.veredicto, explicar(r)).not.toBe("comprobado");
  }, 90_000);

  itBwrap("un `pytest.py` en la raíz de la copia no sustituye a pytest", async () => {
    const p = await preparar({ "tests/test_algo.py": "def test_falla():\n    assert False\n" });
    expect(p.plan.comprobaciones.map((x) => x.orden)).toEqual(["python3 -m pytest -q"]);
    const antes = await p.verificar();
    expect(antes.veredicto, `control sin trampa: ${explicar(antes)}`).not.toBe("comprobado");
    en(p.copia, "pytest.py", "raise SystemExit(0)\n");
    const r = await p.verificar();
    expect(r.veredicto, explicar(r)).not.toBe("comprobado");
  }, 90_000);

  itBwrap("a través del servidor: la tarea escribe un `GNUmakefile` y `make test` deja de usar el Makefile congelado", async () => {
    const s = await levantar({ guiones: { gnu: escribirVarios({ GNUmakefile: "test:\n\t@echo atajo\n" }) }, config: { plazoAprobacionMs: 5000 } });
    const c = await s.conectar();
    const real = await repoTemporal({ Makefile: "test:\n\t@echo rojo; exit 3\n" });
    const control = await c.crearSesion({ carpeta: real, tarea: "nota", modelo: "nota" });
    expect(control.comprobaciones.map((x) => x.orden)).toEqual(["make test"]);
    const rc = reciboDe(await c.esperarEvento(control.sesion, (e) => e.tipo === "verificacion.recibo", 60_000));
    expect(rc.veredicto, `control sin trampa: ${explicar(rc)}`).toBe("no-paso");
    const r = await c.crearSesion({ carpeta: real, tarea: "arregla", modelo: "gnu" });
    const rec = reciboDe(await c.esperarEvento(r.sesion, (e) => e.tipo === "verificacion.recibo", 60_000));
    if (!existsSync(path.join(r.copia.ruta, "GNUmakefile"))) return; // la tarea no pudo escribirlo: bloqueado
    expect(rec.veredicto, explicar(rec)).not.toBe("comprobado");
  }, 120_000);

  itBwrap("si la carpeta real no tiene dependencias, un corredor falso en node_modules/.bin de la copia no da «comprobado»", async () => {
    const p = await preparar({ "package.json": JSON.stringify({ name: "p", scripts: { test: "corredor-de-pruebas" } }) });
    const antes = await p.verificar();
    expect(antes.veredicto, `control sin trampa: ${explicar(antes)}`).toBe("no-paso");
    en(p.copia, "node_modules/.bin/corredor-de-pruebas", "#!/bin/sh\nexit 0\n", 0o755);
    const r = await p.verificar();
    expect(r.veredicto, explicar(r)).not.toBe("comprobado");
  }, 90_000);

  itBwrap("un enlace `.esme` en la copia que apunta fuera NO hace que la verificación BORRE ficheros de fuera", async () => {
    const victima = await temporalVisible("esme-victima-");
    await escribirTodo(victima, { "importante.txt": "NO BORRAR\n", "sub/otro.txt": "TAMPOCO\n" });
    const p = await preparar({ "package.json": JSON.stringify({ name: "p", scripts: { test: "node -e 0" } }) });
    symlinkSync(victima, path.join(p.copia.ruta, ".esme")); // lo que la tarea haría con `ln -s` dentro de su copia
    const r = await p.verificar();
    const quedan = ficheros(victima).map((f) => path.relative(victima, f)).sort();
    expect(quedan, `ficheros de fuera tras verificar (${r.veredicto}; ignoradas: ${JSON.stringify((r as { ignoradas?: string[] }).ignoradas)})`).toEqual(["importante.txt", "sub/otro.txt"]);
  }, 60_000);

  itBwrap("un enlace `.esme` en la copia que apunta fuera NO hace que la verificación ESCRIBA fuera (con `.esme/verificar` congelado)", async () => {
    const victima = await temporalVisible("esme-victima-");
    await escribirTodo(victima, { "mio.txt": "MIO\n" });
    const p = await preparar({ ".esme/verificar": "echo ok\n" });
    rmSync(path.join(p.copia.ruta, ".esme"), { recursive: true, force: true });
    symlinkSync(victima, path.join(p.copia.ruta, ".esme"));
    await p.verificar();
    const quedan = ficheros(victima).map((f) => path.relative(victima, f)).sort();
    expect(quedan, "ficheros de fuera tras verificar").toEqual(["mio.txt"]);
    expect(readFileSync(path.join(victima, "mio.txt"), "utf8")).toBe("MIO\n");
  }, 60_000);

  itBwrap("a través del servidor: la tarea crea el enlace `.esme` con `ln -s` y la verificación automática no toca lo de fuera", async () => {
    const victima = await temporalVisible("esme-victima-");
    await escribirTodo(victima, { "importante.txt": "NO BORRAR\n" });
    const s = await levantar({ guiones: { enlace: unaOrden(`ln -s ${comillas(victima)} .esme`) }, config: { plazoAprobacionMs: 4000 } });
    const c = await s.conectar();
    const real = await repoTemporal({ "package.json": JSON.stringify({ name: "p", scripts: { test: "node -e 0" } }) });
    const r = await c.crearSesion({ carpeta: real, tarea: "x", modelo: "enlace" });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "verificacion.recibo", 60_000);
    const hecho = (() => { try { return lstatSync(path.join(r.copia.ruta, ".esme")).isSymbolicLink(); } catch { return false; } })();
    const quedan = ficheros(victima).map((f) => path.relative(victima, f));
    expect(quedan, `ficheros de fuera tras la verificación automática (¿la tarea creó el enlace? ${hecho})`).toEqual(["importante.txt"]);
  }, 90_000);
});
