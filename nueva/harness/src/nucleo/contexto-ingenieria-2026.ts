// Context Engineering 2026 de Esme (Ronda 14 — 0 dependencias npm externas, 0 eval, 0 fugas de secretos):
// 1. `CompiladorContextoCacheable`:
//    - Organiza el contexto en 3 capas estrictamente deterministas para maximizar Prompt Caching real (>= 90 %):
//      (a) `prefijoInmutable`: sistema + invariantes `hold` + catálogo compacto de herramientas en orden canónico,
//          sellado por `hashPrefijoSha256` (sin timestamps volátiles ni UUIDs por turno que invaliden la caché).
//      (b) `sesionCompactada`: comprime salidas largas previas (> `umbralPodaChars`, defecto 1200) en Anclas de
//          Evidencia Recuperables `[ANCLA:<sha256-12> | <herramienta> | <resumen> | <bytes>B]` guardadas en un
//          `AlmacenAnclasMemoria` acotado LRU con verificación SHA-256 al recuperar.
//      (c) `turnoActivo`: consulta actual + fragmentos relevantes respetando estrictamente `presupuestoTokens`.
//    - Redacta secretos antes de hashear, almacenar o emitir cualquier capa.
// 2. `ejecutarConBucleVerificacion`:
//    - Orquestador agnóstico `generar(ctx, intento, errorPrevio?)` → `verificar(salida)` con presupuesto duro
//      (`maxIntentos <= 4`, `presupuestoTokens`, `timeoutMs`, cancelable por `AbortSignal`), auto-corrección guiada
//      por diagnóstico real de fallo y traza encadenada SHA-256 verificable (`verificarTrazaBucleVerificacion`).

import { createHash, timingSafeEqual } from "node:crypto";
import { contieneClavesPrototipoOSimbolos } from "../capacidades-wit/motor-capacidades.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";

export const UMBRAL_PODA_CHARS_DEFECTO = 1200;
export const UMBRAL_PODA_CHARS_MIN = 120;
export const UMBRAL_PODA_CHARS_MAX = 32_000;
export const MAX_INTENTOS_BUCLE_TECHO = 4;
export const MAX_ENTRADAS_ANCLAS_DEFECTO = 128;
export const MAX_ENTRADAS_ANCLAS_TECHO = 1024;
export const MAX_BYTES_ANCLAS_DEFECTO = 4 * 1024 * 1024; // 4 MiB
export const MAX_BYTES_ANCLAS_TECHO = 16 * 1024 * 1024; // 16 MiB
export const PRESUPUESTO_TOKENS_DEFECTO = 8000;
export const PRESUPUESTO_TOKENS_MIN = 128;
export const PRESUPUESTO_TOKENS_MAX = 200_000;

