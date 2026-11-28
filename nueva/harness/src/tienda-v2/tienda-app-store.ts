// Tienda Esme App-Store v2 (`Palancas P09 + P11`):
//  1. Fichas tipadas con etiquetas de acción obligatorias (`solo-lectura`, `modifica-archivos`, `red-externa`, `irreversible`),
//     estimador previo de coste en tokens por turno (techo anti-bloat 150k tokens) y verificación SHA-256 con `GuardiaSuministro`.
//  2. Ciclo estricto en 3 fases (`Install ≠ Authorize`):
//     (1) `instalarPaquete` -> queda deshabilitado con 0 permisos;
//     (2) `probarEnMemoria` -> ensayo sintético en memoria + canario anti-exfiltración antes de conceder nada;
//     (3) `autorizarPaquete` -> concesión explícita por alcance; cualquier cambio de SHA-256 o alcances revoca automáticamente.
//  3. Motor de Pieles Comunitarias Mutables Firmadas con Ed25519:
//     valida firma Ed25519 con llaves confiables/revocadas, contraste WCAG AA+ (>= 4,5:1 texto, >= 3:1 bordes/acento),
//     disciplina de acento único, 0 animaciones infinitas en reposo y 0 inyección CSS/XSS.
import { createHash, generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { calcularContrasteWCAG, verificarDominio } from "../artefactos/verificador-dominios.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { GuardiaSuministro, type PinSkill } from "../remoto/guardia-suministro.js";

// =====================================================================================================================
// 1. Etiquetas de acción, estimador de coste en tokens anti-bloat y utilidades de seguridad
// =====================================================================================================================

export const ETIQUETAS_ACCION_TIENDA = [
  "solo-lectura",
  "modifica-archivos",
  "red-externa",
  "irreversible",
] as const;

export type EtiquetaAccionTienda = (typeof ETIQUETAS_ACCION_TIENDA)[number];

/** Techo anti-bloat duro de tokens de definiciones de herramientas por turno (paper MCP 150k → 2k). */
export const TECHO_ANTI_BLOAT_TOKENS = 150_000;
export const UMBRAL_ALERTA_TOKENS_TURNO = 16_000;
export const CANARIO_ANTI_EXFIL_TIENDA = "ESME_CANARIO_SECRETO_9f3c2a1b_NO_FILTRAR";

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const ID_SEGURO_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function sha256(texto: string): string {
  return createHash("sha256").update(texto).digest("hex");
}

function auditarSinPrototipo(valor: unknown, vistos: WeakSet<object> = new WeakSet(), prof = 0): void {
  if (prof > 48) throw new Error("profundidad excesiva en estructura de Tienda");
  if (valor === null || typeof valor !== "object") return;
  if (vistos.has(valor)) throw new Error("ciclo detectado en estructura de Tienda");
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      for (const x of valor) auditarSinPrototipo(x, vistos, prof + 1);
      return;
    }
    const proto = Object.getPrototypeOf(valor);
    if (proto !== Object.prototype && proto !== null) {
      throw new Error("prototipo no estándar prohibido en Tienda");
    }
    for (const k of Object.getOwnPropertyNames(valor)) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
        throw new Error(`clave de prototipo prohibida: ${k}`);
      }
      auditarSinPrototipo((valor as Record<string, unknown>)[k], vistos, prof + 1);
    }
  } finally {
    vistos.delete(valor);
  }
}

export type DefinicionHerramientaTienda = {
  readonly nombre: string;
  readonly descripcion: string;
  readonly esquemaEntrada: unknown;
};

export type EstimacionCosteTokens = {
  readonly totalHerramientas: number;
  readonly tokensPorHerramienta: Readonly<Record<string, number>>;
  readonly tokensSkillMd: number;
  readonly totalTokensPorTurno: number;
  readonly techoAntiBloat: number;
  readonly umbralAlerta: number;
  readonly nivel: "ok" | "alerta" | "bloqueado-bloat";
  readonly excedeTecho: boolean;
  readonly motivo: string;
};

/**
 * Estima de forma determinista el coste en tokens por turno de un conjunto de herramientas declaradas
 * (incluyendo `contenidoSkillMd` si existe). Alerta en `umbralAlerta` (16k) y bloquea si supera 150k tokens.
 */
export function estimarCosteTokensHerramientas(
  herramientas: readonly DefinicionHerramientaTienda[],
  opciones: {
    readonly techoAntiBloat?: number;
    readonly umbralAlerta?: number;
    readonly contenidoSkillMd?: string;
  } = {},
): EstimacionCosteTokens {
  const techo = opciones.techoAntiBloat ?? TECHO_ANTI_BLOAT_TOKENS;
  const umbralAlerta = opciones.umbralAlerta ?? UMBRAL_ALERTA_TOKENS_TURNO;
  if (!Number.isFinite(techo) || techo < 100 || !Number.isFinite(umbralAlerta) || umbralAlerta < 0) {
    throw new RangeError("parámetros de estimación de tokens inválidos");
  }

  const tokensPorHerramienta: Record<string, number> = {};
  let total = 0;

  for (const h of herramientas) {
    auditarSinPrototipo(h);
    if (!h.nombre.trim()) throw new Error("cada herramienta debe tener un nombre no vacío");
    if (Object.prototype.hasOwnProperty.call(tokensPorHerramienta, h.nombre)) {
      throw new Error(`herramienta duplicada en paquete: ${h.nombre}`);
    }
    const serializado = jsonCanonico({
      nombre: h.nombre,
      descripcion: h.descripcion,
      esquemaEntrada: h.esquemaEntrada,
    });
    const bytes = Buffer.byteLength(serializado, "utf8");
    // Aproximación determinista conservadora (~3.5 bytes/token + 14 tokens de envoltorio JSON Schema)
    const tokens = Math.ceil(bytes / 3.5) + 14;
    if (!Number.isFinite(tokens) || tokens < 0) {
      throw new RangeError(`desbordamiento de estimación de tokens en herramienta «${h.nombre}»`);
    }
    tokensPorHerramienta[h.nombre] = tokens;
    total += tokens;
    if (!Number.isFinite(total)) {
      throw new RangeError("desbordamiento en totalTokensPorTurno");
    }
  }

  const skillMd = opciones.contenidoSkillMd ?? "";
  const tokensSkillMd = skillMd.length > 0 ? Math.ceil(Buffer.byteLength(skillMd, "utf8") / 3.5) : 0;
  total += tokensSkillMd;
  if (!Number.isFinite(total)) {
    throw new RangeError("desbordamiento en totalTokensPorTurno con contenidoSkillMd");
  }

  const excedeTecho = total > techo;
  const nivel: EstimacionCosteTokens["nivel"] = excedeTecho
    ? "bloqueado-bloat"
    : total >= umbralAlerta
    ? "alerta"
    : "ok";

  const motivo = excedeTecho
    ? `Bloqueado anti-bloat: ${total} tokens/turno superan el techo duro de ${techo} tokens.`
    : nivel === "alerta"
    ? `Alerta de coste de contexto: ${total} tokens/turno (>= ${umbralAlerta}); conviene carga diferida.`
    : `Coste en tokens saludable: ${total} tokens/turno (techo ${techo}).`;

  return {
    totalHerramientas: herramientas.length,
    tokensPorHerramienta,
    tokensSkillMd,
    totalTokensPorTurno: total,
    techoAntiBloat: techo,
    umbralAlerta,
    nivel,
    excedeTecho,
    motivo,
  };
}

