// La política de una organización desde la línea de órdenes (src/main/empresa/): lo que usa su administrador para
// hacer su llave, firmar las reglas y comprobar un fichero antes de repartirlo. Esme no guarda ni ve la llave privada:
// solo la pública viaja dentro de cada política firmada.
//
//   npx esbuild scripts/politica-empresa.ts --bundle --platform=node --format=esm --outfile=/tmp/politica-empresa.mjs
//   node /tmp/politica-empresa.mjs llaves <carpeta>                          (organizacion.pem y organizacion.pub.pem)
//   node /tmp/politica-empresa.mjs firmar <reglas.json> <carpeta-llaves> <salida.json>
//   node /tmp/politica-empresa.mjs comprobar <firmada.json>                  (huella, versión y las reglas en frases)
//
// La firmada se carga en Esme (window.daimon.empresa.cargarPolitica) o se deja, para todo el ordenador, en
// /etc/esme/politica.json, %ProgramData%\Esme\politica.json o /Library/Application Support/Esme/politica.json.
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { firmarPolitica, huellaDe, verificarPolitica } from '../src/main/empresa/firma'
import { resumen } from '../src/main/empresa/politica'

const [orden, ...args] = process.argv.slice(2)
const fallar = (m: string): never => { console.error(m); process.exit(1) }

if (orden === 'llaves') {
  const dir = args[0] ?? fallar('Di en qué carpeta dejar las llaves.')
  const priv = join(dir, 'organizacion.pem'), pub = join(dir, 'organizacion.pub.pem')
  if (existsSync(priv)) fallar(`Ya hay una llave en ${priv}: no se pisa.`)
  const k = generateKeyPairSync('ed25519')
  mkdirSync(dir, { recursive: true })
  writeFileSync(priv, k.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
  const pem = k.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  writeFileSync(pub, pem, { flag: 'wx' })
  console.log(`Llaves en ${dir}. Guarda organizacion.pem fuera de cualquier repositorio. Huella: ${huellaDe(pem)}`)
} else if (orden === 'firmar') {
  const [reglas, dir, salida] = args
  if (!reglas || !dir || !salida) fallar('Uso: firmar <reglas.json> <carpeta-llaves> <salida.json>')
  const texto = firmarPolitica(JSON.parse(readFileSync(reglas, 'utf8')), readFileSync(join(dir, 'organizacion.pem'), 'utf8'), readFileSync(join(dir, 'organizacion.pub.pem'), 'utf8'))
  writeFileSync(salida, texto + '\n')
  console.log(`Firmada en ${salida}.`)
} else if (orden === 'comprobar') {
  const v = verificarPolitica(readFileSync(args[0] ?? fallar('Di qué fichero comprobar.'), 'utf8'), null)
  if (!v.ok) fallar(v.motivo)
  console.log(`${v.anclaje.nombre} · versión ${v.anclaje.version} · huella ${v.anclaje.huella}`)
  for (const l of resumen(v.politica)) console.log(`- ${l}`)
} else {
  fallar('Órdenes: llaves <carpeta> · firmar <reglas.json> <carpeta-llaves> <salida.json> · comprobar <firmada.json>')
}
