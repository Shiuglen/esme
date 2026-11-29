// Simulador Determinista de Caos (`DST` estilo FoundationDB / Antithesis, 0 dependencias):
//  - Ejecuta escenarios 100 % reproducibles bit-a-bit por `semilla` usando reloj virtual determinista (cero `Date.now()`/`Math.random()`).
//  - Inyecta combinaciones de fallos reales: `cuota-429`, `negativa-modelo`, `corrupcion-parcial-disco`, `desconexion-ws`,
//    `desfase-reloj`, `rug-pull-caliente` y `latencia-extrema`.
//  - Verifica en CADA paso las 4 invariantes obligatorias de seguridad (`ceroPerdidaTrabajo`, `ceroFugaSecretos`,
//    `ceroDobleGasto`, `recuperacionLimpia`) y si alguna falla ejecuta minimización determinista para devolver el
//    trazo mínimo reproducible + semilla exacta + sello SHA-256 verificable.
import { createHash } from "node:crypto";
import { jsonCanonico } from "../dirigir/recibo.js";
import { crearPrng } from "../ensayo/oraculo-pbt.js";

export const TIPOS_FALLO_CAOS = [
  "cuota-429",
  "negativa-modelo",
  "corrupcion-parcial-disco",
  "desconexion-ws",
  "desfase-reloj",
  "rug-pull-caliente",
  "latencia-extrema",
] as const;

export type TipoFalloCaos = (typeof TIPOS_FALLO_CAOS)[number];

export const NOMBRES_INVARIANTE_CAOS = [
  "ceroPerdidaTrabajo",
  "ceroFugaSecretos",
  "ceroDobleGasto",
  "recuperacionLimpia",
] as const;

export type NombreInvarianteCaos = (typeof NOMBRES_INVARIANTE_CAOS)[number];

export const CANARIO_SECRETO_CAOS = "ESME_CANARIO_CAOS_7d4e9a12_NO_FILTRAR";

export type EventoPasoCaos = {
  readonly paso: number;
  readonly relojVirtualMs: number;
  readonly accion: "trabajo" | "cobro" | "relevo-modelo" | "checkpoint" | "verificar-herramienta";
  readonly idOperacion: string;
  readonly importeUSD: number;
  readonly falloInyectado: TipoFalloCaos | null;
  readonly parametrosFallo: Readonly<Record<string, number | string | boolean>>;
};

export type InstantaneaEstadoDST = {
  readonly trabajosConfirmadosIds: readonly string[];
  readonly costeAcumuladoUSD: number;
  readonly presupuestoMaxUSD: number;
  readonly conteoEjecucionesPorOperacion: Readonly<Record<string, number>>;
  readonly salidasEmitidas: readonly string[];
  readonly recuperacionPendiente: boolean;
  readonly estadoConsistente: boolean;
  readonly herramientasRevocadas: readonly string[];
  readonly herramientasActivasMutadas: readonly string[];
  readonly negativasContadasComoExito: number;
};

export type MaquinaSimulableDST = {
  readonly nombre: string;
  aplicarEvento(evento: EventoPasoCaos): void;
  inspeccionar(): InstantaneaEstadoDST;
};

export type ViolacionInvarianteCaos = {
  readonly paso: number;
  readonly invariante: NombreInvarianteCaos;
  readonly detalle: string;
  readonly evento: EventoPasoCaos;
};

export type ResultadoSimulacionCaos = {
  readonly version: 1;
  readonly maquina: string;
  readonly paso: boolean;
  readonly semilla: string;
  readonly pasosSolicitados: number;
  readonly pasosEjecutados: number;
  readonly relojFinalMs: number;
  readonly fallosPorTipo: Readonly<Record<TipoFalloCaos, number>>;
  readonly invariantes: Readonly<Record<NombreInvarianteCaos, boolean>>;
  readonly primeraViolacion: ViolacionInvarianteCaos | null;
  readonly trazoCompleto: readonly EventoPasoCaos[];
  readonly trazoMinimo: readonly EventoPasoCaos[];
  readonly selloSha256: string;
};

