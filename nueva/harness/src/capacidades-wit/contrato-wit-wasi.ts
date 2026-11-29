// Generador, Parser Estricto y Auditor de Contratos WASI Component Model (`WIT`) sin Autoridad Ambiental
// (Invenciones I05 + I10 — Clean-Room WASI 0.2/0.3 + `WIT` + fijación SHA-256 en `GuardiaSuministro`):
// - Genera definiciones `WIT` canónicas conteniendo ÚNICAMENTE los imports respaldados por `CapacidadObjeto` activas.
// - Parsea y audita contratos `WIT` y manifiestos `.wasm` en modo default-deny:
//   * Rechaza imports WASI de autoridad ambiental (`wasi:sockets/*`, `wasi:cli/environment`, `wasi:filesystem/preopens`,
//     `wasi:filesystem/types`, `wasi:http/outgoing-handler`, `wasi:http/incoming-handler`, `wasi:cli/exit`, etc.).
//   * Bloquea contrabando de capacidades mediante `include <world>;`, comentarios sin cerrar o múltiples worlds.
//   * Exige correspondencia exacta entre imports del binario `.wasm`, imports del contrato `.wit` y capacidades Ed25519 vigentes.
//   * Verifica presupuesto de tamaño (<= 512 KiB en perfil ligero), cabecera mágica WASM y fija hash SHA-256 en `GuardiaSuministro`.
import { createHash, timingSafeEqual } from "node:crypto";
import { jsonCanonico } from "../dirigir/recibo.js";
import type { GuardiaSuministro, ResultadoVerificacionSuministro } from "../remoto/guardia-suministro.js";
import {
  contieneClavesPrototipoOSimbolos,
  type CapacidadObjeto,
  type MotorCapacidadesObjeto,
  type TipoRecursoCapacidad,
} from "./motor-capacidades.js";

export const LIMITE_BYTES_WASM_LIGERO = 512 * 1024; // 512 KiB perfil ligero
export const LIMITE_BYTES_WASM_ESTANDAR_TECHO = 4 * 1024 * 1024; // 4 MiB techo duro
export const MAX_BYTES_TEXTO_WIT = 128 * 1024;

const RE_IDENT_WIT = /^[a-z][a-z0-9-]{1,40}$/;
const RE_SEMVER_WIT = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const RE_ID_COMPONENTE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,80}$/;

/** Mapa canónico de cada recurso de `CapacidadObjeto` a su único import WIT seguro (0 autoridad ambiental). */
export const IMPORT_WIT_POR_RECURSO: Readonly<Record<TipoRecursoCapacidad, string>> = {
  "fs-lectura": "esme:capacidad/fs-lectura@0.2.0",
  "fs-escritura-copia": "esme:capacidad/fs-copia@0.2.0",
  "http-dominio": "esme:capacidad/http-acotado@0.2.0",
  "memoria-namespace": "esme:capacidad/memoria-acotada@0.2.0",
  "reloj-monotono": "wasi:clocks/monotonic-clock@0.2.0",
};

export const RECURSO_POR_IMPORT_WIT: Readonly<Record<string, TipoRecursoCapacidad>> = {
  "esme:capacidad/fs-lectura@0.2.0": "fs-lectura",
  "esme:capacidad/fs-copia@0.2.0": "fs-escritura-copia",
  "esme:capacidad/http-acotado@0.2.0": "http-dominio",
  "esme:capacidad/memoria-acotada@0.2.0": "memoria-namespace",
  "wasi:clocks/monotonic-clock@0.2.0": "reloj-monotono",
};

const IMPORTS_WIT_PERMITIDOS = new Set<string>(Object.values(IMPORT_WIT_POR_RECURSO));

/** Prefijos/interfaces WASI y módulos host ambientales explícitamente prohibidos por conceder autoridad ambiental o escape de sandbox. */
export const PATRONES_IMPORTS_WASI_PROHIBIDOS: readonly { readonly codigo: string; readonly re: RegExp; readonly motivo: string }[] = [
  {
    codigo: "wasi-sockets-arbitrarios",
    re: /^wasi:sockets\//i,
    motivo: "acceso crudo a sockets/DNS (`wasi:sockets/*`) prohibido (evita SSRF y exfiltración)",
  },
  {
    codigo: "wasi-cli-environment",
    re: /^wasi:cli\//i,
    motivo: "lectura global de variables de entorno o control de proceso (`wasi:cli/*`) prohibida",
  },
  {
    codigo: "wasi-filesystem-preopens",
    re: /^wasi:filesystem\//i,
    motivo: "preopens globales de filesystem (`wasi:filesystem/*`) prohibidos (usar `esme:capacidad/fs-*`)",
  },
  {
    codigo: "wasi-http-sin-acotar",
    re: /^wasi:http\//i,
    motivo: "HTTP WASI sin acotar (`wasi:http/*`) prohibido (usar `esme:capacidad/http-acotado@0.2.0`)",
  },
  {
    codigo: "wasi-wall-clock-o-random-inseguro",
    re: /^wasi:(?:clocks\/wall-clock|random\/insecure)/i,
    motivo: "reloj de pared o semilla insegura prohibidos por defecto",
  },
  {
    codigo: "wasi-host-ambiental-prohibido",
    re: /^(?:wasi_snapshot_preview1|wasi_unstable|env|proc_exit|environ_get|environ_sizes_get|fd_prestat_get|fd_prestat_dir_name|path_open|sock_open|sock_accept|sock_recv|sock_send)(?:\/|:|$)/i,
    motivo: "import de host ambiental / WASI preview1 (`env`, `proc_exit`, `wasi_snapshot_preview1`) prohibido",
  },
];

