// Envoltorio endurecido y zero-eval sobre `@earendil-works/pi-schema` (MIT, 0 `eval`, 0 `new Function`):
// - Compila y valida JSON Schema Draft 2020-12 y Draft 7 en cierres JS puros compatibles con CSP estricta.
// - Soporta `coerce: true` opt-in e inmutable (jamás muta el objeto de entrada del llamador).
// - Protección fail-closed contra prototype pollution (`__proto__`, `constructor`, `prototype`),
//   profundidad excesiva, explosión de nodos, ciclos, números no finitos, `$ref` externos/colgantes
//   y patrones regex vulnerables a ReDoS en esquemas no confiables.
import {
  compile,
  type CoercingValidator,
  type CompileOptions,
  type FormatCheck,
  type JsonSchema,
  type ValidationError,
  type Validator,
} from "@earendil-works/pi-schema";
import { formats as formatosEstandar } from "@earendil-works/pi-schema/formats";

export const MAX_PROFUNDIDAD_ESQUEMA_DEFECTO = 32;
export const MAX_PROFUNDIDAD_ESQUEMA_TOPE = 64;
export const MAX_NODOS_ESQUEMA_DEFECTO = 2048;
export const MAX_NODOS_ESQUEMA_TOPE = 8192;
export const MAX_PROFUNDIDAD_VALOR_DEFECTO = 32;
export const MAX_PROFUNDIDAD_VALOR_TOPE = 64;
export const MAX_NODOS_VALOR_DEFECTO = 10_000;
export const MAX_LONGITUD_PATRON_REGEX = 512;

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_REF_EXTERNO = /^(?:https?|file|ftp|data|javascript):/i;

/**
 * Analizador O(n) con pila de grupos para detectar patrones regex vulnerables a ReDoS:
 * cuantificadores anidados a cualquier profundidad de paréntesis (`((a+))+`, `(((a*)*))`, `(a|aa)+`, `(.+){2,}`)
 * o sintaxis inválida.
 */
function esPatronRegexPeligroso(pat: string): boolean {
  if (pat.length > MAX_LONGITUD_PATRON_REGEX) return true;
  try {
    // eslint-disable-next-line no-new -- validación de sintaxis regex en tiempo de compilación de esquema
    new RegExp(pat);
  } catch {
    return true;
  }

  const pila: Array<{ tieneCuantificador: boolean; tieneAlternancia: boolean }> = [];
  let enClase = false;
  let ultimoGrupo: { tieneCuantificador: boolean; tieneAlternancia: boolean } | null = null;

  for (let i = 0; i < pat.length; i++) {
    const ch = pat[i]!;
    if (ch === "\\") {
      const sig = pat[i + 1];
      // Backreference dentro de grupo puede amplificar backtracking
      if (!enClase && sig && sig >= "1" && sig <= "9" && pila.length > 0) {
        pila[pila.length - 1]!.tieneCuantificador = true;
      }
      i += 1;
      ultimoGrupo = null;
      continue;
    }
    if (enClase) {
      if (ch === "]") enClase = false;
      continue;
    }
    if (ch === "[") {
      enClase = true;
      ultimoGrupo = null;
      continue;
    }
    if (ch === "(") {
      pila.push({ tieneCuantificador: false, tieneAlternancia: false });
      ultimoGrupo = null;
      continue;
    }
    if (ch === "|") {
      if (pila.length > 0) pila[pila.length - 1]!.tieneAlternancia = true;
      ultimoGrupo = null;
      continue;
    }
    if (ch === ")") {
      const cerrado = pila.pop() ?? null;
      if (cerrado && pila.length > 0) {
        if (cerrado.tieneCuantificador) pila[pila.length - 1]!.tieneCuantificador = true;
        if (cerrado.tieneAlternancia) pila[pila.length - 1]!.tieneAlternancia = true;
      }
      ultimoGrupo = cerrado;
      continue;
    }

    // Detectar cuantificador repetitivo (>1 iteración): `*`, `+`, `{m,}`, `{m,n}` con n>=2 o `{n}` con n>=2
    let esRepeticionMultiple = false;
    if (ch === "*" || ch === "+") {
      esRepeticionMultiple = true;
    } else if (ch === "{") {
      const mLlave = /^\{(\d+)(?:,(\d*))?\}/.exec(pat.slice(i));
      if (mLlave) {
        const minN = Number.parseInt(mLlave[1]!, 10);
        const maxStr = mLlave[2];
        if (maxStr === undefined) {
          esRepeticionMultiple = minN >= 2;
        } else if (maxStr === "") {
          esRepeticionMultiple = true; // {m,} sin tope superior
        } else {
          esRepeticionMultiple = Number.parseInt(maxStr, 10) >= 2;
        }
        i += mLlave[0].length - 1;
      }
    }

    if (esRepeticionMultiple) {
      if (ultimoGrupo && (ultimoGrupo.tieneCuantificador || ultimoGrupo.tieneAlternancia)) {
        return true;
      }
      if (pila.length > 0) {
        pila[pila.length - 1]!.tieneCuantificador = true;
      }
    }
    if (ch !== "?") {
      ultimoGrupo = null;
    }
  }
  return false;
}

