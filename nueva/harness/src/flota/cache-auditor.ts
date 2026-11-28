// Auditor de desperdicio de prompt-cache y decisión económica de `CacheWarmer` para flotas y sesiones.
// Contrato 100 % compatible con `core/cache-stats` (`computeCacheWaste`, `detectCacheMiss`, `CACHE_TTL_MS`)
// y `core/cache-warmer` de `@earendil-works/pi-coding-agent` (MIT), escrito limpiamente en Esme.
// Garantiza:
//  - Contabilidad determinista y finita (jamás `NaN`/`Infinity`) de `missedTokens`, `missedCost` y `missCount`.
//  - `calentarSoloSiRentable`: autoriza un pulso de 1 token ÚNICAMENTE si la sesión está activa en pausa humana,
//    dispone de presupuesto, no superó la ventana de seguridad/TTL y `costeCalentarUSD < costeFalloUSD * probabilidadContinuacion`.

export const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos (TTL por defecto de prompt-cache)
export const UMBRAL_RUIDO_CACHE_DEFECTO = 512;
export const VENTANA_MAX_PAUSA_CALENTAMIENTO_MS = 30 * 60 * 1000; // 30 minutos máximo
export const MAX_PULSOS_CALENTAMIENTO_DEFECTO = 3;

export interface CacheMiss {
  /** Fichas del prefijo previo que debían haberse leído de caché pero se facturaron fuera de caché. */
  readonly missedTokens: number;
  /** Dólares extra pagados frente a un acierto de caché; 0 si no hay tarifa conocida. */
  readonly missedCost: number;
  /** Milisegundos transcurridos desde el turno anterior que refrescó la caché. */
  readonly idleMs: number;
  /** `true` si el proveedor o el modelo cambiaron respecto al turno previo. */
  readonly modelChanged: boolean;
  /** Causa probable del fallo de caché. */
  readonly motivo: "ttl-expirado" | "cambio-modelo" | "prefijo-roto";
}

export interface CacheWasteTotals {
  readonly missedTokens: number;
  readonly missedCost: number;
  /** Número de fallos contados por encima del umbral de ruido. */
  readonly missCount: number;
}

/** Fuente mínima de precios ($ por millón de fichas), compatible con `ModelPriceSource` de `pi-coding-agent`. */
export interface ModelPriceSource {
  getModel(provider: string, modelId: string):
    | {
        readonly cost: {
          readonly cacheRead: number;
          readonly input?: number;
          readonly cacheWrite?: number;
        };
      }
    | undefined;
}

export interface UsoTurnoCache {
  readonly input: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly output?: number;
}

export interface TurnoCacheObservado {
  readonly timestamp: number;
  readonly provider: string;
  readonly modelId: string;
  readonly usage: UsoTurnoCache;
}

export interface OpcionesDeteccionCache {
  readonly ttlMs?: number;
  readonly umbralRuidoTokens?: number;
}

export type AccionCalentamiento = "calentar" | "omitir" | "detener";

export interface EntradaDecisionCalentamiento {
  /** `true` si la sesión sigue viva/abierta. En sesiones inactivas jamás se calienta. */
  readonly sesionActiva: boolean;
  /** `true` solo durante una pausa humana activa (aprobación pendiente o pausa de presupuesto en cabina). */
  readonly enPausaHumanaActiva: boolean;
  /** Coste estimado en USD del pulso de calentamiento de 1 token. */
  readonly costeCalentarUSD: number;
  /** Coste estimado en USD de sufrir un fallo completo de caché si expira el TTL. */
  readonly costeFalloUSD: number;
  /** Probabilidad estimada [0, 1] de que la persona continúe la sesión antes de abandonar. */
  readonly probabilidadContinuacion: number;
  /** Presupuesto restante en USD (si se indica y es insuficiente o <= 0, se detiene). */
  readonly presupuestoRestanteUSD?: number;
  /** Tiempo que lleva en pausa desde el último refresco (ms). */
  readonly tiempoInactivoMs?: number;
  /** TTL de la caché del proveedor (ms; por defecto 5 min). */
  readonly ttlCacheMs?: number;
  /** Tope absoluto de pausa para no calentar indefinidamente (ms; por defecto 30 min). */
  readonly ventanaMaximaPausaMs?: number;
  /** Pulsos ya realizados en esta pausa. */
  readonly pulsosRealizados?: number;
  /** Máximo de pulsos permitidos en una misma pausa (por defecto 3). */
  readonly maxPulsos?: number;
}

