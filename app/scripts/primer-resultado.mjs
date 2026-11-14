// El cronómetro del primer resultado: abre Esme como la abre por primera vez un compañero (perfil vacío, un motor ya
// instalado) y recorre la bienvenida hasta ver la respuesta de su primera tarea. Mide dos cosas y falla si no se cumplen:
//   · que el primer resultado SIRVE (no «la carpeta está vacía») y se ve SIN ir a buscarlo;
//   · que la app y la persona juntas dejan al modelo al menos la mitad de los 2 minutos de la etapa 1.
//
//   xvfb-run -a node scripts/primer-resultado.mjs <app> [carpeta|sin-carpeta]
//
//   <app>: el ejecutable empaquetado (dist/linux-unpacked/esme) o el main/index.js de un `electron-vite build --outDir`.
//   carpeta (por defecto): la persona tiene una carpeta de trabajo y la elige; la tarea de muestra pasa a leerla.
//   sin-carpeta: no tiene ninguna a mano y encarga la tarea de muestra tal cual (no necesita ficheros).
//
// El motor es de mentira (scripts/primer-resultado-agente.mjs, como `opencode` en el PATH): contesta al momento, así lo
// medido es la app y el recorrido, no el modelo. Con FALSO_MS se le puede dar la lentitud de uno de verdad.
// El tiempo de la persona es una ESTIMACIÓN con el modelo KLM (Card, Moran y Newell, 1983): 1,35 s para decidir,
// 1,1 s para apuntar y 0,2 s para pulsar; leer en diagonal a 8 palabras por segundo; 8 s para elegir una carpeta.
// Nació el 8-nov-2026: la primera tarea de Esme pedía leer «los ficheros de mi carpeta» en una carpeta vacía, y su
// respuesta quedaba a dos clics, en Hoy, con «Terminó sin cambios» por toda pista.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = process.argv[2]
const escenario = process.argv[3] ?? 'carpeta'
if (!app || !['carpeta', 'sin-carpeta'].includes(escenario)) {
  console.error('Uso: node scripts/primer-resultado.mjs <ejecutable o main/index.js> [carpeta|sin-carpeta]')
  process.exit(2)
}
const AQUI = dirname(fileURLToPath(import.meta.url))
const ETAPA_S = 120   // la etapa 1: un resultado útil en 2 minutos
const MINIMO_MODELO_S = 60   // lo que, como poco, tiene que quedarle al modelo
const KLM = { decidir: 1.35, apuntar: 1.1, pulsar: 0.2, palabrasPorSegundo: 8, elegirCarpeta: 8 }
const CLIC_S = KLM.decidir + KLM.apuntar + KLM.pulsar

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const puertoLibre = () => new Promise((ok, mal) => {
  const s = createServer(); s.once('error', mal)
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) })
})
// node:http y no fetch: fetch puede ir por un proxy del entorno, y esto habla con 127.0.0.1.
const jsonDe = (url) => new Promise((ok, mal) => {
  const p = get(url, (r) => { let c = ''; r.setEncoding('utf8'); r.on('data', (t) => (c += t)); r.on('end', () => { try { ok(JSON.parse(c)) } catch (e) { mal(e) } }) })
  p.setTimeout(3000, () => p.destroy(new Error('sin respuesta'))); p.on('error', mal)
})

// Un perfil vacío, un motor de mentira en el PATH y, si hace falta, una carpeta de trabajo con algo dentro.
const casa = mkdtempSync(join(tmpdir(), 'esme-primer-'))
const bin = join(casa, 'bin'); mkdirSync(bin)
writeFileSync(join(bin, 'opencode'), `#!/bin/sh\nexec "${process.execPath}" "${join(AQUI, 'primer-resultado-agente.mjs')}" "$@"\n`, { mode: 0o755 })
const obra = join(casa, 'obra-calle-mayor'); mkdirSync(obra)
writeFileSync(join(obra, 'LEEME.md'), '# Reforma de la calle Mayor\nPlazos, presupuesto y actas de obra.\n')
writeFileSync(join(obra, 'presupuesto.csv'), 'partida,importe\nfachada,12000\ncubierta,8000\n')
writeFileSync(join(obra, 'acta-03.txt'), 'Acta 3: se retrasa la cubierta una semana por lluvia.\n')
const env = { ...process.env, HOME: casa, XDG_CONFIG_HOME: join(casa, '.config'), XDG_DATA_HOME: join(casa, '.local', 'share'), PATH: `${bin}:${process.env.PATH}` }
delete env.NODE_OPTIONS; delete env.ELECTRON_RUN_AS_NODE

