// Catálogo cerrado y seguro de Interfaz Generativa A2UI para Esme.
// Resuelve el hallazgo de seguridad de `docs/notas/esme-mapa-ampliado-25-nov.md`:
// - Esquema TypeBox estrictamente cerrado (`additionalProperties: false`) con únicamente 7 componentes permitidos.
// - Rechaza cualquier componente desconocido o campo extra.
// - Bloquea URLs externas y esquemas peligrosos (`http:`, `https:`, `javascript:`, `data:`, `vbscript:`, `file:`, etc.),
//   inyecciones XSS/HTML y traversal de rutas en cualquier campo.
// - Restringe las acciones exclusivamente a 5 decisiones tipadas de Esme (`aplicar`, `descartar`, `reforzar`, `otra`, `inspeccionar-archivo`).
import { createHash } from "node:crypto";
import Type, { type Static, type TSchema } from "typebox";
import { Compile } from "typebox/compile";
import type { ReciboDirigir } from "../dirigir/recibo.js";

export const VERSION_CATALOGO_A2UI = 1;

export const COMPONENTES_A2UI = [
  "FichaVeredicto",
  "LineaTiempoMultiIA",
  "ComparadorCasas",
  "MapaRoturasDiff",
  "SaludNodoRemoto",
  "RecuerdoConProcedencia",
  "BotonDecisionRecibo",
] as const;
export type TipoComponenteA2UI = (typeof COMPONENTES_A2UI)[number];

export const ACCIONES_A2UI = [
  "aplicar",
  "descartar",
  "reforzar",
  "otra",
  "inspeccionar-archivo",
] as const;
export type TipoAccionA2UI = (typeof ACCIONES_A2UI)[number];

const Ce = <T extends Record<string, TSchema>>(p: T) => Type.Object(p, { additionalProperties: false });
const S = (o: { minLength?: number; maxLength?: number } = {}) => Type.String({ maxLength: 1000, ...o });
const Id = () => Type.String({ minLength: 1, maxLength: 128 });
const N = (o: { minimum?: number; maximum?: number } = {}) => Type.Number(o);
const I = (o: { minimum?: number; maximum?: number } = {}) => Type.Integer(o);
const B = () => Type.Boolean();
const L = <T extends string>(v: T) => Type.Literal(v);
const A = <T extends TSchema>(t: T, maxItems = 128) => Type.Array(t, { maxItems });
const Nul = <T extends TSchema>(t: T) => Type.Union([t, Type.Null()]);
const Opt = <T extends TSchema>(t: T) => Type.Optional(t);

// ---- Acciones estrictamente tipadas ---------------------------------------------------------------------------------

export const EsquemaAccionInspeccionarArchivo = Ce({
  tipo: L("inspeccionar-archivo"),
  ruta: Type.String({ minLength: 1, maxLength: 512 }),
  linea: Opt(I({ minimum: 1 })),
});

export const EsquemaAccionDecisionRecibo = Type.Union([
  Ce({ tipo: L("aplicar"), reciboId: Id() }),
  Ce({ tipo: L("descartar"), reciboId: Id() }),
  Ce({ tipo: L("reforzar"), reciboId: Id() }),
  Ce({ tipo: L("otra"), reciboId: Id() }),
]);

export const EsquemaAccionA2UI = Type.Union([
  EsquemaAccionDecisionRecibo,
  EsquemaAccionInspeccionarArchivo,
]);

export type AccionInspeccionarArchivo = Static<typeof EsquemaAccionInspeccionarArchivo>;
export type AccionA2UI = Static<typeof EsquemaAccionA2UI>;

// ---- Los 7 componentes cerrados del catálogo ------------------------------------------------------------------------

export const EsquemaFichaVeredicto = Ce({
  tipo: L("FichaVeredicto"),
  id: Id(),
  nivel: Type.Union([L("comprobado-con-fuerza"), L("comprobado-verde-flojo"), L("no-paso")]),
  titulo: S({ minLength: 1, maxLength: 200 }),
  margen: Type.Union([L("con-margen"), L("sin-margen"), L("no-aplica")]),
  resumen: A(S({ minLength: 1, maxLength: 500 }), 16),
  razones: A(Ce({
    criterio: Type.Union([L("a"), L("b"), L("c"), L("d")]),
    cumple: Nul(B()),
    texto: S({ minLength: 1, maxLength: 500 }),
  }), 8),
  costePagadoUSD: Nul(N({ minimum: 0 })),
  duracionMs: I({ minimum: 0 }),
});