export interface DecisionCalentamientoCache {
  readonly accion: AccionCalentamiento;
  readonly autorizarPulso: boolean;
  readonly maxTokensSalida: 0 | 1;
  readonly costeCalentarUSD: number;
  readonly costeFalloEsperadoUSD: number;
  readonly ahorroNetoEsperadoUSD: number;
  readonly motivo: string;
}

const esNoNegativoFinito = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
const MAX_FICHAS_TURNO = Number.MAX_SAFE_INTEGER;

function sanitizarUso(u: UsoTurnoCache | undefined): { readonly ok: boolean; readonly input: number; readonly cacheRead: number; readonly cacheWrite: number } {
  if (!u || !esNoNegativoFinito(u.input) || !esNoNegativoFinito(u.cacheRead) || !esNoNegativoFinito(u.cacheWrite)) {
    return { ok: false, input: 0, cacheRead: 0, cacheWrite: 0 };
  }
  const total = u.input + u.cacheRead + u.cacheWrite;
  if (!Number.isFinite(total) || total > MAX_FICHAS_TURNO) {
    return { ok: false, input: 0, cacheRead: 0, cacheWrite: 0 };
  }
  return { ok: true, input: u.input, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite };
}

function tarifaExtraPorTokenUSD(models: ModelPriceSource | undefined, provider: string, modelId: string): number {
  if (!models) return 0;
  let info: ReturnType<ModelPriceSource["getModel"]>;
  try {
    info = models.getModel(provider, modelId);
  } catch {
    return 0;
  }
  if (!info || !info.cost || !esNoNegativoFinito(info.cost.cacheRead)) return 0;
  const cacheRead = info.cost.cacheRead;
  // Si la fuente solo trae `cacheRead` (contrato mínimo de `pi-coding-agent`), el precio de entrada estándar es 10× `cacheRead`.
  const input = esNoNegativoFinito(info.cost.input) ? info.cost.input : cacheRead * 10;
  if (!Number.isFinite(input)) return 0;
  const deltaPorMillon = Math.max(0, input - cacheRead);
  const extra = deltaPorMillon / 1_000_000;
  return Number.isFinite(extra) && extra >= 0 ? extra : 0;
}

/**
 * Detecta un fallo de prompt-cache en el turno `actual` comparándolo con el turno `previo`.
 * Inmune a `NaN`, `Infinity`, desbordamientos aritméticos y valores negativos: devuelve `undefined` ante datos inválidos o bajo el umbral de ruido.
 */
