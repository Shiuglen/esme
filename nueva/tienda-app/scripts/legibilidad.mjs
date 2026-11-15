// Mide, con números, el contraste real de cada texto de cabecera sobre el arte de la plantilla.
// Por cada plantilla, tema, ancho y pantalla: pone el texto transparente, hace una captura, y para cada caja de texto
// calcula el contraste (WCAG 2) del color del texto contra CADA píxel de fondo que queda detrás. Informa del peor píxel.
// Uso: node scripts/legibilidad.mjs [--todo] [--json salida.json]   (--todo mide todo el texto de la pantalla en sus primeros 940 px, no solo la cabecera)
// Antes: node scripts/legibilidad.mjs [--json salida.json]   (con salida/ servida en http://127.0.0.1:8765)
import { spawn } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const PUERTO = 9447
const S = mkdtempSync(path.join(tmpdir(), "tienda-leg-"))
const chrome = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--hide-scrollbars", "--enable-unsafe-swiftshader", `--user-data-dir=${S}/p`, `--remote-debugging-port=${PUERTO}`, "about:blank"], { stdio: "ignore" })
const duerme = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
for (let i = 0; i < 40 && !ws; i++) {
  await duerme(250)
  try {
    const pag = (await (await fetch(`http://127.0.0.1:${PUERTO}/json`)).json()).find((p) => p.type === "page")
    if (pag) ws = new WebSocket(pag.webSocketDebuggerUrl)
  } catch {}
}
await new Promise((r) => (ws.onopen = r))
let id = 0
const espera = new Map()
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id && espera.has(d.id)) { espera.get(d.id)(d.result ?? d.error); espera.delete(d.id) }
}
const manda = (method, params = {}) => new Promise((r) => { espera.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
await manda("Runtime.enable"); await manda("Page.enable")
const ev = async (expression) => (await manda("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value

// Dentro de la página: devuelve las cajas de texto de la cabecera con su color.
const CAJAS = `(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
  const rgb = (c) => { cx.clearRect(0,0,1,1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0,0,1,1); const d = cx.getImageData(0,0,1,1).data; return [d[0], d[1], d[2]] }
  const sel = ${JSON.stringify(process.argv.includes("--todo") ? "main *" : ".sobre-arte h1, .sobre-arte p, .sobre-arte span, .sobre-arte label, .sobre-arte button, .sobre-arte h2, .campo-grande label, .campo-grande input")}
  const salida = []
  for (const el of document.querySelectorAll(sel)) {
    const tiene = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    if (!tiene) continue
    const cs = getComputedStyle(el)
    const r = document.createRange(); r.selectNodeContents(el)
    for (const b of r.getClientRects()) {
      if (b.width < 2 || b.height < 2 || b.bottom < 0 || b.top > innerHeight || b.top > 940) continue
      const px = parseFloat(cs.fontSize), peso = parseInt(cs.fontWeight) || 400
      salida.push({ t: (el.textContent || '').trim().slice(0, 28), x: b.left, y: b.top, w: b.width, h: b.height, c: rgb(cs.color), grande: px >= 24 || (px >= 18.66 && peso >= 700) })
    }
  }
  return salida
})()`
const MIDE = (b64, cajas) => `(async () => {
  const blob = await (await fetch('data:image/png;base64,${b64}')).blob()
  const im = await createImageBitmap(blob)
  const cv = new OffscreenCanvas(im.width, im.height); const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0)
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const cajas = ${JSON.stringify(cajas)}
  return cajas.map((c) => {
    const x = Math.max(0, Math.floor(c.x)), y = Math.max(0, Math.floor(c.y)), w = Math.min(im.width - x, Math.ceil(c.w)), h = Math.min(im.height - y, Math.ceil(c.h))
    if (w < 1 || h < 1) return null
    const d = cx.getImageData(x, y, w, h).data
    const lt = lum(...c.c)
    let min = 99, suma = 0, n = 0
    const todos = []
    for (let i = 0; i < d.length; i += 4) {
      const lb = lum(d[i], d[i + 1], d[i + 2])
      const k = (Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05)
      todos.push(k)
      if (k < min) min = k
    }
    todos.sort((a, b) => a - b)
    return { t: c.t, grande: c.grande, peor: min, p1: todos[Math.floor(todos.length * 0.01)] }
  }).filter(Boolean)
})()`

const plantillas = (process.env.PLANTILLAS ?? "cielo,seda,ocaso,grabado").split(",")
const vistas = ["apps", "plantillas", "buscar", "hoy", "tuyo"]
const anchos = [[390, 844], [1440, 900]]
const resumen = []
let fallos = 0
for (const p of plantillas) for (const claro of [false, true]) for (const [w, h] of anchos) for (const v of vistas) {
  await manda("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 })
  await manda("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: claro ? "light" : "dark" }] })
  await manda("Page.navigate", { url: `http://127.0.0.1:8765/ficha.local.html?vista=${v}&plantilla=${p}` })
  await duerme(2600)
  const cajas = await ev(CAJAS)
  await ev(`(() => { const s = document.createElement('style'); s.id = 'sin-texto'; s.textContent = '${process.argv.includes("--todo") ? "main *" : ".sobre-arte *, .campo-grande label, .campo-grande input"} { color: transparent !important; -webkit-text-fill-color: transparent !important; }'; document.head.append(s) })()`)
  await duerme(150)
  const foto = await manda("Page.captureScreenshot", { format: "png" })
  const med = await ev(MIDE(foto.data, cajas))
  for (const m of med) {
    const meta = m.grande ? 3 : 4.5
    const ok = m.peor >= meta
    if (!ok) fallos++
    resumen.push({ p, tema: claro ? "claro" : "oscuro", w, v, ...m, meta, ok })
  }
}
ws.close(); chrome.kill()
// Peor caso por plantilla, tema, ancho y pantalla.
const grupos = new Map()
for (const r of resumen) {
  const k = `${r.p} ${r.tema} ${r.w}px ${r.v}`
  const g = grupos.get(k) ?? { normal: 99, grande: 99, textoN: "", textoG: "" }
  if (r.grande) { if (r.peor < g.grande) { g.grande = r.peor; g.textoG = r.t } }
  else if (r.peor < g.normal) { g.normal = r.peor; g.textoN = r.t }
  grupos.set(k, g)
}
const f = (x) => (x === 99 ? "  -  " : x.toFixed(1).padStart(5))
for (const [k, g] of grupos) console.log(`${k.padEnd(30)} normal(4,5) ${f(g.normal)}  grande(3) ${f(g.grande)}  ${g.normal < 4.5 || g.grande < 3 ? "✗" : "ok"}  «${g.normal < 4.5 ? g.textoN : g.textoG}»`)
const peorN = Math.min(...resumen.filter((r) => !r.grande).map((r) => r.peor))
const peorG = Math.min(...resumen.filter((r) => r.grande).map((r) => r.peor))
console.log(`\nCajas medidas: ${resumen.length}. Por debajo de su mínimo: ${fallos}. Peor texto normal ${peorN.toFixed(2)}:1, peor grande ${peorG.toFixed(2)}:1`)
const i = process.argv.indexOf("--json")
if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify(resumen, null, 1))
