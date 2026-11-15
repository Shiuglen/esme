// Convierte dist/index.html (un solo fichero, hecho por vite-plugin-singlefile) en:
//   salida/ficha.html        fragmento sin <!doctype>, <html>, <head> ni <body>, listo para publicar
//   salida/ficha.local.html  la misma página con esqueleto completo, para abrirla en local
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const html = readFileSync(path.join(raiz, "dist/index.html"), "utf8")

const trozos = (re) => [...html.matchAll(re)].map((m) => m[0])
// El empaquetador reescribe detalles que no cambian el CSS (espacios, `:root,:host`); aquí se devuelven
// a la forma en que están escritas las normas de la página: margen lateral seguro y variables en `:root`.
const comoSeEscribe = (css) =>
  css
    .replace(/env\((safe-area-inset-(?:left|right|top|bottom)),\s*0px\)/g, "env($1, 0px)")
    .replace(/max\(16px,\s*env\(/g, "max(16px, env(")
    .replaceAll(":root,:host{", ":root{")
    .replaceAll("[data-theme=light]", '[data-theme="light"]')
    .replaceAll("[data-theme=dark]", '[data-theme="dark"]')
const estilos = trozos(/<style\b[^>]*>[\s\S]*?<\/style>/g).map(comoSeEscribe)
const guiones = trozos(/<script\b[^>]*>[\s\S]*?<\/script>/g)
const fuentes = trozos(/<link\b[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>/g)

if (!estilos.length || !guiones.length) throw new Error("dist/index.html no trae estilos o guiones en línea")
if (/<script\b[^>]*\bsrc=/.test(html)) throw new Error("queda un guion externo: la página tiene que ser un solo fichero")
const hojas = trozos(/<link\b[^>]*rel="stylesheet"[^>]*>/g).filter((l) => !l.includes("fonts.googleapis.com"))
if (hojas.length) throw new Error("queda una hoja de estilos externa: " + hojas[0])

const titulo = "<title>La Tienda de Esme</title>"
const meta = '<meta name="claude:viewport-fit-sides" content="cover">'
const cuerpo = ['<div id="root"></div>', ...guiones].join("\n")
const cabeza = [...fuentes, ...estilos].join("\n")

const fragmento = [titulo, meta, cabeza, cuerpo, ""].join("\n")
const local = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${titulo}
${meta}
${cabeza}
</head>
<body>
${cuerpo}
</body>
</html>
`

mkdirSync(path.join(raiz, "salida"), { recursive: true })
writeFileSync(path.join(raiz, "salida/ficha.html"), fragmento)
writeFileSync(path.join(raiz, "salida/ficha.local.html"), local)

const kb = (t) => `${(Buffer.byteLength(t) / 1024).toFixed(0)} KB`
const externos = [...fragmento.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g)].map((m) => new URL(m[1]).hostname)
console.log(`salida/ficha.html ${kb(fragmento)} · salida/ficha.local.html ${kb(local)}`)
console.log(`estilos: ${estilos.length} · guiones: ${guiones.length} · se carga de fuera: ${[...new Set(externos)].join(", ") || "nada"}`)
for (const prohibido of ["<!doctype", "<html", "<head", "<body"]) {
  if (fragmento.toLowerCase().includes(prohibido)) throw new Error(`el fragmento contiene ${prohibido}`)
}
