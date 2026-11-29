// Pruebas E2E en vivo y Red-Team de Ronda 8 (`esme arrancar`, `contrato-carcasa-nativa.ts` y pulido móvil 390px):
//  1. Arranca `iniciarEsmeArrancar(...)` sobre `/tmp/esme-swarm-r8-vivo` (`puerto: 0`) conectando el `OrganismoEsme` real:
//     - Verifica permisos estrictos `0700` en `--datos` y `0600` en `sesion.json` (archivo regular, sin symlink).
//     - Verifica que stdout/resumen por defecto JAMÁS filtra el token Bearer (solo con `--mostrar-url-token` + advertencia).
//     - Verifica `/portal/estado`, `/manifest.webmanifest`, `/sw.js` y un chat EN VIVO pasando por `OrganismoUnificado` con redacción de secretos.
//     - Verifica apagado limpio e idempotente (`cerrar()` y `SIGTERM` en subproceso real `bin/esme-arrancar.mjs`).
//  2. Red-Team `esme-arrancar.ts`: bloquea `--datos /`, `/tmp`, `/etc/...`, `$HOME`, `mente_v2`, `~/.ssh`, `~/.config/Esme`, `~/rea`, symlinks, puertos inválidos y flags desconocidas.
//  3. Red-Team `contrato-carcasa-nativa.ts`: valida `<80 MB RSS`, `<400 ms` arranque, `<1 ms` cambio de hilo, `0` Electron, `0` GPL-3.0, Tauri v2 y `nueva/movil/`.
//  4. Chrome Headless real móvil `390×844` sobre el servidor vivo de `iniciarEsmeArrancar`:
//     - Verifica que los 3 selectores (`IA`, `Esfuerzo`, `Modo`) se leen completos SIN truncado y con `scrollWidth <= clientWidth` (0 overflow),
//       verifica comandos de Ronda 8 en la paleta `Ctrl+K`, 0 errores consola, 0 red externa, 0 animaciones en reposo,
//       y guarda captura `portal-movil-pwa-v2.png`.
import { execFile, spawn } from "node:child_process";
import http from "node:http";
import { access, constants as fsConstants, lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ejecutarCliArrancar,
  formatearResumenArranque,
  iniciarEsmeArrancar,
  parsearArgumentosArrancar,
  parsearPuertoArranque,
  validarRutaDatosArranque,
  type ArchivoSesionArrancar,
} from "../src/cli/esme-arrancar.js";
import {
  CONTRATO_CARCASA_NATIVA,
  validarPresupuestoCarcasaNativa,
  type MetricasCarcasaNativa,
} from "../src/servidor/contrato-carcasa-nativa.js";

const execFileAsync = promisify(execFile);

const RAIZ_TMP = "/tmp/esme-swarm-r8-vivo";
const BIN_ARRANCAR = path.resolve(import.meta.dirname, "../bin/esme-arrancar.mjs");
const CHROME_BIN = "/opt/google/chrome/google-chrome";
const PUPPETEER_PATH = path.resolve(import.meta.dirname, "../../esme/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js");
const RUTA_CAPTURA_MOVIL_V2 = "/home/usuario/.gemini/antigravity/brain/00000000-0000-0000-0000-000000000000/portal-movil-pwa-v2.png";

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
        headers: o.cabeceras,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (d) => { body += d; });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    if (o.cuerpo !== undefined) req.write(o.cuerpo);
    req.end();
  });
}

beforeAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
  await mkdir(RAIZ_TMP, { recursive: true, mode: 0o700 });
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "run-"));
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("Ronda 8: esme arrancar en vivo + Contrato Carcasa Nativa <80 MB + Móvil 390px pulido", () => {
  it("arranca OrganismoUnificado + Portal v2 en vivo (puerto 0), verifica 0700/0600, 0 fuga Bearer en stdout, chat real, --solo-diagnostico y apagado limpio", async () => {
    const dirVivo = path.join(tmpBase, "datos-vivo");
    const dirDiag = path.join(tmpBase, "datos-diag");
    const salidasPorDefecto: string[] = [];

    // 1. Modo --solo-diagnostico: 0 puertos abiertos, 0 sesion.json, carpeta 0700
    const instDiag = await iniciarEsmeArrancar({
      datos: dirDiag,
      puerto: 0,
      soloDiagnostico: true,
      probarBinario: async (bin) => ({ ok: bin === "bwrap" || bin === "git" || bin === "claude", salida: `${bin} 1.0.0` }),
    });
    expect(instDiag.modo).toBe("solo-diagnostico");
    expect(instDiag.puerto).toBeNull();
    expect(instDiag.rutaSesion).toBeNull();
    expect(instDiag.diagnostico.casasDetectadas).toContain("anthropic");
    expect((await lstat(dirDiag)).mode & 0o777).toBe(0o700);
    await expect(lstat(path.join(dirDiag, "sesion.json"))).rejects.toThrow();

    // 2. Arranque EN VIVO completo conectando OrganismoUnificado + PortalUniversal v2
    const inst = await iniciarEsmeArrancar({
      datos: dirVivo,
      puerto: 0,
      falso: true,
      probarBinario: async (bin) => ({
        ok: bin === "bwrap" || bin === "git" || bin === "claude" || bin === "gemini",
        salida: `${bin} 2.0.0`,
      }),
      escribirSalida: (s) => { salidasPorDefecto.push(s); },
    });

    const puerto = inst.puerto!;
    const rutaSesion = inst.rutaSesion!;
    const token = inst.tokenBearer!;
    expect(inst.modo).toBe("vivo");
    expect(puerto).toBeGreaterThan(0);
    expect(token.length).toBeGreaterThanOrEqual(32);

    // Permisos estrictos 0700 en datos y 0600 en sesion.json
    const stDir = await lstat(dirVivo);
    expect(stDir.isSymbolicLink()).toBe(false);
    expect(stDir.mode & 0o777).toBe(0o700);

    const stSesion = await lstat(rutaSesion);
    expect(stSesion.isSymbolicLink()).toBe(false);
    expect(stSesion.isFile()).toBe(true);
    expect(stSesion.mode & 0o777).toBe(0o600);

    const sesionJson = JSON.parse(await readFile(rutaSesion, "utf8")) as ArchivoSesionArrancar;
    expect(sesionJson.host).toBe("127.0.0.1");
    expect(sesionJson.puerto).toBe(puerto);
    expect(sesionJson.tokenBearer).toBe(token);
    expect(sesionJson.organismoSelloSha256).toMatch(/^[a-f0-9]{64}$/);

    // JAMÁS imprime Bearer token en stdout por defecto
    const textoConsola = salidasPorDefecto.join("");
    expect(textoConsola).toContain(`http://127.0.0.1:${puerto}/portal`);
    expect(textoConsola).not.toContain(token);
    expect(textoConsola).not.toContain("#ficha=");

    try {
      const auth = { Authorization: `Bearer ${token}` };
      const jsonHeaders = { ...auth, "Content-Type": "application/json" };

      // 3. Verifica /portal/estado (401 sin Bearer, 200 con Bearer y datos del OrganismoUnificado real)
      expect((await peticionCruda({ puerto, ruta: "/portal/estado" })).status).toBe(401);
      const rEstado = await peticionCruda({ puerto, ruta: "/portal/estado", cabeceras: auth });
      expect(rEstado.status).toBe(200);
      const estado = JSON.parse(rEstado.body) as {
        ok: boolean;
        proyectoActivoId: string;
        organismo: { memoriaOrigen: string };
      };
      expect(estado.ok).toBe(true);
      expect(estado.proyectoActivoId).toBe("primer-espacio");
      expect(estado.organismo.memoriaOrigen).toContain("organismo-unificado");

      // 4. Verifica /manifest.webmanifest y /sw.js
      const rMan = await peticionCruda({ puerto, ruta: "/manifest.webmanifest" });
      expect(rMan.status).toBe(200);
      expect(JSON.parse(rMan.body).display).toBe("standalone");
      const rSw = await peticionCruda({ puerto, ruta: "/sw.js" });
      expect(rSw.status).toBe(200);
      expect(rSw.body).toContain('"/portal/"');

      // 5. Envía chat EN VIVO a través del OrganismoUnificado real + verifica redacción de secretos
      const rChat = await peticionCruda({
        puerto,
        metodo: "POST",
        ruta: "/portal/chat",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({
          texto: "Analiza el estado del proyecto con token sk-ant-api03-CANARIO_R8_VIVO_999",
          modelo: "auto",
          esfuerzo: "normal",
          modo: "conversar",
        }),
      });
      expect(rChat.status).toBe(200);
      expect(rChat.body).not.toContain("CANARIO_R8_VIVO_999");
      const chatJson = JSON.parse(rChat.body) as {
        ok: boolean;
        respuesta: { texto: string; resultado: string; veredictoDominio?: { etiqueta: string } };
      };
      expect(chatJson.ok).toBe(true);
      expect(chatJson.respuesta.resultado).toBe("ok");
      expect(chatJson.respuesta.texto).toContain("Respuesta verificada");
      expect(chatJson.respuesta.veredictoDominio?.etiqueta).toContain("Verificado");
    } finally {
      // 6. Apagado limpio e idempotente + eliminación de sesion.json
      await inst.cerrar();
      await inst.cerrar();
    }

    // Tras cerrar: puerto cerrado y sesion.json borrado
    await expect(lstat(rutaSesion)).rejects.toThrow();
    await expect(peticionCruda({ puerto, ruta: "/manifest.webmanifest" })).rejects.toThrow();

    // 7. Bandera explícita --mostrar-url-token imprime advertencia y #ficha=
    const dirWarn = path.join(tmpBase, "datos-warn");
    const instWarn = await iniciarEsmeArrancar({
      datos: dirWarn,
      puerto: 0,
      falso: true,
      mostrarUrlToken: true,
      probarBinario: async () => ({ ok: true, salida: "1.0.0" }),
    });
    try {
      expect(instWarn.resumenConsola).toContain("[ADVERTENCIA SEGURIDAD]");
      expect(instWarn.resumenConsola).toContain(`#ficha=${instWarn.tokenBearer}`);
    } finally {
      await instWarn.cerrar();
    }
  }, 45_000);

  it("Red-Team esme-arrancar: rechaza --datos prohibidos (/, /tmp, mente_v2, ~/.ssh, symlinks), puertos inválidos y prueba subproceso real bin/esme-arrancar.mjs + SIGTERM", async () => {
    const homeActual = homedir();

    // Rutas --datos prohibidas fallan cerrado
    const enlaceMalicioso = path.join(tmpBase, "enlace-prohibido");
    await symlink(tmpBase, enlaceMalicioso);

    for (const rutaMala of [
      "/",
      "/tmp",
      "/etc/esme-portal",
      homeActual,
      "~",
      "/home/usuario/esme/data/mente_v2",
      "/home/usuario/esme/data/mente_v2/sub",
      path.join(homeActual, ".ssh", "esme"),
      path.join(homeActual, ".config", "Esme", "portal"),
      path.join(homeActual, "rea", "portal"),
      enlaceMalicioso,
      "ruta\x00nula",
      "",
    ]) {
      expect(() => validarRutaDatosArranque(rutaMala, homeActual), rutaMala).toThrow();
    }

    // Puertos inválidos fallan cerrado
    for (const pMalo of [-1, 65536, 99999, Number.NaN, Number.POSITIVE_INFINITY, 3840.5, "abc", "8080;id"]) {
      expect(() => parsearPuertoArranque(pMalo), String(pMalo)).toThrow();
    }
    expect(parsearPuertoArranque("0")).toBe(0);
    expect(parsearPuertoArranque(0)).toBe(0);
    expect(parsearPuertoArranque("4321")).toBe(4321);

    // Flags desconocidas -> exit 2
    expect(() => parsearArgumentosArrancar(["--bandera-inexistente"])).toThrow();
    const errs: string[] = [];
    const rcBad = await ejecutarCliArrancar(["--puerto", "99999"], { stderr: (s) => errs.push(s) });
    expect(rcBad).toBe(2);
    expect(errs.join("")).toContain("argumento inválido");

    // bin/esme-arrancar.mjs tiene permiso ejecutable (+x) y corre --solo-diagnostico y arranque+SIGTERM limpio
    await access(BIN_ARRANCAR, fsConstants.X_OK);
    const dirBinDiag = path.join(tmpBase, "bin-diag");
    const resDiag = await execFileAsync(BIN_ARRANCAR, ["--solo-diagnostico", "--datos", dirBinDiag], {
      timeout: 20_000,
    });
    expect(resDiag.stdout).toContain("--solo-diagnostico completado");
    expect(resDiag.stdout).not.toContain("#ficha=");
    expect((await lstat(dirBinDiag)).mode & 0o777).toBe(0o700);

    // Subproceso real en vivo + SIGTERM limpio sin fugas de token en stdout
    const dirBinVivo = path.join(tmpBase, "bin-vivo");
    const hijo = spawn(BIN_ARRANCAR, ["--puerto", "0", "--datos", dirBinVivo, "--falso"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdoutHijo = "";
    let stderrHijo = "";
    hijo.stdout.setEncoding("utf8");
    hijo.stderr.setEncoding("utf8");
    hijo.stdout.on("data", (d: string) => { stdoutHijo += d; });
    hijo.stderr.on("data", (d: string) => { stderrHijo += d; });

    await new Promise<void>((resolve, reject) => {
      const to = setTimeout(() => reject(new Error(`timeout esperando arranque: ${stdoutHijo} ${stderrHijo}`)), 15_000);
      hijo.stdout.on("data", () => {
        if (stdoutHijo.includes("Sesión privada:")) {
          clearTimeout(to);
          resolve();
        }
      });
      hijo.once("exit", (c) => {
        clearTimeout(to);
        reject(new Error(`hijo salió prematuramente con código ${c}: ${stderrHijo}`));
      });
    });

    const rutaSesHijo = path.join(dirBinVivo, "sesion.json");
    expect((await lstat(rutaSesHijo)).mode & 0o777).toBe(0o600);
    const sesHijo = JSON.parse(await readFile(rutaSesHijo, "utf8")) as ArchivoSesionArrancar;
    expect(stdoutHijo).not.toContain(sesHijo.tokenBearer);
    expect(stderrHijo).not.toContain(sesHijo.tokenBearer);

    const codigoSalida = await new Promise<number | null>((resolve, reject) => {
      const to = setTimeout(() => {
        hijo.kill("SIGKILL");
        reject(new Error("timeout en apagado SIGTERM"));
      }, 10_000);
      hijo.once("exit", (code) => {
        clearTimeout(to);
        resolve(code);
      });
      hijo.kill("SIGTERM");
    });
    expect(codigoSalida).toBe(0);
    await expect(lstat(rutaSesHijo)).rejects.toThrow();
  }, 45_000);

  it("Contrato Carcasa Nativa Ultraligera (<80 MB RSS, <400 ms arranque, <1 ms hilo, 0 Electron, 0 GPL-3.0, Tauri v2 + nueva/movil/)", () => {
    expect(CONTRATO_CARCASA_NATIVA.selloSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(CONTRATO_CARCASA_NATIVA.presupuesto.maxRssReposoMbExclusivo).toBe(80);
    expect(CONTRATO_CARCASA_NATIVA.presupuesto.maxArranqueMsExclusivo).toBe(400);
    expect(CONTRATO_CARCASA_NATIVA.presupuesto.maxCambioHiloMsExclusivo).toBe(1);
    expect(CONTRATO_CARCASA_NATIVA.compatibilidad.puenteMovilRuta).toBe("nueva/movil/");

    const baseValida: MetricasCarcasaNativa = {
      rssReposoMb: 46.5,
      arranqueMs: 185,
      cambioHiloMs: 0.35,
      dependenciasElectron: 0,
      cratesGpl3: 0,
      dependenciasNpm: ["@tauri-apps/api", "vite"],
      crates: [
        { nombre: "tauri", licencia: "MIT OR Apache-2.0", version: "2.5.0" },
        { nombre: "serde", licencia: "MIT OR Apache-2.0", version: "1.0.219" },
      ],
      tauriVersion: "2.5.0",
      licenciaRuntime: "MIT OR Apache-2.0",
      puenteMovilCompatible: true,
      animacionesEnReposo: 0,
      peticionesExternasArranque: 0,
    };
    const rOk = validarPresupuestoCarcasaNativa(baseValida);
    expect(rOk.ok).toBe(true);
    expect(rOk.violaciones).toEqual([]);
    expect(rOk.selloSha256).toMatch(/^[a-f0-9]{64}$/);

    // Determinismo exacto del veredicto y sello
    expect(validarPresupuestoCarcasaNativa(baseValida)).toEqual(rOk);

    // Fronteras exactas y ataques Red-Team rechazados fail-closed
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, rssReposoMb: 80 }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, rssReposoMb: Number.NaN }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, rssReposoMb: 0 }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, arranqueMs: 400 }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, cambioHiloMs: 1 }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, dependenciasElectron: 1 }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, dependenciasNpm: ["electron"] }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, dependenciasNpm: ["@electron/rebuild"] }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, cratesGpl3: 1 }).ok).toBe(false);
    expect(
      validarPresupuestoCarcasaNativa({
        ...baseValida,
        crates: [{ nombre: "crate-gpl", licencia: "GPL-3.0-only" }],
      }).ok,
    ).toBe(false);
    expect(
      validarPresupuestoCarcasaNativa({
        ...baseValida,
        crates: [{ nombre: "crate-agpl", licencia: "AGPL-3.0-or-later" }],
      }).ok,
    ).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, tauriVersion: "1.6.2" }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, licenciaRuntime: "GPL-3.0" }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, puenteMovilCompatible: false }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, animacionesEnReposo: 1 }).ok).toBe(false);
    expect(validarPresupuestoCarcasaNativa({ ...baseValida, peticionesExternasArranque: 1 }).ok).toBe(false);
    const conProto = JSON.parse('{"__proto__":{"polluted":true},"rssReposoMb":40,"arranqueMs":100,"cambioHiloMs":0.2,"dependenciasElectron":0,"cratesGpl3":0}') as MetricasCarcasaNativa;
    expect(validarPresupuestoCarcasaNativa(conProto).ok).toBe(false);
  });

  it("regresiones Red-Team #168: licencias copyleft/NC largas, variantes Electron/vacío, selloSha256 completo, proto no enumerable/boolean/whitespace/semver 2.0.0-alpha, puerto vacío, prefijos sistema/case-insensitive y sesión/redacción/proto en esme-arrancar", async () => {
    const baseValida: MetricasCarcasaNativa = {
      rssReposoMb: 46.5,
      arranqueMs: 185,
      cambioHiloMs: 0.35,
      dependenciasElectron: 0,
      cratesGpl3: 0,
      dependenciasNpm: ["@tauri-apps/api", "vite"],
      crates: [{ nombre: "tauri", licencia: "MIT OR Apache-2.0", version: "2.5.0" }],
      tauriVersion: "2.5.0",
      licenciaRuntime: "MIT OR Apache-2.0",
      puenteMovilCompatible: true,
      animacionesEnReposo: 0,
      peticionesExternasArranque: 0,
    };

    // #168-1: Licencias copyleft/NC con espacios y nombres largos GNU/CC
    for (const licMala of [
      "CC BY-NC-SA 4.0",
      "CC BY-NC 4.0",
      "GNU General Public License v3.0",
      "GNU Affero General Public License v3.0",
      "GPL 3.0",
      "AGPL_3",
    ]) {
      const r = validarPresupuestoCarcasaNativa({
        ...baseValida,
        crates: [{ nombre: "crate-x", licencia: licMala }],
      });
      expect(r.ok, licMala).toBe(false);
      expect(r.violaciones.some((v) => v.regla === "licencia-gpl3-prohibida")).toBe(true);
    }

    // #168-2: Variantes Electron con _, sufijo js, prefijo y strings vacíos/whitespace
    for (const depMala of ["electron_builder", "electronjs", "my-electron-wrapper", "my_electron_app", "", "   "]) {
      const r = validarPresupuestoCarcasaNativa({
        ...baseValida,
        dependenciasNpm: [depMala],
      });
      expect(r.ok, `dep:${depMala}`).toBe(false);
      expect(r.violaciones.some((v) => v.regla === "electron-prohibido")).toBe(true);
    }

    // #168-3: selloSha256 incluye TODOS los campos opcionales normalizados
    const rA = validarPresupuestoCarcasaNativa(baseValida);
    const rB = validarPresupuestoCarcasaNativa({ ...baseValida, tauriVersion: "2.6.0" });
    const rC = validarPresupuestoCarcasaNativa({ ...baseValida, licenciaRuntime: "MIT" });
    const rD = validarPresupuestoCarcasaNativa({ ...baseValida, dependenciasNpm: ["@tauri-apps/api"] });
    const rE = validarPresupuestoCarcasaNativa({
      ...baseValida,
      crates: [{ nombre: "wry", licencia: "Apache-2.0", version: "0.50.0" }],
    });
    expect(new Set([rA.selloSha256, rB.selloSha256, rC.selloSha256, rD.selloSha256, rE.selloSha256]).size).toBe(5);

    // #168-4: constructor/__proto__ no enumerable, puenteMovilCompatible string, crate nombre whitespace, tauriVersion 2.0.0-alpha.1
    const conNoEnum = { ...baseValida };
    Object.defineProperty(conNoEnum, "constructor", { value: "evil", enumerable: false });
    expect(validarPresupuestoCarcasaNativa(conNoEnum).ok).toBe(false);

    expect(
      validarPresupuestoCarcasaNativa({ ...baseValida, puenteMovilCompatible: "false" as unknown as boolean }).ok,
    ).toBe(false);
    expect(
      validarPresupuestoCarcasaNativa({ ...baseValida, puenteMovilCompatible: "true" as unknown as boolean }).ok,
    ).toBe(false);
    expect(
      validarPresupuestoCarcasaNativa({ ...baseValida, crates: [{ nombre: "   ", licencia: "MIT" }] }).ok,
    ).toBe(false);
    expect(
      validarPresupuestoCarcasaNativa({ ...baseValida, tauriVersion: "2.0.0-alpha.1" }).ok,
    ).toBe(false);
    expect(
      validarPresupuestoCarcasaNativa({ ...baseValida, tauriVersion: "2.0.0" }).ok,
    ).toBe(true);

    // #168-5: parsearPuertoArranque rechaza "" y null (incl. CLI `--puerto ""`)
    expect(() => parsearPuertoArranque("")).toThrow();
    expect(() => parsearPuertoArranque(null)).toThrow();
    expect(() => parsearArgumentosArrancar(["--puerto", ""])).toThrow();

    // #168-6: prefijos de sistema (/var/*, /usr/*, /bin/*, /sbin/*) y ~/.config/esme case-insensitive rechazados
    const homeActual = homedir();
    for (const rutaSistema of [
      "/var/esme-datos",
      "/usr/local/esme-datos",
      "/bin/esme-datos",
      "/sbin/esme-datos",
      path.join(homeActual, ".config", "esme", "datos"),
      path.join(homeActual, ".config", "ESME", "datos"),
    ]) {
      expect(() => validarRutaDatosArranque(rutaSistema, homeActual), rutaSistema).toThrow();
    }

    // #168-7: formatearResumenArranque redacta secretos en rutas; borrarSesionSegura verifica pid+token; iniciarEsmeArrancar rechaza claves prototipo
    const dirSecRuta = path.join(tmpBase, "datos-sk-ant-api03-CANARIO_RUTA_168");
    const instSec = await iniciarEsmeArrancar({
      datos: dirSecRuta,
      puerto: 0,
      falso: true,
      probarBinario: async () => ({ ok: true, salida: "1.0.0" }),
    });
    const rutaSesSec = instSec.rutaSesion!;
    expect(instSec.resumenConsola).not.toContain("CANARIO_RUTA_168");
    const resumenDirecto = formatearResumenArranque({
      diagnostico: instSec.diagnostico,
      datos: dirSecRuta,
      urlPortal: instSec.urlPortal,
      urlCabina: instSec.urlCabina,
      rutaSesion: rutaSesSec,
      tokenBearer: instSec.tokenBearer,
    });
    expect(resumenDirecto).not.toContain("CANARIO_RUTA_168");
    expect(resumenDirecto).not.toContain(instSec.tokenBearer!);

    // Simula otra instancia sobrescribiendo sesion.json con distinto pid/token -> cerrar() de instSec NO debe borrarla
    const sesionAjena: ArchivoSesionArrancar = {
      version: 1,
      pid: process.pid + 999_999,
      iniciadoEn: new Date().toISOString(),
      host: "127.0.0.1",
      puerto: 49999,
      urlPortal: "http://127.0.0.1:49999/portal",
      urlCabina: "http://127.0.0.1:49999/cabina",
      urlWs: "ws://127.0.0.1:49999",
      tokenBearer: "otra-ficha-ajena-no-borrar-0123456789abcdef",
      permisosEsperados: "0600",
      organismoSelloSha256: "0".repeat(64),
    };
    await writeFile(rutaSesSec, `${JSON.stringify(sesionAjena)}\n`, { mode: 0o600 });
    await instSec.cerrar();
    const contenidoPreservado = JSON.parse(await readFile(rutaSesSec, "utf8")) as ArchivoSesionArrancar;
    expect(contenidoPreservado.pid).toBe(sesionAjena.pid);
    expect(contenidoPreservado.tokenBearer).toBe(sesionAjena.tokenBearer);

    // iniciarEsmeArrancar rechaza claves de prototipo en opciones (enumerables y no enumerables)
    const optsProto = JSON.parse('{"__proto__":{"polluted":true},"soloDiagnostico":true}');
    await expect(iniciarEsmeArrancar(optsProto)).rejects.toThrow(/prototipo/i);
    const optsNoEnum: Record<string, unknown> = { soloDiagnostico: true };
    Object.defineProperty(optsNoEnum, "constructor", { value: "evil", enumerable: false });
    await expect(iniciarEsmeArrancar(optsNoEnum)).rejects.toThrow(/prototipo/i);
  }, 45_000);

  it("Chrome Headless móvil 390×844 sobre esme arrancar en vivo: selectores IA/Esfuerzo/Modo íntegros sin truncado, Ctrl+K R8, 0 overflow y captura portal-movil-pwa-v2.png", async () => {
    const dirMob = path.join(tmpBase, "datos-movil-v2");
    const inst = await iniciarEsmeArrancar({
      datos: dirMob,
      puerto: 0,
      falso: true,
      probarBinario: async (bin) => ({ ok: bin === "bwrap" || bin === "git" || bin === "claude", salida: `${bin} 2.0.0` }),
    });

    try {
      const modPuppeteer = (await import(pathToFileURL(PUPPETEER_PATH).href)) as {
        default?: { launch: (opts: Record<string, unknown>) => Promise<unknown> };
        launch?: (opts: Record<string, unknown>) => Promise<unknown>;
      };
      const puppeteer = (modPuppeteer.default ?? modPuppeteer) as {
        launch: (opts: Record<string, unknown>) => Promise<{
          newPage: () => Promise<{
            setViewport: (v: { width: number; height: number; deviceScaleFactor: number; isMobile?: boolean; hasTouch?: boolean }) => Promise<void>;
            setExtraHTTPHeaders: (h: Record<string, string>) => Promise<void>;
            on: (ev: string, fn: (arg: unknown) => void) => void;
            goto: (url: string, opts?: Record<string, unknown>) => Promise<unknown>;
            waitForFunction: (fn: () => boolean, opts?: { timeout?: number }) => Promise<unknown>;
            click: (sel: string) => Promise<void>;
            type: (sel: string, txt: string) => Promise<void>;
            keyboard: { press: (k: string) => Promise<void> };
            evaluate: <T>(fn: () => T | Promise<T>) => Promise<T>;
            screenshot: (opts: { path: string; fullPage: boolean }) => Promise<void>;
            close: () => Promise<void>;
          }>;
          close: () => Promise<void>;
        }>;
      };

      const browser = await puppeteer.launch({
        executablePath: CHROME_BIN,
        headless: "new",
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
      });
      try {
        const page = await browser.newPage();
        await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
        await page.setExtraHTTPHeaders({ Authorization: `Bearer ${inst.tokenBearer}` });

        const erroresConsola: string[] = [];
        const erroresPagina: string[] = [];
        const redExterna: string[] = [];
        page.on("console", (msg: unknown) => {
          const m = msg as { type(): string; text(): string };
          if (m.type() === "error" || m.type() === "warning") erroresConsola.push(`${m.type()}: ${m.text()}`);
        });
        page.on("pageerror", (err: unknown) => erroresPagina.push(String(err)));
        page.on("request", (req: unknown) => {
          const u = (req as { url(): string }).url();
          if (!u.startsWith(`http://127.0.0.1:${inst.puerto}`) && !u.startsWith(`ws://127.0.0.1:${inst.puerto}`) && !u.startsWith("data:")) {
            redExterna.push(u);
          }
        });

        await page.goto(inst.urlPortal!, { waitUntil: "networkidle0" });
        await page.waitForFunction(() => document.querySelectorAll(".burbuja").length >= 3, { timeout: 10_000 });

        // Comprueba 0 overflow horizontal, 0 animaciones en reposo y que los 3 selectores caben íntegros SIN truncado
        const medicion = await page.evaluate(() => {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d")!;
          const selectores = ["#sel-modelo", "#sel-esfuerzo", "#sel-modo"].map((id) => {
            const sel = document.querySelector(id) as HTMLSelectElement;
            const cs = getComputedStyle(sel);
            ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const texto = sel.options[sel.selectedIndex]?.textContent ?? "";
            const anchoTexto = ctx.measureText(texto).width;
            const rect = sel.getBoundingClientRect();
            return {
              id,
              texto,
              anchoTexto: Math.round(anchoTexto * 10) / 10,
              anchoCaja: Math.round(rect.width * 10) / 10,
              derecha: Math.round(rect.right * 10) / 10,
            };
          });
          return {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            animaciones: document.getAnimations().length,
            selectores,
          };
        });

        expect(medicion.scrollWidth).toBeLessThanOrEqual(medicion.clientWidth);
        expect(medicion.animaciones).toBe(0);
        for (const s of medicion.selectores) {
          expect(s.derecha, `${s.id} dentro de 390px`).toBeLessThanOrEqual(390);
          expect(s.anchoCaja, `${s.id} (${s.texto}) sin truncado`).toBeGreaterThanOrEqual(s.anchoTexto + 32);
        }

        // Captura obligatoria móvil 390×844 pulida
        const rutaPng = process.env.ESME_PORTAL_MOVIL_V2_SCREENSHOT || RUTA_CAPTURA_MOVIL_V2;
        await page.screenshot({ path: rutaPng, fullPage: true });
        expect((await stat(rutaPng)).size).toBeGreaterThan(10_000);
        expect([...(await readFile(rutaPng)).subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

        // Verifica comandos rápidos de Ronda 8 en la paleta Ctrl+K
        await page.click("#btn-paleta-top");
        await page.waitForFunction(() => document.getElementById("paleta-overlay")?.dataset.abierta === "true", { timeout: 5_000 });
        for (const termino of ["Forja", "Inmunidad", "Auto-evolución"]) {
          await page.evaluate(() => {
            const inp = document.getElementById("paleta-input") as HTMLInputElement;
            inp.value = "";
            inp.dispatchEvent(new Event("input"));
          });
          await page.type("#paleta-input", termino);
          const count = await page.evaluate(() => document.querySelectorAll("#paleta-lista .paleta-item").length);
          expect(count, `Ctrl+K encuentra ${termino}`).toBeGreaterThanOrEqual(1);
        }
        await page.keyboard.press("Escape");

        expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
        expect(erroresConsola).toEqual([]);
        expect(erroresPagina).toEqual([]);
        expect(redExterna).toEqual([]);
        await page.close();
      } finally {
        await browser.close();
      }
    } finally {
      await inst.cerrar();
    }
  }, 60_000);
});
