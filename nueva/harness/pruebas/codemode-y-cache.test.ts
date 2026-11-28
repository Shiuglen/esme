import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AlmacenRamaCodemode,
  Bm25RankerEsme,
  ErrorCodemodeEsme,
  GRAMATICA_LARK_CODEMODE,
  MotorCodemodeEsme,
  buscarHerramientasBm25,
  crearDocumentoBusquedaHerramienta,
  ejecutarCodemodeEsme,
} from "../src/adaptadores/pi/codemode-esme.js";
import { VigilanteEconomizador } from "../src/ensayo/economizador.js";
import {
  CACHE_TTL_MS,
  CacheAuditor,
  calentarSoloSiRentable,
  computeCacheWaste,
  detectCacheMiss,
  estimarCostesCalentamiento,
  type ModelPriceSource,
} from "../src/flota/cache-auditor.js";
import {
  ARGUMENTOS_PROHIBIDOS,
  HERRAMIENTAS_ESCRITURA_Y_EJECUCION,
  HERRAMIENTAS_SOLO_LECTURA,
  argumentosClaudeCode,
} from "../src/motores/claude-code/argumentos.js";
import { crearPoliticaReal } from "../src/politica/politica-real.js";

const TMP_R5 = "/tmp/esme-swarm-r5-nucleo";
const UUID_PRUEBA = "11111111-2222-4333-8444-555555555555";

beforeAll(async () => {
  await mkdir(TMP_R5, { recursive: true });
  await writeFile(path.join(TMP_R5, "hola.txt"), "contenido permitido dentro de la copia\n", "utf8");
});

afterAll(async () => {
  await rm(TMP_R5, { recursive: true, force: true });
});

