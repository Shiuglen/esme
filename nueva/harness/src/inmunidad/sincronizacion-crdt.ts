// Sincronización Local-First CRDT + Merkle DAG (0 dependencias externas, estilo Loro / Automerge / Nix):
// - **LWW-Element-Set con Reloj Lógico Híbrido (HLC)** determinista, desempate total por `nodoId` + huella SHA-256.
// - **Lápidas irreversibles (`tombstone`) como elemento absorbente del semirretículo**:
//   una clave borrada / olvidada JAMÁS puede resucitar al fusionar con una réplica antigua ni mediante escritura local.
// - **Árbol Merkle binario SHA-256 por 64 cubetas** para detectar subárboles idénticos en O(1) y extraer
//   deltas mínimos entre PC, móvil, equipo y nodo `133` sin nube central.
// - **Endurecimiento anti-prototype-pollution y límites duros** de tamaño, profundidad, número de nodos y entradas
//   en `fusionarEstados` y en la deserialización.
import { createHash } from "node:crypto";

export const NUM_CUBETAS_MERKLE = 64; // potencia de 2 -> árbol binario completo de profundidad 6
export const MAX_FISICO_HLC_MS = 4_102_444_800_000; // 2100-01-01T00:00:00.000Z (cota determinista sin reloj local)
export const MAX_LOGICO_HLC = 1_000_000;
export const MAX_DERIVA_FUTURA_HLC_DEFECTO_MS = 60_000; // 60 s al avanzar reloj local desde remoto

export const MAX_ENTRADAS_ESTADO_CRDT_DEFECTO = 10_000;
export const MAX_ENTRADAS_ESTADO_CRDT_TOPE = 50_000;
export const MAX_LONGITUD_CLAVE_CRDT = 256;
export const MAX_PROFUNDIDAD_VALOR_CRDT_DEFECTO = 12;
export const MAX_PROFUNDIDAD_VALOR_CRDT_TOPE = 16;
export const MAX_NODOS_VALOR_CRDT_DEFECTO = 1_000;
export const MAX_NODOS_VALOR_CRDT_TOPE = 4_000;
export const MAX_BYTES_VALOR_CRDT_DEFECTO = 65_536; // 64 KiB
export const MAX_BYTES_VALOR_CRDT_TOPE = 262_144; // 256 KiB
export const MAX_BYTES_ESTADO_CRDT_DEFECTO = 8 * 1024 * 1024; // 8 MiB

const DOMINIO_ENTRADA_CRDT_V1 = "esme-crdt-entrada-v1";
const DOMINIO_CUBETA_VACIA_V1 = "esme-crdt-cubeta-vacia-v1";
const DOMINIO_CUBETA_V1 = "esme-crdt-cubeta-v1";
const DOMINIO_NODO_MERKLE_V1 = "esme-crdt-merkle-nodo-v1";

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_NODO_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const RE_SHA256_HEX = /^[a-f0-9]{64}$/;
const RE_CONTROL = /[\x00-\x1f\x7f]/;

export type ValorJsonCRDT =
  | null
  | boolean
  | number
  | string
  | readonly ValorJsonCRDT[]
  | { readonly [clave: string]: ValorJsonCRDT };

export interface MarcaTiempoHLC {
  readonly fisicoMs: number;
  readonly logico: number;
  readonly nodoId: string;
}

export interface EntradaCRDT {
  readonly clave: string;
  readonly borrado: boolean;
  /** Presente solo si `borrado === false`; ausente/purgado en lápidas irreversibles. */
  readonly valor?: ValorJsonCRDT;
  /** Motivo resumido opcional en lápidas (`borrado === true`). */
  readonly motivoLapida?: string;
  readonly marca: MarcaTiempoHLC;
  /** Huella SHA-256 canónica de `(clave, borrado, valor|motivoLapida, marca)`. */
  readonly huella: string;
}

export interface EstadoCRDT {
  readonly version: 1;
  readonly entradas: Readonly<Record<string, EntradaCRDT>>;
  readonly raizMerkleSha256: string;
}

export interface ArbolMerkleCRDT {
  readonly version: 1;
  readonly numCubetas: number;
  readonly raizSha256: string;
  /** Niveles del árbol desde raíz (`niveles[0]` tiene 1 hash) hasta hojas (`niveles[6]` tiene 64 hashes de cubeta). */
  readonly niveles: readonly (readonly string[])[];
  readonly hojasCubetas: readonly string[];
}

export interface LimitesFusionCRDT {
  readonly maxEntradas?: number;
  readonly maxProfundidadValor?: number;
  readonly maxNodosValor?: number;
  readonly maxBytesValor?: number;
  readonly maxBytesEstado?: number;
}

interface LimitesResueltos {
  readonly maxEntradas: number;
  readonly maxProfundidadValor: number;
  readonly maxNodosValor: number;
  readonly maxBytesValor: number;
  readonly maxBytesEstado: number;
}

export interface DeltaMinimoCRDT {
  readonly version: 1;
  readonly origenRaizSha256: string;
  readonly cubetasIncluidas: readonly number[];
  readonly entradas: readonly EntradaCRDT[];
}

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf-8").digest("hex");
}

function resolverLimites(limites?: LimitesFusionCRDT): LimitesResueltos {
  const clamp = (val: number | undefined, defecto: number, tope: number): number => {
    if (val === undefined) return defecto;
    if (!Number.isFinite(val) || !Number.isInteger(val) || val < 1) {
      throw new Error(`límite CRDT inválido (debe ser entero positivo): ${String(val)}`);
    }
    return Math.min(val, tope);
  };
  return {
    maxEntradas: clamp(limites?.maxEntradas, MAX_ENTRADAS_ESTADO_CRDT_DEFECTO, MAX_ENTRADAS_ESTADO_CRDT_TOPE),
    maxProfundidadValor: clamp(
      limites?.maxProfundidadValor,
      MAX_PROFUNDIDAD_VALOR_CRDT_DEFECTO,
      MAX_PROFUNDIDAD_VALOR_CRDT_TOPE,
    ),
    maxNodosValor: clamp(limites?.maxNodosValor, MAX_NODOS_VALOR_CRDT_DEFECTO, MAX_NODOS_VALOR_CRDT_TOPE),
    maxBytesValor: clamp(limites?.maxBytesValor, MAX_BYTES_VALOR_CRDT_DEFECTO, MAX_BYTES_VALOR_CRDT_TOPE),
    maxBytesEstado: clamp(limites?.maxBytesEstado, MAX_BYTES_ESTADO_CRDT_DEFECTO, 32 * 1024 * 1024),
  };
}

