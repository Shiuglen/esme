// El banco de la escalera (docs/resultados/2026-11-12-escalera.md). Seis tareas pequeñas cuyas pruebas fallan, cada una
// hecha dos veces con el Claude Code oficial y la sesión de tu suscripción, como las lanza el Taller (mochila justa):
//   - «escalera»: Haiku primero; si el recibo dice «falla», sigue Sonnet en la MISMA conversación y la misma carpeta, y
//     luego Opus. Las mismas reglas que el Taller (recibo.ts, escalera.ts), importadas, no copiadas.
//   - «opus»: Opus fijo, con el encargo tal cual (lo que hace hoy una tarea con el modelo del plan Max).
// Después de cada intento el banco corre la comprobación por su cuenta: es el juez independiente del recibo.
//
// Uso (en el PC donde está Claude Code con tu sesión):
//   npx esbuild scripts/banco-escalera.ts --bundle --platform=node --format=esm --outfile=/tmp/banco-escalera.mjs
//   node /tmp/banco-escalera.mjs <carpeta-del-banco> [tarea…]
// Deja <carpeta>/resultados.jsonl (una línea por intento, solo cifras y estados) y <carpeta>/flujos/ (lo que dijo Claude
// Code, para volver a leerlo con el recibo). No toca nada fuera de <carpeta>.
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MOCHILA_JUSTA, traducirLinea } from '../src/main/motores/claude-cli'
import { CIERRE_COMPROBAR, pedidoDeSubida, peldanosDe, trasElRecibo } from '../src/main/taller/escalera'
import { pasoComprobacion, reciboDe, SIN_COMPROBAR, type Comprobacion, type Recibo } from '../src/main/taller/recibo'

