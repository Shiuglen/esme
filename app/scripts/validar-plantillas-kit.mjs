// Pasa las plantillas de casa de la app por el validador DEL KIT (core/paquetes/manifiesto.ts → leePaquete), sin copiar
// sus reglas: así la app y el kit no pueden decir cosas distintas sin que se note.
// Mira también que un lienzo exportado por la app valga como lienzo de partida (core/paquetes/lienzo.ts → problemasDelLienzo).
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
import { problemasDelLienzo } from ${JSON.stringify(join(kit, 'core/paquetes/lienzo.ts'))}
import { PLANTILLAS_CASA, manifiestoDe } from ${JSON.stringify(join(app, 'src/renderer/v1/plantillas-casa.ts'))}
import { PLANTILLAS_APARCADAS } from ${JSON.stringify(join(app, 'src/renderer/v1/plantillas-aparcadas.ts'))}
import { aCanvas } from ${JSON.stringify(join(app, 'src/renderer/v1/lienzo/json-canvas.ts'))}
import { LIENZO_EJEMPLO } from ${JSON.stringify(join(app, 'src/renderer/v1/lienzo/ejemplo.ts'))}
import { LIENZO_VACIO } from ${JSON.stringify(join(app, 'src/renderer/v1/lienzo/modelo.ts'))}
import { hacerlaMia, exportarPlantilla } from ${JSON.stringify(join(app, 'src/renderer/v1/taller-plantilla.ts'))}
let mal = 0
// la de serie y las aparcadas (9-nov): las aparcadas son el punto de partida de las oficiales de la Tienda
for (const p of [...PLANTILLAS_CASA, ...PLANTILLAS_APARCADAS]) {
  const r = leePaquete(manifiestoDe(p))
  console.log((r.ok ? 'VALE    ' : 'NO VALE ') + p.id + (r.ok ? '' : '\\n   ' + r.errores.join('\\n   ')) + (r.avisos?.length ? '\\n   avisos: ' + r.avisos.join(' | ') : ''))
  if (!r.ok) mal++
}
// «Publicar»: una plantilla hecha mía (con una capa) y exportada como paquete tiene que pasar el validador del kit
{
  const despacho = PLANTILLAS_APARCADAS.find((p) => p.id === 'esme.casa.despacho')
  const mia = hacerlaMia(despacho, { caracter: { densidad: 'compacta', personaje: 'luz' }, oficio: { ordenes: ['burofax'] } }, 'ana')
  const exp = exportarPlantilla(mia, {}, () => [])
  if (!exp.ok) { console.log('NO VALE paquete: exportar la hecha mía\\n   ' + exp.problemas.join('\\n   ')); mal++ }
  else {
    const r = leePaquete(exp.plantilla)
    console.log((r.ok ? 'VALE    ' : 'NO VALE ') + 'paquete: la hecha mía, exportada (' + exp.plantilla.id + ')' + (r.ok ? '' : '\\n   ' + r.errores.join('\\n   ')))
    if (!r.ok) mal++
  }
}
// un lienzo que exporta la app tiene que valer tal cual como lienzo de partida (las rutas de sus ficheros, como si estuvieran)
const espacial = { ...LIENZO_EJEMPLO, piezas: LIENZO_EJEMPLO.piezas.map((p, i) => (i === 1 ? { ...p, z: 120, profundidad: 8 } : p)) }
// un lienzo con un flujo ya lanzado (y una entrega): exportado COMO PLANTILLA, no debe llevar esme:tarea ni esme:entregada
const lanzado = { ...LIENZO_EJEMPLO, conexiones: LIENZO_EJEMPLO.conexiones.map((c) => (c.tipo === 'flujo' ? { ...c, tareaId: 't123', entregada: 't123' } : c)) }
for (const [nombre, l, modo] of [['el lienzo de ejemplo', LIENZO_EJEMPLO, 'completo'], ['el de ejemplo con z y profundidad', espacial, 'completo'],
    ['un lienzo en blanco', LIENZO_VACIO, 'completo'], ['un flujo lanzado, exportado como plantilla', lanzado, 'plantilla']]) {
  const p = problemasDelLienzo(JSON.stringify(aCanvas(l, modo)), () => true)
  console.log((p.length ? 'NO VALE ' : 'VALE    ') + 'lienzo: ' + nombre + (p.length ? '\\n   ' + p.join('\\n   ') : ''))
  if (p.length) mal++
}
process.exitCode = mal ? 1 : 0
`)
try {
  const r = await build({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error', nodePaths: [join(app, 'node_modules')] })
  await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'))
} finally { rmSync(dir, { recursive: true, force: true }) }
