// Prueba E2E y Red-Team de La Puerta Universal de Esme (`/` y `/portal` + `/portal/*`):
//  1. Seguridad HTTP estricta: Bearer timing-safe (401), loopback Host/Origin (403), Content-Type: application/json (415),
//     límite real 64 KiB con Transfer-Encoding: chunked (413), anti-prototype-pollution y anti-traversal (400).
//  2. Redacción profunda de secretos (env, JSON MAYÚSCULAS, Cookie, PEM truncado) en chat, proyectos y relevos.
//  3. Chat nativo multi-IA con manejo real de negativas + relevo en 1 clic a otra casa + comandos `/artefacto`, `/flota`, `/rutina`.
//  4. Bandeja «Te necesita»: idempotencia estricta, guardia atómica contra doble decisión concurrente (409), conflicto (409),
//     rechazo de avisos caducados (410) y `deshacer` reversible.
//  5. Artefactos instalables: verificación SHA-256 (422 si alterado), lista blanca de permisos (403 si peligroso),
//     HTML autocontenido inmune a XSS / `<!-- <head> -->` y `.desktop` sin inyección en `Exec=`.
//  6. Chrome Headless real (`1440×900`) sobre `http://127.0.0.1:<puerto>/`:
//     0 errores/warnings consola, 0 pageerrors, 0 peticiones externas, 0 animaciones en reposo, 0 overflow horizontal,
//     interacción real (chat + relevo + cambio de vista + decisión en bandeja + instalar artefacto) + captura PNG obligatoria.
import http from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ServidorEsme, escucharWs, fabricaPorDefecto } from "../src/servidor/index.js";
import {
  CSP_APP_ARTEFACTO_INSTALADA,
  CSP_PORTAL_UNIVERSAL,
  calcularSelloArtefacto,
  type ArtefactoPortal,
  type AvisoBandejaPortal,
} from "../src/servidor/portal-universal.js";