type Tarea = { ficheros: Record<string, string>; arregla: string; juez: string[] }
const PKG = (n: string) => JSON.stringify({ name: n, private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2)
const PIDE = (f: string) => `Las pruebas de este proyecto fallan: arregla \`${f}\` para que pasen todas, sin tocar las pruebas.`

const TAREAS: Record<string, Tarea> = {
  duracion: { arregla: 'duracion.mjs', juez: ['node', '--test'], ficheros: {
    'package.json': PKG('duracion'),
    'duracion.mjs': `// Convierte «1h30m», «45s» o «2h5m10s» en segundos.
export function duracion(texto) {
  const m = /^(?:(\\d+)h)?(?:(\\d+)m)?$/.exec(texto.trim())
  if (!m) throw new Error(\`Duración no válida: \${texto}\`)
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 100
}
`,
    'duracion.test.mjs': `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { duracion } from './duracion.mjs'
test('horas y minutos', () => assert.equal(duracion('1h30m'), 5400))
test('solo segundos', () => assert.equal(duracion('45s'), 45))
test('todo junto', () => assert.equal(duracion('2h5m10s'), 7510))
test('con espacios alrededor', () => assert.equal(duracion(' 2h '), 7200))
test('vacío no es una duración', () => assert.throws(() => duracion('')))
test('basura tampoco', () => assert.throws(() => duracion('2x')))
` } },
  paginar: { arregla: 'paginar.mjs', juez: ['node', '--test'], ficheros: {
    'package.json': PKG('paginar'),
    'paginar.mjs': `// La página \`pagina\` (empieza en 1) de \`items\`, de \`tam\` en \`tam\`, y cuántas páginas hay.
export function paginar(items, pagina, tam) {
  const total = Math.floor(items.length / tam)
  const inicio = pagina * tam
  return { items: items.slice(inicio, inicio + tam), pagina, total }
}
`,
    'paginar.test.mjs': `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paginar } from './paginar.mjs'
const diez = Array.from({ length: 10 }, (_, i) => i)
test('cuenta la última página aunque no esté llena', () => assert.equal(paginar(diez, 1, 3).total, 4))
test('la primera página es la 1', () => assert.deepEqual(paginar(diez, 1, 3).items, [0, 1, 2]))
test('la última trae lo que queda', () => assert.deepEqual(paginar(diez, 4, 3).items, [9]))
test('más allá del final, nada', () => assert.deepEqual(paginar(diez, 5, 3).items, []))
test('sin elementos no hay páginas', () => assert.deepEqual(paginar([], 1, 3), { items: [], pagina: 1, total: 0 }))
test('la página 0 no existe', () => assert.throws(() => paginar(diez, 0, 3), RangeError))
test('un tamaño de 0 no vale', () => assert.throws(() => paginar(diez, 1, 0), RangeError))
` } },
  slug: { arregla: 'slug.mjs', juez: ['node', '--test'], ficheros: {
    'package.json': PKG('slug'),
    'slug.mjs': `// El trozo de URL de un título: minúsculas, sin tildes y con guiones.
export function slug(texto) {
  return texto.toLowerCase().replace(/ /g, '-')
}
`,
    'slug.test.mjs': `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { slug } from './slug.mjs'
test('quita tildes, eñes y signos', () => assert.equal(slug('¡Hola, Señor Pérez!'), 'hola-senor-perez'))
test('junta los espacios seguidos', () => assert.equal(slug('  Muchos   espacios  '), 'muchos-espacios'))
test('deja los números', () => assert.equal(slug('Año 2026: ñandú'), 'ano-2026-nandu'))
test('lo que ya es un slug no cambia', () => assert.equal(slug('ya-esta-bien'), 'ya-esta-bien'))
test('solo signos da vacío', () => assert.equal(slug('***'), ''))
test('la diéresis también', () => assert.equal(slug('Pingüino Ártico'), 'pinguino-artico'))
` } },
  intervalos: { arregla: 'intervalos.mjs', juez: ['node', '--test'], ficheros: {
    'package.json': PKG('intervalos'),
    'intervalos.mjs': `// Une los intervalos [inicio, fin] que se solapan o se tocan.
export function unir(intervalos) {
  const out = []
  for (const [a, b] of intervalos) {
    const u = out[out.length - 1]
    if (u && a < u[1]) u[1] = b
    else out.push([a, b])
  }
  return out
}
`,
    'intervalos.test.mjs': `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unir } from './intervalos.mjs'
test('desordenados', () => assert.deepEqual(unir([[5, 7], [1, 3], [2, 4]]), [[1, 4], [5, 7]]))
test('los que se tocan se unen', () => assert.deepEqual(unir([[1, 3], [3, 5]]), [[1, 5]]))
test('uno dentro de otro', () => assert.deepEqual(unir([[1, 10], [2, 3]]), [[1, 10]]))
test('vacío', () => assert.deepEqual(unir([]), []))
test('no cambia lo que recibe', () => { const e = [[3, 4], [1, 2]]; unir(e); assert.deepEqual(e, [[3, 4], [1, 2]]) })
test('separados se quedan como están', () => assert.deepEqual(unir([[1, 2], [4, 5]]), [[1, 2], [4, 5]]))
` } },
  cache: { arregla: 'cache.mjs', juez: ['node', '--test'], ficheros: {
    'package.json': PKG('cache'),
    'cache.mjs': `// Una caché con capacidad (se va la usada hace más tiempo) y caducidad. \`ahora\` se inyecta para poder probarla.
export class Cache {
  constructor(capacidad, ttlMs, ahora = Date.now) { this.capacidad = capacidad; this.ttl = ttlMs; this.ahora = ahora; this.datos = new Map() }
  get(clave) { return this.datos.get(clave)?.valor }
  set(clave, valor) {
    if (this.datos.size >= this.capacidad) { const ultima = [...this.datos.keys()].pop(); this.datos.delete(ultima) }
    this.datos.set(clave, { valor, hasta: this.ahora() + this.ttl })
  }
  get size() { return this.datos.size }
}
`,
    'cache.test.mjs': `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Cache } from './cache.mjs'
const reloj = () => { let t = 0; const f = () => t; f.ir = (x) => { t = x }; return f }
test('se va la usada hace más tiempo', () => {
  const c = new Cache(2, 1000, reloj()); c.set('a', 1); c.set('b', 2); c.get('a'); c.set('c', 3)
  assert.equal(c.get('b'), undefined); assert.equal(c.get('a'), 1); assert.equal(c.get('c'), 3)
})
test('volver a poner una clave no echa a otra y la refresca', () => {
  const c = new Cache(2, 1000, reloj()); c.set('a', 1); c.set('b', 2); c.set('a', 9)
  assert.equal(c.size, 2); assert.equal(c.get('a'), 9); c.set('c', 3); assert.equal(c.get('b'), undefined); assert.equal(c.get('a'), 9)
})
test('caduca justo al cumplir su tiempo', () => {
  const r = reloj(); const c = new Cache(2, 100, r); c.set('a', 1)
  r.ir(99); assert.equal(c.get('a'), 1); r.ir(100); assert.equal(c.get('a'), undefined)
})
test('lo caducado no ocupa sitio', () => {
  const r = reloj(); const c = new Cache(2, 100, r); c.set('a', 1); r.ir(50); c.set('b', 2); r.ir(120); c.set('c', 3)
  assert.equal(c.get('b'), 2); assert.equal(c.get('c'), 3); assert.equal(c.size, 2)
})
test('el tamaño solo cuenta lo vivo', () => {
  const r = reloj(); const c = new Cache(3, 100, r); c.set('a', 1); c.set('b', 2); r.ir(100); assert.equal(c.size, 0)
})
` } },
  evaluar: { arregla: 'evaluar.py', juez: ['python3', '-m', 'unittest', '-q'], ficheros: {
    Makefile: 'test:\n\tpython3 -m unittest -q\n',
    'evaluar.py': `def evaluar(texto: str) -> float:
    """Evalúa una expresión con números, + - * / y paréntesis. Lo que no es una expresión válida lanza ValueError."""
    fichas = texto.replace('(', ' ( ').replace(')', ' ) ').split()
    total, op = 0.0, '+'
    for f in fichas:
        if f in '+-*/':
            op = f
        elif f not in '()':
            n = float(f)
            total = {'+': total + n, '-': total - n, '*': total * n, '/': total / n}[op]
    return total
`,
    'test_evaluar.py': `import unittest
from evaluar import evaluar

class Evaluar(unittest.TestCase):
    def test_precedencia(self): self.assertEqual(evaluar('2 + 3 * 4'), 14)
    def test_parentesis(self): self.assertEqual(evaluar('(2 + 3) * 4'), 20)
    def test_sin_espacios(self): self.assertEqual(evaluar('2*(3+4)-5/5'), 13)
    def test_menos_delante(self): self.assertEqual(evaluar('-3 + 5'), 2)
    def test_menos_tras_operador(self): self.assertEqual(evaluar('2 * -3'), -6)
    def test_division_por_cero(self):
        with self.assertRaises(ValueError): evaluar('1 / 0')
    def test_incompleta(self):
        with self.assertRaises(ValueError): evaluar('2 +')
    def test_parentesis_sin_cerrar(self):
        with self.assertRaises(ValueError): evaluar('(1 + 2')
    def test_no_es_python(self):
        with self.assertRaises(ValueError): evaluar('__import__("os")')

if __name__ == '__main__': unittest.main()
` } },
  // Las difíciles: muchas reglas que se cruzan. Aquí es donde se espera que el ligero falle y la escalera suba.
  semver: { arregla: 'semver.mjs', juez: ['node', '--test'], ficheros: {
    'package.json': PKG('semver'),
    'semver.mjs': `// ¿La versión cumple el rango? Con las reglas de npm: ^, ~, x y *, comparadores, rangos con guion, ||, y las
// versiones previas (una previa solo cumple si el rango nombra una previa del mismo major.minor.patch).
const partes = (v) => v.split('.').map(Number)
export function satisface(version, rango) {
  const [a, b, c] = partes(version)
  if (rango.startsWith('^')) { const [x, y, z] = partes(rango.slice(1)); return a === x && (b > y || (b === y && c >= z)) }
  return version === rango
}
`,
    'semver.test.mjs': `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { satisface } from './semver.mjs'
const casos = [
  ['1.2.3', '1.2.3', true], ['1.2.4', '^1.2.3', true], ['2.0.0', '^1.2.3', false], ['1.2.2', '^1.2.3', false],
  ['0.2.5', '^0.2.3', true], ['0.3.0', '^0.2.3', false], ['0.0.3', '^0.0.3', true], ['0.0.4', '^0.0.3', false],
  ['1.2.9', '~1.2.3', true], ['1.3.0', '~1.2.3', false], ['1.2.0', '~1.2', true], ['1.9.0', '~1', true], ['2.0.0', '~1', false],
  ['1.5.0', '1.x', true], ['2.0.0', '1.x', false], ['1.2.7', '1.2.*', true], ['3.4.5', '*', true], ['0.0.1', '', true],
  ['1.5.0', '>=1.2.3 <2.0.0', true], ['2.0.0', '>=1.2.3 <2.0.0', false], ['1.0.0', '>1.0.0', false], ['1.0.0', '<=1.0.0', true],
  ['3.1.0', '1.x || >=3.0.0', true], ['2.5.0', '1.x || >=3.0.0', false],
  ['1.5.0', '1.2.3 - 2.3.4', true], ['2.3.4', '1.2.3 - 2.3.4', true], ['2.3.5', '1.2.3 - 2.3.4', false], ['2.3.9', '1.2.3 - 2.3', true], ['2.4.0', '1.2.3 - 2.3', false],
  ['1.2.3-beta.2', '^1.2.3-beta.1', true], ['1.2.4-beta.1', '^1.2.3-beta.1', false], ['1.3.0-rc.1', '^1.2.3', false],
  ['1.2.3-alpha', '>=1.2.3-alpha.1', false], ['1.2.3-beta.10', '>1.2.3-beta.2', true], ['1.2.3', '>1.2.3-beta.2', true],
]
for (const [v, r, s] of casos) test(\`\${v} en «\${r}»\`, () => assert.equal(satisface(v, r), s))
test('una versión mal escrita no cumple nada', () => assert.equal(satisface('1.2', '*'), false))
` } },
  ajustar: { arregla: 'ajustar.mjs', juez: ['node', '--test'], ficheros: {
    'package.json': PKG('ajustar'),
    'ajustar.mjs': `// Parte un texto en líneas de como mucho \`ancho\` columnas, por palabras. Un salto de línea del texto se respeta; los
// espacios seguidos cuentan como uno. Una palabra más larga que el ancho se parte. En la terminal, los caracteres anchos
// (chino, japonés, coreano, emojis) ocupan dos columnas y las tildes combinadas ninguna, y lo que se ve como un solo
// carácter nunca se parte.
export function ajustar(texto, ancho) {
  const out = []
  let linea = ''
  for (const p of texto.split(' ')) {
    if ((linea + ' ' + p).length > ancho) { out.push(linea); linea = p } else linea = linea ? linea + ' ' + p : p
  }
  if (linea) out.push(linea)
  return out
}
`,
    'ajustar.test.mjs': `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ajustar } from './ajustar.mjs'
test('por palabras', () => assert.deepEqual(ajustar('el perro de san roque no tiene rabo', 10), ['el perro', 'de san', 'roque no', 'tiene rabo']))
test('respeta los saltos y junta los espacios', () => assert.deepEqual(ajustar('hola   mundo\\nadiós', 20), ['hola mundo', 'adiós']))
test('sin espacios en los bordes', () => assert.deepEqual(ajustar('  hola  ', 10), ['hola']))
test('vacío', () => assert.deepEqual(ajustar('', 10), []))
test('parte la palabra larga', () => assert.deepEqual(ajustar('supercalifragilístico', 8), ['supercal', 'ifragilí', 'stico']))
test('lo ancho ocupa dos', () => assert.deepEqual(ajustar('漢字 かな', 4), ['漢字', 'かな']))
test('una palabra ancha se parte por columnas', () => assert.deepEqual(ajustar('漢字かな', 5), ['漢字', 'かな']))
test('una tilde combinada no ocupa ni se separa', () => assert.deepEqual(ajustar('cafe\\u0301 cafe\\u0301', 5), ['cafe\\u0301', 'cafe\\u0301']))
test('un emoji compuesto es uno y ocupa dos', () => assert.deepEqual(ajustar('👨‍👩‍👧👨‍👩‍👧', 3), ['👨‍👩‍👧', '👨‍👩‍👧']))
test('mezclado', () => assert.deepEqual(ajustar('hola 漢字 👍 fin', 7), ['hola', '漢字 👍', 'fin']))
` } },
}

const MODELOS = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [
  { id: 'default', nombre: 'El de tu plan' }, { id: 'opus', nombre: 'Opus' }, { id: 'sonnet', nombre: 'Sonnet' }, { id: 'haiku', nombre: 'Haiku' }] }