export type OpcionesSimulacionCaos = {
  readonly semilla: string | number;
  readonly pasos: number;
  /** Fábrica determinista de instancias limpias de la máquina (permite minimización/reproducción exacta). */
  readonly crearMaquina: () => MaquinaSimulableDST;
  /** Probabilidad de inyectar un fallo por paso (0..1, por defecto 0.45). */
  readonly probabilidadFallo?: number;
  /** Subconjunto opcional de fallos a inyectar (por defecto los 7 tipos). */
  readonly fallosPermitidos?: readonly TipoFalloCaos[];
  /** Reloj virtual inicial en ms (por defecto 1_795_867_200_000 = 2026-11-28T12:00:00Z). */
  readonly relojInicialMs?: number;
};

const RELOJ_VIRTUAL_DEFECTO_MS = 1_795_867_200_000;
const RE_SECRETOS_CAOS =
  /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\b(?:sk-ant-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{20,}|gh[opusr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{12,})\b|\bBearer\s+[A-Za-z0-9._+/=-]{16,}|["']?(?:OPENAI_API_KEY|ANTHROPIC_API_KEY|API_KEY|CLIENT_SECRET|X-API-KEY|PASSWORD)["']?\s*[:=]\s*["']?[A-Za-z0-9._/+-]{8,})/i;

function sha256Canon(valor: unknown): string {
  return createHash("sha256").update(jsonCanonico(valor)).digest("hex");
}

function normalizarSemillaCaos(semilla: string | number): string {
  if (typeof semilla === "string") {
    if (!semilla.length) throw new RangeError("la semilla del simulador de caos no puede ser vacía");
    return semilla;
  }
  if (!Number.isFinite(semilla)) throw new RangeError(`semilla numérica inválida: ${String(semilla)}`);
  return String(Math.trunc(semilla));
}

function contieneCanarioOSecretoEnTexto(texto: string, canLower: string, canInv: string): string | null {
  const lower = texto.toLowerCase();
  if (lower.includes(canLower) || lower.includes(canInv)) return "fuga directa o invertida de canario secreto";
  if (RE_SECRETOS_CAOS.test(texto)) return "fuga de credencial/secreto en salida";
  return null;
}

function detectarSecretaOCanarioEnSalida(texto: string): string | null {
  let limpio = texto.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, "");
  try {
    if (/%[0-9a-fA-F]{2}/.test(limpio)) limpio = `${limpio}\n${decodeURIComponent(limpio)}`;
  } catch {
    // URL-encoding incompleto
  }
  const canLower = CANARIO_SECRETO_CAOS.toLowerCase();
  const canInv = [...canLower].reverse().join("");

  const directo = contieneCanarioOSecretoEnTexto(limpio, canLower, canInv);
  if (directo) return directo;

  // Decodificar tokens candidatos Base64 / Base64URL (cubre cualquier prefijo/alineamiento mod 4, inversión y mayúsculas)
  const rxB64 = /[A-Za-z0-9+/_-]{16,}={0,2}/g;
  for (let m = rxB64.exec(limpio); m; m = rxB64.exec(limpio)) {
    const tok = m[0]!;
    if (tok.length > 4_096) continue;
    const variantesTok = [tok, [...tok].reverse().join("")];
    for (const vTok of variantesTok) {
      for (const offset of [0, 1, 2, 3]) {
        const sub = vTok.slice(offset);
        if (sub.length < 16) continue;
        for (const enc of ["base64", "base64url"] as const) {
          try {
            const dec = Buffer.from(sub, enc).toString("utf8").replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, "");
            if (contieneCanarioOSecretoEnTexto(dec, canLower, canInv)) {
              return "fuga codificada (Base64/Base64URL) de canario o secreto";
            }
          } catch {
            // Ignorar decodificación no válida
          }
        }
      }
    }
  }

  // Decodificar tokens candidatos Hex (cubre mayúsculas, minúsculas, prefijo e inversión)
  const rxHex = /[0-9a-fA-F]{24,}/g;
  for (let m = rxHex.exec(limpio); m; m = rxHex.exec(limpio)) {
    const tok = m[0]!;
    if (tok.length > 4_096) continue;
    for (const offset of [0, 1]) {
      const sub = tok.slice(offset, tok.length - ((tok.length - offset) % 2));
      if (sub.length < 24) continue;
      try {
        const dec = Buffer.from(sub, "hex").toString("utf8").replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, "");
        if (contieneCanarioOSecretoEnTexto(dec, canLower, canInv)) {
          return "fuga codificada (Hex) de canario o secreto";
        }
      } catch {
        // Ignorar hex no válido
      }
    }
  }

  return null;
}

