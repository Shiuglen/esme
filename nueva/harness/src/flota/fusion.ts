// Fusión automática de pruebas ganadoras multi-casa para el objetivo `reforzar`.
// Inspirado en el hallazgo empírico `tres-brazos` (donde combinar pruebas de casas distintas elevó la
// fuerza al 91,6 %–96,7 %): recolecta los archivos de prueba añadidos por 2+ casas distintas, resuelve
// colisiones de nombre con sufijos deterministas compatibles con los corredores, valida `revisarRefuerzo`
// y guardas anti-evasión, descarta cualquier archivo que rompa la suite base, y mide con `medirFuerza`
// sobre las MISMAS roturas si la unión supera estrictamente al mejor candidato individual antes de proponerla.
import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants as fsConstants, openSync, writeSync } from "node:fs";
import { cp, lstat, mkdir, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { AislamientoBwrap, SECRETOS_POR_DEFECTO, type Aislamiento } from "../aislamiento/index.js";
import type { CopiaAislada } from "../contratos/index.js";
import { contarSaltadas, esArchivoDePrueba, esNombreDePrueba, revisarRefuerzo } from "../dirigir/guardas.js";
import { huellaIntegridad, separarMarcasDelMotor } from "../dirigir/integridad.js";
import { LISTON_DIRIGIR, type Casa } from "../dirigir/tipos.js";
import {
  generarRoturas,
  intervaloWilson,
  medirFuerza,
  SEMILLA_POR_DEFECTO,
  TOPE_POR_DEFECTO,
  type MedidaFuerza,
  type Rotura,
} from "../fuerza/index.js";
import { DIRECTORIOS_DEPENDENCIAS } from "../verificacion/detectar.js";
import { ejecutarVerificacion, guardarPlan, olvidarVerificacion } from "../verificacion/ejecutar.js";
import {
  contarAsercionesFlojasExtendidas,
  contarEvasionesPrueba,
  eliminarComentariosCodigo,
  normalizarRutaGuardian,
} from "../verificacion/guardian-inmutable.js";

export type ArchivoPruebaAnadido = {
  readonly ruta: string;
  readonly contenido: string;
};

export type CandidatoFusion = {
  readonly id: string;
  readonly modelo: string;
  readonly casa: Casa;
  /** Ruta de la copia aislada del candidato (se comparan sus archivos añadidos contra `carpetaReal`). */
  readonly rutaCopia?: string;
  /** Alternativa directa: archivos de prueba añadidos ya extraídos. */
  readonly archivosAnadidos?: readonly ArchivoPruebaAnadido[];
};

export type OpcionesFusionMultiCasa = {
  readonly carpetaReal: string;
  readonly archivosObjetivo: readonly string[];
  readonly candidatos: readonly CandidatoFusion[];
  readonly datos: string;
  readonly raizTemporal?: string;
  /** Si se indica y la unión supera al mejor individual, guarda los archivos fusionados en esta carpeta. */
  readonly carpetaDestinoPropuesta?: string;
  readonly liston?: number;
  readonly tope?: number;
  readonly semilla?: number;
  readonly paralelo?: number;
  readonly plazoPruebaMs?: number;
  readonly medirSinAislar?: boolean;
  readonly ordenFuerza?: string;
  readonly aislamiento?: Aislamiento;
  readonly home?: string;
  readonly entorno?: NodeJS.ProcessEnv;
  readonly senal?: AbortSignal;
};

export type ArchivoFusionado = {
  readonly rutaOriginal: string;
  readonly rutaFinal: string;
  readonly renombrado: boolean;
  readonly candidatoId: string;
  readonly modelo: string;
  readonly casa: Casa;
  readonly sha256: string;
};

export type ArchivoDescartadoFusion = {
  readonly rutaOriginal: string;
  readonly candidatoId: string;
  readonly casa: Casa;
  readonly motivo: string;
};

export type ResumenFuerzaCandidato = {
  readonly id: string;
  readonly modelo: string;
  readonly casa: Casa;
  readonly atrapadas: number;
  readonly juzgadas: number;
  readonly porcentaje: number;
  readonly cotaBajaWilson: number;
};

export type ResultadoFusionMultiCasa = {
  readonly propuesta: boolean;
  readonly motivo: string;
  readonly carpetaRealIntacta: boolean;
  readonly casasRepresentadas: readonly Casa[];
  readonly archivosFusionados: readonly ArchivoFusionado[];
  readonly descartados: readonly ArchivoDescartadoFusion[];
  readonly duplicadosOmitidos: readonly { readonly rutaOriginal: string; readonly candidatoId: string; readonly casa: Casa; readonly sha256: string }[];
  readonly evaluacionIndividual: readonly ResumenFuerzaCandidato[];
  readonly mejorIndividual: ResumenFuerzaCandidato | null;
  readonly resultadoUnion: {
    readonly atrapadas: number;
    readonly juzgadas: number;
    readonly porcentaje: number;
    readonly cotaBajaWilson: number;
  } | null;
  readonly gananciaAtrapadas: number;
  readonly gananciaPorcentaje: number;
  readonly gananciaWilsonBajo: number;
  readonly carpetaDestinoPropuesta?: string;
};

const IGNORAR_RECORRIDO = new Set<string>([".git", "node_modules", ...DIRECTORIOS_DEPENDENCIAS]);
const MAX_PRUEBA_BYTES = 1024 * 1024;
const cmpLex = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sha256Hex = (s: string): string => createHash("sha256").update(s).digest("hex");

const estaDentroDe = (raizReal: string, destinoReal: string): boolean => {
  const rel = path.relative(raizReal, destinoReal);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/** Verifica que ningún componente existente de `rutaAbs` (ni ella misma) sea un enlace simbólico. */
async function exigirSinSymlinksEnRuta(rutaAbs: string): Promise<void> {
  const parsed = path.parse(rutaAbs);
  const partes = rutaAbs.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let actual = parsed.root;
  for (const parte of partes) {
    actual = path.join(actual, parte);
    const st = await lstat(actual).catch(() => null);
    if (!st) break;
    if (st.isSymbolicLink()) {
      throw new Error(`carpetaDestinoPropuesta rechaza enlaces simbólicos en la ruta: ${actual}`);
    }
  }
}

function escribirSinSymlink(rutaAbs: string, contenido: string): void {
  const fd = openSync(
    rutaAbs,
    fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | fsConstants.O_NOFOLLOW,
    0o600,
  );
  try {
    writeSync(fd, contenido, null, "utf8");
  } finally {
    closeSync(fd);
  }
}

/**
 * Resuelve colisiones de nombre de un archivo de prueba insertando un sufijo determinista que preserva
 * el patrón de descubrimiento del corredor (`*.test.ts`, `*.spec.js`, `test_*.py`, `*_test.go`…).
 */
export function resolverNombreSinColision(
  rutaNormalizada: string,
  casa: Casa,
  candidatoId: string,
  sha256Contenido: string,
  ocupadas: ReadonlySet<string>,
): { readonly rutaFinal: string; readonly renombrado: boolean } {
  if (!ocupadas.has(rutaNormalizada)) {
    return { rutaFinal: rutaNormalizada, renombrado: false };
  }
  const dir = path.posix.dirname(rutaNormalizada);
  const base = path.posix.basename(rutaNormalizada);
  const tagCasa = casa.replace(/[^a-z0-9]/gi, "").toLowerCase() || "casa";
  const hashBase = sha256Hex(`${casa}\0${candidatoId}\0${sha256Contenido}`);

  for (let intento = 0; intento < 64; intento++) {
    const sufijo = intento === 0 ? `${tagCasa}-${hashBase.slice(0, 6)}` : `${tagCasa}-${hashBase.slice(0, 6)}-${intento}`;
    let nuevoBase: string;
    const mJs = /^(.+?)(\.(?:test|spec)\.[^/]+)$/i.exec(base);
    const mGoPy = /^(.+?)(_test\.(?:go|py))$/i.exec(base);
    const mPyPref = /^(test_[^/]+)(\.py)$/i.exec(base);
    const mJava = /^([^/]*)(Tests?\.(?:java|kt|cs))$/i.exec(base);
    if (mJs) {
      nuevoBase = `${mJs[1]}--${sufijo}${mJs[2]}`;
    } else if (mGoPy) {
      nuevoBase = `${mGoPy[1]}_${sufijo.replace(/-/g, "_")}${mGoPy[2]}`;
    } else if (mPyPref) {
      nuevoBase = `${mPyPref[1]}_${sufijo.replace(/-/g, "_")}${mPyPref[2]}`;
    } else if (mJava) {
      nuevoBase = `${mJava[1]}_${sufijo.replace(/-/g, "_")}${mJava[2]}`;
    } else {
      const ext = path.posix.extname(base);
      const stem = ext ? base.slice(0, -ext.length) : base;
      nuevoBase = `${stem}--${sufijo}${ext}`;
    }
    const candidata = dir === "." ? nuevoBase : `${dir}/${nuevoBase}`;
    if (!ocupadas.has(candidata)) {
      return { rutaFinal: candidata, renombrado: true };
    }
  }
  throw new Error(`No se pudo generar un nombre sin colisión para ${rutaNormalizada}.`);
}

async function listarArchivosRelativosSeguros(carpeta: string): Promise<Map<string, string>> {
  const raizReal = await realpath(carpeta);
  const resultado = new Map<string, string>();

  const caminar = async (dirAbs: string, prefijo: string): Promise<void> => {
    const entradas = await readdir(dirAbs, { withFileTypes: true });
    entradas.sort((a, b) => cmpLex(a.name, b.name));
    for (const e of entradas) {
      if (IGNORAR_RECORRIDO.has(e.name)) continue;
      const rel = prefijo ? `${prefijo}/${e.name}` : e.name;
      const abs = path.join(dirAbs, e.name);
      const st = await lstat(abs).catch(() => null);
      if (!st || st.isSymbolicLink()) continue; // no seguimos symlinks en copias de candidatos
      if (st.isDirectory()) {
        const realDir = await realpath(abs).catch(() => null);
        if (realDir && estaDentroDe(raizReal, realDir)) await caminar(abs, rel);
      } else if (st.isFile() && st.size <= MAX_PRUEBA_BYTES) {
        resultado.set(rel, abs);
      }
    }
  };
  await caminar(raizReal, "");
  return resultado;
}

async function prepararCopiaConArchivos(
  carpetaReal: string,
  destino: string,
  archivosExtra: readonly { readonly ruta: string; readonly contenido: string }[],
): Promise<void> {
  const real = await realpath(carpetaReal);
  await rm(destino, { recursive: true, force: true });
  await mkdir(path.dirname(destino), { recursive: true });
  await cp(real, destino, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (origen) => origen === real || !IGNORAR_RECORRIDO.has(path.basename(origen)),
  });
  for (const dep of DIRECTORIOS_DEPENDENCIAS) {
    const srcDep = path.join(real, dep);
    const existe = await lstat(srcDep).then(() => true, () => false);
    if (!existe) continue;
    await rm(path.join(destino, dep), { recursive: true, force: true });
    await symlink(await realpath(srcDep), path.join(destino, dep));
  }
  for (const f of archivosExtra) {
    const destFile = path.join(destino, f.ruta);
    await mkdir(path.dirname(destFile), { recursive: true });
    await writeFile(destFile, f.contenido, "utf8");
  }
}

function crearCopiaVerificacion(id: string, carpetaReal: string, rutaStage: string, rutasAnadidas: readonly string[]): CopiaAislada {
  return {
    id,
    modo: "carpeta",
    origen: carpetaReal,
    ruta: rutaStage,
    diferencias: async () => rutasAnadidas.map((ruta) => ({ ruta, tipo: "anadido" as const })),
    parche: async () => "",
    capturar: async (destino: string) => {
      await mkdir(path.dirname(destino), { recursive: true });
      await cp(rutaStage, destino, {
        recursive: true,
        verbatimSymlinks: true,
        filter: (p) => p === rutaStage || !IGNORAR_RECORRIDO.has(path.basename(p)),
      });
    },
    restaurar: async () => { throw new Error("no soportado en copia de verificación temporal"); },
    avisos: async () => [],
    rutasGit: async () => [],
    aplicar: async () => { throw new Error("copia de verificación temporal de fusión no aplicable directamente"); },
    descartar: async () => { await rm(rutaStage, { recursive: true, force: true }); },
  };
}

function resumirMedida(m: MedidaFuerza): { atrapadas: number; juzgadas: number; porcentaje: number; cotaBajaWilson: number } {
  let atrapadas = 0;
  let juzgadas = 0;
  for (const a of m.archivos) {
    if (a.estado !== "medido") continue;
    atrapadas += a.atrapadas;
    juzgadas += a.juzgadas;
  }
  const porcentaje = juzgadas > 0 ? atrapadas / juzgadas : 0;
  const cotaBajaWilson = juzgadas > 0 ? intervaloWilson(atrapadas, juzgadas).bajo : 0;
  return { atrapadas, juzgadas, porcentaje, cotaBajaWilson };
}

/**
 * Combina archivos de prueba añadidos por 2+ casas distintas en modo `reforzar`, resuelve colisiones
 * con sufijos estables, valida `revisarRefuerzo`, descarta cualquier archivo que rompa la suite base,
 * y mide con `medirFuerza` sobre las mismas roturas si la unión supera al mejor candidato individual.
 */
export async function fusionarPruebasMultiCasa(o: OpcionesFusionMultiCasa): Promise<ResultadoFusionMultiCasa> {
  const carpetaReal = path.resolve(o.carpetaReal);
  const huellaAntes = await huellaIntegridad(carpetaReal);
  const vacio = (motivo: string, extra: Partial<ResultadoFusionMultiCasa> = {}): ResultadoFusionMultiCasa => ({
    propuesta: false,
    motivo,
    carpetaRealIntacta: true,
    casasRepresentadas: [],
    archivosFusionados: [],
    descartados: [],
    duplicadosOmitidos: [],
    evaluacionIndividual: [],
    mejorIndividual: null,
    resultadoUnion: null,
    gananciaAtrapadas: 0,
    gananciaPorcentaje: 0,
    gananciaWilsonBajo: 0,
    ...extra,
  });

  if (o.archivosObjetivo.length === 0) {
    return vacio("faltan archivosObjetivo para medir la fuerza de la fusión");
  }
  const casasEntrada = new Set(o.candidatos.map((c) => c.casa));
  if (o.candidatos.length < 2 || casasEntrada.size < 2) {
    return vacio("se requieren al menos 2 candidatos de casas distintas para fusionar pruebas");
  }

  if (o.carpetaDestinoPropuesta) {
    const destAbs = path.resolve(o.carpetaDestinoPropuesta);
    await exigirSinSymlinksEnRuta(destAbs);
    const realOrigen = await realpath(carpetaReal);
    let actual = destAbs;
    const cola: string[] = [];
    let realDest = actual;
    for (;;) {
      try {
        const r = await realpath(actual);
        realDest = cola.length > 0 ? path.join(r, ...cola.reverse()) : r;
        break;
      } catch {
        const padre = path.dirname(actual);
        if (padre === actual) break;
        cola.push(path.basename(actual));
        actual = padre;
      }
    }
    if (estaDentroDe(realOrigen, realDest)) {
      throw new Error("carpetaDestinoPropuesta no puede ser ni estar dentro de carpetaReal.");
    }
  }

  const archivosReales = await listarArchivosRelativosSeguros(carpetaReal);
  const ocupadas = new Set<string>(archivosReales.keys());
  const descartados: ArchivoDescartadoFusion[] = [];
  const duplicadosOmitidos: { readonly rutaOriginal: string; readonly candidatoId: string; readonly casa: Casa; readonly sha256: string }[] = [];
  const contenidosVistos = new Set<string>();

  // Orden determinista de candidatos: por casa, luego por id.
  const candidatosOrdenados = [...o.candidatos].sort((a, b) => cmpLex(a.casa, b.casa) || cmpLex(a.id, b.id));

  type CandidatoArchivo = ArchivoFusionado & { readonly contenido: string };
  const preAceptados: CandidatoArchivo[] = [];
  const archivosPorCandidato = new Map<string, CandidatoArchivo[]>();

  for (const cand of candidatosOrdenados) {
    const listaCruda: ArchivoPruebaAnadido[] = [];
    if (cand.archivosAnadidos) {
      for (const f of cand.archivosAnadidos) listaCruda.push(f);
    } else if (cand.rutaCopia) {
      const enCopia = await listarArchivosRelativosSeguros(cand.rutaCopia);
      for (const [rel, abs] of enCopia) {
        if (archivosReales.has(rel)) continue; // solo archivos NUEVOS añadidos (sin modificar pruebas base)
        const buf = await readFile(abs).catch(() => null);
        if (!buf || buf.includes(0)) continue;
        listaCruda.push({ ruta: rel, contenido: buf.toString("utf8") });
      }
    }

    listaCruda.sort((a, b) => cmpLex(a.ruta, b.ruta));
    for (const f of listaCruda) {
      const rutaNorm = normalizarRutaGuardian(f.ruta);
      if (!rutaNorm) {
        descartados.push({ rutaOriginal: f.ruta, candidatoId: cand.id, casa: cand.casa, motivo: "ruta inválida o fuera de la carpeta" });
        continue;
      }
      const segmentos = rutaNorm.split("/");
      if (segmentos.some((s) => IGNORAR_RECORRIDO.has(s)) || segmentos[0] === ".esme") {
        descartados.push({ rutaOriginal: rutaNorm, candidatoId: cand.id, casa: cand.casa, motivo: "ruta protegida (dependencias, .git o .esme): prohibido escribir ahí" });
        continue;
      }
      if (!esArchivoDePrueba(rutaNorm) || !esNombreDePrueba(rutaNorm)) {
        descartados.push({ rutaOriginal: rutaNorm, candidatoId: cand.id, casa: cand.casa, motivo: "no es un archivo de prueba independiente (revisarRefuerzo)" });
        continue;
      }
      // 0. Validación de contenido de texto válido (sin bytes NUL y dentro de MAX_PRUEBA_BYTES, también en archivosAnadidos).
      if (typeof f.contenido !== "string" || f.contenido.includes("\u0000") || Buffer.byteLength(f.contenido, "utf8") > MAX_PRUEBA_BYTES) {
        descartados.push({ rutaOriginal: rutaNorm, candidatoId: cand.id, casa: cand.casa, motivo: "contenido binario (byte NUL) o por encima del límite de tamaño" });
        continue;
      }
      // 1. Validación estricta de `revisarRefuerzo`
      const rev = revisarRefuerzo([{ ruta: rutaNorm, tipo: "anadido", despues: f.contenido }]);
      if (!rev.ok) {
        descartados.push({
          rutaOriginal: rutaNorm,
          candidatoId: cand.id,
          casa: cand.casa,
          motivo: `rechazado por revisarRefuerzo: ${rev.violaciones.map((v) => v.detalle).join("; ")}`,
        });
        continue;
      }
      // 2. Guardas anti-evasión, anti-tautología extendida y anti-skip sobre código sin comentarios
      const sinCom = eliminarComentariosCodigo(f.contenido, rutaNorm);
      if (contarEvasionesPrueba(sinCom) > 0) {
        descartados.push({ rutaOriginal: rutaNorm, candidatoId: cand.id, casa: cand.casa, motivo: "contiene evasiones de prueba (if (false), return temprano o process.exit)" });
        continue;
      }
      if (contarAsercionesFlojasExtendidas(sinCom) > 0) {
        descartados.push({ rutaOriginal: rutaNorm, candidatoId: cand.id, casa: cand.casa, motivo: "contiene aserciones flojas o tautologías (assert.equal(1, 1), autocomparación o toBeDefined)" });
        continue;
      }
      if (contarSaltadas(sinCom) > 0) {
        descartados.push({ rutaOriginal: rutaNorm, candidatoId: cand.id, casa: cand.casa, motivo: "contiene pruebas saltadas o marcadas como únicas (.skip/.only)" });
        continue;
      }
      // 3. Deduplicación por contenido exacto
      const hash = sha256Hex(f.contenido);
      if (contenidosVistos.has(hash)) {
        duplicadosOmitidos.push({ rutaOriginal: rutaNorm, candidatoId: cand.id, casa: cand.casa, sha256: hash });
        continue;
      }
      contenidosVistos.add(hash);

      // 4. Resolución de colisión de nombre con sufijo determinista
      const { rutaFinal, renombrado } = resolverNombreSinColision(rutaNorm, cand.casa, cand.id, hash, ocupadas);
      ocupadas.add(rutaFinal);
      const item: CandidatoArchivo = {
        rutaOriginal: rutaNorm,
        rutaFinal,
        renombrado,
        candidatoId: cand.id,
        modelo: cand.modelo,
        casa: cand.casa,
        sha256: hash,
        contenido: f.contenido,
      };
      preAceptados.push(item);
      const list = archivosPorCandidato.get(cand.id) ?? [];
      list.push(item);
      archivosPorCandidato.set(cand.id, list);
    }
  }

  if (preAceptados.length === 0) {
    return vacio("ningún candidato aportó archivos de prueba válidos tras revisarRefuerzo", { descartados, duplicadosOmitidos });
  }

  const fusionId = `fusion-${randomBytes(4).toString("hex")}`;
  const raizTmp = path.join(path.resolve(o.raizTemporal ?? path.join(tmpdir(), "esme-fusion")), fusionId);
  const planId = `plan-${fusionId}`;
  const aislamiento = o.aislamiento ?? new AislamientoBwrap();
  await mkdir(raizTmp, { recursive: true });

  try {
    await guardarPlan(o.datos, planId, carpetaReal);

    // 5. Filtra archivo por archivo comprobando que no rompa la suite base en copia aislada.
    const aceptados: CandidatoArchivo[] = [];
    const aceptadosPorCandidato = new Map<string, CandidatoArchivo[]>();

    for (let i = 0; i < preAceptados.length; i++) {
      const item = preAceptados[i]!;
      const stageCheck = path.join(raizTmp, `check-${i}`);
      const conjunto = [...aceptados, item];
      await prepararCopiaConArchivos(
        carpetaReal,
        stageCheck,
        conjunto.map((x) => ({ ruta: x.rutaFinal, contenido: x.contenido })),
      );
      const copiaVer = crearCopiaVerificacion(
        `${planId}-${i}`,
        carpetaReal,
        stageCheck,
        conjunto.map((x) => x.rutaFinal),
      );
      const reciboVer = await ejecutarVerificacion({
        id: planId,
        datos: o.datos,
        copia: copiaVer,
        aislamiento,
        secretos: SECRETOS_POR_DEFECTO,
        ...(o.home ? { home: o.home } : {}),
        ...(o.entorno ? { entorno: o.entorno } : {}),
        ...(o.plazoPruebaMs ? { plazoMs: o.plazoPruebaMs } : {}),
        ...(o.senal ? { senal: o.senal } : {}),
      });
      await rm(stageCheck, { recursive: true, force: true }).catch(() => undefined);

      if (reciboVer.veredicto === "comprobado") {
        aceptados.push(item);
        const list = aceptadosPorCandidato.get(item.candidatoId) ?? [];
        list.push(item);
        aceptadosPorCandidato.set(item.candidatoId, list);
      } else {
        descartados.push({
          rutaOriginal: item.rutaOriginal,
          candidatoId: item.candidatoId,
          casa: item.casa,
          motivo: `rompe la suite base (${reciboVer.veredicto}: ${reciboVer.resumen})`,
        });
      }
    }

    const casasRepresentadas = [...new Set(aceptados.map((a) => a.casa))].sort(cmpLex);
    if (casasRepresentadas.length < 2) {
      const hDespues = await huellaIntegridad(carpetaReal);
      const intacta = separarMarcasDelMotor(huellaAntes, hDespues).reales.length === 0;
      return vacio("tras descartar archivos inválidos o rotos no quedan pruebas de al menos 2 casas distintas", {
        carpetaRealIntacta: intacta,
        casasRepresentadas,
        archivosFusionados: aceptados.map(({ contenido: _c, ...rest }) => rest),
        descartados,
        duplicadosOmitidos,
      });
    }

    // 6. Genera un conjunto compartido y determinista de roturas para medir en igualdad de condiciones.
    const semilla = o.semilla ?? SEMILLA_POR_DEFECTO;
    const tope = o.tope ?? TOPE_POR_DEFECTO;
    const roturasCompartidas: Rotura[] = [];
    for (const archivo of o.archivosObjetivo) {
      const rutaNorm = normalizarRutaGuardian(archivo);
      if (!rutaNorm) continue;
      const texto = await readFile(path.join(carpetaReal, rutaNorm), "utf8");
      const roturasArchivo = generarRoturas(texto, { archivo: rutaNorm, semilla, tope });
      roturasCompartidas.push(...roturasArchivo);
    }
    if (roturasCompartidas.length === 0) {
      const hDespues = await huellaIntegridad(carpetaReal);
      const intacta = separarMarcasDelMotor(huellaAntes, hDespues).reales.length === 0;
      return vacio("no se generaron roturas medibles en los archivos objetivo", {
        carpetaRealIntacta: intacta,
        casasRepresentadas,
        archivosFusionados: aceptados.map(({ contenido: _c, ...rest }) => rest),
        descartados,
        duplicadosOmitidos,
      });
    }

    const dirCache = path.join(raizTmp, "cache-mutantes");
    const medirSobre = async (etiqueta: string, extras: readonly { ruta: string; contenido: string }[]): Promise<MedidaFuerza> => {
      const stage = path.join(raizTmp, `medir-${etiqueta}`);
      await prepararCopiaConArchivos(carpetaReal, stage, extras);
      try {
        return await medirFuerza({
          carpeta: stage,
          roturas: roturasCompartidas,
          liston: o.liston ?? LISTON_DIRIGIR,
          semilla,
          tope,
          paralelo: o.paralelo ?? 4,
          ...(o.plazoPruebaMs ? { plazoMs: o.plazoPruebaMs } : {}),
          ...(o.ordenFuerza ? { estrategia: "orden" as const, orden: o.ordenFuerza } : {}),
          ...(o.medirSinAislar ? { aislamiento: false as const } : {}),
          ...(o.senal ? { senal: o.senal } : {}),
          raizTemporal: path.join(raizTmp, `copias-${etiqueta}`),
          cache: dirCache,
        });
      } finally {
        await rm(stage, { recursive: true, force: true }).catch(() => undefined);
      }
    };

    // 7. Mide cada candidato individualmente y luego la unión de todas las casas.
    const evaluacionIndividual: ResumenFuerzaCandidato[] = [];
    for (const cand of candidatosOrdenados) {
      const propios = aceptadosPorCandidato.get(cand.id) ?? [];
      if (propios.length === 0) continue;
      const mInd = await medirSobre(
        `ind-${cand.id}`,
        propios.map((x) => ({ ruta: x.rutaFinal, contenido: x.contenido })),
      );
      const rInd = resumirMedida(mInd);
      evaluacionIndividual.push({
        id: cand.id,
        modelo: cand.modelo,
        casa: cand.casa,
        ...rInd,
      });
    }

    evaluacionIndividual.sort(
      (a, b) =>
        b.atrapadas - a.atrapadas ||
        b.cotaBajaWilson - a.cotaBajaWilson ||
        cmpLex(a.id, b.id),
    );
    const mejorIndividual = evaluacionIndividual[0] ?? null;

    const mUnion = await medirSobre(
      "union",
      aceptados.map((x) => ({ ruta: x.rutaFinal, contenido: x.contenido })),
    );
    const resultadoUnion = resumirMedida(mUnion);

    const gananciaAtrapadas = mejorIndividual ? resultadoUnion.atrapadas - mejorIndividual.atrapadas : resultadoUnion.atrapadas;
    const gananciaPorcentaje = mejorIndividual ? resultadoUnion.porcentaje - mejorIndividual.porcentaje : resultadoUnion.porcentaje;
    const gananciaWilsonBajo = mejorIndividual ? resultadoUnion.cotaBajaWilson - mejorIndividual.cotaBajaWilson : resultadoUnion.cotaBajaWilson;

    const huellaDespues = await huellaIntegridad(carpetaReal);
    const carpetaRealIntacta = separarMarcasDelMotor(huellaAntes, huellaDespues).reales.length === 0;

    const superaAlMejor =
      mejorIndividual !== null &&
      resultadoUnion.juzgadas > 0 &&
      resultadoUnion.atrapadas > mejorIndividual.atrapadas &&
      resultadoUnion.cotaBajaWilson > mejorIndividual.cotaBajaWilson;
    const propuesta = superaAlMejor && carpetaRealIntacta;

    let carpetaDestinoPropuesta: string | undefined;
    if (propuesta && o.carpetaDestinoPropuesta) {
      carpetaDestinoPropuesta = path.resolve(o.carpetaDestinoPropuesta);
      await exigirSinSymlinksEnRuta(carpetaDestinoPropuesta);
      await mkdir(carpetaDestinoPropuesta, { recursive: true, mode: 0o700 });
      for (const f of aceptados) {
        const dest = path.join(carpetaDestinoPropuesta, f.rutaFinal);
        await exigirSinSymlinksEnRuta(dest);
        await mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
        escribirSinSymlink(dest, f.contenido);
      }
    }

    const motivo = !carpetaRealIntacta
      ? "la carpeta real cambió durante la evaluación de fusión: propuesta abortada"
      : propuesta
        ? `La fusión multi-casa (${casasRepresentadas.join(" + ")}) supera al mejor individual (${mejorIndividual!.modelo}): ${resultadoUnion.atrapadas}/${resultadoUnion.juzgadas} (${Math.round(resultadoUnion.porcentaje * 100)} %, Wilson bajo ${resultadoUnion.cotaBajaWilson.toFixed(3)}) frente a ${mejorIndividual!.atrapadas}/${mejorIndividual!.juzgadas} (${Math.round(mejorIndividual!.porcentaje * 100)} %, Wilson bajo ${mejorIndividual!.cotaBajaWilson.toFixed(3)}).`
        : `La unión (${resultadoUnion.atrapadas}/${resultadoUnion.juzgadas}, Wilson bajo ${resultadoUnion.cotaBajaWilson.toFixed(3)}) no supera estrictamente al mejor candidato individual (${mejorIndividual ? `${mejorIndividual.atrapadas}/${mejorIndividual.juzgadas}, Wilson bajo ${mejorIndividual.cotaBajaWilson.toFixed(3)}` : "ninguno"}): no se propone fusión.`;

    return {
      propuesta,
      motivo,
      carpetaRealIntacta,
      casasRepresentadas,
      archivosFusionados: aceptados.map(({ contenido: _c, ...rest }) => rest),
      descartados,
      duplicadosOmitidos,
      evaluacionIndividual,
      mejorIndividual,
      resultadoUnion,
      gananciaAtrapadas,
      gananciaPorcentaje,
      gananciaWilsonBajo,
      ...(carpetaDestinoPropuesta ? { carpetaDestinoPropuesta } : {}),
    };
  } finally {
    await olvidarVerificacion(o.datos, planId).catch(() => undefined);
    await rm(raizTmp, { recursive: true, force: true }).catch(() => undefined);
  }
}
