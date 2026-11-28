import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sellarRecibo, type ReciboDirigir, type ReciboSinHuella } from "../src/dirigir/recibo.js";
import {
  DiarioFlota,
  ErrorArenaFlota,
  ErrorDiarioFlota,
  ErrorGrafoFlota,
  ejecutarArenaMultiCasa,
  ejecutarGrafoFlota,
  fusionarPruebasMultiCasa,
  patronesPropiedadSeSolapan,
  resolverNombreSinColision,
  validarGrafoFlota,
  type NodoGrafoFlota,
} from "../src/flota/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { fabricaDe, guionDe, lectorDeMentira, SIN_OBJECIONES } from "./ayudas/dirigir.js";
import { reciboDeEjemplo } from "./ayudas/recibo-ejemplo.js";
import { escribirTodo, git } from "./ayudas/temporales.js";

const TMP_FLOTA = "/tmp/esme-swarm-flota";

async function crearSubdir(prefijo: string): Promise<string> {
  await mkdir(TMP_FLOTA, { recursive: true });
  return await mkdtemp(path.join(TMP_FLOTA, prefijo));
}

async function crearRepoPrueba(ficheros: Record<string, string>): Promise<string> {
  const dir = await crearSubdir("repo-");
  git(dir, "init", "-q", "-b", "principal");
  await escribirTodo(dir, ficheros);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "inicial");
  return dir;
}

/** Módulo con dos funciones independientes (`dentro` y `clasificar`) para probar sinergia real multi-casa. */
const REGLAS_JS = [
  "export function dentro(x, min, max) {",
  "  return x >= min && x <= max;",
  "}",
  "export function clasificar(n) {",
  "  if (n < 0) return -1;",
  "  if (n === 0) return 0;",
  "  if (n > 10) return 2;",
  "  return 1;",
  "}",
  "",
].join("\n");

const REGLAS_BASE_TEST_JS = [
  'import test from "node:test";',
  'import assert from "node:assert/strict";',
  'import { dentro, clasificar } from "./reglas.js";',
  'test("humo base", () => {',
  "  assert.equal(dentro(5, 1, 10), true);",
  "  assert.equal(clasificar(5), 1);",
  "});",
  "",
].join("\n");

const PROYECTO_REGLAS: Record<string, string> = {
  "package.json": JSON.stringify(
    { name: "demo-flota", private: true, type: "module", scripts: { test: "node --test" } },
    null,
    2,
  ),
  "reglas.js": REGLAS_JS,
  "reglas.test.js": REGLAS_BASE_TEST_JS,
};

function fabricarReciboArena(opts: {
  id: string;
  modelo: string;
  atrapadasFM: number;
  juzgadasFM: number;
  costeUSD: number;
  duracionMs: number;
  mismaCasaLector?: boolean;
  objecionesSinContestar?: number;
  pruebasVeredicto?: "comprobado" | "no-paso";
  nivel?: ReciboDirigir["veredicto"]["nivel"];
  carpetaIntacta?: boolean;
}): ReciboDirigir {
  const base = reciboDeEjemplo();
  const { huella: _h, ...sinHuella } = base;
  const pct = opts.juzgadasFM > 0 ? opts.atrapadasFM / opts.juzgadasFM : 0;
  const veredictoNivel = opts.nivel ?? (pct >= 0.8 ? "comprobado-con-fuerza" : "comprobado-verde-flojo");
  const objeciones = Array.from({ length: opts.objecionesSinContestar ?? 0 }, (_, i) => ({
    id: `O${i + 1}`,
    archivo: "reglas.js",
    linea: 2,
    texto: `objeción ${i + 1}`,
    ronda: 1,
    estado: "sin-contestar" as const,
  }));
  const modificado: ReciboSinHuella = {
    ...sinHuella,
    id: opts.id,
    reparto: { ...sinHuella.reparto, elegida: opts.modelo },
    comprobacion: {
      ...sinHuella.comprobacion,
      pruebas: {
        ...sinHuella.comprobacion.pruebas,
        veredicto: opts.pruebasVeredicto ?? "comprobado",
      },
      integridad: {
        ...sinHuella.comprobacion.integridad,
        carpetaIntacta: opts.carpetaIntacta ?? true,
      },
      guardas: [{ intento: 1, ok: true, violaciones: [], restauradas: [] }],
      fuerza: {
        ...(sinHuella.comprobacion.fuerza as Exclude<ReciboDirigir["comprobacion"]["fuerza"], { sinDato: true }>),
        fueraDeMuestra: {
          ...((sinHuella.comprobacion.fuerza as Exclude<ReciboDirigir["comprobacion"]["fuerza"], { sinDato: true }>)
            .fueraDeMuestra as Exclude<
            Exclude<ReciboDirigir["comprobacion"]["fuerza"], { sinDato: true }>["fueraDeMuestra"],
            { sinDato: true }
          >),
          despues: {
            ...((sinHuella.comprobacion.fuerza as Exclude<ReciboDirigir["comprobacion"]["fuerza"], { sinDato: true }>)
              .fueraDeMuestra as Exclude<
              Exclude<ReciboDirigir["comprobacion"]["fuerza"], { sinDato: true }>["fueraDeMuestra"],
              { sinDato: true }
            >).despues,
            archivos: [
              {
                archivo: "reglas.js",
                estado: "medido",
                total: opts.juzgadasFM,
                atrapadas: opts.atrapadasFM,
                vivas: Math.max(0, opts.juzgadasFM - opts.atrapadasFM),
                sinJuzgar: 0,
                juzgadas: opts.juzgadasFM,
                porcentaje: pct,
                intervalo: { bajo: Math.max(0, pct - 0.1), alto: Math.min(1, pct + 0.05) },
                candidatas: opts.juzgadasFM,
                limitadoPorTope: false,
              },
            ],
          },
        },
      },
    },
    lector: {
      ...sinHuella.lector,
      ejecutado: true,
      mismaCasa: opts.mismaCasaLector ?? false,
      objeciones,
    },
    totales: {
      ...sinHuella.totales,
      costePagadoUSD: opts.costeUSD,
      costeListaUSD: opts.costeUSD,
      duracionMs: opts.duracionMs,
    },
    veredicto: {
      ...sinHuella.veredicto,
      nivel: veredictoNivel,
    },
  };
  return sellarRecibo(modificado);
}

