// La página del recibo: UN archivo, generado desde el JSON, que se lee sola (sin red, sin animaciones y con un único script de unas líneas que solo copia una orden al portapapeles).
// El aspecto sale del informe de las fases 2 y 3 de la exploración: fondo azul noche, ámbar y verde como acentos, Archivo para el
// texto y JetBrains Mono para las cifras, que van con cifras iguales (tabulares). Las fuentes van dentro, en base64.
import { readFileSync } from "node:fs";
import { duracion, dinero, fichas, kDeN, miles, porcentaje } from "./formato.js";
import type { ReciboDirigir } from "./recibo.js";
import { esSinDato } from "./tipos.js";

const e = (x: unknown): string => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

let tipografias: string | undefined;
function fuentes(): string {
  if (tipografias !== undefined) return tipografias;
  const leer = (n: string) => `data:font/woff2;base64,${readFileSync(new URL(`./fuentes/${n}`, import.meta.url)).toString("base64")}`;
  try {
    tipografias = [
      `@font-face{font-family:"Archivo";src:url(${leer("archivo-latin-wdth-normal.woff2")}) format("woff2");font-weight:100 900;font-stretch:62% 125%;font-display:swap}`,
      `@font-face{font-family:"JB";src:url(${leer("jetbrains-mono-latin-wght-normal.woff2")}) format("woff2");font-weight:100 800;font-display:swap}`,
    ].join("\n");
  } catch { tipografias = ""; } // sin las fuentes, la página sigue legible con las del sistema
  return tipografias;
}