const PELDANOS = peldanosDe(MODELOS)
const PLAZO_MS = 8 * 60_000
const TOPE_USD = 12   // lo que cuesta todo el banco a precio de API, como mucho: es cuota de tu plan, no dinero, pero con tope

// Como el Taller: el binario oficial con la sesión de la persona, sin las variables que lo desviarían a otra cuenta.
const entorno = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env)
  .filter(([k]) => !k.startsWith('ANTHROPIC_') && k !== 'CLAUDECODE' && k !== 'CLAUDE_CODE_ENTRYPOINT' && k !== 'CLAUDE_CODE_MESSAGING_TOKEN'))

type Corrida = { lineas: Record<string, unknown>[]; sesion?: string; coste: number; ms: number; uso: Record<string, number>; error?: string }
/** Los modelos que contestaron de verdad: al subir con --resume y otro --model, aquí se ve si cambió. */
const servidos = (c: Corrida): string[] => [...new Set(c.lineas.flatMap((l) => (l.type === 'assistant' ? [String((l.message as { model?: string })?.model ?? '?')] : [])))]

function correr(cwd: string, modelo: string, texto: string, guardar: string, sesion?: string): Promise<Corrida> {
  const args = ['-p', texto, '--output-format', 'stream-json', '--verbose', '--model', modelo, '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Bash,Read,Edit,Write,Glob,Grep', ...MOCHILA_JUSTA, ...(sesion ? ['--resume', sesion] : [])]
  const inicio = Date.now()
  return new Promise((resolver) => {
    const h = spawn('claude', args, { cwd, env: entorno(), stdio: ['ignore', 'pipe', 'pipe'] })
    let resto = ''
    const lineas: Record<string, unknown>[] = []
    const plazo = setTimeout(() => h.kill('SIGTERM'), PLAZO_MS)
    h.stdout.on('data', (b: Buffer) => {
      resto += b.toString('utf8')
      const partes = resto.split('\n'); resto = partes.pop() ?? ''
      for (const p of partes) { if (!p.trim()) continue; appendFileSync(guardar, p + '\n'); try { lineas.push(JSON.parse(p)) } catch { /* no es JSON */ } }
    })
    h.on('close', () => {
      clearTimeout(plazo)
      const fin = lineas.findLast((l) => l.type === 'result') as { session_id?: string; total_cost_usd?: number; usage?: Record<string, number>; is_error?: boolean; subtype?: string } | undefined
      const init = lineas.find((l) => l.type === 'system' && l.subtype === 'init') as { session_id?: string } | undefined
      resolver({ lineas, sesion: fin?.session_id ?? init?.session_id ?? sesion, coste: fin?.total_cost_usd ?? 0, ms: Date.now() - inicio,
        uso: fin?.usage ?? {}, ...(!fin ? { error: 'sin línea de resultado' } : fin.is_error ? { error: fin.subtype ?? 'error' } : {}) })
    })
  })
}

