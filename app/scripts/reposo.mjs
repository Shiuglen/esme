// La guarda del reposo: la regla madre dice «en reposo, 0 animaciones y casi 0 % de CPU, medido antes y después de cada
// cambio», y que abra rápido. Esto lo mide con la app EMPAQUETADA, como la abre quien la instala:
//
//   xvfb-run -a node scripts/reposo.mjs dist/linux-unpacked/esme [opciones]
//
//   --arranques N         cuántas veces se abre para medir el arranque (3; la primera es «la primera vez», con el HOME vacío)
//   --segundos N          cuánto se mide cada vista, quieta (10)
//   --segundos-inicio N   cuánto se mide Inicio, donde la app se queda abierta casi siempre (30)
//   --vistas a,b          solo esas vistas (inicio, tareas, memoria, proyectos, extensiones, ajustes, uso)
//   --cerebro <raíz>      con el cerebro de esa raíz (DAIMON_ROOT: usa su .venv) y una mente vacía y temporal
//   --json <fichero>      deja ahí todas las medidas
//   --sin-webgl           sin SwiftShader: lo que pinta con WebGL falla en silencio, como en un equipo sin GPU
//   --solo-medir          mide y escribe, pero no falla
//
// Qué mide, por CDP y por /proc (Linux):
//   · por vista, quieta: las animaciones vivas (document.getAnimations() en marcha), las vueltas de requestAnimationFrame y
//     los temporizadores que saltan (contados desde antes de cargar la página), los recálculos de estilo y de diseño, y la
//     CPU de cada proceso de la app (principal, ventana, GPU, red, utilidades, cerebro) y la del servidor X;
//   · el arranque: desde lanzar hasta que la ventana existe, la primera pintura, React en pie y la pintura más grande;
//   · la memoria en reposo (RSS y PSS por proceso) y el peso de lo que la ventana carga al abrir.
// Falla si en alguna vista quieta queda una animación viva o un requestAnimationFrame en bucle, o si la ventana gasta
// en Inicio más CPU que UMBRAL_CPU_VENTANA. Cada vista se mira dos veces: como abre, y con la ventana tan alta como la
// página, para que lo que solo se mueve cuando está a la vista también cuente. Los umbrales salen de medir (13-nov-2026).
//
// Lo que no ve (y por qué): sin GPU, Chromium pinta por software (SwiftShader) y la CPU de pintar va a la ventana y al
// proceso GPU; en un escritorio con GPU, pintar cuesta menos CPU, y una animación viva se nota más en la GPU que aquí.
// Xvfb no tiene compositor ni ocultación: una ventana tapada en un escritorio real deja de pintar, aquí nunca lo está.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// ── Los umbrales: lo que la guarda acepta en reposo ────────────────────────────────────────────────────────────────
/** Animaciones vivas al final de una vista quieta: ninguna. */
export const UMBRAL_ANIMACIONES = 0
/** Vueltas de requestAnimationFrame en el último segundo de una vista quieta. Un bucle vivo da ~60; quieta, ninguna. */
export const UMBRAL_RAF_AL_FINAL = 10
/** Y de media por segundo en toda la medida: atrapa el bucle que va y viene. Una entrada suelta no llega: la de las
 *  gráficas de Uso son unas 32 vueltas (3,8 por segundo en 10 s de medida); un bucle que corra la sexta parte del tiempo, sí. */
export const UMBRAL_RAF_POR_SEGUNDO = 10
/** CPU media de la ventana (el renderer) en Inicio, quieta, en % de un núcleo. Medido: de 0 a 0,57 % en 30 s (sin GPU);
 *  una sola pieza animada del muestrario la subía al 63 %. */
export const UMBRAL_CPU_VENTANA = 1

