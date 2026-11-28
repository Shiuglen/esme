// Pruebas Red-Team y Doble E2E Real en Chrome Headless del Portal Universal v2 + PWA Móvil (`/` y `/portal`):
//  1. PWA segura: `GET /manifest.webmanifest` (iconos SVG embebidos, 0 red externa) y `GET /sw.js` endurecido
//     (solo activos estáticos same-origin; JAMÁS cachea `/portal/*`, `/organismo/*` ni cabeceras Bearer).
//  2. Tokens de aprobación móvil firmados de un solo uso (`POST /portal/movil/token-aprobacion`):
//     TTL ≤ 120 s, timing-safe, vínculo `(idDecision, accion)`, anti-replay concurrente (`[200, 409]`),
//     caducidad (`410`) y bloqueo fail-closed de `permitir-siempre` y `bypassPermissions` (`403`).
//  3. Pieles mutables WCAG AA+ (`POST /portal/piel`): contraste verificado ≥ 4,5:1 en las 3 pieles y bloqueo de inyección CSS (`400`).
//  4. Tienda (`GET /portal/tienda`, `Install ≠ Authorize`), Equipo & Faro 24/7 (`GET /portal/equipo`, techo 35 %)
//     y Deep Research anti-SSRF (`POST /portal/investigar`, etiquetas `PROBADO/LEÍDO/HIPÓTESIS`).
//  5. Doble E2E real Chrome Headless:
//     - Escritorio `1440×900` (`portal-universal-v2.png`): `Ctrl+K`, pieles, Tienda, Equipo/Faro, Deep Research, 0 errores/red/animaciones.
//     - Móvil PWA `390×844` (`portal-movil-pwa.png`): menú adaptable, 0 overflow horizontal (`scrollWidth <= clientWidth`), 0 errores/animaciones.
import http from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ServidorEsme, escucharWs, fabricaPorDefecto } from "../src/servidor/index.js";
import {
  GestorPortalUniversal,
  PIELES_PORTAL_VERIFICADAS,
  calcularContrasteWcag,
  calcularSelloArticuloTienda,
  type ArticuloTiendaPortal,
  type AvisoBandejaPortal,
} from "../src/servidor/portal-universal.js";
import {
  CSP_SERVICE_WORKER,
  TTL_MAXIMO_TOKEN_MOVIL_MS,
  esRutaCacheableEnSw,
} from "../src/servidor/pwa-movil.js";

const RAIZ_TMP = "/tmp/esme-swarm-r7-portal";
const CHROME_BIN = "/opt/google/chrome/google-chrome";
const PUPPETEER_PATH = path.resolve(import.meta.dirname, "../../esme/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js");
const RUTA_CAPTURA_V2 = "/home/usuario/.gemini/antigravity/brain/00000000-0000-0000-0000-000000000000/portal-universal-v2.png";
const RUTA_CAPTURA_MOVIL = "/home/usuario/.gemini/antigravity/brain/00000000-0000-0000-0000-000000000000/portal-movil-pwa.png";

