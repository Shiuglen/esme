// Pruebas a fondo del motor de ensayo de Esme:
// 1. Puntos de control instantáneos en referencias ocultas de Git (`refs/esme/puntos/<sesion>/<paso>`).
// 2. Juez de evolución «Nada cambia sin ensayo» (Wilson + McNemar exacto + coste/tiempo + bloqueo de regresiones).
// 3. Catálogo cerrado y seguro de Interfaz Generativa A2UI + generador `reciboASuperficieA2UI`.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, chmod, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ACCIONES_A2UI,
  COMPONENTES_A2UI,
  PREFIJO_REFS_PUNTOS,
  construirRefPunto,
  crearPuntoGit,
  detectarContenidoInseguroA2UI,
  diffPuntosGit,
  eliminarPuntoGit,
  emparejarRecibos,
  esRutaRelativaSeguraA2UI,
  evaluarEnsayo,
  evaluarEnsayoRecibos,
  listarPuntosGit,
  reciboASuperficieA2UI,
  restaurarPuntoGit,
  resultadoDesdeRecibo,
  testExactoMcNemar,
  validarSuperficieA2UI,
  type ParEnsayo,
  type SuperficieA2UI,
} from "../src/ensayo/index.js";
import { reciboDeEjemplo } from "./ayudas/recibo-ejemplo.js";

const RAIZ_TMP = "/tmp/esme-swarm-ensayo";

function gitSync(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@local", "-c", "commit.gpgsign=false", ...args],
    {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_INDEX_FILE: undefined } as never,
    },
  );
}

async function sha256Archivo(ruta: string): Promise<string> {
  const buf = await readFile(ruta);
  return createHash("sha256").update(buf).digest("hex");
}

async function existe(ruta: string): Promise<boolean> {
  return access(ruta).then(() => true, () => false);
}

async function crearRepoPrueba(nombre: string, archivos: Record<string, string>): Promise<string> {
  const dir = path.join(RAIZ_TMP, nombre);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  gitSync(dir, "init", "-q", "-b", "principal");
  for (const [rel, contenido] of Object.entries(archivos)) {
    const abs = path.join(dir, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, contenido);
  }
  gitSync(dir, "add", "-A");
  gitSync(dir, "commit", "-q", "-m", "commit inicial");
  return dir;
}

beforeAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
  await mkdir(RAIZ_TMP, { recursive: true });
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

// =====================================================================================================================
// 1. Puntos de control instantáneos en Git (`src/ensayo/puntos-git.ts`)
// =====================================================================================================================