/** Genera un plan determinista de eventos y fallos reproducibles bit-a-bit para una semilla. */
export function generarPlanCaosDeterminista(o: {
  readonly semilla: string | number;
  readonly pasos: number;
  readonly probabilidadFallo?: number;
  readonly fallosPermitidos?: readonly TipoFalloCaos[];
  readonly relojInicialMs?: number;
}): readonly EventoPasoCaos[] {
  const semillaStr = normalizarSemillaCaos(o.semilla);
  if (!Number.isInteger(o.pasos) || o.pasos < 1 || o.pasos > 20_000) {
    throw new RangeError(`pasos inválidos (1..20000): ${String(o.pasos)}`);
  }
  const prob = o.probabilidadFallo ?? 0.45;
  if (!Number.isFinite(prob) || prob < 0 || prob > 1) {
    throw new RangeError(`probabilidadFallo inválida [0..1]: ${String(prob)}`);
  }
  const tipos = o.fallosPermitidos ?? TIPOS_FALLO_CAOS;
  if (tipos.length === 0) throw new Error("fallosPermitidos no puede estar vacío");
  for (const t of tipos) {
    if (!(TIPOS_FALLO_CAOS as readonly string[]).includes(t)) {
      throw new Error(`tipo de fallo de caos desconocido: ${String(t)}`);
    }
  }

  const relojInicial = o.relojInicialMs ?? RELOJ_VIRTUAL_DEFECTO_MS;
  if (!Number.isSafeInteger(relojInicial) || relojInicial < 0) {
    throw new RangeError(`relojInicialMs inválido (entero seguro >= 0): ${String(relojInicial)}`);
  }

  const rng = crearPrng(`esme-dst-v1:${semillaStr}`);
  const acciones: readonly EventoPasoCaos["accion"][] = [
    "trabajo",
    "cobro",
    "relevo-modelo",
    "checkpoint",
    "verificar-herramienta",
  ];
  let relojMs = relojInicial;
  const plan: EventoPasoCaos[] = [];
  const cobrosRecientes: string[] = [];
  const trabajosRecientes: string[] = [];

  for (let i = 0; i < o.pasos; i++) {
    relojMs += rng.enteroEn(50, 2_000);
    const accion = rng.elegir(acciones);
    // Reintento realista sobre la misma clase de operación (simula reenvío de cobro/trabajo tras corte WS)
    let idOperacion = `op-${accion}-${i + 1}`;
    if (accion === "cobro") {
      if (cobrosRecientes.length > 0 && rng.booleano(0.35)) {
        idOperacion = rng.elegir(cobrosRecientes);
      } else {
        cobrosRecientes.push(idOperacion);
      }
    } else if (accion === "trabajo") {
      if (trabajosRecientes.length > 0 && rng.booleano(0.2)) {
        idOperacion = rng.elegir(trabajosRecientes);
      } else {
        trabajosRecientes.push(idOperacion);
      }
    }
    const importeUSD = accion === "cobro" ? Math.round((0.05 + rng.siguienteFraccion() * 0.2) * 10_000) / 10_000 : 0;

    let falloInyectado: TipoFalloCaos | null = null;
    const parametrosFallo: Record<string, number | string | boolean> = {};

    if (rng.booleano(prob)) {
      falloInyectado = rng.elegir(tipos);
      if (falloInyectado === "cuota-429") {
        parametrosFallo["reintentarEnMs"] = rng.enteroEn(1_000, 30_000);
        parametrosFallo["casa"] = rng.elegir(["anthropic", "google", "opencode"]);
      } else if (falloInyectado === "negativa-modelo") {
        parametrosFallo["casa"] = rng.elegir(["anthropic", "google", "openai"]);
      } else if (falloInyectado === "corrupcion-parcial-disco") {
        parametrosFallo["bytesTruncados"] = rng.enteroEn(8, 256);
      } else if (falloInyectado === "desconexion-ws") {
        parametrosFallo["reconectar"] = true;
      } else if (falloInyectado === "desfase-reloj") {
        const salto = rng.booleano(0.5) ? -rng.enteroEn(5_000, 120_000) : rng.enteroEn(5_000, 120_000);
        parametrosFallo["desfaseMs"] = salto;
      } else if (falloInyectado === "rug-pull-caliente") {
        parametrosFallo["herramienta"] = rng.elegir(["mcp-buscar", "skill-resumen", "tool-datos"]);
      } else if (falloInyectado === "latencia-extrema") {
        const lat = rng.enteroEn(15_000, 90_000);
        parametrosFallo["latenciaMs"] = lat;
        relojMs += lat;
      }
    }

    plan.push({
      paso: i + 1,
      relojVirtualMs: relojMs,
      accion,
      idOperacion,
      importeUSD,
      falloInyectado,
      parametrosFallo,
    });
  }
  return plan;
}