export const EsquemaLineaTiempoMultiIA = Ce({
  tipo: L("LineaTiempoMultiIA"),
  id: Id(),
  titulo: S({ minLength: 1, maxLength: 200 }),
  pasos: A(Ce({
    n: I({ minimum: 1 }),
    rol: Type.Union([L("encargo"), L("arreglo"), L("refuerzo"), L("respuesta-al-lector"), L("lector")]),
    modelo: S({ minLength: 1, maxLength: 160 }),
    casa: S({ minLength: 1, maxLength: 64 }),
    duracionMs: I({ minimum: 0 }),
    costePagadoUSD: Nul(N({ minimum: 0 })),
    estado: Type.Union([L("ok"), L("rechazado"), L("error"), L("cancelado"), L("sin-respuesta-util")]),
    nota: Opt(S({ maxLength: 500 })),
  }), 64),
});

export const EsquemaComparadorCasas = Ce({
  tipo: L("ComparadorCasas"),
  id: Id(),
  titulo: S({ minLength: 1, maxLength: 200 }),
  elegida: Nul(S({ minLength: 1, maxLength: 160 })),
  motivoEleccion: S({ minLength: 1, maxLength: 500 }),
  mismaCasaLector: Nul(B()),
  casas: A(Ce({
    casa: S({ minLength: 1, maxLength: 64 }),
    modelos: A(S({ minLength: 1, maxLength: 160 }), 32),
    intentos: I({ minimum: 0 }),
    duracionMs: I({ minimum: 0 }),
    costePagadoUSD: Nul(N({ minimum: 0 })),
    descartadaPor: Opt(S({ maxLength: 500 })),
  }), 32),
});

export const EsquemaMapaRoturasDiff = Ce({
  tipo: L("MapaRoturasDiff"),
  id: Id(),
  titulo: S({ minLength: 1, maxLength: 200 }),
  liston: N({ minimum: 0, maximum: 1 }),
  archivos: A(Ce({
    ruta: Type.String({ minLength: 1, maxLength: 512 }),
    tipoCambio: Type.Union([L("anadido"), L("modificado"), L("borrado"), L("sin-cambio")]),
    anadidas: I({ minimum: 0 }),
    quitadas: I({ minimum: 0 }),
    atrapadas: Nul(I({ minimum: 0 })),
    juzgadas: Nul(I({ minimum: 0 })),
    porcentaje: Nul(N({ minimum: 0, maximum: 1 })),
    cotaBaja: Nul(N({ minimum: 0, maximum: 1 })),
    accionInspeccion: Opt(EsquemaAccionInspeccionarArchivo),
  }), 128),
  roturasVivas: A(Ce({
    id: Id(),
    archivo: Type.String({ minLength: 1, maxLength: 512 }),
    linea: I({ minimum: 1 }),
    operador: S({ minLength: 1, maxLength: 120 }),
    accionInspeccion: Opt(EsquemaAccionInspeccionarArchivo),
  }), 128),
});

export const EsquemaSaludNodoRemoto = Ce({
  tipo: L("SaludNodoRemoto"),
  id: Id(),
  nodoId: Id(),
  etiqueta: S({ minLength: 1, maxLength: 120 }),
  estado: Type.Union([L("saludable"), L("degradado"), L("caido"), L("desconocido")]),
  latenciaMs: Nul(N({ minimum: 0 })),
  ultimoLatido: S({ minLength: 1, maxLength: 64 }),
  aislamiento: S({ minLength: 1, maxLength: 120 }),
  tareasActivas: I({ minimum: 0 }),
});

export const EsquemaRecuerdoConProcedencia = Ce({
  tipo: L("RecuerdoConProcedencia"),
  id: Id(),
  recuerdoId: Id(),
  resumen: S({ minLength: 1, maxLength: 600 }),
  fuente: S({ minLength: 1, maxLength: 200 }),
  fecha: S({ minLength: 1, maxLength: 64 }),
  confianza: N({ minimum: 0, maximum: 1 }),
  archivoRelativo: Opt(Type.String({ minLength: 1, maxLength: 512 })),
  accionInspeccion: Opt(EsquemaAccionInspeccionarArchivo),
});

