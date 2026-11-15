// (j) un mensaje gigante o un lote enorme se rechaza y el servidor sigue vivo; y los errores del protocolo, uno por uno.
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { CODIGOS, DESCRIPCION_CODIGOS, DivisorLineas } from "../src/protocolo/index.js";
import { ServidorEsme, fabricaFalsa } from "../src/servidor/index.js";
import { guionEscribirNota } from "../src/falsos/index.js";
import { esperar, levantar, type Servidor } from "./ayudas/servidor.js";
import { temporalVisible } from "./ayudas/temporales.js";

type Msg = { id?: number | string | null; result?: unknown; error?: { code: number; message: string; data?: { errores?: string[]; soportadas?: string[]; maxLote?: number; maxMensajeBytes?: number } } };

async function abrir(s: Servidor, saludar = true) {
  const ws = new WebSocket(s.url, ["esme.v1"], { headers: { Authorization: `Bearer ${s.ficha}` } });
  const recibidos: unknown[] = [];
  await new Promise<void>((res, rej) => { ws.on("open", () => res()); ws.on("error", rej); });
  ws.on("message", (d: Buffer) => recibidos.push(JSON.parse(d.toString())));
  const cierre = new Promise<number>((res) => ws.on("close", (c: number) => res(c)));
  const siguiente = async (desde: number) => { await esperar(() => recibidos.length > desde, 10_000, "una respuesta"); return recibidos[desde] as Msg; };
  const enviar = async (texto: string) => { const n = recibidos.length; ws.send(texto); return siguiente(n); };
  const llamar = (method: string, params?: unknown, id: number | string = 1) => enviar(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) }));
  if (saludar) await llamar("inicializar", { versionProtocolo: "1.0", cliente: { nombre: "t" } });
  return { ws, recibidos, enviar, llamar, cierre };
}

describe("(j) tamaño de mensajes y de lotes", () => {
  it("un mensaje por encima del tope se rechaza sin tumbar nada; uno enorme cierra solo esa conexión; el servidor sigue vivo", async () => {
    const s = await levantar({ config: { maxMensajeBytes: 64 * 1024, maxLote: 5 } });
    const x = await abrir(s);
    const gigante = JSON.stringify({ jsonrpc: "2.0", id: 9, method: "servidor.info", params: {}, relleno: "a".repeat(200 * 1024) });
    const r = await x.enviar(gigante);
    expect(r.error).toMatchObject({ code: CODIGOS.mensajeDemasiadoGrande, data: { maxMensajeBytes: 64 * 1024 } });
    expect(r.id).toBeNull();
    expect((await x.llamar("servidor.info", {}, 2)).result).toBeTruthy(); // la misma conexión sigue
    // Muy por encima del límite duro del transporte: el WebSocket se cierra (1009), pero el servidor no.
    x.ws.send("b".repeat(9 * 1024 * 1024));
    expect(await x.cierre).toBe(1009);
    const otra = await s.conectar();
    expect((await otra.servidorInfo()).clientes).toBeGreaterThanOrEqual(1);
  }, 30_000);

  it("un lote demasiado largo se rechaza entero; uno normal se contesta en bloque; uno vacío es inválido", async () => {
    const s = await levantar({ config: { maxLote: 5 } });
    const x = await abrir(s);
    const m = (id: number) => ({ jsonrpc: "2.0", id, method: "servidor.info", params: {} });
    const r = await x.enviar(JSON.stringify(Array.from({ length: 6 }, (_, i) => m(i + 1))));
    expect(r.error).toMatchObject({ code: CODIGOS.loteDemasiadoGrande, data: { maxLote: 5 } });
    const ok = (await x.enviar(JSON.stringify([m(10), m(11), { jsonrpc: "2.0", method: "eventos.cancelar", params: { todas: true } }]))) as unknown as Msg[];
    expect(ok.map((y) => y.id)).toEqual([10, 11]); // la notificación (sin id) no tiene respuesta
    expect((await x.enviar("[]")).error!.code).toBe(CODIGOS.solicitudInvalida);
    expect((await x.llamar("servidor.info", {}, 3)).result).toBeTruthy();
  });

  it("por stdio una línea enorme se descarta SIN guardarla entera y lo siguiente sigue funcionando", async () => {
    const datos = await temporalVisible("esme-stdio-");
    const servidor = await ServidorEsme.crear({ datos, fabrica: fabricaFalsa({ n: guionEscribirNota() }), maxMensajeBytes: 64 * 1024 });
    const entrada = new PassThrough();
    const salida = new PassThrough();
    servidor.conectarStdio(entrada, salida);
    const lineas: Msg[] = [];
    let resto = "";
    salida.on("data", (b: Buffer) => { resto += b.toString(); const p = resto.split("\n"); resto = p.pop()!; for (const l of p) lineas.push(JSON.parse(l)); });
    try {
      entrada.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "inicializar", params: { versionProtocolo: "1.0", cliente: { nombre: "t" } } }) + "\n");
      await esperar(() => lineas.length === 1, 5000, "el saludo");
      // 5 MB en trozos, sin salto de línea hasta el final.
      for (let i = 0; i < 50; i++) entrada.write("x".repeat(100 * 1024));
      entrada.write("\n");
      await esperar(() => lineas.length === 2, 5000, "el rechazo");
      expect(lineas[1]!.error!.code).toBe(CODIGOS.mensajeDemasiadoGrande);
      entrada.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "servidor.info", params: {} }) + "\n");
      await esperar(() => lineas.length === 3, 5000, "la respuesta siguiente");
      expect(lineas[2]!.id).toBe(2);
      expect(lineas).toHaveLength(3); // el rechazo salió UNA vez, no una por trozo
    } finally { await servidor.cerrar(); }
  });

  it("el divisor de líneas: exacto en el tope, descarta la que lo pasa, ignora vacías y junta trozos", () => {
    const got: string[] = []; let excedidas = 0;
    const d = new DivisorLineas(10, (l) => got.push(l), () => excedidas++);
    d.push("1234567890\n"); // exactamente 10: pasa
    d.push("12345678901\n"); // 11: no
    d.push("\n\n  \n");
    d.push("ab"); d.push("cd\nef"); d.push("gh\n");
    d.push(Buffer.from("é".repeat(6) + "\n")); // 12 bytes en UTF-8: no
    expect(got).toEqual(["1234567890", "abcd", "efgh"]);
    expect(excedidas).toBe(2);
  });
});