export function detectCacheMiss(
  previo: TurnoCacheObservado | undefined,
  actual: TurnoCacheObservado,
  models?: ModelPriceSource,
  opciones: OpcionesDeteccionCache = {},
): CacheMiss | undefined {
  if (!previo) return undefined;
  if (!esNoNegativoFinito(previo.timestamp) || !esNoNegativoFinito(actual.timestamp)) return undefined;
  const uPrev = sanitizarUso(previo.usage);
  const uAct = sanitizarUso(actual.usage);
  if (!uPrev.ok || !uAct.ok) return undefined;

  const ttlMs = esNoNegativoFinito(opciones.ttlMs) && opciones.ttlMs > 0 ? opciones.ttlMs : CACHE_TTL_MS;
  const umbral =
    esNoNegativoFinito(opciones.umbralRuidoTokens) ? opciones.umbralRuidoTokens : UMBRAL_RUIDO_CACHE_DEFECTO;

  const prefijoPrevio = uPrev.input + uPrev.cacheRead + uPrev.cacheWrite;
  const promptActual = uAct.input + uAct.cacheRead + uAct.cacheWrite;
  if (!Number.isFinite(prefijoPrevio) || !Number.isFinite(promptActual)) return undefined;

  const esperableEnCache = Math.min(prefijoPrevio, promptActual);
  const missedTokens = Math.max(0, Math.round(esperableEnCache - uAct.cacheRead));
  if (!Number.isFinite(missedTokens)) return undefined;

  if (missedTokens === 0 || missedTokens < umbral) return undefined;

  const idleMs = Math.max(0, Math.round(actual.timestamp - previo.timestamp));
  const modelChanged = previo.provider !== actual.provider || previo.modelId !== actual.modelId;
  const extraPorToken = tarifaExtraPorTokenUSD(models, actual.provider, actual.modelId);
  const costeCrudo = extraPorToken === 0 ? 0 : missedTokens * extraPorToken;
  if (!Number.isFinite(costeCrudo)) return undefined;
  const missedCost = Number(costeCrudo.toFixed(8));
  if (!Number.isFinite(missedCost)) return undefined;
  const motivo: CacheMiss["motivo"] = modelChanged
    ? "cambio-modelo"
    : idleMs >= ttlMs
      ? "ttl-expirado"
      : "prefijo-roto";

  return { missedTokens, missedCost, idleMs, modelChanged, motivo };
}

/** Acumula el desperdicio de caché a lo largo de una secuencia de turnos de sesión. */
export function computeCacheWaste(
  turnos: readonly TurnoCacheObservado[],
  models?: ModelPriceSource,
  opciones: OpcionesDeteccionCache = {},
): CacheWasteTotals {
  let missedTokens = 0;
  let missedCost = 0;
  let missCount = 0;
  let ultimoValido: TurnoCacheObservado | undefined;

  for (const t of turnos) {
    if (!esNoNegativoFinito(t.timestamp) || !sanitizarUso(t.usage).ok) continue;
    const miss = detectCacheMiss(ultimoValido, t, models, opciones);
    if (miss) {
      const sigTokens = missedTokens + miss.missedTokens;
      const sigCost = missedCost + miss.missedCost;
      if (Number.isFinite(sigTokens) && Number.isFinite(sigCost)) {
        missedTokens = sigTokens;
        missedCost = sigCost;
        missCount++;
      }
    }
    ultimoValido = t;
  }

  const costeFinal = Number(missedCost.toFixed(8));
  return {
    missedTokens: Number.isFinite(missedTokens) ? missedTokens : 0,
    missedCost: Number.isFinite(costeFinal) ? costeFinal : 0,
    missCount,
  };
}

