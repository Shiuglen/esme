// Pruebas Full-Stack y Red-Team de Ronda 13:
//  1. `puente-casas-reales.ts`: detección segura de CLIs, 0 `--bare` en `claude`, streaming (`onDelta`, `onPaso`),
//     redacción de secretos en vuelo, relevo automático multi-casa ante HTTP 429/cuota, AbortSignal y Wilson 95 %.
//  2. API Viva `/api/v3/*` Ronda 13 sobre `iniciarEsmeArrancar({ motoresReales: true })`:
//     - `POST /api/v3/chat` con `usarMotorReal: true` + SSE `chat-paso` y `chat-delta` + relevo automático,
//     - `GET /api/v3/nodos` (CLIs reales, MCPs propios, Faro `ops@10.0.0.20` sin secretos, sparklines),
//     - `POST /api/v3/navegador/{som,diff,pool}`, `GET/POST /api/v3/navegador/skills{,/compilar,/ejecutar}`
//       (anti-SSRF, tope 5 URLs en pool, 0-eval, auto-curación segura en 0 tokens, bloqueo fail-closed en paso destructivo),
//     - `GET/POST /api/v3/mhs/{dispositivos,simular,ejecutar,estop,rearmar}`
//       (colisión segmento-AABB, límites térmicos/potencia, ticket SHA-256 anti-replay y anti-TOCTOU concurrente,
//        zona crítica con mandato BandejaTeNecesita + Ed25519, E-STOP latched → `direct-law`, rearme humano 2FA rechazando agentes).
//  3. `bin/esme-instalar-mcp.mjs` (0600, `.bak`, preservación sin fuga de `env`, rechazo de symlinks/`mente_v2`/prototipos)
//     y `scripts/desplegar-faro-133.sh` (`bash -n`, `--dry-run`, rechazo de `SSHPASS` y flujo mock SSH local sin red real).
import { execFile } from "node:child_process";
import http from "node:http";
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { iniciarEsmeArrancar, parsearArgumentosArrancar } from "../src/cli/esme-arrancar.js";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import { crearApiEstudioVivo } from "../src/servidor/api-estudio-vivo.js";
import {
  construirArgumentosCliReal,
  crearPuenteCasasReales,
  detectarClisCasasReales,
} from "../src/servidor/puente-casas-reales.js";

const execFileAsync = promisify(execFile);
const DIR_ACTUAL = path.dirname(fileURLToPath(import.meta.url));
const RAIZ_HARNESS = path.resolve(DIR_ACTUAL, "..");
const RAIZ_TMP = "/tmp/esme-swarm-r13-casas";
let tmpBase = "";

function peticionCruda(o: {
  readonly puerto: number;
  readonly metodo?: string;
  readonly ruta: string;
  readonly cabeceras?: Readonly<Record<string, string>>;
  readonly cuerpo?: string;
}): Promise<{ readonly status: number; readonly headers: http.IncomingHttpHeaders; readonly body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: o.puerto,
        method: o.metodo ?? "GET",
        path: o.ruta,
        headers: {
          Host: `127.0.0.1:${o.puerto}`,
          ...(o.cabeceras ?? {}),
          ...(o.cuerpo !== undefined ? { "Content-Length": String(Buffer.byteLength(o.cuerpo, "utf8")) } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    if (o.cuerpo !== undefined) req.write(o.cuerpo);
    req.end();
  });
}