const ESTILO = `
:root{--fondo:#0c0f14;--plano:#131822;--plano2:#19202c;--raya:#263040;--tinta:#ebe8df;--suave:#a4abb8;--tenue:#6f7887;--ambar:#e9c57c;--verde:#57d3b4;--rojo:#ec8573}
*{box-sizing:border-box}
html{background:var(--fondo);color:var(--tinta);-webkit-text-size-adjust:100%}
body{margin:0;font:400 16px/1.55 "Archivo",system-ui,sans-serif;background:var(--fondo)}
.hoja{max-width:860px;margin:0 auto;padding:0 20px 60px}
h1,h2,h3{font-stretch:112%;line-height:1.12;letter-spacing:-.01em;margin:0}
h1{font-size:clamp(26px,5vw,40px);font-weight:620;margin:10px 0 18px;overflow-wrap:anywhere}
h2{font-size:clamp(21px,3vw,27px);font-weight:620;margin:54px 0 16px;padding-top:20px;border-top:1px solid var(--raya)}
h3{font-size:16.5px;font-weight:620;margin:24px 0 8px}
p{margin:0 0 12px;max-width:70ch}
ul,ol{margin:0 0 14px;padding-left:20px;max-width:72ch}
li{margin:0 0 6px}
strong{font-weight:640;color:#fff}
.num,code{font-family:"JB",ui-monospace,monospace;font-size:.88em;font-variant-numeric:tabular-nums}
code{background:var(--plano2);padding:1px 6px;border-radius:4px;color:#d8dbe2;overflow-wrap:anywhere}
.suave{color:var(--suave)}
.pre{font-family:"JB",ui-monospace,monospace;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--plano2);border-radius:6px;padding:6px 9px;margin:4px 0;display:block}
.etiqueta{font:500 12.5px/1 "JB",monospace;letter-spacing:.03em;color:var(--tenue);padding-top:30px;display:block}
.veredicto{display:inline-block;font-stretch:112%;font-weight:640;font-size:17px;padding:7px 14px;border-radius:8px;border:1px solid;margin:0 0 10px}
.veredicto.verde{color:var(--verde);border-color:rgba(87,211,180,.5);background:rgba(87,211,180,.08)}
.veredicto.ambar{color:var(--ambar);border-color:rgba(233,197,124,.5);background:rgba(233,197,124,.08)}
.veredicto.rojo{color:var(--rojo);border-color:rgba(236,133,115,.55);background:rgba(236,133,115,.08)}
.tres{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:22px 0 6px}
.cifra{background:var(--plano);border:1px solid var(--raya);border-radius:12px;padding:16px 16px 14px}
.cifra small{display:block;color:var(--suave);font-size:13.5px;margin-bottom:6px}
.cifra b{display:block;font:600 26px/1.15 "JB",monospace;font-variant-numeric:tabular-nums;color:#fff;overflow-wrap:anywhere}
.cifra span{display:block;color:var(--suave);font-size:13.5px;margin-top:7px;line-height:1.4}
.decide{display:grid;gap:12px}
.opcion{background:var(--plano);border:1px solid var(--raya);border-radius:12px;padding:14px 16px}
.opcion b{display:block;color:#fff;font-stretch:108%;font-weight:620}
.opcion p{margin:4px 0 8px;color:var(--suave);font-size:15px}
.opcion .orden{display:block;font-size:14px;padding:7px 10px;user-select:all;-webkit-user-select:all}
.opcion.apagada{opacity:.55}
.boton{font:600 14px/1 "Archivo",system-ui,sans-serif;color:var(--fondo);background:var(--ambar);border:0;border-radius:8px;padding:9px 14px;cursor:pointer;margin:2px 0 4px}
.boton:focus-visible{outline:2px solid #fff;outline-offset:2px}
.llano{background:var(--plano);border:1px solid var(--raya);border-radius:12px;padding:14px 18px 6px;margin:14px 0 8px}
.llano p{margin:0 0 10px;max-width:72ch}
.aviso{border:1px solid rgba(236,133,115,.55);background:rgba(236,133,115,.08);border-radius:10px;padding:10px 14px;margin:14px 0}
.tabla{overflow-x:auto;margin:14px 0 20px;border:1px solid var(--raya);border-radius:10px;background:var(--plano)}
table{border-collapse:collapse;width:100%;font-size:14.5px;line-height:1.4}
th,td{text-align:left;vertical-align:top;padding:9px 12px;border-bottom:1px solid var(--raya)}
th{font-weight:600;color:var(--suave);font-size:13px;background:var(--plano2)}
tr:last-child td{border-bottom:0}
td.n,th.n{text-align:right;font-family:"JB",monospace;font-variant-numeric:tabular-nums;white-space:nowrap}
.marca{display:inline-block;font:500 12px/1 "JB",monospace;padding:4px 7px;border-radius:5px;border:1px solid;white-space:nowrap}
.si{color:var(--verde);border-color:rgba(87,211,180,.45)}
.no{color:var(--rojo);border-color:rgba(236,133,115,.5)}
.sd{color:var(--ambar);border-color:rgba(233,197,124,.45)}
.archivo{background:var(--plano);border:1px solid var(--raya);border-radius:12px;padding:14px 16px;margin:12px 0}
.archivo h3{margin:0 0 10px;font-family:"JB",monospace;font-size:15px;font-weight:600;overflow-wrap:anywhere}
.fila{display:grid;grid-template-columns:150px 1fr;gap:6px 14px;align-items:center;margin:7px 0;font-size:14px}
.fila .nombre{color:var(--suave)}
.barra{position:relative;height:16px;border-radius:5px;background:var(--plano2);border:1px solid var(--raya);overflow:hidden}
.barra .relleno{position:absolute;left:0;top:0;bottom:0;background:var(--rojo)}
.barra.llega .relleno{background:var(--verde)}
.barra .liston{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--ambar)}
.fila .dato{grid-column:2;color:var(--suave);font-size:13.5px;margin-top:-2px}
.viva{border-left:3px solid var(--rojo);padding:4px 0 4px 12px;margin:10px 0}
.viva b{font-family:"JB",monospace;font-size:13.5px;font-weight:600;color:#fff}
.nota{border-left:3px solid var(--ambar);padding:4px 0 4px 14px;margin:16px 0;color:#dcdfe5;max-width:70ch}
dl.rastro{display:grid;grid-template-columns:150px 1fr;gap:8px 16px;font-size:14.5px;margin:0}
dl.rastro dt{color:var(--suave)}
dl.rastro dd{margin:0;overflow-wrap:anywhere}
@media (max-width:760px){
  body{font-size:15.5px}
  .tres{grid-template-columns:1fr}
  .fila{grid-template-columns:1fr}
  .fila .dato{grid-column:1}
  dl.rastro{grid-template-columns:1fr;gap:2px 0}
  dl.rastro dt{margin-top:8px}
}
`;

const claseVeredicto = (n: ReciboDirigir["veredicto"]["nivel"]) => (n === "comprobado-con-fuerza" ? "verde" : n === "comprobado-verde-flojo" ? "ambar" : "rojo");
const marcaCumple = (c: boolean | null) => (c === true ? '<span class="marca si">cumple</span>' : c === false ? '<span class="marca no">no cumple</span>' : '<span class="marca sd">sin dato</span>');

