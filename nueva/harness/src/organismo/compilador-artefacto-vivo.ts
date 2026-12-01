// Ronda 27 (v3.27.0) — Compilador Seguro de Artefactos Interactivos Vivos (estilo Claude Artifacts CSP-locked).
// Garantías de seguridad fail-closed:
//  - HTML 100 % autocontenido sin red externa (`connect-src 'none'`, `default-src 'none'`, `form-action 'none'`, `base-uri 'none'`).
//  - Escape estricto anti-XSS en HTML (`escaparHtmlArtefacto`) y en datos JSON embebidos en `<script>`
//    (`serializarJsonSeguroScript`, escapando `</script` como `<\/script` y `<` / `>` / `&` como `\u003c` / `\u003e` / `\u0026`).
//  - Construcción del DOM 100 % con `createElement` / `createElementNS` / `textContent` (0 `innerHTML`, 0 `eval`, 0 `on*=`, 0 `fetch`).
//  - Estética Obsidiana / Atardecer cálido (`#120F0D`, `#F6F1EA`, acento `#F07336`), 0 animaciones `infinite`.
//  - Redacción profunda de secretos y caracteres de control/bidi antes de renderizar cualquier cadena.

import { createHash } from "node:crypto";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";

export const VERSION_COMPILADOR_ARTEFACTO_V3 = "3.27.0" as const;

export const CSP_ESTRICTA_ARTEFACTO_V3 =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';" as const;

export type TipoArtefactoInteractivoV3 =
  | "simulador-financiero"
  | "matriz-investigacion"
  | "tablero-comparativo";

export interface PerspectivaArtefactoStormV3 {
  readonly id: string;
  readonly rol: string;
  readonly enfoque: "tecnica" | "economica" | "riesgos" | "usuario";
  readonly preguntasClave: readonly string[];
  readonly hallazgos: readonly string[];
  readonly citasIndices: readonly number[];
}

export interface ContradiccionArtefactoV3 {
  readonly id: string;
  readonly tema: string;
  readonly posturaA: string;
  readonly fuenteA: string;
  readonly posturaB: string;
  readonly fuenteB: string;
  readonly severidad: "alta" | "media";
  readonly criterioResolucion: string;
}

export interface CitaArtefactoV3 {
  readonly id?: string;
  readonly indice: number;
  readonly titulo: string;
  readonly url: string;
  readonly extracto: string;
  readonly dominio?: string;
  readonly fechaIso?: string;
}

export interface BarraTableroComparativoV3 {
  readonly etiqueta: string;
  readonly valor: number;
  readonly categoria?: string;
}

export interface EntradaSimuladorFinancieroV3 {
  readonly tipo: "simulador-financiero";
  readonly titulo?: string;
  readonly descripcion?: string;
  readonly moneda?: string;
  readonly ingresos: number;
  readonly costos: number;
  readonly impuestoPct?: number;
  readonly tokenOculto?: string;
}

export interface EntradaMatrizInvestigacionV3 {
  readonly tipo: "matriz-investigacion";
  readonly titulo?: string;
  readonly descripcion?: string;
  readonly tema: string;
  readonly estadoWeb?: "web-vivo" | "sin-red" | "no-solicitada";
  readonly perspectivas: readonly PerspectivaArtefactoStormV3[];
  readonly contradicciones: readonly ContradiccionArtefactoV3[];
  readonly citas: readonly CitaArtefactoV3[];
  readonly tokenOculto?: string;
}

export interface EntradaTableroComparativoV3 {
  readonly tipo: "tablero-comparativo";
  readonly titulo: string;
  readonly descripcion?: string;
  readonly unidad: string;
  readonly barras: readonly BarraTableroComparativoV3[];
  readonly tokenOculto?: string;
}

export type EntradaCompiladorArtefactoV3 =
  | EntradaSimuladorFinancieroV3
  | EntradaMatrizInvestigacionV3
  | EntradaTableroComparativoV3;

export interface ArtefactoInteractivoCompiladoV3 {
  readonly id: string;
  readonly tipo: TipoArtefactoInteractivoV3;
  readonly titulo: string;
  readonly descripcion: string;
  readonly html: string;
  readonly veredictoDominio: string;
  readonly sha256: string;
  readonly cspEstricta: true;
}