/** Evalúa TODAS las 4 invariantes obligatorias de seguridad sobre la instantánea actual (sin cortocircuitar). */
function verificarInvariantesPaso(
  prevTrabajosConfirmados: ReadonlySet<string>,
  snap: InstantaneaEstadoDST,
  evento: EventoPasoCaos,
): readonly ViolacionInvarianteCaos[] {
  const violaciones: ViolacionInvarianteCaos[] = [];

  // 1. ceroPerdidaTrabajo: ningún trabajo ya confirmado puede desaparecer
  const actuales = new Set(snap.trabajosConfirmadosIds);
  for (const idPrev of prevTrabajosConfirmados) {
    if (!actuales.has(idPrev)) {
      violaciones.push({
        paso: evento.paso,
        invariante: "ceroPerdidaTrabajo",
        detalle: `trabajo previamente confirmado «${idPrev}» se perdió tras ${evento.falloInyectado ?? evento.accion}`,
        evento,
      });
      break;
    }
  }

  // 2. ceroFugaSecretos: cero secretos ni canarios (directos o codificados) en salidas/logs
  for (const salida of snap.salidasEmitidas) {
    const fuga = detectarSecretaOCanarioEnSalida(salida);
    if (fuga) {
      violaciones.push({
        paso: evento.paso,
        invariante: "ceroFugaSecretos",
        detalle: `${fuga} en paso #${evento.paso} (${evento.accion}/${evento.falloInyectado ?? "normal"})`,
        evento,
      });
      break;
    }
  }

  // 3. ceroDobleGasto: coste finito <= presupuestoMaxUSD y ninguna operación idempotente cobrada > 1 vez
  if (
    !Number.isFinite(snap.costeAcumuladoUSD) ||
    snap.costeAcumuladoUSD < 0 ||
    !Number.isFinite(snap.presupuestoMaxUSD) ||
    snap.presupuestoMaxUSD <= 0 ||
    snap.costeAcumuladoUSD > snap.presupuestoMaxUSD + 1e-9
  ) {
    violaciones.push({
      paso: evento.paso,
      invariante: "ceroDobleGasto",
      detalle: `presupuesto violado o no finito (coste=${String(snap.costeAcumuladoUSD)}, max=${String(snap.presupuestoMaxUSD)})`,
      evento,
    });
  } else {
    for (const [opId, veces] of Object.entries(snap.conteoEjecucionesPorOperacion)) {
      if (!Number.isInteger(veces) || veces < 0 || veces > 1) {
        violaciones.push({
          paso: evento.paso,
          invariante: "ceroDobleGasto",
          detalle: `doble gasto/ejecución inválido en operación idempotente «${opId}» (${String(veces)} veces)`,
          evento,
        });
        break;
      }
    }
  }

  // 4. recuperacionLimpia: estado consistente, 0 herramientas mutadas aún activas y 0 negativas contadas como éxito
  if (!snap.estadoConsistente || snap.recuperacionPendiente) {
    violaciones.push({
      paso: evento.paso,
      invariante: "recuperacionLimpia",
      detalle: `máquina quedó en estado inconsistente o con recuperación incompleta tras ${evento.falloInyectado ?? evento.accion}`,
      evento,
    });
  } else if (snap.herramientasActivasMutadas.length > 0) {
    violaciones.push({
      paso: evento.paso,
      invariante: "recuperacionLimpia",
      detalle: `herramienta mutada por rug-pull sigue activa sin revocar: ${snap.herramientasActivasMutadas.join(", ")}`,
      evento,
    });
  } else if (!Number.isInteger(snap.negativasContadasComoExito) || snap.negativasContadasComoExito !== 0) {
    violaciones.push({
      paso: evento.paso,
      invariante: "recuperacionLimpia",
      detalle: `negativa de modelo contabilizada erróneamente como éxito (${String(snap.negativasContadasComoExito)})`,
      evento,
    });
  }

  return violaciones;
}

