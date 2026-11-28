// Renderizador interactivo autónomo de superficies A2UI cerradas de Esme.
// - Valida SIEMPRE la entrada contra `validarSuperficieA2UI` (rechaza cualquier componente, acción o dato inválido).
// - Genera un único archivo HTML sin red externa, con CSP estricta y 0 animaciones infinitas en reposo (0 % CPU idle).
// - Estética de instrumento de cabina de alta densidad: noche `#070A10`, ámbar `#FFB224` (te toca),
//   esmeralda `#43E0A0` (comprobado), brasa `#F0796A` (alerta), cifras tabulares y fuentes embebidas con fallback limpio.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectarContenidoInseguroA2UI,
  esRutaRelativaSeguraA2UI,
  reciboASuperficieA2UI,
  validarSuperficieA2UI,
  type AccionA2UI,
  type BotonDecisionRecibo,
  type ComparadorCasas,
  type ComponenteA2UI,
  type FichaVeredicto,
  type LineaTiempoMultiIA,
  type MapaRoturasDiff,
  type RecuerdoConProcedencia,
  type SaludNodoRemoto,
  type SuperficieA2UI,
} from "./catalogo-a2ui.js";
import type { ReciboDirigir } from "../dirigir/recibo.js";
import type { VeredictoEnsayo } from "./juez-ensayo.js";

export const CSP_VISOR_A2UI =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

export type ProcedenciaVisual = {
  readonly tipo: "real" | "ejemplo";
  readonly etiqueta: string;
};

export type BrazoComparadoVisor = {
  readonly id: string;
  readonly etiqueta: string;
  readonly atrapadas: number;
  readonly juzgadas: number;
  readonly porcentaje: number;
  readonly wilson: { readonly bajo: number; readonly alto: number };
  readonly costeUSD?: number | null;
  readonly segundos?: number | null;
  readonly destacado?: boolean;
  readonly procedencia?: "real" | "ejemplo";
};

export type ContrasteMcNemarVisor = {
  readonly etiqueta: string;
  readonly soloA: number;
  readonly soloB: number;
  readonly comunes: number;
  readonly pValor: number;
  readonly resumen?: string;
};

export type DesgloseTareaVisor = {
  readonly tarea: string;
  readonly archivo: string;
  readonly basePct: number;
  readonly dirPct: number;
  readonly soloPct: number;
  readonly listaPct: number;
  readonly pListaVsDir: number;
};

export type ComparacionBrazosVisor = {
  readonly titulo?: string;
  readonly subtitulo?: string;
  readonly liston?: number;
  readonly procedencia?: ProcedenciaVisual;
  readonly brazos: readonly BrazoComparadoVisor[];
  readonly contrastesMcNemar: readonly ContrasteMcNemarVisor[];
  readonly porTarea?: readonly DesgloseTareaVisor[];
};

export type ContextoInspeccionArchivo = {
  readonly resumen?: string;
  readonly fragmento?: string;
};

export type OpcionesVisorA2UI = {
  readonly subtitulo?: string;
  readonly procedenciaGlobal?: ProcedenciaVisual;
  readonly procedenciaPorComponente?: Readonly<Record<string, ProcedenciaVisual>>;
  readonly ordenesDecision?: Readonly<Record<string, string>>;
  readonly comparacionBrazos?: ComparacionBrazosVisor;
  readonly ensayo?: VeredictoEnsayo;
  readonly inspeccionPorRuta?: Readonly<Record<string, ContextoInspeccionArchivo>>;
  readonly embeberFuentes?: boolean;
  readonly rutaFuentes?: string;
  readonly notasPie?: readonly string[];
};

export type DatosTresBrazosReales = {
  readonly generado: string;
  readonly brazos: Readonly<Record<string, string>>;
  readonly tareas: readonly { readonly nombre: string; readonly archivo: string }[];
  readonly porTarea: Readonly<Record<string, Readonly<Record<string, {
    readonly atrapadas: number;
    readonly juzgadas: number;
    readonly porcentaje: number;
    readonly wilson: { readonly bajo: number; readonly alto: number };
  }>>>>;
  readonly totales: Readonly<Record<string, {
    readonly atrapadas: number;
    readonly juzgadas: number;
    readonly porcentaje: number;
    readonly wilson: { readonly bajo: number; readonly alto: number };
  }>>;
  readonly pares: Readonly<Record<string, {
    readonly a: string;
    readonly b: string;
    readonly porTarea: readonly { readonly tarea: string; readonly p: number }[];
    readonly total: { readonly comunes: number; readonly soloA: number; readonly soloB: number; readonly p: number };
  }>>;
  readonly coste?: {
    readonly total?: Readonly<Record<string, { readonly costeTablaUSD: number; readonly segundos: number }>>;
  };
};

// ---- Utilidades de escape, seguridad y formato ----------------------------------------------------------------------

const escHtml = (valor: unknown): string =>
  String(valor)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const escJsonScript = (valor: unknown): string =>
  JSON.stringify(valor)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const PATRON_CARACTER_CONTROL = /[\u0000-\u001f\u007f]/;
const RECIBO_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;

function leerPropio<T>(dic: Readonly<Record<string, T>> | undefined, clave: string | undefined): T | undefined {
  if (!dic || clave === undefined) return undefined;
  return Object.prototype.hasOwnProperty.call(dic, clave) ? dic[clave] : undefined;
}

function auditarClavesDiccionario(obj: unknown, campo: string): void {
  if (obj === null || typeof obj !== "object") return;
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (CLAVES_PROTOTIPO.has(k)) {
      throw new Error(`clave prohibida en ${campo}: ${k}`);
    }
  }
}

function exigirTextoSeguro(valor: string, campo: string): string {
  const problema = detectarContenidoInseguroA2UI(valor);
  if (problema !== null) {
    throw new Error(`opción insegura en ${campo}: ${problema}`);
  }
  return valor;
}

function exigirLineaUnicaSegura(valor: string, campo: string): string {
  if (PATRON_CARACTER_CONTROL.test(valor)) {
    throw new Error(`caracteres de control o salto de línea prohibidos en ${campo}`);
  }
  return exigirTextoSeguro(valor, campo);
}

function exigirNumeroFinito(valor: number, campo: string, min = -Infinity, max = Infinity): number {
  if (typeof valor !== "number" || !Number.isFinite(valor) || valor < min || valor > max) {
    throw new RangeError(`valor numérico inválido en ${campo}: ${valor}`);
  }
  return valor;
}

function validarProcedencia(proc: ProcedenciaVisual, campo: string): void {
  auditarClavesDiccionario(proc, campo);
  if (proc.tipo !== "real" && proc.tipo !== "ejemplo") {
    throw new Error(`procedencia inválida en ${campo}.tipo: se esperaba "real" o "ejemplo"`);
  }
  exigirTextoSeguro(proc.etiqueta, `${campo}.etiqueta`);
}

function validarComparacionBrazos(cb: ComparacionBrazosVisor, origen: string): void {
  auditarClavesDiccionario(cb, origen);
  if (cb.titulo !== undefined) exigirTextoSeguro(cb.titulo, `${origen}.titulo`);
  if (cb.subtitulo !== undefined) exigirTextoSeguro(cb.subtitulo, `${origen}.subtitulo`);
  if (cb.procedencia) validarProcedencia(cb.procedencia, `${origen}.procedencia`);
  if (cb.liston !== undefined) exigirNumeroFinito(cb.liston, `${origen}.liston`, 0, 1);
  for (let i = 0; i < cb.brazos.length; i++) {
    const b = cb.brazos[i]!;
    auditarClavesDiccionario(b, `${origen}.brazos[${i}]`);
    exigirTextoSeguro(b.id, `${origen}.brazos[${i}].id`);
    exigirTextoSeguro(b.etiqueta, `${origen}.brazos[${i}].etiqueta`);
    if (b.procedencia !== undefined && b.procedencia !== "real" && b.procedencia !== "ejemplo") {
      throw new Error(`procedencia inválida en ${origen}.brazos[${i}].procedencia`);
    }
    exigirNumeroFinito(b.atrapadas, `${origen}.brazos[${i}].atrapadas`, 0);
    exigirNumeroFinito(b.juzgadas, `${origen}.brazos[${i}].juzgadas`, 0);
    if (b.atrapadas > b.juzgadas) throw new RangeError(`${origen}.brazos[${i}]: atrapadas > juzgadas`);
    exigirNumeroFinito(b.porcentaje, `${origen}.brazos[${i}].porcentaje`, 0, 1);
    exigirNumeroFinito(b.wilson.bajo, `${origen}.brazos[${i}].wilson.bajo`, 0, 1);
    exigirNumeroFinito(b.wilson.alto, `${origen}.brazos[${i}].wilson.alto`, 0, 1);
    if (b.wilson.bajo > b.wilson.alto) throw new RangeError(`${origen}.brazos[${i}]: wilson.bajo > wilson.alto`);
    if (b.costeUSD !== undefined && b.costeUSD !== null) exigirNumeroFinito(b.costeUSD, `${origen}.brazos[${i}].costeUSD`, 0);
    if (b.segundos !== undefined && b.segundos !== null) exigirNumeroFinito(b.segundos, `${origen}.brazos[${i}].segundos`, 0);
  }
  for (let i = 0; i < cb.contrastesMcNemar.length; i++) {
    const c = cb.contrastesMcNemar[i]!;
    auditarClavesDiccionario(c, `${origen}.contrastesMcNemar[${i}]`);
    exigirTextoSeguro(c.etiqueta, `${origen}.contrastesMcNemar[${i}].etiqueta`);
    if (c.resumen !== undefined) exigirTextoSeguro(c.resumen, `${origen}.contrastesMcNemar[${i}].resumen`);
    exigirNumeroFinito(c.soloA, `${origen}.contrastesMcNemar[${i}].soloA`, 0);
    exigirNumeroFinito(c.soloB, `${origen}.contrastesMcNemar[${i}].soloB`, 0);
    exigirNumeroFinito(c.comunes, `${origen}.contrastesMcNemar[${i}].comunes`, 0);
    exigirNumeroFinito(c.pValor, `${origen}.contrastesMcNemar[${i}].pValor`, 0, 1);
  }
  if (cb.porTarea) {
    for (let i = 0; i < cb.porTarea.length; i++) {
      const t = cb.porTarea[i]!;
      auditarClavesDiccionario(t, `${origen}.porTarea[${i}]`);
      exigirTextoSeguro(t.tarea, `${origen}.porTarea[${i}].tarea`);
      if (!esRutaRelativaSeguraA2UI(t.archivo)) throw new Error(`archivo inseguro en ${origen}.porTarea[${i}]: ${t.archivo}`);
      exigirNumeroFinito(t.basePct, `${origen}.porTarea[${i}].basePct`, 0, 1);
      exigirNumeroFinito(t.dirPct, `${origen}.porTarea[${i}].dirPct`, 0, 1);
      exigirNumeroFinito(t.soloPct, `${origen}.porTarea[${i}].soloPct`, 0, 1);
      exigirNumeroFinito(t.listaPct, `${origen}.porTarea[${i}].listaPct`, 0, 1);
      exigirNumeroFinito(t.pListaVsDir, `${origen}.porTarea[${i}].pListaVsDir`, 0, 1);
    }
  }
}

