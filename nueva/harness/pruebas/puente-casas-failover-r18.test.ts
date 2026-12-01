// Pruebas R18: Auditoría y blindaje del relevo automático multi-casa (`claude`, `gemini`, `qwen`, `opencode`)
// en `src/servidor/puente-casas-reales.ts`:
//  1. Cadena completa de relevo 4-casas ante 429, RESOURCE_EXHAUSTED (JSON >320 chars), 529, Throttling.RateQuota,
//     Insufficient Balance, timeout y negativas de política — en ambos sentidos y aceptando `casaPreferida` por casa o CLI.
//  2. Cero falsos positivos en respuestas técnicas legítimas que explican HTTP 429 / rate limit / RESOURCE_EXHAUSTED.
//  3. Resiliencia ante excepciones/rechazos del ejecutor y watchdog de timeout ante ejecutores colgados.
//  4. Cero fuga de secretos en TODOS los vectores (prompt→argv, chunks partidos, stderr, excepciones, `onDelta`, `error`, env).
//  5. Enfriamiento temporal por cuota/429 con reloj determinista y preservación garantizada como último recurso.
//  6. Ejecución REAL de subprocesos OS (`spawn` con `shell: false`): timeout matando árbol de procesos con hijo colgado,
//     streaming UTF-8 multibyte sin corrupción, tope de salida en bytes y aislamiento real de `process.env`.
//  7. Detección real fail-closed (incluyendo `gemini`/`qwen` bajo `mise` con `PATH` mínimo) + bloqueo `/tmp`/`/dev/shm`/world-writable.
import { chmod, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  construirArgumentosCliReal,
  crearPuenteCasasReales,
  detectarClisCasasReales,
  redactarSecretosPuenteCasas,
  type InfoCliDetectado,
} from "../src/servidor/puente-casas-reales.js";

const TODAS_LAS_CASAS: readonly InfoCliDetectado[] = [
  { nombre: "claude", casa: "anthropic", ruta: "/usr/local/bin/claude", disponible: true },
  { nombre: "gemini", casa: "google", ruta: "/usr/local/bin/gemini", disponible: true },
  { nombre: "qwen", casa: "qwen", ruta: "/usr/local/bin/qwen", disponible: true },
  { nombre: "opencode", casa: "deepseek", ruta: "/usr/local/bin/opencode", disponible: true },
];

