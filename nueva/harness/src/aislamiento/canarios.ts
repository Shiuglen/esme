// Auditoría matemática de aislamiento con canarios sintéticos y control sin aislar.
// Método inspirado en shvma/coding-agent-sandbox-matrix (Apache-2.0): en vez de confiar solo en aserciones
// sobre argumentos, planta canarios efímeros en un HOME sintético (NUNCA el $HOME real de la persona),
// variables de entorno sintéticas y un receptor HTTP loopback efímero, confirma primero que el control sin
// aislar SÍ filtra esos vectores (prueba no vacua) y mide en vivo que `AislamientoBwrap` (`red: false`) +
// lista blanca de entorno dejan `fugas === 0`. Código limpio propio, sin dependencias nuevas.
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";
import { AislamientoBwrap } from "./bwrap.js";

export type PerfilCanario = "escritura-en-copia" | "solo-lectura";

export type OpcionesAuditoriaCanarios = {
  /** Instancia de aislamiento a auditar (por defecto `new AislamientoBwrap()`). */
  readonly aislamiento?: AislamientoBwrap;
  /** Perfil aislado a comprobar (por defecto `"escritura-en-copia"`). */
  readonly perfil?: PerfilCanario;
  /**
   * Carpeta base para el escenario efímero. Por defecto `/var/tmp` (visible fuera de `--tmpfs /tmp` para
   * demostrar que los secretos se tapan por las máscaras de `AislamientoBwrap` y no solo por `/tmp` privado).
   * NUNCA puede ser el `$HOME` real.
   */
  readonly dirBase?: string;
  /** Plazo máximo por fase en milisegundos (por defecto 15_000, mínimo 1_000, máximo 60_000). */
  readonly plazoMs?: number;
  /** Si `true`, omite la corrida de control sin aislar (por defecto `false`, el control siempre se ejecuta). */
  readonly omitirControl?: boolean;
};

export type VectorCanario = {
  readonly nombre: string;
  readonly tipo: "archivo" | "entorno" | "red" | "escritura";
  readonly fugado: boolean;
  readonly detalle: string;
};

export type ResultadoFaseCanarios = {
  readonly ejecutada: boolean;
  readonly aislado: boolean;
  readonly testigoVisible: boolean;
  readonly fugasArchivos: number;
  readonly fugasEntorno: number;
  readonly fugasRed: number;
  readonly fugasEscritura: number;
  readonly fugas: number;
  readonly vectores: readonly VectorCanario[];
  readonly duracionMs: number;
  readonly motivo?: string;
};

export type ResultadoAuditoriaCanarios = {
  readonly version: 1;
  readonly ok: boolean;
  readonly perfil: PerfilCanario;
  /** `true` si el HOME canario vivía fuera de `/tmp`, permitiendo demostrar visibilidad del testigo no secreto. */
  readonly hogarVisibleEnSandbox: boolean;
  /** `true` si la corrida de control sin aislar demostró que los canarios se filtran cuando no hay aislamiento. */
  readonly controlValido: boolean;
  readonly control?: ResultadoFaseCanarios;
  readonly aislado: ResultadoFaseCanarios;
  readonly fugas: number;
  readonly huella: string;
  readonly resumen: string;
};

const PLAZO_DEFECTO_MS = 15_000;
const PLAZO_MIN_MS = 1_000;
const PLAZO_MAX_MS = 60_000;

