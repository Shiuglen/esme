// Telemetría local 100 % offline construida sobre `@earendil-works/pi-telemetry` (MIT, ya instalado).
// Respeta `sin-telemetria.ts` (0 envíos a terceros, 0 red externa) y aplica redacción obligatoria
// de secretos en claves, valores, eventos y errores antes de escribir en `InMemoryTelemetryContext`.
// Expone agregador de fiabilidad por herramienta y por proveedor (`tasaExito`, Wilson 95 %, `p50Ms`, `p95Ms`,
// tokens y acierto de caché) listo para alimentar el libro empírico y la Cabina.

import "../adaptadores/pi/sin-telemetria.js";
import {
  InMemoryTelemetryContext,
  telemetryNow,
  type AttributeValue,
  type RecordedTelemetryMeasurement,
  type RecordedTelemetrySpan,
  type SpanAttributes,
  type TelemetryCarrier,
  type TelemetryContext,
  type TelemetrySpan,
} from "@earendil-works/pi-telemetry";
import type { Evento } from "../contratos/index.js";

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_CLAVE_SENSIBLE =
  /(^|[._-])(pass(?:word|wd)?|secret|token|api[_-]?key|auth(?:orization)?|cookie|cred(?:ential)?s?|private[_-]?key|bearer|jwt|ficha|clave|signing[_-]?key)([._-]|$)/i;

/** Detecta claves sensibles tanto en snake/kebab como en camelCase/PascalCase (`accessToken`, `clientSecret`, `userPassword`, `apiKey`). */
export function esClaveSensibleTelemetria(clave: string): boolean {
  if (typeof clave !== "string" || clave.length === 0) return false;
  const separada = clave.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2");
  return RE_CLAVE_SENSIBLE.test(clave) || RE_CLAVE_SENSIBLE.test(separada);
}

const MAX_VALOR_STRING = 1024;
const MAX_ELEMENTOS_ARRAY = 64;
const MAX_ATRIBUTOS_POR_SPAN = 48;
const MAX_MUESTRAS_POR_CLAVE = 2000;
const MAX_CLAVES_AGREGADOR = 512;
const MAX_LLAMADAS_EN_VUELO = 1024;
const Z_WILSON_95 = 1.959963984540054;

/**
 * Redacta secretos en texto libre antes de almacenar o emitir telemetría.
 * Cubre proveedores (Anthropic, OpenAI, OpenRouter, Google, GitHub, GitLab, Slack, AWS, Stripe),
 * JWT, Bearer/Basic, Cookie, URIs con credenciales (`esquema://user:pass@`), PEM completos o truncados
 * y asignaciones `KEY/TOKEN/SECRET/PASSWORD=...`.
 */
