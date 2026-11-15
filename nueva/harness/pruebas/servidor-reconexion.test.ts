// (e) cortar la conexión a mitad de tarea y volver con `desde`: llegan exactamente los eventos perdidos, sin duplicados ni huecos,
// y se sigue en vivo. Los reenvíos se miran con un cliente CRUDO (sin las defensas del cliente) para que un hueco o un duplicado del
// servidor no pase desapercibido.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { CODIGOS } from "../src/protocolo/index.js";
import type { Guion } from "../src/falsos/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { TERMINALES, dormir, esEstado, esperar, guionPausa, leerLog, levantar, type Servidor } from "./ayudas/servidor.js";
import { repoTemporal, temporalVisible } from "./ayudas/temporales.js";

type Msg = { id?: number; result?: { reenviados: number; cabeza: Record<string, number> }; error?: { code: number; data?: { cabeza?: number } }; method?: string; params?: { sesion: string; seq: number; evento: { tipo: string; estado?: string } } };

/** Cliente sin defensas: guarda cada mensaje tal cual llega. */
async function crudo(s: Servidor) {
  const ws = new WebSocket(s.url, ["esme.v1"], { headers: { Authorization: `Bearer ${s.ficha}` } });
  const mensajes: Msg[] = [];
  await new Promise<void>((res, rej) => { ws.on("open", () => res()); ws.on("error", rej); });
  ws.on("message", (d: Buffer) => mensajes.push(JSON.parse(d.toString())));
  let n = 0;
  const llamar = async (method: string, params: unknown): Promise<Msg> => {
    const id = ++n;
    ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    await esperar(() => mensajes.some((m) => m.id === id), 10_000, `respuesta a ${method}`);
    return mensajes.find((m) => m.id === id)!;
  };
  await llamar("inicializar", { versionProtocolo: "1.0", cliente: { nombre: "crudo" } });
  const eventos = (sesion?: string) => mensajes.filter((m) => m.method === "evento" && (!sesion || m.params!.sesion === sesion)).map((m) => m.params!);
  return { ws, mensajes, llamar, eventos, cerrar: () => ws.close() };
}

/** Un paso con `n` llamadas a `escribir` a la vez: muchos eventos seguidos. */
const guionRafaga = (n: number): Guion => (p) => {
  if (p.mensajes.filter((m) => m.rol === "herramienta").length === 0) {
    return { texto: "ráfaga", llamadas: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, herramienta: "escribir", parametros: { path: `f${i}.txt`, content: `${i}\n` } })) };
  }
  return { texto: "listo" };
};

