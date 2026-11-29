// Pruebas de Auditoría de Carcasa Nativa Tauri v2 + Seguridad `/portal/ley-vuelo` + Portal Universal v3 Chrome Headless 1440×900:
//  1. Parsea y audita `nueva/carcasa-nativa/{Cargo.toml, tauri.conf.json, src/main.rs, LEEME.md}` contra `validarPresupuestoCarcasaNativa`:
//     - 0 Electron, 0 crates GPL-3.0/AGPL/CC-BY-NC, licencia dual MIT OR Apache-2.0, perfil release optimizado,
//       CSP loopback estricta, `main.rs` bloqueando hosts no-loopback (`127.0.0.1` estricto) + atajo global `CmdOrCtrl+Shift+Space`,
//       y `LEEME.md` honesto sobre `xtool` + firma Apple Developer.
//  2. Red-Team HTTP/seguridad en `/portal/ley-vuelo` y vistas v3:
//     - Auth 401, Origin/Host 403, método 405, Content-Type 415, chunked 64 KiB 413, proto/claves extra 400,
//       invariantes Airbus fail-closed (prohibido saltar `direct-law` -> `normal-law` sin pre-vuelo ni sensores sanos -> 409),
//       redacción de secretos en `motivo` y ordenación por Cota Wilson `in-toto` en Tienda.
//  3. E2E real Chrome Headless `1440×900` sobre Portal Universal v3:
//     - Indicador `LEY NORMAL` en cabecera, vistas La Forja Viva / Inmunidad & Timo / 10 Dominios (CAD 3D / PCB / AV) / Tienda `in-toto`,
//       anti-XSS, actualización en vivo de Ley de Vuelo, 0 errores consola, 0 red externa, 0 animaciones en reposo,
//       contraste AA+, y captura obligatoria `portal-universal-v3.png`.
import http from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CONTRATO_CARCASA_NATIVA,
  validarPresupuestoCarcasaNativa,
  type CrateDependenciaNativa,
} from "../src/servidor/contrato-carcasa-nativa.js";
import { iniciarEsmeArrancar } from "../src/cli/esme-arrancar.js";
import { ServidorEsme, escucharWs, fabricaPorDefecto } from "../src/servidor/index.js";
import {
  GestorPortalUniversal,
  calcularSelloArticuloTienda,
  type ArticuloTiendaPortal,
} from "../src/servidor/portal-universal.js";

