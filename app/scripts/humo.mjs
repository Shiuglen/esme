// La prueba de humo: arranca la app EMPAQUETADA, como la abriría quien la instala, y falla si se rompe al abrir.
//
//   xvfb-run -a node scripts/humo.mjs dist/linux-unpacked/esme [segundos que tiene que seguir viva]
//
// Existe porque tres fallos llegaron a la app instalada sin que ninguna prueba los viera (7-nov-2026):
//   · electron-builder dejó fuera un módulo que el lockfile marcaba como de desarrollo, y el proceso principal moría al
//     abrir («A JavaScript error occurred in the main process»);
//   · en Linux sin llavero, el token de la mente lanzaba dentro de whenReady: la ventana abría, pero el cerebro no
//     arrancaba nunca (solo quedaba un «UnhandledPromiseRejectionWarning» en la consola);
//   · sin el Python del cerebro, el 'error' de spawn no lo oía nadie: Electron abría un diálogo modal y la app entera
//     se quedaba congelada detrás, sin escribir nada en la consola.
// Las pruebas unitarias corren con los módulos de node_modules y sin Electron de verdad: no podían verlos.
//
// Qué comprueba:
//   1. el proceso principal no escribe ningún error fatal (ni la marca de la red de errores, ni promesas sin atender);
//   2. el proceso principal responde (un diálogo modal lo bloquea sin decir nada: se detecta porque deja de contestar);
//   3. la ventana carga, el puente del preload (window.daimon) está y React pinta algo;
//   4. la ventana no lanza excepciones sin atender;
//   5. sigue viva y respondiendo unos segundos después (lo asíncrono del arranque también cuenta).
// Arranca con un HOME vacío y temporal: no toca los datos, las claves ni la mente de nadie, y es justo lo que ve una
// persona que instala Esme por primera vez. Sin el cerebro (Python) la app tiene que abrir igual.
// Si HUMO_CAPTURA tiene una ruta y hay ImageMagick, al fallar guarda ahí una captura de la pantalla virtual.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { get } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ejecutable = process.argv[2]
if (!ejecutable) {
  console.error('Uso: node scripts/humo.mjs <ejecutable de la app empaquetada> [segundos que tiene que seguir viva]')
  process.exit(2)
}
const SEGUNDOS_VIVA = Number(process.argv[3] ?? 8)
const PLAZO_VENTANA_MS = 90_000
const PLAZO_PETICION_MS = 3_000
const PLAZO_SIN_RESPUESTA_MS = 20_000

// Lo que, si sale por la consola del proceso principal, es un fallo al arrancar.
const FATALES = [
  /\[esme\] error sin atender en el proceso principal/,
  /A JavaScript error occurred in the main process/i,
  /UnhandledPromiseRejection/i,
  /Uncaught Exception/i,
  /Cannot find module/i,
  /ERR_MODULE_NOT_FOUND/,
  /Error while (?:en|de)crypting the text provided to safeStorage/i,
]

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const conPlazo = (promesa, ms, motivo) =>
  Promise.race([promesa, new Promise((_, mal) => setTimeout(() => mal(new Error(motivo)), ms))])

const puertoLibre = () =>
  new Promise((ok, mal) => {
    const s = createServer()
    s.once('error', mal)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })

// node:http y no fetch: fetch puede ir por un proxy del entorno, y esto habla con 127.0.0.1.
const SIN_RESPUESTA = 'sin respuesta'
const jsonDe = (url) =>
  new Promise((ok, mal) => {
    const pet = get(url, (r) => {
      let cuerpo = ''
      r.setEncoding('utf8')
      r.on('data', (t) => (cuerpo += t))
      r.on('end', () => {
        try {
          ok(JSON.parse(cuerpo))
        } catch (e) {
          mal(e)
        }
      })
    })
    pet.setTimeout(PLAZO_PETICION_MS, () => pet.destroy(new Error(SIN_RESPUESTA)))
    pet.on('error', mal)
  })