/** Lo que demuestra la consola tras una corrida, con las reglas del Taller. */
function evidencia(ev: Comprobacion, c: Corrida): Comprobacion {
  const nombres = new Map<string, string>()
  for (const l of c.lineas) for (const e of traducirLinea(l as never, nombres)) ev = pasoComprobacion(ev, e)
  return ev
}

function cambios(cwd: string): { ficheros: number; lista: { ruta: string }[] } {
  const s = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd, encoding: 'utf8' }).stdout ?? ''
  const lista = s.split('\n').filter(Boolean).map((l) => ({ ruta: l.slice(3).trim() })).filter((f) => !/(^|\/)(__pycache__|node_modules)\//.test(f.ruta))
  return { ficheros: lista.length, lista }
}

const juez = (cwd: string, orden: string[]): boolean => spawnSync(orden[0], orden.slice(1), { cwd, encoding: 'utf8', timeout: 60_000, env: entorno() }).status === 0

function preparar(base: string, nombre: string, t: Tarea): string {
  const cwd = join(base, nombre)
  rmSync(cwd, { recursive: true, force: true }); mkdirSync(cwd, { recursive: true })
  for (const [f, c] of Object.entries(t.ficheros)) writeFileSync(join(cwd, f), c)
  spawnSync('git', ['init', '-q'], { cwd }); spawnSync('git', ['add', '-A'], { cwd })
  spawnSync('git', ['-c', 'user.name=banco', '-c', 'user.email=banco@localhost', 'commit', '-qm', 'inicio'], { cwd })
  if (juez(cwd, t.juez)) throw new Error(`${nombre}: sus pruebas ya pasan antes de empezar`)
  return cwd
}