const argumentos = process.argv.slice(2)
const ejecutable = argumentos.find((a, i) => !a.startsWith('--') && !argumentos[i - 1]?.startsWith('--') )
const opcion = (n, d) => { const i = argumentos.indexOf(`--${n}`); return i >= 0 ? argumentos[i + 1] : d }
const bandera = (n) => argumentos.includes(`--${n}`)
if (!ejecutable) {
  console.error('Uso: xvfb-run -a node scripts/reposo.mjs <ejecutable de la app empaquetada> [--segundos 10] [--json fichero]')
  process.exit(2)
}
const ARRANQUES = Math.max(1, Number(opcion('arranques', 3)))
const SEGUNDOS = Number(opcion('segundos', 10))
const SEGUNDOS_INICIO = Number(opcion('segundos-inicio', 30))
const ASENTAR_MS = 3_000      // lo que se deja a una vista para entrar (su animación de entrada, sus datos)
const VISTAS = opcion('vistas', 'inicio,proyectos,tareas,memoria,extensiones,ajustes,uso').split(',')
const CEREBRO = opcion('cerebro', null)
const SALIDA_JSON = opcion('json', null)
const SOLO_MEDIR = bandera('solo-medir')
// Sin GPU, Chromium no da WebGL y lo que pinta con él (shaders, bordes eléctricos) falla en silencio: no se mueve y la
// guarda no vería su bucle. Con SwiftShader (WebGL por software, viene con Electron) se pinta como en un escritorio con GPU.
const SIN_WEBGL = bandera('sin-webgl')
const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const puertoLibre = () => new Promise((ok, mal) => {
  const s = createServer(); s.once('error', mal)
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) })
})
// node:http y no fetch: fetch puede ir por un proxy del entorno, y esto habla con 127.0.0.1
const jsonDe = (url) => new Promise((ok, mal) => {
  const p = get(url, (r) => { let c = ''; r.setEncoding('utf8'); r.on('data', (t) => (c += t)); r.on('end', () => { try { ok(JSON.parse(c)) } catch (e) { mal(e) } }) })
  p.setTimeout(3000, () => p.destroy(new Error('sin respuesta'))); p.on('error', mal)
})

// ── /proc: los procesos de la app, su CPU y su memoria ─────────────────────────────────────────────────────────────
const TICKS = 100   // sysconf(_SC_CLK_TCK) en Linux (x86 y arm): 100
const leer = (f) => { try { return readFileSync(f, 'utf8') } catch { return null } }
function estadoDe(pid) {
  const s = leer(`/proc/${pid}/stat`)
  if (!s) return null
  const c = s.slice(s.lastIndexOf(')') + 2).split(' ')   // tras «pid (comm) »: estado, ppid, pgrp, …
  return { pgrp: Number(c[2]), ticks: Number(c[11]) + Number(c[12]) }
}
function tipoDe(pid, exe) {
  // Chromium reescribe la línea de órdenes de sus procesos (separada por espacios, no por \0)
  const args = (leer(`/proc/${pid}/cmdline`) ?? '').split(/[\0 ]/).filter(Boolean)
  const t = args.find((a) => a.startsWith('--type='))?.slice(7)
  if (!t) {
    if (/python/.test(basename(args[0] ?? '')) && args.some((a) => /daimon/.test(a))) return 'cerebro'
    if (resolve(args[0] ?? '') === exe) return 'principal'
    return basename(args[0] ?? `pid ${pid}`)
  }
  if (t === 'renderer') return 'ventana'
  if (t === 'gpu-process') return 'gpu'
  if (t === 'utility') {
    const sub = args.find((a) => a.startsWith('--utility-sub-type='))?.slice(19) ?? ''
    return sub.startsWith('network') ? 'red' : sub.startsWith('node') ? 'utilidad node' : sub.startsWith('storage') ? 'almacén' : sub.startsWith('audio') ? 'audio' : `utilidad ${sub}`
  }
  return t
}
/** Los procesos del grupo de la app (lanzada en su propio grupo) y el servidor X de este DISPLAY. */
function procesos(grupo, exe) {
  const r = []
  const pantalla = process.env.DISPLAY
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue
    const pid = Number(d), e = estadoDe(pid)
    if (!e) continue
    if (e.pgrp === grupo) r.push({ pid, tipo: tipoDe(pid, exe), ticks: e.ticks })
    else if (pantalla && /^Xvfb$/.test((leer(`/proc/${pid}/comm`) ?? '').trim()) && (leer(`/proc/${pid}/cmdline`) ?? '').split('\0').includes(pantalla)) r.push({ pid, tipo: 'Xvfb (pantalla)', ticks: e.ticks })
  }
  return r
}
const kB = (texto, campo) => Number(new RegExp(`^${campo}:\\s+(\\d+)`, 'm').exec(texto ?? '')?.[1] ?? 0)
function memoriaDe(lista) {
  const por = {}
  for (const p of lista) {
    if (p.tipo.startsWith('Xvfb')) continue
    const m = (por[p.tipo] ??= { rssMB: 0, pssMB: 0, n: 0 })
    m.rssMB += kB(leer(`/proc/${p.pid}/status`), 'VmRSS') / 1024
    m.pssMB += kB(leer(`/proc/${p.pid}/smaps_rollup`), 'Pss') / 1024
    m.n++
  }
  const total = Object.values(por).reduce((a, m) => ({ rssMB: a.rssMB + m.rssMB, pssMB: a.pssMB + m.pssMB }), { rssMB: 0, pssMB: 0 })
  return { por, total }
}
/** La CPU de cada tipo de proceso entre dos fotos, en % de un núcleo. */
function cpuEntre(a, b, ms) {
  const antes = new Map(a.map((p) => [p.pid, p.ticks]))
  const por = {}
  for (const p of b) {
    const d = p.ticks - (antes.get(p.pid) ?? 0)   // uno nacido en medio cuenta todo lo suyo
    por[p.tipo] = (por[p.tipo] ?? 0) + (d / TICKS) / (ms / 1000) * 100
  }
  return por
}

