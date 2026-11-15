// Trae piezas de registros compatibles con shadcn sin pasar por la CLI (la red de npm iba lenta).
// Uso: node scripts/traer.mjs <url> [<url>…]  — escribe cada fichero en src/components/<origen>/ y lista dependencias.
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
const destino = { "ui.shadcn.com": "ui", "reactbits.dev": "reactbits", "kokonutui.com": "kokonutui", "magicui.design": "magicui" }
for (const url of process.argv.slice(2)) {
  try {
    const r = await fetch(url, { headers: { "user-agent": "registry-client" } })
    if (!r.ok) { console.log("FALLO", r.status, url); continue }
    const j = await r.json()
    const carpeta = destino[new URL(url).hostname] ?? "otros"
    for (const f of j.files ?? []) {
      const nombre = path.basename(f.path)
      const out = path.join("src/components", carpeta, nombre)
      mkdirSync(path.dirname(out), { recursive: true })
      writeFileSync(out, f.content)
      console.log("OK", out, f.content.length, "bytes")
    }
    console.log("  deps:", JSON.stringify(j.dependencies ?? []), "registryDeps:", JSON.stringify(j.registryDependencies ?? []), "css:", Object.keys(j.cssVars ?? {}).join(","), j.css ? "tiene css" : "")
  } catch (e) { console.log("ERROR", url, String(e)) }
}