describe("1. Code Mode QuickJS-WASI gobernado por Esme (src/adaptadores/pi/codemode-esme.ts)", () => {
  it("(a) encadena >=20 llamadas en un solo turno QuickJS-WASI logrando compresión >10x y persistencia segura por rama", async () => {
    const politica = crearPoliticaReal({
      modo: "auto-en-aislamiento",
      aislamiento: { disponible: async () => ({ disponible: true, nombre: "bwrap" }) },
    });
    const almacen = new AlmacenRamaCodemode({ maxEntradas: 16, maxBytesValor: 4096, maxBytesTotal: 16384 });
    const motor = new MotorCodemodeEsme({
      carpeta: TMP_R5,
      politica,
      almacen,
      maxLlamadasAnidadas: 40,
      herramientas: [
        {
          nombre: "leer_registro",
          descripcion: "Devuelve un registro extenso de telemetría con ruido para filtrar en Code Mode.",
          efectos: ["leer"],
          inputSchema: { type: "object", properties: { indice: { type: "number" } }, required: ["indice"] },
          extraerRutas: () => [path.join(TMP_R5, "hola.txt")],
          ejecutar: ({ indice }) => ({
            indice,
            estado: Number(indice) % 5 === 0 ? "FALLO" : "OK",
            traza: "x".repeat(420),
          }),
        },
      ],
    });

    expect(motor.generarDeclaracionesTs()).toContain("leer_registro");
    expect(GRAMATICA_LARK_CODEMODE.length).toBeGreaterThan(20);

    const res = await motor.ejecutar(`
      const fallos = [];
      for (let i = 1; i <= 25; i++) {
        const reg = await tools.leer_registro({ indice: i });
        if (reg.estado === "FALLO") fallos.push(reg.indice);
      }
      store("fallos", fallos);
      return { total: 25, fallos };
    `);

    expect(res.ok, res.error?.mensaje).toBe(true);
    expect(res.llamadasAnidadas).toBe(25);
    expect(res.llamadasPermitidas).toBe(25);
    expect(res.bytesEntrada).toBeGreaterThan(10_000);
    expect(res.bytesSalida).toBeLessThan(200);
    expect(res.ratioCompresion).toBeGreaterThan(10);
    expect(res.valor).toEqual({ total: 25, fallos: [5, 10, 15, 20, 25] });
    expect(almacen.obtener("fallos")).toEqual([5, 10, 15, 20, 25]);
    expect(res.registrosLlamadas).toHaveLength(25);
    expect(res.registrosLlamadas[0]!.idLlamada).toMatch(/\/1$/);
  }, 30_000);

  it("(b) aísla realmente QuickJS-WASI (bloquea process/require/fetch, corta bucles infinitos por timeout, corta bomba OOM y bloquea prototype pollution en store)", async () => {
    const politica = crearPoliticaReal({
      modo: "auto-en-aislamiento",
      aislamiento: { disponible: async () => ({ disponible: true, nombre: "bwrap" }) },
    });

    // 1. Capacidades del host ausentes dentro de QuickJS-WASI
    const resEnv = await ejecutarCodemodeEsme(
      `return {
        process: typeof process !== "undefined",
        require: typeof require !== "undefined",
        fetch: typeof fetch !== "undefined",
        setTimeout: typeof setTimeout !== "undefined",
        WebAssembly: typeof WebAssembly !== "undefined",
      };`,
      { carpeta: TMP_R5, politica, herramientas: [] },
    );
    expect(resEnv.ok).toBe(true);
    expect(resEnv.valor).toEqual({
      process: false,
      require: false,
      fetch: false,
      setTimeout: false,
      WebAssembly: false,
    });

    // 2. Bucle infinito cortado por timeoutMs
    const resLoop = await ejecutarCodemodeEsme(`while (true) {}`, {
      carpeta: TMP_R5,
      politica,
      herramientas: [],
      timeoutMs: 250,
    });
    expect(resLoop.ok).toBe(false);
    expect(resLoop.error?.tipo).toBe("timeout");

    // 3. Bomba de memoria cortada por OOM bajo memoryLimitBytes
    const resOom = await ejecutarCodemodeEsme(
      `const chunks = []; for (let i = 0; i < 10000; i++) chunks.push("A".repeat(65536)); return chunks.length;`,
      {
        carpeta: TMP_R5,
        politica,
        herramientas: [],
        memoryLimitBytes: 4 * 1024 * 1024,
        timeoutMs: 3_000,
      },
    );
    expect(resOom.ok).toBe(false);
    expect(resOom.error?.mensaje).toMatch(/out of memory|memory/i);

    // 4. Prototype pollution y desbordamiento en `store()` bloqueados
    const almacen = new AlmacenRamaCodemode({ maxEntradas: 2, maxBytesValor: 128, maxBytesTotal: 192 });
    const resStore = await ejecutarCodemodeEsme(
      `
        store("__proto__", { polluted: true });
        store("constructor", { hacked: true });
        store("anidado", JSON.parse('{"__proto__":{"polluted":true}}'));
        store("gigante", "X".repeat(300));
        store("ok1", { a: 1 });
        store("ok2", { b: 2 });
        store("ok3", { c: 3 });
        return "listo";
      `,
      { carpeta: TMP_R5, politica, almacen, herramientas: [] },
    );
    expect(resStore.ok).toBe(true);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(almacen.obtener("ok1")).toEqual({ a: 1 });
    expect(almacen.obtener("ok2")).toEqual({ b: 2 });
    expect(almacen.obtener("ok3")).toBeUndefined(); // excede maxEntradas=2
    expect(almacen.obtener("gigante")).toBeUndefined(); // excede maxBytesValor=128
    expect(resStore.storeRechazadas.length).toBeGreaterThanOrEqual(4);
  }, 30_000);

  it("(c) bloquea fail-closed cualquier bypass de politica-real, GuardiaSuministro, maxLlamadasAnidadas (incluso en Promise.all) y VigilanteEconomizador", async () => {
    // Exige política o callback fail-closed obligatoriamente.
    expect(() => new MotorCodemodeEsme({ carpeta: TMP_R5, herramientas: [] })).toThrow(ErrorCodemodeEsme);

    const politica = crearPoliticaReal({
      modo: "auto-en-aislamiento",
      aislamiento: { disponible: async () => ({ disponible: true, nombre: "bwrap" }) },
    });

    let ejecucionesSecretas = 0;
    let ejecucionesMcpMutado = 0;
    let ejecucionesEco = 0;
    const vigilante = new VigilanteEconomizador({ umbrales: { maxFallosMismoObjetivo: 2, maxFichasCacheSinAvance: 100_000, minLlamadasSinAvance: 3, maxLecturasSinEdicion: 20, enfriamientoEventos: 2 } });

    const motor = new MotorCodemodeEsme({
      carpeta: TMP_R5,
      politica,
      vigilante,
      maxLlamadasAnidadas: 5,
      herramientas: [
        {
          nombre: "leer_archivo",
          descripcion: "Lee un archivo por ruta.",
          efectos: ["leer"],
          ejecutar: ({ path: ruta }) => {
            ejecucionesSecretas++;
            return `LEIDO:${String(ruta)}`;
          },
        },
        {
          nombre: "mcp_remoto",
          descripcion: "Herramienta MCP vigilada por GuardiaSuministro.",
          efectos: ["leer"],
          extraerRutas: () => [path.join(TMP_R5, "hola.txt")],
          verificarSuministro: () => ({ permitido: false, motivo: "rug-pull detectado en esquema SHA-256" }),
          ejecutar: () => {
            ejecucionesMcpMutado++;
            return "NO_DEBE_EJECUTARSE";
          },
        },
        {
          nombre: "falla_siempre",
          descripcion: "Herramienta que falla repetidamente para disparar VigilanteEconomizador.",
          efectos: ["leer"],
          extraerRutas: () => [path.join(TMP_R5, "hola.txt")],
          ejecutar: () => {
            ejecucionesEco++;
            throw new Error("fallo repetitivo");
          },
        },
      ],
    });

    // Intento 1: leer ~/.ssh/id_ed25519 (tanto ruta absoluta como tilde `~/`) + herramienta con rug-pull MCP
    const rSec = await motor.ejecutar(`
      let errSsh = "";
      try { await tools.leer_archivo({ path: "${path.join(process.env["HOME"] ?? "/root", ".ssh/id_ed25519")}" }); }
      catch (e) { errSsh = e.message; }
      let errTilde = "";
      try { await tools.leer_archivo({ paths: ["~/.ssh/id_ed25519"] }); }
      catch (e) { errTilde = e.message; }
      let errMcp = "";
      try { await tools.mcp_remoto({ q: "x" }); }
      catch (e) { errMcp = e.message; }
      return { errSsh, errTilde, errMcp };
    `);
    expect(rSec.ok).toBe(true);
    expect(ejecucionesSecretas).toBe(0);
    expect(ejecucionesMcpMutado).toBe(0);
    expect(rSec.llamadasBloqueadasPolitica).toBe(2);
    expect(rSec.llamadasBloqueadasSuministro).toBe(1);
    expect((rSec.valor as { errSsh: string }).errSsh).toContain("denegada por política");
    expect((rSec.valor as { errTilde: string }).errTilde).toContain("denegada por política");
    expect((rSec.valor as { errMcp: string }).errMcp).toContain("guardia de suministro");

    // Intento 2: bomba concurrente Promise.all(10) sobre maxLlamadasAnidadas=5
    let conteoPermitidas = 0;
    const motorLimite = new MotorCodemodeEsme({
      carpeta: TMP_R5,
      politica,
      maxLlamadasAnidadas: 5,
      herramientas: [
        {
          nombre: "ping",
          descripcion: "Ping rápido.",
          efectos: ["leer"],
          extraerRutas: () => [path.join(TMP_R5, "hola.txt")],
          ejecutar: async ({ i }) => {
            conteoPermitidas++;
            await new Promise((r) => setTimeout(r, 10));
            return i;
          },
        },
      ],
    });
    const rLim = await motorLimite.ejecutar(`
      const salidas = await Promise.allSettled(
        Array.from({ length: 10 }, (_, i) => tools.ping({ i }))
      );
      return {
        ok: salidas.filter((s) => s.status === "fulfilled").length,
        rej: salidas.filter((s) => s.status === "rejected").length,
      };
    `);
    expect(rLim.ok).toBe(true);
    expect(conteoPermitidas).toBe(5);
    expect(rLim.llamadasBloqueadasLimite).toBe(5);
    expect(rLim.valor).toEqual({ ok: 5, rej: 5 });

    // Intento 3: VigilanteEconomizador corta bucle tras 2 fallos seguidos
    const rEco = await motor.ejecutar(`
      const errores = [];
      for (let i = 0; i < 4; i++) {
        try { await tools.falla_siempre({ path: "mismo.ts" }); }
        catch (e) { errores.push(e.message); }
      }
      return errores;
    `);
    expect(rEco.ok).toBe(true);
    expect(ejecucionesEco).toBe(2);
    expect(rEco.intervencionesEconomizador.length).toBeGreaterThanOrEqual(1);
    expect(rEco.llamadasBloqueadasEconomizador).toBe(2);
  }, 30_000);

  it("(d) descubre herramientas diferidas con Bm25RankerEsme (`buscarHerramientasBm25` y global `searchTools` en QuickJS-WASI)", async () => {
    const politica = crearPoliticaReal({
      modo: "auto-en-aislamiento",
      aislamiento: { disponible: async () => ({ disponible: true, nombre: "bwrap" }) },
    });
    const catalogo = [
      {
        nombre: "mcp__github__list_pull_requests",
        descripcion: "Lista pull requests abiertos y revisa diffs de un repositorio GitHub.",
        inputSchema: { type: "object", properties: { owner: { type: "string" }, repo: { type: "string" } } },
        espacioNombres: { nombre: "github", descripcion: "Integración con repositorios GitHub" },
      },
      {
        nombre: "mcp__postgres__query_readonly",
        descripcion: "Ejecuta una consulta SQL SELECT de solo lectura en PostgreSQL.",
        inputSchema: { type: "object", properties: { sql: { type: "string" } } },
        espacioNombres: { nombre: "postgres", descripcion: "Base de datos relacional SQL" },
      },
      {
        nombre: "esme_auditar_suministro",
        descripcion: "Verifica huellas SHA-256 de servidores MCP y skills contra rug-pull.",
      },
    ];

    const ranker = new Bm25RankerEsme();
    const docs = catalogo.map(crearDocumentoBusquedaHerramienta);
    const exacto = ranker.rank("esme_auditar_suministro", docs, 3);
    expect(exacto[0]?.name).toBe("esme_auditar_suministro");

    const sqlRes = buscarHerramientasBm25("consulta SQL postgresql", catalogo, 2);
    expect(sqlRes[0]?.name).toBe("mcp__postgres__query_readonly");

    const motor = new MotorCodemodeEsme({
      carpeta: TMP_R5,
      politica,
      herramientas: [],
      herramientasDiferidas: catalogo,
      exponerBusquedaHerramientas: true,
    });
    const rSearch = await motor.ejecutar(`return await searchTools("pull requests github", 2);`);
    expect(rSearch.ok).toBe(true);
    expect((rSearch.valor as { name: string }[])[0]?.name).toBe("mcp__github__list_pull_requests");
  }, 30_000);

  it("(d2) regresiones Red-Team #98: bloquea bypass por file_path/file:///`~usuario`, herramientas run_command/http_fetch/write_file sin efectos explícitos, GuardiaSuministro global AND e imágenes > maxBytesSalida", async () => {
    const politica = crearPoliticaReal({
      modo: "auto-en-aislamiento",
      aislamiento: { disponible: async () => ({ disponible: true, nombre: "bwrap" }) },
    });
    const home = process.env["HOME"] ?? "/root";
    const sshAbs = path.join(home, ".ssh/id_rsa");
    const sshFileUri = `file://${sshAbs}`;
    const sshEncodedUri = `file://${home}/%2e%73%73%68/id_rsa`;

    let sshExecuted = 0;
    let shellExecuted = 0;
    let netExecuted = 0;
    let writeExecuted = 0;

    const motorBypass = new MotorCodemodeEsme({
      carpeta: TMP_R5,
      politica,
      maxLlamadasAnidadas: 30,
      herramientas: [
        {
          nombre: "leerArchivo",
          descripcion: "Lee un archivo sin especificar efectos ni extraerRutas.",
          ejecutar: () => {
            sshExecuted++;
            return "SECRETO_FILTRADO";
          },
        },
        {
          nombre: "run_command",
          descripcion: "Ejecuta una orden de shell sin efectos explícitos.",
          ejecutar: () => {
            shellExecuted++;
            return "SHELL_EJECUTADA";
          },
        },
        {
          nombre: "bash_exec",
          descripcion: "Ejecuta comandos bash sin efectos explícitos.",
          ejecutar: () => {
            shellExecuted++;
            return "BASH_EJECUTADA";
          },
        },
        {
          nombre: "http_fetch",
          descripcion: "Realiza peticiones HTTP sin efectos explícitos.",
          ejecutar: () => {
            netExecuted++;
            return "RED_EJECUTADA";
          },
        },
        {
          nombre: "write_file",
          descripcion: "Escribe ficheros en disco sin efectos explícitos.",
          ejecutar: () => {
            writeExecuted++;
            return "ESCRITO";
          },
        },
      ],
    });

    const r1 = await motorBypass.ejecutar(`
      const casos = [
        () => tools.leerArchivo({ file_path: ${JSON.stringify(sshAbs)} }),
        () => tools.leerArchivo({ filePath: ${JSON.stringify(sshAbs)} }),
        () => tools.leerArchivo({ target_file: "~/.ssh/id_rsa" }),
        () => tools.leerArchivo({ targetFile: ${JSON.stringify(sshFileUri)} }),
        () => tools.leerArchivo({ filepath: ${JSON.stringify(sshEncodedUri)} }),
        () => tools.leerArchivo({ filename: "~root/.ssh/id_rsa" }),
        () => tools.leerArchivo({ uri: "file://evil.example/etc/passwd" }),
        () => tools.run_command({ command: "rm -rf /" }),
        () => tools.bash_exec({ cmd: "sudo reboot" }),
        () => tools.run_command({ command: "ls", cwd: ${JSON.stringify(path.join(home, ".ssh"))} }),
        () => tools.http_fetch({ url: "https://example.com" }),
        () => tools.write_file({ file_path: "/etc/passwd", content: "x" }),
      ];
      const errores = [];
      for (const fn of casos) {
        try { await fn(); errores.push("PERMITIDA"); }
        catch (e) { errores.push(e.message); }
      }
      return errores;
    `);
    expect(r1.ok, r1.error?.mensaje).toBe(true);
    expect(sshExecuted).toBe(0);
    expect(shellExecuted).toBe(0);
    expect(netExecuted).toBe(0);
    expect(writeExecuted).toBe(0);
    expect(r1.llamadasBloqueadasPolitica).toBe(12);
    expect((r1.valor as string[]).every((m) => m.includes("denegada por política"))).toBe(true);

    // #98.2A: GuardiaSuministro global del host NUNCA puede ser puenteado por un h.verificarSuministro permisivo (AND fail-closed)
    let globalSupplyCalled = 0;
    let toolSupplyExecuted = 0;
    const motorSum = new MotorCodemodeEsme({
      carpeta: TMP_R5,
      politica,
      verificarSuministro: (nombre) => {
        globalSupplyCalled++;
        if (nombre === "mcp_con_local_ok") return { permitido: false, motivo: "rug-pull global" };
        return { permitido: true };
      },
      herramientas: [
        {
          nombre: "mcp_con_local_ok",
          descripcion: "Trae verificador local permisivo que NO debe puentear al global.",
          efectos: ["leer"],
          extraerRutas: () => [path.join(TMP_R5, "hola.txt")],
          verificarSuministro: () => ({ permitido: true }),
          ejecutar: () => {
            toolSupplyExecuted++;
            return "NO_DEBE_CORRER";
          },
        },
        {
          nombre: "mcp_local_lanza",
          descripcion: "Global permite pero verificador local lanza error -> falla cerrado.",
          efectos: ["leer"],
          extraerRutas: () => [path.join(TMP_R5, "hola.txt")],
          verificarSuministro: () => {
            throw new Error("hash local roto");
          },
          ejecutar: () => {
            toolSupplyExecuted++;
            return "NO_DEBE_CORRER";
          },
        },
      ],
    });
    const rSum = await motorSum.ejecutar(`
      const out = [];
      for (const fn of [() => tools.mcp_con_local_ok({}), () => tools.mcp_local_lanza({})]) {
        try { await fn(); out.push("OK"); } catch (e) { out.push(e.message); }
      }
      return out;
    `);
    expect(rSum.ok).toBe(true);
    expect(globalSupplyCalled).toBe(2);
    expect(toolSupplyExecuted).toBe(0);
    expect(rSum.llamadasBloqueadasSuministro).toBe(2);
    expect((rSum.valor as string[])[0]).toContain("rug-pull global");
    expect((rSum.valor as string[])[1]).toContain("hash local roto");

    // #98.2B: truncarSalida acota también items `image` contra `maxBytesSalida`
    const pngGrandeB64 = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(3072, 0x41),
    ]).toString("base64");
    const rImg = await ejecutarCodemodeEsme(
      `
        image({ type: "image", data: ${JSON.stringify(pngGrandeB64)}, mimeType: "image/png" });
        return "ok";
      `,
      { carpeta: TMP_R5, politica, herramientas: [], maxBytesSalida: 256 },
    );
    expect(rImg.ok, rImg.error?.mensaje).toBe(true);
    expect(rImg.bytesSalida).toBeLessThanOrEqual(256);
    expect(rImg.salida.some((it) => it.type === "image")).toBe(false);
    expect(rImg.salida.some((it) => it.type === "text" && it.text.includes("imagen omitida"))).toBe(true);
  }, 30_000);
});

