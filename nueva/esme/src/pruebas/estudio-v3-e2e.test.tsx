import { fireEvent, render, screen } from "@testing-library/react";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EsmeEstudioV3 } from "../v3/EsmeEstudioV3";

const RAIZ_TMP = "/tmp/esme-swarm-r11-estudio";
const DIR_DIST = path.resolve(import.meta.dirname, "../../dist");
const CHROME_BIN = "/opt/google/chrome/google-chrome";

const CAPTURAS = {
  atardecer: "/home/usuario/.gemini/antigravity/brain/00000000-0000-0000-0000-000000000000/esme-estudio-atardecer.png",
  instrumento: "/home/usuario/.gemini/antigravity/brain/00000000-0000-0000-0000-000000000000/esme-estudio-instrumento.png",
  papel: "/home/usuario/.gemini/antigravity/brain/00000000-0000-0000-0000-000000000000/esme-estudio-papel.png",
  movil: "/home/usuario/.gemini/antigravity/brain/00000000-0000-0000-0000-000000000000/esme-estudio-movil.png",
} as const;

interface ServidorEstudioV3 {
  readonly puerto: number;
  readonly url: string;
  readonly cerrar: () => Promise<void>;
}

interface ModuloPuenteEstudio {
  readonly CSP_ESTUDIO_V3: string;
  readonly esHostBucleEstudio: (hostHeader: string | undefined) => boolean;
  readonly esOrigenBucleEstudio: (originHeader: string | undefined) => boolean;
  readonly iniciarServidorEstudioV3: (o?: { readonly dirDist?: string; readonly puerto?: number }) => Promise<ServidorEstudioV3>;
}