export function redactarSecretosTelemetria(texto: string): string {
  if (typeof texto !== "string" || texto.length === 0) return "";
  let out = texto;
  // Bloques PEM completos o truncados (sin END)
  out = out.replace(
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
    "[REDACTADO:PEM]",
  );
  // URIs multi-esquema con credenciales embebidas
  out = out.replace(/([a-z][a-z0-9+.-]*:\/\/)([^:@/\s]{1,64}):([^@/\s]{1,128})@/gi, "$1[REDACTADO]:[REDACTADO]@");
  // Cabeceras Authorization / Cookie / x-api-key (detiene en comillas para preservar el resto de la orden)
  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTADO]");
  out = out.replace(/\b(Authorization|X-Api-Key|X-Esme-Ficha)\s*:\s*[^"'\r\n]{4,}/gi, "$1: [REDACTADO]");
  out = out.replace(/\b(Cookie|Set-Cookie)\s*:\s*[^"'\r\n;]{4,}/gi, "$1: [REDACTADO]");
  // Tokens de proveedores conocidos
  out = out.replace(/\bsk-ant-[A-Za-z0-9_-]{12,}\b/g, "[REDACTADO]");
  out = out.replace(/\bsk-or-v1-[A-Za-z0-9]{16,}\b/g, "[REDACTADO]");
  out = out.replace(/\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g, "[REDACTADO]");
  out = out.replace(/\brk_(?:live|test)_[A-Za-z0-9]{16,}\b/g, "[REDACTADO]");
  out = out.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTADO]");
  out = out.replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTADO]");
  out = out.replace(/\b(?:glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|gsk_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9_-]{20,})\b/g, "[REDACTADO]");
  out = out.replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTADO]");
  out = out.replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTADO]");
  // JWT
  out = out.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTADO:JWT]");
  // Pares JSON/JS con clave entrecomillada sensible (incluye camelCase y SNAKE_CASE)
  out = out.replace(
    /(["'])([A-Za-z0-9_.-]*(?:api[_-]?key|secret|token|pass(?:word|wd)?|credential|auth(?:orization)?|private[_-]?key|cookie|ficha|clave)[A-Za-z0-9_.-]*)\1(\s*:\s*)(["'])(?:\\.|(?!\4)[^\\\r\n])*\4/gi,
    "$1$2$1$3$4[REDACTADO]$4",
  );
  // Parámetros de query o asignaciones KEY/TOKEN/SECRET/PASSWORD/FICHA (incluye camelCase)
  out = out.replace(
    /([?&](?:api[_-]?key|token|access[_-]?token|secret|password|auth|ficha)=)([^&\s#]+)/gi,
    "$1[REDACTADO]",
  );
  out = out.replace(
    /\b([A-Za-z0-9_.-]*(?:api[_-]?key|secret|token|pass(?:word|wd)?|credential|auth(?:_?key)?|ficha)[A-Za-z0-9_.-]*)\s*([:=])\s*("[^"\n]*"|'[^'\n]*'|[^\s"'`;,}\]]{3,})/gi,
    "$1$2[REDACTADO]",
  );
  // Quita controles peligrosos (excepto tab y salto de línea)
  out = out.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, " ");
  return out;
}

function acotarCadena(s: string, max = MAX_VALOR_STRING): string {
  const r = redactarSecretosTelemetria(s);
  return r.length > max ? `${r.slice(0, max)}…` : r;
}

/**
 * Sanea recursivamente cualquier objeto/array para serialización segura sin fugas de secretos
 * ni contaminación de prototipos ni ciclos infinitos.
 */
export function sanearValorRecursivoTelemetria(valor: unknown, profundidad = 0, vistos = new WeakSet<object>()): unknown {
  if (profundidad > 8) return "[profundidad-max]";
  if (valor === null || valor === undefined) return valor;
  if (typeof valor === "string") return acotarCadena(valor);
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (typeof valor === "boolean") return valor;
  if (typeof valor !== "object") return acotarCadena(String(valor));
  if (vistos.has(valor)) return "[ciclo]";
  vistos.add(valor);
  if (Array.isArray(valor)) {
    return valor.slice(0, MAX_ELEMENTOS_ARRAY).map((x) => sanearValorRecursivoTelemetria(x, profundidad + 1, vistos));
  }
  const limpio: Record<string, unknown> = {};
  let n = 0;
  for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
    if (n >= MAX_ATRIBUTOS_POR_SPAN) break;
    if (CLAVES_PROTOTIPO.has(k) || k.length === 0) continue;
    const claveSegura = acotarCadena(k, 128);
    if (CLAVES_PROTOTIPO.has(claveSegura)) continue;
    if (esClaveSensibleTelemetria(k) || esClaveSensibleTelemetria(claveSegura)) {
      limpio[claveSegura] = "[REDACTADO]";
    } else {
      limpio[claveSegura] = sanearValorRecursivoTelemetria(v, profundidad + 1, vistos);
    }
    n++;
  }
  return limpio;
}

function esClaveSensible(clave: string): boolean {
  return esClaveSensibleTelemetria(clave);
}

/**
 * Sanea y redacta cualquier mapa de atributos antes de pasarlo a `pi-telemetry`.
 * - Descarta claves de prototipo (`__proto__`, `constructor`, `prototype`).
 * - Redacta el valor completo cuando la clave es sensible (`token`, `password`, `api_key`, `authorization`, `ficha`...).
 * - Redacta patrones de secreto dentro de strings y arrays de strings.
 * - Descarta números no finitos (`NaN`, `Infinity`) y acota tamaño y cardinalidad.
 */
export function sanearAtributosTelemetria(atributos?: Readonly<Record<string, unknown>>): SpanAttributes {
  const limpio: SpanAttributes = Object.create(null) as SpanAttributes;
  if (!atributos || typeof atributos !== "object") return limpio;
  let count = 0;
  for (const [claveCruda, valor] of Object.entries(atributos)) {
    if (count >= MAX_ATRIBUTOS_POR_SPAN) break;
    if (CLAVES_PROTOTIPO.has(claveCruda) || claveCruda.length === 0 || claveCruda.length > 128) continue;
    const clave = redactarSecretosTelemetria(claveCruda).slice(0, 128);
    if (CLAVES_PROTOTIPO.has(clave)) continue;

    if (esClaveSensible(claveCruda) || esClaveSensible(clave)) {
      limpio[clave] = "[REDACTADO]";
      count++;
      continue;
    }

    if (valor === undefined || valor === null) continue;
    if (typeof valor === "string") {
      limpio[clave] = acotarCadena(valor);
      count++;
    } else if (typeof valor === "number") {
      if (Number.isFinite(valor)) {
        limpio[clave] = valor;
        count++;
      }
    } else if (typeof valor === "boolean") {
      limpio[clave] = valor;
      count++;
    } else if (Array.isArray(valor)) {
      const slice = valor.slice(0, MAX_ELEMENTOS_ARRAY);
      if (slice.every((x): x is string => typeof x === "string")) {
        limpio[clave] = slice.map((x) => acotarCadena(x, 256));
        count++;
      } else if (slice.every((x): x is number => typeof x === "number" && Number.isFinite(x))) {
        limpio[clave] = slice;
        count++;
      } else if (slice.every((x): x is boolean => typeof x === "boolean")) {
        limpio[clave] = slice;
        count++;
      } else {
        limpio[clave] = slice.map((x) => {
          const saneado = sanearValorRecursivoTelemetria(x);
          return typeof saneado === "string" ? acotarCadena(saneado, 128) : acotarCadena(JSON.stringify(saneado) ?? String(saneado), 128);
        });
        count++;
      }
    } else {
      try {
        const saneado = sanearValorRecursivoTelemetria(valor);
        limpio[clave] = acotarCadena(JSON.stringify(saneado) ?? String(saneado));
      } catch {
        limpio[clave] = "[objeto-no-serializable]";
      }
      count++;
    }
  }
  return limpio;
}

/** Percentil determinista (método nearest-rank sobre muestra ordenada, 0 si está vacía). */
export function calcularPercentil(muestras: readonly number[], p: number): number {
  const validas = muestras.filter((n) => typeof n === "number" && Number.isFinite(n) && n >= 0);
  if (validas.length === 0) return 0;
  const prob = Math.max(0, Math.min(1, Number.isFinite(p) ? p : 0.5));
  const ordenadas = [...validas].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(ordenadas.length - 1, Math.ceil(prob * ordenadas.length) - 1));
  return Math.round((ordenadas[idx] ?? 0) * 1000) / 1000;
}

