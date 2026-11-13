// El arranque: lo que la ventana carga para pintar Inicio. Antes iba todo en el trozo de entrada (5,2 MB de JS sin
// minificar: las páginas, la red de la memoria, el terminal, el resaltado de código…). Ahora cada página viaja en su trozo
// y se carga al abrirla. Esto sigue los `import` estáticos desde `main.tsx` y falla si alguien vuelve a traer de golpe
// algo de lo pesado (basta un `import { Ajustes } from './paginas/Ajustes'` en App.tsx). El peso real lo mide
// `scripts/reposo.mjs` con la app empaquetada.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const RAIZ = __dirname
const rel = (f: string) => relative(RAIZ, f).split(sep).join('/')

/** Los módulos que un fichero trae de golpe: `import … from`, `import '…'` y `export … from`; los de solo tipos no cuentan. */
export function importados(codigo: string): string[] {
  const sinComentarios = codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const r: string[] = []
  for (const m of sinComentarios.matchAll(/^\s*(?:import|export)\s+(type\s+)?([^'"`;]*?)\s*from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
    if (m[4]) { r.push(m[4]); continue }
    const nombres = m[2] ?? ''
    // `import type …` y `import { type A, type B }` desaparecen al compilar
    const soloTipos = !!m[1] || (/^\{[^}]*\}$/.test(nombres.trim()) && nombres.trim().slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean).every((x) => x.startsWith('type ')))
    if (!soloTipos) r.push(m[3]!)
  }
  return r
}

function fichero(desde: string, modulo: string): string | null {
  const base = modulo.startsWith('@/') ? join(RAIZ, modulo.slice(2)) : modulo.startsWith('.') ? resolve(dirname(desde), modulo) : null
  if (!base) return null
  for (const x of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) if (existsSync(base + x) && statSync(base + x).isFile()) return base + x
  return null
}

/** Todo lo que se alcanza desde `entrada` por `import` estático: los ficheros de la ventana y los paquetes de npm. */
function alcanzable(entrada: string): { ficheros: Set<string>; paquetes: Set<string> } {
  const ficheros = new Set<string>(), paquetes = new Set<string>()
  const cola = [entrada]
  while (cola.length) {
    const f = cola.pop()!
    if (ficheros.has(f)) continue
    ficheros.add(f)
    if (!/\.tsx?$/.test(f)) continue
    for (const m of importados(readFileSync(f, 'utf8'))) {
      const hijo = fichero(f, m)
      if (hijo) cola.push(hijo)
      else if (!m.startsWith('.') && !m.startsWith('@/')) paquetes.add(m.startsWith('@') ? m.split('/').slice(0, 2).join('/') : m.split('/')[0]!)
    }
  }
  return { ficheros, paquetes }
}

describe('el arranque de la ventana', () => {
  const { ficheros, paquetes } = alcanzable(join(RAIZ, 'main.tsx'))
  const cargados = new Set([...ficheros].map(rel))

  it('lee bien los import (los de tipos no cuentan; los de efecto y los reexportados, sí)', () => {
    expect(importados(`import type { A } from './a'\nimport { type B, type C } from './b'\nimport { type D, e } from './c'\nimport './d.css'\nexport { f } from './e'\n// import { g } from './f'\nconst h = () => import('./g')`))
      .toEqual(['./c', './d.css', './e'])
  })

  it('sigue el grafo de verdad: la entrada llega a App y a la interfaz por defecto', () => {
    expect(cargados.has('App.tsx')).toBe(true)
    expect(cargados.has('v1/OficioApp.tsx')).toBe(true)
  })

  it('no trae de golpe las librerías pesadas que Inicio no pinta', () => {
    // la red de la memoria, las gráficas, el terminal, el resaltado de código, los shaders y three
    const PESADAS = ['react-force-graph-2d', 'recharts', '@xterm/xterm', '@xterm/addon-fit', 'shiki', '@shikijs/magic-move', '@paper-design/shaders-react', 'three', '@react-three/fiber', '@react-three/drei']
    expect(PESADAS.filter((p) => paquetes.has(p))).toEqual([])
  })

  it('ni las páginas que se abren después: cada una va en su trozo (lazy en App.tsx; la película, en v1/SalaPelicula.tsx)', () => {
    const DESPUES = ['paginas/Ajustes.tsx', 'paginas/TiendaVista.tsx', 'paginas/Taller.tsx', 'paginas/Uso.tsx', 'proyectos/Proyectos.tsx', 'panels/MemoryPanel.tsx',
      'panels/ChatPanel.tsx', 'v1/lienzo/LienzoDeOficio.tsx', 'memoria/RedNeuronal.tsx', 'shell/FondoVivo.tsx', 'paginas/MandoVista.tsx', 'paginas/PortadaVista.tsx',
      'v1/LaPelicula.tsx']
    for (const p of DESPUES) expect(existsSync(join(RAIZ, p)), `${p} ya no existe: quítalo de la lista`).toBe(true)
    expect(DESPUES.filter((p) => cargados.has(p))).toEqual([])
  })
})