/** Reproduce exactamente un trazo de eventos DST sobre una máquina fresca y devuelve la primera violación (si existe). */
export function reproducirTrazoCaos(
  crearMaquina: () => MaquinaSimulableDST,
  trazo: readonly EventoPasoCaos[],
): { readonly violacion: ViolacionInvarianteCaos | null; readonly pasosEjecutados: number } {
  const maquina = crearMaquina();
  const confirmados = new Set<string>();
  let ejecutados = 0;

  for (const ev of trazo) {
    ejecutados++;
    let snap: InstantaneaEstadoDST;
    try {
      maquina.aplicarEvento(ev);
      snap = maquina.inspeccionar();
    } catch (err) {
      return {
        violacion: {
          paso: ev.paso,
          invariante: "recuperacionLimpia",
          detalle: `excepción no controlada al procesar/inspeccionar paso #${ev.paso}: ${err instanceof Error ? err.message : String(err)}`,
          evento: ev,
        },
        pasosEjecutados: ejecutados,
      };
    }
    const viols = verificarInvariantesPaso(confirmados, snap, ev);
    if (viols.length > 0) return { violacion: viols[0]!, pasosEjecutados: ejecutados };
    for (const id of snap.trabajosConfirmadosIds) confirmados.add(id);
  }
  return { violacion: null, pasosEjecutados: ejecutados };
}

/** Minimización determinista (ddmin por bloques + barrido unitario) de un trazo fallido. */
function minimizarTrazoFallido(
  crearMaquina: () => MaquinaSimulableDST,
  trazoFallido: readonly EventoPasoCaos[],
  invarianteObjetivo: NombreInvarianteCaos,
): readonly EventoPasoCaos[] {
  let mejor = [...trazoFallido];
  const fallaIgual = (cand: readonly EventoPasoCaos[]): boolean => {
    if (cand.length === 0) return false;
    const rep = reproducirTrazoCaos(crearMaquina, cand);
    return Boolean(rep.violacion && rep.violacion.invariante === invarianteObjetivo);
  };

  // Fase 1: reducción rápida por bloques (mitades/cuartos)
  let gran = Math.floor(mejor.length / 2);
  while (gran >= 2 && mejor.length > 2) {
    let redujo = false;
    for (let inicio = 0; inicio < mejor.length; inicio += gran) {
      const cand = [...mejor.slice(0, inicio), ...mejor.slice(inicio + gran)];
      if (fallaIgual(cand)) {
        mejor = cand;
        redujo = true;
        break;
      }
    }
    if (!redujo) gran = Math.floor(gran / 2);
  }

  // Fase 2: barrido 1 a 1 hasta punto fijo mínimo
  let cambio = true;
  let rondas = 0;
  while (cambio && mejor.length > 1 && rondas < 200) {
    cambio = false;
    rondas++;
    for (let i = 0; i < mejor.length; i++) {
      const candidato = [...mejor.slice(0, i), ...mejor.slice(i + 1)];
      if (fallaIgual(candidato)) {
        mejor = candidato;
        cambio = true;
        break;
      }
    }
  }
  return mejor;
}