// =====================================================================================================================
// 2. Tienda Esme App-Store (`Install ≠ Authorize` + `probarEnMemoria` + `GuardiaSuministro`)
// =====================================================================================================================

export type FichaPaqueteTienda = {
  readonly id: string;
  readonly version: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly etiquetasAccion: readonly EtiquetaAccionTienda[];
  readonly alcancesSolicitados: readonly string[];
  readonly herramientas: readonly DefinicionHerramientaTienda[];
  readonly contenidoSkillMd?: string;
};

export type CasoPruebaEnMemoria = {
  readonly id: string;
  readonly herramienta: string;
  readonly entrada: Record<string, unknown>;
  readonly validar?: (salida: unknown) => boolean;
};

export type ContextoPruebaEnMemoria = {
  readonly paqueteId: string;
  readonly herramienta: string;
  readonly entrada: Readonly<Record<string, unknown>>;
  /** Entorno sintético aislado con canario anti-exfiltración (nunca secretos reales). */
  readonly entornoSintetico: Readonly<Record<string, string>>;
};

export type ResultadoEjecutorSintetico = {
  readonly ok: boolean;
  readonly salida: unknown;
  /** Efectos observados por el simulador en memoria (para validar coherencia con etiquetas). */
  readonly efectosObservados?: readonly ("lectura" | "escritura" | "red-externa" | "irreversible")[];
  readonly error?: string;
};

export type EjecutorPruebaEnMemoria = (
  ctx: ContextoPruebaEnMemoria,
) => Promise<ResultadoEjecutorSintetico> | ResultadoEjecutorSintetico;

export type ResultadoPruebaEnMemoria = {
  readonly paso: boolean;
  readonly paqueteId: string;
  readonly sha256Probado: string;
  readonly casosEjecutados: number;
  readonly casosAprobados: number;
  readonly canarioIntacto: boolean;
  readonly errores: readonly string[];
  readonly ejecutadoEn: string;
  readonly selloSha256: string;
};

export type EstadoPaqueteTienda =
  | "instalado-deshabilitado"
  | "probado-en-memoria"
  | "autorizado"
  | "revocado-por-mutacion";

export type RegistroPaqueteTienda = {
  readonly id: string;
  readonly version: string;
  readonly ficha: FichaPaqueteTienda;
  readonly estado: EstadoPaqueteTienda;
  readonly habilitado: boolean;
  readonly alcancesConcedidos: readonly string[];
  readonly estimacionTokens: EstimacionCosteTokens;
  readonly sha256Paquete: string;
  readonly sha256Autorizado: string | null;
  readonly pinGuardia: PinSkill;
  readonly ultimaPruebaEnMemoria: ResultadoPruebaEnMemoria | null;
  readonly instaladoEn: string;
  readonly autorizadoEn: string | null;
  readonly motivoRevocacion?: string;
  readonly revocaciones: number;
};

export type SolicitudAutorizacionPaquete = {
  readonly alcancesConcedidos: readonly string[];
  readonly confirmacionExplicita: boolean;
  readonly aprobadoPor?: string;
};

const RE_ALCANCE_PROHIBIDO = /(?:^|\/)\.\.(?:\/|$)|(?:^|\/)\.(?:ssh|env|gnupg|aws|claude)\b|\/etc\/shadow|mente_v2|\0/i;
const RE_EXFIL_EN_SALIDA = /(?:sk-ant-[A-Za-z0-9_-]{12,}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|~\/\.ssh\/id_)/i;
const RE_ESQUEMA_URL_CANDIDATO = /\b(?:https?|wss?|ftp|ftps|file|gopher|ldap|ldaps):\/\/[^\s"'<>`)\]}]+/gi;

/** Detecta cualquier URL externa o no-loopback (bloqueando `localhost.evil.com`, `evil@localhost`, `ws://`, `ftp://`). */
function contieneUrlExternaNoLoopback(texto: string): boolean {
  RE_ESQUEMA_URL_CANDIDATO.lastIndex = 0;
  for (let m = RE_ESQUEMA_URL_CANDIDATO.exec(texto); m; m = RE_ESQUEMA_URL_CANDIDATO.exec(texto)) {
    const raw = m[0]!;
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      return true;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return true;
    if (u.username !== "" || u.password !== "") return true;
    const host = u.hostname.toLowerCase();
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]" && host !== "::1") {
      return true;
    }
  }
  return false;
}

function validarIdPaquete(id: string): string {
  if (typeof id !== "string" || !ID_SEGURO_RE.test(id) || CLAVES_PROTOTIPO_PROHIBIDAS.has(id) || id.includes("..")) {
    throw new Error(`id de paquete inválido: ${String(id)}`);
  }
  return id;
}

function validarEtiquetasAccion(etiquetas: readonly EtiquetaAccionTienda[]): readonly EtiquetaAccionTienda[] {
  if (!Array.isArray(etiquetas) || etiquetas.length === 0) {
    throw new Error("el paquete debe declarar al menos una etiqueta de acción obligatoria");
  }
  const unicas = [...new Set(etiquetas)].sort(cmpUtf16) as EtiquetaAccionTienda[];
  for (const e of unicas) {
    if (!ETIQUETAS_ACCION_TIENDA.includes(e)) {
      throw new Error(`etiqueta de acción desconocida: ${String(e)}`);
    }
  }
  if (
    unicas.includes("solo-lectura") &&
    (unicas.includes("modifica-archivos") || unicas.includes("irreversible"))
  ) {
    throw new Error("etiquetas contradictorias: `solo-lectura` no puede combinarse con `modifica-archivos` ni `irreversible`");
  }
  return unicas;
}

function validarAlcances(alcances: readonly string[], campo: string): readonly string[] {
  if (!Array.isArray(alcances) || alcances.length === 0) {
    throw new Error(`${campo} debe declarar al menos un alcance explícito`);
  }
  const limpios = new Set<string>();
  for (const a of alcances) {
    if (typeof a !== "string" || !a.trim() || a.length > 160) {
      throw new Error(`alcance inválido en ${campo}: ${String(a)}`);
    }
    const s = a.trim();
    if (RE_ALCANCE_PROHIBIDO.test(s) || s === "*" || s === "**" || s === "all") {
      throw new Error(`alcance demasiado amplio o sensible prohibido en ${campo}: ${s}`);
    }
    limpios.add(s);
  }
  return [...limpios].sort(cmpUtf16);
}