describe("(e) reconexión con `desde`", () => {
  itBwrap("el cliente se cae a mitad de tarea, vuelve solo y recibe exactamente lo perdido, y sigue en vivo", async () => {
    const dirGo = await temporalVisible("esme-go-");
    const go = path.join(dirGo, "go");
    const s = await levantar({ guiones: { p: guionPausa(go, "ESME-RECON") } });
    const c = await s.conectar({ esperaInicialMs: 1500, esperaMaxMs: 1500 });
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "espera", modelo: "p", verificar: false });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "herramienta.llamada");
    const antes = c.ultimoSeq(r.sesion);
    c.cortarConexion();
    writeFileSync(go, ""); // la tarea sigue y emite eventos mientras el cliente está desconectado
    await esperar(() => leerLog(s.datos, r.sesion).some((x) => esEstado("terminada")(x.evento)), 15_000, "que la tarea acabe sin cliente");
    expect(c.reconexiones).toBe(0); // todavía sin volver: lo perdido está solo en el servidor
    expect(leerLog(s.datos, r.sesion).length).toBeGreaterThan(antes + 3);

    const vistos: number[] = [];
    for await (const e of c.eventos({ sesion: r.sesion })) { vistos.push(e.seq); if (esEstado("terminada")(e.evento)) break; }
    expect(c.reconexiones).toBe(1);
    const enDisco = leerLog(s.datos, r.sesion).map((x) => x.seq);
    expect(vistos).toEqual(enDisco.slice(0, vistos.length)); // exactamente, en orden, sin duplicados ni huecos
    expect(vistos.at(-1)).toBe(enDisco.at(-1)); // terminada es lo último
    expect(vistos.every((x, i) => x === i + 1)).toBe(true);

    // Sigue en vivo tras la reconexión: otra instrucción, y sus eventos continúan la numeración.
    await c.seguir({ sesion: r.sesion, texto: "otra", verificar: false });
    const nuevos: number[] = [];
    for await (const e of c.eventos({ sesion: r.sesion, desdeInicio: true })) { if (e.seq > vistos.at(-1)!) nuevos.push(e.seq); if (e.seq > vistos.at(-1)! && esEstado("terminada")(e.evento)) break; }
    expect(nuevos[0]).toBe(vistos.at(-1)! + 1);
    expect(nuevos.every((x, i) => x === nuevos[0]! + i)).toBe(true);
  }, 60_000);

  it("el servidor reenvía EXACTAMENTE lo posterior a `desde`; desde la cabeza no reenvía nada; un `desde` del futuro se rechaza", async () => {
    const s = await levantar();
    const a = await s.conectar();
    const r = await a.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "nota", verificar: false });
    await a.esperarEvento(r.sesion, esEstado("terminada"));
    const total = leerLog(s.datos, r.sesion).length;
    expect(total).toBeGreaterThan(8);
    for (const desde of [0, 1, 5, total - 1, total]) {
      const x = await crudo(s);
      const resp = await x.llamar("eventos.suscribir", { sesion: r.sesion, desde });
      expect(resp.result!.reenviados).toBe(total - desde);
      expect(resp.result!.cabeza[r.sesion]).toBe(total);
      expect(x.eventos(r.sesion).map((e) => e.seq)).toEqual(Array.from({ length: total - desde }, (_, i) => desde + 1 + i));
      x.cerrar();
    }
    const y = await crudo(s);
    const futuro = await y.llamar("eventos.suscribir", { sesion: r.sesion, desde: total + 3 });
    expect(futuro.error).toMatchObject({ code: CODIGOS.desdeNoValido, data: { cabeza: total } });
    expect((await y.llamar("eventos.suscribir", { sesion: "no-hay", desde: 0 })).error!.code).toBe(CODIGOS.sesionNoExiste);
    // `todas`: lo que no se nombra va en vivo (`*` lo cambia).
    const z = await crudo(s);
    const t1 = await z.llamar("eventos.suscribir", { todas: true, desde: { [r.sesion]: total - 2 } });
    expect(t1.result!.reenviados).toBe(2);
    const t2 = await z.llamar("eventos.suscribir", { todas: true, desde: { "*": 0 } });
    expect(t2.result!.reenviados).toBe(total);
    y.cerrar(); z.cerrar();
  }, 30_000);

  itBwrap("suscribirse «desde 0» mientras la tarea emite sin parar no deja huecos ni duplicados (reenvío y vivo, sin nada en medio)", async () => {
    const s = await levantar({ guiones: { rafaga: guionRafaga(120) } });
    const a = await s.conectar();
    const r = await a.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "ráfaga", modelo: "rafaga", verificar: false });
    const crudos = [];
    for (let i = 0; i < 6; i++) { crudos.push(await crudo(s)); }
    const reenviados = await Promise.all(crudos.map(async (x, i) => { await dormir(i * 12); return (await x.llamar("eventos.suscribir", { sesion: r.sesion, desde: 0 })).result!.reenviados; }));
    await a.esperarEvento(r.sesion, esEstado(...TERMINALES));
    await dormir(300);
    const total = leerLog(s.datos, r.sesion).length;
    expect(total).toBeGreaterThan(300);
    // Alguna suscripción cayó A MEDIAS de la tarea: parte reenviada y parte en vivo.
    expect(reenviados.some((n) => n > 0 && n < total)).toBe(true);
    for (const x of crudos) {
      const seqs = x.eventos(r.sesion).map((e) => e.seq);
      expect(seqs).toEqual(Array.from({ length: total }, (_, i) => i + 1));
      x.cerrar();
    }
  }, 60_000);
});