function validarClaveCRDT(clave: unknown): string {
  if (typeof clave !== "string" || clave.length === 0 || clave.length > MAX_LONGITUD_CLAVE_CRDT) {
    throw new Error(`clave CRDT inválida (debe tener 1..${MAX_LONGITUD_CLAVE_CRDT} caracteres)`);
  }
  if (CLAVES_PROTOTIPO_PROHIBIDAS.has(clave)) {
    throw new Error(`clave CRDT prohibida por anti-prototype-pollution: «${clave}»`);
  }
  if (RE_CONTROL.test(clave)) {
    throw new Error("clave CRDT contiene caracteres de control prohibidos");
  }
  return clave;
}

export function validarMarcaHLC(marca: unknown): MarcaTiempoHLC {
  if (typeof marca !== "object" || marca === null || Array.isArray(marca)) {
    throw new Error("marca HLC debe ser un objeto válido");
  }
  const proto = Object.getPrototypeOf(marca);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error("marca HLC con prototipo no permitido");
  }
  for (const k of Object.getOwnPropertyNames(marca)) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
      throw new Error(`clave de prototipo prohibida en marca HLC: «${k}»`);
    }
  }
  const m = marca as Record<string, unknown>;
  const clavesPermitidas = new Set(["fisicoMs", "logico", "nodoId"]);
  for (const k of Object.keys(m)) {
    if (!clavesPermitidas.has(k)) {
      throw new Error(`campo inesperado en marca HLC: «${k}»`);
    }
  }
  const fisicoMs = m["fisicoMs"];
  const logico = m["logico"];
  const nodoId = m["nodoId"];
  if (
    typeof fisicoMs !== "number" ||
    !Number.isSafeInteger(fisicoMs) ||
    fisicoMs < 0 ||
    fisicoMs > MAX_FISICO_HLC_MS
  ) {
    throw new Error(`HLC.fisicoMs inválido o fuera de rango: ${String(fisicoMs)}`);
  }
  if (typeof logico !== "number" || !Number.isSafeInteger(logico) || logico < 0 || logico > MAX_LOGICO_HLC) {
    throw new Error(`HLC.logico inválido o fuera de rango: ${String(logico)}`);
  }
  if (typeof nodoId !== "string" || !RE_NODO_ID_SEGURO.test(nodoId) || CLAVES_PROTOTIPO_PROHIBIDAS.has(nodoId)) {
    throw new Error(`HLC.nodoId inválido: «${String(nodoId)}»`);
  }
  return { fisicoMs, logico, nodoId };
}

/**
 * Orden total determinista para marcas HLC:
 * 1) `fisicoMs`, 2) `logico`, 3) desempate lexicográfico estricto por `nodoId` (independiente de locale).
 */
export function compararHLC(a: MarcaTiempoHLC, b: MarcaTiempoHLC): -1 | 0 | 1 {
  if (a.fisicoMs !== b.fisicoMs) return a.fisicoMs < b.fisicoMs ? -1 : 1;
  if (a.logico !== b.logico) return a.logico < b.logico ? -1 : 1;
  if (a.nodoId !== b.nodoId) return a.nodoId < b.nodoId ? -1 : 1;
  return 0;
}

function validarNodoIdCRDT(nodoId: unknown): string {
  if (typeof nodoId !== "string" || !RE_NODO_ID_SEGURO.test(nodoId) || CLAVES_PROTOTIPO_PROHIBIDAS.has(nodoId)) {
    throw new Error(`nodoId inválido: «${String(nodoId)}»`);
  }
  return nodoId;
}

/** Avanza un HLC local de forma estrictamente monotónica (sin retroceder aunque el reloj del SO retroceda). */
export function avanzarHLC(
  actual: MarcaTiempoHLC | null,
  ahoraFisicoMs: number,
  nodoId: string,
): MarcaTiempoHLC {
  const nodoValido = validarNodoIdCRDT(nodoId);
  if (!Number.isSafeInteger(ahoraFisicoMs) || ahoraFisicoMs < 0 || ahoraFisicoMs > MAX_FISICO_HLC_MS) {
    throw new Error(`ahoraFisicoMs inválido: ${String(ahoraFisicoMs)}`);
  }
  if (!actual) {
    return { fisicoMs: ahoraFisicoMs, logico: 0, nodoId: nodoValido };
  }
  const base = validarMarcaHLC(actual);
  const fisicoMs = Math.max(base.fisicoMs, ahoraFisicoMs);
  if (fisicoMs === base.fisicoMs) {
    const logico = base.logico + 1;
    if (logico > MAX_LOGICO_HLC) {
      throw new Error("desbordamiento de contador lógico HLC");
    }
    return { fisicoMs, logico, nodoId: nodoValido };
  }
  return { fisicoMs, logico: 0, nodoId: nodoValido };
}

/**
 * Fusiona un HLC remoto sobre el reloj local acotando la deriva futura máxima (`maxDerivaFuturaMs`)
 * para impedir ataques de salto temporal desde réplicas maliciosas.
 */