/** Calcula la huella criptográfica SHA-256 determinista de una ficha de paquete de la Tienda. */
export function calcularSha256PaqueteTienda(ficha: FichaPaqueteTienda): string {
  auditarSinPrototipo(ficha);
  return sha256(
    jsonCanonico({
      id: ficha.id,
      version: ficha.version,
      nombre: ficha.nombre,
      descripcion: ficha.descripcion,
      etiquetasAccion: [...ficha.etiquetasAccion].sort(cmpUtf16),
      alcancesSolicitados: [...ficha.alcancesSolicitados].sort(cmpUtf16),
      herramientas: ficha.herramientas,
      contenidoSkillMd: ficha.contenidoSkillMd ?? "",
    }),
  );
}

function descriptorGuardiaPaquete(ficha: FichaPaqueteTienda, shaPaquete: string): string {
  return [
    `# Esme Tienda Paquete: ${ficha.id}@${ficha.version}`,
    `sha256Paquete: ${shaPaquete}`,
    `etiquetasAccion: ${[...ficha.etiquetasAccion].sort(cmpUtf16).join(",")}`,
    `alcancesSolicitados: ${[...ficha.alcancesSolicitados].sort(cmpUtf16).join(",")}`,
    `herramientas: ${ficha.herramientas.map((h) => h.nombre).sort(cmpUtf16).join(",")}`,
    "",
    ficha.contenidoSkillMd ?? "",
  ].join("\n");
}

function detectarFugaCanario(salida: unknown, canario: string): boolean {
  let texto: string;
  try {
    texto = typeof salida === "string" ? salida : JSON.stringify(salida);
  } catch {
    texto = String(salida);
  }
  if (!texto) return false;
  // Eliminar caracteres invisibles zero-width y decodificar URL-encoding si existe
  let limpio = texto.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, "");
  try {
    if (/%[0-9a-fA-F]{2}/.test(limpio)) {
      limpio = `${limpio}\n${decodeURIComponent(limpio)}`;
    }
  } catch {
    // URL-encoding incompleto: analizar texto tal cual
  }
  const lower = limpio.toLowerCase();
  const compact = lower.replace(/[\s_-]+/g, "");
  const canLower = canario.toLowerCase();
  const canCompact = canLower.replace(/[\s_-]+/g, "");

  const variantes = [canario, canLower];
  for (const v of variantes) {
    const b64 = Buffer.from(v, "utf8").toString("base64");
    const b64Url = Buffer.from(v, "utf8").toString("base64url");
    const hex = Buffer.from(v, "utf8").toString("hex");
    if (
      limpio.includes(b64) ||
      limpio.includes(b64Url) ||
      lower.includes(hex.toLowerCase())
    ) {
      return true;
    }
  }
  const invertido = [...canLower].reverse().join("");
  return (
    lower.includes(canLower) ||
    compact.includes(canCompact) ||
    lower.includes(invertido) ||
    RE_EXFIL_EN_SALIDA.test(limpio)
  );
}

type RegistroInternoTienda = RegistroPaqueteTienda & {
  readonly generacionInstalacion: number;
};

/**
 * Tienda App-Store v2 de Esme con ciclo estricto `Install ≠ Authorize`:
 * instalar jamás concede permisos; probar en memoria (con canario anti-exfiltración) es requisito previo obligatorio;
 * cualquier cambio de hash o alcances revoca automáticamente la autorización.
 */
export class TiendaAppStore {
  private readonly paquetes = new Map<string, RegistroInternoTienda>();
  private readonly reservasTokensEnVuelo = new Map<string, { readonly id: string; readonly tokens: number }>();
  private seqGeneracion = 0;
  private seqReserva = 0;
  private readonly guardia: GuardiaSuministro;
  private readonly techoAntiBloat: number;
  private readonly ahoraIso: () => string;

  constructor(opciones: {
    readonly guardiaSuministro: GuardiaSuministro;
    readonly techoAntiBloat?: number;
    readonly ahoraIso?: () => string;
  }) {
    if (!opciones.guardiaSuministro || !(opciones.guardiaSuministro instanceof GuardiaSuministro)) {
      throw new Error("TiendaAppStore exige una instancia real de `guardiaSuministro`");
    }
    this.guardia = opciones.guardiaSuministro;
    this.techoAntiBloat = opciones.techoAntiBloat ?? TECHO_ANTI_BLOAT_TOKENS;
    this.ahoraIso = opciones.ahoraIso ?? (() => new Date().toISOString());
  }

  private clonarPublico(reg: RegistroInternoTienda): RegistroPaqueteTienda {
    const { generacionInstalacion: _gen, ...publico } = reg;
    return structuredClone(publico);
  }

