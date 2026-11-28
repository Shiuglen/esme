// Prueba de integración E2E del organismo Esme (Ronda 2):
// Fusiona los 4 pilares dentro de `dirigir` y `esme-dirigir`:
//  1) Mente Viva (`ClienteMente` HTTP simulado) -> inyección real de `<memoria_esme>` en `sistema` + feedback + degradación limpia si está caída.
//  2) Aprendizaje recursivo (`LibroEmpiricoModelos`) -> registro automático en `<datos>/libro-empirico.jsonl` y priorización por Wilson en `repartirIA`.
//  3) Superficie A2UI (`recibo.a2ui.json`) + 6 artefactos completos + puntos instantáneos Git (`refs/esme/puntos/...`) antes de cada ronda de refuerzo sin alterar la integridad de la carpeta real.
//  4) Subórdenes CLI `esme-dirigir ensayar` y `esme-dirigir diagnosticar-nodo` ejecutadas como proceso CLI real.
import { execFileSync, spawnSync } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dirigir } from "../src/dirigir/bucle.js";
import { cargarRecibosDesdeRuta, validarUrlMente } from "../src/dirigir/herramientas-cli.js";
import { huellaIntegridad } from "../src/dirigir/integridad.js";
import { sellarRecibo, verificarRecibo, type ReciboDirigir } from "../src/dirigir/recibo.js";
import { repartirIA, type OpcionIA } from "../src/dirigir/reparto.js";
import { crearPuntoGit, listarPuntosGit, validarSuperficieA2UI } from "../src/ensayo/index.js";
import { LibroEmpiricoModelos } from "../src/memoria/index.js";
import type { FabricaTurnos } from "../src/servidor/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import {
  fabricaDe, guionDe, lectorDeMentira, LIMITES_JS, PRUEBAS_BORDES_JS, PRUEBAS_FLOJAS_JS,
  PRUEBAS_UN_POCO_JS, SIN_OBJECIONES,
} from "./ayudas/dirigir.js";
import { reciboSinHuellaDeEjemplo } from "./ayudas/recibo-ejemplo.js";
import { RAIZ_HARNESS } from "./ayudas/servidor.js";
import { escribirTodo, git } from "./ayudas/temporales.js";

const RAIZ_TMP = "/tmp/esme-swarm-nucleo-r2";
let tmpBase: string;

beforeAll(async () => {
  await mkdir(RAIZ_TMP, { recursive: true });
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "e2e-"));
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

async function crearRepoGitLimites(nombre: string): Promise<string> {
  const dir = path.join(tmpBase, nombre);
  await escribirTodo(dir, {
    "package.json": JSON.stringify({ name: "limites", private: true, type: "module", scripts: { test: "node --test" } }),
    "limites.js": LIMITES_JS,
    "limites.test.js": PRUEBAS_FLOJAS_JS,
  });
  git(dir, "init", "-q");
  git(dir, "config", "user.email", "esme-test@local");
  git(dir, "config", "user.name", "Esme Test");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  return dir;
}

type ServidorMenteSimulado = {
  readonly url: string;
  readonly peticiones: { readonly ruta: string; readonly auth?: string; readonly cuerpo: unknown }[];
  cerrar(): Promise<void>;
};

async function levantarMenteSimulada(tokenEsperado: string): Promise<ServidorMenteSimulado> {
  const peticiones: { ruta: string; auth?: string; cuerpo: unknown }[] = [];
  const leerJson = (req: IncomingMessage): Promise<unknown> => new Promise((res) => {
    let raw = "";
    req.on("data", (c) => { raw += String(c); });
    req.on("end", () => { try { res(raw ? JSON.parse(raw) : {}); } catch { res({}); } });
  });
  const server: Server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const cuerpo = await leerJson(req);
    peticiones.push({ ruta: req.url ?? "", auth: req.headers.authorization, cuerpo });
    res.setHeader("content-type", "application/json");
    if (req.url === "/health") {
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.headers.authorization !== `Bearer ${tokenEsperado}`) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: "no autorizado" }));
      return;
    }
    if (req.url === "/recall") {
      res.end(JSON.stringify({
        ids: ["rec-mem-1", "rec-mem-2"],
        items: [
          {
            id: "rec-mem-1",
            categoria: "decision",
            tipo: "decision",
            autor: "usuario",
            fecha: "2026-11-27",
            texto: "Cubrir siempre bordes exactos min/max y signo cero/positivo/negativo en limites.js.",
          },
          {
            id: "rec-mem-2",
            categoria: "hecho",
            tipo: "hecho",
            autor: "esme",
            fecha: "2026-11-28",
            texto: "No tocar el archivo fuente durante rondas de refuerzo; crear archivo de prueba dedicado.",
          },
        ],
      }));
      return;
    }
    if (req.url === "/feedback") {
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "no encontrado" }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("no se pudo abrir puerto local para mente simulada");
  return {
    url: `http://127.0.0.1:${addr.port}`,
    peticiones,
    cerrar: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const dirigirCli = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, ["--import", "tsx", path.join(RAIZ_HARNESS, "src/cli/esme-dirigir.ts"), ...args], {
    cwd: RAIZ_HARNESS,
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, ...env },
  });

