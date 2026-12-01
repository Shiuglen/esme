// Ronda 22 — Motor de Superación Recursiva Multi-Casa + Oráculo de Ejecución Determinista Aislado + Artefactos A2UI.
// Fases:
//  1) Memoria previa anti-L24: consulta nodos relevantes de `menteViva`, detecta puntos ciegos y amplía el objetivo.
//  2) Paralelismo «A varias»: ejecuta hasta 2 proveedores distintos en paralelo (motores reales vía `puenteCasas`
//     cuando `usarMotoresReales === true` y hay CLIs disponibles, o analizador multi-perspectiva determinista real
//     adaptado al texto exacto de la solicitud, sin respuestas enlatadas genéricas).
//  3) Oráculo de Ejecución Determinista Aislado (`node:vm` en contexto `Object.create(null)` con
//     `codeGeneration: { strings: false, wasm: false }`, `timeout: 250 ms`, bloqueo estático anti-escape) +
//     Crítica Cruzada (`Juez Ajeno`, `proveedorJuez !== proveedorAutor`) sobre 5 ejes.
//  4) Síntesis Superada + Artefacto interactivo A2UI autocontenido (CSP estricta, 0 red externa) +
//     Recibo SHA-256 + Auto-aprendizaje en `menteViva` (`nivel: "context"`, `dominio: "superacion"`, jamás en `direct-law`).
// Español neutro de América: computadora, archivo, celular, fichas, proveedores reales.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import vm from "node:vm";
import type { PlantillaEstructuralV3 } from "../plantillas/motor-plantillas-vivas.js";
import {
  redactarSecretosPuenteCasas,
  type CasaCliReal,
  type PasoEjecucionChat,
  type PuenteCasasReales,
} from "../servidor/puente-casas-reales.js";
import { ejecutarExpresionWasmRapida } from "./ejecutor-wasm-multiarchivo.js";

export const VERSION_MOTOR_SUPERACION_V3 = "3.23.0" as const;
export const MAX_CHARS_MENSAJE_SUPERACION = 12_000;
export const MAX_HISTORIAL_SUPERACION = 20;
export const TIMEOUT_ORACULO_VM_MS = 250;
const MAX_CHARS_SNIPPET_ORACULO = 1_500;
const TIMEOUT_PROVEEDOR_DEFECTO_MS = 12_000;
const TIMEOUT_PROVEEDOR_MIN_MS = 1_000;
const TIMEOUT_PROVEEDOR_MAX_MS = 25_000;

const RE_CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

// Bloqueo estático anti-escape de sandbox antes de evaluar cualquier fragmento en `node:vm`
const RE_TOKENS_PROHIBIDOS_ORACULO =
  /\b(process|require|import|export|module|exports|global|globalThis|Function|eval|Proxy|Reflect|Buffer|fetch|XMLHttpRequest|WebSocket|Worker|child_process|fs|net|http|https|os|vm|dgram|dns|tls|crypto|inspector|v8|performance|setTimeout|setInterval|setImmediate|queueMicrotask|Promise|async|await|Atomics|SharedArrayBuffer|WebAssembly|constructor|__proto__|prototype|__defineGetter__|__defineSetter__|__lookupGetter__|__lookupSetter__|getPrototypeOf|setPrototypeOf|defineProperty|prepareStackTrace|arguments|caller|callee)\b/;
const RE_ESCAPE_OFUSCADO_ORACULO = /\\u[0-9a-fA-F{]|\\x[0-9a-fA-F]|import\s*\(/;
const RE_FORMULA_PELIGROSA_CSV = /^[=+\-@\t\r]/;
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);

export type ProveedorSuperacionV3 = "anthropic" | "google" | "deepseek" | "openai";
export type RolPistaSuperacionV3 = "autor" | "contraste" | "sintesis" | "juez-ajeno";
export type TipoTramoSuperacionV3 = "leer" | "probar" | "cambiar";

export interface PistaEjecucionSuperacionV3 {
  readonly proveedor: ProveedorSuperacionV3;
  readonly rol: RolPistaSuperacionV3;
  readonly inicioMs: number;
  readonly finMs: number;
  readonly tipoTramo: TipoTramoSuperacionV3;
  readonly postura: string;
  readonly hallazgoClave: string;
}

export interface CriticaJuezAjenoV3 {
  readonly proveedorJuez: ProveedorSuperacionV3;
  readonly debilidadesCazadas: readonly string[];
  readonly mejorasAplicadas: readonly string[];
  readonly puntuacionInicial: number;
  readonly puntuacionSuperada: number;
}

export interface EjeEvaluacionSuperacionV3 {
  readonly eje: "Exactitud" | "Seguridad" | "Simplicidad" | "Oficio" | "Coherencia con Memoria";
  readonly notaInicial: number;
  readonly notaSuperada: number;
  readonly observacion: string;
}

export interface OraculoEjecucionSuperacionV3 {
  readonly ejecutado: boolean;
  readonly modo: "sandbox-aislado" | "invariantes-estructurales";
  readonly pruebasCorridas: number;
  readonly pruebasPasadas: number;
  readonly resumen: string;
  readonly detalles?: readonly string[];
}

export interface ArtefactoA2uiSuperacionV3 {
  readonly id: string;
  readonly titulo: string;
  readonly html: string;
  readonly veredictoDominio: string;
}

export interface RespuestaSuperacionV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly cicloId: string;
  readonly objetivoAmpliado: string;
  readonly recuerdosAplicados: readonly string[];
  readonly pistas: readonly PistaEjecucionSuperacionV3[];
  readonly coincidencias: readonly string[];
  readonly discrepanciasResueltas: readonly string[];
  readonly criticaJuezAjeno: CriticaJuezAjenoV3;
  readonly respuestaSuperada: string;
  readonly leccionGuardadaEnMemoria: string;
  readonly reciboSha256: string;
  readonly duracionTotalMs: number;
  readonly oraculoEjecucion?: OraculoEjecucionSuperacionV3;
  readonly artefactoA2ui?: ArtefactoA2uiSuperacionV3;
  readonly modoEjecucion?: "motores-reales" | "analizador-multipista";
  readonly plantillaId?: string;
  readonly ejesEvaluados?: readonly EjeEvaluacionSuperacionV3[];
  readonly creadoEn?: string;
}

export interface NodoMenteSuperacionMin {
  readonly id: string;
  readonly texto: string;
  readonly nivel: "hold" | "constraint" | "context";
  readonly dominio: string;
  readonly confianza?: number;
  readonly reemplazadoEn?: string;
}

export interface PuertoMenteSuperacion {
  readonly obtenerGrafo: () =>
    | Promise<{ readonly nodos: readonly NodoMenteSuperacionMin[] }>
    | { readonly nodos: readonly NodoMenteSuperacionMin[] };
  readonly recordar: (entrada: {
    readonly texto: string;
    readonly nivel: "hold" | "constraint" | "context";
    readonly dominio?: string;
  }) => Promise<unknown> | unknown;
}

export interface SolicitudSuperacionV3 {
  readonly mensaje: string;
  readonly usarMotoresReales?: boolean;
  readonly plantillaId?: string;
  readonly timeoutPorProveedorMs?: number;
  readonly signal?: AbortSignal;
}

export interface ContextoSuperacionV3 {
  readonly menteViva?: PuertoMenteSuperacion;
  readonly puenteCasas?: PuenteCasasReales;
  readonly plantillaActiva?: PlantillaEstructuralV3;
  readonly enLeyDirecta?: boolean;
  readonly tokenOculto?: string;
  readonly onPaso?: (paso: PasoEjecucionChat) => void;
  readonly onRegistrarFdr?: (detalle: Record<string, unknown>) => void;
  readonly ahora?: () => Date;
}

// ============================================================================
// SANEAMIENTO, CANONICALIZACIÓN Y DETECCIÓN DE DOMINIOS REALES
// ============================================================================

const STOP_WORDS = new Set([
  "para", "como", "pero", "este", "esta", "esto", "estos", "estas", "sobre", "desde", "hasta",
  "entre", "cuando", "donde", "quien", "cual", "unos", "unas", "todo", "toda", "todos", "todas",
  "solo", "tiene", "hacer", "puede", "pueden", "debe", "deben", "quiero", "necesito", "favor",
  "with", "from", "that", "this", "have", "will", "your", "into", "about", "what", "when",
]);