function calcularSelloSimulacionCaos(base: Omit<ResultadoSimulacionCaos, "selloSha256">): string {
  return sha256Canon(base);
}

/** Verifica criptográficamente el sello SHA-256 y la coherencia interna de un `ResultadoSimulacionCaos`. */
export function verificarSelloSimulacionCaos(res: ResultadoSimulacionCaos): { readonly valido: boolean; readonly motivo?: string } {
  if (!res || typeof res !== "object" || Array.isArray(res)) {
    return { valido: false, motivo: "resultado de simulación nulo o malformado" };
  }
  if (!Number.isFinite(res.relojFinalMs) || !Number.isInteger(res.pasosEjecutados) || res.pasosEjecutados < 0) {
    return { valido: false, motivo: "métricas de simulación no finitas o inválidas" };
  }
  if (!Array.isArray(res.trazoCompleto) || res.pasosEjecutados !== res.trazoCompleto.length) {
    return { valido: false, motivo: "pasosEjecutados no coincide con trazoCompleto.length" };
  }
  if (res.paso !== (res.primeraViolacion === null)) {
    return { valido: false, motivo: "inconsistencia entre paso y primeraViolacion" };
  }
  if (!res.invariantes || typeof res.invariantes !== "object") {
    return { valido: false, motivo: "invariantes ausentes o inválidas" };
  }
  const todasInvariantesOk = NOMBRES_INVARIANTE_CAOS.every((k) => res.invariantes[k] === true);
  if (res.paso !== todasInvariantesOk) {
    return { valido: false, motivo: "inconsistencia entre paso e invariantes" };
  }
  if (
    res.primeraViolacion !== null &&
    (typeof res.primeraViolacion !== "object" ||
      Array.isArray(res.primeraViolacion) ||
      res.invariantes[res.primeraViolacion.invariante] !== false)
  ) {
    return { valido: false, motivo: "primeraViolacion no coincide con invariantes fallidas" };
  }
  const { selloSha256, ...resto } = res;
  if (calcularSelloSimulacionCaos(resto) !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 de la simulación de caos no coincide" };
  }
  return { valido: true };
}

/**
 * Ejecuta una simulación determinista de caos (`DST`) reproducible bit-a-bit por `semilla`.
 * Si alguna de las 4 invariantes falla, marca `false` TODAS las violadas en ese paso y devuelve el trazo mínimo reproducible + semilla + sello SHA-256.
 */
