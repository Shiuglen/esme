// Ataques al canal desde la red: mensajes repetidos, reordenados, manipulados y cortados; saludos repetidos; basura; lentitud.
// El atacante es un espía entre el teléfono y el puente que toca las tramas (o un teléfono crudo que habla mal).
import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { aBase64, deBase64 } from "../src/bytes.js";
import { emparejar, type ClienteMovil } from "../src/cliente-movil.js";
import { construirQr, leerQr } from "../src/contenido-qr.js";
import { alAcabar, crearSocketWs, dormir, esperar, levantarEspia, levantarPuente, telefonoCrudo, temporal, carpetaDeProyecto } from "./ayudas/ayudas.js";
import type { Puente } from "../src/puente.js";

const dir = (p: Puente) => `${p.host}:${p.puerto}`;

async function conEspia(opts: { harnessDatos?: string } = {}) {
  const lineas: string[] = [];
  const puente = await levantarPuente({ registrar: (l) => lineas.push(l), ...opts });
  const espia = await levantarEspia(dir(puente));
  const qr = leerQr(puente.nuevoCodigoQr().texto);
  const r = await emparejar(construirQr({ ...qr, a: [espia.direccion] }), { nombre: "Víctima", crearSocket: crearSocketWs, esperaInicialMs: 20, esperaMaxMs: 50 });
  alAcabar(() => r.cliente.cerrar());
  return { puente, espia, ...r, lineas };
}

/** Una llamada que el puente tendría que contestar: sesion.lista (no necesita harness: si no hay, contesta un error, pero contesta). */
async function pedirLista(c: ClienteMovil): Promise<"contesto" | "perdida"> {
  try { await c.lista(); return "contesto"; } catch (e) { return (e as { codigo?: unknown }).codigo === "conexion-perdida" ? "perdida" : "contesto"; }
}

describe("hacia el puente", () => {
  it("una trama repetida corta la conexión: la repetida no se ejecuta, y el teléfono reconecta con claves nuevas", async () => {
    const { espia, cliente, lineas, puente } = await conEspia();
    const carpeta = carpetaDeProyecto();
    puente.almacen.permitirCarpeta(carpeta);
    expect(await pedirLista(cliente)).toBe("contesto"); // trama #1 del teléfono: normal
    espia.gancho = (dir, t) => (dir === "alPuente" ? [t, t] : [t]); // todo lo que va al puente, duplicado
    const antes = cliente.reconexiones;
    // el harness no está: sesion.crear daría error de harness; lo que importa es que NO se procese dos veces y que el canal se corte
    const r = await cliente.llamar("sesion.lista").then(() => "ok", (e: Error) => e.name);
    expect(["ok", "ErrorCliente", "ErrorPuente"]).toContain(r);
    await esperar(() => lineas.some((l) => l.includes("mensaje que no descifra")), 5000, "que el puente detecte la repetición");
    espia.gancho = undefined;
    await esperar(() => cliente.reconexiones > antes, 8000, "la reconexión");
    expect(await pedirLista(cliente)).toBe("contesto"); // y el canal nuevo funciona
  });

  it("dos tramas intercambiadas de orden cortan la conexión (y no se ejecuta ninguna fuera de orden)", async () => {
    const { espia, cliente, lineas } = await conEspia();
    let retenida: string | undefined;
    let n = 0;
    espia.gancho = (d, t) => {
      if (d !== "alPuente") return [t];
      n++;
      if (n === 1) { retenida = t; return []; } // se retiene la primera…
      if (n === 2 && retenida) { const x = retenida; retenida = undefined; return [t, x]; } // …y llega después de la segunda
      return [t];
    };
    const [a, b] = await Promise.allSettled([cliente.lista(), cliente.lista()]);
    expect([a.status, b.status]).toEqual(["rejected", "rejected"]); // ninguna contestada
    expect(lineas.some((l) => l.includes("mensaje que no descifra"))).toBe(true);
  });

  it("una trama manipulada (un solo carácter) corta la conexión", async () => {
    const { espia, cliente, lineas } = await conEspia();
    expect(await pedirLista(cliente)).toBe("contesto");
    espia.gancho = (d, t) => {
      if (d !== "alPuente" || t.startsWith("{")) return [t];
      const b = deBase64(t); b[b.length - 1] = b[b.length - 1]! ^ 1;
      return [aBase64(b)];
    };
    expect(await pedirLista(cliente)).toBe("perdida");
    expect(lineas.some((l) => l.includes("mensaje que no descifra"))).toBe(true);
  });

  it("una trama cortada o basura corta la conexión", async () => {
    for (const [nombre, cambio] of [["cortada", (t: string) => t.slice(0, 20)], ["basura", () => "@@@ no es nada @@@"], ["vacía", () => ""]] as const) {
      const { espia, cliente, lineas } = await conEspia();
      espia.gancho = (d, t) => (d === "alPuente" && !t.startsWith("{") ? [cambio(t)] : [t]);
      expect(await pedirLista(cliente), nombre).toBe("perdida");
      expect(lineas.some((l) => l.includes("mensaje que no descifra")), nombre).toBe(true);
    }
  });

  it("repetir un saludo grabado no da claves ni sirve para mandar tramas viejas", async () => {
    const { espia, puente, cliente } = await conEspia();
    expect(await pedirLista(cliente)).toBe("contesto");
    await cliente.cerrar();
    const saludo = espia.tramas.filter((t) => t.dir === "alPuente").map((t) => t.texto);
    const hola = saludo.find((t) => t.startsWith("{"))!; // el saludo del EMPAREJAMIENTO (lleva la prueba del código)
    const trama = saludo.find((t) => !t.startsWith("{"))!; // una trama cifrada vieja de la sesión anterior
    // 1) el saludo de emparejar, repetido: el código ya se gastó
    const a = await abrirCrudo(dir(puente));
    a.send(hola);
    const ra = await a.siguiente();
    expect(ra).not.toBeUndefined(); // contesta cifrado (no revela nada); el atacante no puede abrirlo
    expect(await a.cierre).toBe(4401);
    expect(puente.almacen.telefonos()).toHaveLength(1); // no se registró nadie más
    // 2) una trama cifrada vieja, sin saludo: no vale como saludo
    const b = await abrirCrudo(dir(puente));
    b.send(trama);
    expect(await b.cierre).toBe(4401);
  });

  it("basura en el primer mensaje, un segundo saludo, tramas binarias o enormes: se corta, y el puente sigue vivo", async () => {
    const { puente, cliente } = await conEspia();
    for (const primero of ["", "hola", "[]", "{}", '{"t":"hola"}', '{"t":"hola","v":1,"ep":"AAAA","c":"AAAA"}', '{"t":"hola","v":1,"ep":"no","c":"no"}', "x".repeat(300_000)]) {
      const w = await abrirCrudo(dir(puente));
      w.send(primero);
      expect(await w.cierre, primero.slice(0, 30)).toBe(4401);
    }
    const bin = await abrirCrudo(dir(puente));
    bin.ws.send(Buffer.from([1, 2, 3]));
    expect(await bin.cierre).toBe(1003);
    const enorme = await abrirCrudo(dir(puente));
    enorme.send("y".repeat(3 * 1024 * 1024));
    expect([1009, 1006]).toContain(await enorme.cierre);
    expect(await pedirLista(cliente)).toBe("contesto"); // el teléfono de verdad sigue funcionando
  });

  it("un saludo que no llega a tiempo se corta", async () => {
    const puente = await levantarPuente({ plazoSaludoMs: 300 });
    const w = await abrirCrudo(dir(puente));
    expect(await w.cierre).toBe(4408);
  });

  it("no se admiten más conexiones sin saludar que el tope (8): el puente no se llena de conexiones mudas", async () => {
    const puente = await levantarPuente({ plazoSaludoMs: 60_000 });
    const mudas = [];
    for (let i = 0; i < 8; i++) mudas.push(await abrirCrudo(dir(puente)));
    const rechazada = await new Promise<string>((resolve) => { const w = new WebSocket(`ws://${dir(puente)}/`, ["esme-movil.v1"]); w.on("open", () => resolve("abrió")); w.on("error", () => resolve("rechazada")); w.on("unexpected-response", () => resolve("rechazada")); });
    expect(rechazada).toBe("rechazada");
    for (const m of mudas) m.ws.terminate();
    await dormir(100);
  });
});