describe("los errores del protocolo", () => {
  it("cada situación da su código", async () => {
    const s = await levantar();
    const x = await abrir(s, false);
    expect((await x.enviar("{ no es json")).error!.code).toBe(CODIGOS.jsonInvalido);
    expect((await x.enviar(JSON.stringify({ id: 1, method: "x" }))).error!.code).toBe(CODIGOS.solicitudInvalida);
    expect((await x.enviar(JSON.stringify({ jsonrpc: "2.0", id: [1], method: "x" }))).error!.code).toBe(CODIGOS.solicitudInvalida);
    expect((await x.llamar("servidor.info", {})).error!.code).toBe(CODIGOS.noInicializado);
    expect((await x.llamar("inventado", {})).error!.code).toBe(CODIGOS.metodoDesconocido);
    const v = await x.llamar("inicializar", { versionProtocolo: "2.0", cliente: { nombre: "t" } });
    expect(v.error).toMatchObject({ code: CODIGOS.versionIncompatible, data: { soportadas: ["1.0"] } });
    expect((await x.llamar("inicializar", { versionProtocolo: "abc", cliente: { nombre: "t" } })).error!.code).toBe(CODIGOS.versionIncompatible);
    expect((await x.llamar("inicializar", { versionProtocolo: "1.7", cliente: { nombre: "t" } })).result).toBeTruthy(); // la menor puede diferir
    expect((await x.llamar("inicializar", { versionProtocolo: "1.0", cliente: { nombre: "t" } })).error!.code).toBe(CODIGOS.yaInicializado);
    const p = await x.llamar("sesion.crear", { carpeta: 5, extra: true });
    expect(p.error!.code).toBe(CODIGOS.parametrosInvalidos);
    expect(p.error!.data!.errores!.length).toBeGreaterThan(0);
    expect((await x.llamar("sesion.leer", ["no", "objeto"])).error!.code).toBe(CODIGOS.parametrosInvalidos);
    expect((await x.llamar("sesion.leer", { sesion: "../../etc/passwd" })).error!.code).toBe(CODIGOS.parametrosInvalidos); // el id de sesión no sale de su carpeta
    expect((await x.llamar("sesion.leer", { sesion: "no-hay" })).error!.code).toBe(CODIGOS.sesionNoExiste);
    expect((await x.llamar("sesion.crear", { carpeta: "/no/existe/esta", tarea: "x" })).error!.code).toBe(CODIGOS.carpetaNoValida);
    expect((await x.llamar("sesion.crear", { carpeta: "/tmp", tarea: "x", modelo: "no-existe" })).error!.code).toBe(CODIGOS.modeloNoDisponible);
    expect((await x.llamar("sesion.crear", { carpeta: "/tmp", tarea: "x", modo: "completo" })).error!.code).toBe(CODIGOS.modoNoPermitido);
    expect((await x.llamar("eventos.suscribir", {})).error!.code).toBe(CODIGOS.parametrosInvalidos);
    expect((await x.llamar("eventos.suscribir", { sesion: "a", todas: true })).error!.code).toBe(CODIGOS.parametrosInvalidos);
    expect((await x.llamar("verificar.ejecutar", { sesion: "no-hay" })).error!.code).toBe(CODIGOS.sesionNoExiste);
  });

  it("todos los códigos están documentados y son distintos", () => {
    const valores = Object.values(CODIGOS);
    expect(new Set(valores).size).toBe(valores.length);
    for (const k of Object.keys(CODIGOS)) expect(DESCRIPCION_CODIGOS[k as keyof typeof CODIGOS], k).toMatch(/\S{3}/);
    for (const v of valores.filter((n) => n <= -32000 && n >= -32099)) expect(v).toBeLessThan(-32000);
  });
});