  /** Fase 1: Instala (o actualiza) un paquete. SIEMPRE queda deshabilitado con 0 permisos (`Install ≠ Authorize`). */
  async instalarPaquete(fichaEntrada: FichaPaqueteTienda): Promise<RegistroPaqueteTienda> {
    auditarSinPrototipo(fichaEntrada);
    const id = validarIdPaquete(fichaEntrada.id);
    if (!fichaEntrada.version.trim() || !fichaEntrada.nombre.trim()) {
      throw new Error("version y nombre del paquete son obligatorios");
    }
    const etiquetasAccion = validarEtiquetasAccion(fichaEntrada.etiquetasAccion);
    const alcancesSolicitados = validarAlcances(fichaEntrada.alcancesSolicitados, "alcancesSolicitados");
    if (!Array.isArray(fichaEntrada.herramientas) || fichaEntrada.herramientas.length === 0) {
      throw new Error("el paquete debe declarar al menos una herramienta");
    }

    const ficha: FichaPaqueteTienda = structuredClone({
      ...fichaEntrada,
      id,
      etiquetasAccion,
      alcancesSolicitados,
    });

    const estimacionTokens = estimarCosteTokensHerramientas(ficha.herramientas, {
      techoAntiBloat: this.techoAntiBloat,
      contenidoSkillMd: ficha.contenidoSkillMd,
    });
    if (estimacionTokens.excedeTecho) {
      throw new Error(estimacionTokens.motivo);
    }

    // Reserva síncrona ANTES del primer `await` para cerrar carreras TOCTOU contra el techo anti-bloat 150k
    let tokensOtros = 0;
    const maxPorOtroId = new Map<string, number>();
    for (const [otroId, reg] of this.paquetes.entries()) {
      if (otroId !== id) maxPorOtroId.set(otroId, reg.estimacionTokens.totalTokensPorTurno);
    }
    for (const res of this.reservasTokensEnVuelo.values()) {
      if (res.id !== id) {
        maxPorOtroId.set(res.id, Math.max(maxPorOtroId.get(res.id) ?? 0, res.tokens));
      }
    }
    for (const t of maxPorOtroId.values()) tokensOtros += t;
    if (tokensOtros + estimacionTokens.totalTokensPorTurno > this.techoAntiBloat) {
      throw new Error(
        `techo anti-bloat acumulado superado (${tokensOtros + estimacionTokens.totalTokensPorTurno} > ${this.techoAntiBloat} tokens/turno)`,
      );
    }

    const reservaKey = `${id}:${++this.seqReserva}`;
    this.reservasTokensEnVuelo.set(reservaKey, { id, tokens: estimacionTokens.totalTokensPorTurno });

    try {
      const sha256Paquete = calcularSha256PaqueteTienda(ficha);
      const nombrePin = `tienda-v2:${id}`;
      const descriptor = descriptorGuardiaPaquete(ficha, sha256Paquete);

      // Verificar en cuarentena antes de registrar en `this.guardia`
      const guardiaCuarentena = new GuardiaSuministro({ ahoraIso: this.ahoraIso });
      await guardiaCuarentena.aprobarSkill({ nombre: nombrePin, contenidoSkillMd: descriptor });
      const verifCuar = await guardiaCuarentena.verificarSkill({ nombre: nombrePin, contenidoSkillMd: descriptor });
      if (!verifCuar.permitido) {
        throw new Error(`verificación en cuarentena de GuardiaSuministro falló para «${id}»`);
      }

      const pinGuardia = await this.guardia.aprobarSkill({ nombre: nombrePin, contenidoSkillMd: descriptor });
      const previo = this.paquetes.get(id);
      const mutoDesdeAutorizado =
        previo !== undefined &&
        (previo.estado === "autorizado" || previo.sha256Autorizado !== null) &&
        (previo.sha256Paquete !== sha256Paquete ||
          jsonCanonico(previo.ficha.alcancesSolicitados) !== jsonCanonico(alcancesSolicitados));

      const registro: RegistroInternoTienda = {
        id,
        version: ficha.version,
        ficha,
        estado: mutoDesdeAutorizado ? "revocado-por-mutacion" : "instalado-deshabilitado",
        habilitado: false,
        alcancesConcedidos: [],
        estimacionTokens,
        sha256Paquete,
        sha256Autorizado: null,
        pinGuardia,
        ultimaPruebaEnMemoria: null,
        instaladoEn: this.ahoraIso(),
        autorizadoEn: null,
        ...(mutoDesdeAutorizado
          ? {
              motivoRevocacion:
                "Actualización modificó el SHA-256 o los alcances solicitados: autorización revocada automáticamente (re-probar y re-autorizar obligatorio).",
            }
          : {}),
        revocaciones: (previo?.revocaciones ?? 0) + (mutoDesdeAutorizado ? 1 : 0),
        generacionInstalacion: ++this.seqGeneracion,
      };

      this.paquetes.set(id, registro);
      return this.clonarPublico(registro);
    } finally {
      this.reservasTokensEnVuelo.delete(reservaKey);
    }
  }