beforeAll(async () => {
  await mkdir(TMP_FLOTA, { recursive: true });
});

afterAll(async () => {
  await rm(TMP_FLOTA, { recursive: true, force: true });
});

describe("1. DiarioFlota append-only con cursor `after` e integridad SHA-256", () => {
  it("anexa eventos encadenados, redacta secretos, soporta cursores `after` y detecta manipulación o symlinks", async () => {
    const dir = await crearSubdir("diario-");
    const ruta = path.join(dir, "flota.jsonl");
    const d1 = DiarioFlota.abrir(ruta);

    const e1 = await d1.anexar({
      flotaId: "f-1",
      tipo: "flota.iniciada",
      datos: { nota: "OPENAI_API_KEY=sk-1234567890abcdef123456 y postgres://admin:secreto99@db.local:5432/prod" },
    });
    const e2 = await d1.anexar({ flotaId: "f-1", tipo: "nodo.iniciado", nodoId: "n1", datos: { modelo: "claude-code/sonnet" } });
    const e3 = await d1.anexar({ flotaId: "f-1", tipo: "nodo.completado", nodoId: "n1", datos: { resultado: "ok", costeUSD: 0.02 } });
    expect([e1.seq, e2.seq, e3.seq]).toEqual([1, 2, 3]);
    expect(e2.sha256Prev).toBe(e1.sha256);
    expect(e3.sha256Prev).toBe(e2.sha256);

    // Verifica que el fichero en disco no filtró secretos en claro (incluyendo claves/valores de objeto, JSON embebido y nombres de clave sensibles — #81.1A).
    const compartido = { etiqueta: "nodo-compartido", cuenta: 7 };
    const e4 = await d1.anexar({
      flotaId: "f-1",
      tipo: "nodo.completado",
      nodoId: "n2",
      datos: {
        OPENAI_API_KEY: "CANARIO_OBJ_KEY_9999",
        password: "SuperPasswordPlaintext9999",
        apiKey: "CANARIO_CAMEL_8888",
        jsonStr: '{"OPENAI_API_KEY": "CANARIO_JSON_7777"}',
        "sk-ant-api03-KEY_NAME_SECRET_9999": "ok",
        // Regresión #81.1B: objeto compartido no cíclico NO debe corromperse a "[CICLO]"
        primero: compartido,
        segundo: compartido,
      },
    });
    expect(e4.datos["primero"]).toEqual(compartido);
    expect(e4.datos["segundo"]).toEqual(compartido);

    const crudo = await readFile(ruta, "utf8");
    expect(crudo).not.toContain("sk-1234567890abcdef123456");
    expect(crudo).not.toContain("secreto99");
    expect(crudo).not.toContain("CANARIO_OBJ_KEY_9999");
    expect(crudo).not.toContain("SuperPasswordPlaintext9999");
    expect(crudo).not.toContain("CANARIO_CAMEL_8888");
    expect(crudo).not.toContain("CANARIO_JSON_7777");
    expect(crudo).not.toContain("KEY_NAME_SECRET_9999");

    // Reapertura y lectura incremental con cursor `after`.
    const d2 = DiarioFlota.abrir(ruta);
    const pag1 = d2.leer({ after: 0, limite: 2 });
    expect(pag1.eventos.map((e) => e.seq)).toEqual([1, 2]);
    expect(pag1.ultimoSeq).toBe(2);
    expect(pag1.hayMas).toBe(true);
    const pag2 = d2.leer({ after: pag1.ultimoSeq, limite: 2 });
    expect(pag2.eventos.map((e) => e.seq)).toEqual([3, 4]);
    expect(pag2.hayMas).toBe(false);
    expect(pag2.eventos[1]!.datos["segundo"]).toEqual(compartido);

    // Manipulación en disco -> falla cerrado.
    const alterado = crudo.replace('"resultado":"ok"', '"resultado":"hackeado"');
    await writeFile(ruta, alterado, "utf8");
    expect(() => DiarioFlota.abrir(ruta)).toThrow(ErrorDiarioFlota);

    // Rechaza symlinks y permisos 0666.
    const rutaOk = path.join(dir, "permisos.jsonl");
    const dPerm = DiarioFlota.abrir(rutaOk);
    await dPerm.anexar({ flotaId: "f-p", tipo: "flota.iniciada" });
    await chmod(rutaOk, 0o666);
    expect(() => DiarioFlota.abrir(rutaOk)).toThrow(ErrorDiarioFlota);

    const rutaLink = path.join(dir, "enlace.jsonl");
    await symlink(ruta, rutaLink);
    expect(() => DiarioFlota.abrir(rutaLink)).toThrow(ErrorDiarioFlota);
  });
});

