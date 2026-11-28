// Cabina Viva Interactiva en Localhost (`GET /cabina`, solo 127.0.0.1 / bucle local).
// Garantías:
//  - CSP estricta: default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:
//  - 0 red externa: fuentes locales embebidas como data URI (con fallback limpio al sistema).
//  - 0 animaciones infinitas en reposo = 0 % CPU idle (`document.getAnimations().length === 0`).
//  - 0 `innerHTML`: renderizado 100 % seguro vía `createElement` + `textContent` (inmune a DOM XSS).
//  - Nunca incrusta la ficha secreta en el HTML servido sin autenticar; lee ficha opcional por `#ficha=` (borrándola al instante de `location.hash`), por cabeceras de sesión del navegador o entrada manual.
import { readFileSync } from "node:fs";
import type http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CSP_PORTAL_UNIVERSAL, renderizarHtmlPortalUniversal } from "./portal-universal.js";
import { esHostBucleValido, esOrigenPermitidoCabina } from "./puente-organismo.js";
import { CSP_SERVICE_WORKER, renderizarManifestPwa, renderizarServiceWorkerPwa } from "./pwa-movil.js";

export const CSP_CABINA_VIVA =
  "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

let cacheCssFuentes: string | undefined;

function cargarCssFuentesEmbebidas(): string {
  if (cacheCssFuentes !== undefined) return cacheCssFuentes;
  try {
    const aqui = path.dirname(fileURLToPath(import.meta.url));
    const dirFuentes = path.resolve(aqui, "../dirigir/fuentes");
    const archivo = readFileSync(path.join(dirFuentes, "archivo-latin-wdth-normal.woff2")).toString("base64");
    const mono = readFileSync(path.join(dirFuentes, "jetbrains-mono-latin-wght-normal.woff2")).toString("base64");
    cacheCssFuentes = [
      `@font-face{font-family:"Archivo";src:url("data:font/woff2;base64,${archivo}") format("woff2");font-weight:400 800;font-style:normal;font-display:swap;}`,
      `@font-face{font-family:"JB";src:url("data:font/woff2;base64,${mono}") format("woff2");font-weight:400 700;font-style:normal;font-display:swap;}`,
    ].join("\n");
  } catch {
    cacheCssFuentes = "";
  }
  return cacheCssFuentes;
}