/** Cota inferior de Wilson (95 %) compatible con el libro empírico de Esme. */
export function cotaInferiorWilson(exitos: number, total: number): number {
  if (!Number.isFinite(exitos) || !Number.isFinite(total) || total <= 0) return 0;
  const k = Math.max(0, Math.min(total, exitos));
  const p = k / total;
  const z2 = Z_WILSON_95 * Z_WILSON_95;
  const denom = 1 + z2 / total;
  const centro = p + z2 / (2 * total);
  const margen = Z_WILSON_95 * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  return Math.max(0, Math.min(1, Math.round(((centro - margen) / denom) * 10000) / 10000));
}

export type RegistroHerramienta = {
  readonly herramienta: string;
  readonly proveedor?: string;
  readonly ok: boolean;
  readonly duracionMs: number;
  readonly error?: string;
  readonly anidada?: boolean;
};

export type RegistroProveedor = {
  readonly proveedor: string;
  readonly modelo: string;
  readonly ok: boolean;
  readonly duracionMs: number;
  readonly entrada?: number;
  readonly salida?: number;
  readonly cacheLeida?: number;
  readonly cacheEscrita?: number;
  readonly costeUsd?: number;
  readonly error?: string;
};

export type FiabilidadHerramienta = {
  readonly herramienta: string;
  readonly llamadas: number;
  readonly exitos: number;
  readonly fallos: number;
  readonly tasaExito: number;
  readonly cotaInferiorWilson: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly mediaMs: number;
  readonly llamadasAnidadas: number;
  readonly ultimoError?: string;
};