/** Estima `costeCalentarUSD` (1 token sobre caché caliente) y `costeFalloUSD` (re-prefill completo) desde el tamaño de caché. */
export function estimarCostesCalentamiento(o: {
  readonly fichasEnCache: number;
  readonly precioCacheReadPorMillon: number;
  readonly precioInputPorMillon?: number;
  readonly precioCacheWritePorMillon?: number;
}): { readonly costeCalentarUSD: number; readonly costeFalloUSD: number } {
  if (!esNoNegativoFinito(o.fichasEnCache) || !esNoNegativoFinito(o.precioCacheReadPorMillon)) {
    return { costeCalentarUSD: Number.NaN, costeFalloUSD: Number.NaN };
  }
  const cacheRead = o.precioCacheReadPorMillon;
  const input = esNoNegativoFinito(o.precioInputPorMillon) ? o.precioInputPorMillon : cacheRead * 10;
  const cacheWrite = esNoNegativoFinito(o.precioCacheWritePorMillon) ? o.precioCacheWritePorMillon : input * 1.25;
  if (!Number.isFinite(input) || !Number.isFinite(cacheWrite)) {
    return { costeCalentarUSD: Number.NaN, costeFalloUSD: Number.NaN };
  }
  const millones = o.fichasEnCache / 1_000_000;
  // Calentar paga una lectura en caché del prefijo (1 token de salida despreciable); fallar paga re-escritura frente a lectura.
  const calentarCrudo = millones * cacheRead;
  const falloCrudo = millones * Math.max(0, cacheWrite - cacheRead);
  if (!Number.isFinite(calentarCrudo) || !Number.isFinite(falloCrudo)) {
    return { costeCalentarUSD: Number.NaN, costeFalloUSD: Number.NaN };
  }
  const costeCalentarUSD = Number(calentarCrudo.toFixed(8));
  const costeFalloUSD = Number(falloCrudo.toFixed(8));
  if (!Number.isFinite(costeCalentarUSD) || !Number.isFinite(costeFalloUSD)) {
    return { costeCalentarUSD: Number.NaN, costeFalloUSD: Number.NaN };
  }
  return { costeCalentarUSD, costeFalloUSD };
}

/**
 * Decisión económica de `CacheWarmer` (fail-closed):
 * Solo autoriza un pulso de 1 token si:
 *  1. Todos los parámetros numéricos son finitos y están en rango válido (jamás `NaN`/`Infinity`).
 *  2. La sesión está activa Y en pausa humana activa (nunca en sesiones inactivas o en ejecución).
 *  3. Hay presupuesto suficiente, el TTL no ha expirado ya, y no se excedieron la ventana ni `maxPulsos`.
 *  4. Estrictamente `costeCalentarUSD < costeFalloUSD * probabilidadContinuacion`.
 */
