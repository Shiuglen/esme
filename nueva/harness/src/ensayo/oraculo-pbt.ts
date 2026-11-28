// Motor determinista de Property-Based Testing (PBT) + Shrinking automático de Esme (0 dependencias).
// Clean-room inspirado en `fast-check` (MIT) y `Hypothesis` (MPL-2.0):
//  - PRNG reproducible por semilla (Xoshiro128** alimentado por SHA-256 / SplitMix32);
//  - Generadores composables con sesgo deliberado a bordes (`entero`, `booleano`, `flotanteBorde` con -0/NaN/Infinity,
//    `cadenaUnicode` con NFC/NFD/control/emoji/rutas, `arreglo`, `registroSeguro` sin `__proto__`, `tupla`, `unoDe`);
//  - Propiedades estándar (`idempotencia`, `idaYVuelta`, `monotonicidad`, `preservaLongitud`);
//  - Shrinking determinista hasta contraejemplo mínimo + semilla reproducible + sello SHA-256 verificable.
import { createHash } from "node:crypto";

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// =====================================================================================================================
// 1. PRNG determinista reproducible por semilla (Xoshiro128**)
// =====================================================================================================================

export type PrngDeterminista = {
  /** Devuelve entero sin signo en [0, 2^32 - 1]. */
  siguienteUint32(): number;
  /** Devuelve flotante uniforme en [0, 1). */
  siguienteFraccion(): number;
  /** Devuelve entero uniforme en [min, max] (ambos inclusive). */
  enteroEn(min: number, max: number): number;
  /** Devuelve booleano con probabilidad `prob` de `true` (por defecto 0.5). */
  booleano(prob?: number): boolean;
  /** Elige un elemento determinista de un arreglo no vacío. */
  elegir<T>(lista: readonly T[]): T;
  /** Crea un generador hijo independiente sin contaminar la secuencia padre. */
  bifurcar(etiqueta: string): PrngDeterminista;
};

function normalizarSemilla(semilla: number | string): string {
  if (typeof semilla === "string") {
    if (semilla.length === 0) throw new RangeError("la semilla PBT no puede ser una cadena vacía");
    return semilla;
  }
  if (!Number.isFinite(semilla)) {
    throw new RangeError(`semilla numérica PBT inválida: ${String(semilla)}`);
  }
  return String(Math.trunc(semilla));
}