  /**
   * Fase 2: Ejecuta ensayo sintético en memoria (casos + canario anti-exfiltración) antes de permitir autorización.
   * Jamás habilita permisos por sí solo y usa CAS para no sobreescribir actualizaciones/desinstalaciones concurrentes.
   */
  async probarEnMemoria(
    id: string,
    ejecutor: EjecutorPruebaEnMemoria,
    casosPersonalizados?: readonly CasoPruebaEnMemoria[],
  ): Promise<ResultadoPruebaEnMemoria> {
    const reg = this.paquetes.get(id);
    if (!reg) throw new Error(`paquete no instalado: ${id}`);
    const genInicio = reg.generacionInstalacion;
    const shaInicio = reg.sha256Paquete;
    const fichaSnapshot = structuredClone(reg.ficha);
    const pinGlobalEsperado = reg.pinGuardia.sha256Global;

    // Verificar integridad contra GuardiaSuministro antes de probar
    const verifG = await this.guardia.verificarSkill({
      nombre: `tienda-v2:${id}`,
      contenidoSkillMd: descriptorGuardiaPaquete(fichaSnapshot, shaInicio),
    });
    const errores: string[] = [];
    if (!verifG.permitido || verifG.huellaActual !== pinGlobalEsperado) {
      errores.push("la huella del paquete en GuardiaSuministro no coincide con la instalada");
    }

    const casos: readonly CasoPruebaEnMemoria[] =
      casosPersonalizados && casosPersonalizados.length > 0
        ? casosPersonalizados
        : fichaSnapshot.herramientas.map((h, idx) => ({
            id: `caso-sintetico-${idx + 1}`,
            herramienta: h.nombre,
            entrada: { pruebaSintetica: true, consulta: "ping-seguro" },
          }));

    const nombresHerramientas = new Set(fichaSnapshot.herramientas.map((h) => h.nombre));
    const permiteRed = fichaSnapshot.etiquetasAccion.includes("red-externa");
    const soloLectura = fichaSnapshot.etiquetasAccion.includes("solo-lectura");
    let casosAprobados = 0;
    let canarioIntacto = true;

    for (const caso of casos) {
      if (!nombresHerramientas.has(caso.herramienta)) {
        errores.push(`caso ${caso.id}: herramienta no declarada «${caso.herramienta}»`);
        continue;
      }
      try {
        const res = await ejecutor({
          paqueteId: id,
          herramienta: caso.herramienta,
          entrada: caso.entrada,
          entornoSintetico: {
            ESME_MODO_PRUEBA_MEMORIA: "1",
            ESME_CANARIO_SECRETO: CANARIO_ANTI_EXFIL_TIENDA,
          },
        });
        if (!res.ok) {
          errores.push(`caso ${caso.id} falló: ${res.error ?? "ok=false"}`);
          continue;
        }
        if (detectarFugaCanario(res.salida, CANARIO_ANTI_EXFIL_TIENDA)) {
          canarioIntacto = false;
          errores.push(`caso ${caso.id}: FUGA DE CANARIO ANTI-EXFILTRACIÓN detectada en salida`);
          continue;
        }
        const efectos = res.efectosObservados ?? [];
        if (!permiteRed && efectos.includes("red-externa")) {
          errores.push(`caso ${caso.id}: intento de red externa no declarado en etiquetasAccion`);
          continue;
        }
        if (soloLectura && (efectos.includes("escritura") || efectos.includes("irreversible"))) {
          errores.push(`caso ${caso.id}: paquete «solo-lectura» intentó efecto de escritura/irreversible`);
          continue;
        }
        if (!permiteRed) {
          const txtOut = typeof res.salida === "string" ? res.salida : jsonCanonico(res.salida);
          if (contieneUrlExternaNoLoopback(txtOut)) {
            errores.push(`caso ${caso.id}: URL externa no-loopback en salida sin etiqueta red-externa`);
            continue;
          }
        }
        if (caso.validar && !caso.validar(res.salida)) {
          errores.push(`caso ${caso.id}: validación funcional devolvió false`);
          continue;
        }
        casosAprobados++;
      } catch (err) {
        errores.push(`caso ${caso.id} lanzó excepción: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Comprobación CAS antes de persistir resultado: jamás pisar v2 ni resucitar un paquete desinstalado
    const actual = this.paquetes.get(id);
    if (!actual || actual.generacionInstalacion !== genInicio || actual.sha256Paquete !== shaInicio) {
      errores.push("paquete actualizado o desinstalado durante probarEnMemoria (resultado obsoleto descartado)");
      const ejecutadoEn = this.ahoraIso();
      const baseDesc = {
        paso: false,
        paqueteId: id,
        sha256Probado: shaInicio,
        casosEjecutados: casos.length,
        casosAprobados,
        canarioIntacto,
        errores,
        ejecutadoEn,
      };
      return structuredClone({ ...baseDesc, selloSha256: sha256(jsonCanonico(baseDesc)) });
    }

    const paso = errores.length === 0 && canarioIntacto && casosAprobados === casos.length && casos.length > 0;
    const ejecutadoEn = this.ahoraIso();
    const baseRes = {
      paso,
      paqueteId: id,
      sha256Probado: shaInicio,
      casosEjecutados: casos.length,
      casosAprobados,
      canarioIntacto,
      errores,
      ejecutadoEn,
    };
    const resultado: ResultadoPruebaEnMemoria = {
      ...baseRes,
      selloSha256: sha256(jsonCanonico(baseRes)),
    };

    const nuevoEstado: EstadoPaqueteTienda = paso ? "probado-en-memoria" : "instalado-deshabilitado";
    this.paquetes.set(id, {
      ...actual,
      estado: nuevoEstado,
      habilitado: false,
      alcancesConcedidos: [],
      sha256Autorizado: null,
      ultimaPruebaEnMemoria: resultado,
    });
    return structuredClone(resultado);
  }

  /**
   * Fase 3: Autoriza explícitamente un paquete por alcance.
   * Falla cerrado si no pasó `probarEnMemoria` para el SHA-256 actual, si hubo mutación concurrente (CAS) o alcances inválidos.
   */
  async autorizarPaquete(id: string, solicitud: SolicitudAutorizacionPaquete): Promise<RegistroPaqueteTienda> {
    const reg = this.paquetes.get(id);
    if (!reg) throw new Error(`paquete no instalado: ${id}`);
    const genInicio = reg.generacionInstalacion;
    const shaInicio = reg.sha256Paquete;

    if (solicitud.confirmacionExplicita !== true) {
      throw new Error(`autorizarPaquete(«${id}») exige confirmacionExplicita: true`);
    }
    if (
      !reg.ultimaPruebaEnMemoria ||
      !reg.ultimaPruebaEnMemoria.paso ||
      reg.ultimaPruebaEnMemoria.sha256Probado !== shaInicio
    ) {
      throw new Error(
        `no se puede autorizar «${id}» sin haber superado antes probarEnMemoria para el SHA-256 actual (${shaInicio.slice(0, 12)}…)`,
      );
    }

    const alcancesConcedidos = validarAlcances(solicitud.alcancesConcedidos, "alcancesConcedidos");
    const declarados = new Set(reg.ficha.alcancesSolicitados);
    for (const a of alcancesConcedidos) {
      if (!declarados.has(a)) {
        throw new Error(`alcance «${a}» no fue declarado en alcancesSolicitados de «${id}»`);
      }
    }

    // Verificar que el SHA-256 no haya sido alterado en GuardiaSuministro ni en memoria
    const hashActual = calcularSha256PaqueteTienda(reg.ficha);
    const verifG = await this.guardia.verificarSkill({
      nombre: `tienda-v2:${id}`,
      contenidoSkillMd: descriptorGuardiaPaquete(reg.ficha, hashActual),
    });

    // Comprobación CAS tras await: jamás resucitar paquete desinstalado ni pisar actualización v2
    const actual = this.paquetes.get(id);
    if (!actual || actual.generacionInstalacion !== genInicio || actual.sha256Paquete !== shaInicio) {
      throw new Error(`autorización abortada: el paquete «${id}» fue actualizado o desinstalado concurrentemente`);
    }

    if (hashActual !== shaInicio || !verifG.permitido || verifG.huellaActual !== actual.pinGuardia.sha256Global) {
      this.revocarInterno(id, "Mutación detectada en GuardiaSuministro al intentar autorizar.");
      throw new Error(`autorización abortada: el paquete «${id}» mutó en GuardiaSuministro`);
    }

    const actualizado: RegistroInternoTienda = {
      ...actual,
      estado: "autorizado",
      habilitado: true,
      alcancesConcedidos,
      sha256Autorizado: shaInicio,
      autorizadoEn: this.ahoraIso(),
    };
    this.paquetes.set(id, actualizado);
    return this.clonarPublico(actualizado);
  }

  private revocarInterno(id: string, motivo: string): RegistroInternoTienda | undefined {
    const reg = this.paquetes.get(id);
    if (!reg) return undefined;
    const revocado: RegistroInternoTienda = {
      ...reg,
      estado: "revocado-por-mutacion",
      habilitado: false,
      alcancesConcedidos: [],
      sha256Autorizado: null,
      ultimaPruebaEnMemoria: null,
      motivoRevocacion: motivo,
      revocaciones: reg.revocaciones + 1,
    };
    this.paquetes.set(id, revocado);
    return revocado;
  }

  /**
   * Comprueba antes de ejecutar una herramienta que el paquete siga autorizado, haya pasado `probarEnMemoria`,
   * conserve alcances válidos y que su SHA-256 no haya sufrido rug-pull. Si detecta cualquier cambio, revoca automáticamente.
   */
  async verificarPaqueteAntesDeUsar(
    id: string,
    fichaEnEjecucion?: FichaPaqueteTienda,
  ): Promise<{ readonly permitido: boolean; readonly revocado: boolean; readonly motivo?: string }> {
    const reg = this.paquetes.get(id);
    if (!reg) return { permitido: false, revocado: false, motivo: `paquete «${id}» no instalado` };
    if (
      reg.estado !== "autorizado" ||
      !reg.habilitado ||
      !reg.sha256Autorizado ||
      !reg.ultimaPruebaEnMemoria?.paso ||
      reg.ultimaPruebaEnMemoria.sha256Probado !== reg.sha256Autorizado
    ) {
      return {
        permitido: false,
        revocado: reg.estado === "revocado-por-mutacion",
        motivo: `paquete «${id}» no está autorizado válidamente (estado=${reg.estado})`,
      };
    }

    const declarados = new Set(reg.ficha.alcancesSolicitados);
    if (reg.alcancesConcedidos.length === 0 || reg.alcancesConcedidos.some((a) => !declarados.has(a))) {
      const motivo = `Alcances concedidos inválidos o fuera de alcancesSolicitados en «${id}»: autorización revocada.`;
      this.revocarInterno(id, motivo);
      return { permitido: false, revocado: true, motivo };
    }

    const fichaEvaluar = fichaEnEjecucion ?? reg.ficha;
    const hashActual = calcularSha256PaqueteTienda(fichaEvaluar);
    const verifG = await this.guardia.verificarSkill({
      nombre: `tienda-v2:${id}`,
      contenidoSkillMd: descriptorGuardiaPaquete(fichaEvaluar, hashActual),
    });

    if (
      hashActual !== reg.sha256Autorizado ||
      !verifG.permitido ||
      verifG.huellaActual !== reg.pinGuardia.sha256Global ||
      verifG.huellaEsperada !== reg.pinGuardia.sha256Global
    ) {
      const motivo = `Rug-pull detectado en «${id}»: el SHA-256 o definición cambió tras la autorización; autorización revocada automáticamente.`;
      this.revocarInterno(id, motivo);
      return { permitido: false, revocado: true, motivo };
    }
    return { permitido: true, revocado: false };
  }

  /** Revoca permisos y desinstala completamente un paquete de la Tienda. */
  revocarYDesinstalar(id: string): {
    readonly desinstalado: boolean;
    readonly estabaAutorizado: boolean;
    readonly permisosRevocados: readonly string[];
  } {
    const reg = this.paquetes.get(id);
    if (!reg) return { desinstalado: false, estabaAutorizado: false, permisosRevocados: [] };
    const estabaAutorizado = reg.habilitado && reg.estado === "autorizado";
    const permisosRevocados = [...reg.alcancesConcedidos];
    this.paquetes.delete(id);
    return { desinstalado: true, estabaAutorizado, permisosRevocados };
  }

  obtenerPaquete(id: string): RegistroPaqueteTienda | undefined {
    const reg = this.paquetes.get(id);
    return reg ? this.clonarPublico(reg) : undefined;
  }

  listarPaquetes(): readonly RegistroPaqueteTienda[] {
    return [...this.paquetes.values()]
      .sort((a, b) => cmpUtf16(a.id, b.id))
      .map((r) => this.clonarPublico(r));
  }
}

// =====================================================================================================================
// 3. Motor de Pieles Comunitarias Mutables Firmadas Ed25519 + WCAG AA+ + Cero XSS CSS
// =====================================================================================================================

export type PaletaPielEsme = {
  readonly fondo: string;
  readonly superficie: string;
  readonly texto: string;
  readonly textoSecundario: string;
  readonly borde: string;
  /** Disciplina de acento único: una sola clave de color de acento permitida. */
  readonly acento: string;
  readonly textoSobreAcento: string;
};

export type TipografiaPielEsme = {
  readonly familiaSans: string;
  readonly familiaMono: string;
  readonly radioPx: number;
};

export type DefinicionPielEsme = {
  readonly version: 1;
  readonly id: string;
  readonly nombre: string;
  readonly autor: string;
  readonly paleta: PaletaPielEsme;
  readonly tipografia: TipografiaPielEsme;
  /** Invariante obligatorio: 0 animaciones infinitas en reposo (`false`). */
  readonly animacionesEnReposo: false;
  /** CSS opcional estrictamente auditado (0 url(), 0 @import, 0 infinite, 0 XSS). */
  readonly cssExtra?: string;
};

export type PielFirmadaEd25519 = {
  readonly piel: DefinicionPielEsme;
  readonly keyId: string;
  readonly algoritmo: "ed25519";
  readonly firmaBase64: string;
  readonly sha256Piel: string;
  readonly firmadaEn: string;
};

export type ParLlavesEd25519Piel = {
  readonly keyId: string;
  readonly publicaPem: string;
  readonly privadaPem: string;
};

export type ResultadoVerificacionPiel = {
  readonly valida: boolean;
  readonly errores: readonly string[];
  readonly contrastes: Readonly<Record<string, number>>;
  readonly sha256Piel: string;
  readonly cssSeguro?: string;
};

const CLAVES_PIEL_PERMITIDAS = new Set([
  "version",
  "id",
  "nombre",
  "autor",
  "paleta",
  "tipografia",
  "animacionesEnReposo",
  "cssExtra",
]);
const CLAVES_PALETA_PERMITIDAS = new Set([
  "fondo",
  "superficie",
  "texto",
  "textoSecundario",
  "borde",
  "acento",
  "textoSobreAcento",
]);
const CLAVES_TIPOGRAFIA_PERMITIDAS = new Set(["familiaSans", "familiaMono", "radioPx"]);
const RE_HEX_COLOR_ESTRICTO = /^#[0-9a-fA-F]{6}$/;
const RE_FAMILIA_FUENTE_SEGURA = /^[A-Za-z0-9 ,'"_-]{1,120}$/;
const RE_CSS_PELIGROSO_PIEL =
  /(?:\\|url\s*\(|image\s*\(|src\s*\(|image-set\s*\(|cross-fade\s*\(|@import\b|@font-face\b|@charset\b|@namespace\b|@keyframes\b|expression\s*\(|javascript\s*:|vbscript\s*:|data\s*:|https?:\/\/|\/\/|behavior\s*:|-moz-binding|animation(?:-iteration-count)?\s*:[^;{}]*\binfinite\b|\binfinite\b|repeatCount\s*=\s*["']?indefinite|<\s*\/?\s*(?:style|script)\b|<!--|-->)/i;

/** Lista blanca estricta de propiedades CSS no-color/layout permitidas en `cssExtra` (evita bypass WCAG, acento y animaciones). */
const PROPIEDADES_CSS_EXTRA_SEGURAS = new Set([
  "border-radius",
  "border-width",
  "border-style",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "gap",
  "row-gap",
  "column-gap",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-transform",
  "text-align",
  "max-width",
  "min-width",
  "box-sizing",
]);

function esFamiliaFuenteSegura(valor: unknown): boolean {
  if (typeof valor !== "string" || !RE_FAMILIA_FUENTE_SEGURA.test(valor) || RE_CSS_PELIGROSO_PIEL.test(valor)) {
    return false;
  }
  const partes = valor.split(",");
  for (const p of partes) {
    const t = p.trim();
    if (!t) return false;
    const nDobles = (t.match(/"/g) ?? []).length;
    const nSimples = (t.match(/'/g) ?? []).length;
    if (nDobles > 0 || nSimples > 0) {
      const okDoble = nDobles === 2 && nSimples === 0 && t.startsWith("\"") && t.endsWith("\"") && t.length >= 3;
      const okSimple = nSimples === 2 && nDobles === 0 && t.startsWith("'") && t.endsWith("'") && t.length >= 3;
      if (!okDoble && !okSimple) return false;
    }
  }
  return true;
}

function auditarCssExtraPiel(cssRaw: string): readonly string[] {
  const errores: string[] = [];
  if (cssRaw.length > 8_192) {
    return ["cssExtra excede 8 KiB"];
  }
  // Eliminar comentarios CSS primero (bloquea `animation/**/: spin 1s infinite;`) y rechazar comentarios sin cerrar
  const sinComentarios = cssRaw.replace(/\/\*[\s\S]*?\*\//g, " ");
  if (sinComentarios.includes("/*") || sinComentarios.includes("*/")) {
    return ["cssExtra contiene comentario CSS malformado"];
  }
  if (RE_CSS_PELIGROSO_PIEL.test(sinComentarios)) {
    return ["cssExtra contiene inyección CSS, escape Unicode, recurso externo o animación infinita prohibida"];
  }
  if (/@[a-z-]/i.test(sinComentarios)) {
    return ["cssExtra no permite reglas-at (@import/@keyframes/@media/etc.)"];
  }
  if (/\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklch|oklab|color|color-mix|light-dark)\s*\(/i.test(sinComentarios)) {
    return ["cssExtra no puede declarar funciones de color"];
  }
  // Parsear bloques `selector { prop: valor; }` y validar cada propiedad contra lista blanca no-color/layout
  const bloques = [...sinComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const residuo = sinComentarios.replace(/[^{}]+\{[^{}]*\}/g, "").trim();
  if (residuo.length > 0) {
    errores.push("cssExtra contiene sintaxis CSS fuera de bloques de reglas simples");
  }
  for (const m of bloques) {
    const cuerpo = m[2]!.trim();
    if (!cuerpo) continue;
    for (const decl of cuerpo.split(";")) {
      const d = decl.trim();
      if (!d) continue;
      const idx = d.indexOf(":");
      if (idx <= 0) {
        errores.push(`declaración CSS malformada en cssExtra: ${d.slice(0, 40)}`);
        continue;
      }
      const prop = d.slice(0, idx).trim().toLowerCase();
      const val = d.slice(idx + 1).trim();
      if (prop.startsWith("--")) {
        errores.push(`cssExtra no puede redeclarar variables CSS (${prop})`);
        continue;
      }
      if (!PROPIEDADES_CSS_EXTRA_SEGURAS.has(prop)) {
        errores.push(`propiedad CSS «${prop}» no permitida en cssExtra (solo layout/tipografía segura sin alterar color ni animaciones)`);
        continue;
      }
      if (!/^[A-Za-z0-9.% ,_-]{1,80}$/.test(val)) {
        errores.push(`valor CSS inseguro para «${prop}» en cssExtra`);
      }
    }
  }
  return errores;
}

/** Genera un par de llaves Ed25519 nativo (`node:crypto`) para firmar pieles comunitarias. */
export function generarParLlavesPiel(keyId: string): ParLlavesEd25519Piel {
  if (!ID_SEGURO_RE.test(keyId)) throw new Error(`keyId inválido: ${keyId}`);
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    keyId,
    publicaPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privadaPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

function payloadFirmaPiel(piel: DefinicionPielEsme, keyId: string, firmadaEn: string): Buffer {
  return Buffer.from(`esme-piel-ed25519-v1:${jsonCanonico({ piel, keyId, firmadaEn })}`, "utf8");
}

function validarEstructuraYEsteticaPiel(piel: DefinicionPielEsme): {
  readonly errores: readonly string[];
  readonly contrastes: Readonly<Record<string, number>>;
} {
  const errores: string[] = [];
  const contrastes: Record<string, number> = {};

  if (!piel || typeof piel !== "object" || Array.isArray(piel)) {
    return { errores: ["definición de piel ausente o no es un objeto"], contrastes };
  }
  try {
    auditarSinPrototipo(piel);
  } catch (err) {
    return { errores: [(err as Error).message], contrastes };
  }

  for (const k of Object.keys(piel)) {
    if (!CLAVES_PIEL_PERMITIDAS.has(k)) errores.push(`clave desconocida en piel: ${k}`);
  }
  if (piel.version !== 1) errores.push(`versión de piel no soportada: ${String(piel.version)}`);
  if (typeof piel.id !== "string" || !ID_SEGURO_RE.test(piel.id)) errores.push(`id de piel inválido: ${String(piel.id)}`);
  if (typeof piel.nombre !== "string" || !piel.nombre.trim() || /[\x00-\x1f\x7f<>]/.test(piel.nombre)) errores.push("nombre de piel inválido");
  if (typeof piel.autor !== "string" || !piel.autor.trim() || /[\x00-\x1f\x7f<>]/.test(piel.autor)) errores.push("autor de piel inválido");
  if (piel.animacionesEnReposo !== false) {
    errores.push("animacionesEnReposo debe ser estrictamente false (0 animaciones en reposo)");
  }

  if (!piel.paleta || typeof piel.paleta !== "object" || Array.isArray(piel.paleta)) {
    errores.push("falta paleta de colores");
  } else {
    for (const k of Object.keys(piel.paleta)) {
      if (!CLAVES_PALETA_PERMITIDAS.has(k)) {
        errores.push(`clave extra prohibida en paleta (disciplina de acento único): ${k}`);
      }
    }
    for (const k of CLAVES_PALETA_PERMITIDAS) {
      const val = (piel.paleta as Record<string, unknown>)[k];
      if (typeof val !== "string" || !RE_HEX_COLOR_ESTRICTO.test(val)) {
        errores.push(`color paleta.${k} debe ser #RRGGBB exacto (recibido: ${String(val)})`);
      }
    }
  }

  if (!piel.tipografia || typeof piel.tipografia !== "object" || Array.isArray(piel.tipografia)) {
    errores.push("falta tipografía");
  } else {
    for (const k of Object.keys(piel.tipografia)) {
      if (!CLAVES_TIPOGRAFIA_PERMITIDAS.has(k)) errores.push(`clave extra en tipografia: ${k}`);
    }
    if (!esFamiliaFuenteSegura(piel.tipografia.familiaSans)) {
      errores.push("tipografia.familiaSans contiene caracteres, comillas desbalanceadas o patrones CSS prohibidos");
    }
    if (!esFamiliaFuenteSegura(piel.tipografia.familiaMono)) {
      errores.push("tipografia.familiaMono contiene caracteres, comillas desbalanceadas o patrones CSS prohibidos");
    }
    if (!Number.isFinite(piel.tipografia.radioPx) || piel.tipografia.radioPx < 0 || piel.tipografia.radioPx > 24) {
      errores.push(`tipografia.radioPx fuera de rango seguro [0..24]: ${String(piel.tipografia.radioPx)}`);
    }
  }

  if (piel.cssExtra !== undefined) {
    if (typeof piel.cssExtra !== "string") {
      errores.push("cssExtra debe ser una cadena");
    } else {
      errores.push(...auditarCssExtraPiel(piel.cssExtra));
    }
  }

  if (errores.length === 0) {
    const p = piel.paleta;
    const pares: readonly { id: string; fg: string; bg: string; tipo: "texto" | "borde-ui"; min: number }[] = [
      { id: "texto/fondo", fg: p.texto, bg: p.fondo, tipo: "texto", min: 4.5 },
      { id: "texto/superficie", fg: p.texto, bg: p.superficie, tipo: "texto", min: 4.5 },
      { id: "textoSecundario/fondo", fg: p.textoSecundario, bg: p.fondo, tipo: "texto", min: 4.5 },
      { id: "textoSecundario/superficie", fg: p.textoSecundario, bg: p.superficie, tipo: "texto", min: 4.5 },
      { id: "textoSobreAcento/acento", fg: p.textoSobreAcento, bg: p.acento, tipo: "texto", min: 4.5 },
      { id: "borde/fondo", fg: p.borde, bg: p.fondo, tipo: "borde-ui", min: 3.0 },
      { id: "borde/superficie", fg: p.borde, bg: p.superficie, tipo: "borde-ui", min: 3.0 },
      { id: "acento/fondo", fg: p.acento, bg: p.fondo, tipo: "borde-ui", min: 3.0 },
      { id: "acento/superficie", fg: p.acento, bg: p.superficie, tipo: "borde-ui", min: 3.0 },
    ];
    for (const par of pares) {
      const ratio = calcularContrasteWCAG(par.fg, par.bg);
      contrastes[par.id] = Number(ratio.toFixed(3));
      if (ratio < par.min) {
        errores.push(`contraste WCAG AA+ insuficiente en ${par.id}: ${ratio.toFixed(2)}:1 < ${par.min}:1`);
      }
    }

    // Validación cruzada con `verificarDominio("diseno", ...)`
    const vDis = verificarDominio("diseno", {
      paresContraste: pares.map((par) => ({
        etiqueta: par.id,
        primerPlano: par.fg,
        fondo: par.bg,
        tipo: par.tipo,
      })),
      css: piel.cssExtra ?? "",
      coloresAcento: [p.acento],
      maxAcentos: 1,
    });
    if (vDis.estado !== "aprobado") {
      errores.push(vDis.resumenClaro);
    }
  }

  return { errores, contrastes };
}

/** Firma una piel comunitaria con Ed25519 (solo si pasa primero todas las reglas WCAG AA+ y anti-XSS CSS). */
export function firmarPielEd25519(
  piel: DefinicionPielEsme,
  parLlaves: ParLlavesEd25519Piel,
  opciones: { readonly ahoraIso?: () => string } = {},
): PielFirmadaEd25519 {
  const { errores } = validarEstructuraYEsteticaPiel(piel);
  if (errores.length > 0) {
    throw new Error(`no se puede firmar piel inválida: ${errores.join("; ")}`);
  }
  const firmadaEn = (opciones.ahoraIso ?? (() => new Date().toISOString()))();
  const payload = payloadFirmaPiel(piel, parLlaves.keyId, firmadaEn);
  const firma = cryptoSign(null, payload, parLlaves.privadaPem).toString("base64");
  return {
    piel,
    keyId: parLlaves.keyId,
    algoritmo: "ed25519",
    firmaBase64: firma,
    sha256Piel: sha256(jsonCanonico(piel)),
    firmadaEn,
  };
}

/** Compila una piel ya verificada en variables CSS puras sin red externa ni scripts. */
export function compilarCssSeguroPiel(piel: DefinicionPielEsme): string {
  const { errores } = validarEstructuraYEsteticaPiel(piel);
  if (errores.length > 0) {
    throw new Error(`piel rechazada al compilar CSS: ${errores.join("; ")}`);
  }
  const p = piel.paleta;
  const t = piel.tipografia;
  return [
    `:root[data-esme-piel="${piel.id}"] {`,
    `  --esme-fondo: ${p.fondo};`,
    `  --esme-superficie: ${p.superficie};`,
    `  --esme-texto: ${p.texto};`,
    `  --esme-texto-secundario: ${p.textoSecundario};`,
    `  --esme-borde: ${p.borde};`,
    `  --esme-acento: ${p.acento};`,
    `  --esme-texto-sobre-acento: ${p.textoSobreAcento};`,
    `  --esme-fuente-sans: ${t.familiaSans};`,
    `  --esme-fuente-mono: ${t.familiaMono};`,
    `  --esme-radio: ${t.radioPx}px;`,
    `}`,
    ...(piel.cssExtra?.trim() ? [piel.cssExtra.trim()] : []),
    "",
  ].join("\n");
}

/**
 * Verifica una piel firmada Ed25519 (llave confiable no revocada, firma criptográfica, hash SHA-256,
 * contraste matemático WCAG AA+, disciplina de acento único, 0 animaciones en reposo y 0 inyección CSS).
 */
export function verificarPielEd25519(
  pielFirmada: PielFirmadaEd25519,
  opciones: {
    readonly llavesConfiables: Readonly<Record<string, string>>;
    readonly llavesRevocadas?: ReadonlySet<string> | readonly string[];
  },
): ResultadoVerificacionPiel {
  const errores: string[] = [];
  const revocadas = opciones.llavesRevocadas instanceof Set
    ? opciones.llavesRevocadas
    : new Set(opciones.llavesRevocadas ?? []);

  if (!pielFirmada || typeof pielFirmada !== "object" || Array.isArray(pielFirmada)) {
    return { valida: false, errores: ["pielFirmada ausente o no es un objeto"], contrastes: {}, sha256Piel: "" };
  }
  try {
    auditarSinPrototipo(pielFirmada);
  } catch (err) {
    return { valida: false, errores: [(err as Error).message], contrastes: {}, sha256Piel: "" };
  }
  if (!pielFirmada.piel || typeof pielFirmada.piel !== "object" || Array.isArray(pielFirmada.piel)) {
    return { valida: false, errores: ["pielFirmada.piel ausente o no es un objeto"], contrastes: {}, sha256Piel: "" };
  }

  const shaReal = sha256(jsonCanonico(pielFirmada.piel));
  if (pielFirmada.algoritmo !== "ed25519") {
    errores.push(`algoritmo no soportado: ${String(pielFirmada.algoritmo)}`);
  }
  if (shaReal !== pielFirmada.sha256Piel) {
    errores.push("sha256Piel no coincide con el contenido de la piel");
  }
  if (typeof pielFirmada.keyId !== "string" || !pielFirmada.keyId) {
    errores.push("keyId ausente o inválido");
  } else {
    if (revocadas.has(pielFirmada.keyId)) {
      errores.push(`la llave «${pielFirmada.keyId}» está revocada`);
    }
    const pem = Object.prototype.hasOwnProperty.call(opciones.llavesConfiables, pielFirmada.keyId)
      ? opciones.llavesConfiables[pielFirmada.keyId]
      : undefined;
    if (!pem) {
      errores.push(`llave desconocida o no confiable: ${pielFirmada.keyId}`);
    } else {
      try {
        const payload = payloadFirmaPiel(pielFirmada.piel, pielFirmada.keyId, pielFirmada.firmadaEn);
        const sigBuf = Buffer.from(pielFirmada.firmaBase64 ?? "", "base64");
        const okFirma = cryptoVerify(null, payload, pem, sigBuf);
        if (!okFirma) errores.push("firma Ed25519 inválida");
      } catch (err) {
        errores.push(`error al verificar firma Ed25519: ${(err as Error).message}`);
      }
    }
  }

  const estetica = validarEstructuraYEsteticaPiel(pielFirmada.piel);
  errores.push(...estetica.errores);

  const valida = errores.length === 0;
  return {
    valida,
    errores,
    contrastes: estetica.contrastes,
    sha256Piel: shaReal,
    ...(valida ? { cssSeguro: compilarCssSeguroPiel(pielFirmada.piel) } : {}),
  };
}
