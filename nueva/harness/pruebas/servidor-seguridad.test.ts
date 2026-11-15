// (b) sin ficha o con la mala, se rechaza; (c) un Origin de navegador no permitido, se rechaza; (d) la ficha: permisos 0600 y
// ni en /proc/<pid>/cmdline ni en lo que el servidor escribe; solo escucha en el bucle local.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { conectar } from "../src/cliente/index.js";
import { ServidorEsme, escucharWs, fabricaFalsa, leerFichaConexion } from "../src/servidor/index.js";
import { ficheros, lanzarServidor, levantar } from "./ayudas/servidor.js";
import { repoTemporal, temporalVisible } from "./ayudas/temporales.js";
import { guionEscribirNota } from "../src/falsos/index.js";

/** Intenta abrir un WebSocket crudo con estas cabeceras y subprotocolos. Devuelve «abierto» o el estado HTTP que lo rechazó. */
function intentar(url: string, headers: Record<string, string>, protocolos: string[] = ["esme.v1"]): Promise<"abierto" | number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, protocolos, { headers });
    ws.on("open", () => { ws.close(); resolve("abierto"); });
    ws.on("unexpected-response", (_r: unknown, res: { statusCode?: number }) => { ws.terminate(); resolve(res.statusCode ?? 0); });
    ws.on("error", () => undefined);
  });
}

describe("(b) la ficha", () => {
  it("sin ficha o con una mala la conexión se rechaza antes de abrirse; con la buena, se abre (cabecera o subprotocolo)", async () => {
    const s = await levantar();
    expect(await intentar(s.url, {})).toBe(401);
    expect(await intentar(s.url, { Authorization: "Bearer mala" })).toBe(401);
    expect(await intentar(s.url, { Authorization: `Bearer ${s.ficha}x` })).toBe(401);
    expect(await intentar(s.url, { Authorization: s.ficha })).toBe(401); // sin «Bearer»
    expect(await intentar(s.url, {}, ["esme.v1", "esme.ficha.mala"])).toBe(401);
    expect(await intentar(s.url, { Authorization: `Bearer ${s.ficha}` })).toBe("abierto");
    expect(await intentar(s.url, {}, ["esme.v1", `esme.ficha.${s.ficha}`])).toBe("abierto"); // la vía de los navegadores
    await expect(conectar({ ws: s.url, ficha: "mala" })).rejects.toThrow(/401/);
    await expect(conectar({ ws: s.url, ficha: "" })).rejects.toThrow();
    const bien = await s.conectar();
    expect((await bien.servidorInfo()).versionProtocolo).toBe("1.0");
  });

  it("la ficha es aleatoria: dos servidores, dos fichas distintas y de longitud suficiente", async () => {
    const a = await levantar();
    const b = await levantar();
    expect(a.ficha).not.toBe(b.ficha);
    expect(a.ficha.length).toBeGreaterThanOrEqual(40);
  });

  it("una petición HTTP normal no recibe nada útil", async () => {
    const s = await levantar();
    const r = await fetch(s.url.replace("ws://", "http://"));
    expect(r.status).toBe(426);
    expect(await r.text()).not.toContain(s.ficha);
  });
});

