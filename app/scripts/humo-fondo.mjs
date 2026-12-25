// Prueba de punta a punta de «Esme sin ti» con la app EMPAQUETADA, bajo xvfb y con un HOME vacío:
//   xvfb-run -a node scripts/humo-fondo.mjs dist/linux-unpacked/esme
// 1) una tarea que estaba trabajando cuando Esme «se cayó» queda cortada y, sin su IA, te espera con el motivo;
// 2) con algo programado, Esme se apunta a arrancar con el ordenador (~/.config/autostart/esme.desktop, --segundo-plano);
// 3) cerrar la ventana con algo programado: la ventana se va de verdad y Esme sigue viva; abrirla otra vez la trae;
// 4) al salir deja su marca de cierre (lo cortado así no cuenta como caída); lo programado que no puede empezar lo dice;
// 5) abierta con --segundo-plano: viva y sin ventana.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const exe = resolve(process.argv[2])
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const puertoLibre = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) }) })
const jsonDe = (url) => new Promise((ok, mal) => { const p = get(url, (r) => { let c = ''; r.on('data', (t) => (c += t)); r.on('end', () => { try { ok(JSON.parse(c)) } catch (e) { mal(e) } }) }); p.setTimeout(3000, () => p.destroy(new Error('sin respuesta'))); p.on('error', mal) })
const casa = mkdtempSync(join(tmpdir(), 'esme-fondo-'))
const env = { ...process.env, HOME: casa, XDG_CONFIG_HOME: join(casa, '.config'), XDG_DATA_HOME: join(casa, '.local', 'share'), XDG_CACHE_HOME: join(casa, '.cache') }
delete env.NODE_OPTIONS; delete env.ELECTRON_RUN_AS_NODE
const datos = join(casa, '.config', 'Esme')
const fallos = []
const comprueba = (ok, que) => { console.log(`${ok ? '✓' : '✗'} ${que}`); if (!ok) fallos.push(que) }

// lo sembrado: una tarea que trabajaba (sin marca de cierre: una caída) y algo programado cada día
mkdirSync(join(datos, 'taller'), { recursive: true })
const ahora = Date.now()
writeFileSync(join(datos, 'taller', 'tareas.json'), JSON.stringify([{ id: 'abc12345', titulo: 'Arreglar el login', texto: 'Arreglar el login', motor: 'no-instalado', motorNombre: 'Fantasma',
  carpeta: null, estado: 'trabajando', copia: null, inicio: ahora - 120_000, turnos: 0, herramientas: 0, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null,
  actividad: new Array(40).fill(0), actividadMs: ahora - 60_000, opciones: [], modelo: null, esquema: 1 }]))
writeFileSync(join(datos, 'taller', 'agenda.json'), JSON.stringify([{ id: 'p-00000001', motor: 'no-instalado', carpeta: null, texto: 'Resumen del día', cuando: { tipo: 'diaria', hora: 7, minuto: 0 }, activo: true, creado: ahora },
  // y otra cada 15 minutos, atrasada, con una IA que no existe: no puede empezar y tiene que decirlo (una vez)
  { id: 'p-00000002', motor: 'no-instalado', carpeta: null, texto: 'Mira el correo', cuando: { tipo: 'cada', minutos: 15 }, activo: true, creado: ahora - 3600_000 }]))

const lanzar = async (extra = []) => {
  const puerto = await puertoLibre()
  const p = spawn(exe, ['--no-sandbox', `--remote-debugging-port=${puerto}`, ...extra], { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''; p.stdout.on('data', (t) => (log += t)); p.stderr.on('data', (t) => (log += t))
  const vivo = { murio: null }; p.on('exit', (c, s) => (vivo.murio = { c, s }))
  return { p, base: `http://127.0.0.1:${puerto}`, vivo, log: () => log }
}
const paginas = async (base) => (await jsonDe(`${base}/json/list`).catch(() => [])).filter((t) => t.type === 'page' && /index\.html/.test(t.url))
const esperaPagina = async (base, ms = 40_000) => { const h = Date.now() + ms; while (Date.now() < h) { const l = await paginas(base); if (l.length) return l[0]; await espera(300) } return null }
const evaluar = (url, expr) => new Promise((ok, mal) => {
  const ws = new WebSocket(url)
  ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }))
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { ws.close(); d.result?.exceptionDetails ? mal(new Error(d.result.exceptionDetails.text)) : ok(d.result?.result?.value) } }
  ws.onerror = () => mal(new Error('sin CDP'))
})
const cerrar = async (a) => { try { process.kill(-a.p.pid, 'SIGTERM') } catch {} ; for (let i = 0; i < 80 && !a.vivo.murio; i++) await espera(100); if (!a.vivo.murio) { try { process.kill(-a.p.pid, 'SIGKILL') } catch {} } }