function rotl32(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/** Crea un PRNG Xoshiro128** determinista a partir de una semilla numérica o textual. */
export function crearPrng(semilla: number | string): PrngDeterminista {
  const semillaStr = normalizarSemilla(semilla);
  const digest = createHash("sha256").update(`esme-pbt-v1:${semillaStr}`).digest();
  let s0 = digest.readUInt32BE(0);
  let s1 = digest.readUInt32BE(4);
  let s2 = digest.readUInt32BE(8);
  let s3 = digest.readUInt32BE(12);
  if ((s0 | s1 | s2 | s3) === 0) s0 = 0x9e3779b9;

  const siguienteUint32 = (): number => {
    const res = (rotl32(Math.imul(s1, 5) >>> 0, 7) * 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    s2 = (s2 ^ s0) >>> 0;
    s3 = (s3 ^ s1) >>> 0;
    s1 = (s1 ^ s2) >>> 0;
    s0 = (s0 ^ s3) >>> 0;
    s2 = (s2 ^ t) >>> 0;
    s3 = rotl32(s3, 11);
    return res;
  };

  const siguienteFraccion = (): number => siguienteUint32() / 4294967296;

  const enteroEn = (min: number, max: number): number => {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) {
      throw new RangeError(`rango entero inválido: [${min}, ${max}]`);
    }
    if (min === max) return min;
    const rango = max - min + 1;
    if (rango <= 4294967296) {
      // Rejection sampling sin sesgo de módulo
      const limite = Math.floor(4294967296 / rango) * rango;
      for (;;) {
        const u = siguienteUint32();
        if (u < limite) return min + (u % rango);
      }
    }
    // Rango > 2^32 (hasta rango completo de safe integers) usando aritmética exacta BigInt de 64 bits
    const rangoBig = BigInt(max) - BigInt(min) + 1n;
    const u64 = (BigInt(siguienteUint32()) << 32n) | BigInt(siguienteUint32());
    return Number(BigInt(min) + (u64 % rangoBig));
  };

  const booleano = (prob = 0.5): boolean => siguienteFraccion() < prob;

  const elegir = <T>(lista: readonly T[]): T => {
    if (lista.length === 0) throw new RangeError("no se puede elegir de una lista vacía");
    return lista[enteroEn(0, lista.length - 1)]!;
  };

  const bifurcar = (etiqueta: string): PrngDeterminista => {
    const a = siguienteUint32().toString(16);
    const b = siguienteUint32().toString(16);
    return crearPrng(`${semillaStr}:${etiqueta}:${a}:${b}`);
  };

  return { siguienteUint32, siguienteFraccion, enteroEn, booleano, elegir, bifurcar };
}

// =====================================================================================================================
// 2. Serialización canónica segura (soporta -0, NaN, Infinity, BigInt y ciclos) e igualdad profunda
// =====================================================================================================================

/** Serializa cualquier valor JS en una representación canónica determinista segura para SHA-256 y deduplicación de shrink. */
export function serializarValorPbt(valor: unknown, vistos: WeakSet<object> = new WeakSet()): string {
  if (valor === undefined) return '{"$t":"undefined"}';
  if (valor === null) return "null";
  if (typeof valor === "boolean") return valor ? "true" : "false";
  if (typeof valor === "string") return JSON.stringify(valor);
  if (typeof valor === "bigint") return `{"$t":"bigint","v":${JSON.stringify(valor.toString())}}`;
  if (typeof valor === "number") {
    if (Number.isNaN(valor)) return '{"$t":"number","v":"NaN"}';
    if (valor === Infinity) return '{"$t":"number","v":"Infinity"}';
    if (valor === -Infinity) return '{"$t":"number","v":"-Infinity"}';
    if (Object.is(valor, -0)) return '{"$t":"number","v":"-0"}';
    return JSON.stringify(valor);
  }
  if (typeof valor !== "object") return `{"$t":${JSON.stringify(typeof valor)}}`;
  if (vistos.has(valor)) return '{"$t":"ciclo"}';
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      return `[${valor.map((x) => serializarValorPbt(x, vistos)).join(",")}]`;
    }
    const obj = valor as Record<string, unknown>;
    const claves = Object.keys(obj).sort(cmpUtf16);
    return `{${claves.map((k) => `${JSON.stringify(k)}:${serializarValorPbt(obj[k], vistos)}`).join(",")}}`;
  } finally {
    vistos.delete(valor);
  }
}

/** Igualdad estructural profunda determinista (usa `Object.is` para distinguir `-0`/`+0` e igualar `NaN`). */
export function igualdadProfundaPbt(a: unknown, b: unknown, vistosA = new Map<object, number>(), vistosB = new Map<object, number>(), prof = 0): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (prof > 64) return false;
  const pa = vistosA.get(a);
  const pb = vistosB.get(b);
  if (pa !== undefined || pb !== undefined) return pa === pb;

  vistosA.set(a, prof);
  vistosB.set(b, prof);
  try {
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) {
        if (!igualdadProfundaPbt(a[i], b[i], vistosA, vistosB, prof + 1)) return false;
      }
      return true;
    }
    const oa = a as Record<string, unknown>;
    const ob = b as Record<string, unknown>;
    const ka = Object.keys(oa).sort(cmpUtf16);
    const kb = Object.keys(ob).sort(cmpUtf16);
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] !== kb[i]) return false;
      const k = ka[i]!;
      if (!igualdadProfundaPbt(oa[k], ob[k], vistosA, vistosB, prof + 1)) return false;
    }
    return true;
  } finally {
    vistosA.delete(a);
    vistosB.delete(b);
  }
}

// =====================================================================================================================
// 3. Arbitrarios y generadores con shrinking determinista
// =====================================================================================================================

export type Arbitrario<T> = {
  readonly nombre: string;
  generar(rng: PrngDeterminista, tamano: number): T;
  reducir(valor: T): Iterable<T>;
};