export type FiabilidadProveedor = {
  readonly clave: string;
  readonly proveedor: string;
  readonly modelo: string;
  readonly turnos: number;
  readonly exitos: number;
  readonly fallos: number;
  readonly tasaExito: number;
  readonly cotaInferiorWilson: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly tokensEntrada: number;
  readonly tokensSalida: number;
  readonly cacheLeida: number;
  readonly cacheEscrita: number;
  readonly tasaAciertoCache: number;
  readonly costeTotalUsd: number;
  readonly ultimoError?: string;
};

export type ResumenFiabilidadLocal = {
  readonly generadoEn: number;
  readonly totalSpans: number;
  readonly totalMediciones: number;
  readonly herramientas: readonly FiabilidadHerramienta[];
  readonly proveedores: readonly FiabilidadProveedor[];
  readonly totales: {
    readonly llamadasHerramientas: number;
    readonly turnosProveedores: number;
    readonly costeTotalUsd: number;
    readonly cacheLeidaTotal: number;
    readonly tokensEntradaTotal: number;
  };
};

export interface SpanSeguroLocal {
  readonly contexto: TelemetryContext;
  agregarEvento(nombre: string, atributos?: Readonly<Record<string, unknown>>): void;
  fijarAtributos(atributos: Readonly<Record<string, unknown>>): void;
  inyectarPortador(): TelemetryCarrier | undefined;
}

type AcumuladorHerramienta = {
  llamadas: number;
  exitos: number;
  fallos: number;
  llamadasAnidadas: number;
  sumaMs: number;
  muestrasMs: number[];
  ultimoError?: string;
};

type AcumuladorProveedor = {
  proveedor: string;
  modelo: string;
  turnos: number;
  exitos: number;
  fallos: number;
  muestrasMs: number[];
  tokensEntrada: number;
  tokensSalida: number;
  cacheLeida: number;
  cacheEscrita: number;
  costeTotalUsd: number;
  ultimoError?: string;
};

function empujarAcotado(arr: number[], valor: number, max = MAX_MUESTRAS_POR_CLAVE): void {
  if (!Number.isFinite(valor) || valor < 0) return;
  if (arr.length >= max) arr.shift();
  arr.push(valor);
}

function enteroNoNegativo(n: unknown): number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0;
}

function separarProveedorModelo(modeloCompleto: string): { proveedor: string; modelo: string } {
  const limpio = acotarCadena(modeloCompleto.trim(), 128);
  const idx = limpio.indexOf("/");
  if (idx > 0 && idx < limpio.length - 1) {
    return { proveedor: limpio.slice(0, idx), modelo: limpio.slice(idx + 1) };
  }
  return { proveedor: "local", modelo: limpio || "desconocido" };
}

/**
 * Núcleo de telemetría local 100 % offline de Esme sobre `@earendil-works/pi-telemetry`.
 * - Nunca abre sockets ni exporta fuera del proceso.
 * - Redacta obligatoriamente secretos en cada span, evento, error y métrica.
 * - Acota memoria mediante buffers circulares y evicción de llamadas huérfanas.
 */
export class TelemetriaLocal {
  readonly contexto: InMemoryTelemetryContext;
  private readonly herramientas = new Map<string, AcumuladorHerramienta>();
  private readonly proveedores = new Map<string, AcumuladorProveedor>();
  private readonly llamadasEnVuelo = new Map<string, { herramienta: string; inicioMs: number; proveedor?: string }>();
  private readonly turnosEnVuelo = new Map<string, { proveedor: string; modelo: string; inicioMs: number }>();

  constructor(contexto?: InMemoryTelemetryContext) {
    this.contexto = contexto ?? new InMemoryTelemetryContext();
  }