// Redactor compartido (sin ciclos de importación dentro de `src/ecosistema/`)
const RE_NOMBRE_CLAVE_SECRETA_ECO =
  /^(?:authorization|auth|cookie|set-cookie|bearer|jwt|credential|credentials|x-(?:api|auth)-(?:key|token)|[A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|secret[_-]?key|auth[_-]?key|signing[_-]?key))$/i;
const RE_PEM_PRIVADA_ECO = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi;
const RE_URL_CREDS_ECO = /\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^/\s:@]+):([^/\s@]+)@/gi;
const RE_KV_SECRETO_ECO =
  /(["']?)\b(x-(?:api|auth)-key|[A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|secret[_-]?key|auth[_-]?key|signing[_-]?key))\b\1\s*([=:])\s*(?:(["'])([^"'\r\n]{4,})\4|([^\s"',;}\]]{4,}))/gi;
const RE_SECRETOS_ECO: readonly RegExp[] = [
  /\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{12,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}\b/gi,
];

export function redactarSecretosEcosistema(texto: string): string {
  let out = String(texto ?? "").replace(RE_PEM_PRIVADA_ECO, "[SECRETO_REDACTADO]");
  out = out.replace(RE_URL_CREDS_ECO, "$1$2:[SECRETO_REDACTADO]@");
  out = out.replace(
    RE_KV_SECRETO_ECO,
    (_m, qK: string, clave: string, sep: string, qV?: string) => {
      const q = qV ?? "";
      return `${qK}${clave}${qK}${sep}${q}[SECRETO_REDACTADO]${q}`;
    },
  );
  for (const re of RE_SECRETOS_ECO) {
    out = out.replace(re, "[SECRETO_REDACTADO]");
  }
  return out;
}

export function contieneSecretoTexto(texto: string): boolean {
  const s = String(texto ?? "");
  return redactarSecretosEcosistema(s) !== s;
}

export function redactarObjetoEcosistema(valor: unknown, vistos: WeakSet<object> = new WeakSet(), prof = 0): unknown {
  if (prof > 32) return "[PROFUNDIDAD_MAXIMA]";
  if (typeof valor === "string") return redactarSecretosEcosistema(valor);
  if (valor === null || typeof valor !== "object") return valor;
  if (vistos.has(valor)) return "[CICLO]";
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.map((x) => redactarObjetoEcosistema(x, vistos, prof + 1));
    }
    const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    const obj = valor as Record<string, unknown>;
    for (const k of Object.keys(obj)) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) continue;
      const kLimpia = redactarSecretosEcosistema(k);
      if (RE_NOMBRE_CLAVE_SECRETA_ECO.test(k) && obj[k] !== null && obj[k] !== undefined) {
        out[kLimpia] = "[SECRETO_REDACTADO]";
      } else {
        out[kLimpia] = redactarObjetoEcosistema(obj[k], vistos, prof + 1);
      }
    }
    return out;
  } finally {
    vistos.delete(valor);
  }
}

export interface ErrorValidacionPiSchema {
  readonly path: string;
  readonly keyword: string;
  readonly message: string;
}

export type ResultadoValidacionPiSchema<T = unknown> =
  | { readonly ok: true; readonly value: T; readonly errores: readonly [] }
  | { readonly ok: false; readonly errores: readonly ErrorValidacionPiSchema[] };

