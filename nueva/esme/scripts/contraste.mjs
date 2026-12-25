// Mide el contraste (WCAG 2.x) de los pares de tokens de estilos.css, en oscuro y en claro. AA: 4,5 para texto normal, 3 para texto grande e iconos.
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../src/estilos.css", import.meta.url), "utf8");
const bloque = (sel) => { const i = css.indexOf(sel); const f = css.indexOf("}", i); return css.slice(i, f); };
const tokens = (b) => Object.fromEntries([...b.matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const temas = { oscuro: tokens(bloque(':root, :root[data-tema="oscuro"]')), claro: tokens(bloque(':root[data-tema="claro"]')) };
const pares = [["tinta", "suelo", 4.5], ["tinta", "capa-1", 4.5], ["tinta", "capa-2", 4.5], ["tinta", "capa-3", 4.5], ["tinta-2", "suelo", 4.5], ["tinta-2", "capa-1", 4.5], ["tinta-2", "capa-2", 4.5], ["tinta-2", "capa-3", 4.5],
  ["tinta-3", "suelo", 4.5], ["tinta-3", "capa-2", 4.5], ["vivo", "suelo", 4.5], ["vivo", "capa-2", 4.5], ["vivo", "capa-1", 4.5], ["sobre-vivo", "vivo", 4.5]];
let mal = 0;
for (const [t, v] of Object.entries(temas)) {
  console.log(`\n${t}`);
  for (const [a, b, min] of pares) { const r = ratio(v[a], v[b]); const bien = r >= min; if (!bien) mal++; console.log(`  ${bien ? "ok   " : "MAL  "} ${a} sobre ${b}: ${r.toFixed(2)} (mínimo ${min})`); }
}
console.log(mal === 0 ? "\nTodos los pares cumplen AA." : `\n${mal} par(es) por debajo de AA.`);
process.exit(mal === 0 ? 0 : 1);
