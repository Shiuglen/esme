#!/usr/bin/env node
// La firma de macOS y el cerebro (docs/FIRMA.md). electron-builder firma con @electron/osx-sign, que recorre el .app y
// pasa por `codesign` TODO fichero que su heurística ve binario. El cerebro viaja dentro (Contents/Resources/cerebro):
// un Python autónomo y sus paquetes, con miles de datos binarios (los de espeak-ng de Piper, modelos, ruedas) que no
// son código. Firmar datos con codesign los marca con atributos extendidos que una copia o un zip pierden, y entonces
// el sello del paquete deja de cuadrar. Y al revés: un Mach-O sin firmar (una .so, el python) tumba la notarización.
// Por eso `mac.signIgnore` (electron-builder.yml) aparta del cerebro todo lo que no es código, y esto comprueba, sobre
// un cerebro ya preparado, que la regla deja firmar exactamente los Mach-O: ni uno menos, ni un dato de más.
//
// Uso: node scripts/firma-mac.mjs build/cerebro-mac-arm64   (sale con 1 si la regla se equivoca en algún fichero)
import { createRequire } from 'node:module'
import { openSync, readSync, closeSync, readdirSync, lstatSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Dónde queda el cerebro dentro del paquete de macOS (extraResources → Contents/Resources/cerebro). */
export const DENTRO_DEL_PAQUETE = '/Applications/Esme.app/Contents/Resources/cerebro'

/** Si los primeros bytes son de un Mach-O: 32 o 64 bits en cualquier orden, o universal. «cafebabe» es también la
 *  cabecera de una clase de Java: un universal lleva pocas arquitecturas, y una clase lleva su versión (≥ 45) ahí. */
export function esMachO(cabeza) {
  if (!cabeza || cabeza.length < 8) return false
  const m = cabeza.readUInt32BE(0)
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(m)) return true
  if (m === 0xcafebabe || m === 0xcafebabf) return cabeza.readUInt32BE(4) > 0 && cabeza.readUInt32BE(4) < 30
  return false
}

/** La regla de electron-builder tal cual: cada patrón es una RegExp que se prueba contra la ruta entera del fichero. */
export const reglas = (signIgnore) => [].concat(signIgnore ?? []).map((p) => new RegExp(p))
export const ignorado = (ruta, rs) => rs.some((r) => r.test(ruta))

/** Lo que la regla hace mal: Mach-O que se quedarían sin firmar y datos binarios que pasarían por codesign. */
export function revisar(ficheros, signIgnore) {
  const rs = reglas(signIgnore)
  const sinFirmar = [], datosFirmados = []
  for (const f of ficheros) {
    const ruta = `${DENTRO_DEL_PAQUETE}/${f.relativa}`
    const fuera = ignorado(ruta, rs)
    if (f.macho && fuera) sinFirmar.push(f.relativa)
    if (!f.macho && f.binario && !fuera) datosFirmados.push(f.relativa)
  }
  return { sinFirmar, datosFirmados }
}

function cabeza(ruta) {
  const fd = openSync(ruta, 'r')
  try { const b = Buffer.alloc(8); const n = readSync(fd, b, 0, 8, 0); return b.subarray(0, n) } finally { closeSync(fd) }
}

/** Recorre un cerebro preparado y clasifica cada fichero como lo vería osx-sign (su misma heurística de binario). */
export async function clasificar(carpeta) {
  const req = createRequire(createRequire(import.meta.url).resolve('@electron/osx-sign'))
  const { isBinaryFile } = req('isbinaryfile')
  const salida = []
  const andar = async (dir) => {
    for (const nombre of readdirSync(dir)) {
      const ruta = join(dir, nombre)
      const st = lstatSync(ruta)
      if (st.isSymbolicLink()) continue   // osx-sign sigue el enlace con stat, pero el destino ya se recorre por su sitio
      if (st.isDirectory()) { await andar(ruta); continue }
      if (!st.isFile()) continue
      const relativa = relative(carpeta, ruta).split(sep).join('/')
      const macho = esMachO(cabeza(ruta))
      salida.push({ relativa, macho, binario: macho || await isBinaryFile(ruta) })
    }
  }
  await andar(carpeta)
  return salida
}

async function principal() {
  const carpeta = process.argv[2]
  if (!carpeta) { console.error('Uso: node scripts/firma-mac.mjs <carpeta del cerebro de macOS>'); process.exit(2) }
  const APP = resolve(fileURLToPath(new URL('..', import.meta.url)))
  const { getConfig } = createRequire(import.meta.url)('app-builder-lib/out/util/config/config')
  const config = await getConfig(APP, join(APP, process.argv[3] ?? 'electron-builder.yml'), null)
  const ficheros = await clasificar(resolve(carpeta))
  const { sinFirmar, datosFirmados } = revisar(ficheros, config.mac?.signIgnore)
  const machos = ficheros.filter((f) => f.macho).length
  const datos = ficheros.filter((f) => !f.macho && f.binario).length
  console.log(`[firma-mac] ${ficheros.length} ficheros: ${machos} Mach-O que se firman y ${datos} datos binarios que no pasan por codesign.`)
  for (const f of sinFirmar.slice(0, 20)) console.error(`  Mach-O que se quedaría SIN firmar: ${f}`)
  for (const f of datosFirmados.slice(0, 20)) console.error(`  dato que pasaría por codesign: ${f}`)
  if (sinFirmar.length || datosFirmados.length) {
    console.error(`[firma-mac] la regla mac.signIgnore se equivoca en ${sinFirmar.length + datosFirmados.length} ficheros.`)
    process.exit(1)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal()
