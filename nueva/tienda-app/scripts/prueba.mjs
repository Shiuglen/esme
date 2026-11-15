// Prueba de humo con un Chrome sin ventana manejado por CDP: recorre la tienda como un dedo
// (lista → ficha → barra condensada → aviso → hoja → volver), guarda capturas y cuenta errores.
// Uso: node scripts/prueba.mjs <carpeta de capturas> [<carpeta de perfil>]
import { spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const salida = path.resolve(process.argv[2] ?? path.join(raiz, "salida/capturas"))
const perfil = path.resolve(process.argv[3] ?? "/tmp/perfil-prueba-ficha")
const PUERTO = 9444
mkdirSync(salida, { recursive: true })

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const chrome = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--hide-scrollbars", `--remote-debugging-port=${PUERTO}`, `--user-data-dir=${perfil}`, "--window-size=390,844", "about:blank"], { stdio: "ignore" })

let pestana
for (let i = 0; i < 40 && !pestana; i++) {
  await espera(250)
  try {
    const lista = await (await fetch(`http://127.0.0.1:${PUERTO}/json/list`)).json()
    pestana = lista.find((p) => p.type === "page")
  } catch { /* aún arrancando */ }
}
if (!pestana) { chrome.kill(); throw new Error("Chrome no arrancó") }

const ws = new WebSocket(pestana.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener("open", r))
let n = 0
const pendientes = new Map()
const errores = []
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pendientes.has(m.id)) { pendientes.get(m.id)(m.result ?? m.error); pendientes.delete(m.id) }
  if (m.method === "Runtime.exceptionThrown") errores.push("excepción: " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300))
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) errores.push(`${m.params.type}: ` + m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300))
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error") errores.push("log: " + m.params.entry.text.slice(0, 200) + " " + (m.params.entry.url ?? "").slice(0, 80))
})
const cdp = (method, params = {}) => new Promise((r) => { const id = ++n; pendientes.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
const js = async (expresion) => (await cdp("Runtime.evaluate", { expression: expresion, returnByValue: true, awaitPromise: true })).result?.value
const foto = async (nombre) => {
  const r = await cdp("Page.captureScreenshot", { format: "png" })
  writeFileSync(path.join(salida, nombre), Buffer.from(r.data, "base64"))
}
const medidas = () => js(`JSON.stringify({
  pagina: [document.documentElement.scrollWidth, innerWidth],
  ficha: (c => c ? [c.scrollWidth, c.clientWidth] : null)(document.querySelector("[data-caja-ficha]")),
  seSalen: [...document.querySelectorAll("#root *")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest("[data-slot=carousel], dl") }).length,
  animaciones: document.getAnimations().filter(a => a.playState === "running").length,
})`)

await cdp("Runtime.enable"); await cdp("Log.enable"); await cdp("Page.enable")
await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: process.env.TEMA ?? "dark" }] })
const url = `file://${raiz}/salida/ficha.local.html`