const RE_ID_ANCLA = /^[0-9a-f]{12,64}$/;
const RE_SECRETOS_EXTRA_CTX =
  /(?:npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|pypi-AgEI[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|\bya29\.[A-Za-z0-9._-]{20,}|Bearer\s+[A-Za-z0-9._~+/=-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----)/gi;

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function redactarTextoContexto(texto: string): string {
  const r1 = redactarSecretosEcosistema(String(texto ?? ""));
  return r1.replace(RE_SECRETOS_EXTRA_CTX, "[SECRETO_REDACTADO]");
}

/** Estimación determinista estándar (~4 bytes UTF-8 por token). */
export function estimarTokensContexto(texto: string): number {
  if (!texto) return 0;
  return Math.ceil(Buffer.byteLength(texto, "utf8") / 4);
}

// =====================================================================================================================
// 1. Almacén LRU Acotado de Anclas de Evidencia (`AlmacenAnclasMemoria`)
// =====================================================================================================================

export interface EntradaAnclaMemoria {
  readonly id: string;
  readonly sha256: string;
  readonly herramienta: string;
  readonly resumen: string;
  readonly contenido: string;
  readonly bytes: number;
  readonly truncadaAlGuardar: boolean;
  readonly creadoEn: string;
}

export interface ResultadoRecuperacionAncla {
  readonly encontrada: boolean;
  readonly integra: boolean;
  readonly entrada?: EntradaAnclaMemoria;
  readonly motivo?: string;
}

export interface EstadisticasAlmacenAnclas {
  readonly entradas: number;
  readonly bytesUsados: number;
  readonly maxEntradas: number;
  readonly maxBytesTotales: number;
  readonly evicciones: number;
}

export class AlmacenAnclasMemoria {
  readonly maxEntradas: number;
  readonly maxBytesTotales: number;
  private readonly ahora: () => Date;
  private readonly mapa = new Map<string, EntradaAnclaMemoria>();
  private bytesUsados = 0;
  private evicciones = 0;

  constructor(opciones: {
    readonly maxEntradas?: number;
    readonly maxBytesTotales?: number;
    readonly ahora?: () => Date;
  } = {}) {
    const me = opciones.maxEntradas ?? MAX_ENTRADAS_ANCLAS_DEFECTO;
    const mb = opciones.maxBytesTotales ?? MAX_BYTES_ANCLAS_DEFECTO;
    if (!Number.isInteger(me) || me < 1 || me > MAX_ENTRADAS_ANCLAS_TECHO) {
      throw new Error(`maxEntradas fuera de rango (1..${MAX_ENTRADAS_ANCLAS_TECHO}): ${String(me)}`);
    }
    if (!Number.isInteger(mb) || mb < 1024 || mb > MAX_BYTES_ANCLAS_TECHO) {
      throw new Error(`maxBytesTotales fuera de rango (1024..${MAX_BYTES_ANCLAS_TECHO}): ${String(mb)}`);
    }
    this.maxEntradas = me;
    this.maxBytesTotales = mb;
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  /** Almacena contenido redactado bajo su huella SHA-256 con evicción LRU estricta. */
  guardar(params: {
    readonly herramienta: string;
    readonly contenidoCrudo: string;
    readonly resumen?: string;
  }): EntradaAnclaMemoria {
    const herramienta = redactarTextoContexto(String(params.herramienta ?? "herramienta"))
      .replace(/[\r\n|[\]]+/g, " ")
      .trim()
      .slice(0, 64) || "herramienta";

    const redactadoCompleto = redactarTextoContexto(String(params.contenidoCrudo ?? ""));
    const limiteUnidad = Math.max(512, Math.floor(this.maxBytesTotales / 2));
    let contenido = redactadoCompleto;
    let truncadaAlGuardar = false;
    if (Buffer.byteLength(contenido, "utf8") > limiteUnidad) {
      contenido = Buffer.from(contenido, "utf8").subarray(0, limiteUnidad).toString("utf8");
      truncadaAlGuardar = true;
    }

    const bytes = Buffer.byteLength(contenido, "utf8");
    const sha256 = sha256Hex(contenido);
    const id = sha256.slice(0, 12);

    const existente = this.mapa.get(id);
    if (existente && existente.sha256 === sha256) {
      // Refrescar LRU manteniendo entrada content-addressed
      this.mapa.delete(id);
      this.mapa.set(id, existente);
      return existente;
    }

    const primeraLinea = contenido
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? "salida compactada";
    const resumen = redactarTextoContexto(params.resumen?.trim() || primeraLinea)
      .replace(/[\r\n|[\]]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 96) || "evidencia";

    const entrada: EntradaAnclaMemoria = Object.freeze({
      id,
      sha256,
      herramienta,
      resumen,
      contenido,
      bytes,
      truncadaAlGuardar,
      creadoEn: this.ahora().toISOString(),
    });

    if (existente) {
      this.bytesUsados -= existente.bytes;
      this.mapa.delete(id);
    }

    // Evicción LRU antes de insertar para respetar techo de entradas y bytes
    while (
      this.mapa.size > 0 &&
      (this.mapa.size >= this.maxEntradas || this.bytesUsados + bytes > this.maxBytesTotales)
    ) {
      const claveMasVieja = this.mapa.keys().next().value;
      if (claveMasVieja === undefined) break;
      const vieja = this.mapa.get(claveMasVieja);
      this.mapa.delete(claveMasVieja);
      if (vieja) this.bytesUsados = Math.max(0, this.bytesUsados - vieja.bytes);
      this.evicciones += 1;
    }

    this.mapa.set(id, entrada);
    this.bytesUsados += bytes;
    return entrada;
  }

  /** Recupera exactamente el contenido redactado de un ancla verificando su integridad SHA-256 en tiempo constante. */
  recuperar(idCrudo: string): ResultadoRecuperacionAncla {
    if (typeof idCrudo !== "string" || !RE_ID_ANCLA.test(idCrudo.trim())) {
      return { encontrada: false, integra: false, motivo: "identificador de ancla inválido" };
    }
    const id = idCrudo.trim();
    let entrada = this.mapa.get(id);
    if (!entrada && id.length === 64) {
      const candidata = this.mapa.get(id.slice(0, 12));
      if (candidata && timingSafeEqual(Buffer.from(candidata.sha256, "hex"), Buffer.from(id, "hex"))) {
        entrada = candidata;
      }
    }
    if (!entrada) {
      return { encontrada: false, integra: false, motivo: `ancla «${id}» no encontrada en caché LRU` };
    }

    const hashActual = sha256Hex(entrada.contenido);
    const integra = timingSafeEqual(Buffer.from(hashActual, "hex"), Buffer.from(entrada.sha256, "hex"));
    if (!integra) {
      return { encontrada: true, integra: false, motivo: `integridad SHA-256 comprometida en ancla «${entrada.id}»` };
    }

    // Promover a más reciente (LRU)
    this.mapa.delete(entrada.id);
    this.mapa.set(entrada.id, entrada);
    return { encontrada: true, integra: true, entrada };
  }

  estadisticas(): EstadisticasAlmacenAnclas {
    return {
      entradas: this.mapa.size,
      bytesUsados: this.bytesUsados,
      maxEntradas: this.maxEntradas,
      maxBytesTotales: this.maxBytesTotales,
      evicciones: this.evicciones,
    };
  }
}

// =====================================================================================================================
// 2. Compilador de Contexto Cacheable en 3 Capas (`CompiladorContextoCacheable`)
// =====================================================================================================================

export interface DescriptorHerramientaCompacto {
  readonly nombre: string;
  readonly descripcion: string;
  readonly parametrosClave?: readonly string[];
}

export interface EntradaHistorialContexto {
  readonly rol: "usuario" | "asistente" | "herramienta";
  readonly herramienta?: string;
  readonly contenido: string;
  readonly resumenOpcional?: string;
}

export interface FragmentoRelevanteContexto {
  readonly origen: string;
  readonly contenido: string;
  readonly prioridad?: number;
}

export interface EntradaCompilacionContexto {
  readonly instruccionesSistema: string;
  readonly invariantesHold?: readonly string[];
  readonly catalogoHerramientas?: readonly DescriptorHerramientaCompacto[];
  readonly historial?: readonly EntradaHistorialContexto[];
  readonly consultaActual: string;
  readonly fragmentosRelevantes?: readonly FragmentoRelevanteContexto[];
  readonly presupuestoTokens?: number;
  readonly umbralPodaChars?: number;
}

export interface PaqueteContextoCacheable {
  readonly version: 1;
  readonly prefijoInmutable: string;
  readonly hashPrefijoSha256: string;
  readonly prefijoEstableRespectoAnterior: boolean;
  readonly sesionCompactada: string;
  readonly turnoActivo: string;
  readonly promptCompleto: string;
  readonly anclasCreadas: readonly { readonly id: string; readonly sha256: string; readonly herramienta: string; readonly bytes: number }[];
  readonly tokensPrefijo: number;
  readonly tokensSesionCompactada: number;
  readonly tokensTurnoActivo: number;
  readonly tokensAntes: number;
  readonly tokensDespues: number;
  readonly presupuestoTokens: number;
  readonly cacheHitPrefijoPct: number;
  readonly proporcionPrefijoEnPromptPct: number;
  readonly ahorroCompactacionPct: number;
  readonly turnoNumero: number;
  readonly selloSha256: string;
}

export function formatearMarcadorAncla(ancla: Pick<EntradaAnclaMemoria, "id" | "herramienta" | "resumen" | "bytes">): string {
  return `[ANCLA:${ancla.id} | ${ancla.herramienta} | ${ancla.resumen} | ${ancla.bytes}B]`;
}

export class CompiladorContextoCacheable {
  readonly almacenAnclas: AlmacenAnclasMemoria;
  private readonly presupuestoDefecto: number;
  private readonly umbralPodaDefecto: number;
  private ultimoHashPrefijoSha256: string | null = null;
  private turnosCompilados = 0;
  private turnosConPrefijoEstable = 0;
  private totalAnclasCreadas = 0;

  constructor(opciones: {
    readonly presupuestoTokensDefecto?: number;
    readonly umbralPodaCharsDefecto?: number;
    readonly maxEntradasAnclas?: number;
    readonly maxBytesAnclas?: number;
    readonly ahora?: () => Date;
  } = {}) {
    const pres = opciones.presupuestoTokensDefecto ?? PRESUPUESTO_TOKENS_DEFECTO;
    if (!Number.isInteger(pres) || pres < PRESUPUESTO_TOKENS_MIN || pres > PRESUPUESTO_TOKENS_MAX) {
      throw new Error(`presupuestoTokensDefecto inválido (${PRESUPUESTO_TOKENS_MIN}..${PRESUPUESTO_TOKENS_MAX}): ${String(pres)}`);
    }
    const umb = opciones.umbralPodaCharsDefecto ?? UMBRAL_PODA_CHARS_DEFECTO;
    if (!Number.isInteger(umb) || umb < UMBRAL_PODA_CHARS_MIN || umb > UMBRAL_PODA_CHARS_MAX) {
      throw new Error(`umbralPodaCharsDefecto inválido (${UMBRAL_PODA_CHARS_MIN}..${UMBRAL_PODA_CHARS_MAX}): ${String(umb)}`);
    }
    this.presupuestoDefecto = pres;
    this.umbralPodaDefecto = umb;
    this.almacenAnclas = new AlmacenAnclasMemoria({
      maxEntradas: opciones.maxEntradasAnclas,
      maxBytesTotales: opciones.maxBytesAnclas,
      ahora: opciones.ahora,
    });
  }

  /** Construye el prefijo inmutable canónico (ordenado, redactado y libre de metadatos volátiles por turno). */
  private construirPrefijoInmutable(entrada: EntradaCompilacionContexto): { readonly texto: string; readonly hashSha256: string } {
    const sis = redactarTextoContexto(String(entrada.instruccionesSistema ?? "")).trim();
    const holds = [...new Set((entrada.invariantesHold ?? []).map((h) => redactarTextoContexto(String(h)).trim()).filter(Boolean))].sort();
    const herramientas = [...(entrada.catalogoHerramientas ?? [])]
      .map((t) => ({
        nombre: redactarTextoContexto(String(t.nombre ?? "")).trim().slice(0, 80),
        descripcion: redactarTextoContexto(String(t.descripcion ?? "")).replace(/\s+/g, " ").trim().slice(0, 180),
        parametrosClave: [...new Set((t.parametrosClave ?? []).map((p) => redactarTextoContexto(String(p)).trim()).filter(Boolean))].sort(),
      }))
      .filter((t) => t.nombre.length > 0)
      .sort((a, b) => (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0));

    const secciones: string[] = [];
    secciones.push(`# SISTEMA\n${sis}`);
    if (holds.length > 0) {
      secciones.push(`# INVARIANTES HOLD\n${holds.map((h) => `- ${h}`).join("\n")}`);
    }
    if (herramientas.length > 0) {
      const lineasTools = herramientas.map((t) => {
        const params = t.parametrosClave.length > 0 ? ` (${t.parametrosClave.join(", ")})` : "";
        return `- ${t.nombre}${params}: ${t.descripcion}`;
      });
      secciones.push(`# HERRAMIENTAS\n${lineasTools.join("\n")}`);
    }
    const texto = secciones.join("\n\n");
    return { texto, hashSha256: sha256Hex(texto) };
  }

  /** Compila el paquete de contexto de 3 capas midiendo estabilidad real de prefijo, compactación y presupuesto. */
  compilar(entrada: EntradaCompilacionContexto): PaqueteContextoCacheable {
    if (!entrada || typeof entrada !== "object" || Array.isArray(entrada) || contieneClavesPrototipoOSimbolos(entrada)) {
      throw new Error("entrada de CompiladorContextoCacheable inválida o con claves de prototipo");
    }

    const presupuestoTokens = entrada.presupuestoTokens ?? this.presupuestoDefecto;
    if (!Number.isInteger(presupuestoTokens) || presupuestoTokens < PRESUPUESTO_TOKENS_MIN || presupuestoTokens > PRESUPUESTO_TOKENS_MAX) {
      throw new Error(`presupuestoTokens inválido (${PRESUPUESTO_TOKENS_MIN}..${PRESUPUESTO_TOKENS_MAX}): ${String(presupuestoTokens)}`);
    }

    const umbralPodaChars = entrada.umbralPodaChars ?? this.umbralPodaDefecto;
    if (!Number.isInteger(umbralPodaChars) || umbralPodaChars < UMBRAL_PODA_CHARS_MIN || umbralPodaChars > UMBRAL_PODA_CHARS_MAX) {
      throw new Error(`umbralPodaChars inválido (${UMBRAL_PODA_CHARS_MIN}..${UMBRAL_PODA_CHARS_MAX}): ${String(umbralPodaChars)}`);
    }

    // Capa 1: Prefijo inmutable cacheable
    const prefijo = this.construirPrefijoInmutable(entrada);
    const tokensPrefijo = estimarTokensContexto(prefijo.texto);
    if (tokensPrefijo >= presupuestoTokens) {
      throw new Error(`prefijoInmutable (${tokensPrefijo} tokens) excede o iguala presupuestoTokens (${presupuestoTokens})`);
    }

    // Calcular tokens brutos ANTES de compactar (para ahorro real)
    const historialBruto = Array.isArray(entrada.historial) ? entrada.historial : [];
    const lineasBrutasHistorial = historialBruto.map((h) => {
      const etq = h.rol === "herramienta" ? `herramienta:${h.herramienta ?? "tool"}` : h.rol;
      return `[${etq}] ${redactarTextoContexto(h.contenido)}`;
    });

    const consultaLimpia = redactarTextoContexto(String(entrada.consultaActual ?? "")).trim();
    const fragmentosOrdenados = [...(entrada.fragmentosRelevantes ?? [])]
      .map((f, idx) => ({
        origen: redactarTextoContexto(String(f.origen ?? "contexto")).trim().slice(0, 80) || "contexto",
        contenido: redactarTextoContexto(String(f.contenido ?? "")).trim(),
        prioridad: typeof f.prioridad === "number" && Number.isFinite(f.prioridad) ? f.prioridad : 0,
        idx,
      }))
      .filter((f) => f.contenido.length > 0)
      .sort((a, b) => b.prioridad - a.prioridad || a.idx - b.idx);

    const textoBrutoTotal = [
      prefijo.texto,
      lineasBrutasHistorial.join("\n"),
      fragmentosOrdenados.map((f) => `[${f.origen}]\n${f.contenido}`).join("\n"),
      consultaLimpia,
    ]
      .filter(Boolean)
      .join("\n\n");
    const tokensAntes = Math.max(1, estimarTokensContexto(textoBrutoTotal));

    // Capa 2: Compactación de historial largo mediante Anclas SHA-256 recuperables
    const anclasCreadas: Array<{ readonly id: string; readonly sha256: string; readonly herramienta: string; readonly bytes: number }> = [];
    const lineasCompactas: string[] = [];

    for (const item of historialBruto) {
      const contenidoSeguro = redactarTextoContexto(String(item.contenido ?? ""));
      const debePodar = contenidoSeguro.length > umbralPodaChars && (item.rol === "herramienta" || contenidoSeguro.length > umbralPodaChars * 1.5);
      if (debePodar) {
        const ancla = this.almacenAnclas.guardar({
          herramienta: item.herramienta ?? item.rol,
          contenidoCrudo: contenidoSeguro,
          resumen: item.resumenOpcional,
        });
        anclasCreadas.push({
          id: ancla.id,
          sha256: ancla.sha256,
          herramienta: ancla.herramienta,
          bytes: ancla.bytes,
        });
        this.totalAnclasCreadas += 1;
        lineasCompactas.push(`[${item.rol}] ${formatearMarcadorAncla(ancla)}`);
      } else {
        const etq = item.rol === "herramienta" ? `herramienta:${redactarTextoContexto(item.herramienta ?? "tool").slice(0, 48)}` : item.rol;
        lineasCompactas.push(`[${etq}] ${contenidoSeguro}`);
      }
    }

    // Capa 3: Turno activo + recorte determinista para respetar estrictamente `presupuestoTokens`
    const maxTokensConsulta = Math.max(16, presupuestoTokens - tokensPrefijo - 12);
    const consultaAcotada = estimarTokensContexto(consultaLimpia) > maxTokensConsulta
      ? `${consultaLimpia.slice(0, Math.max(32, maxTokensConsulta * 4 - 16))}…`
      : consultaLimpia;
    const cabeceraTurno = `# TURNO ACTIVO\nConsulta: ${consultaAcotada}`;
    const tokensCabeceraTurno = estimarTokensContexto(cabeceraTurno);
    const presupuestoRestante = Math.max(0, presupuestoTokens - tokensPrefijo - tokensCabeceraTurno - 8);

    // Reservar hasta 55 % del restante para historial compactado (más reciente primero) y el resto para fragmentos relevantes
    const presupuestoHistorial = Math.floor(presupuestoRestante * 0.55);
    const lineasHistorialElegidas: string[] = [];
    let tokensHistUsados = 0;
    for (let i = lineasCompactas.length - 1; i >= 0; i--) {
      const linea = lineasCompactas[i]!;
      const coste = estimarTokensContexto(`${linea}\n`);
      if (tokensHistUsados + coste > presupuestoHistorial) break;
      lineasHistorialElegidas.unshift(linea);
      tokensHistUsados += coste;
    }

    const sesionCompactada = lineasHistorialElegidas.length > 0
      ? `# SESION COMPACTADA\n${lineasHistorialElegidas.join("\n")}`
      : "";
    const tokensSesionCompactada = estimarTokensContexto(sesionCompactada);

    let presupuestoFragmentos = Math.max(0, presupuestoTokens - tokensPrefijo - tokensSesionCompactada - tokensCabeceraTurno - 4);
    const bloquesFragmentos: string[] = [];
    for (const frag of fragmentosOrdenados) {
      if (presupuestoFragmentos <= 8) break;
      const bloqueCompleto = `[${frag.origen}]\n${frag.contenido}`;
      const coste = estimarTokensContexto(`${bloqueCompleto}\n`);
      if (coste <= presupuestoFragmentos) {
        bloquesFragmentos.push(bloqueCompleto);
        presupuestoFragmentos -= coste;
      } else {
        const maxChars = Math.max(32, (presupuestoFragmentos - 6) * 4);
        const recorte = `[${frag.origen}]\n${frag.contenido.slice(0, maxChars)}…`;
        if (estimarTokensContexto(recorte) <= presupuestoFragmentos) {
          bloquesFragmentos.push(recorte);
          presupuestoFragmentos = 0;
        }
        break;
      }
    }

    const turnoActivo = bloquesFragmentos.length > 0
      ? `${cabeceraTurno}\n\n# FRAGMENTOS RELEVANTES\n${bloquesFragmentos.join("\n\n")}`
      : cabeceraTurno;
    const tokensTurnoActivo = estimarTokensContexto(turnoActivo);

    const promptCompleto = [prefijo.texto, sesionCompactada, turnoActivo].filter(Boolean).join("\n\n");
    const tokensDespues = estimarTokensContexto(promptCompleto);

    // Medición honesta de cache hit de prefijo entre turnos
    this.turnosCompilados += 1;
    const prefijoEstableRespectoAnterior =
      this.ultimoHashPrefijoSha256 !== null && this.ultimoHashPrefijoSha256 === prefijo.hashSha256;
    if (prefijoEstableRespectoAnterior) {
      this.turnosConPrefijoEstable += 1;
    }
    this.ultimoHashPrefijoSha256 = prefijo.hashSha256;

    const turnosReutilizables = Math.max(0, this.turnosCompilados - 1);
    const cacheHitPrefijoPct = turnosReutilizables > 0
      ? Number(((this.turnosConPrefijoEstable / turnosReutilizables) * 100).toFixed(2))
      : 0;
    const proporcionPrefijoEnPromptPct = tokensDespues > 0
      ? Number(Math.min(100, (tokensPrefijo / tokensDespues) * 100).toFixed(2))
      : 0;
    const ahorroCompactacionPct = Number(
      Math.max(0, Math.min(100, ((tokensAntes - tokensDespues) / tokensAntes) * 100)).toFixed(2),
    );

    const sinSello = {
      version: 1 as const,
      prefijoInmutable: prefijo.texto,
      hashPrefijoSha256: prefijo.hashSha256,
      prefijoEstableRespectoAnterior,
      sesionCompactada,
      turnoActivo,
      promptCompleto,
      anclasCreadas,
      tokensPrefijo,
      tokensSesionCompactada,
      tokensTurnoActivo,
      tokensAntes,
      tokensDespues,
      presupuestoTokens,
      cacheHitPrefijoPct,
      proporcionPrefijoEnPromptPct,
      ahorroCompactacionPct,
      turnoNumero: this.turnosCompilados,
    };

    return {
      ...sinSello,
      selloSha256: sha256Hex(jsonCanonico(sinSello)),
    };
  }

  /** Recupera bajo demanda el contenido exacto de un ancla creada en turnos previos verificando su SHA-256. */
  recuperarAncla(id: string): ResultadoRecuperacionAncla {
    return this.almacenAnclas.recuperar(id);
  }

  /** Resumen limpio de métricas para telemetría / `/api/v3/estado`. */
  resumenMetricas(): {
    readonly turnosCompilados: number;
    readonly turnosConPrefijoEstable: number;
    readonly cacheHitPrefijoPct: number;
    readonly ultimoHashPrefijoSha256: string | null;
    readonly totalAnclasCreadas: number;
    readonly almacenAnclas: EstadisticasAlmacenAnclas;
  } {
    const reutilizables = Math.max(0, this.turnosCompilados - 1);
    return {
      turnosCompilados: this.turnosCompilados,
      turnosConPrefijoEstable: this.turnosConPrefijoEstable,
      cacheHitPrefijoPct: reutilizables > 0
        ? Number(((this.turnosConPrefijoEstable / reutilizables) * 100).toFixed(2))
        : 0,
      ultimoHashPrefijoSha256: this.ultimoHashPrefijoSha256,
      totalAnclasCreadas: this.totalAnclasCreadas,
      almacenAnclas: this.almacenAnclas.estadisticas(),
    };
  }
}

// =====================================================================================================================
// 3. Orquestador Agnóstico Verificador-en-Bucle (`ejecutarConBucleVerificacion`)
// =====================================================================================================================

export interface ResultadoGeneracionBucle<TSalida> {
  readonly salida: TSalida;
  readonly tokensUsados?: number;
}

export interface ResultadoVerificacionBucle {
  readonly aprobado: boolean;
  readonly diagnostico?: string;
  readonly detalles?: Readonly<Record<string, unknown>>;
}

export interface EntradaTrazaIntentoBucle {
  readonly intento: number;
  readonly aprobado: boolean;
  readonly tokensIntento: number;
  readonly duracionMs: number;
  readonly huellaSalidaSha256: string;
  readonly diagnosticoCompacto: string;
  readonly hashPrevio: string;
  readonly hashEntrada: string;
}

export interface OpcionesBucleVerificacion<TContexto, TSalida> {
  readonly contexto: TContexto;
  readonly generar: (
    ctx: TContexto,
    intento: number,
    errorPrevio?: string,
    signal?: AbortSignal,
  ) => Promise<TSalida | ResultadoGeneracionBucle<TSalida>> | TSalida | ResultadoGeneracionBucle<TSalida>;
  readonly verificar: (
    salida: TSalida,
    intento: number,
    signal?: AbortSignal,
  ) => Promise<ResultadoVerificacionBucle> | ResultadoVerificacionBucle;
  readonly maxIntentos?: number;
  readonly presupuestoTokens?: number;
  readonly timeoutMs?: number;
  readonly maxCharsDiagnostico?: number;
  readonly signal?: AbortSignal;
}

export interface ResultadoBucleVerificacion<TSalida> {
  readonly version: 1;
  readonly aprobado: boolean;
  readonly salida?: TSalida;
  readonly intentosRealizados: number;
  readonly maxIntentos: number;
  readonly tokensTotalesUsados: number;
  readonly presupuestoTokens: number;
  readonly duracionTotalMs: number;
  readonly abortadoPorTimeout: boolean;
  readonly abortadoPorSignal: boolean;
  readonly abortadoPorPresupuesto: boolean;
  readonly trazaIntentos: readonly EntradaTrazaIntentoBucle[];
  readonly selloTrazaSha256: string;
  readonly motivo: string;
}

const HASH_GENESIS_BUCLE = "0".repeat(64);

function esResultadoGeneracionConTokens<TSalida>(
  v: TSalida | ResultadoGeneracionBucle<TSalida>,
): v is ResultadoGeneracionBucle<TSalida> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(o, "salida")) return false;
  const claves = Object.getOwnPropertyNames(o);
  return claves.every((k) => k === "salida" || k === "tokensUsados");
}

function compactarDiagnosticoBucle(crudo: string, maxChars: number): string {
  const redactado = redactarTextoContexto(String(crudo ?? ""))
    .replace(/\r\n/g, "\n")
    .trim();
  if (redactado.length <= maxChars) return redactado;
  return `${redactado.slice(0, Math.max(32, maxChars - 16))}… [truncado]`;
}

function ejecutarConDeadlineYSignal<T>(
  fn: () => Promise<T>,
  restanteMs: number,
  acInterno: AbortController,
  signalExterno?: AbortSignal,
): Promise<{ readonly valor?: T; readonly abortado?: "timeout" | "signal"; readonly error?: unknown }> {
  if (signalExterno?.aborted) {
    if (!acInterno.signal.aborted) acInterno.abort(signalExterno.reason);
    return Promise.resolve({ abortado: "signal" });
  }
  if (acInterno.signal.aborted || restanteMs <= 0) {
    if (!acInterno.signal.aborted) acInterno.abort(new Error("timeout"));
    return Promise.resolve({ abortado: "timeout" });
  }

  return new Promise((resolve) => {
    let resuelto = false;
    const terminar = (res: { readonly valor?: T; readonly abortado?: "timeout" | "signal"; readonly error?: unknown }) => {
      if (resuelto) return;
      resuelto = true;
      clearTimeout(timer);
      signalExterno?.removeEventListener("abort", alAbortarExterno);
      acInterno.signal.removeEventListener("abort", alAbortarInterno);
      resolve(res);
    };

    const alAbortarExterno = () => {
      if (!acInterno.signal.aborted) acInterno.abort(signalExterno?.reason);
      terminar({ abortado: "signal" });
    };
    const alAbortarInterno = () => {
      terminar({ abortado: signalExterno?.aborted ? "signal" : "timeout" });
    };
    const timer = setTimeout(() => {
      if (!acInterno.signal.aborted) acInterno.abort(new Error("timeout"));
      terminar({ abortado: "timeout" });
    }, restanteMs);
    signalExterno?.addEventListener("abort", alAbortarExterno, { once: true });
    acInterno.signal.addEventListener("abort", alAbortarInterno, { once: true });

    Promise.resolve()
      .then(fn)
      .then((valor) => {
        if (acInterno.signal.aborted) {
          terminar({ abortado: signalExterno?.aborted ? "signal" : "timeout" });
        } else {
          terminar({ valor });
        }
      })
      .catch((error) => {
        if (acInterno.signal.aborted) {
          terminar({ abortado: signalExterno?.aborted ? "signal" : "timeout" });
        } else {
          terminar({ error });
        }
      });
  });
}

function hashEntradaTraza(sinHash: Omit<EntradaTrazaIntentoBucle, "hashEntrada">): string {
  return sha256Hex(jsonCanonico(sinHash));
}

/**
 * Ejecuta un ciclo determinista `generar -> verificar` con presupuesto duro (`maxIntentos <= 4`,
 * `presupuestoTokens`, `timeoutMs`, `AbortSignal`) y traza criptográfica encadenada SHA-256.
 */
export async function ejecutarConBucleVerificacion<TContexto, TSalida>(
  opciones: OpcionesBucleVerificacion<TContexto, TSalida>,
): Promise<ResultadoBucleVerificacion<TSalida>> {
  const maxIntentos = opciones.maxIntentos ?? 3;
  if (!Number.isInteger(maxIntentos) || maxIntentos < 1 || maxIntentos > MAX_INTENTOS_BUCLE_TECHO) {
    throw new Error(`maxIntentos debe ser un entero entre 1 y ${MAX_INTENTOS_BUCLE_TECHO} (recibido: ${String(maxIntentos)})`);
  }
  const presupuestoTokens = opciones.presupuestoTokens ?? PRESUPUESTO_TOKENS_DEFECTO;
  if (!Number.isFinite(presupuestoTokens) || presupuestoTokens < 16 || presupuestoTokens > PRESUPUESTO_TOKENS_MAX) {
    throw new Error(`presupuestoTokens inválido: ${String(presupuestoTokens)}`);
  }
  const timeoutMs = opciones.timeoutMs ?? 30_000;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 50 || timeoutMs > 300_000) {
    throw new Error(`timeoutMs inválido (50..300000): ${String(timeoutMs)}`);
  }
  const maxCharsDiag = Math.max(120, Math.min(4000, Math.floor(opciones.maxCharsDiagnostico ?? 1200)));

  const tInicio = Date.now();
  const trazaIntentos: EntradaTrazaIntentoBucle[] = [];
  let hashPrevio = HASH_GENESIS_BUCLE;
  let tokensTotalesUsados = 0;
  let errorPrevio: string | undefined;
  let salidaUltima: TSalida | undefined;
  let abortadoPorTimeout = false;
  let abortadoPorSignal = false;
  let abortadoPorPresupuesto = false;
  let motivoFinal = "verificación no aprobada tras agotar los intentos permitidos";

  const construirResultado = (aprobado: boolean, salida?: TSalida): ResultadoBucleVerificacion<TSalida> => {
    const cuerpoSello = {
      version: 1 as const,
      aprobado,
      intentosRealizados: trazaIntentos.length,
      maxIntentos,
      tokensTotalesUsados,
      presupuestoTokens,
      abortadoPorTimeout,
      abortadoPorSignal,
      abortadoPorPresupuesto,
      trazaIntentos,
      motivo: motivoFinal,
    };
    return {
      version: 1,
      aprobado,
      ...(salida !== undefined ? { salida } : {}),
      intentosRealizados: trazaIntentos.length,
      maxIntentos,
      tokensTotalesUsados,
      presupuestoTokens,
      duracionTotalMs: Date.now() - tInicio,
      abortadoPorTimeout,
      abortadoPorSignal,
      abortadoPorPresupuesto,
      trazaIntentos,
      selloTrazaSha256: sha256Hex(jsonCanonico(cuerpoSello)),
      motivo: motivoFinal,
    };
  };

  const acInterno = new AbortController();
  const alAbortarPadre = () => {
    if (!acInterno.signal.aborted) acInterno.abort(opciones.signal?.reason);
  };
  if (opciones.signal) {
    if (opciones.signal.aborted) {
      acInterno.abort(opciones.signal.reason);
    } else {
      opciones.signal.addEventListener("abort", alAbortarPadre, { once: true });
    }
  }
  const timerMaestro = setTimeout(() => {
    if (!acInterno.signal.aborted) acInterno.abort(new Error("timeout"));
  }, timeoutMs);

  try {
    for (let intento = 1; intento <= maxIntentos; intento++) {
      if (opciones.signal?.aborted) {
        abortadoPorSignal = true;
        motivoFinal = "bucle de verificación cancelado por AbortSignal";
        return construirResultado(false, salidaUltima);
      }
      const restanteMs = timeoutMs - (Date.now() - tInicio);
      if (restanteMs <= 0) {
        if (!acInterno.signal.aborted) acInterno.abort(new Error("timeout"));
        abortadoPorTimeout = true;
        motivoFinal = `timeout del bucle de verificación agotado (${timeoutMs} ms)`;
        return construirResultado(false, salidaUltima);
      }
      if (tokensTotalesUsados >= presupuestoTokens) {
        abortadoPorPresupuesto = true;
        motivoFinal = `presupuesto de tokens agotado (${tokensTotalesUsados}/${presupuestoTokens})`;
        return construirResultado(false, salidaUltima);
      }

      const tInt = Date.now();
      const resGenWrap = await ejecutarConDeadlineYSignal(
        async () => await opciones.generar(opciones.contexto, intento, errorPrevio, acInterno.signal),
        restanteMs,
        acInterno,
        opciones.signal,
      );

      if (resGenWrap.abortado === "signal") {
        abortadoPorSignal = true;
        motivoFinal = "bucle cancelado por AbortSignal durante generación";
        return construirResultado(false, salidaUltima);
      }
      if (resGenWrap.abortado === "timeout") {
        abortadoPorTimeout = true;
        motivoFinal = `timeout durante generación en intento #${intento}`;
        return construirResultado(false, salidaUltima);
      }

      if (resGenWrap.error !== undefined) {
        const diag = compactarDiagnosticoBucle(
          `error en generación intento #${intento}: ${resGenWrap.error instanceof Error ? resGenWrap.error.message : String(resGenWrap.error)}`,
          maxCharsDiag,
        );
        const tokensInt = estimarTokensContexto(diag);
        tokensTotalesUsados += tokensInt;
        const sinHash = {
          intento,
          aprobado: false,
          tokensIntento: tokensInt,
          duracionMs: Date.now() - tInt,
          huellaSalidaSha256: sha256Hex(`error:${diag}`),
          diagnosticoCompacto: diag,
          hashPrevio,
        };
        const hashEntrada = hashEntradaTraza(sinHash);
        trazaIntentos.push({ ...sinHash, hashEntrada });
        hashPrevio = hashEntrada;
        errorPrevio = diag;
        motivoFinal = diag;
        continue;
      }

      const bruto = resGenWrap.valor as TSalida | ResultadoGeneracionBucle<TSalida>;
      const salida = esResultadoGeneracionConTokens(bruto) ? bruto.salida : bruto;
      salidaUltima = salida;
      let serializadaSalida: string;
      try {
        serializadaSalida = typeof salida === "string" ? salida : jsonCanonico(salida ?? null);
      } catch {
        serializadaSalida = String(salida);
      }
      const tokensIntento = esResultadoGeneracionConTokens(bruto) &&
          typeof bruto.tokensUsados === "number" &&
          Number.isFinite(bruto.tokensUsados) &&
          bruto.tokensUsados >= 0
        ? Math.ceil(bruto.tokensUsados)
        : Math.max(1, estimarTokensContexto(serializadaSalida));
      tokensTotalesUsados += tokensIntento;
      const huellaSalidaSha256 = sha256Hex(redactarTextoContexto(serializadaSalida));

      if (tokensTotalesUsados > presupuestoTokens) {
        const diag = `presupuesto de tokens superado en intento #${intento} (${tokensTotalesUsados}/${presupuestoTokens})`;
        const sinHash = {
          intento,
          aprobado: false,
          tokensIntento,
          duracionMs: Date.now() - tInt,
          huellaSalidaSha256,
          diagnosticoCompacto: diag,
          hashPrevio,
        };
        const hashEntrada = hashEntradaTraza(sinHash);
        trazaIntentos.push({ ...sinHash, hashEntrada });
        hashPrevio = hashEntrada;
        abortadoPorPresupuesto = true;
        motivoFinal = diag;
        return construirResultado(false, salidaUltima);
      }

      const restanteVerMs = timeoutMs - (Date.now() - tInicio);
      const resVerWrap = await ejecutarConDeadlineYSignal(
        async () => await opciones.verificar(salida, intento, acInterno.signal),
        restanteVerMs,
        acInterno,
        opciones.signal,
      );

      if (resVerWrap.abortado === "signal") {
        abortadoPorSignal = true;
        motivoFinal = "bucle cancelado por AbortSignal durante verificación";
        return construirResultado(false, salidaUltima);
      }
      if (resVerWrap.abortado === "timeout") {
        abortadoPorTimeout = true;
        motivoFinal = `timeout durante verificación en intento #${intento}`;
        return construirResultado(false, salidaUltima);
      }

      let ver: ResultadoVerificacionBucle;
      if (resVerWrap.error !== undefined) {
        ver = {
          aprobado: false,
          diagnostico: `excepción en verificador: ${resVerWrap.error instanceof Error ? resVerWrap.error.message : String(resVerWrap.error)}`,
        };
      } else {
        ver = resVerWrap.valor ?? { aprobado: false, diagnostico: "verificador devolvió respuesta vacía" };
      }

      const aprobado = ver.aprobado === true;
      const diagCompacto = compactarDiagnosticoBucle(
        ver.diagnostico || (aprobado ? `aprobado en intento #${intento}` : `verificación rechazada en intento #${intento}`),
        maxCharsDiag,
      );

      const sinHash = {
        intento,
        aprobado,
        tokensIntento,
        duracionMs: Date.now() - tInt,
        huellaSalidaSha256,
        diagnosticoCompacto: diagCompacto,
        hashPrevio,
      };
      const hashEntrada = hashEntradaTraza(sinHash);
      trazaIntentos.push({ ...sinHash, hashEntrada });
      hashPrevio = hashEntrada;

      if (aprobado) {
        motivoFinal = `verificación aprobada en intento #${intento} (${tokensTotalesUsados} tokens)`;
        return construirResultado(true, salida);
      }

      errorPrevio = diagCompacto;
      motivoFinal = `no aprobado tras intento #${intento}: ${diagCompacto}`;
    }

    return construirResultado(false, salidaUltima);
  } finally {
    clearTimeout(timerMaestro);
    opciones.signal?.removeEventListener("abort", alAbortarPadre);
  }
}