export interface OpcionesValidadorPiSchema {
  readonly draft?: "2020-12" | "7";
  /** Habilita coerción inmutable opt-in (`parse()`). Por defecto `false` (estricto). */
  readonly coerce?: boolean;
  /** Comprueba `format` con los formatos estándar de Draft 2020-12/7 (por defecto `true`). */
  readonly validarFormatos?: boolean;
  readonly formatosExtra?: Readonly<Record<string, FormatCheck>>;
  readonly esquemasRef?: Readonly<Record<string, JsonSchema>>;
  /** Por defecto `"reject"` (fail-closed ante `$ref` colgantes en esquemas no confiables). */
  readonly unresolvedRefs?: "throw" | "reject";
  readonly maxProfundidadEsquema?: number;
  readonly maxNodosEsquema?: number;
  readonly maxProfundidadValor?: number;
  readonly maxNodosValor?: number;
  /** Por defecto `false`: rechaza `$ref` con esquemas `http://`, `https://`, `file://`, etc. */
  readonly permitirRefsExternos?: boolean;
}

export interface MetadatosValidadorPiSchema {
  readonly draft: "2020-12" | "7";
  readonly coerce: boolean;
  readonly zeroEval: true;
  readonly nodosEsquema: number;
  readonly profundidadEsquema: number;
}

export interface ValidadorPiSchema<T = unknown> {
  readonly check: (valor: unknown) => valor is T;
  readonly validate: (valor: unknown) => ResultadoValidacionPiSchema<T>;
  readonly parse: (valor: unknown) => ResultadoValidacionPiSchema<T>;
  readonly errors: (valor: unknown) => readonly ErrorValidacionPiSchema[];
  readonly metadatos: MetadatosValidadorPiSchema;
}

export interface ResultadoInspeccionEsquema {
  readonly seguro: boolean;
  readonly nodos: number;
  readonly profundidadMaxima: number;
  readonly motivo?: string;
}

function esObjetoPlanoOArray(v: unknown): v is Record<string, unknown> | unknown[] {
  return v !== null && typeof v === "object";
}

/** Inspecciona un JSON Schema no confiable antes de compilarlo (anti-prototype-pollution, anti-DoS, anti-ReDoS). */
export function inspeccionarEsquemaPiSeguro(
  esquema: unknown,
  opciones: Pick<
    OpcionesValidadorPiSchema,
    "maxProfundidadEsquema" | "maxNodosEsquema" | "permitirRefsExternos"
  > = {},
): ResultadoInspeccionEsquema {
  if (typeof esquema === "boolean") {
    return { seguro: true, nodos: 1, profundidadMaxima: 0 };
  }
  if (!esObjetoPlanoOArray(esquema) || Array.isArray(esquema)) {
    return { seguro: false, nodos: 0, profundidadMaxima: 0, motivo: "el esquema debe ser booleano u objeto JSON" };
  }

  const maxProf = Math.max(1, Math.min(MAX_PROFUNDIDAD_ESQUEMA_TOPE, opciones.maxProfundidadEsquema ?? MAX_PROFUNDIDAD_ESQUEMA_DEFECTO));
  const maxNodos = Math.max(1, Math.min(MAX_NODOS_ESQUEMA_TOPE, opciones.maxNodosEsquema ?? MAX_NODOS_ESQUEMA_DEFECTO));
  const permitirExternos = Boolean(opciones.permitirRefsExternos);

  let nodos = 0;
  let profundidadMaxima = 0;
  const activos = new WeakSet<object>();

  const recorrer = (nodo: unknown, prof: number, ruta: string): string | null => {
    if (prof > maxProf) {
      return `profundidad máxima de esquema excedida (${maxProf}) en ${ruta}`;
    }
    if (prof > profundidadMaxima) profundidadMaxima = prof;
    if (typeof nodo === "number") {
      if (!Number.isFinite(nodo)) return `número no finito en esquema (${ruta})`;
      return null;
    }
    if (nodo === null || typeof nodo !== "object") return null;

    nodos += 1;
    if (nodos > maxNodos) {
      return `número máximo de nodos de esquema excedido (${maxNodos})`;
    }
    if (activos.has(nodo)) {
      return `referencia circular en objeto de esquema (${ruta})`;
    }

    const proto = Object.getPrototypeOf(nodo);
    if (!Array.isArray(nodo) && proto !== Object.prototype && proto !== null) {
      return `objeto de esquema con prototipo no plano rechazado en ${ruta}`;
    }

    activos.add(nodo);
    try {
      if (Array.isArray(nodo)) {
        for (let i = 0; i < nodo.length; i++) {
          const err = recorrer(nodo[i], prof + 1, `${ruta}/${i}`);
          if (err) return err;
        }
        return null;
      }

      const obj = nodo as Record<string, unknown>;
      // `getOwnPropertyNames` detecta incluso propiedades `__proto__` no enumerables
      for (const k of Object.getOwnPropertyNames(obj)) {
        if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
          return `clave prohibida «${k}» en esquema (${ruta})`;
        }
        const val = obj[k];
        if ((k === "$ref" || k === "$dynamicRef") && typeof val === "string") {
          if (!permitirExternos && RE_REF_EXTERNO.test(val.trim())) {
            return `$ref externo bloqueado en ${ruta}: ${val}`;
          }
        }
        if (k === "pattern" && typeof val === "string") {
          if (val.length > MAX_LONGITUD_PATRON_REGEX) {
            return `patrón regex excede ${MAX_LONGITUD_PATRON_REGEX} caracteres en ${ruta}`;
          }
          if (esPatronRegexPeligroso(val)) {
            return `patrón regex potencialmente ReDoS rechazado en ${ruta}`;
          }
        }
        if (k === "patternProperties" && val !== null && typeof val === "object" && !Array.isArray(val)) {
          for (const pat of Object.getOwnPropertyNames(val)) {
            if (CLAVES_PROTOTIPO_PROHIBIDAS.has(pat)) {
              return `clave prohibida «${pat}» en patternProperties (${ruta})`;
            }
            if (esPatronRegexPeligroso(pat)) {
              return `patternProperties peligroso rechazado en ${ruta}`;
            }
          }
        }
        const err = recorrer(val, prof + 1, `${ruta}/${k}`);
        if (err) return err;
      }
      return null;
    } finally {
      activos.delete(nodo);
    }
  };

  const error = recorrer(esquema, 0, "");
  if (error) {
    return { seguro: false, nodos, profundidadMaxima, motivo: error };
  }
  return { seguro: true, nodos, profundidadMaxima };
}