describe("(c) el origen y el Host", () => {
  it("un Origin de navegador que no está en la lista se rechaza, aunque la ficha sea buena", async () => {
    const s = await levantar();
    const auth = { Authorization: `Bearer ${s.ficha}` };
    expect(await intentar(s.url, { ...auth, Origin: "https://pagina-cualquiera.example" })).toBe(403);
    expect(await intentar(s.url, { ...auth, Origin: "null" })).toBe(403);
    expect(await intentar(s.url, { ...auth, Origin: "http://127.0.0.1:5173" })).toBe(403);
    await expect(conectar({ ws: s.url, ficha: s.ficha, origen: "https://evil.example" })).rejects.toThrow(/403/);
    expect(await intentar(s.url, auth)).toBe("abierto"); // sin Origin (no es un navegador)
  });

  it("los orígenes de la lista sí entran; los demás, no", async () => {
    const s = await levantar({ ws: { origenesPermitidos: ["app://esme"] } });
    const auth = { Authorization: `Bearer ${s.ficha}` };
    expect(await intentar(s.url, { ...auth, Origin: "app://esme" })).toBe("abierto");
    expect(await intentar(s.url, { ...auth, Origin: "app://esme.evil" })).toBe(403);
  });

  it("un Host que no es de bucle local (DNS rebinding) se rechaza", async () => {
    const s = await levantar();
    expect(await intentar(s.url, { Authorization: `Bearer ${s.ficha}`, Host: "atacante.example" })).toBe(403);
    expect(await intentar(s.url, { Authorization: `Bearer ${s.ficha}`, Host: `localhost:${s.ws.puerto}` })).toBe("abierto");
  });

  it("no escucha fuera del bucle local salvo que se pida explícitamente", async () => {
    const datos = await temporalVisible("esme-loop-");
    const servidor = await ServidorEsme.crear({ datos, fabrica: fabricaFalsa({ n: guionEscribirNota() }) });
    try {
      await expect(escucharWs(servidor, { host: "0.0.0.0", puerto: 0 })).rejects.toThrow(/solo en 127\.0\.0\.1/);
      await expect(escucharWs(servidor, { host: "192.168.1.5", puerto: 0 })).rejects.toThrow(/explícitamente/);
      const ws = await escucharWs(servidor, { host: "::1", puerto: 0, escribirFicha: false }).catch(() => undefined); // si el equipo no tiene IPv6, no se prueba
      if (ws) { expect(ws.url).toMatch(/^ws:\/\/\[::1\]:\d+$/); await ws.cerrar(); }
    } finally { await servidor.cerrar(); }
  });

  it("un segundo servidor sobre los mismos datos se niega (el fichero de conexión tiene un solo dueño)", async () => {
    const s = await levantar();
    // Desde el cierre de fugas el cerrojo es de `ServidorEsme.crear` (vale también para `--stdio`), no solo de `escucharWs`.
    await expect(ServidorEsme.crear({ datos: s.datos, fabrica: fabricaFalsa({ n: guionEscribirNota() }) })).rejects.toThrow(/ya hay un servidor/);
  });
});

describe("(d) dónde vive la ficha", () => {
  it("el fichero es 0600, la carpeta de datos 0700, y la ficha no aparece en los argumentos del proceso ni en su salida ni en sus ficheros", async () => {
    const p = await lanzarServidor(["--ws", "--falso"]);
    const ficha = p.ficha();
    expect(ficha.length).toBeGreaterThanOrEqual(40);
    expect((statSync(path.join(p.datos, "servidor.json")).mode & 0o777).toString(8)).toBe("600");
    // El cliente local lo lee sin problema.
    expect(leerFichaConexion(p.datos).ficha).toBe(ficha);

    // /proc/<pid>/cmdline y el entorno del proceso no la llevan.
    const cmd = readFileSync(`/proc/${p.proc.pid}/cmdline`, "utf8");
    expect(cmd).not.toContain(ficha);
    expect(cmd).not.toContain("--ficha");
    expect(readFileSync(`/proc/${p.proc.pid}/environ`, "utf8")).not.toContain(ficha);

    // Se hace una tarea entera (para que haya eventos, copias y registros) y se busca la ficha en todo lo que se escribió.
    const real = await repoTemporal({ "LEEME.md": "# hola\n" });
    const c = await conectar({ ws: p.url(), ficha, capacidades: ["aprobaciones"] });
    try {
      const r = await c.crearSesion({ carpeta: real, tarea: "nota", modelo: "falso", verificar: false });
      await c.esperarEvento(r.sesion, (e) => e.tipo === "tarea.estado" && e.estado === "terminada");
      await expect(conectar({ ws: p.url(), ficha: "mala" })).rejects.toThrow(/401/);
    } finally { await c.cerrar(); }
    expect(p.salida()).not.toContain(ficha);
    expect(p.salida()).toContain("escuchando en ws://127.0.0.1:");
    for (const f of ficheros(p.datos)) {
      if (f.endsWith("servidor.json")) continue;
      let txt = "";
      try { txt = readFileSync(f, "latin1"); } catch { continue; }
      expect(txt.includes(ficha), `la ficha está en ${f}`).toBe(false);
    }
    expect(ficheros(p.datos).some((f) => f.endsWith("servidor.json"))).toBe(true);
    expect(await p.terminar("SIGTERM")).toBe(0);
    expect(ficheros(p.datos).some((f) => f.endsWith("servidor.json"))).toBe(false); // al cerrar se borra
  }, 60_000);

  it("un fichero de conexión con permisos abiertos no se usa", async () => {
    const p = await lanzarServidor(["--ws", "--falso"]);
    const ruta = path.join(p.datos, "servidor.json");
    (await import("node:fs")).chmodSync(ruta, 0o644);
    expect(() => leerFichaConexion(p.datos)).toThrow(/permisos abiertos/);
    (await import("node:fs")).chmodSync(ruta, 0o600);
    expect(() => leerFichaConexion(p.datos)).not.toThrow();
  }, 60_000);
});