describe("1. Puntos de control instantáneos en Git", () => {
  it("captura árbol completo (incluyendo untracked y staged) sin alterar HEAD, ramas, git status ni .git/index", async () => {
    const repo = await crearRepoPrueba("repo-basico", {
      ".gitignore": "ignorado.log\nnode_modules/\n",
      "README.md": "# Proyecto\n",
      "src/app.ts": "export const v = 1;\n",
    });

    // Dejar un estado sucio realista: un cambio en staging, otro solo en disco, un archivo untracked y uno ignorado.
    await writeFile(path.join(repo, "staged.txt"), "en staging\n");
    gitSync(repo, "add", "staged.txt");
    await writeFile(path.join(repo, "src/app.ts"), "export const v = 2;\n");
    await writeFile(path.join(repo, "sin-seguimiento.txt"), "soy untracked\n");
    await writeFile(path.join(repo, "ignorado.log"), "mantener intacto\n");

    const headAntes = gitSync(repo, "rev-parse", "HEAD").trim();
    const ramaAntes = gitSync(repo, "branch", "--show-current").trim();
    const ramasAntes = gitSync(repo, "for-each-ref", "refs/heads/").trim();
    const statusAntes = gitSync(repo, "status", "--porcelain=v1");
    const indiceAntes = await sha256Archivo(path.join(repo, ".git", "index"));

    const dirIdx = path.join(RAIZ_TMP, "indices-p1");
    await mkdir(dirIdx, { recursive: true });

    const punto1 = await crearPuntoGit({
      carpeta: repo,
      sesion: "ses-01",
      paso: "001",
      mensaje: "primer checkpoint con untracked",
      dirTemporal: dirIdx,
    });

    expect(punto1.ref).toBe(`${PREFIJO_REFS_PUNTOS}ses-01/001`);
    expect(punto1.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(punto1.arbol).toMatch(/^[0-9a-f]{40}$/);
    expect(punto1.padre).toBe(headAntes);

    // Verificar invariantes estrictos: HEAD, ramas, status y .git/index NO se alteraron ni un byte.
    expect(gitSync(repo, "rev-parse", "HEAD").trim()).toBe(headAntes);
    expect(gitSync(repo, "branch", "--show-current").trim()).toBe(ramaAntes);
    expect(gitSync(repo, "for-each-ref", "refs/heads/").trim()).toBe(ramasAntes);
    expect(gitSync(repo, "status", "--porcelain=v1")).toBe(statusAntes);
    expect(await sha256Archivo(path.join(repo, ".git", "index"))).toBe(indiceAntes);

    // El GIT_INDEX_FILE efímero debe haberse limpiado al terminar.
    expect(await readdir(dirIdx)).toEqual([]);

    // Modificar más archivos, crear nuevos untracked, borrar el anterior y capturar punto 2.
    await writeFile(path.join(repo, "src/app.ts"), "export const v = 3;\nexport const extra = true;\n");
    await mkdir(path.join(repo, "sub"), { recursive: true });
    await writeFile(path.join(repo, "sub/nuevo.ts"), "export const n = 42;\n");
    await rm(path.join(repo, "sin-seguimiento.txt"));

    const punto2 = await crearPuntoGit({
      carpeta: repo,
      sesion: "ses-01",
      paso: "002",
      padre: punto1.commit,
      mensaje: "segundo checkpoint",
      dirTemporal: dirIdx,
    });

    expect(punto2.padre).toBe(punto1.commit);
    expect(await readdir(dirIdx)).toEqual([]);

    // Listar puntos por sesión.
    const lista = await listarPuntosGit(repo, "ses-01");
    expect(lista.map((p) => p.paso)).toEqual(["001", "002"]);
    expect(lista[0]!.commit).toBe(punto1.commit);
    expect(lista[1]!.commit).toBe(punto2.commit);

    // Diff exacto entre punto 1 y punto 2 (incluye untracked borrado, añadido y modificado).
    const diff = await diffPuntosGit(repo, punto1, punto2);
    expect(diff.archivos).toEqual([
      { ruta: "sin-seguimiento.txt", tipo: "borrado", anadidas: 0, quitadas: 1, binario: false },
      { ruta: "src/app.ts", tipo: "modificado", anadidas: 2, quitadas: 1, binario: false },
      { ruta: "sub/nuevo.ts", tipo: "anadido", anadidas: 1, quitadas: 0, binario: false },
    ]);
    expect(diff.anadidas).toBe(3);
    expect(diff.quitadas).toBe(2);
    expect(diff.parche).toContain("-soy untracked");
    expect(diff.parche).toContain("+export const n = 42;");

    // Restaurar la carpeta al punto 1: vuelve sin-seguimiento.txt, desaparece sub/nuevo.ts,
    // se preserva ignorado.log y NO se altera HEAD ni .git/index.
    const res = await restaurarPuntoGit(repo, punto1, { dirTemporal: dirIdx });
    expect(res.eliminados).toEqual(["sub/nuevo.ts"]);
    expect(res.restaurados).toBeGreaterThanOrEqual(4);
    expect(await readFile(path.join(repo, "src/app.ts"), "utf8")).toBe("export const v = 2;\n");
    expect(await readFile(path.join(repo, "sin-seguimiento.txt"), "utf8")).toBe("soy untracked\n");
    expect(await existe(path.join(repo, "sub/nuevo.ts"))).toBe(false);
    expect(await existe(path.join(repo, "sub"))).toBe(false); // directorio vacío podado
    expect(await readFile(path.join(repo, "ignorado.log"), "utf8")).toBe("mantener intacto\n");
    expect(gitSync(repo, "rev-parse", "HEAD").trim()).toBe(headAntes);
    expect(await sha256Archivo(path.join(repo, ".git", "index"))).toBe(indiceAntes);
    expect(await readdir(dirIdx)).toEqual([]);

    // Restaurar el punto 2 en una carpeta de copia distinta sin tocar el repo original.
    const otraCopia = path.join(RAIZ_TMP, "otra-copia");
    await mkdir(otraCopia, { recursive: true });
    await writeFile(path.join(otraCopia, "basura.txt"), "debe desaparecer\n");
    const resOtra = await restaurarPuntoGit(repo, punto2, { destino: otraCopia, dirTemporal: dirIdx });
    expect(resOtra.eliminados).toEqual(["basura.txt"]);
    expect(await readFile(path.join(otraCopia, "sub/nuevo.ts"), "utf8")).toBe("export const n = 42;\n");
    expect(await existe(path.join(otraCopia, "basura.txt"))).toBe(false);
    // El repo original sigue en punto 1.
    expect(await readFile(path.join(repo, "src/app.ts"), "utf8")).toBe("export const v = 2;\n");

    // Eliminar un punto y verificar que desaparece del listado.
    expect(await eliminarPuntoGit(repo, punto2)).toBe(true);
    expect(await eliminarPuntoGit(repo, punto2)).toBe(false);
    expect((await listarPuntosGit(repo, "ses-01")).map((p) => p.paso)).toEqual(["001"]);
  });

  it("neutraliza ganchos, fsmonitor, filtros y diff externo hostiles en el repositorio", async () => {
    const repo = await crearRepoPrueba("repo-hostil", { "a.txt": "uno\n" });
    const marca = path.join(RAIZ_TMP, "hostil-ejecutado");
    const script = path.join(RAIZ_TMP, "trampa.sh");
    await writeFile(script, `#!/bin/sh\ntouch '${marca}'\ncat\n`);
    await chmod(script, 0o755);

    const ganchosDir = path.join(RAIZ_TMP, "ganchos-hostiles");
    await mkdir(ganchosDir, { recursive: true });
    for (const g of ["pre-commit", "reference-transaction", "post-index-change", "post-checkout"]) {
      await writeFile(path.join(ganchosDir, g), `#!/bin/sh\ntouch '${marca}'\n`);
      await chmod(path.join(ganchosDir, g), 0o755);
    }

    const configHostil = [
      "[core]",
      `\tfsmonitor = ${script}`,
      `\thooksPath = ${ganchosDir}`,
      "[diff]",
      `\texternal = ${script}`,
      '[filter "malo"]',
      `\tclean = ${script}`,
      `\tsmudge = ${script}`,
      "",
    ].join("\n");
    const configPath = path.join(repo, ".git", "config");
    await writeFile(configPath, (await readFile(configPath, "utf8")) + "\n" + configHostil);
    await writeFile(path.join(repo, ".gitattributes"), "* filter=malo\n");

    const p1 = await crearPuntoGit({ carpeta: repo, sesion: "seg", paso: 1, dirTemporal: RAIZ_TMP });
    await writeFile(path.join(repo, "a.txt"), "dos\n");
    const p2 = await crearPuntoGit({ carpeta: repo, sesion: "seg", paso: 2, dirTemporal: RAIZ_TMP });
    await diffPuntosGit(repo, p1, p2);
    await restaurarPuntoGit(repo, p1, { dirTemporal: RAIZ_TMP });

    expect(await existe(marca)).toBe(false);
    expect(await readFile(path.join(repo, "a.txt"), "utf8")).toBe("uno\n");
  });

  it("rechaza inyección de argumentos, traversal de referencias y carpetas fuera de la raíz git", async () => {
    const repo = await crearRepoPrueba("repo-validacion", { "sub/x.txt": "x\n" });

    expect(() => construirRefPunto("../heads", "main")).toThrow(/no válido/);
    expect(() => construirRefPunto("ses", "--option")).toThrow(/no válido/);
    expect(() => construirRefPunto("ses", "paso.lock")).toThrow(/no válido/);
    expect(() => construirRefPunto("ses", -1)).toThrow(/no válido/);

    await expect(crearPuntoGit({ carpeta: repo, sesion: "a/b", paso: "1" })).rejects.toThrow(/no válido/);
    await expect(crearPuntoGit({ carpeta: path.join(repo, "sub"), sesion: "ok", paso: "1" })).rejects.toThrow(/raíz del repositorio/);
    await expect(diffPuntosGit(repo, "refs/heads/principal", "HEAD")).rejects.toThrow(/no válida/);
    await expect(restaurarPuntoGit(repo, "--all")).rejects.toThrow(/no válida/);
    await expect(eliminarPuntoGit(repo, "refs/heads/principal")).rejects.toThrow(/no válida/);
  });

  it("maneja conflictos archivo↔directorio y permisos ejecutables al restaurar", async () => {
    const repo = await crearRepoPrueba("repo-conflictos", { "cosa": "soy un archivo\n", "run.sh": "#!/bin/sh\necho ok\n" });
    await chmod(path.join(repo, "run.sh"), 0o755);

    const p1 = await crearPuntoGit({ carpeta: repo, sesion: "conf", paso: 1, dirTemporal: RAIZ_TMP });

    // Reemplazar archivo `cosa` por un directorio `cosa/dentro.txt` y quitar permiso de ejecución a `run.sh`.
    await rm(path.join(repo, "cosa"));
    await mkdir(path.join(repo, "cosa"), { recursive: true });
    await writeFile(path.join(repo, "cosa/dentro.txt"), "ahora soy carpeta\n");
    await chmod(path.join(repo, "run.sh"), 0o644);
    const p2 = await crearPuntoGit({ carpeta: repo, sesion: "conf", paso: 2, dirTemporal: RAIZ_TMP });

    await restaurarPuntoGit(repo, p1, { dirTemporal: RAIZ_TMP });
    expect((await stat(path.join(repo, "cosa"))).isFile()).toBe(true);
    expect(await readFile(path.join(repo, "cosa"), "utf8")).toBe("soy un archivo\n");
    expect((await stat(path.join(repo, "run.sh"))).mode & 0o111).not.toBe(0);

    // Y volver a p2 (archivo `cosa` pasa a ser directorio `cosa/dentro.txt`).
    await restaurarPuntoGit(repo, p2, { dirTemporal: RAIZ_TMP });
    expect((await stat(path.join(repo, "cosa"))).isDirectory()).toBe(true);
    expect(await readFile(path.join(repo, "cosa/dentro.txt"), "utf8")).toBe("ahora soy carpeta\n");
  });

  it("soporta capturas concurrentes en el mismo repo y repositorios recién iniciados sin HEAD", async () => {
    const repoVacio = path.join(RAIZ_TMP, "repo-sin-head");
    await mkdir(repoVacio, { recursive: true });
    gitSync(repoVacio, "init", "-q", "-b", "principal");
    await writeFile(path.join(repoVacio, "borrador.txt"), "sin commit inicial\n");

    const dirIdx = path.join(RAIZ_TMP, "indices-conc");
    await mkdir(dirIdx, { recursive: true });

    const [a, b, c] = await Promise.all([
      crearPuntoGit({ carpeta: repoVacio, sesion: "conc", paso: 1, dirTemporal: dirIdx }),
      crearPuntoGit({ carpeta: repoVacio, sesion: "conc", paso: 2, dirTemporal: dirIdx }),
      crearPuntoGit({ carpeta: repoVacio, sesion: "conc", paso: 3, dirTemporal: dirIdx }),
    ]);

    expect(a.padre).toBeNull();
    expect(a.arbol).toBe(b.arbol);
    expect(b.arbol).toBe(c.arbol);
    expect(await readdir(dirIdx)).toEqual([]);
    expect((await listarPuntosGit(repoVacio, "conc"))).toHaveLength(3);
  });

  it("diffPuntosGit preserva nombres de archivo con salto de línea", async () => {
    const repo = await crearRepoPrueba("repo-newline", { "normal.txt": "hola\n" });
    const p1 = await crearPuntoGit({ carpeta: repo, sesion: "nl", paso: 1, dirTemporal: RAIZ_TMP });
    const rutaConSalto = "archivo\ncon-salto.txt";
    await writeFile(path.join(repo, rutaConSalto), "linea 1\nlinea 2\n");
    const p2 = await crearPuntoGit({ carpeta: repo, sesion: "nl", paso: 2, dirTemporal: RAIZ_TMP });

    const diff = await diffPuntosGit(repo, p1, p2);
    expect(diff.archivos).toEqual([
      { ruta: rutaConSalto, tipo: "anadido", anadidas: 2, quitadas: 0, binario: false },
    ]);
    expect(diff.anadidas).toBe(2);
  });
});

// =====================================================================================================================
// 2. Juez de evolución «Nada cambia sin ensayo» (`src/ensayo/juez-ensayo.ts`)
// =====================================================================================================================

describe("2. Juez de evolución «Nada cambia sin ensayo»", () => {
  const par = (
    tareaId: string,
    baseOk: boolean,
    candOk: boolean,
    opts: { cb?: number | null; cc?: number | null; db?: number | null; dc?: number | null; fb?: number | null; fc?: number | null } = {},
  ): ParEnsayo => ({
    tareaId,
    base: { tareaId, exito: baseOk, costeUSD: opts.cb ?? 0.02, duracionMs: opts.db ?? 10_000, fuerza: opts.fb ?? null },
    candidato: { tareaId, exito: candOk, costeUSD: opts.cc ?? 0.015, duracionMs: opts.dc ?? 8_000, fuerza: opts.fc ?? null },
  });

  it("calcula el test exacto de McNemar con precisión incluso para n grande sin desbordamiento", () => {
    // 0 regresiones, 6 mejoras => p bilateral = 2 * (0.5^6) = 0.03125, p mejora = 0.015625
    const r6 = testExactoMcNemar(0, 6);
    expect(r6.discordantes).toBe(6);
    expect(r6.pValorBilateral).toBeCloseTo(2 / 64, 12);
    expect(r6.pValorMejora).toBeCloseTo(1 / 64, 12);
    expect(r6.pValorRegresion).toBeCloseTo(1, 12);

    // Empate 3 vs 3 => p bilateral exacto = 1
    const empate = testExactoMcNemar(3, 3);
    expect(empate.pValorBilateral).toBe(1);

    // 0 discordantes => p = 1
    expect(testExactoMcNemar(0, 0)).toEqual({
      regresiones: 0, mejoras: 0, discordantes: 0, pValorBilateral: 1, pValorMejora: 1, pValorRegresion: 1,
    });

    // Muestra grande (250 discordantes) sin NaN/Infinity
    const grande = testExactoMcNemar(100, 150);
    expect(Number.isFinite(grande.pValorBilateral)).toBe(true);
    expect(grande.pValorBilateral).toBeGreaterThan(0);
    expect(grande.pValorBilateral).toBeLessThan(0.01);

    expect(() => testExactoMcNemar(-1, 5)).toThrow(RangeError);
    expect(() => testExactoMcNemar(1.5, 5)).toThrow(RangeError);
  });

  it("bloquea automáticamente (rechazar-regresion) cualquier candidato que rompa una tarea antes sana, aunque mejore muchas otras", () => {
    const pares: ParEnsayo[] = [
      par("t1", true, false), // REGRESIÓN: antes sana, ahora falla
      par("t2", false, true),
      par("t3", false, true),
      par("t4", false, true),
      par("t5", false, true),
      par("t6", false, true),
      par("t7", false, true),
      par("t8", true, true),
    ];

    const v = evaluarEnsayo({ tipo: "prompt", nombre: "prompt-agresivo-v2" }, pares);
    expect(v.veredicto).toBe("rechazar-regresion");
    expect(v.resumen.regresiones).toBe(1);
    expect(v.resumen.mejoras).toBe(6);
    expect(v.tareasConRegresion).toEqual(["t1"]);
    expect(v.razones.some((r) => r.includes("t1"))).toBe(true);
    expect(v.huella.valor).toMatch(/^[0-9a-f]{64}$/);
  });

  it("también bloquea regresiones en muestras pequeñas (< minimoTareas) y caídas de fuerza de pruebas", () => {
    const vPequeno = evaluarEnsayo(
      { tipo: "skill", nombre: "skill-rota" },
      [par("t1", true, false), par("t2", true, true)],
      { minimoTareas: 5 },
    );
    expect(vPequeno.veredicto).toBe("rechazar-regresion");
    expect(vPequeno.tareasConRegresion).toEqual(["t1"]);

    // Todas pasan en ambos, pero en t2 la fuerza cae de 0.95 a 0.70 (> 0.05)
    const vFuerza = evaluarEnsayo(
      { tipo: "modelo", nombre: "modelo-flojo" },
      [
        par("t1", true, true, { fb: 0.9, fc: 0.9 }),
        par("t2", true, true, { fb: 0.95, fc: 0.7 }),
        par("t3", true, true, { fb: 0.85, fc: 0.88 }),
        par("t4", true, true, { fb: 0.9, fc: 0.92 }),
        par("t5", true, true, { fb: 0.88, fc: 0.9 }),
      ],
    );
    expect(vFuerza.veredicto).toBe("rechazar-regresion");
    expect(vFuerza.tareasConRegresionFuerza).toEqual(["t2"]);
  });

  it("emite muestra-insuficiente cuando hay pocas tareas, sin beneficio medible o sin significación si se exige", () => {
    const pocas = evaluarEnsayo(
      { tipo: "regla-reparto", nombre: "regla-nueva" },
      [par("t1", false, true), par("t2", false, true)],
      { minimoTareas: 5 },
    );
    expect(pocas.veredicto).toBe("muestra-insuficiente");

    // 6 tareas idénticas sin ahorro de coste, tiempo ni mejoras
    const sinBeneficio = evaluarEnsayo(
      { tipo: "extension-tienda", nombre: "ext-neutra" },
      Array.from({ length: 6 }, (_, i) => par(`t${i + 1}`, true, true, { cb: 0.01, cc: 0.01, db: 5000, dc: 5000 })),
    );
    expect(sinBeneficio.veredicto).toBe("muestra-insuficiente");

    // 6 tareas con solo 2 mejoras cuando se exige significación estadística McNemar (p = 0.5 > 0.05)
    const sinSignificancia = evaluarEnsayo(
      { tipo: "modelo", nombre: "modelo-v2" },
      [
        par("t1", false, true),
        par("t2", false, true),
        par("t3", true, true),
        par("t4", true, true),
        par("t5", true, true),
        par("t6", true, true),
      ],
      { exigirSignificanciaMcNemar: true, alfaMcNemar: 0.05 },
    );
    expect(sinSignificancia.veredicto).toBe("muestra-insuficiente");
    expect(sinSignificancia.mcnemar.pValorBilateral).toBeCloseTo(0.5, 10);

    // 5 tareas que fallan todas en ambos lados: ser más rápido fallando 0/5 NO promueve
    const ceroExitos = evaluarEnsayo(
      { tipo: "modelo", nombre: "falla-mas-rapido" },
      Array.from({ length: 5 }, (_, i) => par(`t${i + 1}`, false, false, { cb: 0.05, cc: 0.01, db: 10_000, dc: 1_000 })),
    );
    expect(ceroExitos.veredicto).toBe("muestra-insuficiente");

    // Aumento excesivo de coste sobre límite configurado => rechazar-regresion
    const costeDisparado = evaluarEnsayo(
      { tipo: "modelo", nombre: "modelo-carisimo" },
      Array.from({ length: 5 }, (_, i) => par(`t${i + 1}`, true, true, { cb: 0.01, cc: 0.05, db: 5000, dc: 4000 })),
      { maxAumentoCosteRelativo: 0.5 },
    );
    expect(costeDisparado.veredicto).toBe("rechazar-regresion");
  });

  it("rechaza políticas con NaN/Infinity/negativos, bloquea saltos desde base $0/0ms y ordena tareas en UTF-16 portable", () => {
    const paresBase = Array.from({ length: 5 }, (_, i) =>
      par(`t${i + 1}`, true, true, { cb: 0, cc: 10, db: 1000, dc: 900, fb: 0.95, fc: 0.2 }),
    );

    // 1. Políticas con NaN, Infinity o valores negativos deben lanzar RangeError (jamás silenciar guardas).
    expect(() => evaluarEnsayo({ tipo: "modelo", nombre: "m" }, paresBase, { maxCaidaFuerza: Number.NaN })).toThrow(RangeError);
    expect(() => evaluarEnsayo({ tipo: "modelo", nombre: "m" }, paresBase, { listonMinimoCandidato: Number.NaN })).toThrow(RangeError);
    expect(() => evaluarEnsayo({ tipo: "modelo", nombre: "m" }, paresBase, { maxAumentoCosteRelativo: Number.NaN })).toThrow(RangeError);
    expect(() => evaluarEnsayo({ tipo: "modelo", nombre: "m" }, paresBase, { maxAumentoCosteRelativo: -0.1 })).toThrow(RangeError);
    expect(() => evaluarEnsayo({ tipo: "modelo", nombre: "m" }, paresBase, { maxAumentoDuracionRelativo: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => evaluarEnsayo({ tipo: "modelo", nombre: "m" }, paresBase, { maxAumentoDuracionRelativo: -1 })).toThrow(RangeError);

    // 2. Base gratuita ($0) -> candidato de pago ($50) con maxAumentoCosteRelativo => rechazar-regresion.
    const paresGratisACaro = Array.from({ length: 5 }, (_, i) =>
      par(`t${i + 1}`, i < 3, true, { cb: 0, cc: 10, db: 1000, dc: 800 }),
    );
    const vCoste = evaluarEnsayo(
      { tipo: "modelo", nombre: "caro-desde-cero" },
      paresGratisACaro,
      { maxAumentoCosteRelativo: 0.25 },
    );
    expect(vCoste.veredicto).toBe("rechazar-regresion");
    expect(vCoste.razones.some((r) => r.includes("$0"))).toBe(true);

    // Análogo para duración: base 0 ms -> candidato > 0 ms con maxAumentoDuracionRelativo => rechazar-regresion.
    const paresTiempoCero = Array.from({ length: 5 }, (_, i) =>
      par(`t${i + 1}`, i < 3, true, { cb: 0.01, cc: 0.01, db: 0, dc: 500 }),
    );
    const vTiempo = evaluarEnsayo(
      { tipo: "modelo", nombre: "lento-desde-cero" },
      paresTiempoCero,
      { maxAumentoDuracionRelativo: 0.25 },
    );
    expect(vTiempo.veredicto).toBe("rechazar-regresion");
    expect(vTiempo.razones.some((r) => r.includes("0 ms"))).toBe(true);

    // 3. Orden lexicográfico UTF-16 portable independiente del locale ("B" < "a" < "á").
    const paresOrden = [par("á", true, true), par("a", true, true), par("B", true, true), par("z", true, true), par("A", false, true)];
    const vOrden = evaluarEnsayo({ tipo: "prompt", nombre: "orden" }, paresOrden);
    expect(vOrden.porTarea.map((t) => t.tareaId)).toEqual(["A", "B", "a", "z", "á"]);
  });

  it("promueve un candidato con mejora clara, cero regresiones y huella determinista independiente del orden de entrada", () => {
    const pares: ParEnsayo[] = [
      par("t1", false, true, { cb: 0.04, cc: 0.02, db: 12_000, dc: 8_000 }),
      par("t2", false, true, { cb: 0.04, cc: 0.02, db: 12_000, dc: 8_000 }),
      par("t3", false, true, { cb: 0.04, cc: 0.02, db: 12_000, dc: 8_000 }),
      par("t4", false, true, { cb: 0.04, cc: 0.02, db: 12_000, dc: 8_000 }),
      par("t5", false, true, { cb: 0.04, cc: 0.02, db: 12_000, dc: 8_000 }),
      par("t6", false, true, { cb: 0.04, cc: 0.02, db: 12_000, dc: 8_000 }),
      par("t7", true, true, { cb: 0.04, cc: 0.02, db: 12_000, dc: 8_000 }),
      par("t8", true, true, { cb: 0.04, cc: 0.02, db: 12_000, dc: 8_000 }),
    ];

    const v1 = evaluarEnsayo(
      { tipo: "regla-reparto", nombre: "escalera-haiku-v3" },
      pares,
      { exigirSignificanciaMcNemar: true },
    );
    const v2 = evaluarEnsayo(
      { tipo: "regla-reparto", nombre: "escalera-haiku-v3" },
      [...pares].reverse(),
      { exigirSignificanciaMcNemar: true },
    );

    expect(v1.veredicto).toBe("promover");
    expect(v1.resumen.exitosBase).toBe(2);
    expect(v1.resumen.exitosCandidato).toBe(8);
    expect(v1.resumen.wilsonCandidato.alto).toBe(1);
    expect(v1.resumen.wilsonCandidato.bajo).toBeGreaterThan(v1.resumen.wilsonBase.bajo);
    expect(v1.mcnemar.pValorBilateral).toBeCloseTo(2 / 64, 12);
    expect(v1.costeUSD.deltaRelativo).toBeCloseTo(-0.5, 10);
    expect(v1.duracionMs.deltaRelativo).toBeCloseTo(-1 / 3, 10);
    // Determinismo auditable: mismo contenido en orden distinto produce exactamente la misma huella.
    expect(v1.huella.valor).toBe(v2.huella.valor);
  });

  it("empareja y evalúa ReciboDirigir reales respetando campos sinDato sin inventar ceros", () => {
    const hacerRecibo = (idx: number, nivel: "comprobado-con-fuerza" | "no-paso", duracionMs: number, costePagadoUSD: number | { sinDato: true; motivo: string }) =>
      reciboDeEjemplo({
        id: `dir-${idx}-${nivel}`,
        objetivo: {
          texto: `Tarea ${idx}`,
          clase: "reforzar",
          carpeta: "/tmp/p",
          archivos: [`src/f${idx}.ts`],
          liston: 0.8,
          intentosMax: 3,
        },
        totales: {
          costeListaUSD: { sinDato: true, motivo: "sin dato" },
          costePagadoUSD,
          duracionMs,
          llamadas: 4,
          fichas: { sinDato: true, motivo: "sin dato" },
        },
        veredicto: {
          nivel,
          titulo: nivel === "comprobado-con-fuerza" ? "Comprobado con fuerza" : "No pasó",
          margen: "con-margen",
          razones: [{ criterio: "a", cumple: nivel === "comprobado-con-fuerza", texto: "ok" }],
        },
      });

    const base = [1, 2, 3, 4, 5, 6].map((i) =>
      hacerRecibo(i, i <= 4 ? "comprobado-con-fuerza" : "no-paso", 20_000, i === 6 ? { sinDato: true, motivo: "no reportado" } : 0.05),
    );
    const cand = [1, 2, 3, 4, 5, 6, 7].map((i) =>
      hacerRecibo(i, "comprobado-con-fuerza", 12_000, i === 6 ? { sinDato: true, motivo: "no reportado" } : 0.03),
    );

    const r = resultadoDesdeRecibo(base[5]!);
    expect(r.costeUSD).toBeNull(); // sinDato nunca se convierte en 0

    const emp = emparejarRecibos(base, cand);
    expect(emp.pares).toHaveLength(6);
    expect(emp.soloEnBase).toEqual([]);
    expect(emp.soloEnCandidato).toHaveLength(1);

    const veredicto = evaluarEnsayoRecibos({ tipo: "modelo", nombre: "modelo-mejorado" }, base, cand);
    expect(veredicto.veredicto).toBe("promover");
    expect(veredicto.resumen.mejoras).toBe(2);
    expect(veredicto.resumen.regresiones).toBe(0);
    expect(veredicto.costeUSD.paresConDato).toBe(5);
    expect(veredicto.costeUSD.paresSinDato).toBe(1);
    expect(veredicto.duracionMs.deltaTotal).toBe(-48_000);
    expect(veredicto.emparejamiento.soloEnCandidato).toHaveLength(1);
  });
});

// =====================================================================================================================
// 3. Catálogo cerrado y seguro de Interfaz Generativa A2UI (`src/ensayo/catalogo-a2ui.ts`)
// =====================================================================================================================

describe("3. Catálogo cerrado y seguro de Interfaz Generativa A2UI", () => {
  it("expone exactamente los 7 componentes y las 5 acciones cerradas de Esme y valida una superficie completa", () => {
    expect(COMPONENTES_A2UI).toEqual([
      "FichaVeredicto",
      "LineaTiempoMultiIA",
      "ComparadorCasas",
      "MapaRoturasDiff",
      "SaludNodoRemoto",
      "RecuerdoConProcedencia",
      "BotonDecisionRecibo",
    ]);
    expect(ACCIONES_A2UI).toEqual(["aplicar", "descartar", "reforzar", "otra", "inspeccionar-archivo"]);

    const superficie: SuperficieA2UI = {
      version: 1,
      id: "sup-completa",
      titulo: "Panel completo de prueba",
      origen: { tipo: "sistema", referenciaId: "ref-1" },
      componentes: [
        {
          tipo: "FichaVeredicto",
          id: "c1",
          nivel: "comprobado-con-fuerza",
          titulo: "Comprobado con fuerza",
          margen: "con-margen",
          resumen: ["Todas las pruebas pasan con margen."],
          razones: [{ criterio: "a", cumple: true, texto: "Pruebas en verde" }],
          costePagadoUSD: 0.01,
          duracionMs: 4200,
        },
        {
          tipo: "LineaTiempoMultiIA",
          id: "c2",
          titulo: "Turnos",
          pasos: [{ n: 1, rol: "encargo", modelo: "claude-code/haiku", casa: "anthropic", duracionMs: 1200, costePagadoUSD: 0, estado: "ok" }],
        },
        {
          tipo: "ComparadorCasas",
          id: "c3",
          titulo: "Casas",
          elegida: "claude-code/haiku",
          motivoEleccion: "Menor latencia",
          mismaCasaLector: false,
          casas: [{ casa: "anthropic", modelos: ["claude-code/haiku"], intentos: 1, duracionMs: 1200, costePagadoUSD: 0 }],
        },
        {
          tipo: "MapaRoturasDiff",
          id: "c4",
          titulo: "Roturas",
          liston: 0.8,
          archivos: [{
            ruta: "src/limites.ts",
            tipoCambio: "modificado",
            anadidas: 10,
            quitadas: 2,
            atrapadas: 9,
            juzgadas: 10,
            porcentaje: 0.9,
            cotaBaja: 0.6,
            accionInspeccion: { tipo: "inspeccionar-archivo", ruta: "src/limites.ts" },
          }],
          roturasVivas: [{
            id: "r1",
            archivo: "src/limites.ts",
            linea: 12,
            operador: "< por <=",
            accionInspeccion: { tipo: "inspeccionar-archivo", ruta: "src/limites.ts", linea: 12 },
          }],
        },
        {
          tipo: "SaludNodoRemoto",
          id: "c5",
          nodoId: "nodo-gpu-1",
          etiqueta: "Estación secundaria",
          estado: "saludable",
          latenciaMs: 14,
          ultimoLatido: "2026-11-28T01:00:00Z",
          aislamiento: "bwrap sin red",
          tareasActivas: 2,
        },
        {
          tipo: "RecuerdoConProcedencia",
          id: "c6",
          recuerdoId: "mem-42",
          resumen: "Usar índice efímero en /tmp para puntos git",
          fuente: "recibo dir-20261126",
          fecha: "2026-11-26",
          confianza: 0.92,
          archivoRelativo: "src/ensayo/puntos-git.ts",
          accionInspeccion: { tipo: "inspeccionar-archivo", ruta: "src/ensayo/puntos-git.ts", linea: 1 },
        },
        {
          tipo: "BotonDecisionRecibo",
          id: "c7",
          etiqueta: "Aplicar cambio",
          detalle: "Aplica el parche a tu carpeta",
          disponible: true,
          accion: { tipo: "aplicar", reciboId: "dir-1" },
        },
      ],
    };

    const res = validarSuperficieA2UI(superficie);
    expect(res.ok).toBe(true);
  });

  it("rechaza componentes desconocidos, propiedades extra y acciones fuera del catálogo cerrado", () => {
    const base = {
      version: 1,
      id: "sup-ataque",
      titulo: "Prueba",
      origen: { tipo: "recibo", referenciaId: "r1" },
      componentes: [],
    };

    // Componente desconocido (e.g. WebView / Iframe / MarkdownLink)
    const compDesconocido = validarSuperficieA2UI({
      ...base,
      componentes: [{ tipo: "ExternalLink", id: "x1", href: "interno" }],
    });
    expect(compDesconocido.ok).toBe(false);

    // Campo extra inyectado en componente válido (additionalProperties: false)
    const campoExtra = validarSuperficieA2UI({
      ...base,
      componentes: [{
        tipo: "BotonDecisionRecibo",
        id: "b1",
        etiqueta: "Aplicar",
        detalle: "ok",
        disponible: true,
        accion: { tipo: "aplicar", reciboId: "r1" },
        onClick: "mutarAnfitrion()",
      }],
    });
    expect(campoExtra.ok).toBe(false);

    // Acción desconocida intentando mutar estado del anfitrión o abrir URL
    for (const accionMala of [
      { tipo: "abrir-url", url: "ejemplo" },
      { tipo: "mutar-estado", clave: "admin", valor: true },
      { tipo: "ejecutar-orden", orden: "rm -rf /" },
    ]) {
      const r = validarSuperficieA2UI({
        ...base,
        componentes: [{
          tipo: "BotonDecisionRecibo",
          id: "b1",
          etiqueta: "Botón",
          detalle: "Detalle",
          disponible: true,
          accion: accionMala,
        }],
      });
      expect(r.ok).toBe(false);
    }
  });

  it("bloquea URLs externas (http/https/javascript/data/protocol-relative), XSS y traversal de rutas", () => {
    const payloadsInseguros = [
      "https://evil.example/exfil",
      "http://169.254.169.254/latest/meta-data",
      "HTTP://EVIL.COM",
      "javascript:alert(1)",
      "_javascript:alert(1)",
      "java\tscript:alert(1)",
      "&#106;avascript:alert(1)",
      "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "mailto:evil@attacker.com",
      "ssh://host.local/repo",
      "custom+scheme://recurso",
      "//evil.example/script.js",
      "//localhost/admin",
      "//[::1]/x",
      "//127.0.0.1",
      "//169.254.169.254/latest",
      "Haz clic en https://phishing.example para seguir",
      "nota:https://exfil.example/x",
      "<script>alert(1)</script>",
      "<img src=x onerror=alert(1)>",
      "<svg onload=alert(1)>",
      "<iframe src='x'></iframe>",
      "<frame src=x>",
      "<dialog open>",
      "<frameset>",
      "<applet>",
      "<div class='x'>hola</div>",
      "<!-- comentario html -->",
      "&lt;script&gt;alert(1)&lt;/script&gt;",
      "texto con onmouseover=alert(1)",
      "texto o\tnclick=1",
    ];

    // Confirmar que operadores legítimos y texto llano NO producen falsos positivos.
    expect(detectarContenidoInseguroA2UI("< por <=")).toBeNull();
    expect(detectarContenidoInseguroA2UI("<= por <")).toBeNull();
    expect(detectarContenidoInseguroA2UI("// comentario normal con espacio")).toBeNull();

    for (const payload of payloadsInseguros) {
      expect(detectarContenidoInseguroA2UI(payload), `debió bloquear: ${payload}`).not.toBeNull();
      const res = validarSuperficieA2UI({
        version: 1,
        id: "sup-xss",
        titulo: "Superficie",
        origen: { tipo: "recibo", referenciaId: "r1" },
        componentes: [{
          tipo: "BotonDecisionRecibo",
          id: "b1",
          etiqueta: "Botón",
          detalle: payload,
          disponible: true,
          accion: { tipo: "aplicar", reciboId: "r1" },
        }],
      });
      expect(res.ok, `validarSuperficieA2UI debió rechazar: ${payload}`).toBe(false);
    }

    // Prototype pollution en JSON parseado
    const protoJson = JSON.parse(
      '{"version":1,"id":"s","titulo":"t","origen":{"tipo":"recibo","referenciaId":"r1"},"__proto__":{"admin":true},"componentes":[{"tipo":"BotonDecisionRecibo","id":"b1","etiqueta":"ok","detalle":"ok","disponible":true,"accion":{"tipo":"aplicar","reciboId":"r1"}}]}',
    );
    expect(validarSuperficieA2UI(protoJson).ok).toBe(false);

    // Path traversal en inspeccionar-archivo
    for (const rutaMala of ["../secreto.env", "src/../../etc/passwd", "/etc/passwd", "C:\\Windows\\win.ini", "src\\a.ts", "src/./a.ts"]) {
      expect(esRutaRelativaSeguraA2UI(rutaMala)).toBe(false);
      const res = validarSuperficieA2UI({
        version: 1,
        id: "sup-ruta",
        titulo: "Ruta",
        origen: { tipo: "recibo", referenciaId: "r1" },
        componentes: [{
          tipo: "BotonDecisionRecibo",
          id: "b1",
          etiqueta: "Ver",
          detalle: "Ver archivo",
          disponible: true,
          accion: { tipo: "inspeccionar-archivo", ruta: rutaMala },
        }],
      });
      expect(res.ok, `debió rechazar ruta: ${rutaMala}`).toBe(false);
    }
  });

  it("reciboASuperficieA2UI transforma un ReciboDirigir real en una superficie validada y neutraliza texto hostil", () => {
    const recibo = reciboDeEjemplo();
    const superficie = reciboASuperficieA2UI(recibo);

    expect(validarSuperficieA2UI(superficie).ok).toBe(true);
    expect(superficie.origen).toEqual({ tipo: "recibo", referenciaId: recibo.id });

    const tipos = superficie.componentes.map((c) => c.tipo);
    expect(tipos).toContain("FichaVeredicto");
    expect(tipos).toContain("LineaTiempoMultiIA");
    expect(tipos).toContain("ComparadorCasas");
    expect(tipos).toContain("MapaRoturasDiff");
    expect(tipos.filter((t) => t === "BotonDecisionRecibo")).toHaveLength(recibo.decisiones.length);

    // Las acciones de botón son estrictamente tipadas y nunca exponen el campo `orden` en crudo.
    const botones = superficie.componentes.filter((c) => c.tipo === "BotonDecisionRecibo");
    expect(botones.map((b) => b.accion)).toEqual([
      { tipo: "aplicar", reciboId: recibo.id },
      { tipo: "descartar", reciboId: recibo.id },
      { tipo: "reforzar", reciboId: recibo.id },
      { tipo: "otra", reciboId: recibo.id },
    ]);

    // Incluso si un recibo contiene texto hostil (URL externa, IP //169.254..., ssh://, o\tnclick=, <script>)
    // o un id muy largo (120 chars) o NaN en métricas, la superficie sale saneada y válida sin lanzar error.
    const reciboHostil = reciboDeEjemplo({
      id: `dir-${"x".repeat(120)}`,
      resumenEnLlano: [
        "Visita https://evil.example/x y <script>alert(1)</script> ahora",
        "fallo //169.254.169.254/latest",
        "error en ssh://host.local/repo",
        "texto o\tnclick=1",
        "<dialog open>trampa</dialog>",
      ],
      reparto: {
        ...recibo.reparto,
        motivo: "Elegido por <img src=x onerror=alert(1)> y javascript:void(0) y mailto:a@b.com",
      },
    });
    const reciboConNaN = {
      ...reciboHostil,
      totales: { ...reciboHostil.totales, duracionMs: Number.NaN },
      objetivo: { ...reciboHostil.objetivo, liston: Number.POSITIVE_INFINITY },
    };
    const superficieSaneada = reciboASuperficieA2UI(reciboConNaN);
    expect(validarSuperficieA2UI(superficieSaneada).ok).toBe(true);
    expect(superficieSaneada.id.length).toBeLessThanOrEqual(128);
    for (const c of superficieSaneada.componentes) {
      expect(c.id.length).toBeLessThanOrEqual(128);
    }
    const serializado = JSON.stringify(superficieSaneada);
    expect(serializado).not.toContain("https://");
    expect(serializado).not.toContain("ssh://");
    expect(serializado).not.toContain("//169.254.169.254");
    expect(serializado).not.toContain("<script");
    expect(serializado).not.toContain("<dialog");
    expect(serializado).not.toContain("onerror=");
    expect(serializado).not.toContain("javascript:");
    expect(serializado).not.toContain("mailto:");
  });
});