describe("hacia el teléfono", () => {
  it("una trama repetida, reordenada o manipulada que llega al teléfono rompe el canal y no se entrega nada dos veces", async () => {
    const { espia, cliente, puente } = await conEspia();
    const carpeta = carpetaDeProyecto();
    puente.almacen.permitirCarpeta(carpeta);
    for (const [nombre, f] of [
      ["repetida", (t: string) => (t.startsWith("{") ? [t] : [t, t])],
      ["manipulada", (t: string) => { if (t.startsWith("{")) return [t]; const b = deBase64(t); b[0] = b[0]! ^ 1; return [aBase64(b)]; }],
      ["basura", (t: string) => (t.startsWith("{") ? [t] : ["###"])],
    ] as const) {
      const antes = cliente.reconexiones;
      espia.gancho = (d, t) => (d === "alTelefono" ? [...f(t)] : [t]);
      const r = await pedirLista(cliente);
      espia.gancho = undefined;
      expect(r === "contesto" || r === "perdida", nombre).toBe(true);
      await esperar(() => cliente.reconexiones > antes, 8000, `reconexión tras la trama ${nombre}`);
      expect(await pedirLista(cliente), nombre).toBe("contesto");
    }
  });
});

/** Un WebSocket crudo al puente, para hablarle mal a propósito. */
async function abrirCrudo(direccion: string) {
  const ws = new WebSocket(`ws://${direccion}/`, ["esme-movil.v1"], { maxPayload: 64 * 1024 * 1024 });
  const mensajes: string[] = [];
  const esperas: ((t: string) => void)[] = [];
  ws.on("message", (d: Buffer) => { const t = d.toString("utf8"); const e = esperas.shift(); if (e) e(t); else mensajes.push(t); });
  const cierre = new Promise<number>((r) => ws.on("close", (c: number) => r(c)));
  ws.on("error", () => undefined);
  await new Promise<void>((resolve, reject) => { ws.on("open", () => resolve()); ws.on("error", (e: Error) => reject(e)); });
  alAcabar(() => ws.terminate());
  return {
    ws, cierre,
    send: (t: string) => ws.send(t),
    siguiente: () => new Promise<string | undefined>((r) => { const m = mensajes.shift(); if (m !== undefined) r(m); else { esperas.push(r as (t: string) => void); setTimeout(() => r(undefined), 3000).unref(); } }),
  };
}
void temporal; void telefonoCrudo;