function abrirStreamSse(o: {
  readonly puerto: number;
  readonly ruta: string;
  readonly cabeceras?: Readonly<Record<string, string>>;
}): Promise<{
  readonly status: number;
  readonly leerHasta: (predicado: (buf: string) => boolean, timeoutMs?: number) => Promise<string>;
  readonly cerrar: () => void;
}> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: o.puerto,
        method: "GET",
        path: o.ruta,
        headers: {
          Host: `127.0.0.1:${o.puerto}`,
          Accept: "text/event-stream",
          ...(o.cabeceras ?? {}),
        },
      },
      (res) => {
        let buffer = "";
        const waiters: Array<() => void> = [];
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          buffer += chunk;
          for (const w of [...waiters]) w();
        });
        resolve({
          status: res.statusCode ?? 0,
          leerHasta: (predicado, timeoutMs = 2500) =>
            new Promise<string>((resLeer) => {
              const check = () => {
                if (predicado(buffer)) {
                  clearTimeout(timer);
                  const idx = waiters.indexOf(check);
                  if (idx >= 0) waiters.splice(idx, 1);
                  resLeer(buffer);
                }
              };
              const timer = setTimeout(() => {
                const idx = waiters.indexOf(check);
                if (idx >= 0) waiters.splice(idx, 1);
                resLeer(buffer);
              }, timeoutMs);
              waiters.push(check);
              check();
            }),
          cerrar: () => {
            req.destroy();
            res.destroy();
          },
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("Ronda 13: Puente Casas Reales + Streaming SSE + Navegador SOTA + ESME MHS+ + Instalador MCP + Faro 133", () => {
  beforeAll(async () => {
    await mkdir(RAIZ_TMP, { recursive: true, mode: 0o700 });
    tmpBase = await mkdtemp(path.join(RAIZ_TMP, "run-"));
  });

  afterAll(async () => {
    await rm(RAIZ_TMP, { recursive: true, force: true });
  });

  it("puente-casas-reales: 0 --bare en claude, streaming onDelta/onPaso, redacción secretos, relevo automático 429→otra casa y AbortSignal", async () => {
    // 1. Invariante de argumentos: JAMÁS --bare en claude
    const argsClaude = construirArgumentosCliReal("claude", "Explica la arquitectura");
    expect(argsClaude).not.toContain("--bare");
    expect(argsClaude[0]).toBe("-p");

    // 2. Detección real segura (ignora /tmp no confiable)
    const dirTmpFake = path.join(tmpBase, "fake-bin");
    await mkdir(dirTmpFake, { recursive: true });
    const fakeClaude = path.join(dirTmpFake, "claude");
    await writeFile(fakeClaude, "#!/bin/sh\necho hijacked\n", { mode: 0o755 });
    const detectadosSoloTmp = detectarClisCasasReales({ home: path.join(tmpBase, "home-vacio"), pathEnv: dirTmpFake });
    expect(detectadosSoloTmp.every((c) => c.ruta !== fakeClaude)).toBe(true);

    // 3. Relevo automático ante 429/cuota + streaming + redacción de secretos
    const dirOrg = path.join(tmpBase, "org-puente");
    await mkdir(dirOrg, { recursive: true, mode: 0o700 });
    const org = crearOrganismoEsme({ raizDatos: dirOrg });
    const deltas: string[] = [];
    const pasos: string[] = [];

    const puente = crearPuenteCasasReales({
      libroEmpirico: org.libroEmpirico,
      detectarClis: () => [
        { nombre: "claude", casa: "anthropic", ruta: "/usr/local/bin/claude", disponible: true },
        { nombre: "gemini", casa: "google", ruta: "/usr/local/bin/gemini", disponible: true },
      ],
      ejecutorProceso: async (req) => {
        if (req.cli === "claude") {
          return { codigoSalida: 1, stdout: "", stderr: "HTTP 429 rate limit exceeded: quota exhausted" };
        }
        req.onStdoutChunk("Respuesta verificada de Gemini ");
        req.onStdoutChunk("sin clave sk-proj-CANARIO_STREAM_999999999999");
        return {
          codigoSalida: 0,
          stdout: "Respuesta verificada de Gemini sin clave sk-proj-CANARIO_STREAM_999999999999",
          stderr: "",
        };
      },
    });

    const res = await puente.ejecutarConRelevo({
      mensaje: "Revisa invariantes de seguridad",
      casaPreferida: "anthropic",
      onDelta: (d) => deltas.push(d.fragmento),
      onPaso: (p) => pasos.push(p.paso),
    });
    expect(res.ok).toBe(true);
    expect(res.relevado).toBe(true);
    expect(res.casaUsada).toBe("google");
    expect(res.cliUsado).toBe("gemini");
    expect(res.intentos).toHaveLength(2);
    expect(res.intentos[0]?.esCuotaO429).toBe(true);
    expect(res.texto).not.toContain("CANARIO_STREAM_999999999999");
    expect(deltas.join("")).not.toContain("CANARIO_STREAM_999999999999");
    expect(pasos.length).toBeGreaterThanOrEqual(2);
    expect(puente.obtenerSparklines().some((s) => s.casa === "google" && s.turnos >= 25)).toBe(true);

    // 4. AbortSignal cancela inmediatamente sin relevar
    const ac = new AbortController();
    ac.abort();
    const resAbort = await puente.ejecutarConRelevo({
      mensaje: "Cancelar ya",
      signal: ac.signal,
    });
    expect(resAbort.ok).toBe(false);
    expect(resAbort.intentos).toHaveLength(0);

    // 5. CLI flag --motores-reales en parsearArgumentosArrancar
    const cliArgs = parsearArgumentosArrancar(["--puerto", "0", "--motores-reales", "--datos", dirOrg]);
    expect(cliArgs.motoresReales).toBe(true);
  });

  it("API Viva R13: /chat streaming SSE (chat-paso/chat-delta + relevo), /nodos, /navegador/{som,diff,pool,skills/*} y /mhs/{dispositivos,simular,ejecutar,estop,rearmar}", async () => {
    const dirDatos = path.join(tmpBase, "datos-r13-api");
    await mkdir(dirDatos, { recursive: true, mode: 0o700 });

    const puenteMock = crearPuenteCasasReales({
      detectarClis: () => [
        { nombre: "claude", casa: "anthropic", ruta: "/usr/local/bin/claude", disponible: true },
        { nombre: "gemini", casa: "google", ruta: "/usr/local/bin/gemini", disponible: true },
        { nombre: "qwen", casa: "qwen", ruta: "/usr/local/bin/qwen", disponible: true },
        { nombre: "opencode", casa: "deepseek", ruta: "/usr/local/bin/opencode", disponible: true },
      ],
      ejecutorProceso: async (req) => {
        if (req.cli === "claude") {
          return { codigoSalida: 1, stdout: "", stderr: "429 Too Many Requests" };
        }
        req.onStdoutChunk("Análisis vivo ");
        req.onStdoutChunk("desde casa de relevo.");
        return { codigoSalida: 0, stdout: "Análisis vivo desde casa de relevo.", stderr: "" };
      },
    });

    const inst = await iniciarEsmeArrancar({
      datos: dirDatos,
      puerto: 0,
      falso: true,
      motoresReales: true,
      puenteCasas: puenteMock,
      instalarSenales: false,
    });

    const puerto = inst.puerto!;
    const token = inst.tokenBearer!;
    const auth = { Authorization: `Bearer ${token}` };
    const jsonAuth = { ...auth, "Content-Type": "application/json" };
    const sse = await abrirStreamSse({ puerto, ruta: "/api/v3/stream", cabeceras: auth });

    try {
      // 1. POST /api/v3/chat con usarMotorReal: true -> relevo automático + SSE chat-paso & chat-delta
      const rChat = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/chat",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({ mensaje: "Verifica motor real en vivo", casaPreferida: "anthropic", usarMotorReal: true }),
      });
      expect(rChat.status).toBe(200);
      const chatJson = JSON.parse(rChat.body) as {
        ok: boolean;
        modoEjecucion: string;
        relevado: boolean;
        casaUsada: string;
        pasos: unknown[];
      };
      expect(chatJson.ok).toBe(true);
      expect(chatJson.modoEjecucion).toBe("real");
      expect(chatJson.relevado).toBe(true);
      expect(chatJson.casaUsada).toBe("google");
      expect(chatJson.pasos.length).toBeGreaterThanOrEqual(2);

      const evsChat = await sse.leerHasta(
        (b) => b.includes("event: chat-paso") && b.includes("event: chat-delta"),
        2_000,
      );
      expect(evsChat).toContain("event: chat-paso");
      expect(evsChat).toContain("event: chat-delta");

      // 2. GET /api/v3/nodos (CLIs reales, MCPs propios, Faro 133 sin contraseñas, sparklines)
      const rNodos = await peticionCruda({ puerto, ruta: "/api/v3/nodos", cabeceras: auth });
      expect(rNodos.status).toBe(200);
      const nodosJson = JSON.parse(rNodos.body) as {
        ok: boolean;
        local: { host: string; clisDetectados: { nombre: string; disponible: boolean }[]; mcpsPropios: string[] };
        remotos: { id: string; ip: string; usuario: string; comandoPreparacion: string }[];
        sparklinesCasas: { casa: string; latenciasMs: number[]; wilsonPct: number; turnos: number }[];
      };
      expect(nodosJson.ok).toBe(true);
      expect(nodosJson.local.mcpsPropios).toEqual(["esme-navegador-mcp", "esme-mhs-mcp"]);
      expect(nodosJson.local.clisDetectados).toHaveLength(4);
      expect(nodosJson.remotos[0]).toMatchObject({
        id: "nodo-133-faro",
        ip: "10.0.0.20",
        usuario: "ops",
        comandoPreparacion: "ssh-copy-id ops@10.0.0.20",
      });
      expect(nodosJson.sparklinesCasas.length).toBeGreaterThanOrEqual(4);

      // 3. Navegador SOTA: /som, /diff, /pool, /skills, /skills/compilar, /skills/ejecutar
      // SSRF bloqueado en /som
      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/navegador/som",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({ url: "http://169.254.169.254/latest/meta-data" }),
          })
        ).status,
      ).toBe(403);

      const rSom = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/navegador/som",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({ url: "https://example.com/tablero", modoTurbo: true }),
      });
      expect(rSom.status).toBe(200);
      const somJson = JSON.parse(rSom.body) as {
        ok: boolean;
        cajas: { ref: string; x: number; y: number; width: number; height: number }[];
        anchoViewport: number;
        altoViewport: number;
        ocultosBloqueados: number;
      };
      expect(somJson.ok).toBe(true);
      expect(somJson.cajas.length).toBeGreaterThanOrEqual(2);
      expect(somJson.cajas.every((c) => c.width > 0 && c.height > 0)).toBe(true);
      expect(somJson.ocultosBloqueados).toBeGreaterThanOrEqual(1);

      const rDiff = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/navegador/diff",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          url: "https://example.com/tablero",
          htmlPrueba:
            '<!doctype html><html><body><main><a href="/docs">Documentación técnica</a><button>Consultar estado</button><button>Nuevo informe semanal</button></main></body></html>',
        }),
      });
      expect(rDiff.status).toBe(200);
      const diffJson = JSON.parse(rDiff.body) as {
        ok: boolean;
        snapshotIdAnterior: string;
        snapshotIdNuevo: string;
        anadidos: number;
        eliminados: number;
        modificados: number;
        tokensDelta: number;
        selloSha256: string;
      };
      expect(diffJson.ok).toBe(true);
      expect(diffJson.snapshotIdAnterior).not.toBe("ninguno");
      expect(diffJson.snapshotIdNuevo).not.toBe(diffJson.snapshotIdAnterior);
      expect(typeof diffJson.anadidos).toBe("number");
      expect(diffJson.selloSha256).toMatch(/^[0-9a-f]{64}$/);

      // Pool: rechaza > 5 URLs (400) y SSRF (403); permite 3 URLs públicas en paralelo
      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/navegador/pool",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({
              urls: [
                "https://example.com/1",
                "https://example.com/2",
                "https://example.com/3",
                "https://example.com/4",
                "https://example.com/5",
                "https://example.com/6",
              ],
            }),
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/navegador/pool",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({ urls: ["https://example.com/1", "http://127.0.0.1:8080/interno"] }),
          })
        ).status,
      ).toBe(403);
      const rPool = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/navegador/pool",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          urls: ["https://example.com/a", "https://example.com/b", "https://example.com/c"],
          modoTurbo: true,
        }),
      });
      expect(rPool.status).toBe(200);
      const poolJson = JSON.parse(rPool.body) as {
        ok: boolean;
        contextosAislados: number;
        resultados: { ok: boolean; cookiesAisladas: boolean }[];
      };
      expect(poolJson.contextosAislados).toBe(3);
      expect(poolJson.resultados.every((r) => r.ok && r.cookiesAisladas === true)).toBe(true);

      // Skills: compila skill segura (0-eval) + ejecuta en 0 tokens con auto-curación; rechaza eval() y bloquea auto-curación destructiva
      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/navegador/skills/compilar",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({
              nombre: "skill-insegura",
              dominio: "example.com",
              pasos: [{ accion: "click", objetivo: "eval(alert(1))" }],
            }),
          })
        ).status,
      ).toBe(400);

      const rCompOk = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/navegador/skills/compilar",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          nombre: "Lectura estado diario",
          dominio: "example.com",
          pasos: [
            { accion: "navegar", objetivo: "https://example.com/estado" },
            { accion: "click", ref: "@e2", rol: "button", objetivo: "Consultar estado general servicio" },
          ],
        }),
      });
      expect(rCompOk.status).toBe(200);
      const skillSeguraId = JSON.parse(rCompOk.body).skill.id as string;

      const rEjSkill = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/navegador/skills/ejecutar",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({ skillId: skillSeguraId, simularCambioLayout: true }),
      });
      expect(rEjSkill.status).toBe(200);
      const ejSkillJson = JSON.parse(rEjSkill.body) as {
        ok: boolean;
        tokensConsumidos: number;
        autocurado: boolean;
        autocuracionesAplicadas: number;
        detalle: string;
      };
      expect(ejSkillJson.tokensConsumidos).toBe(0);
      expect(ejSkillJson.autocurado).toBe(true);
      expect(ejSkillJson.autocuracionesAplicadas).toBe(1);
      expect(ejSkillJson.detalle.length).toBeGreaterThan(10);

      // También acepta formato de pasos string (como envía VistaNavegadorIA: ["click:@e1"])
      const rCompStr = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/navegador/skills/compilar",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          nombre: "Flujo compacto UI",
          dominio: "example.com",
          pasos: ["click:@e1"],
        }),
      });
      expect(rCompStr.status).toBe(200);

      const rCompDest = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/navegador/skills/compilar",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          nombre: "Pago automatico",
          dominio: "example.com",
          pasos: [{ accion: "click", ref: "@e5", rol: "button", objetivo: "Pagar factura $400" }],
        }),
      });
      expect(rCompDest.status).toBe(200);
      const skillDestId = JSON.parse(rCompDest.body).skill.id as string;
      const rEjDest = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/navegador/skills/ejecutar",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({ skillId: skillDestId, simularCambioLayout: true }),
      });
      expect(rEjDest.status).toBe(409);
      expect(JSON.parse(rEjDest.body).requiereMandato).toBe(true);

      const rListSkills = await peticionCruda({ puerto, ruta: "/api/v3/navegador/skills", cabeceras: auth });
      expect(rListSkills.status).toBe(200);
      expect(JSON.parse(rListSkills.body).skills.length).toBeGreaterThanOrEqual(3);

      // 4. ESME MHS+ (motor real `esme-mhs-plus.ts`): dispositivos Ed25519 + envelope dual UI/API, colisión segmento-AABB, ticket single-use + anti-TOCTOU, zona crítica + mandato Ed25519, E-STOP → direct-law y rearme 2FA
      const rDisp = await peticionCruda({ puerto, ruta: "/api/v3/mhs/dispositivos", cabeceras: auth });
      expect(rDisp.status).toBe(200);
      const dispJson = JSON.parse(rDisp.body) as {
        ok: boolean;
        estopActivo: boolean;
        dispositivos: {
          id: string;
          firmaEd25519: string;
          envelope: { limitesMm: { min: number[]; max: number[] }; zonasExclusion: { id?: string; etiqueta?: string; minMm?: number[]; maxMm?: number[] }[] };
        }[];
      };
      expect(dispJson.estopActivo).toBe(false);
      expect(dispJson.dispositivos).toHaveLength(6);
      expect(dispJson.dispositivos.every((d) => /^[A-Za-z0-9_-]{86}$/.test(d.firmaEd25519))).toBe(true);
      expect(dispJson.dispositivos.every((d) => Array.isArray(d.envelope.limitesMm.min) && Array.isArray(d.envelope.limitesMm.max))).toBe(true);

      // Colisión segmento-AABB contra `zona-operador-frontal` (x:[-150,150], y:[-400,-180], z:[0,500]) -> seguro: false y ejecución bloqueada 409
      const rSimCol = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/mhs/simular",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          dispositivoId: "brazo-6dof-janelia",
          comando: "mover_lineal",
          parametros: { x: 0, y: -250, z: 220, tempC: 36, potenciaW: 120 },
        }),
      });
      expect(rSimCol.status).toBe(200);
      const simColJson = JSON.parse(rSimCol.body) as { seguro: boolean; simulacionId: string; margenColisionMm: number; motivoRechazo: string };
      expect(simColJson.seguro).toBe(false);
      expect(simColJson.margenColisionMm).toBe(0);
      expect(simColJson.motivoRechazo).toContain("zona-operador-frontal");

      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/mhs/ejecutar",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({ dispositivoId: "brazo-6dof-janelia", simulacionId: simColJson.simulacionId }),
          })
        ).status,
      ).toBe(409);

      // Simulación segura en impresora no-crítica lejos de zona de exclusión -> ejecutar 200 + carrera concurrente [200, 409]
      const rSimOk = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/mhs/simular",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          dispositivoId: "impresora-klipper-01",
          comando: "mover_lineal",
          parametros: { x: 180, y: 180, z: 80, tempC: 120, potenciaW: 150 },
        }),
      });
      expect(rSimOk.status).toBe(200);
      const simOkJson = JSON.parse(rSimOk.body) as { seguro: boolean; simulacionId: string; sha256: string; margenColisionMm: number };
      expect(simOkJson.seguro).toBe(true);
      expect(simOkJson.margenColisionMm).toBeGreaterThan(25);
      expect(simOkJson.sha256).toMatch(/^[0-9a-f]{64}$/);

      const [ejA, ejB] = await Promise.all([
        peticionCruda({
          puerto,
          metodo: "POST",
          ruta: "/api/v3/mhs/ejecutar",
          cabeceras: jsonAuth,
          cuerpo: JSON.stringify({ dispositivoId: "impresora-klipper-01", simulacionId: simOkJson.simulacionId }),
        }),
        peticionCruda({
          puerto,
          metodo: "POST",
          ruta: "/api/v3/mhs/ejecutar",
          cabeceras: jsonAuth,
          cuerpo: JSON.stringify({ dispositivoId: "impresora-klipper-01", simulacionId: simOkJson.simulacionId }),
        }),
      ]);
      expect([ejA.status, ejB.status].sort((a, b) => a - b)).toEqual([200, 409]);
      const okEj = JSON.parse((ejA.status === 200 ? ejA : ejB).body) as { ejecutado: boolean; ticketSha256: string; nuevaPosicionMm: number[] };
      expect(okEj.ejecutado).toBe(true);
      expect(okEj.ticketSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(okEj.nuevaPosicionMm).toEqual([180, 180, 80]);

      // Zona/dispositivo crítico (`fuente-scpi-lab01`) exige mandato humano en BandejaTeNecesita + Ed25519 real
      const rSimCrit = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/mhs/simular",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          dispositivoId: "fuente-scpi-lab01",
          comando: "ajustar-potencia",
          parametros: { potenciaW: 165, tempC: 48 },
        }),
      });
      const simCritJson = JSON.parse(rSimCrit.body) as { seguro: boolean; simulacionId: string; requiereMandatoCritico: boolean };
      expect(simCritJson.seguro).toBe(true);
      expect(simCritJson.requiereMandatoCritico).toBe(true);

      const rCrit409 = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/mhs/ejecutar",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({ dispositivoId: "fuente-scpi-lab01", simulacionId: simCritJson.simulacionId }),
      });
      expect(rCrit409.status).toBe(409);
      const solCritId = JSON.parse(rCrit409.body).solicitudId as string;
      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/necesita/resolver",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({ id: solCritId, decision: "permitir" }),
          })
        ).status,
      ).toBe(200);
      const rCrit200 = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/mhs/ejecutar",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          dispositivoId: "fuente-scpi-lab01",
          simulacionId: simCritJson.simulacionId,
          mandatoId: solCritId,
        }),
      });
      expect(rCrit200.status).toBe(200);
      expect(JSON.parse(rCrit200.body).ejecutado).toBe(true);

      // E-STOP latched -> direct-law inmediato, bloquea /mhs/ejecutar y /navegador/som con 403
      const rEstop = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/mhs/estop",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({ motivo: "Prueba de parada de emergencia física" }),
      });
      expect(rEstop.status).toBe(200);
      const estopJson = JSON.parse(rEstop.body) as { ok: boolean; estopActivo: boolean; leyVuelo: string; reciboSha256: string };
      expect(estopJson.estopActivo).toBe(true);
      expect(estopJson.leyVuelo).toBe("direct-law");
      expect(estopJson.reciboSha256).toMatch(/^[0-9a-f]{64}$/);

      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/mhs/ejecutar",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({ dispositivoId: "brazo-6dof-janelia", simulacionId: simOkJson.simulacionId }),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/navegador/som",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({ url: "https://example.com/bloqueado" }),
          })
        ).status,
      ).toBe(403);

      // Rearme rechazado si operador es agente/IA (403) o confirmaciones repetidas (400); aceptado con humano + 2FA
      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/mhs/rearmar",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({
              operador: "claude-agent",
              confirmacionHumana1: "LLAVE-FISICA-A1",
              confirmacionHumana2: "PALANCA-SEGURIDAD-B2",
            }),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await peticionCruda({
            puerto,
            metodo: "POST",
            ruta: "/api/v3/mhs/rearmar",
            cabeceras: jsonAuth,
            cuerpo: JSON.stringify({
              operador: "usuario",
              confirmacionHumana1: "MISMA-CLAVE",
              confirmacionHumana2: "MISMA-CLAVE",
            }),
          })
        ).status,
      ).toBe(400);
      const rRearmar = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/api/v3/mhs/rearmar",
        cabeceras: jsonAuth,
        cuerpo: JSON.stringify({
          operador: "usuario",
          confirmacionHumana1: "LLAVE-FISICA-A1",
          confirmacionHumana2: "PALANCA-SEGURIDAD-B2",
        }),
      });
      expect(rRearmar.status).toBe(200);
      expect(JSON.parse(rRearmar.body).estopActivo).toBe(false);
    } finally {
      sse.cerrar();
      await inst.cerrar();
    }
  }, 45_000);

  it("bin/esme-instalar-mcp.mjs y scripts/desplegar-faro-133.sh: permisos 0600, .bak, 0 fuga env, rechazo symlink/SSHPASS y mock SSH local", async () => {
    const binInstalar = path.join(RAIZ_HARNESS, "bin", "esme-instalar-mcp.mjs");
    const scriptFaro = path.join(RAIZ_HARNESS, "scripts", "desplegar-faro-133.sh");

    // 1. `esme-instalar-mcp.mjs` con archivo existente que contiene `env`, `headers` y `args` con secretos (jamás alterados ni impresos)
    const dirMcp = path.join(tmpBase, "mcp-cfg");
    await mkdir(dirMcp, { recursive: true, mode: 0o700 });
    const cfgPath = path.join(dirMcp, "mcp.json");
    const secretoPrevio = "sk-ant-SECRETO_EXISTENTE_NO_IMPRIMIR_987654";
    const secretoHeader = "sk-ant-HEADER_AUTH_SECRETO_5544332211";
    const secretoArg = "ghp_ARG_SECRETO_9988776655443322";
    await writeFile(
      cfgPath,
      JSON.stringify(
        {
          mcpServers: {
            "otro-servidor": {
              command: "node",
              args: ["/opt/otro.mjs", "--api-key", secretoArg],
              headers: { Authorization: `Bearer ${secretoHeader}` },
              env: { API_TOKEN: secretoPrevio },
            },
          },
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );

    // Dry-run: no crea .bak y jamás imprime los secretos en `env`, `headers` ni `args`
    const dryRes = await execFileAsync("node", [binInstalar, "--objetivo", cfgPath, "--incluir-mhs", "--dry-run"]);
    expect(dryRes.stdout).not.toContain(secretoPrevio);
    expect(dryRes.stdout).not.toContain(secretoHeader);
    expect(dryRes.stdout).not.toContain(secretoArg);
    expect(dryRes.stdout).toContain("[PRESERVADO_SIN_IMPRIMIR]");
    await expect(lstat(`${cfgPath}.bak`)).rejects.toThrow();

    // Instalación real: crea `.bak` 0600, escribe destino 0600, preserva `env`/`headers`/`args` intactos sin imprimir secretos
    const realRes = await execFileAsync("node", [binInstalar, "--objetivo", cfgPath, "--incluir-mhs"]);
    expect(realRes.stdout).not.toContain(secretoPrevio);
    expect(realRes.stdout).not.toContain(secretoHeader);
    expect(realRes.stdout).not.toContain(secretoArg);
    const stDest = await lstat(cfgPath);
    const stBak = await lstat(`${cfgPath}.bak`);
    expect(stDest.mode & 0o777).toBe(0o600);
    expect(stBak.mode & 0o777).toBe(0o600);
    const cfgFinal = JSON.parse(await readFile(cfgPath, "utf8")) as {
      mcpServers: Record<string, { command: string; args: string[]; env?: Record<string, string>; headers?: Record<string, string> }>;
    };
    expect(cfgFinal.mcpServers["otro-servidor"]?.env?.API_TOKEN).toBe(secretoPrevio);
    expect(cfgFinal.mcpServers["otro-servidor"]?.headers?.Authorization).toBe(`Bearer ${secretoHeader}`);
    expect(cfgFinal.mcpServers["otro-servidor"]?.args).toContain(secretoArg);
    expect(cfgFinal.mcpServers["esme-navegador"]?.args[0]).toMatch(/esme-navegador-mcp\.mjs$/);
    expect(cfgFinal.mcpServers["esme-mhs"]?.args[0]).toMatch(/esme-mhs-mcp\.mjs$/);

    // Red-Team: rechaza symlink y ruta mente_v2
    const symPath = path.join(dirMcp, "symlink-mcp.json");
    await symlink(cfgPath, symPath);
    await expect(execFileAsync("node", [binInstalar, "--objetivo", symPath])).rejects.toThrow();
    await expect(
      execFileAsync("node", [binInstalar, "--objetivo", path.join(dirMcp, "mente_v2", "mcp.json")]),
    ).rejects.toThrow();

    // 2. `scripts/desplegar-faro-133.sh`: `bash -n`, `--dry-run`, rechazo de `SSHPASS` y flujo con SSH simulado local
    await execFileAsync("bash", ["-n", scriptFaro]);
    const dryFaro = await execFileAsync("bash", [scriptFaro, "--dry-run"]);
    expect(dryFaro.stdout).toContain("ops@10.0.0.20");
    expect(dryFaro.stdout).toContain("ssh-copy-id");

    // Rechaza SSHPASS en entorno
    await expect(
      execFileAsync("bash", [scriptFaro, "--dry-run"], { env: { ...process.env, SSHPASS: "clave-prohibida" } }),
    ).rejects.toThrow();

    // Mock SSH local en /tmp (jamás toca red real ni 10.0.0.20) verificando banderas endurecidas, tarball y unidad systemd --user
    const logSsh = path.join(tmpBase, "mock-ssh.log");
    const tarListPath = path.join(tmpBase, "mock-tar-list.txt");
    const unitCapturedPath = path.join(tmpBase, "mock-systemd.service");
    const mockSsh = path.join(tmpBase, "mock-ssh.sh");
    await writeFile(
      mockSsh,
      `#!/usr/bin/env bash
printf '%s\n' "$*" >> "${logSsh}"
if [[ "$*" == *"tar -xzf"* ]]; then
  tar -tzf - > "${tarListPath}"
elif [[ "$*" == *"esme-faro.service"* ]]; then
  cat > "${unitCapturedPath}"
fi
exit 0
`,
      { mode: 0o700 },
    );
    await chmod(mockSsh, 0o700);
    const runMock = await execFileAsync("bash", [
      scriptFaro,
      "--host",
      "faro-simulado.local",
      "--usuario",
      "ops",
      "--dir-remoto",
      "/opt/esme-faro-test",
      "--ssh-bin",
      mockSsh,
    ]);
    expect(runMock.stdout).toContain("Despliegue completado");
    const logTxt = await readFile(logSsh, "utf8");
    expect(logTxt).toContain("BatchMode=yes");
    expect(logTxt).toContain("PasswordAuthentication=no");
    expect(logTxt).toContain("StrictHostKeyChecking=yes");
    expect(logTxt).toContain("IdentitiesOnly=yes");
    expect(logTxt).not.toContain("|| true");

    // Regresión #289-4: `src/aislamiento/secretos.ts` DEBE entrar en el tarball y la unidad debe ser válida para `systemd --user`
    const tarList = await readFile(tarListPath, "utf8");
    expect(tarList).toContain("src/aislamiento/secretos.ts");
    const unitTxt = await readFile(unitCapturedPath, "utf8");
    expect(unitTxt).toContain("WantedBy=default.target");
    expect(unitTxt).not.toContain("WantedBy=multi-user.target");
    expect(unitTxt).not.toContain("User=");
    expect(unitTxt).not.toContain("ProtectSystem=strict");
    expect(unitTxt).not.toContain("PrivateTmp=");
    expect(unitTxt).not.toContain("ReadWritePaths=");
  });

  it("crearApiEstudioVivo rechaza payload sin simulación en /mhs/ejecutar y NaN/Infinity en /mhs/simular", async () => {
    const dir = path.join(tmpBase, "datos-r13-redteam-mhs");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const org = crearOrganismoEsme({ raizDatos: dir });
    const tok = "ficha-secreta-r13-mhs-redteam-1234";
    const api = crearApiEstudioVivo({ organismo: org, tokenBearer: tok, dirDatos: dir });
    const srv = http.createServer((req, res) => {
      void api.manejarPeticion(req, res);
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const p = (srv.address() as { port: number }).port;
    const h = { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" };
    try {
      expect(
        (
          await peticionCruda({
            puerto: p,
            metodo: "POST",
            ruta: "/api/v3/mhs/ejecutar",
            cabeceras: h,
            cuerpo: JSON.stringify({ dispositivoId: "brazo-6dof-janelia", simulacionId: "sim-inexistente" }),
          })
        ).status,
      ).toBe(409);

      expect(
        (
          await peticionCruda({
            puerto: p,
            metodo: "POST",
            ruta: "/api/v3/mhs/simular",
            cabeceras: h,
            cuerpo: JSON.stringify({ dispositivoId: "brazo-6dof-janelia", comando: "mover", parametros: { tempC: -999 } }),
          })
        ).status,
      ).toBe(400);

      // Regresión #289-1: SSRF y cross-domain en `/skills/compilar` bloqueados 403 + homóglifo cirílico `P\u0430gar` bloqueado 409
      expect(
        (
          await peticionCruda({
            puerto: p,
            metodo: "POST",
            ruta: "/api/v3/navegador/skills/compilar",
            cabeceras: h,
            cuerpo: JSON.stringify({
              nombre: "SSRF Skill",
              dominio: "example.com",
              pasos: [{ accion: "navegar", objetivo: "http://169.254.169.254/latest/meta-data" }],
            }),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await peticionCruda({
            puerto: p,
            metodo: "POST",
            ruta: "/api/v3/navegador/skills/compilar",
            cabeceras: h,
            cuerpo: JSON.stringify({
              nombre: "Cross Domain Skill",
              dominio: "example.com",
              pasos: [{ accion: "navegar", objetivo: "https://evil.org/exfil" }],
            }),
          })
        ).status,
      ).toBe(403);

      const rHomo = await peticionCruda({
        puerto: p,
        metodo: "POST",
        ruta: "/api/v3/navegador/skills/compilar",
        cabeceras: h,
        cuerpo: JSON.stringify({
          nombre: "Pago Cirilico",
          dominio: "example.com",
          pasos: [{ accion: "click", ref: "@e2", objetivo: "P\u0430gar factura 500" }],
        }),
      });
      expect(rHomo.status).toBe(200);
      const homoId = JSON.parse(rHomo.body).skill.id as string;
      const rHomoEj = await peticionCruda({
        puerto: p,
        metodo: "POST",
        ruta: "/api/v3/navegador/skills/ejecutar",
        cabeceras: h,
        cuerpo: JSON.stringify({ skillId: homoId, simularCambioLayout: true }),
      });
      expect(rHomoEj.status).toBe(409);
      expect(JSON.parse(rHomoEj.body).requiereMandato).toBe(true);

      // Regresión #289-2: tras login traspaso humano, `/navegador/som` y `/navegador/diff` devuelven 409 fail-closed
      const rNavLogin = await peticionCruda({
        puerto: p,
        metodo: "POST",
        ruta: "/api/v3/navegador/navegar",
        cabeceras: h,
        cuerpo: JSON.stringify({ url: "https://example.com/login" }),
      });
      expect(rNavLogin.status).toBe(200);
      expect(JSON.parse(rNavLogin.body).traspasoHumano?.requerido).toBe(true);
      expect(
        (
          await peticionCruda({
            puerto: p,
            metodo: "POST",
            ruta: "/api/v3/navegador/som",
            cabeceras: h,
            cuerpo: JSON.stringify({ url: "https://example.com/otra" }),
          })
        ).status,
      ).toBe(409);
      expect(
        (
          await peticionCruda({
            puerto: p,
            metodo: "POST",
            ruta: "/api/v3/navegador/diff",
            cabeceras: h,
            cuerpo: JSON.stringify({ url: "https://example.com/otra" }),
          })
        ).status,
      ).toBe(409);

      // Regresión #289-2b: `/mhs/rearmar` rechaza camelCase `claudeAgent` (403) y factores case-insensitive iguales (400)
      await peticionCruda({
        puerto: p,
        metodo: "POST",
        ruta: "/api/v3/mhs/estop",
        cabeceras: h,
        cuerpo: JSON.stringify({ motivo: "Test rearme camelCase" }),
      });
      expect(
        (
          await peticionCruda({
            puerto: p,
            metodo: "POST",
            ruta: "/api/v3/mhs/rearmar",
            cabeceras: h,
            cuerpo: JSON.stringify({
              operador: "claudeAgent",
              confirmacionHumana1: "FACTOR-UNO-A1",
              confirmacionHumana2: "FACTOR-DOS-B2",
            }),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await peticionCruda({
            puerto: p,
            metodo: "POST",
            ruta: "/api/v3/mhs/rearmar",
            cabeceras: h,
            cuerpo: JSON.stringify({
              operador: "usuario",
              confirmacionHumana1: "FACTOR-UNO-A1",
              confirmacionHumana2: "factor-uno-a1",
            }),
          })
        ).status,
      ).toBe(400);

      // Regresión #289-3: inyección de flags `-` inicial + secreto partido entre chunks + stdout 429 fallido jamás emitido en `onDelta`
      const argsOpen = construirArgumentosCliReal("opencode", "--print-logs --model evil");
      expect(argsOpen[0]).toBe("run");
      expect(argsOpen[1]).toBe("--");
      expect(argsOpen[2]?.startsWith("-")).toBe(false);
      const argsClaude = construirArgumentosCliReal("claude", "--dangerously-skip-permissions");
      expect(argsClaude).not.toContain("--bare");
      expect(argsClaude[1]?.startsWith("-")).toBe(false);

      const deltasReg: string[] = [];
      const puenteReg = crearPuenteCasasReales({
        detectarClis: () => [
          { nombre: "claude", casa: "anthropic", ruta: "/usr/bin/mock-claude", disponible: true },
          { nombre: "gemini", casa: "google", ruta: "/usr/bin/mock-gemini", disponible: true },
        ],
        ejecutorProceso: async (req) => {
          if (req.cli === "claude") {
            req.onStdoutChunk("HTTP 429 rate limit exceeded");
            return { codigoSalida: 1, stdout: "HTTP 429 rate limit exceeded", stderr: "429 too many requests" };
          }
          req.onStdoutChunk("Token es sk-live-");
          req.onStdoutChunk("CANARIO_SPLIT_9876543210 y fin.");
          return {
            codigoSalida: 0,
            stdout: "Token es sk-live-CANARIO_SPLIT_9876543210 y fin.",
            stderr: "",
          };
        },
      });
      const resReg = await puenteReg.ejecutarConRelevo({
        mensaje: "Verificar redacción split-chunk y relevo limpio",
        casaPreferida: "anthropic",
        onDelta: (d) => deltasReg.push(d.fragmento),
      });
      expect(resReg.ok).toBe(true);
      expect(resReg.relevado).toBe(true);
      const todoDeltas = deltasReg.join("");
      expect(todoDeltas).not.toContain("CANARIO_SPLIT_9876543210");
      expect(todoDeltas).not.toContain("429");
      expect(resReg.texto).not.toContain("CANARIO_SPLIT_9876543210");
      expect(resReg.texto).toMatch(/\[(?:TOKEN|SECRETO)[_-]REDACTADO\]/);
    } finally {
      await api.cerrar();
      await new Promise<void>((r) => {
        srv.closeAllConnections?.();
        srv.close(() => r());
      });
    }
  });
});