function peticionCruda(o: {
  readonly puerto: number;
  readonly metodo?: string;
  readonly ruta: string;
  readonly cabeceras?: Readonly<Record<string, string>>;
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
        res.on("data", (d) => {
          body += d;
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function cargarPuenteEstudio(): Promise<ModuloPuenteEstudio> {
  return (await import("../../../harness/src/servidor/puente-estudio-v3")) as ModuloPuenteEstudio;
}

let tmpBase = "";

beforeAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
  await mkdir(RAIZ_TMP, { recursive: true, mode: 0o700 });
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "run-"));
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("Ronda 11: EsmeEstudioV3 (React 19 + 3 Mundos + cmdk + vaul) + puente-estudio-v3 + 4 capturas Chrome Headless", () => {
  it("interacción React completa: 3 Mundos, relevo multi-casa, Navegador IA @e1/@e5 2FA, Te necesita, Tienda Install≠Authorize y Ctrl+K cmdk", async () => {
    render(<EsmeEstudioV3 />);

    const raiz = screen.getByTestId("estudio-v3-raiz");
    expect(raiz.dataset.mundo).toBe("atardecer");
    expect(screen.getByRole("heading", { name: "¿En qué trabajamos hoy?" })).toBeInTheDocument();

    // Cambio de mundos visuales (5 Mundos Esme v4)
    fireEvent.click(screen.getByTestId("mundo-prisma"));
    expect(raiz.dataset.mundo).toBe("prisma");
    expect(document.documentElement.dataset.mundo).toBe("prisma");

    fireEvent.click(screen.getByTestId("mundo-marfil"));
    expect(raiz.dataset.mundo).toBe("marfil");
    expect(document.documentElement.dataset.mundo).toBe("marfil");

    fireEvent.click(screen.getByTestId("mundo-jade"));
    expect(raiz.dataset.mundo).toBe("jade");
    expect(document.documentElement.dataset.mundo).toBe("jade");

    // Abrir sesión con conversación activa y ejecutar relevo multi-casa en 1 clic
    fireEvent.click(screen.getByTestId("sesion-ses-navegador"));
    expect(screen.getByTestId("bloque-relevo-multicasa")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("relevo-google"));
    expect(screen.getByText(/Relevo completado desde Gemini 2\.5 Pro/)).toBeInTheDocument();

    // Panel Navegador IA: @e1 seguro + @e5 irreversible dispara control humano 2FA
    fireEvent.click(screen.getByTestId("rail-nav"));
    expect(await screen.findByTestId("panel-navegador")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("ref-e1"));
    expect(screen.getByText(/Ejecutado @e1/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("ref-e5"));
    expect(screen.getByText(/requiere confirmación humana 2FA/)).toBeInTheDocument();

    // Panel Te necesita: permitir decisión reduce contador
    fireEvent.click(screen.getByTestId("rail-necesita"));
    expect(await screen.findByTestId("panel-necesita")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("permitir-dec-1"));
    expect(screen.getByText("Aprobada por ti")).toBeInTheDocument();

    // Panel Tienda: Install != Authorize
    fireEvent.click(screen.getByTestId("rail-tienda"));
    expect(await screen.findByTestId("panel-tienda")).toBeInTheDocument();
    const btnsProbar = screen.getAllByRole("button", { name: "Probar en memoria" });
    expect(btnsProbar.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(btnsProbar[0]!);
    expect(screen.getByRole("button", { name: "Autorizar" })).toBeInTheDocument();

    // Paleta Ctrl+K real sobre cmdk
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByTestId("paleta-cmdk-input")).toBeInTheDocument();
  });

  it("Red-Team puente-estudio-v3.ts: bloquea path traversal, symlinks O_NOFOLLOW, Host/Origin externos, métodos != GET/HEAD y verifica CSP estricta", async () => {
    const puente = await cargarPuenteEstudio();

    // Crea fixture con symlinks maliciosos dentro de /tmp/esme-swarm-r11-estudio
    const dirSymDist = path.join(tmpBase, "dist-sym");
    await mkdir(path.join(dirSymDist, "assets"), { recursive: true, mode: 0o700 });
    await writeFile(path.join(dirSymDist, "studio.html"), "<!doctype html><html><body>ok</body></html>", "utf8");
    await writeFile(path.join(dirSymDist, "assets", "app.js"), "console.log('ok');", "utf8");
    await writeFile(path.join(dirSymDist, "assets", ".env"), "SECRET=LEAK", "utf8");
    await writeFile(path.join(dirSymDist, "assets", "codigo.ts"), "export const x = 1;", "utf8");
    await symlink("/etc/hostname", path.join(dirSymDist, "assets", "fuga.js"));
    await symlink("/etc", path.join(dirSymDist, "assets", "symdir"));

    const srv = await puente.iniciarServidorEstudioV3({ dirDist: dirSymDist, puerto: 0 });
    try {
      // 1. GET /estudio y asset legítimo -> 200 con cabeceras estrictas
      const rOk = await peticionCruda({ puerto: srv.puerto, ruta: "/estudio" });
      expect(rOk.status).toBe(200);
      expect(rOk.headers["content-security-policy"]).toBe(puente.CSP_ESTUDIO_V3);
      expect(rOk.headers["x-content-type-options"]).toBe("nosniff");
      expect(rOk.headers["x-frame-options"]).toBe("DENY");
      expect(rOk.headers["cross-origin-resource-policy"]).toBe("same-origin");

      const rJs = await peticionCruda({ puerto: srv.puerto, ruta: "/assets/app.js" });
      expect(rJs.status).toBe(200);

      // 2. Métodos prohibidos, DNS rebinding (Host), CSRF (Origin/Sec-Fetch-Site)
      expect((await peticionCruda({ puerto: srv.puerto, metodo: "POST", ruta: "/estudio" })).status).toBe(405);
      expect(
        (await peticionCruda({ puerto: srv.puerto, ruta: "/estudio", cabeceras: { Host: "evil.invalid" } })).status,
      ).toBe(403);
      expect(
        (await peticionCruda({ puerto: srv.puerto, ruta: "/estudio", cabeceras: { Origin: "https://evil.invalid" } }))
          .status,
      ).toBe(403);
      expect(
        (
          await peticionCruda({
            puerto: srv.puerto,
            ruta: "/estudio",
            cabeceras: { "Sec-Fetch-Site": "cross-site" },
          })
        ).status,
      ).toBe(403);

      // 3. Path traversal, doble encoding, dotfiles y extensiones prohibidas
      for (const mala of [
        "/estudio/../../etc/passwd",
        "/estudio/%2e%2e/%2e%2e/etc/passwd",
        "/estudio/assets/%252e%252e/studio.html",
        "/estudio/assets/..%2fstudio.html",
        "/estudio/assets/.env",
        "/estudio/assets/codigo.ts",
        "/assets/../../etc/passwd",
        "/estudio/assets/a\\b.js",
      ]) {
        const res = await peticionCruda({ puerto: srv.puerto, ruta: mala });
        expect([400, 403, 404], `debía bloquear ${mala}`).toContain(res.status);
        expect(res.body).not.toContain("SECRET=LEAK");
      }

      // 4. Symlink de archivo (O_NOFOLLOW) y symlink de directorio intermedio (lstat) -> 403
      const rSymFile = await peticionCruda({ puerto: srv.puerto, ruta: "/estudio/assets/fuga.js" });
      expect(rSymFile.status).toBe(403);
      const rSymDir = await peticionCruda({ puerto: srv.puerto, ruta: "/estudio/assets/symdir/hostname.js" });
      expect(rSymDir.status).toBe(403);

      // 5. Regresiones #243: CSP estricta connect-src 'self', puertos [::1], Origin exacto y dirDist symlink -> 403
      expect(puente.CSP_ESTUDIO_V3).toContain("connect-src 'self';");
      expect(puente.CSP_ESTUDIO_V3).not.toContain("127.0.0.1:*");

      expect(puente.esHostBucleEstudio("[::1]:3840")).toBe(true);
      expect(puente.esHostBucleEstudio("[::1]")).toBe(true);
      expect(puente.esHostBucleEstudio("[::1]:99999")).toBe(false);
      expect(puente.esHostBucleEstudio("[::1]:0")).toBe(false);
      expect(puente.esHostBucleEstudio("[::1]:03840")).toBe(false);

      expect(puente.esOrigenBucleEstudio("http://127.0.0.1:3840")).toBe(true);
      expect(puente.esOrigenBucleEstudio("http://localhost:3840")).toBe(true);
      expect(puente.esOrigenBucleEstudio("http://[::1]:3840")).toBe(true);
      expect(puente.esOrigenBucleEstudio("http://127.0.0.1:3840/evil?x=1")).toBe(false);
      expect(puente.esOrigenBucleEstudio("http://0177.0.0.1:3840")).toBe(false);
      expect(puente.esOrigenBucleEstudio("https://localhost:3840")).toBe(false);

      expect(
        (await peticionCruda({ puerto: srv.puerto, ruta: "/estudio", cabeceras: { Host: "[::1]:99999" } })).status,
      ).toBe(403);
      expect(
        (
          await peticionCruda({
            puerto: srv.puerto,
            ruta: "/estudio",
            cabeceras: { Origin: "http://127.0.0.1:3840/evil?x=1" },
          })
        ).status,
      ).toBe(403);
    } finally {
      await srv.cerrar();
    }

    // Regresión #243-3: dirDist siendo un symlink hacia afuera -> bloqueado 403 fail-closed
    const symDistRoot = path.join(tmpBase, "sym-dist-root");
    await symlink(dirSymDist, symDistRoot);
    const srvSymRoot = await puente.iniciarServidorEstudioV3({ dirDist: symDistRoot, puerto: 0 });
    try {
      const rSymRoot = await peticionCruda({ puerto: srvSymRoot.puerto, ruta: "/estudio" });
      expect(rSymRoot.status).toBe(403);
    } finally {
      await srvSymRoot.cerrar();
    }
  }, 20_000);

  it("Chrome Headless sobre dist/studio.html servido por puente-estudio-v3: 0 errores, 0 red externa, 0 animaciones en reposo, 0 overflow y 4 capturas obligatorias", async () => {
    const puente = await cargarPuenteEstudio();
    // Verifica que existe el build real de `vite build`
    expect((await stat(path.join(DIR_DIST, "studio.html"))).isFile()).toBe(true);

    const srv = await puente.iniciarServidorEstudioV3({ dirDist: DIR_DIST, puerto: 0 });
    const browser = await puppeteer.launch({
      executablePath: CHROME_BIN,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
    });

    try {
      const page = await browser.newPage();
      const erroresConsola: string[] = [];
      const erroresPagina: string[] = [];
      const redExterna: string[] = [];

      page.on("console", (msg) => {
        if (msg.type() === "error" || msg.type() === "warn") {
          erroresConsola.push(`${msg.type()}: ${msg.text()}`);
        }
      });
      page.on("pageerror", (err) => erroresPagina.push(String(err)));
      page.on("request", (req) => {
        const u = req.url();
        if (
          !u.startsWith(`http://127.0.0.1:${srv.puerto}`) &&
          !u.startsWith(`ws://127.0.0.1:${srv.puerto}`) &&
          !u.startsWith("data:") &&
          !u.startsWith("blob:")
        ) {
          redExterna.push(u);
        }
      });

      const verificarYCapturar = async (o: {
        readonly url: string;
        readonly ancho: number;
        readonly alto: number;
        readonly escala: number;
        readonly mundoEsperado: string;
        readonly rutaPng: string;
        readonly esperarSelector?: string;
      }) => {
        await page.setViewport({ width: o.ancho, height: o.alto, deviceScaleFactor: o.escala });
        await page.goto(o.url, { waitUntil: "networkidle0" });
        await page.waitForSelector('[data-testid="estudio-v3-raiz"]', { timeout: 10_000 });
        if (o.esperarSelector) {
          await page.waitForSelector(o.esperarSelector, { timeout: 10_000 });
        }
        // Espera a que termine cualquier transición única de entrada (180 ms) y el primer frame del canvas dither
        await new Promise((r) => setTimeout(r, 320));

        const metricas = await page.evaluate(() => {
          const raiz = document.querySelector<HTMLElement>('[data-testid="estudio-v3-raiz"]');
          const canvas = document.querySelector("canvas");
          const orbe = document.querySelector<SVGElement>('[data-testid="orbe-presencia"]');
          const botonesMundo = [...document.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Mundo visual"] button')];
          const recorteMundo = botonesMundo.some((b) => b.clientWidth > 0 && b.scrollWidth > b.clientWidth + 1);
          return {
            mundo: raiz?.dataset.mundo ?? "",
            animaciones: document.getAnimations().length,
            overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            canvasAncho: canvas?.width ?? 0,
            canvasAlto: canvas?.height ?? 0,
            orbeFondo: orbe ? getComputedStyle(orbe).backgroundColor : null,
            recorteMundo,
          };
        });

        expect(metricas.mundo).toBe(o.mundoEsperado);
        expect(metricas.animaciones).toBe(0);
        expect(metricas.overflowX).toBeLessThanOrEqual(0);
        expect(metricas.canvasAncho).toBeGreaterThan(0);
        expect(metricas.canvasAlto).toBeGreaterThan(0);
        if (metricas.orbeFondo !== null) {
          expect(metricas.orbeFondo).toBe("rgba(0, 0, 0, 0)");
        }
        expect(metricas.recorteMundo).toBe(false);

        await page.screenshot({ path: o.rutaPng, fullPage: false });
        const stPng = await stat(o.rutaPng);
        expect(stPng.size).toBeGreaterThan(10_000);
        const cabecera = await readFile(o.rutaPng);
        expect([...cabecera.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      };

      // 1. Atardecer Dither (1440x900) — portada limpia
      await verificarYCapturar({
        url: `${srv.url}?mundo=atardecer`,
        ancho: 1440,
        alto: 900,
        escala: 1,
        mundoEsperado: "atardecer",
        rutaPng: CAPTURAS.atardecer,
        esperarSelector: '[data-testid="barra-composer"]',
      });

      // 2. Instrumento (1440x900) — conversación activa + relevo multi-casa + panel Navegador IA @e1
      await verificarYCapturar({
        url: `${srv.url}?mundo=instrumento&vista=conversacion&panel=navegador`,
        ancho: 1440,
        alto: 900,
        escala: 1,
        mundoEsperado: "instrumento",
        rutaPng: CAPTURAS.instrumento,
        esperarSelector: '[data-testid="panel-navegador"]',
      });

      // 3. Papel y Tinta (1440x900) — modo día limpio
      await verificarYCapturar({
        url: `${srv.url}?mundo=papel`,
        ancho: 1440,
        alto: 900,
        escala: 1,
        mundoEsperado: "papel",
        rutaPng: CAPTURAS.papel,
        esperarSelector: '[data-testid="barra-composer"]',
      });

      // 4. Móvil responsivo (390x844) — sin overflow horizontal
      await verificarYCapturar({
        url: `${srv.url}?mundo=atardecer`,
        ancho: 390,
        alto: 844,
        escala: 2,
        mundoEsperado: "atardecer",
        rutaPng: CAPTURAS.movil,
        esperarSelector: '[data-testid="abrir-drawer-movil"]',
      });

      expect(erroresConsola).toEqual([]);
      expect(erroresPagina).toEqual([]);
      expect(redExterna).toEqual([]);
      await page.close();
    } finally {
      await browser.close();
      await srv.cerrar();
    }
  }, 60_000);
});
