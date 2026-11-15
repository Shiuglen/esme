// Comprueba el contraste (WCAG 2) de cada plantilla, en claro y en oscuro, leyendo src/plantillas/plantillas.css.
// Falla si un texto baja de 4,5:1 sobre el fondo en el que se usa.
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const css = readFileSync(path.join(raiz, "src/plantillas/plantillas.css"), "utf8")

function oklch(l, c, h) {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S].map((v) => Math.min(1, Math.max(0, v)))
}
const luz = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const contraste = (x, y) => {
  const [a, b] = [luz(x), luz(y)].sort((p, q) => q - p)
  return (a + 0.05) / (b + 0.05)
}
const lee = (t) => {
  const m = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)/.exec(t)
  return oklch(Number(m[1]), Number(m[2]), Number(m[3]))
}

const PARES = [
  ["tinta", "fondo"], ["tinta-2", "fondo"], ["tinta-3", "fondo"],
  ["tinta", "superficie"], ["tinta-2", "superficie"], ["tinta-3", "superficie"],
  ["tinta", "superficie-2"], ["tinta-2", "superficie-2"],
  ["acento", "fondo"], ["acento", "superficie"], ["acento", "acento-velo"], ["acento-tinta", "acento"],
]
let fallos = 0
for (const bloque of css.matchAll(/\[data-plantilla="(\w+)"\] \{([\s\S]*?)\n\}/g)) {
  const colores = {}
  for (const v of bloque[2].matchAll(/--p-([\w-]+): light-dark\((oklch\([^)]*\)), (oklch\([^)]*\))\)/g)) colores[v[1]] = [lee(v[2]), lee(v[3])]
  for (const [modo, i] of [["claro", 0], ["oscuro", 1]]) {
    const linea = PARES.map(([a, b]) => {
      const c = contraste(colores[a][i], colores[b][i])
      if (c < 4.5) fallos++
      return `${a}/${b} ${c.toFixed(1)}${c < 4.5 ? " ✗" : ""}`
    })
    console.log(`${bloque[1]} ${modo}: ${linea.join(" · ")}`)
  }
}
if (fallos) {
  console.error(`${fallos} pares por debajo de 4,5:1`)
  process.exit(1)
}
console.log("todas las plantillas pasan de 4,5:1")