try {
  const a = await lanzar()
  const pag = await esperaPagina(a.base)
  comprueba(!!pag, 'la ventana abre')
  const e0 = await evaluar(pag.webSocketDebuggerUrl, 'window.daimon.fondo.estado()')
  comprueba(e0?.preferencias?.retomar === 'si' && e0?.preferencias?.conElOrdenador === 'auto', `preferencias de siempre (${JSON.stringify(e0?.preferencias)})`)
  comprueba(e0?.pendiente?.programados === 2, `cuenta lo programado (${JSON.stringify(e0?.pendiente)})`)
  let e1 = null
  for (let i = 0; i < 60 && !(e1?.alVolver); i++) { await espera(500); e1 = await evaluar(pag.webSocketDebuggerUrl, 'window.daimon.fondo.estado()').catch(() => null) }
  const espera0 = e1?.alVolver?.esperan?.[0]
  comprueba(espera0?.id === 'abc12345', `lo cortado sin su IA te espera (${JSON.stringify(e1?.alVolver)})`)
  comprueba(e1?.teNecesitan?.some((t) => t.id === 'abc12345' && t.frase === 'Se cortó a medias'), `y cuenta como «te necesita» (${JSON.stringify(e1?.teNecesitan)})`)
  const tareas = JSON.parse(readFileSync(join(datos, 'taller', 'tareas.json'), 'utf8'))
  comprueba(tareas[0]?.cortada?.por === 'caida' && tareas[0]?.cortada?.caidas === 1, `guardada como caída (${JSON.stringify(tareas[0]?.cortada)})`)
  const entrada = join(casa, '.config', 'autostart', 'esme.desktop')
  comprueba(existsSync(entrada) && /Exec=.* --segundo-plano/.test(readFileSync(entrada, 'utf8')), `se apunta a arrancar con el ordenador (${existsSync(entrada) ? readFileSync(entrada, 'utf8').split('\n').find((l) => l.startsWith('Exec=')) : 'sin entrada'})`)
  // lo programado atrasado sale a los 15 s de abrir; sin su IA no puede empezar y queda dicho por qué
  let cada = null
  for (let i = 0; i < 60 && !cada?.fallo; i++) { await espera(500); cada = (await evaluar(pag.webSocketDebuggerUrl, 'window.daimon.taller.agenda()').catch(() => []))?.find?.((p) => p.id === 'p-00000002') }
  comprueba(/no está en este ordenador/.test(cada?.fallo?.motivo ?? '') && cada?.activo === true && typeof cada?.ultima === 'number', `lo programado que no pudo empezar lo dice (${JSON.stringify(cada?.fallo)})`)
  // cerrar la ventana con algo programado: la ventana se va, Esme sigue
  await evaluar(pag.webSocketDebuggerUrl, 'window.close()').catch(() => {})
  await espera(3000)
  comprueba(!a.vivo.murio, 'cerrada la ventana, Esme sigue viva')
  comprueba((await paginas(a.base)).length === 0, 'y la ventana se cerró de verdad (no escondida)')
  // abrirla otra vez (como desde el menú): la segunda se va y la primera trae su ventana
  const b = await lanzar()
  for (let i = 0; i < 100 && !b.vivo.murio; i++) await espera(100)
  comprueba(!!b.vivo.murio, 'la segunda Esme se va')
  comprueba(!!(await esperaPagina(a.base, 20_000)), 'y la primera vuelve a abrir su ventana')
  await cerrar(a)
  const marca = join(datos, 'taller', 'cierre.json')
  comprueba(existsSync(marca) && JSON.parse(readFileSync(marca, 'utf8')).por === 'cierre', `al salir deja su marca de cierre (${existsSync(marca) ? readFileSync(marca, 'utf8') : 'sin marca'})`)
  // abierta sola al encender: sin ventana
  const c = await lanzar(['--segundo-plano'])
  await espera(10_000)
  comprueba(!c.vivo.murio, 'con --segundo-plano, viva')
  comprueba((await paginas(c.base)).length === 0, 'y sin ventana')
  await cerrar(c)
  if (fallos.length) { console.log(a.log().split('\n').filter((l) => /fondo|taller|Error/i.test(l)).slice(-30).join('\n')) }
} finally {
  rmSync(casa, { recursive: true, force: true })
}
console.log(fallos.length ? `\n${fallos.length} fallos` : '\nTodo bien')
process.exit(fallos.length ? 1 : 0)
