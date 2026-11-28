// Orquestador DAG con Propiedad Exclusiva de Archivos y Diario Reanudable.
// Garantiza ANTES de arrancar (fail-closed):
//  1. Grafo estrictamente acíclico (detección exacta de ciclos).
//  2. Cero colisiones de propiedad exclusiva de archivos entre nodos potencialmente paralelos
//     (exactos, directorios/prefijos y patrones glob `*`/`**`).
//  3. Existencia de paso de verificación (`rol: "verificar"`) alcanzable desde todo nodo `"construir"`
//     antes de cerrar el grafo.
// Durante la ejecución:
//  - Lanza nodos listos en paralelo respetando dependencias y `concurrenciaMax`.
//  - Registra cada transición en `DiarioFlota` (JSONL append-only con cursores `after`) para reanudar
//    tras un corte o pausa de presupuesto exactamente donde quedó sin repetir nodos ya completados.
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";
import { DiarioFlota, type EstadoNodoDiario } from "./diario-flota.js";

export type RolNodoFlota = "planificar" | "construir" | "verificar";

export type NodoGrafoFlota = {
  readonly id: string;
  readonly rol: RolNodoFlota;
  readonly modelo: string;
  readonly dependeDe: readonly string[];
  readonly archivosExclusivos: readonly string[];
  readonly descripcion?: string;
};

export type ColisionPropiedad = {
  readonly nodoA: string;
  readonly nodoB: string;
  readonly rutaA: string;
  readonly rutaB: string;
};

export type ResultadoValidacionGrafo = {
  readonly valido: boolean;
  readonly ordenTopologico: readonly string[];
  readonly ciclo?: readonly string[];
  readonly colisiones: readonly ColisionPropiedad[];
  readonly huellaGrafo: string;
  readonly errores: readonly string[];
};

export type ResultadoEjecucionNodo = {
  readonly resultado?: unknown;
  /** En nodos `construir`, archivos realmente modificados; si salen de `archivosExclusivos`, se rechaza. */
  readonly archivosModificados?: readonly string[];
  /** En nodos `verificar`, `false` impide cerrar el grafo como completado. */
  readonly verificado?: boolean;
  readonly costeUSD?: number;
};

export type ContextoEjecucionNodo = {
  readonly flotaId: string;
  readonly nodo: NodoGrafoFlota;
  readonly resultadosDependencias: Readonly<Record<string, unknown>>;
  readonly senal: AbortSignal;
};

export type OpcionesEjecutarGrafo = {
  readonly flotaId?: string;
  readonly nodos: readonly NodoGrafoFlota[];
  readonly diario: DiarioFlota;
  readonly ejecutor: (ctx: ContextoEjecucionNodo) => Promise<ResultadoEjecucionNodo | void>;
  readonly concurrenciaMax?: number;
  readonly presupuestoMaxUSD?: number;
  readonly duracionMaxMs?: number;
  readonly senal?: AbortSignal;
};

export type EstadoEjecucionGrafo = "completada" | "pausada-presupuesto" | "fallida";

export type ResultadoGrafoFlota = {
  readonly flotaId: string;
  readonly estado: EstadoEjecucionGrafo;
  readonly huellaGrafo: string;
  readonly completados: readonly string[];
  readonly omitidosPorReanudacion: readonly string[];
  readonly ejecutadosEnEstaCorrida: readonly string[];
  readonly fallidos: readonly { readonly id: string; readonly error: string }[];
  readonly pendientes: readonly string[];
  readonly resultados: Readonly<Record<string, unknown>>;
  readonly verificacionAprobada: boolean;
  readonly costeTotalUSD: number;
  readonly duracionMs: number;
  readonly ultimoCursorDiario: number;
  readonly motivoPausa?: string;
};

