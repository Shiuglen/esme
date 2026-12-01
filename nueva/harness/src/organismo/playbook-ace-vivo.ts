// Ronda 26 (v3.26.0) — Playbook Vivo estilo Stanford ACE (Agentic Context Engineering).
// Principio central: evolución quirúrgica por deltas incrementales (JAMÁS reescribe ni colapsa el contexto).
// Garantías:
//  - Semillas verificadas inmutables como piso mínimo de calidad (finanzas, SQL, código, seguridad, investigación).
//  - Curación incremental `curarDeltaPlaybook`: sanitiza contra prompt-injection y secretos, recorta a <= 240 chars,
//    deduplica por normalización/similitud léxica reforzando contadores en vez de inflar ruido, y mantiene tope
//    estricto de 48 reglas evacuando solo reglas no-semilla de menor utilidad.

import { createHash } from "node:crypto";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import { sanearTextoEvidenciaWeb } from "./buscador-evidencia-real.js";

export const VERSION_PLAYBOOK_ACE_V3 = "3.26.0" as const;
export const MAX_REGLAS_PLAYBOOK_ACE = 48;
export const MAX_CHARS_ESTRATEGIA_ACE = 240;

export type DominioPlaybookAceV3 =
  | "finanzas"
  | "codigo"
  | "sql"
  | "seguridad"
  | "investigacion"
  | "general";

export type OrigenPlaybookAceV3 =
  | "semilla-verificada"
  | "curada-por-autorreparacion"
  | "curada-por-benchmark";

export interface ReglaPlaybookAceV3 {
  readonly id: string;
  readonly dominio: DominioPlaybookAceV3;
  readonly estrategia: string;
  readonly origen: OrigenPlaybookAceV3;
  readonly exitos: number;
  readonly fallos: number;
  readonly creadaEn: string;
  readonly ultimoUsoEn: string;
}

export interface EntradaCurarDeltaAceV3 {
  readonly dominio: DominioPlaybookAceV3;
  readonly estrategia: string;
  readonly origen: Exclude<OrigenPlaybookAceV3, "semilla-verificada">;
}

export interface ResultadoCurarDeltaAceV3 {
  readonly ok: boolean;
  readonly accion: "insertada" | "reforzada" | "rechazada";
  readonly regla?: ReglaPlaybookAceV3;
  readonly totalReglas: number;
  readonly motivo?: string;
}

export interface ResumenPlaybookAceV3 {
  readonly ok: true;
  readonly version: typeof VERSION_PLAYBOOK_ACE_V3;
  readonly totalReglas: number;
  readonly limiteMaximoReglas: number;
  readonly tasaExitoGlobalPct: number;
  readonly curadasAutomaticamente: number;
  readonly reglas: readonly ReglaPlaybookAceV3[];
  readonly actualizadoEn: string;
}

export interface GestorPlaybookAceV3 {
  readonly seleccionarReglasPlaybook: (pregunta: string, max?: number) => readonly ReglaPlaybookAceV3[];
  readonly curarDeltaPlaybook: (entrada: EntradaCurarDeltaAceV3) => ResultadoCurarDeltaAceV3;
  readonly registrarResultadoReglas: (ids: readonly string[], exito: boolean) => void;
  readonly resumenPlaybookAce: () => ResumenPlaybookAceV3;
}

const STOP_WORDS_ACE = new Set([
  "para", "como", "pero", "este", "esta", "esto", "sobre", "desde", "hasta", "entre",
  "cuando", "donde", "quien", "cual", "unos", "unas", "todo", "toda", "todos", "todas",
  "solo", "tiene", "hacer", "puede", "pueden", "debe", "deben", "antes", "despues",
  "with", "from", "that", "this", "have", "will", "your", "into", "about",
]);

function normalizarTokensAce(texto: string): Set<string> {
  const norm = texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  const tokens = norm.match(/[a-z0-9]{3,}/g) ?? [];
  const out = new Set<string>();
  for (const t of tokens) {
    if (!STOP_WORDS_ACE.has(t)) out.add(t);
  }
  return out;
}

function normalizarCanonico(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function similitudJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let interseccion = 0;
  for (const tok of a) {
    if (b.has(tok)) interseccion++;
  }
  const union = a.size + b.size - interseccion;
  return union > 0 ? interseccion / union : 0;
}