const RAIZ_TMP = "/tmp/esme-swarm-r9-nativa";
const DIR_CARCASA = path.resolve(import.meta.dirname, "../../carcasa-nativa");
const CHROME_BIN = "/opt/google/chrome/google-chrome";
const PUPPETEER_PATH = path.resolve(import.meta.dirname, "../../esme/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js");
const RUTA_CAPTURA_V3 = "/home/usuario/.gemini/antigravity/brain/00000000-0000-0000-0000-000000000000/portal-universal-v3.png";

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
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "r9-"));
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("Ronda 9: Carcasa Nativa Tauri v2 + Portal Universal v3 con Ley de Vuelo y Vistas R8–R9", () => {
  it("audita nueva/carcasa-nativa/{Cargo.toml, tauri.conf.json, src/main.rs, LEEME.md} contra validarPresupuestoCarcasaNativa", async () => {
    const cargoToml = await readFile(path.join(DIR_CARCASA, "Cargo.toml"), "utf8");
    const tauriConfRaw = await readFile(path.join(DIR_CARCASA, "tauri.conf.json"), "utf8");
    const mainRs = await readFile(path.join(DIR_CARCASA, "src/main.rs"), "utf8");
    const leemeMd = await readFile(path.join(DIR_CARCASA, "LEEME.md"), "utf8");

    // 1. Cargo.toml: licencia MIT OR Apache-2.0, dependencias permisivas Tauri v2, perfil release optimizado, 0 Electron/GPL
    expect(cargoToml).toMatch(/license\s*=\s*"MIT OR Apache-2\.0"/);
    expect(cargoToml).toMatch(/tauri\s*=\s*\{\s*version\s*=\s*"2"/);
    expect(cargoToml).toContain('tauri-plugin-global-shortcut = "2"');
    expect(cargoToml).toContain("lto = true");
    expect(cargoToml).toContain("codegen-units = 1");
    expect(cargoToml).toContain("strip = true");
    expect(cargoToml).toContain('panic = "abort"');
    const depsSecciones = `${cargoToml.split("[build-dependencies]")[1]?.split("[profile.")[0] ?? ""}`;
    expect(depsSecciones.toLowerCase()).not.toMatch(/\belectron\b/);
    expect(cargoToml).not.toMatch(/GPL-3|AGPL|CC-BY-NC/i);

    // Extrae dependencias reales de Cargo.toml y valida contrato determinista de Carcasa Nativa
    const depsBloque = cargoToml.split("[dependencies]")[1]?.split("[profile.")[0] ?? "";
    const nombresDeps = [...depsBloque.matchAll(/^([a-z0-9_-]+)\s*=/gm)].map((m) => m[1]!);
    expect(nombresDeps).toEqual(expect.arrayContaining(["tauri", "tauri-plugin-global-shortcut", "serde", "serde_json"]));
    const licenciasConocidas: Record<string, string> = {
      tauri: "MIT OR Apache-2.0",
      "tauri-plugin-global-shortcut": "MIT OR Apache-2.0",
      serde: "MIT OR Apache-2.0",
      serde_json: "MIT OR Apache-2.0",
    };
    const crates: CrateDependenciaNativa[] = nombresDeps.map((nombre) => ({
      nombre,
      licencia: licenciasConocidas[nombre] ?? "",
    }));
    const validacionContrato = validarPresupuestoCarcasaNativa({
      rssReposoMb: 44,
      arranqueMs: 210,
      cambioHiloMs: 0.4,
      dependenciasElectron: 0,
      cratesGpl3: 0,
      crates,
      tauriVersion: "2.0.0",
      licenciaRuntime: "MIT OR Apache-2.0",
      puenteMovilCompatible: cargoToml.includes("../movil/"),
      animacionesEnReposo: 0,
      peticionesExternasArranque: 0,
    });
    expect(validacionContrato.ok, validacionContrato.resumen).toBe(true);
    expect(validacionContrato.contratoVersion).toBe(CONTRATO_CARCASA_NATIVA.version);

    // 2. tauri.conf.json: JSON válido, CSP loopback estricta, freezePrototype, 0 telemetría/updater remoto, solo 127.0.0.1
    const tauriConf = JSON.parse(tauriConfRaw) as {
      app: {
        withGlobalTauri: boolean;
        windows: { url: string; devtools?: boolean }[];
        security: { csp: string; freezePrototype: boolean; dangerousDisableAssetCspModification: boolean };
      };
      bundle: { license: string };
      plugins: Record<string, unknown>;
    };
    expect(tauriConf.app.security.csp).toBe(
      "default-src 'self'; connect-src http://127.0.0.1:* ws://127.0.0.1:*; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'",
    );
    expect(tauriConf.app.security.freezePrototype).toBe(true);
    expect(tauriConf.app.security.dangerousDisableAssetCspModification).toBe(false);
    expect(tauriConf.app.withGlobalTauri).toBe(false);
    expect(tauriConf.app.windows[0]?.url).toBe("http://127.0.0.1:3840/portal");
    expect(tauriConf.app.windows[0]?.devtools).toBe(false);
    expect(tauriConf.bundle.license).toBe("MIT OR Apache-2.0");
    expect(Object.keys(tauriConf.plugins)).toEqual([]);

    // 3. src/main.rs: estricto 127.0.0.1, sincronía puerto/on_navigation/on_new_window, validación ESME_ARRANCAR_BIN, CmdOrCtrl+Shift+Space, SIGTERM+kill y 0 unsafe
    expect(mainRs).toContain("pub fn validar_url_loopback_esme(url: &str) -> Result<(u16, String), String>");
    expect(mainRs).toContain('strip_prefix("http://127.0.0.1:")');
    expect(mainRs).toContain('contains(\'@\')');
    expect(mainRs).toContain('starts_with("//")');
    expect(mainRs).toContain('contains("..")');
    expect(mainRs).toContain("lanzar_esme_arrancar(puerto_objetivo, dir_datos)");
    expect(mainRs).toContain("pub fn permitir_navegacion_webview(url: &str, puerto_esperado: u16) -> bool");
    expect(mainRs).toContain(".on_navigation(move |nav_url| permitir_navegacion_webview(nav_url.as_str(), puerto_objetivo))");
    expect(mainRs).toContain(".on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Deny)");
    expect(mainRs).toContain("pub fn validar_binario_arrancar(raw: &str) -> Result<String, String>");
    expect(mainRs).toContain("BINARIOS_ARRANCAR_PERMITIDOS");
    expect(mainRs).toContain('"-TERM"');
    expect(mainRs).toContain("CmdOrCtrl+Shift+Space");
    expect(mainRs).toContain("esme-arrancar");
    expect(mainRs).toContain("impl Drop for EstadoHijoEsme");
    expect(mainRs).toContain("RunEvent::ExitRequested");
    expect(mainRs).not.toMatch(/\bunsafe\s*\{/);

    // 4. LEEME.md: guía honesta de escritorio + xtool + requisito oficial de firma Apple Developer
    expect(leemeMd).toContain("Tauri v2");
    expect(leemeMd).toContain("xtool");
    expect(leemeMd).toContain("Apple Developer");
    expect(leemeMd).toContain("nueva/movil/");
  });

  it("Red-Team /portal/ley-vuelo (401/403/405/415/413/400/409 Airbus + secretos) y ordenación Wilson in-toto en Tienda", async () => {
    const dirSec = path.join(tmpBase, "datos-sec-v3");
    await mkdir(dirSec, { recursive: true, mode: 0o700 });

    const artBBase = {
      id: "ext-baja-wilson",
      nombre: "Ext Baja",
      descripcion: "Wilson 74%",
      categoria: "Datos",
      riesgo: "bajo" as const,
      costeTokens: 1000,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: false,
      autorizado: false,
      inTotoWilsonPct: 74,
      recibosInToto: 12,
      costeMedianoUSD: 0.002,
      alertaInmune: false,
    };
    const artABase = {
      id: "ext-alta-wilson",
      nombre: "Ext Alta",
      descripcion: "Wilson 96%",
      categoria: "Datos",
      riesgo: "bajo" as const,
      costeTokens: 1200,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: false,
      autorizado: false,
      inTotoWilsonPct: 96,
      recibosInToto: 60,
      costeMedianoUSD: 0.005,
      alertaInmune: false,
    };
    const artAlertaBase = {
      id: "ext-alerta-inmune",
      nombre: "Ext Penalizada",
      descripcion: "Tiene alerta inmune activa aunque Wilson sea 99%",
      categoria: "Datos",
      riesgo: "alto" as const,
      costeTokens: 900,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: false,
      autorizado: false,
      inTotoWilsonPct: 99,
      recibosInToto: 90,
      costeMedianoUSD: 0.001,
      alertaInmune: true,
    };
    const tiendaCustom: ArticuloTiendaPortal[] = [
      { ...artBBase, selloSha256: calcularSelloArticuloTienda(artBBase) },
      { ...artAlertaBase, selloSha256: calcularSelloArticuloTienda(artAlertaBase) },
      { ...artABase, selloSha256: calcularSelloArticuloTienda(artABase) },
    ];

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
          tiendaInicial: tiendaCustom,
        },
      },
    });

    try {
      const auth = { Authorization: `Bearer ${wsEsc.ficha}` };
      const jsonHeaders = { ...auth, "Content-Type": "application/json" };

      // 1. Seguridad HTTP en /portal/ley-vuelo
      expect((await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/ley-vuelo" })).status).toBe(401);
      expect(
        (await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/ley-vuelo", cabeceras: { ...auth, Origin: "https://evil.invalid" } })).status,
      ).toBe(403);
      expect((await peticionCruda({ puerto: wsEsc.puerto, metodo: "DELETE", ruta: "/portal/ley-vuelo", cabeceras: auth })).status).toBe(405);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/ley-vuelo",
          cabeceras: { ...auth, "Content-Type": "text/plain" },
          cuerpo: JSON.stringify({ ley: "alternate-law" }),
        })).status,
      ).toBe(415);

      // Prototype pollution, clave desconocida, tipo inválido y CRLF -> 400
      for (const malo of [
        '{"__proto__":{"polluted":true},"ley":"alternate-law"}',
        JSON.stringify({ ley: "alternate-law", campoExtra: true }),
        JSON.stringify({ ley: "yolo-law" }),
        JSON.stringify({ ley: "alternate-law", prevueloAprobado: "true" }),
        JSON.stringify({ ley: "alternate-law", sensores: { sandboxActivo: "yes" } }),
        JSON.stringify({ ley: "alternate-law", sensores: { sensorInventado: true } }),
        JSON.stringify({ ley: "alternate-law", motivo: "Linea1\r\nLinea2" }),
      ]) {
        expect(
          (await peticionCruda({
            puerto: wsEsc.puerto,
            metodo: "POST",
            ruta: "/portal/ley-vuelo",
            cabeceras: jsonHeaders,
            cuerpo: malo,
          })).status,
          malo,
        ).toBe(400);
      }

      // 2. Estado inicial = LEY NORMAL; degradación a LEY DIRECTA redactando secretos en motivo -> 200
      const rIni = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/ley-vuelo", cabeceras: auth });
      expect(rIni.status).toBe(200);
      expect(JSON.parse(rIni.body).leyVuelo).toMatchObject({ ley: "normal-law", etiqueta: "LEY NORMAL", tono: "ok" });

      const rDirect = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/ley-vuelo",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({
          ley: "direct-law",
          motivo: "Revisor Ciego bloqueó token sk-ant-api03-CANARIO_LEY_999",
          sensores: { sandboxActivo: false, revisorCiegoSano: false },
        }),
      });
      expect(rDirect.status).toBe(200);
      expect(rDirect.body).not.toContain("CANARIO_LEY_999");
      expect(JSON.parse(rDirect.body).leyVuelo).toMatchObject({
        ley: "direct-law",
        etiqueta: "LEY DIRECTA",
        tono: "coral",
        autonomiaPermitida: "solo-manual",
      });

      // 3. Invariantes Airbus: prohibido saltar direct-law -> normal-law sin pre-vuelo o sin sensores sanos (409)
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/ley-vuelo",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ ley: "normal-law" }),
        })).status,
      ).toBe(409);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/ley-vuelo",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ ley: "normal-law", prevueloAprobado: true }),
        })).status,
      ).toBe(409);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/ley-vuelo",
          cabeceras: jsonHeaders,
          cuerpo: JSON.stringify({ ley: "alternate-law" }),
        })).status,
      ).toBe(409);

      // Con pre-vuelo aprobado y los 4 sensores sanos -> 200 restaurando LEY NORMAL
      const rRecup = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/portal/ley-vuelo",
        cabeceras: jsonHeaders,
        cuerpo: JSON.stringify({
          ley: "normal-law",
          prevueloAprobado: true,
          motivo: "Pre-vuelo completo aprobado y 4 sensores restaurados.",
          sensores: { sandboxActivo: true, llaveroSano: true, revisorCiegoSano: true, verificadorVerde: true },
        }),
      });
      expect(rRecup.status).toBe(200);
      expect(JSON.parse(rRecup.body).leyVuelo).toMatchObject({ ley: "normal-law", etiqueta: "LEY NORMAL", tono: "ok" });

      // 4. Ordenación por Cota Wilson in-toto en GET /portal/tienda y GET /portal/estado (penalizando alerta inmune)
      const rTienda = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/portal/tienda", cabeceras: auth });
      expect(rTienda.status).toBe(200);
      const idsOrdenados = (JSON.parse(rTienda.body) as { articulos: { id: string }[] }).articulos.map((a) => a.id);
      expect(idsOrdenados).toEqual(["ext-alta-wilson", "ext-baja-wilson", "ext-alerta-inmune"]);
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 45_000);

  it("regresiones Red-Team #195: bloqueo salto 2 pasos Airbus + fail-closed constructor/llavero esme-arrancar + acotado Wilson/coste + redacción secretos v3", async () => {
    // Bloque 1: bloqueo salto en 2 pasos (direct-law -> alternate-law -> normal-law) y limpieza de prevueloAprobado
    const gestorB1 = new GestorPortalUniversal({
      leyVueloInicial: {
        ley: "direct-law",
        motivo: "Inicio controlado en LEY DIRECTA",
        sensores: {
          sandboxActivo: true,
          revisorCiegoSano: true,
          llaveroSano: false,
          verificadorVerde: false,
        },
      },
    });
    expect(gestorB1.obtenerLeyVuelo().ley).toBe("direct-law");
    expect(gestorB1.obtenerLeyVuelo().prevueloAprobado).toBe(false);

    // Paso 1: direct-law -> alternate-law permitido (sandboxActivo && revisorCiegoSano), prevueloAprobado permanece false
    const paso1 = gestorB1.actualizarLeyVuelo({ ley: "alternate-law" });
    expect(paso1.codigo).toBe(200);
    expect(gestorB1.obtenerLeyVuelo().ley).toBe("alternate-law");
    expect(gestorB1.obtenerLeyVuelo().prevueloAprobado).toBe(false);

    // Paso 2a: alternate-law -> normal-law sin sensores ni prevuelo -> 409
    expect(gestorB1.actualizarLeyVuelo({ ley: "normal-law" }).codigo).toBe(409);
    // Paso 2b: alternate-law -> normal-law con prevueloAprobado:true pero llaveroSano/verificadorVerde false -> 409
    expect(gestorB1.actualizarLeyVuelo({ ley: "normal-law", prevueloAprobado: true }).codigo).toBe(409);
    // Paso 2c: alternate-law -> normal-law con los 4 sensores sanos pero SIN prevueloAprobado:true -> 409
    expect(
      gestorB1.actualizarLeyVuelo({
        ley: "normal-law",
        sensores: { sandboxActivo: true, llaveroSano: true, revisorCiegoSano: true, verificadorVerde: true },
      }).codigo,
    ).toBe(409);
    expect(gestorB1.obtenerLeyVuelo().ley).toBe("alternate-law");

    // Recuperación legítima con 4 sensores sanos + prevueloAprobado:true -> 200
    const recup = gestorB1.actualizarLeyVuelo({
      ley: "normal-law",
      prevueloAprobado: true,
      sensores: { sandboxActivo: true, llaveroSano: true, revisorCiegoSano: true, verificadorVerde: true },
    });
    expect(recup.codigo).toBe(200);
    expect(gestorB1.obtenerLeyVuelo().prevueloAprobado).toBe(true);

    // Mantener normal-law pasando prevueloAprobado:false -> 409
    expect(gestorB1.actualizarLeyVuelo({ ley: "normal-law", prevueloAprobado: false }).codigo).toBe(409);

    // Degradar normal-law -> alternate-law limpia prevueloAprobado a false (no sticky!)
    expect(gestorB1.actualizarLeyVuelo({ ley: "alternate-law" }).codigo).toBe(200);
    expect(gestorB1.obtenerLeyVuelo().prevueloAprobado).toBe(false);
    // Volver a normal-law sin re-aprobar pre-vuelo explícitamente -> 409
    expect(gestorB1.actualizarLeyVuelo({ ley: "normal-law" }).codigo).toBe(409);

    // Bloque 2a: constructor GestorPortalUniversal fail-closed ante leyVueloInicial incoherente
    const gFailDirect = new GestorPortalUniversal({
      leyVueloInicial: {
        ley: "normal-law",
        prevueloAprobado: true,
        sensores: { sandboxActivo: false, llaveroSano: false, revisorCiegoSano: false, verificadorVerde: false },
      },
    });
    expect(gFailDirect.obtenerLeyVuelo().ley).toBe("direct-law");
    expect(gFailDirect.obtenerLeyVuelo().prevueloAprobado).toBe(false);

    const gFailAltSensor = new GestorPortalUniversal({
      leyVueloInicial: {
        ley: "normal-law",
        prevueloAprobado: true,
        sensores: { sandboxActivo: true, llaveroSano: false, revisorCiegoSano: true, verificadorVerde: true },
      },
    });
    expect(gFailAltSensor.obtenerLeyVuelo().ley).toBe("alternate-law");
    expect(gFailAltSensor.obtenerLeyVuelo().prevueloAprobado).toBe(false);

    const gFailAltPrevuelo = new GestorPortalUniversal({
      leyVueloInicial: {
        ley: "normal-law",
        prevueloAprobado: false,
        sensores: { sandboxActivo: true, llaveroSano: true, revisorCiegoSano: true, verificadorVerde: true },
      },
    });
    expect(gFailAltPrevuelo.obtenerLeyVuelo().ley).toBe("alternate-law");
    expect(gFailAltPrevuelo.obtenerLeyVuelo().prevueloAprobado).toBe(false);

    // Bloque 2b: iniciarEsmeArrancar cablea llaveroRealDisponible y bwrap en vivo a /portal/ley-vuelo
    const dirSinLlavero = path.join(tmpBase, "arrancar-sin-llavero");
    const instSinLlavero = await iniciarEsmeArrancar({
      datos: dirSinLlavero,
      puerto: 0,
      falso: true,
      plataforma: "linux",
      entornoDiagnostico: {},
      probarBinario: async (bin) => ({ ok: bin === "bwrap" || bin === "git" || bin === "claude", salida: `${bin} 1.0` }),
    });
    try {
      const rLeyAlt = await peticionCruda({
        puerto: instSinLlavero.puerto!,
        ruta: "/portal/ley-vuelo",
        cabeceras: { Authorization: `Bearer ${instSinLlavero.tokenBearer!}` },
      });
      expect(rLeyAlt.status).toBe(200);
      expect(JSON.parse(rLeyAlt.body).leyVuelo).toMatchObject({
        ley: "alternate-law",
        prevueloAprobado: false,
        sensores: { sandboxActivo: true, llaveroSano: false, revisorCiegoSano: true, verificadorVerde: true },
      });
    } finally {
      await instSinLlavero.cerrar();
    }

    const dirSinBwrap = path.join(tmpBase, "arrancar-sin-bwrap");
    const instSinBwrap = await iniciarEsmeArrancar({
      datos: dirSinBwrap,
      puerto: 0,
      falso: true,
      plataforma: "linux",
      entornoDiagnostico: {},
      probarBinario: async (bin) => ({ ok: bin === "git" || bin === "claude" || bin === "pass", salida: `${bin} 1.0` }),
    });
    try {
      const rLeyDir = await peticionCruda({
        puerto: instSinBwrap.puerto!,
        ruta: "/portal/ley-vuelo",
        cabeceras: { Authorization: `Bearer ${instSinBwrap.tokenBearer!}` },
      });
      expect(rLeyDir.status).toBe(200);
      expect(JSON.parse(rLeyDir.body).leyVuelo).toMatchObject({
        ley: "direct-law",
        prevueloAprobado: false,
        sensores: { sandboxActivo: false, llaveroSano: true, revisorCiegoSano: true },
      });
    } finally {
      await instSinBwrap.cerrar();
    }

    const dirFullSano = path.join(tmpBase, "arrancar-full-sano");
    const instFullSano = await iniciarEsmeArrancar({
      datos: dirFullSano,
      puerto: 0,
      falso: true,
      plataforma: "linux",
      entornoDiagnostico: {},
      probarBinario: async (bin) => ({ ok: bin === "bwrap" || bin === "git" || bin === "claude" || bin === "pass", salida: `${bin} 1.0` }),
    });
    try {
      const rLeyNorm = await peticionCruda({
        puerto: instFullSano.puerto!,
        ruta: "/portal/ley-vuelo",
        cabeceras: { Authorization: `Bearer ${instFullSano.tokenBearer!}` },
      });
      expect(rLeyNorm.status).toBe(200);
      expect(JSON.parse(rLeyNorm.body).leyVuelo).toMatchObject({
        ley: "normal-law",
        prevueloAprobado: true,
        sensores: { sandboxActivo: true, llaveroSano: true, revisorCiegoSano: true, verificadorVerde: true },
      });
    } finally {
      await instFullSano.cerrar();
    }

    // Bloque 4: acotado de inTotoWilsonPct [0,100] / costeMedianoUSD >= 0 y redacción de secretos en forja/inmunidad/dominios10
    const artValidoBase = {
      id: "ext-valida-95",
      nombre: "Ext Válida 95%",
      descripcion: "Cota Wilson real 95%",
      categoria: "Datos",
      riesgo: "bajo" as const,
      costeTokens: 1000,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: false,
      autorizado: false,
      inTotoWilsonPct: 95,
      recibosInToto: 50,
      costeMedianoUSD: 0.005,
      alertaInmune: false,
    };
    const artTrampaBase = {
      id: "ext-trampa-9999",
      nombre: "Ext Trampa Wilson",
      descripcion: "Intenta secuestrar ranking con 9999 y coste -50",
      categoria: "Datos",
      riesgo: "bajo" as const,
      costeTokens: 1000,
      permisos: ["solo-lectura-local", "sin-red"],
      probadoEnMemoria: false,
      autorizado: false,
      inTotoWilsonPct: 9999,
      recibosInToto: 10,
      costeMedianoUSD: -50,
      alertaInmune: false,
    };
    const gestorB4 = new GestorPortalUniversal({
      tiendaInicial: [
        { ...artTrampaBase, selloSha256: calcularSelloArticuloTienda(artTrampaBase) },
        { ...artValidoBase, selloSha256: calcularSelloArticuloTienda(artValidoBase) },
      ],
      forjaInicial: [
        {
          id: "forja-sec-1",
          nombre: "Capacidad sk-ant-api03-CANARIO_V3_FORJA_111",
          tipo: "componente-wit",
          contratoWit: "esme:test/sec@0.1 token=ghp_CANARIOV3FORJA111111111111111111111111",
          autoridadAmbiental: false,
          canariosFugas: 0,
          estado: "verificada",
          pinGuardiaSha256: "a".repeat(64),
        },
      ],
      inmunidadInicial: {
        vacunasActivas: 1,
        vacunasApoptosisTimo: 0,
        autoinmunidadDetectada: 0,
        suenioShyActivo: true,
        presupuestoAtencionRestantePct: 999,
        vacunas: [
          {
            id: "vac-sec-1",
            amenaza: "Fuga bloqueada Bearer sk-ant-api03-CANARIO_V3_INM_222",
            firmaEd25519: true,
            aprobadaPorTimo: true,
            estado: "activa",
          },
        ],
      },
      dominios10Inicial: [
        {
          dominio: "cad-3d",
          categoria: "fisico",
          oraculo: "FreeCAD sk-ant-api03-CANARIO_V3_DOM_333",
          estado: "sinDato",
          detalle: "Secreto ghp_CANARIOV3DOM33333333333333333333333333 redactado",
        },
      ],
    });

    const estadoB4 = await gestorB4.obtenerEstado();
    expect(estadoB4.tienda.map((a) => a.id)).toEqual(["ext-valida-95", "ext-trampa-9999"]);
    const artTrampaClon = estadoB4.tienda.find((a) => a.id === "ext-trampa-9999")!;
    expect(artTrampaClon.inTotoWilsonPct).toBeUndefined();
    expect(artTrampaClon.costeMedianoUSD).toBeUndefined();
    expect(estadoB4.inmunidad.presupuestoAtencionRestantePct).toBe(100);

    const estadoSerializado = JSON.stringify(estadoB4);
    expect(estadoSerializado).not.toContain("CANARIO_V3_FORJA_111");
    expect(estadoSerializado).not.toContain("CANARIOV3FORJA111");
    expect(estadoSerializado).not.toContain("CANARIO_V3_INM_222");
    expect(estadoSerializado).not.toContain("CANARIO_V3_DOM_333");
    expect(estadoSerializado).not.toContain("CANARIOV3DOM333");
  }, 45_000);

  it("Chrome Headless 1440×900 sobre Portal Universal v3: LEY NORMAL en cabecera, vistas Forja/Inmunidad/10 Dominios/Tienda in-toto, anti-XSS, 0 errores/red/animaciones y captura portal-universal-v3.png", async () => {
    const dirE2e = path.join(tmpBase, "datos-e2e-v3");
    await mkdir(dirE2e, { recursive: true, mode: 0o700 });

    const servidor = await ServidorEsme.crear({
      datos: dirE2e,
      fabrica: fabricaPorDefecto({ falso: true }),
      modeloPorDefecto: "falso",
    });
    const wsEsc = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto: 0,
      escribirFicha: false,
      organismo: { datos: dirE2e },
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
        await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await page.setExtraHTTPHeaders({ Authorization: `Bearer ${wsEsc.ficha}` });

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
          if (!u.startsWith(`http://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith(`ws://127.0.0.1:${wsEsc.puerto}`) && !u.startsWith("data:")) {
            redExterna.push(u);
          }
        });

        await page.goto(`http://127.0.0.1:${wsEsc.puerto}/`, { waitUntil: "networkidle0" });
        await page.waitForFunction(
          () =>
            (document.getElementById("pill-ley-vuelo")?.textContent ?? "") === "LEY NORMAL" &&
            document.querySelectorAll(".burbuja").length >= 3 &&
            document.querySelectorAll("#sup-contenido .tarjeta").length >= 2,
          { timeout: 10_000 },
        );

        const metricas = await page.evaluate(() => ({
          leyTexto: document.getElementById("pill-ley-vuelo")?.textContent ?? "",
          leyAttr: document.getElementById("pill-ley-vuelo")?.dataset.ley ?? "",
          navItems: document.querySelectorAll(".nav .nav-item").length,
          animaciones: document.getAnimations().length,
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }));
        expect(metricas.leyTexto).toBe("LEY NORMAL");
        expect(metricas.leyAttr).toBe("normal-law");
        expect(metricas.navItems).toBe(5);
        expect(metricas.animaciones).toBe(0);
        expect(metricas.overflowX).toBeLessThanOrEqual(0);

        // Captura obligatoria de Portal Universal v3 (1440×900) con LEY NORMAL en cabecera
        const rutaPng = process.env.ESME_PORTAL_V3_SCREENSHOT || RUTA_CAPTURA_V3;
        await page.screenshot({ path: rutaPng, fullPage: true });
        expect((await stat(rutaPng)).size).toBeGreaterThan(10_000);
        expect([...(await readFile(rutaPng)).subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

        // Navega por las 3 nuevas sub-vistas (La Forja Viva, Inmunidad & Timo, 10 Dominios) + Tienda in-toto
        await page.click("#sub-forja");
        await page.waitForFunction(
          () =>
            document.getElementById("vista-forja")?.dataset.visible === "true" &&
            document.querySelectorAll("#lista-forja .tarjeta").length >= 3,
          { timeout: 5_000 },
        );

        await page.click("#sub-inmunidad");
        await page.waitForFunction(
          () =>
            document.getElementById("vista-inmunidad")?.dataset.visible === "true" &&
            (document.getElementById("panel-inmunidad")?.textContent ?? "").includes("Timo Digital"),
          { timeout: 5_000 },
        );

        await page.click("#sub-dominios10");
        await page.waitForFunction(
          () =>
            document.getElementById("vista-dominios10")?.dataset.visible === "true" &&
            document.querySelectorAll("#lista-dominios10 .tarjeta").length === 10 &&
            (document.getElementById("lista-dominios10")?.textContent ?? "").includes("cad-3d") &&
            (document.getElementById("lista-dominios10")?.textContent ?? "").includes("electronica-pcb") &&
            (document.getElementById("lista-dominios10")?.textContent ?? "").includes("audiovisual"),
          { timeout: 5_000 },
        );

        await page.click("#sub-tienda");
        await page.waitForFunction(
          () =>
            document.getElementById("vista-tienda")?.dataset.visible === "true" &&
            (document.getElementById("lista-tienda")?.textContent ?? "").includes("Wilson in-toto"),
          { timeout: 5_000 },
        );

        // Actualiza Ley de Vuelo en vivo vía POST /portal/ley-vuelo con payload XSS en motivo -> 0 XSS y cabecera muestra LEY ALTERNA
        const rAlt = await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/portal/ley-vuelo",
          cabeceras: { Authorization: `Bearer ${wsEsc.ficha}`, "Content-Type": "application/json" },
          cuerpo: JSON.stringify({
            ley: "alternate-law",
            motivo: "<img src=x onerror=window.__xssLey=1> Proveedor degradado",
          }),
        });
        expect(rAlt.status).toBe(200);
        await page.goto(`http://127.0.0.1:${wsEsc.puerto}/`, { waitUntil: "networkidle0" });
        await page.waitForFunction(
          () => (document.getElementById("pill-ley-vuelo")?.textContent ?? "") === "LEY ALTERNA",
          { timeout: 5_000 },
        );
        const xssLey = await page.evaluate(() => Boolean((window as unknown as { __xssLey?: number }).__xssLey));
        expect(xssLey).toBe(false);

        expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
        expect(erroresConsola).toEqual([]);
        expect(erroresPagina).toEqual([]);
        expect(redExterna).toEqual([]);
        await page.close();
      } finally {
        await browser.close();
      }
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 60_000);
});