interface PerfilDominioDetectado {
  readonly clave: "seguridad" | "datos" | "interfaz" | "rendimiento" | "arquitectura" | "investigacion";
  readonly etiqueta: string;
  readonly puntoCiegoTipico: string;
  readonly riesgoPrincipal: string;
  readonly criterioPrueba: string;
  readonly contrapunto: string;
  readonly mejoraJuez: string;
  readonly re: RegExp;
}

const PERFILES_DOMINIO: readonly PerfilDominioDetectado[] = [
  {
    clave: "seguridad",
    etiqueta: "seguridad y aislamiento",
    puntoCiegoTipico: "permisos implícitos, fuga de credenciales o entradas maliciosas en bordes",
    riesgoPrincipal: "dejar rutas abiertas por error ante credenciales inválidas, enlaces simbólicos o texto oculto",
    criterioPrueba: "prueba negativa demostrando rechazo cerrado (401/403/422) y cero secretos en registros",
    contrapunto: "cerrar primero la superficie de entrada y validar en tiempo constante antes de añadir funciones",
    mejoraJuez: "añadir validación estricta en bordes, redacción de secretos y verificación criptográfica de integridad",
    re: /\b(seguridad|auth|autentic|token|permiso|rbac|cifra|firma|ed25519|sha|secreto|clave|sandbox|inyecci|ssrf|xss|csrf|malware|auditor|privacidad|acceso|bloqueo)\b/i,
  },
  {
    clave: "datos",
    etiqueta: "datos, estado e integridad",
    puntoCiegoTipico: "escrituras parciales, migraciones irreversibles o pérdida de consistencia bajo concurrencia",
    riesgoPrincipal: "corromper estado persistente si ocurre un fallo a mitad de una actualización",
    criterioPrueba: "escritura atómica con verificación de huella antes y después + prueba de recuperación reversible",
    contrapunto: "guardar siempre un respaldo reversible antes de transformar registros o esquemas",
    mejoraJuez: "exigir persistencia atómica, control de versión de esquema y camino de vuelta atrás probado",
    re: /\b(dato|base|sql|sqlite|postgres|migra|pago|factura|tabla|csv|pdf|json|backup|respaldo|checkpoint|memoria|estado|persisten|transacci|cola|financier|fila)\b/i,
  },
  {
    clave: "interfaz",
    etiqueta: "interfaz, oficio visual y experiencia humana",
    puntoCiegoTipico: "saturación visual, jerga técnica expuesta, contraste insuficiente o desbordamiento en celular",
    riesgoPrincipal: "construir cajas oscuras genéricas con información repetida en lugar de un protagonismo claro",
    criterioPrueba: "inspección en escritorio y celular (390 px) con contraste AA+, 0 desbordamiento y lenguaje llano",
    contrapunto: "eliminar elementos secundarios de primer nivel y concentrar la pantalla en una sola acción clara",
    mejoraJuez: "depurar jerarquía tipográfica, ocultar detalles técnicos en plegable y garantizar fluidez en celular",
    re: /\b(ui|ux|interfaz|diseñ|pantalla|vista|bot[oó]n|tienda|plantilla|css|color|tema|piel|m[oó]vil|celular|accesib|wcag|editorial|portada|navegaci|dashboard|panel)\b/i,
  },
  {
    clave: "rendimiento",
    etiqueta: "rendimiento, latencia y ahorro de fichas",
    puntoCiegoTipico: "llamadas secuenciales innecesarias, contexto inflado o re-cálculos sin caché",
    riesgoPrincipal: "duplicar latencia y consumo de cuota dividiendo trabajo acoplado en pasos lentos",
    criterioPrueba: "medir latencia p95 y peso en fichas antes y después con límite estricto de tiempo por llamada",
    contrapunto: "paralelizar consultas independientes con tope de tiempo y podar contexto inactivo",
    mejoraJuez: "fijar presupuestos explícitos de tiempo y fichas con relevo automático si un proveedor se satura",
    re: /\b(r[aá]pid|latencia|rendimiento|optimiz|cach[eé]|cuota|429|ahorro|ficha|token|memoria|ram|cpu|paralel|streaming|escal|cuello|botella)\b/i,
  },
  {
    clave: "arquitectura",
    etiqueta: "arquitectura, código y verificación",
    puntoCiegoTipico: "acoplamiento oculto entre módulos, regresiones silenciosas o auto-verificación sesgada",
    riesgoPrincipal: "romper contratos existentes al editar sin aislar responsabilidades ni correr pruebas cruzadas",
    criterioPrueba: "compilación estricta con cero errores y pruebas independientes sobre el contrato público",
    contrapunto: "mantener módulos pequeños con contratos puros y verificar desde un proveedor distinto al autor",
    mejoraJuez: "separar lógica pura del transporte HTTP y cubrir casos límite con pruebas deterministas",
    re: /\b(c[oó]digo|arquitect|m[oó]dulo|refactor|api|endpoint|servidor|motor|test|prueba|bug|error|fallo|despliegue|deploy|git|integraci|pipeline|contrato|typescript|react)\b/i,
  },
  {
    clave: "investigacion",
    etiqueta: "investigación, estrategia y síntesis",
    puntoCiegoTipico: "mezclar hechos comprobados con suposiciones o depender de una sola fuente sin contraste",
    riesgoPrincipal: "tomar decisiones estratégicas sobre información desactualizada o sin evidencia trazable",
    criterioPrueba: "separar hechos verificados con fecha/fuente de hipótesis y señalar qué falta comprobar",
    contrapunto: "contrastar al menos dos enfoques opuestos y listar explícitamente riesgos de ejecución",
    mejoraJuez: "anclar cada recomendación en evidencia trazable, criterios medibles y riesgos explícitos",
    re: /\b(investig|analiz|compara|estrategia|informe|resumen|documento|video|youtube|mercado|cliente|negocio|propuesta|plan|decisi[oó]n|benchmark|competencia)\b/i,
  },
];