  /** Ejecuta `fn` dentro de un span `pi-telemetry` cuyos atributos y eventos pasan siempre por redacción de secretos. */
  async conSpan<T>(
    nombre: string,
    atributos: Readonly<Record<string, unknown>>,
    fn: (span: SpanSeguroLocal) => Promise<T> | T,
    padre?: TelemetryContext,
  ): Promise<T> {
    const destino: TelemetryContext = padre ?? this.contexto;
    const nombreSeguro = acotarCadena(nombre || "esme.span", 128);
    const attrsSeguros = sanearAtributosTelemetria(atributos);

    return destino.startSpan({ name: nombreSeguro, attributes: attrsSeguros }, async (rawSpan: TelemetrySpan) => {
      const envoltorio: SpanSeguroLocal = {
        contexto: rawSpan,
        agregarEvento: (evNombre, evAttrs) => {
          rawSpan.addEvent(acotarCadena(evNombre, 128), sanearAtributosTelemetria(evAttrs));
        },
        fijarAtributos: (masAttrs) => {
          rawSpan.setAttributes(sanearAtributosTelemetria(masAttrs));
        },
        inyectarPortador: () => this.contexto.inject(rawSpan),
      };
      try {
        return await fn(envoltorio);
      } catch (e) {
        const msg = acotarCadena(e instanceof Error ? e.message : String(e), 300);
        const errName = acotarCadena(e instanceof Error ? e.name : "Error", 64);
        rawSpan.setStatus({ status: "error", error: { name: errName, message: msg } });
        throw e;
      }
    });
  }

  /** Registra una ejecución de herramienta en métricas `pi-telemetry` y en el agregador de fiabilidad. */
  registrarLlamadaHerramienta(r: RegistroHerramienta): void {
    const herramienta = acotarCadena(r.herramienta.trim() || "desconocida", 96);
    if (CLAVES_PROTOTIPO.has(herramienta)) return;
    const duracionMs = enteroNoNegativo(r.duracionMs);
    const ok = Boolean(r.ok);
    const anidada = Boolean(r.anidada);

    let acc = this.herramientas.get(herramienta);
    if (!acc) {
      if (this.herramientas.size >= MAX_CLAVES_AGREGADOR) {
        const claveOtras = "otras";
        acc = this.herramientas.get(claveOtras);
        if (!acc) {
          acc = { llamadas: 0, exitos: 0, fallos: 0, llamadasAnidadas: 0, sumaMs: 0, muestrasMs: [] };
          this.herramientas.set(claveOtras, acc);
        }
      } else {
        acc = { llamadas: 0, exitos: 0, fallos: 0, llamadasAnidadas: 0, sumaMs: 0, muestrasMs: [] };
        this.herramientas.set(herramienta, acc);
      }
    }
    acc.llamadas++;
    if (ok) acc.exitos++;
    else {
      acc.fallos++;
      if (r.error) acc.ultimoError = acotarCadena(r.error, 240);
    }
    if (anidada) acc.llamadasAnidadas++;
    acc.sumaMs += duracionMs;
    empujarAcotado(acc.muestrasMs, duracionMs);

    const attrs = sanearAtributosTelemetria({
      herramienta,
      ok,
      anidada,
      ...(r.proveedor ? { proveedor: r.proveedor } : {}),
    });
    this.contexto.counter("esme.herramienta.llamadas").add(1, attrs);
    this.contexto.histogram("esme.herramienta.duracion_ms").record(duracionMs, attrs);
  }