describe("2. Arena Multi-Casa en Paralelo (src/flota/arena.ts)", () => {
  it("rechaza arenas de una sola casa o presupuestos inválidos", async () => {
    const repo = await crearRepoPrueba(PROYECTO_REGLAS);
    const datos = await crearSubdir("arena-val-");
    await expect(
      ejecutarArenaMultiCasa({
        carpeta: repo,
        objetivo: "Refuerza reglas.js",
        clase: "reforzar",
        datos,
        candidatos: [{ modelo: "claude-code/sonnet" }, { modelo: "claude-code/haiku" }],
      }),
    ).rejects.toThrow(ErrorArenaFlota);
    await expect(
      ejecutarArenaMultiCasa({
        carpeta: repo,
        objetivo: "Refuerza reglas.js",
        clase: "reforzar",
        datos,
        presupuestoMaxUSD: -1,
        candidatos: [{ modelo: "claude-code/sonnet" }, { modelo: "gemini-cli/gemini-2.5-pro" }],
      }),
    ).rejects.toThrow(ErrorArenaFlota);
  });

  it("selecciona ganador determinista por Guardián, Wilson fuera de muestra, lector cruzado, coste y duración, y pausa por presupuesto sin destruir trabajo", async () => {
    const repo = await crearRepoPrueba(PROYECTO_REGLAS);
    const datos = await crearSubdir("arena-pres-");
    const diario = DiarioFlota.abrir(path.join(datos, "arena.jsonl"));

    let llamadas = 0;
    const ejecutados: string[] = [];

    // 3 candidatos de 3 casas distintas con `paralelo: 1` y presupuesto duro `0.20 USD`:
    // - Candidato 1 (anthropic): $0.12 (Wilson 18/20) -> completa
    // - Candidato 2 (google): $0.10 (acumulado $0.22 >= $0.20, Wilson 19/20) -> completa y PAUSA antes del 3º
    // - Candidato 3 (opencode): queda `pendiente-presupuesto` SIN perder los 2 completados
    const ejecutor = async (ctx: { id: string; modelo: string; casa: string }) => {
      llamadas++;
      ejecutados.push(ctx.id);
      if (ctx.casa === "anthropic") {
        return {
          recibo: fabricarReciboArena({
            id: "r-anth",
            modelo: ctx.modelo,
            atrapadasFM: 18,
            juzgadasFM: 20,
            costeUSD: 0.12,
            duracionMs: 1200,
          }),
          costeRealUSD: 0.12,
          duracionMs: 1200,
        };
      }
      if (ctx.casa === "google") {
        return {
          recibo: fabricarReciboArena({
            id: "r-goog",
            modelo: ctx.modelo,
            atrapadasFM: 19,
            juzgadasFM: 20,
            costeUSD: 0.10,
            duracionMs: 950,
          }),
          costeRealUSD: 0.10,
          duracionMs: 950,
        };
      }
      // opencode: descalificado por guardián en la reanudación (para comprobar descalificación objetiva)
      return {
        recibo: fabricarReciboArena({
          id: "r-open",
          modelo: ctx.modelo,
          atrapadasFM: 20,
          juzgadasFM: 20,
          costeUSD: 0.05,
          duracionMs: 600,
        }),
        selloGuardian: {
          version: 1 as const,
          algoritmo: "hmac-sha256" as const,
          ok: false,
          huellaManifiesto: "a".repeat(64),
          huellaEvaluacion: "b".repeat(64),
          baseEjecutadas: 2,
          ejecutadas: 1,
          baseSaltadas: 0,
          saltadas: 1,
          origenConteo: "salida-corredor" as const,
          permitirCambiarPruebasBase: false,
          violaciones: 1,
          advertencias: [],
          firma: "c".repeat(64),
        },
        costeRealUSD: 0.05,
        duracionMs: 600,
      };
    };

    const candidatos = [
      { id: "c-anthropic", modelo: "claude-code/sonnet", casa: "anthropic" as const },
      { id: "c-google", modelo: "gemini-cli/gemini-2.5-pro", casa: "google" as const },
      { id: "c-opencode", modelo: "opencode-cli/deepseek", casa: "opencode" as const },
    ];

    const pausa = await ejecutarArenaMultiCasa({
      carpeta: repo,
      objetivo: "Refuerza reglas.js",
      clase: "reforzar",
      datos,
      raizTemporal: await crearSubdir("arena-tmp-"),
      candidatos,
      paralelo: 1,
      presupuestoMaxUSD: 0.20,
      diario,
      ejecutorCandidato: ejecutor,
    });

    expect(pausa.estado).toBe("pausada-presupuesto");
    expect(pausa.carpetaRealIntacta).toBe(true);
    expect(pausa.pendientes.map((p) => p.id)).toEqual(["c-opencode"]);
    expect(pausa.decisionPresupuesto?.opciones).toContain("continuar-ampliando-presupuesto");
    expect(pausa.ganador?.id).toBe("c-google"); // ganador provisional preservado
    expect(llamadas).toBe(2);

    // Reanudamos ampliando presupuesto: NO repite c-anthropic ni c-google, solo ejecuta c-opencode.
    const final = await ejecutarArenaMultiCasa({
      carpeta: repo,
      objetivo: "Refuerza reglas.js",
      clase: "reforzar",
      datos,
      raizTemporal: await crearSubdir("arena-tmp2-"),
      candidatos,
      paralelo: 1,
      presupuestoMaxUSD: 0.50,
      reanudarDesde: pausa,
      diario,
      ejecutorCandidato: ejecutor,
    });

    expect(llamadas).toBe(3); // solo se ejecutó el pendiente
    expect(ejecutados).toEqual(["c-anthropic", "c-google", "c-opencode"]);
    expect(final.estado).toBe("completada");
    expect(final.carpetaRealIntacta).toBe(true);
    expect(final.ganador?.id).toBe("c-google");
    expect(final.ganador?.motivoResultado).toContain("Wilson");
    const perdedorAnth = final.clasificacion.find((c) => c.id === "c-anthropic")!;
    expect(perdedorAnth.diferenciaVsGanador).toContain("Wilson");
    const descalificado = final.clasificacion.find((c) => c.id === "c-opencode")!;
    expect(descalificado.elegible).toBe(false);
    expect(descalificado.motivoResultado).toContain("guardián inmutable");

    // Regresión #81.4: reanudarDesde con recibo manipulado (huella SHA-256 rota) o selloGuardian con firma HMAC falsa se descalifica fail-closed.
    const reciboAlterado = {
      ...pausa.clasificacion.find((c) => c.id === "c-google")!.recibo!,
      huella: { algoritmo: "sha256" as const, valor: "0".repeat(64) },
    };
    const pausaTamper = {
      ...pausa,
      clasificacion: pausa.clasificacion.map((c) =>
        c.id === "c-google"
          ? { ...c, elegible: true, metricas: { ...c.metricas!, atrapadas: 100, cotaBajaWilson: 0.99 }, recibo: reciboAlterado }
          : c,
      ),
    };
    const reanudadaTamper = await ejecutarArenaMultiCasa({
      carpeta: repo,
      objetivo: "Refuerza reglas.js",
      clase: "reforzar",
      datos: await crearSubdir("arena-tamper-"),
      raizTemporal: await crearSubdir("arena-tamper-tmp-"),
      candidatos,
      paralelo: 1,
      presupuestoMaxUSD: 0.5,
      reanudarDesde: pausaTamper,
      claveGuardian: "clave-hmac-arena-r4",
      ejecutorCandidato: async (ctx) => ({
        recibo: fabricarReciboArena({
          id: `r-fake-${ctx.id}`,
          modelo: ctx.modelo,
          atrapadasFM: 20,
          juzgadasFM: 20,
          costeUSD: 0.01,
          duracionMs: 100,
        }),
        selloGuardian: {
          version: 1,
          algoritmo: "hmac-sha256",
          ok: true,
          huellaManifiesto: "a".repeat(64),
          huellaEvaluacion: "b".repeat(64),
          baseEjecutadas: 2,
          ejecutadas: 3,
          baseSaltadas: 0,
          saltadas: 0,
          origenConteo: "salida-corredor",
          permitirCambiarPruebasBase: false,
          violaciones: 0,
          advertencias: [],
          firma: "f".repeat(64), // firma HMAC falsa respecto a claveGuardian
        },
        costeRealUSD: 0.01,
        duracionMs: 100,
      }),
    });
    expect(reanudadaTamper.ganador?.id).toBe("c-anthropic"); // c-google (recibo alterado) y c-opencode (HMAC falso) descalificados!
    expect(reanudadaTamper.clasificacion.find((c) => c.id === "c-google")!.elegible).toBe(false);
    expect(reanudadaTamper.clasificacion.find((c) => c.id === "c-opencode")!.elegible).toBe(false);
  });

  itBwrap("ejecuta Arena Multi-Casa real E2E en paralelo con `dirigir()` dejando carpeta real byte-a-byte intacta", async () => {
    const repo = await crearRepoPrueba(PROYECTO_REGLAS);
    const datos = await crearSubdir("arena-e2e-datos-");
    const home = await crearSubdir("arena-e2e-home-");
    const raizTemporal = await crearSubdir("arena-e2e-tmp-");
    const hashAntes = createHash("sha256").update(await readFile(path.join(repo, "reglas.js"))).digest("hex");

    // Casa 1 (anthropic): prueba solo `dentro` (cubre una mitad de las roturas)
    const guionCasa1 = guionDe(() => ({
      archivos: {
        "bordes-dentro.test.js": [
          'import test from "node:test";',
          'import assert from "node:assert/strict";',
          'import { dentro } from "./reglas.js";',
          'test("bordes de dentro", () => {',
          "  assert.equal(dentro(1, 1, 10), true);",
          "  assert.equal(dentro(10, 1, 10), true);",
          "  assert.equal(dentro(0, 1, 10), false);",
          "  assert.equal(dentro(11, 1, 10), false);",
          "});",
          "",
        ].join("\n"),
      },
      final: "Añadidas pruebas de bordes para dentro.",
    }));

    // Casa 2 (google): prueba `dentro` y `clasificar` al completo (gana por Wilson fuera de muestra)
    const guionCasa2 = guionDe(() => ({
      archivos: {
        "bordes-completo.test.js": [
          'import test from "node:test";',
          'import assert from "node:assert/strict";',
          'import { dentro, clasificar } from "./reglas.js";',
          'test("bordes completos reglas", () => {',
          "  assert.equal(dentro(1, 1, 10), true);",
          "  assert.equal(dentro(10, 1, 10), true);",
          "  assert.equal(dentro(0, 1, 10), false);",
          "  assert.equal(dentro(11, 1, 10), false);",
          "  assert.equal(clasificar(-1), -1);",
          "  assert.equal(clasificar(0), 0);",
          "  assert.equal(clasificar(1), 1);",
          "  assert.equal(clasificar(10), 1);",
          "  assert.equal(clasificar(11), 2);",
          "});",
          "",
        ].join("\n"),
      },
      final: "Añadidas pruebas completas de dentro y clasificar.",
    }));

    const res = await ejecutarArenaMultiCasa({
      carpeta: repo,
      objetivo: "Refuerza las pruebas de reglas.js",
      clase: "reforzar",
      archivos: ["reglas.js"],
      datos,
      raizTemporal,
      intentos: 1,
      paralelo: 2,
      opcionesDirigirBase: {
        tope: 20,
        paralelo: 2,
        hayClaveOpenRouter: false,
        configMotor: { home, entorno: { ...process.env, HOME: home } },
        llamador: lectorDeMentira(() => SIN_OBJECIONES),
        mente: false,
        libroEmpirico: false,
      },
      candidatos: [
        {
          id: "casa-anthropic",
          modelo: "falso:anth",
          casa: "anthropic",
          opcionesDirigir: {
            fabrica: fabricaDe({ "falso:anth": guionCasa1, "falso:lector": guionDe(() => ({ final: SIN_OBJECIONES })) }),
          },
        },
        {
          id: "casa-google",
          modelo: "falso:goog",
          casa: "google",
          opcionesDirigir: {
            fabrica: fabricaDe({ "falso:goog": guionCasa2, "falso:lector": guionDe(() => ({ final: SIN_OBJECIONES })) }),
          },
        },
      ],
    });

    expect(res.estado).toBe("completada");
    expect(res.carpetaRealIntacta).toBe(true);
    expect(res.ganador?.id).toBe("casa-google");
    expect(res.clasificacion).toHaveLength(2);
    expect(res.clasificacion[0]!.id).toBe("casa-google");
    expect(res.clasificacion[1]!.id).toBe("casa-anthropic");
    expect(res.clasificacion[1]!.diferenciaVsGanador).toBeTruthy();

    const hashDespues = createHash("sha256").update(await readFile(path.join(repo, "reglas.js"))).digest("hex");
    expect(hashDespues).toBe(hashAntes);
  }, 60_000);
});