const informe = {}
await cdp("Page.navigate", { url: url + "?vista=tuyo" }); await espera(1800)
informe.lista = await medidas()
await foto("p1-lista.png")
informe.toca = await js(`(() => { const b = [...document.querySelectorAll("main button")].find(b => b.textContent.includes("Megapowers")); b.scrollIntoView({block: "center"}); b.click(); return !!b })()`)
await espera(140); await foto("p2-viaje.png")
await espera(1500); await foto("p3-ficha.png")
informe.fichaAbierta = await js(`document.querySelector("[data-caja-ficha] h1")?.textContent`)
informe.ficha = await medidas()
await js(`document.querySelector("[data-caja-ficha]").scrollTo({ top: 420 })`); await espera(500); await foto("p4-barra.png")
await js(`[...document.querySelectorAll("nav button")].find(b => b.textContent.includes("Hoy")).click()`); await espera(600); await foto("p5-aviso.png")
informe.aviso = await js(`document.querySelector("[data-sonner-toast]")?.textContent`)
await js(`document.querySelector("[data-caja-ficha]").scrollTo({ top: 0 })`); await espera(3200)
await js(`document.querySelector("[data-caja-ficha] .campo").click()`); await espera(1100); await foto("p6-hoja.png")
informe.hoja = await js(`document.querySelector("[data-slot=drawer-content] h2")?.textContent`)
await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await espera(900)
informe.hojaCerrada = await js(`!document.querySelector("[data-slot=drawer-content]")`)
// Saltar a otra app desde «Más apps» y comprobar que las cifras y el color cambian
await js(`(() => { const c = document.querySelector("[data-caja-ficha]"); c.scrollTo({ top: c.scrollHeight }) })()`); await espera(400)
informe.salto = await js(`(() => { const s = [...document.querySelectorAll("[data-caja-ficha] section")].find(s => s.querySelector("h2")?.textContent === "Más apps"); const b = s.querySelector("button[type=button]"); b.click(); return b.textContent })()`)
await espera(1400); await foto("p7-otra-app.png")
informe.trasSalto = await js(`JSON.stringify({ app: document.querySelector("[data-caja-ficha] h1")?.textContent, arriba: document.querySelector("[data-caja-ficha]").scrollTop, tc: document.documentElement.style.getPropertyValue("--tc"), titulos: [...document.querySelectorAll("[data-caja-ficha] h2")].map(h => h.textContent) })`)
await js(`[...document.querySelectorAll("[data-caja-ficha] button")].find(b => b.textContent.trim() === "Tuyo").click()`); await espera(160); await foto("p8-vuelta.png")
await espera(1500); await foto("p9-lista.png")
informe.deVuelta = await js(`JSON.stringify({ ficha: !!document.querySelector("[data-caja-ficha]"), tc: document.documentElement.style.getPropertyValue("--tc"), bloqueo: document.documentElement.style.overflow })`)
await espera(1500)
informe.reposo = await medidas()

// La ficha entera de una app, a su altura real, para partirla en tramos.
const entera = process.env.ENTERA
if (entera) {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: process.env.TEMA_ENTERA ?? "light" }] })
  await cdp("Page.navigate", { url: url + "?app=" + entera }); await espera(1500)
  const alto = await js(`document.querySelector("[data-caja-ficha]").scrollHeight`)
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: alto, deviceScaleFactor: 1, mobile: true }); await espera(900)
  await foto("entera.png")
  informe.entera = { app: entera, alto }
}

// Lo que tiene que cumplirse
const fallos = []
const m = (t) => JSON.parse(t)
for (const [donde, t] of [["lista", informe.lista], ["ficha", informe.ficha], ["reposo", informe.reposo]]) {
  const v = m(t)
  if (v.pagina[0] > v.pagina[1]) fallos.push(`${donde}: la página se desplaza de lado (${v.pagina})`)
  if (v.ficha && v.ficha[0] > v.ficha[1]) fallos.push(`${donde}: la ficha se desplaza de lado (${v.ficha})`)
  if (v.seSalen) fallos.push(`${donde}: ${v.seSalen} elementos se salen por la derecha`)
  if (v.animaciones) fallos.push(`${donde}: ${v.animaciones} animaciones en marcha en reposo`)
}
const salto = m(informe.trasSalto)
if (new Set(salto.titulos).size !== salto.titulos.length) fallos.push("tras saltar de app hay secciones repetidas: " + salto.titulos.join(" | "))
if (salto.arriba !== 0) fallos.push("tras saltar de app la ficha no vuelve arriba")
if (!informe.aviso?.includes("Llega pronto")) fallos.push("la pestaña apagada no avisa")
if (!informe.hoja || !informe.hojaCerrada) fallos.push("la hoja no abre o no cierra")
if (m(informe.deVuelta).ficha) fallos.push("la ficha no se cierra al volver")

console.log(JSON.stringify(informe, null, 1))
console.log(fallos.length ? "FALLOS:\n" + fallos.join("\n") : "Todas las comprobaciones pasan")
console.log(errores.length ? "ERRORES:\n" + [...new Set(errores)].join("\n") : "Sin errores ni avisos en la consola")
ws.close(); chrome.kill()
process.exit(fallos.length || errores.some((e) => !e.startsWith("warning")) ? 1 : 0)