  /** Registra un turno de proveedor/modelo en métricas `pi-telemetry` y en el agregador de fiabilidad/caché. */
  registrarTurnoProveedor(r: RegistroProveedor): void {
    const proveedor = acotarCadena(r.proveedor.trim() || "local", 64);
    const modelo = acotarCadena(r.modelo.trim() || "desconocido", 96);
    const clave = `${proveedor}/${modelo}`;
    if (CLAVES_PROTOTIPO.has(clave)) return;

    const duracionMs = enteroNoNegativo(r.duracionMs);
    const entrada = enteroNoNegativo(r.entrada);
    const salida = enteroNoNegativo(r.salida);
    const cacheLeida = enteroNoNegativo(r.cacheLeida);
    const cacheEscrita = enteroNoNegativo(r.cacheEscrita);
    const costeUsd = enteroNoNegativo(r.costeUsd);
    const ok = Boolean(r.ok);

    let acc = this.proveedores.get(clave);
    if (!acc) {
      if (this.proveedores.size >= MAX_CLAVES_AGREGADOR) {
        const claveOtras = "otros/agrupado";
        acc = this.proveedores.get(claveOtras);
        if (!acc) {
          acc = {
            proveedor: "otros",
            modelo: "agrupado",
            turnos: 0,
            exitos: 0,
            fallos: 0,
            muestrasMs: [],
            tokensEntrada: 0,
            tokensSalida: 0,
            cacheLeida: 0,
            cacheEscrita: 0,
            costeTotalUsd: 0,
          };
          this.proveedores.set(claveOtras, acc);
        }
      } else {
        acc = {
          proveedor,
          modelo,
          turnos: 0,
          exitos: 0,
          fallos: 0,
          muestrasMs: [],
          tokensEntrada: 0,
          tokensSalida: 0,
          cacheLeida: 0,
          cacheEscrita: 0,
          costeTotalUsd: 0,
        };
        this.proveedores.set(clave, acc);
      }
    }
    acc.turnos++;
    if (ok) acc.exitos++;
    else {
      acc.fallos++;
      if (r.error) acc.ultimoError = acotarCadena(r.error, 240);
    }
    empujarAcotado(acc.muestrasMs, duracionMs);
    acc.tokensEntrada += entrada;
    acc.tokensSalida += salida;
    acc.cacheLeida += cacheLeida;
    acc.cacheEscrita += cacheEscrita;
    acc.costeTotalUsd += costeUsd;

    const attrs = sanearAtributosTelemetria({ proveedor, modelo, ok });
    this.contexto.counter("esme.proveedor.turnos").add(1, attrs);
    this.contexto.histogram("esme.proveedor.duracion_ms").record(duracionMs, attrs);
    if (costeUsd > 0) this.contexto.counter("esme.proveedor.coste_usd").add(costeUsd, attrs);
  }

  /** Observa directamente eventos tipados `Evento` del núcleo/servidor de Esme. */
  observarEvento(ev: Evento): void {
    const claveTurno = `${ev.sesion}#${ev.turno}`;
    if (ev.tipo === "turno.inicio") {
      if (this.turnosEnVuelo.size >= MAX_LLAMADAS_EN_VUELO) {
        const primero = this.turnosEnVuelo.keys().next().value;
        if (primero !== undefined) this.turnosEnVuelo.delete(primero);
      }
      const pm = separarProveedorModelo(ev.modelo);
      this.turnosEnVuelo.set(claveTurno, { proveedor: pm.proveedor, modelo: pm.modelo, inicioMs: ev.en });
    } else if (ev.tipo === "herramienta.llamada") {
      if (this.llamadasEnVuelo.size >= MAX_LLAMADAS_EN_VUELO) {
        const primero = this.llamadasEnVuelo.keys().next().value;
        if (primero !== undefined) this.llamadasEnVuelo.delete(primero);
      }
      const turno = this.turnosEnVuelo.get(claveTurno);
      this.llamadasEnVuelo.set(ev.idLlamada, {
        herramienta: ev.herramienta,
        inicioMs: ev.en,
        ...(turno ? { proveedor: turno.proveedor } : {}),
      });
    } else if (ev.tipo === "herramienta.resultado") {
      const pendiente = this.llamadasEnVuelo.get(ev.idLlamada);
      this.llamadasEnVuelo.delete(ev.idLlamada);
      const dur = pendiente ? Math.max(0, ev.en - pendiente.inicioMs) : 0;
      this.registrarLlamadaHerramienta({
        herramienta: pendiente?.herramienta ?? "desconocida",
        ...(pendiente?.proveedor ? { proveedor: pendiente.proveedor } : {}),
        ok: ev.ok,
        duracionMs: dur,
        ...(!ev.ok ? { error: ev.salida } : {}),
        anidada: ev.idLlamada.includes("/"),
      });
    } else if (ev.tipo === "recibo") {
      const turno = this.turnosEnVuelo.get(claveTurno);
      this.turnosEnVuelo.delete(claveTurno);
      const dur = turno ? Math.max(0, ev.en - turno.inicioMs) : 0;
      this.registrarTurnoProveedor({
        proveedor: turno?.proveedor ?? "local",
        modelo: turno?.modelo ?? "desconocido",
        ok: ev.recibo.resultado === "completado",
        duracionMs: dur,
        entrada: ev.recibo.uso.entrada,
        salida: ev.recibo.uso.salida,
        cacheLeida: ev.recibo.uso.cacheLeida,
        cacheEscrita: ev.recibo.uso.cacheEscrita,
        costeUsd: ev.recibo.coste.total,
        ...(ev.recibo.error ? { error: ev.recibo.error } : {}),
      });
    }
  }