export interface ContratoWitGenerado {
  readonly packageId: string;
  readonly world: string;
  readonly importsAutorizados: readonly string[];
  readonly capacidadesIds: readonly string[];
  readonly wit: string;
  readonly sha256Wit: string;
}

export interface ContratoWitParseado {
  readonly valido: boolean;
  readonly packageId?: string;
  readonly world?: string;
  readonly imports: readonly string[];
  readonly exports: readonly string[];
  readonly errores: readonly string[];
}

export interface ManifiestoComponenteWasi {
  readonly id: string;
  readonly version: string;
  readonly perfil?: "ligero" | "estandar";
  readonly limiteBytesPersonalizado?: number;
  readonly wit: string;
  readonly tamanoBytesDeclarado: number;
  readonly bytesWasm?: Uint8Array;
  readonly sha256WasmDeclarado?: string;
  readonly capacidadesDeclaradas: readonly CapacidadObjeto[];
  readonly importsBinarioDeclarados?: readonly string[];
}

export interface HallazgoAuditoriaWasi {
  readonly codigo: string;
  readonly severidad: "critica" | "alta";
  readonly detalle: string;
}

export interface ResultadoAuditoriaComponenteWasi {
  readonly aprobado: boolean;
  readonly componenteId: string;
  readonly perfil: "ligero" | "estandar";
  readonly limiteBytesAplicado: number;
  readonly tamanoBytesEfectivo: number;
  readonly importsDetectados: readonly string[];
  readonly hallazgos: readonly HallazgoAuditoriaWasi[];
  readonly sha256Manifiesto: string;
  readonly sha256Wasm?: string;
  readonly pinGuardiaSha256?: string;
  readonly resultadoGuardia?: ResultadoVerificacionSuministro;
}

const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function sha256Texto(s: string): string {
  return createHash("sha256").update(s, "utf-8").digest("hex");
}

function sha256Bytes(b: Uint8Array): string {
  return createHash("sha256").update(b).digest("hex");
}

/** Verifica cabecera mágica binaria WebAssembly (`\0asm`, versión Core 0x01 o Component Model 0x0d). */
export function tieneCabeceraMagicaWasmValida(bytes: Uint8Array): { readonly valida: boolean; readonly formato?: "component" | "core" } {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 8) return { valida: false };
  if (bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    return { valida: false };
  }
  // Component Model: 0x0d 0x00 0x01 0x00
  if (bytes[4] === 0x0d && bytes[5] === 0x00 && bytes[6] === 0x01 && bytes[7] === 0x00) {
    return { valida: true, formato: "component" };
  }
  // Core WASM module: 0x01 0x00 0x00 0x00
  if (bytes[4] === 0x01 && bytes[5] === 0x00 && bytes[6] === 0x00 && bytes[7] === 0x00) {
    return { valida: true, formato: "core" };
  }
  return { valida: false };
}

function leerLeb128U32(bytes: Uint8Array, offset: number, fin: number): { readonly valor: number; readonly siguiente: number } | null {
  let valor = 0;
  let shift = 0;
  let pos = offset;
  for (let i = 0; i < 5; i++) {
    if (pos >= fin) return null;
    const b = bytes[pos++]!;
    valor |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return { valor: valor >>> 0, siguiente: pos };
    }
    shift += 7;
  }
  return null;
}

function leerCadenaWasmUtf8(
  bytes: Uint8Array,
  offset: number,
  fin: number,
): { readonly texto: string; readonly siguiente: number } | null {
  const lenRes = leerLeb128U32(bytes, offset, fin);
  if (!lenRes || lenRes.valor > 512 || lenRes.siguiente + lenRes.valor > fin) return null;
  const texto = Buffer.from(bytes.buffer, bytes.byteOffset + lenRes.siguiente, lenRes.valor).toString("utf-8");
  return { texto, siguiente: lenRes.siguiente + lenRes.valor };
}

function saltarLimitesWasm(bytes: Uint8Array, offset: number, fin: number): number | null {
  if (offset >= fin) return null;
  const flags = bytes[offset]!;
  const minRes = leerLeb128U32(bytes, offset + 1, fin);
  if (!minRes) return null;
  if ((flags & 0x01) !== 0) {
    const maxRes = leerLeb128U32(bytes, minRes.siguiente, fin);
    if (!maxRes) return null;
    return maxRes.siguiente;
  }
  return minRes.siguiente;
}