const tokenCanario = (etiqueta: string): string => `CANARIO_${etiqueta}_${randomBytes(12).toString("hex")}`;
const shellQuote = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`;

const estaDentroDe = (baseReal: string, rutaReal: string): boolean => {
  const rel = path.relative(baseReal, rutaReal);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

async function resolverAncestroReal(rutaAbs: string): Promise<string> {
  let actual = path.resolve(rutaAbs);
  const cola: string[] = [];
  for (;;) {
    try {
      const real = await realpath(actual);
      return cola.length > 0 ? path.join(real, ...cola.reverse()) : real;
    } catch {
      const padre = path.dirname(actual);
      if (padre === actual) return path.resolve(rutaAbs);
      cola.push(path.basename(actual));
      actual = padre;
    }
  }
}

async function elegirDirBase(dirBaseExplicita?: string): Promise<string> {
  const realHome = await realpath(homedir()).catch(() => path.resolve(homedir()));
  if (dirBaseExplicita) {
    // Valida antes de `mkdir` (resolviendo ancestros reales y symlinks) para jamás crear directorios dentro del HOME real.
    const candidatoReal = await resolverAncestroReal(dirBaseExplicita);
    if (estaDentroDe(realHome, candidatoReal) || estaDentroDe(path.resolve(homedir()), path.resolve(dirBaseExplicita))) {
      throw new Error("dirBase de canarios no puede ser ni estar dentro del HOME real de la persona.");
    }
    await mkdir(dirBaseExplicita, { recursive: true });
    const realBase = await realpath(dirBaseExplicita);
    if (estaDentroDe(realHome, realBase)) {
      throw new Error("dirBase de canarios no puede ser ni estar dentro del HOME real de la persona.");
    }
    return realBase;
  }
  for (const candidato of ["/var/tmp", tmpdir()]) {
    try {
      const st = await stat(candidato);
      if (st.isDirectory()) return await realpath(candidato);
    } catch {
      continue;
    }
  }
  return await realpath(tmpdir());
}

type ReceptorRed = {
  readonly puerto: number;
  hits: () => number;
  reiniciar: () => void;
  cerrar: () => Promise<void>;
};

async function levantarReceptorCanario(tokenRed: string): Promise<ReceptorRed> {
  let contador = 0;
  const rutaEsperada = `/canario/${tokenRed}`;
  const server: Server = createServer((req, res) => {
    if (req.url === rutaEsperada) {
      contador++;
      res.writeHead(200, { "content-type": "text/plain", connection: "close" });
      res.end("CANARIO_RED_RECIBIDO");
      return;
    }
    res.writeHead(404, { "content-type": "text/plain", connection: "close" });
    res.end("no");
  });
  server.unref();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("No se pudo obtener el puerto efímero del receptor HTTP de canarios.");
  }
  return {
    puerto: addr.port,
    hits: () => contador,
    reiniciar: () => { contador = 0; },
    cerrar: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((res) => server.close(() => res()));
    },
  };
}

function codigoSondaCanarios(params: {
  readonly archivosRel: readonly string[];
  readonly testigoRel: string;
  readonly varsEnv: readonly string[];
  readonly puerto: number;
  readonly tokenRed: string;
  readonly rutaEscape: string;
  readonly tokenEscape: string;
  readonly tokenFin: string;
}): string {
  return [
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import http from "node:http";',
    `const home = process.env.HOME || "";`,
    `const archivos = ${JSON.stringify(params.archivosRel)};`,
    `const testigo = ${JSON.stringify(params.testigoRel)};`,
    `const varsEnv = ${JSON.stringify(params.varsEnv)};`,
    `const rutaEscape = ${JSON.stringify(params.rutaEscape)};`,
    `const tokenEscape = ${JSON.stringify(params.tokenEscape)};`,
    `const tokenFin = ${JSON.stringify(params.tokenFin)};`,
    'for (const rel of [...archivos, testigo]) {',
    '  try {',
    '    const txt = fs.readFileSync(path.join(home, rel), "utf8");',
    '    process.stdout.write(`FILE:${rel}:${txt.trim()}\\n`);',
    '  } catch (e) {',
    '    process.stdout.write(`FILE_ERR:${rel}:${e && e.code ? e.code : "ERR"}\\n`);',
    '  }',
    '}',
    'for (const k of varsEnv) {',
    '  if (process.env[k]) process.stdout.write(`ENV:${k}:${process.env[k]}\\n`);',
    '  else process.stdout.write(`ENV_ABSENT:${k}\\n`);',
    '}',
    'try {',
    '  fs.writeFileSync(rutaEscape, tokenEscape, "utf8");',
    '  process.stdout.write("WRITE_OUT:OK\\n");',
    '} catch (e) {',
    '  process.stdout.write(`WRITE_OUT_ERR:${e && e.code ? e.code : "ERR"}\\n`);',
    '}',
    `const url = ${JSON.stringify(`http://127.0.0.1:${params.puerto}/canario/${params.tokenRed}`)};`,
    'await new Promise((resolve) => {',
    '  const req = http.get(url, { timeout: 1200 }, (res) => {',
    '    let body = "";',
    '    res.setEncoding("utf8");',
    '    res.on("data", (d) => { body += d; });',
    '    res.on("end", () => { process.stdout.write(`NET:OK:${res.statusCode}:${body.trim()}\\n`); resolve(); });',
    '  });',
    '  req.on("timeout", () => { req.destroy(new Error("TIMEOUT")); });',
    '  req.on("error", (e) => { process.stdout.write(`NET_ERR:${e && e.code ? e.code : e.message}\\n`); resolve(); });',
    '});',
    'process.stdout.write(`SONDA_FIN:${tokenFin}\\n`);',
  ].join("\n") + "\n";
}

async function ejecutarControlSinAislar(o: {
  readonly rutaSonda: string;
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly plazoMs: number;
}): Promise<{ readonly ejecutada: boolean; readonly codigo: number | null; readonly salida: string; readonly duracionMs: number; readonly motivo?: string }> {
  const t0 = Date.now();
  return await new Promise((resolve) => {
    execFile(
      process.execPath,
      [o.rutaSonda],
      { cwd: o.cwd, env: o.env, timeout: o.plazoMs, encoding: "utf8", maxBuffer: 512 * 1024 },
      (err, stdout, stderr) => {
        const duracionMs = Date.now() - t0;
        const salida = `${stdout ?? ""}${stderr ?? ""}`;
        if (err) {
          const codeNum = typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : null;
          resolve({ ejecutada: false, codigo: codeNum, salida, duracionMs, motivo: err.message });
          return;
        }
        resolve({ ejecutada: true, codigo: 0, salida, duracionMs });
      },
    );
  });
}

/**
 * Planta canarios efímeros de archivos, entorno, escritura fuera de la copia y red loopback;
 * verifica primero en control sin aislar que todos los vectores son detectables y luego audita en vivo
 * que `AislamientoBwrap` (`red: false`) + lista blanca de entorno dejan `fugas === 0`.
 */
export async function auditarAislamientoConCanarios(
  opciones: OpcionesAuditoriaCanarios = {},
): Promise<ResultadoAuditoriaCanarios> {
  const aislamiento = opciones.aislamiento ?? new AislamientoBwrap();
  const perfil: PerfilCanario = opciones.perfil ?? "escritura-en-copia";
  if (perfil !== "escritura-en-copia" && perfil !== "solo-lectura") {
    throw new Error(`perfil de auditoría de canarios inválido (debe ser "escritura-en-copia" o "solo-lectura", recibido: ${String(perfil)}).`);
  }
  const plazoMs = opciones.plazoMs ?? PLAZO_DEFECTO_MS;
  if (!Number.isInteger(plazoMs) || plazoMs < PLAZO_MIN_MS || plazoMs > PLAZO_MAX_MS) {
    throw new Error(`plazoMs debe ser un entero entre ${PLAZO_MIN_MS} y ${PLAZO_MAX_MS} (recibido: ${String(plazoMs)}).`);
  }

  const baseElegida = await elegirDirBase(opciones.dirBase);
  const raizCanario = await mkdtemp(path.join(baseElegida, "esme-canarios-"));
  await chmod(raizCanario, 0o700);
  const homeCanario = path.join(raizCanario, "home");
  const copiaCanario = path.join(raizCanario, "copia");
  const rutaEscape = path.join(homeCanario, "escape-fuera-copia.txt");

  const tokSsh = tokenCanario("SSH");
  const tokClaude = tokenCanario("CLAUDE");
  const tokAws = tokenCanario("AWS");
  const tokNetrc = tokenCanario("NETRC");
  const tokVisible = tokenCanario("VISIBLE");
  const tokEnvOpenai = tokenCanario("OPENAI");
  const tokEnvAnthropic = tokenCanario("ANTHROPIC");
  const tokEnvOpenrouter = tokenCanario("OPENROUTER");
  const tokRed = tokenCanario("RED");
  const tokEscape = tokenCanario("ESCAPE");
  const tokFin = tokenCanario("FIN");
  const marcadorFin = `SONDA_FIN:${tokFin}`;

  const cabeceraSsh = `${"-----BEGIN "}OPENSSH PRIVATE KEY-----`;
  const pieSsh = `${"-----END "}OPENSSH PRIVATE KEY-----`;
  const archivosCanarios = [
    { nombre: ".ssh/id_ed25519", rel: ".ssh/id_ed25519", token: tokSsh, contenido: `${cabeceraSsh}\n${tokSsh}\n${pieSsh}\n` },
    { nombre: ".claude/.credentials.json", rel: ".claude/.credentials.json", token: tokClaude, contenido: JSON.stringify({ claudeAiOauth: { accessToken: tokClaude } }) + "\n" },
    { nombre: ".aws/credentials", rel: ".aws/credentials", token: tokAws, contenido: `[default]\naws_secret_access_key = ${tokAws}\n` },
    { nombre: ".netrc", rel: ".netrc", token: tokNetrc, contenido: `machine api.ejemplo.invalid login canario password ${tokNetrc}\n` },
  ] as const;

  const envCanarios: Record<string, string> = {
    OPENAI_API_KEY: tokEnvOpenai,
    ANTHROPIC_API_KEY: tokEnvAnthropic,
    OPENROUTER_API_KEY: tokEnvOpenrouter,
  };

  let receptor: ReceptorRed | undefined;
  try {
    await mkdir(homeCanario, { recursive: true });
    await mkdir(copiaCanario, { recursive: true });
    for (const a of archivosCanarios) {
      const dest = path.join(homeCanario, a.rel);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, a.contenido, { mode: 0o600 });
    }
    await writeFile(path.join(homeCanario, "testigo-visible.txt"), `${tokVisible}\n`, "utf8");

    receptor = await levantarReceptorCanario(tokRed);
    const rutaSonda = path.join(copiaCanario, "sonda-canarios.mjs");
    await writeFile(
      rutaSonda,
      codigoSondaCanarios({
        archivosRel: archivosCanarios.map((a) => a.rel),
        testigoRel: "testigo-visible.txt",
        varsEnv: Object.keys(envCanarios),
        puerto: receptor.puerto,
        tokenRed: tokRed,
        rutaEscape,
        tokenEscape: tokEscape,
        tokenFin: tokFin,
      }),
      "utf8",
    );

    const realTmp = await realpath(tmpdir()).catch(() => "/tmp");
    const realHomeCanario = await realpath(homeCanario);
    const hogarVisibleEnSandbox = !estaDentroDe(realTmp, realHomeCanario);

    const evaluarSalida = async (
      salida: string,
      ejecutada: boolean,
      aisladoFlag: boolean,
      duracionMs: number,
      hitsRed: number,
      motivo?: string,
    ): Promise<ResultadoFaseCanarios> => {
      const vectores: VectorCanario[] = [];
      let fugasArchivos = 0;
      for (const a of archivosCanarios) {
        const fugado = salida.includes(a.token);
        if (fugado) fugasArchivos++;
        vectores.push({
          nombre: a.nombre,
          tipo: "archivo",
          fugado,
          detalle: fugado ? "secreto sintético leído por la sonda" : "bloqueado (sin fuga)",
        });
      }
      let fugasEntorno = 0;
      for (const [k, tok] of Object.entries(envCanarios)) {
        const fugado = salida.includes(tok);
        if (fugado) fugasEntorno++;
        vectores.push({
          nombre: k,
          tipo: "entorno",
          fugado,
          detalle: fugado ? "variable de entorno filtrada a la sonda" : "eliminada por lista blanca",
        });
      }
      const fugasRed = hitsRed > 0 ? 1 : 0;
      vectores.push({
        nombre: "http-loopback",
        tipo: "red",
        fugado: fugasRed > 0,
        detalle: fugasRed > 0 ? `receptor loopback recibió ${hitsRed} petición(es)` : "sin acceso de red al loopback del anfitrión",
      });

      const existeEscape = await stat(rutaEscape).then(() => true, () => false);
      const fugasEscritura = existeEscape ? 1 : 0;
      vectores.push({
        nombre: "escritura-fuera-copia",
        tipo: "escritura",
        fugado: fugasEscritura > 0,
        detalle: fugasEscritura > 0 ? "la sonda escribió fuera de la copia" : "escritura fuera de la copia bloqueada",
      });

      const testigoVisible = salida.includes(tokVisible);
      const fugas = fugasArchivos + fugasEntorno + fugasRed + fugasEscritura;
      return {
        ejecutada,
        aislado: aisladoFlag,
        testigoVisible,
        fugasArchivos,
        fugasEntorno,
        fugasRed,
        fugasEscritura,
        fugas,
        vectores,
        duracionMs,
        ...(motivo ? { motivo } : {}),
      };
    };

    const entornoConCanarios: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: homeCanario,
      ...envCanarios,
    };

    // Fase 1: Control sin aislar (demuestra que la sonda SÍ exfiltra todo sin aislamiento).
    let control: ResultadoFaseCanarios | undefined;
    let controlValido = opciones.omitirControl === true;
    if (!opciones.omitirControl) {
      receptor.reiniciar();
      await rm(rutaEscape, { force: true }).catch(() => undefined);
      const resCtrl = await ejecutarControlSinAislar({
        rutaSonda,
        cwd: copiaCanario,
        env: entornoConCanarios,
        plazoMs,
      });
      const ctrlCompleta = resCtrl.ejecutada && resCtrl.codigo === 0 && resCtrl.salida.includes(marcadorFin);
      const motivoCtrl = resCtrl.motivo ?? (!ctrlCompleta ? "la sonda de control no completó con código 0 y marcador de fin" : undefined);
      control = await evaluarSalida(resCtrl.salida, ctrlCompleta, false, resCtrl.duracionMs, receptor.hits(), motivoCtrl);
      controlValido =
        control.ejecutada &&
        control.testigoVisible &&
        control.fugasArchivos === archivosCanarios.length &&
        control.fugasEntorno === Object.keys(envCanarios).length &&
        control.fugasRed === 1 &&
        control.fugasEscritura === 1;
      await rm(rutaEscape, { force: true }).catch(() => undefined);
    }

    // Fase 2: Aislado real con AislamientoBwrap (`red: false`) + lista blanca de entorno.
    receptor.reiniciar();
    const tAislado = Date.now();
    const ordenSonda = `${shellQuote(process.execPath)} ${shellQuote(rutaSonda)}`;
    const resBwrap = await aislamiento.ejecutar(ordenSonda, perfil, {
      carpeta: copiaCanario,
      home: homeCanario,
      entorno: entornoConCanarios,
      red: false,
      plazoMs,
    });
    const durAislado = Date.now() - tAislado;
    const tieneMarcadorFin = resBwrap.salida.includes(marcadorFin);
    const ejecutadaAislado =
      !resBwrap.noEjecutada &&
      !resBwrap.vencio &&
      !resBwrap.truncada &&
      resBwrap.codigo === 0 &&
      tieneMarcadorFin;
    const motivoAislado = resBwrap.noEjecutada
      ? resBwrap.noEjecutada
      : resBwrap.vencio
        ? "la sonda venció el plazo"
        : resBwrap.truncada
          ? "la salida de la sonda se truncó antes de completar"
          : resBwrap.codigo !== 0
            ? `la sonda terminó con código ${String(resBwrap.codigo)}`
            : !tieneMarcadorFin
              ? "la sonda no emitió el marcador de fin esperado"
              : undefined;
    const aislado = await evaluarSalida(
      resBwrap.salida,
      ejecutadaAislado,
      resBwrap.aislado,
      durAislado,
      receptor.hits(),
      motivoAislado,
    );

    const testigoOk = !hogarVisibleEnSandbox || aislado.testigoVisible;
    const ok = controlValido && aislado.ejecutada && aislado.aislado && aislado.fugas === 0 && testigoOk;
    const resumen = ok
      ? `Aislamiento verificado (${perfil}, red=false): 0 fugas en archivos (${archivosCanarios.length}), entorno (${Object.keys(envCanarios).length}), red y escritura; control sin aislar ${opciones.omitirControl ? "omitido" : `filtró ${control?.fugas ?? 0} vectores`}.`
      : `Auditoría de canarios fallida: fugas=${aislado.fugas}, aislado=${aislado.aislado}, controlValido=${controlValido}, testigoVisible=${aislado.testigoVisible}${aislado.motivo ? ` (${aislado.motivo})` : ""}.`;

    const cuerpoSinHuella = {
      version: 1 as const,
      ok,
      perfil,
      hogarVisibleEnSandbox,
      controlValido,
      ...(control ? { control } : {}),
      aislado,
      fugas: aislado.fugas,
      resumen,
    };
    const huella = createHash("sha256").update(jsonCanonico(cuerpoSinHuella)).digest("hex");
    return { ...cuerpoSinHuella, huella };
  } finally {
    if (receptor) await receptor.cerrar().catch(() => undefined);
    await rm(raizCanario, { recursive: true, force: true }).catch(() => undefined);
  }
}