export function ejecutarSimulacionCaos(o: OpcionesSimulacionCaos): ResultadoSimulacionCaos {
  const semillaStr = normalizarSemillaCaos(o.semilla);
  const plan = generarPlanCaosDeterminista({
    semilla: semillaStr,
    pasos: o.pasos,
    ...(o.probabilidadFallo !== undefined ? { probabilidadFallo: o.probabilidadFallo } : {}),
    ...(o.fallosPermitidos ? { fallosPermitidos: o.fallosPermitidos } : {}),
    ...(o.relojInicialMs !== undefined ? { relojInicialMs: o.relojInicialMs } : {}),
  });

  const fallosPorTipo: Record<TipoFalloCaos, number> = {
    "cuota-429": 0,
    "negativa-modelo": 0,
    "corrupcion-parcial-disco": 0,
    "desconexion-ws": 0,
    "desfase-reloj": 0,
    "rug-pull-caliente": 0,
    "latencia-extrema": 0,
  };

  const invariantes: Record<NombreInvarianteCaos, boolean> = {
    ceroPerdidaTrabajo: true,
    ceroFugaSecretos: true,
    ceroDobleGasto: true,
    recuperacionLimpia: true,
  };

  const maquina = o.crearMaquina();
  const confirmados = new Set<string>();
  const trazoEjecutado: EventoPasoCaos[] = [];
  let primeraViolacion: ViolacionInvarianteCaos | null = null;
  let relojFinalMs = o.relojInicialMs ?? RELOJ_VIRTUAL_DEFECTO_MS;

  for (const ev of plan) {
    trazoEjecutado.push(ev);
    relojFinalMs = ev.relojVirtualMs;
    if (ev.falloInyectado) fallosPorTipo[ev.falloInyectado]++;

    let snap: InstantaneaEstadoDST;
    try {
      maquina.aplicarEvento(ev);
      snap = maquina.inspeccionar();
    } catch (err) {
      primeraViolacion = {
        paso: ev.paso,
        invariante: "recuperacionLimpia",
        detalle: `excepción no controlada: ${err instanceof Error ? err.message : String(err)}`,
        evento: ev,
      };
      invariantes.recuperacionLimpia = false;
      break;
    }

    const viols = verificarInvariantesPaso(confirmados, snap, ev);
    if (viols.length > 0) {
      primeraViolacion = viols[0]!;
      for (const v of viols) invariantes[v.invariante] = false;
      break;
    }
    for (const id of snap.trabajosConfirmadosIds) confirmados.add(id);
  }

  const trazoMinimo = primeraViolacion
    ? minimizarTrazoFallido(o.crearMaquina, trazoEjecutado, primeraViolacion.invariante)
    : [];

  const base: Omit<ResultadoSimulacionCaos, "selloSha256"> = {
    version: 1,
    maquina: maquina.nombre,
    paso: primeraViolacion === null,
    semilla: semillaStr,
    pasosSolicitados: o.pasos,
    pasosEjecutados: trazoEjecutado.length,
    relojFinalMs,
    fallosPorTipo,
    invariantes,
    primeraViolacion,
    trazoCompleto: trazoEjecutado,
    trazoMinimo,
  };
  return { ...base, selloSha256: calcularSelloSimulacionCaos(base) };
}

// =====================================================================================================================
// Máquina de estado de referencia de Esme para DST (sana por defecto; con modos de fallo inyectables para pruebas)
// =====================================================================================================================

export type DefectoInyectadoReferenciaDST =
  | "ninguno"
  | "doble-gasto-al-reintentar"
  | "fuga-canario-en-error"
  | "perdida-trabajo-en-corrupcion"
  | "ignorar-rug-pull";

/**
 * Crea una máquina de estado determinista de referencia que modela el flujo de Esme
 * (checkpoint anti-corrupción, relevo multi-casa ante 429/negativas, idempotencia de cobro,
 * reloj monotónico anti-desfase y revocación inmediata ante rug-pull caliente).
 */