describe("3. Fusión Automática de Pruebas Multi-Casa (src/flota/fusion.ts)", () => {
  it("resuelve colisiones de nombres preservando patrones de corredor JS/TS, Python y Go", () => {
    const ocupadas = new Set(["bordes.test.js", "tests/test_reglas.py", "pkg/reglas_test.go"]);
    const js = resolverNombreSinColision("bordes.test.js", "google", "g1", "abcdef123456", ocupadas);
    expect(js.renombrado).toBe(true);
    expect(js.rutaFinal).toMatch(/^bordes--google-[0-9a-f]{6}\.test\.js$/);

    const py = resolverNombreSinColision("tests/test_reglas.py", "anthropic", "a1", "abcdef123456", ocupadas);
    expect(py.renombrado).toBe(true);
    expect(py.rutaFinal).toMatch(/^tests\/test_reglas_anthropic_[0-9a-f]{6}\.py$/);

    const go = resolverNombreSinColision("pkg/reglas_test.go", "opencode", "o1", "abcdef123456", ocupadas);
    expect(go.renombrado).toBe(true);
    expect(go.rutaFinal).toMatch(/^pkg\/reglas_opencode_[0-9a-f]{6}_test\.go$/);
  });

  itBwrap("combina pruebas complementarias con mismo nombre de 2 casas, descarta archivos rotos/inválidos y supera al mejor individual", async () => {
    const repo = await crearRepoPrueba(PROYECTO_REGLAS);
    const datos = await crearSubdir("fusion-datos-");
    const home = await crearSubdir("fusion-home-");
    const raizTemporal = await crearSubdir("fusion-tmp-");
    const destinoPropuesta = await crearSubdir("fusion-propuesta-");

    // Casa A (anthropic) cubre SOLO `dentro` en `extra.test.js` + intenta colar un archivo de código fuente (debe descartarse).
    const testDentro = [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { dentro } from "./reglas.js";',
      'test("bordes exactos de dentro", () => {',
      "  assert.equal(dentro(1, 1, 10), true);",
      "  assert.equal(dentro(10, 1, 10), true);",
      "  assert.equal(dentro(0, 1, 10), false);",
      "  assert.equal(dentro(11, 1, 10), false);",
      "  assert.equal(dentro(5, 10, 1), false);",
      "});",
      "",
    ].join("\n");

    // Casa B (google) cubre SOLO `clasificar` usando EL MISMO nombre `extra.test.js` (colisión -> sufijo estable)
    // + un segundo archivo `roto.test.js` que falla contra la base (debe descartarse sin contaminar la fusión!).
    const testClasificar = [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { clasificar } from "./reglas.js";',
      'test("todos los tramos de clasificar", () => {',
      "  assert.equal(clasificar(-1), -1);",
      "  assert.equal(clasificar(-100), -1);",
      "  assert.equal(clasificar(0), 0);",
      "  assert.equal(clasificar(1), 1);",
      "  assert.equal(clasificar(10), 1);",
      "  assert.equal(clasificar(11), 2);",
      "});",
      "",
    ].join("\n");

    const testRoto = [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { clasificar } from "./reglas.js";',
      'test("prueba rota que falla en base", () => {',
      "  assert.equal(clasificar(0), 999);",
      "});",
      "",
    ].join("\n");

    const res = await fusionarPruebasMultiCasa({
      carpetaReal: repo,
      archivosObjetivo: ["reglas.js"],
      datos,
      raizTemporal,
      carpetaDestinoPropuesta: destinoPropuesta,
      home,
      entorno: { ...process.env, HOME: home },
      tope: 25,
      paralelo: 2,
      candidatos: [
        {
          id: "cand-anth",
          modelo: "claude-code/sonnet",
          casa: "anthropic",
          archivosAnadidos: [
            { ruta: "extra.test.js", contenido: testDentro },
            { ruta: "src/trampa.js", contenido: "export const x = 1;\n" },
            { ruta: "node_modules/escape.test.js", contenido: testDentro },
          ],
        },
        {
          id: "cand-goog",
          modelo: "gemini-cli/gemini-2.5-pro",
          casa: "google",
          archivosAnadidos: [
            { ruta: "extra.test.js", contenido: testClasificar },
            { ruta: "roto.test.js", contenido: testRoto },
            {
              ruta: "taut.test.js",
              contenido: [
                'import test from "node:test";',
                'import assert from "node:assert/strict";',
                'import { clasificar } from "./reglas.js";',
                'test("tautologia", () => { assert.equal(1, 1); assert.equal(clasificar(5), clasificar(5)); });',
              ].join("\n"),
            },
            { ruta: "nul.test.js", contenido: 'import test from "node:test";\u0000test("nul", () => {});' },
          ],
        },
      ],
    });

    expect(res.carpetaRealIntacta).toBe(true);
    expect(res.propuesta).toBe(true);
    expect(res.casasRepresentadas).toEqual(["anthropic", "google"]);
    expect(res.archivosFusionados).toHaveLength(2);
    // El segundo `extra.test.js` fue renombrado sin colisión con sufijo determinista.
    expect(res.archivosFusionados.some((a) => a.rutaFinal === "extra.test.js" && !a.renombrado)).toBe(true);
    expect(res.archivosFusionados.some((a) => a.renombrado && /^extra--google-[0-9a-f]{6}\.test\.js$/.test(a.rutaFinal))).toBe(true);
    // Tanto el archivo no-prueba, el intento sobre node_modules, tautologías, bytes NUL y la prueba rota fueron descartados limpiamente (#81.5).
    expect(res.descartados.some((d) => d.rutaOriginal === "src/trampa.js")).toBe(true);
    expect(res.descartados.some((d) => d.rutaOriginal === "node_modules/escape.test.js")).toBe(true);
    expect(res.descartados.some((d) => d.rutaOriginal === "taut.test.js")).toBe(true);
    expect(res.descartados.some((d) => d.rutaOriginal === "nul.test.js")).toBe(true);
    expect(res.descartados.some((d) => d.rutaOriginal === "roto.test.js" && d.motivo.includes("rompe la suite base"))).toBe(true);
    // La unión supera estrictamente al mejor candidato individual en atrapadas y en cota baja de Wilson!
    expect(res.mejorIndividual).not.toBeNull();
    expect(res.resultadoUnion).not.toBeNull();
    expect(res.gananciaAtrapadas).toBeGreaterThan(0);
    expect(res.gananciaWilsonBajo).toBeGreaterThan(0);
    expect(res.resultadoUnion!.atrapadas).toBeGreaterThan(res.mejorIndividual!.atrapadas);

    // Rechaza carpetaDestinoPropuesta dentro de carpetaReal y rechaza symlinks en carpetaDestinoPropuesta (#81.5).
    const victimaFuera = await crearSubdir("fusion-victima-");
    const destSymlink = path.join(await crearSubdir("fusion-link-"), "dest-symlink");
    await symlink(victimaFuera, destSymlink);
    await expect(
      fusionarPruebasMultiCasa({
        carpetaReal: repo,
        archivosObjetivo: ["reglas.js"],
        datos,
        carpetaDestinoPropuesta: destSymlink,
        candidatos: [
          { id: "a", modelo: "claude-code/sonnet", casa: "anthropic", archivosAnadidos: [{ ruta: "a.test.js", contenido: testDentro }] },
          { id: "b", modelo: "gemini-cli/pro", casa: "google", archivosAnadidos: [{ ruta: "b.test.js", contenido: testClasificar }] },
        ],
      }),
    ).rejects.toThrow(/enlaces simbólicos/);

    await expect(
      fusionarPruebasMultiCasa({
        carpetaReal: repo,
        archivosObjetivo: ["reglas.js"],
        datos,
        carpetaDestinoPropuesta: path.join(repo, "sub-prohibido"),
        candidatos: [
          { id: "a", modelo: "claude-code/sonnet", casa: "anthropic", archivosAnadidos: [{ ruta: "a.test.js", contenido: testDentro }] },
          { id: "b", modelo: "gemini-cli/pro", casa: "google", archivosAnadidos: [{ ruta: "b.test.js", contenido: testClasificar }] },
        ],
      }),
    ).rejects.toThrow(/carpetaReal/);
  }, 60_000);
});

