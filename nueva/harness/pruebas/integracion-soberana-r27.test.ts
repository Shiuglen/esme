// Ronda 27 (v3.27.0) — Integración Soberana E2E: Memoria Cognitiva SQLite WAL, Escalera Verificada + Best-of-N,
// Investigación Co-STORM, Compilador de Artefactos CSP-locked, Benchmark 8/8, RBAC y Direct Law.
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { invocarModeloCompatible, validarEndpointModeloCompatible } from "../src/organismo/adaptador-openai-local.js";
import { crearAlmacenCognitivoAce } from "../src/organismo/almacen-ace-persistente.js";
import { compilarArtefactoInteractivoSeguro } from "../src/organismo/compilador-artefacto-vivo.js";
import { ejecutarEscaleraVerificada } from "../src/organismo/escalera-modelos-verificada.js";
import { ejecutarInvestigacionProfundaStorm } from "../src/organismo/investigacion-profunda-storm.js";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import { crearApiEstudioVivo, VERSION_API_ESTUDIO_V3 } from "../src/servidor/api-estudio-vivo.js";

const FICHA_PRUEBA_R27 = ["ficha", "prueba", "r27", "local"].join("-");

async function llamarJson(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  opciones: { readonly ficha?: string; readonly cuerpo?: unknown } = {},
): Promise<{ readonly status: number; readonly json: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (opciones.ficha) headers.Authorization = `Bearer ${opciones.ficha}`;
  if (opciones.cuerpo !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
    method: metodo,
    headers,
    body: opciones.cuerpo !== undefined ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function levantarServidorApi(dirDatos: string, enLeyDirecta = false): Promise<{
  readonly puerto: number;
  readonly cerrar: () => Promise<void>;
}> {
  const organismo = crearOrganismoEsme({ raizDatos: path.join(dirDatos, "organismo") });
  if (enLeyDirecta) {
    organismo.sincronizarLeyVuelo({ integridadIntacta: false });
  }
  const api = crearApiEstudioVivo({
    dirDatos: path.join(dirDatos, "api"),
    organismo,
    tokenBearer: FICHA_PRUEBA_R27,
    intervaloLatidoMs: 30_000,
  });
  const srv = http.createServer((req, res) => {
    void api.manejarPeticion(req, res).then((atendida: boolean) => {
      if (!atendida && !res.writableEnded) {
        res.statusCode = 404;
        res.end("not found");
      }
    });
  });
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
  const addr = srv.address();
  const puerto = typeof addr === "object" && addr ? addr.port : 0;
  return {
    puerto,
    cerrar: async () => {
      await api.cerrar();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    },
  };
}

describe("Ronda 27 (v3.27.0) — Integración Soberana HTTP E2E + Persistencia SQLite WAL", () => {
  let dirTmp = "";
  let srvPrincipal: { readonly puerto: number; readonly cerrar: () => Promise<void> } | null = null;

  beforeAll(async () => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r27-integ-"));
    srvPrincipal = await levantarServidorApi(dirTmp, false);
  });

  afterAll(async () => {
    if (srvPrincipal) await srvPrincipal.cerrar();
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("expone v3.27.0, persiste ace-cognitivo.sqlite en dirDatos, compila artefactoInteractivo automático en /razonar y resuelve /escalera, /investigar y /artefacto", async () => {
    expect(VERSION_API_ESTUDIO_V3).toBe("3.32.0");
    const puerto = srvPrincipal!.puerto;

    // 1. Archivo SQLite real creado en dirDatos/api/ace-cognitivo.sqlite y resumen sin fugas de /home/<usuario>
    const rutaSqlite = path.join(dirTmp, "api", "ace-cognitivo.sqlite");
    expect(existsSync(rutaSqlite)).toBe(true);

    const rMemIni = await llamarJson(puerto, "GET", "/api/v3/inteligencia/memoria-cognitiva", {
      ficha: FICHA_PRUEBA_R27,
    });
    expect(rMemIni.status).toBe(200);
    expect(rMemIni.json.ok).toBe(true);
    expect(rMemIni.json.version).toBe("3.29.0");
    expect(JSON.stringify(rMemIni.json)).not.toContain(os.homedir());

    // 2. POST /api/v3/inteligencia/razonar -> compila automáticamente simulador-financiero + guarda episodio
    const rRazFin = await llamarJson(puerto, "POST", "/api/v3/inteligencia/razonar", {
      ficha: FICHA_PRUEBA_R27,
      cuerpo: {
        pregunta: "Con ingresos de $170,000 y costos de $106,400, calcula utilidad neta y margen neto.",
        buscarWeb: false,
        usarMotoresReales: false,
      },
    });
    expect(rRazFin.status).toBe(200);
    expect(rRazFin.json.version).toBe("3.29.0");
    const artFin = rRazFin.json.artefactoInteractivo as {
      tipo: string;
      cspEstricta: boolean;
      html: string;
    } | null;
    expect(artFin).not.toBeNull();
    expect(artFin?.tipo).toBe("simulador-financiero");
    expect(artFin?.cspEstricta).toBe(true);
    expect(artFin?.html).toContain("connect-src 'none'");

    // 3. POST /api/v3/inteligencia/razonar con SQL -> compila tablero-comparativo automático
    const rRazSql = await llamarJson(puerto, "POST", "/api/v3/inteligencia/razonar", {
      ficha: FICHA_PRUEBA_R27,
      cuerpo: {
        pregunta:
          "```sql\nCREATE TABLE q (area TEXT, monto REAL);\nINSERT INTO q VALUES ('Norte', 50), ('Sur', 75);\nSELECT area, monto FROM q;\n```",
        buscarWeb: false,
        usarMotoresReales: false,
      },
    });
    expect(rRazSql.status).toBe(200);
    const artSql = rRazSql.json.artefactoInteractivo as { tipo: string; cspEstricta: boolean } | null;
    expect(artSql?.tipo).toBe("tablero-comparativo");
    expect(artSql?.cspEstricta).toBe(true);

    // 4. POST /api/v3/inteligencia/escalera (Peldaño 0 a $0 + Best-of-N forzado + validación 400)
    expect(
      (await llamarJson(puerto, "POST", "/api/v3/inteligencia/escalera", {
        ficha: FICHA_PRUEBA_R27,
        cuerpo: { pregunta: "   " },
      })).status,
    ).toBe(400);

    const rEsc0 = await llamarJson(puerto, "POST", "/api/v3/inteligencia/escalera", {
      ficha: FICHA_PRUEBA_R27,
      cuerpo: {
        pregunta: "Con ingresos de $200,000 y costos de $130,000, calcula utilidad y margen.",
      },
    });
    expect(rEsc0.status).toBe(200);
    expect(rEsc0.json.ok).toBe(true);
    expect(rEsc0.json.version).toBe("3.29.0");
    expect(rEsc0.json.peldanoGanador).toBe(0);

    const rEscBon = await llamarJson(puerto, "POST", "/api/v3/inteligencia/escalera", {
      ficha: FICHA_PRUEBA_R27,
      cuerpo: {
        pregunta: "Con ingresos de $170,000 y costos de $106,400, calcula margen neto.",
        forzarBestOfN: true,
      },
    });
    expect(rEscBon.status).toBe(200);
    expect(rEscBon.json.ok).toBe(true);
    expect(rEscBon.json.peldanoGanador).toBe(3);
    expect((rEscBon.json.candidatosBestOfN as unknown[]).length).toBeGreaterThanOrEqual(2);

    // 5. POST /api/v3/inteligencia/investigar (Co-STORM 4 perspectivas + contradicciones + artefacto CSP + 400)
    expect(
      (await llamarJson(puerto, "POST", "/api/v3/inteligencia/investigar", {
        ficha: FICHA_PRUEBA_R27,
        cuerpo: { tema: "" },
      })).status,
    ).toBe(400);

    const rInv = await llamarJson(puerto, "POST", "/api/v3/inteligencia/investigar", {
      ficha: FICHA_PRUEBA_R27,
      cuerpo: {
        tema: "Comparativa de sandbox local frente a infraestructura en nube",
        buscarWeb: false,
        textosComparados: [
          { titulo: "Fuente A", extracto: "Ejecución local open source con margen de 42 % y latencia de 15 ms." },
          { titulo: "Fuente B", extracto: "Servicio propietario en nube con margen de 18 % y latencia de 300 ms." },
        ],
      },
    });
    expect(rInv.status).toBe(200);
    expect(rInv.json.ok).toBe(true);
    expect(rInv.json.version).toBe("3.29.0");
    expect((rInv.json.perspectivas as unknown[]).length).toBe(4);
    expect((rInv.json.contradiccionesDetectadas as unknown[]).length).toBeGreaterThanOrEqual(1);
    const artStorm = rInv.json.artefactoInteractivo as { tipo: string; cspEstricta: boolean };
    expect(artStorm.tipo).toBe("matriz-investigacion");
    expect(artStorm.cspEstricta).toBe(true);

    // 6. POST /api/v3/inteligencia/artefacto (nested `datos` como frontend + Red-Team XSS + 400 en tipo inválido)
    expect(
      (await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
        ficha: FICHA_PRUEBA_R27,
        cuerpo: { tipo: "desconocido", titulo: "Mal" },
      })).status,
    ).toBe(400);

    const rArt = await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
      ficha: FICHA_PRUEBA_R27,
      cuerpo: {
        tipo: "simulador-financiero",
        titulo: "Simulador <script>alert(1)</script> Q4",
        datos: { ingresos: 150_000, costos: 90_000, impuestoPct: 20 },
      },
    });
    expect(rArt.status).toBe(200);
    expect(rArt.json.ok).toBe(true);
    expect(rArt.json.cspEstricta).toBe(true);
    const htmlArt = String(rArt.json.html ?? "");
    expect(htmlArt).toContain("connect-src 'none'");
    expect(htmlArt).not.toContain("<script>alert(1)</script>");

    // 7. POST /api/v3/inteligencia/autoevolucionar -> 8/8 (100%)
    const rAuto = await llamarJson(puerto, "POST", "/api/v3/inteligencia/autoevolucionar", {
      ficha: FICHA_PRUEBA_R27,
      cuerpo: {},
    });
    expect(rAuto.status).toBe(200);
    expect(rAuto.json.version).toBe("3.32.0");
    expect(rAuto.json.tareasAprobadas).toBe(18);
    expect(rAuto.json.tareasTotales).toBe(18);
    expect(rAuto.json.tasaExitoPct).toBe(100);

    // 8. Memoria cognitiva registró episodios reales en SQLite WAL
    const rMemDesp = await llamarJson(puerto, "GET", "/api/v3/inteligencia/memoria-cognitiva", {
      ficha: FICHA_PRUEBA_R27,
    });
    const totales = rMemDesp.json.totales as { episodiosRegistrados: number; reglasProcedimentales: number };
    expect(totales.episodiosRegistrados).toBeGreaterThanOrEqual(5);
    expect(totales.reglasProcedimentales).toBeGreaterThanOrEqual(5);
  }, 25_000);

  it("persiste episodios y reglas en ace-cognitivo.sqlite tras cerrar y reabrir el servidor API", async () => {
    const dirReinicio = mkdtempSync(path.join(os.tmpdir(), "esme-r27-reinicio-"));
    try {
      const srv1 = await levantarServidorApi(dirReinicio, false);
      try {
        const rEsc = await llamarJson(srv1.puerto, "POST", "/api/v3/inteligencia/escalera", {
          ficha: FICHA_PRUEBA_R27,
          cuerpo: { pregunta: "Con ingresos de $100,000 y costos de $60,000 calcula margen neto." },
        });
        expect(rEsc.status).toBe(200);
      } finally {
        await srv1.cerrar();
      }

      const srv2 = await levantarServidorApi(dirReinicio, false);
      try {
        const rMem = await llamarJson(srv2.puerto, "GET", "/api/v3/inteligencia/memoria-cognitiva", {
          ficha: FICHA_PRUEBA_R27,
        });
        expect(rMem.status).toBe(200);
        const totales = rMem.json.totales as { episodiosRegistrados: number };
        expect(totales.episodiosRegistrados).toBeGreaterThanOrEqual(1);
      } finally {
        await srv2.cerrar();
      }
    } finally {
      rmSync(dirReinicio, { recursive: true, force: true });
    }
  });

  it("aplica seguridad estricta en los 4 endpoints R27: 401 sin ficha, RBAC miembro 200 / invitado 403 y Direct Law 403", async () => {
    const puerto = srvPrincipal!.puerto;

    // 1. 401 sin autenticación
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/memoria-cognitiva")).status).toBe(401);
    expect(
      (await llamarJson(puerto, "POST", "/api/v3/inteligencia/escalera", { cuerpo: { pregunta: "2+2" } })).status,
    ).toBe(401);
    expect(
      (await llamarJson(puerto, "POST", "/api/v3/inteligencia/investigar", { cuerpo: { tema: "WASM" } })).status,
    ).toBe(401);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
          cuerpo: { tipo: "tablero-comparativo", titulo: "T", datos: { unidad: "", barras: [] } },
        })
      ).status,
    ).toBe(401);

    // 2. RBAC: miembro 200, invitado 403
    const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
      const inv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
        ficha: FICHA_PRUEBA_R27,
        cuerpo: { nombreSugerido: nombre, rol },
      });
      const canje = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
        cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
      });
      return String(canje.json.tokenSesionUsuario);
    };

    const fichaMiembro = await crearUsuario("Miembro R27", "miembro");
    const fichaInvitado = await crearUsuario("Invitado R27", "invitado");

    expect(
      (await llamarJson(puerto, "GET", "/api/v3/inteligencia/memoria-cognitiva", { ficha: fichaMiembro })).status,
    ).toBe(200);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/escalera", {
          ficha: fichaMiembro,
          cuerpo: { pregunta: "Calcula 50 + 50" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/investigar", {
          ficha: fichaMiembro,
          cuerpo: { tema: "Arquitectura local", buscarWeb: false },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
          ficha: fichaMiembro,
          cuerpo: {
            tipo: "tablero-comparativo",
            titulo: "Métricas",
            datos: { unidad: "%", barras: [{ etiqueta: "A", valor: 80 }, { etiqueta: "B", valor: 95 }] },
          },
        })
      ).status,
    ).toBe(200);

    // Invitado bloqueado 403 en todos los endpoints R27
    expect(
      (await llamarJson(puerto, "GET", "/api/v3/inteligencia/memoria-cognitiva", { ficha: fichaInvitado })).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/escalera", {
          ficha: fichaInvitado,
          cuerpo: { pregunta: "Calcula 1 + 1" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/investigar", {
          ficha: fichaInvitado,
          cuerpo: { tema: "Test", buscarWeb: false },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
          ficha: fichaInvitado,
          cuerpo: { tipo: "tablero-comparativo", titulo: "X", datos: { unidad: "", barras: [] } },
        })
      ).status,
    ).toBe(403);

    // 3. Direct Law -> 403 fail-closed en los 3 POST nuevos
    const dirDirect = mkdtempSync(path.join(os.tmpdir(), "esme-r27-direct-"));
    const srvDirect = await levantarServidorApi(dirDirect, true);
    try {
      expect(
        (
          await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/escalera", {
            ficha: FICHA_PRUEBA_R27,
            cuerpo: { pregunta: "Calcula 10 + 10" },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/investigar", {
            ficha: FICHA_PRUEBA_R27,
            cuerpo: { tema: "WASM", buscarWeb: false },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/artefacto", {
            ficha: FICHA_PRUEBA_R27,
            cuerpo: { tipo: "simulador-financiero", titulo: "S", datos: { ingresos: 100, costos: 50 } },
          })
        ).status,
      ).toBe(403);
    } finally {
      await srvDirect.cerrar();
      rmSync(dirDirect, { recursive: true, force: true });
    }
  });

  it("Red-Team EXTREMO R27: SQLi/symlinks SQLite, SSRF/302/fuga-claves Adaptador+Escalera, escape U+2028/script Artefactos+Co-STORM y redacción dual + DoS en rutas HTTP", async () => {
    const puerto = srvPrincipal!.puerto;
    const claveSintetica = ["sk", "ant", "api03", "fedcba0987654321fedcba098765"].join("-");

    // 1. SQLite WAL: SQLi parametrizada + rechazo fail-closed de symlink roto, directorio symlink y mente_v2
    const dirRt = mkdtempSync(path.join(os.tmpdir(), "esme-r27-redteam-"));
    try {
      const almacen = crearAlmacenCognitivoAce({ rutaArchivo: path.join(dirRt, "ok.sqlite") });
      try {
        const sqli = "'; DROP TABLE hechos_semanticos; --";
        const rUp = almacen.upsertHechoSemantico({
          entidad: sqli,
          atributo: "puerto' OR '1'='1",
          valor: "3840; DELETE FROM reglas_ace;",
        });
        expect(rUp.ok).toBe(true);
        const enc = almacen.buscarHechosSemanticos("DROP TABLE hechos_semanticos");
        expect(enc.length).toBeGreaterThanOrEqual(1);
        expect(almacen.obtenerResumenCognitivo().totales.hechosActivos).toBeGreaterThanOrEqual(1);
        expect(JSON.stringify(almacen.obtenerResumenCognitivo())).not.toContain(os.homedir());

        // Snapshot válido con SHA-256 adulterado -> rechazado
        const snap = almacen.exportarSnapshotPortable();
        expect(almacen.importarSnapshotPortable({ ...snap, sha256: "0".repeat(64) }).ok).toBe(false);
      } finally {
        almacen.cerrar();
      }

      // Dangling symlink (archivo destino no existe) -> rechazado fail-closed
      const enlaceRoto = path.join(dirRt, "roto.sqlite");
      symlinkSync(path.join(dirRt, "objetivo-inexistente.sqlite"), enlaceRoto);
      expect(() => crearAlmacenCognitivoAce({ rutaArchivo: enlaceRoto })).toThrow(/symlink|rechazada/i);

      // Directorio padre symlink -> rechazado fail-closed
      const dirReal = path.join(dirRt, "real");
      const dirEnlace = path.join(dirRt, "enlace-dir");
      mkdirSync(dirReal, { recursive: true });
      symlinkSync(dirReal, dirEnlace);
      expect(() => crearAlmacenCognitivoAce({ rutaArchivo: path.join(dirEnlace, "bd.sqlite") })).toThrow(
        /symlink|rechazada/i,
      );

      // Ruta protegida mente_v2 -> rechazada fail-closed
      expect(() =>
        crearAlmacenCognitivoAce({ rutaArchivo: path.join(dirRt, "mente_v2", "mem.db") }),
      ).toThrow(/protegido|rechazada/i);
    } finally {
      rmSync(dirRt, { recursive: true, force: true });
    }

    // 2. Adaptador OpenAI Local/Nube: anti-SSRF (IPv6-mapped, nip.io, puertos raros, creds, DNS inválido, 302) y 0 fuga de clave
    expect(validarEndpointModeloCompatible("http://[::ffff:169.254.169.254]:11434/v1/chat/completions").permitida).toBe(false);
    expect(validarEndpointModeloCompatible("http://127.0.0.1.nip.io:11434/v1/chat/completions").permitida).toBe(false);
    expect(validarEndpointModeloCompatible("http://127.0.0.1:22/v1/chat/completions").permitida).toBe(false);
    expect(validarEndpointModeloCompatible("https://user:pass@api.openai.com/v1/chat/completions").permitida).toBe(false);

    const rDnsIpv6 = await invocarModeloCompatible(
      {
        endpoint: "https://api.openai.com/v1/chat/completions",
        modelo: "gpt-4o-mini",
        prompt: "Hola",
        apiKey: claveSintetica,
      },
      {
        resolverDns: async () => ["::ffff:169.254.169.254"],
        fetchImpl: async () => new Response("{}", { status: 200 }),
      },
    );
    expect(rDnsIpv6.ok).toBe(false);
    expect(JSON.stringify(rDnsIpv6)).not.toContain(claveSintetica);

    const rDnsInvalida = await invocarModeloCompatible(
      {
        endpoint: "https://api.openai.com/v1/chat/completions",
        modelo: "gpt-4o-mini",
        prompt: "Hola",
        apiKey: claveSintetica,
      },
      {
        resolverDns: async () => ["ip-invalida-poison"],
        fetchImpl: async () => new Response("{}", { status: 200 }),
      },
    );
    expect(rDnsInvalida.ok).toBe(false);

    const rRedir = await invocarModeloCompatible(
      {
        endpoint: "https://api.openai.com/v1/chat/completions",
        modelo: "gpt-4o-mini",
        prompt: "Hola",
        apiKey: claveSintetica,
      },
      {
        fetchImpl: async () => new Response("", { status: 302, headers: { location: "http://169.254.169.254/latest" } }),
      },
    );
    expect(rRedir.ok).toBe(false);
    expect(rRedir.error).toMatch(/302|Redirección/i);
    expect(JSON.stringify(rRedir)).not.toContain(claveSintetica);

    // Escalera: bloqueo de seguridad en Peldaño 0 corta fail-closed SIN escalar a LLMs (0 invocaciones)
    let llamadasModelo = 0;
    const rEscAtaque = await ejecutarEscaleraVerificada(
      {
        pregunta: "```python\nprint(open('/etc/passwd').read())\n```",
        permitirNube: true,
      },
      {
        invocarModelo: async () => {
          llamadasModelo++;
          return {
            ok: true,
            proveedor: "openai",
            modelo: "gpt-4o",
            texto: "nunca debe llamarse",
            fichasEntrada: 1,
            fichasSalida: 1,
            costeUsd: 0.01,
            duracionMs: 1,
          };
        },
      },
    );
    expect(rEscAtaque.ok).toBe(false);
    expect(rEscAtaque.peldanoGanador).toBe(0);
    expect(rEscAtaque.trazaEscalera.length).toBe(1);
    expect(llamadasModelo).toBe(0);

    // Escalera Best-of-N redacta secretos incluso dentro de codigoGanador y candidatosBestOfN[].codigo
    const rEscSec = await ejecutarEscaleraVerificada(
      {
        pregunta: "Devuelve suma simple",
        forzarBestOfN: true,
        candidatosBestOfNPersonalizados: [
          {
            etiqueta: "Cand A",
            casa: "test",
            estrategia: "directa",
            lenguaje: "python",
            codigo: `# ${claveSintetica}\nprint(42)`,
          },
          {
            etiqueta: "Cand B",
            casa: "test",
            estrategia: "defensiva",
            lenguaje: "python",
            codigo: "print(42)",
          },
        ],
      },
      { env: { ANTHROPIC_API_KEY: claveSintetica } },
    );
    expect(JSON.stringify(rEscSec)).not.toContain(claveSintetica);

    // 3. Compilador de Artefactos + Co-STORM: ruptura </script>, U+2028/U+2029, javascript:, enfoque malicioso y nulls
    const payloadBreak = `</script><svg onload=alert(1)>\u2028\u2029${claveSintetica}`;
    const artXss = compilarArtefactoInteractivoSeguro({
      tipo: "matriz-investigacion",
      titulo: payloadBreak,
      tema: payloadBreak,
      perspectivas: [
        null as never,
        {
          id: "p1",
          rol: payloadBreak,
          enfoque: payloadBreak as never,
          preguntasClave: "no-array" as never,
          hallazgos: [payloadBreak],
          citasIndices: "no-array" as never,
        },
      ],
      contradicciones: [null as never],
      citas: [
        null as never,
        {
          indice: 1,
          titulo: payloadBreak,
          url: "javascript:alert(1)",
          extracto: payloadBreak,
        },
        {
          indice: 2,
          titulo: "Data URL",
          url: "data:text/html,<script>alert(1)</script>",
          extracto: "x",
        },
      ],
    });
    expect(artXss.cspEstricta).toBe(true);
    expect(artXss.html).toContain("connect-src 'none'");
    expect(artXss.html).not.toContain("</script><svg");
    expect(artXss.html).not.toContain("<svg onload");
    expect(artXss.html).not.toContain("\u2028");
    expect(artXss.html).not.toContain("\u2029");
    expect(artXss.html).not.toContain("javascript:alert");
    expect(artXss.html).not.toContain("data:text/html");
    expect(artXss.html).not.toContain(claveSintetica);

    const rStormSec = await ejecutarInvestigacionProfundaStorm({
      tema: "Auditoria de seguridad",
      buscarWeb: false,
      textosComparados: [
        `Fuente con secreto ${claveSintetica} en /home/operador-privado/secreto.txt`,
      ],
    });
    expect(JSON.stringify(rStormSec)).not.toContain(claveSintetica);
    expect(JSON.stringify(rStormSec)).not.toContain("/home/operador-privado");

    // 4. Rutas HTTP R27: redacción dual (tokenBearer + fichaMiembro) + validación DoS/malformados 400
    const inv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
      ficha: FICHA_PRUEBA_R27,
      cuerpo: { nombreSugerido: "Miembro RT27", rol: "miembro" },
    });
    const canje = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
      cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre: "Miembro RT27" },
    });
    const fichaMiembro = String(canje.json.tokenSesionUsuario);

    // Miembro incluye AMBOS tokens (su ficha + la del admin) en /artefacto, /investigar y /escalera -> 0 fugas
    const rArtDual = await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
      ficha: fichaMiembro,
      cuerpo: {
        tipo: "tablero-comparativo",
        titulo: `Tablero ${FICHA_PRUEBA_R27} ${fichaMiembro}`,
        datos: {
          unidad: "USD",
          barras: [{ etiqueta: `Serie ${FICHA_PRUEBA_R27} ${fichaMiembro}`, valor: 100 }],
        },
      },
    });
    expect(rArtDual.status).toBe(200);
    const serialArtDual = JSON.stringify(rArtDual.json);
    expect(serialArtDual).not.toContain(FICHA_PRUEBA_R27);
    expect(serialArtDual).not.toContain(fichaMiembro);

    const rInvDual = await llamarJson(puerto, "POST", "/api/v3/inteligencia/investigar", {
      ficha: fichaMiembro,
      cuerpo: {
        tema: `Tema ${FICHA_PRUEBA_R27} ${fichaMiembro}`,
        buscarWeb: false,
        textosComparados: [{ titulo: `T ${FICHA_PRUEBA_R27}`, extracto: `E ${fichaMiembro}` }],
      },
    });
    expect(rInvDual.status).toBe(200);
    const serialInvDual = JSON.stringify(rInvDual.json);
    expect(serialInvDual).not.toContain(FICHA_PRUEBA_R27);
    expect(serialInvDual).not.toContain(fichaMiembro);

    const rEscDual = await llamarJson(puerto, "POST", "/api/v3/inteligencia/escalera", {
      ficha: fichaMiembro,
      cuerpo: { pregunta: `Calcula 10 + 20 con ref ${FICHA_PRUEBA_R27} y ${fichaMiembro}` },
    });
    expect(rEscDual.status).toBe(200);
    const serialEscDual = JSON.stringify(rEscDual.json);
    expect(serialEscDual).not.toContain(FICHA_PRUEBA_R27);
    expect(serialEscDual).not.toContain(fichaMiembro);

    // DoS / Payloads malformados en /artefacto y /investigar -> 400 fail-closed (y [null] no crashea)
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
          ficha: fichaMiembro,
          cuerpo: {
            tipo: "tablero-comparativo",
            titulo: "Gigante",
            datos: { unidad: "u", barras: Array.from({ length: 80 }, (_, i) => ({ etiqueta: `b${i}`, valor: i })) },
          },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
          ficha: fichaMiembro,
          cuerpo: {
            tipo: "matriz-investigacion",
            titulo: "NoArray",
            datos: { perspectivas: "no-es-array" },
          },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/investigar", {
          ficha: fichaMiembro,
          cuerpo: {
            tema: "DoS textos",
            buscarWeb: false,
            textosComparados: Array.from({ length: 20 }, (_, i) => `t${i}`),
          },
        })
      ).status,
    ).toBe(400);

    const rArtNulls = await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
      ficha: fichaMiembro,
      cuerpo: {
        tipo: "matriz-investigacion",
        titulo: "Con nulls",
        datos: { perspectivas: [null], contradicciones: [null], citas: [null] },
      },
    });
    expect(rArtNulls.status).toBe(200);
    expect(rArtNulls.json.cspEstricta).toBe(true);
  });
});
