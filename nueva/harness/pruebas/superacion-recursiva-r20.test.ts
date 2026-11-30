import http from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_HISTORIAL_SUPERACION,
  VERSION_MOTOR_SUPERACION_V3,
  ejecutarCicloSuperacion,
  verificarReciboSuperacion,
  type NodoMenteSuperacionMin,
  type PuertoMenteSuperacion,
} from "../src/organismo/motor-superacion-recursiva.js";
import { PLANTILLAS_OFICIALES_R19 } from "../src/plantillas/motor-plantillas-vivas.js";
import {
  VERSION_API_ESTUDIO_V3,
  crearApiEstudioVivo,
} from "../src/servidor/api-estudio-vivo.js";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import type { PuenteCasasReales } from "../src/servidor/puente-casas-reales.js";

const temporales: string[] = [];

function crearTmp(prefijo: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefijo));
  temporales.push(dir);
  return dir;
}

afterEach(() => {
  while (temporales.length > 0) {
    rmSync(temporales.pop()!, { recursive: true, force: true });
  }
});

async function peticionJson(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  opciones: { readonly token?: string; readonly cuerpo?: unknown } = {},
): Promise<{ readonly status: number; readonly json: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (opciones.token) headers.Authorization = `Bearer ${opciones.token}`;
  if (opciones.cuerpo !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
    method: metodo,
    headers,
    body: opciones.cuerpo !== undefined ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

describe("Ronda 20 — Motor de Superación Recursiva Multi-Casa (4 fases reales)", () => {
  it("ejecuta las 4 fases reales adaptadas al mensaje, consulta Memoria, aplica juez ajeno !== autor y sella SHA-256", async () => {
    expect(VERSION_MOTOR_SUPERACION_V3).toMatch(/^3\.(2[0-9]|[3-9]\d)\./);

    const nodosMemoria: NodoMenteSuperacionMin[] = [
      {
        id: "hold-1",
        texto: "Nunca exponer credenciales ni aceptar permisos sin declaración previa.",
        nivel: "hold",
        dominio: "seguridad",
      },
      {
        id: "ctx-1",
        texto: "En el diseño de pagos y migraciones exigir respaldo reversible antes de escribir.",
        nivel: "context",
        dominio: "pagos",
      },
    ];
    const guardados: { texto: string; nivel: string; dominio?: string }[] = [];
    const menteMock: PuertoMenteSuperacion = {
      obtenerGrafo: () => ({ nodos: nodosMemoria }),
      recordar: (entrada) => {
        guardados.push(entrada);
        return { id: `ctx-new-${guardados.length}`, ...entrada };
      },
    };
    const pasosEmitidos: string[] = [];
    const fdrRegistros: Record<string, unknown>[] = [];

    const res = await ejecutarCicloSuperacion(
      {
        mensaje: "Diseña una migración segura de facturas y permisos RBAC para clientes empresariales",
        usarMotoresReales: false,
      },
      {
        menteViva: menteMock,
        plantillaActiva: PLANTILLAS_OFICIALES_R19.find((p) => p.id === "estudio-multipista"),
        onPaso: (p) => pasosEmitidos.push(p.paso),
        onRegistrarFdr: (d) => fdrRegistros.push(d),
      },
    );

    expect(res.ok).toBe(true);
    expect(res.cicloId).toMatch(/^sup-/);
    expect(res.objetivoAmpliado).toContain("migración segura de facturas");
    expect(res.recuerdosAplicados.length).toBeGreaterThanOrEqual(2);
    expect(res.pistas).toHaveLength(4);
    expect(res.pistas.map((p) => p.rol)).toEqual(["autor", "contraste", "juez-ajeno", "sintesis"]);

    // Invariante crítico: el juez ajeno JAMÁS es el mismo proveedor que el autor
    const pistaAutor = res.pistas.find((p) => p.rol === "autor")!;
    const pistaContraste = res.pistas.find((p) => p.rol === "contraste")!;
    expect(pistaAutor.proveedor).not.toBe(pistaContraste.proveedor);
    expect(res.criticaJuezAjeno.proveedorJuez).not.toBe(pistaAutor.proveedor);
    expect(res.criticaJuezAjeno.debilidadesCazadas.length).toBeGreaterThanOrEqual(2);
    expect(res.criticaJuezAjeno.mejorasAplicadas.length).toBeGreaterThanOrEqual(2);
    expect(res.criticaJuezAjeno.puntuacionSuperada).toBeGreaterThan(res.criticaJuezAjeno.puntuacionInicial);
    expect(res.ejesEvaluados).toHaveLength(5);

    // Recibo SHA-256 verificable y sensible a manipulación
    expect(res.reciboSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(verificarReciboSuperacion(res)).toBe(true);
    expect(verificarReciboSuperacion({ ...res, respuestaSuperada: `${res.respuestaSuperada} ALTERADO` })).toBe(false);

    // Auto-aprendizaje guardado exclusivamente como `context` en dominio `superacion`
    expect(guardados).toHaveLength(1);
    expect(guardados[0]?.nivel).toBe("context");
    expect(guardados[0]?.dominio).toBe("superacion");
    expect(pasosEmitidos).toHaveLength(4);
    expect(fdrRegistros).toHaveLength(1);
  });

  it("adapta el análisis al contenido real del mensaje (dos solicitudes distintas producen resultados distintos) y redacta secretos", async () => {
    const rA = await ejecutarCicloSuperacion({
      mensaje: "Mejora el contraste WCAG de la portada editorial en celular de 390px",
    });
    const secretoAntPrueba = ["sk-ant", "api03-SECRET1234567890abcdef"].join("-");
    const rB = await ejecutarCicloSuperacion({
      mensaje: `Optimiza el caché de consultas para reducir latencia p95 y evitar 429 con ${secretoAntPrueba}`,
    });

    expect(rA.ok).toBe(true);
    expect(rB.ok).toBe(true);
    expect(rA.respuestaSuperada).not.toBe(rB.respuestaSuperada);
    expect(rA.objetivoAmpliado).toContain("interfaz");
    expect(rB.objetivoAmpliado).toContain("rendimiento");
    // Jamás filtrar secretos en salida ni en lección guardada
    expect(JSON.stringify(rB)).not.toContain("SECRET1234567890abcdef");
  });

  it("cuando usarMotoresReales=true lanza 2 proveedores distintos en paralelo con Promise.all y mide tiempos reales", async () => {
    const casasLlamadas: string[] = [];
    const puenteMock: PuenteCasasReales = {
      detectarClis: () => [
        { nombre: "claude", casa: "anthropic", ruta: "/usr/bin/claude", disponible: true },
        { nombre: "gemini", casa: "google", ruta: "/usr/bin/gemini", disponible: true },
      ],
      ejecutarConRelevo: async (req) => {
        casasLlamadas.push(String(req.casaPreferida));
        await new Promise((r) => setTimeout(r, 15));
        const casa = req.casaPreferida === "google" ? "google" : "anthropic";
        return {
          ok: true,
          turnoId: "t-mock",
          casaUsada: casa,
          cliUsado: casa === "google" ? "gemini" : "claude",
          modeloEtiqueta: casa === "google" ? "gemini-cli/pro" : "claude-code/sonnet",
          texto: `Análisis real de ${casa} para el despliegue aislado sin cortes.`,
          duracionMs: 15,
          relevado: false,
          intentos: [],
          pasos: [],
        };
      },
      registrarLatenciaCasa: () => undefined,
      obtenerSparklines: () => [],
      obtenerCooldownsActivos: () => [],
    };

    const res = await ejecutarCicloSuperacion(
      { mensaje: "Prepara el despliegue con rollback cero cortes", usarMotoresReales: true },
      { puenteCasas: puenteMock },
    );

    expect(res.ok).toBe(true);
    expect(res.modoEjecucion).toBe("motores-reales");
    expect(new Set(casasLlamadas)).toEqual(new Set(["anthropic", "google"]));
    const autor = res.pistas.find((p) => p.rol === "autor")!;
    const contraste = res.pistas.find((p) => p.rol === "contraste")!;
    expect(autor.proveedor).toBe("anthropic");
    expect(contraste.proveedor).toBe("google");
    expect(autor.finMs).toBeGreaterThan(autor.inicioMs);
    expect(res.criticaJuezAjeno.proveedorJuez).not.toBe(autor.proveedor);
    expect(verificarReciboSuperacion(res)).toBe(true);
  });

  it("en Ley Directa no persiste lecciones en Memoria y rechaza mensajes vacíos fail-closed", async () => {
    const guardados: unknown[] = [];
    const resVacio = await ejecutarCicloSuperacion({ mensaje: "   \x00  " });
    expect(resVacio.ok).toBe(false);

    const resDirect = await ejecutarCicloSuperacion(
      { mensaje: "Revisa la política de despliegue seguro" },
      {
        enLeyDirecta: true,
        menteViva: {
          obtenerGrafo: () => ({ nodos: [] }),
          recordar: (e) => {
            guardados.push(e);
            return e;
          },
        },
      },
    );
    expect(resDirect.ok).toBe(true);
    expect(guardados).toHaveLength(0);
    expect(resDirect.leccionGuardadaEnMemoria).toContain("Ley Directa");
  });
});

describe("Ronda 20 — Endpoints HTTP `/api/v3/superar` y `/api/v3/superar/historial` (v3.20.0, RBAC, Direct Law)", () => {
  it("expone v3.20.0, ejecuta ciclos, conserva tope de 20 en historial, aplica RBAC y bloquea 403 en direct-law", async () => {
    const dirTmp = crearTmp("esme-r20-api-");
    const tokenAdmin = "esme-r20-token-admin-abcdef0123456789";
    const organismo = crearOrganismoEsme({
      raizDatos: path.join(dirTmp, "organismo"),
    });
    const manejador = crearApiEstudioVivo({
      organismo,
      dirDatos: path.join(dirTmp, "api"),
      tokenBearer: tokenAdmin,
      intervaloLatidoMs: 30_000,
    });
    const srv = http.createServer((req, res) => {
      void manejador.manejarPeticion(req, res).then((manejada: boolean) => {
        if (!manejada && !res.writableEnded) {
          res.writeHead(404);
          res.end();
        }
      });
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    const puerto = (srv.address() as AddressInfo).port;

    try {
      // 0. Versión >= 3.20.0
      expect(VERSION_API_ESTUDIO_V3).toMatch(/^3\.(2[0-9]|[3-9]\d)\./);
      const rEst = await peticionJson(puerto, "GET", "/api/v3/estado", { token: tokenAdmin });
      expect(rEst.status).toBe(200);
      expect(rEst.json.version).toBe(VERSION_API_ESTUDIO_V3);

      // 1. Sin auth -> 401
      expect((await peticionJson(puerto, "GET", "/api/v3/superar/historial")).status).toBe(401);
      expect((await peticionJson(puerto, "POST", "/api/v3/superar", { cuerpo: { mensaje: "hola" } })).status).toBe(401);

      // 2. Mensaje vacío -> 400
      const rBad = await peticionJson(puerto, "POST", "/api/v3/superar", {
        token: tokenAdmin,
        cuerpo: { mensaje: "   " },
      });
      expect(rBad.status).toBe(400);

      // 3. POST /api/v3/superar exitoso con redacción de secretos y verificación SHA-256
      const secretoGhpPrueba = ["ghp", "secret0123456789abcdefghijkl"].join("_");
      const rSup = await peticionJson(puerto, "POST", "/api/v3/superar", {
        token: tokenAdmin,
        cuerpo: {
          mensaje: `Audita el aislamiento de la tienda y protege contra ${secretoGhpPrueba}`,
          usarMotoresReales: false,
          plantillaId: "auditoria-ciega",
        },
      });
      expect(rSup.status).toBe(200);
      expect(rSup.json.ok).toBe(true);
      expect(String(rSup.json.reciboSha256)).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(rSup.json)).not.toContain(secretoGhpPrueba);
      expect((rSup.json.pistas as unknown[]).length).toBe(4);

      // 4. GET /api/v3/superar/historial refleja el ciclo y respeta el tope de 20
      for (let i = 0; i < MAX_HISTORIAL_SUPERACION + 2; i++) {
        const rLoop = await peticionJson(puerto, "POST", "/api/v3/superar", {
          token: tokenAdmin,
          cuerpo: { mensaje: `Mejora iterativa número ${i + 1} sobre arquitectura modular` },
        });
        expect(rLoop.status).toBe(200);
      }
      const rHist = await peticionJson(puerto, "GET", "/api/v3/superar/historial", { token: tokenAdmin });
      expect(rHist.status).toBe(200);
      expect(rHist.json.total).toBe(MAX_HISTORIAL_SUPERACION);
      expect((rHist.json.ciclos as unknown[]).length).toBe(MAX_HISTORIAL_SUPERACION);

      // 5. RBAC: invitado 403, miembro 200
      const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
        const inv = await peticionJson(puerto, "POST", "/api/v3/equipo/invitar", {
          token: tokenAdmin,
          cuerpo: { nombreSugerido: nombre, rol },
        });
        const canje = await peticionJson(puerto, "POST", "/api/v3/equipo/canjear", {
          cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
        });
        return String(canje.json.tokenSesionUsuario);
      };

      const tokInvitado = await crearUsuario("Invitado R20", "invitado");
      const tokMiembro = await crearUsuario("Miembro R20", "miembro");
      const tokMiembroB = await crearUsuario("Miembro B R20", "miembro");

      expect((await peticionJson(puerto, "GET", "/api/v3/superar/historial", { token: tokInvitado })).status).toBe(403);
      expect(
        (await peticionJson(puerto, "POST", "/api/v3/superar", { token: tokInvitado, cuerpo: { mensaje: "test" } })).status,
      ).toBe(403);

      // Aislamiento multi-usuario del historial: miembro no ve ciclos del admin ni de otro miembro
      const rHistMiembroInicial = await peticionJson(puerto, "GET", "/api/v3/superar/historial", { token: tokMiembro });
      expect(rHistMiembroInicial.status).toBe(200);
      expect(rHistMiembroInicial.json.total).toBe(0);

      const rMiembroA = await peticionJson(puerto, "POST", "/api/v3/superar", {
        token: tokMiembro,
        cuerpo: { mensaje: "Propón mejoras editoriales privadas para la vista de documentos" },
      });
      expect(rMiembroA.status).toBe(200);

      const rHistMiembroA = await peticionJson(puerto, "GET", "/api/v3/superar/historial", { token: tokMiembro });
      expect(rHistMiembroA.json.total).toBe(1);
      const rHistMiembroB = await peticionJson(puerto, "GET", "/api/v3/superar/historial", { token: tokMiembroB });
      expect(rHistMiembroB.status).toBe(200);
      expect(rHistMiembroB.json.total).toBe(0);

      // 6. Direct Law -> 403 en POST /api/v3/superar incluso para admin
      organismo.sincronizarLeyVuelo({ integridadIntacta: false });
      const rDirect = await peticionJson(puerto, "POST", "/api/v3/superar", {
        token: tokenAdmin,
        cuerpo: { mensaje: "Intento en Ley Directa" },
      });
      expect(rDirect.status).toBe(403);
    } finally {
      await manejador.cerrar();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});