/** Genera el documento HTML autónomo de la Cabina Viva de Esme (0 red externa, 0 animaciones en reposo). */
export function renderizarHtmlCabinaViva(): string {
  const fuentes = cargarCssFuentesEmbebidas();
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="${CSP_CABINA_VIVA}" />
<title>Esme · Cabina Viva del Organismo</title>
<style>
${fuentes}
:root{
  --bg:#070A10;
  --surf:#0D121C;
  --surf2:#131B29;
  --line:#1E2A3D;
  --line-hi:#2C3E59;
  --ink:#E7EEF8;
  --muted:#8A9BB5;
  --emerald:#43E0A0;
  --amber:#FFB224;
  --ember:#F0796A;
  --ice:#66C4FF;
  --sans:"Archivo",system-ui,-apple-system,sans-serif;
  --mono:"JB",ui-monospace,SFMono-Regular,Menlo,monospace;
}
*{box-sizing:border-box;}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:var(--sans);font-size:14px;line-height:1.45;overflow-x:hidden;}
.cabina{max-width:1440px;margin:0 auto;padding:16px 20px 28px;}
.barra{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;background:var(--surf);border:1px solid var(--line);border-radius:12px;margin-bottom:16px;}
.marca{display:flex;align-items:center;gap:12px;}
.marca-siglo{width:10px;height:10px;border-radius:50%;background:var(--emerald);box-shadow:0 0 0 4px rgba(67,224,160,0.14);}
.marca-siglo[data-estado="alerta"]{background:var(--ember);box-shadow:0 0 0 4px rgba(240,121,106,0.16);}
.marca-siglo[data-estado="espera"]{background:var(--amber);box-shadow:0 0 0 4px rgba(255,178,36,0.16);}
.marca h1{margin:0;font-size:16px;font-weight:700;letter-spacing:0.02em;}
.marca small{display:block;color:var(--muted);font-family:var(--mono);font-size:11px;}
.pildoras{display:flex;flex-wrap:wrap;align-items:center;gap:8px;}
.pildora{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:var(--surf2);border:1px solid var(--line);font-family:var(--mono);font-size:11px;font-variant-numeric:tabular-nums;color:var(--ink);}
.pildora[data-tono="ok"]{border-color:rgba(67,224,160,0.45);color:var(--emerald);}
.pildora[data-tono="aviso"]{border-color:rgba(255,178,36,0.45);color:var(--amber);}
.pildora[data-tono="alerta"]{border-color:rgba(240,121,106,0.5);color:var(--ember);}
.pildora[data-tono="info"]{border-color:rgba(102,196,255,0.45);color:var(--ice);}
.btn{cursor:pointer;border:1px solid var(--line-hi);background:var(--surf2);color:var(--ink);font-family:var(--mono);font-size:12px;padding:7px 12px;border-radius:8px;transition:background-color 140ms ease,border-color 140ms ease;}
.btn:hover{background:#1A2538;border-color:var(--ice);}
.btn-primario{background:rgba(255,178,36,0.14);border-color:rgba(255,178,36,0.55);color:var(--amber);}
.btn-primario:hover{background:rgba(255,178,36,0.22);border-color:var(--amber);}
.btn-ok{background:rgba(67,224,160,0.13);border-color:rgba(67,224,160,0.5);color:var(--emerald);}
.btn-ok:hover{background:rgba(67,224,160,0.22);}
.btn:disabled{opacity:0.45;cursor:not-allowed;}
.auth-barra{display:none;align-items:center;gap:8px;padding:10px 14px;background:rgba(255,178,36,0.08);border:1px solid rgba(255,178,36,0.35);border-radius:10px;margin-bottom:14px;font-size:12px;}
.auth-barra.visible{display:flex;}
.auth-barra input{flex:1;min-width:200px;background:var(--bg);color:var(--ink);border:1px solid var(--line-hi);border-radius:6px;padding:6px 10px;font-family:var(--mono);font-size:12px;}
.rejilla{display:grid;grid-template-columns:320px minmax(0,1fr) 360px;gap:14px;align-items:start;}
@media (max-width:1180px){.rejilla{grid-template-columns:1fr;}}
.columna{display:flex;flex-direction:column;gap:14px;min-width:0;}
.tarjeta{background:var(--surf);border:1px solid var(--line);border-radius:12px;padding:14px 16px;min-width:0;}
.tarjeta-cab{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--line);}
.tarjeta-cab h2{margin:0;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--muted);}
.badge{font-family:var(--mono);font-size:11px;padding:2px 8px;border-radius:6px;background:var(--surf2);border:1px solid var(--line);font-variant-numeric:tabular-nums;white-space:nowrap;flex-shrink:0;}
.badge-ok{color:var(--emerald);border-color:rgba(67,224,160,0.4);}
.badge-aviso{color:var(--amber);border-color:rgba(255,178,36,0.4);}
.badge-alerta{color:var(--ember);border-color:rgba(240,121,106,0.45);}
.lista{display:flex;flex-direction:column;gap:8px;}
.item-recibo{width:100%;text-align:left;cursor:pointer;background:var(--surf2);border:1px solid var(--line);border-radius:9px;padding:10px 12px;color:var(--ink);transition:border-color 140ms ease,background-color 140ms ease;}
.item-recibo:hover,.item-recibo[data-activo="true"]{border-color:var(--ice);background:#172235;}
.item-top{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;font-family:var(--mono);font-size:11px;}
.item-obj{font-size:12px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.item-meta{font-family:var(--mono);font-size:11px;color:var(--muted);margin-top:4px;font-variant-numeric:tabular-nums;}
.campo{display:flex;flex-direction:column;gap:4px;margin-bottom:8px;}
.campo label{font-family:var(--mono);font-size:11px;color:var(--muted);}
.campo input,.campo select,.campo textarea{background:var(--bg);color:var(--ink);border:1px solid var(--line-hi);border-radius:7px;padding:7px 9px;font-family:var(--mono);font-size:12px;width:100%;}
.campo textarea{min-height:58px;resize:vertical;font-family:var(--sans);}
.fila-form{display:grid;grid-template-columns:1fr 1fr;gap:8px;}
.log-vivo{background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 10px;max-height:170px;overflow-y:auto;font-family:var(--mono);font-size:11px;color:#B8CAE0;display:flex;flex-direction:column;gap:4px;}
.log-linea{word-break:break-word;}
.vacio{color:var(--muted);font-size:12px;font-family:var(--mono);padding:8px 0;}
.a2ui-pila{display:flex;flex-direction:column;gap:12px;}
.a2ui-bloque{background:var(--surf2);border:1px solid var(--line);border-radius:10px;padding:12px 14px;}
.a2ui-titulo{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;}
.a2ui-titulo strong{font-size:14px;}
.kpi-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:8px 0;}
.kpi{background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 10px;}
.kpi .etq{font-family:var(--mono);font-size:10px;color:var(--muted);text-transform:uppercase;}
.kpi .val{font-family:var(--mono);font-size:16px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:2px;}
.barra-wilson{height:8px;border-radius:999px;background:var(--bg);border:1px solid var(--line);overflow:hidden;margin:6px 0;}
.barra-wilson-fill{height:100%;background:var(--emerald);}
.fila-tabla{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(30,42,61,0.7);font-family:var(--mono);font-size:11px;font-variant-numeric:tabular-nums;}
.fila-tabla:last-child{border-bottom:none;}
.botones-decision{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;}
.vector-canario{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;font-family:var(--mono);font-size:11px;border-bottom:1px solid rgba(30,42,61,0.5);}
.vector-canario:last-child{border-bottom:none;}
</style>
</head>
<body>
<div class="cabina">
  <header class="barra">
    <div class="marca">
      <span id="luz-estado" class="marca-siglo" data-estado="espera"></span>
      <div>
        <h1>ESME · Cabina Viva del Organismo</h1>
        <small id="subtitulo-estado">Conectando al servidor loopback…</small>
      </div>
    </div>
    <div class="pildoras">
      <span id="pill-canal" class="pildora" data-tono="info">CANAL: conectando</span>
      <span id="pill-memoria" class="pildora" data-tono="aviso">MEMORIA: —</span>
      <span id="pill-canarios" class="pildora" data-tono="aviso">CANARIOS: sin auditar</span>
      <span id="pill-recibos" class="pildora" data-tono="info">RECIBOS: 0</span>
      <button id="btn-auditar-canarios" class="btn btn-ok" type="button">Auditar Canarios</button>
      <button id="btn-refrescar" class="btn" type="button">Refrescar</button>
    </div>
  </header>

  <section id="barra-auth" class="auth-barra">
    <span>Ficha requerida para /organismo/*:</span>
    <input id="input-ficha" type="password" placeholder="Pega la ficha Bearer de servidor.json" autocomplete="off" />
    <button id="btn-conectar-ficha" class="btn btn-primario" type="button">Conectar</button>
  </section>

  <main class="rejilla">
    <section class="columna">
      <div class="tarjeta">
        <div class="tarjeta-cab">
          <h2>Recibos Verificados</h2>
          <span id="badge-recibos" class="badge">0</span>
        </div>
        <div id="lista-recibos" class="lista">
          <div class="vacio">Cargando recibos SHA-256…</div>
        </div>
      </div>

      <div class="tarjeta">
        <div class="tarjeta-cab">
          <h2>Lanzar dirigir() en vivo</h2>
          <span id="badge-corridas" class="badge">0 activas</span>
        </div>
        <form id="form-dirigir">
          <div class="campo">
            <label for="dir-carpeta">Carpeta del proyecto</label>
            <input id="dir-carpeta" type="text" placeholder="/ruta/al/proyecto" required />
          </div>
          <div class="campo">
            <label for="dir-objetivo">Objetivo</label>
            <textarea id="dir-objetivo" placeholder="Reforzar pruebas de bordes críticos…" required></textarea>
          </div>
          <div class="fila-form">
            <div class="campo">
              <label for="dir-clase">Clase</label>
              <select id="dir-clase">
                <option value="reforzar">reforzar</option>
                <option value="cambiar">cambiar</option>
              </select>
            </div>
            <div class="campo">
              <label for="dir-modelo">Modelo</label>
              <input id="dir-modelo" type="text" value="auto" />
            </div>
          </div>
          <button id="btn-lanzar-dirigir" class="btn btn-primario" type="submit">Ejecutar tarea aislada</button>
        </form>
        <div style="margin-top:10px;">
          <div class="tarjeta-cab" style="margin-bottom:6px;padding-bottom:4px;">
            <h2>Eventos en vivo (WS / SSE)</h2>
          </div>
          <div id="log-eventos" class="log-vivo">
            <div class="log-linea">Esperando eventos del organismo…</div>
          </div>
        </div>
      </div>
    </section>

    <section class="columna">
      <div class="tarjeta">
        <div class="tarjeta-cab">
          <h2>Superficie A2UI Verificada</h2>
          <span id="badge-a2ui" class="badge">sin selección</span>
        </div>
        <div id="panel-a2ui" class="a2ui-pila">
          <div class="vacio">Selecciona un recibo verificado para inspeccionar su superficie A2UI cerrada.</div>
        </div>
      </div>
    </section>

    <section class="columna">
      <div class="tarjeta">
        <div class="tarjeta-cab">
          <h2>Libro Empírico (Wilson 95 %)</h2>
          <span id="badge-libro" class="badge">0 muestras</span>
        </div>
        <div id="panel-libro" class="lista">
          <div class="vacio">Sin cubetas empíricas todavía.</div>
        </div>
      </div>

      <div class="tarjeta">
        <div class="tarjeta-cab">
          <h2>Nodos y Pool de Ejecución</h2>
          <span id="badge-nodos" class="badge">0 nodos</span>
        </div>
        <div id="panel-nodos" class="lista">
          <div class="vacio">Sin nodos remotos registrados.</div>
        </div>
      </div>

      <div class="tarjeta">
        <div class="tarjeta-cab">
          <h2>Terminal Persistente (PTY bwrap)</h2>
          <span id="badge-pty" class="badge">0 sesiones</span>
        </div>
        <div id="panel-pty" class="lista">
          <div class="vacio">Sin terminales persistentes activas (aislamiento bwrap sin red por defecto).</div>
        </div>
      </div>

      <div class="tarjeta">
        <div class="tarjeta-cab">
          <h2>Auditoría de Canarios (0 fugas)</h2>
          <span id="badge-canarios" class="badge">pendiente</span>
        </div>
        <div id="panel-canarios" class="lista">
          <div class="vacio">Pulsa «Auditar Canarios» para verificar aislamiento real de archivos, entorno, red y escritura.</div>
        </div>
      </div>
    </section>
  </main>
</div>

<script>
(function(){
  "use strict";
  let fichaMemoria = "";
  let reciboSeleccionadoId = null;
  let wsActivo = null;
  let abortSse = null;

  // Permite pasar la ficha mediante fragmento local (#ficha=...) que nunca se envía por red y se limpia de la URL al instante.
  if (window.location.hash && window.location.hash.includes("ficha=")) {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const f = params.get("ficha");
    if (f) {
      fichaMemoria = f.trim();
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (txt !== undefined && txt !== null) node.textContent = String(txt);
    return node;
  };
  const limpiar = (node) => { while (node.firstChild) node.removeChild(node.firstChild); };

  function cabecerasAuth(extra) {
    const h = Object.assign({}, extra || {});
    if (fichaMemoria) h["Authorization"] = "Bearer " + fichaMemoria;
    return h;
  }

  function agregarLog(texto) {
    const box = $("log-eventos");
    if (box.firstElementChild && box.firstElementChild.textContent === "Esperando eventos del organismo…") limpiar(box);
    const linea = el("div", "log-linea", "[" + new Date().toTimeString().slice(0, 8) + "] " + texto);
    box.appendChild(linea);
    while (box.childNodes.length > 40) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  }

  function tonoNivel(nivel) {
    if (nivel === "comprobado-con-fuerza") return "badge-ok";
    if (nivel === "comprobado-verde-flojo") return "badge-aviso";
    return "badge-alerta";
  }

  function pintarLibro(libro) {
    const cont = $("panel-libro");
    limpiar(cont);
    $("badge-libro").textContent = String(libro.totalRecibos || 0) + " recibos";
    if (!libro.cubetas || libro.cubetas.length === 0) {
      cont.appendChild(el("div", "vacio", libro.error ? "Libro no disponible: " + libro.error : "Aún no hay recibos en el libro empírico."));
      return;
    }
    for (const c of libro.cubetas.slice(0, 8)) {
      const card = el("div", "a2ui-bloque");
      const top = el("div", "item-top");
      top.appendChild(el("strong", "", c.modelo));
      const pct = Number.isFinite(c.cotaInferiorWilson) ? Math.round(c.cotaInferiorWilson * 100) : 0;
      top.appendChild(el("span", "badge " + (pct >= 70 ? "badge-ok" : "badge-aviso"), "Wilson ≥ " + pct + "%"));
      card.appendChild(top);
      const bar = el("div", "barra-wilson");
      const fill = el("div", "barra-wilson-fill");
      fill.style.width = Math.max(4, Math.min(100, pct)) + "%";
      bar.appendChild(fill);
      card.appendChild(bar);
      card.appendChild(el("div", "item-meta", c.casa + " · " + c.clase + " (" + c.extensionArchivo + ") · " + c.aciertos + "/" + c.muestras + " · " + c.duracionMediaMs + " ms"));
      cont.appendChild(card);
    }
  }

  function pintarNodos(nodos) {
    const cont = $("panel-nodos");
    limpiar(cont);
    $("badge-nodos").textContent = String((nodos || []).length) + " nodos";
    if (!nodos || nodos.length === 0) {
      cont.appendChild(el("div", "vacio", "Ejecución local aislada bwrap activa (sin nodos remotos externos configurados)."));
      return;
    }
    for (const n of nodos) {
      const card = el("div", "a2ui-bloque");
      const top = el("div", "item-top");
      top.appendChild(el("strong", "", n.id + " (" + n.tipo + ")"));
      const cls = n.estado === "sano" ? "badge-ok" : n.estado === "cuarentena" ? "badge-aviso" : "badge-alerta";
      top.appendChild(el("span", "badge " + cls, n.estado));
      card.appendChild(top);
      const meta = "slots=" + n.concurrenciaAsignada + " · nucleos=" + (n.nucleosDetectados ?? "?") + " · RAM=" + (n.ramDisponibleMb ?? "?") + " MB";
      card.appendChild(el("div", "item-meta", n.motivoDescarte ? meta + " · " + n.motivoDescarte : meta));
      cont.appendChild(card);
    }
  }

  function pintarCanarios(canarios) {
    const cont = $("panel-canarios");
    limpiar(cont);
    const pill = $("pill-canarios");
    const badge = $("badge-canarios");
    if (!canarios) {
      pill.textContent = "CANARIOS: sin auditar";
      pill.dataset.tono = "aviso";
      badge.textContent = "pendiente";
      badge.className = "badge";
      cont.appendChild(el("div", "vacio", "Pulsa «Auditar Canarios» para verificar 0 fugas en vivo."));
      return;
    }
    pill.textContent = canarios.ok ? "CANARIOS: 0 fugas ✓" : "CANARIOS: " + canarios.fugas + " fugas";
    pill.dataset.tono = canarios.ok ? "ok" : "alerta";
    badge.textContent = canarios.ok ? "0 fugas" : String(canarios.fugas) + " fugas";
    badge.className = "badge " + (canarios.ok ? "badge-ok" : "badge-alerta");
    cont.appendChild(el("div", "item-meta", canarios.resumen));
    if (canarios.aislado && Array.isArray(canarios.aislado.vectores)) {
      const lista = el("div", "");
      for (const v of canarios.aislado.vectores) {
        const row = el("div", "vector-canario");
        row.appendChild(el("span", "", v.tipo + " · " + v.nombre));
        row.appendChild(el("span", "badge " + (v.fugado ? "badge-alerta" : "badge-ok"), v.fugado ? "FUGA" : "BLOQUEADO"));
        lista.appendChild(row);
      }
      cont.appendChild(lista);
    }
    cont.appendChild(el("div", "item-meta", "SHA-256: " + String(canarios.huella || "").slice(0, 16) + "…"));
  }

  function pintarSuperficieA2UI(superficie, huella) {
    const panel = $("panel-a2ui");
    limpiar(panel);
    if (!superficie || !Array.isArray(superficie.componentes)) {
      $("badge-a2ui").textContent = "sin datos";
      panel.appendChild(el("div", "vacio", "No hay superficie A2UI disponible."));
      return;
    }
    $("badge-a2ui").textContent = superficie.origen.referenciaId + " · " + superficie.componentes.length + " comp.";

    const botonesWrap = el("div", "botones-decision");
    for (const c of superficie.componentes) {
      if (c.tipo === "FichaVeredicto") {
        const b = el("div", "a2ui-bloque");
        const cab = el("div", "a2ui-titulo");
        cab.appendChild(el("strong", "", c.titulo));
        cab.appendChild(el("span", "badge " + tonoNivel(c.nivel), c.nivel));
        b.appendChild(cab);
        const kpis = el("div", "kpi-grid");
        const k1 = el("div", "kpi"); k1.appendChild(el("div", "etq", "Margen")); k1.appendChild(el("div", "val", c.margen)); kpis.appendChild(k1);
        const k2 = el("div", "kpi"); k2.appendChild(el("div", "etq", "Duración")); k2.appendChild(el("div", "val", Math.round(c.duracionMs / 100) / 10 + "s")); kpis.appendChild(k2);
        const k3 = el("div", "kpi"); k3.appendChild(el("div", "etq", "Coste")); k3.appendChild(el("div", "val", c.costePagadoUSD === null ? "sin dato" : "$" + c.costePagadoUSD.toFixed(4))); kpis.appendChild(k3);
        b.appendChild(kpis);
        for (const r of c.resumen || []) b.appendChild(el("div", "item-meta", "• " + r));
        for (const raz of c.razones || []) {
          const row = el("div", "fila-tabla");
          row.appendChild(el("span", "", "(" + raz.criterio + ") " + raz.texto));
          row.appendChild(el("span", "badge " + (raz.cumple === true ? "badge-ok" : raz.cumple === false ? "badge-alerta" : "badge-aviso"), raz.cumple === true ? "OK" : raz.cumple === false ? "NO" : "N/A"));
          b.appendChild(row);
        }
        if (huella) b.appendChild(el("div", "item-meta", "Recibo SHA-256 verificado: " + huella.slice(0, 24) + "…"));
        panel.appendChild(b);
      } else if (c.tipo === "LineaTiempoMultiIA") {
        const b = el("div", "a2ui-bloque");
        const cab = el("div", "a2ui-titulo");
        cab.appendChild(el("strong", "", c.titulo));
        cab.appendChild(el("span", "badge", String((c.pasos || []).length) + " pasos"));
        b.appendChild(cab);
        for (const p of c.pasos || []) {
          const row = el("div", "fila-tabla");
          row.appendChild(el("span", "", "#" + p.n + " [" + p.rol + "] " + p.modelo + " (" + p.casa + ")"));
          row.appendChild(el("span", "badge " + (p.estado === "ok" ? "badge-ok" : "badge-alerta"), p.estado + " · " + p.duracionMs + "ms"));
          b.appendChild(row);
        }
        panel.appendChild(b);
      } else if (c.tipo === "MapaRoturasDiff") {
        const b = el("div", "a2ui-bloque");
        const cab = el("div", "a2ui-titulo");
        cab.appendChild(el("strong", "", c.titulo));
        cab.appendChild(el("span", "badge", "listón " + Math.round(c.liston * 100) + "%"));
        b.appendChild(cab);
        for (const a of c.archivos || []) {
          const row = el("div", "fila-tabla");
          row.appendChild(el("span", "", a.ruta + " (+" + a.anadidas + "/-" + a.quitadas + ")"));
          const txt = a.porcentaje === null ? a.tipoCambio : Math.round(a.porcentaje * 100) + "% (" + a.atrapadas + "/" + a.juzgadas + ")";
          row.appendChild(el("span", "badge " + (a.porcentaje !== null && a.porcentaje >= c.liston ? "badge-ok" : "badge-aviso"), txt));
          b.appendChild(row);
        }
        panel.appendChild(b);
      } else if (c.tipo === "ComparadorCasas") {
        const b = el("div", "a2ui-bloque");
        const cab = el("div", "a2ui-titulo");
        cab.appendChild(el("strong", "", c.titulo));
        cab.appendChild(el("span", "badge", c.elegida || "sin elección"));
        b.appendChild(cab);
        b.appendChild(el("div", "item-meta", c.motivoEleccion));
        for (const casa of c.casas || []) {
          const row = el("div", "fila-tabla");
          row.appendChild(el("span", "", casa.casa + ": " + (casa.modelos || []).join(", ")));
          row.appendChild(el("span", "badge", casa.intentos + " int. · " + casa.duracionMs + "ms"));
          b.appendChild(row);
        }
        panel.appendChild(b);
      } else if (c.tipo === "SaludNodoRemoto") {
        const b = el("div", "a2ui-bloque");
        const cab = el("div", "a2ui-titulo");
        cab.appendChild(el("strong", "", c.etiqueta + " (" + c.nodoId + ")"));
        cab.appendChild(el("span", "badge " + (c.estado === "saludable" ? "badge-ok" : c.estado === "degradado" ? "badge-aviso" : "badge-alerta"), c.estado));
        b.appendChild(cab);
        b.appendChild(el("div", "item-meta", c.aislamiento + " · tareas=" + c.tareasActivas + " · latencia=" + (c.latenciaMs === null ? "—" : c.latenciaMs + "ms")));
        panel.appendChild(b);
      } else if (c.tipo === "RecuerdoConProcedencia") {
        const b = el("div", "a2ui-bloque");
        const cab = el("div", "a2ui-titulo");
        cab.appendChild(el("strong", "", c.fuente));
        cab.appendChild(el("span", "badge", c.fecha + " · " + Math.round(c.confianza * 100) + "%"));
        b.appendChild(cab);
        b.appendChild(el("div", "item-meta", c.resumen));
        panel.appendChild(b);
      } else if (c.tipo === "BotonDecisionRecibo") {
        const btn = el("button", "btn " + (c.accion && c.accion.tipo === "aplicar" ? "btn-primario" : ""), c.etiqueta);
        btn.type = "button";
        btn.disabled = !c.disponible;
        btn.title = c.detalle || "";
        btn.addEventListener("click", () => {
          agregarLog("Decisión A2UI seleccionada: " + (c.accion ? c.accion.tipo : "?") + " (" + c.etiqueta + ")");
        });
        botonesWrap.appendChild(btn);
      }
    }
    if (botonesWrap.childNodes.length > 0) {
      const b = el("div", "a2ui-bloque");
      b.appendChild(el("strong", "", "Decisiones tipadas A2UI"));
      b.appendChild(botonesWrap);
      panel.appendChild(b);
    }
  }

  async function cargarA2UI(reciboId) {
    reciboSeleccionadoId = reciboId;
    const res = await fetch("/organismo/recibos/" + encodeURIComponent(reciboId) + "/a2ui", { headers: cabecerasAuth() });
    if (res.status === 401) { mostrarAuth(); return; }
    const data = await res.json();
    if (data.ok && data.superficie) {
      pintarSuperficieA2UI(data.superficie, data.huella);
      for (const b of document.querySelectorAll(".item-recibo")) {
        b.dataset.activo = b.dataset.reciboId === reciboId ? "true" : "false";
      }
    }
  }

  function pintarRecibos(recibos) {
    const lista = $("lista-recibos");
    limpiar(lista);
    const items = (recibos && recibos.recientes) || [];
    $("badge-recibos").textContent = String(items.length);
    $("pill-recibos").textContent = "RECIBOS: " + items.length;
    if (items.length === 0) {
      lista.appendChild(el("div", "vacio", "Sin recibos verificados en <datos>/dirigir/."));
      return;
    }
    for (const r of items) {
      const btn = el("button", "item-recibo");
      btn.type = "button";
      btn.dataset.reciboId = r.id;
      btn.dataset.activo = r.id === reciboSeleccionadoId ? "true" : "false";
      const top = el("div", "item-top");
      top.appendChild(el("span", "", r.id));
      top.appendChild(el("span", "badge " + tonoNivel(r.nivel), r.nivel));
      btn.appendChild(top);
      btn.appendChild(el("div", "item-obj", r.objetivo));
      const pctTxt = r.fuerzaPorcentaje === null ? "sin fuerza" : Math.round(r.fuerzaPorcentaje * 100) + "%";
      btn.appendChild(el("div", "item-meta", r.modelo + " · " + pctTxt + " · " + r.duracionMs + " ms"));
      btn.addEventListener("click", () => { void cargarA2UI(r.id); });
      lista.appendChild(btn);
    }
    if (!reciboSeleccionadoId && items[0]) {
      void cargarA2UI(items[0].id);
    }
  }

  function pintarPty(sesiones) {
    const cont = $("panel-pty");
    limpiar(cont);
    const lista = Array.isArray(sesiones) ? sesiones : [];
    const activas = lista.filter((s) => s.estado === "activa").length;
    $("badge-pty").textContent = activas + "/" + lista.length + " sesiones";
    $("badge-pty").className = "badge " + (activas > 0 ? "badge-ok" : "");
    if (lista.length === 0) {
      cont.appendChild(el("div", "vacio", "Sin terminales persistentes activas (aislamiento bwrap sin red por defecto)."));
      return;
    }
    for (const s of lista.slice(0, 6)) {
      const card = el("div", "a2ui-bloque");
      const top = el("div", "item-top");
      top.appendChild(el("strong", "", s.etiqueta + " · " + s.id));
      const cls = s.estado === "activa" ? "badge-ok" : s.estado === "terminada" ? "badge-aviso" : "badge-alerta";
      top.appendChild(el("span", "badge " + cls, s.estado));
      card.appendChild(top);
      const kb = Math.round((s.bytesActuales || 0) / 1024 * 10) / 10;
      const meta = "bwrap red=" + (s.red ? "true" : "false") + " · buf=" + kb + " KiB" + (s.truncado ? " (ring acotado)" : "") + " · handoffs=" + (s.handoffs || 0);
      card.appendChild(el("div", "item-meta", meta));
      cont.appendChild(card);
    }
  }

  function aplicarEstado(estado) {
    $("barra-auth").classList.remove("visible");
    $("luz-estado").dataset.estado = "ok";
    $("subtitulo-estado").textContent = "Loopback PID " + estado.servidor.pid + " · actualizado " + estado.generadoEn.slice(11, 19) + " UTC";
    const pMem = $("pill-memoria");
    pMem.textContent = estado.memoria.disponible ? "MEMORIA: " + estado.memoria.origen : "MEMORIA: local";
    pMem.dataset.tono = estado.memoria.disponible ? "ok" : "aviso";

    const activas = (estado.corridas || []).filter((c) => c.estado === "en-curso").length;
    $("badge-corridas").textContent = activas + " activas";

    pintarRecibos(estado.recibos);
    pintarLibro(estado.libroEmpirico);
    pintarNodos(estado.nodosRemotos);
    pintarPty(estado.ptySesiones);
    pintarCanarios(estado.canarios);
  }

  function mostrarAuth() {
    $("barra-auth").classList.add("visible");
    $("luz-estado").dataset.estado = "espera";
    $("pill-canal").textContent = "CANAL: falta ficha";
    $("pill-canal").dataset.tono = "aviso";
  }

  async function refrescarEstado() {
    const res = await fetch("/organismo/estado", { headers: cabecerasAuth() });
    if (res.status === 401) {
      mostrarAuth();
      return false;
    }
    const data = await res.json();
    if (data && data.ok) {
      aplicarEstado(data);
      return true;
    }
    return false;
  }

  function conectarStreamVivo() {
    if (wsActivo) { try { wsActivo.close(); } catch {} wsActivo = null; }
    if (abortSse) { try { abortSse.abort(); } catch {} abortSse = null; }

    // 1. Intenta WebSocket nativo del organismo (/organismo/ws)
    try {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = proto + "//" + window.location.host + "/organismo/ws";
      const subprots = fichaMemoria ? ["esme.organismo.v1", "esme.ficha." + fichaMemoria] : ["esme.organismo.v1"];
      const ws = new WebSocket(wsUrl, subprots);
      wsActivo = ws;
      ws.addEventListener("open", () => {
        $("pill-canal").textContent = "CANAL: WS en vivo";
        $("pill-canal").dataset.tono = "ok";
        agregarLog("Canal WebSocket /organismo/ws conectado.");
      });
      ws.addEventListener("message", (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          manejarEventoVivo(msg);
        } catch {}
      });
      ws.addEventListener("error", () => {
        // Fallback silencioso a SSE autenticado por fetch si WS falla
        if (wsActivo === ws) {
          wsActivo = null;
          void conectarSseFetch();
        }
      });
    } catch {
      void conectarSseFetch();
    }
  }

  async function conectarSseFetch() {
    abortSse = new AbortController();
    try {
      const res = await fetch("/organismo/eventos", { headers: cabecerasAuth(), signal: abortSse.signal });
      if (!res.ok || !res.body) return;
      $("pill-canal").textContent = "CANAL: SSE en vivo";
      $("pill-canal").dataset.tono = "ok";
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\\n\\n")) >= 0) {
          const bloque = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const lineaData = bloque.split("\\n").find((l) => l.startsWith("data:"));
          if (lineaData) {
            try { manejarEventoVivo(JSON.parse(lineaData.slice(5).trim())); } catch {}
          }
        }
      }
    } catch {}
  }

  function manejarEventoVivo(ev) {
    if (!ev || typeof ev !== "object") return;
    if (ev.tipo === "estado" && ev.datos) {
      aplicarEstado(ev.datos);
    } else if (ev.tipo === "canarios.actualizado" && ev.datos) {
      pintarCanarios(ev.datos);
      agregarLog("Auditoría de canarios completada: " + ev.datos.fugas + " fugas.");
    } else if (ev.tipo === "dirigir.iniciado" && ev.corrida) {
      agregarLog("Corrida iniciada (" + ev.corrida.corridaId + "): " + ev.corrida.objetivo);
      void refrescarEstado();
    } else if (ev.tipo === "dirigir.progreso") {
      agregarLog("[" + ev.corridaId + "] " + ev.linea);
    } else if (ev.tipo === "dirigir.completado" && ev.recibo) {
      agregarLog("Recibo sellado (" + ev.recibo.id + "): " + ev.recibo.nivel);
      reciboSeleccionadoId = ev.recibo.id;
      if (ev.superficie) pintarSuperficieA2UI(ev.superficie, ev.recibo.huella);
      void refrescarEstado();
    } else if (ev.tipo === "dirigir.error") {
      agregarLog("Error en corrida " + ev.corridaId + ": " + ev.error);
      void refrescarEstado();
    } else if (ev.tipo === "pty.actualizado" && ev.sesion) {
      agregarLog("PTY " + ev.sesion.id + " (" + ev.sesion.estado + ", bwrap red=" + (ev.sesion.red ? "true" : "false") + ")");
      void refrescarEstado();
    }
  }

  $("btn-refrescar").addEventListener("click", () => { void refrescarEstado(); });

  $("btn-conectar-ficha").addEventListener("click", async () => {
    fichaMemoria = $("input-ficha").value.trim();
    $("input-ficha").value = "";
    if (await refrescarEstado()) conectarStreamVivo();
  });

  $("btn-auditar-canarios").addEventListener("click", async () => {
    const btn = $("btn-auditar-canarios");
    btn.disabled = true;
    agregarLog("Ejecutando auditoría matemática de canarios (bwrap red=false)…");
    try {
      const res = await fetch("/organismo/auditar-canarios", { method: "POST", headers: cabecerasAuth() });
      const data = await res.json();
      if (data.ok && data.resultado) pintarCanarios(data.resultado);
    } finally {
      btn.disabled = false;
    }
  });

  $("form-dirigir").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btn-lanzar-dirigir");
    btn.disabled = true;
    try {
      const res = await fetch("/organismo/dirigir", {
        method: "POST",
        headers: cabecerasAuth({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          carpeta: $("dir-carpeta").value.trim(),
          objetivo: $("dir-objetivo").value.trim(),
          clase: $("dir-clase").value,
          modelo: $("dir-modelo").value.trim() || "auto",
        }),
      });
      const data = await res.json();
      if (data.ok) agregarLog("Petición dirigir aceptada: " + data.corridaId);
      else agregarLog("Rechazado (" + res.status + "): " + (data.error || "error"));
    } finally {
      btn.disabled = false;
    }
  });

  void (async () => {
    const ok = await refrescarEstado();
    if (ok) conectarStreamVivo();
  })();
})();
</script>
</body>
</html>`;
}

/** Atiende `GET /`, `GET /portal` (Portal Universal), `GET /cabina` (Cabina Técnica), `GET /manifest.webmanifest` y `GET /sw.js`, solo en bucle local con CSP estricta. */
export function manejarPeticionCabina(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opciones: { readonly puerto: () => number; readonly origenesPermitidos: ReadonlySet<string> },
): boolean {
  const rawUrl = req.url ?? "/";
  const pathname = rawUrl.includes("?") ? rawUrl.slice(0, rawUrl.indexOf("?")) : rawUrl;
  const esCabina = pathname === "/cabina" || pathname === "/cabina/";
  const esPortal = pathname === "/" || pathname === "/portal" || pathname === "/portal/";
  const esManifest = pathname === "/manifest.webmanifest";
  const esSw = pathname === "/sw.js";
  if (!esCabina && !esPortal && !esManifest && !esSw) return false;

  if (!esHostBucleValido(req.headers.host)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end("cabina rechazada: cabecera Host fuera de bucle local\n");
    return true;
  }
  if (!esOrigenPermitidoCabina(req.headers.origin, opciones.puerto(), opciones.origenesPermitidos)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end("cabina rechazada: cabecera Origin ajena\n");
    return true;
  }
  if ((req.method ?? "GET").toUpperCase() !== "GET") {
    const rutaEtq = esPortal ? "/portal" : esCabina ? "/cabina" : esManifest ? "/manifest.webmanifest" : "/sw.js";
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", Allow: "GET", "Cache-Control": "no-store" });
    res.end(`solo GET permitido en ${rutaEtq}\n`);
    return true;
  }

  if (esManifest) {
    res.writeHead(200, {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    res.end(renderizarManifestPwa());
    return true;
  }

  if (esSw) {
    res.writeHead(200, {
      "Content-Type": "application/javascript; charset=utf-8",
      "Content-Security-Policy": CSP_SERVICE_WORKER,
      "Service-Worker-Allowed": "/",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    res.end(renderizarServiceWorkerPwa());
    return true;
  }

  const html = esPortal ? renderizarHtmlPortalUniversal() : renderizarHtmlCabinaViva();
  const csp = esPortal ? CSP_PORTAL_UNIVERSAL : CSP_CABINA_VIVA;
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": csp,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  res.end(html);
  return true;
}