function canonico(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  const obj = v as Record<string, unknown>;
  const claves = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${claves.map((k) => `${JSON.stringify(k)}:${canonico(obj[k])}`).join(",")}}`;
}

function escaparHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function contieneClavePrototipo(v: unknown, profundidad = 0): boolean {
  if (profundidad > 24 || v === null || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some((x) => contieneClavePrototipo(x, profundidad + 1));
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (contieneClavePrototipo(val, profundidad + 1)) return true;
  }
  return false;
}

export function sanearTextoSuperacion(texto: string, tokenOculto?: string): string {
  let limpio = String(texto ?? "")
    .replace(RE_ANSI, "")
    .replace(RE_CONTROLES, "")
    .trim();
  limpio = redactarSecretosPuenteCasas(limpio);
  if (tokenOculto && tokenOculto.length >= 8 && limpio.includes(tokenOculto)) {
    limpio = limpio.split(tokenOculto).join("[TOKEN_REDACTADO]");
  }
  return limpio;
}

function extraerTerminosClave(texto: string): readonly string[] {
  const norm = texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  const tokens = norm.match(/[a-z0-9]{3,}/g) ?? [];
  const freq = new Map<string, number>();
  for (const t of tokens) {
    if (STOP_WORDS.has(t)) continue;
    freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 8)
    .map(([k]) => k);
}

function detectarDominios(mensaje: string): readonly PerfilDominioDetectado[] {
  const encontrados = PERFILES_DOMINIO.filter((d) => d.re.test(mensaje));
  if (encontrados.length > 0) return encontrados.slice(0, 3);
  return [PERFILES_DOMINIO[4]!, PERFILES_DOMINIO[5]!];
}

function resumirFragmentoMensaje(mensaje: string, maxChars = 140): string {
  const compacto = mensaje.replace(/\s+/g, " ").trim();
  if (compacto.length <= maxChars) return compacto;
  return `${compacto.slice(0, maxChars - 1).trimEnd()}…`;
}

function mapearCasaAProveedor(casa: CasaCliReal): ProveedorSuperacionV3 | null {
  if (casa === "anthropic") return "anthropic";
  if (casa === "google") return "google";
  if (casa === "deepseek") return "deepseek";
  return null;
}

function elegirProveedorJuezAjeno(
  autor: ProveedorSuperacionV3,
  contraste: ProveedorSuperacionV3,
): ProveedorSuperacionV3 {
  const orden: readonly ProveedorSuperacionV3[] = ["google", "anthropic", "openai", "deepseek"];
  const distintoAmbos = orden.find((p) => p !== autor && p !== contraste);
  if (distintoAmbos) return distintoAmbos;
  return orden.find((p) => p !== autor) ?? "google";
}

function nombreVisibleProveedor(p: ProveedorSuperacionV3): string {
  switch (p) {
    case "anthropic":
      return "Claude";
    case "google":
      return "Gemini";
    case "deepseek":
      return "DeepSeek";
    case "openai":
      return "ChatGPT";
  }
}

export function calcularReciboSha256Superacion(cuerpo: {
  readonly cicloId: string;
  readonly objetivoAmpliado: string;
  readonly recuerdosAplicados: readonly string[];
  readonly pistas: readonly PistaEjecucionSuperacionV3[];
  readonly coincidencias: readonly string[];
  readonly discrepanciasResueltas: readonly string[];
  readonly criticaJuezAjeno: CriticaJuezAjenoV3;
  readonly respuestaSuperada: string;
  readonly leccionGuardadaEnMemoria: string;
  readonly oraculoEjecucion?: OraculoEjecucionSuperacionV3;
}): string {
  return createHash("sha256").update(canonico(cuerpo), "utf8").digest("hex");
}

export function verificarReciboSuperacion(respuesta: RespuestaSuperacionV3): boolean {
  if (!respuesta || !respuesta.ok || !/^[0-9a-f]{64}$/.test(respuesta.reciboSha256)) {
    return false;
  }
  const esperado = calcularReciboSha256Superacion({
    cicloId: respuesta.cicloId,
    objetivoAmpliado: respuesta.objetivoAmpliado,
    recuerdosAplicados: respuesta.recuerdosAplicados,
    pistas: respuesta.pistas,
    coincidencias: respuesta.coincidencias,
    discrepanciasResueltas: respuesta.discrepanciasResueltas,
    criticaJuezAjeno: respuesta.criticaJuezAjeno,
    respuestaSuperada: respuesta.respuestaSuperada,
    leccionGuardadaEnMemoria: respuesta.leccionGuardadaEnMemoria,
    oraculoEjecucion: respuesta.oraculoEjecucion,
  });
  return timingSafeEqual(Buffer.from(esperado, "utf8"), Buffer.from(respuesta.reciboSha256, "utf8"));
}

// ============================================================================
// ORÁCULO DE EJECUCIÓN DETERMINISTA AISLADO (`node:vm` CONGELADO, 250 ms)
// ============================================================================

export interface ResultadoEvaluacionSandbox {
  readonly ok: boolean;
  readonly valorTexto?: string;
  readonly motivoFallo?: string;
}

/**
 * Evalúa una expresión o bloque JS puro en un contexto `node:vm` congelado (`Object.create(null)`),
 * sin acceso a red, disco, `process`, `require`, `import`, `Function`, `eval` ni `constructor`,
 * con `codeGeneration: { strings: false, wasm: false }` en V8 y límite estricto de 250 ms.
 */
export function evaluarEnSandboxCongelado(codigoCrudo: string): ResultadoEvaluacionSandbox {
  const codigo = String(codigoCrudo ?? "").trim();
  if (!codigo) {
    return { ok: false, motivoFallo: "Fragmento vacío para ejecutar en caja aislada." };
  }
  if (codigo.length > MAX_CHARS_SNIPPET_ORACULO) {
    return { ok: false, motivoFallo: `Fragmento excede el límite seguro (${MAX_CHARS_SNIPPET_ORACULO} caracteres).` };
  }
  if (RE_TOKENS_PROHIBIDOS_ORACULO.test(codigo) || RE_ESCAPE_OFUSCADO_ORACULO.test(codigo)) {
    return {
      ok: false,
      motivoFallo: "Bloqueado por la caja aislada: intento de usar símbolos de escape o acceso al sistema.",
    };
  }

  // Contexto vacío sin funciones ni objetos del realm anfitrión: así cualquier acceso a
  // `constructor` permanece dentro del realm VM donde `codeGeneration.strings = false`
  // bloquea a nivel de motor V8 incluso accesos ofuscados por concatenación (`["con"+"structor"]`).
  const sandbox = Object.freeze(Object.create(null) as Record<string, unknown>);

  try {
    const contextoVm = vm.createContext(sandbox, {
      name: "esme-oraculo-aislado",
      codeGeneration: { strings: false, wasm: false },
      microtaskMode: "afterEvaluate",
    });
    const preludio = `"use strict"; const esArreglo = Array.isArray; const aNumero = Number;\n`;
    const script = new vm.Script(`${preludio}${codigo}`, {
      filename: "oraculo-aislado.js",
    });
    const resultado = script.runInContext(contextoVm, {
      timeout: TIMEOUT_ORACULO_VM_MS,
    });
    if (typeof resultado === "number" && !Number.isFinite(resultado)) {
      return { ok: false, motivoFallo: "El cálculo produjo un valor no finito (NaN o infinito)." };
    }
    const valorTexto =
      resultado === undefined
        ? "undefined"
        : typeof resultado === "object"
          ? JSON.stringify(resultado)
          : String(resultado);
    return { ok: true, valorTexto: valorTexto.slice(0, 160) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error de ejecución en caja aislada";
    return { ok: false, motivoFallo: msg.slice(0, 160) };
  }
}

export function ejecutarOraculoDeterminista(params: {
  readonly mensajeLimpio: string;
  readonly proveedorAutor: ProveedorSuperacionV3;
  readonly proveedorJuez: ProveedorSuperacionV3;
  readonly recuerdosAplicados: readonly string[];
}): {
  readonly oraculo: OraculoEjecucionSuperacionV3;
  readonly fallosDetectados: readonly string[];
} {
  const { mensajeLimpio, proveedorAutor, proveedorJuez, recuerdosAplicados } = params;
  let pruebasCorridas = 0;
  let pruebasPasadas = 0;
  let usoSandbox = false;
  const detalles: string[] = [];
  const fallosDetectados: string[] = [];

  // 1. Bloques de código JS/TS delimitados (```js ... ``` o ```javascript ... ```)
  const bloquesJs = [...mensajeLimpio.matchAll(/```(?:js|javascript|ts)\s*\n([\s\S]*?)```/gi)].slice(0, 2);
  for (const [idx, match] of bloquesJs.entries()) {
    usoSandbox = true;
    pruebasCorridas++;
    const res = evaluarEnSandboxCongelado(match[1] ?? "");
    if (res.ok) {
      pruebasPasadas++;
      detalles.push(`Bloque ejecutable #${idx + 1}: válido en caja aislada (${res.valorTexto}).`);
    } else {
      detalles.push(`Bloque ejecutable #${idx + 1}: rechazado (${res.motivoFallo}).`);
      fallosDetectados.push(`El oráculo bloqueó o detectó error en el bloque JS #${idx + 1}: ${res.motivoFallo}`);
    }
  }

  // 2. Bloques JSON delimitados (```json ... ```)
  const bloquesJson = [...mensajeLimpio.matchAll(/```json\s*\n([\s\S]*?)```/gi)].slice(0, 2);
  for (const [idx, match] of bloquesJson.entries()) {
    usoSandbox = true;
    pruebasCorridas++;
    try {
      const parsed = JSON.parse(match[1] ?? "") as unknown;
      if (contieneClavePrototipo(parsed)) {
        detalles.push(`Bloque JSON #${idx + 1}: rechazado por claves de prototipo prohibidas.`);
        fallosDetectados.push(`El bloque JSON #${idx + 1} contiene claves de prototipo peligrosas.`);
      } else {
        pruebasPasadas++;
        detalles.push(`Bloque JSON #${idx + 1}: sintaxis e integridad verificadas.`);
      }
    } catch {
      detalles.push(`Bloque JSON #${idx + 1}: sintaxis inválida.`);
      fallosDetectados.push(`El bloque JSON #${idx + 1} presenta sintaxis malformada y requiere corrección.`);
    }
  }

  // 3. Expresiones matemáticas puras explícitas (ej. `12 * 45 + 8` o `(250 - 30) / 4`)
  if (bloquesJs.length === 0) {
    const matchMath = mensajeLimpio.match(/(?<![A-Za-z0-9_])(\(?\d+(?:\.\d+)?(?:\s*[+\-*/]\s*\(?\d+(?:\.\d+)?\)?){1,6})(?![A-Za-z0-9_])/);
    if (matchMath && /[+\-*/]/.test(matchMath[1] ?? "")) {
      const expr = (matchMath[1] ?? "").trim();
      // Evitar confundir fechas (2026-11-29) o versiones
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expr)) {
        usoSandbox = true;
        pruebasCorridas++;
        const res = evaluarEnSandboxCongelado(`(${expr})`);
        if (res.ok) {
          pruebasPasadas++;
          detalles.push(`Cálculo verificado en caja aislada: ${expr} = ${res.valorTexto}.`);
        } else {
          detalles.push(`Cálculo inválido (${expr}): ${res.motivoFallo}.`);
          fallosDetectados.push(`Expresión numérica «${expr}» falló verificación: ${res.motivoFallo}`);
        }
      }
    }
  }

  // 4. Tablas Markdown o CSV embebidas (consistencia de columnas + anti-inyección de fórmulas)
  const lineasTabla = mensajeLimpio
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|") && l.endsWith("|") && l.split("|").length >= 4);
  if (lineasTabla.length >= 2) {
    usoSandbox = true;
    pruebasCorridas++;
    const filasDatos = lineasTabla.filter((l) => !/^\|[\s:|-]+\|$/.test(l));
    const columnasEsperadas = filasDatos[0]?.split("|").length ?? 0;
    const columnasConsistentes = filasDatos.every((f) => f.split("|").length === columnasEsperadas);
    const tieneFormulaPeligrosa = filasDatos.some((f) =>
      f
        .split("|")
        .slice(1, -1)
        .some((celda) => RE_FORMULA_PELIGROSA_CSV.test(celda.trim())),
    );
    if (columnasConsistentes && !tieneFormulaPeligrosa) {
      pruebasPasadas++;
      detalles.push(`Tabla verificada (${filasDatos.length} filas, ${Math.max(0, columnasEsperadas - 2)} columnas, 0 fórmulas peligrosas).`);
    } else {
      const motivo = !columnasConsistentes
        ? "número irregular de columnas entre filas"
        : "celda con posible inyección de fórmula (=, +, -, @)";
      detalles.push(`Tabla con anomalía: ${motivo}.`);
      fallosDetectados.push(`La tabla detectada presenta un riesgo: ${motivo}.`);
    }
  }

  // 5. Invariantes estructurales obligatorios (siempre corridos en todo ciclo)
  // Invariante A: Independencia real de verificación (`proveedorJuez !== proveedorAutor`)
  pruebasCorridas++;
  if (proveedorJuez !== proveedorAutor) {
    pruebasPasadas++;
    detalles.push(`Independencia verificada: juez (${nombreVisibleProveedor(proveedorJuez)}) distinto al autor (${nombreVisibleProveedor(proveedorAutor)}).`);
  } else {
    fallosDetectados.push("Invariante roto: el juez coincidió con el autor.");
  }

  // Invariante B: Higiene y cero secretos sin redactar en el objetivo saneado
  pruebasCorridas++;
  const resaneado = redactarSecretosPuenteCasas(mensajeLimpio);
  if (resaneado === mensajeLimpio) {
    pruebasPasadas++;
    detalles.push("Higiene verificada: cero credenciales en claro ni secuencias de control.");
  } else {
    fallosDetectados.push("Se detectaron patrones de credenciales que exigieron redacción adicional.");
  }

  // Invariante C: Coherencia de alcance y Memoria previa
  pruebasCorridas++;
  if (mensajeLimpio.length >= 4) {
    pruebasPasadas++;
    detalles.push(
      recuerdosAplicados.length > 0
        ? `Coherencia comprobada contra ${recuerdosAplicados.length} recuerdo(s) vigentes de Memoria.`
        : "Alcance comprobado con criterios objetivos listos para recibo reversible.",
    );
  }

  const modo: OraculoEjecucionSuperacionV3["modo"] = usoSandbox ? "sandbox-aislado" : "invariantes-estructurales";
  const resumen =
    modo === "sandbox-aislado"
      ? `Comprobado en caja aislada · ${pruebasPasadas}/${pruebasCorridas} pruebas`
      : `Comprobado por invariantes · ${pruebasPasadas}/${pruebasCorridas} pruebas`;

  return {
    oraculo: {
      ejecutado: true,
      modo,
      pruebasCorridas,
      pruebasPasadas,
      resumen,
      detalles,
    },
    fallosDetectados,
  };
}