export function calentarSoloSiRentable(e: EntradaDecisionCalentamiento): DecisionCalentamientoCache {
  const detener = (motivo: string, costeCalentar = 0, costeFalloEsp = 0): DecisionCalentamientoCache => ({
    accion: "detener",
    autorizarPulso: false,
    maxTokensSalida: 0,
    costeCalentarUSD: Number.isFinite(costeCalentar) && costeCalentar >= 0 ? costeCalentar : 0,
    costeFalloEsperadoUSD: Number.isFinite(costeFalloEsp) && costeFalloEsp >= 0 ? costeFalloEsp : 0,
    ahorroNetoEsperadoUSD: 0,
    motivo,
  });

  if (!esNoNegativoFinito(e.costeCalentarUSD)) {
    return detener(`costeCalentarUSD inválido (${String(e.costeCalentarUSD)}): falla cerrado`);
  }
  if (!esNoNegativoFinito(e.costeFalloUSD)) {
    return detener(`costeFalloUSD inválido (${String(e.costeFalloUSD)}): falla cerrado`, e.costeCalentarUSD);
  }
  if (
    typeof e.probabilidadContinuacion !== "number" ||
    !Number.isFinite(e.probabilidadContinuacion) ||
    e.probabilidadContinuacion < 0 ||
    e.probabilidadContinuacion > 1
  ) {
    return detener(
      `probabilidadContinuacion debe ser finito en [0, 1] (recibido: ${String(e.probabilidadContinuacion)}): falla cerrado`,
      e.costeCalentarUSD,
    );
  }
  if (e.presupuestoRestanteUSD !== undefined && !esNoNegativoFinito(e.presupuestoRestanteUSD)) {
    return detener(`presupuestoRestanteUSD inválido (${String(e.presupuestoRestanteUSD)}): falla cerrado`, e.costeCalentarUSD);
  }
  if (e.tiempoInactivoMs !== undefined && !esNoNegativoFinito(e.tiempoInactivoMs)) {
    return detener(`tiempoInactivoMs inválido (${String(e.tiempoInactivoMs)}): falla cerrado`, e.costeCalentarUSD);
  }

  const ttlMs = e.ttlCacheMs ?? CACHE_TTL_MS;
  const ventanaMax = e.ventanaMaximaPausaMs ?? VENTANA_MAX_PAUSA_CALENTAMIENTO_MS;
  const pulsos = e.pulsosRealizados ?? 0;
  const maxPulsos = e.maxPulsos ?? MAX_PULSOS_CALENTAMIENTO_DEFECTO;
  if (!esNoNegativoFinito(ttlMs) || ttlMs <= 0 || !esNoNegativoFinito(ventanaMax) || ventanaMax <= 0) {
    return detener("ttlCacheMs o ventanaMaximaPausaMs inválidos: falla cerrado", e.costeCalentarUSD);
  }
  if (!Number.isInteger(pulsos) || pulsos < 0 || !Number.isInteger(maxPulsos) || maxPulsos < 1) {
    return detener("pulsosRealizados o maxPulsos inválidos: falla cerrado", e.costeCalentarUSD);
  }

  const costeFalloEsperadoUSD = Number((e.costeFalloUSD * e.probabilidadContinuacion).toFixed(8));
  const ahorroNetoEsperadoUSD = Number((costeFalloEsperadoUSD - e.costeCalentarUSD).toFixed(8));

  if (!e.sesionActiva) {
    return detener("sesión inactiva: prohibido enviar pulsos de calentamiento", e.costeCalentarUSD, costeFalloEsperadoUSD);
  }
  if (!e.enPausaHumanaActiva) {
    return detener("la sesión no está en pausa humana activa: no procede calentar", e.costeCalentarUSD, costeFalloEsperadoUSD);
  }
  if (e.presupuestoRestanteUSD !== undefined && (e.presupuestoRestanteUSD <= 0 || e.costeCalentarUSD > e.presupuestoRestanteUSD)) {
    return detener(
      `presupuesto insuficiente ($${e.presupuestoRestanteUSD.toFixed(6)} < $${e.costeCalentarUSD.toFixed(6)})`,
      e.costeCalentarUSD,
      costeFalloEsperadoUSD,
    );
  }
  if (pulsos >= maxPulsos) {
    return detener(`máximo de pulsos de calentamiento alcanzado (${pulsos}/${maxPulsos})`, e.costeCalentarUSD, costeFalloEsperadoUSD);
  }
  if (e.tiempoInactivoMs !== undefined && e.tiempoInactivoMs >= ventanaMax) {
    return detener(`ventana máxima de pausa excedida (${e.tiempoInactivoMs} ms >= ${ventanaMax} ms)`, e.costeCalentarUSD, costeFalloEsperadoUSD);
  }
  if (e.tiempoInactivoMs !== undefined && e.tiempoInactivoMs >= ttlMs) {
    return detener(`TTL de caché ya expiró (${e.tiempoInactivoMs} ms >= ${ttlMs} ms): un pulso ya no salva el prefijo`, e.costeCalentarUSD, costeFalloEsperadoUSD);
  }

  if (e.costeCalentarUSD < costeFalloEsperadoUSD) {
    return {
      accion: "calentar",
      autorizarPulso: true,
      maxTokensSalida: 1,
      costeCalentarUSD: e.costeCalentarUSD,
      costeFalloEsperadoUSD,
      ahorroNetoEsperadoUSD,
      motivo: `rentable: costeCalentar ($${e.costeCalentarUSD.toFixed(6)}) < costeFalloEsperado ($${costeFalloEsperadoUSD.toFixed(6)}), ahorro esperado $${ahorroNetoEsperadoUSD.toFixed(6)}`,
    };
  }

  return {
    accion: "omitir",
    autorizarPulso: false,
    maxTokensSalida: 0,
    costeCalentarUSD: e.costeCalentarUSD,
    costeFalloEsperadoUSD,
    ahorroNetoEsperadoUSD,
    motivo: `no rentable: costeCalentar ($${e.costeCalentarUSD.toFixed(6)}) >= costeFalloEsperado ($${costeFalloEsperadoUSD.toFixed(6)})`,
  };
}

