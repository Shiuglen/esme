// (a) una tarea entera por stdio y otra por WebSocket; (f) dos tareas a la vez; (g) dos clientes y aprobaciones; (i) cancelar y cerrar.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { conectar, ErrorCliente } from "../src/cliente/index.js";
import { CODIGOS, ErrorProtocolo } from "../src/protocolo/index.js";
import { ServidorEsme, fabricaFalsa } from "../src/servidor/index.js";
import { itBwrap, procesosConMarca } from "./ayudas/aislamiento.js";
import { TERMINALES, dormir, esEstado, esperar, guionPausa, guionPedirAprobacion, leerLog, levantar } from "./ayudas/servidor.js";
import { repoTemporal, temporalVisible } from "./ayudas/temporales.js";
import { guionEscribirNota } from "../src/falsos/index.js";

const seqsSinHuecos = (seqs: number[]) => seqs.every((s, i) => s === i + 1);

describe("una tarea entera, por los dos transportes", () => {
  itBwrap("por WebSocket: crear, eventos en vivo, aprobación contestada por el cliente, diferencia y aplicar", async () => {
    const s = await levantar();
    const cli = await s.conectar();
    const real = await repoTemporal({ "LEEME.md": "# hola\n" });

    // Tarea 1: escribe una nota en la copia. Se ve la diferencia y se aplica.
    const r1 = await cli.crearSesion({ carpeta: real, tarea: "escribe una nota", modelo: "nota", verificar: false });
    expect(r1.sesion).toMatch(/^[a-f0-9]{8}$/);
    const vistos: number[] = [];
    for await (const e of cli.eventos({ sesion: r1.sesion })) { vistos.push(e.seq); if (esEstado("terminada")(e.evento)) break; }
    expect(seqsSinHuecos(vistos)).toBe(true);
    expect(vistos.length).toBeGreaterThan(8);
    const dif = await cli.diferencia(r1.sesion);
    expect(dif.archivos).toEqual([{ ruta: "NOTA-ESME.md", tipo: "anadido" }]);
    expect(dif.parche).toContain("+Tarea: escribe una nota");
    expect(existsSync(path.join(real, "NOTA-ESME.md"))).toBe(false); // la carpeta real no se toca hasta aplicar
    const ap = await cli.aplicar(r1.sesion);
    expect(ap.aplicados.map((d) => d.ruta)).toEqual(["NOTA-ESME.md"]);
    expect(readFileSync(path.join(real, "NOTA-ESME.md"), "utf8")).toBe("Tarea: escribe una nota\n");
    await expect(cli.diferencia(r1.sesion)).rejects.toMatchObject({ codigo: CODIGOS.sesionSinCopia });

    // Tarea 2: pide salir de la copia; el cliente contesta la aprobación.
    const r2 = await cli.crearSesion({ carpeta: real, tarea: "sal", modelo: "fuera", verificar: false });
    const pedida = await cli.esperarEvento(r2.sesion, (e) => e.tipo === "aprobacion-pedida");
    expect(pedida.evento.tipo === "aprobacion-pedida" && pedida.evento.orden).toContain("echo escapado >");
    const id = (pedida.evento as { id: string }).id;
    expect(await cli.responderAprobacion(r2.sesion, id, "permitir-una-vez")).toEqual({ ok: true });
    const resp = await cli.esperarEvento(r2.sesion, (e) => e.tipo === "aprobacion-respondida");
    expect(resp.evento).toMatchObject({ respuesta: "permitir-una-vez", origen: "persona" });
    await cli.esperarEvento(r2.sesion, esEstado(...TERMINALES));
    expect(existsSync(path.join(s.datos, "FUERA-DE-LA-COPIA.txt"))).toBe(true); // se permitió: salió
    const seqs = leerLog(s.datos, r2.sesion).map((x) => x.seq);
    expect(seqsSinHuecos(seqs)).toBe(true);
  }, 60_000);

  it("por stdio: la misma tarea, un mensaje por línea", async () => {
    const datos = await temporalVisible("esme-stdio-");
    const servidor = await ServidorEsme.crear({ datos, fabrica: fabricaFalsa({ nota: guionEscribirNota() }), modeloPorDefecto: "nota", verificarAlFinal: false });
    const aServidor = new PassThrough();
    const deServidor = new PassThrough();
    servidor.conectarStdio(aServidor, deServidor);
    const proc = { stdin: aServidor, stdout: deServidor, on: () => proc, kill: () => true } as never;
    const cli = await conectar({ stdio: proc, capacidades: ["aprobaciones"] });
    try {
      expect(cli.info.servidor.nombre).toBe("esme-servidor");
      const real = await repoTemporal({ "LEEME.md": "# hola\n" });
      const r = await cli.crearSesion({ carpeta: real, tarea: "nota por stdio" });
      const ev = await cli.esperarEvento(r.sesion, esEstado("terminada"));
      expect(ev.seq).toBeGreaterThan(8);
      expect((await cli.diferencia(r.sesion)).archivos.map((d) => d.ruta)).toEqual(["NOTA-ESME.md"]);
      await cli.aplicar(r.sesion);
      expect(readFileSync(path.join(real, "NOTA-ESME.md"), "utf8")).toContain("nota por stdio");
    } finally { await cli.cerrar(); await servidor.cerrar(); }
  }, 30_000);
});

