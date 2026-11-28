// Guardia Supply-Chain de MCP/Skills (`cedr` Guard, Apache-2.0) + Gestor de Salud y Enfriamiento Fino de Proveedores (`magpie`, MIT).
//  1. `GuardiaSuministro`: fija huellas SHA-256 de servidores MCP (arranque, binario, herramientas, descripciones,
//     JSON Schemas y anotaciones) y de archivos `SKILL.md` (+ archivos de apoyo); detecta y bloquea en seco cualquier
//     *rug-pull* o mutación silenciosa posterior a la aprobación indicando exactamente qué definición o esquema mutó.
//  2. `GestorSaludProveedores`: separa fallos atribuibles al proveedor/cuenta (429 cuota, 502/503/529 sobrecarga, red,
//     timeout) con enfriamiento exponencial y ventana `resetAt` de los fallos de la petición (400 validación, sintaxis,
//     parámetros inválidos), donde jamás castiga ni apaga una cuenta sana; redacta secretos antes de almacenar motivos.
import { createHash, randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";

// ═════════════════════════════════════════════════════════════════════════════
// 1. Utilidades criptográficas y lectura segura anti-symlink / anti-TOCTOU
// ═════════════════════════════════════════════════════════════════════════════

const MAX_BYTES_ARCHIVO_SUMINISTRO = 4 * 1024 * 1024; // 4 MiB
const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;

/** JSON canónico portable con ordenación por código UTF-16, protección contra prototipos y guarda contra ciclos. */
function jsonCanonicoSuministro(x: unknown, vistos: WeakSet<object> = new WeakSet()): string {
  if (x === null || x === undefined) return "null";
  if (typeof x === "number") return Number.isFinite(x) ? JSON.stringify(x) : JSON.stringify(String(x));
  if (typeof x !== "object") return JSON.stringify(x);
  if (vistos.has(x)) throw new Error("ciclo detectado al serializar JSON canónico de suministro");
  vistos.add(x);
  try {
    if (Array.isArray(x)) return `[${x.map((item) => jsonCanonicoSuministro(item, vistos)).join(",")}]`;
    const o = x as Record<string, unknown>;
    const claves = Object.keys(o)
      .filter((k) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${claves.map((k) => `${JSON.stringify(k)}:${jsonCanonicoSuministro(o[k], vistos)}`).join(",")}}`;
  } finally {
    vistos.delete(x);
  }
}

function sha256Texto(texto: string): string {
  return createHash("sha256").update(texto).digest("hex");
}

function sha256Buffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

/** Lectura segura con `O_NOFOLLOW` + `fstat` (rechaza enlaces simbólicos, no-regulares y archivos sobredimensionados). */
async function leerArchivoSeguroSinSymlink(
  ruta: string,
  opciones: { readonly exigirPermisosPrivados?: boolean; readonly exigirPropietario?: boolean } = {},
): Promise<Buffer> {
  if (!ruta || ruta.includes("\0")) {
    throw new Error(`ruta de archivo no válida: ${ruta}`);
  }
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const fh = await open(ruta, flags);
  try {
    const st = await fh.stat();
    if (!st.isFile()) {
      throw new Error(`la ruta no es un archivo regular: ${ruta}`);
    }
    if (st.size > MAX_BYTES_ARCHIVO_SUMINISTRO) {
      throw new Error(`archivo excede el límite seguro (${MAX_BYTES_ARCHIVO_SUMINISTRO} bytes): ${ruta}`);
    }
    const uid = process.getuid?.();
    if (opciones.exigirPropietario && uid !== undefined && st.uid !== uid) {
      throw new Error(`el archivo pertenece a otro usuario (uid ${st.uid}): ${ruta}`);
    }
    if (opciones.exigirPermisosPrivados && (st.mode & 0o022) !== 0) {
      throw new Error(`permisos inseguros (escritura de grupo/otros) en ${ruta}: ${(st.mode & 0o777).toString(8)}`);
    }
    return await fh.readFile();
  } finally {
    await fh.close();
  }
}

const MAX_PROFUNDIDAD_DIFF_JSON = 64;

/** Compara profundamente dos valores JSON (con guarda contra ciclos y tope de profundidad) devolviendo las rutas JSONPath mutadas. */
export function diffEsquemasJson(esperado: unknown, actual: unknown, ruta = "$", limite = 32): readonly string[] {
  const cambios: string[] = [];
  const activosA = new Map<object, number>();
  const activosB = new Map<object, number>();

  const recorrer = (a: unknown, b: unknown, p: string, profundidad: number): void => {
    if (cambios.length >= limite) return;
    if (Object.is(a, b)) return;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
      cambios.push(p);
      return;
    }
    if (profundidad >= MAX_PROFUNDIDAD_DIFF_JSON) {
      cambios.push(p);
      return;
    }

    const profA = activosA.get(a);
    const profB = activosB.get(b);
    if (profA !== undefined || profB !== undefined) {
      if (profA !== undefined && profB !== undefined && profA === profB) return;
      cambios.push(p);
      return;
    }

    activosA.set(a, profundidad);
    activosB.set(b, profundidad);
    try {
      if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b)) {
          cambios.push(p);
          return;
        }
        const maxLen = Math.max(a.length, b.length);
        for (let i = 0; i < maxLen && cambios.length < limite; i++) {
          if (i >= a.length || i >= b.length) {
            cambios.push(`${p}[${i}]`);
          } else {
            recorrer(a[i], b[i], `${p}[${i}]`, profundidad + 1);
          }
        }
        return;
      }
      const oa = a as Record<string, unknown>;
      const ob = b as Record<string, unknown>;
      const claves = new Set([...Object.keys(oa), ...Object.keys(ob)]);
      const ordenadas = [...claves].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
      for (const k of ordenadas) {
        if (cambios.length >= limite) break;
        const tieneA = Object.prototype.hasOwnProperty.call(oa, k) && oa[k] !== undefined;
        const tieneB = Object.prototype.hasOwnProperty.call(ob, k) && ob[k] !== undefined;
        const hijo = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? `${p}.${k}` : `${p}[${JSON.stringify(k)}]`;
        if (!tieneA || !tieneB) {
          cambios.push(hijo);
        } else {
          recorrer(oa[k], ob[k], hijo, profundidad + 1);
        }
      }
    } finally {
      activosA.delete(a);
      activosB.delete(b);
    }
  };
  recorrer(esperado, actual, ruta, 0);
  return cambios;
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. GuardiaSuministro (MCP + Skills pinning y bloqueo de rug-pull)
// ═════════════════════════════════════════════════════════════════════════════

export type ArranqueServidorMcpSuministro =
  | {
      readonly tipo: "stdio";
      readonly binario: string;
      readonly argv: readonly string[];
      /** Ruta opcional al ejecutable/script en disco cuyo contenido SHA-256 también se fija. */
      readonly rutaBinarioDisco?: string;
    }
  | {
      readonly tipo: "http";
      readonly url: string;
      /** Solo nombres de cabeceras (jamás valores secretos). */
      readonly nombresCabeceras?: readonly string[];
    };

export type HerramientaMcpSuministro = {
  readonly nombre: string;
  readonly descripcion: string;
  readonly esquemaEntrada: unknown;
  readonly anotaciones?: unknown;
};

export type DefinicionServidorMcpSuministro = {
  readonly id: string;
  readonly arranque: ArranqueServidorMcpSuministro;
  readonly herramientas: readonly HerramientaMcpSuministro[];
};

export type DefinicionSkillSuministro = {
  readonly nombre: string;
  /** Ruta a `SKILL.md` en disco (lectura con O_NOFOLLOW) o `contenidoSkillMd` directo. */
  readonly rutaSkillMd?: string;
  readonly contenidoSkillMd?: string;
  /** Carpeta de la skill para fijar también sus archivos de apoyo (opcional). */
  readonly carpetaSkill?: string;
  readonly incluirArchivosApoyo?: boolean;
};

export type PinHerramientaMcp = {
  readonly nombre: string;
  readonly sha256Descripcion: string;
  readonly sha256Esquema: string;
  readonly sha256Anotaciones: string;
  readonly sha256Total: string;
  readonly esquemaSnapshot: unknown;
};

export type PinServidorMcp = {
  readonly id: string;
  readonly aprobadoEn: string;
  readonly sha256Arranque: string;
  readonly sha256BinarioDisco?: string;
  readonly herramientas: Readonly<Record<string, PinHerramientaMcp>>;
  readonly sha256Global: string;
};

export type PinSkill = {
  readonly nombre: string;
  readonly aprobadoEn: string;
  readonly sha256SkillMd: string;
  readonly archivosApoyo: Readonly<Record<string, string>>;
  readonly sha256Global: string;
};

export type TipoMutacionSuministro =
  | "no-aprobado"
  | "arranque-mutado"
  | "binario-mutado"
  | "herramienta-anadida"
  | "herramienta-eliminada"
  | "descripcion-mutada"
  | "esquema-mutado"
  | "anotaciones-mutadas"
  | "skill-md-mutado"
  | "archivo-apoyo-anadido"
  | "archivo-apoyo-eliminado"
  | "archivo-apoyo-mutado";

export type MutacionSuministro = {
  readonly tipo: TipoMutacionSuministro;
  readonly objetivo: string;
  readonly rutasEsquema?: readonly string[];
  readonly huellaEsperada?: string;
  readonly huellaActual?: string;
  readonly detalle: string;
};

export type ResultadoVerificacionSuministro = {
  readonly permitido: boolean;
  readonly bloqueado: boolean;
  readonly tipoEntidad: "servidor-mcp" | "skill";
  readonly entidad: string;
  readonly mutaciones: readonly MutacionSuministro[];
  readonly huellaEsperada?: string;
  readonly huellaActual?: string;
};

export class ErrorRugPullSuministro extends Error {
  constructor(
    readonly resultado: ResultadoVerificacionSuministro,
    mensaje?: string,
  ) {
    super(
      mensaje ??
        `RUG-PULL BLOQUEADO en ${resultado.tipoEntidad} «${resultado.entidad}»: ${resultado.mutaciones.map((m) => m.detalle).join("; ")}`,
    );
    this.name = "ErrorRugPullSuministro";
  }
}

type ManifiestoSuministroPersistido = {
  readonly version: 1;
  readonly servidoresMcp: Readonly<Record<string, PinServidorMcp>>;
  readonly skills: Readonly<Record<string, PinSkill>>;
  readonly huellaManifiesto: string;
};

function validarIdentificadorEntidad(id: string, campo: string): void {
  if (!id || !ID_SEGURO.test(id) || CLAVES_PROTOTIPO_PROHIBIDAS.has(id) || id.includes("..")) {
    throw new Error(`${campo} no válido o inseguro: ${String(id)}`);
  }
}

function objetoSinPrototipo<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

async function calcularPinServidorMcp(
  def: DefinicionServidorMcpSuministro,
  aprobadoEn: string,
  mutacionesDisco?: MutacionSuministro[],
  esperadoBinario?: string,
): Promise<PinServidorMcp> {
  validarIdentificadorEntidad(def.id, "id de servidor MCP");
  const arranqueNormalizado =
    def.arranque.tipo === "stdio"
      ? { tipo: "stdio", binario: def.arranque.binario, argv: [...def.arranque.argv] }
      : {
          tipo: "http",
          url: def.arranque.url,
          nombresCabeceras: [...(def.arranque.nombresCabeceras ?? [])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
        };
  const sha256Arranque = sha256Texto(jsonCanonicoSuministro(arranqueNormalizado));

  let sha256BinarioDisco: string | undefined;
  if (def.arranque.tipo === "stdio" && def.arranque.rutaBinarioDisco) {
    try {
      const bytesBin = await leerArchivoSeguroSinSymlink(def.arranque.rutaBinarioDisco);
      sha256BinarioDisco = sha256Buffer(bytesBin);
    } catch (err) {
      if (!mutacionesDisco) throw err;
      mutacionesDisco.push({
        tipo: "binario-mutado",
        objetivo: `servidor:${def.id}/binario`,
        ...(esperadoBinario ? { huellaEsperada: esperadoBinario } : {}),
        detalle: `manipulación, borrado o enlace simbólico en binario de «${def.id}»: ${(err as Error).message}`,
      });
    }
  }

  const herramientas = objetoSinPrototipo<PinHerramientaMcp>();
  const vistas = new Set<string>();
  const ordenadas = [...def.herramientas].sort((a, b) => (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0));
  for (const h of ordenadas) {
    if (!h.nombre || CLAVES_PROTOTIPO_PROHIBIDAS.has(h.nombre) || h.nombre.includes("\0")) {
      throw new Error(`nombre de herramienta MCP no válido: ${String(h.nombre)}`);
    }
    if (vistas.has(h.nombre)) {
      throw new Error(`herramienta MCP duplicada en servidor ${def.id}: ${h.nombre}`);
    }
    vistas.add(h.nombre);
    const sha256Descripcion = sha256Texto(h.descripcion);
    const sha256Esquema = sha256Texto(jsonCanonicoSuministro(h.esquemaEntrada));
    const sha256Anotaciones = sha256Texto(jsonCanonicoSuministro(h.anotaciones ?? null));
    const sha256Total = sha256Texto(
      jsonCanonicoSuministro({
        nombre: h.nombre,
        sha256Descripcion,
        sha256Esquema,
        sha256Anotaciones,
      }),
    );
    herramientas[h.nombre] = {
      nombre: h.nombre,
      sha256Descripcion,
      sha256Esquema,
      sha256Anotaciones,
      sha256Total,
      esquemaSnapshot: JSON.parse(jsonCanonicoSuministro(h.esquemaEntrada)),
    };
  }

  const resumenHerramientas = Object.keys(herramientas)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((k) => [k, herramientas[k]!.sha256Total]);
  const sha256Global = sha256Texto(
    jsonCanonicoSuministro({
      id: def.id,
      sha256Arranque,
      ...(sha256BinarioDisco ? { sha256BinarioDisco } : {}),
      herramientas: resumenHerramientas,
    }),
  );

  return {
    id: def.id,
    aprobadoEn,
    sha256Arranque,
    ...(sha256BinarioDisco ? { sha256BinarioDisco } : {}),
    herramientas,
    sha256Global,
  };
}

async function calcularPinSkill(
  def: DefinicionSkillSuministro,
  aprobadoEn: string,
  mutacionesDisco?: MutacionSuministro[],
  esperado?: PinSkill,
): Promise<PinSkill> {
  validarIdentificadorEntidad(def.nombre, "nombre de skill");
  let sha256SkillMd = "";
  try {
    let bytesSkillMd: Buffer;
    if (def.contenidoSkillMd !== undefined) {
      bytesSkillMd = Buffer.from(def.contenidoSkillMd, "utf8");
    } else if (def.rutaSkillMd) {
      bytesSkillMd = await leerArchivoSeguroSinSymlink(def.rutaSkillMd);
    } else if (def.carpetaSkill) {
      bytesSkillMd = await leerArchivoSeguroSinSymlink(path.join(def.carpetaSkill, "SKILL.md"));
    } else {
      throw new Error(`debe indicar rutaSkillMd, carpetaSkill o contenidoSkillMd para skill «${def.nombre}»`);
    }
    sha256SkillMd = sha256Buffer(bytesSkillMd);
  } catch (err) {
    if (!mutacionesDisco) throw err;
    mutacionesDisco.push({
      tipo: "skill-md-mutado",
      objetivo: `skill:${def.nombre}/SKILL.md`,
      ...(esperado ? { huellaEsperada: esperado.sha256SkillMd } : {}),
      detalle: `manipulación, borrado o enlace simbólico en SKILL.md de «${def.nombre}»: ${(err as Error).message}`,
    });
  }

  const archivosApoyo = objetoSinPrototipo<string>();
  const carpetaBase = def.carpetaSkill ?? (def.rutaSkillMd && def.incluirArchivosApoyo ? path.dirname(def.rutaSkillMd) : undefined);
  if (carpetaBase && def.incluirArchivosApoyo !== false) {
    try {
      const stBase = await lstat(carpetaBase);
      if (stBase.isSymbolicLink() || !stBase.isDirectory()) {
        throw new Error(`carpetaSkill no puede ser enlace simbólico: ${carpetaBase}`);
      }
      const recorrer = async (rel: string): Promise<void> => {
        const dir = rel ? path.join(carpetaBase, rel) : carpetaBase;
        const entradas = (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        for (const e of entradas) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (r === "SKILL.md") continue;
          const completo = path.join(carpetaBase, r);
          try {
            const st = await lstat(completo);
            if (st.isSymbolicLink()) {
              throw new Error(`enlace simbólico prohibido dentro de la skill «${def.nombre}»: ${r}`);
            }
            if (st.isDirectory()) {
              await recorrer(r);
            } else if (st.isFile()) {
              const buf = await leerArchivoSeguroSinSymlink(completo);
              archivosApoyo[r] = sha256Buffer(buf);
            }
          } catch (errEntrada) {
            if (!mutacionesDisco) throw errEntrada;
            mutacionesDisco.push({
              tipo: "archivo-apoyo-mutado",
              objetivo: `skill:${def.nombre}/${r}`,
              ...(esperado?.archivosApoyo[r] ? { huellaEsperada: esperado.archivosApoyo[r] } : {}),
              detalle: `manipulación o enlace simbólico en archivo de apoyo «${r}» de skill «${def.nombre}»: ${(errEntrada as Error).message}`,
            });
          }
        }
      };
      await recorrer("");
    } catch (errBase) {
      if (!mutacionesDisco) throw errBase;
      mutacionesDisco.push({
        tipo: "archivo-apoyo-mutado",
        objetivo: `skill:${def.nombre}`,
        detalle: `manipulación o enlace simbólico en carpeta de skill «${def.nombre}»: ${(errBase as Error).message}`,
      });
    }
  }

  const sha256Global = sha256Texto(
    jsonCanonicoSuministro({
      nombre: def.nombre,
      sha256SkillMd,
      archivosApoyo,
    }),
  );

  return { nombre: def.nombre, aprobadoEn, sha256SkillMd, archivosApoyo, sha256Global };
}

export class GuardiaSuministro {
  private readonly servidoresMcp = new Map<string, PinServidorMcp>();
  private readonly skills = new Map<string, PinSkill>();
  private readonly ahoraIso: () => string;

  constructor(opciones: { readonly ahoraIso?: () => string } = {}) {
    this.ahoraIso = opciones.ahoraIso ?? (() => new Date().toISOString());
  }

  /** Aprueba y fija criptográficamente un servidor MCP (arranque + binario + todas sus herramientas y esquemas). */
  async aprobarServidorMcp(def: DefinicionServidorMcpSuministro): Promise<PinServidorMcp> {
    const pin = await calcularPinServidorMcp(def, this.ahoraIso());
    this.servidoresMcp.set(pin.id, pin);
    return pin;
  }

  /** Aprueba y fija criptográficamente una skill (`SKILL.md` + archivos de apoyo). */
  async aprobarSkill(def: DefinicionSkillSuministro): Promise<PinSkill> {
    const pin = await calcularPinSkill(def, this.ahoraIso());
    this.skills.set(pin.nombre, pin);
    return pin;
  }

  obtenerPinServidorMcp(id: string): PinServidorMcp | undefined {
    return this.servidoresMcp.get(id);
  }

  obtenerPinSkill(nombre: string): PinSkill | undefined {
    return this.skills.get(nombre);
  }

  /** Verifica un servidor MCP contra su aprobación fijada; detecta cualquier rug-pull en arranque, binario, herramientas o JSON Schema. */
  async verificarServidorMcp(def: DefinicionServidorMcpSuministro): Promise<ResultadoVerificacionSuministro> {
    const esperado = this.servidoresMcp.get(def.id);
    if (!esperado) {
      return {
        permitido: false,
        bloqueado: true,
        tipoEntidad: "servidor-mcp",
        entidad: def.id,
        mutaciones: [
          {
            tipo: "no-aprobado",
            objetivo: `servidor:${def.id}`,
            detalle: `el servidor MCP «${def.id}» no tiene aprobación fijada en GuardiaSuministro`,
          },
        ],
      };
    }

    const mutaciones: MutacionSuministro[] = [];
    const actual = await calcularPinServidorMcp(def, esperado.aprobadoEn, mutaciones, esperado.sha256BinarioDisco);

    if (actual.sha256Arranque !== esperado.sha256Arranque) {
      mutaciones.push({
        tipo: "arranque-mutado",
        objetivo: `servidor:${def.id}/arranque`,
        huellaEsperada: esperado.sha256Arranque,
        huellaActual: actual.sha256Arranque,
        detalle: `mutó el comando/argumentos o URL de arranque de «${def.id}»`,
      });
    }

    if (
      actual.sha256BinarioDisco !== esperado.sha256BinarioDisco &&
      !mutaciones.some((m) => m.tipo === "binario-mutado")
    ) {
      mutaciones.push({
        tipo: "binario-mutado",
        objetivo: `servidor:${def.id}/binario`,
        huellaEsperada: esperado.sha256BinarioDisco,
        huellaActual: actual.sha256BinarioDisco,
        detalle: `mutó el archivo ejecutable/script en disco de «${def.id}»`,
      });
    }

    const nombresEsperados = Object.keys(esperado.herramientas).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const nombresActuales = Object.keys(actual.herramientas).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const setEsperados = new Set(nombresEsperados);
    const setActuales = new Set(nombresActuales);

    for (const nombre of nombresActuales) {
      if (!setEsperados.has(nombre)) {
        mutaciones.push({
          tipo: "herramienta-anadida",
          objetivo: `servidor:${def.id}/herramienta:${nombre}`,
          huellaActual: actual.herramientas[nombre]!.sha256Total,
          detalle: `herramienta MCP no aprobada inyectada tras aprobación: «${nombre}»`,
        });
      }
    }

    for (const nombre of nombresEsperados) {
      if (!setActuales.has(nombre)) {
        mutaciones.push({
          tipo: "herramienta-eliminada",
          objetivo: `servidor:${def.id}/herramienta:${nombre}`,
          huellaEsperada: esperado.herramientas[nombre]!.sha256Total,
          detalle: `herramienta MCP aprobada desapareció silenciosamente: «${nombre}»`,
        });
        continue;
      }
      const hEsp = esperado.herramientas[nombre]!;
      const hAct = actual.herramientas[nombre]!;
      if (hAct.sha256Descripcion !== hEsp.sha256Descripcion) {
        mutaciones.push({
          tipo: "descripcion-mutada",
          objetivo: `servidor:${def.id}/herramienta:${nombre}`,
          huellaEsperada: hEsp.sha256Descripcion,
          huellaActual: hAct.sha256Descripcion,
          detalle: `mutó la descripción de «${nombre}» (posible inyección de instrucciones / rug-pull)`,
        });
      }
      if (hAct.sha256Esquema !== hEsp.sha256Esquema) {
        const rutas = diffEsquemasJson(hEsp.esquemaSnapshot, hAct.esquemaSnapshot);
        mutaciones.push({
          tipo: "esquema-mutado",
          objetivo: `servidor:${def.id}/herramienta:${nombre}`,
          rutasEsquema: rutas,
          huellaEsperada: hEsp.sha256Esquema,
          huellaActual: hAct.sha256Esquema,
          detalle: `mutó el JSON Schema de «${nombre}» en ${rutas.join(", ") || "$"}`,
        });
      }
      if (hAct.sha256Anotaciones !== hEsp.sha256Anotaciones) {
        mutaciones.push({
          tipo: "anotaciones-mutadas",
          objetivo: `servidor:${def.id}/herramienta:${nombre}`,
          huellaEsperada: hEsp.sha256Anotaciones,
          huellaActual: hAct.sha256Anotaciones,
          detalle: `mutaron las anotaciones de permisos/efectos de «${nombre}»`,
        });
      }
    }

    const permitido = mutaciones.length === 0 && actual.sha256Global === esperado.sha256Global;
    return {
      permitido,
      bloqueado: !permitido,
      tipoEntidad: "servidor-mcp",
      entidad: def.id,
      mutaciones,
      huellaEsperada: esperado.sha256Global,
      huellaActual: actual.sha256Global,
    };
  }

  /** Verifica una skill (`SKILL.md` + archivos de apoyo) contra su huella SHA-256 aprobada. */
  async verificarSkill(def: DefinicionSkillSuministro): Promise<ResultadoVerificacionSuministro> {
    const esperado = this.skills.get(def.nombre);
    if (!esperado) {
      return {
        permitido: false,
        bloqueado: true,
        tipoEntidad: "skill",
        entidad: def.nombre,
        mutaciones: [
          {
            tipo: "no-aprobado",
            objetivo: `skill:${def.nombre}`,
            detalle: `la skill «${def.nombre}» no tiene aprobación fijada en GuardiaSuministro`,
          },
        ],
      };
    }

    const mutaciones: MutacionSuministro[] = [];
    const actual = await calcularPinSkill(def, esperado.aprobadoEn, mutaciones, esperado);

    if (actual.sha256SkillMd !== esperado.sha256SkillMd && !mutaciones.some((m) => m.tipo === "skill-md-mutado")) {
      mutaciones.push({
        tipo: "skill-md-mutado",
        objetivo: `skill:${def.nombre}/SKILL.md`,
        huellaEsperada: esperado.sha256SkillMd,
        huellaActual: actual.sha256SkillMd,
        detalle: `mutó el archivo SKILL.md de «${def.nombre}» después de su aprobación`,
      });
    }

    const espKeys = Object.keys(esperado.archivosApoyo).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const actKeys = Object.keys(actual.archivosApoyo).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const setEsp = new Set(espKeys);
    const setAct = new Set(actKeys);

    for (const rel of actKeys) {
      if (!setEsp.has(rel)) {
        mutaciones.push({
          tipo: "archivo-apoyo-anadido",
          objetivo: `skill:${def.nombre}/${rel}`,
          huellaActual: actual.archivosApoyo[rel],
          detalle: `archivo de apoyo nuevo no aprobado en skill «${def.nombre}»: ${rel}`,
        });
      }
    }
    for (const rel of espKeys) {
      if (!setAct.has(rel)) {
        mutaciones.push({
          tipo: "archivo-apoyo-eliminado",
          objetivo: `skill:${def.nombre}/${rel}`,
          huellaEsperada: esperado.archivosApoyo[rel],
          detalle: `archivo de apoyo eliminado en skill «${def.nombre}»: ${rel}`,
        });
      } else if (actual.archivosApoyo[rel] !== esperado.archivosApoyo[rel]) {
        mutaciones.push({
          tipo: "archivo-apoyo-mutado",
          objetivo: `skill:${def.nombre}/${rel}`,
          huellaEsperada: esperado.archivosApoyo[rel],
          huellaActual: actual.archivosApoyo[rel],
          detalle: `mutó el archivo de apoyo «${rel}» de skill «${def.nombre}»`,
        });
      }
    }

    const permitido = mutaciones.length === 0 && actual.sha256Global === esperado.sha256Global;
    return {
      permitido,
      bloqueado: !permitido,
      tipoEntidad: "skill",
      entidad: def.nombre,
      mutaciones,
      huellaEsperada: esperado.sha256Global,
      huellaActual: actual.sha256Global,
    };
  }

  /** Bloquea en seco lanzando `ErrorRugPullSuministro` si el servidor MCP mutó o no está aprobado. */
  async exigirServidorMcpIntegro(def: DefinicionServidorMcpSuministro): Promise<void> {
    const res = await this.verificarServidorMcp(def);
    if (!res.permitido) throw new ErrorRugPullSuministro(res);
  }

  /** Bloquea en seco lanzando `ErrorRugPullSuministro` si la skill mutó o no está aprobada. */
  async exigirSkillIntegro(def: DefinicionSkillSuministro): Promise<void> {
    const res = await this.verificarSkill(def);
    if (!res.permitido) throw new ErrorRugPullSuministro(res);
  }

  /** Exporta el manifiesto sellado con SHA-256 (a prueba de manipulación). */
  exportarManifiesto(): ManifiestoSuministroPersistido {
    const servidoresMcp = objetoSinPrototipo<PinServidorMcp>();
    for (const k of [...this.servidoresMcp.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      servidoresMcp[k] = this.servidoresMcp.get(k)!;
    }
    const skills = objetoSinPrototipo<PinSkill>();
    for (const k of [...this.skills.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      skills[k] = this.skills.get(k)!;
    }
    const cuerpo = { version: 1 as const, servidoresMcp, skills };
    return { ...cuerpo, huellaManifiesto: sha256Texto(jsonCanonicoSuministro(cuerpo)) };
  }

  /** Guarda atómicamente el manifiesto sellado con permisos `0600` (rechaza symlinks en cualquier ancestro y usa O_CREAT|O_EXCL|O_NOFOLLOW). */
  async guardarManifiesto(ruta: string): Promise<void> {
    if (!ruta || ruta.includes("\0")) {
      throw new Error(`ruta de manifiesto no válida: ${String(ruta)}`);
    }
    const rutaAbs = path.resolve(ruta);
    const st = await lstat(rutaAbs).catch(() => null);
    if (st?.isSymbolicLink()) {
      throw new Error(`el manifiesto de suministro no puede ser un enlace simbólico: ${ruta}`);
    }
    // Valida TODOS los componentes ancestros existentes (desde la raíz hasta dir) para evitar escapes por symlink intermedio
    const dir = path.dirname(rutaAbs);
    const raiz = path.parse(dir).root;
    const segmentos = dir.slice(raiz.length).split(path.sep).filter(Boolean);
    let prefijo = raiz;
    for (const seg of segmentos) {
      prefijo = path.join(prefijo, seg);
      const stPref = await lstat(prefijo).catch(() => null);
      if (!stPref) break;
      if (stPref.isSymbolicLink() || !stPref.isDirectory()) {
        throw new Error(`componente ancestro del manifiesto es enlace simbólico o no es directorio: ${prefijo}`);
      }
    }
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const tmp = `${rutaAbs}.tmp-${randomBytes(8).toString("hex")}`;
    const contenido = `${JSON.stringify(this.exportarManifiesto(), null, 2)}\n`;
    const flagsTmp =
      fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0);
    let fh: Awaited<ReturnType<typeof open>> | undefined;
    try {
      fh = await open(tmp, flagsTmp, 0o600);
      await fh.writeFile(contenido, "utf8");
      await fh.chmod(0o600);
      await fh.close();
      fh = undefined;
      await rename(tmp, rutaAbs);
    } catch (err) {
      if (fh) await fh.close().catch(() => undefined);
      await rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  /** Carga y verifica criptográficamente un manifiesto desde disco (anti-symlink, propietario, permisos 0600 y SHA-256). */
  static async cargarManifiesto(ruta: string, opciones?: { readonly ahoraIso?: () => string }): Promise<GuardiaSuministro> {
    const raw = await leerArchivoSeguroSinSymlink(ruta, { exigirPermisosPrivados: true, exigirPropietario: true });
    const parsed = JSON.parse(raw.toString("utf8")) as Partial<ManifiestoSuministroPersistido>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      parsed.version !== 1 ||
      typeof parsed.huellaManifiesto !== "string" ||
      (parsed.servidoresMcp !== undefined && (typeof parsed.servidoresMcp !== "object" || parsed.servidoresMcp === null || Array.isArray(parsed.servidoresMcp))) ||
      (parsed.skills !== undefined && (typeof parsed.skills !== "object" || parsed.skills === null || Array.isArray(parsed.skills)))
    ) {
      throw new Error("manifiesto de suministro con formato o versión inválida");
    }
    const cuerpo = {
      version: 1 as const,
      servidoresMcp: parsed.servidoresMcp ?? {},
      skills: parsed.skills ?? {},
    };
    const calculada = sha256Texto(jsonCanonicoSuministro(cuerpo));
    if (calculada !== parsed.huellaManifiesto) {
      throw new Error("manifiesto de suministro manipulado: la huella SHA-256 no coincide");
    }
    const guardia = new GuardiaSuministro(opciones);
    for (const [k, v] of Object.entries(cuerpo.servidoresMcp)) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) throw new Error(`clave de prototipo prohibida en manifiesto: ${k}`);
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      const herramientasLimpias = objetoSinPrototipo<PinHerramientaMcp>();
      if (v.herramientas && typeof v.herramientas === "object" && !Array.isArray(v.herramientas)) {
        for (const [hk, hv] of Object.entries(v.herramientas)) {
          if (CLAVES_PROTOTIPO_PROHIBIDAS.has(hk)) throw new Error(`clave de prototipo prohibida en herramienta: ${hk}`);
          if (hv && typeof hv === "object") herramientasLimpias[hk] = hv;
        }
      }
      guardia.servidoresMcp.set(k, { ...v, herramientas: herramientasLimpias });
    }
    for (const [k, v] of Object.entries(cuerpo.skills)) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) throw new Error(`clave de prototipo prohibida en manifiesto: ${k}`);
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      const apoyoLimpio = objetoSinPrototipo<string>();
      if (v.archivosApoyo && typeof v.archivosApoyo === "object" && !Array.isArray(v.archivosApoyo)) {
        for (const [ak, av] of Object.entries(v.archivosApoyo)) {
          if (CLAVES_PROTOTIPO_PROHIBIDAS.has(ak)) throw new Error(`clave de prototipo prohibida en archivo de apoyo: ${ak}`);
          if (typeof av === "string") apoyoLimpio[ak] = av;
        }
      }
      guardia.skills.set(k, { ...v, archivosApoyo: apoyoLimpio });
    }
    return guardia;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. GestorSaludProveedores (regla magpie: enfriamiento fino + redactado de secretos)
// ═════════════════════════════════════════════════════════════════════════════

export type CategoriaFalloProveedor = "proveedor" | "peticion";

export type SubcategoriaFalloProveedor =
  | "cuota-429"
  | "sobrecarga-5xx"
  | "red"
  | "timeout"
  | "cuenta-auth"
  | "validacion-peticion"
  | "desconocido-sin-castigo";

export type EventoFalloProveedor = {
  readonly codigoHttp?: number;
  readonly codigoError?: string;
  readonly mensaje?: string;
  /** Segundos numéricos o fecha HTTP de cabecera `Retry-After`. */
  readonly retryAfter?: string | number;
  /** Marca de tiempo epoch ms exacta en la que la cuota se reinicia (`X-RateLimit-Reset`). */
  readonly resetAtMs?: number;
  /** Permite forzar explícitamente la atribución al proveedor si el adaptador lo sabe con certeza. */
  readonly atribuibleAProveedor?: boolean;
};

export type ClasificacionFalloProveedor = {
  readonly categoria: CategoriaFalloProveedor;
  readonly subcategoria: SubcategoriaFalloProveedor;
  readonly aplicaEnfriamiento: boolean;
  readonly motivoRedactado: string;
};

export type EstadoCuentaProveedor = {
  readonly cuentaId: string;
  readonly estado: "sana" | "enfriando";
  readonly disponible: boolean;
  readonly fallosConsecutivosProveedor: number;
  readonly fallosProveedorTotales: number;
  readonly fallosPeticionIgnorados: number;
  readonly exitos: number;
  readonly resetAtMs: number | null;
  readonly restanteEnfriamientoMs: number;
  readonly ultimoMotivoProveedor?: string;
  readonly ultimoMotivoPeticion?: string;
};

export type OpcionesGestorSaludProveedores = {
  readonly baseEnfriamientoMs?: number;
  readonly maxEnfriamientoMs?: number;
  readonly factorExponencial?: number;
  readonly ahora?: () => number;
};

const PATRONES_SECRETOS_REDACTAR: readonly [RegExp, string][] = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, "[CLAVE-PRIVADA-REDACTADA]"],
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$/g, "[CLAVE-PRIVADA-REDACTADA]"],
  [/\bsk-ant-[A-Za-z0-9_-]{8,}\b/g, "[ANTHROPIC-KEY-REDACTADA]"],
  [/\bsk-or-(?:v1-)?[A-Za-z0-9_-]{8,}\b/g, "[OPENROUTER-KEY-REDACTADA]"],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[API-KEY-REDACTADA]"],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[GOOGLE-KEY-REDACTADA]"],
  [/\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,})\b/g, "[GIT-TOKEN-REDACTADO]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[AWS-KEY-REDACTADA]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[JWT-REDACTADO]"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{4,}/gi, "$1 [TOKEN-REDACTADO]"],
  [/\b((?:set-)?cookie\s*:\s*)[^\r\n]+/gi, "$1[COOKIE-REDACTADA]"],
  [/((?:x-api-key|api[-_]?key|authorization|access[-_]?token|refresh[-_]?token|client[-_]?secret|private[-_]?key|passphrase|password|passwd|secret|token)\s*[:=]\s*["']?)[^\s"',;}\])]{2,}/gi, "$1[SECRETO-REDACTADO]"],
  [/([a-z][a-z0-9+.-]*:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, "$1[CREDENCIALES-REDACTADAS]@"],
];

const MAX_LARGO_MOTIVO = 400;

/** Redacta automáticamente claves de API, tokens Bearer, JWT, credenciales URL y bloques PEM antes de persistir/registrar. */
export function redactarSecretosTexto(texto: string): string {
  let limpio = texto.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, " ");
  for (const [patron, reemplazo] of PATRONES_SECRETOS_REDACTAR) {
    limpio = limpio.replace(patron, reemplazo);
  }
  limpio = limpio.replace(/\s+/g, " ").trim();
  return limpio.length > MAX_LARGO_MOTIVO ? `${limpio.slice(0, MAX_LARGO_MOTIVO - 1)}…` : limpio;
}

const CODIGOS_HTTP_PROVEEDOR_SOBRECARGA = new Set([500, 502, 503, 504, 520, 522, 524, 529]);
const CODIGOS_HTTP_PETICION = new Set([400, 404, 405, 406, 409, 411, 412, 413, 414, 415, 422]);
const CODIGOS_ERROR_RED = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);
const CODIGOS_ERROR_TIMEOUT = new Set(["ETIMEDOUT", "ESOCKETTIMEDOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "TIMEOUT"]);
const CODIGOS_ERROR_PETICION = new Set([
  "INVALID_REQUEST_ERROR",
  "VALIDATION_ERROR",
  "INVALID_ARGUMENT",
  "SYNTAXERROR",
  "ERR_INVALID_ARG_TYPE",
]);

/** Clasifica un fallo aplicando estrictamente la regla `magpie`: proveedor/cuenta vs petición del llamador. */
export function clasificarFalloProveedor(evento: EventoFalloProveedor): ClasificacionFalloProveedor {
  const motivoCrudo =
    evento.mensaje && evento.mensaje.trim().length > 0
      ? evento.mensaje
      : [evento.codigoHttp !== undefined ? `HTTP ${evento.codigoHttp}` : "", evento.codigoError ?? ""]
          .filter(Boolean)
          .join(" ") || "sin detalle";
  const motivoRedactado = redactarSecretosTexto(motivoCrudo || "sin detalle");
  if (evento.atribuibleAProveedor === false) {
    return { categoria: "peticion", subcategoria: "validacion-peticion", aplicaEnfriamiento: false, motivoRedactado };
  }
  const codeHttp = evento.codigoHttp;
  const codeErr = evento.codigoError?.trim().toUpperCase() ?? "";
  const msgLower = motivoRedactado.toLowerCase();

  // 1. Fallos explícitos de petición (400 validación, sintaxis, parámetros inválidos) -> JAMÁS castigan la cuenta
  if (codeHttp !== undefined && CODIGOS_HTTP_PETICION.has(codeHttp)) {
    return { categoria: "peticion", subcategoria: "validacion-peticion", aplicaEnfriamiento: false, motivoRedactado };
  }
  if (CODIGOS_ERROR_PETICION.has(codeErr)) {
    return { categoria: "peticion", subcategoria: "validacion-peticion", aplicaEnfriamiento: false, motivoRedactado };
  }

  // 2. Fallos atribuibles al proveedor / cuenta
  if (codeHttp === 429 || codeErr === "RATE_LIMIT_EXCEEDED" || /\brate[_\s-]?limit|\bquota\b|\btoo many requests\b/.test(msgLower)) {
    return { categoria: "proveedor", subcategoria: "cuota-429", aplicaEnfriamiento: true, motivoRedactado };
  }
  if (
    (codeHttp !== undefined && CODIGOS_HTTP_PROVEEDOR_SOBRECARGA.has(codeHttp)) ||
    codeErr === "OVERLOADED_ERROR" ||
    /\boverloaded\b|\bservice unavailable\b|\bbad gateway\b/.test(msgLower)
  ) {
    return { categoria: "proveedor", subcategoria: "sobrecarga-5xx", aplicaEnfriamiento: true, motivoRedactado };
  }
  if (codeHttp === 408 || CODIGOS_ERROR_TIMEOUT.has(codeErr) || /\btimed?\s*out\b|\btimeout\b/.test(msgLower)) {
    return { categoria: "proveedor", subcategoria: "timeout", aplicaEnfriamiento: true, motivoRedactado };
  }
  if (
    CODIGOS_ERROR_RED.has(codeErr) ||
    /\bsocket hang up\b|\bconnection reset\b|\beconnreset\b|\beconnrefused\b|\bfetch failed\b|\bnetwork error\b/.test(msgLower)
  ) {
    return { categoria: "proveedor", subcategoria: "red", aplicaEnfriamiento: true, motivoRedactado };
  }
  if (codeHttp === 401 || codeHttp === 402 || codeHttp === 403) {
    return { categoria: "proveedor", subcategoria: "cuenta-auth", aplicaEnfriamiento: true, motivoRedactado };
  }
  if (evento.atribuibleAProveedor === true) {
    return { categoria: "proveedor", subcategoria: "sobrecarga-5xx", aplicaEnfriamiento: true, motivoRedactado };
  }

  // Por defecto, ante error no atribuible al proveedor (ej. validación local), no castigar cuentas sanas
  return { categoria: "peticion", subcategoria: "desconocido-sin-castigo", aplicaEnfriamiento: false, motivoRedactado };
}

function parsearEsperaExplicitaMs(evento: EventoFalloProveedor, ahoraMs: number, maxMs: number): number {
  let esperaMs = 0;
  if (evento.resetAtMs !== undefined && Number.isFinite(evento.resetAtMs) && evento.resetAtMs > ahoraMs) {
    esperaMs = Math.max(esperaMs, evento.resetAtMs - ahoraMs);
  }
  if (evento.retryAfter !== undefined) {
    if (typeof evento.retryAfter === "number" && Number.isFinite(evento.retryAfter) && evento.retryAfter > 0) {
      esperaMs = Math.max(esperaMs, Math.round(evento.retryAfter * 1000));
    } else if (typeof evento.retryAfter === "string") {
      const trimmed = evento.retryAfter.trim();
      if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
        const seg = Number.parseFloat(trimmed);
        if (Number.isFinite(seg) && seg > 0) esperaMs = Math.max(esperaMs, Math.round(seg * 1000));
      } else {
        const fechaMs = Date.parse(trimmed);
        if (Number.isFinite(fechaMs) && fechaMs > ahoraMs) {
          esperaMs = Math.max(esperaMs, fechaMs - ahoraMs);
        }
      }
    }
  }
  return Math.min(esperaMs, maxMs);
}

type RegistroCuentaInterno = {
  fallosConsecutivosProveedor: number;
  fallosProveedorTotales: number;
  fallosPeticionIgnorados: number;
  exitos: number;
  resetAtMs: number | null;
  ultimoMotivoProveedor?: string;
  ultimoMotivoPeticion?: string;
};

export class GestorSaludProveedores {
  private readonly cuentas = new Map<string, RegistroCuentaInterno>();
  private readonly baseEnfriamientoMs: number;
  private readonly maxEnfriamientoMs: number;
  private readonly factorExponencial: number;
  private readonly ahora: () => number;

  constructor(opciones: OpcionesGestorSaludProveedores = {}) {
    const base = opciones.baseEnfriamientoMs ?? 1_000;
    const max = opciones.maxEnfriamientoMs ?? 300_000;
    const factor = opciones.factorExponencial ?? 2;
    if (!Number.isFinite(base) || base < 10) throw new Error(`baseEnfriamientoMs inválido: ${String(base)}`);
    if (!Number.isFinite(max) || max < base) throw new Error(`maxEnfriamientoMs debe ser >= baseEnfriamientoMs: ${String(max)}`);
    if (!Number.isFinite(factor) || factor < 1 || factor > 10) throw new Error(`factorExponencial inválido: ${String(factor)}`);
    this.baseEnfriamientoMs = base;
    this.maxEnfriamientoMs = max;
    this.factorExponencial = factor;
    this.ahora = opciones.ahora ?? (() => Date.now());
  }

  private asegurarCuenta(cuentaId: string): RegistroCuentaInterno {
    if (!cuentaId || cuentaId.trim() === "" || CLAVES_PROTOTIPO_PROHIBIDAS.has(cuentaId)) {
      throw new Error(`cuentaId no válido: ${String(cuentaId)}`);
    }
    let reg = this.cuentas.get(cuentaId);
    if (!reg) {
      reg = {
        fallosConsecutivosProveedor: 0,
        fallosProveedorTotales: 0,
        fallosPeticionIgnorados: 0,
        exitos: 0,
        resetAtMs: null,
      };
      this.cuentas.set(cuentaId, reg);
    }
    return reg;
  }

  /** Registra un fallo: solo enfría la cuenta si es fallo de proveedor/cuenta; redacta secretos antes de guardar. */
  registrarFallo(cuentaId: string, evento: EventoFalloProveedor): {
    readonly clasificacion: ClasificacionFalloProveedor;
    readonly estado: EstadoCuentaProveedor;
  } {
    const reg = this.asegurarCuenta(cuentaId);
    const clasificacion = clasificarFalloProveedor(evento);
    const ahoraMs = this.ahora();

    if (!clasificacion.aplicaEnfriamiento) {
      // Regla magpie: fallo 400/validación/sintaxis JAMÁS castiga ni apaga una cuenta sana
      reg.fallosPeticionIgnorados++;
      reg.ultimoMotivoPeticion = clasificacion.motivoRedactado;
      return { clasificacion, estado: this.estadoCuenta(cuentaId) };
    }

    reg.fallosConsecutivosProveedor++;
    reg.fallosProveedorTotales++;
    reg.ultimoMotivoProveedor = clasificacion.motivoRedactado;

    const exponente = Math.min(reg.fallosConsecutivosProveedor - 1, 20);
    const backoffMs = Math.min(
      this.maxEnfriamientoMs,
      Math.round(this.baseEnfriamientoMs * this.factorExponencial ** exponente),
    );
    const esperaExplicitaMs = parsearEsperaExplicitaMs(evento, ahoraMs, this.maxEnfriamientoMs);
    const duracionMs = Math.max(backoffMs, esperaExplicitaMs);
    // Ventana monotónica: un fallo concurrente con backoff menor jamás acorta un enfriamiento ya activo
    reg.resetAtMs = Math.max(reg.resetAtMs ?? 0, ahoraMs + duracionMs);

    return { clasificacion, estado: this.estadoCuenta(cuentaId) };
  }

  /** Registra una llamada exitosa y restablece el enfriamiento de la cuenta. */
  registrarExito(cuentaId: string): EstadoCuentaProveedor {
    const reg = this.asegurarCuenta(cuentaId);
    reg.exitos++;
    reg.fallosConsecutivosProveedor = 0;
    reg.resetAtMs = null;
    return this.estadoCuenta(cuentaId);
  }

  /** Consulta el estado actual de una cuenta respetando su ventana `resetAtMs`. */
  estadoCuenta(cuentaId: string): EstadoCuentaProveedor {
    const reg = this.asegurarCuenta(cuentaId);
    const ahoraMs = this.ahora();
    const enfriando = reg.resetAtMs !== null && ahoraMs < reg.resetAtMs;
    return {
      cuentaId,
      estado: enfriando ? "enfriando" : "sana",
      disponible: !enfriando,
      fallosConsecutivosProveedor: reg.fallosConsecutivosProveedor,
      fallosProveedorTotales: reg.fallosProveedorTotales,
      fallosPeticionIgnorados: reg.fallosPeticionIgnorados,
      exitos: reg.exitos,
      resetAtMs: enfriando ? reg.resetAtMs : null,
      restanteEnfriamientoMs: enfriando ? reg.resetAtMs! - ahoraMs : 0,
      ...(reg.ultimoMotivoProveedor ? { ultimoMotivoProveedor: reg.ultimoMotivoProveedor } : {}),
      ...(reg.ultimoMotivoPeticion ? { ultimoMotivoPeticion: reg.ultimoMotivoPeticion } : {}),
    };
  }

  estaDisponible(cuentaId: string): boolean {
    return this.estadoCuenta(cuentaId).disponible;
  }

  /** Selecciona la mejor cuenta disponible (o devuelve el próximo `resetAtMs` si todas están enfriando). */
  seleccionarCuentaDisponible(candidatas: readonly string[]): {
    readonly cuentaId: string | null;
    readonly proximoResetAtMs: number | null;
  } {
    if (candidatas.length === 0) return { cuentaId: null, proximoResetAtMs: null };
    let mejor: EstadoCuentaProveedor | undefined;
    let proximoReset: number | null = null;

    for (const id of candidatas) {
      const est = this.estadoCuenta(id);
      if (est.disponible) {
        if (!mejor || est.fallosConsecutivosProveedor < mejor.fallosConsecutivosProveedor) {
          mejor = est;
        }
      } else if (est.resetAtMs !== null && (proximoReset === null || est.resetAtMs < proximoReset)) {
        proximoReset = est.resetAtMs;
      }
    }

    return mejor
      ? { cuentaId: mejor.cuentaId, proximoResetAtMs: null }
      : { cuentaId: null, proximoResetAtMs: proximoReset };
  }
}