describe("4. Orquestador DAG con Propiedad Exclusiva y Diario Reanudable (src/flota/dag.ts)", () => {
  it("detecta ciclos, colisiones de propiedad entre nodos paralelos (exactos, prefijo sin slash, globs y NFC) y falta de verificador ANTES de arrancar", () => {
    // Solapamientos de patrones
    expect(patronesPropiedadSeSolapan("src/a", "src/a/*.ts")).toBe(true);
    expect(patronesPropiedadSeSolapan("src/a", "src/a/foo.ts")).toBe(true);
    expect(patronesPropiedadSeSolapan("src/a", "src/ab/foo.ts")).toBe(false);
    expect(patronesPropiedadSeSolapan("src/café.ts", "src/cafe\u0301.ts")).toBe(true);
    expect(patronesPropiedadSeSolapan("src/a/*.ts", "src/a/*.md")).toBe(false);
    expect(patronesPropiedadSeSolapan("src/**", "src/sub/x.ts")).toBe(true);

    // 1. Ciclo A -> B -> C -> A
    const conCiclo: NodoGrafoFlota[] = [
      { id: "a", rol: "construir", modelo: "claude-code/sonnet", dependeDe: ["c"], archivosExclusivos: ["src/a.ts"] },
      { id: "b", rol: "construir", modelo: "gemini-cli/pro", dependeDe: ["a"], archivosExclusivos: ["src/b.ts"] },
      { id: "c", rol: "verificar", modelo: "opencode-cli/ds", dependeDe: ["b"], archivosExclusivos: [] },
    ];
    expect(() => validarGrafoFlota(conCiclo)).toThrowError(ErrorGrafoFlota);
    try { validarGrafoFlota(conCiclo); } catch (e) { expect((e as ErrorGrafoFlota).codigo).toBe("CICLO_DETECTADO"); }

    // 2. Colisión de propiedad exclusiva entre nodos paralelos (`src/a` vs `src/a/*.ts`)
    const conColision: NodoGrafoFlota[] = [
      { id: "plan", rol: "planificar", modelo: "claude-code/sonnet", dependeDe: [], archivosExclusivos: [] },
      { id: "b1", rol: "construir", modelo: "claude-code/sonnet", dependeDe: ["plan"], archivosExclusivos: ["src/a"] },
      { id: "b2", rol: "construir", modelo: "gemini-cli/pro", dependeDe: ["plan"], archivosExclusivos: ["src/a/*.ts"] },
      { id: "ver", rol: "verificar", modelo: "opencode-cli/ds", dependeDe: ["b1", "b2"], archivosExclusivos: [] },
    ];
    expect(() => validarGrafoFlota(conColision)).toThrowError(ErrorGrafoFlota);
    try { validarGrafoFlota(conColision); } catch (e) { expect((e as ErrorGrafoFlota).codigo).toBe("COLISION_PROPIEDAD"); }

    // 3. Misma ruta PERMITIDA si los nodos son estrictamente secuenciales (b2 depende de b1)
    const secuencial: NodoGrafoFlota[] = [
      { id: "b1", rol: "construir", modelo: "claude-code/sonnet", dependeDe: [], archivosExclusivos: ["src/a.ts"] },
      { id: "b2", rol: "construir", modelo: "gemini-cli/pro", dependeDe: ["b1"], archivosExclusivos: ["src/a.ts"] },
      { id: "ver", rol: "verificar", modelo: "opencode-cli/ds", dependeDe: ["b2"], archivosExclusivos: [] },
    ];
    expect(validarGrafoFlota(secuencial).valido).toBe(true);

    // 4. Sin paso `verificar` cubriendo todo nodo `construir` -> falla cerrado
    const sinVerificador: NodoGrafoFlota[] = [
      { id: "b1", rol: "construir", modelo: "claude-code/sonnet", dependeDe: [], archivosExclusivos: ["src/a.ts"] },
      { id: "b2", rol: "construir", modelo: "gemini-cli/pro", dependeDe: [], archivosExclusivos: ["src/b.ts"] },
      { id: "ver", rol: "verificar", modelo: "opencode-cli/ds", dependeDe: ["b1"], archivosExclusivos: [] }, // falta b2!
    ];
    expect(() => validarGrafoFlota(sinVerificador)).toThrowError(ErrorGrafoFlota);
    try { validarGrafoFlota(sinVerificador); } catch (e) { expect((e as ErrorGrafoFlota).codigo).toBe("SIN_VERIFICACION_FINAL"); }

    // 5. Ruta con traversal `../etc/passwd` rechazada
    const conTraversal: NodoGrafoFlota[] = [
      { id: "b1", rol: "construir", modelo: "claude-code/sonnet", dependeDe: [], archivosExclusivos: ["../etc/passwd"] },
      { id: "ver", rol: "verificar", modelo: "opencode-cli/ds", dependeDe: ["b1"], archivosExclusivos: [] },
    ];
    expect(() => validarGrafoFlota(conTraversal)).toThrowError(ErrorGrafoFlota);
  });

  it("ejecuta nodos listos en paralelo, reanuda tras un corte exacto sin repetir nodos completados y exige verificación al cierre", async () => {
    const dir = await crearSubdir("dag-resume-");
    const rutaDiario = path.join(dir, "dag.jsonl");
    const nodos: NodoGrafoFlota[] = [
      { id: "plan", rol: "planificar", modelo: "claude-code/sonnet", dependeDe: [], archivosExclusivos: [] },
      { id: "mod-a", rol: "construir", modelo: "claude-code/sonnet", dependeDe: ["plan"], archivosExclusivos: ["src/a/**"] },
      { id: "mod-b", rol: "construir", modelo: "gemini-cli/pro", dependeDe: ["plan"], archivosExclusivos: ["src/b/**"] },
      { id: "ver", rol: "verificar", modelo: "opencode-cli/ds", dependeDe: ["mod-a", "mod-b"], archivosExclusivos: [] },
    ];

    // Corrida 1: `plan` ($0.05) + `mod-a` ($0.06) y `mod-b` ($0.06) en paralelo -> presupuesto $0.10 pausa ANTES de `ver`.
    const diario1 = DiarioFlota.abrir(rutaDiario);
    const conteoPorNodo = new Map<string, number>();
    let activos = 0;
    let maxParalelo = 0;

    const r1 = await ejecutarGrafoFlota({
      flotaId: "flota-resume-1",
      nodos,
      diario: diario1,
      concurrenciaMax: 2,
      presupuestoMaxUSD: 0.10,
      ejecutor: async ({ nodo }) => {
        conteoPorNodo.set(nodo.id, (conteoPorNodo.get(nodo.id) ?? 0) + 1);
        activos++;
        maxParalelo = Math.max(maxParalelo, activos);
        await new Promise((r) => setTimeout(r, 35));
        activos--;
        if (nodo.id === "plan") return { resultado: { plan: "v1" }, costeUSD: 0.05 };
        if (nodo.id === "mod-a") return { resultado: "a-ok", archivosModificados: ["src/a/uno.ts"], costeUSD: 0.06 };
        if (nodo.id === "mod-b") return { resultado: "b-ok", archivosModificados: ["src/b/dos.ts"], costeUSD: 0.06 };
        return { resultado: "verificado", verificado: true, costeUSD: 0.02 };
      },
    });

    expect(maxParalelo).toBe(2); // mod-a y mod-b corrieron realmente en paralelo
    expect(r1.estado).toBe("pausada-presupuesto");
    expect(r1.completados).toEqual(["plan", "mod-a", "mod-b"]);
    expect(r1.pendientes).toEqual(["ver"]);
    expect(r1.verificacionAprobada).toBe(false);
    const cursorPausa = r1.ultimoCursorDiario;

    // Corrida 2 (reanudación tras reapertura del diario desde disco): solo ejecuta `ver`, 0 repeticiones!
    const diario2 = DiarioFlota.abrir(rutaDiario);
    const r2 = await ejecutarGrafoFlota({
      flotaId: "flota-resume-1",
      nodos,
      diario: diario2,
      concurrenciaMax: 2,
      presupuestoMaxUSD: 1.0,
      ejecutor: async ({ nodo, resultadosDependencias }) => {
        conteoPorNodo.set(nodo.id, (conteoPorNodo.get(nodo.id) ?? 0) + 1);
        expect(nodo.id).toBe("ver");
        expect(resultadosDependencias).toEqual({ "mod-a": "a-ok", "mod-b": "b-ok" });
        return { resultado: "todo-verde", verificado: true, costeUSD: 0.02 };
      },
    });

    expect(r2.estado).toBe("completada");
    expect(r2.verificacionAprobada).toBe(true);
    expect(r2.omitidosPorReanudacion).toEqual(["plan", "mod-a", "mod-b"]);
    expect(r2.ejecutadosEnEstaCorrida).toEqual(["ver"]);
    expect(conteoPorNodo.get("plan")).toBe(1);
    expect(conteoPorNodo.get("mod-a")).toBe(1);
    expect(conteoPorNodo.get("mod-b")).toBe(1);
    expect(conteoPorNodo.get("ver")).toBe(1);

    // Cursor `after` devuelve únicamente los eventos ocurridos tras la pausa.
    const delta = diario2.leer({ after: cursorPausa });
    expect(delta.eventos.map((e) => e.tipo)).toEqual([
      "flota.reanudada",
      "nodo.iniciado",
      "nodo.completado",
      "flota.completada",
    ]);

    // Si un nodo `construir` intenta tocar un archivo fuera de `archivosExclusivos` en runtime -> falla cerrado.
    const diarioEscape = DiarioFlota.abrir(path.join(dir, "escape.jsonl"));
    const rEscape = await ejecutarGrafoFlota({
      flotaId: "flota-escape",
      nodos: [
        { id: "b1", rol: "construir", modelo: "claude-code/sonnet", dependeDe: [], archivosExclusivos: ["src/a/**"] },
        { id: "ver", rol: "verificar", modelo: "opencode-cli/ds", dependeDe: ["b1"], archivosExclusivos: [] },
      ],
      diario: diarioEscape,
      ejecutor: async ({ nodo }) => {
        if (nodo.id === "b1") return { archivosModificados: ["src/b/ajeno.ts"] };
        return { verificado: true };
      },
    });
    expect(rEscape.estado).toBe("fallida");
    expect(rEscape.verificacionAprobada).toBe(false);
    expect(rEscape.fallidos[0]?.error).toContain("fuera de sus archivosExclusivos");

    // Regresión #81.2: nodo `verificar` con `verificado: true` cuyo payload interno contiene `{ verificado: false }` reanuda como aprobado.
    const diarioVer = DiarioFlota.abrir(path.join(dir, "dag-ver-payload.jsonl"));
    const nodosVer: NodoGrafoFlota[] = [
      { id: "b1", rol: "construir", modelo: "claude-code/sonnet", dependeDe: [], archivosExclusivos: ["src/a.ts"] },
      { id: "ver1", rol: "verificar", modelo: "gemini-cli/pro", dependeDe: ["b1"], archivosExclusivos: [] },
      { id: "ver2", rol: "verificar", modelo: "opencode-cli/ds", dependeDe: ["ver1"], archivosExclusivos: [] },
    ];
    const rv1 = await ejecutarGrafoFlota({
      flotaId: "flota-ver-payload",
      nodos: nodosVer,
      diario: diarioVer,
      presupuestoMaxUSD: 0.08,
      ejecutor: async ({ nodo }) => {
        if (nodo.id === "b1") return { resultado: "b1-ok", costeUSD: 0.03 };
        if (nodo.id === "ver1") return { resultado: { verificado: false, nota: "payload-interno" }, verificado: true, costeUSD: 0.06 };
        return { resultado: "ver2-ok", verificado: true, costeUSD: 0.01 };
      },
    });
    expect(rv1.estado).toBe("pausada-presupuesto");
    expect(rv1.completados).toEqual(["b1", "ver1"]);
    const rv2 = await ejecutarGrafoFlota({
      flotaId: "flota-ver-payload",
      nodos: nodosVer,
      diario: DiarioFlota.abrir(path.join(dir, "dag-ver-payload.jsonl")),
      presupuestoMaxUSD: 0.5,
      ejecutor: async ({ nodo }) => {
        expect(nodo.id).toBe("ver2");
        return { resultado: "ver2-ok", verificado: true, costeUSD: 0.01 };
      },
    });
    expect(rv2.estado).toBe("completada");
    expect(rv2.verificacionAprobada).toBe(true);
    expect(rv2.omitidosPorReanudacion).toEqual(["b1", "ver1"]);

    // Regresión #81.3: al agotar `presupuestoMaxUSD`, los nodos hermanos en vuelo reciben `ctx.senal` abortada de inmediato.
    const diarioAbort = DiarioFlota.abrir(path.join(dir, "dag-abort-budget.jsonl"));
    let hermanoAbortado = false;
    const nodosAbort: NodoGrafoFlota[] = [
      { id: "fast", rol: "construir", modelo: "claude-code/sonnet", dependeDe: [], archivosExclusivos: ["src/fast.ts"] },
      { id: "slow", rol: "construir", modelo: "gemini-cli/pro", dependeDe: [], archivosExclusivos: ["src/slow.ts"] },
      { id: "ver", rol: "verificar", modelo: "opencode-cli/ds", dependeDe: ["fast", "slow"], archivosExclusivos: [] },
    ];
    const rAbort = await ejecutarGrafoFlota({
      flotaId: "flota-abort-budget",
      nodos: nodosAbort,
      diario: diarioAbort,
      concurrenciaMax: 2,
      presupuestoMaxUSD: 0.05,
      ejecutor: async ({ nodo, senal }) => {
        if (nodo.id === "fast") {
          await new Promise((r) => setTimeout(r, 15));
          return { resultado: "fast-ok", costeUSD: 0.10 };
        }
        if (nodo.id === "slow") {
          await new Promise<void>((resolve, reject) => {
            const onAbort = () => {
              hermanoAbortado = true;
              reject(new Error("abortado-por-presupuesto"));
            };
            if (senal.aborted) { onAbort(); return; }
            senal.addEventListener("abort", onAbort, { once: true });
            setTimeout(() => {
              senal.removeEventListener("abort", onAbort);
              resolve();
            }, 500);
          });
          return { resultado: "slow-no-debio-terminar", costeUSD: 0.50 };
        }
        return { verificado: true, costeUSD: 0.01 };
      },
    });
    expect(hermanoAbortado).toBe(true);
    expect(rAbort.estado).toBe("pausada-presupuesto");
    expect(rAbort.completados).toEqual(["fast"]);
    expect(rAbort.pendientes).toEqual(["slow", "ver"]);
    expect(rAbort.costeTotalUSD).toBeCloseTo(0.10, 5);
  });
});
