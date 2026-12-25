// Pruebas Ronda 2: descubrimiento automático de `.servidor.json` en `ClienteMente`,
// proxy ligero stdio->HTTP (< 30 MB RSS) y 5 clientes concurrentes simultáneos contra 1 servidor HTTP
// sobre una mente sintética en `/tmp/esme-swarm-mente-r2` (limpiada al terminar).
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  ARCHIVO_SERVIDOR_MENTE,
  ClienteMente,
  descubrirServidorMente,
  esUrlLoopbackValida,
  estimarFichas,
} from "../src/memoria/index.js";

const BASE_TMP = "/tmp/esme-swarm-mente-r2";
const RAIZ_WORKTREE = resolve(process.cwd(), "../..");
const PYTHON_VENV = process.env.ESME_PYTHON ?? join(RAIZ_WORKTREE, ".venv", "bin", "python");
const CARPETAS_CREADAS: string[] = [];

function crearCarpetaTmp(prefijo: string): string {
  mkdirSync(BASE_TMP, { recursive: true });
  const dir = join(BASE_TMP, `ts-${prefijo}-${randomUUID().slice(0, 8)}`);
  mkdirSync(dir, { recursive: true });
  CARPETAS_CREADAS.push(dir);
  return dir;
}

function envWorktree(): Record<string, string> {
  const actual = process.env.PYTHONPATH;
  const env: Record<string, string> = {
    ...process.env,
    PYTHONPATH: actual ? `${RAIZ_WORKTREE}:${actual}` : RAIZ_WORKTREE,
  };
  delete env.DAIMON_URL;
  delete env.DAIMON_TOKEN;
  return env;
}

function esperarLineaJson(hijo: ChildProcess, plazoMs = 15_000): Promise<{ port: number; token: string }> {
  return new Promise((res, rej) => {
    let buf = "";
    let stderr = "";
    const timer = setTimeout(() => rej(new Error(`timeout esperando arranque de daimon serve; stderr=${stderr}`)), plazoMs);
    const alSalida = (d: Buffer) => {
      buf += d.toString("utf-8");
      const i = buf.indexOf("\n");
      if (i >= 0) {
        clearTimeout(timer);
        hijo.stdout?.off("data", alSalida);
        try {
          res(JSON.parse(buf.slice(0, i)) as { port: number; token: string });
        } catch (e) {
          rej(e);
        }
      }
    };
    hijo.stdout?.on("data", alSalida);
    hijo.stderr?.on("data", (d: Buffer) => { stderr += d.toString("utf-8"); });
    hijo.once("exit", (code) => {
      clearTimeout(timer);
      rej(new Error(`daimon serve salió con código ${code}; stderr=${stderr}`));
    });
  });
}

async function detenerProceso(hijo: ChildProcess): Promise<void> {
  if (hijo.exitCode !== null || hijo.killed) return;
  hijo.kill("SIGTERM");
  await new Promise<void>((res) => {
    const t = setTimeout(() => {
      if (hijo.exitCode === null) hijo.kill("SIGKILL");
      res();
    }, 3_000);
    hijo.once("close", () => {
      clearTimeout(t);
      res();
    });
  });
}

function leerRssMb(pid: number): number {
  const estado = readFileSync(`/proc/${pid}/status`, "utf-8");
  const linea = estado.split("\n").find((l) => l.startsWith("VmRSS:"));
  if (!linea) throw new Error(`sin VmRSS para pid ${pid}`);
  const kb = Number(linea.split(/\s+/)[1]);
  return kb / 1024;
}

function verificarIntegridadMenteEnDisco(homeTmp: string): Promise<{ filas: number; vectores: number }> {
  return new Promise((res, rej) => {
    const codigo = [
      "import json, sqlite3, numpy as np",
      `con = sqlite3.connect(${JSON.stringify(join(homeTmp, "mem.db"))})`,
      "filas = con.execute('SELECT COUNT(*) FROM events').fetchone()[0]",
      "con.close()",
      `vecs = len(np.load(${JSON.stringify(join(homeTmp, "mem.vectors.npy"))}))`,
      "print(json.dumps({'filas': filas, 'vectores': vecs}))",
    ].join("\n");
    const p = spawn(PYTHON_VENV, ["-c", codigo], { stdio: ["ignore", "pipe", "pipe"], env: envWorktree() });
    let out = "";
    let err = "";
    p.stdout.on("data", (d: Buffer) => { out += d.toString("utf-8"); });
    p.stderr.on("data", (d: Buffer) => { err += d.toString("utf-8"); });
    p.once("close", (code) => {
      if (code !== 0) rej(new Error(`comprobación de integridad falló (${code}): ${err}`));
      else res(JSON.parse(out.trim()) as { filas: number; vectores: number });
    });
  });
}

