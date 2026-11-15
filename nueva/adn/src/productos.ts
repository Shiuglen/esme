import { medirContrastes } from './contraste.js'
import { contarFichas } from './fichas.js'
import type { Adn, Donde, Tema } from './tipos.js'

const DONDE_EN_LLANO: Record<Donde, string> = {
  harness: 'el motor de Esme',
  app: 'la app',
  tienda: 'la Tienda',
  adn: 'el propio ADN',
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** Texto con `código` entre comillas inversas, escapado. */
const conCodigo = (s: string) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>')

// ---------- (a) tokens.css ----------

function bloque(adn: Adn, tema: Tema, sangria: string): string {
  return Object.entries(adn.escena.tokens[tema])
    .map(([k, v]) => `${sangria}--${k}: ${v};`)
    .join('\n')
}

export function tokensCss(adn: Adn, huella: string): string {
  const razones = medirContrastes(adn)
    .map((m) => ` *   ${m.tema.padEnd(6)} ${m.texto} sobre ${m.sobre}: ${m.razon.toFixed(2)}`)
    .join('\n')
  return `/* Generado de adn.json (huella ${huella}). No lo edites a mano: npm run generar.
 * Rasgo 5, Escena: un solo color vivo, para «te necesita» y para el veredicto.
 * Contraste WCAG medido (mínimo exigido ${adn.escena.contraste_minimo}):
${razones}
 */
:root {
${bloque(adn, 'claro', '  ')}
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
${bloque(adn, 'oscuro', '    ')}
    color-scheme: dark;
  }
}
:root[data-theme="dark"] {
${bloque(adn, 'oscuro', '  ')}
  color-scheme: dark;
}
`
}

// ---------- (b) fragmento-ia.md ----------

export function fragmentoIa(adn: Adn): string {
  const lineas = adn.rasgos.map((r) => `${r.numero}. ${r.nombre}: ${r.ia}`)
  return `# Reglas de Esme
${lineas.join('\n')}
Intocable: ${adn.anclas.map((a) => a.id).join(', ')}.
`
}

export function fichasDelFragmento(adn: Adn): number {
  return contarFichas(fragmentoIa(adn))
}

// ---------- (d) comprobaciones.json ----------

export function comprobacionesJson(adn: Adn, huella: string): string {
  const lista = adn.rasgos.flatMap((r) =>
    r.comprobaciones.map((c) => ({
      id: c.id,
      rasgo: r.id,
      rasgo_nombre: r.nombre,
      texto: c.texto,
      donde: c.donde,
      tipo: c.tipo,
      tecnico: c.tecnico,
    })),
  )
  const porPaquete: Record<string, string[]> = { harness: [], app: [], tienda: [], adn: [] }
  for (const c of lista) porPaquete[c.donde]?.push(c.id)
  const salida = {
    generado_de: 'adn.json',
    version: adn.version,
    huella,
    total: lista.length,
    por_paquete: porPaquete,
    comprobaciones: lista,
  }
  return JSON.stringify(salida, null, 2) + '\n'
}

// ---------- (c) por-que-esme-es-asi.html ----------

function paginaCss(adn: Adn, huella: string): string {
  return `${tokensCss(adn, huella)}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--fondo);color:var(--tinta);font:400 1.0625rem/1.6 "Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-feature-settings:"ss01","cv11";-webkit-font-smoothing:antialiased}
.pagina{max-width:46rem;margin:0 auto;padding:clamp(2.5rem,8vw,6rem) 1rem 5rem}
.sobre{font-size:.8125rem;letter-spacing:.12em;text-transform:uppercase;color:var(--tinta-2);margin:0 0 1.25rem}
h1{font:400 clamp(2.5rem,9vw,4.5rem)/1.02 "Instrument Serif",Georgia,"Times New Roman",serif;letter-spacing:-.015em;margin:0 0 1.5rem}
.entradilla{font-size:1.25rem;line-height:1.5;color:var(--tinta-2);margin:0 0 3rem;max-width:36rem}
.indice{display:flex;flex-wrap:wrap;gap:.5rem;list-style:none;padding:0;margin:0 0 4rem}
.indice a{display:inline-block;padding:.4rem .8rem;border:1px solid var(--linea);border-radius:999px;color:var(--tinta);text-decoration:none;font-size:.9375rem;background:var(--superficie)}
.indice a:hover{border-color:var(--tinta-2)}
.indice a:focus-visible,summary:focus-visible{outline:2px solid var(--tinta);outline-offset:3px}
.rasgo{padding:3rem 0;border-top:1px solid var(--linea)}
.numero{font:400 1rem/1 "Instrument Serif",Georgia,serif;color:var(--tinta-2);margin:0 0 .75rem}
h2{font:400 clamp(1.75rem,5vw,2.5rem)/1.1 "Instrument Serif",Georgia,serif;letter-spacing:-.01em;margin:0 0 .5rem}
.frase{font-size:1.1875rem;font-weight:500;margin:0 0 1.5rem}
h3{font-size:.8125rem;letter-spacing:.1em;text-transform:uppercase;color:var(--tinta-2);margin:1.75rem 0 .5rem;font-weight:600}
.rasgo p,.rasgo li{margin:.25rem 0}
.rasgo ul{padding-left:1.25rem;margin:0}
.vigila li{list-style:none;margin-left:-1.25rem;display:flex;gap:.75rem;align-items:baseline}
.donde{flex:none;font-size:.75rem;padding:.1rem .5rem;border:1px solid var(--linea);border-radius:999px;color:var(--tinta-2);background:var(--superficie);white-space:nowrap}
.demo{display:flex;flex-wrap:wrap;gap:.75rem;margin:1.5rem 0 0}
.sello{display:inline-flex;align-items:center;gap:.5rem;padding:.45rem .9rem;border-radius:999px;font-size:.9375rem;font-weight:500}
.sello.vivo{background:var(--vivo);color:var(--vivo-tinta)}
.sello.quieto{background:var(--superficie);color:var(--tinta-2);border:1px solid var(--linea)}
details{margin-top:1.5rem;border:1px solid var(--linea);border-radius:.75rem;background:var(--superficie)}
summary{cursor:pointer;padding:.75rem 1rem;font-weight:500;color:var(--tinta-2);list-style:none}
summary::-webkit-details-marker{display:none}
summary::before{content:"+";display:inline-block;width:1.25rem;color:var(--tinta-2)}
details[open] summary::before{content:"−"}
.detalles{padding:0 1rem 1rem;font-size:.9375rem;color:var(--tinta-2)}
.detalles code{font:500 .85em ui-monospace,"Geist Mono",SFMono-Regular,Menlo,monospace;background:var(--fondo);padding:.1em .35em;border-radius:.3em}
.detalles dt{font-weight:600;color:var(--tinta);margin-top:.75rem}
.detalles dd{margin:.1rem 0 0}
.anclas{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(14rem,1fr));margin:1.5rem 0 0;padding:0;list-style:none}
.anclas li{padding:1rem 1.1rem;border:1px solid var(--linea);border-radius:.9rem;background:var(--superficie)}
.anclas strong{display:block;margin-bottom:.25rem}
table{border-collapse:collapse;width:100%;font-size:.875rem}
th,td{text-align:left;padding:.35rem .5rem;border-bottom:1px solid var(--linea)}
.pie{margin-top:4rem;padding-top:1.5rem;border-top:1px solid var(--linea);color:var(--tinta-2);font-size:.875rem}`
}

function tablaContraste(adn: Adn): string {
  const filas = medirContrastes(adn)
    .map((m) => `<tr><td>${m.tema}</td><td>${esc(m.texto)} sobre ${esc(m.sobre)}</td><td>${m.razon.toFixed(2)}</td></tr>`)
    .join('')
  return `<table><thead><tr><th>Tema</th><th>Par</th><th>Contraste</th></tr></thead><tbody>${filas}</tbody></table>`
}

function seccionRasgo(adn: Adn, i: number): string {
  const r = adn.rasgos[i]!
  const vigila = r.comprobaciones
    .map((c) => `<li><span class="donde">${esc(DONDE_EN_LLANO[c.donde])}</span><span>${esc(c.texto)}</span></li>`)
    .join('')
  const tecnicas = r.comprobaciones.map((c) => `<dt>${esc(c.id)}</dt><dd>${conCodigo(c.tecnico)}</dd>`).join('')
  const demo =
    r.id === 'escena'
      ? `<div class="demo" aria-label="Ejemplo"><span class="sello vivo">Te necesita</span><span class="sello vivo">Pasó</span><span class="sello quieto">Todo lo demás, sin color</span></div>`
      : ''
  const tablaDetalle = r.id === 'escena' ? `<dt>Contraste medido</dt><dd>${tablaContraste(adn)}</dd>` : ''
  return `<section class="rasgo" id="${esc(r.id)}">
<p class="numero">${r.numero} de ${adn.rasgos.length}</p>
<h2>${esc(r.nombre)}</h2>
<p class="frase">${esc(r.frase)}</p>
<h3>Qué es</h3>
<ul>${r.que_es.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
<h3>Entra si…</h3>
<ul>${r.entra_si.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
${demo}
<h3>Quién lo vigila</h3>
<ul class="vigila">${vigila}</ul>
<details><summary>Detalles</summary><div class="detalles"><p>${conCodigo(r.detalle)}</p><dl>${tecnicas}${tablaDetalle}</dl></div></details>
</section>`
}

export function paginaHtml(adn: Adn, huella: string): string {
  const indice = adn.rasgos.map((r) => `<li><a href="#${esc(r.id)}">${r.numero}. ${esc(r.nombre)}</a></li>`).join('')
  const rasgos = adn.rasgos.map((_, i) => seccionRasgo(adn, i)).join('\n')
  const anclas = adn.anclas.map((a) => `<li><strong>${esc(a.nombre)}</strong>${esc(a.frase)}</li>`).join('')
  const total = adn.rasgos.reduce((n, r) => n + r.comprobaciones.length, 0)
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(adn.titulo)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Instrument+Serif&display=swap" rel="stylesheet">
<style>
${paginaCss(adn, huella)}
</style>
</head>
<body>
<main class="pagina">
<p class="sobre">Esme · versión ${esc(adn.version)}</p>
<h1>${esc(adn.titulo)}</h1>
<p class="entradilla">${esc(adn.entradilla)}</p>
<ul class="indice">${indice}</ul>
${rasgos}
<section class="rasgo" id="anclas">
<h2>Lo que nunca cambia</h2>
<p class="frase">Cuatro cosas que ninguna plantilla puede tocar.</p>
<ul class="anclas">${anclas}</ul>
</section>
<p class="pie">${adn.rasgos.length} rasgos y ${total} comprobaciones automáticas. Esta página sale de un único fichero fuente (huella ${esc(huella)}, ${esc(adn.fecha)}). Si alguien la cambia a mano, una prueba lo detecta.</p>
</main>
</body>
</html>
`
}
