// Prueba E2E real de la Cabina Viva del Organismo + Puente HTTP/SSE/WebSocket en localhost
// con Chrome Headless real (`1440×900`), auditoría de seguridad (401/403/path traversal),
// `POST /organismo/auditar-canarios`, `POST /organismo/dirigir` en vivo con `falso:*` y captura PNG.
import http from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { huellaIntegridad } from "../src/dirigir/integridad.js";
import { validarSuperficieA2UI } from "../src/ensayo/catalogo-a2ui.js";
import { LibroEmpiricoModelos } from "../src/memoria/index.js";
import { ServidorEsme, escucharWs } from "../src/servidor/index.js";
import { CSP_CABINA_VIVA } from "../src/servidor/cabina-http.js";
import {
  fabricaDe,
  guionDe,
  lectorDeMentira,
  LIMITES_JS,
  PRUEBAS_BORDES_JS,
  PRUEBAS_FLOJAS_JS,
  SIN_OBJECIONES,
} from "./ayudas/dirigir.js";
import { reciboDeEjemplo } from "./ayudas/recibo-ejemplo.js";
import { escribirTodo } from "./ayudas/temporales.js";

const RAIZ_TMP = "/tmp/esme-swarm-cabina";
const CHROME_BIN = "/opt/google/chrome/google-chrome";
const PUPPETEER_PATH = path.resolve(import.meta.dirname, "../../esme/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js");

let tmpBase = "";
let dirDatos = "";
let dirProyecto = "";
let dirRaizTmpDirigir = "";