export function recibirHLC(
  local: MarcaTiempoHLC | null,
  remoto: MarcaTiempoHLC,
  ahoraFisicoMs: number,
  nodoId: string,
  maxDerivaFuturaMs = MAX_DERIVA_FUTURA_HLC_DEFECTO_MS,
): MarcaTiempoHLC {
  const nodoValido = validarNodoIdCRDT(nodoId);
  const r = validarMarcaHLC(remoto);
  if (!Number.isSafeInteger(ahoraFisicoMs) || ahoraFisicoMs < 0 || ahoraFisicoMs > MAX_FISICO_HLC_MS) {
    throw new Error(`ahoraFisicoMs inválido: ${String(ahoraFisicoMs)}`);
  }
  if (!Number.isFinite(maxDerivaFuturaMs) || maxDerivaFuturaMs < 0) {
    throw new Error("maxDerivaFuturaMs inválido");
  }
  const remotoAcotado = Math.min(r.fisicoMs, Math.min(MAX_FISICO_HLC_MS, ahoraFisicoMs + Math.floor(maxDerivaFuturaMs)));
  const l = local ? validarMarcaHLC(local) : { fisicoMs: 0, logico: 0, nodoId: nodoValido };
  const fisicoMs = Math.max(l.fisicoMs, remotoAcotado, ahoraFisicoMs);

  let logico = 0;
  if (fisicoMs === l.fisicoMs && fisicoMs === r.fisicoMs) {
    logico = Math.max(l.logico, r.logico) + 1;
  } else if (fisicoMs === l.fisicoMs) {
    logico = l.logico + 1;
  } else if (fisicoMs === r.fisicoMs) {
    logico = r.logico + 1;
  }
  if (logico > MAX_LOGICO_HLC) {
    throw new Error("desbordamiento de contador lógico HLC al recibir marca remota");
  }
  return { fisicoMs, logico, nodoId: nodoValido };
}

/** Valida, clona y acota un valor JSON seguro (0 prototype pollution, 0 ciclos, profundidad/nodos/bytes acotados). */
function clonarYValidarValorJson(
  valor: unknown,
  limites: LimitesResueltos,
): ValorJsonCRDT {
  let nodos = 0;
  const visitados = new WeakSet<object>();

  function caminar(x: unknown, prof: number): ValorJsonCRDT {
    nodos += 1;
    if (nodos > limites.maxNodosValor) {
      throw new Error(`valor CRDT excede el máximo de ${limites.maxNodosValor} nodos`);
    }
    if (prof > limites.maxProfundidadValor) {
      throw new Error(`valor CRDT excede la profundidad máxima de ${limites.maxProfundidadValor}`);
    }
    if (x === null || typeof x === "boolean" || typeof x === "string") {
      return x;
    }
    if (typeof x === "number") {
      if (!Number.isFinite(x)) {
        throw new Error("número no finito (NaN/Infinity) prohibido en valor CRDT");
      }
      return Object.is(x, -0) ? 0 : x;
    }
    if (typeof x !== "object") {
      throw new Error(`tipo no serializable prohibido en valor CRDT: ${typeof x}`);
    }
    if (visitados.has(x)) {
      throw new Error("referencia circular prohibida en valor CRDT");
    }
    visitados.add(x);

    if (Array.isArray(x)) {
      const out: ValorJsonCRDT[] = [];
      for (let i = 0; i < x.length; i++) {
        out.push(caminar(x[i], prof + 1));
      }
      visitados.delete(x);
      return out;
    }

    const proto = Object.getPrototypeOf(x);
    if (proto !== Object.prototype && proto !== null) {
      throw new Error("objeto con prototipo personalizado prohibido en valor CRDT");
    }
    const nombres = Object.getOwnPropertyNames(x);
    for (const k of nombres) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
        throw new Error(`contaminación de prototipo detectada en valor CRDT: clave «${k}»`);
      }
    }
    const objLimpio: Record<string, ValorJsonCRDT> = Object.create(null) as Record<string, ValorJsonCRDT>;
    const ks = Object.keys(x).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const k of ks) {
      const v = (x as Record<string, unknown>)[k];
      if (v === undefined) continue;
      objLimpio[k] = caminar(v, prof + 1);
    }
    visitados.delete(x);
    return objLimpio;
  }

  const clon = caminar(valor, 0);
  const bytes = Buffer.byteLength(jsonCanonicoCRDT(clon), "utf-8");
  if (bytes > limites.maxBytesValor) {
    throw new Error(`valor CRDT excede ${limites.maxBytesValor} bytes (${bytes} bytes)`);
  }
  return clon;
}

