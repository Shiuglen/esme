// ¿Esta carpeta trae con qué comprobar un cambio, y con qué orden? La escalera (escalera.ts) solo empieza por el modelo
// ligero donde hay respuesta: pruebas o tipos que se puedan correr, de modo que un fallo se vea. El plan de vuelo
// (plan-vuelo.ts) dice antes de empezar cómo se comprobará: «con npm test en app/». Se mira la raíz y sus carpetas
// directas (un repositorio con la app en `app/`), sin leer más que nombres y los pocos ficheros que lo declaran.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const MAX_CARPETAS = 40
const IGNORA = new Set(['node_modules', 'dist', 'out', 'build', 'target', 'vendor', 'venv', '__pycache__'])
// Lo que por sí solo ya dice que hay corredor: el propio lenguaje trae pruebas o compila. En orden: gana el primero.
const BASTA: [RegExp, (nombres: string[]) => string][] = [
  [/^cargo\.toml$/i, () => 'cargo test'],
  [/^go\.mod$/i, () => 'go test ./...'],
  [/^deno\.jsonc?$/i, () => 'deno test'],
  [/^pom\.xml$/i, () => 'mvn test'],
  [/^build\.gradle(\.kts)?$/i, (n) => (n.includes('gradlew') ? './gradlew test' : 'gradle test')],
  [/^.*\.(csproj|sln)$/i, () => 'dotnet test'],
  [/^(pytest\.ini|conftest\.py)$/i, () => 'pytest'],
  [/^tox\.ini$/i, () => 'tox'],
  [/^noxfile\.py$/i, () => 'nox'],
]
const GUIONES = /^(test|tests|check|typecheck|type-check|verify)(:|$)/

const lee = async (ruta: string): Promise<string> => { try { return await readFile(ruta, 'utf8') } catch { return '' } }

/** Con qué corredor de paquetes se lanza un guion, por el fichero de bloqueo que haya. */
const corredor = (nombres: string[]): string =>
  nombres.includes('pnpm-lock.yaml') ? 'pnpm' : nombres.includes('yarn.lock') ? 'yarn' : nombres.some((n) => /^bun\.lockb?$/.test(n)) ? 'bun' : 'npm'

async function ordenEn(dir: string, nombres: string[]): Promise<string | null> {
  for (const [r, orden] of BASTA) if (nombres.some((n) => r.test(n))) return orden(nombres)
  if (nombres.includes('package.json')) {
    try {
      const guiones = (JSON.parse(await lee(join(dir, 'package.json'))) as { scripts?: Record<string, unknown> }).scripts ?? {}
      // el `npm init` de fábrica deja un «test» que solo dice que no hay pruebas
      const validos = Object.entries(guiones).filter(([k, v]) => GUIONES.test(k) && typeof v === 'string' && !/no test specified/i.test(v)).map(([k]) => k)
      if (validos.length) {
        const c = corredor(nombres)
        return validos.includes('test') ? `${c} test` : `${c} run ${validos[0]}`
      }
    } catch { /* un package.json roto no dice nada */ }
  }
  if (nombres.includes('pyproject.toml') && /\[tool\.pytest/.test(await lee(join(dir, 'pyproject.toml')))) return 'pytest'
  const make = nombres.find((n) => /^makefile$/i.test(n))
  if (make) {
    const objetivo = (await lee(join(dir, make))).match(/^(test|check):/m)?.[1]
    if (objetivo) return `make ${objetivo}`
  }
  return null
}

export type ComoComprobar = { orden: string; carpeta: string }   // carpeta: '' (la raíz) o la subcarpeta, p. ej. «app»

/** La orden con que se comprobaría un cambio en esta carpeta, y dónde. null: no trae con qué. */
export async function comoComprobar(dir: string): Promise<ComoComprobar | null> {
  let raiz: { name: string; isDirectory(): boolean }[]
  try { raiz = await readdir(dir, { withFileTypes: true }) } catch { return null }
  const enRaiz = await ordenEn(dir, raiz.map((e) => e.name))
  if (enRaiz) return { orden: enRaiz, carpeta: '' }
  const hijas = raiz.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !IGNORA.has(e.name)).slice(0, MAX_CARPETAS)
  for (const h of hijas) {
    const ruta = join(dir, h.name)
    let nombres: string[]
    try { nombres = await readdir(ruta) } catch { continue }
    const orden = await ordenEn(ruta, nombres)
    if (orden) return { orden, carpeta: h.name }
  }
  return null
}

export async function hayComprobacion(dir: string): Promise<boolean> {
  return (await comoComprobar(dir)) !== null
}