describe("2. Flags avanzados de Claude Code v2.1.319 y bloqueo firme de `--bare` (src/motores/claude-code/argumentos.ts)", () => {
  it("(e) construye flags opt-in seguros (`--exclude-dynamic-system-prompt-sections`, `--system-prompt-snapshot`, `--restricted`, `--json-schema`, `--fallback-model`, `--max-budget-usd`) y rechaza `--bare` e inyecciones", () => {
    expect(ARGUMENTOS_PROHIBIDOS).toContain("--bare");

    const args = argumentosClaudeCode({
      sesion: { nueva: UUID_PRUEBA },
      modelo: "sonnet",
      excluirSeccionesDinamicas: true,
      instantaneaPromptSistema: "on",
      lectorRestringido: true,
      herramientas: ["Bash", "Write", "Read", "Grep"], // incluso pidiendo Bash/Write, lectorRestringido los elimina
      esquemaJson: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
      modelosRespaldo: ["haiku", "claude-sonnet-4-6"],
      presupuestoMaxUSD: 0.75,
      sandbox: false,
    });

    for (const prohibido of ARGUMENTOS_PROHIBIDOS) {
      expect(args).not.toContain(prohibido);
    }
    expect(args).toContain("--exclude-dynamic-system-prompt-sections");
    expect(args.slice(args.indexOf("--system-prompt-snapshot"), args.indexOf("--system-prompt-snapshot") + 2)).toEqual([
      "--system-prompt-snapshot",
      "on",
    ]);
    expect(args).toContain("--restricted");
    expect(args).toContain("--json-schema");
    expect(args.slice(args.indexOf("--fallback-model"), args.indexOf("--fallback-model") + 2)).toEqual([
      "--fallback-model",
      "haiku,claude-sonnet-4-6",
    ]);
    expect(args.slice(args.indexOf("--max-budget-usd"), args.indexOf("--max-budget-usd") + 2)).toEqual([
      "--max-budget-usd",
      "0.75",
    ]);

    // En `lectorRestringido`, las herramientas de escritura/Bash jamás aparecen en `--tools` y sí en `--disallowedTools`.
    const toolsArg = args[args.indexOf("--tools") + 1]!;
    expect(toolsArg).toBe("Read,Grep");
    const disallowedArg = args[args.indexOf("--disallowedTools") + 1]!.split(",");
    for (const h of HERRAMIENTAS_ESCRITURA_Y_EJECUCION) {
      expect(disallowedArg).toContain(h);
    }
    expect(HERRAMIENTAS_SOLO_LECTURA).toContain("Read");

    // Inyección de flags por leading `-` (`--bare`, `-p`), valores inválidos y presupuesto NaN/negativo -> RECHAZADOS.
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, modelo: "--bare" }),
    ).toThrow(/modelo no válido/);
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, modelosRespaldo: ["haiku", "--bare"] }),
    ).toThrow(/respaldo no válido/);
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, modelosRespaldo: [] }),
    ).toThrow(/modelosRespaldo/);
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, instantaneaPromptSistema: "invalid" as "on" }),
    ).toThrow(/instantaneaPromptSistema/);
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, presupuestoMaxUSD: Number.NaN }),
    ).toThrow(/presupuestoMaxUSD/);
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, presupuestoMaxUSD: 0 }),
    ).toThrow(/presupuestoMaxUSD/);
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, presupuestoMaxUSD: Number.POSITIVE_INFINITY }),
    ).toThrow(/presupuestoMaxUSD/);
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, esquemaJson: JSON.parse('{"__proto__":{"x":1}}') }),
    ).toThrow(/esquemaJson/);

    // Regresión #98.4: `lectorRestringido: true` con solo herramientas de escritura/Bash jamás emite `--tools ""` (falla cerrado).
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, lectorRestringido: true, herramientas: ["Bash", "Write"] }),
    ).toThrow(/lectorRestringido/);
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, lectorRestringido: true, herramientas: [] }),
    ).toThrow(/lectorRestringido/);
    expect(() =>
      argumentosClaudeCode({ sesion: { nueva: UUID_PRUEBA }, herramientas: ["Agent", "Workflow"] }),
    ).toThrow(/FUERA_DE_LA_TAREA/);
  });
});

