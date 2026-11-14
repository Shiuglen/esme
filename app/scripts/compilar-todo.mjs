#!/usr/bin/env node
// Las versiones de Esme para Linux, Windows y macOS desde UNA máquina Linux (tu PC o la nube), sin GitHub Actions y sin
// pagar nada (docs/FIRMA.md, «Compilar sin Actions»). Lo que hace en cada sistema:
//   linux-x64   AppImage y .deb, como en Actions.
//   win-x64     el instalador NSIS. El desinstalador que va dentro se saca LEYENDO el instalador, no ejecutándolo en
//               wine (scripts/nsis-sin-wine.cjs): no hace falta wine ni sudo.
//   mac-arm64   (Apple Silicon) y mac-x64 (Intel): un .zip con la app firmada ad hoc con rcodesign
//               (scripts/firma-adhoc.cjs). El .dmg solo sale en un Mac (lo hace hdiutil); el .zip es lo que usa el
//               actualizador de macOS y lo que se baja de la página de descargas. El zip lo hace `zip -y`, no
//               electron-builder: fuera de un Mac usa 7-Zip, que convierte los enlaces de los .framework en copias, y
//               macOS dice entonces que la app está dañada. Antes de darlo por bueno se descomprime y se comprueba
//               el sello otra vez (scripts/sello-mac.mjs) y que los enlaces siguen siendo enlaces.
// Para cada uno prepara su cerebro (scripts/preparar-cerebro.mjs: Python fijado y ruedas de ESE sistema) y pone el
// binario nativo de la terminal (@lydell/node-pty-<sistema>) tal como lo fija package-lock.json, con su huella.
//
// Hazlo en una copia aparte del repo (git worktree o un clon), nunca en la carpeta de la Esme que usas: compila a out/ y
// a dist/. Requisitos: node y npm (con `npm ci` hecho), uv, y para macOS zip, unzip y rcodesign
// (`cargo install apple-codesign --version 0.29.0 --locked --root build/herramientas/rcodesign`).
//
// Uso: node scripts/compilar-todo.mjs [linux-x64] [win-x64] [mac-arm64] [mac-x64] [--sin-vite] [--sin-cerebro]
//      (sin sistemas: los cuatro). Lo que sale, en dist/, con dist/compilado.json (qué, de qué commit y con qué huellas).
// Después, en el PC del creador: node scripts/esme-versiones.mjs firmar --dir <dist> … y publicar (scripts/esme-versiones.mjs).
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(APP, 'dist')
export const SISTEMAS = ['linux-x64', 'win-x64', 'mac-arm64', 'mac-x64']
/** Los paquetes con binario nativo que la app usa al ejecutarse; npm solo instala el del sistema donde corre. */
export const NATIVOS = ['@lydell/node-pty']
const PLATAFORMA = { linux: 'linux', win: 'win32', mac: 'darwin' }

/** Lo que se le pasa a electron-builder (vía scripts/empaquetar.mjs) para un sistema, compilando desde `anfitrion`. */
export function objetivoDe(sistema, anfitrion = process.platform) {
  const [so, arq] = sistema.split('-')
  if (!SISTEMAS.includes(sistema)) throw new Error(`Sistema desconocido: ${sistema}. Usa uno de: ${SISTEMAS.join(', ')}`)
  if (so === 'mac' && anfitrion === 'win32') throw new Error('macOS no se compila desde Windows: usa Linux o un Mac.')
  const args = [`--${so}`]
  const nodeOptions = []
  // fuera de un Mac, electron-builder deja la .app (target «dir») y el zip lo hace zipMac()
  const zipPropio = so === 'mac' && anfitrion !== 'darwin'
  if (zipPropio) args.push('dir', '-c.afterPack=scripts/firma-adhoc.cjs')
  if (so === 'win' && anfitrion !== 'win32') nodeOptions.push(`--require ${join(APP, 'scripts', 'nsis-sin-wine.cjs')}`)
  args.push(`--${arq}`)
  return { so, arq, args, nodeOptions, zipPropio }
}