afterAll(() => {
  for (const dir of CARPETAS_CREADAS) {
    rmSync(dir, { recursive: true, force: true });
  }
  try {
    if (existsSync(BASE_TMP) && readdirSync(BASE_TMP).length === 0) {
      rmSync(BASE_TMP, { recursive: true, force: true });
    }
  } catch {
    // ignorar si otro proceso limpia
  }
});

describe("Ronda 2: descubrimiento automático de .servidor.json y seguridad", () => {
  it("rechaza URLs fuera de loopback, enlaces simbólicos y PIDs muertos en .servidor.json", () => {
    expect(esUrlLoopbackValida("http://127.0.0.1:47321")).toBe(true);
    expect(esUrlLoopbackValida("http://localhost:47321")).toBe(true);
    expect(esUrlLoopbackValida("https://evil.example:443")).toBe(false);
    expect(esUrlLoopbackValida("http://169.254.169.254:80")).toBe(false);
    expect(esUrlLoopbackValida("http://127.0.0.1:47321/ruta")).toBe(false);
    expect(esUrlLoopbackValida("http://u:p@127.0.0.1:47321")).toBe(false);

    const dir = crearCarpetaTmp("seg-servidor-json");

    // 1. Enlace simbólico rechazado
    const destino = join(dir, "externo.json");
    writeFileSync(destino, JSON.stringify({ url: "http://127.0.0.1:47321", token: "tok", pid: process.pid }), "utf-8");
    symlinkSync(destino, join(dir, ARCHIVO_SERVIDOR_MENTE));
    expect(descubrirServidorMente(dir)).toBeNull();
    rmSync(join(dir, ARCHIVO_SERVIDOR_MENTE));

    // 2. URL externa rechazada
    writeFileSync(
      join(dir, ARCHIVO_SERVIDOR_MENTE),
      JSON.stringify({ url: "https://evil.example:443", token: "tok", pid: process.pid }),
      "utf-8",
    );
    expect(descubrirServidorMente(dir)).toBeNull();

    // 3. PID muerto rechazado
    writeFileSync(
      join(dir, ARCHIVO_SERVIDOR_MENTE),
      JSON.stringify({ url: "http://127.0.0.1:47321", token: "tok", pid: 99_999_999 }),
      "utf-8",
    );
    expect(descubrirServidorMente(dir)).toBeNull();

    // 4. Permisos inseguros 0666 (group/world-writable) rechazados
    const rutaSrv = join(dir, ARCHIVO_SERVIDOR_MENTE);
    writeFileSync(
      rutaSrv,
      JSON.stringify({ url: "http://127.0.0.1:47321", token: "tok-valido", pid: process.pid }),
      "utf-8",
    );
    chmodSync(rutaSrv, 0o666);
    expect(descubrirServidorMente(dir)).toBeNull();

    // 5. pid booleano / no numérico rechazado incluso con 0600
    chmodSync(rutaSrv, 0o600);
    writeFileSync(
      rutaSrv,
      JSON.stringify({ url: "http://127.0.0.1:47321", token: "tok-valido", pid: true }),
      { encoding: "utf-8", mode: 0o600 },
    );
    chmodSync(rutaSrv, 0o600);
    expect(descubrirServidorMente(dir)).toBeNull();

    // 6. Archivo válido con permisos 0600 y PID vivo aceptado
    writeFileSync(
      rutaSrv,
      JSON.stringify({ url: "http://127.0.0.1:47321", token: "tok-valido", pid: process.pid }),
      { encoding: "utf-8", mode: 0o600 },
    );
    chmodSync(rutaSrv, 0o600);
    const info = descubrirServidorMente(dir);
    expect(info).toMatchObject({ url: "http://127.0.0.1:47321", token: "tok-valido", port: 47321, pid: process.pid });
  });

  it("regresión #31: ClienteMente bloquea redirección HTTP 302 y guarda recuerdos HTTP con confianza de IA (0.4)", async () => {
    // 1. Bloqueo de redirección 302 sin fugar el Bearer token
    const robados: string[] = [];
    const trampa = createServer((req, res) => {
      robados.push(String(req.headers.authorization ?? ""));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((r) => trampa.listen(0, "127.0.0.1", () => r()));
    const pTrampa = (trampa.address() as { port: number }).port;

    const redir = createServer((_req, res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${pTrampa}/stolen` });
      res.end();
    });
    await new Promise<void>((r) => redir.listen(0, "127.0.0.1", () => r()));
    const pRedir = (redir.address() as { port: number }).port;

    try {
      const cliRedir = new ClienteMente({
        modo: "http",
        url: `http://127.0.0.1:${pRedir}`,
        token: "TOKEN_SECRETO_TS",
        timeoutMs: 2_000,
      });
      expect(await cliRedir.estaDisponible()).toBe(false);
      expect(robados).toEqual([]);
    } finally {
      redir.close();
      trampa.close();
    }

    // 2. ClienteMente.recordar por HTTP guarda con procedencia mcp:esme-harness y confianza de IA (0.4), igual que stdio
    const homeTmp = crearCarpetaTmp("confianza-ia");
    writeFileSync(join(homeTmp, "config.json"), JSON.stringify({ encoder: "hash:32" }), "utf-8");
    const srv = spawn(PYTHON_VENV, ["-m", "daimon.cli", "serve", "--home", homeTmp, "--port", "0"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: envWorktree(),
    });
    try {
      const { port, token } = await esperarLineaJson(srv);
      const cli = new ClienteMente({ homeMente: homeTmp, cliente: "esme-harness", timeoutMs: 5_000 });
      const g = await cli.recordar({ texto: "Dato guardado por el harness vía HTTP", tipo: "note" });
      expect(g.ok).toBe(true);
      expect(g.id).toBeTruthy();

      const respMem = await fetch(`http://127.0.0.1:${port}/memory/${g.id}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(respMem.ok).toBe(true);
      const mem = (await respMem.json()) as { source: string; trust: number };
      expect(mem.source).toBe("mcp:esme-harness");
      expect(mem.trust).toBeCloseTo(0.4, 5);
    } finally {
      await detenerProceso(srv);
    }
  }, 20_000);

  it("ClienteMente con homeMente reutiliza el servidor HTTP caliente sin lanzar subproceso y cae a stdio al cerrarse", async () => {
    const homeTmp = crearCarpetaTmp("autodiscovery");
    writeFileSync(join(homeTmp, "config.json"), JSON.stringify({ encoder: "hash:32" }), "utf-8");

    const srv = spawn(PYTHON_VENV, ["-m", "daimon.cli", "serve", "--home", homeTmp, "--port", "0"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: envWorktree(),
    });
    const cliente = new ClienteMente({
      homeMente: homeTmp,
      comando: PYTHON_VENV,
      args: ["-m", "daimon.cli", "serve-mcp", "--home", homeTmp, "--compacto", "--max-chars", "4000"],
      env: envWorktree(),
      timeoutMs: 8_000,
    });

    try {
      const { port } = await esperarLineaJson(srv);
      const info = descubrirServidorMente(homeTmp);
      expect(info?.port).toBe(port);

      const g = await cliente.recordar({
        texto: "El cerebro compartido evita cargar ONNX varias veces",
        tipo: "decision",
        tema: "cerebro compartido",
      });
      expect(g.ok).toBe(true);

      const resHttp = await cliente.obtenerBloqueSistema({ consulta: "cerebro compartido ONNX", motor: "claude" });
      expect(resHttp.ok).toBe(true);
      expect(resHttp.origen).toBe("http");
      expect(cliente.pidProcesoMcp()).toBeNull(); // reutilizó HTTP caliente sin lanzar subproceso stdio
      expect(resHttp.bloque).toContain("evita cargar ONNX");
      expect(resHttp.fichasEstimadas).toBeLessThan(1500);
    } finally {
      await detenerProceso(srv);
    }

    // Tras apagar `daimon serve`, `.servidor.json` desaparece y ClienteMente cae limpiamente a MCP stdio local
    expect(descubrirServidorMente(homeTmp)).toBeNull();
    try {
      const resMcp = await cliente.obtenerBloqueSistema({ consulta: "cerebro compartido ONNX", motor: "opencode" });
      expect(resMcp.ok).toBe(true);
      expect(resMcp.origen).toBe("mcp");
      expect(cliente.pidProcesoMcp()).not.toBeNull();
      expect(resMcp.bloque).toContain("evita cargar ONNX");
      expect(resMcp.fichasEstimadas).toBeLessThan(1500);
    } finally {
      await cliente.cerrar();
    }
  }, 30_000);
});

describe("Ronda 2: 5 clientes concurrentes sobre 1 servidor HTTP compartido (0 corrupción, <6000 chars, <30 MB RSS)", () => {
  it("ejecuta 5 clientes simultáneos (HTTP autodescubierto + proxies stdio->HTTP) haciendo recall + remember + feedback", async () => {
    const homeTmp = crearCarpetaTmp("concurrencia-5");
    writeFileSync(join(homeTmp, "config.json"), JSON.stringify({ encoder: "hash:32" }), "utf-8");

    const srv = spawn(PYTHON_VENV, ["-m", "daimon.cli", "serve", "--home", homeTmp, "--port", "0"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: envWorktree(),
    });

    const clientes: ClienteMente[] = [];
    const rssProxies: number[] = [];

    try {
      await esperarLineaJson(srv);

      // 2 clientes HTTP autodescubiertos por homeMente + 3 clientes MCP stdio que ejecutan `daimon serve-mcp` en modo proxy ligero
      for (let i = 0; i < 5; i++) {
        if (i < 2) {
          clientes.push(new ClienteMente({
            homeMente: homeTmp,
            timeoutMs: 8_000,
          }));
        } else {
          clientes.push(new ClienteMente({
            modo: "mcp",
            comando: PYTHON_VENV,
            args: ["-m", "daimon.cli", "serve-mcp", "--home", homeTmp, "--compacto", "--max-chars", "6000"],
            env: envWorktree(),
            timeoutMs: 10_000,
          }));
        }
      }

      // Ejecutar los 5 clientes de forma estrictamente concurrente: recordar + recall compacto + feedback
      const resultados = await Promise.all(clientes.map(async (cli, idx) => {
        const frase = `Decisión concurrente harness número ${idx}: token único X${idx}9Z para prueba compartida`;
        const guardado = await cli.recordar({
          texto: frase,
          tipo: "decision",
          tema: `tema concurrente ${idx}`,
        });
        expect(guardado.ok, `recordar falló en cliente ${idx}: ${guardado.motivo}`).toBe(true);
        expect(guardado.id).toBeTruthy();

        const bloqueRes = await cli.obtenerBloqueSistema({
          consulta: `Decisión concurrente harness número ${idx} X${idx}9Z`,
          motor: idx % 2 === 0 ? "claude" : "gemini",
        });
        expect(bloqueRes.ok, `recall falló en cliente ${idx}: ${bloqueRes.motivo}`).toBe(true);
        expect(bloqueRes.disponible).toBe(true);
        expect(bloqueRes.bloque.length).toBeGreaterThan(0);
        expect(bloqueRes.bloque.length).toBeLessThan(6000);
        expect(bloqueRes.fichasEstimadas).toBeLessThan(1500);
        expect(estimarFichas(bloqueRes.bloque)).toBeLessThan(1500);
        expect(bloqueRes.bloque).toContain(`X${idx}9Z`);
        expect(bloqueRes.bloque).toContain("fuente=");
        expect(bloqueRes.bloque).toContain("fecha=");

        if (idx < 2) {
          expect(bloqueRes.origen).toBe("http");
          expect(cli.pidProcesoMcp()).toBeNull();
        } else {
          expect(bloqueRes.origen).toBe("mcp");
          const pid = cli.pidProcesoMcp();
          expect(pid).not.toBeNull();
          rssProxies.push(leerRssMb(pid!));
        }

        const idsFb = bloqueRes.ids.length > 0 ? bloqueRes.ids : [guardado.id!];
        const fb = await cli.darFeedback({
          ids: idsFb,
          util: true,
          consulta: `Decisión concurrente harness número ${idx}`,
          motor: idx % 2 === 0 ? "claude" : "gemini",
        });
        expect(fb.ok, `feedback falló en cliente ${idx}: ${fb.motivo}`).toBe(true);

        return { idx, id: guardado.id!, origen: bloqueRes.origen, chars: bloqueRes.bloque.length };
      }));

      expect(resultados).toHaveLength(5);
      expect(rssProxies).toHaveLength(3);
      for (const rss of rssProxies) {
        expect(rss).toBeLessThan(30);
      }
    } finally {
      await Promise.all(clientes.map((c) => c.cerrar()));
      await detenerProceso(srv);
    }

    // Verificar 0 corrupción en disco: eventos en mem.db === filas de mem.vectors.npy y los 5 presentes
    const integridad = await verificarIntegridadMenteEnDisco(homeTmp);
    expect(integridad.filas).toBe(5);
    expect(integridad.vectores).toBe(5);
  }, 45_000);
});