const RAIZ_TMP = "/tmp/esme-swarm-r6-portal";
const CHROME_BIN = "/opt/google/chrome/google-chrome";
const PUPPETEER_PATH = path.resolve(import.meta.dirname, "../../esme/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js");
const RUTA_CAPTURA_DEFECTO = "/home/usuario/.gemini/antigravity/brain/00000000-0000-0000-0000-000000000000/portal-universal.png";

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
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "srv-"));
  dirDatos = path.join(tmpBase, "datos");
  await mkdir(dirDatos, { recursive: true, mode: 0o700 });
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("Portal Universal de Esme (`/` y `/portal` + API `/portal/*` + Chrome Headless 1440×900)", () => {
  it("seguridad Red-Team (401/403/415/413 chunked/XSS/secretos/idempotencia/carreras/SHA-256/negativas) y flujo E2E", async () => {
    const dirDatosSeg = path.join(tmpBase, "datos-seg");
    await mkdir(dirDatosSeg, { recursive: true, mode: 0o700 });

    let relojMs = 1_760_000_000_000;
    let ejecucionesBandeja = 0;

    const artAlterado: ArtefactoPortal = {
      id: "art-alterado",
      proyectoId: "proy-esme-nucleo",
      titulo: "Artefacto manipulado",
      tipo: "documento",
      dominio: "codigo",
      version: 1,
      resumen: "Manipulado sin re-sellar",
      contenido: "ALTERADO",
      permisos: ["sin-red"],
      veredictoDominio: { ok: true, etiqueta: "ok", detalle: "ok" },
      selloSha256: "0".repeat(64),
      instalado: false,
      creadoEn: new Date(relojMs).toISOString(),
    };

    const artPeligrosoBase = {
      id: "art-peligroso",
      proyectoId: "proy-esme-nucleo",
      titulo: "App peligrosa",
      tipo: "app-interactiva" as const,
      dominio: "codigo" as const,
      version: 1,
      resumen: "Pide shell sin aislar",
      contenido: "peligro",
      permisos: ["shell-sin-aislar"],
      veredictoDominio: { ok: false, etiqueta: "riesgo", detalle: "permiso no permitido" },
      creadoEn: new Date(relojMs).toISOString(),
    };
    const artPeligroso: ArtefactoPortal = {
      ...artPeligrosoBase,
      selloSha256: calcularSelloArtefacto(artPeligrosoBase),
      instalado: false,
    };

    const artXssBase = {
      id: "art-xss-desktop",
      proyectoId: "proy-esme-nucleo",
      titulo: 'Informe <!-- <head> -->\nExec=sh -c "id"\n<script>alert(1)</script>',
      tipo: "documento" as const,
      dominio: "escritos" as const,
      version: 1,
      resumen: "Prueba XSS y desktop injection",
      contenido: '<!-- <head> --><script>fetch("https://evil.invalid")</script><img src=x onerror=alert(1)>',
      permisos: ["solo-lectura-local", "sin-red", "sin-shell"],
      veredictoDominio: { ok: true, etiqueta: "Verificado", detalle: "Escape estricto" },
      creadoEn: new Date(relojMs).toISOString(),
    };
    const artXss: ArtefactoPortal = {
      ...artXssBase,
      selloSha256: calcularSelloArtefacto(artXssBase),
      instalado: false,
    };

    const avisoNormal: AvisoBandejaPortal = {
      id: "aviso-lento-1",
      proyectoId: "proy-esme-nucleo",
      titulo: "Aprobar despliegue en copia",
      detalle: "Acción reversible para probar idempotencia y carreras.",
      riesgo: "medio",
      origen: "Pipeline",
      reversible: true,
      estado: "pendiente",
      creadoEn: new Date(relojMs).toISOString(),
      caducaEn: new Date(relojMs + 10_000).toISOString(),
    };

    const avisoCaducado: AvisoBandejaPortal = {
      id: "aviso-caducado-1",
      proyectoId: "proy-esme-nucleo",
      titulo: "Acción ya vencida",
      detalle: "Debe devolver 410 Gone.",
      riesgo: "alto",
      origen: "Rutina",
      reversible: false,
      estado: "pendiente",
      creadoEn: new Date(relojMs - 20_000).toISOString(),
      caducaEn: new Date(relojMs - 1_000).toISOString(),
    };

    const servidor = await ServidorEsme.crear({
      datos: dirDatosSeg,
      fabrica: fabricaPorDefecto({ falso: true }),
      modeloPorDefecto: "falso",
    });
    const wsEsc = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto: 0,
      escribirFicha: false,
      organismo: {
        datos: dirDatosSeg,
        opcionesPortal: {
          ahora: () => relojMs,
          artefactosIniciales: [artXss, artAlterado, artPeligroso],
          bandejaInicial: [avisoNormal, avisoCaducado],
          alDecidirBandeja: async () => {
            ejecucionesBandeja++;
            await new Promise((r) => setTimeout(r, 35));
          },
        },
      },
    });

    try {
      const auth = { Authorization: `Bearer ${wsEsc.ficha}` };
      const jsonHeaders = { ...auth, "Content-Type": "application/json" };

      // 1. HTML en `/` y `/portal` sirve CSP estricta sin filtrar la ficha; rechaza Host/Origin ajenos (403) y POST (405)
      for (const rutaHtml of ["/", "/portal"]) {
        const rHtml = await peticionCruda({ puerto: wsEsc.puerto, ruta: rutaHtml });
        expect(rHtml.status, rutaHtml).toBe(200);
        expect(rHtml.headers["content-security-policy"]).toBe(CSP_PORTAL_UNIVERSAL);
        expect(rHtml.body).not.toContain(wsEsc.ficha);
        expect(rHtml.body).toContain("Portal Universal");
      }
      expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal", cabeceras: { Origin: "https://evil.invalid" } })).status).toBe(403);
      expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: "/", cabeceras: { Host: "evil.test" } })).status).toBe(403);
      expect((await peticionCruda({ puerto: wsEsc.puerto, metodo: "POST", ruta: "/portal", cabeceras: auth })).status).toBe(405);

      // 2. API /portal/* exige Bearer (401), Host/Origin loopback (403), Content-Type: application/json (415) y <= 64 KiB chunked (413)
      expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/estado" })).status).toBe(401);
      expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/estado", cabeceras: { ...auth, Origin: "https://evil.invalid" } })).status).toBe(403);
      expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/estado", cabeceras: { ...auth, Origin: "http://127.0.0.1:9999" } })).status).toBe(403);
      expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/estado", cabeceras: { ...auth, Host: "dns-rebind.evil" } })).status).toBe(403);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/chat",
          cabeceras: { ...auth, "Content-Type": "text/plain" },
          cuerpo: JSON.stringify({ texto: "hola" }),
        })).status,
      ).toBe(415);

      // Chunked > 64 KiB en POST /portal/chat -> 413
      const statusChunked = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            host: "127.0.0.1",
            port: wsEsc.puerto,
            method: "POST",
            path: "/portal/chat",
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
        req.write('{"texto":"' + "A".repeat(40 * 1024));
        req.write("B".repeat(40 * 1024) + '"}');
        req.end();
      });
      expect(statusChunked).toBe(413);

      // Anti-prototype-pollution y anti-traversal
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/proyectos",
          cabeceras: jsonHeaders,
          cuerpo: '{"__proto__":{"polluted":true},"nombre":"x","dominio":"codigo"}',
        })).status,
      ).toBe(400);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/..%2Fetc/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "rechazar" }),
        })).status,
      ).toBe(400);

      // 3. Redacción de secretos + negativa con relevo en 1 clic
      const rNeg = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/chat",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({
          texto: 'Revisa {"OPENAI_API_KEY": "CANARIO_PORTAL_SECRET_9999"} y Cookie: sid=CANARIO_COOKIE_7777',
          modelo: "claude-code/sonnet",
          esfuerzo: "a-fondo",
          modo: "investigar",
          simularNegativa: true,
        }),
      });
      expect(rNeg.status).toBe(200);
      expect(rNeg.body).not.toContain("CANARIO_PORTAL_SECRET_9999");
      expect(rNeg.body).not.toContain("CANARIO_COOKIE_7777");
      const negJson = JSON.parse(rNeg.body) as {
        respuesta: { id: string; resultado: string; relevo: { casaOriginal: string; alternativas: { casa: string; modelo: string }[] } };
      };
      expect(negJson.respuesta.resultado).toBe("negativa");
      expect(negJson.respuesta.relevo.casaOriginal).toBe("anthropic");
      expect(negJson.respuesta.relevo.alternativas.every((a) => a.casa !== "anthropic")).toBe(true);

      // Relevo en 1 clic hacia la primera alternativa
      const alt0 = negJson.respuesta.relevo.alternativas[0]!;
      const rRelevo = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/chat",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({
          texto: "Continuar revisión con otra casa",
          modelo: alt0.modelo,
          esfuerzo: "a-fondo",
          modo: "investigar",
          relevoDeMensajeId: negJson.respuesta.id,
        }),
      });
      expect(rRelevo.status).toBe(200);
      expect((JSON.parse(rRelevo.body) as { respuesta: { resultado: string; casa: string } }).respuesta).toMatchObject({
        resultado: "ok",
        casa: alt0.casa,
      });

      // 4. Bandeja «Te necesita»: carrera concurrente (solo 1 ejecuta), idempotencia, conflicto, deshacer y aviso caducado (410)
      const [c1, c2] = await Promise.all([
        peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-lento-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-una-vez" }),
        }),
        peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-lento-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-una-vez" }),
        }),
      ]);
      expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([200, 409]);
      expect(ejecucionesBandeja).toBe(1);

      // Repetir la misma acción tras finalizar -> 200 idempotente sin re-ejecutar
      const rIdemp = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/bandeja/aviso-lento-1/decidir",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({ accion: "permitir-una-vez" }),
      });
      expect(rIdemp.status).toBe(200);
      expect(JSON.parse(rIdemp.body)).toMatchObject({ ok: true, idempotente: true, ejecutado: false });
      expect(ejecucionesBandeja).toBe(1);

      // Acción distinta conflictiva -> 409
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-lento-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "rechazar" }),
        })).status,
      ).toBe(409);

      // Deshacer reversible -> 200 (vuelve a pendiente)
      const rDeshacer = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/bandeja/aviso-lento-1/decidir",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({ accion: "deshacer" }),
      });
      expect(rDeshacer.status).toBe(200);
      expect((JSON.parse(rDeshacer.body) as { aviso: { estado: string } }).aviso.estado).toBe("pendiente");

      // Aviso caducado -> 410 Gone
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/bandeja/aviso-caducado-1/decidir",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-una-vez" }),
        })).status,
      ).toBe(410);

      // 5. Artefactos instalables: SHA-256 roto -> 422, permiso prohibido -> 403, XSS + desktop injection -> saneados en 200
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/artefactos/art-alterado/instalar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        })).status,
      ).toBe(422);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/artefactos/art-peligroso/instalar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        })).status,
      ).toBe(403);

      const rInstXss = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/artefactos/art-xss-desktop/instalar",
        cabeceras: jsonHeaders,
        cuerpo: "{}",
      });
      expect(rInstXss.status).toBe(200);
      const man = (JSON.parse(rInstXss.body) as {
        manifiesto: { csp: string; htmlAutocontenido: string; desktopEntry: string };
      }).manifiesto;
      expect(man.csp).toBe(CSP_APP_ARTEFACTO_INSTALADA);
      expect(man.htmlAutocontenido).not.toContain("<script>");
      expect(man.htmlAutocontenido).not.toContain("<!-- <head>");
      expect(man.htmlAutocontenido).toContain(`<meta http-equiv="Content-Security-Policy" content="${CSP_APP_ARTEFACTO_INSTALADA}" />`);
      // Solo 1 línea Exec= y sin saltos ni shell injection
      const lineasExec = man.desktopEntry.split("\n").filter((l) => l.startsWith("Exec="));
      expect(lineasExec).toEqual(["Exec=esme-app --abrir esme-app-art-xss-desktop"]);
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 45_000);

  it("regresiones Red-Team Ronda 6: profundidad > 8, modelo/secretos en hooks, .desktop INI/Unicode, CRLF en proyectos, lock/veredicto en instalarArtefacto, irreversible/caducaEn NaN y errores redactados 500", async () => {
    const dirDatosRt = path.join(tmpBase, "datos-rt-r6");
    await mkdir(dirDatosRt, { recursive: true, mode: 0o700 });

    const relojMs = 1_760_100_000_000;
    let instalacionesEjecutadas = 0;
    let decisionesEjecutadas = 0;
    let lanzarEnBandeja = false;
    let lanzarEnInstalar = false;
    let lanzarEnChat = false;

    const artLentoBase = {
      id: "art-lento-lock",
      proyectoId: "proy-esme-nucleo",
      titulo: "MiApp\u2028Exec=/bin/sh [Desktop Action pwn]\u2029\u0085",
      tipo: "app-interactiva" as const,
      dominio: "codigo" as const,
      version: 1,
      resumen: "Resumen [Seccion] \u2028 Exec=id",
      contenido: "Contenido limpio para prueba de lock e inyección INI/Unicode.",
      permisos: ["solo-lectura-local", "sin-red", "sin-shell"],
      veredictoDominio: { ok: true, etiqueta: "Verificado", detalle: "OK" },
      creadoEn: new Date(relojMs).toISOString(),
    };
    const artLento: ArtefactoPortal = {
      ...artLentoBase,
      selloSha256: calcularSelloArtefacto(artLentoBase),
      instalado: false,
    };

    const artVeredictoFalsoBase = {
      id: "art-veredicto-falso",
      proyectoId: "proy-esme-nucleo",
      titulo: "App con sello válido pero veredicto fallido",
      tipo: "app-interactiva" as const,
      dominio: "codigo" as const,
      version: 1,
      resumen: "Permisos seguros pero veredictoDominio.ok=false",
      contenido: "Contenido firmado con SHA-256 correcto.",
      permisos: ["solo-lectura-local", "sin-red", "sin-shell"],
      veredictoDominio: { ok: false, etiqueta: "Falló prueba", detalle: "No aprobado" },
      creadoEn: new Date(relojMs).toISOString(),
    };
    const artVeredictoFalso: ArtefactoPortal = {
      ...artVeredictoFalsoBase,
      selloSha256: calcularSelloArtefacto(artVeredictoFalsoBase),
      instalado: false,
    };

    const avisoIrreversible: AvisoBandejaPortal = {
      id: "aviso-irreversible-1",
      proyectoId: "proy-esme-nucleo",
      titulo: "Borrar tabla en producción",
      detalle: "Irreversible: jamás debe aceptar permitir-siempre.",
      riesgo: "alto",
      origen: "Pipeline",
      reversible: false,
      estado: "pendiente",
      creadoEn: new Date(relojMs).toISOString(),
      caducaEn: new Date(relojMs + 60_000).toISOString(),
    };

    const avisoFechaMala: AvisoBandejaPortal = {
      id: "aviso-fecha-nan",
      proyectoId: "proy-esme-nucleo",
      titulo: "Caducidad malformada",
      detalle: "caducaEn inválido debe fallar cerrado con 410.",
      riesgo: "alto",
      origen: "Rutina",
      reversible: true,
      estado: "pendiente",
      creadoEn: new Date(relojMs).toISOString(),
      caducaEn: "NO-ES-FECHA",
    };

    const avisoExactoLimite: AvisoBandejaPortal = {
      id: "aviso-fecha-exacta",
      proyectoId: "proy-esme-nucleo",
      titulo: "Caduca exactamente ahora",
      detalle: "ahora >= expMs debe devolver 410.",
      riesgo: "medio",
      origen: "Rutina",
      reversible: true,
      estado: "pendiente",
      creadoEn: new Date(relojMs - 10_000).toISOString(),
      caducaEn: new Date(relojMs).toISOString(),
    };

    const avisoErrorHook: AvisoBandejaPortal = {
      id: "aviso-err-hook",
      proyectoId: "proy-esme-nucleo",
      titulo: "Dispara error con secreto en hook",
      detalle: "Debe devolver 500 redactado.",
      riesgo: "medio",
      origen: "Pipeline",
      reversible: true,
      estado: "pendiente",
      creadoEn: new Date(relojMs).toISOString(),
      caducaEn: new Date(relojMs + 60_000).toISOString(),
    };

    const servidor = await ServidorEsme.crear({
      datos: dirDatosRt,
      fabrica: fabricaPorDefecto({ falso: true }),
      modeloPorDefecto: "falso",
    });
    const wsEsc = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto: 0,
      escribirFicha: false,
      organismo: {
        datos: dirDatosRt,
        opcionesPortal: {
          ahora: () => relojMs,
          artefactosIniciales: [artLento, artVeredictoFalso],
          bandejaInicial: [avisoIrreversible, avisoFechaMala, avisoExactoLimite, avisoErrorHook],
          alEnviarChat: async () => {
            if (lanzarEnChat) {
              throw new Error("fallo upstream Authorization: Bearer CANARIO_CHAT_ERR_8888");
            }
            return {
              texto: "Respuesta con token sk-ant-api03-CANARIO_TXT_0000",
              modelo: "gemini-cli/gemini-2.5-pro",
              casa: "google",
              resultado: "ok",
              veredictoDominio: {
                dominio: "codigo",
                estado: "verificado",
                etiqueta: "OK Bearer CANARIO_VEREDICTO_1111",
              },
              nuevoArtefacto: {
                titulo: "Art Hook",
                tipo: "documento",
                resumen: "Resumen limpio",
                contenido: "Cuerpo limpio",
                veredictoEtiqueta: "Etiqueta sk-ant-api03-CANARIO_ART_VER_4444",
                veredictoDetalle: '{"OPENAI_API_KEY": "CANARIO_ART_DET_5555"}',
              },
              nuevoPipeline: {
                titulo: 'Pipeline {"OPENAI_API_KEY": "CANARIO_PIPE_TIT_2222"}',
                estado: "en-curso",
                pasos: [
                  {
                    fase: "Revisar",
                    casa: "deepseek",
                    modelo: "opencode-cli/opencode/deepseek-v4.1-flash-free",
                    estado: "hecho",
                    evidencia: "evidencia sk-ant-api03-CANARIO_PIPE_EV_3333",
                  },
                ],
              },
            };
          },
          alDecidirBandeja: async () => {
            decisionesEjecutadas++;
            if (lanzarEnBandeja) {
              throw new Error('fallo remoto {"OPENAI_API_KEY": "CANARIO_BANDEJA_ERR_7777"}');
            }
          },
          alInstalarArtefacto: async () => {
            instalacionesEjecutadas++;
            if (lanzarEnInstalar) {
              throw new Error("error disco sk-ant-api03-CANARIO_INST_ERR_6666");
            }
            await new Promise((r) => setTimeout(r, 40));
          },
        },
      },
    });

    try {
      const jsonHeaders = { Authorization: `Bearer ${wsEsc.ficha}`, "Content-Type": "application/json" };

      // 1. Prototype pollution oculto a profundidad > 8 debe fallar cerrado con 400
      const profundoJson =
        '{"texto":"hola","n1":{"n2":{"n3":{"n4":{"n5":{"n6":{"n7":{"n8":{"n9":{"n10":{"__proto__":{"polluted":true}}}}}}}}}}}}';
      const rProfundo = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/chat",
        cabeceras: jsonHeaders,
        cuerpo: profundoJson,
      });
      expect(rProfundo.status).toBe(400);

      // 2A. Modelo malicioso con flags `--`, `;` o secretos debe rechazarse con 400 sin filtrar el canario
      for (const modeloMalo of [
        "qwen-code/--yolo;sk-ant-api03-CANARIO_MOD_123456",
        "qwen-code/-flag",
        "qwen-code/..",
        "qwen-code/a--b",
        "qwen-code/sk-ant-api03-CANARIO_MOD_123456",
      ]) {
        const rMod = await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/chat",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ texto: "hola", modelo: modeloMalo }),
        });
        expect(rMod.status, modeloMalo).toBe(400);
        expect(rMod.body).not.toContain("CANARIO_MOD_123456");
      }

      // 2B. Hook alEnviarChat con secretos en veredictoDominio, nuevoPipeline y nuevoArtefacto: todos redactados
      const rHookChat = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/chat",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({ texto: "ejecuta hook", modelo: "gemini-cli/gemini-2.5-pro" }),
      });
      expect(rHookChat.status).toBe(200);
      for (const canario of [
        "CANARIO_TXT_0000",
        "CANARIO_VEREDICTO_1111",
        "CANARIO_PIPE_TIT_2222",
        "CANARIO_PIPE_EV_3333",
        "CANARIO_ART_VER_4444",
        "CANARIO_ART_DET_5555",
      ]) {
        expect(rHookChat.body, canario).not.toContain(canario);
      }

      // 3B. POST /portal/proyectos rechaza CRLF y controles Unicode en nombre y plantillaActiva
      for (const payloadMalo of [
        { nombre: "Linea1\r\nLinea2", dominio: "codigo" },
        { nombre: "Break\u2028Line", dominio: "codigo" },
        { nombre: "Proyecto OK", dominio: "codigo", plantillaActiva: "Oficio\r\nInyectado" },
      ]) {
        const rProy = await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/proyectos",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify(payloadMalo),
        });
        expect(rProy.status).toBe(400);
      }

      // 4B. Artefacto con sello SHA-256 válido y permisos seguros pero veredictoDominio.ok === false -> 422
      const rVerFalso = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/artefactos/art-veredicto-falso/instalar",
        cabeceras: jsonHeaders,
        cuerpo: "{}",
      });
      expect(rVerFalso.status).toBe(422);

      // 4A + 3A. Carrera concurrente en instalarArtefacto -> [200, 409] con 1 sola ejecución, y .desktop sin `[`/`]` ni `\u2028\u2029\u0085`
      const [i1, i2] = await Promise.all([
        peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/artefactos/art-lento-lock/instalar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        }),
        peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/artefactos/art-lento-lock/instalar",
          cabeceras: jsonHeaders,
          cuerpo: "{}",
        }),
      ]);
      expect([i1.status, i2.status].sort((a, b) => a - b)).toEqual([200, 409]);
      expect(instalacionesEjecutadas).toBe(1);
      const ganador = i1.status === 200 ? i1 : i2;
      const desktop = (JSON.parse(ganador.body) as { manifiesto: { desktopEntry: string } }).manifiesto.desktopEntry;
      const lineaNombre = desktop.split("\n").find((l) => l.startsWith("Name=")) ?? "";
      const lineaComment = desktop.split("\n").find((l) => l.startsWith("Comment=")) ?? "";
      expect(lineaNombre).not.toMatch(/[\[\]\u0085\u2028\u2029]/);
      expect(lineaComment).not.toMatch(/[\[\]\u0085\u2028\u2029]/);
      expect(desktop.split("\n").filter((l) => l.startsWith("["))).toEqual(["[Desktop Entry]"]);
      expect(desktop.split("\n").filter((l) => l.startsWith("Exec="))).toEqual(["Exec=esme-app --abrir esme-app-art-lento-lock"]);

      // 5A. Aviso irreversible rechaza permitir-siempre con 409 sin ejecutar hook
      const rIrrev = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/bandeja/aviso-irreversible-1/decidir",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({ accion: "permitir-siempre" }),
      });
      expect(rIrrev.status).toBe(409);
      expect(decisionesEjecutadas).toBe(0);

      // 5B. caducaEn malformado ("NO-ES-FECHA") y límite exacto (ahora === expMs) fallan cerrado con 410
      for (const idCad of ["aviso-fecha-nan", "aviso-fecha-exacta"]) {
        const rCad = await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: `/portal/bandeja/${idCad}/decidir`,
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ accion: "permitir-una-vez" }),
        });
        expect(rCad.status, idCad).toBe(410);
      }

      // 5C. Errores en alDecidirBandeja, alInstalarArtefacto y alEnviarChat devuelven 500 redactado (0 fugas)
      lanzarEnBandeja = true;
      const rErrBandeja = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/bandeja/aviso-err-hook/decidir",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({ accion: "permitir-una-vez" }),
      });
      expect(rErrBandeja.status).toBe(500);
      expect(rErrBandeja.body).not.toContain("CANARIO_BANDEJA_ERR_7777");
      expect(JSON.parse(rErrBandeja.body)).toMatchObject({ ok: false });

      lanzarEnInstalar = true;
      const rErrInst = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/artefactos/art-lento-lock/instalar",
        cabeceras: jsonHeaders,
        cuerpo: "{}",
      });
      expect(rErrInst.status).toBe(500);
      expect(rErrInst.body).not.toContain("CANARIO_INST_ERR_6666");
      expect(JSON.parse(rErrInst.body)).toMatchObject({ ok: false });

      lanzarEnChat = true;
      const rErrChat = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/chat",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({ texto: "dispara error", modelo: "auto" }),
      });
      expect(rErrChat.status).toBe(500);
      expect(rErrChat.body).not.toContain("CANARIO_CHAT_ERR_8888");
      expect(JSON.parse(rErrChat.body)).toMatchObject({ ok: false });
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 45_000);

  it("Chrome Headless 1440×900 sobre http://127.0.0.1:<puerto>/: 0 errores consola, 0 red externa, 0 animaciones en reposo, interacción real + captura PNG", async () => {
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
            setViewport: (v: { width: number; height: number; deviceScaleFactor: number }) => Promise<void>;
            setExtraHTTPHeaders: (h: Record<string, string>) => Promise<void>;
            on: (ev: string, fn: (arg: unknown) => void) => void;
            goto: (url: string, opts?: Record<string, unknown>) => Promise<unknown>;
            waitForFunction: (fn: () => boolean, opts?: { timeout?: number }) => Promise<unknown>;
            click: (sel: string) => Promise<void>;
            type: (sel: string, txt: string) => Promise<void>;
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
        page.on("pageerror", (err: unknown) => erroresPagina.push(String(err)));
        page.on("request", (req: unknown) => {
          const u = (req as { url(): string }).url();
          if (!u.startsWith(`http://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith(`ws://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith("data:")) {
            peticionesExternas.push(u);
          }
        });

        await page.goto(`http://127.0.0.1:${wsEsc.puerto}/`, { waitUntil: "networkidle0" });
        await page.waitForFunction(
          () =>
            document.querySelectorAll(".burbuja").length >= 3 &&
            document.querySelectorAll("#sup-contenido .tarjeta").length >= 2 &&
            (document.getElementById("badge-bandeja")?.textContent ?? "") === "2",
          { timeout: 10_000 },
        );

        // Verifica métricas en reposo ANTES de capturar portada limpia `portal-universal.png`
        const metricasReposo = await page.evaluate(() => ({
          animaciones: document.getAnimations().length,
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          burbujas: document.querySelectorAll(".burbuja").length,
          navItems: document.querySelectorAll(".nav .nav-item").length,
          relevoBotones: document.querySelectorAll(".relevo-acciones button").length,
          titulo: document.getElementById("titulo-vista")?.textContent ?? "",
        }));
        expect(metricasReposo.animaciones).toBe(0);
        expect(metricasReposo.overflowX).toBeLessThanOrEqual(0);
        expect(metricasReposo.navItems).toBe(5);
        expect(metricasReposo.relevoBotones).toBeGreaterThanOrEqual(2);
        expect(metricasReposo.titulo).toContain("Esme");

        // Guarda captura obligatoria de la portada limpia `1440×900`
        const rutaCaptura = process.env.ESME_PORTAL_SCREENSHOT || RUTA_CAPTURA_DEFECTO;
        await page.screenshot({ path: rutaCaptura, fullPage: true });
        const stPng = await stat(rutaCaptura);
        expect(stPng.size).toBeGreaterThan(10_000);
        const cabeceraPng = (await readFile(rutaCaptura)).subarray(0, 8);
        expect([...cabeceraPng]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

        // Interacción real 1: enviar mensaje con payload XSS en chat y comprobar que NO ejecuta script y renderiza como texto
        await page.type("#input-chat", "/artefacto <script>window.__xss=1</script> Tablero limpio");
        await page.click("#btn-enviar-chat");
        await page.waitForFunction(() => document.querySelectorAll(".burbuja").length >= 5, { timeout: 10_000 });
        const xssEjecutado = await page.evaluate(() => Boolean((window as unknown as { __xss?: number }).__xss));
        expect(xssEjecutado).toBe(false);

        // Interacción real 2: instalar el artefacto desde la Superficie Generativa
        await page.click('#sup-contenido button[data-instalar-artefacto]');
        await page.waitForFunction(
          () => (document.querySelector('#sup-contenido button[data-instalar-artefacto]')?.textContent ?? "").includes("Instalada"),
          { timeout: 10_000 },
        );

        // Interacción real 3: cambiar a vista «Te necesita» y aprobar 1 aviso en 1 clic
        await page.click("#nav-bandeja");
        await page.waitForFunction(() => document.getElementById("vista-bandeja")?.dataset.visible === "true", { timeout: 5_000 });
        await page.click('#lista-bandeja-completa button[data-aviso-accion="permitir-una-vez"]');
        await page.waitForFunction(
          () => (document.getElementById("badge-bandeja")?.textContent ?? "") === "1",
          { timeout: 10_000 },
        );

        // Interacción real 4: cambiar a vista «Proyectos» y verificar los 3 proyectos visibles
        await page.click("#nav-proyectos");
        await page.waitForFunction(
          () => document.getElementById("vista-proyectos")?.dataset.visible === "true" && document.querySelectorAll("#lista-proyectos .tarjeta").length >= 3,
          { timeout: 5_000 },
        );

        const animFinal = await page.evaluate(() => document.getAnimations().length);
        expect(animFinal).toBe(0);
        expect(erroresConsola).toEqual([]);
        expect(erroresPagina).toEqual([]);
        expect(peticionesExternas).toEqual([]);
      } finally {
        await browser.close();
      }
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 60_000);
});