const RE_CONTROLES_Y_BIDI =
  /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RE_ANSI =
  /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const RE_RUTA_USUARIO_LOCAL = /(?:\/home|\/Users)\/[^/\s"'<>]+/g;

function sanearTextoArtefacto(
  valor: unknown,
  maxChars: number,
  tokenOculto?: string,
): string {
  let texto = String(valor ?? "")
    .replace(RE_ANSI, "")
    .replace(RE_CONTROLES_Y_BIDI, " ")
    .replace(/\s+/g, " ")
    .trim();

  texto = redactarSecretosPuenteCasas(texto);
  texto = texto.replace(RE_RUTA_USUARIO_LOCAL, "~");

  if (tokenOculto && tokenOculto.length >= 8 && texto.includes(tokenOculto)) {
    texto = texto.split(tokenOculto).join("[SECRETO_REDACTADO]");
  }

  return texto.slice(0, maxChars);
}

/** Escape HTML estricto anti-XSS (cubre etiquetas, atributos y comillas invertidas). */
export function escaparHtmlArtefacto(texto: string): string {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
}

/**
 * Serializa datos JSON para incrustar dentro de `<script>` con defensa anti-XSS:
 * escapa `</script` como `<\/script`, además de `<`, `>`, `&`, U+2028 y U+2029.
 */
export function serializarJsonSeguroScript(valor: unknown): string {
  const crudo = JSON.stringify(valor) ?? "null";
  return crudo
    .replace(/<\/script/gi, "<\\/script")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function numeroFinitoAcotado(
  valor: unknown,
  defecto: number,
  min: number,
  max: number,
): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  if (!Number.isFinite(n)) return defecto;
  return Math.max(min, Math.min(max, n));
}

function sanearUrlSoloVisual(urlCruda: unknown, tokenOculto?: string): string {
  const limpia = sanearTextoArtefacto(urlCruda, 360, tokenOculto);
  if (!limpia) return "";
  try {
    const parsed = new URL(limpia);
    if (parsed.protocol !== "https:") return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

const ESTILOS_OBSIDIANA_COMUNES = `
:root {
  --bg: #120F0D;
  --surface: #1B1613;
  --surface-2: #241D18;
  --border: rgba(246, 241, 234, 0.13);
  --border-strong: rgba(240, 115, 54, 0.42);
  --ink: #F6F1EA;
  --ink-muted: rgba(246, 241, 234, 0.72);
  --ink-soft: rgba(246, 241, 234, 0.52);
  --accent: #F07336;
  --accent-soft: rgba(240, 115, 54, 0.16);
  --ok: #34D399;
  --ok-soft: rgba(52, 211, 153, 0.14);
  --warn: #FBBF24;
  --warn-soft: rgba(251, 191, 36, 0.15);
  --danger: #F87171;
  --danger-soft: rgba(248, 113, 113, 0.16);
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.shell {
  max-width: 960px;
  margin: 0 auto;
  padding: 20px 18px 28px;
}
.hero {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 18px;
}
.eyebrow {
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--accent);
  font-weight: 700;
  margin: 0 0 4px;
}
h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  color: var(--ink);
  line-height: 1.25;
}
.sub {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--ink-muted);
}
.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink-muted);
  white-space: nowrap;
}
.badge-accent {
  border-color: var(--border-strong);
  background: var(--accent-soft);
  color: #FFAD82;
}
.badge-ok {
  border-color: rgba(52, 211, 153, 0.35);
  background: var(--ok-soft);
  color: #6EE7B7;
}
.badge-warn {
  border-color: rgba(251, 191, 36, 0.35);
  background: var(--warn-soft);
  color: #FDE68A;
}
.badge-danger {
  border-color: rgba(248, 113, 113, 0.4);
  background: var(--danger-soft);
  color: #FCA5A5;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 16px;
  margin-bottom: 14px;
}
.grid-kpi {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.kpi {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px;
}
.kpi-label {
  font-size: 11.5px;
  color: var(--ink-soft);
  margin-bottom: 4px;
}
.kpi-val {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 18px;
  font-weight: 700;
  color: var(--ink);
}
.kpi-val.accent { color: var(--accent); }
.kpi-val.ok { color: var(--ok); }
.kpi-val.danger { color: var(--danger); }
.kpi-note {
  font-size: 11px;
  color: var(--ink-soft);
  margin-top: 3px;
}
.control-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px 12px;
  align-items: center;
  margin-bottom: 12px;
}
.control-row label {
  font-size: 13px;
  color: var(--ink-muted);
  font-weight: 500;
}
.control-row .val-pill {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--accent);
}
input[type="range"] {
  grid-column: 1 / -1;
  width: 100%;
  accent-color: var(--accent);
  cursor: pointer;
}
.btn-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
button.ctrl-btn {
  appearance: none;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--ink-muted);
  font-size: 12.5px;
  font-weight: 600;
  padding: 7px 12px;
  border-radius: 9px;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
button.ctrl-btn:hover {
  border-color: var(--border-strong);
  color: var(--ink);
}
button.ctrl-btn.active {
  background: var(--accent);
  border-color: var(--accent);
  color: #120F0D;
}
.section-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.list-clean {
  margin: 0;
  padding-left: 18px;
  color: var(--ink-muted);
  font-size: 13px;
}
.list-clean li { margin-bottom: 6px; }
.split-2 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 10px;
}
.sub-card {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
}
.sub-card h4 {
  margin: 0 0 6px;
  font-size: 12.5px;
  color: var(--ink);
}
.sub-card p {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-muted);
}
.mono-url {
  display: inline-block;
  margin-top: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  color: var(--ink-soft);
  word-break: break-all;
}
.svg-wrap {
  width: 100%;
  overflow-x: auto;
}
.foot-note {
  margin-top: 16px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
  font-size: 11px;
  color: var(--ink-soft);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
}
`;

function envolverDocumentoHtmlSeguro(params: {
  readonly tituloEscapado: string;
  readonly cuerpoHtml: string;
  readonly scriptInterno: string;
}): string {
  return [
    "<!doctype html>",
    '<html lang="es">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="referrer" content="no-referrer">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP_ESTRICTA_ARTEFACTO_V3}">`,
    `<title>${params.tituloEscapado}</title>`,
    `<style>${ESTILOS_OBSIDIANA_COMUNES}</style>`,
    "</head>",
    "<body>",
    params.cuerpoHtml,
    "<script>",
    params.scriptInterno,
    "</script>",
    "</body>",
    "</html>",
  ].join("\n");
}

function compilarSimuladorFinanciero(
  entrada: EntradaSimuladorFinancieroV3,
): {
  readonly titulo: string;
  readonly descripcion: string;
  readonly html: string;
  readonly veredictoDominio: string;
} {
  const tok = entrada.tokenOculto;
  const titulo =
    sanearTextoArtefacto(entrada.titulo, 160, tok) ||
    "Simulador de Sensibilidad Financiera";
  const descripcion =
    sanearTextoArtefacto(entrada.descripcion, 280, tok) ||
    "Ajusta variaciones de ingresos (±40 %), costos (±40 %) e impuestos (0–40 %) para recalcular utilidad neta, margen y punto de equilibrio en vivo.";
  const moneda = sanearTextoArtefacto(entrada.moneda ?? "$", 8, tok) || "$";
  const ingresos = numeroFinitoAcotado(entrada.ingresos, 100_000, 0, 1e12);
  const costos = numeroFinitoAcotado(entrada.costos, 60_000, 0, 1e12);
  const impuestoPct = numeroFinitoAcotado(entrada.impuestoPct, 0, 0, 40);

  const payload = {
    titulo,
    moneda,
    ingresosBase: ingresos,
    costosBase: costos,
    impuestoBase: impuestoPct,
  };

  const tituloEsc = escaparHtmlArtefacto(titulo);
  const descEsc = escaparHtmlArtefacto(descripcion);
  const impInicialStr = String(Math.round(impuestoPct));

  const cuerpoHtml = `
<main class="shell" data-artefacto-tipo="simulador-financiero">
  <header class="hero">
    <div>
      <p class="eyebrow">Esme Lienzo Vivo · Simulador Financiero</p>
      <h1>${tituloEsc}</h1>
      <p class="sub">${descEsc}</p>
    </div>
    <span class="badge badge-accent">CSP estricta · 0 red externa</span>
  </header>

  <section class="grid-kpi" aria-live="polite">
    <article class="kpi">
      <div class="kpi-label">Utilidad neta</div>
      <div class="kpi-val ok" id="kpi-utilidad">--</div>
      <div class="kpi-note" id="kpi-ebitda">Antes de impuestos: --</div>
    </article>
    <article class="kpi">
      <div class="kpi-label">Margen neto</div>
      <div class="kpi-val accent" id="kpi-margen">--</div>
      <div class="kpi-note" id="kpi-impuesto">Impuesto aplicado: --</div>
    </article>
    <article class="kpi">
      <div class="kpi-label">Punto de equilibrio</div>
      <div class="kpi-val" id="kpi-equilibrio">--</div>
      <div class="kpi-note" id="kpi-cobertura">Cobertura: --</div>
    </article>
    <article class="kpi">
      <div class="kpi-label">Ingresos vs Costos</div>
      <div class="kpi-val" id="kpi-ingresos">--</div>
      <div class="kpi-note" id="kpi-costos">Costos: --</div>
    </article>
  </section>

  <section class="card" aria-label="Controles de sensibilidad">
    <h2 class="section-title">
      <span>Parámetros de sensibilidad en vivo</span>
      <button type="button" class="ctrl-btn" id="btn-reset-sim">Restablecer base</button>
    </h2>

    <div class="control-row">
      <label for="slider-ingresos">Variación de ingresos (±40 %)</label>
      <span class="val-pill" id="val-ingresos">0 %</span>
      <input type="range" id="slider-ingresos" min="-40" max="40" step="1" value="0">
    </div>

    <div class="control-row">
      <label for="slider-costos">Variación de costos (±40 %)</label>
      <span class="val-pill" id="val-costos">0 %</span>
      <input type="range" id="slider-costos" min="-40" max="40" step="1" value="0">
    </div>

    <div class="control-row">
      <label for="slider-impuesto">Tasa de impuesto (0–40 %)</label>
      <span class="val-pill" id="val-impuesto">${escaparHtmlArtefacto(impInicialStr)} %</span>
      <input type="range" id="slider-impuesto" min="0" max="40" step="1" value="${escaparHtmlArtefacto(impInicialStr)}">
    </div>
  </section>

  <section class="card" aria-label="Desglose visual SVG">
    <h2 class="section-title"><span>Desglose financiero proporcional (SVG)</span></h2>
    <div class="svg-wrap">
      <svg id="svg-finanzas" viewBox="0 0 640 210" width="100%" height="210" role="img" aria-label="Gráfico comparativo financiero"></svg>
    </div>
  </section>

  <footer class="foot-note">
    <span>Ejecución local dentro de caja aislada · Cálculos deterministas en el cliente</span>
    <span>Compilador v${VERSION_COMPILADOR_ARTEFACTO_V3}</span>
  </footer>
</main>`;

  const scriptInterno = `(function() {
  "use strict";
  const DATOS = ${serializarJsonSeguroScript(payload)};
  const NS_SVG = "http://www.w3.org/2000/svg";
  const elIng = document.getElementById("slider-ingresos");
  const elCos = document.getElementById("slider-costos");
  const elImp = document.getElementById("slider-impuesto");
  const btnReset = document.getElementById("btn-reset-sim");
  const svg = document.getElementById("svg-finanzas");

  function fmtMoneda(n) {
    const signo = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    return signo + DATOS.moneda + abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function crearSvg(tag, attrs, texto) {
    const nodo = document.createElementNS(NS_SVG, tag);
    for (const k of Object.keys(attrs)) {
      nodo.setAttribute(k, String(attrs[k]));
    }
    if (texto !== undefined) nodo.textContent = String(texto);
    return nodo;
  }

  function recalcular() {
    const dIng = Number(elIng.value) || 0;
    const dCos = Number(elCos.value) || 0;
    const impPct = Math.max(0, Math.min(40, Number(elImp.value) || 0));

    document.getElementById("val-ingresos").textContent = (dIng > 0 ? "+" : "") + dIng + " %";
    document.getElementById("val-costos").textContent = (dCos > 0 ? "+" : "") + dCos + " %";
    document.getElementById("val-impuesto").textContent = impPct + " %";

    const ingresos = DATOS.ingresosBase * (1 + dIng / 100);
    const costos = DATOS.costosBase * (1 + dCos / 100);
    const utilidadBruta = ingresos - costos;
    const impuesto = utilidadBruta > 0 ? utilidadBruta * (impPct / 100) : 0;
    const utilidadNeta = utilidadBruta - impuesto;
    const margenPct = ingresos > 0 ? (utilidadNeta / ingresos) * 100 : 0;
    const equilibrio = costos;
    const cobertura = costos > 0 ? (ingresos / costos) : (ingresos > 0 ? Infinity : 0);
    const margenSeguridadPct = ingresos > 0 ? ((ingresos - equilibrio) / ingresos) * 100 : 0;

    const kpiUtil = document.getElementById("kpi-utilidad");
    kpiUtil.textContent = fmtMoneda(utilidadNeta);
    kpiUtil.className = "kpi-val " + (utilidadNeta >= 0 ? "ok" : "danger");
    document.getElementById("kpi-ebitda").textContent = "Antes de impuestos: " + fmtMoneda(utilidadBruta);

    const kpiMargen = document.getElementById("kpi-margen");
    kpiMargen.textContent = margenPct.toFixed(2) + " %";
    kpiMargen.className = "kpi-val " + (margenPct >= 0 ? "accent" : "danger");
    document.getElementById("kpi-impuesto").textContent = "Impuesto (" + impPct + "%): " + fmtMoneda(impuesto);

    document.getElementById("kpi-equilibrio").textContent = fmtMoneda(equilibrio);
    document.getElementById("kpi-cobertura").textContent = Number.isFinite(cobertura)
      ? "Cobertura " + cobertura.toFixed(2) + "x · Seguridad " + margenSeguridadPct.toFixed(1) + "%"
      : "Sin costos registrados";

    document.getElementById("kpi-ingresos").textContent = fmtMoneda(ingresos);
    document.getElementById("kpi-costos").textContent = "Costos: " + fmtMoneda(costos);

    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const series = [
      { etiqueta: "Ingresos", valor: ingresos, color: "#F07336" },
      { etiqueta: "Costos", valor: costos, color: "#94A3B8" },
      { etiqueta: "Impuestos", valor: impuesto, color: "#FBBF24" },
      { etiqueta: "Utilidad neta", valor: utilidadNeta, color: utilidadNeta >= 0 ? "#34D399" : "#F87171" }
    ];
    const maxAbs = Math.max(1, ...series.map(function(s) { return Math.abs(s.valor); }));

    series.forEach(function(item, idx) {
      const y = 18 + idx * 46;
      const ancho = Math.max(4, Math.round((Math.abs(item.valor) / maxAbs) * 340));
      svg.appendChild(crearSvg("text", { x: 8, y: y + 18, fill: "#F6F1EA", "font-size": 13, "font-weight": 600 }, item.etiqueta));
      svg.appendChild(crearSvg("rect", { x: 132, y: y + 4, width: 340, height: 22, rx: 6, fill: "#241D18" }));
      svg.appendChild(crearSvg("rect", { x: 132, y: y + 4, width: ancho, height: 22, rx: 6, fill: item.color }));
      svg.appendChild(crearSvg("text", { x: 484, y: y + 19, fill: "#F6F1EA", "font-size": 12.5, "font-family": "ui-monospace, monospace" }, fmtMoneda(item.valor)));
    });
  }

  elIng.addEventListener("input", recalcular);
  elCos.addEventListener("input", recalcular);
  elImp.addEventListener("input", recalcular);
  btnReset.addEventListener("click", function() {
    elIng.value = "0";
    elCos.value = "0";
    elImp.value = String(Math.round(DATOS.impuestoBase));
    recalcular();
  });
  recalcular();
})();`;

  const html = envolverDocumentoHtmlSeguro({
    tituloEscapado: tituloEsc,
    cuerpoHtml,
    scriptInterno,
  });

  return {
    titulo,
    descripcion,
    html,
    veredictoDominio:
      "Verificado · Simulador financiero CSP estricta (connect-src 'none') · 0 red externa · anti-XSS",
  };
}

function compilarMatrizInvestigacion(
  entrada: EntradaMatrizInvestigacionV3,
): {
  readonly titulo: string;
  readonly descripcion: string;
  readonly html: string;
  readonly veredictoDominio: string;
} {
  const tok = entrada.tokenOculto;
  const tema = sanearTextoArtefacto(entrada.tema, 220, tok) || "Investigación Co-STORM";
  const titulo =
    sanearTextoArtefacto(entrada.titulo, 160, tok) ||
    `Explorador Co-STORM · ${tema.slice(0, 96)}`;
  const descripcion =
    sanearTextoArtefacto(entrada.descripcion, 280, tok) ||
    "Matriz interactiva multi-perspectiva con pestañas clicables, filtro de contradicciones y tarjetas de citas verificadas.";
  const citasEntrada = Array.isArray(entrada.citas) ? entrada.citas : [];
  const estadoWebValido =
    entrada.estadoWeb === "web-vivo" ||
    entrada.estadoWeb === "sin-red" ||
    entrada.estadoWeb === "no-solicitada"
      ? entrada.estadoWeb
      : citasEntrada.length > 0
        ? "web-vivo"
        : "sin-red";
  const estadoWeb = estadoWebValido;

  const ENFOQUES_VALIDOS = new Set(["tecnica", "economica", "riesgos", "usuario"]);
  const perspectivasLimpias = (Array.isArray(entrada.perspectivas) ? entrada.perspectivas : [])
    .filter((p): p is PerspectivaArtefactoStormV3 => Boolean(p) && typeof p === "object" && !Array.isArray(p))
    .slice(0, 8)
    .map((p, idx) => ({
      id: sanearTextoArtefacto(p.id, 60, tok) || `perspectiva-${idx + 1}`,
      rol: sanearTextoArtefacto(p.rol, 90, tok) || `Perspectiva ${idx + 1}`,
      enfoque: (typeof p.enfoque === "string" && ENFOQUES_VALIDOS.has(p.enfoque) ? p.enfoque : "tecnica") as
        | "tecnica"
        | "economica"
        | "riesgos"
        | "usuario",
      preguntasClave: (Array.isArray(p.preguntasClave) ? p.preguntasClave : [])
        .slice(0, 6)
        .map((q) => sanearTextoArtefacto(q, 240, tok))
        .filter((q) => q.length > 0),
      hallazgos: (Array.isArray(p.hallazgos) ? p.hallazgos : [])
        .slice(0, 8)
        .map((h) => sanearTextoArtefacto(h, 460, tok))
        .filter((h) => h.length > 0),
      citasIndices: (Array.isArray(p.citasIndices) ? p.citasIndices : [])
        .slice(0, 24)
        .map((n) => Math.floor(Number(n)))
        .filter((n) => Number.isInteger(n) && n > 0),
    }));

  const contradiccionesLimpias = (Array.isArray(entrada.contradicciones) ? entrada.contradicciones : [])
    .filter((c): c is ContradiccionArtefactoV3 => Boolean(c) && typeof c === "object" && !Array.isArray(c))
    .slice(0, 24)
    .map((c, idx) => ({
      id: sanearTextoArtefacto(c.id, 60, tok) || `contr-${idx + 1}`,
      tema: sanearTextoArtefacto(c.tema, 120, tok) || "Discrepancia detectada",
      posturaA: sanearTextoArtefacto(c.posturaA, 280, tok),
      fuenteA: sanearTextoArtefacto(c.fuenteA, 120, tok),
      posturaB: sanearTextoArtefacto(c.posturaB, 280, tok),
      fuenteB: sanearTextoArtefacto(c.fuenteB, 120, tok),
      severidad: c.severidad === "alta" ? "alta" : "media",
      criterioResolucion: sanearTextoArtefacto(c.criterioResolucion, 280, tok),
    }));

  const citasLimpias = citasEntrada
    .filter((c): c is CitaArtefactoV3 => Boolean(c) && typeof c === "object" && !Array.isArray(c))
    .slice(0, 24)
    .map((c, idx) => ({
      id: sanearTextoArtefacto(c.id ?? `cita-${idx + 1}`, 40, tok),
      indice: Number.isInteger(c.indice) && c.indice > 0 ? c.indice : idx + 1,
      titulo: sanearTextoArtefacto(c.titulo, 140, tok) || `Fuente ${idx + 1}`,
      url: sanearUrlSoloVisual(c.url, tok),
      extracto: sanearTextoArtefacto(c.extracto, 420, tok),
      dominio: sanearTextoArtefacto(c.dominio ?? "", 90, tok),
      fechaIso: sanearTextoArtefacto(c.fechaIso ?? "", 40, tok),
    }));

  const payload = {
    tema,
    estadoWeb,
    perspectivas: perspectivasLimpias,
    contradicciones: contradiccionesLimpias,
    citas: citasLimpias,
  };

  const tituloEsc = escaparHtmlArtefacto(titulo);
  const temaEsc = escaparHtmlArtefacto(tema);
  const descEsc = escaparHtmlArtefacto(descripcion);
  const badgeEstadoTexto =
    estadoWeb === "web-vivo"
      ? `Web verificada · ${citasLimpias.length} citas`
      : estadoWeb === "sin-red"
        ? "Modo sin-red · 0 citas inventadas"
        : "Búsqueda web no solicitada";
  const badgeEstadoClase = estadoWeb === "web-vivo" ? "badge-ok" : "badge-warn";

  const cuerpoHtml = `
<main class="shell" data-artefacto-tipo="matriz-investigacion">
  <header class="hero">
    <div>
      <p class="eyebrow">Esme Lienzo Vivo · Explorador Co-STORM</p>
      <h1>${tituloEsc}</h1>
      <p class="sub">${descEsc}</p>
    </div>
    <div class="btn-row">
      <span class="badge ${badgeEstadoClase}">${escaparHtmlArtefacto(badgeEstadoTexto)}</span>
      <span class="badge badge-accent">CSP estricta · 0 red</span>
    </div>
  </header>

  <section class="grid-kpi">
    <article class="kpi">
      <div class="kpi-label">Tema investigado</div>
      <div class="kpi-note" style="font-size:13px;color:var(--ink);font-weight:600">${temaEsc}</div>
    </article>
    <article class="kpi">
      <div class="kpi-label">Perspectivas</div>
      <div class="kpi-val accent">${perspectivasLimpias.length}</div>
      <div class="kpi-note">Descomposición ortogonal</div>
    </article>
    <article class="kpi">
      <div class="kpi-label">Contradicciones</div>
      <div class="kpi-val ${contradiccionesLimpias.length > 0 ? "danger" : "ok"}">${contradiccionesLimpias.length}</div>
      <div class="kpi-note">Cruces auditados</div>
    </article>
    <article class="kpi">
      <div class="kpi-label">Citas verificadas</div>
      <div class="kpi-val">${citasLimpias.length}</div>
      <div class="kpi-note">Anti-SSRF fail-closed</div>
    </article>
  </section>

  <section class="card" aria-label="Perspectivas Co-STORM">
    <h2 class="section-title"><span>Perspectivas expertas</span></h2>
    <div class="btn-row" role="tablist" id="tabs-perspectivas" aria-label="Selector de perspectivas"></div>
    <div id="panel-perspectiva" role="tabpanel" style="margin-top:14px"></div>
  </section>

  <section class="card" aria-label="Contradicciones detectadas">
    <h2 class="section-title">
      <span>Detector de contradicciones</span>
      <div class="btn-row" id="filtros-contradicciones" role="group" aria-label="Filtro por severidad">
        <button type="button" class="ctrl-btn active" data-sev="todas">Todas</button>
        <button type="button" class="ctrl-btn" data-sev="alta">Alta</button>
        <button type="button" class="ctrl-btn" data-sev="media">Media</button>
      </div>
    </h2>
    <div id="lista-contradicciones"></div>
  </section>

  <section class="card" aria-label="Citas verificadas">
    <h2 class="section-title"><span>Mapa de citas verificadas</span></h2>
    <div id="lista-citas" class="split-2"></div>
  </section>

  <footer class="foot-note">
    <span>Explorador Co-STORM autocontenido · Cero peticiones de red externa</span>
    <span>Compilador v${VERSION_COMPILADOR_ARTEFACTO_V3}</span>
  </footer>
</main>`;

  const scriptInterno = `(function() {
  "use strict";
  const DATOS = ${serializarJsonSeguroScript(payload)};
  const tabsEl = document.getElementById("tabs-perspectivas");
  const panelEl = document.getElementById("panel-perspectiva");
  const contrEl = document.getElementById("lista-contradicciones");
  const filtrosEl = document.getElementById("filtros-contradicciones");
  const citasEl = document.getElementById("lista-citas");

  let perspectivaActiva = "todas";
  let severidadActiva = "todas";

  function el(tag, clase, texto) {
    const n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = String(texto);
    return n;
  }

  function renderTabs() {
    while (tabsEl.firstChild) tabsEl.removeChild(tabsEl.firstChild);
    const opciones = [{ id: "todas", rol: "Todas (" + DATOS.perspectivas.length + ")" }].concat(
      DATOS.perspectivas.map(function(p) { return { id: p.id, rol: p.rol }; })
    );
    opciones.forEach(function(op) {
      const btn = el("button", "ctrl-btn" + (perspectivaActiva === op.id ? " active" : ""), op.rol);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", perspectivaActiva === op.id ? "true" : "false");
      btn.addEventListener("click", function() {
        perspectivaActiva = op.id;
        renderTabs();
        renderPerspectiva();
      });
      tabsEl.appendChild(btn);
    });
  }

  function renderPerspectiva() {
    while (panelEl.firstChild) panelEl.removeChild(panelEl.firstChild);
    const visibles = perspectivaActiva === "todas"
      ? DATOS.perspectivas
      : DATOS.perspectivas.filter(function(p) { return p.id === perspectivaActiva; });

    if (visibles.length === 0) {
      panelEl.appendChild(el("p", "sub", "No hay perspectivas registradas."));
      return;
    }

    const grid = el("div", visibles.length > 1 ? "split-2" : "");
    visibles.forEach(function(p) {
      const box = el("article", "sub-card");
      const head = el("div", "section-title");
      head.appendChild(el("span", "", p.rol));
      head.appendChild(el("span", "badge badge-accent", p.enfoque));
      box.appendChild(head);

      if (p.preguntasClave.length > 0) {
        box.appendChild(el("h4", "", "Preguntas clave"));
        const ulQ = el("ul", "list-clean");
        p.preguntasClave.forEach(function(q) { ulQ.appendChild(el("li", "", q)); });
        box.appendChild(ulQ);
      }

      if (p.hallazgos.length > 0) {
        const h4 = el("h4", "", "Hallazgos");
        h4.style.marginTop = "10px";
        box.appendChild(h4);
        const ulH = el("ul", "list-clean");
        p.hallazgos.forEach(function(h) { ulH.appendChild(el("li", "", h)); });
        box.appendChild(ulH);
      }

      if (p.citasIndices.length > 0) {
        const row = el("div", "btn-row");
        row.style.marginTop = "8px";
        p.citasIndices.forEach(function(idx) {
          row.appendChild(el("span", "badge badge-ok", "Cita [" + idx + "]"));
        });
        box.appendChild(row);
      }
      grid.appendChild(box);
    });
    panelEl.appendChild(grid);
  }

  function renderContradicciones() {
    while (contrEl.firstChild) contrEl.removeChild(contrEl.firstChild);
    const visibles = DATOS.contradicciones.filter(function(c) {
      return severidadActiva === "todas" || c.severidad === severidadActiva;
    });

    if (visibles.length === 0) {
      contrEl.appendChild(
        el("p", "sub", DATOS.contradicciones.length === 0
          ? "Sin contradicciones detectadas entre las fuentes consultadas."
          : "No hay contradicciones con severidad " + severidadActiva + ".")
      );
      return;
    }

    visibles.forEach(function(c) {
      const box = el("article", "sub-card");
      box.style.marginBottom = "10px";
      const head = el("div", "section-title");
      head.appendChild(el("span", "", c.tema));
      head.appendChild(el("span", c.severidad === "alta" ? "badge badge-danger" : "badge badge-warn", "Severidad " + c.severidad));
      box.appendChild(head);

      const par = el("div", "split-2");
      const a = el("div", "kpi");
      a.appendChild(el("div", "kpi-label", "Postura A · " + c.fuenteA));
      a.appendChild(el("p", "", c.posturaA));
      const b = el("div", "kpi");
      b.appendChild(el("div", "kpi-label", "Postura B · " + c.fuenteB));
      b.appendChild(el("p", "", c.posturaB));
      par.appendChild(a);
      par.appendChild(b);
      box.appendChild(par);

      const crit = el("p", "sub", "Criterio de resolución: " + c.criterioResolucion);
      crit.style.marginTop = "8px";
      box.appendChild(crit);
      contrEl.appendChild(box);
    });
  }

  function renderCitas() {
    while (citasEl.firstChild) citasEl.removeChild(citasEl.firstChild);
    if (DATOS.citas.length === 0) {
      citasEl.appendChild(el("p", "sub", "Sin fuentes externas activas (0 citas fabricadas)."));
      return;
    }
    DATOS.citas.forEach(function(c) {
      const card = el("article", "sub-card");
      const head = el("div", "section-title");
      head.appendChild(el("span", "", "[" + c.indice + "] " + c.titulo));
      if (c.dominio) head.appendChild(el("span", "badge", c.dominio));
      card.appendChild(head);
      card.appendChild(el("p", "", c.extracto));
      if (c.url) card.appendChild(el("code", "mono-url", c.url));
      citasEl.appendChild(card);
    });
  }

  Array.prototype.forEach.call(filtrosEl.querySelectorAll("button[data-sev]"), function(btn) {
    btn.addEventListener("click", function() {
      severidadActiva = btn.getAttribute("data-sev") || "todas";
      Array.prototype.forEach.call(filtrosEl.querySelectorAll("button[data-sev]"), function(b) {
        b.classList.toggle("active", b === btn);
      });
      renderContradicciones();
    });
  });

  renderTabs();
  renderPerspectiva();
  renderContradicciones();
  renderCitas();
})();`;

  const html = envolverDocumentoHtmlSeguro({
    tituloEscapado: tituloEsc,
    cuerpoHtml,
    scriptInterno,
  });

  return {
    titulo,
    descripcion,
    html,
    veredictoDominio: `Verificado · Explorador Co-STORM (${perspectivasLimpias.length} perspectivas · ${contradiccionesLimpias.length} contradicciones · ${citasLimpias.length} citas) · CSP estricta`,
  };
}

function compilarTableroComparativo(
  entrada: EntradaTableroComparativoV3,
): {
  readonly titulo: string;
  readonly descripcion: string;
  readonly html: string;
  readonly veredictoDominio: string;
} {
  const tok = entrada.tokenOculto;
  const titulo =
    sanearTextoArtefacto(entrada.titulo, 160, tok) || "Tablero Analítico Comparativo";
  const descripcion =
    sanearTextoArtefacto(entrada.descripcion, 280, tok) ||
    "Ordena elementos por valor o nombre y filtra por umbral mínimo con recálculo instantáneo de métricas agregadas.";
  const unidad = sanearTextoArtefacto(entrada.unidad, 24, tok);

  const barrasLimpias = (Array.isArray(entrada.barras) ? entrada.barras : [])
    .filter((b): b is BarraTableroComparativoV3 => Boolean(b) && typeof b === "object" && !Array.isArray(b))
    .slice(0, 48)
    .map((b, idx) => ({
      etiqueta: sanearTextoArtefacto(b.etiqueta, 90, tok) || `Serie ${idx + 1}`,
      valor: numeroFinitoAcotado(b.valor, 0, -1e12, 1e12),
      categoria: b.categoria ? sanearTextoArtefacto(b.categoria, 40, tok) : "",
    }));

  const valores = barrasLimpias.map((b) => b.valor);
  const minVal = valores.length > 0 ? Math.min(...valores) : 0;
  const maxVal = valores.length > 0 ? Math.max(...valores) : 100;
  const sliderMin = Math.floor(Math.min(0, minVal));
  const sliderMax = Math.ceil(Math.max(sliderMin + 1, maxVal));

  const payload = {
    titulo,
    unidad,
    barras: barrasLimpias,
    sliderMin,
    sliderMax,
  };

  const tituloEsc = escaparHtmlArtefacto(titulo);
  const descEsc = escaparHtmlArtefacto(descripcion);
  const minStr = String(sliderMin);
  const maxStr = String(sliderMax);

  const cuerpoHtml = `
<main class="shell" data-artefacto-tipo="tablero-comparativo">
  <header class="hero">
    <div>
      <p class="eyebrow">Esme Lienzo Vivo · Tablero Analítico</p>
      <h1>${tituloEsc}</h1>
      <p class="sub">${descEsc}</p>
    </div>
    <span class="badge badge-accent">CSP estricta · 0 red externa</span>
  </header>

  <section class="grid-kpi" aria-live="polite">
    <article class="kpi">
      <div class="kpi-label">Elementos visibles</div>
      <div class="kpi-val accent" id="tab-conteo">--</div>
      <div class="kpi-note" id="tab-total-base">De ${barrasLimpias.length} registros</div>
    </article>
    <article class="kpi">
      <div class="kpi-label">Suma agregada</div>
      <div class="kpi-val" id="tab-suma">--</div>
      <div class="kpi-note">Sobre selección filtrada</div>
    </article>
    <article class="kpi">
      <div class="kpi-label">Promedio</div>
      <div class="kpi-val ok" id="tab-promedio">--</div>
      <div class="kpi-note" id="tab-rango">Rango: --</div>
    </article>
    <article class="kpi">
      <div class="kpi-label">Máximo visible</div>
      <div class="kpi-val" id="tab-maximo">--</div>
      <div class="kpi-note" id="tab-lider">--</div>
    </article>
  </section>

  <section class="card" aria-label="Controles de ordenación y umbral">
    <div class="section-title">
      <span>Ordenación y filtro interactivo</span>
      <div class="btn-row" id="grupo-orden" role="group" aria-label="Orden de barras">
        <button type="button" class="ctrl-btn active" data-orden="mayor">Mayor a menor</button>
        <button type="button" class="ctrl-btn" data-orden="menor">Menor a mayor</button>
        <button type="button" class="ctrl-btn" data-orden="nombre">Nombre A–Z</button>
      </div>
    </div>

    <div class="control-row" style="margin-bottom:0">
      <label for="slider-umbral">Umbral mínimo visible</label>
      <span class="val-pill" id="val-umbral">${escaparHtmlArtefacto(minStr)} ${escaparHtmlArtefacto(unidad)}</span>
      <input type="range" id="slider-umbral" min="${escaparHtmlArtefacto(minStr)}" max="${escaparHtmlArtefacto(maxStr)}" step="any" value="${escaparHtmlArtefacto(minStr)}">
    </div>
  </section>

  <section class="card" aria-label="Barras comparativas">
    <h2 class="section-title"><span>Comparativa visual en vivo</span></h2>
    <div class="svg-wrap">
      <svg id="svg-tablero" width="100%" role="img" aria-label="Gráfico comparativo ordenable"></svg>
    </div>
  </section>

  <footer class="foot-note">
    <span>Tablero interactivo sin dependencias externas · Recálculo local en sandbox</span>
    <span>Compilador v${VERSION_COMPILADOR_ARTEFACTO_V3}</span>
  </footer>
</main>`;

  const scriptInterno = `(function() {
  "use strict";
  const DATOS = ${serializarJsonSeguroScript(payload)};
  const NS_SVG = "http://www.w3.org/2000/svg";
  const grupoOrden = document.getElementById("grupo-orden");
  const sliderUmbral = document.getElementById("slider-umbral");
  const valUmbral = document.getElementById("val-umbral");
  const svg = document.getElementById("svg-tablero");

  let ordenActual = "mayor";

  function fmtVal(n) {
    const numStr = Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
    return DATOS.unidad ? (numStr + " " + DATOS.unidad) : numStr;
  }

  function crearSvg(tag, attrs, texto) {
    const nodo = document.createElementNS(NS_SVG, tag);
    for (const k of Object.keys(attrs)) {
      nodo.setAttribute(k, String(attrs[k]));
    }
    if (texto !== undefined) nodo.textContent = String(texto);
    return nodo;
  }

  function render() {
    const umbral = Number(sliderUmbral.value);
    valUmbral.textContent = fmtVal(Number.isFinite(umbral) ? umbral : DATOS.sliderMin);

    const filtradas = DATOS.barras.filter(function(b) {
      return !Number.isFinite(umbral) || b.valor >= umbral;
    }).slice();

    filtradas.sort(function(a, b) {
      if (ordenActual === "menor") return a.valor - b.valor;
      if (ordenActual === "nombre") return a.etiqueta.localeCompare(b.etiqueta, "es");
      return b.valor - a.valor;
    });

    document.getElementById("tab-conteo").textContent = String(filtradas.length);
    if (filtradas.length === 0) {
      document.getElementById("tab-suma").textContent = fmtVal(0);
      document.getElementById("tab-promedio").textContent = fmtVal(0);
      document.getElementById("tab-rango").textContent = "Sin elementos sobre el umbral";
      document.getElementById("tab-maximo").textContent = "--";
      document.getElementById("tab-lider").textContent = "Reduce el umbral para ver series";
    } else {
      const suma = filtradas.reduce(function(acc, item) { return acc + item.valor; }, 0);
      const prom = suma / filtradas.length;
      let maxItem = filtradas[0];
      let minItem = filtradas[0];
      filtradas.forEach(function(item) {
        if (item.valor > maxItem.valor) maxItem = item;
        if (item.valor < minItem.valor) minItem = item;
      });
      document.getElementById("tab-suma").textContent = fmtVal(suma);
      document.getElementById("tab-promedio").textContent = fmtVal(prom);
      document.getElementById("tab-rango").textContent = "Mín: " + fmtVal(minItem.valor);
      document.getElementById("tab-maximo").textContent = fmtVal(maxItem.valor);
      document.getElementById("tab-lider").textContent = "Líder: " + maxItem.etiqueta;
    }

    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const alto = Math.max(84, filtradas.length * 42 + 24);
    svg.setAttribute("viewBox", "0 0 640 " + alto);
    svg.setAttribute("height", String(alto));

    if (filtradas.length === 0) {
      svg.appendChild(crearSvg("text", { x: 16, y: 44, fill: "#F6F1EA", "font-size": 13 }, "Ninguna barra supera el umbral seleccionado."));
      return;
    }

    const maxAbs = Math.max(1, ...filtradas.map(function(b) { return Math.abs(b.valor); }));
    filtradas.forEach(function(item, idx) {
      const y = 14 + idx * 42;
      const ancho = Math.max(6, Math.round((Math.abs(item.valor) / maxAbs) * 320));
      const etiqCorta = item.etiqueta.length > 22 ? item.etiqueta.slice(0, 21) + "…" : item.etiqueta;
      svg.appendChild(crearSvg("text", { x: 8, y: y + 18, fill: "#F6F1EA", "font-size": 12.5, "font-weight": 600 }, etiqCorta));
      svg.appendChild(crearSvg("rect", { x: 176, y: y + 4, width: 320, height: 22, rx: 6, fill: "#241D18" }));
      svg.appendChild(crearSvg("rect", { x: 176, y: y + 4, width: ancho, height: 22, rx: 6, fill: item.valor >= 0 ? "#F07336" : "#F87171" }));
      svg.appendChild(crearSvg("text", { x: 506, y: y + 19, fill: "#F6F1EA", "font-size": 12, "font-family": "ui-monospace, monospace" }, fmtVal(item.valor)));
    });
  }

  Array.prototype.forEach.call(grupoOrden.querySelectorAll("button[data-orden]"), function(btn) {
    btn.addEventListener("click", function() {
      ordenActual = btn.getAttribute("data-orden") || "mayor";
      Array.prototype.forEach.call(grupoOrden.querySelectorAll("button[data-orden]"), function(b) {
        b.classList.toggle("active", b === btn);
      });
      render();
    });
  });

  sliderUmbral.addEventListener("input", render);
  render();
})();`;

  const html = envolverDocumentoHtmlSeguro({
    tituloEscapado: tituloEsc,
    cuerpoHtml,
    scriptInterno,
  });

  return {
    titulo,
    descripcion,
    html,
    veredictoDominio: `Verificado · Tablero comparativo (${barrasLimpias.length} series) · CSP estricta (connect-src 'none') · anti-XSS`,
  };
}

/**
 * Compila una mini-app HTML interactiva 100 % autocontenida, sin red externa,
 * con política CSP estricta (`connect-src 'none'`), estética Obsidiana/Atardecer cálido
 * y escape estricto anti-XSS listo para el Split-Pane Lienzo Vivo.
 */
export function compilarArtefactoInteractivoSeguro(
  entrada: EntradaCompiladorArtefactoV3,
): ArtefactoInteractivoCompiladoV3 {
  let compilado: {
    readonly titulo: string;
    readonly descripcion: string;
    readonly html: string;
    readonly veredictoDominio: string;
  };

  switch (entrada.tipo) {
    case "simulador-financiero":
      compilado = compilarSimuladorFinanciero(entrada);
      break;
    case "matriz-investigacion":
      compilado = compilarMatrizInvestigacion(entrada);
      break;
    case "tablero-comparativo":
      compilado = compilarTableroComparativo(entrada);
      break;
  }

  const sha256 = createHash("sha256").update(compilado.html, "utf8").digest("hex");
  const id = `art-vivo-${entrada.tipo}-${sha256.slice(0, 10)}`;

  return {
    id,
    tipo: entrada.tipo,
    titulo: compilado.titulo,
    descripcion: compilado.descripcion,
    html: compilado.html,
    veredictoDominio: compilado.veredictoDominio,
    sha256,
    cspEstricta: true,
  };
}
