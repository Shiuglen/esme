// Capturas y comprobaciones en tiempo real por CDP, con un Chrome sin ventana propio.
// Uso: node scripts/capturas.mjs [scripts/capturas.json] (con salida/ servida en http://127.0.0.1:8765)
// De cada toma dice el ancho del documento frente al de la ventana, cuántas animaciones siguen en marcha y lo que devuelve su `js`.
// Cada toma: { n, w, h, k, q, claro?, espera?, js?, tras?, alto? }
import { spawn } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
const AQUI = path.dirname(fileURLToPath(import.meta.url))
const S = process.env.PERFIL_CAPTURAS ?? mkdtempSync(path.join(tmpdir(), "tienda-capturas-"))
const D = path.join(AQUI, "../salida/capturas")
const tomas = JSON.parse(readFileSync(process.argv[2] ?? path.join(AQUI, "capturas.json"), "utf8"))
const PUERTO = 9446
const chrome = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--hide-scrollbars", "--enable-unsafe-swiftshader", `--user-data-dir=${S}/perfil-cdp`, `--remote-debugging-port=${PUERTO}`, "about:blank"], { stdio: "ignore" })
const duerme = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
for (let i = 0; i < 40 && !ws; i++) {
  await duerme(250)
  try {
    const lista = await (await fetch(`http://127.0.0.1:${PUERTO}/json`)).json()
    const pag = lista.find((p) => p.type === "page")
    if (pag) ws = new WebSocket(pag.webSocketDebuggerUrl)
  } catch {}
}
await new Promise((r) => (ws.onopen = r))
let id = 0
const espera = new Map()
const errores = []
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id && espera.has(d.id)) { espera.get(d.id)(d.result ?? d.error); espera.delete(d.id) }
  if (d.method === "Runtime.exceptionThrown") errores.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text)
  if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errores.push(d.params.args.map((a) => a.value ?? a.description).join(" "))
}
const manda = (method, params = {}) => new Promise((r) => { espera.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
await manda("Runtime.enable"); await manda("Page.enable"); await manda("Emulation.setFocusEmulationEnabled", { enabled: true })
await manda("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] })
for (const t of tomas) {
  await manda("Emulation.setDeviceMetricsOverride", { width: t.w, height: t.h, deviceScaleFactor: t.k ?? 1, mobile: t.w < 600 })
  await manda("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: t.claro ? "light" : "dark" }, ...(t.calmo ? [{ name: "prefers-reduced-motion", value: "reduce" }] : [])] })
  await manda("Page.navigate", { url: `http://127.0.0.1:8765/ficha.local.html?${t.q}` })
  await duerme(t.espera ?? 3500)
  let salida
  if (t.js) { salida = await manda("Runtime.evaluate", { expression: t.js, awaitPromise: true, returnByValue: true, userGesture: true }); await duerme(t.tras ?? 1200) }
  const medida = await manda("Runtime.evaluate", { expression: "JSON.stringify({ancho: document.documentElement.scrollWidth, vista: innerWidth, alto: document.documentElement.scrollHeight, anim: document.getAnimations().filter(a => a.playState === 'running').length})", returnByValue: true })
  const params = { format: "png" }
  if (t.alto) Object.assign(params, { captureBeyondViewport: true, clip: { x: 0, y: 0, width: t.w, height: t.alto, scale: 1 } })
  const foto = await manda("Page.captureScreenshot", params)
  writeFileSync(`${D}/${t.n}.png`, Buffer.from(foto.data, "base64"))
  console.log(t.n, medida.result?.value, salida?.result?.value !== undefined ? "js→ " + JSON.stringify(salida.result.value) : "", salida?.exceptionDetails ? "EXC " + JSON.stringify(salida.exceptionDetails.exception?.description) : "")
}
if (errores.length) console.log("ERRORES DE CONSOLA:", [...new Set(errores)].slice(0, 8))
else console.log("consola limpia")
ws.close(); chrome.kill()