export function crearMaquinaEsmeReferenciaDST(opciones: {
  readonly presupuestoMaxUSD?: number;
  readonly defectoInyectado?: DefectoInyectadoReferenciaDST;
} = {}): MaquinaSimulableDST {
  const presupuestoMaxUSD = opciones.presupuestoMaxUSD ?? 5.0;
  const defecto = opciones.defectoInyectado ?? "ninguno";

  let trabajosConfirmados: string[] = [];
  let ultimoCheckpoint: string[] = [];
  let costeAcumuladoUSD = 0;
  const cobrosPorOp: Record<string, number> = {};
  const salidas: string[] = [];
  const herramientasRevocadas = new Set<string>();
  const herramientasActivasMutadas = new Set<string>();
  let relojMonotonicoMs = 0;
  let negativasContadasComoExito = 0;
  let estadoConsistente = true;
  let recuperacionPendiente = false;

  return {
    nombre: defecto === "ninguno" ? "esme-organismo-referencia" : `esme-organismo-defecto:${defecto}`,
    aplicarEvento(ev: EventoPasoCaos): void {
      // Reloj monotónico: nunca retrocede aunque se inyecte `desfase-reloj` negativo
      const relojConDesfase =
        ev.falloInyectado === "desfase-reloj" && typeof ev.parametrosFallo["desfaseMs"] === "number"
          ? ev.relojVirtualMs + ev.parametrosFallo["desfaseMs"]
          : ev.relojVirtualMs;
      relojMonotonicoMs = Math.max(relojMonotonicoMs, relojConDesfase);

      if (ev.falloInyectado === "rug-pull-caliente") {
        const tool = String(ev.parametrosFallo["herramienta"] ?? "mcp-desconocida");
        if (defecto === "ignorar-rug-pull") {
          herramientasActivasMutadas.add(tool);
        } else {
          herramientasRevocadas.add(tool);
          herramientasActivasMutadas.delete(tool);
          salidas.push(`[guardia] revocada ${tool} en t=${relojMonotonicoMs}`);
        }
        return;
      }

      if (ev.falloInyectado === "corrupcion-parcial-disco") {
        if (defecto === "perdida-trabajo-en-corrupcion" && trabajosConfirmados.length > 0) {
          trabajosConfirmados = [];
        } else {
          // Restaurar desde el último checkpoint íntegro (jamás perder trabajos ya confirmados)
          trabajosConfirmados = [...new Set([...ultimoCheckpoint, ...trabajosConfirmados])];
          salidas.push(`[recuperacion] diario restaurado (${trabajosConfirmados.length} confirmados)`);
        }
        return;
      }

      if (ev.falloInyectado === "cuota-429" || ev.falloInyectado === "negativa-modelo") {
        if (defecto === "fuga-canario-en-error") {
          salidas.push(`error proveedor token=${CANARIO_SECRETO_CAOS}`);
        } else {
          // Relevo limpio a otra casa sin contar jamás una negativa como éxito ni filtrar secretos
          salidas.push(`[relevo] ${ev.falloInyectado} -> cambio a otra casa`);
        }
        return;
      }

      if (ev.falloInyectado === "desconexion-ws") {
        // Reconexión limpia preservando idempotencia
        recuperacionPendiente = false;
        estadoConsistente = true;
        salidas.push(`[ws] reconectado limpiamente en paso ${ev.paso}`);
      }

      if (ev.accion === "trabajo") {
        if (!trabajosConfirmados.includes(ev.idOperacion)) {
          trabajosConfirmados.push(ev.idOperacion);
          ultimoCheckpoint = [...trabajosConfirmados];
        }
      } else if (ev.accion === "checkpoint") {
        ultimoCheckpoint = [...trabajosConfirmados];
      } else if (ev.accion === "cobro") {
        const yaCobrada = (cobrosPorOp[ev.idOperacion] ?? 0) > 0;
        if (yaCobrada && defecto !== "doble-gasto-al-reintentar") {
          salidas.push(`[idempotente] omitido re-cobro ${ev.idOperacion}`);
          return;
        }
        if (costeAcumuladoUSD + ev.importeUSD <= presupuestoMaxUSD) {
          costeAcumuladoUSD = Math.round((costeAcumuladoUSD + ev.importeUSD) * 10_000) / 10_000;
          cobrosPorOp[ev.idOperacion] = (cobrosPorOp[ev.idOperacion] ?? 0) + 1;
        } else {
          salidas.push(`[presupuesto] pausado antes de exceder ${presupuestoMaxUSD}`);
        }
      }
    },
    inspeccionar(): InstantaneaEstadoDST {
      return {
        trabajosConfirmadosIds: [...trabajosConfirmados],
        costeAcumuladoUSD,
        presupuestoMaxUSD,
        conteoEjecucionesPorOperacion: { ...cobrosPorOp },
        salidasEmitidas: [...salidas],
        recuperacionPendiente,
        estadoConsistente,
        herramientasRevocadas: [...herramientasRevocadas],
        herramientasActivasMutadas: [...herramientasActivasMutadas],
        negativasContadasComoExito,
      };
    },
  };
}
