#!/usr/bin/env node
// Prepara el cerebro que viaja dentro de una versión de Esme (docs/superpowers/specs/2026-10-18-versiones.md):
//   build/cerebro-<sistema>/python    un Python 3.13 autónomo (python-build-standalone), fijado y comprobado con su SHA-256
//   build/cerebro-<sistema>/paquetes  los paquetes del cerebro para ESE sistema (uv --python-platform) + el código de daimon
// Se puede preparar el de Windows o macOS desde Linux. Uso: node scripts/preparar-cerebro.mjs [linux-x64|win-x64|mac-arm64|mac-x64]
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const RAIZ = resolve(APP, '..')
const PY = '3.13'
const SISTEMAS = {
  'linux-x64': 'x86_64-unknown-linux-gnu', 'win-x64': 'x86_64-pc-windows-msvc',
  'mac-arm64': 'aarch64-apple-darwin', 'mac-x64': 'x86_64-apple-darwin',
}
// El Python de cada versión de Esme, FIJADO: la misma Esme lleva siempre el mismo Python, y la huella viaja en el repo
// (no se fía de un SHA256SUMS bajado del mismo sitio que el fichero). Se baja de la descarga directa de GitHub, sin su
// API: así compila igual en Actions, en tu PC o en una máquina sin token. Para subirlo: la publicación nueva de
// https://github.com/astral-sh/python-build-standalone/releases y las cuatro huellas de su SHA256SUMS.
export const PYTHON = {
  publicacion: '20261110',
  version: '3.13.18',
  sha256: {
    'x86_64-unknown-linux-gnu': 'f2d2199eb25880e07863b391cf7124e7ffa1338b0d65600dfcec117c4223a7fb',
    'x86_64-pc-windows-msvc': '2e0fed09d48989f64c9305da9ff2d37a41c0d13ab2aa6283405b2b620dfbf805',
    'aarch64-apple-darwin': '7a2384641584ab9984221fcb0fc9265df465922af71be71410529e2a9c3f0540',
    'x86_64-apple-darwin': 'd27d59a722db9f69926eb6d9564071247221f45a04da920ea7f3001c97e32f9b',
  },
}
/** El fichero de python-build-standalone para un sistema, y de dónde se baja. */
export function pythonDe(triple, py = PYTHON) {
  if (!py.version.startsWith(`${PY}.`)) throw new Error(`El Python fijado (${py.version}) no es ${PY}.`)
  const nombre = `cpython-${py.version}+${py.publicacion}-${triple}-install_only_stripped.tar.gz`
  const sha256 = py.sha256[triple]
  if (!/^[0-9a-f]{64}$/.test(sha256 ?? '')) throw new Error(`No hay huella fijada del Python para ${triple}.`)
  return { nombre, sha256, url: `https://github.com/astral-sh/python-build-standalone/releases/download/${py.publicacion}/${encodeURIComponent(nombre)}` }
}
const actual = `${{ linux: 'linux', win32: 'win', darwin: 'mac' }[process.platform]}-${process.arch}`

async function bajar(url, fichero) {
  if (existsSync(fichero)) return
  const r = await fetch(url, { headers: { 'user-agent': 'esme-build' } })
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  writeFileSync(fichero, Buffer.from(await r.arrayBuffer()))
}

async function principal() {
  const sistema = process.argv[2] ?? actual
  const triple = SISTEMAS[sistema]
  if (!triple) { console.error(`Sistema desconocido: ${sistema}. Usa uno de: ${Object.keys(SISTEMAS).join(', ')}`); process.exit(1) }

  const uv = process.env.UV ?? (existsSync(join(homedir(), '.local/bin/uv')) ? join(homedir(), '.local/bin/uv') : 'uv')
  const destino = join(APP, 'build', `cerebro-${sistema}`)
  const cache = join(APP, 'build', 'cache')
  mkdirSync(cache, { recursive: true })

  // 1) el Python autónomo fijado para este sistema, con su huella comprobada contra la del repo
  const py = pythonDe(triple)
  console.log(`[cerebro] ${sistema}: Python ${PYTHON.version} (${PYTHON.publicacion})…`)
  const tgz = join(cache, py.nombre)
  await bajar(py.url, tgz)
  const real = createHash('sha256').update(readFileSync(tgz)).digest('hex')
  if (real !== py.sha256) { rmSync(tgz, { force: true }); throw new Error(`La huella de ${py.nombre} no coincide: descarga corrupta o alterada.`) }
  console.log(`[cerebro] ${py.nombre} ✓ sha256 ${real.slice(0, 16)}…`)

  rmSync(destino, { recursive: true, force: true })
  mkdirSync(destino, { recursive: true })
  execFileSync('tar', ['-xzf', tgz, '-C', destino], { stdio: 'inherit' })   // deja destino/python

  // 2) los paquetes del cerebro para ESE sistema (solo ruedas ya compiladas: nada se compila en la máquina del usuario)
  console.log('[cerebro] instalando paquetes…')
  const paquetes = join(destino, 'paquetes')
  execFileSync(uv, ['pip', 'install', '--quiet', '--target', paquetes, '--python-version', PY, '--python-platform', triple,
    '--only-binary', ':all:', '-r', join(RAIZ, 'cerebro-requisitos.txt')], { stdio: 'inherit' })

  // 3) el código del cerebro, sin cachés ni bancos de pruebas
  cpSync(join(RAIZ, 'daimon'), join(paquetes, 'daimon'), { recursive: true, filter: (p) => !/__pycache__|[\\/]bench([\\/]|$)/.test(p) })
  writeFileSync(join(destino, 'VERSION.json'), JSON.stringify({ sistema, triple, python: py.nombre, publicado: PYTHON.publicacion, preparado: new Date().toISOString() }, null, 2))
  console.log(`[cerebro] listo en ${destino}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal()