function fabricarReciboParaEnsayo(o: {
  readonly id: string;
  readonly objetivo: string;
  readonly archivo: string;
  readonly modelo: string;
  readonly casa: "anthropic" | "openrouter" | "google" | "opencode" | "falso";
  readonly exito: boolean;
  readonly fuerzaPct: number;
  readonly costePagadoUSD: number;
  readonly duracionMs: number;
}): ReciboDirigir {
  const base = reciboSinHuellaDeEjemplo();
  const atrapadas = Math.round(o.fuerzaPct * 20);
  const vivas = 20 - atrapadas;
  const veredictoArchivo = o.exito ? ("llega" as const) : ("no-llega" as const);
  const nivel = o.exito ? ("comprobado-con-fuerza" as const) : ("comprobado-verde-flojo" as const);
  return sellarRecibo({
    ...base,
    id: o.id,
    objetivo: { ...base.objetivo, texto: o.objetivo, clase: "reforzar", archivos: [o.archivo] },
    reparto: { ...base.reparto, elegida: o.modelo },
    intentos: [
      {
        n: 1,
        tipo: "encargo",
        modelo: o.modelo,
        casa: o.casa,
        llamadas: 2,
        fichas: { entrada: 1000, salida: 300, cacheLeida: 0, cacheEscrita: 0 },
        costeLista: 0.01,
        costePagadoUSD: o.costePagadoUSD,
        duracionMs: o.duracionMs,
        acabo: "ok",
      },
    ],
    comprobacion: {
      ...base.comprobacion,
      pruebas: { ...base.comprobacion.pruebas, veredicto: "comprobado" },
      fuerza: {
        ...(base.comprobacion.fuerza as Exclude<typeof base.comprobacion.fuerza, { sinDato: true }>),
        despues: {
          bruta: [{ archivo: o.archivo, estado: "medido", total: 20, atrapadas, vivas, sinJuzgar: 0, juzgadas: 20, porcentaje: o.fuerzaPct, intervalo: { bajo: Math.max(0, o.fuerzaPct - 0.1), alto: Math.min(1, o.fuerzaPct + 0.05) }, candidatas: 20, limitadoPorTope: false }],
          ajustada: [{ archivo: o.archivo, estado: "medido", total: 20, atrapadas, vivas, sinJuzgar: 0, juzgadas: 20, porcentaje: o.fuerzaPct, intervalo: { bajo: Math.max(0, o.fuerzaPct - 0.1), alto: Math.min(1, o.fuerzaPct + 0.05) }, candidatas: 20, limitadoPorTope: false }],
          veredicto: { liston: 0.8, global: veredictoArchivo, archivos: [{ archivo: o.archivo, veredicto: veredictoArchivo, porcentaje: o.fuerzaPct, cotaBaja: Math.max(0, o.fuerzaPct - 0.1) }] },
        },
        fueraDeMuestra: {
          descripcion: "Roturas reservadas",
          semilla: 1,
          tope: 20,
          operadores: ["negar condición"],
          antes: { sinDato: true, motivo: "sintético" },
          despues: {
            archivos: [{ archivo: o.archivo, estado: "medido", total: 20, atrapadas, vivas, sinJuzgar: 0, juzgadas: 20, porcentaje: o.fuerzaPct, intervalo: { bajo: Math.max(0, o.fuerzaPct - 0.1), alto: Math.min(1, o.fuerzaPct + 0.05) }, candidatas: 20, limitadoPorTope: false }],
            veredicto: { liston: 0.8, global: veredictoArchivo, archivos: [{ archivo: o.archivo, veredicto: veredictoArchivo, porcentaje: o.fuerzaPct, cotaBaja: Math.max(0, o.fuerzaPct - 0.1) }] },
          },
          vivas: [],
        },
      },
    },
    totales: {
      costeListaUSD: 0.01,
      costePagadoUSD: o.costePagadoUSD,
      duracionMs: o.duracionMs,
      llamadas: 2,
      fichas: { entrada: 1000, salida: 300, cacheLeida: 0, cacheEscrita: 0 },
    },
    veredicto: {
      ...base.veredicto,
      nivel,
      titulo: o.exito ? "Comprobado con fuerza" : "Comprobado, verde flojo",
    },
  });
}