describe("varias tareas a la vez", () => {
  itBwrap("dos tareas, cada una en su copia, no se pisan", async () => {
    const dirGo = await temporalVisible("esme-go-");
    const goA = path.join(dirGo, "a"); const goB = path.join(dirGo, "b");
    const s2 = await levantar({ guiones: { a: guionPausa(goA, "ESME-A", "A.txt"), b: guionPausa(goB, "ESME-B", "B.txt") } });
    const c = await s2.conectar();
    const realA = await repoTemporal({ "x.txt": "A\n" });
    const realB = await repoTemporal({ "x.txt": "B\n" });
    const ra = await c.crearSesion({ carpeta: realA, tarea: "tarea A", modelo: "a", verificar: false });
    const rb = await c.crearSesion({ carpeta: realB, tarea: "tarea B", modelo: "b", verificar: false });
    expect(ra.sesion).not.toBe(rb.sesion);
    expect(ra.copia.ruta).not.toBe(rb.copia.ruta);
    await esperar(async () => (await c.servidorInfo()).tareasEnMarcha === 2, 15_000, "las dos tareas en marcha");
    await esperar(() => procesosConMarca("ESME-A").length > 0 && procesosConMarca("ESME-B").length > 0, 15_000, "las dos órdenes vivas a la vez");
    // La B acaba antes que la A: no se esperan en fila.
    await (await import("node:fs/promises")).writeFile(goB, "");
    await c.esperarEvento(rb.sesion, esEstado("terminada"));
    expect((await c.lista()).sesiones.find((x) => x.id === ra.sesion)?.estado).toBe("en-marcha");
    await (await import("node:fs/promises")).writeFile(goA, "");
    await c.esperarEvento(ra.sesion, esEstado("terminada"));
    expect((await c.diferencia(ra.sesion)).archivos.map((d) => d.ruta)).toEqual(["A.txt"]);
    expect((await c.diferencia(rb.sesion)).archivos.map((d) => d.ruta)).toEqual(["B.txt"]);
    expect(existsSync(path.join(realA, "B.txt")) || existsSync(path.join(realB, "A.txt"))).toBe(false);
    for (const id of [ra.sesion, rb.sesion]) {
      const log = leerLog(s2.datos, id);
      expect(seqsSinHuecos(log.map((x) => x.seq))).toBe(true);
      expect(log.every((x) => x.evento.sesion === id)).toBe(true);
    }
  }, 60_000);
});

describe("dos clientes y las aprobaciones", () => {
  itBwrap("la primera respuesta gana; la segunda, un id inventado, el de otra sesión y una respuesta no ofrecida se rechazan", async () => {
    const dir = await temporalVisible("esme-apr-");
    const s = await levantar({ guiones: { p1: guionPedirAprobacion(path.join(dir, "uno.txt"), "llamada-uno"), p2: guionPedirAprobacion(path.join(dir, "dos.txt"), "llamada-dos") } });
    const a = await s.conectar({ nombre: "a" });
    const b = await s.conectar({ nombre: "b" });
    const real = await repoTemporal({ "x.txt": "x\n" });
    const r1 = await a.crearSesion({ carpeta: real, tarea: "uno", modelo: "p1", verificar: false });
    await b.suscribir(r1.sesion, 0); // B mira la misma sesión desde el principio
    const pedidaA = await a.esperarEvento(r1.sesion, (e) => e.tipo === "aprobacion-pedida");
    await b.esperarEvento(r1.sesion, (e) => e.tipo === "aprobacion-pedida");
    const id = (pedidaA.evento as { id: string }).id;
    expect(id).toBe("ap-llamada-uno");

    // Una respuesta que no se ofreció no consume la aprobación.
    await expect(a.responderAprobacion(r1.sesion, id, "permitir-prefijo")).rejects.toMatchObject({ codigo: CODIGOS.respuestaNoOfrecida });
    // Un id inventado.
    await expect(a.responderAprobacion(r1.sesion, "ap-inventada", "denegar")).rejects.toMatchObject({ codigo: CODIGOS.aprobacionDesconocida });
    // El id de la aprobación de OTRA sesión.
    const r2 = await a.crearSesion({ carpeta: real, tarea: "dos", modelo: "p2", verificar: false });
    await a.esperarEvento(r2.sesion, (e) => e.tipo === "aprobacion-pedida");
    await expect(a.responderAprobacion(r2.sesion, id, "permitir-una-vez")).rejects.toMatchObject({ codigo: CODIGOS.aprobacionDeOtraSesion });

    // Las dos a la vez: gana una sola.
    const res = await Promise.allSettled([a.responderAprobacion(r1.sesion, id, "permitir-una-vez"), b.responderAprobacion(r1.sesion, id, "denegar")]);
    const ok = res.filter((r) => r.status === "fulfilled");
    const mal = res.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(mal).toHaveLength(1);
    expect((mal[0]!.reason as ErrorProtocolo).codigo).toBe(CODIGOS.aprobacionYaContestada);
    const ganadora = res[0]!.status === "fulfilled" ? "permitir-una-vez" : "denegar";
    // Los dos clientes reciben el evento de que ya se contestó, con la respuesta que ganó.
    for (const c of [a, b]) {
      const ev = await c.esperarEvento(r1.sesion, (e) => e.tipo === "aprobacion-respondida");
      expect(ev.evento).toMatchObject({ respuesta: ganadora, origen: "persona" });
    }
    // Repetida: rechazada.
    await expect(b.responderAprobacion(r1.sesion, id, "denegar")).rejects.toMatchObject({ codigo: CODIGOS.aprobacionYaContestada });
    await a.esperarEvento(r1.sesion, esEstado(...TERMINALES));
    expect(existsSync(path.join(dir, "uno.txt"))).toBe(ganadora === "permitir-una-vez");
    // Limpieza: la segunda sesión se deniega.
    await a.responderAprobacion(r2.sesion, "ap-llamada-dos", "denegar");
    await a.esperarEvento(r2.sesion, esEstado(...TERMINALES));
    expect(existsSync(path.join(dir, "dos.txt"))).toBe(false);
  }, 60_000);

  itBwrap("sin respuesta a tiempo, se deniega (falla cerrado) y una respuesta tardía se rechaza", async () => {
    const dir = await temporalVisible("esme-plazo-");
    const s = await levantar({ guiones: { p: guionPedirAprobacion(path.join(dir, "no.txt"), "ll") }, config: { plazoAprobacionMs: 400 } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "x", modelo: "p", verificar: false });
    const resp = await c.esperarEvento(r.sesion, (e) => e.tipo === "aprobacion-respondida");
    expect(resp.evento).toMatchObject({ respuesta: "denegar", origen: "plazo" });
    await c.esperarEvento(r.sesion, esEstado("terminada"));
    expect(existsSync(path.join(dir, "no.txt"))).toBe(false);
    await expect(c.responderAprobacion(r.sesion, "ap-ll", "permitir-una-vez")).rejects.toMatchObject({ codigo: CODIGOS.aprobacionYaContestada });
  }, 30_000);
});