/** Dónde deja electron-builder la .app de macOS («mac» para Intel, «mac-arm64» para Apple Silicon) y cómo se llama el
 *  zip: con la arquitectura en el nombre, que es como esme-versiones.mjs sabe de qué Mac es. */
export function macDe(arq, version) {
  return { carpeta: arq === 'x64' ? 'mac' : `mac-${arq}`, zip: `Esme-${version}-${arq}-mac.zip` }
}

/** Los enlaces simbólicos de una carpeta, como «ruta → destino»: los .framework sin ellos no pasan la firma. */
function enlaces(dir, base = dir, out = []) {
  for (const n of readdirSync(dir)) {
    const r = join(dir, n)
    const st = lstatSync(r)
    if (st.isSymbolicLink()) out.push(relative(base, r))
    else if (st.isDirectory()) enlaces(r, base, out)
  }
  return out.sort()
}

/** El zip de macOS con los enlaces como enlaces, y comprobado tal como lo descomprimirá quien lo baje. */
async function zipMac(arq, version) {
  const { carpeta, zip } = macDe(arq, version)
  const dir = join(DIST, carpeta)
  const destino = join(DIST, zip)
  rmSync(destino, { force: true })
  // -y: el enlace como enlace; -X: sin atributos de Linux; -9 no compensa: los binarios casi no se comprimen más
  execFileSync('zip', ['-qryX', destino, 'Esme.app'], { cwd: dir, stdio: 'inherit' })
  const prueba = mkdtempSync(join(tmpdir(), 'esme-zip-mac-'))
  try {
    execFileSync('unzip', ['-q', destino, '-d', prueba], { stdio: 'inherit' })
    const antes = enlaces(join(dir, 'Esme.app')), despues = enlaces(join(prueba, 'Esme.app'))
    if (antes.length === 0 || antes.join('\n') !== despues.join('\n')) throw new Error(`El zip de macOS no conserva los enlaces (${antes.length} antes, ${despues.length} después).`)
    const { comprobar } = await import('./sello-mac.mjs')
    const r = comprobar(join(prueba, 'Esme.app'))
    if (r.fallos.length) throw new Error(`El sello no cuadra al descomprimir ${zip}: ${r.fallos.slice(0, 5).join('; ')}`)
    console.log(`[compilar] ${zip}: ${antes.length} enlaces y el sello de ${r.machos} Mach-O comprobados al descomprimir ✓`)
  } finally {
    rmSync(prueba, { recursive: true, force: true })
  }
}

/** Las entradas de package-lock.json de los nativos de un sistema: dónde van, de dónde se bajan y su huella. */
export function nativosDe(lock, sistema) {
  const [so, arq] = sistema.split('-')
  const plataforma = PLATAFORMA[so]
  return NATIVOS.map((nombre) => {
    const ruta = `node_modules/${nombre}-${plataforma}-${arq}`
    const e = lock.packages?.[ruta]
    if (!e?.resolved || !e?.integrity) throw new Error(`package-lock.json no fija ${ruta}: no se puede compilar ${sistema}.`)
    return { ruta, version: e.version, url: e.resolved, integridad: e.integrity }
  })
}

/** «sha512-…» de npm: si los bytes son esos. */
export function cuadraIntegridad(bytes, integridad) {
  const [alg, esperada] = integridad.split('-', 2)
  if (alg !== 'sha512' || !esperada) return false
  return createHash('sha512').update(bytes).digest('base64') === esperada
}