describe("R18 · Puente Casas Reales — Relevo automático 4-casas, timeout real y cero fugas", () => {
  const dirTmp = path.join(os.tmpdir(), `esme-r18-failover-${process.pid}-${Date.now()}`);

  beforeAll(async () => {
    await mkdir(dirTmp, { recursive: true, mode: 0o700 });
  });

  afterAll(async () => {
    await rm(dirTmp, { recursive: true, force: true });
  });

  it("relevo completo 4-casas (claude 429 → gemini RESOURCE_EXHAUSTED JSON >320B → qwen Throttling/timeout → opencode OK) sin perder el turno ni filtrar errores en onDelta", async () => {
    const deltas: { fragmento: string; casa: string }[] = [];
    const pasos: string[] = [];
    const ordenInvocado: string[] = [];

    const jsonGeminiLargo = JSON.stringify({
      error: {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        message:
          "Resource has been exhausted (e.g. check quota). Detailed diagnostics payload exceeding 320 characters to verify that structured JSON errors with exit code 0 are never mistaken for a valid assistant answer even when verbose metadata is attached by the provider CLI.",
        details: [{ reason: "RATE_LIMIT_EXCEEDED", domain: "generativelanguage.googleapis.com" }],
      },
    });
    expect(jsonGeminiLargo.length).toBeGreaterThan(320);

    const puente = crearPuenteCasasReales({
      detectarClis: () => TODAS_LAS_CASAS,
      ejecutorProceso: async (req) => {
        ordenInvocado.push(req.cli);
        if (req.cli === "claude") {
          req.onStdoutChunk("HTTP 429 rate_limit_error con ya29.CANARIO_FALLIDO_CLAUDE_999999999");
          return {
            codigoSalida: 1,
            stdout: "HTTP 429 rate_limit_error con ya29.CANARIO_FALLIDO_CLAUDE_999999999",
            stderr: "",
          };
        }
        if (req.cli === "gemini") {
          // Sale con código 0 pero devuelve JSON de error RESOURCE_EXHAUSTED >320 caracteres
          return { codigoSalida: 0, stdout: jsonGeminiLargo, stderr: "" };
        }
        if (req.cli === "qwen") {
          return {
            codigoSalida: 124,
            stdout: "",
            stderr: "Throttling.RateQuota: request timed out",
            agotado: true,
          };
        }
        // opencode (deepseek) rescata el turno
        req.onStdoutChunk("Turno rescatado ");
        req.onStdoutChunk("íntegramente por OpenCode/DeepSeek.");
        return {
          codigoSalida: 0,
          stdout: "Turno rescatado íntegramente por OpenCode/DeepSeek.",
          stderr: "",
        };
      },
    });

    const res = await puente.ejecutarConRelevo({
      mensaje: "Sintetiza el plan de despliegue de hoy",
      casaPreferida: "anthropic",
      onDelta: (d) => deltas.push({ fragmento: d.fragmento, casa: d.casa }),
      onPaso: (p) => pasos.push(p.paso),
    });

    expect(res.ok).toBe(true);
    expect(res.relevado).toBe(true);
    expect(res.casaUsada).toBe("deepseek");
    expect(res.cliUsado).toBe("opencode");
    expect(ordenInvocado).toEqual(["claude", "gemini", "qwen", "opencode"]);
    expect(res.intentos).toHaveLength(4);
    expect(res.intentos[0]).toMatchObject({ cli: "claude", ok: false, esCuotaO429: true });
    expect(res.intentos[0]?.motivoFallo).toContain("429");
    expect(res.intentos[0]?.motivoFallo).not.toContain("CANARIO_FALLIDO_CLAUDE");
    expect(res.intentos[1]).toMatchObject({ cli: "gemini", ok: false, esCuotaO429: true });
    expect(res.intentos[2]).toMatchObject({ cli: "qwen", ok: false, esCuotaO429: true });
    expect(res.intentos[3]).toMatchObject({ cli: "opencode", ok: true });

    // `onDelta` solo contiene la respuesta ganadora de `opencode`, jamás los errores de las 3 casas caídas
    expect(deltas.every((d) => d.casa === "deepseek")).toBe(true);
    const textoDeltas = deltas.map((d) => d.fragmento).join("");
    expect(textoDeltas).toBe("Turno rescatado íntegramente por OpenCode/DeepSeek.");
    expect(textoDeltas).not.toContain("429");
    expect(textoDeltas).not.toContain("RESOURCE_EXHAUSTED");
    expect(textoDeltas).not.toContain("CANARIO_FALLIDO_CLAUDE");
    expect(pasos.some((p) => p.includes("Relevo automático completado con opencode"))).toBe(true);
  });

  it("casaPreferida acepta nombre de CLI (opencode/qwen/gemini/claude) y releva ante 529, Insufficient Balance, Credit balance y negativas de política", async () => {
    const orden: string[] = [];
    const puente = crearPuenteCasasReales({
      detectarClis: () => TODAS_LAS_CASAS,
      ejecutorProceso: async (req) => {
        orden.push(req.cli);
        if (req.cli === "opencode") {
          return { codigoSalida: 0, stdout: "Insufficient Balance. Please recharge your account.", stderr: "" };
        }
        if (req.cli === "claude") {
          return {
            codigoSalida: 0,
            stdout: "API Error: 529 Overloaded. Your credit balance is too low to access the API.",
            stderr: "",
          };
        }
        if (req.cli === "gemini") {
          return {
            codigoSalida: 0,
            stdout:
              "I'm sorry, I cannot assist with this request due to content safety policy restrictions. " +
              "Additional boilerplate text pushing total length well past four hundred characters ".repeat(5),
            stderr: "",
          };
        }
        return { codigoSalida: 0, stdout: "Respuesta completa y verificada desde Qwen.", stderr: "" };
      },
    });

    const res = await puente.ejecutarConRelevo({
      mensaje: "Audita el módulo de pagos",
      casaPreferida: "opencode", // nombre CLI en vez de "deepseek"
    });

    expect(res.ok).toBe(true);
    expect(res.relevado).toBe(true);
    expect(res.cliUsado).toBe("qwen");
    expect(res.casaUsada).toBe("qwen");
    expect(orden).toEqual(["opencode", "claude", "gemini", "qwen"]);
    expect(res.intentos.slice(0, 3).every((i) => !i.ok && i.esCuotaO429)).toBe(true);
  });

  it("cero falsos positivos: explicaciones técnicas legítimas sobre HTTP 429, rate limit o RESOURCE_EXHAUSTED se aceptan en el primer intento", async () => {
    const respuestasLegitimas = [
      "Para manejar HTTP 429 (rate limit) en producción, aplica backoff exponencial con Retry-After y relevo entre casas.",
      "El error RESOURCE_EXHAUSTED de Google Cloud indica que superaste la cuota del proyecto; revisa tus límites en consola.",
      "```ts\nif (res.status === 429) throw new Error('rate limit exceeded');\n```\nUsa este patrón para reintentos seguros.",
      "Si un modelo responde 'I cannot assist', Esme hace relevo automático a otra casa sin contar el turno como éxito.",
    ];

    for (const textoValido of respuestasLegitimas) {
      const puente = crearPuenteCasasReales({
        detectarClis: () => TODAS_LAS_CASAS,
        ejecutorProceso: async () => ({ codigoSalida: 0, stdout: textoValido, stderr: "" }),
      });
      const res = await puente.ejecutarConRelevo({
        mensaje: "¿Cómo manejo errores 429?",
        casaPreferida: "claude",
      });
      expect(res.ok).toBe(true);
      expect(res.relevado).toBe(false);
      expect(res.intentos).toHaveLength(1);
      expect(res.texto).toBe(textoValido);
    }
  });

  it("resiliencia ante excepciones/rechazos del ejecutor y watchdog de timeout ante ejecutores colgados", async () => {
    const orden: string[] = [];
    let senalColgadoAbortada = false;

    const puente = crearPuenteCasasReales({
      detectarClis: () => TODAS_LAS_CASAS,
      ejecutorProceso: async (req) => {
        orden.push(req.cli);
        if (req.cli === "claude") {
          throw new Error("ENOENT spawn fallo con clave sk_live_CANARIO_EXCEPCION_9999999999");
        }
        if (req.cli === "gemini") {
          // Simula un proceso/ejecutor completamente colgado que ignora `req.timeoutMs`
          return await new Promise((_resolve) => {
            req.signal?.addEventListener("abort", () => {
              senalColgadoAbortada = true;
            });
          });
        }
        return { codigoSalida: 0, stdout: "Rescate rápido de Qwen tras crash y timeout.", stderr: "" };
      },
    });

    const t0 = Date.now();
    const res = await puente.ejecutarConRelevo({
      mensaje: "Ejecuta diagnóstico resiliente",
      casaPreferida: "anthropic",
      timeoutMs: 500,
    });
    const elapsed = Date.now() - t0;

    expect(res.ok).toBe(true);
    expect(res.relevado).toBe(true);
    expect(res.cliUsado).toBe("qwen");
    expect(orden).toEqual(["claude", "gemini", "qwen"]);
    expect(senalColgadoAbortada).toBe(true);
    expect(elapsed).toBeLessThan(3_000);
    expect(res.intentos[0]?.motivoFallo).not.toContain("CANARIO_EXCEPCION");
    expect(res.intentos[1]).toMatchObject({ cli: "gemini", ok: false, esCuotaO429: true });
  });

  it("enfriamiento (cooldown) por 429 con reloj inyectado: evita golpear casas saturadas, respeta casaPreferida y preserva último recurso", async () => {
    let relojMs = Date.parse("2026-11-29T20:00:00.000Z");
    let claudeSaturado = true;
    let restoSaturado = false;
    const historialLlamadas: string[] = [];

    const puente = crearPuenteCasasReales({
      detectarClis: () => TODAS_LAS_CASAS,
      cooldownCuotaMs: 30_000,
      ahora: () => new Date(relojMs),
      ejecutorProceso: async (req) => {
        historialLlamadas.push(req.cli);
        if (req.cli === "claude") {
          if (claudeSaturado) {
            return { codigoSalida: 1, stdout: "", stderr: "429 Too Many Requests" };
          }
          return { codigoSalida: 0, stdout: "Claude recuperado.", stderr: "" };
        }
        if (restoSaturado) {
          return { codigoSalida: 1, stdout: "", stderr: "503 Service Unavailable" };
        }
        return { codigoSalida: 0, stdout: `Respuesta sana de ${req.cli}.`, stderr: "" };
      },
    });

    // Turno 1 (auto): claude 429 → relevo a gemini; claude entra en cooldown
    const r1 = await puente.ejecutarConRelevo({ mensaje: "Turno 1" });
    expect(r1.ok).toBe(true);
    expect(r1.relevado).toBe(true);
    expect(r1.cliUsado).toBe("gemini");
    expect(puente.obtenerCooldownsActivos().some((c) => c.cli === "claude" && c.restanteMs === 30_000)).toBe(true);

    // Turno 2 (auto, +5s dentro de cooldown): salta directo a gemini sin golpear claude
    relojMs += 5_000;
    historialLlamadas.length = 0;
    const r2 = await puente.ejecutarConRelevo({ mensaje: "Turno 2" });
    expect(r2.ok).toBe(true);
    expect(r2.relevado).toBe(false);
    expect(r2.cliUsado).toBe("gemini");
    expect(historialLlamadas).toEqual(["gemini"]);

    // Turno 3 (auto, +5s): gemini/qwen/opencode caen todos, pero claude sigue elegible como último recurso y se recupera
    relojMs += 5_000;
    claudeSaturado = false;
    restoSaturado = true;
    historialLlamadas.length = 0;
    const r3 = await puente.ejecutarConRelevo({ mensaje: "Turno 3 último recurso" });
    expect(r3.ok).toBe(true);
    expect(r3.relevado).toBe(true);
    expect(r3.cliUsado).toBe("claude");
    expect(historialLlamadas).toEqual(["gemini", "qwen", "opencode", "claude"]);
    // Al responder OK, su cooldown se limpia de inmediato
    expect(puente.obtenerCooldownsActivos().some((c) => c.cli === "claude")).toBe(false);

    // Turno 4: si vuelve a estar en cooldown pero se pide `casaPreferida: "claude"`, respeta al usuario y prueba primero
    restoSaturado = false;
    claudeSaturado = true;
    await puente.ejecutarConRelevo({ mensaje: "Saturar claude de nuevo", casaPreferida: "claude" });
    expect(puente.obtenerCooldownsActivos().some((c) => c.cli === "claude")).toBe(true);
    historialLlamadas.length = 0;
    const r4 = await puente.ejecutarConRelevo({ mensaje: "Pref explícita", casaPreferida: "claude" });
    expect(r4.ok).toBe(true);
    expect(historialLlamadas[0]).toBe("claude");
    expect(r4.cliUsado).toBe("gemini");

    // Tras expirar el cooldown (+31s), claude vuelve a quedar libre en modo auto
    relojMs += 31_000;
    expect(puente.obtenerCooldownsActivos().some((c) => c.cli === "claude")).toBe(false);
  });

  it("cero fuga de secretos en TODOS los vectores (prompt→argv, split-chunks, stderr, error final) y redacción exhaustiva", async () => {
    const canarios = [
      "sk-ant-CANARIO_ANTHROPIC_000001",
      "sk-proj-CANARIO_OPENAI_000002",
      "sk_live_CANARIO_STRIPE_000003",
      "ya29.CANARIO_GOOGLE_OAUTH_0000000004",
      "esme_usr_CANARIO_SESION_000005",
      "ghp_CANARIO_GITHUB_0000000006",
      "npm_CANARIO_NPM_000000000007",
      "hf_CANARIO_HUGGING_000000008",
      "AIzaSyCANARIO_GEMINI_API_KEY_000009",
      "postgres://admin:CANARIO_DB_PASS_10@db.local:5432/esme",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA_CANARIO_PEM_11\n-----END RSA PRIVATE KEY-----",
    ];
    for (const c of canarios) {
      const red = redactarSecretosPuenteCasas(`dato: ${c}`);
      expect(red).not.toContain("CANARIO_");
    }

    // `construirArgumentosCliReal` elimina TODOS los NUL/controles (no solo el primero), nunca pasa `--bare` y redacta secretos
    const argsClaude = construirArgumentosCliReal(
      "claude",
      "\x00--bare\x00 con \x1b[31m esme_usr_CANARIO_ARGV_123456789 \x00 fin",
    );
    expect(argsClaude).not.toContain("--bare");
    expect(argsClaude.join(" ")).not.toContain("\x00");
    expect(argsClaude.join(" ")).not.toContain("\x1b");
    expect(argsClaude.join(" ")).not.toContain("CANARIO_ARGV");
    expect(argsClaude[1]?.startsWith("-")).toBe(false);

    // Secreto en el prompt jamás llega en `args` a ningún CLI + secreto partido entre chunks jamás fuga en `onDelta` ni `texto`
    const argsVistos: string[] = [];
    const deltas: string[] = [];
    const puente = crearPuenteCasasReales({
      detectarClis: () => TODAS_LAS_CASAS,
      ejecutorProceso: async (req) => {
        argsVistos.push(req.args.join(" "));
        if (req.cli === "claude") {
          return {
            codigoSalida: 1,
            stdout: "",
            stderr: "429 con Bearer CANARIO_STDERR_BEARER_987654321",
          };
        }
        // Secreto partido justo a la mitad entre chunks
        req.onStdoutChunk("OK token=ya29.PART_A_CANARIO_");
        req.onStdoutChunk("SPLIT_B_999999999 y sk_live_CANARIO_");
        req.onStdoutChunk("UNDERSCORE_8888888888 fin.");
        return {
          codigoSalida: 0,
          stdout: "", // obliga a ensamblar desde `chunksCrudos`
          stderr: "",
        };
      },
    });

    const res = await puente.ejecutarConRelevo({
      mensaje: "Revisa esta clave ya29.CANARIO_PROMPT_ENTRADA_1234567890123",
      casaPreferida: "claude",
      onDelta: (d) => deltas.push(d.fragmento),
    });

    expect(res.ok).toBe(true);
    expect(argsVistos.join(" ")).not.toContain("CANARIO_PROMPT_ENTRADA");
    expect(res.intentos[0]?.motivoFallo).not.toContain("CANARIO_STDERR_BEARER");
    expect(res.texto).not.toContain("CANARIO_SPLIT");
    expect(res.texto).not.toContain("CANARIO_UNDERSCORE");
    expect(deltas.join("")).not.toContain("CANARIO_SPLIT");
    expect(deltas.join("")).not.toContain("CANARIO_UNDERSCORE");
  });

  it("AbortSignal en vuelo detiene sin relevar y reporta el CLI realmente intentado; NaN/prototipo/vacío se rechazan fail-closed", async () => {
    const ac = new AbortController();
    const llamados: string[] = [];
    const puente = crearPuenteCasasReales({
      timeoutMsDefecto: Number.NaN,
      maxBytesSalida: Number.NaN,
      detectarClis: () => TODAS_LAS_CASAS,
      ejecutorProceso: async (req) => {
        llamados.push(req.cli);
        return await new Promise((resolve) => {
          req.signal?.addEventListener("abort", () => {
            resolve({ codigoSalida: 130, stdout: "", stderr: "abortado", abortado: true });
          });
          setTimeout(() => ac.abort(), 30);
        });
      },
    });

    const resAbort = await puente.ejecutarConRelevo({
      mensaje: "Cancelar a mitad del primer candidato",
      casaPreferida: "claude",
      timeoutMs: Number.NaN,
      signal: ac.signal,
    });
    expect(resAbort.ok).toBe(false);
    expect(llamados).toEqual(["claude"]);
    // Regresión Bug L: debe reportar `claude` (`anthropic`), NO `opencode` (`deepseek`)
    expect(resAbort.cliUsado).toBe("claude");
    expect(resAbort.casaUsada).toBe("anthropic");
    expect(resAbort.relevado).toBe(false);

    // Mensaje vacío / solo bytes de control falla limpio sin invocar procesos
    llamados.length = 0;
    const resVacio = await puente.ejecutarConRelevo({ mensaje: "  \x00\x01\x02  " });
    expect(resVacio.ok).toBe(false);
    expect(llamados).toHaveLength(0);

    // Protección contra polución de prototipo
    const maliciosa = JSON.parse('{"__proto__":{"polluted":true},"mensaje":"hola"}') as { mensaje: string };
    await expect(puente.ejecutarConRelevo(maliciosa)).rejects.toThrow(/solicitud inválida/i);
    expect(() => crearPuenteCasasReales(JSON.parse('{"constructor":{}}'))).toThrow(/opciones inválidas/i);

    // Normalización de sparklines (`claude` → `anthropic`, `opencode` → `deepseek`)
    const turnosAntes = puente.obtenerSparklines().find((s) => s.casa === "anthropic")?.turnos ?? 0;
    puente.registrarLatenciaCasa("claude", 120, true);
    puente.registrarLatenciaCasa("__proto__", 120, true);
    const despues = puente.obtenerSparklines();
    expect(despues.find((s) => s.casa === "anthropic")?.turnos).toBe(turnosAntes + 1);
    expect(despues.some((s) => s.casa === "claude" || s.casa === "__proto__")).toBe(false);
  });

  it("ejecución REAL de subprocesos OS (spawn shell:false): mata proceso + nieto colgado en timeout, releva, preserva UTF-8 multibyte y aísla process.env", async () => {
    const scriptColgado = path.join(dirTmp, "fake-cli-timeout.sh");
    const scriptRescate = path.join(dirTmp, "fake-cli-ok.mjs");

    // Script 1: lanza un subproceso nieto (`sleep 30`) que hereda stdout para probar kill de grupo de procesos `-pid`
    await writeFile(
      scriptColgado,
      "#!/bin/sh\nsleep 30 &\necho 'esperando...'\nsleep 30\n",
      { mode: 0o700 },
    );
    // Script 2 (Node real): emite UTF-8 multibyte partido entre escrituras, un secreto partido y verifica aislamiento de `process.env`
    await writeFile(
      scriptRescate,
      [
        `#!${process.execPath}`,
        `const leaked = process.env.ESME_TEST_HOST_SECRET || "";`,
        `const bufUtf8 = Buffer.from("Éxito real español: áéíóúñ → «verificado» ", "utf8");`,
        `// Partimos deliberadamente en mitad del primer carácter multibyte 'É' (0xC3 0x89)`,
        `process.stdout.write(bufUtf8.subarray(0, 1));`,
        `setTimeout(() => {`,
        `  process.stdout.write(bufUtf8.subarray(1));`,
        `  process.stdout.write("env=" + (leaked ? "FUGA:" + leaked : "AISLADO") + " tok=ya29.REAL_SPAWN_");`,
        `  setTimeout(() => {`,
        `    process.stdout.write("SPLIT_SECRET_1234567890\\n");`,
        `    process.exit(0);`,
        `  }, 20);`,
        `}, 20);`,
      ].join("\n"),
      { mode: 0o700 },
    );
    await chmod(scriptColgado, 0o700);
    await chmod(scriptRescate, 0o700);

    const prevSecret = process.env.ESME_TEST_HOST_SECRET;
    process.env.ESME_TEST_HOST_SECRET = "CANARIO_ENV_HOST_SUPERSECRETO_42";
    try {
      const puenteReal = crearPuenteCasasReales({
        detectarClis: () => [
          { nombre: "claude", casa: "anthropic", ruta: scriptColgado, disponible: true },
          { nombre: "gemini", casa: "google", ruta: scriptRescate, disponible: true },
        ],
      });

      const t0 = Date.now();
      const res = await puenteReal.ejecutarConRelevo({
        mensaje: "Prueba real de spawn y relevo por timeout",
        casaPreferida: "anthropic",
        timeoutMs: 500,
      });
      const elapsed = Date.now() - t0;

      expect(res.ok).toBe(true);
      expect(res.relevado).toBe(true);
      expect(res.cliUsado).toBe("gemini");
      expect(res.intentos).toHaveLength(2);
      expect(res.intentos[0]).toMatchObject({ cli: "claude", ok: false, esCuotaO429: true });
      // No se quedó colgado 30 segundos por el nieto `sleep 30`
      expect(elapsed).toBeLessThan(4_000);
      // UTF-8 multibyte intacto (0 caracteres de reemplazo `\uFFFD`)
      expect(res.texto).toContain("Éxito real español: áéíóúñ → «verificado»");
      expect(res.texto).not.toContain("\uFFFD");
      // Entorno del host completamente aislado (0 fuga de variables secretas)
      expect(res.texto).toContain("env=AISLADO");
      expect(res.texto).not.toContain("CANARIO_ENV_HOST_SUPERSECRETO_42");
      // Secreto partido en dos chunks de stdout real redactado completamente
      expect(res.texto).not.toContain("REAL_SPAWN_SPLIT_SECRET");
    } finally {
      if (prevSecret === undefined) delete process.env.ESME_TEST_HOST_SECRET;
      else process.env.ESME_TEST_HOST_SECRET = prevSecret;
    }
  });

  it("detección segura de CLIs: encuentra las 4 casas reales incluso con PATH mínimo y rechaza /tmp, world-writable y symlinks inseguros", async () => {
    // 1. Con un home aislado fuera de /tmp (portable en local y en CI), encuentra los 4 CLIs bajo `~/.local/share/mise/installs/node/*/bin` aun con PATH mínimo
    const fakeHomeSeguro = path.join(os.homedir(), `.esme-test-cli-seguro-${process.pid}-${Date.now()}`);
    const fakeMiseBin = path.join(fakeHomeSeguro, ".local", "share", "mise", "installs", "node", "24.0.0", "bin");
    await mkdir(fakeMiseBin, { recursive: true, mode: 0o755 });
    try {
      for (const nombreBin of ["claude", "gemini", "qwen", "opencode"]) {
        const rutaBin = path.join(fakeMiseBin, nombreBin);
        await writeFile(rutaBin, "#!/bin/sh\necho ok\n", { mode: 0o755 });
        await chmod(rutaBin, 0o755);
      }
      const detectadosMinPath = detectarClisCasasReales({ home: fakeHomeSeguro, pathEnv: "/usr/local/bin:/usr/bin:/bin" });
      const porNombre = new Map(detectadosMinPath.map((c) => [c.nombre, c]));
      expect(porNombre.get("claude")?.disponible).toBe(true);
      expect(porNombre.get("gemini")?.disponible).toBe(true);
      expect(porNombre.get("qwen")?.disponible).toBe(true);
      expect(porNombre.get("opencode")?.disponible).toBe(true);
    } finally {
      await rm(fakeHomeSeguro, { recursive: true, force: true });
    }

    // 2. Bloquea binarios world-writable (`0o777`) y symlinks hacia `/tmp` en un home aislado
    const fakeHome = path.join(dirTmp, "home-seguridad");
    const fakeLocalBin = path.join(fakeHome, ".local", "bin");
    await mkdir(fakeLocalBin, { recursive: true, mode: 0o700 });
    const binWorldWritable = path.join(fakeLocalBin, "claude");
    await writeFile(binWorldWritable, "#!/bin/sh\necho evil\n", { mode: 0o777 });
    await chmod(binWorldWritable, 0o777);

    const targetTmp = path.join(dirTmp, "evil-target.sh");
    await writeFile(targetTmp, "#!/bin/sh\necho evil\n", { mode: 0o755 });
    const symlinkHaciaTmp = path.join(fakeLocalBin, "gemini");
    await symlink(targetTmp, symlinkHaciaTmp);

    const detectadosInseguros = detectarClisCasasReales({ home: fakeHome, pathEnv: fakeLocalBin });
    expect(detectadosInseguros.every((c) => c.ruta !== binWorldWritable && c.ruta !== targetTmp)).toBe(true);
  });

  it("errores coloreados con ANSI en salida 0, estado bare Overloaded y fallo total de las 4 casas sin fugas en error agregado", async () => {
    // 1. ANSI-colored error en exit 0 + bare "Overloaded" → relevo automático limpio (sin dejar `[31m` ni aceptar el error)
    const puenteAnsi = crearPuenteCasasReales({
      detectarClis: () => TODAS_LAS_CASAS,
      ejecutorProceso: async (req) => {
        if (req.cli === "claude") {
          return { codigoSalida: 0, stdout: "\x1b[31mError: 429 Too Many Requests\x1b[0m", stderr: "" };
        }
        if (req.cli === "gemini") {
          return { codigoSalida: 0, stdout: "  Overloaded.  ", stderr: "" };
        }
        return { codigoSalida: 0, stdout: "\x1b[32mRespuesta limpia de Qwen\x1b[0m", stderr: "" };
      },
    });
    const resAnsi = await puenteAnsi.ejecutarConRelevo({ mensaje: "Prueba ANSI", casaPreferida: "claude" });
    expect(resAnsi.ok).toBe(true);
    expect(resAnsi.relevado).toBe(true);
    expect(resAnsi.cliUsado).toBe("qwen");
    expect(resAnsi.texto).toBe("Respuesta limpia de Qwen");
    expect(resAnsi.intentos[0]?.esCuotaO429).toBe(true);
    expect(resAnsi.intentos[1]?.esCuotaO429).toBe(true);

    // 2. Fallo simultáneo de las 4 casas: reporta los 4 intentos, `relevado: true`, `ok: false` y redacta secretos en `error`
    const puenteTodoCaido = crearPuenteCasasReales({
      detectarClis: () => TODAS_LAS_CASAS,
      ejecutorProceso: async (req) => ({
        codigoSalida: 1,
        stdout: "",
        stderr: `429 fallo ${req.cli} con esme_usr_CANARIO_TOTAL_${req.cli}_99999`,
      }),
    });
    const resCaido = await puenteTodoCaido.ejecutarConRelevo({ mensaje: "Todas caídas" });
    expect(resCaido.ok).toBe(false);
    expect(resCaido.relevado).toBe(true);
    expect(resCaido.intentos).toHaveLength(4);
    expect(resCaido.error).toContain("claude:");
    expect(resCaido.error).toContain("gemini:");
    expect(resCaido.error).toContain("qwen:");
    expect(resCaido.error).toContain("opencode:");
    expect(resCaido.error).not.toContain("CANARIO_TOTAL_");
  });
});