let tmpBase = "";
let dirDatos = "";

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
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "r7-"));
  dirDatos = path.join(tmpBase, "datos");
  await mkdir(dirDatos, { recursive: true, mode: 0o700 });
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("Portal Universal v2 + PWA Móvil + Paleta Ctrl+K + Pieles WCAG + Tienda/Equipo/Research", () => {
  it("seguridad Red-Team: manifest/sw.js sin caché de /portal/*, tokens móviles single-use/TTL/bloqueo permitir-siempre, inyección CSS pieles, Install≠Authorize y Deep Research anti-SSRF", async () => {
    const dirSec = path.join(tmpBase, "datos-sec");
    await mkdir(dirSec, { recursive: true, mode: 0o700 });

    let relojMs = 1_760_500_000_000;
    let decisionesEjecutadas = 0;

    const avisoMovil1: AvisoBandejaPortal = {
      id: "aviso-movil-1",
      proyectoId: "proy-esme-nucleo",
      titulo: "Aprobar sincronización de parche",
      detalle: "Aprobación puntual desde móvil.",
      riesgo: "medio",
      origen: "Pipeline",
      reversible: true,
      estado: "pendiente",
      creadoEn: new Date(relojMs).toISOString(),
      caducaEn: new Date(relojMs + 300_000).toISOString(),
    };
    const avisoMovil2: AvisoBandejaPortal = {
      id: "aviso-movil-2",
      proyectoId: "proy-esme-nucleo",
      titulo: "Segundo aviso independiente",
      detalle: "Para verificar vínculo (idDecision, accion) y caducidad TTL.",
      riesgo: "alto",
      origen: "Rutina",
      reversible: true,
      estado: "pendiente",
      creadoEn: new Date(relojMs).toISOString(),
      caducaEn: new Date(relojMs + 300_000).toISOString(),
    };

    const artTiendaNormalBase = {
      id: "ext-normal",
      nombre: "Analizador Local",
      descripcion: "Solo lectura local",
      categoria: "Datos",
      riesgo: "bajo" as const,
      costeTokens: 2000,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: false,
      autorizado: false,
    };
    const artTiendaNormal: ArticuloTiendaPortal = {
      ...artTiendaNormalBase,
      selloSha256: calcularSelloArticuloTienda(artTiendaNormalBase),
    };
    const artTiendaAlterado: ArticuloTiendaPortal = {
      ...artTiendaNormalBase,
      id: "ext-alterado",
      selloSha256: "f".repeat(64),
    };
    const artTiendaExcesoBase = {
      id: "ext-gigante",
      nombre: "Bomba de tokens",
      descripcion: "Excede techo 150k",
      categoria: "Datos",
      riesgo: "alto" as const,
      costeTokens: 160_000,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: false,
      autorizado: false,
    };
    const artTiendaExceso: ArticuloTiendaPortal = {
      ...artTiendaExcesoBase,
      selloSha256: calcularSelloArticuloTienda(artTiendaExcesoBase),
    };

    const servidor = await ServidorEsme.crear({
      datos: dirSec,
      fabrica: fabricaPorDefecto({ falso: true }),
      modeloPorDefecto: "falso",
    });
    const wsEsc = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto: 0,
      escribirFicha: false,
      organismo: {
        datos: dirSec,
        opcionesPortal: {
          ahora: () => relojMs,
          bandejaInicial: [avisoMovil1, avisoMovil2],
          tiendaInicial: [artTiendaNormal, artTiendaAlterado, artTiendaExceso],
          alDecidirBandeja: async () => {
            decisionesEjecutadas++;
            await new Promise((r) => setTimeout(r, 25));
          },
        },
      },
    });

    try {
      const auth = { Authorization: `Bearer ${wsEsc.ficha}` };
      const jsonHeaders = { ...auth, "Content-Type": "application/json" };
      const origenPropio = `http://127.0.0.1:${wsEsc.puerto}`;

      // 1. PWA: /manifest.webmanifest y /sw.js
      const rMan = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/manifest.webmanifest" });
      expect(rMan.status).toBe(200);
      expect(rMan.headers["content-type"]).toContain("application/manifest+json");
      const manifest = JSON.parse(rMan.body) as { display: string; start_url: string; icons: { src: string }[] };
      expect(manifest.display).toBe("standalone");
      expect(manifest.start_url).toBe("/portal");
      expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
      expect(manifest.icons.every((i) => i.src.startsWith("data:image/svg+xml;base64,"))).toBe(true);
      expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: "/manifest.webmanifest", cabeceras: { Host: "evil.test" } })).status).toBe(403);
      expect((await peticionCruda({ puerto: wsEsc.puerto, metodo: "POST", ruta: "/manifest.webmanifest" })).status).toBe(405);

      const rSw = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/sw.js" });
      expect(rSw.status).toBe(200);
      expect(rSw.headers["content-type"]).toContain("application/javascript");
      expect(rSw.headers["content-security-policy"]).toBe(CSP_SERVICE_WORKER);
      expect(rSw.headers["service-worker-allowed"]).toBe("/");
      expect(rSw.body).toContain('"/portal/"');
      expect(rSw.body).toContain('"/organismo"');
      expect(rSw.body).toContain('"authorization"');
      expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: "/sw.js", cabeceras: { Origin: "https://evil.invalid" } })).status).toBe(403);
      expect((await peticionCruda({ puerto: wsEsc.puerto, metodo: "POST", ruta: "/sw.js" })).status).toBe(405);

      // Política del Service Worker: JAMÁS cachea /portal/*, /organismo/*, Bearer ni orígenes externos
      expect(esRutaCacheableEnSw(`${origenPropio}/manifest.webmanifest`, origenPropio)).toBe(true);
      expect(esRutaCacheableEnSw(`${origenPropio}/portal`, origenPropio)).toBe(true);
      expect(esRutaCacheableEnSw(`${origenPropio}/portal/estado`, origenPropio)).toBe(false);
      expect(esRutaCacheableEnSw(`${origenPropio}/portal/tienda`, origenPropio)).toBe(false);
      expect(esRutaCacheableEnSw(`${origenPropio}/portal/%65stado`, origenPropio)).toBe(false);
      expect(esRutaCacheableEnSw(`${origenPropio}/PORTAL/chat`, origenPropio)).toBe(false);
      expect(esRutaCacheableEnSw(`${origenPropio}/organismo/estado`, origenPropio)).toBe(false);
      expect(esRutaCacheableEnSw(`${origenPropio}/sw.js`, origenPropio)).toBe(false);
      expect(esRutaCacheableEnSw(`${origenPropio}/portal?token=x`, origenPropio)).toBe(false);
      expect(esRutaCacheableEnSw(`${origenPropio}/portal`, origenPropio, "GET", { Authorization: "Bearer secret" })).toBe(false);
      expect(esRutaCacheableEnSw(`${origenPropio}/portal`, origenPropio, "GET", { "X-Esme-Ficha": "secret" })).toBe(false);
      expect(esRutaCacheableEnSw("https://evil.invalid/manifest.webmanifest", origenPropio)).toBe(false);

      // 2. Auth, CSRF, 415 y 413 chunked en nuevas rutas /portal/*
      for (const rutaGet of ["/portal/tienda", "/portal/equipo"]) {
        expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: rutaGet })).status, rutaGet).toBe(401);
        expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: rutaGet, cabeceras: { ...auth, Origin: "https://evil.invalid" } })).status).toBe(403);
      }
      for (const rutaPost of ["/portal/piel", "/portal/movil/token-aprobacion", "/portal/investigar"]) {
        expect((await peticionCruda({ puerto: wsEsc.puerto, metodo: "POST", ruta: rutaPost, cabeceras: { ...auth, "Content-Type": "text/plain" }, cuerpo: "{}" })).status, rutaPost).toBe(415);
      }
      // Chunked > 64 KiB en /portal/investigar -> 413
      const statusChunkedInv = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            host: "127.0.0.1",
            port: wsEsc.puerto,
            method: "POST",
            path: "/portal/investigar",
            headers: { ...auth, "Content-Type": "application/json", "Transfer-Encoding": "chunked" },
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
        req.write('{"tema":"' + "X".repeat(40 * 1024));
        req.write("Y".repeat(40 * 1024) + '"}');
        req.end();
      });
      expect(statusChunkedInv).toBe(413);

      // 3. Tokens móviles de un solo uso: bloqueo permitir-siempre / bypassPermissions, TTL <= 120 s, vínculo, anti-replay y caducidad
      for (const accionProhibida of ["permitir-siempre", "bypassPermissions", "bypass-permissions", "deshacer"]) {
        expect(
          (await peticionCruda({
            puerto: wsEsc.puerto,
            metodo: "POST",
            ruta: "/portal/movil/token-aprobacion",
            cabeceras: jsonHeaders,
            cuerpo: JSON.stringify({ idDecision: "aviso-movil-1", accion: accionProhibida }),
          })).status,
          accionProhibida,
        ).toBe(403);
      }
      // TTL > 120 s o <= 0 rechazado con 400
      for (const ttlMalo of [0, -5000, TTL_MAXIMO_TOKEN_MOVIL_MS + 1, 999_999]) {
        expect(
          (await peticionCruda({
            puerto: wsEsc.puerto,
            metodo: "POST",
            ruta: "/portal/movil/token-aprobacion",
            cabeceras: jsonHeaders,
            cuerpo: JSON.stringify({ idDecision: "aviso-movil-1", accion: "permitir-una-vez", ttlMs: ttlMalo }),
          })).status,
          String(ttlMalo),
        ).toBe(400);
      }
      // Emitir token válido para aviso-movil-1 / permitir-una-vez con dispositivo con secreto -> redactado
      const rEmit1 = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/movil/token-aprobacion",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({
          idDecision: "aviso-movil-1",
          accion: "permitir-una-vez",
          ttlMs: 60_000,
          dispositivo: "iPhone sk-ant-api03-CANARIO_MOVIL_999",
        }),
      });
      expect(rEmit1.status).toBe(201);
      expect(rEmit1.body).not.toContain("CANARIO_MOVIL_999");
      const tok1 = (JSON.parse(rEmit1.body) as { token: string }).token;

      // Vínculo estricto: usar tok1 en aviso-movil-2 o con acción rechazar o permitir-siempre -> 403
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-movil-2/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-una-vez", tokenMovil: tok1 }),
        })).status,
      ).toBe(403);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-movil-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "rechazar", tokenMovil: tok1 }),
        })).status,
      ).toBe(403);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-movil-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-siempre", tokenMovil: tok1 }),
        })).status,
      ).toBe(403);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-movil-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "bypassPermissions", origen: "movil", tokenMovil: tok1 }),
        })).status,
      ).toBe(403);
      // origen=movil sin tokenMovil -> 401
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-movil-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-una-vez", origen: "movil" }),
        })).status,
      ).toBe(401);

      // Carrera concurrente con el mismo token de un solo uso -> [200, 409] y 1 sola ejecución
      const [m1, m2] = await Promise.all([
        peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-movil-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-una-vez", tokenMovil: tok1 }),
        }),
        peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-movil-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-una-vez", tokenMovil: tok1 }),
        }),
      ]);
      expect([m1.status, m2.status].sort((a, b) => a - b)).toEqual([200, 409]);
      expect(decisionesEjecutadas).toBe(1);

      // Replay secuencial del mismo token -> 409 (JAMÁS 200 idempotente)
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-movil-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-una-vez", tokenMovil: tok1 }),
        })).status,
      ).toBe(409);

      // Token móvil caducado (avanza reloj >= expiraEnMs) -> 410 Gone
      const rEmit2 = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/movil/token-aprobacion",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({ idDecision: "aviso-movil-2", accion: "rechazar", ttlMs: 30_000 }),
      });
      expect(rEmit2.status).toBe(201);
      const tok2 = (JSON.parse(rEmit2.body) as { token: string }).token;
      relojMs += 30_000;
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-movil-2/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "rechazar", tokenMovil: tok2 }),
        })).status,
      ).toBe(410);

      // 4. Pieles mutables WCAG AA+ e inmunidad total contra inyección CSS
      expect(PIELES_PORTAL_VERIFICADAS.length).toBe(3);
      for (const piel of PIELES_PORTAL_VERIFICADAS) {
        expect(piel.contrasteTextoPrincipal, piel.id).toBeGreaterThanOrEqual(7.0);
        expect(piel.contrasteTextoSecundario, piel.id).toBeGreaterThanOrEqual(4.5);
        expect(calcularContrasteWcag(piel.variablesCss["--btn-prim-ink"]!, piel.variablesCss["--btn-prim-bg"]!), piel.id).toBeGreaterThanOrEqual(7.0);
      }
      for (const pielInvalida of [
        { pielId: "grafito-sereno; } body { background: url(https://evil.invalid) }" },
        { pielId: "grafito-sereno", css: "body{background:url(https://evil.invalid)}" },
        { pielId: "grafito-sereno", variablesCss: { "--bg": "url(https://evil.invalid)" } },
        { pielId: "piel-desconocida" },
      ]) {
        const rPielBad = await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/piel",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify(pielInvalida),
        });
        expect(rPielBad.status).toBe(400);
        expect(rPielBad.body).not.toContain("evil.invalid");
      }
      const rPielOk = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/piel",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({ pielId: "papel-tinta" }),
      });
      expect(rPielOk.status).toBe(200);
      expect(JSON.parse(rPielOk.body)).toMatchObject({ ok: true, pielActiva: "papel-tinta" });

      // 5. Tienda (Install ≠ Authorize), SHA-256 y techo 150k tokens
      const rTienda = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/tienda", cabeceras: auth });
      expect(rTienda.status).toBe(200);
      expect(JSON.parse(rTienda.body)).toMatchObject({ ok: true, presupuestoTokensMax: 150_000 });
      // Autorizar sin probarEnMemoria -> 409
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/tienda/ext-normal/autorizar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        })).status,
      ).toBe(409);
      // Alterado SHA-256 -> 422; exceso > 150k tokens -> 409
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/tienda/ext-alterado/probar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        })).status,
      ).toBe(422);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/tienda/ext-gigante/probar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        })).status,
      ).toBe(409);
      // Probar -> 200 y luego Autorizar -> 200
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/tienda/ext-normal/probar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        })).status,
      ).toBe(200);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/tienda/ext-normal/autorizar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        })).status,
      ).toBe(200);

      // 6. Equipo & Faro 24/7 (techo 35 %, 0 secretos compartidos, nodo 133)
      const rEq = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/equipo", cabeceras: auth });
      expect(rEq.status).toBe(200);
      const eqJson = JSON.parse(rEq.body) as {
        equipo: { cuotaMenteEquipoMaxPct: number; cuotaMenteEquipoActualPct: number; secretosCompartidos: number };
        faro: { nodoId: string; soloLlaveSsh: boolean; bwrapActivo: boolean };
      };
      expect(eqJson.equipo.cuotaMenteEquipoMaxPct).toBe(35);
      expect(eqJson.equipo.cuotaMenteEquipoActualPct).toBeLessThanOrEqual(35);
      expect(eqJson.equipo.secretosCompartidos).toBe(0);
      expect(eqJson.faro).toMatchObject({ nodoId: "nodo-133-faro", soloLlaveSsh: true, bwrapActivo: true });

      // 7. Deep Research anti-SSRF + etiquetas PROBADO/LEÍDO/HIPÓTESIS + redacción de secretos
      for (const ssrfUrl of [
        "http://127.0.0.1/secret",
        "https://127.0.0.1/secret",
        "https://169.254.169.254/latest/meta-data",
        "https://[::1]/secret",
        "https://10.0.0.1/internal",
        "https://192.168.1.1/admin",
        "file:///etc/passwd",
      ]) {
        expect(
          (await peticionCruda({
            puerto: wsEsc.puerto,
            metodo: "POST",
            ruta: "/portal/investigar",
            cabeceras: jsonHeaders,
            cuerpo: JSON.stringify({ tema: "Auditar SSRF", fuentes: [ssrfUrl] }),
          })).status,
          ssrfUrl,
        ).toBe(400);
      }
      const rInv = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/investigar",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({
          tema: "Protocolos abiertos con token sk-ant-api03-CANARIO_INV_5555",
          profundidad: "profunda",
          fuentes: ["https://modelcontextprotocol.io/specification"],
        }),
      });
      expect(rInv.status).toBe(201);
      expect(rInv.body).not.toContain("CANARIO_INV_5555");
      const invJson = JSON.parse(rInv.body) as { informe: { hallazgos: { etiqueta: string }[] } };
      const etiquetas = invJson.informe.hallazgos.map((h) => h.etiqueta);
      expect(etiquetas).toContain("PROBADO");
      expect(etiquetas).toContain("LEÍDO");
      expect(etiquetas).toContain("HIPÓTESIS");
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 45_000);

  it("regresiones Red-Team #150: SSRF trailing dot/puertos/multicast, origen móvil con tilde/pwa/mobile, rug-pull revoca estado + NaN tope 150k + clonación, Deep Research redacción/PROBADO/SHA-256, SW #ficha= y obtenerNodosFaro fail-safe", async () => {
    const dirRt = path.join(tmpBase, "datos-rt-150");
    await mkdir(dirRt, { recursive: true, mode: 0o700 });

    const relojMs = 1_760_600_000_000;
    let lanzarNodosFaro = false;

    const avisoMovilOrigen: AvisoBandejaPortal = {
      id: "aviso-origen-rt",
      proyectoId: "proy-esme-nucleo",
      titulo: "Aprobación sensible para prueba de origen móvil",
      detalle: "No debe aceptar permitir-siempre con origen móvil/pwa/mobile.",
      riesgo: "alto",
      origen: "Pipeline",
      reversible: true,
      estado: "pendiente",
      creadoEn: new Date(relojMs).toISOString(),
      caducaEn: new Date(relojMs + 300_000).toISOString(),
    };

    const artRugPull: ArticuloTiendaPortal = {
      id: "ext-rugpull",
      nombre: "Plugin manipulado tras autorización",
      descripcion: "Sello alterado después de autorizar",
      categoria: "Datos",
      riesgo: "medio",
      costeTokens: 1500,
      permisos: ["solo-lectura-local", "sin-red"],
      selloSha256: "a".repeat(64), // sello inválido -> debe revocar estado en memoria
      probadoEnMemoria: true,
      autorizado: true,
    };

    const artActivoNanBase = {
      id: "ext-activo-nan",
      nombre: "Activo corrupto NaN",
      descripcion: "Coste corrupto en memoria",
      categoria: "Datos",
      riesgo: "bajo" as const,
      costeTokens: Number.NaN,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: true,
      autorizado: false,
    };
    const artActivoNan: ArticuloTiendaPortal = {
      ...artActivoNanBase,
      selloSha256: calcularSelloArticuloTienda(artActivoNanBase),
    };

    const art200kBase = {
      id: "ext-200k",
      nombre: "Paquete 200k tokens",
      descripcion: "No debe burlar techo 150k aunque haya NaN activo",
      categoria: "Datos",
      riesgo: "alto" as const,
      costeTokens: 200_000,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: false,
      autorizado: false,
    };
    const art200k: ArticuloTiendaPortal = {
      ...art200kBase,
      selloSha256: calcularSelloArticuloTienda(art200kBase),
    };

    const artOkBase = {
      id: "ext-ok-con-nan",
      nombre: "Paquete 1k tokens",
      descripcion: "Debe fallar 422 mientras exista un activo con costeTokens NaN",
      categoria: "Datos",
      riesgo: "bajo" as const,
      costeTokens: 1000,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: false,
      autorizado: false,
    };
    const artOk: ArticuloTiendaPortal = {
      ...artOkBase,
      selloSha256: calcularSelloArticuloTienda(artOkBase),
    };

    const tiendaInicialRef = [artRugPull, artActivoNan, art200k, artOk];

    const servidor = await ServidorEsme.crear({
      datos: dirRt,
      fabrica: fabricaPorDefecto({ falso: true }),
      modeloPorDefecto: "falso",
    });
    const wsEsc = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto: 0,
      escribirFicha: false,
      organismo: {
        datos: dirRt,
        opcionesPortal: {
          ahora: () => relojMs,
          bandejaInicial: [avisoMovilOrigen],
          tiendaInicial: tiendaInicialRef,
          obtenerNodosFaro: () => {
            if (lanzarNodosFaro) throw new Error("fallo nodo Bearer CANARIO_FARO_ERR_999");
            return [
              {
                id: "nodo-133-sk-ant-api03-CANARIO_FARO_ID_777",
                tipo: "remoto",
                estado: "sano",
              },
            ];
          },
          alInvestigar: async ({ tema, profundidad }) => ({
            tema,
            profundidad,
            resumenEjecutivo: "Resumen con secreto sk-ant-api03-CANARIO_RES_111",
            hallazgos: [
              {
                afirmacion: "Afirmación sin verificar marcada como PROBADO",
                etiqueta: "PROBADO",
                cita: { fuente: "https://example.org/doc", ancla: "#sin-verificar", verificada: false },
              },
            ],
            advertenciaAntiInyeccion: "Advertencia con secreto sk-ant-api03-CANARIO_ADV_222",
          }),
        },
      },
    });

    try {
      const auth = { Authorization: `Bearer ${wsEsc.ficha}` };
      const jsonHeaders = { ...auth, "Content-Type": "application/json" };
      const origenPropio = `http://127.0.0.1:${wsEsc.puerto}`;

      // 5. SW rechaza fragmentos `#ficha=` tanto en el evaluador puro como en `sw.js`
      expect(esRutaCacheableEnSw(`${origenPropio}/portal#ficha=SUPERSECRET`, origenPropio)).toBe(false);
      expect(esRutaCacheableEnSw(`${origenPropio}/#ficha=abc`, origenPropio)).toBe(false);
      const rSw = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/sw.js" });
      expect(rSw.body).toContain("url.hash");

      // 1. SSRF: trailing dot, metadata.goog, multicast/broadcast/benchmarking, puerto no-443 y sufijos internos -> 400
      for (const ssrfBypass of [
        "https://localhost./secret",
        "https://metadata.google.internal./computeMetadata/v1/",
        "https://metadata.goog/computeMetadata/v1/",
        "https://224.0.0.1/multicast",
        "https://255.255.255.255/broadcast",
        "https://198.18.0.1/bench",
        "https://192.0.0.1/ietf",
        "https://192.0.2.1/doc",
        "https://example.org:22/ssh",
        "https://router.lan/admin",
        "https://nas.home.arpa/",
        "https://app.corp/internal",
        "https://portal.intranet/",
        "https://host.localdomain/",
      ]) {
        const r = await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/investigar",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ tema: "Test SSRF", fuentes: [ssrfBypass] }),
        });
        expect(r.status, ssrfBypass).toBe(400);
      }

      // 2. decidirBandeja: origen "móvil" (con tilde), "pwa", "mobile", "ios" NO evaden flujo móvil
      for (const origenMovil of ["móvil", "MÓVIL", "pwa", "mobile", "ios", "android", "remoto"]) {
        expect(
          (await peticionCruda({
            puerto: wsEsc.puerto,
            metodo: "POST",
            ruta: "/portal/bandeja/aviso-origen-rt/decidir",
            cabeceras: jsonHeaders,
            cuerpo: JSON.stringify({ accion: "permitir-siempre", origen: origenMovil }),
          })).status,
          `permitir-siempre:${origenMovil}`,
        ).toBe(403);
        expect(
          (await peticionCruda({
            puerto: wsEsc.puerto,
            metodo: "POST",
            ruta: "/portal/bandeja/aviso-origen-rt/decidir",
            cabeceras: jsonHeaders,
            cuerpo: JSON.stringify({ accion: "permitir-una-vez", origen: origenMovil }),
          })).status,
          `sin-token:${origenMovil}`,
        ).toBe(401);
      }

      // 3. Tienda: rug-pull revoca autorizado/probadoEnMemoria en estado real, NaN activo no permite bypass 150k, y clonación profunda
      const rRug = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/tienda/ext-rugpull/autorizar",
        cabeceras: jsonHeaders,
        cuerpo: "{}",
      });
      expect(rRug.status).toBe(422);
      const rTiendaDespues = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/tienda", cabeceras: auth });
      const tiendaJson = JSON.parse(rTiendaDespues.body) as { articulos: ArticuloTiendaPortal[] };
      const rugDespues = tiendaJson.articulos.find((a) => a.id === "ext-rugpull")!;
      expect(rugDespues.autorizado).toBe(false);
      expect(rugDespues.probadoEnMemoria).toBe(false);

      // NaN activo no permite aprobar paquete 200k (409) ni paquete 1k mientras el activo esté corrupto (422)
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/tienda/ext-200k/probar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        })).status,
      ).toBe(409);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/tienda/ext-ok-con-nan/probar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        })).status,
      ).toBe(422);

      // Inmutabilidad ante mutación externa del objeto de entrada o salida de `obtenerTienda()` y `obtenerEstado()`
      const entradaMutable: ArticuloTiendaPortal = { ...artOk, permisos: [...artOk.permisos] };
      const gestorInmut = new GestorPortalUniversal({ tiendaInicial: [entradaMutable] });
      (entradaMutable as { autorizado: boolean }).autorizado = true;
      (entradaMutable.permisos as string[]).push("shell-sin-aislar");
      const snap1 = gestorInmut.obtenerTienda();
      expect(snap1.articulos[0]!.autorizado).toBe(false);
      expect(snap1.articulos[0]!.permisos).not.toContain("shell-sin-aislar");
      (snap1.articulos[0] as { autorizado: boolean }).autorizado = true;
      (snap1.articulos[0]!.permisos as string[]).push("shell-sin-aislar");
      const snap2 = gestorInmut.obtenerTienda();
      const estSnap = await gestorInmut.obtenerEstado();
      expect(snap2.articulos[0]!.autorizado).toBe(false);
      expect(snap2.articulos[0]!.permisos).not.toContain("shell-sin-aislar");
      expect(estSnap.tienda[0]!.autorizado).toBe(false);
      expect(estSnap.tienda[0]!.permisos).not.toContain("shell-sin-aislar");

      // 4. Deep Research: advertenciaAntiInyeccion y resumenEjecutivo redactados, PROBADO con verificada=false degradado a HIPÓTESIS, SHA-256 cubre todos los campos
      const rInvHook = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/investigar",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({ tema: "Verificar integridad epistémica", profundidad: "normal" }),
      });
      expect(rInvHook.status).toBe(201);
      expect(rInvHook.body).not.toContain("CANARIO_RES_111");
      expect(rInvHook.body).not.toContain("CANARIO_ADV_222");
      const invObj = (JSON.parse(rInvHook.body) as {
        informe: {
          id: string;
          proyectoId: string;
          tema: string;
          profundidad: string;
          resumenEjecutivo: string;
          hallazgos: { etiqueta: string; cita: { verificada: boolean } }[];
          advertenciaAntiInyeccion: string;
          generadoEn: string;
          selloSha256: string;
        };
      }).informe;
      expect(invObj.hallazgos[0]!.cita.verificada).toBe(false);
      expect(invObj.hallazgos[0]!.etiqueta).toBe("HIPÓTESIS");
      const { createHash } = await import("node:crypto");
      const hashEsperado = createHash("sha256")
        .update(
          JSON.stringify({
            id: invObj.id,
            proyectoId: invObj.proyectoId,
            tema: invObj.tema,
            profundidad: invObj.profundidad,
            resumenEjecutivo: invObj.resumenEjecutivo,
            hallazgos: invObj.hallazgos,
            advertenciaAntiInyeccion: invObj.advertenciaAntiInyeccion,
            generadoEn: invObj.generadoEn,
          }),
          "utf8",
        )
        .digest("hex");
      expect(invObj.selloSha256).toBe(hashEsperado);

      // 6. obtenerEquipoYFaro: redacta secretos en obtenerNodosFaro y sobrevive fail-safe si el hook lanza error con secreto
      const rEqRed = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/equipo", cabeceras: auth });
      expect(rEqRed.status).toBe(200);
      expect(rEqRed.body).not.toContain("CANARIO_FARO_ID_777");

      lanzarNodosFaro = true;
      const rEqErr = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/equipo", cabeceras: auth });
      expect(rEqErr.status).toBe(200);
      expect(rEqErr.body).not.toContain("CANARIO_FARO_ERR_999");
      expect(JSON.parse(rEqErr.body).faro.nodosConectados[0].estado).toBe("cuarentena");
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 45_000);

  it("Doble E2E real Chrome Headless: Escritorio 1440×900 (Ctrl+K, pieles, sub-vistas, SW sin caché API) + Móvil PWA 390×844 (0 overflow horizontal) + ambas capturas PNG", async () => {
    const servidor = await ServidorEsme.crear({
      datos: dirDatos,
      fabrica: fabricaPorDefecto({ falso: true }),
      modeloPorDefecto: "falso",
    });
    const wsEsc = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto: 0,
      escribirFicha: false,
      organismo: { datos: dirDatos },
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
            keyboard: { down: (k: string) => Promise<void>; up: (k: string) => Promise<void>; press: (k: string) => Promise<void> };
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
        // --- E2E 1: ESCRITORIO 1440×900 ---
        const pageDesk = await browser.newPage();
        await pageDesk.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await pageDesk.setExtraHTTPHeaders({ Authorization: `Bearer ${wsEsc.ficha}` });

        const erroresDesk: string[] = [];
        const pageErrDesk: string[] = [];
        const extDesk: string[] = [];
        pageDesk.on("console", (msg: unknown) => {
          const m = msg as { type(): string; text(): string };
          if (m.type() === "error" || m.type() === "warning") erroresDesk.push(`${m.type()}: ${m.text()}`);
        });
        pageDesk.on("pageerror", (err: unknown) => pageErrDesk.push(String(err)));
        pageDesk.on("request", (req: unknown) => {
          const u = (req as { url(): string }).url();
          if (!u.startsWith(`http://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith(`ws://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith("data:")) {
            extDesk.push(u);
          }
        });

        await pageDesk.goto(`http://127.0.0.1:${wsEsc.puerto}/`, { waitUntil: "networkidle0" });
        await pageDesk.waitForFunction(
          () =>
            document.querySelectorAll(".burbuja").length >= 3 &&
            document.querySelectorAll("#sup-contenido .tarjeta").length >= 2 &&
            document.documentElement.dataset.piel === "grafito-sereno",
          { timeout: 10_000 },
        );

        const metDesk = await pageDesk.evaluate(() => ({
          animaciones: document.getAnimations().length,
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          navItems: document.querySelectorAll(".nav .nav-item").length,
          pielBtns: document.querySelectorAll("[data-piel-btn]").length,
          manifestHref: document.querySelector('link[rel="manifest"]')?.getAttribute("href") ?? "",
        }));
        expect(metDesk.animaciones).toBe(0);
        expect(metDesk.overflowX).toBeLessThanOrEqual(0);
        expect(metDesk.navItems).toBe(5);
        expect(metDesk.pielBtns).toBe(3);
        expect(metDesk.manifestHref).toBe("/manifest.webmanifest");

        // Captura obligatoria de escritorio 1440×900 (Portal v2 limpio)
        const rutaV2 = process.env.ESME_PORTAL_V2_SCREENSHOT || RUTA_CAPTURA_V2;
        await pageDesk.screenshot({ path: rutaV2, fullPage: true });
        expect((await stat(rutaV2)).size).toBeGreaterThan(10_000);
        expect([...(await readFile(rutaV2)).subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

        // Paleta Ctrl+K estilo Raycast: abrir con teclado, filtrar "Papel" y ejecutar con Enter
        await pageDesk.keyboard.down("Control");
        await pageDesk.keyboard.press("KeyK");
        await pageDesk.keyboard.up("Control");
        await pageDesk.waitForFunction(() => document.getElementById("paleta-overlay")?.dataset.abierta === "true", { timeout: 5_000 });
        await pageDesk.type("#paleta-input", "Papel");
        await pageDesk.keyboard.press("Enter");
        await pageDesk.waitForFunction(
          () =>
            document.documentElement.dataset.piel === "papel-tinta" &&
            document.getElementById("paleta-overlay")?.dataset.abierta === "false",
          { timeout: 5_000 },
        );

        // Cambiar a piel Nyx Profundo en 1 clic y volver a Grafito Sereno para comprobar reactividad sin animaciones
        await pageDesk.click("#piel-nyx-profundo");
        await pageDesk.waitForFunction(() => document.documentElement.dataset.piel === "nyx-profundo", { timeout: 5_000 });
        await pageDesk.click("#piel-grafito-sereno");
        await pageDesk.waitForFunction(() => document.documentElement.dataset.piel === "grafito-sereno", { timeout: 5_000 });

        // Sub-vista Tienda (Install ≠ Authorize): Probar en memoria habilita Autorizar
        await pageDesk.click("#sub-tienda");
        await pageDesk.waitForFunction(
          () =>
            document.getElementById("vista-tienda")?.dataset.visible === "true" &&
            (document.querySelector('button[data-tienda-autorizar="plugin-lector-pdf-local"]') as HTMLButtonElement | null)?.disabled === true,
          { timeout: 5_000 },
        );
        await pageDesk.click('button[data-tienda-probar="plugin-lector-pdf-local"]');
        await pageDesk.waitForFunction(
          () => (document.querySelector('button[data-tienda-autorizar="plugin-lector-pdf-local"]') as HTMLButtonElement | null)?.disabled === false,
          { timeout: 5_000 },
        );
        await pageDesk.click('button[data-tienda-autorizar="plugin-lector-pdf-local"]');
        await pageDesk.waitForFunction(
          () => (document.querySelector('button[data-tienda-autorizar="plugin-lector-pdf-local"]')?.textContent ?? "").includes("Autorizado"),
          { timeout: 5_000 },
        );

        // Sub-vista Equipo & Faro 24/7
        await pageDesk.click("#sub-equipo");
        await pageDesk.waitForFunction(
          () =>
            document.getElementById("vista-equipo")?.dataset.visible === "true" &&
            (document.getElementById("panel-equipo")?.textContent ?? "").includes("nodo-133-faro") &&
            (document.getElementById("panel-equipo")?.textContent ?? "").includes("35%"),
          { timeout: 5_000 },
        );

        // Sub-vista Deep Research con payload XSS -> 0 ejecución y etiquetas epistémicas visibles
        await pageDesk.click("#sub-investigar");
        await pageDesk.waitForFunction(() => document.getElementById("vista-investigar")?.dataset.visible === "true", { timeout: 5_000 });
        await pageDesk.type("#inv-tema", '<img src=x onerror="window.__xssInv=1"> Auditoría MCP');
        await pageDesk.click("#btn-lanzar-inv");
        await pageDesk.waitForFunction(
          () => document.querySelectorAll("#lista-investigaciones .tarjeta").length >= 2,
          { timeout: 5_000 },
        );
        const xssInv = await pageDesk.evaluate(() => Boolean((window as unknown as { __xssInv?: number }).__xssInv));
        expect(xssInv).toBe(false);

        // Verifica que CacheStorage del Service Worker NO contiene ninguna URL `/portal/*` ni `/organismo/*`
        const urlsEnCache = await pageDesk.evaluate(async () => {
          if (!("caches" in window)) return [] as string[];
          const keys = await caches.keys();
          const out: string[] = [];
          for (const k of keys) {
            const c = await caches.open(k);
            const reqs = await c.keys();
            for (const r of reqs) out.push(r.url);
          }
          return out;
        });
        expect(urlsEnCache.some((u) => /\/(?:portal\/|organismo)/i.test(u))).toBe(false);
        expect(await pageDesk.evaluate(() => document.getAnimations().length)).toBe(0);
        expect(erroresDesk).toEqual([]);
        expect(pageErrDesk).toEqual([]);
        expect(extDesk).toEqual([]);
        await pageDesk.close();

        // --- E2E 2: MÓVIL PWA 390×844 ---
        const pageMob = await browser.newPage();
        await pageMob.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
        await pageMob.setExtraHTTPHeaders({ Authorization: `Bearer ${wsEsc.ficha}` });

        const erroresMob: string[] = [];
        const pageErrMob: string[] = [];
        const extMob: string[] = [];
        pageMob.on("console", (msg: unknown) => {
          const m = msg as { type(): string; text(): string };
          if (m.type() === "error" || m.type() === "warning") erroresMob.push(`${m.type()}: ${m.text()}`);
        });
        pageMob.on("pageerror", (err: unknown) => pageErrMob.push(String(err)));
        pageMob.on("request", (req: unknown) => {
          const u = (req as { url(): string }).url();
          if (!u.startsWith(`http://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith(`ws://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith("data:")) {
            extMob.push(u);
          }
        });

        await pageMob.goto(`http://127.0.0.1:${wsEsc.puerto}/portal`, { waitUntil: "networkidle0" });
        await pageMob.waitForFunction(() => document.querySelectorAll(".burbuja").length >= 3, { timeout: 10_000 });

        const metMob = await pageMob.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          animaciones: document.getAnimations().length,
          btnMovilVisible: getComputedStyle(document.getElementById("btn-menu-movil")!).display !== "none",
          tabsMovilVisible: getComputedStyle(document.querySelector(".movil-tabs")!).display !== "none",
        }));
        expect(metMob.scrollWidth).toBeLessThanOrEqual(metMob.clientWidth);
        expect(metMob.animaciones).toBe(0);
        expect(metMob.btnMovilVisible).toBe(true);
        expect(metMob.tabsMovilVisible).toBe(true);

        // Captura obligatoria de móvil PWA 390×844
        const rutaMovil = process.env.ESME_PORTAL_MOVIL_SCREENSHOT || RUTA_CAPTURA_MOVIL;
        await pageMob.screenshot({ path: rutaMovil, fullPage: true });
        expect((await stat(rutaMovil)).size).toBeGreaterThan(10_000);
        expect([...(await readFile(rutaMovil)).subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

        // Navegación móvil en pestañas y menú adaptable manteniendo 0 overflow horizontal
        for (const vista of ["bandeja", "tienda", "investigar"]) {
          await pageMob.click(`.movil-tab[data-vista="${vista}"]`);
          await pageMob.waitForFunction(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
            { timeout: 5_000 },
          );
        }
        await pageMob.click("#btn-menu-movil");
        await pageMob.waitForFunction(
          () =>
            document.getElementById("rail-nav")?.dataset.abierto === "true" &&
            document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          { timeout: 5_000 },
        );

        expect(await pageMob.evaluate(() => document.getAnimations().length)).toBe(0);
        expect(erroresMob).toEqual([]);
        expect(pageErrMob).toEqual([]);
        expect(extMob).toEqual([]);
        await pageMob.close();
      } finally {
        await browser.close();
      }
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 60_000);
});