// ── CDP ────────────────────────────────────────────────────────────────────────────────────────────────────────────
function conectar(url) {
  return new Promise((ok, mal) => {
    const ws = new WebSocket(url)
    let n = 0
    const pendientes = new Map()
    const excepciones = []
    const oyentes = new Map()
    ws.onerror = () => mal(new Error(`no se pudo conectar a la ventana (${url})`))
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data)
      if (d.id && pendientes.has(d.id)) { pendientes.get(d.id)(d); pendientes.delete(d.id) }
      else if (d.method === 'Runtime.exceptionThrown') excepciones.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text)
      if (d.method) oyentes.get(d.method)?.(d.params)
    }
    const enviar = (method, params = {}) => Promise.race([
      new Promise((r) => { const id = ++n; pendientes.set(id, r); ws.send(JSON.stringify({ id, method, params })) }),
      new Promise((_, no) => setTimeout(() => no(new Error(`la ventana no contestó a ${method} en 20 s`)), 20_000)),
    ])
    ws.onopen = () => ok({ enviar, excepciones, on: (m, f) => oyentes.set(m, f), cerrar: () => ws.close() })
  })
}
async function evaluar(cdp, expresion) {
  const r = await cdp.enviar('Runtime.evaluate', { expression: expresion, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text)
  return r.result?.result?.value
}
async function metricas(cdp) {
  const r = await cdp.enviar('Performance.getMetrics')
  return Object.fromEntries((r.result?.metrics ?? []).map((m) => [m.name, m.value]))
}

// Lo que se inyecta antes de que cargue la página: cuenta las vueltas de requestAnimationFrame y los temporizadores que
// saltan, y (mientras se mide) de dónde se pidieron, para decir quién está en bucle.
const SONDA = `(() => {
  if (window.__reposo) return
  const est = window.__reposo = { raf: 0, temporizador: 0, midiendo: false, origenes: {} }
  const origen = () => (new Error().stack || '').split('\\n').slice(3, 6).map((s) => s.trim().replace(/^at /, '').replace(/\\(?file:\\/\\/[^)]*\\/assets\\//, '(')).join(' ← ')
  const apuntar = (tipo) => { if (!est.midiendo) return; const k = tipo + ': ' + origen(); est.origenes[k] = (est.origenes[k] || 0) + 1 }
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (cb) => { apuntar('raf'); return raf((t) => { est.raf++; cb(t) }) }
  for (const nombre of ['setTimeout', 'setInterval']) {
    const original = window[nombre].bind(window)
    window[nombre] = (cb, ms, ...resto) => {
      if (typeof cb !== 'function') return original(cb, ms, ...resto)
      if (nombre === 'setInterval') apuntar('setInterval cada ' + ms + ' ms')
      return original(function (...x) { est.temporizador++; return cb.apply(this, x) }, ms, ...resto)
    }
  }
})()`

// Las animaciones vivas: las de CSS y las de la Web Animations API (getAnimations), y las de SVG (SMIL: <animate>…),
// que getAnimations no cuenta y repintan igual (un filtro de turbulencia animado cuesta mucho pintado por software).
const ANIMACIONES = `(() => {
  const describir = (el) => {
    if (el && !el.tagName && el.element) el = el.element
    const clase = el && typeof el.className === 'string' ? el.className.trim().split(/\\s+/).slice(0, 5).join('.') : el && el.className && el.className.baseVal ? el.className.baseVal.trim().split(/\\s+/).slice(0, 5).join('.') : ''
    return el ? el.tagName.toLowerCase() + (clase ? '.' + clase : '') : '?'
  }
  const css = document.getAnimations().filter((a) => a.playState === 'running').map((a) => {
    const t = a.effect && a.effect.getTiming ? a.effect.getTiming() : {}
    return { nombre: a.animationName || a.transitionProperty || a.id || a.constructor.name, en: describir(a.effect && a.effect.target), vueltas: t.iterations === Infinity ? 'infinitas' : t.iterations, ms: t.duration }
  })
  const smil = [...document.querySelectorAll('animate, animateTransform, animateMotion, set')].filter((a) => {
    const svg = a.ownerSVGElement
    if (!svg || svg.animationsPaused() || !svg.getClientRects().length) return false
    if (a.getAttribute('repeatCount') === 'indefinite' || a.getAttribute('repeatDur') === 'indefinite') return true
    try { return svg.getCurrentTime() < a.getStartTime() + a.getSimpleDuration() * Number(a.getAttribute('repeatCount') || 1) } catch { return false }
  }).map((a) => ({ nombre: 'SVG <' + a.tagName + ' ' + (a.getAttribute('attributeName') || '') + '>', en: describir(a.parentElement), vueltas: a.getAttribute('repeatCount') === 'indefinite' ? 'infinitas' : a.getAttribute('repeatCount'), ms: a.getAttribute('dur') }))
  return [...css, ...smil]
})()`

// ── La app ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const casa = mkdtempSync(join(tmpdir(), 'esme-reposo-'))
const env = { ...process.env, HOME: casa, XDG_CONFIG_HOME: join(casa, '.config'), XDG_DATA_HOME: join(casa, '.local', 'share'), XDG_CACHE_HOME: join(casa, '.cache') }
delete env.NODE_OPTIONS; delete env.ELECTRON_RUN_AS_NODE
for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDECODE']) delete env[k]
if (CEREBRO) { env.DAIMON_ROOT = resolve(CEREBRO); env.DAIMON_HOME = join(casa, 'mente') }
else delete env.DAIMON_ROOT
const exe = resolve(ejecutable)

async function lanzar() {
  const puerto = await puertoLibre()
  const t0 = Date.now()
  const p = spawn(exe, ['--no-sandbox', `--remote-debugging-port=${puerto}`, ...(SIN_WEBGL ? [] : ['--enable-unsafe-swiftshader'])], { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  p.stdout.on('data', (t) => (log += t)); p.stderr.on('data', (t) => (log += t))
  const vivo = { murio: null }; p.on('exit', (c, s) => (vivo.murio = { c, s }))
  return { p, t0, base: `http://127.0.0.1:${puerto}`, vivo, log: () => log }
}
async function cerrarApp(a) {
  try { process.kill(-a.p.pid, 'SIGTERM') } catch {}
  for (let i = 0; i < 80 && !a.vivo.murio; i++) await espera(100)
  if (!a.vivo.murio) { try { process.kill(-a.p.pid, 'SIGKILL') } catch {} }
  await espera(300)
}
async function pagina(a, ms = 60_000) {
  const hasta = Date.now() + ms
  while (Date.now() < hasta && !a.vivo.murio) {
    const l = await jsonDe(`${a.base}/json/list`).catch(() => [])
    const pag = l.find((t) => t.type === 'page' && /index\.html/.test(t.url))
    if (pag) return { pag, t: Date.now() }
    await espera(25)
  }
  throw new Error(a.vivo.murio ? `la app se cerró al arrancar (${JSON.stringify(a.vivo.murio)})` : 'no apareció la ventana')
}
const conRoot = `document.querySelector('#root')?.childElementCount ?? 0`
async function esperarReact(cdp, ms = 60_000) {
  const hasta = Date.now() + ms
  while (Date.now() < hasta) {
    if ((await evaluar(cdp, conRoot).catch(() => 0)) > 0) return Date.now()
    await espera(20)
  }
  throw new Error('React no pintó nada en #root')
}
const PINTURAS = `new Promise((r) => {
  let lcp = 0
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) lcp = Math.max(lcp, e.startTime) }).observe({ type: 'largest-contentful-paint', buffered: true }) } catch {}
  setTimeout(() => {
    const p = Object.fromEntries(performance.getEntriesByType('paint').map((e) => [e.name, e.startTime]))
    r({ origen: performance.timeOrigin, fp: p['first-paint'] ?? null, fcp: p['first-contentful-paint'] ?? null, lcp: lcp || null })
  }, 50)
})`

/** Una medida del arranque: lanzar, esperar la ventana y React, y leer sus pinturas. */
async function arranque(n) {
  const a = await lanzar()
  const { pag, t: tVentana } = await pagina(a)
  const cdp = await conectar(pag.webSocketDebuggerUrl)
  await cdp.enviar('Runtime.enable')
  const tReact = await esperarReact(cdp)
  // la CPU gastada hasta React en pie, de todos los procesos (todos nacieron al lanzar)
  const cpuHastaReact = {}
  for (const x of procesos(a.p.pid, exe)) if (!x.tipo.startsWith('Xvfb')) cpuHastaReact[x.tipo] = (cpuHastaReact[x.tipo] ?? 0) + x.ticks * (1000 / TICKS)
  await espera(3_000)   // la pintura más grande puede llegar después de React
  const p = await evaluar(cdp, PINTURAS)
  const desde = (ms) => (ms === null ? null : Math.round(p.origen + ms - a.t0))
  const r = {
    vez: n + 1,
    ventanaMs: tVentana - a.t0,          // el proceso principal arrancó y pidió la ventana
    navegacionMs: Math.round(p.origen - a.t0),
    primeraPinturaMs: desde(p.fcp ?? p.fp),
    reactMs: tReact - a.t0,              // #root con algo dentro (medido desde fuera, cada 20 ms)
    pinturaGrandeMs: desde(p.lcp),
    cpuHastaReactMs: Math.round(Object.values(cpuHastaReact).reduce((s, v) => s + v, 0)),
    cpuHastaReactPorProceso: Object.fromEntries(Object.entries(cpuHastaReact).map(([k, v]) => [k, Math.round(v)])),
  }
  return { a, cdp, r }
}

/** El peso de lo que la ventana pidió al abrir, con el tamaño de cada fichero en out/renderer. */
function pesoDe(recursos) {
  const dir = join(APP, 'out', 'renderer')
  const tam = (url) => { const m = /\/renderer\/(.+)$/.exec(decodeURIComponent(url.split('?')[0])); const f = m && join(dir, m[1]); return f && existsSync(f) ? statSync(f).size : 0 }
  const tipo = (u) => (/\.js$/.test(u) ? 'js' : /\.css$/.test(u) ? 'css' : /\.woff2?$/.test(u) ? 'letra' : 'otro')
  const cargado = { js: 0, css: 0, letra: 0, otro: 0 }
  for (const url of recursos) cargado[tipo(url)] += tam(url)
  const assets = join(dir, 'assets')
  const todos = readdirSync(assets).filter((f) => !f.endsWith('.map')).map((f) => ({ f, b: statSync(join(assets, f)).size }))
  const js = todos.filter((x) => x.f.endsWith('.js'))
  return {
    alAbrirKB: Object.fromEntries(Object.entries(cargado).map(([k, v]) => [k, Math.round(v / 1024)])),
    alAbrirFicheros: recursos.filter((u) => /\/renderer\//.test(u)).length,
    totalJsKB: Math.round(js.reduce((s, x) => s + x.b, 0) / 1024),
    trozos: js.length,
    masPesados: js.sort((x, y) => y.b - x.b).slice(0, 8).map((x) => `${x.f.replace(/-[\w-]{8}\.js$/, '.js')} ${Math.round(x.b / 1024)} KB`),
  }
}

const pulsar = (selector, texto) => `(() => {
  const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.trim() === ${JSON.stringify(texto)})
  if (!b) return false
  b.click(); return true
})()`
const pestanas = `[...document.querySelectorAll('[role=tablist] [role=tab]')].map((e) => e.textContent.trim())`
const NAV = 'nav[aria-label^="Secciones de"] button'

const enBucle = (x) => x.rafAlFinal > UMBRAL_RAF_AL_FINAL || x.rafPorSegundo > UMBRAL_RAF_POR_SEGUNDO

/** Mide una vista ya abierta y quieta durante `segundos`. */
async function medirVista(cdp, a, nombre, segundos) {
  await espera(ASENTAR_MS)
  await evaluar(cdp, `(window.__reposo.origenes = {}, window.__reposo.midiendo = true)`)
  const c0 = await evaluar(cdp, `({ raf: window.__reposo.raf, temporizador: window.__reposo.temporizador })`)
  const m0 = await metricas(cdp)
  const p0 = procesos(a.p.pid, exe), t0 = Date.now()
  const vistas = new Map()
  const mitad = await (async () => { await espera(segundos * 500); return evaluar(cdp, ANIMACIONES) })()
  for (const x of mitad) vistas.set(`${x.nombre} en ${x.en}`, x)
  await espera(Math.max(0, segundos * 500 - 1000))
  const rafAntesDelFinal = await evaluar(cdp, `window.__reposo.raf`)
  await espera(1000)
  const p1 = procesos(a.p.pid, exe), ms = Date.now() - t0
  const c1 = await evaluar(cdp, `({ raf: window.__reposo.raf, temporizador: window.__reposo.temporizador })`)
  const m1 = await metricas(cdp)
  const fin = await evaluar(cdp, ANIMACIONES)
  const origenes = await evaluar(cdp, `(window.__reposo.midiendo = false, window.__reposo.origenes)`)
  const cpu = cpuEntre(p0, p1, ms)
  const r = {
    vista: nombre, segundos: Math.round(ms / 100) / 10,
    animaciones: fin.length, animacionesVivas: fin, animacionesEnMedio: [...vistas.values()].length,
    raf: c1.raf - c0.raf, rafPorSegundo: Math.round(((c1.raf - c0.raf) / (ms / 1000)) * 10) / 10, rafAlFinal: c1.raf - rafAntesDelFinal,
    temporizadores: c1.temporizador - c0.temporizador,
    estilos: (m1.RecalcStyleCount ?? 0) - (m0.RecalcStyleCount ?? 0), disenos: (m1.LayoutCount ?? 0) - (m0.LayoutCount ?? 0),
    tareasMs: Math.round(((m1.TaskDuration ?? 0) - (m0.TaskDuration ?? 0)) * 1000),
    cpu: Object.fromEntries(Object.entries(cpu).map(([k, v]) => [k, Math.round(v * 100) / 100])),
    origenes: Object.entries(origenes).sort((x, y) => y[1] - x[1]).slice(0, 6),
  }
  const cpuTxt = Object.entries(r.cpu).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v.toFixed(2)} %`).join(', ')
  console.log(`  ${nombre.padEnd(26)} ${String(r.animaciones).padStart(2)} animaciones · ${String(r.rafPorSegundo).padStart(5)} rAF/s · ${String(r.temporizadores).padStart(4)} temporizadores · ${String(r.estilos).padStart(4)} estilos · CPU: ${cpuTxt || '0'}`)
  for (const x of fin) console.log(`      viva: ${x.nombre} en ${x.en} (${x.vueltas} vueltas de ${x.ms} ms)`)
  if (enBucle(r)) for (const [k, n] of r.origenes.filter(([k]) => k.startsWith('raf'))) console.log(`      bucle (${n}×): ${k}`)
  r.entera = await entera(cdp)
  if (r.entera) {
    const e = r.entera
    console.log(`  ${''.padEnd(26)} con toda la vista a la vista (${e.alto} px de alto): ${e.animaciones} animaciones · ${e.rafPorSegundo} rAF/s`)
    for (const x of e.animacionesVivas.filter((x) => !fin.some((y) => y.nombre === x.nombre && y.en === x.en))) console.log(`      viva: ${x.nombre} en ${x.en} (${x.vueltas} vueltas de ${x.ms} ms)`)
    if (enBucle(e)) for (const [k, n] of e.origenes.filter(([k]) => k.startsWith('raf'))) console.log(`      bucle (${n}×): ${k}`)
  }
  return r
}

// Lo que solo se mueve cuando está a la vista (un IntersectionObserver lo enciende) no se ve si queda más abajo del
// borde de la ventana. Se mira otra vez con la ventana tan alta como la página, para que todo quede a la vista.
const ALTO_PAGINA = `Math.min(9000, Math.max(innerHeight, ...[...document.querySelectorAll('*')].filter((e) => {
  const s = getComputedStyle(e).overflowY
  return (s === 'auto' || s === 'scroll') && e.scrollHeight > e.clientHeight + 4
}).map((e) => e.scrollHeight - e.clientHeight + innerHeight + 8)))`
async function entera(cdp) {
  const { alto, ancho, normal } = await evaluar(cdp, `({ alto: ${ALTO_PAGINA}, ancho: innerWidth, normal: innerHeight })`)
  if (alto <= normal + 8) return null
  await cdp.enviar('Emulation.setDeviceMetricsOverride', { width: ancho, height: Math.round(alto), deviceScaleFactor: 1, mobile: false })
  try {
    await espera(1_500)
    await evaluar(cdp, `(window.__reposo.origenes = {}, window.__reposo.midiendo = true)`)
    const c0 = await evaluar(cdp, `window.__reposo.raf`), t0 = Date.now()
    await espera(2_000)
    const antesDelFinal = await evaluar(cdp, `window.__reposo.raf`)
    await espera(1_000)
    const c1 = await evaluar(cdp, `window.__reposo.raf`), ms = Date.now() - t0
    const rafAlFinal = c1 - antesDelFinal
    const vivas = await evaluar(cdp, ANIMACIONES)
    const origenes = await evaluar(cdp, `(window.__reposo.midiendo = false, window.__reposo.origenes)`)
    return { alto: Math.round(alto), animaciones: vivas.length, animacionesVivas: vivas, rafPorSegundo: Math.round(((c1 - c0) / (ms / 1000)) * 10) / 10, rafAlFinal,
      origenes: Object.entries(origenes).sort((x, y) => y[1] - x[1]).slice(0, 6) }
  } finally {
    await cdp.enviar('Emulation.clearDeviceMetricsOverride')
    await espera(500)
  }
}

const resultado = { fecha: new Date().toISOString(), ejecutable: exe, cerebro: !!CEREBRO, arranques: [], vistas: [], memoria: null, peso: null, fallos: [] }
let viva = null
try {
  // 1) el arranque, varias veces con la misma casa: la primera es la primera vez
  console.log(`Arranque (${ARRANQUES} ${ARRANQUES === 1 ? 'vez' : 'veces'}, desde lanzar el proceso):`)
  for (let i = 0; i < ARRANQUES; i++) {
    const x = await arranque(i)
    resultado.arranques.push(x.r)
    const r = x.r
    console.log(`  ${(i === 0 ? 'primera vez' : `vez ${i + 1}`).padEnd(11)}  ventana ${r.ventanaMs} ms · primera pintura ${r.primeraPinturaMs} ms · React en pie ${r.reactMs} ms · pintura grande ${r.pinturaGrandeMs} ms · CPU hasta React ${r.cpuHastaReactMs} ms (${Object.entries(r.cpuHastaReactPorProceso).sort((p, q) => q[1] - p[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(', ')})`)
    if (i < ARRANQUES - 1) { x.cdp.cerrar(); await cerrarApp(x.a) } else viva = x
  }
  const { a, cdp } = viva
  // 2) la sonda, y sin la bienvenida (sale sola la primera vez y tapa las vistas): se recarga con las dos, y en esa
  //    recarga se apunta qué ficheros pide la ventana para abrir
  await cdp.enviar('Page.enable')
  await cdp.enviar('Performance.enable')
  await cdp.enviar('Page.addScriptToEvaluateOnNewDocument', { source: SONDA })
  const pedidos = new Set()
  cdp.on('Network.requestWillBeSent', (p) => pedidos.add(p.request.url))
  await cdp.enviar('Network.enable')
  await evaluar(cdp, `localStorage.setItem('esme:bienvenida-v1', '"vista"')`)
  await evaluar(cdp, `location.reload()`).catch(() => {})
  await espera(500)
  await esperarReact(cdp)
  await espera(2_000)
  await cdp.enviar('Network.disable')
  resultado.peso = pesoDe([...pedidos])
  if (!(await evaluar(cdp, `!!window.__reposo`))) throw new Error('la sonda no entró en la página')
  resultado.webgl = await evaluar(cdp, `(() => { const g = document.createElement('canvas').getContext('webgl2'); const i = g && g.getExtension('WEBGL_debug_renderer_info'); return g ? (i ? g.getParameter(i.UNMASKED_RENDERER_WEBGL) : 'sí') : null })()`)
  console.log(`\nWebGL: ${resultado.webgl ?? 'no (lo que pinta con WebGL no se ve ni se mide)'}`)
  console.log(`\nEn reposo (cada vista se deja ${ASENTAR_MS / 1000} s para entrar y luego se mide quieta):`)
  const vista = async (nombre, segundos, abrir) => {
    if (abrir && !(await evaluar(cdp, abrir))) { console.log(`  ${nombre.padEnd(26)} (no está en esta versión)`); return }
    resultado.vistas.push(await medirVista(cdp, a, nombre, segundos))
  }
  if (VISTAS.includes('inicio')) {
    await vista('Inicio', SEGUNDOS_INICIO, pulsar(NAV, 'Nueva conversación'))
    resultado.memoria = memoriaDe(procesos(a.p.pid, exe))
  }
  for (const [id, texto] of [['proyectos', 'Proyectos'], ['tareas', 'Tareas'], ['memoria', 'Memoria']]) if (VISTAS.includes(id)) await vista(texto, SEGUNDOS, pulsar(NAV, texto))
  for (const [id, texto] of [['extensiones', 'Extensiones'], ['ajustes', 'Ajustes']]) {
    if (!VISTAS.includes(id)) continue
    if (!(await evaluar(cdp, pulsar(NAV, texto)))) { console.log(`  ${texto} (no está en esta versión)`); continue }
    await espera(800)
    for (const p of await evaluar(cdp, pestanas)) await vista(`${texto} › ${p}`, SEGUNDOS, pulsar('[role=tablist] [role=tab]', p))
  }
  // Uso solo existe en la interfaz clásica (aparcada tras «Funciones de laboratorio»): se mide ahí, y se vuelve a Oficio
  if (VISTAS.includes('uso')) {
    await evaluar(cdp, `localStorage.setItem('esme:interfaz', '"clasica"'); localStorage.setItem('esme:seccion', '"uso"')`)
    await evaluar(cdp, `location.reload()`).catch(() => {})
    await espera(500); await esperarReact(cdp)
    await vista('Uso (interfaz clásica)', SEGUNDOS, null)
    await evaluar(cdp, `localStorage.setItem('esme:interfaz', '"oficio"'); localStorage.setItem('esme:seccion', '"inicio"')`)
  }
  for (const e of cdp.excepciones) resultado.fallos.push(`la ventana lanzó una excepción sin atender: ${e.split('\n')[0]}`)
  cdp.cerrar()
} catch (e) {
  resultado.fallos.push(`la medida no pudo terminar: ${e instanceof Error ? e.message : String(e)}`)
  if (viva) console.log(viva.a.log().split('\n').slice(-30).join('\n'))
} finally {
  if (viva) await cerrarApp(viva.a)
  rmSync(casa, { recursive: true, force: true })
}

// 3) el resumen y la guarda
const mediana = (l) => { const s = [...l].filter((x) => x !== null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null }
const siguientes = resultado.arranques.slice(1).length ? resultado.arranques.slice(1) : resultado.arranques
resultado.arranque = Object.fromEntries(['ventanaMs', 'primeraPinturaMs', 'reactMs', 'pinturaGrandeMs'].map((k) => [k, mediana(siguientes.map((r) => r[k]))]))
if (resultado.memoria) {
  const m = resultado.memoria
  console.log(`\nMemoria en Inicio, quieta: ${Math.round(m.total.rssMB)} MB de RSS (${Math.round(m.total.pssMB)} MB de PSS, sin contar dos veces lo compartido)`)
  console.log(`  ${Object.entries(m.por).sort((x, y) => y[1].pssMB - x[1].pssMB).map(([k, v]) => `${k} ${Math.round(v.rssMB)}/${Math.round(v.pssMB)} MB`).join(' · ')}  (RSS/PSS)`)
}
if (resultado.peso) {
  const p = resultado.peso
  console.log(`\nPeso: al abrir, la ventana carga ${p.alAbrirKB.js} KB de JS, ${p.alAbrirKB.css} KB de CSS y ${p.alAbrirKB.letra} KB de letras; en total hay ${p.totalJsKB} KB de JS en ${p.trozos} trozos.`)
  console.log(`  Los que más pesan: ${p.masPesados.join(' · ')}`)
}
if (resultado.arranque.reactMs !== null) console.log(`\nArranque (mediana sin la primera vez): ventana ${resultado.arranque.ventanaMs} ms · primera pintura ${resultado.arranque.primeraPinturaMs} ms · React en pie ${resultado.arranque.reactMs} ms · pintura grande ${resultado.arranque.pinturaGrandeMs} ms`)

for (const v of resultado.vistas) {
  for (const [x, donde] of [[v, ''], [v.entera, ' (con toda la página a la vista)']]) {
    if (!x) continue
    if (x.animaciones > UMBRAL_ANIMACIONES) resultado.fallos.push(`${v.vista}${donde}: ${x.animaciones} ${x.animaciones === 1 ? 'animación viva' : 'animaciones vivas'} en reposo (${x.animacionesVivas.map((y) => `${y.nombre} en ${y.en}`).join('; ')})`)
    if (enBucle(x)) resultado.fallos.push(`${v.vista}${donde}: requestAnimationFrame en bucle (${x.rafAlFinal} vueltas en el último segundo y ${x.rafPorSegundo} por segundo de media; los topes son ${UMBRAL_RAF_AL_FINAL} y ${UMBRAL_RAF_POR_SEGUNDO}). Quién: ${x.origenes.filter(([k]) => k.startsWith('raf')).map(([k]) => k).slice(0, 2).join(' | ') || '?'}`)
  }
}
const inicio = resultado.vistas.find((v) => v.vista === 'Inicio')
if (inicio && (inicio.cpu.ventana ?? 0) > UMBRAL_CPU_VENTANA) resultado.fallos.push(`Inicio: la ventana gasta ${inicio.cpu.ventana} % de CPU quieta (el tope es ${UMBRAL_CPU_VENTANA} %)`)
if (VISTAS.includes('inicio') && !inicio && !resultado.fallos.length) resultado.fallos.push('no se pudo medir Inicio')

if (SALIDA_JSON) writeFileSync(SALIDA_JSON, JSON.stringify(resultado, null, 2))
if (resultado.fallos.length) {
  console.error(`\n${SOLO_MEDIR ? '(solo medir) ' : ''}✘ La app no está en reposo:\n${resultado.fallos.map((f) => `  · ${f}`).join('\n')}`)
  process.exit(SOLO_MEDIR ? 0 : 1)
}
console.log(`\n✔ En reposo: ninguna animación viva ni requestAnimationFrame en bucle en ${resultado.vistas.length} vistas, y la ventana en Inicio gasta ${inicio?.cpu.ventana ?? 0} % de CPU (tope ${UMBRAL_CPU_VENTANA} %).`)