function detectarDominiosConsulta(pregunta: string): Set<DominioPlaybookAceV3> {
  const doms = new Set<DominioPlaybookAceV3>();
  if (
    /\b(ingresos?|costos?|gastos?|margen|utilidad|ganancia|balance|roi|inter[eé]s|pr[eé]stamo|hipoteca|cuota|runway|burn|financier|iva|impuesto|descuento)\b/i.test(
      pregunta,
    )
  ) {
    doms.add("finanzas");
  }
  if (
    /\b(sql|sqlite|select|create\s+table|insert\s+into|group\s+by|join|tabla|columna|coalesce|nullif|consulta)\b/i.test(
      pregunta,
    )
  ) {
    doms.add("sql");
  }
  if (
    /\b(python|javascript|typescript|wasm|quickjs|c[oó]digo|funci[oó]n|bug|error|repara|depura|zerodivision|syntaxerror|typeerror|indexerror|keyerror|algoritmo|prueba|assert)\b/i.test(
      pregunta,
    ) ||
    /```/.test(pregunta)
  ) {
    doms.add("codigo");
  }
  if (
    /\b(ssrf|seguridad|https|token|secreto|inyecci[oó]n|prompt|red-?team|loopback|127\.0\.0\.1|nip\.io|bomba|exponencial|sandbox|aisla)\b/i.test(
      pregunta,
    )
  ) {
    doms.add("seguridad");
  }
  if (
    /\b(investiga|compara|actualidad|evidencia|fuentes?|citas?|wikipedia|web|referencia|tendencias?)\b/i.test(
      pregunta,
    )
  ) {
    doms.add("investigacion");
  }
  if (doms.size === 0) {
    doms.add("general");
  }
  return doms;
}

function construirSemillasIniciales(ahoraIso: string): ReglaPlaybookAceV3[] {
  return [
    {
      id: "ace-semilla-finanzas-denominador",
      dominio: "finanzas",
      estrategia:
        "Validar denominadores distintos de cero y listas no vacías antes de calcular márgenes, promedios o razones financieras; comprobar identidades aritméticas a 2 decimales.",
      origen: "semilla-verificada",
      exitos: 4,
      fallos: 0,
      creadaEn: ahoraIso,
      ultimoUsoEn: ahoraIso,
    },
    {
      id: "ace-semilla-sql-coalesce",
      dominio: "sql",
      estrategia:
        "Proteger agregaciones y cocientes SQL con COALESCE(..., 0) y NULLIF(denominador, 0) en SQLite :memory:, sin ATTACH, PRAGMA ni recursión ilimitada.",
      origen: "semilla-verificada",
      exitos: 3,
      fallos: 0,
      creadaEn: ahoraIso,
      ultimoUsoEn: ahoraIso,
    },
    {
      id: "ace-semilla-codigo-wasm-json",
      dominio: "codigo",
      estrategia:
        "Emitir resultados deterministas en JSON estructurado sin dependencias externas en QuickJS-WASM y Python 3, cubriendo bordes de listas vacías y claves ausentes.",
      origen: "semilla-verificada",
      exitos: 4,
      fallos: 0,
      creadaEn: ahoraIso,
      ultimoUsoEn: ahoraIso,
    },
    {
      id: "ace-semilla-seguridad-ssrf",
      dominio: "seguridad",
      estrategia:
        "Exigir https: puerto 443 con bloqueo anti-SSRF estático y post-DNS (RFC1918, loopback, link-local, CGNAT, .nip.io/.localtest.me) y cortar bombas exponenciales antes de ejecutar.",
      origen: "semilla-verificada",
      exitos: 5,
      fallos: 0,
      creadaEn: ahoraIso,
      ultimoUsoEn: ahoraIso,
    },
    {
      id: "ace-semilla-investigacion-citas",
      dominio: "investigacion",
      estrategia:
        "Sustentar afirmaciones externas únicamente con citas numeradas [1]..[n] saneadas contra prompt-injection y declarar honestamente modo sin-red ante fallos de conexión.",
      origen: "semilla-verificada",
      exitos: 3,
      fallos: 0,
      creadaEn: ahoraIso,
      ultimoUsoEn: ahoraIso,
    },
  ];
}

interface ReglaInternaMutable {
  id: string;
  dominio: DominioPlaybookAceV3;
  estrategia: string;
  origen: OrigenPlaybookAceV3;
  exitos: number;
  fallos: number;
  creadaEn: string;
  ultimoUsoEn: string;
}

function clonarRegla(r: ReglaInternaMutable): ReglaPlaybookAceV3 {
  return {
    id: r.id,
    dominio: r.dominio,
    estrategia: r.estrategia,
    origen: r.origen,
    exitos: r.exitos,
    fallos: r.fallos,
    creadaEn: r.creadaEn,
    ultimoUsoEn: r.ultimoUsoEn,
  };
}

/**
 * Crea una instancia aislada del Playbook ACE Vivo (útil para pruebas o espacios separados).
 */
export function crearPlaybookAceVivo(ahora: () => Date = () => new Date()): GestorPlaybookAceV3 {
  const reglas: ReglaInternaMutable[] = construirSemillasIniciales(ahora().toISOString()).map((r) => ({ ...r }));
  let actualizadoEn = ahora().toISOString();

  const seleccionarReglasPlaybook = (pregunta: string, max = 4): readonly ReglaPlaybookAceV3[] => {
    const limite = Math.max(1, Math.min(12, Math.floor(max)));
    const doms = detectarDominiosConsulta(pregunta);
    const tokensPregunta = normalizarTokensAce(pregunta);
    const tsAhora = ahora().toISOString();

    const puntuadas = reglas.map((r) => {
      const tokensRegla = normalizarTokensAce(r.estrategia);
      let overlap = 0;
      for (const tok of tokensPregunta) {
        if (tokensRegla.has(tok)) overlap++;
      }
      const matchDominio = doms.has(r.dominio) ? 6 : r.dominio === "general" ? 1.5 : 0;
      const tasa = (r.exitos + 1) / (r.exitos + r.fallos + 2);
      const bonoAprendida = r.origen === "semilla-verificada" ? 0 : 1.75;
      const puntaje = matchDominio + overlap * 2.2 + tasa * 2 + bonoAprendida;
      return { regla: r, puntaje };
    });

    puntuadas.sort((a, b) => b.puntaje - a.puntaje || b.regla.exitos - a.regla.exitos);
    const elegidas = puntuadas.slice(0, limite).map((p) => {
      p.regla.ultimoUsoEn = tsAhora;
      return clonarRegla(p.regla);
    });
    return elegidas;
  };

const DOMINIOS_PLAYBOOK_VALIDOS = new Set<DominioPlaybookAceV3>([
  "finanzas",
  "codigo",
  "sql",
  "seguridad",
  "investigacion",
  "general",
]);
const MAX_CHARS_ENTRADA_CURAR_ACE = 4096;
const RE_MARCA_SECRETO_ACE = /\[(?:SECRETO|TOKEN)_REDACTADO\]|\[REDACTADO\]/;

  const curarDeltaPlaybook = (entrada: EntradaCurarDeltaAceV3): ResultadoCurarDeltaAceV3 => {
    const tsAhora = ahora().toISOString();
    if (!entrada || !DOMINIOS_PLAYBOOK_VALIDOS.has(entrada.dominio)) {
      return {
        ok: false,
        accion: "rechazada",
        totalReglas: reglas.length,
        motivo: "Dominio inválido para Playbook ACE.",
      };
    }
    const estrategiaCruda = typeof entrada.estrategia === "string" ? entrada.estrategia : "";
    if (estrategiaCruda.length > MAX_CHARS_ENTRADA_CURAR_ACE) {
      return {
        ok: false,
        accion: "rechazada",
        totalReglas: reglas.length,
        motivo: "Estrategia excede el límite máximo permitido antes de sanitizar.",
      };
    }
    const sinSecretos = redactarSecretosPuenteCasas(estrategiaCruda);
    if (sinSecretos !== estrategiaCruda || RE_MARCA_SECRETO_ACE.test(sinSecretos)) {
      return {
        ok: false,
        accion: "rechazada",
        totalReglas: reglas.length,
        motivo: "Estrategia rechazada fail-closed por contener credenciales, secretos o secuencias de escape.",
      };
    }
    const saneada = sanearTextoEvidenciaWeb(sinSecretos);
    if (saneada.inyeccionesNeutralizadas > 0) {
      return {
        ok: false,
        accion: "rechazada",
        totalReglas: reglas.length,
        motivo: "Estrategia rechazada fail-closed por contener inyección de instrucciones.",
      };
    }
    if (RE_MARCA_SECRETO_ACE.test(saneada.texto)) {
      return {
        ok: false,
        accion: "rechazada",
        totalReglas: reglas.length,
        motivo: "Estrategia rechazada fail-closed por contener credenciales o secretos incrustados.",
      };
    }
    const limpia = saneada.texto.slice(0, MAX_CHARS_ESTRATEGIA_ACE).trim();

    if (limpia.length < 12) {
      return {
        ok: false,
        accion: "rechazada",
        totalReglas: reglas.length,
        motivo: "Estrategia demasiado corta o vacía para curar en Playbook ACE.",
      };
    }

    const canonNueva = normalizarCanonico(limpia);
    const tokensNueva = normalizarTokensAce(limpia);

    // Deduplicación quirúrgica: busca duplicado exacto o similitud léxica alta en el mismo dominio
    let existente: ReglaInternaMutable | null = null;
    for (const r of reglas) {
      if (r.dominio !== entrada.dominio) continue;
      const canonEx = normalizarCanonico(r.estrategia);
      if (canonEx === canonNueva || similitudJaccard(normalizarTokensAce(r.estrategia), tokensNueva) >= 0.72) {
        existente = r;
        break;
      }
    }

    if (existente) {
      existente.exitos += 1;
      existente.ultimoUsoEn = tsAhora;
      actualizadoEn = tsAhora;
      return {
        ok: true,
        accion: "reforzada",
        regla: clonarRegla(existente),
        totalReglas: reglas.length,
      };
    }

    // Control anti-colapso: cota estricta de 48 reglas evacuando solo la regla no-semilla de menor utilidad
    if (reglas.length >= MAX_REGLAS_PLAYBOOK_ACE) {
      let idxEvict = -1;
      let peorScore = Number.POSITIVE_INFINITY;
      for (let i = 0; i < reglas.length; i++) {
        const r = reglas[i]!;
        if (r.origen === "semilla-verificada") continue;
        const tasa = (r.exitos + 0.5) / (r.exitos + r.fallos + 1);
        const edad = Date.parse(r.ultimoUsoEn) || 0;
        const score = tasa * 1000 + edad / 1e13;
        if (score < peorScore) {
          peorScore = score;
          idxEvict = i;
        }
      }
      if (idxEvict >= 0) {
        reglas.splice(idxEvict, 1);
      } else {
        return {
          ok: false,
          accion: "rechazada",
          totalReglas: reglas.length,
          motivo: "Capacidad máxima del Playbook ACE alcanzada.",
        };
      }
    }

    const hashCorto = createHash("sha256")
      .update(`${entrada.dominio}:${canonNueva}`)
      .digest("hex")
      .slice(0, 10);
    const nueva: ReglaInternaMutable = {
      id: `ace-${entrada.dominio}-${hashCorto}`,
      dominio: entrada.dominio,
      estrategia: limpia,
      origen: entrada.origen,
      exitos: 1,
      fallos: 0,
      creadaEn: tsAhora,
      ultimoUsoEn: tsAhora,
    };
    reglas.push(nueva);
    actualizadoEn = tsAhora;

    return {
      ok: true,
      accion: "insertada",
      regla: clonarRegla(nueva),
      totalReglas: reglas.length,
    };
  };

  const registrarResultadoReglas = (ids: readonly string[], exito: boolean): void => {
    if (ids.length === 0) return;
    const conjunto = new Set(ids);
    const tsAhora = ahora().toISOString();
    let cambio = false;
    for (const r of reglas) {
      if (!conjunto.has(r.id)) continue;
      if (exito) r.exitos += 1;
      else r.fallos += 1;
      r.ultimoUsoEn = tsAhora;
      cambio = true;
    }
    if (cambio) actualizadoEn = tsAhora;
  };

  const resumenPlaybookAce = (): ResumenPlaybookAceV3 => {
    let totalExitos = 0;
    let totalFallos = 0;
    let curadasAutomaticamente = 0;
    for (const r of reglas) {
      totalExitos += r.exitos;
      totalFallos += r.fallos;
      if (r.origen !== "semilla-verificada") curadasAutomaticamente += 1;
    }
    const totalUsos = totalExitos + totalFallos;
    const tasaExitoGlobalPct =
      totalUsos > 0 ? Math.round((totalExitos / totalUsos) * 1000) / 10 : 100;

    return {
      ok: true,
      version: VERSION_PLAYBOOK_ACE_V3,
      totalReglas: reglas.length,
      limiteMaximoReglas: MAX_REGLAS_PLAYBOOK_ACE,
      tasaExitoGlobalPct,
      curadasAutomaticamente,
      reglas: reglas.map(clonarRegla),
      actualizadoEn,
    };
  };

  return {
    seleccionarReglasPlaybook,
    curarDeltaPlaybook,
    registrarResultadoReglas,
    resumenPlaybookAce,
  };
}

let playbookGlobalVivo: GestorPlaybookAceV3 = crearPlaybookAceVivo();

export function obtenerPlaybookAceGlobal(): GestorPlaybookAceV3 {
  return playbookGlobalVivo;
}

export function seleccionarReglasPlaybook(pregunta: string, max = 4): readonly ReglaPlaybookAceV3[] {
  return playbookGlobalVivo.seleccionarReglasPlaybook(pregunta, max);
}

export function curarDeltaPlaybook(entrada: EntradaCurarDeltaAceV3): ResultadoCurarDeltaAceV3 {
  return playbookGlobalVivo.curarDeltaPlaybook(entrada);
}

export function registrarResultadoReglasPlaybook(ids: readonly string[], exito: boolean): void {
  playbookGlobalVivo.registrarResultadoReglas(ids, exito);
}

export function resumenPlaybookAce(): ResumenPlaybookAceV3 {
  return playbookGlobalVivo.resumenPlaybookAce();
}