type Fa = NonNullable<Extract<ReciboDirigir["comprobacion"]["fuerza"], { liston: number }>>["despues"]["bruta"][number];

function agregado(archivos: readonly Fa[]): { k: number; n: number } {
  return { k: archivos.reduce((a, x) => a + x.atrapadas, 0), n: archivos.reduce((a, x) => a + x.juzgadas, 0) };
}

function barra(f: Fa, liston: number, titulo: string): string {
  const p = f.porcentaje;
  const llega = p !== null && p >= liston;
  return [
    `<div class="fila"><span class="nombre">${e(titulo)}</span><div class="barra${llega ? " llega" : ""}" role="img" aria-label="${e(titulo)}: ${e(porcentaje(p))}"><span class="relleno" style="width:${p === null ? 0 : Math.round(p * 100)}%"></span><span class="liston" style="left:${Math.round(liston * 100)}%"></span></div>`,
    `<span class="dato num">${f.juzgadas === 0 ? "sin roturas juzgadas" : `${kDeN(f.atrapadas, f.juzgadas)} · ${porcentaje(p)} · intervalo ${porcentaje(f.intervalo.bajo)} a ${porcentaje(f.intervalo.alto)}`}${f.sinJuzgar > 0 ? ` · ${f.sinJuzgar} sin juzgar` : ""}</span></div>`,
  ].join("");
}