function validarOpciones(opciones: OpcionesVisorA2UI): void {
  auditarClavesDiccionario(opciones, "opciones");
  if (opciones.subtitulo !== undefined) exigirTextoSeguro(opciones.subtitulo, "subtitulo");
  if (opciones.procedenciaGlobal) validarProcedencia(opciones.procedenciaGlobal, "procedenciaGlobal");
  if (opciones.procedenciaPorComponente) {
    auditarClavesDiccionario(opciones.procedenciaPorComponente, "procedenciaPorComponente");
    for (const [k, v] of Object.entries(opciones.procedenciaPorComponente)) {
      exigirTextoSeguro(k, "procedenciaPorComponente.clave");
      validarProcedencia(v, `procedenciaPorComponente[${k}]`);
    }
  }
  if (opciones.ordenesDecision) {
    auditarClavesDiccionario(opciones.ordenesDecision, "ordenesDecision");
    for (const [k, v] of Object.entries(opciones.ordenesDecision)) {
      exigirTextoSeguro(k, "ordenesDecision.clave");
      exigirLineaUnicaSegura(v, `ordenesDecision[${k}]`);
    }
  }
  if (opciones.notasPie) {
    for (let i = 0; i < opciones.notasPie.length; i++) {
      exigirTextoSeguro(opciones.notasPie[i]!, `notasPie[${i}]`);
    }
  }
  if (opciones.inspeccionPorRuta) {
    auditarClavesDiccionario(opciones.inspeccionPorRuta, "inspeccionPorRuta");
    for (const [ruta, ctx] of Object.entries(opciones.inspeccionPorRuta)) {
      const baseRuta = ruta.replace(/:\d+$/, "");
      if (!esRutaRelativaSeguraA2UI(baseRuta)) throw new Error(`ruta insegura en inspeccionPorRuta: ${ruta}`);
      auditarClavesDiccionario(ctx, `inspeccionPorRuta[${ruta}]`);
      if (ctx.resumen !== undefined) exigirTextoSeguro(ctx.resumen, `inspeccionPorRuta[${ruta}].resumen`);
      if (ctx.fragmento !== undefined) exigirTextoSeguro(ctx.fragmento, `inspeccionPorRuta[${ruta}].fragmento`);
    }
  }
  if (opciones.ensayo) {
    auditarClavesDiccionario(opciones.ensayo, "ensayo");
    exigirTextoSeguro(opciones.ensayo.candidato.nombre, "ensayo.candidato.nombre");
    for (let i = 0; i < opciones.ensayo.razones.length; i++) {
      exigirTextoSeguro(opciones.ensayo.razones[i]!, `ensayo.razones[${i}]`);
    }
    validarComparacionBrazos(comparacionDesdeEnsayo(opciones.ensayo), "ensayo");
  }
  if (opciones.comparacionBrazos) {
    validarComparacionBrazos(opciones.comparacionBrazos, "comparacionBrazos");
  }
}

const fmtPct = (v: number | null, decimales = 1): string => {
  if (v === null || !Number.isFinite(v)) return "sin dato";
  return `${(v * 100).toFixed(decimales).replace(".", ",")} %`;
};

const fmtPValor = (p: number): string => {
  if (!Number.isFinite(p)) return "sin dato";
  if (p < 0.0001) return p.toExponential(2).replace(".", ",");
  return p.toFixed(4).replace(".", ",");
};

const fmtUsd = (v: number | null | undefined): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return "sin dato";
  if (v === 0) return "$0,00";
  return `$${v.toFixed(v < 0.1 ? 3 : 2).replace(".", ",")}`;
};