function definirPropiedadSegura(obj: Record<string, unknown>, clave: string, valor: unknown): void {
  if (CLAVES_PROTOTIPO_PROHIBIDAS.has(clave)) {
    throw new Error(`clave prohibida en registroSeguro: ${clave}`);
  }
  Object.defineProperty(obj, clave, {
    value: valor,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function* reducirEnteroHacia(valor: number, objetivo: number, min: number, max: number): Generator<number> {
  if (valor === objetivo) return;
  const emitidos = new Set<number>([valor]);
  const emitir = (n: number): number | null => {
    if (n < min || n > max || emitidos.has(n)) return null;
    emitidos.add(n);
    return n;
  };
  const o = emitir(objetivo);
  if (o !== null) yield o;

  let diff = valor - objetivo;
  while (Math.abs(diff) > 1) {
    diff = Math.trunc(diff / 2);
    const cand = emitir(valor - diff);
    if (cand !== null) yield cand;
  }
  const paso = emitir(valor > objetivo ? valor - 1 : valor + 1);
  if (paso !== null) yield paso;
}

/** Generador de enteros con sesgo a valores borde y shrinking binario hacia 0 (o extremo más cercano). */
export function entero(opciones: { readonly min?: number; readonly max?: number } = {}): Arbitrario<number> {
  const min = opciones.min ?? -100_000;
  const max = opciones.max ?? 100_000;
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) {
    throw new RangeError(`entero: rango inválido [${min}, ${max}]`);
  }
  const objetivo = min <= 0 && max >= 0 ? 0 : min > 0 ? min : max;
  const bordes = [0, 1, -1, 2, -2, min, max, Math.trunc((min + max) / 2)]
    .filter((v, idx, arr) => v >= min && v <= max && arr.indexOf(v) === idx);

  return {
    nombre: `entero(${min}..${max})`,
    generar(rng, tamano) {
      if (bordes.length > 0 && rng.booleano(0.22)) {
        return rng.elegir(bordes);
      }
      // En tamaños pequeños acota alrededor de `objetivo` para encontrar bugs chicos pronto
      const escala = Math.max(4, Math.min(max - min, Math.round((tamano + 1) * 8)));
      if (rng.booleano(0.5)) {
        const lo = Math.max(min, objetivo - escala);
        const hi = Math.min(max, objetivo + escala);
        return rng.enteroEn(lo, hi);
      }
      return rng.enteroEn(min, max);
    },
    *reducir(valor) {
      if (typeof valor !== "number" || !Number.isSafeInteger(valor) || valor < min || valor > max) return;
      yield* reducirEnteroHacia(valor, objetivo, min, max);
    },
  };
}

/** Generador booleano (shrink `true` → `false`). */
export function booleano(): Arbitrario<boolean> {
  return {
    nombre: "booleano",
    generar(rng) {
      return rng.booleano(0.5);
    },
    *reducir(valor) {
      if (typeof valor !== "boolean") return;
      if (valor) yield false;
    },
  };
}

/** Generador de flotantes IEEE-754 con bordes extremos (`-0`, `NaN`, `±Infinity`, `EPSILON`, subnormales). */
export function flotanteBorde(opciones: {
  readonly incluirNaN?: boolean;
  readonly incluirInfinito?: boolean;
  readonly incluirMenosCero?: boolean;
  readonly min?: number;
  readonly max?: number;
} = {}): Arbitrario<number> {
  const incluirNaN = opciones.incluirNaN ?? true;
  const incluirInfinito = opciones.incluirInfinito ?? true;
  const incluirMenosCero = opciones.incluirMenosCero ?? true;
  const min = opciones.min ?? -1e6;
  const max = opciones.max ?? 1e6;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    throw new RangeError(`flotanteBorde: rango inválido [${min}, ${max}]`);
  }

  const especiales: number[] = [];
  if (incluirMenosCero && min <= 0 && max >= 0) especiales.push(-0);
  if (min <= 0 && max >= 0) especiales.push(0);
  if (incluirNaN) especiales.push(Number.NaN);
  if (incluirInfinito) especiales.push(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
  for (const x of [1, -1, 0.5, -0.5, Number.EPSILON, -Number.EPSILON, Number.MIN_VALUE, 0.1 + 0.2, min, max]) {
    if (x >= min && x <= max) especiales.push(x);
  }

  const objetivo = min <= 0 && max >= 0 ? 0 : min > 0 ? min : max;

  return {
    nombre: `flotanteBorde(${min}..${max})`,
    generar(rng) {
      if (especiales.length > 0 && rng.booleano(0.35)) {
        return rng.elegir(especiales);
      }
      const u = rng.siguienteFraccion();
      const span = max - min;
      // Evita desbordamiento IEEE-754 cuando `max - min > Number.MAX_VALUE` (ej. [-1e308, 1e308])
      const bruto = Number.isFinite(span) ? min + u * span : min * (1 - u) + max * u;
      return Math.min(max, Math.max(min, bruto));
    },
    *reducir(valor) {
      if (typeof valor !== "number") return;
      if (Number.isNaN(valor)) {
        if (!incluirNaN) return;
        yield objetivo;
        if (1 >= min && 1 <= max) yield 1;
        if (-1 >= min && -1 <= max) yield -1;
        return;
      }
      if (!Number.isFinite(valor)) {
        if (!incluirInfinito) return;
        yield objetivo;
        if (1 >= min && 1 <= max) yield 1;
        if (-1 >= min && -1 <= max) yield -1;
        return;
      }
      if (valor < min || valor > max) return;
      if (Object.is(valor, -0)) {
        if (!incluirMenosCero) return;
        yield 0;
        return;
      }
      if (valor === objetivo) return;
      yield objetivo;
      const truncado = Math.trunc(valor);
      if (truncado !== valor && truncado >= min && truncado <= max && truncado !== objetivo) {
        yield truncado;
      }
      const mitad = objetivo / 2 + valor / 2;
      if (Number.isFinite(mitad) && mitad !== valor && mitad !== objetivo && mitad >= min && mitad <= max) {
        yield mitad;
      }
    },
  };
}

const MUESTRAS_UNICODE_BORDE: readonly string[] = [
  "",
  " ",
  "\t\r\n",
  "\0",
  "\u00e9", // NFC é
  "e\u0301", // NFD e + combining acute
  "cafe\u0301",
  "caf\u00e9",
  "🚀",
  "👨‍👩‍👧‍👦",
  "مرحبا\u202eabc",
  "日本語テスト",
  "\x1b[31mrojo\x1b[0m",
  "__proto__",
  "constructor",
];

const MUESTRAS_RUTAS_BORDE: readonly string[] = [
  "../etc/passwd",
  "a/./b/../c",
  "/etc/shadow",
  "C:\\Windows\\System32",
  "archivo\0.txt",
  ".env",
  "~/.ssh/id_rsa",
];

const ALFABETO_UNICODE: readonly string[] = [
  ..."abcdefghijklmnopqrstuvwxyz0123456789_-./ ",
  "á", "é", "ñ", "ü", "e\u0301", "🚀", "🧪", "中", "Ω", "\t", "\n",
];

/** Generador de cadenas Unicode (NFC/NFD, control, emoji/pares sustitutos, RTL y rutas) con shrinking por puntos de código. */
export function cadenaUnicode(opciones: {
  readonly minLongitud?: number;
  readonly maxLongitud?: number;
  readonly incluirRutas?: boolean;
  readonly incluirControl?: boolean;
} = {}): Arbitrario<string> {
  const minLongitud = opciones.minLongitud ?? 0;
  const maxLongitud = opciones.maxLongitud ?? 32;
  const incluirRutas = opciones.incluirRutas ?? true;
  const incluirControl = opciones.incluirControl ?? true;
  if (!Number.isInteger(minLongitud) || !Number.isInteger(maxLongitud) || minLongitud < 0 || minLongitud > maxLongitud) {
    throw new RangeError(`cadenaUnicode: longitudes inválidas [${minLongitud}, ${maxLongitud}]`);
  }

  const poolMuestras = [
    ...MUESTRAS_UNICODE_BORDE.filter((s) => incluirControl || !/[\x00-\x1f]/.test(s)),
    ...(incluirRutas ? MUESTRAS_RUTAS_BORDE.filter((s) => incluirControl || !s.includes("\0")) : []),
  ].filter((s) => {
    const n = Array.from(s).length;
    return n >= minLongitud && n <= maxLongitud;
  });

  const alfabeto = incluirControl ? ALFABETO_UNICODE : ALFABETO_UNICODE.filter((c) => !/[\x00-\x1f]/.test(c));

  return {
    nombre: `cadenaUnicode(${minLongitud}..${maxLongitud})`,
    generar(rng, tamano) {
      if (poolMuestras.length > 0 && rng.booleano(0.3)) {
        return rng.elegir(poolMuestras);
      }
      const tope = Math.min(maxLongitud, Math.max(minLongitud, Math.min(maxLongitud, tamano + 4)));
      const len = rng.enteroEn(minLongitud, tope);
      let out = "";
      for (let i = 0; i < len; i++) {
        out += rng.elegir(alfabeto);
      }
      return out;
    },
    *reducir(valor) {
      if (typeof valor !== "string") return;
      const chars = Array.from(valor);
      if (chars.length === 0 || chars.length < minLongitud || chars.length > maxLongitud) return;
      const emitidos = new Set<string>([valor]);
      const emitir = (s: string): string | null => {
        if (emitidos.has(s) || Array.from(s).length < minLongitud) return null;
        emitidos.add(s);
        return s;
      };

      if (minLongitud === 0) {
        const v = emitir("");
        if (v !== null) yield v;
      }

      // Reducción por mitades (delta debugging)
      if (chars.length > minLongitud) {
        const mitad = Math.max(minLongitud, Math.floor(chars.length / 2));
        const izq = emitir(chars.slice(0, mitad).join(""));
        if (izq !== null) yield izq;
        const der = emitir(chars.slice(chars.length - mitad).join(""));
        if (der !== null) yield der;
        for (let i = 0; i < chars.length; i++) {
          const sinUno = emitir([...chars.slice(0, i), ...chars.slice(i + 1)].join(""));
          if (sinUno !== null) yield sinUno;
        }
      }

      // Simplificación de caracteres complejos hacia ASCII mínimo `"a"`
      for (let i = 0; i < chars.length; i++) {
        if (chars[i] !== "a") {
          const copia = chars.slice();
          copia[i] = "a";
          const simp = emitir(copia.join(""));
          if (simp !== null) yield simp;
        }
      }
    },
  };
}

/** Generador de arreglos con shrinking delta-debugging (mitades, borrado por elemento y reducción elemento a elemento). */
export function arreglo<T>(
  elemento: Arbitrario<T>,
  opciones: { readonly minLongitud?: number; readonly maxLongitud?: number } = {},
): Arbitrario<T[]> {
  const minLongitud = opciones.minLongitud ?? 0;
  const maxLongitud = opciones.maxLongitud ?? 20;
  if (!Number.isInteger(minLongitud) || !Number.isInteger(maxLongitud) || minLongitud < 0 || minLongitud > maxLongitud) {
    throw new RangeError(`arreglo: longitudes inválidas [${minLongitud}, ${maxLongitud}]`);
  }

  return {
    nombre: `arreglo(${elemento.nombre}, ${minLongitud}..${maxLongitud})`,
    generar(rng, tamano) {
      const tope = Math.min(maxLongitud, Math.max(minLongitud, Math.min(maxLongitud, Math.floor(tamano / 2) + 4)));
      const len = rng.enteroEn(minLongitud, tope);
      const out: T[] = [];
      for (let i = 0; i < len; i++) {
        out.push(elemento.generar(rng, tamano));
      }
      return out;
    },
    *reducir(valor) {
      if (!Array.isArray(valor) || valor.length < minLongitud || valor.length > maxLongitud) return;
      if (valor.length > minLongitud) {
        if (minLongitud === 0) yield [];
        const mitad = Math.max(minLongitud, Math.floor(valor.length / 2));
        if (mitad < valor.length) {
          yield valor.slice(0, mitad);
          yield valor.slice(valor.length - mitad);
        }
        for (let i = 0; i < valor.length; i++) {
          yield [...valor.slice(0, i), ...valor.slice(i + 1)];
        }
      }
      for (let i = 0; i < valor.length; i++) {
        for (const reducido of elemento.reducir(valor[i]!)) {
          const copia = valor.slice();
          copia[i] = reducido;
          yield copia;
        }
      }
    },
  };
}

/** Generador de tupla fija con shrinking coordinado componente a componente. */
export function tupla<A, B>(arbA: Arbitrario<A>, arbB: Arbitrario<B>): Arbitrario<[A, B]> {
  return {
    nombre: `tupla(${arbA.nombre}, ${arbB.nombre})`,
    generar(rng, tamano) {
      return [arbA.generar(rng, tamano), arbB.generar(rng, tamano)];
    },
    *reducir(valor) {
      if (!Array.isArray(valor) || valor.length !== 2) return;
      const [a, b] = valor;
      for (const a2 of arbA.reducir(a)) yield [a2, b];
      for (const b2 of arbB.reducir(b)) yield [a, b2];
    },
  };
}

function esTipoCompatibleShrink(origen: unknown, candidato: unknown): boolean {
  if (typeof origen !== typeof candidato) return false;
  if (origen === null || candidato === null) return origen === candidato;
  if (Array.isArray(origen) !== Array.isArray(candidato)) return false;
  return true;
}

/** Generador que elige entre varios arbitrarios, preservando el tipo al reducir en uniones heterogéneas. */
export function unoDe<T>(arbitrarios: readonly Arbitrario<T>[]): Arbitrario<T> {
  if (arbitrarios.length === 0) throw new RangeError("unoDe requiere al menos un arbitrario");
  return {
    nombre: `unoDe(${arbitrarios.map((a) => a.nombre).join("|")})`,
    generar(rng, tamano) {
      return rng.elegir(arbitrarios).generar(rng, tamano);
    },
    *reducir(valor) {
      const emitidos = new Set<string>([serializarValorPbt(valor)]);
      for (const arb of arbitrarios) {
        try {
          for (const red of arb.reducir(valor)) {
            if (!esTipoCompatibleShrink(valor, red)) continue;
            const clave = serializarValorPbt(red);
            if (emitidos.has(clave)) continue;
            emitidos.add(clave);
            yield red;
          }
        } catch {
          // Arbitrario incompatible con este valor de la unión: omitir de forma segura.
        }
      }
    },
  };
}

/**
 * Generador de registros tipados seguros: rechaza explícitamente claves de prototipo
 * (`__proto__`, `prototype`, `constructor`) y construye objetos sin contaminación de prototipo.
 */
export function registroSeguro<T extends Record<string, unknown>>(esquema: {
  readonly [K in keyof T]: Arbitrario<T[K]>;
}): Arbitrario<T> {
  const proto = Object.getPrototypeOf(esquema);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error("esquema de registroSeguro con prototipo alterado no permitido");
  }
  const claves = Object.keys(esquema).sort(cmpUtf16) as (keyof T & string)[];
  for (const k of claves) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
      throw new Error(`clave de prototipo prohibida en registroSeguro: ${k}`);
    }
  }

  return {
    nombre: `registroSeguro({${claves.join(",")}})`,
    generar(rng, tamano) {
      const obj: Record<string, unknown> = {};
      for (const k of claves) {
        definirPropiedadSegura(obj, k, esquema[k].generar(rng, tamano));
      }
      return obj as T;
    },
    *reducir(valor) {
      if (valor === null || typeof valor !== "object" || Array.isArray(valor)) return;
      for (const k of claves) {
        if (!Object.prototype.hasOwnProperty.call(valor, k)) return;
      }
      for (const k of claves) {
        for (const red of esquema[k].reducir(valor[k])) {
          const copia: Record<string, unknown> = {};
          for (const k2 of claves) {
            definirPropiedadSegura(copia, k2, k2 === k ? red : valor[k2]);
          }
          yield copia as T;
        }
      }
    },
  };
}

