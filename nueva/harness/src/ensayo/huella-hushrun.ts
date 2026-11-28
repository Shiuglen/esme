// Huella reproducible UTF-8 NFC `Hushrun` + Registro de certificaciones de árbol (salto en 0 ms)
// + Filtro de líneas áridas y clave de mutante inmune al desplazamiento de líneas
// (absorbiendo `hushrun`, MIT, y `mizchi/mutator`, MIT).
import { createHash, randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, readdir, readlink, realpath, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { jsonCanonico, verificarRecibo, type ReciboDirigir } from "../dirigir/recibo.js";
import { enmascararCodigo } from "../fuerza/enmascarar.js";
import type { Rotura } from "../fuerza/tipos.js";

const CLAVES_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const EXCLUSIONES_POR_DEFECTO = new Set([".git", "node_modules"]);
const MAX_ARCHIVO_REGISTRO_BYTES = 16 * 1024 * 1024;

// =====================================================================================================================
// 1. Huella reproducible UTF-8 NFC `Hushrun`
// =====================================================================================================================

export type PoliticaSymlinksExternos = "rechazar" | "omitir";

export type OpcionesHuellaHushrun = {
  /** Patrones adicionales a excluir (nombre exacto, prefijo de ruta o RegExp sobre ruta relativa NFC). */
  readonly excluir?: readonly (string | RegExp)[];
  /** Qué hacer ante un symlink cuyo destino apunta fuera de la raíz (por defecto `"rechazar"`). */
  readonly politicaSymlinksExternos?: PoliticaSymlinksExternos;
};

export type EntradaHuellaHushrun = {
  /** Ruta relativa normalizada con `/` y en forma UTF-8 NFC. */
  readonly ruta: string;
  readonly tipo: "archivo" | "enlace";
  /** `"x"` si tiene bit ejecutable (solo archivos), `"-"` en otro caso. */
  readonly modo: "x" | "-";
  readonly bytes: number;
  readonly sha256: string;
};

export type ManifiestoHuellaHushrun = {
  readonly version: 1;
  readonly normalizacion: "NFC";
  readonly raiz: string;
  readonly huella: string;
  readonly totalEntradas: number;
  readonly entradas: readonly EntradaHuellaHushrun[];
  readonly symlinksOmitidos: readonly string[];
};

const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function estaDentroDe(raizReal: string, candidato: string): boolean {
  const rel = path.relative(raizReal, candidato);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

function coincideExclusion(
  nombre: string,
  rutaRelNfc: string,
  exclusiones: readonly (string | RegExp)[],
): boolean {
  if (EXCLUSIONES_POR_DEFECTO.has(nombre)) return true;
  for (const regla of exclusiones) {
    if (typeof regla === "string") {
      const limpia = regla.normalize("NFC").replace(/^\.\//, "").replace(/\/+$/, "");
      if (nombre.normalize("NFC") === limpia || rutaRelNfc === limpia || rutaRelNfc.startsWith(`${limpia}/`)) {
        return true;
      }
    } else {
      regla.lastIndex = 0;
      if (regla.test(rutaRelNfc)) return true;
    }
  }
  return false;
}

async function hashArchivoSinSeguirSymlink(rutaAbs: string): Promise<{ sha256: string; bytes: number; modo: "x" | "-" }> {
  const fh = await open(rutaAbs, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const st = await fh.stat();
    if (!st.isFile()) {
      throw new Error(`la entrada cambió a no-archivo durante el cálculo de huella: ${rutaAbs}`);
    }
    const h = createHash("sha256");
    const buf = Buffer.allocUnsafe(64 * 1024);
    let offset = 0;
    while (true) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, offset);
      if (bytesRead === 0) break;
      h.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
      offset += bytesRead;
    }
    return {
      sha256: h.digest("hex"),
      bytes: st.size,
      modo: (st.mode & 0o111) !== 0 ? "x" : "-",
    };
  } finally {
    await fh.close();
  }
}

/**
 * Comprueba si un symlink escapa fuera de `raizReal`, incluyendo enlaces rotos (dangling)
 * que atraviesan otro symlink que apunta fuera de la raíz (resolución por ancestro existente + expansión de enlaces).
 */
async function symlinkEscapaRaiz(
  raizReal: string,
  dirAbs: string,
  abs: string,
  destinoCrudo: string,
): Promise<boolean> {
  const resueltoLexico = path.resolve(dirAbs, destinoCrudo);
  if (!estaDentroDe(raizReal, resueltoLexico)) return true;

  // Si existe el destino final, `realpath` sigue toda la cadena.
  const destinoReal = await realpath(abs).catch(() => null);
  if (destinoReal !== null) {
    return !estaDentroDe(raizReal, destinoReal);
  }

  // Enlace roto (dangling): resolver componente a componente / ancestro más cercano con tope de saltos.
  let actual = resueltoLexico;
  for (let salto = 0; salto < 40; salto++) {
    if (!estaDentroDe(raizReal, actual)) return true;
    const realActual = await realpath(actual).catch(() => null);
    if (realActual !== null) return !estaDentroDe(raizReal, realActual);

    // Buscar el prefijo existente más profundo de `actual`.
    let cursor = actual;
    const cola: string[] = [];
    let encontroEnlace = false;
    while (true) {
      const lst = await lstat(cursor).catch(() => null);
      if (lst !== null) {
        if (lst.isSymbolicLink()) {
          const destinoIntermedio = await readlink(cursor);
          const siguienteBase = path.resolve(path.dirname(cursor), destinoIntermedio);
          actual = cola.length > 0 ? path.resolve(siguienteBase, ...cola) : siguienteBase;
          encontroEnlace = true;
          break;
        }
        const realCursor = await realpath(cursor).catch(() => null);
        if (realCursor === null) return true; // falla cerrado
        const proyectado = cola.length > 0 ? path.resolve(realCursor, ...cola) : realCursor;
        return !estaDentroDe(raizReal, proyectado);
      }
      const padre = path.dirname(cursor);
      if (padre === cursor) return true;
      cola.unshift(path.basename(cursor));
      cursor = padre;
    }
    if (!encontroEnlace) break;
  }
  return true; // demasiados saltos / ciclo: falla cerrado
}

/**
 * Calcula un manifiesto determinista SHA-256 del árbol `carpeta` con rutas en UTF-8 NFC,
 * tipo + permisos + hash SHA-256 por entrada, excluyendo `.git`/`node_modules` y resistente
 * a symlinks que escapen de la raíz (incluyendo enlaces colgantes encadenados) o formen ciclos.
 */
export async function calcularHuellaHushrun(
  carpeta: string,
  opciones: OpcionesHuellaHushrun = {},
): Promise<ManifiestoHuellaHushrun> {
  const raizReal = await realpath(carpeta);
  const stRaiz = await stat(raizReal);
  if (!stRaiz.isDirectory()) throw new Error(`no es una carpeta: ${carpeta}`);

  const politica = opciones.politicaSymlinksExternos ?? "rechazar";
  const exclusiones = opciones.excluir ?? [];
  const entradas: EntradaHuellaHushrun[] = [];
  const rutasVistasNfc = new Set<string>();
  const symlinksOmitidos: string[] = [];

  async function recorrer(dirAbs: string, relPosix: string): Promise<void> {
    const items = await readdir(dirAbs, { withFileTypes: true });
    items.sort((a, b) => cmpUtf16(a.name.normalize("NFC"), b.name.normalize("NFC")) || cmpUtf16(a.name, b.name));

    for (const item of items) {
      const rutaRelCruda = relPosix ? `${relPosix}/${item.name}` : item.name;
      const rutaRelNfc = rutaRelCruda.normalize("NFC");
      if (coincideExclusion(item.name, rutaRelNfc, exclusiones)) continue;

      const abs = path.join(dirAbs, item.name);
      const lst = await lstat(abs);

      if (lst.isSymbolicLink()) {
        const destinoCrudo = await readlink(abs);
        const escapa = await symlinkEscapaRaiz(raizReal, dirAbs, abs, destinoCrudo);
        if (escapa) {
          if (politica === "rechazar") {
            throw new Error(`symlink fuera de raíz rechazado: ${rutaRelNfc} -> ${destinoCrudo}`);
          }
          symlinksOmitidos.push(rutaRelNfc);
          continue;
        }

        if (rutasVistasNfc.has(rutaRelNfc)) {
          throw new Error(`colisión de ruta tras normalización UTF-8 NFC: ${rutaRelNfc}`);
        }
        rutasVistasNfc.add(rutaRelNfc);
        const destinoNfc = destinoCrudo.normalize("NFC");
        entradas.push({
          ruta: rutaRelNfc,
          tipo: "enlace",
          modo: "-",
          bytes: Buffer.byteLength(destinoNfc, "utf8"),
          sha256: createHash("sha256").update(`enlace\0${destinoNfc}`).digest("hex"),
        });
        continue;
      }

      if (lst.isDirectory()) {
        if (rutasVistasNfc.has(rutaRelNfc)) {
          throw new Error(`colisión de directorio tras normalización UTF-8 NFC: ${rutaRelNfc}`);
        }
        rutasVistasNfc.add(rutaRelNfc);
        await recorrer(abs, rutaRelCruda);
        continue;
      }

      if (lst.isFile()) {
        if (rutasVistasNfc.has(rutaRelNfc)) {
          throw new Error(`colisión de ruta tras normalización UTF-8 NFC: ${rutaRelNfc}`);
        }
        rutasVistasNfc.add(rutaRelNfc);
        const { sha256, bytes, modo } = await hashArchivoSinSeguirSymlink(abs);
        entradas.push({
          ruta: rutaRelNfc,
          tipo: "archivo",
          modo,
          bytes,
          sha256,
        });
      }
    }
  }

  await recorrer(raizReal, "");
  entradas.sort((a, b) => cmpUtf16(a.ruta, b.ruta));
  symlinksOmitidos.sort(cmpUtf16);

  const hashManifiesto = createHash("sha256");
  hashManifiesto.update("hushrun-v1\0NFC\n");
  for (const e of entradas) {
    hashManifiesto.update(`${e.ruta}\0${e.tipo}\0${e.modo}\0${e.sha256}\n`);
  }

  return {
    version: 1,
    normalizacion: "NFC",
    raiz: raizReal,
    huella: hashManifiesto.digest("hex"),
    totalEntradas: entradas.length,
    entradas,
    symlinksOmitidos,
  };
}

// =====================================================================================================================
// 2. RegistroCertificacionesArbol (salto en 0 ms ante árbol código+pruebas ya certificado)
// =====================================================================================================================

export type ContextoCertificacionArbol = {
  readonly ordenVerificacion?: string;
  readonly liston?: number;
  readonly perfil?: string;
};

export type CertificacionArbol = {
  readonly clave: string;
  readonly huellaArbol: string;
  readonly huellaContexto: string;
  readonly reciboId: string;
  readonly huellaRecibo: string;
  readonly veredictoNivel: "comprobado-con-fuerza";
  readonly creadoRecibo: string;
  readonly certificadoEn: string;
};

export type ConsultaCertificacion =
  | { readonly hit: true; readonly certificacion: CertificacionArbol }
  | { readonly hit: false; readonly motivo: string };

function claveCertificacion(huellaArbol: string, contexto: ContextoCertificacionArbol = {}): {
  readonly clave: string;
  readonly huellaContexto: string;
} {
  if (!/^[0-9a-f]{64}$/.test(huellaArbol)) {
    throw new Error(`huellaArbol inválida: ${huellaArbol}`);
  }
  const normalizado = {
    ordenVerificacion: contexto.ordenVerificacion ?? "",
    liston: contexto.liston ?? null,
    perfil: contexto.perfil ?? "",
  };
  const huellaContexto = createHash("sha256").update(jsonCanonico(normalizado)).digest("hex");
  const clave = createHash("sha256").update(`${huellaArbol}\0${huellaContexto}`).digest("hex");
  return { clave, huellaContexto };
}

function auditarSinPrototipo(valor: unknown, prof = 0): void {
  if (prof > 16 || valor === null || typeof valor !== "object") return;
  if (Array.isArray(valor)) {
    for (const v of valor) auditarSinPrototipo(v, prof + 1);
    return;
  }
  for (const k of Object.getOwnPropertyNames(valor)) {
    if (CLAVES_PROHIBIDAS.has(k)) throw new Error(`clave prohibida en registro de certificaciones: ${k}`);
    auditarSinPrototipo((valor as Record<string, unknown>)[k], prof + 1);
  }
}

/**
 * Índice persistente en memoria y disco que permite saltar en 0 ms cualquier verificación cuyo árbol
 * código+pruebas exacto (`calcularHuellaHushrun`) ya cuenta con un recibo verde verificado.
 */
export class RegistroCertificacionesArbol {
  private readonly porClave = new Map<string, CertificacionArbol>();

  /** Certifica `huellaArbol` únicamente si `recibo` es válido, íntegro y verde (`comprobado-con-fuerza`). */
  registrar(
    huellaArbol: string,
    recibo: ReciboDirigir,
    contexto: ContextoCertificacionArbol = {},
  ): CertificacionArbol {
    const verif = verificarRecibo(recibo);
    if (!verif.valido) {
      throw new Error(`no se certifica un recibo inválido o alterado: ${verif.errores.join("; ")}`);
    }
    if (recibo.veredicto.nivel !== "comprobado-con-fuerza") {
      throw new Error(`solo un recibo verde (comprobado-con-fuerza) puede certificar un árbol; recibido ${recibo.veredicto.nivel}`);
    }
    if (recibo.comprobacion.pruebas.veredicto !== "comprobado") {
      throw new Error(`las pruebas del recibo no están comprobadas (${recibo.comprobacion.pruebas.veredicto})`);
    }
    if (recibo.comprobacion.integridad.carpetaIntacta !== true) {
      throw new Error("no se certifica un recibo cuya integridad de carpeta no esté intacta");
    }

    const { clave, huellaContexto } = claveCertificacion(huellaArbol, contexto);
    const cert: CertificacionArbol = {
      clave,
      huellaArbol,
      huellaContexto,
      reciboId: recibo.id,
      huellaRecibo: recibo.huella.valor,
      veredictoNivel: "comprobado-con-fuerza",
      creadoRecibo: recibo.creado,
      certificadoEn: new Date().toISOString(),
    };
    this.porClave.set(clave, cert);
    return cert;
  }

  /** Consulta O(1) en memoria (0 ms) si el árbol ya está certificado para ese contexto. */
  consultar(
    huellaArbol: string,
    contexto: ContextoCertificacionArbol = {},
    opciones: { readonly maxEdadMs?: number; readonly ahoraMs?: number } = {},
  ): ConsultaCertificacion {
    const { clave } = claveCertificacion(huellaArbol, contexto);
    const cert = this.porClave.get(clave);
    if (!cert) return { hit: false, motivo: "sin certificación previa para esta huella de árbol" };

    if (opciones.maxEdadMs !== undefined) {
      if (!Number.isFinite(opciones.maxEdadMs) || opciones.maxEdadMs < 0) {
        throw new RangeError(`maxEdadMs inválido: ${opciones.maxEdadMs}`);
      }
      const ahora = opciones.ahoraMs ?? Date.now();
      const fechaCert = Date.parse(cert.certificadoEn);
      if (!Number.isFinite(fechaCert) || ahora - fechaCert > opciones.maxEdadMs) {
        return { hit: false, motivo: "certificación caducada" };
      }
    }

    return { hit: true, certificacion: cert };
  }

  /** Conveniencia: calcula `calcularHuellaHushrun(carpeta)` y consulta si la verificación puede saltarse. */
  async consultarCarpeta(
    carpeta: string,
    contexto: ContextoCertificacionArbol = {},
    opciones: OpcionesHuellaHushrun & { readonly maxEdadMs?: number } = {},
  ): Promise<ConsultaCertificacion & { readonly manifiesto: ManifiestoHuellaHushrun }> {
    const manifiesto = await calcularHuellaHushrun(carpeta, opciones);
    const consulta = this.consultar(manifiesto.huella, contexto, { maxEdadMs: opciones.maxEdadMs });
    return { ...consulta, manifiesto };
  }

  listar(): readonly CertificacionArbol[] {
    return [...this.porClave.values()].sort((a, b) => cmpUtf16(a.clave, b.clave));
  }

  async guardar(rutaArchivo: string): Promise<void> {
    const abs = path.resolve(rutaArchivo);
    const destinoExistente = await lstat(abs).catch(() => null);
    if (destinoExistente && (destinoExistente.isSymbolicLink() || !destinoExistente.isFile())) {
      throw new Error(`ruta de destino insegura (enlace simbólico o no-archivo): ${abs}`);
    }
    await mkdir(path.dirname(abs), { recursive: true, mode: 0o700 });
    const tmp = `${abs}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
    const certificaciones = this.listar();
    const cuerpo = { version: 1 as const, certificaciones };
    const huella = createHash("sha256").update(jsonCanonico(cuerpo)).digest("hex");
    const payload = JSON.stringify({ ...cuerpo, huella }, null, 2);
    let fh: Awaited<ReturnType<typeof open>> | null = null;
    try {
      fh = await open(tmp, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_NOFOLLOW, 0o600);
      await fh.writeFile(payload, { encoding: "utf8" });
      await fh.close();
      fh = null;
      await rename(tmp, abs);
    } catch (err) {
      if (fh) await fh.close().catch(() => undefined);
      await rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  static async cargar(rutaArchivo: string): Promise<RegistroCertificacionesArbol> {
    const reg = new RegistroCertificacionesArbol();
    const abs = path.resolve(rutaArchivo);
    let fh: Awaited<ReturnType<typeof open>>;
    try {
      fh = await open(abs, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return reg;
      throw err;
    }
    try {
      const st = await fh.stat();
      if (!st.isFile()) throw new Error(`el registro de certificaciones no es un archivo regular: ${abs}`);
      if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
        throw new Error(`el registro de certificaciones pertenece a otro usuario: ${abs}`);
      }
      if ((st.mode & 0o022) !== 0) {
        throw new Error(`permisos inseguros en registro de certificaciones (escribible por grupo u otros): ${abs}`);
      }
      if (st.size > MAX_ARCHIVO_REGISTRO_BYTES) throw new Error("registro de certificaciones excede el límite de tamaño");
      const parsed = JSON.parse(await fh.readFile({ encoding: "utf8" })) as unknown;
      auditarSinPrototipo(parsed);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        (parsed as { version?: unknown }).version !== 1 ||
        !Array.isArray((parsed as { certificaciones?: unknown }).certificaciones) ||
        typeof (parsed as { huella?: unknown }).huella !== "string"
      ) {
        throw new Error("formato de registro de certificaciones inválido");
      }
      const { certificaciones, huella } = parsed as { version: 1; certificaciones: unknown[]; huella: string };
      const huellaEsperada = createHash("sha256").update(jsonCanonico({ version: 1, certificaciones })).digest("hex");
      if (huella !== huellaEsperada) {
        throw new Error("huella SHA-256 inválida: el registro de certificaciones fue alterado en disco");
      }
      for (const item of certificaciones) {
        if (typeof item !== "object" || item === null) continue;
        const c = item as Partial<CertificacionArbol>;
        if (
          typeof c.clave === "string" && /^[0-9a-f]{64}$/.test(c.clave) &&
          typeof c.huellaArbol === "string" && /^[0-9a-f]{64}$/.test(c.huellaArbol) &&
          typeof c.huellaContexto === "string" && /^[0-9a-f]{64}$/.test(c.huellaContexto) &&
          typeof c.reciboId === "string" && c.reciboId.length > 0 &&
          typeof c.huellaRecibo === "string" && /^[0-9a-f]{64}$/.test(c.huellaRecibo) &&
          c.veredictoNivel === "comprobado-con-fuerza" &&
          typeof c.creadoRecibo === "string" &&
          typeof c.certificadoEn === "string"
        ) {
          const esperada = createHash("sha256").update(`${c.huellaArbol}\0${c.huellaContexto}`).digest("hex");
          if (esperada === c.clave) {
            reg.porClave.set(c.clave, c as CertificacionArbol);
          }
        }
      }
      return reg;
    } finally {
      await fh.close();
    }
  }
}

// =====================================================================================================================
// 3. Filtro de líneas áridas (`esLineaArida`) y clave de mutante inmune a líneas (`claveMutantePorAmbito`)
// =====================================================================================================================

const RE_CONSOLE_ARIDA = /^(?:(?:void|await)\s+)?console\.(?:log|debug|info|warn|error|trace|table|time|timeEnd|timeLog|count|countReset|dir|dirxml|group|groupCollapsed|groupEnd|clear|profile|profileEnd)\s*\(/;
const RE_LOGGER_ARIDA = /^(?:(?:void|await)\s+)?(?:(?:this|self)\.)?(?:logger|log|bitacora|bitácora)\.(?:log|debug|info|warn|error|trace|verbose|silly|fatal)\s*\(/i;
const RE_TELEMETRIA_ARIDA = /^(?:(?:void|await)\s+)?(?:(?:this\.)?(?:telemetry|telemetria|telemetría|metrics|metricas|métricas|tracer|span|profiler)\.(?:record|emit|track|increment|decrement|observe|gauge|histogram|count|setAttribute|setAttributes|addEvent|log|span|mark|measure)\s*\(|performance\.(?:mark|measure)\s*\(|(?:debug|trace)\s*\(|debugger\s*;?$)/i;
const RE_FLUJO_REAL = /\b(?:return|throw|yield)\b/;
const RE_EFECTO_SECUNDARIO = /\+\+|--|(?<![=!<>])=(?!=)|(?:[+\-*/%&|^]|<<|>>|>>>|\?\?|&&|\|\|)=/;

function esSentenciaLlamadaUnicaSinEfecto(lineaEnmascarada: string): boolean {
  const idxAbre = lineaEnmascarada.indexOf("(");
  if (idxAbre < 0) return /^debugger\s*;?$/.test(lineaEnmascarada.trim());
  let prof = 0;
  let idxCierra = -1;
  for (let i = idxAbre; i < lineaEnmascarada.length; i++) {
    const ch = lineaEnmascarada[i]!;
    if (ch === "(") prof++;
    else if (ch === ")") {
      prof--;
      if (prof === 0) {
        idxCierra = i;
        break;
      }
    }
  }
  const interior = idxCierra >= 0
    ? lineaEnmascarada.slice(idxAbre + 1, idxCierra)
    : lineaEnmascarada.slice(idxAbre + 1);
  // Si los argumentos del log contienen efectos secundarios (`++`, `--`, asignaciones `=`, `+=`…), NO es árida.
  if (RE_EFECTO_SECUNDARIO.test(interior)) return false;

  // Si el paréntesis cierra en esta misma línea, no debe haber otra sentencia detrás (ej. `console.log(x); borrar();`).
  if (idxCierra >= 0) {
    const cola = lineaEnmascarada.slice(idxCierra + 1).trim();
    return cola === "" || cola === ";";
  }
  // Llamada multilínea abierta en esta línea: aceptar solo si no hay `;` suelto en esta línea.
  return !lineaEnmascarada.includes(";");
}

/**
 * Determina si una línea es «árida» para pruebas de mutación (comentarios puros, `console.*`, `logger.*`,
 * telemetría/debug puro sin efectos secundarios o `debugger;`), evitando falsos positivos sobre código lógico real
 * (`/* nota *\/ borrar()`, `* factor + 1;`, `*generar() {`, `console.log(n++)`, `Math.log`, `return`, `throw`, asignaciones).
 */
export function esLineaArida(linea: string): boolean {
  const cruda = linea.trim();
  if (!cruda || cruda === "*/") return true;
  const enmascarada = enmascararCodigo(linea).trim();
  if (!enmascarada) return true;
  // Nunca descartar líneas con retorno, excepción o asignación de estado/variable.
  if (RE_FLUJO_REAL.test(enmascarada)) return false;
  if (/^(?:const|let|var)\s+/.test(enmascarada)) return false;
  if (/^[\w$.[\]]+\s*=(?!=)/.test(enmascarada)) return false;

  if (RE_CONSOLE_ARIDA.test(enmascarada) || RE_LOGGER_ARIDA.test(enmascarada) || RE_TELEMETRIA_ARIDA.test(enmascarada)) {
    return esSentenciaLlamadaUnicaSinEfecto(enmascarada);
  }
  return false;
}

/** Filtra una lista de roturas separando las productivas de las que caen sobre líneas áridas. */
export function filtrarRoturasNoAridas<T extends Pick<Rotura, "antes">>(
  roturas: readonly T[],
): { readonly conservadas: readonly T[]; readonly descartadasAridas: readonly T[] } {
  const conservadas: T[] = [];
  const descartadasAridas: T[] = [];
  for (const r of roturas) {
    if (esLineaArida(r.antes)) descartadasAridas.push(r);
    else conservadas.push(r);
  }
  return { conservadas, descartadasAridas };
}

/**
 * Normaliza un fragmento de código JS/TS eliminando comentarios y colapsando espacios fuera de literales,
 * pero preservando íntegramente cadenas, plantillas y expresiones regulares (cualquier cambio de literal invalida la clave).
 */
export function normalizarCodigoSinComentarios(codigo: string): string {
  const n = codigo.length;
  const out: string[] = [];
  let i = 0;
  let enEspacio = true;
  let ultimo = "";
  let ultimaPalabra = "";

  const pushEspacio = () => {
    if (!enEspacio && out.length > 0) {
      out.push(" ");
      enEspacio = true;
    }
  };
  const pushLiteral = (texto: string) => {
    out.push(texto);
    enEspacio = false;
    ultimo = "s";
    ultimaPalabra = "";
  };

  while (i < n) {
    const c = codigo[i]!;
    const d = codigo[i + 1];

    if (c === "/" && d === "/") {
      while (i < n && codigo[i] !== "\n") i++;
      pushEspacio();
      continue;
    }
    if (c === "/" && d === "*") {
      const fin = codigo.indexOf("*/", i + 2);
      i = fin < 0 ? n : fin + 2;
      pushEspacio();
      continue;
    }
    if (c === "'" || c === "\"") {
      let j = i + 1;
      while (j < n && codigo[j] !== c && codigo[j] !== "\n") {
        if (codigo[j] === "\\") j++;
        j++;
      }
      j = Math.min(n, j + 1);
      pushLiteral(codigo.slice(i, j));
      i = j;
      continue;
    }
    if (c === "`") {
      let j = i + 1;
      let prof = 0;
      while (j < n) {
        if (codigo[j] === "\\") { j += 2; continue; }
        if (codigo[j] === "`" && prof === 0) { j++; break; }
        if (codigo[j] === "$" && codigo[j + 1] === "{") { prof++; j += 2; continue; }
        if (codigo[j] === "}" && prof > 0) { prof--; j++; continue; }
        j++;
      }
      pushLiteral(codigo.slice(i, j));
      i = j;
      continue;
    }
    if (c === "/") {
      const regexOk = ultimo === "" || "(,=:[!&|?{};".includes(ultimo) || ultimaPalabra === "return";
      if (regexOk) {
        let j = i + 1;
        let clase = false;
        while (j < n && codigo[j] !== "\n") {
          if (codigo[j] === "\\") { j += 2; continue; }
          if (codigo[j] === "[") clase = true;
          else if (codigo[j] === "]") clase = false;
          else if (codigo[j] === "/" && !clase) break;
          j++;
        }
        j = Math.min(n, j + 1);
        while (j < n && /[a-z]/i.test(codigo[j]!)) j++;
        pushLiteral(codigo.slice(i, j));
        i = j;
        continue;
      }
    }
    if (/\s/.test(c)) {
      pushEspacio();
      i++;
      continue;
    }

    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < n && /[\w$]/.test(codigo[j]!)) j++;
      const palabra = codigo.slice(i, j);
      out.push(palabra);
      enEspacio = false;
      ultimo = "w";
      ultimaPalabra = palabra;
      i = j;
      continue;
    }

    out.push(c);
    enEspacio = false;
    ultimo = c;
    ultimaPalabra = "";
    i++;
  }

  return out.join("").trim();
}

type BloqueCodigo = {
  readonly lineaInicio: number; // 1-based
  readonly lineaFin: number;    // 1-based
  readonly esFuncion: boolean;
  readonly nombre: string;
};

const RE_CABECERA_FUNCION = /(?:^|[\s;])(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)?/;
const RE_CABECERA_FLECHA = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b[\s\S]*?=>\s*\{$/;
const RE_CABECERA_METODO = /^(?:public|private|protected|static|async|readonly|override|get|set|\*|\s)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(\s*\)(?:\s*:\s*[^={]+)?\s*\{$/;
const PALABRAS_CONTROL = new Set(["if", "for", "while", "switch", "catch", "with", "else", "try", "do", "finally", "class", "interface", "type", "namespace", "enum"]);
const PALABRAS_EXPRESION_LLAVE = new Set(["return", "throw", "yield", "await", "typeof", "new", "in", "of", "extends", "implements"]);

/** Reemplaza el contenido balanceado de `(...)` y `{...}` internos (antes de la `{` final) para analizar firmas TS con tipos objeto inline. */
function compactarFirmaTs(cabecera: string): string {
  const sinLlaveFinal = cabecera.trim().endsWith("{") ? cabecera.trim().slice(0, -1) : cabecera.trim();
  const out: string[] = [];
  let p = 0;
  let b = 0;
  for (let i = 0; i < sinLlaveFinal.length; i++) {
    const ch = sinLlaveFinal[i]!;
    if (ch === "(") {
      if (p === 0 && b === 0) out.push("(");
      p++;
      continue;
    }
    if (ch === ")") {
      p = Math.max(0, p - 1);
      if (p === 0 && b === 0) out.push(")");
      continue;
    }
    if (p > 0) continue;
    if (ch === "{") {
      if (b === 0) out.push("T");
      b++;
      continue;
    }
    if (ch === "}") {
      b = Math.max(0, b - 1);
      continue;
    }
    if (b === 0) out.push(ch);
  }
  return `${out.join("").trim()} {`;
}

function detectarNombreFuncion(cabecera: string): { esFuncion: boolean; nombre: string } {
  const compacta = compactarFirmaTs(cabecera);

  const mFn = RE_CABECERA_FUNCION.exec(compacta);
  if (mFn) return { esFuncion: true, nombre: mFn[1] ? `fn:${mFn[1]}` : "fn:anonima" };

  const mFlecha = RE_CABECERA_FLECHA.exec(compacta);
  if (mFlecha) return { esFuncion: true, nombre: `fn:${mFlecha[1]}` };

  if (/\b=>\s*\{$/.test(compacta) || /\)\s*=>\s*\{$/.test(compacta)) {
    return { esFuncion: true, nombre: "fn:flecha" };
  }

  const mMet = RE_CABECERA_METODO.exec(compacta);
  if (mMet && mMet[1] && !PALABRAS_CONTROL.has(mMet[1])) {
    return { esFuncion: true, nombre: `metodo:${mMet[1]}` };
  }

  return { esFuncion: false, nombre: "bloque" };
}

function extraerBloques(codigoFuente: string): BloqueCodigo[] {
  const enmascarado = enmascararCodigo(codigoFuente);
  const n = enmascarado.length;

  // Mapa rápido offset -> número de línea (1-based)
  const lineaPorOffset = new Int32Array(n + 1);
  let lineaActual = 1;
  for (let i = 0; i < n; i++) {
    lineaPorOffset[i] = lineaActual;
    if (enmascarado[i] === "\n") lineaActual++;
  }
  lineaPorOffset[n] = lineaActual;

  const pila: { lineaInicio: number; esFuncion: boolean; nombre: string; ignorar: boolean }[] = [];
  const cerrados: BloqueCodigo[] = [];

  let parenProf = 0;
  let inicioSentencia = 0;
  let prevChar = "";
  let prevTwo = "";
  let prevPalabra = "";

  const avanzarInicioSentencia = (desde: number) => {
    let k = desde;
    while (k < n && /\s/.test(enmascarado[k]!)) k++;
    inicioSentencia = k;
  };
  avanzarInicioSentencia(0);

  let i = 0;
  while (i < n) {
    const ch = enmascarado[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === "(") {
      parenProf++;
      prevTwo = prevChar + ch;
      prevChar = ch;
      prevPalabra = "";
      i++;
      continue;
    }
    if (ch === ")") {
      parenProf = Math.max(0, parenProf - 1);
      prevTwo = prevChar + ch;
      prevChar = ch;
      prevPalabra = "";
      i++;
      continue;
    }

    if (ch === ";") {
      if (parenProf === 0 && (pila.length === 0 || !pila[pila.length - 1]!.ignorar)) {
        avanzarInicioSentencia(i + 1);
      }
      prevTwo = prevChar + ch;
      prevChar = ch;
      prevPalabra = "";
      i++;
      continue;
    }

    if (ch === "{") {
      const esFlecha = prevTwo === "=>";
      const dentroDeIgnorado = pila.length > 0 && pila[pila.length - 1]!.ignorar;
      const esSwitchCase = prevChar === ":" && /(?:^|[\s;{}])(?:case\b[^:]*|default\s*):$/.test(enmascarado.slice(inicioSentencia, i).trim());
      const esTipoOExpr =
        dentroDeIgnorado ||
        (!esFlecha && parenProf > 0) ||
        (!esFlecha && !esSwitchCase && (
          prevChar === ":" ||
          prevChar === "=" ||
          prevChar === "|" ||
          prevChar === "&" ||
          prevChar === "<" ||
          prevChar === "," ||
          prevChar === "[" ||
          prevChar === "?" ||
          PALABRAS_EXPRESION_LLAVE.has(prevPalabra)
        ));

      if (esTipoOExpr) {
        pila.push({ lineaInicio: lineaPorOffset[i]!, esFuncion: false, nombre: "tipo-expr", ignorar: true });
      } else {
        const cabecera = enmascarado.slice(inicioSentencia, i + 1).trim();
        const det = detectarNombreFuncion(cabecera);
        const lineaInicio = det.esFuncion ? lineaPorOffset[inicioSentencia]! : lineaPorOffset[i]!;
        pila.push({ lineaInicio, esFuncion: det.esFuncion, nombre: det.nombre, ignorar: false });
        avanzarInicioSentencia(i + 1);
      }
      prevTwo = prevChar + ch;
      prevChar = ch;
      prevPalabra = "";
      i++;
      continue;
    }

    if (ch === "}") {
      const abierto = pila.pop();
      if (abierto && !abierto.ignorar) {
        cerrados.push({
          lineaInicio: abierto.lineaInicio,
          lineaFin: lineaPorOffset[i]!,
          esFuncion: abierto.esFuncion,
          nombre: abierto.nombre,
        });
        if (parenProf === 0) avanzarInicioSentencia(i + 1);
      }
      prevTwo = prevChar + ch;
      prevChar = ch;
      prevPalabra = "";
      i++;
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      let j = i;
      while (j < n && /[\w$]/.test(enmascarado[j]!)) j++;
      prevPalabra = enmascarado.slice(i, j);
      prevTwo = prevChar + prevPalabra[prevPalabra.length - 1]!;
      prevChar = prevPalabra[prevPalabra.length - 1]!;
      i = j;
      continue;
    }

    prevTwo = prevChar + ch;
    prevChar = ch;
    prevPalabra = "";
    i++;
  }

  return cerrados;
}

export type ClaveMutanteAmbito = {
  readonly clave: string;
  readonly nombreAmbito: string;
  readonly huellaAmbito: string;
  readonly indiceEnAmbito: number;
};

/**
 * Calcula una clave determinista de mutante basada en el bloque/función normalizado (sin comentarios ni espacios)
 * + operador + línea mutada + índice de ocurrencia dentro de ese ámbito.
 * Insertar líneas, comentarios o funciones arriba NO cambia la clave de las funciones intactas abajo.
 */
export function claveMutantePorAmbito(
  codigoFuente: string,
  rotura: Pick<Rotura, "linea" | "operador" | "antes" | "despues"> & { readonly archivo?: string },
): ClaveMutanteAmbito {
  const lineas = codigoFuente.split("\n");
  if (!Number.isInteger(rotura.linea) || rotura.linea < 1 || rotura.linea > lineas.length) {
    throw new RangeError(`rotura.linea (${rotura.linea}) fuera de rango [1, ${lineas.length}]`);
  }

  const bloques = extraerBloques(codigoFuente).filter(
    (b) => b.lineaInicio <= rotura.linea && rotura.linea <= b.lineaFin,
  );

  // Preferir la función/método más interno que contiene la rotura; si no está en una función, el bloque más externo o la propia línea.
  const funciones = bloques.filter((b) => b.esFuncion);
  funciones.sort((a, b) => (a.lineaFin - a.lineaInicio) - (b.lineaFin - b.lineaInicio));

  let ambitoInicio = rotura.linea;
  let ambitoFin = rotura.linea;
  let nombreAmbito = "modulo";

  if (funciones.length > 0) {
    const fn = funciones[0]!;
    ambitoInicio = fn.lineaInicio;
    ambitoFin = fn.lineaFin;
    nombreAmbito = fn.nombre;
  } else if (bloques.length > 0) {
    bloques.sort((a, b) => (b.lineaFin - b.lineaInicio) - (a.lineaFin - a.lineaInicio));
    const bl = bloques[0]!;
    ambitoInicio = bl.lineaInicio;
    ambitoFin = bl.lineaFin;
    nombreAmbito = bl.nombre;
  }

  const lineasAmbito = lineas.slice(ambitoInicio - 1, ambitoFin);
  const codigoAmbitoNormalizado = normalizarCodigoSinComentarios(lineasAmbito.join("\n"));
  const huellaAmbito = createHash("sha256").update(codigoAmbitoNormalizado).digest("hex");

  const antesNorm = normalizarCodigoSinComentarios(rotura.antes);
  const despuesNorm = normalizarCodigoSinComentarios(rotura.despues);

  // Índice de ocurrencia de la línea `antes` dentro del ámbito (inmune a desplazamientos externos).
  let indiceEnAmbito = 0;
  const posicionRelativa = rotura.linea - ambitoInicio;
  for (let i = 0; i < posicionRelativa; i++) {
    if (normalizarCodigoSinComentarios(lineasAmbito[i]!) === antesNorm) {
      indiceEnAmbito++;
    }
  }

  const archivoNorm = rotura.archivo ? rotura.archivo.normalize("NFC") : "";
  const clave = createHash("sha256")
    .update("mutante-ambito-v1\0")
    .update(archivoNorm)
    .update("\0")
    .update(nombreAmbito)
    .update("\0")
    .update(huellaAmbito)
    .update("\0")
    .update(rotura.operador)
    .update("\0")
    .update(antesNorm)
    .update("\0")
    .update(despuesNorm)
    .update("\0")
    .update(String(indiceEnAmbito))
    .digest("hex");

  return { clave, nombreAmbito, huellaAmbito, indiceEnAmbito };
}