/** Auditor incremental de caché por sesión / flota compatible con `CacheWarmer`. */
export class CacheAuditor {
  private readonly turnos: TurnoCacheObservado[] = [];
  private readonly misses: CacheMiss[] = [];
  private readonly models?: ModelPriceSource;
  private readonly opciones: OpcionesDeteccionCache;
  private sesionActiva = true;
  private enPausaHumanaActiva = false;
  private pulsosRealizados = 0;

  constructor(opciones: { readonly models?: ModelPriceSource; readonly deteccion?: OpcionesDeteccionCache } = {}) {
    this.models = opciones.models;
    this.opciones = opciones.deteccion ?? {};
  }

  registrarTurno(turno: TurnoCacheObservado): CacheMiss | undefined {
    if (!esNoNegativoFinito(turno.timestamp) || !sanitizarUso(turno.usage).ok) {
      return undefined;
    }
    const previo = this.turnos.at(-1);
    const miss = detectCacheMiss(previo, turno, this.models, this.opciones);
    this.turnos.push(turno);
    if (miss) this.misses.push(miss);
    this.pulsosRealizados = 0; // un turno real reinicia el contador de pulsos de la pausa anterior
    return miss;
  }

  marcarEstadoSesion(estado: { readonly activa: boolean; readonly enPausaHumanaActiva: boolean }): void {
    this.sesionActiva = Boolean(estado.activa);
    this.enPausaHumanaActiva = Boolean(estado.activa && estado.enPausaHumanaActiva);
    if (!this.enPausaHumanaActiva) this.pulsosRealizados = 0;
  }

  evaluarCalentamiento(o: {
    readonly costeCalentarUSD: number;
    readonly costeFalloUSD: number;
    readonly probabilidadContinuacion: number;
    readonly presupuestoRestanteUSD?: number;
    readonly ahoraMs?: number;
    readonly ttlCacheMs?: number;
    readonly maxPulsos?: number;
  }): DecisionCalentamientoCache {
    if (this.turnos.length === 0) {
      return calentarSoloSiRentable({
        sesionActiva: false,
        enPausaHumanaActiva: false,
        costeCalentarUSD: o.costeCalentarUSD,
        costeFalloUSD: o.costeFalloUSD,
        probabilidadContinuacion: o.probabilidadContinuacion,
      });
    }
    const ultimo = this.turnos.at(-1)!;
    const ahora = o.ahoraMs ?? Date.now();
    const tiempoInactivoMs = esNoNegativoFinito(ahora) ? Math.max(0, ahora - ultimo.timestamp) : ahora;
    const dec = calentarSoloSiRentable({
      sesionActiva: this.sesionActiva,
      enPausaHumanaActiva: this.enPausaHumanaActiva,
      costeCalentarUSD: o.costeCalentarUSD,
      costeFalloUSD: o.costeFalloUSD,
      probabilidadContinuacion: o.probabilidadContinuacion,
      ...(o.presupuestoRestanteUSD !== undefined ? { presupuestoRestanteUSD: o.presupuestoRestanteUSD } : {}),
      ...(tiempoInactivoMs !== undefined ? { tiempoInactivoMs } : {}),
      ...(o.ttlCacheMs !== undefined ? { ttlCacheMs: o.ttlCacheMs } : {}),
      pulsosRealizados: this.pulsosRealizados,
      ...(o.maxPulsos !== undefined ? { maxPulsos: o.maxPulsos } : {}),
    });
    if (dec.autorizarPulso) this.pulsosRealizados++;
    return dec;
  }

  totales(): CacheWasteTotals {
    return computeCacheWaste(this.turnos, this.models, this.opciones);
  }

  historialMisses(): readonly CacheMiss[] {
    return [...this.misses];
  }
}
