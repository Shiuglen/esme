// ¿Esta carpeta trae con qué comprobar un cambio? La escalera (escalera.ts) solo empieza por el modelo ligero donde la
// respuesta es sí: pruebas o tipos que se puedan correr, de modo que un fallo se vea. Se mira la raíz y sus carpetas
// directas (un repositorio con la app en `app/`), sin leer más que nombres y los pocos ficheros que lo declaran.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const MAX_CARPETAS = 40
const IGNORA = new Set(['node_modules', 'dist', 'out', 'build', 'target', 'vendor', 'venv', '__pycache__'])
// Lo que por sí solo ya dice que hay corredor: el propio lenguaje trae pruebas o compila.
const BASTA = /^(cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?|pytest\.ini|conftest\.py|tox\.ini|noxfile\.py|deno\.jsonc?|.*\.(csproj|sln))$/i
const GUIONES = /^(test|tests|check|typecheck|type-check|verify)(:|$)/

const lee = async (ruta: string): Promise<string> => { try { return await readFile(ruta, 'utf8') } catch { return '' } }

async function enCarpeta(dir: string, nombres: string[]): Promise<boolean> {
  if (nombres.some((n) => BASTA.test(n))) return true
  if (nombres.includes('package.json')) {
    try {
      const guiones = (JSON.parse(await lee(join(dir, 'package.json'))) as { scripts?: Record<string, unknown> }).scripts ?? {}
      // el `npm init` de fábrica deja un «test» que solo dice que no hay pruebas
      if (Object.entries(guiones).some(([k, v]) => GUIONES.test(k) && typeof v === 'string' && !/no test specified/i.test(v))) return true
    } catch { /* un package.json roto no dice nada */ }
  }
  if (nombres.includes('pyproject.toml') && /\[tool\.pytest/.test(await lee(join(dir, 'pyproject.toml')))) return true
  if (nombres.some((n) => /^makefile$/i.test(n)) && /^(test|check):/m.test(await lee(join(dir, nombres.find((n) => /^makefile$/i.test(n))!)))) return true
  return false
}

export async function hayComprobacion(dir: string): Promise<boolean> {
  let raiz: { name: string; isDirectory(): boolean }[]
  try { raiz = await readdir(dir, { withFileTypes: true }) } catch { return false }
  if (await enCarpeta(dir, raiz.map((e) => e.name))) return true
  const hijas = raiz.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !IGNORA.has(e.name)).slice(0, MAX_CARPETAS)
  for (const h of hijas) {
    const ruta = join(dir, h.name)
    let nombres: string[]
    try { nombres = await readdir(ruta) } catch { continue }
    if (await enCarpeta(ruta, nombres)) return true
  }
  return false
}