const puerto = await puertoLibre()
const esScript = /\.[cm]?js$/.test(app)
const ejecutable = esScript ? resolve(AQUI, '../node_modules/electron/dist/electron') : resolve(app)
const args = ['--no-sandbox', `--remote-debugging-port=${puerto}`, ...(esScript ? [resolve(app)] : [])]
const t0 = Date.now()
const proceso = spawn(ejecutable, args, { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
let salida = ''
proceso.stdout.on('data', (t) => (salida += t)); proceso.stderr.on('data', (t) => (salida += t))
let murio = false; proceso.on('exit', () => (murio = true))

// Una sesión de CDP mínima, como la de la prueba de humo.
const conectar = (url) => new Promise((ok, mal) => {
  const ws = new WebSocket(url); let n = 0; const pendientes = new Map()
  ws.onerror = () => mal(new Error(`no se pudo conectar a la ventana (${url})`))
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pendientes.has(d.id)) { pendientes.get(d.id)(d); pendientes.delete(d.id) } }
  ws.onopen = () => ok({ enviar: (method, params = {}) => new Promise((r) => { const id = ++n; pendientes.set(id, r); ws.send(JSON.stringify({ id, method, params })) }), cerrar: () => ws.close() })
})

const pasos = []
let cdp
const evaluar = async (expr) => {
  const r = await cdp.enviar('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'error al evaluar')
  return r.result?.result?.value
}
const hasta = async (expr, ms, que) => {
  const fin = Date.now() + ms
  while (Date.now() < fin) { if (murio) throw new Error('la app se cerró'); if (await evaluar(expr).catch(() => false)) return; await espera(100) }
  throw new Error(`no llegó: ${que}`)
}
const textoVisible = (re) => `${re}.test(document.body.innerText)`
// Lo que la persona lee: el texto del diálogo y la tarea escrita en su caja (el valor de un textarea no sale en innerText).
const palabrasDelDialogo = () => evaluar(`[(document.querySelector('[role=dialog]')?.innerText ?? document.body.innerText), ...[...document.querySelectorAll('textarea')].map((t) => t.value)].join(' ').split(/\\s+/).filter(Boolean).length`)
// Pulsa el botón cuyo texto encaja (como lo haría la persona), y apunta lo que le cuesta: leer lo nuevo y decidir.
const pulsar = async (re, que, { leer = 0, extra = 0 } = {}) => {
  const ok = await evaluar(`(() => { const re = ${re}; const b = [...document.querySelectorAll('button')].find((b) => !b.disabled && re.test(b.innerText.trim())); if (!b) return false; b.click(); return true })()`)
  if (!ok) throw new Error(`no encontré el botón «${que}»`)
  pasos.push({ que, persona: leer / KLM.palabrasPorSegundo + CLIC_S + extra, maquina: 0 })
}
const esperar = async (expr, ms, que) => {
  const t = Date.now(); await hasta(expr, ms, que)
  const ultimo = pasos.at(-1) ?? (pasos.push({ que: 'abrir Esme', persona: 0, maquina: 0 }), pasos.at(-1))
  ultimo.maquina += (Date.now() - t) / 1000
}

let fallo = null
let veredicto = null
try {
  let pagina = null
  while (!pagina && !murio && Date.now() - t0 < 90_000) {
    const lista = await jsonDe(`http://127.0.0.1:${puerto}/json/list`).catch(() => [])
    pagina = lista.find((p) => p.type === 'page' && !p.url.startsWith('devtools'))
    if (!pagina) await espera(200)
  }
  if (!pagina) throw new Error('la ventana no apareció en 90 s')
  cdp = await conectar(pagina.webSocketDebuggerUrl)
  pasos.push({ que: 'abrir Esme', persona: 0, maquina: (Date.now() - t0) / 1000 })
  // 9-nov: sin plantillas de serie (operador). 14-nov: la bienvenida es una sola escena, con tus IAs y la primera tarea a la
  // vez, sin pulsar nada: si vuelve a haber algo que elegir antes (una plantilla, un oficio), esta espera no llega y la
  // medida cae.
  await esperar(textoVisible(/Tu primera tarea/), 60_000, 'la primera tarea de la bienvenida, sin elegir nada antes')
  await esperar(`[...document.querySelectorAll('button')].some((b) => /^Encargar/.test(b.innerText.trim()))`, 30_000, 'el botón de encargar (los motores)')

  const leerTarea = await palabrasDelDialogo()
  // 9-nov (P0-3 del replanteo): la tarea de muestra no necesita carpeta. Si vuelve a pedirla antes de encargar (un aviso,
  // otra tarea que elegir), la medida cae: eran dos avisos, dos «Elegir carpeta…» y cinco salidas.
  if (await evaluar(`!!document.querySelector('[role=note]')`)) throw new Error('la tarea de muestra pide carpeta antes de encargarla')
  if (escenario === 'carpeta') {
    // El diálogo de carpetas es del sistema: aquí se elige como lo hace la app al volver de él.
    await pulsar(/^Elegir carpeta/, 'elegir la carpeta de trabajo', { leer: leerTarea, extra: KLM.elegirCarpeta })
    await evaluar(`localStorage.setItem('esme:taller:carpeta', ${JSON.stringify(JSON.stringify(obra))}); window.dispatchEvent(new CustomEvent('esme:carpeta-de-trabajo', { detail: ${JSON.stringify(obra)} })); true`)
    await esperar(textoVisible(/obra-calle-mayor/), 5_000, 'la carpeta elegida')
    // Con carpeta, la muestra sin tocar pasa sola a leer tus ficheros: la persona la vuelve a leer (18 palabras) y encarga.
    // la caja de la bienvenida, no la de Inicio que queda detrás (Esme abre conversando, P0-1)
    await esperar(`/ficheros de esta carpeta/.test(document.querySelector('[role=dialog] textarea')?.value ?? '')`, 3_000, 'la tarea que lee la carpeta')
    await pulsar(/^Encargar$/, 'encargar', { leer: 18 })
  } else {
    await pulsar(/^Encargar$/, 'encargar', { leer: leerTarea })
  }

  // Lo que se mide: si la respuesta se ve sin hacer nada más. Si no, la persona tiene que ir a buscarla.
  const RESPUESTA = /RESULTADO-(UTIL|VACIO)/
  const t = Date.now()
  const sola = await hasta(textoVisible(RESPUESTA), 20_000 + Number(process.env.FALSO_MS ?? 0), 'la respuesta').then(() => true, () => false)
  // Si no se ve sola, la espera no cuenta: la persona no sabe que tiene que buscarla, pero esos segundos son del plazo de
  // esta medida, no de la app.
  if (sola) pasos.at(-1).maquina += (Date.now() - t) / 1000
  if (!sola) {
    if (await evaluar(textoVisible(/Encargada/))) await pulsar(/^Entrar/, 'ir a buscarla: entrar', { leer: 8 })
    await esperar(`[...document.querySelectorAll('button')].some((b) => /Terminó|Terminado|Lista/.test(b.innerText))`, 20_000, 'la tarea en Hoy')
    await pulsar(/Terminó|Terminado|Lista/, 'ir a buscarla: abrir la tarea en Hoy', { leer: 30 })
    await esperar(textoVisible(RESPUESTA), 10_000, 'la respuesta en la tarea')
  }
  const visto = (await evaluar(`document.body.innerText`)).match(RESPUESTA)?.[1]
  // El registro de la prueba se pregunta aquí, en la tarea, y no en la bienvenida: si no sale, ningún probador lo
  // encendería y la puerta de la v1 no se podría leer.
  const preguntaRegistro = await evaluar(textoVisible(/¿Nos ayudas a medir la prueba\?/))
  veredicto = { sola, util: visto === 'UTIL', preguntaRegistro }
} catch (e) {
  fallo = e instanceof Error ? e.message : String(e)
} finally {
  cdp?.cerrar()
  try { process.kill(-proceso.pid, 'SIGTERM') } catch { /* ya no está */ }
  await espera(500)
  try { process.kill(-proceso.pid, 'SIGKILL') } catch { /* ya no está */ }
  rmSync(casa, { recursive: true, force: true })
}

const f = (s) => s.toFixed(1).padStart(5)
console.log(`\nPrimer resultado, escenario «${escenario}» (motor de mentira${process.env.FALSO_MS ? `, ${process.env.FALSO_MS} ms` : ', sin espera'})`)
console.log('  paso                                       app (s)  persona (s, KLM)')
for (const p of pasos) console.log(`  ${p.que.padEnd(42)} ${f(p.maquina)}    ${f(p.persona)}`)
const maquina = pasos.reduce((a, p) => a + p.maquina, 0)
const persona = pasos.reduce((a, p) => a + p.persona, 0)
const queda = ETAPA_S - maquina - persona
console.log(`  ${'total'.padEnd(42)} ${f(maquina)}    ${f(persona)}   → le quedan ${queda.toFixed(0)} s al modelo de los ${ETAPA_S}`)

const problemas = []
if (fallo) problemas.push(`el recorrido se cortó: ${fallo}`)
if (veredicto && !veredicto.util) problemas.push('el primer resultado no sirve: la tarea trabajó en una carpeta vacía')
if (veredicto && !veredicto.sola) problemas.push('el primer resultado no se ve solo: hay que ir a buscarlo a Hoy')
if (veredicto && !veredicto.preguntaRegistro) problemas.push('la primera tarea no pregunta por el registro de la prueba: nadie lo encendería')
if (!fallo && queda < MINIMO_MODELO_S) problemas.push(`la app y la persona se comen ${(maquina + persona).toFixed(0)} s: al modelo le quedan menos de ${MINIMO_MODELO_S}`)
if (problemas.length) {
  console.log(`\nNO cumple:\n${problemas.map((p) => `  · ${p}`).join('\n')}`)
  if (fallo) console.log(`\nÚltimo de la consola de la app:\n${salida.split('\n').filter((l) => !/dbus|Fontconfig/.test(l)).slice(-15).join('\n')}`)
  process.exit(1)
}
console.log('\nCumple: el primer resultado sirve, se ve sin buscarlo y deja tiempo de sobra al modelo.')
process.exit(0)