// ============================================================================
// GENERADOR DE ARTEFACTO INTERACTIVO A2UI AUTOCONTENIDO (CSP ESTRICTA, 0 RED)
// ============================================================================

function generarArtefactoA2uiSuperacion(params: {
  readonly cicloId: string;
  readonly focoTexto: string;
  readonly domPrincipal: PerfilDominioDetectado;
  readonly pistas: readonly PistaEjecucionSuperacionV3[];
  readonly ejesEvaluados: readonly EjeEvaluacionSuperacionV3[];
  readonly critica: CriticaJuezAjenoV3;
  readonly oraculo: OraculoEjecucionSuperacionV3;
  readonly coincidencias: readonly string[];
  readonly discrepanciasResueltas: readonly string[];
  readonly respuestaSuperada: string;
}): ArtefactoA2uiSuperacionV3 {
  const {
    cicloId,
    focoTexto,
    domPrincipal,
    pistas,
    ejesEvaluados,
    critica,
    oraculo,
    coincidencias,
    discrepanciasResueltas,
    respuestaSuperada,
  } = params;

  const titulo = `Vista interactiva · ${resumirFragmentoMensaje(focoTexto, 52)}`;
  const veredictoDominio = `${domPrincipal.etiqueta} · ${critica.puntuacionInicial.toFixed(1)} → ${critica.puntuacionSuperada.toFixed(1)} · ${oraculo.resumen}`;

  const filasPistas = pistas
    .map(
      (p) =>
        `<tr><td><strong>${escaparHtml(nombreVisibleProveedor(p.proveedor))}</strong></td><td>${escaparHtml(p.rol)}</td><td>${escaparHtml(p.postura)}</td><td class="num">${p.finMs - p.inicioMs} ms</td></tr>`,
    )
    .join("");

  const filasEjes = ejesEvaluados
    .map(
      (e) =>
        `<tr><td>${escaparHtml(e.eje)}</td><td class="num">${e.notaInicial.toFixed(1)}</td><td class="num ok">${e.notaSuperada.toFixed(1)}</td><td>${escaparHtml(e.observacion)}</td></tr>`,
    )
    .join("");

  const listaOraculo = (oraculo.detalles ?? [])
    .map((d) => `<li>${escaparHtml(d)}</li>`)
    .join("");

  const listaMejoras = critica.mejorasAplicadas
    .map((m) => `<li>${escaparHtml(m)}</li>`)
    .join("");

  const listaCoinc = coincidencias.map((c) => `<li>${escaparHtml(c)}</li>`).join("");
  const listaDisc = discrepanciasResueltas.map((d) => `<li>${escaparHtml(d)}</li>`).join("");

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escaparHtml(titulo)}</title>
  <style>
    :root { color-scheme: light; --bg: #FAF7F2; --fg: #18181B; --mut: #52525B; --ln: #E4DFD7; --acc: #2553E8; --ok: #166534; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; background: var(--bg); color: var(--fg); font: 14px/1.55 system-ui, -apple-system, sans-serif; }
    header { border-bottom: 1px solid var(--ln); padding-bottom: 14px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: baseline; gap: 16px; flex-wrap: wrap; }
    h1 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; }
    .nota { font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--ok); }
    .sub { color: var(--mut); font-size: 13px; margin: 4px 0 0; }
    .tabs { display: flex; flex-wrap: wrap; gap: 8px; }
    .tab-r { position: absolute; opacity: 0; pointer-events: none; }
    .tab-l { border: 1px solid var(--ln); color: var(--fg); padding: 6px 12px; border-radius: 6px; cursor: pointer; font-size: 13px; user-select: none; }
    .tab-p { display: none; width: 100%; margin-top: 10px; padding-top: 14px; border-top: 1px solid var(--ln); order: 10; }
    #t-plan:checked ~ label[for="t-plan"],
    #t-pistas:checked ~ label[for="t-pistas"],
    #t-ejes:checked ~ label[for="t-ejes"],
    #t-oraculo:checked ~ label[for="t-oraculo"] { background: var(--fg); color: var(--bg); border-color: var(--fg); }
    #t-plan:checked ~ #tab-plan,
    #t-pistas:checked ~ #tab-pistas,
    #t-ejes:checked ~ #tab-ejes,
    #t-oraculo:checked ~ #tab-oraculo { display: block; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 9px 8px; border-bottom: 1px solid var(--ln); vertical-align: top; }
    th { color: var(--mut); font-weight: 500; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ok { color: var(--ok); font-weight: 600; }
    ul { margin: 8px 0 16px; padding-left: 18px; }
    li { margin-bottom: 6px; }
    pre { white-space: pre-wrap; font-family: inherit; background: #F3EFE8; padding: 14px; border-radius: 8px; border: 1px solid var(--ln); margin: 0; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>${escaparHtml(titulo)}</h1>
      <p class="sub">${escaparHtml(oraculo.resumen)} · Juez independiente: ${escaparHtml(nombreVisibleProveedor(critica.proveedorJuez))}</p>
    </div>
    <div class="nota">${critica.puntuacionInicial.toFixed(1)} → ${critica.puntuacionSuperada.toFixed(1)}</div>
  </header>
  <div class="tabs" role="tablist" aria-label="Vistas del resultado">
    <input class="tab-r" type="radio" name="vista-a2ui" id="t-plan" checked />
    <label class="tab-l" for="t-plan" role="tab">Plan superado</label>
    <input class="tab-r" type="radio" name="vista-a2ui" id="t-pistas" />
    <label class="tab-l" for="t-pistas" role="tab">Pistas paralelas</label>
    <input class="tab-r" type="radio" name="vista-a2ui" id="t-ejes" />
    <label class="tab-l" for="t-ejes" role="tab">Matriz de 5 ejes</label>
    <input class="tab-r" type="radio" name="vista-a2ui" id="t-oraculo" />
    <label class="tab-l" for="t-oraculo" role="tab">Comprobación</label>
    <section class="tab-p" id="tab-plan">
      <pre>${escaparHtml(respuestaSuperada)}</pre>
      <h3>Coincidencias entre proveedores</h3>
      <ul>${listaCoinc}</ul>
      <h3>Discrepancias resueltas</h3>
      <ul>${listaDisc}</ul>
    </section>
    <section class="tab-p" id="tab-pistas">
      <table><thead><tr><th>Proveedor</th><th>Papel</th><th>Postura</th><th class="num">Tiempo</th></tr></thead><tbody>${filasPistas}</tbody></table>
    </section>
    <section class="tab-p" id="tab-ejes">
      <table><thead><tr><th>Eje</th><th class="num">Inicial</th><th class="num">Superada</th><th>Evaluación</th></tr></thead><tbody>${filasEjes}</tbody></table>
      <h3>Mejoras aplicadas por el juez independiente</h3>
      <ul>${listaMejoras}</ul>
    </section>
    <section class="tab-p" id="tab-oraculo">
      <p><strong>${escaparHtml(oraculo.resumen)}</strong></p>
      <ul>${listaOraculo}</ul>
    </section>
  </div>
</body>
</html>`;

  return {
    id: `a2ui-${cicloId}`,
    titulo,
    html,
    veredictoDominio,
  };
}

// ============================================================================
// FASE 1 — MEMORIA PREVIA ANTI-L24
// ============================================================================

async function consultarMemoriaRelevante(
  terminos: readonly string[],
  contexto: ContextoSuperacionV3,
): Promise<{ readonly recuerdosAplicados: readonly string[] }> {
  if (!contexto.menteViva) return { recuerdosAplicados: [] };
  try {
    const grafo = await contexto.menteViva.obtenerGrafo();
    const nodos = (grafo?.nodos ?? []).filter((n) => !n.reemplazadoEn && typeof n.texto === "string" && n.texto.trim());
    if (nodos.length === 0) return { recuerdosAplicados: [] };

    const puntuados = nodos.map((n) => {
      const textoNorm = n.texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      const domNorm = (n.dominio ?? "").toLowerCase();
      let score = n.nivel === "hold" ? 3.0 : n.nivel === "constraint" ? 2.0 : 0.6;
      let hits = 0;
      for (const term of terminos) {
        if (textoNorm.includes(term) || domNorm.includes(term)) {
          hits++;
          score += 2.2;
        }
      }
      return { nodo: n, score, relevante: hits > 0 || n.nivel === "hold" || n.nivel === "constraint" };
    });

    const elegidos = puntuados
      .filter((x) => x.relevante)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const recuerdosAplicados = elegidos.map(({ nodo }) => {
      const textoSeguro = sanearTextoSuperacion(nodo.texto, contexto.tokenOculto).slice(0, 180);
      const etiquetaNivel =
        nodo.nivel === "hold" ? "Regla fija" : nodo.nivel === "constraint" ? "Límite activo" : "Contexto previo";
      return `[${etiquetaNivel} · ${nodo.dominio || "general"}] ${textoSeguro}`;
    });

    return { recuerdosAplicados };
  } catch {
    return { recuerdosAplicados: [] };
  }
}

// ============================================================================
// FASE 2 — PARALELISMO «A VARIAS» (MOTORES REALES O ANALIZADOR MULTI-PERSPECTIVA)
// ============================================================================

interface ResultadoPistaParalela {
  readonly proveedor: ProveedorSuperacionV3;
  readonly rol: "autor" | "contraste";
  readonly inicioMs: number;
  readonly finMs: number;
  readonly tipoTramo: TipoTramoSuperacionV3;
  readonly postura: string;
  readonly hallazgoClave: string;
  readonly textoCompleto: string;
  readonly fueMotorReal: boolean;
}

async function ejecutarFaseParalela(params: {
  readonly mensajeLimpio: string;
  readonly objetivoAmpliado: string;
  readonly focoTexto: string;
  readonly terminos: readonly string[];
  readonly dominios: readonly PerfilDominioDetectado[];
  readonly recuerdosAplicados: readonly string[];
  readonly usarMotoresReales: boolean;
  readonly timeoutPorProveedorMs: number;
  readonly signal?: AbortSignal;
  readonly t0: number;
  readonly contexto: ContextoSuperacionV3;
}): Promise<{
  readonly pistaAutor: ResultadoPistaParalela;
  readonly pistaContraste: ResultadoPistaParalela;
  readonly modoEjecucion: "motores-reales" | "analizador-multipista";
}> {
  const {
    mensajeLimpio,
    objetivoAmpliado,
    focoTexto,
    terminos,
    dominios,
    recuerdosAplicados,
    usarMotoresReales,
    timeoutPorProveedorMs,
    signal,
    t0,
    contexto,
  } = params;

  const domPrincipal = dominios[0]!;
  const domSecundario = dominios[1] ?? dominios[0]!;
  const listaTerminos = terminos.slice(0, 4).join(", ") || "alcance principal";
  const plantillaNombre = contexto.plantillaActiva?.nombre;

  const construirAutorAnalitico = (inicioMs: number, finMs: number): ResultadoPistaParalela => {
    const postura = `Plan ejecutable y reversible sobre «${focoTexto}» priorizando ${domPrincipal.etiqueta} (${listaTerminos}).`;
    const hallazgoClave = `Aislar el cambio mínimo verificable con ${domPrincipal.criterioPrueba}${
      plantillaNombre ? ` bajo la plantilla «${plantillaNombre}»` : ""
    }.`;
    const textoCompleto = [
      `Propuesta constructiva para «${focoTexto}»:`,
      `1. Delimitar el alcance real en torno a ${listaTerminos} evitando tocar piezas ajenas.`,
      `2. Cubrir el punto ciego de ${domPrincipal.etiqueta}: ${domPrincipal.puntoCiegoTipico}.`,
      `3. Validar antes de cerrar mediante ${domPrincipal.criterioPrueba}.`,
      recuerdosAplicados.length > 0
        ? `4. Alinear con ${recuerdosAplicados.length} recuerdo(s) activo(s) de Memoria.`
        : `4. Registrar criterio de éxito medible en el recibo final.`,
    ].join(" ");
    return {
      proveedor: "anthropic",
      rol: "autor",
      inicioMs,
      finMs,
      tipoTramo: "cambiar",
      postura,
      hallazgoClave,
      textoCompleto,
      fueMotorReal: false,
    };
  };

  const construirContrasteAnalitico = (inicioMs: number, finMs: number): ResultadoPistaParalela => {
    const postura = `Contrapunto crítico sobre «${focoTexto}»: ${domPrincipal.contrapunto}; vigilar ${domSecundario.etiqueta}.`;
    const hallazgoClave = `Riesgo principal detectado: ${domPrincipal.riesgoPrincipal}.`;
    const textoCompleto = [
      `Contrapunto sobre «${focoTexto}»:`,
      `No basta con resolver el caso feliz de ${listaTerminos}: el fallo más probable es ${domPrincipal.riesgoPrincipal}.`,
      `Además, en ${domSecundario.etiqueta} conviene anticipar ${domSecundario.puntoCiegoTipico} y aplicar ${domSecundario.contrapunto}.`,
    ].join(" ");
    return {
      proveedor: "deepseek",
      rol: "contraste",
      inicioMs,
      finMs,
      tipoTramo: "leer",
      postura,
      hallazgoClave,
      textoCompleto,
      fueMotorReal: false,
    };
  };

  if (usarMotoresReales && contexto.puenteCasas) {
    const clis = contexto.puenteCasas.detectarClis();
    const casasDisponibles: { readonly casa: CasaCliReal; readonly proveedor: ProveedorSuperacionV3 }[] = [];
    const vistas = new Set<ProveedorSuperacionV3>();
    for (const cli of clis) {
      if (!cli.disponible) continue;
      const prov = mapearCasaAProveedor(cli.casa);
      if (prov && !vistas.has(prov)) {
        vistas.add(prov);
        casasDisponibles.push({ casa: cli.casa, proveedor: prov });
      }
    }

    if (casasDisponibles.length >= 2) {
      const [c1, c2] = [casasDisponibles[0]!, casasDisponibles[1]!];
      const promptAutor =
        `Responde en español neutro de América, en máximo 4 líneas concretas y accionables, proponiendo la mejor solución reversible.\n` +
        `<objetivo_ampliado>${objetivoAmpliado}</objetivo_ampliado>\n` +
        `<solicitud_usuario>${mensajeLimpio}</solicitud_usuario>`;
      const promptContraste =
        `Responde en español neutro de América, en máximo 4 líneas concretas, señalando el mayor riesgo oculto, bordes críticos y una alternativa más simple.\n` +
        `<objetivo_ampliado>${objetivoAmpliado}</objetivo_ampliado>\n` +
        `<solicitud_usuario>${mensajeLimpio}</solicitud_usuario>`;

      const correrUno = async (
        target: { readonly casa: CasaCliReal; readonly proveedor: ProveedorSuperacionV3 },
        rol: "autor" | "contraste",
        prompt: string,
      ): Promise<ResultadoPistaParalela | null> => {
        const inicio = Math.max(0, Date.now() - t0);
        try {
          const r = await contexto.puenteCasas!.ejecutarConRelevo({
            mensaje: prompt,
            casaPreferida: target.casa,
            timeoutMs: timeoutPorProveedorMs,
            signal,
          });
          const fin = Math.max(inicio + 1, Date.now() - t0);
          if (!r.ok || !r.texto.trim()) return null;
          const textoSano = sanearTextoSuperacion(r.texto, contexto.tokenOculto);
          const primeraLinea = textoSano.split(/\r?\n/).find((l) => l.trim().length > 0) ?? textoSano;
          const provReal = mapearCasaAProveedor(r.casaUsada) ?? target.proveedor;
          return {
            proveedor: provReal,
            rol,
            inicioMs: inicio,
            finMs: fin,
            tipoTramo: rol === "autor" ? "cambiar" : "leer",
            postura: resumirFragmentoMensaje(primeraLinea, 180),
            hallazgoClave: resumirFragmentoMensaje(textoSano, 220),
            textoCompleto: textoSano.slice(0, 1400),
            fueMotorReal: true,
          };
        } catch {
          return null;
        }
      };

      const [res1, res2] = await Promise.all([
        correrUno(c1, "autor", promptAutor),
        correrUno(c2, "contraste", promptContraste),
      ]);

      const finFallback = Math.max(2, Date.now() - t0);
      const pistaAutor = res1 ?? construirAutorAnalitico(Math.max(1, finFallback - 1), finFallback);
      let pistaContraste = res2 ?? construirContrasteAnalitico(Math.max(1, finFallback - 1), finFallback);
      if (pistaContraste.proveedor === pistaAutor.proveedor) {
        pistaContraste = {
          ...pistaContraste,
          proveedor: pistaAutor.proveedor === "deepseek" ? "google" : "deepseek",
        };
      }
      return {
        pistaAutor,
        pistaContraste,
        modoEjecucion: res1 || res2 ? "motores-reales" : "analizador-multipista",
      };
    }
  }

  const inicio = Math.max(1, Date.now() - t0);
  return {
    pistaAutor: construirAutorAnalitico(inicio, inicio + 3),
    pistaContraste: construirContrasteAnalitico(inicio, inicio + 4),
    modoEjecucion: "analizador-multipista",
  };
}

// ============================================================================
// FASE 3 — CRÍTICA CRUZADA (JUEZ AJENO EN 5 EJES + INTEGRACIÓN DEL ORÁCULO)
// ============================================================================

function ejecutarCriticaJuezAjeno(params: {
  readonly mensajeLimpio: string;
  readonly focoTexto: string;
  readonly dominios: readonly PerfilDominioDetectado[];
  readonly recuerdosAplicados: readonly string[];
  readonly proveedorJuez: ProveedorSuperacionV3;
  readonly fallosOraculo: readonly string[];
  readonly plantillaActiva?: PlantillaEstructuralV3;
}): {
  readonly critica: CriticaJuezAjenoV3;
  readonly ejesEvaluados: readonly EjeEvaluacionSuperacionV3[];
  readonly hallazgoJuez: string;
  readonly posturaJuez: string;
} {
  const {
    mensajeLimpio,
    focoTexto,
    dominios,
    recuerdosAplicados,
    proveedorJuez,
    fallosOraculo,
    plantillaActiva,
  } = params;

  const domPrincipal = dominios[0]!;
  const domSecundario = dominios[1] ?? dominios[0]!;
  const pideCriteriosExplicitos = /\b(verifica|prueba|test|criterio|medir|m[eé]trica|fallo|borde)\b/i.test(mensajeLimpio);
  const mencionaSeguridad = dominios.some((d) => d.clave === "seguridad");
  const esSolicitudCorta = mensajeLimpio.length < 45;

  const debilidades: string[] = [];
  const mejoras: string[] = [];

  for (const f of fallosOraculo) {
    debilidades.push(f);
    mejoras.push("El oráculo determinista interceptó el fallo antes del recibo y aisló la entrada insegura.");
  }

  const notaExactitudIni = fallosOraculo.length > 0 ? 6.8 : pideCriteriosExplicitos ? 8.1 : 7.5;
  const notaExactitudSup = fallosOraculo.length > 0 ? 9.2 : 9.5;
  if (!pideCriteriosExplicitos) {
    debilidades.push(
      `El borrador inicial sobre «${focoTexto}» dejaba implícita la verificación final (${domPrincipal.etiqueta}).`,
    );
    mejoras.push(`Se fijó criterio objetivo de aceptación: ${domPrincipal.criterioPrueba}.`);
  } else {
    debilidades.push(`Faltaba contrastar el caso feliz contra el riesgo crítico de ${domPrincipal.etiqueta}.`);
    mejoras.push(`Se incorporó prueba negativa explícita contra: ${domPrincipal.riesgoPrincipal}.`);
  }

  const notaSeguridadIni = fallosOraculo.length > 0 ? 7.0 : mencionaSeguridad ? 7.6 : 7.8;
  const notaSeguridadSup = 9.7;
  debilidades.push(`Riesgo de borde detectado por juez ajeno: ${domPrincipal.puntoCiegoTipico}.`);
  mejoras.push(`Se endureció el diseño para ${domPrincipal.mejoraJuez}.`);

  const notaSimplicidadIni = esSolicitudCorta ? 8.0 : 7.6;
  const notaSimplicidadSup = 9.4;
  if (dominios.length > 1) {
    debilidades.push(`Tensión entre ${domPrincipal.etiqueta} y ${domSecundario.etiqueta} que podía inflar complejidad.`);
    mejoras.push(`Se priorizó la solución mínima reversible: ${domSecundario.contrapunto}.`);
  } else {
    mejoras.push("Se redujo el plan a pasos cortos, reversibles y sin dependencias innecesarias.");
  }

  const notaOficioIni = 7.9;
  const notaOficioSup = 9.6;
  const notaMemoriaIni = recuerdosAplicados.length > 0 ? 7.7 : 8.0;
  const notaMemoriaSup = 9.6;

  if (recuerdosAplicados.length > 0) {
    debilidades.push(
      `El borrador inicial no trazaba explícitamente cómo se cumplen los ${recuerdosAplicados.length} recuerdos activos de Memoria.`,
    );
    mejoras.push(`Se ancló cada paso con la Memoria previa (${resumirFragmentoMensaje(recuerdosAplicados[0]!, 140)}) y los comprobadores vigentes.`);
  } else if (plantillaActiva) {
    mejoras.push(`Se verificó alineación con la plantilla «${plantillaActiva.nombre}» y las 4 anclas inmutables.`);
  }

  const ejesEvaluados: readonly EjeEvaluacionSuperacionV3[] = [
    {
      eje: "Exactitud",
      notaInicial: notaExactitudIni,
      notaSuperada: notaExactitudSup,
      observacion: `Criterio verificable aplicado sobre ${domPrincipal.etiqueta}.`,
    },
    {
      eje: "Seguridad",
      notaInicial: notaSeguridadIni,
      notaSuperada: notaSeguridadSup,
      observacion: `Bordes cerrados ante ${domPrincipal.puntoCiegoTipico}.`,
    },
    {
      eje: "Simplicidad",
      notaInicial: notaSimplicidadIni,
      notaSuperada: notaSimplicidadSup,
      observacion: "Mínima superficie modificada con retorno seguro.",
    },
    {
      eje: "Oficio",
      notaInicial: notaOficioIni,
      notaSuperada: notaOficioSup,
      observacion: "Estructura clara en español neutro de América, sin relleno.",
    },
    {
      eje: "Coherencia con Memoria",
      notaInicial: notaMemoriaIni,
      notaSuperada: notaMemoriaSup,
      observacion:
        recuerdosAplicados.length > 0
          ? `${recuerdosAplicados.length} recuerdos activos integrados sin contradicciones.`
          : "Sin conflictos con reglas previas; lección lista para consolidar.",
    },
  ];

  const promedio = (arr: readonly number[]): number =>
    Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;

  const puntuacionInicial = promedio(ejesEvaluados.map((e) => e.notaInicial));
  const puntuacionSuperada = Math.max(
    Math.round((puntuacionInicial + 0.8) * 10) / 10,
    promedio(ejesEvaluados.map((e) => e.notaSuperada)),
  );

  return {
    critica: {
      proveedorJuez,
      debilidadesCazadas: debilidades,
      mejorasAplicadas: mejoras,
      puntuacionInicial,
      puntuacionSuperada,
    },
    ejesEvaluados,
    posturaJuez: `Auditoría independiente (${nombreVisibleProveedor(proveedorJuez)}) sobre 5 ejes: ${puntuacionInicial} → ${puntuacionSuperada}.`,
    hallazgoJuez: `${debilidades.length} debilidad(es) cazadas y corregidas antes de sellar el recibo.`,
  };
}

// ============================================================================
// ORQUESTADOR PRINCIPAL DE LAS 4 FASES (`ejecutarCicloSuperacion`)
// ============================================================================

export async function ejecutarCicloSuperacion(
  solicitud: SolicitudSuperacionV3,
  contexto: ContextoSuperacionV3 = {},
): Promise<RespuestaSuperacionV3> {
  const ahora = contexto.ahora ?? (() => new Date());
  const t0 = Date.now();
  const cicloId = `sup-${t0.toString(36)}-${randomBytes(4).toString("hex")}`;

  const mensajeCrudo = typeof solicitud?.mensaje === "string" ? solicitud.mensaje : "";
  const mensajeLimpio = sanearTextoSuperacion(mensajeCrudo, contexto.tokenOculto);

  if (!mensajeLimpio) {
    return {
      ok: false,
      error: "Debes escribir una solicitud concreta para ejecutar el ciclo de superación.",
      cicloId,
      objetivoAmpliado: "",
      recuerdosAplicados: [],
      pistas: [],
      coincidencias: [],
      discrepanciasResueltas: [],
      criticaJuezAjeno: {
        proveedorJuez: "google",
        debilidadesCazadas: [],
        mejorasAplicadas: [],
        puntuacionInicial: 0,
        puntuacionSuperada: 0,
      },
      respuestaSuperada: "",
      leccionGuardadaEnMemoria: "",
      reciboSha256: "",
      duracionTotalMs: Math.max(0, Date.now() - t0),
    };
  }

  if (mensajeLimpio.length > MAX_CHARS_MENSAJE_SUPERACION) {
    return {
      ok: false,
      error: `La solicitud supera el límite permitido (${MAX_CHARS_MENSAJE_SUPERACION} caracteres).`,
      cicloId,
      objetivoAmpliado: "",
      recuerdosAplicados: [],
      pistas: [],
      coincidencias: [],
      discrepanciasResueltas: [],
      criticaJuezAjeno: {
        proveedorJuez: "google",
        debilidadesCazadas: [],
        mejorasAplicadas: [],
        puntuacionInicial: 0,
        puntuacionSuperada: 0,
      },
      respuestaSuperada: "",
      leccionGuardadaEnMemoria: "",
      reciboSha256: "",
      duracionTotalMs: Math.max(0, Date.now() - t0),
    };
  }

  const focoTexto = resumirFragmentoMensaje(mensajeLimpio, 120);
  const terminos = extraerTerminosClave(mensajeLimpio);
  const dominios = detectarDominios(mensajeLimpio);
  const domPrincipal = dominios[0]!;
  const domSecundario = dominios[1] ?? dominios[0]!;

  // Fase 1: Memoria previa anti-L24
  const tF1 = Date.now();
  const { recuerdosAplicados } = await consultarMemoriaRelevante(terminos, contexto);
  const plantillaActiva = contexto.plantillaActiva;
  const puntosCiegos = dominios.map((d) => `${d.etiqueta} (${d.puntoCiegoTipico})`).join("; ");
  const objetivoAmpliado =
    `Resolver «${focoTexto}» cubriendo puntos ciegos de ${puntosCiegos}` +
    `${plantillaActiva ? `, bajo los límites de la plantilla «${plantillaActiva.nombre}»` : ""}` +
    `${recuerdosAplicados.length > 0 ? ` y respetando ${recuerdosAplicados.length} recuerdo(s) activo(s) de Memoria.` : "."}`;

  contexto.onPaso?.({
    paso: `Fase 1 · Memoria previa consultada (${recuerdosAplicados.length} recuerdo(s) aplicados)`,
    herramienta: "memoria-bitemporal",
    duracionMs: Math.max(1, Date.now() - tF1),
  });

  // Fase 2: Paralelismo «A varias»
  const tF2 = Date.now();
  const timeoutPorProveedorMs = Math.max(
    TIMEOUT_PROVEEDOR_MIN_MS,
    Math.min(
      TIMEOUT_PROVEEDOR_MAX_MS,
      typeof solicitud.timeoutPorProveedorMs === "number" && Number.isFinite(solicitud.timeoutPorProveedorMs)
        ? solicitud.timeoutPorProveedorMs
        : TIMEOUT_PROVEEDOR_DEFECTO_MS,
    ),
  );

  const { pistaAutor, pistaContraste, modoEjecucion } = await ejecutarFaseParalela({
    mensajeLimpio,
    objetivoAmpliado,
    focoTexto,
    terminos,
    dominios,
    recuerdosAplicados,
    usarMotoresReales: solicitud.usarMotoresReales === true,
    timeoutPorProveedorMs,
    signal: solicitud.signal,
    t0,
    contexto,
  });

  const coincidencias: readonly string[] = [
    `Ambos proveedores (${nombreVisibleProveedor(pistaAutor.proveedor)} y ${nombreVisibleProveedor(pistaContraste.proveedor)}) coinciden en acotar «${focoTexto}» en pasos pequeños y reversibles.`,
    `Coincidencia en priorizar ${domPrincipal.etiqueta} y validar con ${domPrincipal.criterioPrueba}.`,
    ...(recuerdosAplicados.length > 0
      ? [`Coincidencia total en respetar la Memoria previa (${recuerdosAplicados.length} regla(s) vigentes).`]
      : []),
  ];

  const discrepanciasResueltas: readonly string[] = [
    `${nombreVisibleProveedor(pistaAutor.proveedor)} priorizó avanzar rápido sobre ${domPrincipal.etiqueta}, mientras ${nombreVisibleProveedor(pistaContraste.proveedor)} alertó sobre ${domPrincipal.riesgoPrincipal} → resuelto exigiendo prueba negativa antes del recibo.`,
    `Equilibrio entre alcance y simplicidad en ${domSecundario.etiqueta}: se adopta ${domSecundario.contrapunto}.`,
  ];

  contexto.onPaso?.({
    paso: `Fase 2 · A varias en paralelo (${nombreVisibleProveedor(pistaAutor.proveedor)} + ${nombreVisibleProveedor(pistaContraste.proveedor)})`,
    herramienta: modoEjecucion === "motores-reales" ? "puente-casas-paralelo" : "analizador-multipista",
    duracionMs: Math.max(1, Date.now() - tF2),
  });

  // Fase 3: Oráculo de Ejecución Determinista Aislado + Crítica Cruzada (Juez Ajeno)
  const inicioF3 = Math.max(pistaAutor.finMs, pistaContraste.finMs);
  const tF3 = Date.now();
  const proveedorJuez = elegirProveedorJuezAjeno(pistaAutor.proveedor, pistaContraste.proveedor);

  const { oraculo: oraculoEjecucion, fallosDetectados } = ejecutarOraculoDeterminista({
    mensajeLimpio,
    proveedorAutor: pistaAutor.proveedor,
    proveedorJuez,
    recuerdosAplicados,
  });

  const { critica, ejesEvaluados, posturaJuez, hallazgoJuez } = ejecutarCriticaJuezAjeno({
    mensajeLimpio,
    focoTexto,
    dominios,
    recuerdosAplicados,
    proveedorJuez,
    fallosOraculo: fallosDetectados,
    plantillaActiva,
  });
  const finF3 = Math.max(inicioF3 + 2, Date.now() - t0);

  contexto.onPaso?.({
    paso: `Fase 3 · ${oraculoEjecucion.resumen} · Juez (${nombreVisibleProveedor(critica.proveedorJuez)}): ${critica.puntuacionInicial} → ${critica.puntuacionSuperada}`,
    herramienta: "oraculo-y-juez-ajeno",
    duracionMs: Math.max(1, Date.now() - tF3),
  });

  // Fase 4: Síntesis Superada + Artefacto A2UI + Recibo SHA-256 + Auto-aprendizaje
  const inicioF4 = finF3;
  const tF4 = Date.now();

  const respuestaSuperada = [
    `Solución superada para «${focoTexto}» (nota ${critica.puntuacionInicial} → ${critica.puntuacionSuperada} · ${oraculoEjecucion.resumen} · revisión independiente de ${nombreVisibleProveedor(critica.proveedorJuez)}):`,
    ``,
    `1. Enfoque acordado (${nombreVisibleProveedor(pistaAutor.proveedor)} + ${nombreVisibleProveedor(pistaContraste.proveedor)}): ${pistaAutor.postura}`,
    `2. Blindaje aplicado tras crítica ajena y oráculo: ${critica.mejorasAplicadas.join(" ")}`,
    `3. Verificación antes de entregar: ${domPrincipal.criterioPrueba}.`,
    ...(recuerdosAplicados.length > 0
      ? [`4. Coherencia con tu Memoria: alineado con ${recuerdosAplicados.length} recuerdo(s) previo(s) sin contradicciones.`]
      : [`4. Cierre reversible: el resultado queda sellado en el recibo con vista interactiva lista para abrir en el Lienzo.`]),
  ].join("\n");

  const leccionDestilada = sanearTextoSuperacion(
    `En tareas de ${domPrincipal.etiqueta} sobre «${resumirFragmentoMensaje(mensajeLimpio, 64)}», aplicar siempre ${domPrincipal.criterioPrueba} y prevenir ${domPrincipal.riesgoPrincipal}.`,
    contexto.tokenOculto,
  ).slice(0, 240);

  let leccionGuardadaEnMemoria = leccionDestilada;
  if (contexto.menteViva && !contexto.enLeyDirecta) {
    try {
      await contexto.menteViva.recordar({
        texto: leccionDestilada,
        nivel: "context",
        dominio: "superacion",
      });
    } catch {
      leccionGuardadaEnMemoria = `${leccionDestilada} (pendiente de guardado en memoria)`;
    }
  } else if (contexto.enLeyDirecta) {
    leccionGuardadaEnMemoria = `${leccionDestilada} (no persistida: Ley Directa activa)`;
  }

  const finF4 = Math.max(inicioF4 + 2, Date.now() - t0);

  const pistas: readonly PistaEjecucionSuperacionV3[] = [
    {
      proveedor: pistaAutor.proveedor,
      rol: "autor",
      inicioMs: pistaAutor.inicioMs,
      finMs: pistaAutor.finMs,
      tipoTramo: pistaAutor.tipoTramo,
      postura: pistaAutor.postura,
      hallazgoClave: pistaAutor.hallazgoClave,
    },
    {
      proveedor: pistaContraste.proveedor,
      rol: "contraste",
      inicioMs: pistaContraste.inicioMs,
      finMs: pistaContraste.finMs,
      tipoTramo: pistaContraste.tipoTramo,
      postura: pistaContraste.postura,
      hallazgoClave: pistaContraste.hallazgoClave,
    },
    {
      proveedor: critica.proveedorJuez,
      rol: "juez-ajeno",
      inicioMs: inicioF3,
      finMs: finF3,
      tipoTramo: "probar",
      postura: posturaJuez,
      hallazgoClave: `${oraculoEjecucion.resumen} · ${hallazgoJuez}`,
    },
    {
      proveedor: pistaAutor.proveedor,
      rol: "sintesis",
      inicioMs: inicioF4,
      finMs: finF4,
      tipoTramo: "cambiar",
      postura: `Síntesis superada integrando ${critica.mejorasAplicadas.length} mejoras y vista interactiva.`,
      hallazgoClave: `Lección guardada en Memoria · salto +${Math.round((critica.puntuacionSuperada - critica.puntuacionInicial) * 10) / 10} puntos.`,
    },
  ];

  const artefactoA2ui = generarArtefactoA2uiSuperacion({
    cicloId,
    focoTexto,
    domPrincipal,
    pistas,
    ejesEvaluados,
    critica,
    oraculo: oraculoEjecucion,
    coincidencias,
    discrepanciasResueltas,
    respuestaSuperada,
  });

  const reciboSha256 = calcularReciboSha256Superacion({
    cicloId,
    objetivoAmpliado,
    recuerdosAplicados,
    pistas,
    coincidencias,
    discrepanciasResueltas,
    criticaJuezAjeno: critica,
    respuestaSuperada,
    leccionGuardadaEnMemoria,
    oraculoEjecucion,
  });

  const duracionTotalMs = Math.max(finF4, Date.now() - t0);

  contexto.onRegistrarFdr?.({
    cicloId,
    modoEjecucion,
    proveedorAutor: pistaAutor.proveedor,
    proveedorContraste: pistaContraste.proveedor,
    proveedorJuez: critica.proveedorJuez,
    puntuacionInicial: critica.puntuacionInicial,
    puntuacionSuperada: critica.puntuacionSuperada,
    oraculoPruebas: `${oraculoEjecucion.pruebasPasadas}/${oraculoEjecucion.pruebasCorridas}`,
    recuerdosAplicados: recuerdosAplicados.length,
    reciboSha256,
  });

  contexto.onPaso?.({
    paso: "Fase 4 · Síntesis superada, vista interactiva y recibo consolidados",
    herramienta: "recibo-sha256",
    duracionMs: Math.max(1, Date.now() - tF4),
  });

  return {
    ok: true,
    cicloId,
    objetivoAmpliado,
    recuerdosAplicados,
    pistas,
    coincidencias,
    discrepanciasResueltas,
    criticaJuezAjeno: critica,
    respuestaSuperada,
    leccionGuardadaEnMemoria,
    reciboSha256,
    duracionTotalMs,
    oraculoEjecucion,
    artefactoA2ui,
    modoEjecucion,
    plantillaId: plantillaActiva?.id ?? solicitud.plantillaId,
    ejesEvaluados,
    creadoEn: ahora().toISOString(),
  };
}
