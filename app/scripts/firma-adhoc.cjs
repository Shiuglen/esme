// macOS desde Linux: la firma ad hoc que en un Mac pone `codesign` (docs/FIRMA.md). electron-builder no firma fuera de
// un Mac («skipped macOS application code signing»), y una app de Electron sin firmar, o con el sello roto, en Apple
// Silicon ni abre: «Esme está dañada». Electron trae sus binarios firmados, pero electron-builder cambia el Info.plist y
// el nombre del ejecutable, y el sello del paquete deja de cuadrar. Esto firma el .app entero, ad hoc, con rcodesign
// (https://github.com/indygreg/apple-platform-rs, código abierto, compilado de crates.io), y lo comprueba con
// scripts/sello-mac.mjs.
//
// Lo engancha scripts/compilar-todo.mjs como `afterPack` (después de empaquetar y antes de hacer el zip), solo para
// macOS y solo fuera de un Mac. En un Mac, o con Developer ID, firma electron-builder como siempre.
// rcodesign: la variable RCODESIGN, o build/herramientas/rcodesign/bin/rcodesign, o el del PATH.
const { execFileSync } = require('node:child_process')
const { existsSync } = require('node:fs')
const { join, resolve } = require('node:path')

function rcodesign() {
  const candidatos = [process.env.RCODESIGN, resolve(__dirname, '..', 'build', 'herramientas', 'rcodesign', 'bin', 'rcodesign')].filter(Boolean)
  return candidatos.find((c) => existsSync(c)) ?? 'rcodesign'
}

exports.default = async function firmaAdHoc(context) {
  if (context.electronPlatformName !== 'darwin' || process.platform === 'darwin') return
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  if (!existsSync(app)) throw new Error(`[firma ad hoc] no encuentro ${app}`)
  const bin = rcodesign()
  console.log(`  • firma ad hoc con rcodesign  app=${app}`)
  // Sin llave = ad hoc. Sin «runtime» (hardened runtime): es lo que hace `codesign -s -`, y con él macOS exigiría que
  // las bibliotecas del cerebro estuvieran firmadas por el mismo equipo, que ad hoc no existe.
  execFileSync(bin, ['sign', app], { stdio: ['ignore', 'ignore', 'inherit'] })
  // Que el sello cuadra de verdad, con cuentas propias (scripts/sello-mac.mjs): «rcodesign verify» no vale para lo ad hoc.
  const { comprobar } = await import('./sello-mac.mjs')
  const r = comprobar(app)
  for (const f of r.fallos.slice(0, 20)) console.error(`  ✗ ${f}`)
  if (r.fallos.length) throw new Error(`[firma ad hoc] el sello no cuadra en ${r.fallos.length} sitios`)
  console.log(`  • sello comprobado  machO=${r.machos} ficheros=${r.listados}`)
}