const fmtDuracionMs = (ms: number): string => {
  if (!Number.isFinite(ms) || ms < 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seg = ms / 1000;
  if (seg < 60) return `${seg.toFixed(1).replace(".", ",")} s`;
  const min = Math.floor(seg / 60);
  const resto = Math.round(seg % 60);
  return `${min} min ${String(resto).padStart(2, "0")} s`;
};

const fmtSegundos = (s: number | null | undefined): string => {
  if (s === null || s === undefined || !Number.isFinite(s)) return "sin dato";
  return fmtDuracionMs(s * 1000);
};

/** Calcula la orden CLI exacta asociada a una acción tipada A2UI (nunca URL, multilínea ni código ejecutable). */
export function ordenPorAccionA2UI(
  accion: AccionA2UI,
  ordenesPersonalizadas?: Readonly<Record<string, string>>,
  botonId?: string,
): string {
  const clavePersonalizada = leerPropio(ordenesPersonalizadas, botonId) ?? leerPropio(ordenesPersonalizadas, accion.tipo);
  if (clavePersonalizada !== undefined) {
    return exigirLineaUnicaSegura(clavePersonalizada, "ordenPersonalizada");
  }
  if (accion.tipo === "inspeccionar-archivo") {
    if (!esRutaRelativaSeguraA2UI(accion.ruta)) {
      throw new Error(`ruta insegura en acción inspeccionar-archivo: ${accion.ruta}`);
    }
    if (accion.linea !== undefined && (!Number.isInteger(accion.linea) || accion.linea < 1)) {
      throw new RangeError(`línea inválida en acción inspeccionar-archivo: ${accion.linea}`);
    }
    return `esme-dirigir inspeccionar ${accion.ruta}${accion.linea ? `:${accion.linea}` : ""}`;
  }
  if (PATRON_CARACTER_CONTROL.test(accion.reciboId) || !RECIBO_ID_SEGURO.test(accion.reciboId)) {
    throw new Error(`reciboId inseguro en acción ${accion.tipo}`);
  }
  return `esme-dirigir ${accion.tipo} ${accion.reciboId}`;
}

// ---- Fuentes embebidas opcionales (desde src/dirigir/fuentes/) ------------------------------------------------------

const cacheFuentes = new Map<string, string>();

function cargarFuentesCss(embeber: boolean, rutaPersonalizada?: string): string {
  if (!embeber) return "";
  const dirFuentes = rutaPersonalizada ?? fileURLToPath(new URL("../dirigir/fuentes", import.meta.url));
  const existente = cacheFuentes.get(dirFuentes);
  if (existente !== undefined) return existente;
  try {
    const archivo = readFileSync(path.join(dirFuentes, "archivo-latin-wdth-normal.woff2")).toString("base64");
    const mono = readFileSync(path.join(dirFuentes, "jetbrains-mono-latin-wght-normal.woff2")).toString("base64");
    const css = [
      `@font-face{font-family:"Archivo";src:url(data:font/woff2;base64,${archivo}) format("woff2");font-weight:100 900;font-stretch:62% 125%;font-display:swap}`,
      `@font-face{font-family:"JB";src:url(data:font/woff2;base64,${mono}) format("woff2");font-weight:100 800;font-display:swap}`,
    ].join("\n");
    cacheFuentes.set(dirFuentes, css);
    return css;
  } catch {
    cacheFuentes.set(dirFuentes, "");
    return "";
  }
}

// ---- Conversión de VeredictoEnsayo a ComparacionBrazosVisor ---------------------------------------------------------

function comparacionDesdeEnsayo(ensayo: VeredictoEnsayo): ComparacionBrazosVisor {
  const n = ensayo.resumen.totalTareas;
  return {
    titulo: `Ensayo contrafactual · ${ensayo.candidato.nombre}`,
    subtitulo: `Veredicto: ${ensayo.veredicto} · ${n} tareas emparejadas`,
    liston: ensayo.politica.listonMinimoCandidato === null || ensayo.politica.listonMinimoCandidato === undefined
      ? 0.8
      : ensayo.politica.listonMinimoCandidato,
    procedencia: { tipo: "real", etiqueta: "Veredicto juez-ensayo" },
    brazos: [
      {
        id: "base",
        etiqueta: "Línea base",
        atrapadas: ensayo.resumen.exitosBase,
        juzgadas: n,
        porcentaje: ensayo.resumen.tasaBase === null ? 0 : ensayo.resumen.tasaBase,
        wilson: ensayo.resumen.wilsonBase,
        costeUSD: ensayo.costeUSD.totalBase,
        segundos: ensayo.duracionMs.totalBase !== null ? ensayo.duracionMs.totalBase / 1000 : null,
      },
      {
        id: "candidato",
        etiqueta: ensayo.candidato.nombre,
        atrapadas: ensayo.resumen.exitosCandidato,
        juzgadas: n,
        porcentaje: ensayo.resumen.tasaCandidato === null ? 0 : ensayo.resumen.tasaCandidato,
        wilson: ensayo.resumen.wilsonCandidato,
        costeUSD: ensayo.costeUSD.totalCandidato,
        segundos: ensayo.duracionMs.totalCandidato !== null ? ensayo.duracionMs.totalCandidato / 1000 : null,
        destacado: ensayo.veredicto === "promover",
      },
    ],
    contrastesMcNemar: [
      {
        etiqueta: `${ensayo.candidato.nombre} frente a base`,
        soloA: ensayo.mcnemar.mejoras,
        soloB: ensayo.mcnemar.regresiones,
        comunes: n,
        pValor: ensayo.mcnemar.pValorBilateral,
        resumen: ensayo.razones[0],
      },
    ],
  };
}

// ---- Renderizadores de los 7 componentes cerrados -------------------------------------------------------------------

function insigniaProcedencia(proc: ProcedenciaVisual | undefined): string {
  if (!proc) return "";
  const tipoSeguro = proc.tipo === "real" ? "real" : "ejemplo";
  const cls = tipoSeguro === "real" ? "proc proc-real" : "proc proc-ejemplo";
  const pref = tipoSeguro === "real" ? "MEDICIÓN REAL" : "EJEMPLO ILUSTRATIVO";
  return `<span class="${cls}" data-procedencia="${escHtml(tipoSeguro)}"><span class="proc-dot" aria-hidden="true"></span>${pref} · ${escHtml(proc.etiqueta)}</span>`;
}

function renderFichaVeredicto(c: FichaVeredicto, proc?: ProcedenciaVisual): string {
  const tono = c.nivel === "comprobado-con-fuerza" ? "esmeralda" : c.nivel === "comprobado-verde-flojo" ? "ambar" : "brasa";
  const etiquetaMargen = c.margen === "con-margen" ? "con margen" : c.margen === "sin-margen" ? "sin margen estadístico" : "no aplica";
  const cumplidos = c.razones.filter((r) => r.cumple === true).length;

  const razonesHtml = c.razones.map((r) => {
    const estadoCls = r.cumple === true ? "si" : r.cumple === false ? "no" : "sd";
    const estadoTxt = r.cumple === true ? "CUMPLE" : r.cumple === false ? "FALLA" : "SIN DATO";
    return `<div class="criterio-fila"><span class="criterio-clave num">(${escHtml(r.criterio)})</span><span class="pill ${estadoCls}">${estadoTxt}</span><span class="criterio-txt">${escHtml(r.texto)}</span></div>`;
  }).join("");

  const resumenHtml = c.resumen.slice(0, 5).map((linea) => `<li>${escHtml(linea)}</li>`).join("");

  return `<section class="panel panel-veredicto" data-a2ui-tipo="FichaVeredicto" data-a2ui-id="${escHtml(c.id)}">
  <div class="panel-cabeza">
    <div>
      <span class="kicker">FICHA VEREDICTO · A2UI</span>
      <h2 class="panel-titulo">${escHtml(c.titulo)}</h2>
    </div>
    <div class="cabeza-tags">
      ${insigniaProcedencia(proc)}
      <span class="badge badge-${tono}">${escHtml(c.nivel)} · ${escHtml(etiquetaMargen)}</span>
    </div>
  </div>
  <div class="kpi-tira">
    <div class="kpi"><span class="kpi-etq">Criterios</span><strong class="kpi-val num ${cumplidos === c.razones.length ? "txt-esmeralda" : "txt-ambar"}">${cumplidos}/${c.razones.length}</strong><span class="kpi-sub">condiciones (a)-(d)</span></div>
    <div class="kpi"><span class="kpi-etq">Pagado real</span><strong class="kpi-val num">${escHtml(fmtUsd(c.costePagadoUSD))}</strong><span class="kpi-sub">facturación directa</span></div>
    <div class="kpi"><span class="kpi-etq">Duración total</span><strong class="kpi-val num">${escHtml(fmtDuracionMs(c.duracionMs))}</strong><span class="kpi-sub">flujo completo</span></div>
    <div class="kpi"><span class="kpi-etq">Margen</span><strong class="kpi-val ${c.margen === "con-margen" ? "txt-esmeralda" : "txt-ambar"}">${escHtml(etiquetaMargen)}</strong><span class="kpi-sub">cota baja Wilson</span></div>
  </div>
  <div class="criterios-grid">${razonesHtml}</div>
  <div class="resumen-caja">
    <span class="subkicker">LECTURA EN LLANO</span>
    <ul class="resumen-lista">${resumenHtml}</ul>
  </div>
</section>`;
}

function renderBotonesDecision(
  botones: readonly BotonDecisionRecibo[],
  ordenesPersonalizadas: Readonly<Record<string, string>> | undefined,
  proc?: ProcedenciaVisual,
): string {
  const tarjetas = botones.map((b) => {
    const orden = ordenPorAccionA2UI(b.accion, ordenesPersonalizadas, b.id);
    const esPrimaria = b.accion.tipo === "aplicar" && b.disponible;
    return `<article class="decision-card${b.disponible ? "" : " decision-inactiva"}${esPrimaria ? " decision-primaria" : ""}" data-a2ui-tipo="BotonDecisionRecibo" data-a2ui-id="${escHtml(b.id)}">
  <div class="decision-top">
    <span class="decision-accion num">${escHtml(b.accion.tipo.toUpperCase())}</span>
    <span class="pill ${b.disponible ? "ambar" : "tenue"}">${b.disponible ? "TE TOCA" : "NO DISPONIBLE"}</span>
  </div>
  <h3 class="decision-titulo">${escHtml(b.etiqueta)}</h3>
  <p class="decision-detalle">${escHtml(b.detalle)}</p>
  <code class="orden-codigo">${escHtml(orden)}</code>
  <div class="decision-pie">
    <button type="button" class="btn-accion${esPrimaria ? " btn-primario" : ""}" data-copiar-orden="${escHtml(orden)}"${b.disponible ? "" : " disabled"}>${b.disponible ? "Copiar orden exacta" : "Bloqueada"}</button>
    <span class="copiado-estado num" aria-live="polite"></span>
  </div>
</article>`;
  }).join("");

  return `<aside class="panel panel-decisiones" aria-label="Decisiones tipadas del recibo">
  <div class="panel-cabeza">
    <div>
      <span class="kicker">BOTÓN DECISIÓN RECIBO · 5 ACCIONES TIPADAS</span>
      <h2 class="panel-titulo">Te toca decidir</h2>
    </div>
    ${insigniaProcedencia(proc)}
  </div>
  <p class="panel-nota">Ningún botón abre URLs externas ni muta estado silenciosamente: cada decisión copia la orden exacta de Esme para tu terminal.</p>
  <div class="decisiones-lista">${tarjetas}</div>
</aside>`;
}

function renderLineaTiempo(c: LineaTiempoMultiIA, proc?: ProcedenciaVisual): {
  readonly html: string;
  readonly datos: {
    readonly id: string;
    readonly totalMs: number;
    readonly pasos: readonly {
      readonly n: number;
      readonly rol: string;
      readonly modelo: string;
      readonly casa: string;
      readonly duracionMs: number;
      readonly inicioMs: number;
      readonly finMs: number;
      readonly costePagadoUSD: number | null;
      readonly estado: string;
      readonly nota: string;
    }[];
  };
} {
  let acumulado = 0;
  const pasosCalc = c.pasos.map((p) => {
    const inicioMs = acumulado;
    acumulado += p.duracionMs;
    return {
      n: p.n,
      rol: p.rol,
      modelo: p.modelo,
      casa: p.casa,
      duracionMs: p.duracionMs,
      inicioMs,
      finMs: acumulado,
      costePagadoUSD: p.costePagadoUSD,
      estado: p.estado,
      nota: p.nota ?? "Sin observaciones adicionales en este tramo.",
    };
  });
  const totalMs = Math.max(1, acumulado);
  const primero = pasosCalc[0];

  const segmentosHtml = pasosCalc.map((p, idx) => {
    const pct = Math.max(6, Math.round((p.duracionMs / totalMs) * 1000) / 10);
    const rolCls = p.rol === "lector" ? "seg-esmeralda" : p.rol === "arreglo" || p.rol === "refuerzo" ? "seg-ambar" : "seg-azul";
    const errCls = p.estado !== "ok" ? " seg-alerta" : "";
    return `<button type="button" class="tl-seg ${rolCls}${errCls}${idx === 0 ? " activo" : ""}" style="flex-grow:${pct}" data-tl-id="${escHtml(c.id)}" data-tl-paso="${idx}" aria-pressed="${idx === 0 ? "true" : "false"}">
  <span class="tl-seg-n num">#${p.n}</span>
  <span class="tl-seg-rol">${escHtml(p.rol)}</span>
  <span class="tl-seg-ms num">${escHtml(fmtDuracionMs(p.duracionMs))}</span>
</button>`;
  }).join("");

  const html = `<section class="panel panel-timeline" data-a2ui-tipo="LineaTiempoMultiIA" data-a2ui-id="${escHtml(c.id)}">
  <div class="panel-cabeza">
    <div>
      <span class="kicker">LÍNEA TIEMPO MULTI-IA · CABEZAL SCRUBBABLE T+</span>
      <h2 class="panel-titulo">${escHtml(c.titulo)}</h2>
    </div>
    <div class="cabeza-tags">
      ${insigniaProcedencia(proc)}
      <span class="badge badge-neutro num" data-tl-reloj="${escHtml(c.id)}">T+ 0,0 s / ${escHtml(fmtDuracionMs(acumulado))}</span>
    </div>
  </div>
  <div class="tl-barra-env">
    <div class="tl-track" role="group" aria-label="Tramos de ejecución multi-IA">${segmentosHtml}</div>
    <div class="tl-scrubber-fila">
      <label class="tl-label num" for="scrub-${escHtml(c.id)}">CABEZAL T+</label>
      <input id="scrub-${escHtml(c.id)}" class="tl-range" type="range" min="0" max="${acumulado}" value="0" step="1" data-tl-scrub="${escHtml(c.id)}" aria-label="Deslizar cabezal temporal T+">
      <span class="tl-extremo num">${escHtml(fmtDuracionMs(acumulado))}</span>
    </div>
  </div>
  <div class="tl-inspector" data-tl-inspector="${escHtml(c.id)}">
    <div class="tl-meta">
      <div><span class="subkicker">TRAMO ACTIVO</span><strong class="num" data-tl-campo="cabecera">${primero ? `#${primero.n} · ${escHtml(primero.rol)}` : "Sin tramos"}</strong></div>
      <div><span class="subkicker">MODELO / CASA</span><strong class="num" data-tl-campo="modelo">${primero ? `${escHtml(primero.modelo)} (${escHtml(primero.casa)})` : "—"}</strong></div>
      <div><span class="subkicker">VENTANA T+</span><strong class="num" data-tl-campo="ventana">${primero ? `T+ ${escHtml(fmtDuracionMs(primero.inicioMs))} → T+ ${escHtml(fmtDuracionMs(primero.finMs))}` : "—"}</strong></div>
      <div><span class="subkicker">ESTADO / PAGADO</span><strong class="num" data-tl-campo="estado">${primero ? `${escHtml(primero.estado)} · ${escHtml(fmtUsd(primero.costePagadoUSD))}` : "—"}</strong></div>
    </div>
    <p class="tl-nota" data-tl-campo="nota">${primero ? escHtml(primero.nota) : "No hay pasos registrados."}</p>
  </div>
</section>`;

  return { html, datos: { id: c.id, totalMs: acumulado, pasos: pasosCalc } };
}

function renderComparadorCasas(
  c: ComparadorCasas,
  comparacion: ComparacionBrazosVisor | undefined,
  proc?: ProcedenciaVisual,
): string {
  const lectorTag = c.mismaCasaLector === false
    ? `<span class="badge badge-esmeralda">LECTOR DE OTRA CASA · INDEPENDIENTE</span>`
    : c.mismaCasaLector === true
    ? `<span class="badge badge-ambar">LECTOR MISMA CASA · AVISO DE INDEPENDENCIA</span>`
    : `<span class="badge badge-neutro">LECTOR SIN DATOS DE CASA</span>`;

  const casasFilas = c.casas.map((casa) => `<tr>
  <td><strong>${escHtml(casa.casa)}</strong></td>
  <td class="ruta-celda">${escHtml(casa.modelos.slice(0, 3).join(", "))}${casa.modelos.length > 3 ? ` (+${casa.modelos.length - 3})` : ""}</td>
  <td class="num">${casa.intentos}</td>
  <td class="num">${escHtml(fmtDuracionMs(casa.duracionMs))}</td>
  <td class="num">${escHtml(fmtUsd(casa.costePagadoUSD))}</td>
  <td class="suave">${escHtml(casa.descartadaPor ?? (casa.intentos > 0 ? "Participó en la sesión" : "Disponible"))}</td>
</tr>`).join("");

  let bloqueWilsonHtml = "";
  if (comparacion && comparacion.brazos.length > 0) {
    const liston = comparacion.liston ?? 0.8;
    const listonPct = Math.round(liston * 1000) / 10;

    const barrasHtml = comparacion.brazos.map((b) => {
      const pct = Math.round(b.porcentaje * 1000) / 10;
      const bajo = Math.round(b.wilson.bajo * 1000) / 10;
      const alto = Math.round(b.wilson.alto * 1000) / 10;
      const anchoCi = Math.max(0.6, Math.round((alto - bajo) * 10) / 10);
      const llega = b.porcentaje >= liston;
      const conMargen = b.wilson.bajo >= liston;
      const colorCls = b.destacado || conMargen ? "esmeralda" : llega ? "ambar" : "brasa";
      return `<div class="wilson-fila${b.destacado ? " wilson-ganador" : ""}">
  <div class="wilson-nombre">
    <strong>${escHtml(b.etiqueta)}</strong>
    <span class="num suave">${b.atrapadas}/${b.juzgadas} · IC95 [${escHtml(fmtPct(b.wilson.bajo))}, ${escHtml(fmtPct(b.wilson.alto))}]</span>
  </div>
  <div class="wilson-pista" role="img" aria-label="${escHtml(b.etiqueta)}: ${escHtml(fmtPct(b.porcentaje))}, intervalo Wilson ${escHtml(fmtPct(b.wilson.bajo))} a ${escHtml(fmtPct(b.wilson.alto))}">
    <span class="wilson-liston" style="left:${listonPct}%" title="Listón ${listonPct}%"></span>
    <span class="wilson-relleno rell-${colorCls}" style="width:${pct}%"></span>
    <span class="wilson-ci" style="left:${bajo}%;width:${anchoCi}%"></span>
    <span class="wilson-punto pto-${colorCls}" style="left:${pct}%"></span>
  </div>
  <div class="wilson-cifras num">
    <strong class="txt-${colorCls}">${escHtml(fmtPct(b.porcentaje))}</strong>
    <span class="suave">${b.costeUSD !== undefined && b.costeUSD !== null ? `${escHtml(fmtUsd(b.costeUSD))} · ${escHtml(fmtSegundos(b.segundos))}` : "—"}</span>
  </div>
</div>`;
    }).join("");

    const mcnemarCards = comparacion.contrastesMcNemar.map((m) => {
      const sig = m.pValor < 0.05;
      return `<div class="mcnemar-card${sig ? " mcnemar-sig" : ""}">
  <div class="mcnemar-top">
    <strong>${escHtml(m.etiqueta)}</strong>
    <span class="pill ${sig ? "si" : "tenue"} num">p = ${escHtml(fmtPValor(m.pValor))}</span>
  </div>
  <div class="mcnemar-discord num">Discordantes: <span class="txt-esmeralda">+${m.soloA}</span> vs <span class="${m.soloB > 0 ? "txt-brasa" : "suave"}">−${m.soloB}</span> · n = ${m.comunes}</div>
  ${m.resumen ? `<p class="mcnemar-nota">${escHtml(m.resumen)}</p>` : ""}
</div>`;
    }).join("");

    const tablaTareas = comparacion.porTarea && comparacion.porTarea.length > 0
      ? `<div class="tabla-env tabla-tareas">
  <table>
    <thead><tr><th>Tarea (fuera de muestra)</th><th>Archivo</th><th class="num">Base</th><th class="num">Dirigido</th><th class="num">Solo</th><th class="num">Lista</th><th class="num">McNemar lista vs dir</th></tr></thead>
    <tbody>${comparacion.porTarea.map((t) => `<tr>
      <td><strong>${escHtml(t.tarea)}</strong></td>
      <td class="ruta-celda suave">${escHtml(t.archivo)}</td>
      <td class="num">${escHtml(fmtPct(t.basePct))}</td>
      <td class="num">${escHtml(fmtPct(t.dirPct))}</td>
      <td class="num">${escHtml(fmtPct(t.soloPct))}</td>
      <td class="num txt-esmeralda"><strong>${escHtml(fmtPct(t.listaPct))}</strong></td>
      <td class="num ${t.pListaVsDir < 0.05 ? "txt-esmeralda" : "suave"}">p = ${escHtml(fmtPValor(t.pListaVsDir))}</td>
    </tr>`).join("")}</tbody>
  </table>
</div>`
      : "";

    bloqueWilsonHtml = `<div class="wilson-bloque">
  <div class="wilson-cabeza">
    <div>
      <span class="subkicker">BARRAS WILSON 95 % · TEST EXACTO DE MCNEMAR</span>
      <h3 class="wilson-titulo">${escHtml(comparacion.titulo ?? "Comparativa estadística")}</h3>
      ${comparacion.subtitulo ? `<p class="panel-nota">${escHtml(comparacion.subtitulo)}</p>` : ""}
    </div>
    ${insigniaProcedencia(comparacion.procedencia)}
  </div>
  <div class="wilson-grid">
    <div class="wilson-barras">
      <div class="wilson-escala-fila">
        <span class="subkicker">BRAZO / IC 95 %</span>
        <div class="wilson-escala num">
          <span class="escala-tick" style="left:0%">0 %</span>
          <span class="escala-tick" style="left:50%;transform:translateX(-50%)">50 %</span>
          <span class="escala-tick txt-ambar" style="left:${listonPct}%;transform:translateX(-50%)">Listón ${listonPct} %</span>
          <span class="escala-tick" style="right:0">100 %</span>
        </div>
        <span class="subkicker" style="text-align:right">TASA / COSTE</span>
      </div>
      ${barrasHtml}
    </div>
    <div class="mcnemar-col">
      <span class="subkicker">CONTRASTES PAREADOS (MCNEMAR)</span>
      ${mcnemarCards}
    </div>
  </div>
  ${tablaTareas}
</div>`;
  }

  return `<section class="panel panel-comparador" data-a2ui-tipo="ComparadorCasas" data-a2ui-id="${escHtml(c.id)}">
  <div class="panel-cabeza">
    <div>
      <span class="kicker">COMPARADOR CASAS · REPARTO Y CONTRASTE ESTADÍSTICO</span>
      <h2 class="panel-titulo">${escHtml(c.titulo)}</h2>
    </div>
    <div class="cabeza-tags">
      ${insigniaProcedencia(proc)}
      ${lectorTag}
    </div>
  </div>
  <div class="eleccion-banda">
    <div><span class="subkicker">IA ELEGIDA</span><strong class="num">${escHtml(c.elegida ?? "ninguna")}</strong></div>
    <p class="eleccion-motivo">${escHtml(c.motivoEleccion)}</p>
  </div>
  ${bloqueWilsonHtml}
  <div class="tabla-env">
    <table>
      <thead><tr><th>Casa / grupo</th><th>Modelos</th><th class="num">Intentos</th><th class="num">Duración</th><th class="num">Pagado</th><th>Estado / motivo</th></tr></thead>
      <tbody>${casasFilas}</tbody>
    </table>
  </div>
</section>`;
}

function renderMapaRoturas(
  c: MapaRoturasDiff,
  inspeccionPorRuta: Readonly<Record<string, ContextoInspeccionArchivo>> | undefined,
  proc?: ProcedenciaVisual,
): string {
  const listonPct = Math.round(c.liston * 100);
  const filasArchivos = c.archivos.map((a) => {
    const tipoCls = a.tipoCambio === "anadido" ? "si" : a.tipoCambio === "borrado" ? "no" : a.tipoCambio === "modificado" ? "ambar" : "tenue";
    const fuerzaTxt = a.juzgadas !== null && a.atrapadas !== null
      ? `${a.atrapadas}/${a.juzgadas} (${fmtPct(a.porcentaje)}) · cota ${fmtPct(a.cotaBaja)}`
      : "solo pruebas / sin mutantes";
    const pctBarra = a.porcentaje !== null ? Math.round(a.porcentaje * 100) : 0;
    const llega = a.porcentaje !== null && a.porcentaje >= c.liston;
    const botonInsp = a.accionInspeccion
      ? `<button type="button" class="btn-mini" data-inspeccionar-ruta="${escHtml(a.accionInspeccion.ruta)}" data-inspeccionar-linea="${a.accionInspeccion.linea ?? ""}">Inspeccionar</button>`
      : `<span class="suave num">—</span>`;

    return `<tr>
  <td class="ruta-celda"><strong>${escHtml(a.ruta)}</strong></td>
  <td><span class="pill ${tipoCls}">${escHtml(a.tipoCambio)}</span></td>
  <td class="num"><span class="txt-esmeralda">+${a.anadidas}</span> / <span class="txt-brasa">−${a.quitadas}</span></td>
  <td>
    <div class="mini-barra-wrap">
      ${a.porcentaje !== null ? `<div class="mini-barra"><span class="mini-liston" style="left:${listonPct}%"></span><span class="mini-fill ${llega ? "rell-esmeralda" : "rell-brasa"}" style="width:${pctBarra}%"></span></div>` : ""}
      <span class="num suave">${escHtml(fuerzaTxt)}</span>
    </div>
  </td>
  <td class="num">${botonInsp}</td>
</tr>`;
  }).join("");

  const vivasHtml = c.roturasVivas.length === 0
    ? `<p class="panel-nota">No quedan roturas vivas reportadas en esta superficie.</p>`
    : `<div class="vivas-lista">${c.roturasVivas.map((r) => `<div class="viva-item">
  <div class="viva-info">
    <strong class="num">${escHtml(r.archivo)}:${r.linea}</strong>
    <span class="pill no">${escHtml(r.operador)}</span>
  </div>
  ${r.accionInspeccion ? `<button type="button" class="btn-mini" data-inspeccionar-ruta="${escHtml(r.accionInspeccion.ruta)}" data-inspeccionar-linea="${r.accionInspeccion.linea ?? r.linea}">Línea ${r.linea}</button>` : ""}
</div>`).join("")}</div>`;

  const primeraRuta = c.archivos[0]?.ruta ?? c.roturasVivas[0]?.archivo ?? "";
  const ctxInicial = primeraRuta ? leerPropio(inspeccionPorRuta, primeraRuta) : undefined;

  return `<section class="panel panel-mapa" data-a2ui-tipo="MapaRoturasDiff" data-a2ui-id="${escHtml(c.id)}">
  <div class="panel-cabeza">
    <div>
      <span class="kicker">MAPA ROTURAS DIFF · LISTÓN ${listonPct} %</span>
      <h2 class="panel-titulo">${escHtml(c.titulo)}</h2>
    </div>
    ${insigniaProcedencia(proc)}
  </div>
  <div class="tabla-env">
    <table>
      <thead><tr><th>Ruta relativa</th><th>Cambio</th><th class="num">Diff</th><th>Fuerza de mutación</th><th class="num">Acción</th></tr></thead>
      <tbody>${filasArchivos}</tbody>
    </table>
  </div>
  <div class="subbloque">
    <span class="subkicker">ROTURAS VIVAS FUERA DE MUESTRA (${c.roturasVivas.length})</span>
    ${vivasHtml}
  </div>
  <div class="inspector-archivo" data-inspector-panel="activo">
    <div class="inspector-cabeza">
      <span class="subkicker">INSPECTOR TIPADO · ACCIÓN inspeccionar-archivo</span>
      <button type="button" class="btn-mini" data-copiar-inspector="1" data-copiar-orden="${escHtml(primeraRuta ? `esme-dirigir inspeccionar ${primeraRuta}` : "")}">Copiar orden</button>
    </div>
    <code class="orden-codigo" data-inspector-orden>${escHtml(primeraRuta ? `esme-dirigir inspeccionar ${primeraRuta}` : "Selecciona un archivo o rotura para inspeccionar")}</code>
    <p class="inspector-resumen" data-inspector-resumen>${escHtml(ctxInicial?.resumen ?? "Haz clic en «Inspeccionar» o en cualquier línea de rotura viva para fijar la ruta exacta.")}</p>
    <pre class="inspector-codigo num" data-inspector-fragmento>${escHtml(ctxInicial?.fragmento ?? "Sin fragmento seleccionado.")}</pre>
  </div>
</section>`;
}

function renderSaludNodo(c: SaludNodoRemoto, proc?: ProcedenciaVisual): string {
  const tono = c.estado === "saludable" ? "esmeralda" : c.estado === "degradado" ? "ambar" : c.estado === "caido" ? "brasa" : "neutro";
  return `<section class="panel panel-nodo" data-a2ui-tipo="SaludNodoRemoto" data-a2ui-id="${escHtml(c.id)}">
  <div class="panel-cabeza">
    <div>
      <span class="kicker">SALUD NODO REMOTO · TELEMETRÍA SSH/BWRAP</span>
      <h2 class="panel-titulo">${escHtml(c.etiqueta)}</h2>
    </div>
    <div class="cabeza-tags">
      ${insigniaProcedencia(proc)}
      <span class="badge badge-${tono}">${escHtml(c.estado.toUpperCase())}</span>
    </div>
  </div>
  <div class="nodo-grid num">
    <div class="nodo-celda"><span class="subkicker">NODO ID</span><strong>${escHtml(c.nodoId)}</strong></div>
    <div class="nodo-celda"><span class="subkicker">LATENCIA</span><strong>${c.latenciaMs !== null ? `${Math.round(c.latenciaMs)} ms` : "sin dato"}</strong></div>
    <div class="nodo-celda"><span class="subkicker">TAREAS ACTIVAS</span><strong>${c.tareasActivas}</strong></div>
    <div class="nodo-celda"><span class="subkicker">ÚLTIMO LATIDO</span><strong>${escHtml(c.ultimoLatido)}</strong></div>
  </div>
  <div class="nodo-aislamiento"><span class="subkicker">AISLAMIENTO VERIFICADO</span><span>${escHtml(c.aislamiento)}</span></div>
</section>`;
}

function renderRecuerdoProcedencia(c: RecuerdoConProcedencia, proc?: ProcedenciaVisual): string {
  const pct = Math.round(c.confianza * 100);
  const boton = c.accionInspeccion
    ? `<button type="button" class="btn-mini" data-inspeccionar-ruta="${escHtml(c.accionInspeccion.ruta)}" data-inspeccionar-linea="${c.accionInspeccion.linea ?? ""}">Inspeccionar ${escHtml(c.accionInspeccion.ruta)}${c.accionInspeccion.linea ? `:${c.accionInspeccion.linea}` : ""}</button>`
    : "";
  return `<section class="panel panel-recuerdo" data-a2ui-tipo="RecuerdoConProcedencia" data-a2ui-id="${escHtml(c.id)}">
  <div class="panel-cabeza">
    <div>
      <span class="kicker">RECUERDO CON PROCEDENCIA · MENTE VIVA</span>
      <h2 class="panel-titulo">${escHtml(c.recuerdoId)}</h2>
    </div>
    <div class="cabeza-tags">
      ${insigniaProcedencia(proc)}
      <span class="badge badge-esmeralda num">CONFIANZA ${pct} %</span>
    </div>
  </div>
  <p class="recuerdo-texto">${escHtml(c.resumen)}</p>
  <div class="confianza-pista" role="img" aria-label="Confianza ${pct} por ciento"><span class="confianza-relleno" style="width:${pct}%"></span></div>
  <div class="recuerdo-pie">
    <span class="num suave">Fuente: ${escHtml(c.fuente)} · ${escHtml(c.fecha)}${c.archivoRelativo ? ` · ${escHtml(c.archivoRelativo)}` : ""}</span>
    ${boton}
  </div>
</section>`;
}

// ---- Hoja de estilos de cabina (0 animaciones infinitas, 0 red externa) ---------------------------------------------

const ESTILO_CABINA = `
:root{
  --bg:#070A10;
  --s1:#0D121B;
  --s2:#121A26;
  --s3:#182334;
  --borde:rgba(210,224,245,.10);
  --borde-fuerte:rgba(210,224,245,.22);
  --tinta:#EDF2FA;
  --suave:#98A7BE;
  --tenue:#66758F;
  --ambar:#FFB224;
  --esmeralda:#43E0A0;
  --brasa:#F0796A;
  --azul:#69A7FF;
}
*{box-sizing:border-box}
html{background:var(--bg);color:var(--tinta);-webkit-text-size-adjust:100%}
body{
  margin:0;
  font:400 14px/1.5 "Archivo",system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
  background:radial-gradient(1100px 420px at 14% -4%,rgba(67,224,160,.06),transparent 62%),
             radial-gradient(900px 380px at 88% -6%,rgba(255,178,36,.06),transparent 60%),
             var(--bg);
  color:var(--tinta);
}
.num,code,pre{font-family:"JB",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.suave{color:var(--suave)}
.txt-esmeralda{color:var(--esmeralda)}
.txt-ambar{color:var(--ambar)}
.txt-brasa{color:var(--brasa)}
.cabina{max-width:1400px;margin:0 auto;padding:18px 22px 40px;display:flex;flex-direction:column;gap:14px}

/* Barra superior de instrumentos */
.barra-sup{
  background:var(--s1);
  border:1px solid var(--borde-fuerte);
  border-radius:12px;
  padding:14px 18px;
  display:flex;
  flex-wrap:wrap;
  justify-content:space-between;
  align-items:center;
  gap:12px 18px;
  box-shadow:0 12px 32px rgba(0,0,0,.35);
}
.barra-izq{min-width:280px;flex:1}
.kicker{display:block;font:600 10.5px/1.2 "JB",monospace;letter-spacing:.11em;color:var(--tenue);text-transform:uppercase;margin-bottom:4px}
.subkicker{display:block;font:600 10px/1.2 "JB",monospace;letter-spacing:.09em;color:var(--tenue);text-transform:uppercase;margin-bottom:4px}
h1{margin:0;font-size:21px;font-weight:650;letter-spacing:-.015em;line-height:1.2;color:#fff}
.subtitulo{margin:4px 0 0;color:var(--suave);font-size:13px}
.barra-telemetria{display:flex;flex-wrap:wrap;gap:7px;align-items:center}
.chip-seg{
  font:500 11px/1 "JB",monospace;
  padding:6px 9px;
  border-radius:6px;
  background:var(--s2);
  border:1px solid var(--borde);
  color:var(--suave);
  white-space:nowrap;
}
.chip-seg strong{color:var(--esmeralda);font-weight:600}

/* Rejillas de cabina */
.rejilla-hero{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(320px,1fr);gap:14px;align-items:start}
.rejilla-inferior{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(340px,1fr);gap:14px;align-items:start}
.columna-lateral{display:flex;flex-direction:column;gap:14px}

/* Paneles */
.panel{
  background:linear-gradient(180deg,rgba(255,255,255,.02),rgba(255,255,255,0)),var(--s1);
  border:1px solid var(--borde);
  border-radius:12px;
  padding:15px 17px;
  box-shadow:0 8px 24px rgba(0,0,0,.28);
}
.panel-cabeza{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:10px 14px;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--borde)}
.panel-titulo{margin:0;font-size:16px;font-weight:630;letter-spacing:-.01em;color:#fff}
.panel-nota{margin:0 0 10px;color:var(--suave);font-size:12.8px}
.cabeza-tags{display:flex;flex-wrap:wrap;gap:6px;align-items:center}

/* Insignias y píldoras */
.badge{display:inline-flex;align-items:center;font:600 11px/1 "JB",monospace;padding:5px 9px;border-radius:6px;border:1px solid;white-space:nowrap}
.badge-esmeralda{color:var(--esmeralda);border-color:rgba(67,224,160,.4);background:rgba(67,224,160,.09)}
.badge-ambar{color:var(--ambar);border-color:rgba(255,178,36,.42);background:rgba(255,178,36,.10)}
.badge-brasa{color:var(--brasa);border-color:rgba(240,121,106,.45);background:rgba(240,121,106,.10)}
.badge-neutro{color:var(--suave);border-color:var(--borde-fuerte);background:var(--s2)}

.proc{display:inline-flex;align-items:center;gap:6px;font:600 10.5px/1 "JB",monospace;padding:5px 8px;border-radius:6px;border:1px solid;white-space:nowrap}
.proc-dot{width:6px;height:6px;border-radius:50%;display:inline-block}
.proc-real{color:var(--esmeralda);border-color:rgba(67,224,160,.34);background:rgba(67,224,160,.07)}
.proc-real .proc-dot{background:var(--esmeralda)}
.proc-ejemplo{color:var(--ambar);border-color:rgba(255,178,36,.38);background:rgba(255,178,36,.08)}
.proc-ejemplo .proc-dot{background:var(--ambar)}

.pill{display:inline-block;font:600 10.5px/1 "JB",monospace;padding:4px 7px;border-radius:5px;border:1px solid;white-space:nowrap}
.pill.si{color:var(--esmeralda);border-color:rgba(67,224,160,.38);background:rgba(67,224,160,.08)}
.pill.no{color:var(--brasa);border-color:rgba(240,121,106,.42);background:rgba(240,121,106,.09)}
.pill.ambar,.pill.sd{color:var(--ambar);border-color:rgba(255,178,36,.42);background:rgba(255,178,36,.09)}
.pill.tenue{color:var(--tenue);border-color:var(--borde);background:var(--s2)}

/* FichaVeredicto */
.kpi-tira{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:12px}
.kpi{background:var(--s2);border:1px solid var(--borde);border-radius:9px;padding:10px 12px}
.kpi-etq{display:block;font:500 11px/1.2 "JB",monospace;color:var(--suave);margin-bottom:4px}
.kpi-val{display:block;font-size:19px;font-weight:650;line-height:1.15;color:#fff}
.kpi-sub{display:block;font-size:11.5px;color:var(--tenue);margin-top:3px}
.criterios-grid{display:grid;gap:7px;margin-bottom:12px}
.criterio-fila{display:grid;grid-template-columns:34px 80px minmax(0,1fr);gap:8px;align-items:baseline;background:var(--s2);border:1px solid var(--borde);border-radius:8px;padding:8px 10px;font-size:13px}
.criterio-clave{color:var(--suave);font-weight:600}
.criterio-txt{color:var(--tinta);line-height:1.42}
.resumen-caja{background:var(--s2);border:1px solid var(--borde);border-left:3px solid var(--esmeralda);border-radius:8px;padding:10px 13px}
.resumen-lista{margin:4px 0 0;padding-left:18px;color:var(--suave);font-size:12.8px}
.resumen-lista li{margin:0 0 4px}

/* Decisiones */
.decisiones-lista{display:grid;gap:9px}
.decision-card{background:var(--s2);border:1px solid var(--borde);border-radius:9px;padding:11px 12px;transition:border-color 140ms ease,background-color 140ms ease}
.decision-card:hover{border-color:var(--borde-fuerte)}
.decision-primaria{border-color:rgba(255,178,36,.42);background:linear-gradient(180deg,rgba(255,178,36,.07),rgba(18,26,38,1))}
.decision-inactiva{opacity:.58}
.decision-top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px}
.decision-accion{font-size:11px;font-weight:600;color:var(--suave)}
.decision-titulo{margin:0 0 4px;font-size:14px;font-weight:630;color:#fff}
.decision-detalle{margin:0 0 7px;font-size:12.2px;color:var(--suave);line-height:1.38}
.orden-codigo{display:block;font-size:11.5px;background:var(--bg);border:1px solid var(--borde);border-radius:6px;padding:6px 8px;color:#CFE0F8;overflow-wrap:anywhere;user-select:all}
.decision-pie{display:flex;align-items:center;gap:10px;margin-top:8px}
.btn-accion{
  font:600 12px/1 "Archivo",system-ui,sans-serif;
  padding:7px 11px;
  border-radius:7px;
  border:1px solid var(--borde-fuerte);
  background:var(--s3);
  color:var(--tinta);
  cursor:pointer;
  transition:background-color 130ms ease,border-color 130ms ease;
}
.btn-accion:hover:not(:disabled){background:#213047;border-color:rgba(255,178,36,.5)}
.btn-primario{background:var(--ambar);color:#090C12;border-color:var(--ambar)}
.btn-primario:hover:not(:disabled){background:#FFC34F;border-color:#FFC34F}
.btn-accion:disabled{cursor:not-allowed;opacity:.55}
.btn-accion:focus-visible,.btn-mini:focus-visible,.tl-seg:focus-visible,.tl-range:focus-visible{outline:2px solid var(--ambar);outline-offset:2px}
.copiado-estado{font-size:11.5px;color:var(--esmeralda);min-height:14px}

/* LineaTiempoMultiIA */
.tl-barra-env{background:var(--s2);border:1px solid var(--borde);border-radius:9px;padding:12px;margin-bottom:10px}
.tl-track{display:flex;gap:6px;width:100%;margin-bottom:11px}
.tl-seg{
  min-width:96px;
  border:1px solid var(--borde-fuerte);
  border-radius:7px;
  padding:8px 10px;
  background:var(--s3);
  color:var(--tinta);
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:8px;
  cursor:pointer;
  font:500 12px/1.1 "Archivo",sans-serif;
  transition:border-color 130ms ease,background-color 130ms ease;
}
.tl-seg.seg-azul{border-left:3px solid var(--azul)}
.tl-seg.seg-ambar{border-left:3px solid var(--ambar)}
.tl-seg.seg-esmeralda{border-left:3px solid var(--esmeralda)}
.tl-seg.seg-alerta{border-left:3px solid var(--brasa)}
.tl-seg.activo{border-color:var(--ambar);background:rgba(255,178,36,.13);color:#fff}
.tl-seg-n{color:var(--suave);font-size:11px}
.tl-seg-rol{font-weight:600;text-transform:uppercase;font-size:11px;letter-spacing:.04em}
.tl-seg-ms{color:var(--suave);font-size:11px}
.tl-scrubber-fila{display:grid;grid-template-columns:86px minmax(0,1fr) 92px;gap:10px;align-items:center}
.tl-label{font-size:11px;color:var(--ambar);font-weight:600}
.tl-extremo{font-size:11.5px;color:var(--suave);text-align:right}
.tl-range{width:100%;accent-color:var(--ambar);cursor:pointer;height:6px}
.tl-inspector{background:var(--s2);border:1px solid var(--borde);border-radius:9px;padding:11px 13px}
.tl-meta{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid var(--borde)}
.tl-meta strong{font-size:12.8px;color:#fff;word-break:break-word}
.tl-nota{margin:0;color:var(--suave);font-size:12.6px;line-height:1.45}

/* ComparadorCasas + Wilson + McNemar */
.eleccion-banda{display:grid;grid-template-columns:220px minmax(0,1fr);gap:14px;align-items:center;background:var(--s2);border:1px solid var(--borde);border-radius:9px;padding:10px 13px;margin-bottom:12px}
.eleccion-motivo{margin:0;font-size:13px;color:var(--suave)}
.wilson-bloque{background:var(--s2);border:1px solid var(--borde-fuerte);border-radius:10px;padding:13px 15px;margin-bottom:12px}
.wilson-cabeza{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:10px}
.wilson-titulo{margin:0;font-size:15px;font-weight:630;color:#fff}
.wilson-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(280px,1fr);gap:14px;align-items:start}
.wilson-escala-fila{display:grid;grid-template-columns:215px minmax(180px,1fr) 150px;gap:10px;align-items:center;padding:0 10px 2px}
.wilson-escala{position:relative;height:16px;font-size:10.5px;color:var(--tenue)}
.escala-tick{position:absolute;top:0;white-space:nowrap}
.ruta-celda{font-family:"JB",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;text-align:left;overflow-wrap:anywhere;line-height:1.35}
.wilson-barras{display:grid;gap:8px}
.wilson-fila{display:grid;grid-template-columns:215px minmax(180px,1fr) 150px;gap:10px;align-items:center;background:var(--s1);border:1px solid var(--borde);border-radius:8px;padding:8px 10px}
.wilson-ganador{border-color:rgba(67,224,160,.45);background:linear-gradient(90deg,rgba(67,224,160,.08),var(--s1) 45%)}
.wilson-nombre strong{display:block;font-size:13px;color:#fff}
.wilson-nombre span{display:block;font-size:11px}
.wilson-pista{position:relative;height:20px;background:var(--bg);border:1px solid var(--borde);border-radius:6px;overflow:visible}
.wilson-relleno{position:absolute;left:0;top:4px;bottom:4px;border-radius:4px;opacity:.26}
.rell-esmeralda{background:var(--esmeralda)}
.rell-ambar{background:var(--ambar)}
.rell-brasa{background:var(--brasa)}
.wilson-ci{position:absolute;top:8px;height:4px;background:rgba(237,242,250,.75);border-radius:2px}
.wilson-punto{position:absolute;top:4px;width:10px;height:10px;border-radius:50%;transform:translateX(-50%);border:2px solid var(--bg)}
.pto-esmeralda{background:var(--esmeralda)}
.pto-ambar{background:var(--ambar)}
.pto-brasa{background:var(--brasa)}
.wilson-liston{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--ambar);z-index:2}
.wilson-cifras{text-align:right}
.wilson-cifras strong{display:block;font-size:14px}
.wilson-cifras span{display:block;font-size:11px}
.mcnemar-col{display:grid;gap:8px}
.mcnemar-card{background:var(--s1);border:1px solid var(--borde);border-radius:8px;padding:9px 11px}
.mcnemar-sig{border-color:rgba(67,224,160,.42)}
.mcnemar-top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;font-size:12.5px}
.mcnemar-discord{font-size:11.8px;color:var(--suave)}
.mcnemar-nota{margin:5px 0 0;font-size:11.8px;color:var(--suave);line-height:1.35}

/* Tablas */
.tabla-env{overflow-x:auto;border:1px solid var(--borde);border-radius:9px;background:var(--s2)}
.tabla-tareas{margin-top:12px}
table{width:100%;border-collapse:collapse;font-size:12.6px}
th,td{padding:8px 10px;text-align:left;border-bottom:1px solid var(--borde);vertical-align:middle}
th{font:600 11px/1.2 "JB",monospace;color:var(--suave);background:rgba(255,255,255,.025);text-transform:uppercase;letter-spacing:.04em}
tr:last-child td{border-bottom:0}
th.num,td.num{text-align:right;white-space:nowrap}

/* MapaRoturasDiff */
.mini-barra-wrap{display:flex;flex-direction:column;gap:4px;min-width:135px}
.mini-barra{position:relative;height:8px;background:var(--bg);border:1px solid var(--borde);border-radius:4px;overflow:hidden}
.mini-fill{position:absolute;left:0;top:0;bottom:0}
.mini-liston{position:absolute;top:0;bottom:0;width:2px;background:var(--ambar);z-index:2}
.subbloque{margin-top:12px}
.vivas-lista{display:grid;gap:6px;margin-top:6px}
.viva-item{display:flex;justify-content:space-between;align-items:center;gap:10px;background:var(--s2);border:1px solid var(--borde);border-left:3px solid var(--brasa);border-radius:7px;padding:7px 10px;font-size:12.4px}
.viva-info{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.btn-mini{
  font:600 11px/1 "JB",monospace;
  padding:5px 8px;
  border-radius:6px;
  border:1px solid var(--borde-fuerte);
  background:var(--s3);
  color:var(--tinta);
  cursor:pointer;
  transition:border-color 120ms ease,background-color 120ms ease;
}
.btn-mini:hover{border-color:var(--ambar);background:#202D42}
.inspector-archivo{margin-top:12px;background:var(--s2);border:1px solid var(--borde-fuerte);border-radius:9px;padding:11px 12px}
.inspector-cabeza{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}
.inspector-resumen{margin:7px 0 6px;font-size:12.4px;color:var(--suave)}
.inspector-codigo{margin:0;padding:8px 10px;background:var(--bg);border:1px solid var(--borde);border-radius:6px;font-size:11.8px;color:#DCE8FA;white-space:pre-wrap;overflow-wrap:anywhere}

/* SaludNodoRemoto + RecuerdoConProcedencia */
.nodo-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:10px}
.nodo-celda{background:var(--s2);border:1px solid var(--borde);border-radius:8px;padding:8px 10px}
.nodo-celda strong{font-size:13px;color:#fff;word-break:break-word}
.nodo-aislamiento{background:var(--s2);border:1px solid var(--borde);border-radius:8px;padding:8px 10px;font-size:12.6px;color:var(--suave)}
.recuerdo-texto{margin:0 0 10px;font-size:13px;color:var(--tinta);line-height:1.45}
.confianza-pista{height:8px;background:var(--bg);border:1px solid var(--borde);border-radius:4px;overflow:hidden;margin-bottom:10px}
.confianza-relleno{display:block;height:100%;background:linear-gradient(90deg,var(--ambar),var(--esmeralda))}
.recuerdo-pie{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px}

/* Pie de página */
.pie{
  background:var(--s1);
  border:1px solid var(--borde);
  border-radius:10px;
  padding:10px 14px;
  display:flex;
  flex-wrap:wrap;
  justify-content:space-between;
  align-items:center;
  gap:8px 14px;
  font-size:11.8px;
  color:var(--suave);
}

@media (max-width:1100px){
  .rejilla-hero,.rejilla-inferior,.wilson-grid{grid-template-columns:1fr}
  .kpi-tira,.tl-meta{grid-template-columns:repeat(2,minmax(0,1fr))}
  .eleccion-banda{grid-template-columns:1fr}
}
@media (max-width:720px){
  .wilson-fila,.wilson-escala-fila{grid-template-columns:1fr}
  .wilson-escala-fila{display:none}
  .wilson-cifras{text-align:left}
  .tl-scrubber-fila{grid-template-columns:1fr}
}
`;

// ---- Script interactivo de 0 % CPU en reposo (solo manejadores de eventos, nunca timers ni innerHTML) ----------------

const SCRIPT_CABINA = `
(function(){
  var nodoDatos = document.getElementById("esme-a2ui-datos");
  if (!nodoDatos) return;
  var datos = JSON.parse(nodoDatos.textContent || "{}");
  var timelines = new Map(Array.isArray(datos.timelines) ? datos.timelines : []);
  var inspeccion = new Map(Array.isArray(datos.inspeccion) ? datos.inspeccion : []);

  function fmtMs(ms) {
    if (ms < 1000) return Math.round(ms) + " ms";
    var s = ms / 1000;
    if (s < 60) return s.toFixed(1).replace(".", ",") + " s";
    var m = Math.floor(s / 60);
    var r = Math.round(s % 60);
    return m + " min " + (r < 10 ? "0" : "") + r + " s";
  }

  function fmtUsd(v) {
    if (v === null || v === undefined) return "sin dato";
    if (v === 0) return "$0,00";
    return "$" + Number(v).toFixed(v < 0.1 ? 3 : 2).replace(".", ",");
  }

  function porAtributo(nombre, valor) {
    var lista = document.querySelectorAll("[" + nombre + "]");
    var res = [];
    for (var i = 0; i < lista.length; i++) {
      if (lista[i].getAttribute(nombre) === valor) res.push(lista[i]);
    }
    return res;
  }

  function actualizarTimeline(tlId, indice, tiempoMs) {
    var tl = timelines.get(tlId);
    if (!tl || !tl.pasos || tl.pasos.length === 0) return;
    var idx = Math.max(0, Math.min(tl.pasos.length - 1, indice));
    var p = tl.pasos[idx];
    var tActual = typeof tiempoMs === "number" ? tiempoMs : p.inicioMs;

    var relojes = porAtributo("data-tl-reloj", tlId);
    if (relojes[0]) relojes[0].textContent = "T+ " + fmtMs(tActual) + " / " + fmtMs(tl.totalMs);

    var segs = porAtributo("data-tl-id", tlId);
    for (var i = 0; i < segs.length; i++) {
      var activo = i === idx;
      segs[i].classList.toggle("activo", activo);
      segs[i].setAttribute("aria-pressed", activo ? "true" : "false");
    }

    var insps = porAtributo("data-tl-inspector", tlId);
    var insp = insps[0];
    if (!insp) return;
    var fCab = insp.querySelector('[data-tl-campo="cabecera"]');
    var fMod = insp.querySelector('[data-tl-campo="modelo"]');
    var fVen = insp.querySelector('[data-tl-campo="ventana"]');
    var fEst = insp.querySelector('[data-tl-campo="estado"]');
    var fNot = insp.querySelector('[data-tl-campo="nota"]');
    if (fCab) fCab.textContent = "#" + p.n + " · " + p.rol;
    if (fMod) fMod.textContent = p.modelo + " (" + p.casa + ")";
    if (fVen) fVen.textContent = "T+ " + fmtMs(p.inicioMs) + " → T+ " + fmtMs(p.finMs);
    if (fEst) fEst.textContent = p.estado + " · " + fmtUsd(p.costePagadoUSD);
    if (fNot) fNot.textContent = p.nota;
  }

  function copiarTexto(texto, alTerminar) {
    if (!texto) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(function(){ alTerminar(true); }, function(){ alTerminar(false); });
      return;
    }
    try {
      var ta = document.createElement("textarea");
      ta.value = texto;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      alTerminar(Boolean(ok));
    } catch (e) {
      alTerminar(false);
    }
  }

  document.addEventListener("input", function(ev) {
    var target = ev.target;
    if (!target || !target.getAttribute) return;
    var tlId = target.getAttribute("data-tl-scrub");
    if (!tlId) return;
    var tl = timelines.get(tlId);
    if (!tl || !tl.pasos || tl.pasos.length === 0) return;
    var val = Number(target.value) || 0;
    var idx = tl.pasos.length - 1;
    for (var i = 0; i < tl.pasos.length; i++) {
      if (val <= tl.pasos[i].finMs) { idx = i; break; }
    }
    actualizarTimeline(tlId, idx, val);
  });

  document.addEventListener("click", function(ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("button") : null;
    if (!el) return;

    var tlId = el.getAttribute("data-tl-id");
    if (tlId !== null) {
      var idx = Number(el.getAttribute("data-tl-paso")) || 0;
      var tl = timelines.get(tlId);
      if (tl && tl.pasos[idx]) {
        var ranges = porAtributo("data-tl-scrub", tlId);
        if (ranges[0]) ranges[0].value = String(tl.pasos[idx].inicioMs);
        actualizarTimeline(tlId, idx, tl.pasos[idx].inicioMs);
      }
      return;
    }

    var orden = el.getAttribute("data-copiar-orden");
    if (orden !== null && !el.disabled) {
      var estado = el.parentNode ? el.parentNode.querySelector(".copiado-estado") : null;
      copiarTexto(orden, function(ok) {
        if (estado) {
          estado.textContent = ok ? "Orden copiada al portapapeles" : "Orden lista para copiar manualmente";
        } else {
          el.textContent = ok ? "Copiada" : "Seleccionable";
        }
      });
      return;
    }

    var ruta = el.getAttribute("data-inspeccionar-ruta");
    if (ruta) {
      var linea = el.getAttribute("data-inspeccionar-linea") || "";
      var cmd = "esme-dirigir inspeccionar " + ruta + (linea ? ":" + linea : "");
      var panel = document.querySelector('[data-inspector-panel="activo"]');
      if (!panel) return;
      var nOrden = panel.querySelector("[data-inspector-orden]");
      var nRes = panel.querySelector("[data-inspector-resumen]");
      var nFrag = panel.querySelector("[data-inspector-fragmento]");
      var nBtn = panel.querySelector("[data-copiar-inspector]");
      if (nOrden) nOrden.textContent = cmd;
      if (nBtn) {
        nBtn.setAttribute("data-copiar-orden", cmd);
        nBtn.textContent = "Copiar orden";
      }
      var claveLinea = linea ? ruta + ":" + linea : ruta;
      var info = inspeccion.get(claveLinea) || inspeccion.get(ruta);
      if (nRes) nRes.textContent = info && info.resumen ? info.resumen : ("Ruta verificada: " + ruta + (linea ? " (línea " + linea + ")" : ""));
      if (nFrag) nFrag.textContent = info && info.fragmento ? info.fragmento : ("Acción tipada inspeccionar-archivo -> " + ruta + (linea ? ":" + linea : ""));
    }
  });
})();
`;

/**
 * Valida una superficie A2UI contra el catálogo cerrado de Esme y genera un archivo HTML autónomo
 * de cabina interactiva (0 red externa, CSP estricta, 0 animaciones infinitas en reposo).
 */
export function renderizarSuperficieA2UIHtml(
  superficieEntrada: unknown,
  opciones: OpcionesVisorA2UI = {},
): string {
  const validacion = validarSuperficieA2UI(superficieEntrada);
  if (!validacion.ok) {
    throw new Error(`superficie A2UI inválida: ${validacion.errores.join("; ")}`);
  }
  validarOpciones(opciones);

  const superficie = validacion.superficie;
  const procDe = (c: ComponenteA2UI): ProcedenciaVisual | undefined =>
    leerPropio(opciones.procedenciaPorComponente, c.id) ?? leerPropio(opciones.procedenciaPorComponente, c.tipo);

  const fichas: FichaVeredicto[] = [];
  const botones: BotonDecisionRecibo[] = [];
  const lineas: LineaTiempoMultiIA[] = [];
  const comparadores: ComparadorCasas[] = [];
  const mapas: MapaRoturasDiff[] = [];
  const nodos: SaludNodoRemoto[] = [];
  const recuerdos: RecuerdoConProcedencia[] = [];

  for (const c of superficie.componentes) {
    switch (c.tipo) {
      case "FichaVeredicto": fichas.push(c); break;
      case "BotonDecisionRecibo": botones.push(c); break;
      case "LineaTiempoMultiIA": lineas.push(c); break;
      case "ComparadorCasas": comparadores.push(c); break;
      case "MapaRoturasDiff": mapas.push(c); break;
      case "SaludNodoRemoto": nodos.push(c); break;
      case "RecuerdoConProcedencia": recuerdos.push(c); break;
    }
  }

  const comparacionBrazos = opciones.comparacionBrazos ?? (opciones.ensayo ? comparacionDesdeEnsayo(opciones.ensayo) : undefined);
  const timelinesDatos: [string, ReturnType<typeof renderLineaTiempo>["datos"]][] = [];

  const fichasHtml = fichas.map((f) => renderFichaVeredicto(f, procDe(f))).join("\n");
  const botonesHtml = botones.length > 0
    ? renderBotonesDecision(
        botones,
        opciones.ordenesDecision,
        leerPropio(opciones.procedenciaPorComponente, "BotonDecisionRecibo") ?? procDe(botones[0]!),
      )
    : "";

  const heroHtml = fichasHtml && botonesHtml
    ? `<div class="rejilla-hero">${fichasHtml}${botonesHtml}</div>`
    : `${fichasHtml}${botonesHtml}`;

  const lineasHtml = lineas.map((lt) => {
    const r = renderLineaTiempo(lt, procDe(lt));
    timelinesDatos.push([lt.id, r.datos]);
    return r.html;
  }).join("\n");

  const comparadoresHtml = comparadores.map((comp, idx) =>
    renderComparadorCasas(comp, idx === 0 ? comparacionBrazos : undefined, procDe(comp)),
  ).join("\n");

  const mapasHtml = mapas.map((m) => renderMapaRoturas(m, opciones.inspeccionPorRuta, procDe(m))).join("\n");
  const lateralHtml = [
    ...nodos.map((n) => renderSaludNodo(n, procDe(n))),
    ...recuerdos.map((r) => renderRecuerdoProcedencia(r, procDe(r))),
  ].join("\n");

  const inferiorHtml = mapasHtml && lateralHtml
    ? `<div class="rejilla-inferior">${mapasHtml}<div class="columna-lateral">${lateralHtml}</div></div>`
    : `${mapasHtml}${lateralHtml}`;

  const fuentesCss = cargarFuentesCss(opciones.embeberFuentes ?? true, opciones.rutaFuentes);
  const datosCliente = {
    timelines: timelinesDatos,
    inspeccion: opciones.inspeccionPorRuta ? Object.entries(opciones.inspeccionPorRuta) : [],
  };

  const pieNotas = opciones.notasPie && opciones.notasPie.length > 0
    ? opciones.notasPie.map((n) => `<span>${escHtml(n)}</span>`).join(" · ")
    : `Superficie validada ${escHtml(superficie.id)} · origen ${escHtml(superficie.origen.tipo)}:${escHtml(superficie.origen.referenciaId)}`;

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta http-equiv="Content-Security-Policy" content="${CSP_VISOR_A2UI}">
<title>${escHtml(superficie.titulo)} · Esme A2UI</title>
<style>
${fuentesCss}
${ESTILO_CABINA}
</style>
</head>
<body>
<main class="cabina">
  <header class="barra-sup">
    <div class="barra-izq">
      <span class="kicker">ESME · CONSOLA DE CABINA A2UI · v${superficie.version} · ${escHtml(superficie.origen.referenciaId)}</span>
      <h1>${escHtml(superficie.titulo)}</h1>
      ${opciones.subtitulo ? `<p class="subtitulo">${escHtml(opciones.subtitulo)}</p>` : ""}
    </div>
    <div class="barra-telemetria">
      ${insigniaProcedencia(opciones.procedenciaGlobal)}
      <span class="chip-seg"><strong>0 %</strong> CPU REPOSO</span>
      <span class="chip-seg"><strong>0</strong> RED EXTERNA</span>
      <span class="chip-seg">CATÁLOGO <strong>${superficie.componentes.length}</strong> PIEZAS</span>
    </div>
  </header>
  ${heroHtml}
  ${lineasHtml}
  ${comparadoresHtml}
  ${inferiorHtml}
  <footer class="pie">
    <div>${pieNotas}</div>
    <div class="num">CSP estricta · 7 componentes cerrados · 5 acciones tipadas · 0 animaciones infinitas</div>
  </footer>
</main>
<script id="esme-a2ui-datos" type="application/json">${escJsonScript(datosCliente)}</script>
<script>${SCRIPT_CABINA}</script>
</body>
</html>
`;
}

/**
 * Construye la superficie A2UI completa del escaparate «Esme v2 Organismo» combinando:
 * - Datos 100 % reales de `recibos/cerrojo/recibo.json` y `tres-brazos/datos.json`.
 * - Tarjetas de `SaludNodoRemoto` y `RecuerdoConProcedencia` explícitamente etiquetadas como ejemplo ilustrativo.
 */
export function construirOrganismoDesdeDatosReales(
  reciboCerrojo: ReciboDirigir,
  datosTresBrazos: DatosTresBrazosReales,
): { readonly superficie: SuperficieA2UI; readonly opciones: OpcionesVisorA2UI } {
  const base = reciboASuperficieA2UI(reciboCerrojo);

  const nodoEjemplo: SaludNodoRemoto = {
    tipo: "SaludNodoRemoto",
    id: "nodo-remoto-ejemplo",
    nodoId: "nodo-ssh-bwrap-01",
    etiqueta: "Nodo remoto SSH aislado (ejemplo ilustrativo)",
    estado: "saludable",
    latenciaMs: 18,
    ultimoLatido: `${datosTresBrazos.generado}T01:45:00Z`,
    aislamiento: "SSH solo llave · BatchMode=yes · bwrap --unshare-net",
    tareasActivas: 2,
  };

  const recuerdoEjemplo: RecuerdoConProcedencia = {
    tipo: "RecuerdoConProcedencia",
    id: "recuerdo-procedencia-ejemplo",
    recuerdoId: "mem-cerrojo-regla-01",
    resumen: "Ejemplo ilustrativo de memoria viva con procedencia: tras el ensayo de 3 brazos (90,8 % lista vs 84,0 % dir, p=0,0078), entregar la lista de roturas sin forzar bucle largo mejora fuera de muestra y recorta tiempo total.",
    fuente: `tres-brazos/datos.json + recibo ${reciboCerrojo.id}`,
    fecha: datosTresBrazos.generado,
    confianza: 0.91,
    archivoRelativo: "src/sesiones/cerrojo.ts",
    accionInspeccion: { tipo: "inspeccionar-archivo", ruta: "src/sesiones/cerrojo.ts", linea: 15 },
  };

  const superficie: SuperficieA2UI = {
    ...base,
    id: "esme-v2-organismo",
    titulo: "Esme v2 · Consola del Organismo (3 brazos + recibo cerrojo)",
    componentes: [...base.componentes, nodoEjemplo, recuerdoEjemplo],
  };

  const ordenesDecision: Record<string, string> = {};
  for (const d of reciboCerrojo.decisiones) {
    ordenesDecision[d.id] = d.orden;
  }

  const tot = datosTresBrazos.totales;
  const costeTot = datosTresBrazos.coste?.total;
  const brazosOrden: readonly { readonly id: string; readonly destacado?: boolean }[] = [
    { id: "base" },
    { id: "dir" },
    { id: "solo" },
    { id: "lista", destacado: true },
    { id: "todos" },
  ];

  const brazos: BrazoComparadoVisor[] = brazosOrden
    .filter((b) => tot[b.id] !== undefined)
    .map((b) => {
      const m = tot[b.id]!;
      const c = costeTot?.[b.id];
      return {
        id: b.id,
        etiqueta: `${datosTresBrazos.brazos[b.id] ?? b.id} (${b.id})`,
        atrapadas: m.atrapadas,
        juzgadas: m.juzgadas,
        porcentaje: m.porcentaje,
        wilson: m.wilson,
        costeUSD: c ? c.costeTablaUSD : null,
        segundos: c ? c.segundos : null,
        destacado: b.destacado,
        procedencia: "real",
      };
    });

  const extraerContraste = (clave: string, resumen: string): ContrasteMcNemarVisor | null => {
    const p = datosTresBrazos.pares[clave];
    if (!p) return null;
    return {
      etiqueta: clave,
      soloA: p.total.soloA,
      soloB: p.total.soloB,
      comunes: p.total.comunes,
      pValor: p.total.p,
      resumen,
    };
  };

  const contrastesMcNemar = [
    extraerContraste("lista frente a dir", "Ganancia significativa fuera de muestra: +8 roturas atrapadas con 0 regresiones (p < 0,05)."),
    extraerContraste("lista frente a base", "Salto de 73,9 % a 90,8 % (+20 atrapadas, 0 perdidas) sobre 119 roturas reservadas."),
    extraerContraste("lista frente a solo", "Diferencia a favor de lista (+4 frente a 1), aún sin significación estadística."),
  ].filter((x): x is ContrasteMcNemarVisor => x !== null);

  const parListaDir = datosTresBrazos.pares["lista frente a dir"];
  const porTarea: DesgloseTareaVisor[] = datosTresBrazos.tareas.map((t) => {
    const pt = datosTresBrazos.porTarea[t.nombre]!;
    const pItem = parListaDir?.porTarea.find((x) => x.tarea === t.nombre);
    return {
      tarea: t.nombre,
      archivo: t.archivo,
      basePct: pt.base?.porcentaje ?? 0,
      dirPct: pt.dir?.porcentaje ?? 0,
      soloPct: pt.solo?.porcentaje ?? 0,
      listaPct: pt.lista?.porcentaje ?? 0,
      pListaVsDir: pItem?.p ?? 1,
    };
  });

  const inspeccionPorRuta: Record<string, ContextoInspeccionArchivo> = {
    "src/sesiones/cerrojo.ts": {
      resumen: "Medición real fuera de muestra en recibos/cerrojo/recibo.json: subió de 22/34 (64,7 %) a 30/34 (88,2 %, Wilson 73,4 %–95,3 %).",
      fragmento: "src/sesiones/cerrojo.ts · 4 roturas vivas fuera de muestra:\n  L15  borrar asignación: this.name = \"CerrojoOcupado\";\n  L15  cambiar cadena:    this.name = \"CerrojoOcupado_x\";\n  L58  borrar llamada:    sostenidos.delete(ruta);\n  L75  borrar llamada:    mkdirSync(path.dirname(ruta), { recursive: true, mode: 0o700 });",
    },
    "src/sesiones/cerrojo.ts:15": {
      resumen: "Rotura viva fuera de muestra (recibos/cerrojo/recibo.json · línea 15): ninguna prueba comprueba el nombre exacto de la clase de error CerrojoOcupado.",
      fragmento: "ahora: this.name = \"CerrojoOcupado\";\nrota:  this.name = \"CerrojoOcupado_x\";  (o línea borrada)",
    },
    "src/sesiones/cerrojo.ts:58": {
      resumen: "Rotura viva fuera de muestra (recibos/cerrojo/recibo.json · línea 58): borrar sostenidos.delete(ruta) no hizo fallar ninguna prueba.",
      fragmento: "ahora: sostenidos.delete(ruta);\nrota:  (línea borrada)",
    },
    "src/sesiones/cerrojo.ts:75": {
      resumen: "Rotura viva fuera de muestra (recibos/cerrojo/recibo.json · línea 75): borrar mkdirSync(path.dirname(ruta), ...) no fue atrapado por pruebas existentes.",
      fragmento: "ahora: mkdirSync(path.dirname(ruta), { recursive: true, mode: 0o700 });\nrota:  (línea borrada)",
    },
    "pruebas/cerrojo-refuerzo.test.ts": {
      resumen: "Archivo añadido en el cambio real del recibo (+77 líneas, 0 eliminadas).",
      fragmento: "pruebas/cerrojo-refuerzo.test.ts · añadido por claude-code/haiku en intento #1.",
    },
    "pruebas/cerrojo-refuerzo-simulado.test.ts": {
      resumen: "Archivo añadido en el cambio real del recibo (+160 líneas) y corregido en intento #2 (pidMuerto).",
      fragmento: "pruebas/cerrojo-refuerzo-simulado.test.ts · añadido en intento #1, arreglado en intento #2.",
    },
    "pruebas/ayudas/tomar-y-salir.ts": {
      resumen: "Ayuda añadida en el cambio real del recibo (+5 líneas).",
      fragmento: "pruebas/ayudas/tomar-y-salir.ts · auxiliar para pruebas de cerrojo entre procesos.",
    },
  };

  const opciones: OpcionesVisorA2UI = {
    subtitulo: "Datos medidos hoy (tres-brazos/datos.json + recibos/cerrojo/recibo.json) con separación explícita entre medición real y ejemplos ilustrativos.",
    procedenciaGlobal: { tipo: "real", etiqueta: `medido ${datosTresBrazos.generado}` },
    procedenciaPorComponente: {
      FichaVeredicto: { tipo: "real", etiqueta: "recibos/cerrojo/recibo.json" },
      LineaTiempoMultiIA: { tipo: "real", etiqueta: "recibos/cerrojo/recibo.json" },
      ComparadorCasas: { tipo: "real", etiqueta: "recibos/cerrojo/recibo.json + tres-brazos/datos.json" },
      MapaRoturasDiff: { tipo: "real", etiqueta: "recibos/cerrojo/recibo.json" },
      BotonDecisionRecibo: { tipo: "real", etiqueta: "órdenes exactas del recibo" },
      "nodo-remoto-ejemplo": { tipo: "ejemplo", etiqueta: "tarjeta ilustrativa de nodo remoto" },
      "recuerdo-procedencia-ejemplo": { tipo: "ejemplo", etiqueta: "tarjeta ilustrativa de memoria" },
    },
    ordenesDecision,
    comparacionBrazos: {
      titulo: "Ensayo de tres brazos fuera de muestra (119 roturas reservadas en 3 módulos)",
      subtitulo: "lista (90,8 %) supera a dir (84,0 %) con McNemar exacto p = 0,0078 y a solo (88,2 %) sin regresiones.",
      liston: 0.8,
      procedencia: { tipo: "real", etiqueta: "tres-brazos/datos.json" },
      brazos,
      contrastesMcNemar,
      porTarea,
    },
    inspeccionPorRuta,
    notasPie: [
      `Fuentes reales: nueva/dirigir-demostracion/tres-brazos/datos.json (${datosTresBrazos.generado}) y recibos/cerrojo/recibo.json (${reciboCerrojo.id})`,
      "Tarjetas marcadas en ámbar (EJEMPLO ILUSTRATIVO) muestran el contrato visual de SaludNodoRemoto y RecuerdoConProcedencia sin presentarlas como telemetría en vivo",
    ],
  };

  return { superficie, opciones };
}
