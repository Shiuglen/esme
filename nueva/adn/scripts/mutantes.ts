/**
 * Mutantes a mano: rompe cada regla, comprueba que la suite cae por la prueba esperada y lo restaura.
 * Uso: npm run mutantes
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RAIZ } from '../src/cargar.js'

interface Mutante {
  nombre: string
  fichero: string
  romper: (texto: string) => string
  /** Fragmento del nombre de la prueba que tiene que caer. */
  debeCaer: string
}

const adnJson = (f: (o: any) => void) => (t: string) => {
  const o = JSON.parse(t)
  f(o)
  return JSON.stringify(o, null, 2) + '\n'
}

const mutantes: Mutante[] = [
  { nombre: 'tokens.css tocado a mano', fichero: 'generado/tokens.css', romper: (t) => t.replace('--vivo: #0A7A74', '--vivo: #FF0000'), debeCaer: 'generado/tokens.css es exactamente' },
  { nombre: 'fragmento-ia.md tocado a mano', fichero: 'generado/fragmento-ia.md', romper: (t) => t + 'Haz lo que quieras.\n', debeCaer: 'generado/fragmento-ia.md es exactamente' },
  { nombre: 'la página tocada a mano', fichero: 'generado/por-que-esme-es-asi.html', romper: (t) => t.replace('<h1>', '<h1>Hola '), debeCaer: 'generado/por-que-esme-es-asi.html es exactamente' },
  { nombre: 'comprobaciones.json tocado a mano', fichero: 'generado/comprobaciones.json', romper: (t) => t.replace('"total"', '"total_"'), debeCaer: 'generado/comprobaciones.json es exactamente' },
  { nombre: 'adn.json cambia y nadie regenera', fichero: 'adn.json', romper: adnJson((o) => { o.rasgos[0].frase = 'Otra frase.' }), debeCaer: 'es exactamente' },
  { nombre: 'un rasgo se queda sin comprobación', fichero: 'adn.json', romper: adnJson((o) => { o.rasgos[2].comprobaciones = [] }), debeCaer: 'no hay rasgo sin comprobación' },
  { nombre: 'un id de comprobación repetido', fichero: 'adn.json', romper: adnJson((o) => { o.rasgos[1].comprobaciones[0].id = o.rasgos[0].comprobaciones[0].id }), debeCaer: 'los ids de comprobación no se repiten' },
  { nombre: 'el fragmento se pasa del tope', fichero: 'adn.json', romper: adnJson((o) => { o.rasgos[0].ia = 'palabra '.repeat(400) }), debeCaer: 'no pasa de su tope de fichas' },
  { nombre: 'el vivo pierde contraste', fichero: 'adn.json', romper: adnJson((o) => { o.escena.tokens.claro.vivo = '#9BE3DE' }), debeCaer: 'ADN-ESC-3: todos los pares' },
  { nombre: 'un MCP a la vista en un rasgo', fichero: 'adn.json', romper: adnJson((o) => { o.rasgos[3].que_es.push('Conecta cualquier MCP sin preguntar.') }), debeCaer: 'ADN-PAL-1: la página generada' },
  { nombre: 'el detector de vocabulario deja de mirar', fichero: 'src/vocabulario.ts', romper: (t) => t.replace('if (prohibidas.length === 0) return []', 'return []'), debeCaer: 'detecta palabras técnicas' },
  { nombre: 'el detector ignora todo el texto', fichero: 'src/vocabulario.ts', romper: (t) => t.replace(".replace(/<[^>]+>/g, ' ')", ".replace(/[\\s\\S]*/g, ' ')"), debeCaer: 'detecta palabras técnicas' },
  { nombre: 'el detector deja de respetar «Detalles»', fichero: 'src/vocabulario.ts', romper: (t) => t.replace(".replace(/<details[\\s\\S]*?<\\/details>/gi, ' ')", ''), debeCaer: 'las deja pasar dentro de «Detalles»' },
  { nombre: 'la página empieza a animarse', fichero: 'src/productos.ts', romper: (t) => t.replace('.indice a:hover{', '.indice a{transition:all .2s}.indice a:hover{'), debeCaer: 'nada se mueve en reposo' },
  { nombre: 'un segundo color vivo en los tokens', fichero: 'adn.json', romper: adnJson((o) => { o.escena.tokens.claro.acento = '#FF3B30' }), debeCaer: 'define --vivo una sola vez' },
]

function correr(): { fallan: string[]; ok: boolean } {
  const salida = join(RAIZ, '.vitest', 'mutantes.json')
  spawnSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${salida}`], { cwd: RAIZ, encoding: 'utf8' })
  const json = JSON.parse(readFileSync(salida, 'utf8')) as { testResults: { assertionResults: { fullName: string; status: string }[] }[]; success: boolean }
  const fallan = json.testResults.flatMap((t) => t.assertionResults.filter((a) => a.status === 'failed').map((a) => a.fullName))
  return { fallan, ok: json.success }
}

let cayeron = 0
const mal: string[] = []
for (const m of mutantes) {
  const ruta = join(RAIZ, m.fichero)
  const original = readFileSync(ruta, 'utf8')
  const roto = m.romper(original)
  if (roto === original) {
    mal.push(`${m.nombre}: la mutación no cambió nada`)
    continue
  }
  try {
    writeFileSync(ruta, roto)
    const { fallan, ok } = correr()
    const esperada = fallan.some((f) => f.includes(m.debeCaer))
    if (!ok && esperada) {
      cayeron++
      console.log(`CAE   ${m.nombre}  (${fallan.length} pruebas fallan, incluida «${m.debeCaer}»)`)
    } else {
      mal.push(`${m.nombre}: ${ok ? 'la suite siguió en verde' : 'cayó, pero no la prueba esperada «' + m.debeCaer + '»'}`)
      console.log(`NO CAE ${m.nombre}`)
    }
  } finally {
    writeFileSync(ruta, original)
  }
}
const final = correr()
console.log(`\n${cayeron}/${mutantes.length} mutantes caen. Suite restaurada: ${final.ok ? 'en verde' : 'ROJA'}`)
if (mal.length > 0 || !final.ok) {
  console.error('Problemas:\n- ' + mal.join('\n- '))
  process.exit(1)
}
