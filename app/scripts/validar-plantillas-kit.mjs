// Pasa las plantillas de casa de la app por el validador DEL KIT (core/paquetes/manifiesto.ts → leePaquete), sin copiar
// sus reglas: así la app y el kit no pueden decir cosas distintas sin que se note.
// Uso: node scripts/validar-plantillas-kit.mjs <carpeta del kit con core/ y tienda/>
//   (por ejemplo, la rama claude/paquetes-oficio sacada con: git -C ../esme-platform archive <rama> core tienda | tar -x -C /tmp/kit)
import { build } from 'esbuild'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const kit = resolve(process.argv[2] ?? '')
if (!process.argv[2] || !existsSync(join(kit, 'core/paquetes/manifiesto.ts'))) {
  console.error('Dime la carpeta del kit (la que tiene core/paquetes/manifiesto.ts).'); process.exit(2)
}
const app = resolve(import.meta.dirname, '..')
const dir = mkdtempSync(join(tmpdir(), 'esme-arnes-'))
const entrada = join(dir, 'entrada.ts')
writeFileSync(entrada, `
import { leePaquete } from ${JSON.stringify(join(kit, 'core/paquetes/manifiesto.ts'))}
import { PLANTILLAS_CASA, manifiestoDe } from ${JSON.stringify(join(app, 'src/renderer/v1/plantillas-casa.ts'))}
let mal = 0
for (const p of PLANTILLAS_CASA) {
  const r = leePaquete(manifiestoDe(p))
  console.log((r.ok ? 'VALE    ' : 'NO VALE ') + p.id + (r.ok ? '' : '\\n   ' + r.errores.join('\\n   ')) + (r.avisos?.length ? '\\n   avisos: ' + r.avisos.join(' | ') : ''))
  if (!r.ok) mal++
}
process.exitCode = mal ? 1 : 0
`)
try {
  const r = await build({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error', nodePaths: [join(app, 'node_modules')] })
  await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'))
} finally { rmSync(dir, { recursive: true, force: true }) }