  metricasHerramienta(nombre: string): FiabilidadHerramienta | undefined {
    const acc = this.herramientas.get(nombre);
    if (!acc) return undefined;
    return {
      herramienta: nombre,
      llamadas: acc.llamadas,
      exitos: acc.exitos,
      fallos: acc.fallos,
      tasaExito: acc.llamadas > 0 ? Math.round((acc.exitos / acc.llamadas) * 10000) / 10000 : 0,
      cotaInferiorWilson: cotaInferiorWilson(acc.exitos, acc.llamadas),
      p50Ms: calcularPercentil(acc.muestrasMs, 0.5),
      p95Ms: calcularPercentil(acc.muestrasMs, 0.95),
      mediaMs: acc.llamadas > 0 ? Math.round((acc.sumaMs / acc.llamadas) * 1000) / 1000 : 0,
      llamadasAnidadas: acc.llamadasAnidadas,
      ...(acc.ultimoError ? { ultimoError: acc.ultimoError } : {}),
    };
  }

  metricasProveedor(clave: string): FiabilidadProveedor | undefined {
    const acc = this.proveedores.get(clave);
    if (!acc) return undefined;
    const baseCache = acc.tokensEntrada + acc.cacheLeida;
    return {
      clave,
      proveedor: acc.proveedor,
      modelo: acc.modelo,
      turnos: acc.turnos,
      exitos: acc.exitos,
      fallos: acc.fallos,
      tasaExito: acc.turnos > 0 ? Math.round((acc.exitos / acc.turnos) * 10000) / 10000 : 0,
      cotaInferiorWilson: cotaInferiorWilson(acc.exitos, acc.turnos),
      p50Ms: calcularPercentil(acc.muestrasMs, 0.5),
      p95Ms: calcularPercentil(acc.muestrasMs, 0.95),
      tokensEntrada: acc.tokensEntrada,
      tokensSalida: acc.tokensSalida,
      cacheLeida: acc.cacheLeida,
      cacheEscrita: acc.cacheEscrita,
      tasaAciertoCache: baseCache > 0 ? Math.round((acc.cacheLeida / baseCache) * 10000) / 10000 : 0,
      costeTotalUsd: Math.round(acc.costeTotalUsd * 1_000_000) / 1_000_000,
      ...(acc.ultimoError ? { ultimoError: acc.ultimoError } : {}),
    };
  }

  /** Instantánea completa de fiabilidad lista para `cabina`, `cabina-tui` y `enrutador-empirico`. */
  resumenFiabilidad(): ResumenFiabilidadLocal {
    const herramientas = [...this.herramientas.keys()]
      .sort()
      .map((k) => this.metricasHerramienta(k)!)
      .filter(Boolean);
    const proveedores = [...this.proveedores.keys()]
      .sort()
      .map((k) => this.metricasProveedor(k)!)
      .filter(Boolean);

    let llamadasHerramientas = 0;
    for (const h of herramientas) llamadasHerramientas += h.llamadas;
    let turnosProveedores = 0;
    let costeTotalUsd = 0;
    let cacheLeidaTotal = 0;
    let tokensEntradaTotal = 0;
    for (const p of proveedores) {
      turnosProveedores += p.turnos;
      costeTotalUsd += p.costeTotalUsd;
      cacheLeidaTotal += p.cacheLeida;
      tokensEntradaTotal += p.tokensEntrada;
    }

    return {
      generadoEn: Math.round(telemetryNow()),
      totalSpans: this.contexto.getSpans().length,
      totalMediciones: this.contexto.getMetrics().length,
      herramientas,
      proveedores,
      totales: {
        llamadasHerramientas,
        turnosProveedores,
        costeTotalUsd: Math.round(costeTotalUsd * 1_000_000) / 1_000_000,
        cacheLeidaTotal,
        tokensEntradaTotal,
      },
    };
  }

  obtenerSpans(): readonly RecordedTelemetrySpan[] {
    return this.contexto.getSpans();
  }

  obtenerMediciones(): readonly RecordedTelemetryMeasurement[] {
    return this.contexto.getMetrics();
  }
}

export type { AttributeValue, RecordedTelemetryMeasurement, RecordedTelemetrySpan, SpanAttributes, TelemetryCarrier };
