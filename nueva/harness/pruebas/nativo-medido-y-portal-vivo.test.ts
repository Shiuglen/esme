// Pruebas Empíricas y Red-Team de Ronda 10:
//  1. Compila EN VIVO `nueva/carcasa-nativa/src/bin/esme_nativo.rs` con `rustc --edition 2021 -O -D warnings`
//     (100 % Rust stdlib, 0 crates externos) dentro de `/tmp/esme-swarm-r10-rust/` + ejecuta sus pruebas unitarias Rust (`--test`).
//  2. Ejecuta `--autodiagnostico-json`, lee el `VmRSS` REAL del kernel Linux (`/proc/self/status`) y tiempo de arranque `Instant::now()`,
//     y valida contra `validarPresupuestoCarcasaNativa` demostrando empíricamente `VmRSS < 10 MB` (y `< 15 MB` / `< 80 MB`) y arranque `< 50 ms` (`< 100 ms` / `< 400 ms`).
//  3. Red-Team CLI/URL/binario/datos: bloquea `evil.com`, `0.0.0.0`, `127.0.0.2`, `192.168.1.1`, IPv6 `[::1]`, `http://127.0.0.1@evil.com`,
//     credenciales/tokens en argv, symlinks `esme-arrancar -> /bin/sh`, rutas `--datos` prohibidas (`/`, `/tmp`, `/etc`, `mente_v2`, symlink) y flags maliciosas.
//  4. Supervisión EN VIVO (`--supervisar`) del binario real `bin/esme-arrancar.mjs` conectado al Portal Universal v3:
//     - Verifica limpieza de entorno hijo (envenenando `NODE_OPTIONS` y `ANTHROPIC_API_KEY` en el padre sin romper ni filtrar al hijo).
//     - Verifica healthcheck HTTP loopback, `GET /portal` (200) y `GET /portal/estado` (Ley de Vuelo + Forja + Inmunidad + 10 Dominios).
//     - Verifica ausencia total de procesos huérfanos (`ESRCH`) tanto bajo `SIGTERM` ordenado (borrando `sesion.json`) como bajo `SIGKILL` (`kill -9` vía `PR_SET_PDEATHSIG`),
//       además de rechazo fail-closed cuando el puerto ya está ocupado (`puerto-ocupado`).
import { execFile, spawn } from "node:child_process";
import { access, chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CONTRATO_CARCASA_NATIVA,
  validarPresupuestoCarcasaNativa,
  type MetricasCarcasaNativa,
} from "../src/servidor/contrato-carcasa-nativa.js";

const execFileAsync = promisify(execFile);

const RAIZ_TMP = "/tmp/esme-swarm-r10-rust";
const RUSTC_BIN = "/home/usuario/.local/share/mise/shims/rustc";
const SRC_ESME_NATIVO = path.resolve(import.meta.dirname, "../../carcasa-nativa/src/bin/esme_nativo.rs");
const BIN_ARRANCAR = path.resolve(import.meta.dirname, "../bin/esme-arrancar.mjs");

let tmpBase = "";
let binNativo = "";

interface SalidaAutodiagnosticoNativo {
  readonly ok: boolean;
  readonly binario: string;
  readonly runtime: string;
  readonly licencia: string;
  readonly pid: number;
  readonly so: string;
  readonly arch: string;
  readonly urlValidada: string;
  readonly puerto: number;
  readonly vmRssKb: number;
  readonly vmHwmKb: number;
  readonly vmRssMb: number;
  readonly arranqueMs: number;
  readonly cambioHiloMs: number;
  readonly hilos: number;
  readonly invariantes: {
    readonly loopbackEstricto: boolean;
    readonly umaskHeredadaOctal: string;
    readonly umaskEfectivaOctal: string;
    readonly umaskSegura: boolean;
    readonly sinTokensEnArgv: boolean;
    readonly entornoHijoFiltrado: boolean;
    readonly ceroElectron: boolean;
    readonly ceroCratesGpl3: boolean;
    readonly ceroRedExterna: boolean;
  };
  readonly metricasContrato: MetricasCarcasaNativa;
}

function obtenerPuertoLibre(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("no se pudo reservar puerto libre")));
        return;
      }
      const puerto = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(puerto)));
    });
  });
}