async function ponerNativos(sistema) {
  const lock = JSON.parse(readFileSync(join(APP, 'package-lock.json'), 'utf8'))
  for (const n of nativosDe(lock, sistema)) {
    const destino = join(APP, n.ruta)
    const pj = join(destino, 'package.json')
    if (existsSync(pj) && JSON.parse(readFileSync(pj, 'utf8')).version === n.version) continue
    const r = await fetch(n.url)
    if (!r.ok) throw new Error(`${n.url}: ${r.status}`)
    const bytes = Buffer.from(await r.arrayBuffer())
    if (!cuadraIntegridad(bytes, n.integridad)) throw new Error(`La huella de ${n.url} no es la de package-lock.json.`)
    rmSync(destino, { recursive: true, force: true })
    mkdirSync(destino, { recursive: true })
    const tgz = join(APP, 'build', 'cache', `${n.ruta.replaceAll('/', '_')}-${n.version}.tgz`)
    mkdirSync(dirname(tgz), { recursive: true })
    writeFileSync(tgz, bytes)
    execFileSync('tar', ['-xzf', tgz, '-C', destino, '--strip-components=1'], { stdio: 'inherit' })
    console.log(`[compilar] ${n.ruta}@${n.version} ✓ huella de package-lock.json`)
  }
}

const sha256 = (ruta) => new Promise((ok, mal) => {
  const h = createHash('sha256')
  createReadStream(ruta).on('data', (d) => h.update(d)).on('error', mal).on('end', () => ok(h.digest('hex')))
})

function correr(orden, args, env = process.env) {
  const r = spawnSync(orden, args, { cwd: APP, stdio: 'inherit', env })
  if (r.status !== 0) throw new Error(`${[orden, ...args].join(' ')} salió con ${r.status ?? r.signal}`)
}

async function principal() {
  const args = process.argv.slice(2)
  const pedidos = args.filter((a) => !a.startsWith('--'))
  const sistemas = pedidos.length ? pedidos : SISTEMAS
  for (const s of sistemas) objetivoDe(s)   // lo que no se puede, antes de empezar
  const t0 = Date.now()
  if (!args.includes('--sin-vite')) correr(process.execPath, [join(APP, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js'), 'build'])
  const antes = new Set(existsSync(DIST) ? readdirSync(DIST) : [])
  for (const s of sistemas) {
    console.log(`\n[compilar] ── ${s} ──`)
    if (!(args.includes('--sin-cerebro') && existsSync(join(APP, 'build', `cerebro-${s}`, 'VERSION.json')))) {
      correr(process.execPath, [join(APP, 'scripts', 'preparar-cerebro.mjs'), s])
    }
    await ponerNativos(s)
    const o = objetivoDe(s)
    const env = { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, ...o.nodeOptions].filter(Boolean).join(' ') }
    correr(process.execPath, [join(APP, 'scripts', 'empaquetar.mjs'), s, 'electron-builder.yml', ...o.args], env)
    if (o.zipPropio) await zipMac(o.arq, JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')).version)
  }
  // Lo que salió: solo instaladores (lo que firma esme-versiones.mjs), con su huella, el commit y el Python del cerebro.
  const version = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')).version
  const nuevos = readdirSync(DIST).filter((n) => statSync(join(DIST, n)).isFile() && /\.(AppImage|deb|exe|zip|dmg|blockmap)$/.test(n) && n.includes(version))
  const ficheros = []
  for (const n of nuevos.sort()) ficheros.push({ nombre: n, bytes: statSync(join(DIST, n)).size, sha256: await sha256(join(DIST, n)), nuevo: !antes.has(n) })
  let commit = null
  try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: APP, encoding: 'utf8' }).trim() } catch { /* sin git */ }
  const { PYTHON } = await import('./preparar-cerebro.mjs')
  writeFileSync(join(DIST, 'compilado.json'), `${JSON.stringify({ version, commit, sistemas, python: `${PYTHON.version}+${PYTHON.publicacion}`, anfitrion: `${process.platform}-${process.arch}`, compilado: new Date().toISOString(), ficheros }, null, 2)}\n`)
  console.table(ficheros.map((f) => ({ fichero: f.nombre, MB: (f.bytes / 1048576).toFixed(1), sha256: f.sha256.slice(0, 16) })))
  console.log(`[compilar] ${sistemas.join(', ')} en ${Math.round((Date.now() - t0) / 1000)} s. Detalle: ${join(DIST, 'compilado.json')}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((e) => { console.error(`[compilar] ${e instanceof Error ? e.message : String(e)}`); process.exit(1) })
}