function jsonCanonicoCRDT(x: unknown): string {
  if (x === null || x === undefined) return "null";
  if (typeof x === "boolean" || typeof x === "number" || typeof x === "string") {
    return JSON.stringify(x);
  }
  if (Array.isArray(x)) {
    return `[${x.map(jsonCanonicoCRDT).join(",")}]`;
  }
  const obj = x as Record<string, unknown>;
  const ks = Object.keys(obj)
    .filter((k) => !CLAVES_PROTOTIPO_PROHIBIDAS.has(k) && obj[k] !== undefined)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${ks.map((k) => `${JSON.stringify(k)}:${jsonCanonicoCRDT(obj[k])}`).join(",")}}`;
}

export function calcularHuellaEntradaCRDT(entrada: Omit<EntradaCRDT, "huella">): string {
  const base = entrada.borrado
    ? {
        clave: entrada.clave,
        borrado: true,
        ...(entrada.motivoLapida !== undefined ? { motivoLapida: entrada.motivoLapida } : {}),
        marca: entrada.marca,
      }
    : {
        clave: entrada.clave,
        borrado: false,
        valor: entrada.valor ?? null,
        marca: entrada.marca,
      };
  return sha256Hex(`${DOMINIO_ENTRADA_CRDT_V1}\n${jsonCanonicoCRDT(base)}`);
}

function validarYClonarEntrada(cruda: unknown, claveEsperada: string | null, limites: LimitesResueltos): EntradaCRDT {
  if (typeof cruda !== "object" || cruda === null || Array.isArray(cruda)) {
    throw new Error("entrada CRDT debe ser un objeto válido");
  }
  const proto = Object.getPrototypeOf(cruda);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error("entrada CRDT con prototipo prohibido");
  }
  for (const k of Object.getOwnPropertyNames(cruda)) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
      throw new Error(`contaminación de prototipo en entrada CRDT: «${k}»`);
    }
  }
  const o = cruda as Record<string, unknown>;
  const permitidas = new Set(["clave", "borrado", "valor", "motivoLapida", "marca", "huella"]);
  for (const k of Object.keys(o)) {
    if (!permitidas.has(k)) {
      throw new Error(`campo no permitido en entrada CRDT: «${k}»`);
    }
  }
  const clave = validarClaveCRDT(o["clave"]);
  if (claveEsperada !== null && clave !== claveEsperada) {
    throw new Error(`inconsistencia entre clave de mapa «${claveEsperada}» y entrada.clave «${clave}»`);
  }
  if (typeof o["borrado"] !== "boolean") {
    throw new Error(`entrada.borrado debe ser booleano para clave «${clave}»`);
  }
  const borrado = o["borrado"];
  const marca = validarMarcaHLC(o["marca"]);

  let entradaSinHuella: Omit<EntradaCRDT, "huella">;
  if (borrado) {
    if (o["valor"] !== undefined) {
      throw new Error(`lápida (tombstone) para «${clave}» no debe conservar campo valor`);
    }
    let motivoLapida: string | undefined;
    if (o["motivoLapida"] !== undefined) {
      if (typeof o["motivoLapida"] !== "string" || o["motivoLapida"].length > 200 || RE_CONTROL.test(o["motivoLapida"])) {
        throw new Error(`motivoLapida inválido para clave «${clave}»`);
      }
      motivoLapida = o["motivoLapida"];
    }
    entradaSinHuella = {
      clave,
      borrado: true,
      ...(motivoLapida !== undefined ? { motivoLapida } : {}),
      marca,
    };
  } else {
    if (o["motivoLapida"] !== undefined) {
      throw new Error(`entrada viva «${clave}» no puede llevar motivoLapida`);
    }
    const valor = clonarYValidarValorJson(o["valor"] === undefined ? null : o["valor"], limites);
    entradaSinHuella = {
      clave,
      borrado: false,
      valor,
      marca,
    };
  }

  const huellaEsperada = calcularHuellaEntradaCRDT(entradaSinHuella);
  if (typeof o["huella"] !== "string" || !RE_SHA256_HEX.test(o["huella"]) || o["huella"] !== huellaEsperada) {
    throw new Error(`huella SHA-256 inválida o alterada para clave «${clave}»`);
  }
  return { ...entradaSinHuella, huella: huellaEsperada };
}

/** Determina la cubeta Merkle determinista `[0 .. NUM_CUBETAS_MERKLE - 1]` de una clave. */
export function cubetaMerkleDeClave(clave: string): number {
  const dig = createHash("sha256").update(clave, "utf-8").digest();
  return dig[0]! & (NUM_CUBETAS_MERKLE - 1);
}

/** Construye el árbol Merkle binario SHA-256 por cubetas (64 hojas -> 7 niveles -> raíz única). */
export function construirArbolMerkleDesdeMapa(mapa: ReadonlyMap<string, EntradaCRDT>): ArbolMerkleCRDT {
  const cubetas: EntradaCRDT[][] = Array.from({ length: NUM_CUBETAS_MERKLE }, () => []);
  for (const entrada of mapa.values()) {
    cubetas[cubetaMerkleDeClave(entrada.clave)]!.push(entrada);
  }

  const hojas: string[] = [];
  for (let i = 0; i < NUM_CUBETAS_MERKLE; i++) {
    const lista = cubetas[i]!;
    if (lista.length === 0) {
      hojas.push(sha256Hex(`${DOMINIO_CUBETA_VACIA_V1}:${i}`));
    } else {
      lista.sort((a, b) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
      const cuerpo = lista.map((e) => `${e.clave}:${e.huella}`).join("\n");
      hojas.push(sha256Hex(`${DOMINIO_CUBETA_V1}:${i}\n${cuerpo}`));
    }
  }

  const nivelesDesc: string[][] = [hojas];
  let actual = hojas;
  let nivelProf = Math.log2(NUM_CUBETAS_MERKLE);
  while (actual.length > 1) {
    nivelProf -= 1;
    const siguiente: string[] = [];
    for (let i = 0; i < actual.length; i += 2) {
      const izq = actual[i]!;
      const der = actual[i + 1]!;
      siguiente.push(sha256Hex(`${DOMINIO_NODO_MERKLE_V1}:${nivelProf}:${i / 2}:${izq}:${der}`));
    }
    nivelesDesc.push(siguiente);
    actual = siguiente;
  }

  const niveles = nivelesDesc.reverse(); // niveles[0] = [raiz], niveles[6] = hojas (64)
  return {
    version: 1,
    numCubetas: NUM_CUBETAS_MERKLE,
    raizSha256: niveles[0]![0]!,
    niveles,
    hojasCubetas: hojas,
  };
}

function clonarEntradaCRDT(e: EntradaCRDT, limites: LimitesResueltos): EntradaCRDT {
  return validarYClonarEntrada(e, e.clave, limites);
}

function construirEstadoDesdeMapa(mapa: ReadonlyMap<string, EntradaCRDT>, limites: LimitesResueltos): EstadoCRDT {
  const arbol = construirArbolMerkleDesdeMapa(mapa);
  const entradas: Record<string, EntradaCRDT> = Object.create(null) as Record<string, EntradaCRDT>;
  const clavesOrdenadas = [...mapa.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const k of clavesOrdenadas) {
    entradas[k] = clonarEntradaCRDT(mapa.get(k)!, limites);
  }
  return {
    version: 1,
    entradas,
    raizMerkleSha256: arbol.raizSha256,
  };
}

function extraerMapaValidadoDesdeEstado(estado: unknown, limites: LimitesResueltos): Map<string, EntradaCRDT> {
  if (typeof estado !== "object" || estado === null || Array.isArray(estado)) {
    throw new Error("estado CRDT debe ser un objeto válido");
  }
  const proto = Object.getPrototypeOf(estado);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error("estado CRDT con prototipo prohibido");
  }
  for (const k of Object.getOwnPropertyNames(estado)) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
      throw new Error(`contaminación de prototipo en estado CRDT: «${k}»`);
    }
  }
  const e = estado as Record<string, unknown>;
  const clavesEstadoPermitidas = new Set(["version", "entradas", "raizMerkleSha256"]);
  for (const k of Object.keys(e)) {
    if (!clavesEstadoPermitidas.has(k)) {
      throw new Error(`campo no permitido en estado CRDT: «${k}»`);
    }
  }
  if (e["version"] !== 1) {
    throw new Error(`versión de estado CRDT no soportada: ${String(e["version"])}`);
  }
  const rawEntradas = e["entradas"];
  if (typeof rawEntradas !== "object" || rawEntradas === null || Array.isArray(rawEntradas)) {
    throw new Error("estado.entradas debe ser un diccionario válido");
  }
  const protoEnt = Object.getPrototypeOf(rawEntradas);
  if (protoEnt !== Object.prototype && protoEnt !== null) {
    throw new Error("estado.entradas con prototipo prohibido");
  }
  const nombres = Object.getOwnPropertyNames(rawEntradas);
  if (nombres.length > limites.maxEntradas) {
    throw new Error(`estado CRDT excede el máximo de ${limites.maxEntradas} entradas`);
  }
  for (const k of nombres) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
      throw new Error(`contaminación de prototipo en estado.entradas: clave «${k}»`);
    }
  }

  const mapa = new Map<string, EntradaCRDT>();
  for (const k of Object.keys(rawEntradas)) {
    const validada = validarYClonarEntrada((rawEntradas as Record<string, unknown>)[k], k, limites);
    mapa.set(k, validada);
  }

  // Verificar integridad de raizMerkleSha256 si está presente
  if (typeof e["raizMerkleSha256"] !== "string" || !RE_SHA256_HEX.test(e["raizMerkleSha256"])) {
    throw new Error("estado.raizMerkleSha256 ausente o inválido");
  }
  const arbol = construirArbolMerkleDesdeMapa(mapa);
  if (arbol.raizSha256 !== e["raizMerkleSha256"]) {
    throw new Error("raizMerkleSha256 no coincide con las entradas del estado (posible alteración)");
  }

  return mapa;
}

/**
 * Precedencia total del semirretículo CRDT para una misma clave:
 * 1) **Lápida irreversible (`borrado: true`) SIEMPRE domina a `borrado: false`** (elemento absorbente:
 *    un recuerdo borrado jamás resucita aunque una réplica vieja o desfasada tenga otro valor).
 * 2) Dentro del mismo estado (`borrado`), gana el HLC mayor (`fisicoMs`, `logico`, `nodoId`).
 * 3) Empate extremo: desempate determinista por `huella` SHA-256.
 * Garantiza 100 % conmutatividad, asociatividad e idempotencia.
 */
function elegirGanadorSemirreticulo(a: EntradaCRDT, b: EntradaCRDT): EntradaCRDT {
  if (a.borrado !== b.borrado) {
    return a.borrado ? a : b;
  }
  const cmp = compararHLC(a.marca, b.marca);
  if (cmp !== 0) {
    return cmp > 0 ? a : b;
  }
  return a.huella >= b.huella ? a : b;
}

/** Crea un estado CRDT vacío con su raíz Merkle determinista. */
export function crearEstadoVacioCRDT(): EstadoCRDT {
  return construirEstadoDesdeMapa(new Map(), resolverLimites());
}

/** Construye el árbol Merkle completo a partir de un `EstadoCRDT` validado. */
export function construirArbolMerkleCRDT(estado: EstadoCRDT, limites?: LimitesFusionCRDT): ArbolMerkleCRDT {
  const lim = resolverLimites(limites);
  const mapa = extraerMapaValidadoDesdeEstado(estado, lim);
  return construirArbolMerkleDesdeMapa(mapa);
}

/**
 * Fusión matemática pura del semirretículo CRDT (`A ⊕ B`):
 * - Conmutativa (`A ⊕ B = B ⊕ A`), Asociativa (`(A ⊕ B) ⊕ C = A ⊕ (B ⊕ C)`), Idempotente (`A ⊕ A = A`).
 * - Lápidas irreversibles (`tombstone`) jamás resucitan.
 * - Anti-prototype-pollution + límites duros de entradas, profundidad, nodos y bytes.
 */
export function fusionarEstados(
  estadoA: EstadoCRDT,
  estadoB: EstadoCRDT,
  limites?: LimitesFusionCRDT,
): EstadoCRDT {
  const lim = resolverLimites(limites);
  const mapaA = extraerMapaValidadoDesdeEstado(estadoA, lim);
  const mapaB = extraerMapaValidadoDesdeEstado(estadoB, lim);

  const fusionado = new Map<string, EntradaCRDT>(mapaA);
  for (const [k, entB] of mapaB.entries()) {
    const entA = fusionado.get(k);
    if (!entA) {
      if (fusionado.size + 1 > lim.maxEntradas) {
        throw new Error(`fusión excede el límite máximo de ${lim.maxEntradas} entradas`);
      }
      fusionado.set(k, entB);
    } else {
      fusionado.set(k, elegirGanadorSemirreticulo(entA, entB));
    }
  }

  const resultado = construirEstadoDesdeMapa(fusionado, lim);
  const bytesTotales = Buffer.byteLength(jsonCanonicoCRDT(resultado), "utf-8");
  if (bytesTotales > lim.maxBytesEstado) {
    throw new Error(`estado fusionado excede el límite de ${lim.maxBytesEstado} bytes (${bytesTotales} bytes)`);
  }
  return resultado;
}

function validarObjetoPlanoSinPrototipo(x: unknown, etiqueta: string): Record<string, unknown> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) {
    throw new Error(`${etiqueta} debe ser un objeto válido`);
  }
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error(`${etiqueta} con prototipo prohibido`);
  }
  for (const k of Object.getOwnPropertyNames(x)) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
      throw new Error(`contaminación de prototipo en ${etiqueta}: clave «${k}»`);
    }
  }
  return x as Record<string, unknown>;
}

function validarEstructuraArbolMerkle(arbol: ArbolMerkleCRDT, etiqueta: string): void {
  const obj = validarObjetoPlanoSinPrototipo(arbol, etiqueta);
  const clavesPermitidas = new Set(["version", "numCubetas", "raizSha256", "niveles", "hojasCubetas"]);
  for (const k of Object.keys(obj)) {
    if (!clavesPermitidas.has(k)) {
      throw new Error(`${etiqueta} contiene campo inesperado: «${k}»`);
    }
  }
  const nivelesEsperados = Math.log2(NUM_CUBETAS_MERKLE) + 1;
  if (
    arbol.version !== 1 ||
    arbol.numCubetas !== NUM_CUBETAS_MERKLE ||
    typeof arbol.raizSha256 !== "string" ||
    !RE_SHA256_HEX.test(arbol.raizSha256) ||
    !Array.isArray(arbol.niveles) ||
    arbol.niveles.length !== nivelesEsperados ||
    !Array.isArray(arbol.hojasCubetas) ||
    arbol.hojasCubetas.length !== NUM_CUBETAS_MERKLE
  ) {
    throw new Error(`${etiqueta} tiene estructura Merkle inválida`);
  }
  for (let n = 0; n < nivelesEsperados; n++) {
    const nivel = arbol.niveles[n];
    if (!Array.isArray(nivel) || nivel.length !== 1 << n) {
      throw new Error(`${etiqueta} nivel ${n} con longitud inválida`);
    }
    for (const h of nivel) {
      if (typeof h !== "string" || !RE_SHA256_HEX.test(h)) {
        throw new Error(`${etiqueta} contiene hash SHA-256 inválido en nivel ${n}`);
      }
    }
  }
  // Verificar coherencia completa hojas <-> niveles <-> raizSha256
  const hojasNivel = arbol.niveles[nivelesEsperados - 1]!;
  for (let i = 0; i < NUM_CUBETAS_MERKLE; i++) {
    if (arbol.hojasCubetas[i] !== hojasNivel[i]) {
      throw new Error(`${etiqueta} inconsistencia entre hojasCubetas[${i}] y niveles`);
    }
  }
  for (let n = nivelesEsperados - 2; n >= 0; n--) {
    const nivel = arbol.niveles[n]!;
    const hijos = arbol.niveles[n + 1]!;
    for (let i = 0; i < nivel.length; i++) {
      const esperado = sha256Hex(`${DOMINIO_NODO_MERKLE_V1}:${n}:${i}:${hijos[i * 2]}:${hijos[i * 2 + 1]}`);
      if (nivel[i] !== esperado) {
        throw new Error(`${etiqueta} inconsistencia criptográfica en nodo Merkle [${n}][${i}]`);
      }
    }
  }
  if (arbol.raizSha256 !== arbol.niveles[0]![0]) {
    throw new Error(`${etiqueta} raizSha256 no coincide con niveles[0][0] (posible falsificación)`);
  }
}

/**
 * Compara dos árboles Merkle top-down podando subárboles idénticos para devolver únicamente
 * los índices de cubetas `[0..63]` que difieren entre dos nodos.
 */
export function detectarCubetasDiferentesMerkle(
  arbolA: ArbolMerkleCRDT,
  arbolB: ArbolMerkleCRDT,
): number[] {
  validarEstructuraArbolMerkle(arbolA, "arbolA");
  validarEstructuraArbolMerkle(arbolB, "arbolB");
  if (arbolA.raizSha256 === arbolB.raizSha256) {
    return [];
  }
  const nivelMax = arbolA.niveles.length - 1;
  const diferentes: number[] = [];

  function descender(nivel: number, indice: number): void {
    const hA = arbolA.niveles[nivel]?.[indice];
    const hB = arbolB.niveles[nivel]?.[indice];
    if (hA === hB) return; // Subárbol completo idéntico -> poda O(1)!
    if (nivel === nivelMax) {
      diferentes.push(indice);
      return;
    }
    descender(nivel + 1, indice * 2);
    descender(nivel + 1, indice * 2 + 1);
  }

  descender(0, 0);
  return diferentes;
}

/**
 * Extrae el delta mínimo (solo las entradas pertenecientes a las cubetas que difieren en el árbol Merkle,
 * omitiendo además las entradas cuya huella SHA-256 ya conoce el receptor si se suministra `huellasConocidas`).
 */
export function extraerDeltaMinimoCRDT(
  estadoOrigen: EstadoCRDT,
  arbolDestino: ArbolMerkleCRDT,
  huellasConocidasDestino?: ReadonlyMap<string, string>,
  limites?: LimitesFusionCRDT,
): DeltaMinimoCRDT {
  const lim = resolverLimites(limites);
  const mapaOrigen = extraerMapaValidadoDesdeEstado(estadoOrigen, lim);
  const arbolOrigen = construirArbolMerkleDesdeMapa(mapaOrigen);
  const cubetasDiff = detectarCubetasDiferentesMerkle(arbolOrigen, arbolDestino);

  if (cubetasDiff.length === 0) {
    return {
      version: 1,
      origenRaizSha256: arbolOrigen.raizSha256,
      cubetasIncluidas: [],
      entradas: [],
    };
  }

  const setDiff = new Set(cubetasDiff);
  const entradas: EntradaCRDT[] = [];
  const clavesOrdenadas = [...mapaOrigen.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const k of clavesOrdenadas) {
    if (!setDiff.has(cubetaMerkleDeClave(k))) continue;
    const ent = mapaOrigen.get(k)!;
    if (huellasConocidasDestino && huellasConocidasDestino.get(k) === ent.huella) continue;
    entradas.push(clonarEntradaCRDT(ent, lim));
  }

  return {
    version: 1,
    origenRaizSha256: arbolOrigen.raizSha256,
    cubetasIncluidas: cubetasDiff,
    entradas,
  };
}

/** Aplica un `DeltaMinimoCRDT` sobre un `EstadoCRDT` usando exactamente las mismas reglas del semirretículo. */
export function aplicarDeltaCRDT(
  estadoLocal: EstadoCRDT,
  delta: DeltaMinimoCRDT,
  limites?: LimitesFusionCRDT,
): EstadoCRDT {
  const lim = resolverLimites(limites);
  const deltaObj = validarObjetoPlanoSinPrototipo(delta, "delta CRDT");
  const clavesDeltaPermitidas = new Set(["version", "origenRaizSha256", "cubetasIncluidas", "entradas"]);
  for (const k of Object.keys(deltaObj)) {
    if (!clavesDeltaPermitidas.has(k)) {
      throw new Error(`campo no permitido en delta CRDT: «${k}»`);
    }
  }
  if (delta.version !== 1) {
    throw new Error(`versión de delta CRDT no soportada: ${String(delta.version)}`);
  }
  if (typeof delta.origenRaizSha256 !== "string" || !RE_SHA256_HEX.test(delta.origenRaizSha256)) {
    throw new Error("delta.origenRaizSha256 ausente o con formato SHA-256 inválido");
  }
  if (!Array.isArray(delta.cubetasIncluidas) || delta.cubetasIncluidas.length > NUM_CUBETAS_MERKLE) {
    throw new Error("delta.cubetasIncluidas inválido");
  }
  const cubetasValidas = new Set<number>();
  for (const c of delta.cubetasIncluidas) {
    if (typeof c !== "number" || !Number.isSafeInteger(c) || c < 0 || c >= NUM_CUBETAS_MERKLE) {
      throw new Error(`índice de cubeta Merkle fuera de rango [0..${NUM_CUBETAS_MERKLE - 1}]: ${String(c)}`);
    }
    if (cubetasValidas.has(c)) {
      throw new Error(`índice de cubeta Merkle duplicado en delta: ${c}`);
    }
    cubetasValidas.add(c);
  }
  if (!Array.isArray(delta.entradas)) {
    throw new Error("delta.entradas debe ser un arreglo");
  }
  if (delta.entradas.length > lim.maxEntradas) {
    throw new Error(`delta excede el límite de ${lim.maxEntradas} entradas`);
  }

  const mapaDelta = new Map<string, EntradaCRDT>();
  for (const cruda of delta.entradas) {
    const validada = validarYClonarEntrada(cruda, null, lim);
    const cubeta = cubetaMerkleDeClave(validada.clave);
    if (!cubetasValidas.has(cubeta)) {
      throw new Error(`entrada «${validada.clave}» (cubeta ${cubeta}) no pertenece a delta.cubetasIncluidas`);
    }
    const previa = mapaDelta.get(validada.clave);
    mapaDelta.set(validada.clave, previa ? elegirGanadorSemirreticulo(previa, validada) : validada);
  }
  const estadoDelta = construirEstadoDesdeMapa(mapaDelta, lim);
  return fusionarEstados(estadoLocal, estadoDelta, lim);
}

/** Serializa un `EstadoCRDT` de forma determinista y canónica. */
export function serializarEstadoCRDT(estado: EstadoCRDT, limites?: LimitesFusionCRDT): string {
  const lim = resolverLimites(limites);
  const mapa = extraerMapaValidadoDesdeEstado(estado, lim);
  return jsonCanonicoCRDT(construirEstadoDesdeMapa(mapa, lim));
}

/** Deserializa JSON no confiable verificando anti-prototype-pollution, huellas, raíz Merkle y límites duros. */
export function deserializarEstadoCRDT(jsonTexto: string, limites?: LimitesFusionCRDT): EstadoCRDT {
  const lim = resolverLimites(limites);
  if (typeof jsonTexto !== "string" || Buffer.byteLength(jsonTexto, "utf-8") > lim.maxBytesEstado) {
    throw new Error("JSON de estado CRDT inválido o excede tamaño máximo");
  }
  const parsed: unknown = JSON.parse(jsonTexto);
  const mapa = extraerMapaValidadoDesdeEstado(parsed, lim);
  return construirEstadoDesdeMapa(mapa, lim);
}

/**
 * Réplica local-first con estado (PC, móvil, equipo o nodo `133`) sobre el CRDT LWW+HLC+Tombstone+Merkle:
 * - Jamás resucita una clave con lápida irreversible (`tombstone`), ni localmente ni al fusionar.
 * - Mantiene reloj HLC acotado y expone sincronización delta mínima vía Merkle DAG.
 */
export class AlmacenCRDTLocalFirst {
  readonly nodoId: string;
  private readonly ahoraMs: () => number;
  private readonly limites: LimitesResueltos;
  private readonly maxDerivaFuturaMs: number;
  private reloj: MarcaTiempoHLC | null = null;
  private readonly mapa = new Map<string, EntradaCRDT>();

  constructor(opciones: {
    readonly nodoId: string;
    readonly ahoraMs?: () => number;
    readonly limites?: LimitesFusionCRDT;
    readonly maxDerivaFuturaMs?: number;
  }) {
    if (!opciones || typeof opciones !== "object") {
      throw new Error("opciones de AlmacenCRDTLocalFirst deben ser un objeto válido");
    }
    this.nodoId = validarNodoIdCRDT(opciones.nodoId);
    this.ahoraMs = opciones.ahoraMs ?? (() => Date.now());
    this.limites = resolverLimites(opciones.limites);
    const deriva = opciones.maxDerivaFuturaMs ?? MAX_DERIVA_FUTURA_HLC_DEFECTO_MS;
    if (!Number.isFinite(deriva) || deriva < 0) {
      throw new Error(`maxDerivaFuturaMs inválido: ${String(deriva)}`);
    }
    this.maxDerivaFuturaMs = Math.floor(deriva);
  }

  /** Escribe o actualiza una clave viva; falla cerrado si la clave ya tiene una lápida irreversible (`tombstone`). */
  escribir(
    clave: string,
    valor: unknown,
  ): { readonly ok: true; readonly entrada: EntradaCRDT } | { readonly ok: false; readonly motivo: string } {
    const k = validarClaveCRDT(clave);
    const actual = this.mapa.get(k);
    if (actual?.borrado) {
      return {
        ok: false,
        motivo: `clave «${k}» tiene lápida irreversible (tombstone): el olvido es permanente y no puede resucitar`,
      };
    }
    if (!actual && this.mapa.size + 1 > this.limites.maxEntradas) {
      return { ok: false, motivo: `almacén alcanzó el límite de ${this.limites.maxEntradas} entradas` };
    }
    const valorSeguro = clonarYValidarValorJson(valor, this.limites);
    const marca = avanzarHLC(this.reloj, Math.floor(this.ahoraMs()), this.nodoId);
    this.reloj = marca;

    const sinHuella: Omit<EntradaCRDT, "huella"> = {
      clave: k,
      borrado: false,
      valor: valorSeguro,
      marca,
    };
    const entrada: EntradaCRDT = { ...sinHuella, huella: calcularHuellaEntradaCRDT(sinHuella) };
    this.mapa.set(k, entrada);
    return { ok: true, entrada: validarYClonarEntrada(entrada, k, this.limites) };
  }

  /**
   * Emite una **lápida irreversible (`tombstone`)** para la clave (purgando su valor de inmediato).
   * Funciona incluso sobre claves todavía no vistas localmente para propagar olvido preventivo a réplicas antiguas.
   */
  borrar(clave: string, motivoLapida?: string): EntradaCRDT {
    const k = validarClaveCRDT(clave);
    if (!this.mapa.has(k) && this.mapa.size + 1 > this.limites.maxEntradas) {
      throw new Error(`almacén alcanzó el límite de ${this.limites.maxEntradas} entradas`);
    }
    if (motivoLapida !== undefined && (motivoLapida.length > 200 || RE_CONTROL.test(motivoLapida))) {
      throw new Error("motivoLapida inválido");
    }
    const marca = avanzarHLC(this.reloj, Math.floor(this.ahoraMs()), this.nodoId);
    this.reloj = marca;
    const sinHuella: Omit<EntradaCRDT, "huella"> = {
      clave: k,
      borrado: true,
      ...(motivoLapida !== undefined ? { motivoLapida } : {}),
      marca,
    };
    const lapida: EntradaCRDT = { ...sinHuella, huella: calcularHuellaEntradaCRDT(sinHuella) };
    this.mapa.set(k, lapida);
    return validarYClonarEntrada(lapida, k, this.limites);
  }

  obtener(clave: string): ValorJsonCRDT | undefined {
    if (typeof clave !== "string" || CLAVES_PROTOTIPO_PROHIBIDAS.has(clave)) return undefined;
    const ent = this.mapa.get(clave);
    if (!ent || ent.borrado) return undefined;
    return clonarYValidarValorJson(ent.valor ?? null, this.limites);
  }

  estaBorrado(clave: string): boolean {
    if (typeof clave !== "string" || CLAVES_PROTOTIPO_PROHIBIDAS.has(clave)) return false;
    return this.mapa.get(clave)?.borrado === true;
  }

  listarVivos(): Array<{ readonly clave: string; readonly valor: ValorJsonCRDT; readonly marca: MarcaTiempoHLC }> {
    const out: Array<{ readonly clave: string; readonly valor: ValorJsonCRDT; readonly marca: MarcaTiempoHLC }> = [];
    for (const k of [...this.mapa.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      const e = this.mapa.get(k)!;
      if (!e.borrado) {
        out.push({
          clave: e.clave,
          valor: clonarYValidarValorJson(e.valor ?? null, this.limites),
          marca: { ...e.marca },
        });
      }
    }
    return out;
  }

  listarLapidas(): EntradaCRDT[] {
    const out: EntradaCRDT[] = [];
    for (const k of [...this.mapa.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      const e = this.mapa.get(k)!;
      if (e.borrado) out.push(validarYClonarEntrada(e, k, this.limites));
    }
    return out;
  }

  exportarEstado(): EstadoCRDT {
    return construirEstadoDesdeMapa(this.mapa, this.limites);
  }

  obtenerArbolMerkle(): ArbolMerkleCRDT {
    return construirArbolMerkleDesdeMapa(this.mapa);
  }

  obtenerHuellasPorClave(): Map<string, string> {
    const out = new Map<string, string>();
    for (const [k, e] of this.mapa.entries()) out.set(k, e.huella);
    return out;
  }

  calcularDeltaPara(
    arbolRemoto: ArbolMerkleCRDT,
    huellasRemotas?: ReadonlyMap<string, string>,
  ): DeltaMinimoCRDT {
    return extraerDeltaMinimoCRDT(this.exportarEstado(), arbolRemoto, huellasRemotas, this.limites);
  }

  /** Fusiona un estado completo remoto sobre esta réplica rechazando entradas vivas con deriva futura excesiva. */
  fusionarEstadoRemoto(estadoRemoto: EstadoCRDT): EstadoCRDT {
    const mapaRemoto = extraerMapaValidadoDesdeEstado(estadoRemoto, this.limites);
    this.verificarDerivaFuturaEntradas(mapaRemoto.values());
    const fusionado = fusionarEstados(this.exportarEstado(), estadoRemoto, this.limites);
    this.reemplazarDesdeEstado(fusionado);
    return fusionado;
  }

  /** Aplica un delta mínimo remoto calculado mediante Merkle DAG rechazando entradas vivas con deriva futura excesiva. */
  aplicarDeltaRemoto(delta: DeltaMinimoCRDT): EstadoCRDT {
    if (delta && typeof delta === "object" && Array.isArray(delta.entradas)) {
      const validadas: EntradaCRDT[] = [];
      for (const cruda of delta.entradas) {
        validadas.push(validarYClonarEntrada(cruda, null, this.limites));
      }
      this.verificarDerivaFuturaEntradas(validadas);
    }
    const fusionado = aplicarDeltaCRDT(this.exportarEstado(), delta, this.limites);
    this.reemplazarDesdeEstado(fusionado);
    return fusionado;
  }

  private verificarDerivaFuturaEntradas(entradas: Iterable<EntradaCRDT>): void {
    const ahora = Math.floor(this.ahoraMs());
    const techoFuturo = ahora + this.maxDerivaFuturaMs;
    for (const ent of entradas) {
      if (!ent.borrado && ent.marca.fisicoMs > techoFuturo) {
        throw new Error(
          `entrada viva «${ent.clave}» rechazada por deriva futura excesiva en HLC (${ent.marca.fisicoMs} > ${techoFuturo})`,
        );
      }
    }
  }

  private reemplazarDesdeEstado(estado: EstadoCRDT): void {
    const ahora = Math.floor(this.ahoraMs());
    let maxMarca: MarcaTiempoHLC | null = this.reloj;
    this.mapa.clear();
    for (const k of Object.keys(estado.entradas)) {
      const ent = clonarEntradaCRDT(estado.entradas[k]!, this.limites);
      this.mapa.set(k, ent);
      if (!maxMarca || compararHLC(ent.marca, maxMarca) > 0) {
        maxMarca = ent.marca;
      }
    }
    if (maxMarca) {
      this.reloj = recibirHLC(this.reloj, maxMarca, ahora, this.nodoId, this.maxDerivaFuturaMs);
    }
  }
}