function inspeccionarValorSeguro(
  valor: unknown,
  maxProf: number,
  maxNodos: number,
): ErrorValidacionPiSchema | null {
  let nodos = 0;
  const activos = new WeakSet<object>();

  const recorrer = (v: unknown, prof: number, ruta: string): ErrorValidacionPiSchema | null => {
    if (prof > maxProf) {
      return { path: ruta, keyword: "security.maxDepth", message: `profundidad máxima de entrada excedida (${maxProf})` };
    }
    if (typeof v === "number") {
      if (!Number.isFinite(v)) {
        return { path: ruta, keyword: "security.finiteNumber", message: "número no finito (NaN/Infinity) rechazado" };
      }
      return null;
    }
    if (v === null || typeof v !== "object") return null;

    nodos += 1;
    if (nodos > maxNodos) {
      return { path: ruta, keyword: "security.maxNodes", message: `tamaño estructural de entrada excedido (${maxNodos} nodos)` };
    }
    if (activos.has(v)) {
      return { path: ruta, keyword: "security.cycle", message: "ciclo detectado en entrada" };
    }

    const proto = Object.getPrototypeOf(v);
    if (!Array.isArray(v) && !(v instanceof Uint8Array) && proto !== Object.prototype && proto !== null) {
      return { path: ruta, keyword: "security.prototype", message: "objeto con prototipo no plano rechazado" };
    }

    activos.add(v);
    try {
      if (Array.isArray(v)) {
        for (let i = 0; i < v.length; i++) {
          const err = recorrer(v[i], prof + 1, `${ruta}/${i}`);
          if (err) return err;
        }
        return null;
      }
      if (v instanceof Uint8Array) return null;

      const obj = v as Record<string, unknown>;
      for (const k of Object.getOwnPropertyNames(obj)) {
        if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
          return {
            path: `${ruta}/${k}`,
            keyword: "security.prototypePollution",
            message: `clave de contaminación de prototipo prohibida: «${k}»`,
          };
        }
        const err = recorrer(obj[k], prof + 1, `${ruta}/${k}`);
        if (err) return err;
      }
      return null;
    } finally {
      activos.delete(v);
    }
  };

  return recorrer(valor, 0, "");
}

function normalizarErrores(lista: readonly ValidationError[]): readonly ErrorValidacionPiSchema[] {
  return lista.map((e) => ({ path: e.path, keyword: e.keyword, message: e.message }));
}