describe("cancelar y cerrar no dejan procesos huérfanos", () => {
  itBwrap("sesion.cancelar corta el turno y mata los procesos del aislamiento", async () => {
    const s = await levantar();
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "espera", modelo: "lento", verificar: false });
    await esperar(() => procesosConMarca(s.marcaLenta).length > 0, 15_000, "la orden lenta viva");
    const res = await c.cancelar(r.sesion);
    expect(res).toEqual({ ok: true, estabaEnMarcha: true });
    await esperar(() => procesosConMarca(s.marcaLenta).length === 0, 5_000, "que no quede ningún proceso");
    const fin = await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    expect(fin.evento).toMatchObject({ estado: "cancelada" });
    expect((await c.cancelar(r.sesion)).estabaEnMarcha).toBe(false);
  }, 30_000);

  itBwrap("cerrar el servidor deja la tarea «cortada», sin procesos, y se retoma con sesion.seguir", async () => {
    const datos = await temporalVisible("esme-corte-");
    const s = await levantar({ datos });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "x.txt": "x\n" }), tarea: "espera", modelo: "lento", verificar: false });
    await esperar(() => procesosConMarca(s.marcaLenta).length > 0, 15_000, "la orden lenta viva");
    await s.servidor.cerrar();
    expect(procesosConMarca(s.marcaLenta)).toEqual([]);
    expect(leerLog(datos, r.sesion).at(-1)?.evento).toMatchObject({ tipo: "tarea.estado", estado: "cortada" });
    // Otro servidor sobre los mismos datos: la sesión está cortada y se retoma.
    const s2 = await levantar({ datos });
    const c2 = await s2.conectar();
    expect((await c2.lista()).sesiones.find((x) => x.id === r.sesion)?.estado).toBe("cortada");
    await c2.suscribir(r.sesion, leerLog(datos, r.sesion).length);
    await c2.seguir({ sesion: r.sesion, texto: "sigue", verificar: false });
    const fin = await c2.esperarEvento(r.sesion, esEstado("terminada"));
    expect(fin.seq).toBeGreaterThan(leerLog(datos, r.sesion).length - 1 - 100);
    const seqs = leerLog(datos, r.sesion).map((x) => x.seq);
    expect(seqsSinHuecos(seqs)).toBe(true); // la numeración sigue, sin huecos, tras el reinicio
    await expect(c2.seguir({ sesion: "no-existe", texto: "x" })).rejects.toMatchObject({ codigo: CODIGOS.sesionNoExiste });
  }, 60_000);

  it("un cliente cerrado no deja la conexión colgada y sus peticiones fallan con un error claro", async () => {
    const s = await levantar();
    const c = await conectar({ ws: s.url, ficha: s.ficha, reconectar: false });
    await c.cerrar();
    await expect(c.servidorInfo()).rejects.toBeInstanceOf(ErrorCliente);
    await dormir(50);
  });
});