// ------------------------------------------------------------------------------------------------ 1. E2E Organismo completo

describe("organismo integrado E2E: Mente Viva + Puntos Git + A2UI + Libro Empírico", () => {
  itBwrap("dirigir() de punta a punta inyecta <memoria_esme> en sistema, crea puntos git, emite los 6 artefactos y aprende en libro-empirico.jsonl", async () => {
    const mente = await levantarMenteSimulada("tok-organismo");
    try {
      const carpeta = await crearRepoGitLimites("proyecto-organismo");
      const headAntes = execFileSync("git", ["rev-parse", "HEAD"], { cwd: carpeta, encoding: "utf8" }).trim();
      const datos = path.join(tmpBase, "datos-organismo");
      const home = path.join(tmpBase, "home-organismo");
      const raizTemp = path.join(tmpBase, "tmp-organismo");
      await mkdir(datos, { recursive: true });
      await mkdir(home, { recursive: true });

      const sistemasVistos: string[] = [];
      const rutaLibro = path.join(datos, "libro-empirico.jsonl");
      let inyectoExterno = false;
      const reciboConcurrente = fabricarReciboParaEnsayo({
        id: "dir-20261128-ext999",
        objetivo: "Otra corrida concurrente",
        archivo: "src/otro.ts",
        modelo: "claude-code/sonnet",
        casa: "anthropic",
        exito: true,
        fuerzaPct: 0.95,
        costePagadoUSD: 0,
        duracionMs: 1200,
      });
      const baseFabrica = fabricaDe({
        // Ronda 1 (encargo): escribe prueba floja extra → fuerza aún baja → dispara ronda de refuerzo 1.
        // Además simula una corrida concurrente escribiendo otro recibo en `libro-empirico.jsonl` mientras esta corre.
        // Ronda 2 (refuerzo): escribe pruebas de bordes fuertes → alcanza 100 % fuerza.
        "falso:autora": guionDe((_txt, n) => {
          if (n === 1 && !inyectoExterno) {
            inyectoExterno = true;
            const libroExt = LibroEmpiricoModelos.cargar(rutaLibro);
            libroExt.registrarRecibo(reciboConcurrente);
          }
          return n === 1
            ? { archivos: { "limites.extra.test.js": PRUEBAS_UN_POCO_JS }, final: "Primera pasada de pruebas." }
            : { archivos: { "limites.bordes.test.js": PRUEBAS_BORDES_JS }, final: "Pruebas de bordes añadidas." };
        }),
        "falso:lectora": guionDe(() => ({ final: SIN_OBJECIONES })),
      });
      const fabricaEspia: FabricaTurnos = {
        validar: (m) => baseFabrica.validar(m),
        catalogo: (f) => baseFabrica.catalogo!(f),
        crear: (a) => {
          sistemasVistos.push(a.sistema ?? "");
          return baseFabrica.crear(a);
        },
      };

      const res = await dirigir({
        carpeta,
        objetivo: "Refuerza las pruebas de limites.js",
        clase: "reforzar",
        archivos: ["limites.js"],
        datos,
        fabrica: fabricaEspia,
        modelo: "falso:autora",
        intentos: 2,
        tope: 30,
        paralelo: 2,
        raizTemporal: raizTemp,
        hayClaveOpenRouter: false,
        llamador: lectorDeMentira(() => SIN_OBJECIONES),
        mente: { url: mente.url, token: "tok-organismo", timeoutMs: 3000 },
        configMotor: { home, entorno: { ...process.env, HOME: home } },
      });

      // 1) Inyección real de `<memoria_esme>` en `sistema` + consulta y feedback a Mente Viva
      expect(res.memoriaInyectada).toBe(true);
      expect(sistemasVistos.length).toBeGreaterThanOrEqual(2);
      expect(sistemasVistos[0]).toContain("<memoria_esme");
      expect(sistemasVistos[0]).toContain("fuente=local");
      expect(sistemasVistos[0]).toContain("fecha=2026-11-27");
      expect(sistemasVistos[0]).toContain("Cubrir siempre bordes exactos");
      expect(sistemasVistos[0]).toContain("</memoria_esme>");
      expect(mente.peticiones.some((p) => p.ruta === "/recall")).toBe(true);
      expect(mente.peticiones.some((p) => p.ruta === "/feedback")).toBe(true);

      // 2) Emisión y validez de los 6 artefactos
      for (const ruta of [res.rutas.json, res.rutas.html, res.rutas.diff, res.rutas.sarif, res.rutas.intoto, res.rutas.a2ui]) {
        expect((await stat(ruta)).size, ruta).toBeGreaterThan(0);
      }
      expect(path.basename(res.rutas.a2ui)).toBe("recibo.a2ui.json");
      const recDisco = JSON.parse(await readFile(res.rutas.json, "utf8")) as ReciboDirigir;
      expect(verificarRecibo(recDisco).valido).toBe(true);
      expect(recDisco.veredicto.nivel).toBe("comprobado-con-fuerza");
      const a2ui = JSON.parse(await readFile(res.rutas.a2ui, "utf8"));
      expect(validarSuperficieA2UI(a2ui).ok).toBe(true);
      expect(a2ui.origen).toEqual({ tipo: "recibo", referenciaId: recDisco.id });
      const sarif = JSON.parse(await readFile(res.rutas.sarif, "utf8"));
      expect(sarif.version).toBe("2.1.0");
      const intoto = JSON.parse(await readFile(res.rutas.intoto, "utf8"));
      expect(intoto._type).toBe("https://in-toto.io/Statement/v1");

      // 3) Puntos de control instantáneos Git creados sin romper HEAD, git status ni carpetaIntacta
      expect(res.puntosGit?.length).toBeGreaterThanOrEqual(2);
      expect(res.puntosGit!.some((p) => p.paso === "post-encargo")).toBe(true);
      expect(res.puntosGit!.some((p) => p.paso === "pre-refuerzo-1")).toBe(true);
      const puntosEnRepo = await listarPuntosGit(carpeta, recDisco.rastro.sesion);
      expect(puntosEnRepo.length).toBeGreaterThanOrEqual(2);
      expect(execFileSync("git", ["rev-parse", "HEAD"], { cwd: carpeta, encoding: "utf8" }).trim()).toBe(headAntes);
      expect(execFileSync("git", ["status", "--porcelain"], { cwd: carpeta, encoding: "utf8" }).trim()).toBe("");
      expect(recDisco.comprobacion.integridad.carpetaIntacta).toBe(true);

      // 4) Aprendizaje recursivo persistido y verificable en `<datos>/libro-empirico.jsonl` SIN perder recibos concurrentes
      expect((await stat(rutaLibro)).size).toBeGreaterThan(0);
      const libro = LibroEmpiricoModelos.cargar(rutaLibro);
      const registros = libro.listarRegistros();
      expect(registros.some((r) => r.id === recDisco.id && r.modelo === "falso:autora" && r.exitoFueraDeMuestra)).toBe(true);
      expect(registros.some((r) => r.id === reciboConcurrente.id)).toBe(true);
    } finally {
      await mente.cerrar();
    }
  }, 180_000);

  it("huellaIntegridad ignora refs/esme/puntos/ incluso tras `git pack-refs --all` (sin falsos positivos en packed-refs)", async () => {
    const repo = await crearRepoGitLimites("proyecto-pack-refs");
    const hAntes = await huellaIntegridad(repo);
    await crearPuntoGit({ carpeta: repo, sesion: "ses-pack", paso: "pre-1", dirTemporal: tmpBase });
    execFileSync("git", ["pack-refs", "--all"], { cwd: repo });
    const hDespues = await huellaIntegridad(repo);
    expect(hDespues.sha256).toBe(hAntes.sha256);
  });

  itBwrap("degrada limpiamente cuando Mente Viva no responde y cuando la carpeta original no es un repo git", async () => {
    const carpeta = path.join(tmpBase, "sin-git");
    await escribirTodo(carpeta, {
      "package.json": JSON.stringify({ name: "limites", private: true, type: "module", scripts: { test: "node --test" } }),
      "limites.js": LIMITES_JS,
      "limites.test.js": PRUEBAS_FLOJAS_JS,
    });
    const datos = path.join(tmpBase, "datos-degradado");
    const home = path.join(tmpBase, "home-degradado");
    const raizTemp = path.join(tmpBase, "tmp-degradado");
    await mkdir(datos, { recursive: true });
    await mkdir(home, { recursive: true });

    const res = await dirigir({
      carpeta,
      objetivo: "Refuerza las pruebas de limites.js",
      clase: "reforzar",
      archivos: ["limites.js"],
      datos,
      fabrica: fabricaDe({
        "falso:autora": guionDe(() => ({ archivos: { "limites.bordes.test.js": PRUEBAS_BORDES_JS }, final: "Listo." })),
        "falso:lectora": guionDe(() => ({ final: SIN_OBJECIONES })),
      }),
      modelo: "falso:autora",
      intentos: 1,
      tope: 30,
      paralelo: 2,
      raizTemporal: raizTemp,
      hayClaveOpenRouter: false,
      llamador: lectorDeMentira(() => SIN_OBJECIONES),
      // URL externa (SSRF): debe bloquearse sin disparar `fetchImpl` ni filtrar el token
      mente: {
        url: "https://evil.example",
        token: "secreto-no-filtrar",
        timeoutMs: 300,
        fetchImpl: (async () => { throw new Error("SSRF: fetchImpl no debía invocarse"); }) as unknown as typeof fetch,
      },
      configMotor: { home, entorno: { ...process.env, HOME: home } },
    });

    expect(res.memoriaInyectada).toBeUndefined();
    expect(res.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
    expect((await stat(res.rutas.a2ui)).size).toBeGreaterThan(0);
    const libro = LibroEmpiricoModelos.cargar(path.join(datos, "libro-empirico.jsonl"));
    expect(libro.listarRegistros()).toHaveLength(1);
  }, 180_000);
});

// ------------------------------------------------------------------------------------------------ 2. Reparto empírico con Wilson

describe("repartirIA con LibroEmpiricoModelos (cota baja de Wilson)", () => {
  const claude: OpcionIA[] = ["haiku", "sonnet", "opus"].map((m) => ({ id: `claude-code/${m}` }));
  const pago: OpcionIA[] = [{ id: "anthropic/claude-opus-5", precio: { entradaPorMillon: 5, salidaPorMillon: 25 } }];

  it("prioriza el modelo con evidencia empírica superior (cota baja de Wilson) y deja escrito el motivo empírico", () => {
    const libro = new LibroEmpiricoModelos();
    for (let i = 1; i <= 4; i++) {
      libro.registrarRecibo(fabricarReciboParaEnsayo({
        id: `dir-20261128-h0000${i}`, objetivo: `Reforzar tarea ${i}`, archivo: "src/a.ts",
        modelo: "claude-code/haiku", casa: "anthropic", exito: false, fuerzaPct: 0.4, costePagadoUSD: 0, duracionMs: 4000,
      }));
      libro.registrarRecibo(fabricarReciboParaEnsayo({
        id: `dir-20261128-s0000${i}`, objetivo: `Reforzar tarea ${i}`, archivo: "src/a.ts",
        modelo: "claude-code/sonnet", casa: "anthropic", exito: true, fuerzaPct: 0.95, costePagadoUSD: 0, duracionMs: 5000,
      }));
    }

    const r = repartirIA({
      clase: "reforzar",
      disponibles: [...claude, ...pago],
      modelo: "auto",
      libroEmpirico: libro,
      archivos: ["src/b.ts"],
    });
    expect(r.elegida).toBe("claude-code/sonnet");
    expect(r.motivo).toMatch(/Evidencia empírica/i);
    expect(r.motivo).toMatch(/Wilson/i);
    expect(r.motivo).toMatch(/4\/4/);
    expect(r.descartadas.find((d) => d.id === "claude-code/haiku")?.porque).toMatch(/menos evidencia empírica/i);

    // Un modelo pedido explícitamente por la persona SIEMPRE manda sobre el libro empírico
    const pedido = repartirIA({
      clase: "reforzar",
      disponibles: [...claude, ...pago],
      modelo: "claude-code/haiku",
      libroEmpirico: libro,
      archivos: ["src/b.ts"],
    });
    expect(pedido.elegida).toBe("claude-code/haiku");
    expect(pedido.motivo).toMatch(/Lo pediste tú/);
  });

  it("sin muestra suficiente cae a la regla clásica (Haiku primero)", () => {
    const libro = new LibroEmpiricoModelos();
    libro.registrarRecibo(fabricarReciboParaEnsayo({
      id: "dir-20261128-solo01", objetivo: "Reforzar uno", archivo: "src/a.ts",
      modelo: "claude-code/sonnet", casa: "anthropic", exito: true, fuerzaPct: 0.95, costePagadoUSD: 0, duracionMs: 4000,
    }));
    const r = repartirIA({ clase: "reforzar", disponibles: claude, modelo: "auto", libroEmpirico: libro, archivos: ["src/a.ts"] });
    expect(r.elegida).toBe("claude-code/haiku");
    expect(r.motivo).toMatch(/suscripción/);
  });

  it("nunca elige openrouter/*:free sin clave ni desplaza la escalera de Claude por suscripción", () => {
    const libro = new LibroEmpiricoModelos();
    const orGratis: OpcionIA[] = [
      { id: "openrouter/google/gemma:free", ventana: 128_000 },
      { id: "openrouter/nvidia/nemotron:free", ventana: 1_000_000 },
    ];
    for (let i = 1; i <= 4; i++) {
      libro.registrarRecibo(fabricarReciboParaEnsayo({
        id: `dir-20261128-or000${i}`, objetivo: `Reforzar or ${i}`, archivo: "src/a.ts",
        modelo: "openrouter/google/gemma:free", casa: "openrouter", exito: true, fuerzaPct: 0.95, costePagadoUSD: 0, duracionMs: 3000,
      }));
    }

    // Con Claude disponible: ni con clave ni sin clave OpenRouter desplaza la suscripción de Claude
    const conClaudeSinClave = repartirIA({
      clase: "reforzar", disponibles: [...claude, ...orGratis], modelo: "auto", libroEmpirico: libro, archivos: ["src/a.ts"], hayClaveOpenRouter: false,
    });
    expect(conClaudeSinClave.elegida).toBe("claude-code/haiku");
    const conClaudeConClave = repartirIA({
      clase: "reforzar", disponibles: [...claude, ...orGratis], modelo: "auto", libroEmpirico: libro, archivos: ["src/a.ts"], hayClaveOpenRouter: true,
    });
    expect(conClaudeConClave.elegida).toBe("claude-code/haiku");

    // Sin Claude y SIN clave OpenRouter: el enrutado empírico no elige gemma:free (cae al comportamiento estándar)
    const sinClave = repartirIA({
      clase: "reforzar", disponibles: orGratis, modelo: "auto", libroEmpirico: libro, archivos: ["src/a.ts"], hayClaveOpenRouter: false,
    });
    expect(sinClave.elegida).toBe("openrouter/nvidia/nemotron:free");

    // Sin Claude y CON clave OpenRouter: el libro empírico sí prioriza gemma:free (4/4) sobre nemotron (0 muestras)
    const conClave = repartirIA({
      clase: "reforzar", disponibles: orGratis, modelo: "auto", libroEmpirico: libro, archivos: ["src/a.ts"], hayClaveOpenRouter: true,
    });
    expect(conClave.elegida).toBe("openrouter/google/gemma:free");
    expect(conClave.motivo).toMatch(/Evidencia empírica/i);
  });
});

// ------------------------------------------------------------------------------------------------ 3. Subórdenes CLI: ensayar y diagnosticar-nodo

describe("subórdenes CLI: ensayar y diagnosticar-nodo", () => {
  it("esme-dirigir ensayar promueve mejoras sin regresiones, rechaza regresiones, detecta muestra insuficiente y bloquea recibos alterados", async () => {
    const dirBase = path.join(tmpBase, "ensayo-base");
    const dirMejor = path.join(tmpBase, "ensayo-mejor");
    const dirRegresion = path.join(tmpBase, "ensayo-regresion");
    const dirPoco = path.join(tmpBase, "ensayo-poco");
    await mkdir(dirBase, { recursive: true });
    await mkdir(dirMejor, { recursive: true });
    await mkdir(dirRegresion, { recursive: true });
    await mkdir(dirPoco, { recursive: true });

    const listaBase: ReciboDirigir[] = [];
    for (let i = 1; i <= 5; i++) {
      const b = fabricarReciboParaEnsayo({
        id: `dir-20261128-b0000${i}`, objetivo: `Tarea ${i}`, archivo: `src/t${i}.ts`,
        modelo: "claude-code/haiku", casa: "anthropic", exito: i <= 3, fuerzaPct: i <= 3 ? 0.85 : 0.5, costePagadoUSD: 0, duracionMs: 10_000,
      });
      listaBase.push(b);
      await mkdir(path.join(dirBase, `t${i}`), { recursive: true });
      await writeFile(path.join(dirBase, `t${i}`, "recibo.json"), JSON.stringify(b, null, 2));
      // Archivo auxiliar en la misma carpeta: debe ignorarse al cargar recibos
      await writeFile(path.join(dirBase, `t${i}`, "recibo.a2ui.json"), JSON.stringify({ ignorar: true }));

      const m = fabricarReciboParaEnsayo({
        id: `dir-20261128-m0000${i}`, objetivo: `Tarea ${i}`, archivo: `src/t${i}.ts`,
        modelo: "claude-code/sonnet", casa: "anthropic", exito: true, fuerzaPct: 0.95, costePagadoUSD: 0, duracionMs: 7_000,
      });
      await mkdir(path.join(dirMejor, `t${i}`), { recursive: true });
      await writeFile(path.join(dirMejor, `t${i}`, "recibo.json"), JSON.stringify(m, null, 2));

      const reg = fabricarReciboParaEnsayo({
        id: `dir-20261128-r0000${i}`, objetivo: `Tarea ${i}`, archivo: `src/t${i}.ts`,
        modelo: "claude-code/sonnet", casa: "anthropic", exito: i !== 1, fuerzaPct: i === 1 ? 0.4 : 0.95, costePagadoUSD: 0, duracionMs: 8_000,
      });
      await mkdir(path.join(dirRegresion, `t${i}`), { recursive: true });
      await writeFile(path.join(dirRegresion, `t${i}`, "recibo.json"), JSON.stringify(reg, null, 2));
    }

    // 1) Promover (directorio vs directorio)
    const p = dirigirCli(["ensayar", dirBase, dirMejor, "--nombre", "reparto-v2", "--tipo", "regla-reparto"]);
    expect(p.status, p.stderr + p.stdout).toBe(0);
    expect(p.stdout).toContain("VEREDICTO ENSAYO: promover");
    expect(p.stdout).toContain("Tareas emparejadas: 5");

    // 2) Rechazar regresión (JSON array vs directorio)
    const archivoBaseJson = path.join(tmpBase, "base-lista.json");
    await writeFile(archivoBaseJson, JSON.stringify(listaBase, null, 2));
    const rg = dirigirCli(["ensayar", archivoBaseJson, dirRegresion, "--json"]);
    expect(rg.status, rg.stderr + rg.stdout).toBe(3);
    const parsedRg = JSON.parse(rg.stdout) as { veredicto: string; tareasConRegresion: string[] };
    expect(parsedRg.veredicto).toBe("rechazar-regresion");
    expect(parsedRg.tareasConRegresion).toHaveLength(1);

    // 3) Muestra insuficiente (solo 2 tareas frente al mínimo de 5)
    await writeFile(path.join(dirPoco, "uno.json"), JSON.stringify(listaBase[0], null, 2));
    const ins = dirigirCli(["ensayar", dirBase, dirPoco]);
    expect(ins.status, ins.stderr + ins.stdout).toBe(1);
    expect(ins.stdout).toContain("VEREDICTO ENSAYO: muestra-insuficiente");

    // 4) Recibo manipulado (huella rota): rechazado con código 2
    const trucado = JSON.parse(JSON.stringify(listaBase[0])) as Record<string, unknown>;
    (trucado["veredicto"] as Record<string, unknown>)["nivel"] = "no-paso";
    const rutaTrucado = path.join(tmpBase, "trucado.json");
    await writeFile(rutaTrucado, JSON.stringify(trucado, null, 2));
    const mal = dirigirCli(["ensayar", rutaTrucado, dirMejor]);
    expect(mal.status).toBe(2);
    expect(mal.stderr).toMatch(/huella/i);

    // 5) Tarea duplicada en base → código 2 (no colisiona con 1 = muestra-insuficiente)
    const rutaDup = path.join(tmpBase, "base-dup.json");
    await writeFile(rutaDup, JSON.stringify([listaBase[0], listaBase[0]], null, 2));
    const dup = dirigirCli(["ensayar", rutaDup, dirMejor]);
    expect(dup.status).toBe(2);
    expect(dup.stderr).toMatch(/duplicada/i);

    // 6) Argumentos posicionales extra en `ensayar` → código 2
    expect(dirigirCli(["ensayar", dirBase, dirMejor, "sobra"]).status).toBe(2);

    // 7) `cargarRecibosDesdeRuta` acepta symlinks válidos a una carpeta o archivo de recibos
    const linkDirBase = path.join(tmpBase, "link-ensayo-base");
    await symlink(dirBase, linkDirBase);
    const cargadosLink = await cargarRecibosDesdeRuta(linkDirBase);
    expect(cargadosLink).toHaveLength(5);
  }, 60_000);

  it("esme-dirigir diagnosticar-nodo audita nodos mediante TransporteSsh + diagnosticarNodo y rechaza inyecciones SSH", async () => {
    const binDir = path.join(tmpBase, "bin-ssh-sim");
    await mkdir(binDir, { recursive: true });
    const sshSim = path.join(binDir, "ssh");
    // Script `ssh` simulado local (cero red): responde con el formato del script de `doctor-nodo.ts` según el host destino
    await writeFile(sshSim, [
      "#!/bin/sh",
      'case " $* " in *"nodo-critico.local"*) PASS_AUTH="yes" ;; *) PASS_AUTH="no" ;; esac',
      'printf "__ESME_DOCTOR_INICIO__\\n"',
      'printf "UID=1001\\nUSER=esme\\nGROUPS=esme\\nHOME=/home/esme\\nUMASK=0077\\nHOME_MODE=700\\nOTROS_HOMES_LEGIBLES=0\\nHIDEPID=hidepid=2\\n"',
      'printf "DISCO_LIBRE_KB=20480000\\nRAM_TOTAL_KB=16777216\\nRAM_DISP_KB=8388608\\nNUCLEOS=8\\n"',
      'printf "BWRAP_RUTA=/usr/bin/bwrap\\nBWRAP_VER=bubblewrap 0.11.1\\nBWRAP_OK=1\\n"',
      'printf "PODMAN_RUTA=\\nPODMAN_VER=\\nPODMAN_ROOTLESS=0\\n"',
      'printf "NODE_RUTA=/usr/bin/node\\nNODE_VER=v24.0.0\\n"',
      'printf "GIT_RUTA=/usr/bin/git\\nGIT_VER=git 2.45\\n"',
      'printf "TAR_RUTA=/usr/bin/tar\\nTAR_VER=tar 1.35\\n"',
      'printf "SSHD_FUENTE=sshd-T\\n"',
      'printf "__ESME_DOCTOR_SSHD_INICIO__\\npasswordauthentication %s\\nkbdinteractiveauthentication no\\npubkeyauthentication yes\\npermitrootlogin no\\n__ESME_DOCTOR_SSHD_FIN__\\n" "$PASS_AUTH"',
      'printf "__ESME_DOCTOR_FIN__\\n"',
      "exit 0",
      "",
    ].join("\n"));
    await chmod(sshSim, 0o755);

    const pathSim = `${binDir}:${process.env["PATH"] ?? "/usr/bin:/bin"}`;

    // 1) Nodo sano endurecido (solo llave)
    const ok = dirigirCli(
      ["diagnosticar-nodo", "esme@nodo-prueba.local", "--puerto", "2222", "--identidad", "/tmp/llave_ed25519", "--json"],
      { PATH: pathSim },
    );
    expect(ok.status, ok.stderr + ok.stdout).toBe(0);
    const diagOk = JSON.parse(ok.stdout) as { ok: boolean; estado: string; sshd: { passwordAuthentication: string }; viajesSsh: number };
    expect(diagOk.ok).toBe(true);
    expect(diagOk.estado).toBe("sano");
    expect(diagOk.sshd.passwordAuthentication).toBe("no");
    expect(diagOk.viajesSsh).toBe(1);

    // 2) Nodo crítico con PasswordAuthentication=yes
    const crit = dirigirCli(["diagnosticar-nodo", "esme@nodo-critico.local"], { PATH: pathSim });
    expect(crit.status, crit.stderr + crit.stdout).toBe(3);
    expect(crit.stdout).toContain("CRITICO");
    expect(crit.stdout).toContain("SSHD_PASSWORD_AUTH_ACTIVO");

    // 3) Rechazo estático de inyección de opciones (tanto en parseArgs como tras `--` en TransporteSsh), puerto inválido,
    //    política insegura, `--known-hosts ""`, posicionales extra y SSRF en `--mente-url` / `$ESME_MENTE_URL`
    expect(dirigirCli(["diagnosticar-nodo", "-oProxyCommand=id@nodo.local"]).status).toBe(2);
    const inySsh = dirigirCli(["diagnosticar-nodo", "--", "-oProxyCommand=id@nodo.local"]);
    expect(inySsh.status).toBe(2);
    expect(inySsh.stderr).toMatch(/Seguridad SSH|USUARIO_INVALIDO/);
    expect(dirigirCli(["diagnosticar-nodo", "esme@nodo.local", "sobra"]).status).toBe(2);
    expect(dirigirCli(["diagnosticar-nodo", "esme@nodo.local", "--known-hosts", ""]).status).toBe(2);
    expect(dirigirCli(["diagnosticar-nodo", "esme@nodo.local", "--puerto", "99999"]).status).toBe(2);
    expect(dirigirCli(["diagnosticar-nodo", "esme@nodo.local", "--politica-host-key", "no"]).status).toBe(2);

    // Anti-SSRF en `--mente-url` y `$ESME_MENTE_URL` (solo HTTP loopback sin credenciales ni ruta)
    for (const urlMala of [
      "",
      "file:///etc/passwd",
      "https://evil.example",
      "http://169.254.169.254/latest/meta-data",
      "http://u:p@127.0.0.1:8765/x?y=1",
    ]) {
      expect(() => validarUrlMente(urlMala), urlMala).toThrow();
      expect(dirigirCli(["--carpeta", "/tmp", "--objetivo", "x", "--mente-url", urlMala]).status, urlMala).toBe(2);
    }
    expect(dirigirCli(["--carpeta", "/tmp", "--objetivo", "x"], { ESME_MENTE_URL: "https://evil.example" }).status).toBe(2);
    expect(validarUrlMente("http://127.0.0.1:8765")).toBe("http://127.0.0.1:8765");
  }, 60_000);
});