function peticionCruda(o: {
  readonly puerto: number;
  readonly ruta: string;
  readonly cabeceras?: Readonly<Record<string, string>>;
}): Promise<{ readonly status: number; readonly body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: o.puerto, method: "GET", path: o.ruta, headers: o.cabeceras },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (d) => { body += d; });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function ejecutarBinario(
  args: readonly string[],
  envExtra?: Readonly<Record<string, string | undefined>>,
  cwd?: string,
): Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }> {
  const env: Record<string, string> = {
    PATH: process.env["PATH"] ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: process.env["HOME"] ?? "/tmp",
  };
  if (envExtra) {
    for (const [k, v] of Object.entries(envExtra)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  }
  try {
    const res = await execFileAsync(binNativo, [...args], {
      timeout: 10_000,
      encoding: "utf8",
      env,
      ...(cwd ? { cwd } : {}),
    });
    return { code: 0, stdout: res.stdout, stderr: res.stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof e.code === "number" ? e.code : 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
    };
  }
}

function estaVivoPid(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

async function esperarPidMuerto(pid: number, timeoutMs = 4_000): Promise<boolean> {
  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    if (!estaVivoPid(pid)) return true;
    await new Promise((r) => setTimeout(r, 40));
  }
  return !estaVivoPid(pid);
}

beforeAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
  await mkdir(RAIZ_TMP, { recursive: true, mode: 0o700 });
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "run-"));
  binNativo = path.join(RAIZ_TMP, "esme_nativo");

  // Compila el binario real de producción con `rustc --edition 2021 -O -D warnings` (0 crates externos)
  await execFileAsync(
    RUSTC_BIN,
    ["--edition", "2021", "-O", "-D", "warnings", SRC_ESME_NATIVO, "-o", binNativo],
    { timeout: 60_000, encoding: "utf8" },
  );
}, 70_000);

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("Ronda 10: Binario Nativo Rust real (rustc -O) medido en Linux + Supervisión en vivo del Portal v3", () => {
  it("compila y pasa pruebas unitarias Rust internas (--test) y demuestra VmRSS < 10 MB y arranque < 50 ms validados por validarPresupuestoCarcasaNativa", async () => {
    // 1. Ejecuta también los #[cfg(test)] nativos de esme_nativo.rs
    const binTests = path.join(tmpBase, "esme_nativo_test");
    await execFileAsync(
      RUSTC_BIN,
      ["--edition", "2021", "--test", "-D", "warnings", SRC_ESME_NATIVO, "-o", binTests],
      { timeout: 60_000, encoding: "utf8" },
    );
    const resRustTest = await execFileAsync(binTests, [], { timeout: 15_000, encoding: "utf8" });
    expect(resRustTest.stdout).toContain("test result: ok.");

    // 2. Ejecuta --autodiagnostico-json sobre el binario optimizado (-O) y mide también tiempo pared real
    const t0 = performance.now();
    const r = await ejecutarBinario(["--autodiagnostico-json"]);
    const paredMs = performance.now() - t0;
    expect(r.code, r.stderr).toBe(0);
    expect(r.stderr).toBe("");

    const diag = JSON.parse(r.stdout.trim()) as SalidaAutodiagnosticoNativo;
    expect(diag.ok).toBe(true);
    expect(diag.binario).toBe("esme_nativo");
    expect(diag.runtime).toBe("rust-std-puro");
    expect(diag.licencia).toBe("MIT OR Apache-2.0");
    expect(diag.so).toBe("linux");
    expect(diag.urlValidada).toBe("http://127.0.0.1:3840/portal");
    expect(diag.puerto).toBe(3840);

    // Presupuesto real medido desde /proc/self/status del kernel Linux
    expect(diag.vmRssKb).toBeGreaterThan(0);
    expect(diag.vmRssMb).toBeGreaterThan(0);
    expect(diag.vmRssMb).toBeLessThan(10); // Muy por debajo de < 15 MB y del contrato < 80 MB
    expect(diag.arranqueMs).toBeGreaterThanOrEqual(0);
    expect(diag.arranqueMs).toBeLessThan(50); // Muy por debajo de < 100 ms y del contrato < 400 ms
    expect(paredMs).toBeLessThan(150);
    expect(diag.cambioHiloMs).toBeGreaterThanOrEqual(0);
    expect(diag.cambioHiloMs).toBeLessThan(1);

    // Invariantes de endurecimiento verificadas en vivo
    expect(diag.invariantes).toMatchObject({
      loopbackEstricto: true,
      umaskEfectivaOctal: "0077",
      umaskSegura: true,
      sinTokensEnArgv: true,
      entornoHijoFiltrado: true,
      ceroElectron: true,
      ceroCratesGpl3: true,
      ceroRedExterna: true,
    });

    // Validación directa contra el contrato congelado de Carcasa Nativa
    const validacion = validarPresupuestoCarcasaNativa(diag.metricasContrato);
    expect(validacion.ok, validacion.resumen).toBe(true);
    expect(validacion.violaciones).toEqual([]);
    expect(validacion.contratoVersion).toBe(CONTRATO_CARCASA_NATIVA.version);
  }, 60_000);

  it("Red-Team CLI: bloquea URLs no-loopback (evil.com, 0.0.0.0, 127.0.0.2, 192.168.1.1, IPv6, @, traversal), secretos en argv, symlinks y rutas --datos prohibidas", async () => {
    const urlsMaliciosas = [
      "http://evil.com:3840/portal",
      "https://127.0.0.1:3840/portal",
      "http://0.0.0.0:3840/portal",
      "http://127.0.0.2:3840/portal",
      "http://127.1:3840/portal",
      "http://192.168.1.1:3840/portal",
      "http://localhost:3840/portal",
      "http://[::1]:3840/portal",
      "http://[::ffff:127.0.0.1]:3840/portal",
      "http://127.0.0.1@evil.com/portal",
      "http://127.0.0.1:3840@evil.com/portal",
      "http://127.0.0.1.evil.com:3840/portal",
      "http://127.0.0.1:0/portal",
      "http://127.0.0.1:03840/portal",
      "http://127.0.0.1:99999/portal",
      "http://127.0.0.1:3840//evil.com/portal",
      "http://127.0.0.1:3840/../../etc/passwd",
      "http://127.0.0.1:3840/%2e%2e/etc/passwd",
      "http://127.0.0.1:3840/./portal",
      "http://127.0.0.1:3840/portal#ficha=secreto123",
      "http://127.0.0.1:3840/portal?token=secreto123",
      "http://127.0.0.1:3840/portal\r\nX-Injected: 1",
      "file:///etc/passwd",
      "javascript:alert(1)",
    ];

    for (const mala of urlsMaliciosas) {
      const rVal = await ejecutarBinario(["--validar-url", mala]);
      expect(rVal.code, `debía rechazar --validar-url ${mala}`).toBe(2);
      expect(JSON.parse(rVal.stderr.trim()).ok).toBe(false);

      const rDiag = await ejecutarBinario(["--autodiagnostico-json", "--url", mala]);
      expect(rDiag.code, `debía rechazar --autodiagnostico-json --url ${mala}`).toBe(2);
    }

    // URL válida aceptada en --validar-url
    const rOk = await ejecutarBinario(["--validar-url", "http://127.0.0.1:41234/portal"]);
    expect(rOk.code).toBe(0);
    expect(JSON.parse(rOk.stdout.trim())).toMatchObject({
      ok: true,
      urlValidada: "http://127.0.0.1:41234/portal",
      puerto: 41234,
      ruta: "/portal",
    });

    // Argumentos maliciosos, duplicados y secretos en argv
    for (const argvMalo of [
      [],
      ["--bandera-desconocida"],
      ["--autodiagnostico-json", "--supervisar"],
      ["--autodiagnostico-json", "--url", "http://127.0.0.1:3840/portal", "--url", "http://127.0.0.1:3841/portal"],
      ["--autodiagnostico-json", "--falso"],
      ["--validar-url", "sk-ant-api03-CANARIO_ARGV_999"],
      ["--validar-url", "ghp_CANARIOARGV12345678901234567890"],
    ]) {
      const r = await ejecutarBinario(argvMalo);
      expect(r.code, `debía rechazar argv ${JSON.stringify(argvMalo)}`).toBe(2);
    }

    // Symlink binario `esme-arrancar -> /bin/sh` y binario world-writable -> RECHAZADOS fail-closed
    const dirTrampa = path.join(tmpBase, "trampa-bin");
    await mkdir(dirTrampa, { recursive: true, mode: 0o700 });
    const symlinkBin = path.join(dirTrampa, "esme-arrancar");
    await symlink("/bin/sh", symlinkBin);
    const rSymBin = await ejecutarBinario([
      "--supervisar",
      "--url",
      "http://127.0.0.1:41235/portal",
      "--binario",
      symlinkBin,
      "--datos",
      path.join(tmpBase, "datos-sym-bin"),
    ]);
    expect(rSymBin.code).toBe(2);
    expect(JSON.parse(rSymBin.stderr.trim()).codigo).toBe("binario-invalido");

    const binWorldWritable = path.join(dirTrampa, "esme-arrancar.mjs");
    await writeFile(binWorldWritable, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(binWorldWritable, 0o777);
    const rWw = await ejecutarBinario([
      "--supervisar",
      "--url",
      "http://127.0.0.1:41236/portal",
      "--binario",
      binWorldWritable,
      "--datos",
      path.join(tmpBase, "datos-ww-bin"),
    ]);
    expect(rWw.code).toBe(2);
    expect(JSON.parse(rWw.stderr.trim()).codigo).toBe("binario-invalido");

    // Rutas --datos prohibidas (incluyendo symlink)
    const dirDatosSym = path.join(tmpBase, "datos-symlink");
    await symlink("/tmp", dirDatosSym);
    for (const datosMalo of ["/", "/tmp", "/etc/esme", path.join(tmpBase, "mente_v2"), dirDatosSym]) {
      const rDatos = await ejecutarBinario([
        "--supervisar",
        "--url",
        "http://127.0.0.1:41237/portal",
        "--binario",
        BIN_ARRANCAR,
        "--datos",
        datosMalo,
      ]);
      expect(rDatos.code, `debía rechazar --datos ${datosMalo}`).toBe(2);
      expect(JSON.parse(rDatos.stderr.trim()).codigo).toBe("datos-invalidos");
    }
  }, 30_000);

  it("supervisa EN VIVO bin/esme-arrancar.mjs conectado al Portal v3, limpia entorno peligroso, y cierra SIN huérfanos bajo SIGTERM y SIGKILL", async () => {
    // Caso A: Supervisión viva + Portal Universal v3 + limpieza de entorno + parada ordenada SIGTERM
    const puertoA = await obtenerPuertoLibre();
    const dirDatosA = path.join(tmpBase, "datos-sup-sigterm");
    const urlA = `http://127.0.0.1:${puertoA}/portal`;

    const procA = spawn(
      binNativo,
      [
        "--supervisar",
        "--url",
        urlA,
        "--binario",
        BIN_ARRANCAR,
        "--datos",
        dirDatosA,
        "--falso",
        "--timeout-arranque-ms",
        "15000",
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: process.env["PATH"] ?? "/usr/local/bin:/usr/bin:/bin",
          HOME: process.env["HOME"] ?? "/tmp",
          // Variables envenenadas que el supervisor DEBE filtrar antes de lanzar el hijo:
          NODE_OPTIONS: "--flag-inexistente-que-romperia-node-si-se-filtrase",
          ANTHROPIC_API_KEY: "sk-ant-api03-VENENO_ENTORNO_SUPERVISOR",
          OPENROUTER_API_KEY: "sk-or-v1-VENENO_ENTORNO_SUPERVISOR",
        },
      },
    );

    let stderrA = "";
    procA.stderr.on("data", (d: Buffer) => { stderrA += d.toString("utf8"); });

    const eventoListoA = await new Promise<{
      readonly evento: string;
      readonly ok: boolean;
      readonly httpStatus: number;
      readonly childPid: number;
      readonly vmRssKb: number;
    }>((resolve, reject) => {
      let buf = "";
      const timer = setTimeout(() => reject(new Error(`timeout esperando listoA; stderr=${stderrA}`)), 16_000);
      procA.stdout.on("data", (d: Buffer) => {
        buf += d.toString("utf8");
        for (const linea of buf.split("\n")) {
          const l = linea.trim();
          if (l.startsWith("{") && l.includes('"evento":"listo"')) {
            clearTimeout(timer);
            resolve(JSON.parse(l));
            return;
          }
        }
      });
      procA.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`supervisor A salió prematuramente (${String(code)}); stderr=${stderrA}`));
      });
    });

    try {
      expect(eventoListoA.ok).toBe(true);
      expect(eventoListoA.httpStatus).toBe(200);
      expect(eventoListoA.childPid).toBeGreaterThan(0);
      expect(eventoListoA.vmRssKb).toBeGreaterThan(0);
      expect(eventoListoA.vmRssKb / 1024).toBeLessThan(15);
      expect(estaVivoPid(eventoListoA.childPid)).toBe(true);

      // Lee sesion.json generado por esme-arrancar y consulta Portal Universal v3 EN VIVO
      const rutaSesionA = path.join(dirDatosA, "sesion.json");
      const sesionA = JSON.parse(await readFile(rutaSesionA, "utf8")) as {
        readonly puerto: number;
        readonly tokenBearer: string;
      };
      expect(sesionA.puerto).toBe(puertoA);

      const rHtml = await peticionCruda({ puerto: puertoA, ruta: "/portal" });
      expect(rHtml.status).toBe(200);
      expect(rHtml.body).toContain("pill-ley-vuelo");

      const rEstado = await peticionCruda({
        puerto: puertoA,
        ruta: "/portal/estado",
        cabeceras: { Authorization: `Bearer ${sesionA.tokenBearer}` },
      });
      expect(rEstado.status).toBe(200);
      const estado = JSON.parse(rEstado.body) as {
        readonly ok: boolean;
        readonly leyVuelo: { readonly ley: string };
        readonly forja: readonly unknown[];
        readonly dominios10: readonly unknown[];
      };
      expect(estado.ok).toBe(true);
      expect(["normal-law", "alternate-law", "direct-law"]).toContain(estado.leyVuelo.ley);
      expect(estado.forja.length).toBeGreaterThanOrEqual(3);
      expect(estado.dominios10.length).toBe(10);

      // Envía SIGTERM al supervisor Rust y comprueba salida limpia + 0 huérfanos + borrado de sesion.json
      const salidaA = new Promise<number | null>((resolve) => {
        procA.once("exit", (code) => resolve(code));
      });
      procA.kill("SIGTERM");
      expect(await salidaA).toBe(0);
      expect(await esperarPidMuerto(eventoListoA.childPid, 4_000)).toBe(true);
      await expect(access(rutaSesionA)).rejects.toThrow();
      await expect(peticionCruda({ puerto: puertoA, ruta: "/portal" })).rejects.toThrow();
    } finally {
      if (procA.exitCode === null) procA.kill("SIGKILL");
      if (estaVivoPid(eventoListoA.childPid)) {
        try { process.kill(eventoListoA.childPid, "SIGKILL"); } catch { /* ya murió */ }
      }
    }

    // Caso B: SIGKILL (kill -9) directo al supervisor -> Linux PR_SET_PDEATHSIG=SIGTERM garantiza 0 huérfanos igualmente
    const puertoB = await obtenerPuertoLibre();
    const dirDatosB = path.join(tmpBase, "datos-sup-sigkill");
    const procB = spawn(
      binNativo,
      [
        "--supervisar",
        "--url",
        `http://127.0.0.1:${puertoB}/portal`,
        "--binario",
        BIN_ARRANCAR,
        "--datos",
        dirDatosB,
        "--falso",
        "--timeout-arranque-ms",
        "15000",
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: process.env["PATH"] ?? "/usr/local/bin:/usr/bin:/bin",
          HOME: process.env["HOME"] ?? "/tmp",
        },
      },
    );

    let stderrB = "";
    procB.stderr.on("data", (d: Buffer) => { stderrB += d.toString("utf8"); });
    const eventoListoB = await new Promise<{ readonly childPid: number }>((resolve, reject) => {
      let buf = "";
      const timer = setTimeout(() => reject(new Error(`timeout esperando listoB; stderr=${stderrB}`)), 16_000);
      procB.stdout.on("data", (d: Buffer) => {
        buf += d.toString("utf8");
        for (const linea of buf.split("\n")) {
          const l = linea.trim();
          if (l.startsWith("{") && l.includes('"evento":"listo"')) {
            clearTimeout(timer);
            resolve(JSON.parse(l));
            return;
          }
        }
      });
      procB.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`supervisor B salió prematuramente (${String(code)}); stderr=${stderrB}`));
      });
    });

    try {
      expect(estaVivoPid(eventoListoB.childPid)).toBe(true);
      const salidaB = new Promise<void>((resolve) => { procB.once("exit", () => resolve()); });
      procB.kill("SIGKILL");
      await salidaB;
      // El kernel Linux entrega SIGTERM al hijo automáticamente vía PR_SET_PDEATHSIG
      expect(await esperarPidMuerto(eventoListoB.childPid, 4_000)).toBe(true);
    } finally {
      if (estaVivoPid(eventoListoB.childPid)) {
        try { process.kill(eventoListoB.childPid, "SIGKILL"); } catch { /* ya murió */ }
      }
    }

    // Caso C: Guardia anti port-squatting (puerto ya ocupado -> falla cerrado sin lanzar hijo)
    const servidorOcupado = net.createServer();
    await new Promise<void>((resolve) => servidorOcupado.listen(0, "127.0.0.1", () => resolve()));
    try {
      const addrOcupado = servidorOcupado.address() as net.AddressInfo;
      const rOcupado = await ejecutarBinario([
        "--supervisar",
        "--url",
        `http://127.0.0.1:${addrOcupado.port}/portal`,
        "--binario",
        BIN_ARRANCAR,
        "--datos",
        path.join(tmpBase, "datos-puerto-ocupado"),
        "--falso",
      ]);
      expect(rOcupado.code).toBe(1);
      expect(JSON.parse(rOcupado.stderr.trim()).codigo).toBe("puerto-ocupado");
    } finally {
      await new Promise<void>((resolve) => servidorOcupado.close(() => resolve()));
    }
  }, 60_000);

  it("regresiones Red-Team #220: .config/Esme sin HOME, archivo en --datos, secretos en ESME_*, symlink padre/PATH relativo, HTTP/1.999 y SIGHUP sin huérfanos", async () => {
    // 1. #220-1: .config/Esme bloqueado sin HOME y con HOME falseado + archivo regular + segmentos sensibles
    const rSinHome = await ejecutarBinario(
      [
        "--supervisar",
        "--url",
        "http://127.0.0.1:41240/portal",
        "--binario",
        BIN_ARRANCAR,
        "--datos",
        "/home/usuario/.config/Esme/mente",
      ],
      { HOME: undefined },
    );
    expect(rSinHome.code).toBe(2);
    expect(JSON.parse(rSinHome.stderr.trim()).codigo).toBe("datos-invalidos");

    const rFakeHome = await ejecutarBinario(
      [
        "--supervisar",
        "--url",
        "http://127.0.0.1:41241/portal",
        "--binario",
        BIN_ARRANCAR,
        "--datos",
        "/home/usuario/.config/Esme/mente",
      ],
      { HOME: "/tmp/fakehome" },
    );
    expect(rFakeHome.code).toBe(2);
    expect(JSON.parse(rFakeHome.stderr.trim()).codigo).toBe("datos-invalidos");

    const archivoRegular = path.join(tmpBase, "archivo-regular-datos");
    await writeFile(archivoRegular, "no-es-carpeta\n", "utf8");
    const rArchReg = await ejecutarBinario([
      "--supervisar",
      "--url",
      "http://127.0.0.1:41242/portal",
      "--binario",
      BIN_ARRANCAR,
      "--datos",
      archivoRegular,
    ]);
    expect(rArchReg.code).toBe(2);
    expect(JSON.parse(rArchReg.stderr.trim()).codigo).toBe("datos-invalidos");

    for (const segSensible of [".claude/datos", ".kube/datos", ".docker/datos", ".npmrc", ".netrc", ".git-credentials", "claves.env"]) {
      const rSeg = await ejecutarBinario([
        "--supervisar",
        "--url",
        "http://127.0.0.1:41243/portal",
        "--binario",
        BIN_ARRANCAR,
        "--datos",
        path.join(tmpBase, segSensible),
      ]);
      expect(rSeg.code, `debía bloquear --datos con ${segSensible}`).toBe(2);
      expect(JSON.parse(rSeg.stderr.trim()).codigo).toBe("datos-invalidos");
    }

    // 2. #220-2: secretos en variables ESME_PORTAL_URL, ESME_DATOS y ESME_ARRANCAR_BIN bloqueados fail-closed
    const rEnvUrl = await ejecutarBinario(["--autodiagnostico-json"], {
      ESME_PORTAL_URL: "http://127.0.0.1:3840/ghp_SECRETO1234567890",
    });
    expect(rEnvUrl.code).toBe(2);

    const rEnvUrlLive = await ejecutarBinario(["--autodiagnostico-json"], {
      ESME_PORTAL_URL: "http://127.0.0.1:3840/sk-live-secret1234",
    });
    expect(rEnvUrlLive.code).toBe(2);

    const rEnvDatos = await ejecutarBinario(
      ["--supervisar", "--url", "http://127.0.0.1:41244/portal", "--binario", BIN_ARRANCAR],
      { ESME_DATOS: path.join(tmpBase, "ghp_SECRETO1234567890") },
    );
    expect(rEnvDatos.code).toBe(2);
    expect(JSON.parse(rEnvDatos.stderr.trim()).codigo).toBe("datos-invalidos");

    const rEnvBin = await ejecutarBinario(
      ["--supervisar", "--url", "http://127.0.0.1:41245/portal", "--datos", path.join(tmpBase, "datos-env-bin")],
      { ESME_ARRANCAR_BIN: "/tmp/AKIA1234567890ABCDEF/esme-arrancar" },
    );
    expect(rEnvBin.code).toBe(2);
    expect(JSON.parse(rEnvBin.stderr.trim()).codigo).toBe("binario-invalido");

    // 3. #220-3: symlink en directorio padre, --binario relativo, PATH=".:..." y dir world-writable en PATH bloqueados
    const dirRealBin = path.join(tmpBase, "real-bin");
    const dirSymPadre = path.join(tmpBase, "sym-dir-bin");
    const dirWwPath = path.join(tmpBase, "ww-path-dir");
    await mkdir(dirRealBin, { recursive: true, mode: 0o700 });
    await mkdir(dirWwPath, { recursive: true, mode: 0o777 });
    await chmod(dirWwPath, 0o777);
    const binFalsoReal = path.join(dirRealBin, "esme-arrancar");
    await writeFile(binFalsoReal, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(binFalsoReal, 0o700);
    await symlink(dirRealBin, dirSymPadre);

    const rSymPadre = await ejecutarBinario([
      "--supervisar",
      "--url",
      "http://127.0.0.1:41246/portal",
      "--binario",
      path.join(dirSymPadre, "esme-arrancar"),
      "--datos",
      path.join(tmpBase, "datos-sym-padre"),
    ]);
    expect(rSymPadre.code).toBe(2);
    expect(JSON.parse(rSymPadre.stderr.trim()).codigo).toBe("binario-invalido");

    const rBinRel = await ejecutarBinario(
      [
        "--supervisar",
        "--url",
        "http://127.0.0.1:41247/portal",
        "--binario",
        "./esme-arrancar",
        "--datos",
        path.join(tmpBase, "datos-bin-rel"),
      ],
      undefined,
      dirRealBin,
    );
    expect(rBinRel.code).toBe(2);
    expect(JSON.parse(rBinRel.stderr.trim()).codigo).toBe("binario-invalido");

    const rPathPunto = await ejecutarBinario(
      ["--supervisar", "--url", "http://127.0.0.1:41248/portal", "--datos", path.join(tmpBase, "datos-path-punto")],
      { PATH: ".:/usr/bin" },
      dirRealBin,
    );
    expect(rPathPunto.code).toBe(2);
    expect(JSON.parse(rPathPunto.stderr.trim()).codigo).toBe("binario-invalido");

    const binEnWw = path.join(dirWwPath, "esme-arrancar");
    await writeFile(binEnWw, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(binEnWw, 0o755);
    const rPathWw = await ejecutarBinario(
      ["--supervisar", "--url", "http://127.0.0.1:41249/portal", "--datos", path.join(tmpBase, "datos-path-ww")],
      { PATH: `${dirWwPath}:/usr/bin` },
    );
    expect(rPathWw.code).toBe(2);
    expect(JSON.parse(rPathWw.stderr.trim()).codigo).toBe("binario-invalido");

    // 4. #220-5: servidor loopback respondiendo "HTTP/1.999 200 BOGUS" es RECHAZADO y respeta timeout acotado sin huérfanos
    const puertoBogus = await obtenerPuertoLibre();
    const dirBogusBin = path.join(tmpBase, "bogus-http-bin");
    await mkdir(dirBogusBin, { recursive: true, mode: 0o700 });
    const binBogus = path.join(dirBogusBin, "esme-arrancar.mjs");
    const pidArchivoBogus = path.join(tmpBase, "bogus-child.pid");
    await writeFile(
      binBogus,
      [
        "#!/usr/bin/env node",
        'import net from "node:net";',
        'import { writeFileSync } from "node:fs";',
        `writeFileSync(${JSON.stringify(pidArchivoBogus)}, String(process.pid), "utf8");`,
        "const idx = process.argv.indexOf('--puerto');",
        "const p = Number(process.argv[idx + 1]);",
        "const srv = net.createServer((sock) => {",
        '  sock.once("data", () => { sock.end("HTTP/1.999 200 BOGUS\\r\\n\\r\\n"); });',
        "});",
        'srv.listen(p, "127.0.0.1");',
        'process.on("SIGTERM", () => { srv.close(() => process.exit(0)); });',
      ].join("\n"),
      "utf8",
    );
    await chmod(binBogus, 0o700);

    const tBogus0 = performance.now();
    const rBogus = await ejecutarBinario([
      "--supervisar",
      "--url",
      `http://127.0.0.1:${puertoBogus}/portal`,
      "--binario",
      binBogus,
      "--datos",
      path.join(tmpBase, "datos-bogus"),
      "--timeout-arranque-ms",
      "900",
    ]);
    const durBogusMs = performance.now() - tBogus0;
    expect(rBogus.code).toBe(1);
    expect(rBogus.stdout).not.toContain('"evento":"listo"');
    expect(JSON.parse(rBogus.stderr.trim()).codigo).toBe("healthcheck-timeout");
    expect(durBogusMs).toBeLessThan(3_500);
    const pidBogus = Number((await readFile(pidArchivoBogus, "utf8")).trim());
    expect(await esperarPidMuerto(pidBogus, 3_000)).toBe(true);

    // 5. #220-6: SIGHUP en supervisor vivo detiene limpiamente al hijo (exit 0, ok:true, 0 huérfanos, sesion.json borrado)
    const puertoHup = await obtenerPuertoLibre();
    const dirDatosHup = path.join(tmpBase, "datos-sup-sighup");
    const procHup = spawn(
      binNativo,
      [
        "--supervisar",
        "--url",
        `http://127.0.0.1:${puertoHup}/portal`,
        "--binario",
        BIN_ARRANCAR,
        "--datos",
        dirDatosHup,
        "--falso",
        "--timeout-arranque-ms",
        "15000",
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: process.env["PATH"] ?? "/usr/local/bin:/usr/bin:/bin",
          HOME: process.env["HOME"] ?? "/tmp",
        },
      },
    );
    let stdoutHup = "";
    let stderrHup = "";
    procHup.stderr.on("data", (d: Buffer) => { stderrHup += d.toString("utf8"); });
    const listoHup = await new Promise<{ readonly childPid: number }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout esperando listoHup; stderr=${stderrHup}`)), 16_000);
      procHup.stdout.on("data", (d: Buffer) => {
        stdoutHup += d.toString("utf8");
        for (const linea of stdoutHup.split("\n")) {
          const l = linea.trim();
          if (l.startsWith("{") && l.includes('"evento":"listo"')) {
            clearTimeout(timer);
            resolve(JSON.parse(l));
            return;
          }
        }
      });
      procHup.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`supervisor HUP salió prematuramente (${String(code)}); stderr=${stderrHup}`));
      });
    });

    try {
      expect(estaVivoPid(listoHup.childPid)).toBe(true);
      const salidaHup = new Promise<number | null>((resolve) => { procHup.once("exit", (code) => resolve(code)); });
      procHup.kill("SIGHUP");
      expect(await salidaHup).toBe(0);
      expect(stdoutHup).toContain('"evento":"detenido","ok":true');
      expect(await esperarPidMuerto(listoHup.childPid, 4_000)).toBe(true);
      await expect(access(path.join(dirDatosHup, "sesion.json"))).rejects.toThrow();
    } finally {
      if (procHup.exitCode === null) procHup.kill("SIGKILL");
      if (estaVivoPid(listoHup.childPid)) {
        try { process.kill(listoHup.childPid, "SIGKILL"); } catch { /* ya murió */ }
      }
    }
  }, 60_000);
});