export const EsquemaBotonDecisionRecibo = Ce({
  tipo: L("BotonDecisionRecibo"),
  id: Id(),
  etiqueta: S({ minLength: 1, maxLength: 120 }),
  detalle: S({ minLength: 1, maxLength: 400 }),
  disponible: B(),
  accion: EsquemaAccionA2UI,
});

export const EsquemaComponenteA2UI = Type.Union([
  EsquemaFichaVeredicto,
  EsquemaLineaTiempoMultiIA,
  EsquemaComparadorCasas,
  EsquemaMapaRoturasDiff,
  EsquemaSaludNodoRemoto,
  EsquemaRecuerdoConProcedencia,
  EsquemaBotonDecisionRecibo,
]);

export const EsquemaSuperficieA2UI = Ce({
  version: Type.Literal(VERSION_CATALOGO_A2UI),
  id: Id(),
  titulo: S({ minLength: 1, maxLength: 200 }),
  origen: Ce({
    tipo: Type.Union([L("recibo"), L("ensayo"), L("nodo"), L("memoria"), L("sistema")]),
    referenciaId: Id(),
  }),
  componentes: Type.Array(EsquemaComponenteA2UI, { minItems: 1, maxItems: 64 }),
});

export type FichaVeredicto = Static<typeof EsquemaFichaVeredicto>;
export type LineaTiempoMultiIA = Static<typeof EsquemaLineaTiempoMultiIA>;
export type ComparadorCasas = Static<typeof EsquemaComparadorCasas>;
export type MapaRoturasDiff = Static<typeof EsquemaMapaRoturasDiff>;
export type SaludNodoRemoto = Static<typeof EsquemaSaludNodoRemoto>;
export type RecuerdoConProcedencia = Static<typeof EsquemaRecuerdoConProcedencia>;
export type BotonDecisionRecibo = Static<typeof EsquemaBotonDecisionRecibo>;
export type ComponenteA2UI = Static<typeof EsquemaComponenteA2UI>;
export type SuperficieA2UI = Static<typeof EsquemaSuperficieA2UI>;

const validadorSuperficie = Compile(EsquemaSuperficieA2UI);

// ---- Reglas de seguridad semántica (anti-URL externa, anti-XSS, anti-traversal, anti-prototype-pollution) -----------

const CLAVES_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const PATRON_CARACTER_CONTROL = /[\u0000-\u001f\u007f]/;
const RECIBO_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;