/** Verifica la integridad criptográfica de la cadena SHA-256 e invariantes de `trazaIntentos` y `selloTrazaSha256`. */
export function verificarTrazaBucleVerificacion<TSalida>(
  resultado: ResultadoBucleVerificacion<TSalida>,
): { readonly integra: boolean; readonly motivo?: string } {
  if (
    !resultado ||
    typeof resultado !== "object" ||
    Array.isArray(resultado) ||
    contieneClavesPrototipoOSimbolos(resultado) ||
    !Array.isArray(resultado.trazaIntentos)
  ) {
    return { integra: false, motivo: "resultado de bucle inválido o con claves de prototipo" };
  }
  if (
    resultado.version !== 1 ||
    resultado.intentosRealizados !== resultado.trazaIntentos.length ||
    !Number.isInteger(resultado.maxIntentos) ||
    resultado.maxIntentos < 1 ||
    resultado.maxIntentos > MAX_INTENTOS_BUCLE_TECHO ||
    resultado.intentosRealizados > resultado.maxIntentos
  ) {
    return { integra: false, motivo: "metadatos de intentos inconsistentes en resultado de bucle" };
  }
  if (resultado.aprobado) {
    const ultima = resultado.trazaIntentos[resultado.trazaIntentos.length - 1];
    if (!ultima || !ultima.aprobado) {
      return { integra: false, motivo: "resultado marcado aprobado=true pero último intento no fue aprobado" };
    }
  }
  let esperadoPrev = HASH_GENESIS_BUCLE;
  for (let i = 0; i < resultado.trazaIntentos.length; i++) {
    const e = resultado.trazaIntentos[i]!;
    if (e.intento !== i + 1 || e.hashPrevio !== esperadoPrev) {
      return { integra: false, motivo: `ruptura de cadena en intento #${i + 1}` };
    }
    const { hashEntrada, ...sinHash } = e;
    const calc = hashEntradaTraza(sinHash);
    if (!/^[0-9a-f]{64}$/.test(hashEntrada) || !timingSafeEqual(Buffer.from(calc, "hex"), Buffer.from(hashEntrada, "hex"))) {
      return { integra: false, motivo: `hashEntrada alterado en intento #${i + 1}` };
    }
    esperadoPrev = hashEntrada;
  }
  const cuerpoSello = {
    version: resultado.version,
    aprobado: resultado.aprobado,
    intentosRealizados: resultado.intentosRealizados,
    maxIntentos: resultado.maxIntentos,
    tokensTotalesUsados: resultado.tokensTotalesUsados,
    presupuestoTokens: resultado.presupuestoTokens,
    abortadoPorTimeout: resultado.abortadoPorTimeout,
    abortadoPorSignal: resultado.abortadoPorSignal,
    abortadoPorPresupuesto: resultado.abortadoPorPresupuesto,
    trazaIntentos: resultado.trazaIntentos,
    motivo: resultado.motivo,
  };
  const selloEsperado = sha256Hex(jsonCanonico(cuerpoSello));
  if (
    typeof resultado.selloTrazaSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(resultado.selloTrazaSha256) ||
    !timingSafeEqual(Buffer.from(selloEsperado, "hex"), Buffer.from(resultado.selloTrazaSha256, "hex"))
  ) {
    return { integra: false, motivo: "selloTrazaSha256 alterado" };
  }
  return { integra: true };
}

/** Verifica integridad SHA-256 de un `PaqueteContextoCacheable`. */
export function verificarSelloPaqueteContexto(
  paquete: unknown,
): { readonly valido: boolean; readonly motivo?: string } {
  if (!paquete || typeof paquete !== "object" || Array.isArray(paquete) || contieneClavesPrototipoOSimbolos(paquete)) {
    return { valido: false, motivo: "paquete de contexto inválido o con claves de prototipo" };
  }
  const p = paquete as Partial<PaqueteContextoCacheable>;
  if (p.version !== 1 || typeof p.selloSha256 !== "string" || !/^[0-9a-f]{64}$/.test(p.selloSha256)) {
    return { valido: false, motivo: "versión o selloSha256 inválidos en PaqueteContextoCacheable" };
  }
  const { selloSha256, ...sinSello } = p as PaqueteContextoCacheable;
  const esperado = sha256Hex(jsonCanonico(sinSello));
  const ok = timingSafeEqual(Buffer.from(esperado, "hex"), Buffer.from(selloSha256, "hex"));
  return ok ? { valido: true } : { valido: false, motivo: "selloSha256 de PaqueteContextoCacheable alterado" };
}