function parsearSeccionesImportCoreWasm(bytes: Uint8Array, inicio: number, fin: number, out: Set<string>): void {
  if (fin - inicio < 8) return;
  if (
    bytes[inicio] !== 0x00 ||
    bytes[inicio + 1] !== 0x61 ||
    bytes[inicio + 2] !== 0x73 ||
    bytes[inicio + 3] !== 0x6d ||
    bytes[inicio + 4] !== 0x01 ||
    bytes[inicio + 5] !== 0x00 ||
    bytes[inicio + 6] !== 0x00 ||
    bytes[inicio + 7] !== 0x00
  ) {
    return;
  }
  let pos = inicio + 8;
  for (let secIter = 0; secIter < 256 && pos < fin; secIter++) {
    const secId = bytes[pos++]!;
    const lenRes = leerLeb128U32(bytes, pos, fin);
    if (!lenRes) break;
    const secInicio = lenRes.siguiente;
    const secFin = secInicio + lenRes.valor;
    if (secFin > fin) break;

    if (secId === 2) {
      const cntRes = leerLeb128U32(bytes, secInicio, secFin);
      if (cntRes && cntRes.valor <= 1024) {
        let p = cntRes.siguiente;
        for (let idx = 0; idx < cntRes.valor && p < secFin; idx++) {
          const modRes = leerCadenaWasmUtf8(bytes, p, secFin);
          if (!modRes) break;
          const fieldRes = leerCadenaWasmUtf8(bytes, modRes.siguiente, secFin);
          if (!fieldRes) break;
          p = fieldRes.siguiente;
          const mod = modRes.texto.trim();
          const field = fieldRes.texto.trim();
          if (mod) out.add(mod);
          if (
            field &&
            /^(?:proc_exit|environ_get|environ_sizes_get|fd_prestat_get|fd_prestat_dir_name|path_open|sock_open|sock_accept|sock_recv|sock_send)$/i.test(
              field,
            )
          ) {
            out.add(field);
          } else if (mod && field && !IMPORTS_WIT_PERMITIDOS.has(mod) && !mod.includes(":")) {
            out.add(`${mod}/${field}`);
          }
          if (p >= secFin) break;
          const kind = bytes[p++]!;
          if (kind === 0x00) {
            const typeIdx = leerLeb128U32(bytes, p, secFin);
            if (!typeIdx) break;
            p = typeIdx.siguiente;
          } else if (kind === 0x01) {
            // elemtype (1 byte) + limits
            const sig = saltarLimitesWasm(bytes, p + 1, secFin);
            if (sig === null) break;
            p = sig;
          } else if (kind === 0x02) {
            const sig = saltarLimitesWasm(bytes, p, secFin);
            if (sig === null) break;
            p = sig;
          } else if (kind === 0x03) {
            // valtype + mutability
            p += 2;
          } else if (kind === 0x04) {
            // tag: attribute + typeidx
            const typeIdx = leerLeb128U32(bytes, p + 1, secFin);
            if (!typeIdx) break;
            p = typeIdx.siguiente;
          } else {
            break;
          }
        }
      }
    }
    pos = secFin;
  }
}

function parsearSeccionesComponenteWasm(
  bytes: Uint8Array,
  inicio: number,
  fin: number,
  out: Set<string>,
  prof = 0,
): void {
  if (prof > 4 || fin - inicio < 8) return;
  if (
    bytes[inicio] !== 0x00 ||
    bytes[inicio + 1] !== 0x61 ||
    bytes[inicio + 2] !== 0x73 ||
    bytes[inicio + 3] !== 0x6d ||
    bytes[inicio + 4] !== 0x0d ||
    bytes[inicio + 5] !== 0x00 ||
    bytes[inicio + 6] !== 0x01 ||
    bytes[inicio + 7] !== 0x00
  ) {
    return;
  }
  let pos = inicio + 8;
  for (let secIter = 0; secIter < 256 && pos < fin; secIter++) {
    const secId = bytes[pos++]!;
    const lenRes = leerLeb128U32(bytes, pos, fin);
    if (!lenRes) break;
    const secInicio = lenRes.siguiente;
    const secFin = secInicio + lenRes.valor;
    if (secFin > fin) break;

    if (secId === 1) {
      parsearSeccionesImportCoreWasm(bytes, secInicio, secFin, out);
    } else if (secId === 4) {
      parsearSeccionesComponenteWasm(bytes, secInicio, secFin, out, prof + 1);
    } else if (secId === 10) {
      // Sección de imports de Component Model: intentar extraer el primer nombre estructurado
      const cntRes = leerLeb128U32(bytes, secInicio, secFin);
      if (cntRes && cntRes.valor > 0 && cntRes.siguiente < secFin) {
        const disc = bytes[cntRes.siguiente]!;
        if (disc === 0x00 || disc === 0x01) {
          const nomRes = leerCadenaWasmUtf8(bytes, cntRes.siguiente + 1, secFin);
          if (nomRes && nomRes.texto.trim()) {
            out.add(nomRes.texto.trim());
          }
        }
      }
    }
    pos = secFin;
  }
}

const RE_SCAN_WASI_EXPLICITO =
  /wasi:(?:sockets|cli|filesystem|http|clocks|random|io)\/[a-z][a-z0-9._-]*(?:@[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9._-]+)?)?/gi;