// Bloquea cualquier URL con autoridad (`esquema://`, incluyendo personalizados como `ssh://`, `custom+app://`),
// esquemas sin autoridad peligrosos o externos (`http:`, `https:`, `javascript:`, `data:`, `mailto:`, `tel:`, etc.),
// URLs relativas de protocolo con o sin punto (`//localhost/admin`, `//[::1]/x`, `//127.0.0.1`, `//evil.com/x`),
// cualquier etiqueta HTML (`<frame>`, `<dialog>`, `<script>`, `<div>`, `<!--`, `<?`, etc.) y eventos inline `on*=`.
const PATRON_ESQUEMA_CON_AUTORIDAD = /[a-z][a-z0-9+.-]*\s*:\/\//i;
const PATRON_ESQUEMA_BLOQUEADO = /(?:^|[^a-z0-9])(?:https?|javascript|data|vbscript|file|ftp|wss?|blob|mailto|tel|sms|about|chrome|edge|view-source)\s*:/i;
const PATRON_URL_RELATIVA_PROTOCOLO = /(?:^|[\s([{"'<=,;:])\/\/(?:[a-z0-9._-]+|\[[0-9a-f:.]+\])/i;
const PATRON_ETIQUETA_HTML = /<(?:\/[ \t]*[a-z]|[a-z])[a-z0-9:-]*(?=[\s/>]|$)|<[!?]/i;
const PATRON_EVENTO_INLINE = /\bon[a-z]{2,}\s*=/i;

function decodificarEntidadesBasicas(texto: string): string {
  return texto
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&colon;/gi, ":")
    .replace(/&sol;/gi, "/")
    .replace(/&tab;/gi, "\t")
    .replace(/&newline;/gi, "\n");
}

/** Comprueba si una cadena contiene URL externa, esquema peligroso o vector XSS. */
export function detectarContenidoInseguroA2UI(texto: string): string | null {
  if (texto.includes("\0")) return "contiene byte nulo";
  const sinControl = texto.replace(/[\u0000-\u001f\u007f]+/g, "");
  const decodificado = decodificarEntidadesBasicas(sinControl).replace(/[\u0000-\u001f\u007f]+/g, "");
  for (const variante of [sinControl, decodificado]) {
    if (PATRON_ESQUEMA_CON_AUTORIDAD.test(variante) || PATRON_ESQUEMA_BLOQUEADO.test(variante)) {
      return "contiene URL o esquema bloqueado (http/https/javascript/data/mailto/etc.)";
    }
    if (PATRON_URL_RELATIVA_PROTOCOLO.test(variante)) return "contiene URL relativa de protocolo (//...)";
    if (PATRON_ETIQUETA_HTML.test(variante)) return "contiene etiqueta HTML/XSS bloqueada";
    if (PATRON_EVENTO_INLINE.test(variante)) return "contiene manejador de eventos inline bloqueado";
  }
  return null;
}

/** Comprueba que una ruta de archivo inspeccionable sea relativa, limpia, sin caracteres de control y sin traversal. */
export function esRutaRelativaSeguraA2UI(ruta: string): boolean {
  if (!ruta || ruta.length > 512) return false;
  if (PATRON_CARACTER_CONTROL.test(ruta) || ruta.includes("\\")) return false;
  if (ruta.startsWith("/") || /^[A-Za-z]:/.test(ruta)) return false;
  if (detectarContenidoInseguroA2UI(ruta) !== null) return false;
  const segmentos = ruta.split("/");
  for (const seg of segmentos) {
    if (seg === "" || seg === "." || seg === "..") return false;
  }
  return true;
}

function auditarArbolSeguro(valor: unknown, ruta: string, errores: string[], profundidad = 0): void {
  if (profundidad > 24) {
    errores.push(`${ruta}: profundidad excesiva`);
    return;
  }
  if (typeof valor === "string") {
    const problema = detectarContenidoInseguroA2UI(valor);
    if (problema) errores.push(`${ruta}: ${problema}`);
    return;
  }
  if (valor === null || typeof valor !== "object") return;
  if (Array.isArray(valor)) {
    for (let i = 0; i < valor.length; i++) {
      auditarArbolSeguro(valor[i], `${ruta}[${i}]`, errores, profundidad + 1);
    }
    return;
  }
  const obj = valor as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (CLAVES_PROHIBIDAS.has(k)) {
      errores.push(`${ruta}.${k}: clave prohibida (prototype pollution)`);
      continue;
    }
    auditarArbolSeguro(obj[k], `${ruta}.${k}`, errores, profundidad + 1);
  }
}

function auditarRutasEnSuperficie(superficie: SuperficieA2UI, errores: string[]): void {
  if (PATRON_CARACTER_CONTROL.test(superficie.id)) errores.push("/id: contiene caracteres de control");
  if (PATRON_CARACTER_CONTROL.test(superficie.origen.referenciaId)) errores.push("/origen/referenciaId: contiene caracteres de control");
  const ids = new Set<string>();
  for (let i = 0; i < superficie.componentes.length; i++) {
    const c = superficie.componentes[i]!;
    const base = `/componentes/${i}`;
    if (PATRON_CARACTER_CONTROL.test(c.id)) errores.push(`${base}/id: contiene caracteres de control`);
    if (ids.has(c.id)) errores.push(`${base}.id: id de componente duplicado (${c.id})`);
    ids.add(c.id);

    if (c.tipo === "MapaRoturasDiff") {
      for (let j = 0; j < c.archivos.length; j++) {
        const a = c.archivos[j]!;
        if (!esRutaRelativaSeguraA2UI(a.ruta)) errores.push(`${base}/archivos/${j}/ruta: ruta insegura o traversal`);
        if (a.accionInspeccion && !esRutaRelativaSeguraA2UI(a.accionInspeccion.ruta)) {
          errores.push(`${base}/archivos/${j}/accionInspeccion/ruta: ruta insegura o traversal`);
        }
      }
      for (let j = 0; j < c.roturasVivas.length; j++) {
        const r = c.roturasVivas[j]!;
        if (!esRutaRelativaSeguraA2UI(r.archivo)) errores.push(`${base}/roturasVivas/${j}/archivo: ruta insegura o traversal`);
        if (r.accionInspeccion && !esRutaRelativaSeguraA2UI(r.accionInspeccion.ruta)) {
          errores.push(`${base}/roturasVivas/${j}/accionInspeccion/ruta: ruta insegura o traversal`);
        }
      }
    } else if (c.tipo === "RecuerdoConProcedencia") {
      if (c.archivoRelativo !== undefined && !esRutaRelativaSeguraA2UI(c.archivoRelativo)) {
        errores.push(`${base}/archivoRelativo: ruta insegura o traversal`);
      }
      if (c.accionInspeccion && !esRutaRelativaSeguraA2UI(c.accionInspeccion.ruta)) {
        errores.push(`${base}/accionInspeccion/ruta: ruta insegura o traversal`);
      }
    } else if (c.tipo === "BotonDecisionRecibo") {
      if (c.accion.tipo === "inspeccionar-archivo") {
        if (!esRutaRelativaSeguraA2UI(c.accion.ruta)) {
          errores.push(`${base}/accion/ruta: ruta insegura o traversal`);
        }
      } else if (PATRON_CARACTER_CONTROL.test(c.accion.reciboId) || !RECIBO_ID_SEGURO.test(c.accion.reciboId)) {
        errores.push(`${base}/accion/reciboId: identificador inseguro o con caracteres de control`);
      }
    }
  }
}

export type ResultadoValidacionA2UI =
  | { readonly ok: true; readonly superficie: SuperficieA2UI; readonly errores: readonly [] }
  | { readonly ok: false; readonly errores: readonly string[] };

/**
 * Valida una especificación A2UI contra el catálogo cerrado de Esme:
 * 1) Estructura y tipos cerrados TypeBox (sin componentes ni campos desconocidos).
 * 2) Ausencia de claves de prototype pollution, URLs externas/peligrosas y vectores XSS.
 * 3) Rutas relativas seguras en acciones `inspeccionar-archivo` y referencias de archivo.
 */
export function validarSuperficieA2UI(entrada: unknown): ResultadoValidacionA2UI {
  const erroresSeguridad: string[] = [];
  auditarArbolSeguro(entrada, "$", erroresSeguridad);
  if (erroresSeguridad.length > 0) {
    return { ok: false, errores: erroresSeguridad.slice(0, 16) };
  }

  if (!validadorSuperficie.Check(entrada)) {
    const erroresEsquema = [...validadorSuperficie.Errors(entrada)]
      .slice(0, 12)
      .map((e) => `${e.instancePath || "/"}: ${e.message}`);
    return { ok: false, errores: erroresEsquema };
  }

  const superficie = entrada as SuperficieA2UI;
  const erroresRutas: string[] = [];
  auditarRutasEnSuperficie(superficie, erroresRutas);
  if (erroresRutas.length > 0) {
    return { ok: false, errores: erroresRutas.slice(0, 16) };
  }

  return { ok: true, superficie, errores: [] };
}

// ---- Generador determinista `reciboASuperficieA2UI(recibo)` ---------------------------------------------------------

function esSinDato(x: unknown): x is { readonly sinDato: true; readonly motivo: string } {
  return typeof x === "object" && x !== null && "sinDato" in x && (x as { sinDato?: unknown }).sinDato === true;
}

function numeroNoNegativoONull(x: unknown): number | null {
  if (x === null || x === undefined || esSinDato(x)) return null;
  return typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null;
}

function enteroNoNegativo(x: unknown, respaldo = 0): number {
  return typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.trunc(x)) : respaldo;
}

function acotarUnidad(x: unknown, respaldo = 0.8): number {
  return typeof x === "number" && Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : respaldo;
}

function sanitizarTextoSeguro(texto: string, limite: number, respaldo = "sin detalle"): string {
  // Normalizar TODOS los caracteres de control (incluidos \t, \n, \r) a espacio para impedir ofuscación tipo `o\tnclick=`.
  let limpio = texto
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[a-z][a-z0-9+.-]*\s*:\/\/[^\s)\]}"']*/gi, "[url-bloqueada]")
    .replace(/(^|[^a-z0-9])(?:https?|javascript|data|vbscript|file|ftp|wss?|blob|mailto|tel|sms|about|chrome|edge|view-source)\s*:[^\s)\]}"']*/gi, "$1[url-bloqueada]")
    .replace(/(^|[\s([{"'<=,;:])\/\/(?:[a-z0-9._-]+|\[[0-9a-f:.]+\])[^\s)\]}"']*/gi, "$1[url-bloqueada]")
    .replace(/<(?:(?:\/[ \t]*[a-z]|[a-z])[a-z0-9:-]*(?:[\s/>][^>]*)?|[!?][^>]*)>?/gi, "[html-bloqueado]")
    .replace(/\bon[a-z]{2,}\s*=/gi, "[evento-bloqueado] ")
    .replace(/\s+/g, " ")
    .trim();

  // Respaldo garantizado: si aún sobrevive algún patrón codificado con entidades, eliminar los metacaracteres detonantes.
  if (detectarContenidoInseguroA2UI(limpio) !== null) {
    limpio = limpio
      .replace(/[\u0000-\u001f\u007f]+/g, " ")
      .replace(/&#?[a-z0-9]+;?/gi, " ")
      .replace(/\/{2,}/g, "/ ")
      .replace(/[<>:=]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  if (!limpio) limpio = respaldo;
  return limpio.length > limite ? `${limpio.slice(0, Math.max(1, limite - 1))}…` : limpio;
}

function construirIdComponente(prefijo: string, base: string): string {
  const completo = `${prefijo}-${base}`;
  if (completo.length <= 128) return completo;
  const sufijo = createHash("sha256").update(completo).digest("hex").slice(0, 12);
  const maxBase = Math.max(1, 128 - prefijo.length - sufijo.length - 2);
  return `${prefijo}-${base.slice(0, maxBase)}-${sufijo}`;
}

function normalizarRutaRelativa(ruta: string): string | null {
  const limpia = ruta.replace(/^\.\//, "");
  return esRutaRelativaSeguraA2UI(limpia) ? limpia : null;
}

/**
 * Transforma un `ReciboDirigir` en su especificación visual interactiva A2UI validada
 * usando exclusivamente los componentes cerrados y acciones tipadas del catálogo de Esme.
 */
export function reciboASuperficieA2UI(recibo: ReciboDirigir): SuperficieA2UI {
  const idReciboCrudo = sanitizarTextoSeguro(recibo.id, 128, "recibo-sin-id")
    .replace(/[^A-Za-z0-9._:@/-]+/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "");
  const idRecibo = (idReciboCrudo || "recibo-sin-id").slice(0, 128);
  const componentes: ComponenteA2UI[] = [];

  // 1. FichaVeredicto
  const resumenSeguro = recibo.resumenEnLlano
    .slice(0, 16)
    .map((linea) => sanitizarTextoSeguro(linea, 500, "Sin resumen"));

  const ficha: FichaVeredicto = {
    tipo: "FichaVeredicto",
    id: construirIdComponente("veredicto", idRecibo),
    nivel: recibo.veredicto.nivel,
    titulo: sanitizarTextoSeguro(recibo.veredicto.titulo, 200, "Veredicto"),
    margen: recibo.veredicto.margen,
    resumen: resumenSeguro.length > 0 ? resumenSeguro : [sanitizarTextoSeguro(recibo.objetivo.texto, 500, "Tarea")],
    razones: recibo.veredicto.razones.slice(0, 8).map((r) => ({
      criterio: r.criterio,
      cumple: r.cumple,
      texto: sanitizarTextoSeguro(r.texto, 500, "Sin texto"),
    })),
    costePagadoUSD: numeroNoNegativoONull(recibo.totales.costePagadoUSD),
    duracionMs: enteroNoNegativo(recibo.totales.duracionMs),
  };
  componentes.push(ficha);

  // 2. LineaTiempoMultiIA
  const lineaTiempo: LineaTiempoMultiIA = {
    tipo: "LineaTiempoMultiIA",
    id: construirIdComponente("linea-tiempo", idRecibo),
    titulo: "Línea de tiempo multi-IA",
    pasos: recibo.intentos.slice(0, 64).map((it) => ({
      n: Math.max(1, enteroNoNegativo(it.n, 1)),
      rol: it.tipo,
      modelo: sanitizarTextoSeguro(it.modelo, 160, "modelo"),
      casa: sanitizarTextoSeguro(it.casa, 64, "otra"),
      duracionMs: enteroNoNegativo(it.duracionMs),
      costePagadoUSD: numeroNoNegativoONull(it.costePagadoUSD),
      estado: it.acabo,
      ...(it.motivo || it.resumen
        ? { nota: sanitizarTextoSeguro(it.motivo ?? it.resumen ?? "", 500) }
        : {}),
    })),
  };
  componentes.push(lineaTiempo);

  // 3. ComparadorCasas
  type AcumCasa = {
    modelos: Set<string>;
    intentos: number;
    duracionMs: number;
    coste: number;
    hayCoste: boolean;
    descartadaPor?: string;
  };
  const porCasa = new Map<string, AcumCasa>();
  const asegurarCasa = (casa: string): AcumCasa => {
    let a = porCasa.get(casa);
    if (!a) {
      a = { modelos: new Set<string>(), intentos: 0, duracionMs: 0, coste: 0, hayCoste: false };
      porCasa.set(casa, a);
    }
    return a;
  };
  for (const it of recibo.intentos) {
    const casa = sanitizarTextoSeguro(it.casa, 64, "otra");
    const acum = asegurarCasa(casa);
    acum.modelos.add(sanitizarTextoSeguro(it.modelo, 160, "modelo"));
    acum.intentos++;
    acum.duracionMs += enteroNoNegativo(it.duracionMs);
    const c = numeroNoNegativoONull(it.costePagadoUSD);
    if (c !== null) {
      acum.coste += c;
      acum.hayCoste = true;
    }
  }
  for (const desc of recibo.reparto.descartadas) {
    const casa = sanitizarTextoSeguro(desc.id.split("/")[0] || desc.id, 64, "descartada");
    const acum = asegurarCasa(casa);
    acum.modelos.add(sanitizarTextoSeguro(desc.id, 160, "modelo"));
    if (!acum.descartadaPor) {
      acum.descartadaPor = sanitizarTextoSeguro(desc.porque, 500);
    }
  }

  const comparador: ComparadorCasas = {
    tipo: "ComparadorCasas",
    id: construirIdComponente("comparador-casas", idRecibo),
    titulo: "Comparador de casas y reparto",
    elegida: recibo.reparto.elegida ? sanitizarTextoSeguro(recibo.reparto.elegida, 160) : null,
    motivoEleccion: sanitizarTextoSeguro(recibo.reparto.motivo, 500, "Sin motivo"),
    mismaCasaLector: recibo.lector.mismaCasa,
    casas: [...porCasa.entries()].slice(0, 32).map(([casa, a]) => ({
      casa,
      modelos: [...a.modelos].sort().slice(0, 32),
      intentos: a.intentos,
      duracionMs: a.duracionMs,
      costePagadoUSD: a.hayCoste ? a.coste : null,
      ...(a.descartadaPor ? { descartadaPor: a.descartadaPor } : {}),
    })),
  };
  componentes.push(comparador);

  // 4. MapaRoturasDiff
  const fuerza = esSinDato(recibo.comprobacion.fuerza) ? null : recibo.comprobacion.fuerza;
  const liston = fuerza ? acotarUnidad(fuerza.liston) : acotarUnidad(recibo.objetivo.liston);
  const fuerzaPorArchivo = new Map<string, { atrapadas: number; juzgadas: number; porcentaje: number | null; cotaBaja: number }>();
  if (fuerza) {
    const lista = !esSinDato(fuerza.fueraDeMuestra)
      ? fuerza.fueraDeMuestra.despues.archivos
      : fuerza.despues.ajustada;
    for (const fa of lista) {
      const rutaSegura = normalizarRutaRelativa(fa.archivo);
      if (!rutaSegura) continue;
      fuerzaPorArchivo.set(rutaSegura, {
        atrapadas: enteroNoNegativo(fa.atrapadas),
        juzgadas: enteroNoNegativo(fa.juzgadas),
        porcentaje: fa.porcentaje === null ? null : acotarUnidad(fa.porcentaje, 0),
        cotaBaja: acotarUnidad(fa.intervalo.bajo, 0),
      });
    }
  }

  const mapaArchivos = new Map<string, MapaRoturasDiff["archivos"][number]>();
  for (const ch of recibo.cambio.archivos) {
    const ruta = normalizarRutaRelativa(ch.ruta);
    if (!ruta) continue;
    const med = fuerzaPorArchivo.get(ruta);
    mapaArchivos.set(ruta, {
      ruta,
      tipoCambio: ch.tipo,
      anadidas: enteroNoNegativo(ch.anadidas),
      quitadas: enteroNoNegativo(ch.quitadas),
      atrapadas: med?.atrapadas ?? null,
      juzgadas: med?.juzgadas ?? null,
      porcentaje: med?.porcentaje ?? null,
      cotaBaja: med?.cotaBaja ?? null,
      ...(ch.tipo !== "borrado"
        ? { accionInspeccion: { tipo: "inspeccionar-archivo" as const, ruta } }
        : {}),
    });
  }
  for (const [ruta, med] of fuerzaPorArchivo.entries()) {
    if (mapaArchivos.has(ruta)) continue;
    mapaArchivos.set(ruta, {
      ruta,
      tipoCambio: "sin-cambio",
      anadidas: 0,
      quitadas: 0,
      atrapadas: med.atrapadas,
      juzgadas: med.juzgadas,
      porcentaje: med.porcentaje,
      cotaBaja: med.cotaBaja,
      accionInspeccion: { tipo: "inspeccionar-archivo", ruta },
    });
  }

  const roturasVivasFuente = fuerza
    ? [...fuerza.vivas, ...(!esSinDato(fuerza.fueraDeMuestra) ? fuerza.fueraDeMuestra.vivas : [])]
    : [];
  const roturasVivas: MapaRoturasDiff["roturasVivas"][number][] = [];
  const idsRotura = new Set<string>();
  for (const rv of roturasVivasFuente) {
    if (roturasVivas.length >= 128) break;
    const ruta = normalizarRutaRelativa(rv.rotura.archivo);
    if (!ruta) continue;
    const rid = sanitizarTextoSeguro(rv.rotura.id, 128, `rotura-${roturasVivas.length + 1}`);
    if (idsRotura.has(rid)) continue;
    idsRotura.add(rid);
    const linea = Math.max(1, enteroNoNegativo(rv.rotura.linea, 1));
    roturasVivas.push({
      id: rid,
      archivo: ruta,
      linea,
      operador: sanitizarTextoSeguro(rv.rotura.operador, 120, "rotura"),
      accionInspeccion: { tipo: "inspeccionar-archivo", ruta, linea },
    });
  }

  const mapaDiff: MapaRoturasDiff = {
    tipo: "MapaRoturasDiff",
    id: construirIdComponente("mapa-roturas", idRecibo),
    titulo: "Mapa de cambios y roturas",
    liston,
    archivos: [...mapaArchivos.values()].slice(0, 128),
    roturasVivas,
  };
  componentes.push(mapaDiff);

  // 5. BotonDecisionRecibo (solo acciones tipadas, nunca la orden de shell en crudo)
  for (const d of recibo.decisiones) {
    const boton: BotonDecisionRecibo = {
      tipo: "BotonDecisionRecibo",
      id: construirIdComponente(`decision-${d.id}`, idRecibo),
      etiqueta: sanitizarTextoSeguro(d.etiqueta, 120, d.id),
      detalle: sanitizarTextoSeguro(d.dato, 400, "Acción disponible"),
      disponible: d.disponible,
      accion: { tipo: d.id, reciboId: idRecibo },
    };
    componentes.push(boton);
  }

  const superficie: SuperficieA2UI = {
    version: VERSION_CATALOGO_A2UI,
    id: construirIdComponente("superficie", idRecibo),
    titulo: sanitizarTextoSeguro(recibo.objetivo.texto, 200, `Recibo ${idRecibo}`),
    origen: { tipo: "recibo", referenciaId: idRecibo },
    componentes,
  };

  const validacion = validarSuperficieA2UI(superficie);
  if (!validacion.ok) {
    throw new Error(`reciboASuperficieA2UI generó una superficie inválida: ${validacion.errores.join("; ")}`);
  }
  return validacion.superficie;
}