const casa = mkdtempSync(join(tmpdir(), 'esme-humo-'))
const env = {
  ...process.env,
  HOME: casa,
  XDG_CONFIG_HOME: join(casa, '.config'),
  XDG_DATA_HOME: join(casa, '.local', 'share'),
  XDG_CACHE_HOME: join(casa, '.cache'),
  ELECTRON_ENABLE_LOGGING: '1',
}
// Una app empaquetada no acepta casi ninguna NODE_OPTIONS y avisa; y ELECTRON_RUN_AS_NODE la convertiría en node.
delete env.NODE_OPTIONS
delete env.ELECTRON_RUN_AS_NODE

const puerto = await puertoLibre()
const base = `http://127.0.0.1:${puerto}`
// --no-sandbox: en la CI (Ubuntu 24.04) el sandbox de Chromium necesita un chrome-sandbox con SUID o namespaces sin
// privilegios, que el runner no da. No cambia nada de lo que se prueba: el proceso principal es el mismo.
const app = spawn(resolve(ejecutable), ['--no-sandbox', `--remote-debugging-port=${puerto}`], {
  env,
  detached: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})

let salida = ''
let murio = null
let pendiente = ''
const leer = (t) => {
  const s = t.toString()
  salida += s
  pendiente += s
  const lineas = pendiente.split('\n')
  pendiente = lineas.pop()
  for (const l of lineas) if (!/dbus\//.test(l)) console.log(`  │ ${l}`)   // el ruido de D-Bus de un escritorio sin sesión
}
app.stdout.on('data', leer)
app.stderr.on('data', leer)
app.on('exit', (codigo, senal) => (murio = { codigo, senal }))

const fallos = []

const capturar = () => {
  const ruta = process.env.HUMO_CAPTURA
  if (!ruta || !process.env.DISPLAY) return
  const r = spawnSync('import', ['-window', 'root', ruta], { timeout: 15_000 })
  if (r.status === 0) console.log(`Captura de la pantalla: ${ruta}`)
}

const cerrar = async () => {
  try {
    process.kill(-app.pid, 'SIGTERM')
  } catch {}
  for (let i = 0; i < 50 && !murio; i++) await espera(100)
  if (!murio) {
    try {
      process.kill(-app.pid, 'SIGKILL')
    } catch {}
  }
  rmSync(casa, { recursive: true, force: true })
}

// El proceso principal contesta si su bucle está libre: /json/version lo sirve él. Un diálogo modal lo bloquea.
const responde = async () => {
  try {
    await jsonDe(`${base}/json/version`)
    return true
  } catch {
    return false
  }
}

// Una sesión de CDP mínima: Runtime.evaluate y las excepciones de la ventana.
const conectar = (url) =>
  new Promise((ok, mal) => {
    const ws = new WebSocket(url)
    let n = 0
    const pendientes = new Map()
    const excepciones = []
    ws.onerror = () => mal(new Error(`no se pudo conectar a la ventana (${url})`))
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data)
      if (d.id && pendientes.has(d.id)) {
        pendientes.get(d.id)(d)
        pendientes.delete(d.id)
      } else if (d.method === 'Runtime.exceptionThrown') {
        const e = d.params.exceptionDetails
        excepciones.push(e.exception?.description ?? e.text)
      }
    }
    const enviar = (method, params = {}) =>
      conPlazo(
        new Promise((r) => {
          const id = ++n
          pendientes.set(id, r)
          ws.send(JSON.stringify({ id, method, params }))
        }),
        20_000,
        `la ventana no contestó a ${method} en 20 s`,
      )
    ws.onopen = () => ok({ enviar, excepciones, cerrar: () => ws.close() })
  })