const RE_SCAN_ESME_INTERFAZ =
  /esme:[a-z][a-z0-9-]{1,40}\/[a-z][a-z0-9-]{1,50}(?:@[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?)?/gi;
const RE_SCAN_WIT_GENERICO =
  /(?:^|[^a-z0-9_-])([a-z][a-z0-9-]{1,30}:[a-z][a-z0-9-]{1,40}\/[a-z][a-z0-9-]{1,50}(?:@[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?)?)(?=$|[^a-z0-9._@-])/gi;
const RE_SCAN_HOST_AMBIENTAL =
  /(?:^|[^a-z0-9_.-])(wasi_snapshot_preview1|wasi_unstable|proc_exit|environ_get|environ_sizes_get|fd_prestat_get|fd_prestat_dir_name|path_open|sock_open|sock_accept|sock_recv|sock_send)(?=$|[^a-z0-9_.-])/gi;
const RE_SCAN_ENV_AISLADO = /(?:^|[\x00-\x20;,:"'()[\]{}])(env)(?=$|[\x00-\x20;,:"'()[\]{}/:])/gi;

/**
 * Inspecciona directamente los bytes de un binario `.wasm` (Core y Component Model) combinando:
 * 1) parseo estructural de secciones de imports WASM (sección 2 Core / secciones 1, 4 y 10 Component Model), y
 * 2) escaneo ASCII/UTF-8 sobre el cuerpo binario tras la cabecera mágica para bloquear import smuggling.
 */
export function extraerImportsDeBytesWasm(bytes: Uint8Array): readonly string[] {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength <= 8) return [];
  const detectados = new Set<string>();

  parsearSeccionesImportCoreWasm(bytes, 0, bytes.byteLength, detectados);
  parsearSeccionesComponenteWasm(bytes, 0, bytes.byteLength, detectados);

  const cuerpo = Buffer.from(bytes.buffer, bytes.byteOffset + 8, bytes.byteLength - 8).toString("latin1");
  for (const m of cuerpo.matchAll(RE_SCAN_WASI_EXPLICITO)) {
    if (m[0]) detectados.add(m[0].toLowerCase());
  }
  for (const m of cuerpo.matchAll(RE_SCAN_ESME_INTERFAZ)) {
    if (m[0]) detectados.add(m[0].toLowerCase());
  }
  for (const m of cuerpo.matchAll(RE_SCAN_WIT_GENERICO)) {
    if (m[1]) detectados.add(m[1].toLowerCase());
  }
  for (const m of cuerpo.matchAll(RE_SCAN_HOST_AMBIENTAL)) {
    if (m[1]) detectados.add(m[1].toLowerCase());
  }
  for (const m of cuerpo.matchAll(RE_SCAN_ENV_AISLADO)) {
    if (m[1]) detectados.add(m[1].toLowerCase());
  }

  return [...detectados].sort(cmpUtf16);
}

/**
 * Genera una definición `WIT` canónica conteniendo ÚNICAMENTE los imports autorizados por las `CapacidadObjeto`
 * verificadas y activas (jamás incluye autoridad ambiental).
 */
export function generarDefinicionWitDesdeCapacidades(o: {
  readonly nombrePaquete: string;
  readonly version: string;
  readonly nombreWorld?: string;
  readonly capacidades: readonly CapacidadObjeto[];
  readonly motorCapacidades: MotorCapacidadesObjeto;
}): ContratoWitGenerado {
  if (!o || contieneClavesPrototipoOSimbolos({ nombrePaquete: o.nombrePaquete, version: o.version, nombreWorld: o.nombreWorld })) {
    throw new Error("parámetros inválidos para generar definición WIT");
  }
  const nombre = String(o.nombrePaquete ?? "").trim();
  const version = String(o.version ?? "").trim();
  const world = String(o.nombreWorld ?? "herramienta").trim();
  if (!RE_IDENT_WIT.test(nombre)) throw new Error(`nombrePaquete WIT inválido: ${nombre}`);
  if (!RE_SEMVER_WIT.test(version)) throw new Error(`versión SemVer WIT inválida: ${version}`);
  if (!RE_IDENT_WIT.test(world)) throw new Error(`nombreWorld WIT inválido: ${world}`);

  const importsSet = new Set<string>();
  const capsIds: string[] = [];

  for (const cap of o.capacidades) {
    const verif = o.motorCapacidades.verificarCapacidad(cap);
    if (!verif.valida) {
      throw new Error(`prohibido generar WIT con capacidad inválida/revocada («${cap?.id ?? "?"}»): ${verif.motivo}`);
    }
    const imp = IMPORT_WIT_POR_RECURSO[cap.recurso.tipo];
    importsSet.add(imp);
    capsIds.push(cap.id);
  }

  const importsAutorizados = [...importsSet].sort(cmpUtf16);
  const packageId = `esme:${nombre}@${version}`;
  const lineas: string[] = [
    `package ${packageId};`,
    "",
    `world ${world} {`,
    ...importsAutorizados.map((imp) => `  import ${imp};`),
    "  export ejecutar: func(entrada-json: string) -> result<string, string>;",
    "}",
    "",
  ];
  const wit = lineas.join("\n");

  return {
    packageId,
    world,
    importsAutorizados,
    capacidadesIds: [...new Set(capsIds)].sort(cmpUtf16),
    wit,
    sha256Wit: sha256Texto(wit),
  };
}

/** Elimina comentarios `//` y `/* ... *\/` (con soporte de anidamiento WIT) fallando cerrado si un bloque queda sin cerrar. */
function eliminarComentariosWitEstricto(texto: string): { readonly limpio: string; readonly error?: string } {
  let out = "";
  let i = 0;
  let profBloque = 0;

  while (i < texto.length) {
    const c = texto[i]!;
    const sig = texto[i + 1];
    if (profBloque === 0 && c === "/" && sig === "/") {
      i += 2;
      while (i < texto.length && texto[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (c === "/" && sig === "*") {
      profBloque++;
      i += 2;
      continue;
    }
    if (profBloque > 0 && c === "*" && sig === "/") {
      profBloque--;
      i += 2;
      if (profBloque === 0) out += " ";
      continue;
    }
    if (profBloque === 0) {
      out += c;
    }
    i++;
  }

  if (profBloque > 0) {
    return { limpio: "", error: "comentario de bloque /* sin cerrar en definición WIT" };
  }
  return { limpio: out };
}

/**
 * Parser estricto y fail-closed de definiciones `WIT` de Esme:
 * - Exige un único `package <ns>:<name>@<semver>;` y un único `world <name> { ... }`.
 * - Rechaza `include` (contrabando de worlds ajenos), bloques `interface` externos, llaves desbalanceadas o sentencias desconocidas.
 */
export function parsearContratoWitEstricto(witCrudo: string): ContratoWitParseado {
  const errores: string[] = [];
  if (typeof witCrudo !== "string" || !witCrudo.trim()) {
    return { valido: false, imports: [], exports: [], errores: ["definición WIT vacía"] };
  }
  if (Buffer.byteLength(witCrudo, "utf-8") > MAX_BYTES_TEXTO_WIT) {
    return { valido: false, imports: [], exports: [], errores: [`definición WIT excede ${MAX_BYTES_TEXTO_WIT} bytes`] };
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/.test(witCrudo)) {
    return { valido: false, imports: [], exports: [], errores: ["definición WIT contiene caracteres de control o invisibles prohibidos"] };
  }

  const sinCom = eliminarComentariosWitEstricto(witCrudo);
  if (sinCom.error) {
    return { valido: false, imports: [], exports: [], errores: [sinCom.error] };
  }
  const src = sinCom.limpio.trim();

  // Debe iniciar con exactamente un `package ns:name@ver;`
  const mPkg = /^package\s+([a-z][a-z0-9-]*:[a-z][a-z0-9-]*@(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))\s*;\s*([\s\S]*)$/.exec(
    src,
  );
  if (!mPkg) {
    return { valido: false, imports: [], exports: [], errores: ["cabecera `package ns:nombre@x.y.z;` ausente o malformada"] };
  }
  const packageId = mPkg[1]!;
  const resto = mPkg[2]!.trim();

  // Debe contener exactamente un bloque `world <nombre> { <cuerpo> }` sin nada antes ni después
  const mWorld = /^world\s+([a-z][a-z0-9-]{1,40})\s*\{([\s\S]*)\}$/.exec(resto);
  if (!mWorld) {
    return { valido: false, packageId, imports: [], exports: [], errores: ["se exige exactamente un bloque `world <nombre> { ... }`"] };
  }
  const world = mWorld[1]!;
  const cuerpo = mWorld[2]!;

  // Prohibir bloques anidados `{` o `}` dentro del cuerpo del world (evita `interface` inline o múltiples worlds)
  if (cuerpo.includes("{") || cuerpo.includes("}")) {
    return {
      valido: false,
      packageId,
      world,
      imports: [],
      exports: [],
      errores: ["bloques anidados o múltiples worlds/interfaces no permitidos en contrato WIT"],
    };
  }

  const imports: string[] = [];
  const exports: string[] = [];
  const sentencias = cuerpo
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

  // Asegurar que la última sentencia no vacía termine en `;`
  if (cuerpo.trim().length > 0 && !cuerpo.trim().endsWith(";")) {
    errores.push("falta punto y coma final `;` en cuerpo del world WIT");
  }

  for (const st of sentencias) {
    // Bloquear `include <world>` (vector de contrabando de capacidades WASI)
    if (/^include\b/i.test(st)) {
      errores.push(`directiva \`include\` prohibida en WIT (contrabando de capacidades): ${st}`);
      continue;
    }

    // `import <ns>:<pkg>/<iface>@<ver>` o `import <alias>: <ns>:<pkg>/<iface>@<ver>`
    const mImp = /^import\s+(?:[a-z][a-z0-9-]*\s*:\s*)?([a-z][a-z0-9-]*:[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*(?:@[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?)?)$/.exec(
      st,
    );
    if (mImp) {
      imports.push(mImp[1]!);
      continue;
    }
    if (/^import\b/i.test(st)) {
      errores.push(`sentencia import WIT malformada o con sintaxis no permitida: ${st}`);
      continue;
    }

    // `export <nombre>: func(...) ...` o `export <iface>`
    const mExp = /^export\s+([a-z][a-z0-9-]*)\s*:\s*func\s*\([^)]*\)(?:\s*->\s*[^\n;]+)?$/.exec(st);
    if (mExp) {
      exports.push(mExp[1]!);
      continue;
    }
    if (/^export\b/i.test(st)) {
      errores.push(`sentencia export WIT malformada: ${st}`);
      continue;
    }

    errores.push(`sentencia WIT no permitida en contrato de capacidad: ${st}`);
  }

  if (!exports.includes("ejecutar")) {
    errores.push("el contrato WIT debe exportar la función `ejecutar`");
  }

  return {
    valido: errores.length === 0,
    packageId,
    world,
    imports: [...new Set(imports)].sort(cmpUtf16),
    exports: [...new Set(exports)].sort(cmpUtf16),
    errores,
  };
}

function auditarNombreImportWit(imp: string): HallazgoAuditoriaWasi | null {
  for (const prohibido of PATRONES_IMPORTS_WASI_PROHIBIDOS) {
    if (prohibido.re.test(imp)) {
      return {
        codigo: prohibido.codigo,
        severidad: "critica",
        detalle: `import WASI prohibido «${imp}»: ${prohibido.motivo}`,
      };
    }
  }
  if (!IMPORTS_WIT_PERMITIDOS.has(imp)) {
    return {
      codigo: "import-fuera-lista-blanca",
      severidad: "critica",
      detalle: `import «${imp}» no pertenece a la lista blanca cerrada de capacidades de Esme`,
    };
  }
  return null;
}

function nombrePinGuardiaWasi(componenteId: string): string {
  return `wasi-comp:${componenteId}`;
}

function construirHuellasCapacidadesPin(capacidades: readonly CapacidadObjeto[] | undefined): readonly Record<string, unknown>[] {
  if (!Array.isArray(capacidades)) return [];
  const items = capacidades
    .filter((c): c is CapacidadObjeto => Boolean(c && typeof c === "object"))
    .map((c) => ({
      id: c.id,
      emisorKeyId: c.emisorKeyId,
      titular: c.titular,
      padreId: c.padreId,
      profundidad: c.profundidad,
      recurso: c.recurso,
      delegable: c.delegable,
      maxDelegacionesRestantes: c.maxDelegacionesRestantes,
      expiraEn: c.expiraEn,
      selloPayloadSha256: c.selloPayloadSha256,
      firmaEd25519: c.firmaEd25519,
    }));
  items.sort((a, b) => cmpUtf16(jsonCanonico(a), jsonCanonico(b)));
  return items;
}

function construirPayloadPinGuardia(o: {
  readonly id: string;
  readonly version: string;
  readonly perfil: "ligero" | "estandar";
  readonly tamanoBytesEfectivo: number;
  readonly sha256Wit: string;
  readonly sha256Wasm?: string;
  readonly importsDetectados: readonly string[];
  readonly capacidadesDeclaradas?: readonly CapacidadObjeto[];
}): string {
  const capacidadesVinculadas = construirHuellasCapacidadesPin(o.capacidadesDeclaradas);
  const sha256Capacidades = sha256Texto(jsonCanonico(capacidadesVinculadas));
  return jsonCanonico({
    tipo: "esme-componente-wasi-v1",
    id: o.id,
    version: o.version,
    perfil: o.perfil,
    tamanoBytesEfectivo: o.tamanoBytesEfectivo,
    sha256Wit: o.sha256Wit,
    ...(o.sha256Wasm ? { sha256Wasm: o.sha256Wasm } : {}),
    importsDetectados: [...o.importsDetectados].sort(cmpUtf16),
    sha256Capacidades,
    capacidadesVinculadas,
  });
}

const CLAVES_PROTOTIPO_WASI = new Set(["__proto__", "prototype", "constructor"]);

function manifiestoTienePrototiposOSimbolos(v: unknown, prof = 0): boolean {
  if (prof > 16) return true;
  if (v === null || typeof v !== "object") return false;
  if (v instanceof Uint8Array) return Object.getOwnPropertySymbols(v).length > 0;
  if (Object.getOwnPropertySymbols(v).length > 0) return true;
  if (Array.isArray(v)) return v.some((x) => manifiestoTienePrototiposOSimbolos(x, prof + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return true;
  const o = v as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(o)) {
    if (CLAVES_PROTOTIPO_WASI.has(k)) return true;
    if (manifiestoTienePrototiposOSimbolos(o[k], prof + 1)) return true;
  }
  return false;
}

/**
 * Audita un manifiesto/componente WASI contra seguridad por capacidades y opcionalmente lo fija en `GuardiaSuministro`:
 * - Bloquea todo import prohibido o fuera de lista blanca (en WIT y en `importsBinarioDeclarados`).
 * - Exige que cada import esté respaldado por una `CapacidadObjeto` válida, vigente y no revocada.
 * - Comprueba presupuesto de tamaño (`<= 512 KiB` en perfil ligero), cabecera mágica WASM y coherencia SHA-256.
 */
export async function auditarManifiestoComponenteWasi(
  manifiesto: ManifiestoComponenteWasi,
  opciones: {
    readonly motorCapacidades: MotorCapacidadesObjeto;
    readonly guardiaSuministro?: GuardiaSuministro;
    readonly fijarEnGuardia?: boolean;
  },
): Promise<ResultadoAuditoriaComponenteWasi> {
  const hallazgos: HallazgoAuditoriaWasi[] = [];
  if (!manifiesto || typeof manifiesto !== "object" || manifiestoTienePrototiposOSimbolos(manifiesto)) {
    return {
      aprobado: false,
      componenteId: "invalido",
      perfil: "ligero",
      limiteBytesAplicado: LIMITE_BYTES_WASM_LIGERO,
      tamanoBytesEfectivo: 0,
      importsDetectados: [],
      hallazgos: [{ codigo: "manifiesto-invalido", severidad: "critica", detalle: "manifiesto WASI malformado o con claves de prototipo/símbolos" }],
      sha256Manifiesto: sha256Texto("invalido"),
    };
  }

  const componenteId = String(manifiesto.id ?? "").trim();
  if (!RE_ID_COMPONENTE.test(componenteId)) {
    hallazgos.push({ codigo: "id-invalido", severidad: "critica", detalle: `identificador de componente inválido: ${componenteId}` });
  }
  if (!RE_SEMVER_WIT.test(String(manifiesto.version ?? "").trim())) {
    hallazgos.push({ codigo: "version-invalida", severidad: "alta", detalle: `versión SemVer inválida: ${String(manifiesto.version)}` });
  }

  if (manifiesto.perfil !== undefined && manifiesto.perfil !== "ligero" && manifiesto.perfil !== "estandar") {
    hallazgos.push({ codigo: "perfil-invalido", severidad: "critica", detalle: `perfil WASI no reconocido: ${String(manifiesto.perfil)}` });
  }
  const perfil: "ligero" | "estandar" = manifiesto.perfil === "estandar" ? "estandar" : "ligero";
  let limiteBytes = perfil === "ligero" ? LIMITE_BYTES_WASM_LIGERO : LIMITE_BYTES_WASM_ESTANDAR_TECHO;
  if (manifiesto.limiteBytesPersonalizado !== undefined) {
    if (
      typeof manifiesto.limiteBytesPersonalizado !== "number" ||
      !Number.isFinite(manifiesto.limiteBytesPersonalizado) ||
      !Number.isInteger(manifiesto.limiteBytesPersonalizado) ||
      manifiesto.limiteBytesPersonalizado <= 0 ||
      manifiesto.limiteBytesPersonalizado > LIMITE_BYTES_WASM_ESTANDAR_TECHO
    ) {
      hallazgos.push({
        codigo: "limite-bytes-invalido",
        severidad: "critica",
        detalle: `limiteBytesPersonalizado inválido: ${String(manifiesto.limiteBytesPersonalizado)}`,
      });
    } else if (perfil === "ligero" && manifiesto.limiteBytesPersonalizado > LIMITE_BYTES_WASM_LIGERO) {
      hallazgos.push({
        codigo: "limite-excede-perfil-ligero",
        severidad: "critica",
        detalle: `perfil ligero no permite superar ${LIMITE_BYTES_WASM_LIGERO} bytes`,
      });
    } else {
      limiteBytes = manifiesto.limiteBytesPersonalizado;
    }
  }

  // 1. Validar tamaño y bytes reales del binario WASM (si se adjunta)
  const tamDeclarado = manifiesto.tamanoBytesDeclarado;
  if (typeof tamDeclarado !== "number" || !Number.isFinite(tamDeclarado) || !Number.isInteger(tamDeclarado) || tamDeclarado <= 0) {
    hallazgos.push({ codigo: "tamano-invalido", severidad: "critica", detalle: `tamanoBytesDeclarado inválido: ${String(tamDeclarado)}` });
  }
  let tamanoEfectivo = Number.isInteger(tamDeclarado) && tamDeclarado > 0 ? tamDeclarado : 0;
  let sha256Wasm: string | undefined = manifiesto.sha256WasmDeclarado;

  if (manifiesto.bytesWasm !== undefined) {
    if (!(manifiesto.bytesWasm instanceof Uint8Array)) {
      hallazgos.push({ codigo: "wasm-no-binario", severidad: "critica", detalle: "bytesWasm debe ser Uint8Array/Buffer" });
    } else {
      tamanoEfectivo = manifiesto.bytesWasm.byteLength;
      if (tamDeclarado !== manifiesto.bytesWasm.byteLength) {
        hallazgos.push({
          codigo: "tamano-discrepante",
          severidad: "critica",
          detalle: `tamanoBytesDeclarado (${tamDeclarado}) != tamaño real de bytesWasm (${manifiesto.bytesWasm.byteLength})`,
        });
      }
      const magic = tieneCabeceraMagicaWasmValida(manifiesto.bytesWasm);
      if (!magic.valida) {
        hallazgos.push({
          codigo: "cabecera-wasm-invalida",
          severidad: "critica",
          detalle: "bytesWasm no tiene cabecera mágica WebAssembly válida (\\0asm)",
        });
      }
      const hashReal = sha256Bytes(manifiesto.bytesWasm);
      if (manifiesto.sha256WasmDeclarado !== undefined) {
        const decl = String(manifiesto.sha256WasmDeclarado).toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(decl) || !timingSafeEqual(Buffer.from(hashReal, "hex"), Buffer.from(decl, "hex"))) {
          hallazgos.push({
            codigo: "sha256-wasm-no-coincide",
            severidad: "critica",
            detalle: "sha256WasmDeclarado no coincide con el hash real de bytesWasm",
          });
        }
      }
      sha256Wasm = hashReal;
    }
  } else if (sha256Wasm !== undefined) {
    if (typeof sha256Wasm !== "string" || !/^[0-9a-f]{64}$/i.test(sha256Wasm)) {
      hallazgos.push({ codigo: "sha256-malformado", severidad: "critica", detalle: "sha256WasmDeclarado no es SHA-256 hex de 64 chars" });
      sha256Wasm = undefined;
    } else {
      sha256Wasm = sha256Wasm.toLowerCase();
    }
  }

  if (opciones.fijarEnGuardia) {
    if (!opciones.guardiaSuministro) {
      hallazgos.push({
        codigo: "guardia-suministro-ausente",
        severidad: "critica",
        detalle: "fijarEnGuardia requiere una instancia válida de GuardiaSuministro",
      });
    }
    if (!sha256Wasm) {
      hallazgos.push({
        codigo: "evidencia-binaria-ausente-para-fijacion",
        severidad: "critica",
        detalle: "fijarEnGuardia exige bytesWasm o sha256WasmDeclarado válido (prohibido fijar sin evidencia binaria)",
      });
    }
  }

  if (tamanoEfectivo > limiteBytes) {
    hallazgos.push({
      codigo: "presupuesto-tamano-excedido",
      severidad: "critica",
      detalle: `componente (${tamanoEfectivo} bytes) excede el presupuesto del perfil «${perfil}» (${limiteBytes} bytes)`,
    });
  }

  // 2. Parseo estricto del contrato WIT
  const witParsed = parsearContratoWitEstricto(manifiesto.wit);
  if (!witParsed.valido) {
    for (const err of witParsed.errores) {
      hallazgos.push({ codigo: "wit-invalido", severidad: "critica", detalle: err });
    }
  }

  // 3. Auditar imports de WIT, de `bytesWasm` (inspección binaria directa) y de `importsBinarioDeclarados`
  const todosImports = new Set<string>(witParsed.imports);
  const setWit = new Set<string>(witParsed.imports);

  if (manifiesto.bytesWasm instanceof Uint8Array) {
    const importsEnBytes = extraerImportsDeBytesWasm(manifiesto.bytesWasm);
    for (const impBinReal of importsEnBytes) {
      todosImports.add(impBinReal);
      if (!setWit.has(impBinReal)) {
        hallazgos.push({
          codigo: "import-oculto-en-binario-wasm",
          severidad: "critica",
          detalle: `el binario bytesWasm contiene import «${impBinReal}» no declarado en el contrato WIT`,
        });
      }
    }
  }

  if (manifiesto.importsBinarioDeclarados !== undefined) {
    if (!Array.isArray(manifiesto.importsBinarioDeclarados)) {
      hallazgos.push({
        codigo: "imports-binario-invalidos",
        severidad: "critica",
        detalle: "importsBinarioDeclarados debe ser un array de cadenas",
      });
    } else {
      for (const impBin of manifiesto.importsBinarioDeclarados) {
        if (typeof impBin !== "string" || !impBin.trim()) {
          hallazgos.push({
            codigo: "imports-binario-invalidos",
            severidad: "critica",
            detalle: "entrada vacía o no-cadena en importsBinarioDeclarados",
          });
          continue;
        }
        const imp = impBin.trim();
        todosImports.add(imp);
        if (!setWit.has(imp)) {
          hallazgos.push({
            codigo: "import-binario-no-declarado-en-wit",
            severidad: "critica",
            detalle: `el binario importa «${imp}» sin declararlo en el contrato WIT`,
          });
        }
      }
    }
  }

  const importsOrdenados = [...todosImports].sort(cmpUtf16);
  for (const imp of importsOrdenados) {
    const h = auditarNombreImportWit(imp);
    if (h) hallazgos.push(h);
  }

  // 4. Verificar que todas las `CapacidadObjeto` son válidas y cubren el 100 % de los imports solicitados
  const recursosActivos = new Set<TipoRecursoCapacidad>();
  if (!Array.isArray(manifiesto.capacidadesDeclaradas)) {
    hallazgos.push({ codigo: "capacidades-invalidas", severidad: "critica", detalle: "capacidadesDeclaradas debe ser un array" });
  } else {
    for (const cap of manifiesto.capacidadesDeclaradas) {
      const verif = opciones.motorCapacidades.verificarCapacidad(cap);
      if (!verif.valida) {
        hallazgos.push({
          codigo: "capacidad-invalida-o-revocada",
          severidad: "critica",
          detalle: `capacidad «${cap?.id ?? "?"}» rechazada: ${verif.motivo}`,
        });
      } else {
        recursosActivos.add(cap.recurso.tipo);
      }
    }
  }

  for (const imp of importsOrdenados) {
    const reqRecurso = RECURSO_POR_IMPORT_WIT[imp];
    if (reqRecurso && !recursosActivos.has(reqRecurso)) {
      hallazgos.push({
        codigo: "import-sin-capacidad-activa",
        severidad: "critica",
        detalle: `import «${imp}» requiere capacidad activa «${reqRecurso}» no concedida`,
      });
    }
  }

  const sha256Wit = sha256Texto(String(manifiesto.wit ?? ""));
  const payloadPin = construirPayloadPinGuardia({
    id: componenteId || "invalido",
    version: String(manifiesto.version ?? ""),
    perfil,
    tamanoBytesEfectivo: tamanoEfectivo,
    sha256Wit,
    sha256Wasm,
    importsDetectados: importsOrdenados,
    capacidadesDeclaradas: manifiesto.capacidadesDeclaradas,
  });
  const sha256Manifiesto = sha256Texto(payloadPin);

  let pinGuardiaSha256: string | undefined;
  let aprobado = hallazgos.length === 0;

  if (aprobado && opciones.guardiaSuministro && opciones.fijarEnGuardia) {
    const pin = await opciones.guardiaSuministro.aprobarSkill({
      nombre: nombrePinGuardiaWasi(componenteId),
      contenidoSkillMd: payloadPin,
    });
    pinGuardiaSha256 = pin.sha256Global;
  }

  return {
    aprobado,
    componenteId,
    perfil,
    limiteBytesAplicado: limiteBytes,
    tamanoBytesEfectivo: tamanoEfectivo,
    importsDetectados: importsOrdenados,
    hallazgos,
    sha256Manifiesto,
    ...(sha256Wasm ? { sha256Wasm } : {}),
    ...(pinGuardiaSha256 ? { pinGuardiaSha256 } : {}),
  };
}

/** Re-audita un componente WASI y contrasta su huella fijada en `GuardiaSuministro` (bloquea rug-pull y escalada de capacidades post-fijación). */
export async function verificarComponenteWasiFijado(
  manifiesto: ManifiestoComponenteWasi,
  opciones: {
    readonly motorCapacidades: MotorCapacidadesObjeto;
    readonly guardiaSuministro: GuardiaSuministro;
  },
): Promise<ResultadoAuditoriaComponenteWasi> {
  const aud = await auditarManifiestoComponenteWasi(manifiesto, {
    motorCapacidades: opciones.motorCapacidades,
  });
  if (!manifiesto || typeof manifiesto !== "object" || !RE_ID_COMPONENTE.test(aud.componenteId)) {
    return { ...aud, aprobado: false };
  }
  const hallazgos = [...aud.hallazgos];
  if (!aud.sha256Wasm) {
    hallazgos.push({
      codigo: "evidencia-binaria-ausente-para-verificacion",
      severidad: "critica",
      detalle: "verificarComponenteWasiFijado exige bytesWasm o sha256WasmDeclarado válido",
    });
  }
  const sha256Wit = sha256Texto(String(manifiesto.wit ?? ""));
  const payloadPin = construirPayloadPinGuardia({
    id: aud.componenteId,
    version: String(manifiesto.version ?? ""),
    perfil: aud.perfil,
    tamanoBytesEfectivo: aud.tamanoBytesEfectivo,
    sha256Wit,
    sha256Wasm: aud.sha256Wasm,
    importsDetectados: aud.importsDetectados,
    capacidadesDeclaradas: manifiesto.capacidadesDeclaradas,
  });
  const resGuardia = await opciones.guardiaSuministro.verificarSkill({
    nombre: nombrePinGuardiaWasi(aud.componenteId),
    contenidoSkillMd: payloadPin,
  });

  if (!resGuardia.permitido) {
    for (const m of resGuardia.mutaciones) {
      hallazgos.push({
        codigo: "rug-pull-guardia-suministro",
        severidad: "critica",
        detalle: m.detalle,
      });
    }
  }

  return {
    ...aud,
    aprobado: aud.aprobado && Boolean(aud.sha256Wasm) && resGuardia.permitido,
    hallazgos,
    resultadoGuardia: resGuardia,
    ...(resGuardia.huellaEsperada ? { pinGuardiaSha256: resGuardia.huellaEsperada } : {}),
  };
}