// =====================================================================================================================
// 4. Propiedades estándar PBT
// =====================================================================================================================

/** Propiedad de idempotencia: `f(f(x)) === f(x)`. */
export function idempotencia<T>(
  fn: (x: T) => T,
  eq: (a: T, b: T) => boolean = igualdadProfundaPbt,
): (x: T) => boolean {
  return (x: T) => {
    const una = fn(x);
    const dos = fn(una);
    return eq(dos, una);
  };
}

/** Propiedad de ida y vuelta (round-trip): `decodificar(codificar(x)) === x`. */
export function idaYVuelta<A, B>(
  codificar: (a: A) => B,
  decodificar: (b: B) => A,
  eq: (a: A, b: A) => boolean = igualdadProfundaPbt,
): (x: A) => boolean {
  return (x: A) => eq(decodificar(codificar(x)), x);
}

function comparadorSeguroPbt<T>(a: T, b: T): number {
  if ((typeof a === "number" && Number.isNaN(a)) || (typeof b === "number" && Number.isNaN(b))) {
    return Number.NaN;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Propiedad de monotonicidad no decreciente sobre un par `[a, b]`: si `a <= b` entonces `f(a) <= f(b)` (falla ante `NaN`). */
export function monotonicidad<A, B>(
  fn: (x: A) => B,
  compararA: (a: A, b: A) => number = comparadorSeguroPbt,
  compararB: (a: B, b: B) => number = comparadorSeguroPbt,
): (par: readonly [A, A]) => boolean {
  return ([a, b]) => {
    const cmpIn = compararA(a, b);
    if (Number.isNaN(cmpIn)) return false;
    const [menor, mayor] = cmpIn <= 0 ? [a, b] : [b, a];
    const fMenor = fn(menor);
    const fMayor = fn(mayor);
    if ((typeof fMenor === "number" && Number.isNaN(fMenor)) || (typeof fMayor === "number" && Number.isNaN(fMayor))) {
      return false;
    }
    const cmpOut = compararB(fMenor, fMayor);
    return Number.isFinite(cmpOut) && cmpOut <= 0;
  };
}

/** Propiedad de preservación de longitud: `fn(xs).length === xs.length`. */
export function preservaLongitud<T, U>(fn: (xs: readonly T[]) => readonly U[]): (xs: readonly T[]) => boolean {
  return (xs) => fn(xs).length === xs.length;
}

// =====================================================================================================================
// 5. Ejecutor PBT con shrinking determinista y sello SHA-256
// =====================================================================================================================

export type OpcionesPropiedadPbt<T> = {
  readonly nombre: string;
  readonly arbitrario: Arbitrario<T>;
  readonly propiedad: (entrada: T) => boolean | void | Promise<boolean | void>;
  readonly semilla?: number | string;
  readonly iteraciones?: number;
  readonly maxPasosShrink?: number;
  readonly ejemplosFijos?: readonly T[];
};

export type ResultadoPropiedadPbt<T> = {
  readonly version: 1;
  readonly nombre: string;
  readonly paso: boolean;
  readonly semilla: string;
  readonly iteracionesSolicitadas: number;
  readonly iteracionesEjecutadas: number;
  readonly contraejemploInicial?: T;
  readonly contraejemploMinimo?: T;
  readonly error?: string;
  readonly pasosShrink: number;
  readonly intentosShrink: number;
  readonly selloSha256: string;
};

function calcularSelloPbt<T>(res: Omit<ResultadoPropiedadPbt<T>, "selloSha256">): string {
  return createHash("sha256")
    .update(
      serializarValorPbt({
        version: res.version,
        nombre: res.nombre,
        paso: res.paso,
        semilla: res.semilla,
        iteracionesSolicitadas: res.iteracionesSolicitadas,
        iteracionesEjecutadas: res.iteracionesEjecutadas,
        contraejemploInicial: res.contraejemploInicial,
        contraejemploMinimo: res.contraejemploMinimo,
        error: res.error,
        pasosShrink: res.pasosShrink,
        intentosShrink: res.intentosShrink,
      }),
    )
    .digest("hex");
}

/** Verifica criptográficamente el sello SHA-256 de un `ResultadoPropiedadPbt`. */
export function verificarSelloPbt<T>(res: ResultadoPropiedadPbt<T>): { readonly valido: boolean; readonly motivo?: string } {
  const { selloSha256, ...resto } = res;
  const esperado = calcularSelloPbt(resto);
  if (esperado !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 del resultado PBT no coincide" };
  }
  return { valido: true };
}

async function evaluarCaso<T>(
  propiedad: (entrada: T) => boolean | void | Promise<boolean | void>,
  entrada: T,
): Promise<{ readonly fallo: boolean; readonly error?: string }> {
  try {
    const res = await propiedad(entrada);
    if (res === false) return { fallo: true, error: "la propiedad devolvió false" };
    return { fallo: false };
  } catch (err) {
    return { fallo: true, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Ejecuta una propiedad PBT de forma 100 % determinista por `semilla` y, ante el primer fallo,
 * realiza *shrinking* automático hasta el contraejemplo mínimo reproducible + sello SHA-256.
 */
export async function ejecutarPropiedadPbt<T>(o: OpcionesPropiedadPbt<T>): Promise<ResultadoPropiedadPbt<T>> {
  if (!o.nombre.trim()) throw new Error("el nombre de la propiedad PBT no puede estar vacío");
  const semillaStr = normalizarSemilla(o.semilla ?? 20261128);
  const iteraciones = o.iteraciones ?? 100;
  const maxPasosShrink = o.maxPasosShrink ?? 500;
  if (!Number.isInteger(iteraciones) || iteraciones < 1 || iteraciones > 100_000) {
    throw new RangeError(`iteraciones PBT inválidas (1..100000): ${String(iteraciones)}`);
  }
  if (!Number.isInteger(maxPasosShrink) || maxPasosShrink < 0 || maxPasosShrink > 50_000) {
    throw new RangeError(`maxPasosShrink inválido (0..50000): ${String(maxPasosShrink)}`);
  }

  const rng = crearPrng(semillaStr);
  let iteracionesEjecutadas = 0;
  let falloInicial: { readonly entrada: T; readonly error: string } | null = null;

  // 1. Ejemplos fijos de regresión (si los hay)
  for (const ejemplo of o.ejemplosFijos ?? []) {
    iteracionesEjecutadas++;
    const ev = await evaluarCaso(o.propiedad, ejemplo);
    if (ev.fallo) {
      falloInicial = { entrada: ejemplo, error: ev.error ?? "fallo de propiedad" };
      break;
    }
  }

  // 2. Generación determinista escalando gradualmente el tamaño (0..30)
  if (falloInicial === null) {
    for (let i = 0; i < iteraciones; i++) {
      const tamano = Math.min(30, Math.floor((i * 30) / Math.max(1, iteraciones - 1)));
      const entrada = o.arbitrario.generar(rng, tamano);
      iteracionesEjecutadas++;
      const ev = await evaluarCaso(o.propiedad, entrada);
      if (ev.fallo) {
        falloInicial = { entrada, error: ev.error ?? "fallo de propiedad" };
        break;
      }
    }
  }

  if (falloInicial === null) {
    const base: Omit<ResultadoPropiedadPbt<T>, "selloSha256"> = {
      version: 1,
      nombre: o.nombre,
      paso: true,
      semilla: semillaStr,
      iteracionesSolicitadas: iteraciones,
      iteracionesEjecutadas,
      pasosShrink: 0,
      intentosShrink: 0,
    };
    return { ...base, selloSha256: calcularSelloPbt(base) };
  }

  // 3. Shrinking determinista greedy hasta punto fijo (acotado por maxPasosShrink)
  let mejor = falloInicial.entrada;
  let errorFinal = falloInicial.error;
  let pasosShrink = 0;
  let intentosShrink = 0;
  const maxIntentos = Math.max(maxPasosShrink * 8, 200);
  const visitados = new Set<string>([serializarValorPbt(mejor)]);

  while (pasosShrink < maxPasosShrink && intentosShrink < maxIntentos) {
    let mejoro = false;
    for (const candidato of o.arbitrario.reducir(mejor)) {
      if (intentosShrink >= maxIntentos) break;
      const clave = serializarValorPbt(candidato);
      if (visitados.has(clave)) continue;
      visitados.add(clave);
      intentosShrink++;
      const ev = await evaluarCaso(o.propiedad, candidato);
      if (ev.fallo) {
        mejor = candidato;
        errorFinal = ev.error ?? errorFinal;
        pasosShrink++;
        mejoro = true;
        break;
      }
    }
    if (!mejoro) break;
  }

  const base: Omit<ResultadoPropiedadPbt<T>, "selloSha256"> = {
    version: 1,
    nombre: o.nombre,
    paso: false,
    semilla: semillaStr,
    iteracionesSolicitadas: iteraciones,
    iteracionesEjecutadas,
    contraejemploInicial: falloInicial.entrada,
    contraejemploMinimo: mejor,
    error: errorFinal,
    pasosShrink,
    intentosShrink,
  };
  return { ...base, selloSha256: calcularSelloPbt(base) };
}
