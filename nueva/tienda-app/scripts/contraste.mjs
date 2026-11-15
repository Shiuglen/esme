// Comprueba el contraste (WCAG) de los colores de la tienda para todos los matices que puede tomar una ficha.
// Las fórmulas son las de src/index.css: si cambian allí, cambian aquí.
const claro = {
  fondo: (h, c) => [0.972, 0.008 * c, h],
  superficie: () => [1, 0, 0],
  superficie2: (h, c) => [0.94, 0.012 * c, h],
  tinta: (h, c) => [0.21, 0.025 * c, h],
  tinta2: (h, c) => [0.42, 0.02 * c, h],
  tinta3: (h, c) => [0.5, 0.015 * c, h],
  acento: (h, c) => [0.22 + 0.18 * c, 0.19 * c, h],
  acentoTinta: () => [1, 0, 0],
  acentoVelo: (h, c) => [0.95 - 0.02 * c, 0.035 * c, h],
  // La tarjeta más clara (--paso 0) en su punto más claro: el arranque del degradado más la luz de arriba (≈ +0,04).
  campo: (h, c) => [0.45 - 0.1 * (1 - c) + 0.04, 0.165 * c, h],
  // La mitad de abajo de la tarjeta, donde va el texto secundario (usos, «Sin estrenar»): el degradado ya ha bajado.
  campoBajo: (h, c) => [0.45 - 0.1 * (1 - c) - 0.08, 0.15 * c, h + 8],
  campoTinta: () => [0.985, 0, 0],
  campoTinta2: (h, c) => [0.94, 0.03 * c, h],
  ambienteA: (h, c) => [0.85, 0.1 * c, h],
  ambienteB: (h, c) => [0.86, 0.09 * c, h + 55],
  ambienteC: (h, c) => [0.87, 0.08 * c, h - 45],
  // Los colores del propio icono detrás de la cabecera (scripts/ambiente.py): luminosidad fija, croma hasta el borde de la gama.
  ambienteFoto: (h, c) => enGama([0.85, 0.2 * c, h]),
}
const oscuro = {
  fondo: (h, c) => [0.155, 0.02 * c, h],
  superficie: (h, c) => [0.212, 0.024 * c, h],
  superficie2: (h, c) => [0.265, 0.03 * c, h],
  tinta: (h) => [0.97, 0.004, h],
  tinta2: (h, c) => [0.79, 0.02 * c, h],
  tinta3: (h, c) => [0.66, 0.02 * c, h],
  acento: (h, c) => [0.96 - 0.14 * c, 0.13 * c, h],
  acentoTinta: (h, c) => [0.17, 0.03 * c, h],
  acentoVelo: (h, c) => [0.27 + 0.02 * c, 0.055 * c, h],
  campo: (h, c) => [0.42 - 0.1 * (1 - c) + 0.04, 0.165 * c, h],
  campoBajo: (h, c) => [0.42 - 0.1 * (1 - c) - 0.08, 0.15 * c, h + 8],
  campoTinta: () => [0.985, 0, 0],
  campoTinta2: (h, c) => [0.94, 0.03 * c, h],
  ambienteA: (h, c) => [0.36, 0.15 * c, h],
  ambienteB: (h, c) => [0.34, 0.13 * c, h + 55],
  ambienteC: (h, c) => [0.3, 0.11 * c, h - 45],
  ambienteFoto: (h, c) => enGama([0.34, 0.2 * c, h]),
}
// [texto, fondo]: todo lo que se lee en la página
const pares = [
  ["tinta", "fondo"], ["tinta", "ambienteA"], ["tinta", "ambienteB"], ["tinta", "ambienteC"], ["tinta", "ambienteFoto"], ["tinta", "superficie"], ["tinta", "superficie2"], ["tinta", "acentoVelo"],
  ["tinta2", "fondo"], ["tinta2", "ambienteA"], ["tinta2", "ambienteB"], ["tinta2", "ambienteC"], ["tinta2", "ambienteFoto"], ["tinta2", "superficie"], ["tinta2", "superficie2"], ["tinta2", "acentoVelo"],
  ["tinta3", "fondo"], ["tinta3", "superficie"],
  ["acento", "fondo"], ["acento", "ambienteA"], ["acento", "ambienteB"], ["acento", "ambienteC"], ["acento", "ambienteFoto"], ["acento", "superficie"], ["acento", "acentoVelo"],
  ["acentoTinta", "acento"], ["campoTinta", "campo"], ["campoTinta2", "campoBajo"],
]

// Como scripts/ambiente.py: misma luminosidad y mismo matiz, con la croma que quepa en la gama sRGB.
function enGama([L, C, H]) {
  const dentro = (c) => {
    const a = c * Math.cos((H * Math.PI) / 180), b = c * Math.sin((H * Math.PI) / 180)
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].every((v) => v >= -1e-4 && v <= 1 + 1e-4)
  }
  if (dentro(C)) return [L, C, H]
  let lo = 0, hi = C
  for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (dentro(mid)) lo = mid; else hi = mid }
  return [L, lo, H]
}

function luminancia([L, C, H]) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const rec = (v) => Math.min(1, Math.max(0, v)) // fuera de gama: se recorta como hace el navegador (aprox.)
  const r = rec(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
  const g = rec(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
  const bl = rec(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl
}
const razon = (x, y) => { const [a, b] = [luminancia(x), luminancia(y)].sort((p, q) => q - p); return (a + 0.05) / (b + 0.05) }

let fallos = 0
for (const [nombre, tema] of [["claro", claro], ["oscuro", oscuro]]) {
  for (const [texto, fondo] of pares) {
    let peor = Infinity, donde = ""
    for (let h = 0; h < 360; h += 5) for (const c of [0, 0.25, 0.45, 0.62, 0.8, 1]) {
      const r = razon(tema[texto](h, c), tema[fondo](h, c))
      if (r < peor) { peor = r; donde = `h=${h} c=${c}` }
    }
    const ok = peor >= 4.5
    if (!ok) fallos++
    console.log(`${ok ? "ok   " : "FALLA"} ${nombre.padEnd(6)} ${texto.padEnd(11)} sobre ${fondo.padEnd(11)} peor ${peor.toFixed(2)}:1 (${donde})`)
  }
}
console.log(fallos ? `${fallos} pares por debajo de 4,5:1` : "Todos los pares pasan de 4,5:1")
process.exit(fallos ? 1 : 0)
