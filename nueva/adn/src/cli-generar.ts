import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CARPETA_GENERADO, validarAdn } from './cargar.js'
import { fichasDelFragmento } from './productos.js'
import { productos } from './todos.js'

const { adn, huella, archivos } = productos()
const problemas = validarAdn(adn)
const fichas = fichasDelFragmento(adn)
if (fichas > adn.limite_fichas) problemas.push(`El fragmento pesa ${fichas} fichas y el tope es ${adn.limite_fichas}`)
if (problemas.length > 0) {
  console.error('adn.json no es válido:\n- ' + problemas.join('\n- '))
  process.exit(1)
}
mkdirSync(CARPETA_GENERADO, { recursive: true })
for (const [nombre, contenido] of Object.entries(archivos)) writeFileSync(join(CARPETA_GENERADO, nombre), contenido)
console.log(`Generado en generado/ (huella ${huella}): ${Object.keys(archivos).join(', ')}`)
console.log(`Fragmento: ${fichas} fichas de ${adn.limite_fichas} (o200k_base: contador real, pero no el de Claude)`)