const evaluar = async (cdp, expresion) => {
  const r = await cdp.enviar('Runtime.evaluate', { expression: expresion, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'error al evaluar')
  return r.result?.result?.value
}

const BLOQUEADO =
  'el proceso principal dejó de responder: casi siempre es un diálogo modal (p. ej. «A JavaScript error occurred in the main process») que bloquea la app'

try {
  // 1) la ventana aparece, y el proceso principal contesta mientras tanto
  let pagina = null
  let callado = null
  const hasta = Date.now() + PLAZO_VENTANA_MS
  while (!pagina && !murio && Date.now() < hasta) {
    await espera(500)
    try {
      const objetivos = await jsonDe(`${base}/json/list`)
      callado = null
      pagina = objetivos.find((o) => o.type === 'page' && !o.url.startsWith('devtools://'))
    } catch (e) {
      // Contesta «conexión rechazada» mientras arranca; si ya anunció DevTools y deja de contestar, está bloqueado.
      if (e.message === SIN_RESPUESTA && /DevTools listening/.test(salida)) {
        callado ??= Date.now()
        if (Date.now() - callado > PLAZO_SIN_RESPUESTA_MS) break
      }
    }
  }
  if (murio) fallos.push(`la app se cerró sola al arrancar (código ${murio.codigo}, señal ${murio.senal})`)
  else if (callado) fallos.push(BLOQUEADO)
  else if (!pagina) fallos.push(`no apareció ninguna ventana en ${PLAZO_VENTANA_MS / 1000} s`)
  else {
    console.log(`\nVentana: ${pagina.url}`)
    const cdp = await conectar(pagina.webSocketDebuggerUrl)
    await cdp.enviar('Runtime.enable')
    // 3) carga, puente y React
    const estado = await evaluar(
      cdp,
      `new Promise((r) => {
        const mira = () => r({ listo: document.readyState, puente: typeof window.daimon, hijos: document.querySelector('#root')?.childElementCount ?? -1 })
        document.readyState === 'complete' ? mira() : addEventListener('load', mira, { once: true })
      })`,
    )
    console.log(`Estado: ${JSON.stringify(estado)}`)
    if (estado?.puente !== 'object') fallos.push(`el puente del preload no está (window.daimon es ${estado?.puente})`)
    let hijos = estado?.hijos ?? -1
    for (let i = 0; i < 40 && hijos < 1; i++) {
      await espera(250)
      hijos = await evaluar(cdp, `document.querySelector('#root')?.childElementCount ?? -1`)
    }
    if (hijos < 1) fallos.push('la ventana cargó pero React no pintó nada en #root')
    // 5) sigue viva y respondiendo: lo asíncrono del arranque (llavero, cerebro, taller) también tiene que salir bien
    await espera(SEGUNDOS_VIVA * 1000)
    if (murio) fallos.push(`la app se cerró sola después de abrir (código ${murio.codigo}, señal ${murio.senal})`)
    else if (!(await responde()) && !(await responde())) fallos.push(BLOQUEADO)
    // 4) la ventana no lanzó nada sin atender
    for (const e of cdp.excepciones) fallos.push(`la ventana lanzó una excepción sin atender: ${e.split('\n')[0]}`)
    cdp.cerrar()
  }
  // 1) lo que dijo el proceso principal
  for (const patron of FATALES) {
    const linea = salida.split('\n').find((l) => patron.test(l))
    if (linea) fallos.push(`el proceso principal escribió un error fatal: ${linea.trim()}`)
  }
} catch (e) {
  fallos.push(`la prueba no pudo terminar: ${e instanceof Error ? e.message : String(e)}`)
} finally {
  if (fallos.length) capturar()
  await cerrar()
}

if (fallos.length) {
  console.error(`\n✘ La app empaquetada no arranca bien:\n${fallos.map((f) => `  · ${f}`).join('\n')}`)
  process.exit(1)
}
console.log(
  `\n✔ La app empaquetada arranca: ventana cargada, puente del preload y React en pie, y viva y respondiendo ${SEGUNDOS_VIVA} s después, sin errores.`,
)