async function main(): Promise<void> {
  const [base, ...elegidas] = process.argv.slice(2)
  if (!base) { console.error('uso: node banco-escalera.mjs <carpeta> [tarea…]  |  --preparar <carpeta>'); process.exit(2) }
  // solo deja las tareas preparadas (y comprueba que sus pruebas fallan): para mirarlas o validarlas sin gastar nada
  if (base === '--preparar') { for (const [n, t] of Object.entries(TAREAS)) preparar(elegidas[0], n, t); return }
  mkdirSync(join(base, 'flujos'), { recursive: true })
  const salida = join(base, 'resultados.jsonl')
  let gastado = 0
  const anotar = (x: object) => { appendFileSync(salida, JSON.stringify(x) + '\n'); console.log(JSON.stringify(x)) }
  for (const nombre of elegidas.length ? elegidas : Object.keys(TAREAS)) {
    const t = TAREAS[nombre]
    // la escalera: Haiku, y arriba solo si el recibo dice «falla»
    {
      const cwd = preparar(join(base, 'escalera'), nombre, t)
      let ev: Comprobacion = SIN_COMPROBAR
      let modelo = PELDANOS[0].id, texto = PIDE(t.arregla) + CIERRE_COMPROBAR, sesion: string | undefined
      for (let paso = 1; ; paso++) {
        const antes = ev.prueba, sesionAntes = sesion
        const c = await correr(cwd, modelo, texto, join(base, 'flujos', `${nombre}-escalera-${paso}-${modelo}.jsonl`), sesion)
        gastado += c.coste; sesion = c.sesion
        ev = evidencia(ev, c)
        const { enCurso: _, ...limpia } = ev; ev = limpia
        const recibo: Recibo = reciboDe(ev, cambios(cwd))
        const nuevo = !!ev.prueba && ev.prueba !== antes
        const bien = juez(cwd, t.juez)
        anotar({ tarea: nombre, estrategia: 'escalera', paso, modelo, recibo: recibo.estado, prueba: recibo.prueba ?? null, juez: bien, coste: c.coste, ms: c.ms, servido: servidos(c), sigueSesion: paso > 1 ? c.sesion === sesionAntes : undefined, uso: c.uso, ...(c.error ? { error: c.error } : {}) })
        const s = trasElRecibo({ recibo, nuevo, actual: modelo, peldanos: PELDANOS })
        if (s?.accion !== 'subir' || gastado > TOPE_USD) break
        modelo = s.a.id; texto = pedidoDeSubida(recibo.prueba)
      }
    }
    // Opus fijo: el encargo tal cual, como una tarea con el modelo del plan
    {
      const cwd = preparar(join(base, 'opus'), nombre, t)
      const c = await correr(cwd, 'opus', PIDE(t.arregla), join(base, 'flujos', `${nombre}-opus-1-opus.jsonl`))
      gastado += c.coste
      const ev = evidencia(SIN_COMPROBAR, c)
      const recibo = reciboDe(ev, cambios(cwd))
      anotar({ tarea: nombre, estrategia: 'opus', paso: 1, modelo: 'opus', recibo: recibo.estado, prueba: recibo.prueba ?? null, juez: juez(cwd, t.juez), coste: c.coste, ms: c.ms, uso: c.uso, ...(c.error ? { error: c.error } : {}) })
    }
    if (gastado > TOPE_USD) { console.error(`tope de ${TOPE_USD} USD alcanzado: paro`); break }
  }
}

void main()