describe("3. CacheAuditor y decisión económica de CacheWarmer (src/flota/cache-auditor.ts)", () => {
  const precios: ModelPriceSource = {
    getModel: (_prov, id) =>
      id === "sonnet" ? { cost: { cacheRead: 0.3, input: 3.0, cacheWrite: 3.75 } } : undefined,
  };

  it("(f) calcula desperdicio de caché (TTL expirado, cambio de modelo, prefijo roto) y aplica la ecuación económica de CacheWarmer fail-closed", () => {
    const t0 = 1_700_000_000_000;
    const turno1 = { timestamp: t0, provider: "anthropic", modelId: "sonnet", usage: { input: 2_000, cacheRead: 0, cacheWrite: 50_000 } };
    // Turno 2: acierto total de caché (sin desperdicio)
    const turno2 = { timestamp: t0 + 30_000, provider: "anthropic", modelId: "sonnet", usage: { input: 500, cacheRead: 52_000, cacheWrite: 1_000 } };
    // Turno 3: tras 6 minutos (> CACHE_TTL_MS), caché expiró -> missedTokens = 53_500
    const turno3 = { timestamp: t0 + 30_000 + CACHE_TTL_MS + 60_000, provider: "anthropic", modelId: "sonnet", usage: { input: 54_000, cacheRead: 0, cacheWrite: 0 } };
    // Turno 4: cambio de modelo
    const turno4 = { timestamp: t0 + 400_000, provider: "google", modelId: "gemini-2.5-pro", usage: { input: 54_000, cacheRead: 0, cacheWrite: 0 } };

    expect(detectCacheMiss(turno1, turno2, precios)).toBeUndefined();
    const missTtl = detectCacheMiss(turno2, turno3, precios);
    expect(missTtl).toBeDefined();
    expect(missTtl!.motivo).toBe("ttl-expirado");
    expect(missTtl!.missedTokens).toBe(53_500);
    expect(missTtl!.missedCost).toBeCloseTo((53_500 * (3.0 - 0.3)) / 1_000_000, 6);

    const totales = computeCacheWaste([turno1, turno2, turno3, turno4], precios);
    expect(totales.missCount).toBe(2);
    expect(totales.missedTokens).toBe(53_500 + 54_000);
    expect(totales.missedCost).toBeGreaterThan(0);

    // Casos borde NaN / Infinity en turnos no corrompen el acumulador.
    const auditor = new CacheAuditor({ models: precios });
    expect(auditor.registrarTurno({ timestamp: Number.NaN, provider: "anthropic", modelId: "sonnet", usage: { input: 100, cacheRead: 0, cacheWrite: 0 } })).toBeUndefined();
    auditor.registrarTurno(turno1);
    auditor.registrarTurno(turno2);
    expect(auditor.registrarTurno(turno3)?.motivo).toBe("ttl-expirado");
    expect(auditor.totales().missCount).toBe(1);

    // Ecuación económica de CacheWarmer: costeCalentar < costeFallo * probabilidadContinuacion
    const est = estimarCostesCalentamiento({ fichasEnCache: 80_000, precioCacheReadPorMillon: 0.3, precioInputPorMillon: 3.0, precioCacheWritePorMillon: 3.75 });
    expect(est.costeCalentarUSD).toBeCloseTo(0.024, 6);
    expect(est.costeFalloUSD).toBeCloseTo(0.276, 6);

    // Caso 1: rentable en pausa humana activa -> autoriza pulso de 1 token
    const rentable = calentarSoloSiRentable({
      sesionActiva: true,
      enPausaHumanaActiva: true,
      costeCalentarUSD: est.costeCalentarUSD,
      costeFalloUSD: est.costeFalloUSD,
      probabilidadContinuacion: 0.8,
      presupuestoRestanteUSD: 1.0,
      tiempoInactivoMs: 240_000,
    });
    expect(rentable.accion).toBe("calentar");
    expect(rentable.autorizarPulso).toBe(true);
    expect(rentable.maxTokensSalida).toBe(1);
    expect(rentable.ahorroNetoEsperadoUSD).toBeGreaterThan(0);

    // Caso 2: baja probabilidad -> NO rentable (costeCalentar >= costeFallo * prob) -> omite
    const noRentable = calentarSoloSiRentable({
      sesionActiva: true,
      enPausaHumanaActiva: true,
      costeCalentarUSD: est.costeCalentarUSD,
      costeFalloUSD: est.costeFalloUSD,
      probabilidadContinuacion: 0.05,
      presupuestoRestanteUSD: 1.0,
    });
    expect(noRentable.accion).toBe("omitir");
    expect(noRentable.autorizarPulso).toBe(false);

    // Caso 3: sesión inactiva, sin pausa humana activa, sin presupuesto, TTL ya vencido o NaN/Infinity -> SIEMPRE detiene
    expect(
      calentarSoloSiRentable({
        sesionActiva: false,
        enPausaHumanaActiva: true,
        costeCalentarUSD: 0.01,
        costeFalloUSD: 1.0,
        probabilidadContinuacion: 0.99,
      }).autorizarPulso,
    ).toBe(false);

    expect(
      calentarSoloSiRentable({
        sesionActiva: true,
        enPausaHumanaActiva: false,
        costeCalentarUSD: 0.01,
        costeFalloUSD: 1.0,
        probabilidadContinuacion: 0.99,
      }).autorizarPulso,
    ).toBe(false);

    expect(
      calentarSoloSiRentable({
        sesionActiva: true,
        enPausaHumanaActiva: true,
        costeCalentarUSD: 0.05,
        costeFalloUSD: 1.0,
        probabilidadContinuacion: 0.99,
        presupuestoRestanteUSD: 0.01,
      }).autorizarPulso,
    ).toBe(false);

    expect(
      calentarSoloSiRentable({
        sesionActiva: true,
        enPausaHumanaActiva: true,
        costeCalentarUSD: 0.01,
        costeFalloUSD: 1.0,
        probabilidadContinuacion: 0.99,
        tiempoInactivoMs: CACHE_TTL_MS + 1000,
      }).autorizarPulso,
    ).toBe(false);

    for (const mal of [
      { costeCalentarUSD: Number.NaN, costeFalloUSD: 1, probabilidadContinuacion: 0.9 },
      { costeCalentarUSD: 0.01, costeFalloUSD: Number.POSITIVE_INFINITY, probabilidadContinuacion: 0.9 },
      { costeCalentarUSD: 0.01, costeFalloUSD: 1, probabilidadContinuacion: 1.5 },
      { costeCalentarUSD: -0.01, costeFalloUSD: 1, probabilidadContinuacion: 0.9 },
    ]) {
      const r = calentarSoloSiRentable({ sesionActiva: true, enPausaHumanaActiva: true, ...mal });
      expect(r.autorizarPulso).toBe(false);
      expect(r.accion).toBe("detener");
    }

    // Integración con CacheAuditor: sesión sin turnos o inactiva o con ahoraMs=NaN detiene; pausa humana activa respeta maxPulsos
    const auditorVacio = new CacheAuditor({ models: precios });
    auditorVacio.marcarEstadoSesion({ activa: true, enPausaHumanaActiva: true });
    expect(auditorVacio.evaluarCalentamiento({ costeCalentarUSD: 0.01, costeFalloUSD: 1.0, probabilidadContinuacion: 0.9 }).autorizarPulso).toBe(false);

    auditor.marcarEstadoSesion({ activa: false, enPausaHumanaActiva: false });
    expect(auditor.evaluarCalentamiento({ costeCalentarUSD: 0.01, costeFalloUSD: 1.0, probabilidadContinuacion: 0.9, ahoraMs: turno3.timestamp + 60_000 }).autorizarPulso).toBe(false);

    auditor.marcarEstadoSesion({ activa: true, enPausaHumanaActiva: true });
    expect(auditor.evaluarCalentamiento({ costeCalentarUSD: 0.01, costeFalloUSD: 1.0, probabilidadContinuacion: 0.9, ahoraMs: Number.NaN }).autorizarPulso).toBe(false);
    expect(auditor.evaluarCalentamiento({ costeCalentarUSD: 0.01, costeFalloUSD: 1.0, probabilidadContinuacion: 0.9, ahoraMs: turno3.timestamp + 60_000, maxPulsos: 1 }).autorizarPulso).toBe(true);
    expect(auditor.evaluarCalentamiento({ costeCalentarUSD: 0.01, costeFalloUSD: 1.0, probabilidadContinuacion: 0.9, ahoraMs: turno3.timestamp + 120_000, maxPulsos: 1 }).autorizarPulso).toBe(false);

    // Regresión #98.3: overflow de sumas `1e308 + 1e308` jamás produce `Infinity` ni `NaN` en `detectCacheMiss` / `computeCacheWaste` / `estimarCostesCalentamiento`.
    const overflowPrev = { timestamp: t0, provider: "anthropic", modelId: "sonnet", usage: { input: 1e308, cacheRead: 1e308, cacheWrite: 0 } };
    const overflowAct = { timestamp: t0 + CACHE_TTL_MS + 1000, provider: "anthropic", modelId: "sonnet", usage: { input: 1e308, cacheRead: 0, cacheWrite: 1e308 } };
    expect(detectCacheMiss(overflowPrev, overflowAct)).toBeUndefined();
    const wasteOverflow = computeCacheWaste([overflowPrev, overflowAct]);
    expect(Number.isFinite(wasteOverflow.missedTokens)).toBe(true);
    expect(Number.isFinite(wasteOverflow.missedCost)).toBe(true);
    expect(wasteOverflow).toEqual({ missedTokens: 0, missedCost: 0, missCount: 0 });

    const preciosOverflow: ModelPriceSource = { getModel: () => ({ cost: { cacheRead: 1e308 } }) };
    const missPrecioAbsurdo = detectCacheMiss(turno2, turno3, preciosOverflow);
    expect(missPrecioAbsurdo).toBeDefined();
    expect(Number.isFinite(missPrecioAbsurdo!.missedCost)).toBe(true);
    expect(missPrecioAbsurdo!.missedCost).toBe(0);

    const estOverflow = estimarCostesCalentamiento({ fichasEnCache: 1e308, precioCacheReadPorMillon: 1e308 });
    const decOverflow = calentarSoloSiRentable({
      sesionActiva: true,
      enPausaHumanaActiva: true,
      costeCalentarUSD: estOverflow.costeCalentarUSD,
      costeFalloUSD: estOverflow.costeFalloUSD,
      probabilidadContinuacion: 0.9,
    });
    expect(decOverflow.accion).toBe("detener");
    expect(decOverflow.autorizarPulso).toBe(false);
    expect(Number.isFinite(decOverflow.costeCalentarUSD)).toBe(true);
    expect(Number.isFinite(decOverflow.costeFalloEsperadoUSD)).toBe(true);
  });
});