/**
 * Compila un JSON Schema Draft 2020-12 o Draft 7 usando `@earendil-works/pi-schema` (0 `eval`, 0 `new Function`)
 * con defensas fail-closed contra prototype pollution, profundidad excesiva, ReDoS y `$ref` externos.
 */
export function compilarValidadorPiSchema<T = unknown>(
  esquema: JsonSchema,
  opciones: OpcionesValidadorPiSchema = {},
): ValidadorPiSchema<T> {
  const insp = inspeccionarEsquemaPiSeguro(esquema, opciones);
  if (!insp.seguro) {
    throw new Error(`esquema JSON rechazado por seguridad: ${insp.motivo}`);
  }

  if (opciones.esquemasRef) {
    for (const [uri, doc] of Object.entries(opciones.esquemasRef)) {
      const inspRef = inspeccionarEsquemaPiSeguro(doc, opciones);
      if (!inspRef.seguro) {
        throw new Error(`esquema referenciado «${uri}» rechazado por seguridad: ${inspRef.motivo}`);
      }
    }
  }

  const draft = opciones.draft ?? "2020-12";
  const coerce = Boolean(opciones.coerce);
  const maxProfVal = Math.max(1, Math.min(MAX_PROFUNDIDAD_VALOR_TOPE, opciones.maxProfundidadValor ?? MAX_PROFUNDIDAD_VALOR_DEFECTO));
  const maxNodosVal = Math.max(1, Math.min(50_000, opciones.maxNodosValor ?? MAX_NODOS_VALOR_DEFECTO));

  const mapaFormatos: Readonly<Record<string, FormatCheck>> | undefined =
    opciones.validarFormatos === false
      ? opciones.formatosExtra
      : opciones.formatosExtra
        ? { ...formatosEstandar, ...opciones.formatosExtra }
        : formatosEstandar;

  const optsComp: CompileOptions = {
    draft,
    formats: mapaFormatos,
    schemas: opciones.esquemasRef,
    unresolvedRefs: opciones.unresolvedRefs ?? "reject",
    ...(coerce ? { coerce: true } : {}),
  };

  const compilado: Validator<unknown> | CoercingValidator<unknown> = coerce
    ? compile(esquema, { ...optsComp, coerce: true })
    : compile(esquema, optsComp);

  const check = (valor: unknown): valor is T => {
    if (inspeccionarValorSeguro(valor, maxProfVal, maxNodosVal) !== null) return false;
    return compilado.check(valor);
  };

  const errors = (valor: unknown): readonly ErrorValidacionPiSchema[] => {
    const errSeg = inspeccionarValorSeguro(valor, maxProfVal, maxNodosVal);
    if (errSeg) return [errSeg];
    return normalizarErrores(compilado.errors(valor));
  };

  const validate = (valor: unknown): ResultadoValidacionPiSchema<T> => {
    const errSeg = inspeccionarValorSeguro(valor, maxProfVal, maxNodosVal);
    if (errSeg) return { ok: false, errores: [errSeg] };
    const r = compilado.validate(valor);
    if (r.ok) return { ok: true, value: r.value as T, errores: [] };
    return { ok: false, errores: normalizarErrores(r.errors) };
  };

  const parse = (valor: unknown): ResultadoValidacionPiSchema<T> => {
    if (!coerce) return validate(valor);
    const errSeg = inspeccionarValorSeguro(valor, maxProfVal, maxNodosVal);
    if (errSeg) return { ok: false, errores: [errSeg] };
    const r = (compilado as CoercingValidator<unknown>).parse(valor);
    if (!r.ok) return { ok: false, errores: normalizarErrores(r.errors) };
    const errPost = inspeccionarValorSeguro(r.value, maxProfVal, maxNodosVal);
    if (errPost) return { ok: false, errores: [errPost] };
    return { ok: true, value: r.value as T, errores: [] };
  };

  return {
    check,
    validate,
    parse,
    errors,
    metadatos: {
      draft,
      coerce,
      zeroEval: true,
      nodosEsquema: insp.nodos,
      profundidadEsquema: insp.profundidadMaxima,
    },
  };
}

/** Atajo de validación directa con `pi-schema` zero-eval. */
export function validarConPiSchema<T = unknown>(
  esquema: JsonSchema,
  valor: unknown,
  opciones: OpcionesValidadorPiSchema = {},
): ResultadoValidacionPiSchema<T> {
  const val = compilarValidadorPiSchema<T>(esquema, opciones);
  return opciones.coerce ? val.parse(valor) : val.validate(valor);
}