export class ErrorGrafoFlota extends Error {
  constructor(
    mensaje: string,
    readonly codigo:
      | "GRAFO_VACIO"
      | "NODO_INVALIDO"
      | "DEPENDENCIA_INEXISTENTE"
      | "CICLO_DETECTADO"
      | "COLISION_PROPIEDAD"
      | "RUTA_PROPIEDAD_INVALIDA"
      | "SIN_VERIFICACION_FINAL"
      | "HUELLA_GRAFO_CAMBIO"
      | "PARAMETRO_INVALIDO",
    readonly detalles?: unknown,
  ) {
    super(mensaje);
    this.name = "ErrorGrafoFlota";
  }
}

const RE_ID_NODO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ROLES_VALIDOS = new Set<string>(["planificar", "construir", "verificar"]);
const cmpLex = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Normaliza una ruta/patrón de propiedad exclusiva (UTF-8 NFC) y rechaza traversal, absolutas o caracteres NUL. */
export function normalizarPatronPropiedad(patron: string): { readonly normalizado: string; readonly esDirectorioExplicito: boolean } | undefined {
  if (!patron || typeof patron !== "string" || patron.includes("\u0000")) return undefined;
  const unix = patron.normalize("NFC").replace(/\\/g, "/").trim();
  if (!unix || unix.startsWith("/") || /^[A-Za-z]:\//.test(unix)) return undefined;
  const esDir = unix.endsWith("/");
  const limpio = unix.replace(/\/+$/, "");
  if (!limpio) return undefined;
  // Normalizamos preservando `**` y `*` pero bloqueando cualquier segmento `..` antes y después de normalize.
  const segCrudos = limpio.split("/");
  if (segCrudos.some((s) => s === "..")) return undefined;
  const norm = path.posix.normalize(limpio).replace(/^\.\//, "");
  if (!norm || norm === "." || norm === ".." || norm.startsWith("../") || norm.startsWith("/")) return undefined;
  return { normalizado: norm, esDirectorioExplicito: esDir };
}

function esGlob(p: string): boolean {
  return p.includes("*") || p.includes("?") || p.includes("{") || p.includes("[");
}

/** Emparejamiento polinómico O(m·n) de un patrón glob POSIX (`*`, `**`, `?`) contra una ruta concreta (inmune a ReDoS). */
function emparejaSegmento(patron: string, texto: string): boolean {
  const m = patron.length;
  const n = texto.length;
  let dp = new Uint8Array(n + 1);
  dp[0] = 1;
  for (let i = 1; i <= m; i++) {
    const next = new Uint8Array(n + 1);
    const pc = patron[i - 1]!;
    if (pc === "*") {
      let seen = 0;
      for (let j = 0; j <= n; j++) {
        if (dp[j]) seen = 1;
        next[j] = seen;
      }
    } else {
      for (let j = 1; j <= n; j++) {
        if (dp[j - 1] && (pc === "?" || pc === texto[j - 1]!)) next[j] = 1;
      }
    }
    dp = next;
  }
  return dp[n] === 1;
}

/** Comprueba si una ruta concreta cae dentro de un patrón de propiedad (archivo exacto, directorio o glob). */
export function rutaPerteneceAPropiedad(rutaConcreta: string, patron: string): boolean {
  const r = normalizarPatronPropiedad(rutaConcreta);
  const p = normalizarPatronPropiedad(patron);
  if (!r || !p) return false;
  if (r.normalizado === p.normalizado) return true;
  if (!esGlob(p.normalizado)) {
    return r.normalizado.startsWith(`${p.normalizado}/`);
  }
  const pSegs = p.normalizado.split("/");
  const rSegs = r.normalizado.split("/");
  const m = pSegs.length;
  const n = rSegs.length;
  const memo = new Int8Array((m + 1) * (n + 1)).fill(-1);

  const match = (i: number, j: number): boolean => {
    const k = i * (n + 1) + j;
    if (memo[k] !== -1) return memo[k] === 1;
    let ok = false;
    if (i === m && j === n) ok = true;
    else if (i < m && pSegs[i] === "**") {
      ok = match(i + 1, j) || (j < n && match(i, j + 1));
    } else if (i < m && j < n && emparejaSegmento(pSegs[i]!, rSegs[j]!)) {
      ok = match(i + 1, j + 1);
    }
    memo[k] = ok ? 1 : 0;
    return ok;
  };
  return match(0, 0);
}

/** Determina si dos patrones de propiedad exclusiva pueden intersectarse (conservador y fail-closed para globs). */
export function patronesPropiedadSeSolapan(patronA: string, patronB: string): boolean {
  const a = normalizarPatronPropiedad(patronA);
  const b = normalizarPatronPropiedad(patronB);
  if (!a || !b) return true; // inválido: falla cerrado
  const pa = a.normalizado;
  const pb = b.normalizado;
  if (pa === pb) return true;

  const globA = esGlob(pa);
  const globB = esGlob(pb);

  if (!globA && !globB) {
    return pa.startsWith(`${pb}/`) || pb.startsWith(`${pa}/`);
  }
  if (!globA && globB) {
    return rutaPerteneceAPropiedad(pa, pb) || patronesPropiedadSeSolapan(`${pa}/**`, pb);
  }
  if (globA && !globB) {
    return rutaPerteneceAPropiedad(pb, pa) || patronesPropiedadSeSolapan(pa, `${pb}/**`);
  }

  // Ambos son globs: comparamos segmentos paso a paso (si existe alguna derivación compatible, se solapan).
  const segA = pa.split("/");
  const segB = pb.split("/");

  const segSeSolapan = (sa: string, sb: string): boolean => {
    if (sa === sb || sa === "*" || sb === "*") return true;
    // Llaves o clases de caracteres `{a,b}` / `[a-z]`: falla cerrado asumiendo posible solapamiento.
    if (/[{[\]}]/.test(sa) || /[{[\]}]/.test(sb)) return true;
    if (!esGlob(sa) && !esGlob(sb)) return sa === sb;
    if (!esGlob(sa)) return emparejaSegmento(sb, sa);
    if (!esGlob(sb)) return emparejaSegmento(sa, sb);
    // Dos segmentos con comodines: verifica prefijos/sufijos fijos incompatibles (p. ej. `*.ts` vs `*.md` NO se solapan).
    const prefA = sa.slice(0, sa.search(/[*?]/));
    const prefB = sb.slice(0, sb.search(/[*?]/));
    const minPref = Math.min(prefA.length, prefB.length);
    if (prefA.slice(0, minPref) !== prefB.slice(0, minPref)) return false;
    const revA = [...sa].reverse().join("");
    const revB = [...sb].reverse().join("");
    const sufA = revA.slice(0, revA.search(/[*?]/));
    const sufB = revB.slice(0, revB.search(/[*?]/));
    const minSuf = Math.min(sufA.length, sufB.length);
    if (sufA.slice(0, minSuf) !== sufB.slice(0, minSuf)) return false;
    return true;
  };

  const memo = new Int8Array((segA.length + 1) * (segB.length + 1)).fill(-1);
  const intersecta = (i: number, j: number): boolean => {
    const k = i * (segB.length + 1) + j;
    if (memo[k] !== -1) return memo[k] === 1;
    let ok = false;
    if (i === segA.length && j === segB.length) ok = true;
    else if (i < segA.length && segA[i] === "**") {
      ok = intersecta(i + 1, j) || (j < segB.length && intersecta(i, j + 1));
    } else if (j < segB.length && segB[j] === "**") {
      ok = intersecta(i, j + 1) || (i < segA.length && intersecta(i + 1, j));
    } else if (i < segA.length && j < segB.length && segSeSolapan(segA[i]!, segB[j]!)) {
      ok = intersecta(i + 1, j + 1);
    }
    memo[k] = ok ? 1 : 0;
    return ok;
  };
  return intersecta(0, 0);
}

function huellaDeGrafo(nodos: readonly NodoGrafoFlota[]): string {
  const canon = [...nodos]
    .sort((a, b) => cmpLex(a.id, b.id))
    .map((n) => ({
      id: n.id,
      rol: n.rol,
      modelo: n.modelo,
      dependeDe: [...n.dependeDe].sort(cmpLex),
      archivosExclusivos: [...n.archivosExclusivos].sort(cmpLex),
    }));
  return createHash("sha256").update(jsonCanonico(canon)).digest("hex");
}

/**
 * Valida completamente un grafo DAG antes de arrancar:
 *  - IDs, roles, dependencias existentes, rutas de propiedad válidas;
 *  - Aciclicidad estricta (devuelve la ruta exacta del ciclo si existe);
 *  - Cero colisiones de propiedad exclusiva entre pares de nodos que puedan ejecutarse en paralelo;
 *  - Presencia de paso `verificar` alcanzable desde todos los nodos `construir`.
 */
export function validarGrafoFlota(nodos: readonly NodoGrafoFlota[]): ResultadoValidacionGrafo {
  const errores: string[] = [];
  const colisiones: ColisionPropiedad[] = [];

  if (!Array.isArray(nodos) || nodos.length === 0) {
    throw new ErrorGrafoFlota("El grafo de flota debe contener al menos un nodo.", "GRAFO_VACIO");
  }

  const porId = new Map<string, NodoGrafoFlota>();
  for (const n of nodos) {
    if (!n || typeof n.id !== "string" || !RE_ID_NODO.test(n.id)) {
      throw new ErrorGrafoFlota(`Identificador de nodo inválido: ${String(n?.id)}`, "NODO_INVALIDO");
    }
    if (porId.has(n.id)) {
      throw new ErrorGrafoFlota(`Identificador de nodo duplicado: ${n.id}`, "NODO_INVALIDO");
    }
    if (!ROLES_VALIDOS.has(n.rol)) {
      throw new ErrorGrafoFlota(`Rol inválido en nodo ${n.id}: ${String(n.rol)}`, "NODO_INVALIDO");
    }
    if (typeof n.modelo !== "string" || !n.modelo.trim()) {
      throw new ErrorGrafoFlota(`Falta el modelo en el nodo ${n.id}.`, "NODO_INVALIDO");
    }
    if (!Array.isArray(n.dependeDe) || !Array.isArray(n.archivosExclusivos)) {
      throw new ErrorGrafoFlota(`dependeDe y archivosExclusivos deben ser listas en el nodo ${n.id}.`, "NODO_INVALIDO");
    }
    for (const ruta of n.archivosExclusivos) {
      if (!normalizarPatronPropiedad(ruta)) {
        throw new ErrorGrafoFlota(`Ruta de propiedad exclusiva inválida en nodo ${n.id}: ${String(ruta)}`, "RUTA_PROPIEDAD_INVALIDA");
      }
    }
    porId.set(n.id, n);
  }

  // Dependencias existentes y sin autodependencia
  for (const n of nodos) {
    for (const dep of n.dependeDe) {
      if (dep === n.id) {
        throw new ErrorGrafoFlota(`Ciclo trivial: el nodo ${n.id} depende de sí mismo.`, "CICLO_DETECTADO", [n.id, n.id]);
      }
      if (!porId.has(dep)) {
        throw new ErrorGrafoFlota(`El nodo ${n.id} depende de un nodo inexistente: ${dep}`, "DEPENDENCIA_INEXISTENTE");
      }
    }
  }

  // 1. Detección de ciclos con DFS de 3 colores + orden topológico determinista (Kahn)
  const color = new Map<string, 0 | 1 | 2>();
  const pila: string[] = [];
  const dfsCiclo = (u: string): string[] | undefined => {
    color.set(u, 1);
    pila.push(u);
    const deps = [...porId.get(u)!.dependeDe].sort(cmpLex);
    for (const d of deps) {
      const c = color.get(d) ?? 0;
      if (c === 1) {
        const idx = pila.indexOf(d);
        return [...pila.slice(idx), d];
      }
      if (c === 0) {
        const res = dfsCiclo(d);
        if (res) return res;
      }
    }
    pila.pop();
    color.set(u, 2);
    return undefined;
  };
  for (const id of [...porId.keys()].sort(cmpLex)) {
    if ((color.get(id) ?? 0) === 0) {
      const ciclo = dfsCiclo(id);
      if (ciclo) {
        throw new ErrorGrafoFlota(`Ciclo detectado en el grafo DAG: ${ciclo.join(" -> ")}`, "CICLO_DETECTADO", ciclo);
      }
    }
  }

  // Orden topológico (Kahn determinista)
  const gradoEntrada = new Map<string, number>();
  const hijos = new Map<string, string[]>();
  for (const n of nodos) {
    const depsUnicas = new Set<string>(n.dependeDe);
    gradoEntrada.set(n.id, depsUnicas.size);
    if (!hijos.has(n.id)) hijos.set(n.id, []);
    for (const d of depsUnicas) {
      const l = hijos.get(d) ?? [];
      l.push(n.id);
      hijos.set(d, l);
    }
  }
  const listos = [...porId.keys()].filter((id) => gradoEntrada.get(id) === 0).sort(cmpLex);
  const ordenTopologico: string[] = [];
  while (listos.length > 0) {
    const u = listos.shift()!;
    ordenTopologico.push(u);
    for (const v of (hijos.get(u) ?? []).sort(cmpLex)) {
      const g = gradoEntrada.get(v)! - 1;
      gradoEntrada.set(v, g);
      if (g === 0) {
        listos.push(v);
        listos.sort(cmpLex);
      }
    }
  }

  // 2. Clausura transitiva de ancestros (para saber exactamente qué pares pueden ejecutarse en paralelo)
  const ancestros = new Map<string, Set<string>>();
  for (const id of ordenTopologico) {
    const set = new Set<string>();
    for (const dep of porId.get(id)!.dependeDe) {
      set.add(dep);
      for (const a of ancestros.get(dep)!) set.add(a);
    }
    ancestros.set(id, set);
  }

  // 3. Detección de colisiones de propiedad exclusiva entre cualquier par potencialmente paralelo
  const idsOrd = [...porId.keys()].sort(cmpLex);
  for (let i = 0; i < idsOrd.length; i++) {
    for (let j = i + 1; j < idsOrd.length; j++) {
      const idA = idsOrd[i]!;
      const idB = idsOrd[j]!;
      const ordenadosSecuencialmente = ancestros.get(idA)!.has(idB) || ancestros.get(idB)!.has(idA);
      if (ordenadosSecuencialmente) continue;
      const nA = porId.get(idA)!;
      const nB = porId.get(idB)!;
      for (const rA of nA.archivosExclusivos) {
        for (const rB of nB.archivosExclusivos) {
          if (patronesPropiedadSeSolapan(rA, rB)) {
            colisiones.push({ nodoA: idA, nodoB: idB, rutaA: rA, rutaB: rB });
          }
        }
      }
    }
  }
  if (colisiones.length > 0) {
    const resumen = colisiones.slice(0, 5).map((c) => `${c.nodoA}(${c.rutaA}) <-> ${c.nodoB}(${c.rutaB})`).join("; ");
    throw new ErrorGrafoFlota(
      `Colisión de propiedad exclusiva entre nodos paralelos: ${resumen}`,
      "COLISION_PROPIEDAD",
      colisiones,
    );
  }

  // 4. Exigir paso de verificación antes de cerrar el grafo (y que cubra todo nodo `construir`)
  const verificadores = nodos.filter((n) => n.rol === "verificar");
  if (verificadores.length === 0) {
    throw new ErrorGrafoFlota(
      "El grafo DAG debe incluir al menos un nodo con rol \"verificar\" antes de cerrar.",
      "SIN_VERIFICACION_FINAL",
    );
  }
  for (const n of nodos) {
    if (n.rol !== "construir") continue;
    const cubierto = verificadores.some((v) => ancestros.get(v.id)!.has(n.id));
    if (!cubierto) {
      throw new ErrorGrafoFlota(
        `El nodo de construcción «${n.id}» no conduce a ningún nodo «verificar» dependiente antes de cerrar el grafo.`,
        "SIN_VERIFICACION_FINAL",
        { nodoSinVerificacion: n.id },
      );
    }
  }

  return {
    valido: true,
    ordenTopologico,
    colisiones: [],
    huellaGrafo: huellaDeGrafo(nodos),
    errores,
  };
}

/**
 * Ejecuta un grafo DAG con nodos listos en paralelo, propiedad exclusiva verificada antes de arrancar,
 * diario JSONL reanudable (sin repetir nodos completados tras un corte) y verificación obligatoria al cierre.
 */
export async function ejecutarGrafoFlota(o: OpcionesEjecutarGrafo): Promise<ResultadoGrafoFlota> {
  const concurrenciaMax = o.concurrenciaMax ?? 4;
  if (!Number.isInteger(concurrenciaMax) || concurrenciaMax < 1) {
    throw new ErrorGrafoFlota(`concurrenciaMax debe ser un entero >= 1 (recibido: ${String(concurrenciaMax)}).`, "PARAMETRO_INVALIDO");
  }
  if (o.presupuestoMaxUSD !== undefined && (!Number.isFinite(o.presupuestoMaxUSD) || o.presupuestoMaxUSD <= 0)) {
    throw new ErrorGrafoFlota(`presupuestoMaxUSD debe ser > 0 (recibido: ${String(o.presupuestoMaxUSD)}).`, "PARAMETRO_INVALIDO");
  }
  if (o.duracionMaxMs !== undefined && (!Number.isInteger(o.duracionMaxMs) || o.duracionMaxMs < 50)) {
    throw new ErrorGrafoFlota(`duracionMaxMs debe ser un entero >= 50 ms (recibido: ${String(o.duracionMaxMs)}).`, "PARAMETRO_INVALIDO");
  }

  // Validación pre-vuelo (fail-closed: ciclos, colisiones de propiedad, ausencia de verificación).
  const val = validarGrafoFlota(o.nodos);
  const flotaId = o.flotaId ?? `flota-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(3).toString("hex")}`;
  const porId = new Map(o.nodos.map((n) => [n.id, n]));
  const t0 = Date.now();

  // Comprueba si el diario ya tiene eventos de esta flota (reanudación).
  const huellaPrevia = o.diario.huellaGrafoRegistrada(flotaId);
  if (huellaPrevia !== undefined && huellaPrevia !== val.huellaGrafo) {
    throw new ErrorGrafoFlota(
      `No se puede reanudar la flota ${flotaId}: la topología del grafo cambió respecto al diario (${huellaPrevia.slice(0, 12)} vs ${val.huellaGrafo.slice(0, 12)}).`,
      "HUELLA_GRAFO_CAMBIO",
    );
  }

  const estadoPrevio: Map<string, EstadoNodoDiario> = o.diario.estadoNodos(flotaId);
  const completados = new Set<string>();
  const omitidosPorReanudacion: string[] = [];
  const ejecutadosEnEstaCorrida: string[] = [];
  const resultados: Record<string, unknown> = {};
  const verificacionesOk = new Map<string, boolean>();
  let costeTotalUSD = 0;

  for (const id of val.ordenTopologico) {
    const prev = estadoPrevio.get(id);
    if (prev && prev.estado === "completado") {
      if (porId.get(id)!.rol === "verificar") {
        // Fail-closed: un nodo `verificar` solo se da por completado al reanudar si el diario registró explícitamente `verificado === true`.
        if (prev.verificado !== true) continue;
        verificacionesOk.set(id, true);
      }
      completados.add(id);
      omitidosPorReanudacion.push(id);
      resultados[id] = prev.resultado;
      if (prev.costeUSD !== undefined) costeTotalUSD += prev.costeUSD;
    }
  }

  if (huellaPrevia === undefined) {
    await o.diario.anexar({
      flotaId,
      tipo: "flota.iniciada",
      datos: {
        huellaGrafo: val.huellaGrafo,
        nodos: val.ordenTopologico,
        presupuestoMaxUSD: o.presupuestoMaxUSD ?? null,
        duracionMaxMs: o.duracionMaxMs ?? null,
      },
    });
  } else {
    await o.diario.anexar({
      flotaId,
      tipo: "flota.reanudada",
      datos: {
        huellaGrafo: val.huellaGrafo,
        omitidosPorReanudacion,
        costePrevioUSD: costeTotalUSD,
      },
    });
  }

  const enCurso = new Set<string>();
  const fallidos = new Map<string, string>();
  const abortCtrl = new AbortController();
  const alAbortar = () => abortCtrl.abort(o.senal?.reason);
  o.senal?.addEventListener("abort", alAbortar, { once: true });

  let motivoPausa: string | undefined;
  let timerDur: NodeJS.Timeout | undefined;
  if (o.duracionMaxMs !== undefined) {
    timerDur = setTimeout(() => {
      if (!motivoPausa) {
        motivoPausa = `duración alcanzó duracionMaxMs (${o.duracionMaxMs} ms)`;
        abortCtrl.abort(new Error(motivoPausa));
      }
    }, o.duracionMaxMs);
    timerDur.unref();
  }

  const revisarLimites = (): boolean => {
    if (motivoPausa) return true;
    if (o.presupuestoMaxUSD !== undefined && costeTotalUSD >= o.presupuestoMaxUSD) {
      motivoPausa = `coste acumulado ($${costeTotalUSD.toFixed(4)} USD) alcanzó presupuestoMaxUSD ($${o.presupuestoMaxUSD.toFixed(4)} USD)`;
      abortCtrl.abort(new Error(motivoPausa));
      return true;
    }
    if (o.duracionMaxMs !== undefined && Date.now() - t0 >= o.duracionMaxMs) {
      motivoPausa = `duración alcanzó duracionMaxMs (${o.duracionMaxMs} ms)`;
      abortCtrl.abort(new Error(motivoPausa));
      return true;
    }
    return false;
  };

  const promesasActivas = new Set<Promise<void>>();

  const ejecutarNodo = async (nodo: NodoGrafoFlota): Promise<void> => {
    const tNodo = Date.now();
    await o.diario.anexar({
      flotaId,
      tipo: "nodo.iniciado",
      nodoId: nodo.id,
      datos: { rol: nodo.rol, modelo: nodo.modelo },
    });

    const resultadosDependencias: Record<string, unknown> = {};
    for (const dep of nodo.dependeDe) resultadosDependencias[dep] = resultados[dep];

    try {
      const salida = (await o.ejecutor({
        flotaId,
        nodo,
        resultadosDependencias,
        senal: abortCtrl.signal,
      })) ?? {};

      // Verificación en tiempo de ejecución de propiedad exclusiva si el ejecutor reporta archivos modificados.
      if (salida.archivosModificados && salida.archivosModificados.length > 0) {
        for (const mod of salida.archivosModificados) {
          const permitido = nodo.archivosExclusivos.some((pat) => rutaPerteneceAPropiedad(mod, pat));
          if (!permitido) {
            throw new Error(`El nodo ${nodo.id} modificó «${mod}» fuera de sus archivosExclusivos (${nodo.archivosExclusivos.join(", ") || "ninguno"}).`);
          }
        }
      }

      const costeNodo =
        salida.costeUSD !== undefined && Number.isFinite(salida.costeUSD) && salida.costeUSD >= 0 ? salida.costeUSD : 0;
      costeTotalUSD += costeNodo;
      const durNodo = Date.now() - tNodo;

      // Notifica inmediatamente a nodos hermanos en vuelo si este nodo agotó presupuestoMaxUSD.
      revisarLimites();

      if (nodo.rol === "verificar" && salida.verificado === false) {
        throw new Error(`El nodo de verificación «${nodo.id}» devolvió verificado=false.`);
      }

      completados.add(nodo.id);
      ejecutadosEnEstaCorrida.push(nodo.id);
      const resGuardar =
        nodo.rol === "verificar" && salida.resultado === undefined
          ? { verificado: true }
          : salida.resultado;
      resultados[nodo.id] = resGuardar;
      if (nodo.rol === "verificar") verificacionesOk.set(nodo.id, true);

      await o.diario.anexar({
        flotaId,
        tipo: "nodo.completado",
        nodoId: nodo.id,
        datos: {
          rol: nodo.rol,
          modelo: nodo.modelo,
          resultado: resGuardar ?? null,
          ...(nodo.rol === "verificar" ? { verificado: true } : {}),
          costeUSD: costeNodo,
          duracionMs: durNodo,
        },
      });
    } catch (err) {
      const durNodo = Date.now() - tNodo;
      if (motivoPausa && abortCtrl.signal.aborted) {
        // Interrumpido por pausa de presupuesto: no lo marcamos fallido para que pueda reanudarse.
        return;
      }
      const msg = (err as Error).message || String(err);
      fallidos.set(nodo.id, msg);
      if (nodo.rol === "verificar") verificacionesOk.set(nodo.id, false);
      await o.diario.anexar({
        flotaId,
        tipo: "nodo.fallido",
        nodoId: nodo.id,
        datos: { rol: nodo.rol, modelo: nodo.modelo, error: msg, duracionMs: durNodo },
      });
    } finally {
      enCurso.delete(nodo.id);
    }
  };

  try {
    for (;;) {
      if (o.senal?.aborted && !motivoPausa) {
        motivoPausa = "cancelado externamente";
      }
      const pausado = revisarLimites();

      if (!pausado && fallidos.size === 0) {
        const listosAhora = val.ordenTopologico.filter((id) => {
          if (completados.has(id) || enCurso.has(id) || fallidos.has(id)) return false;
          const n = porId.get(id)!;
          return n.dependeDe.every((d) => completados.has(d));
        });

        for (const id of listosAhora) {
          if (enCurso.size >= concurrenciaMax) break;
          if (revisarLimites()) break;
          const nodo = porId.get(id)!;
          enCurso.add(id);
          const p = ejecutarNodo(nodo).finally(() => promesasActivas.delete(p));
          promesasActivas.add(p);
        }
      }

      if (promesasActivas.size === 0) break;
      await Promise.race(promesasActivas);
    }
  } finally {
    if (timerDur) clearTimeout(timerDur);
    o.senal?.removeEventListener("abort", alAbortar);
  }

  const pendientes = val.ordenTopologico.filter((id) => !completados.has(id) && !fallidos.has(id));
  const verificadores = o.nodos.filter((n) => n.rol === "verificar");
  const verificacionAprobada =
    verificadores.length > 0 &&
    verificadores.every((v) => completados.has(v.id) && verificacionesOk.get(v.id) === true);

  let estado: EstadoEjecucionGrafo;
  if (fallidos.size > 0) {
    estado = "fallida";
  } else if (pendientes.length > 0 && motivoPausa) {
    estado = "pausada-presupuesto";
  } else if (pendientes.length === 0 && verificacionAprobada) {
    estado = "completada";
  } else {
    estado = "fallida";
  }

  const duracionMs = Date.now() - t0;
  await o.diario.anexar({
    flotaId,
    tipo:
      estado === "completada"
        ? "flota.completada"
        : estado === "pausada-presupuesto"
          ? "flota.pausada-presupuesto"
          : "flota.fallida",
    datos: {
      estado,
      completados: [...completados].sort(cmpLex),
      pendientes,
      fallidos: [...fallidos.entries()].map(([id, error]) => ({ id, error })),
      verificacionAprobada,
      costeTotalUSD,
      duracionMs,
      ...(motivoPausa ? { motivoPausa } : {}),
    },
  });

  return {
    flotaId,
    estado,
    huellaGrafo: val.huellaGrafo,
    completados: val.ordenTopologico.filter((id) => completados.has(id)),
    omitidosPorReanudacion,
    ejecutadosEnEstaCorrida,
    fallidos: [...fallidos.entries()].map(([id, error]) => ({ id, error })),
    pendientes,
    resultados,
    verificacionAprobada,
    costeTotalUSD,
    duracionMs,
    ultimoCursorDiario: o.diario.ultimoSeq(),
    ...(motivoPausa ? { motivoPausa } : {}),
  };
}