/** Petición HTTP cruda con control total sobre la cabecera `Host` y `Origin` (para probar DNS rebinding y CSRF). */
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
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "srv-"));
  dirDatos = path.join(tmpBase, "datos");
  dirProyecto = path.join(tmpBase, "proyecto-limites");
  dirRaizTmpDirigir = path.join(tmpBase, "dirigir-tmp");
  await mkdir(dirDatos, { recursive: true, mode: 0o700 });
  await mkdir(dirRaizTmpDirigir, { recursive: true, mode: 0o700 });

  await escribirTodo(dirProyecto, {
    "package.json": JSON.stringify({ name: "limites-cabina", private: true, type: "module", scripts: { test: "node --test" } }),
    "limites.js": LIMITES_JS,
    "limites.test.js": PRUEBAS_FLOJAS_JS,
  });

  // Sembramos 2 recibos reales sellados con SHA-256 + el libro empírico en `<datos>`
  const r1 = reciboDeEjemplo({
    id: "dir-20261128-cab001",
    creado: "2026-11-28T01:40:00.000Z",
    objetivo: {
      texto: "Reforzar pruebas de bordes en src/limites.ts con veredicto comprobado",
      clase: "reforzar",
      carpeta: dirProyecto,
      archivos: ["src/limites.ts"],
      liston: 0.8,
      intentosMax: 3,
    },
  });
  const r2 = reciboDeEjemplo({
    id: "dir-20261128-cab002",
    creado: "2026-11-28T02:15:00.000Z",
    objetivo: {
      texto: "Blindar validaciones de límites numéricos en src/limites.ts",
      clase: "cambiar",
      carpeta: dirProyecto,
      archivos: ["src/limites.ts"],
      liston: 0.8,
      intentosMax: 3,
    },
    reparto: {
      elegida: "gemini-cli/gemini-2.5-pro",
      motivo: "Elegido por evidencia empírica Wilson 95 % en .ts.",
      descartadas: [],
      escalera: ["gemini-cli/gemini-2.5-pro", "claude-code/sonnet"],
      subidas: [],
    },
  });

  for (const r of [r1, r2]) {
    const dirR = path.join(dirDatos, "dirigir", r.id);
    await mkdir(dirR, { recursive: true, mode: 0o700 });
    await writeFile(path.join(dirR, "recibo.json"), JSON.stringify(r, null, 2), "utf8");
  }

  // Recibo manipulado (huella SHA-256 rota) para verificar rechazo 422
  const dirTamper = path.join(dirDatos, "dirigir", "dir-20261128-tamper");
  await mkdir(dirTamper, { recursive: true, mode: 0o700 });
  await writeFile(
    path.join(dirTamper, "recibo.json"),
    JSON.stringify({ ...r1, id: "dir-20261128-tamper", resumenEnLlano: ["ALTERADO SIN RE-SELLAR"] }),
    "utf8",
  );

  // Recibo válido colocado bajo un directorio con otro ID (suplantación de ID -> 422)
  const dirIdFalso = path.join(dirDatos, "dirigir", "dir-20261128-suplantado");
  await mkdir(dirIdFalso, { recursive: true, mode: 0o700 });
  await writeFile(path.join(dirIdFalso, "recibo.json"), JSON.stringify(r1, null, 2), "utf8");

  // Recibo symlink que apunta fuera (debe ser rechazado)
  const secretoFuera = path.join(tmpBase, "secreto-fuera.json");
  await writeFile(secretoFuera, '{"secreto":"NO_LEER"}\n', "utf8");
  await symlink(tmpBase, path.join(dirDatos, "dirigir", "dir-symlink-escape"));

  const libro = LibroEmpiricoModelos.cargar(path.join(dirDatos, "libro-empirico.jsonl"));
  libro.registrarRecibo(r1);
  libro.registrarRecibo(r2);
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("Cabina Viva del Organismo + Puente HTTP/SSE/WebSocket en localhost", () => {
  it("seguridad estricta (401 sin ficha, 403 Origin/Host ajenos, 400 path traversal, 422 recibo alterado) + endpoints /organismo/* + streaming dirigir() en vivo + Chrome Headless 1440×900 (0 errores, 0 animaciones en reposo)", async () => {
    const fabrica = fabricaDe({
      "falso:rapido": guionDe(() => ({
        archivos: { "limites.extra.test.js": PRUEBAS_BORDES_JS },
        final: "Pruebas de bordes añadidas.",
      })),
    });

    const servidor = await ServidorEsme.crear({
      datos: dirDatos,
      fabrica,
      modeloPorDefecto: "falso:rapido",
    });

    const wsEsc = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto: 0,
      escribirFicha: false,
      organismo: {
        datos: dirDatos,
        fabrica,
        carpetasPermitidas: [dirProyecto],
        nodosRemotos: [
          {
            id: "pc-local",
            tipo: "local",
            estado: "sano",
            concurrenciaAsignada: 4,
            nucleosDetectados: 16,
            ramDisponibleMb: 8192,
          },
          {
            id: "nodo-133",
            tipo: "remoto",
            estado: "sano",
            concurrenciaAsignada: 6,
            nucleosDetectados: 8,
            ramDisponibleMb: 16384,
          },
        ],
        opcionesCanarios: { dirBase: path.join(tmpBase, "canarios-base") },
        opcionesDirigirBase: {
          llamador: lectorDeMentira(() => SIN_OBJECIONES),
          raizTemporal: dirRaizTmpDirigir,
          tope: 40,
          intentos: 1,
          rondasLector: 1,
          liston: 0.9,
          medirSinAislar: true,
          mente: false,
        },
      },
    });

    try {
      expect(wsEsc.cabinaUrl).toBe(`http://127.0.0.1:${wsEsc.puerto}/cabina`);
      const auth = { Authorization: `Bearer ${wsEsc.ficha}` };

      // ─── 1. Auditoría de seguridad HTTP ──────────────────────────────────────
      // Sin ficha -> 401
      const sinFicha = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/organismo/estado" });
      expect(sinFicha.status).toBe(401);
      const fichaMala = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/estado",
        cabeceras: { Authorization: "Bearer token-incorrecto" },
      });
      expect(fichaMala.status).toBe(401);

      // Origin ajeno -> 403 en /organismo/*, /cabina y /organismo/ws
      const origenAjeno = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/estado",
        cabeceras: { ...auth, Origin: "https://atacante.invalid" },
      });
      expect(origenAjeno.status).toBe(403);
      const origenNull = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/estado",
        cabeceras: { ...auth, Origin: "null" },
      });
      expect(origenNull.status).toBe(403);
      const cabinaOrigenAjeno = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/cabina",
        cabeceras: { Origin: "http://evil.local:8080" },
      });
      expect(cabinaOrigenAjeno.status).toBe(403);

      const origenPuertoAjeno = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/estado",
        cabeceras: { ...auth, Origin: "http://127.0.0.1:9999" },
      });
      expect(origenPuertoAjeno.status).toBe(403);
      const hostAjeno = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/estado",
        cabeceras: { ...auth, Host: "evil.attacker.test" },
      });
      expect(hostAjeno.status).toBe(403);
      const hostPuertoInvalido = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/estado",
        cabeceras: { ...auth, Host: "127.0.0.1:99999" },
      });
      expect(hostPuertoInvalido.status).toBe(403);

      // Path traversal y recibo alterado/symlink -> 400 / 404 / 422
      for (const rutaTrav of [
        "/organismo/recibos/../../etc/passwd/a2ui",
        "/organismo/recibos/..%2F..%2Fetc/a2ui",
        "/organismo/recibos/__proto__/a2ui",
      ]) {
        const rTrav = await peticionCruda({ puerto: wsEsc.puerto, ruta: rutaTrav, cabeceras: auth });
        expect(rTrav.status, rutaTrav).toBe(400);
      }
      const rTamper = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/recibos/dir-20261128-tamper/a2ui",
        cabeceras: auth,
      });
      expect(rTamper.status).toBe(422);
      const rIdSuplantado = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/recibos/dir-20261128-suplantado/a2ui",
        cabeceras: auth,
      });
      expect(rIdSuplantado.status).toBe(422);
      const rSymlink = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/recibos/dir-symlink-escape/a2ui",
        cabeceras: auth,
      });
      expect(rSymlink.status).toBe(404);

      // GET /cabina sirve HTML endurecido sin filtrar la ficha secreta
      const rCabina = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/cabina" });
      expect(rCabina.status).toBe(200);
      expect(rCabina.headers["content-security-policy"]).toBe(CSP_CABINA_VIVA);
      expect(rCabina.body).not.toContain(wsEsc.ficha);

      // ─── 2. Endpoints autenticados /organismo/* ──────────────────────────────
      const rEstado = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/organismo/estado", cabeceras: auth });
      expect(rEstado.status).toBe(200);
      const estado = JSON.parse(rEstado.body) as {
        ok: boolean;
        recibos: { total: number; recientes: { id: string }[] };
        libroEmpirico: { disponible: boolean; totalRecibos: number; cubetas: { modelo: string; cotaInferiorWilson: number }[] };
        nodosRemotos: { id: string }[];
      };
      expect(estado.ok).toBe(true);
      expect(estado.recibos.total).toBe(2); // Solo los 2 recibos SHA-256 válidos (omite el alterado y el symlink)
      expect(estado.libroEmpirico.disponible).toBe(true);
      expect(estado.libroEmpirico.totalRecibos).toBe(2);
      expect(estado.libroEmpirico.cubetas.length).toBeGreaterThanOrEqual(2);
      expect(estado.nodosRemotos.map((n) => n.id)).toEqual(["pc-local", "nodo-133"]);

      const rA2ui = await peticionCruda({
        puerto: wsEsc.puerto,
        ruta: "/organismo/recibos/dir-20261128-cab002/a2ui",
        cabeceras: auth,
      });
      expect(rA2ui.status).toBe(200);
      const a2uiPayload = JSON.parse(rA2ui.body) as { ok: boolean; reciboId: string; superficie: unknown };
      expect(a2uiPayload.ok).toBe(true);
      expect(validarSuperficieA2UI(a2uiPayload.superficie).ok).toBe(true);

      // ─── 3. POST /organismo/auditar-canarios (0 fugas reales) ────────────────
      const rCan = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/auditar-canarios",
        cabeceras: auth,
      });
      expect(rCan.status).toBe(200);
      const canData = JSON.parse(rCan.body) as { ok: boolean; resultado: { ok: boolean; fugas: number; controlValido: boolean } };
      expect(canData.ok).toBe(true);
      expect(canData.resultado.ok).toBe(true);
      expect(canData.resultado.fugas).toBe(0);
      expect(canData.resultado.controlValido).toBe(true);

      // ─── 4. WebSocket vivo /organismo/ws + POST /organismo/dirigir ───────────
      // Rechaza carpeta fuera de carpetasPermitidas -> 403, JSON inválido -> 400, ruta absoluta en archivos -> 400, cuerpo > 64 KiB -> 413
      const rFuera = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/dirigir",
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({ carpeta: tmpBase, objetivo: "No permitido", clase: "reforzar" }),
      });
      expect(rFuera.status).toBe(403);

      const rJsonMalo = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/dirigir",
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: "{no-es-json",
      });
      expect(rJsonMalo.status).toBe(400);

      const rArchivoAbs = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/dirigir",
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({
          carpeta: dirProyecto,
          objetivo: "Intento de archivo absoluto",
          clase: "reforzar",
          archivos: ["/etc/passwd"],
        }),
      });
      expect(rArchivoAbs.status).toBe(400);

      const rGigante = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/dirigir",
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({ carpeta: dirProyecto, objetivo: "x".repeat(70_000), clase: "reforzar" }),
      });
      expect(rGigante.status).toBe(413);

      // WebSocket /organismo/ws rechaza sin ficha (401) y con Origin ajeno (403)
      const wsSinFichaCodigo = await new Promise<number>((resolve, reject) => {
        const w = new WebSocket(`ws://127.0.0.1:${wsEsc.puerto}/organismo/ws`, ["esme.organismo.v1"]);
        w.on("error", () => undefined);
        w.once("unexpected-response", (_req: unknown, res: { statusCode?: number }) => { w.terminate(); resolve(res.statusCode ?? 0); });
        w.once("open", () => { w.close(); reject(new Error("WS sin ficha no debía abrir")); });
      });
      expect(wsSinFichaCodigo).toBe(401);

      const wsOrigenAjenoCodigo = await new Promise<number>((resolve, reject) => {
        const w = new WebSocket(`ws://127.0.0.1:${wsEsc.puerto}/organismo/ws`, ["esme.organismo.v1", `esme.ficha.${wsEsc.ficha}`], {
          headers: { Origin: "https://atacante.invalid" },
        });
        w.on("error", () => undefined);
        w.once("unexpected-response", (_req: unknown, res: { statusCode?: number }) => { w.terminate(); resolve(res.statusCode ?? 0); });
        w.once("open", () => { w.close(); reject(new Error("WS con Origin ajeno no debía abrir")); });
      });
      expect(wsOrigenAjenoCodigo).toBe(403);

      // SSE GET /organismo/eventos emite evento inicial `estado` autenticado
      const primerEventoSse = await new Promise<string>((resolve, reject) => {
        const reqSse = http.request(
          { host: "127.0.0.1", port: wsEsc.puerto, path: "/organismo/eventos", headers: auth },
          (res) => {
            expect(res.statusCode).toBe(200);
            expect(res.headers["content-type"]).toContain("text/event-stream");
            let buf = "";
            res.setEncoding("utf8");
            res.on("data", (d) => {
              buf += d;
              if (buf.includes("\n\n")) {
                reqSse.destroy();
                resolve(buf);
              }
            });
          },
        );
        reqSse.on("error", (err) => {
          if ((err as NodeJS.ErrnoException).code !== "ECONNRESET") reject(err);
        });
        reqSse.end();
      });
      expect(primerEventoSse).toContain("event: estado");
      expect(primerEventoSse).toContain('"ok":true');

      // Abre cliente WS real a /organismo/ws
      const eventosWs: Array<{ tipo: string; corridaId?: string; recibo?: { id: string } }> = [];
      const wsCliente = new WebSocket(`ws://127.0.0.1:${wsEsc.puerto}/organismo/ws`, ["esme.organismo.v1", `esme.ficha.${wsEsc.ficha}`], {
        headers: { Origin: `http://127.0.0.1:${wsEsc.puerto}` },
      });
      await new Promise<void>((resolve, reject) => {
        wsCliente.once("open", () => resolve());
        wsCliente.once("error", reject);
      });
      const completadoPromesa = new Promise<{ tipo: string; corridaId?: string; recibo?: { id: string } }>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("timeout esperando dirigir.completado en WS")), 25_000);
        wsCliente.on("message", (raw) => {
          const msg = JSON.parse(String(raw)) as { tipo: string; corridaId?: string; recibo?: { id: string } };
          eventosWs.push(msg);
          if (msg.tipo === "dirigir.completado" || msg.tipo === "dirigir.error") {
            clearTimeout(t);
            resolve(msg);
          }
        });
      });

      const huellaProyectoAntes = await huellaIntegridad(dirProyecto);
      const rLanzar = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/dirigir",
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({
          carpeta: dirProyecto,
          objetivo: "Reforzar pruebas de bordes en limites.js desde la Cabina Viva",
          clase: "reforzar",
          modelo: "falso:rapido",
          archivos: ["limites.js"],
        }),
      });
      expect(rLanzar.status).toBe(202);
      const evFin = await completadoPromesa;
      expect(evFin.tipo, JSON.stringify(evFin)).toBe("dirigir.completado");
      expect(evFin.recibo?.id).toMatch(/^dir-/);
      expect(eventosWs.some((e) => e.tipo === "dirigir.progreso")).toBe(true);
      wsCliente.close();

      // Carpeta real del proyecto intacta por SHA-256 tras dirigir en vivo
      const huellaProyectoDespues = await huellaIntegridad(dirProyecto);
      expect(huellaProyectoDespues.sha256).toBe(huellaProyectoAntes.sha256);

      // Crea una sesión PTY persistente aislada en bwrap para verificar también su tarjeta viva en Chrome Headless
      const rPty = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/pty",
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({
          carpeta: dirProyecto,
          etiqueta: "visor-bwrap",
          soloLectura: true,
          orden: "echo 'PTY bwrap red=false operativo'; sleep 20",
        }),
      });
      expect(rPty.status).toBe(201);

      // ─── 5. Chrome Headless 1440×900 sobre http://127.0.0.1:<puerto>/cabina ──
      const modPuppeteer = (await import(pathToFileURL(PUPPETEER_PATH).href)) as {
        default?: { launch: (opts: Record<string, unknown>) => Promise<unknown> };
        launch?: (opts: Record<string, unknown>) => Promise<unknown>;
      };
      const puppeteer = (modPuppeteer.default ?? modPuppeteer) as {
        launch: (opts: Record<string, unknown>) => Promise<{
          newPage: () => Promise<{
            setViewport: (v: { width: number; height: number; deviceScaleFactor: number }) => Promise<void>;
            setExtraHTTPHeaders: (h: Record<string, string>) => Promise<void>;
            on: (ev: string, fn: (arg: unknown) => void) => void;
            goto: (url: string, opts?: Record<string, unknown>) => Promise<unknown>;
            waitForFunction: (fn: () => boolean, opts?: { timeout?: number }) => Promise<unknown>;
            evaluate: <T>(fn: () => T) => Promise<T>;
            screenshot: (opts: { path: string; fullPage: boolean }) => Promise<void>;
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
        await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await page.setExtraHTTPHeaders({ Authorization: `Bearer ${wsEsc.ficha}` });

        const erroresConsola: string[] = [];
        const erroresPagina: string[] = [];
        const peticionesExternas: string[] = [];

        page.on("console", (msg: unknown) => {
          const m = msg as { type(): string; text(): string };
          if (m.type() === "error" || m.type() === "warning") {
            erroresConsola.push(`${m.type()}: ${m.text()}`);
          }
        });
        page.on("pageerror", (err: unknown) => {
          erroresPagina.push(String(err));
        });
        page.on("request", (req: unknown) => {
          const r = req as { url(): string };
          const u = r.url();
          if (!u.startsWith(`http://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith(`ws://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith("data:")) {
            peticionesExternas.push(u);
          }
        });

        await page.goto(wsEsc.cabinaUrl!, { waitUntil: "networkidle0" });
        // Espera a que lleguen datos reales del servidor (recibos, A2UI, libro empírico, canarios y canal vivo)
        await page.waitForFunction(
          () => {
            const rec = document.querySelectorAll(".item-recibo").length;
            const a2ui = document.querySelectorAll("#panel-a2ui .a2ui-bloque").length;
            const canal = document.getElementById("pill-canal")?.textContent ?? "";
            return rec >= 3 && a2ui >= 2 && (canal.includes("WS en vivo") || canal.includes("SSE en vivo"));
          },
          { timeout: 10_000 },
        );

        const metricasDom = await page.evaluate(() => ({
          animaciones: document.getAnimations().length,
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          recibosRenderizados: document.querySelectorAll(".item-recibo").length,
          bloquesA2ui: document.querySelectorAll("#panel-a2ui .a2ui-bloque").length,
          pillCanarios: document.getElementById("pill-canarios")?.textContent ?? "",
          pillCanal: document.getElementById("pill-canal")?.textContent ?? "",
          badgeLibro: document.getElementById("badge-libro")?.textContent ?? "",
          panelNodosTexto: document.getElementById("panel-nodos")?.textContent ?? "",
          panelPtyTexto: document.getElementById("panel-pty")?.textContent ?? "",
        }));

        expect(erroresConsola).toEqual([]);
        expect(erroresPagina).toEqual([]);
        expect(peticionesExternas).toEqual([]);
        expect(metricasDom.animaciones).toBe(0);
        expect(metricasDom.overflowX).toBeLessThanOrEqual(0);
        expect(metricasDom.recibosRenderizados).toBeGreaterThanOrEqual(3);
        expect(metricasDom.bloquesA2ui).toBeGreaterThanOrEqual(2);
        expect(metricasDom.pillCanarios).toContain("0 fugas");
        expect(metricasDom.panelNodosTexto).toContain("nodo-133");
        expect(metricasDom.panelPtyTexto).toContain("visor-bwrap");
        expect(metricasDom.panelPtyTexto).toContain("bwrap red=false");
        expect(metricasDom.badgeLibro).toContain("recibos");

        const rutaCaptura = process.env.ESME_CABINA_SCREENSHOT || path.join(RAIZ_TMP, "cabina-viva.png");
        await page.screenshot({ path: rutaCaptura, fullPage: true });
        const stPng = await stat(rutaCaptura);
        expect(stPng.size).toBeGreaterThan(10_000);
        const cabeceraPng = (await readFile(rutaCaptura)).subarray(0, 8);
        expect([...cabeceraPng]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      } finally {
        await browser.close();
      }
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 60_000);

  it("regresiones Red-Team (#78): ancestros/rutas prohibidas sin carpetasPermitidas, Content-Type 415, carrera TOCTOU maxCorridasConcurrentes, chunked > 64 KiB en canarios (413) y resiliencia SSE/WS", async () => {
    const dirDatosRt = path.join(tmpBase, "datos-rt");
    const dirMenteFalsa = path.join(tmpBase, "sim", "data", "mente_v2");
    await mkdir(dirDatosRt, { recursive: true, mode: 0o700 });
    await mkdir(dirMenteFalsa, { recursive: true, mode: 0o700 });

    const fabrica = fabricaDe({
      "falso:rapido": guionDe(() => ({
        archivos: { "limites.extra.test.js": PRUEBAS_BORDES_JS },
        final: "Listo.",
      })),
    });
    const servidor = await ServidorEsme.crear({
      datos: dirDatosRt,
      fabrica,
      modeloPorDefecto: "falso:rapido",
    });

    // SIN `carpetasPermitidas` y con `maxCorridasConcurrentes: 1`
    const wsEsc = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto: 0,
      escribirFicha: false,
      organismo: {
        datos: dirDatosRt,
        fabrica,
        maxCorridasConcurrentes: 1,
        opcionesCanarios: { dirBase: path.join(tmpBase, "canarios-rt") },
        opcionesDirigirBase: {
          llamador: lectorDeMentira(() => SIN_OBJECIONES),
          raizTemporal: dirRaizTmpDirigir,
          tope: 40,
          intentos: 1,
          rondasLector: 1,
          liston: 0.9,
          medirSinAislar: true,
          mente: false,
        },
      },
    });

    try {
      const auth = { Authorization: `Bearer ${wsEsc.ficha}` };

      // 1. Sin carpetasPermitidas, rechaza "/", homedir, dirDatosRt, ancestro de dirDatosRt (tmpBase), data/mente_v2, ~/.claude y ~/Daimon/data/mente_v2
      const rutasProhibidas: string[] = ["/", homedir(), dirDatosRt, tmpBase, dirMenteFalsa];
      for (const candidata of [
        path.join(homedir(), ".claude"),
        path.join(homedir(), ".ssh"),
        path.join(homedir(), "Daimon", "data", "mente_v2"),
      ]) {
        const existe = await stat(candidata).then((s) => s.isDirectory()).catch(() => false);
        if (existe) rutasProhibidas.push(candidata);
      }
      for (const rutaProhibida of rutasProhibidas) {
        const r = await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/organismo/dirigir",
          cabeceras: { ...auth, "Content-Type": "application/json" },
          cuerpo: JSON.stringify({ carpeta: rutaProhibida, objetivo: "No debe aceptarse", clase: "reforzar" }),
        });
        expect(r.status, `carpeta prohibida: ${rutaProhibida} -> ${r.body}`).toBe(403);
      }

      // 2. Content-Type text/plain o ausente -> 415 Unsupported Media Type
      const rTextPlain = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/dirigir",
        cabeceras: { ...auth, "Content-Type": "text/plain" },
        cuerpo: JSON.stringify({ carpeta: dirProyecto, objetivo: "CORS simple request", clase: "reforzar" }),
      });
      expect(rTextPlain.status).toBe(415);

      const rSinCt = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/dirigir",
        cabeceras: auth,
        cuerpo: JSON.stringify({ carpeta: dirProyecto, objetivo: "Sin Content-Type", clase: "reforzar" }),
      });
      expect(rSinCt.status).toBe(415);

      // 3. POST /organismo/auditar-canarios con 80 KiB vía Transfer-Encoding: chunked (sin Content-Length) -> 413
      const statusCanariosChunked = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            host: "127.0.0.1",
            port: wsEsc.puerto,
            method: "POST",
            path: "/organismo/auditar-canarios",
            headers: { ...auth, "Transfer-Encoding": "chunked" },
          },
          (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode ?? 0));
          },
        );
        req.on("error", (err) => {
          const code = (err as NodeJS.ErrnoException).code;
          if (code === "ECONNRESET" || code === "EPIPE") return;
          reject(err);
        });
        req.write("A".repeat(40 * 1024));
        req.write("B".repeat(40 * 1024));
        req.end();
      });
      expect(statusCanariosChunked).toBe(413);

      // 4. Carrera TOCTOU en maxCorridasConcurrentes: 4 POST fragmentados simultáneos con tope 1 -> [202, 429, 429, 429]
      const payload = JSON.stringify({
        carpeta: dirProyecto,
        objetivo: "Prueba carrera TOCTOU",
        clase: "reforzar",
        modelo: "falso:rapido",
        archivos: ["limites.js"],
      });
      const mitad = Math.floor(payload.length / 2);
      const enviarFragmentado = (): Promise<number> =>
        new Promise((resolve, reject) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          let resuelto = false;
          const req = http.request(
            {
              host: "127.0.0.1",
              port: wsEsc.puerto,
              method: "POST",
              path: "/organismo/dirigir",
              headers: {
                ...auth,
                "Content-Type": "application/json; charset=utf-8",
                "Transfer-Encoding": "chunked",
              },
            },
            (res) => {
              if (timer) clearTimeout(timer);
              res.resume();
              res.on("end", () => {
                resuelto = true;
                resolve(res.statusCode ?? 0);
              });
            },
          );
          req.on("error", (err) => {
            if (timer) clearTimeout(timer);
            if (!resuelto) reject(err);
          });
          req.write(payload.slice(0, mitad));
          timer = setTimeout(() => {
            if (!req.destroyed && !resuelto) {
              req.write(payload.slice(mitad));
              req.end();
            }
          }, 40);
        });

      const codigosCarrera = (await Promise.all([
        enviarFragmentado(),
        enviarFragmentado(),
        enviarFragmentado(),
        enviarFragmentado(),
      ])).sort((a, b) => a - b);
      expect(codigosCarrera).toEqual([202, 429, 429, 429]);

      // 5. Resiliencia SSE/WS ante rechazo de obtenerEstado() (sin unhandledRejection)
      const puente = wsEsc.puenteOrganismo!;
      const origObtenerEstado = puente.obtenerEstado.bind(puente);
      let rechazosNoManejados = 0;
      const alRechazo = () => { rechazosNoManejados++; };
      process.on("unhandledRejection", alRechazo);
      try {
        puente.obtenerEstado = async () => { throw new Error("fallo simulado de disco"); };

        // SSE cierra limpiamente sin colgar ni lanzar unhandledRejection
        const sseCerrado = await new Promise<boolean>((resolve) => {
          const req = http.request(
            { host: "127.0.0.1", port: wsEsc.puerto, path: "/organismo/eventos", headers: auth },
            (res) => {
              res.resume();
              res.once("end", () => resolve(true));
              res.once("close", () => resolve(true));
            },
          );
          req.on("error", () => resolve(true));
          req.end();
        });
        expect(sseCerrado).toBe(true);

        // WS no produce unhandledRejection ni al abrir ni al pedir estado
        const wsResiliente = new WebSocket(`ws://127.0.0.1:${wsEsc.puerto}/organismo/ws`, ["esme.organismo.v1", `esme.ficha.${wsEsc.ficha}`], {
          headers: { Origin: `http://127.0.0.1:${wsEsc.puerto}` },
        });
        await new Promise<void>((resolve, reject) => {
          wsResiliente.once("open", () => resolve());
          wsResiliente.once("error", reject);
        });
        wsResiliente.send(JSON.stringify({ tipo: "estado.pedir" }));
        wsResiliente.send(JSON.stringify({ tipo: "ping" }));
        const pong = await new Promise<string>((resolve) => {
          wsResiliente.once("message", (d) => resolve(String(d)));
        });
        expect(JSON.parse(pong).tipo).toBe("pong");
        wsResiliente.close();
        await new Promise((r) => setTimeout(r, 30));
        expect(rechazosNoManejados).toBe(0);
      } finally {
        process.off("unhandledRejection", alRechazo);
        puente.obtenerEstado = origObtenerEstado;
      }
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 45_000);
});