export function paginaDelRecibo(r: ReciboDirigir): string {
  const f = esSinDato(r.comprobacion.fuerza) ? undefined : r.comprobacion.fuerza;
  const sinDatoFuerza = esSinDato(r.comprobacion.fuerza) ? r.comprobacion.fuerza.motivo : undefined;
  const antes = f && !esSinDato(f.antes) ? agregado(f.antes.archivos as Fa[]) : undefined;
  const despues = f ? agregado(f.despues.bruta as Fa[]) : undefined;
  const ajustada = f ? agregado(f.despues.ajustada as Fa[]) : undefined;
  const nEquiv = f ? f.despues.ajustada.reduce((a, x) => a + (x.equivalentes ?? 0), 0) : 0;
  const pct = (k: number, n: number) => (n === 0 ? null : k / n);

  const razonesNo = r.veredicto.razones.filter((x) => x.cumple !== true);
  const porque = razonesNo.length === 0 ? "Se cumplen las cuatro condiciones." : razonesNo.map((x) => x.texto).join(" ");

  const fueraM = f && !esSinDato(f.fueraDeMuestra) ? f.fueraDeMuestra : undefined;
  const fuera = fueraM ? agregado(fueraM.despues.archivos as Fa[]) : undefined;
  const fueraAntes = fueraM && !esSinDato(fueraM.antes) ? agregado(fueraM.antes.archivos as Fa[]) : undefined;
  const cifraVerde = f && despues && fuera
    ? `<b>${fueraAntes ? `${porcentaje(pct(fueraAntes.k, fueraAntes.n))} → ` : ""}${porcentaje(pct(fuera.k, fuera.n))}</b><span>Fuera de muestra, con roturas que la IA nunca vio: ${fueraAntes ? `${kDeN(fueraAntes.k, fueraAntes.n)} → ` : ""}${kDeN(fuera.k, fuera.n)} atrapadas. Esta cifra decide. Dentro de muestra (las que se le enseñaron), en bruto: ${antes ? `${porcentaje(pct(antes.k, antes.n))} → ` : ""}${porcentaje(pct(despues.k, despues.n))}.${nEquiv > 0 && ajustada ? ` Sin contar ${nEquiv} ${nEquiv === 1 ? "equivalente" : "equivalentes"}: ${porcentaje(pct(ajustada.k, ajustada.n))}.` : ""}</span>`
    : f && despues
    ? `<b>${antes ? porcentaje(pct(antes.k, antes.n)) : "sin dato"} → ${porcentaje(pct(despues.k, despues.n))}</b><span>${antes ? kDeN(antes.k, antes.n) : "sin medida de antes"} → ${kDeN(despues.k, despues.n)} roturas atrapadas, en bruto (${e(f.antesEs === "carpeta-original" ? "antes: la carpeta tal como estaba" : "antes: el cambio sin reforzar")}).${nEquiv > 0 && ajustada ? ` Sin contar ${nEquiv} ${nEquiv === 1 ? "equivalente" : "equivalentes"}: ${porcentaje(pct(ajustada.k, ajustada.n))}.` : ""} <strong>No se pudo medir fuera de muestra</strong>${f.fueraDeMuestra && esSinDato(f.fueraDeMuestra) ? ` (${e(f.fueraDeMuestra.motivo)})` : ""}: sin eso esta cifra no basta.</span>`
    : `<b>sin dato</b><span>${e(sinDatoFuerza ?? "no se midió")}</span>`;
  const cifraCoste = `<b>${e(esSinDato(r.totales.costePagadoUSD) ? "sin dato" : dinero(r.totales.costePagadoUSD))}</b><span>pagado. A precio de lista: ${e(dinero(r.totales.costeListaUSD))}${esSinDato(r.totales.costeListaUSD) ? ` (${e(r.totales.costeListaUSD.motivo)})` : " (estimación)"}.</span>`;
  const cifraTiempo = `<b>${e(duracion(r.totales.duracionMs))}</b><span>${e(esSinDato(r.totales.llamadas) ? "llamadas: sin dato" : `${r.totales.llamadas} llamadas a las IAs`)} en ${r.intentos.length} ${r.intentos.length === 1 ? "paso" : "pasos"}.</span>`;

  const decisiones = r.decisiones.map((d) => `<div class="opcion${d.disponible ? "" : " apagada"}"><b>${e(d.etiqueta)}</b><p>${e(d.dato)}</p>${d.disponible ? `<button type="button" class="boton" data-orden="${e(d.orden)}">Copiar la orden</button> ` : ""}<code class="orden">${e(d.orden)}</code></div>`).join("\n");
  const volatil = [r.rastro.datos, r.rastro.copia].some((x) => /^(?:\/tmp|\/var\/tmp|\/dev\/shm)(?:\/|$)/.test(x));
  const avisoVolatil = volatil ? `<div class="aviso"><strong>Ojo: los datos de esta tarea están en una carpeta temporal</strong> (<code>${e(r.rastro.datos)}</code>). Se pierden al reiniciar el equipo, y con ellos la copia pendiente y las órdenes de abajo. Si quieres conservar el cambio, aplícalo ahora o guarda <code>${e(r.cambio.rutaDiff)}</code>, que está junto a este recibo.</div>` : "";
  const llano = `<div class="llano">${(r.resumenEnLlano ?? []).map((x) => `<p>${e(x)}</p>`).join("")}</div>`;

  const cambioFilas = r.cambio.archivos.map((a) => `<tr><td><code>${e(a.ruta)}</code></td><td>${e(a.tipo === "anadido" ? "añadido" : a.tipo)}</td><td>${a.esPrueba ? "prueba" : "código"}</td><td class="n">+${a.anadidas}</td><td class="n">−${a.quitadas}</td></tr>`).join("");
  const pasos = r.intentos.map((i) => `<li><strong>${e(i.tipo === "encargo" ? "Encargo" : i.tipo === "arreglo" ? "Arreglo" : i.tipo === "refuerzo" ? "Refuerzo" : i.tipo === "lector" ? "Lectura" : "Respuesta al lector")}</strong> · <code>${e(i.modelo)}</code> · ${e(duracion(i.duracionMs))} · ${i.acabo === "ok" ? "salió bien" : i.acabo === "rechazado" ? "<strong>rechazado</strong>" : e(i.acabo)}${i.motivo ? `: ${e(i.motivo)}` : ""}${i.resumen ? `<span class="pre">${e(i.resumen)}</span>` : ""}</li>`).join("");

  const guardas = r.comprobacion.guardas.filter((g) => !g.ok);
  const guardasHtml = guardas.length === 0 ? "" : `<h3>Intentos rechazados por las reglas</h3><ul>${guardas.map((g) => `<li>Intento ${g.intento}: ${g.violaciones.map((v) => e(`${v.ruta}: ${v.detalle}`)).join("; ")}.${g.restauradas.length > 0 ? ` Se dejó como estaba: ${g.restauradas.map((x) => `<code>${e(x)}</code>`).join(", ")}.` : ""}</li>`).join("")}</ul>`;

  const ordenes = r.comprobacion.pruebas.ordenes.map((o) => `<tr><td>${e(o.nombre)}</td><td><code>${e(o.orden)}</code></td><td>${o.paso ? '<span class="marca si">pasó</span>' : `<span class="marca no">${e(o.estado)}</span>`}</td><td class="n">${e(duracion(o.ms))}</td></tr>`).join("");

  let fuerzaHtml: string;
  if (!f) fuerzaHtml = `<div class="nota">No hay medida de la fuerza del verde: ${e(sinDatoFuerza ?? "sin dato")}</div>`;
  else {
    const muestreo = (a: Fa) => (a.candidatas > a.total ? `se midieron ${a.total} de ${a.candidatas} roturas posibles (una muestra)` : `se midieron las ${a.total} roturas posibles`);
    const porArchivo = f.despues.bruta.map((b, idx) => {
      const aj = f.despues.ajustada[idx];
      const ant = esSinDato(f.antes) ? undefined : f.antes.archivos.find((x) => x.archivo === b.archivo);
      return `<div class="archivo"><h3>${e(b.archivo)} · dentro de muestra</h3>${ant ? barra(ant, f.liston, f.antesEs === "carpeta-original" ? "Antes" : "Cambio sin reforzar") : ""}${barra(b, f.liston, "Después (en bruto)")}${aj && (aj.equivalentes ?? 0) > 0 ? barra(aj, f.liston, "Sin las equivalentes") : ""}<p class="suave">${e(muestreo(b))}.</p>${b.estado === "no-medido" ? `<p class="suave">No se pudo medir: ${e(b.motivo ?? "sin motivo")}.</p>` : ""}</div>`;
    }).join("");
    const fueraHtml = fueraM
      ? `<h3>Fuera de muestra: lo que decide</h3><p class="suave">${e(fueraM.descripcion)} Operadores nuevos: ${fueraM.operadores.map((x) => e(x)).join(", ")}.</p>${fueraM.despues.archivos.map((b) => { const ant = esSinDato(fueraM.antes) ? undefined : fueraM.antes.archivos.find((x) => x.archivo === b.archivo); return `<div class="archivo"><h3>${e(b.archivo)} · fuera de muestra</h3>${ant ? barra(ant, f.liston, "Antes") : ""}${barra(b, f.liston, "Después")}<p class="suave">${e(muestreo(b))}.</p></div>`; }).join("")}${fueraM.vivas.length > 0 ? `<p>Roturas que ninguna prueba atrapa, fuera de muestra (${fueraM.vivas.length}):</p>${fueraM.vivas.slice(0, 12).map((v) => `<div class="viva"><b>${e(v.rotura.archivo)}:${v.rotura.linea}</b> · ${e(v.rotura.operador)}<span class="pre">ahora:  ${e(v.rotura.antes.trim())}</span><span class="pre">rota:   ${e(v.rotura.despues.trim() === "" ? "(línea borrada)" : v.rotura.despues.trim())}</span></div>`).join("")}${fueraM.vivas.length > 12 ? `<p class="suave">… y ${fueraM.vivas.length - 12} más (están en el JSON).</p>` : ""}` : ""}`
      : `<div class="nota"><strong>No se midió fuera de muestra.</strong> ${e(esSinDato(f.fueraDeMuestra) ? f.fueraDeMuestra.motivo : "sin dato")}. Sin eso, la cifra de dentro de muestra no basta: quien escribió las pruebas vio esas roturas.</div>`;
    const aisl = f.mediciones.find((x) => x.aislamiento)?.aislamiento;
    const aislHtml = aisl ? `<p class="${aisl.aislado ? "suave" : "aviso"}">${aisl.aislado ? `El código que se midió corrió dentro de un aislamiento (${e(aisl.nombre)}): sin red, ${aisl.hogar === "vacio" ? "con una carpeta personal vacía" : "con tu carpeta personal"}, con el entorno en lista blanca y con el sistema en solo lectura.` : `<strong>El código que se midió NO corrió aislado:</strong> ${e(aisl.motivo ?? "sin motivo")}. Corrió con tus permisos y con red.`}</p>` : "";
    const vivas = f.vivas.length === 0 ? "<p>No queda ninguna rotura viva dentro de muestra.</p>" : f.vivas.map((v) => `<div class="viva"><b>${e(v.rotura.archivo)}:${v.rotura.linea}</b> · ${e(v.rotura.operador)}<span class="pre">ahora:  ${e(v.rotura.antes.trim())}</span><span class="pre">rota:   ${e(v.rotura.despues.trim() === "" ? "(línea borrada)" : v.rotura.despues.trim())}</span>${v.razonAutora ? `<span class="suave">La IA autora la da por equivalente: ${e(v.razonAutora)}</span>` : ""}</div>`).join("");
    const equiv = f.equivalentes.length === 0 ? "" : `<h3>Roturas que se dan por equivalentes</h3>${f.equivalentes.map((q) => `<div class="viva"><b>${e(q.rotura.archivo)}:${q.rotura.linea}</b> · ${q.cuenta ? "no cuenta" : "sigue contando"} <span class="suave">(lector: ${e(q.lector === "de-acuerdo" ? "de acuerdo" : q.lector === "en-desacuerdo" ? "en desacuerdo" : "sin opinión")})</span>${q.nota ? ` <span class="suave">${e(q.nota)}</span>` : ""}<span class="pre">${e(q.rotura.antes.trim())}  →  ${e(q.rotura.despues.trim())}</span><span class="suave">Autora: ${e(q.razonAutora)}${q.razonLector ? ` · Lector: ${e(q.razonLector)}` : ""}</span></div>`).join("")}`;
    fuerzaHtml = `<p class="suave">Listón: ${porcentaje(f.liston)}. La raya ámbar de cada barra es el listón. «k de n»: roturas atrapadas de las que se pudieron juzgar. «Dentro de muestra» son las roturas de la lista que se le dio a la IA; «fuera de muestra», otras que nunca vio. Decide la de fuera de muestra, contada en bruto.</p>${fueraHtml}${aislHtml}<h3>Dentro de muestra (informa)</h3>${porArchivo}<h3>Roturas que ninguna prueba atrapa, dentro de muestra</h3>${vivas}${equiv}`;
  }

  const condiciones = r.veredicto.razones.map((x) => `<tr><td><code>(${e(x.criterio)})</code></td><td>${marcaCumple(x.cumple)}</td><td>${e(x.texto)}</td></tr>`).join("");
  const reglas = r.criterio.niveles.map((n) => `<li><strong>${e(n.titulo)}.</strong> ${e(n.regla)}</li>`).join("");

  const lectorHtml = !r.lector.ejecutado
    ? `<div class="nota">${e(r.lector.nota)}</div>${r.lector.intentosFallidos.length > 0 ? `<ul>${r.lector.intentosFallidos.map((x) => `<li><code>${e(x.modelo)}</code>: ${e(x.porque)}</li>`).join("")}</ul>` : ""}`
    : `<p>Leyó el cambio <code>${e(r.lector.modelo ?? "sin dato")}</code>${r.lector.vioElCodigo ? " con el código fuente completo delante" : " (sin el código fuente completo)"} (${e(r.lector.casa ?? "sin dato")}${r.lector.mismaCasa ? "; <strong>misma casa</strong> que el autor" : r.lector.mismaCasa === false ? "; otra casa que el autor" : ""}).</p><div class="nota">${e(r.lector.nota)}</div>`
      + (r.lector.objeciones.length === 0 ? "<p>No dejó ninguna objeción.</p>" : `<h3>Objeciones</h3>${r.lector.objeciones.map((o) => `<div class="viva"><b>${e(o.archivo)}:${o.linea}</b> · ${e(o.id)} · ronda ${o.ronda} · <span class="marca ${o.estado === "contestada" ? "si" : "no"}">${e(o.estado === "contestada" ? "contestada" : "sin contestar")}</span><p>${e(o.texto)}</p>${o.respuestaAutora ? `<span class="suave">Respuesta de la autora: ${e(o.respuestaAutora)}</span>` : ""}</div>`).join("")}`)
      + (r.lector.intentosFallidos.length > 0 ? `<h3>Lectores que no contestaron</h3><ul>${r.lector.intentosFallidos.map((x) => `<li><code>${e(x.modelo)}</code>: ${e(x.porque)}</li>`).join("")}</ul>` : "");

  const costeFilas = r.intentos.map((i) => `<tr><td class="n">${i.n}</td><td>${e(i.tipo)}</td><td><code>${e(i.modelo)}</code></td><td class="n">${e(esSinDato(i.llamadas) ? "sin dato" : String(i.llamadas))}</td><td>${e(fichas(i.fichas))}</td><td class="n">${e(dinero(i.costeLista))}</td><td class="n">${e(dinero(i.costePagadoUSD))}</td><td class="n">${e(duracion(i.duracionMs))}</td></tr>`).join("");

  const permisos = esSinDato(r.permisos) ? `sin dato (${e(r.permisos.motivo)})` : `${r.permisos.politica} decididas por la política, ${r.permisos.persona} por la persona, ${r.permisos.denegadas} denegadas`;

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark">
<title>Recibo ${e(r.id)}</title>
<style>
${fuentes()}
${ESTILO}</style></head><body><main class="hoja">
<span class="etiqueta">RECIBO DE ESME · DIRIGIR · ${e(r.id)}</span>
<h1>${e(r.objetivo.texto)}</h1>
<div class="veredicto ${claseVeredicto(r.veredicto.nivel)}">${e(r.veredicto.titulo)}${r.veredicto.margen === "sin-margen" ? " · sin margen estadístico" : ""}</div>
<p>${e(porque)}</p>
<span class="etiqueta">EN POCAS PALABRAS</span>
${llano}
<div class="tres">
<div class="cifra"><small>El verde vale</small>${cifraVerde}</div>
<div class="cifra"><small>Lo que costó</small>${cifraCoste}</div>
<div class="cifra"><small>Lo que tardó</small>${cifraTiempo}</div>
</div>

<h2 id="decidir">Lo que puedes decidir</h2>
<p class="suave">Esme no aplicó nada: el cambio sigue en una copia aparte. Pulsa el botón para copiar la orden y pégala en una terminal, o selecciónala de aquí.</p>
${avisoVolatil}
<div class="decide">
${decisiones}
</div>

<h2 id="hecho">Qué se hizo</h2>
<p>Objetivo (${e(r.objetivo.clase === "reforzar" ? "reforzar pruebas" : "cambiar código")}) sobre <code>${e(r.objetivo.carpeta)}</code>.</p>
<div class="tabla"><table><thead><tr><th>Archivo</th><th>Cambio</th><th>Qué es</th><th class="n">Entran</th><th class="n">Salen</th></tr></thead><tbody>${cambioFilas || '<tr><td colspan="5">Sin cambios.</td></tr>'}</tbody></table></div>
<ol>${pasos}</ol>
${guardasHtml}

<h2 id="asi">Por qué así</h2>
<p><strong>IA elegida:</strong> <code>${e(r.reparto.elegida ?? "ninguna")}</code>. ${e(r.reparto.motivo)}</p>
${r.reparto.subidas.length > 0 ? `<p><strong>Subidas:</strong></p><ul>${r.reparto.subidas.map((s) => `<li><code>${e(s.de)}</code> → <code>${e(s.a)}</code>: ${e(s.porque)}</li>`).join("")}</ul>` : ""}
<h3>Alternativas descartadas</h3>
<ul>${r.reparto.descartadas.map((d) => `<li><code>${e(d.id)}</code>: ${e(d.porque)}</li>`).join("")}</ul>

<h2 id="comprobado">Qué se comprobó</h2>
<h3>La regla</h3>
<ul>${reglas}</ul>
<div class="tabla"><table><thead><tr><th>Condición</th><th>Estado</th><th>Qué se vio</th></tr></thead><tbody>${condiciones}</tbody></table></div>
<h3>Pruebas del proyecto</h3>
${r.comprobacion.pruebas.excluidas.length > 0 ? `<div class="nota"><strong>Esta comprobación no corre todas las pruebas del proyecto.</strong> Deja fuera ${r.comprobacion.pruebas.excluidas.length} ${r.comprobacion.pruebas.excluidas.length === 1 ? "archivo" : "archivos"} (suelen ser los que no caben en el aislamiento: prueban el propio aislamiento o lanzan procesos). Esme no los ejecutó: <code>${r.comprobacion.pruebas.excluidas.map((x) => e(x)).join("</code>, <code>")}</code>.</div>` : ""}
<p>${e(r.comprobacion.pruebas.resumen)}${r.comprobacion.pruebas.arreglo ? ` Hizo falta arreglar: ${r.comprobacion.pruebas.arreglo.intentos} ${r.comprobacion.pruebas.arreglo.intentos === 1 ? "intento" : "intentos"} (${e(r.comprobacion.pruebas.arreglo.resultado)}).` : ""}</p>
<div class="tabla"><table><thead><tr><th>Comprobación</th><th>Orden</th><th>Estado</th><th class="n">Tiempo</th></tr></thead><tbody>${ordenes || '<tr><td colspan="4">No había órdenes de prueba.</td></tr>'}</tbody></table></div>
${r.comprobacion.pruebas.avisos.length > 0 ? `<ul>${r.comprobacion.pruebas.avisos.map((a) => `<li>${e(a)}</li>`).join("")}</ul>` : ""}
<h3>La fuerza del verde</h3>
${fuerzaHtml}
<h3>Tu carpeta no cambió</h3>
<p>${r.comprobacion.integridad.carpetaIntacta === true ? `Los archivos de tu carpeta, su HEAD y sus ramas quedaron exactamente igual: misma huella antes y después sobre ${miles(r.comprobacion.integridad.entradas)} entradas.${r.comprobacion.integridad.ajenas.length > 0 ? ` Cambiaron ${r.comprobacion.integridad.ajenas.length} ${r.comprobacion.integridad.ajenas.length === 1 ? "caché" : "cachés"} de herramientas que no son del cambio (las toca quien corre las pruebas): ${r.comprobacion.integridad.ajenas.slice(0, 4).map((t) => `<code>${e(t)}</code>`).join(", ")}.` : ""}${r.comprobacion.integridad.toleradas.length > 0 ? ` Con una excepción que se dice aquí y no se esconde: ${r.comprobacion.integridad.toleradas.map((t) => `<code>${e(t)}</code>`).join(", ")}, una carpeta vacía que deja el aislamiento de Claude Code en el repositorio; no es del cambio.` : ""}` : r.comprobacion.integridad.carpetaIntacta === false ? `<strong>Tu carpeta cambió mientras Esme trabajaba.</strong> Esme no escribe en ella (todo corre en copias): puede haber sido cosa tuya o de otro programa. Lo que cambió: ${e(r.comprobacion.integridad.cambios.join("; "))}` : "No se pudo comprobar."}</p>

<h2 id="lector">Qué dijo el lector</h2>
${lectorHtml}

<h2 id="coste">Cuánto costó</h2>
<div class="tabla"><table><thead><tr><th class="n">#</th><th>Paso</th><th>Modelo</th><th class="n">Llamadas</th><th>Fichas</th><th class="n">A precio de lista</th><th class="n">Pagado</th><th class="n">Tiempo</th></tr></thead><tbody>${costeFilas}</tbody></table></div>
<p>Total: ${e(dinero(r.totales.costePagadoUSD))} pagado, ${e(dinero(r.totales.costeListaUSD))} a precio de lista, ${e(duracion(r.totales.duracionMs))}. Fichas: ${e(fichas(r.totales.fichas))}.</p>
<p class="suave">Precio de lista: ${e(r.rastro.tablaPrecios.fuente)} (tabla del ${e(r.rastro.tablaPrecios.fecha)}). Con una suscripción no se paga por tarea: la cifra de lista dice lo que habría costado.</p>
<div class="aviso"><strong>Coste sin contrastar.</strong> ${e(r.rastro.tablaPrecios.nota)}</div>
<p>Permisos: ${permisos}.</p>

<h2 id="rastro">Rastro</h2>
<dl class="rastro">
<dt>Recibo</dt><dd>versión ${r.version} · ${e(r.id)}${r.rastro.anterior ? ` · sigue al ${e(r.rastro.anterior)}` : ""}</dd>
<dt>Fecha</dt><dd>${e(r.creado)}</dd>
<dt>Huella (${e(r.huella.algoritmo)})</dt><dd><code>${e(r.huella.valor)}</code><br><span class="suave">No es una firma: detecta cambios por error, pero quien tenga este archivo podría cambiarlo y volver a sellarlo.</span></dd>
<dt>Huella del cambio</dt><dd><code>${e(r.cambio.huellaDiff)}</code> · <code>${e(r.cambio.rutaDiff)}</code></dd>
<dt>Motor</dt><dd>${e(r.rastro.motor)} · ${e(r.rastro.plataforma)}</dd>
<dt>Sesión</dt><dd><code>${e(r.rastro.sesion)}</code></dd>
<dt>Datos</dt><dd><code>${e(r.rastro.datos)}</code></dd>
<dt>Comprobar el recibo</dt><dd><code>esme-dirigir verificar ${e(r.id)}</code></dd>
</dl>
</main>
<script>document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("button.boton");if(!b)return;var t=b.getAttribute("data-orden");var ok=function(){b.textContent="Copiada"};if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(ok,function(){})}else{var c=b.parentNode.querySelector("code"),r=document.createRange();r.selectNodeContents(c);var s=getSelection();s.removeAllRanges();s.addRange(r);try{document.execCommand("copy");ok()}catch(x){}}});</script>
</body></html>
`;
}
