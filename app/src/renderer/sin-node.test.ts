// LA VENTANA NO IMPORTA NODE: lo que carga la ventana (y el laboratorio, y el lanzador) no puede llegar, ni de lejos, a un
// módulo de Node (node:fs, node:path, electron…). En el build empaquetado el import queda sin resolver y la app arranca,
// pero en desarrollo (electron-vite dev, la app con la que trabaja operador, y el laboratorio) Vite lo corta y la ventana se
// queda en blanco. Pasó el 13-nov: bridge.ts importaba un valor de main/taller/curva-coste.ts, y de ahí la cadena
// llegaba a router/niveles.ts, que lee ficheros. Esta prueba recorre lo que importa cada entrada (sin `import type`, que
// desaparece al compilar) y nombra la cadena entera si llega a Node.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const RENDERER = import.meta.dirname
const SRC = resolve(RENDERER, '..')
const ENTRADAS = ['main.tsx', 'laboratorio/main.tsx', 'lanzador/main.tsx']
const NODE = /^(?:node:|electron$|fs$|path$|os$|child_process$|crypto$|url$|module$)/

// los imports que llegan al código compilado: `import x from`, `import { a, type B } from`, `export … from`, `import('…')`
// y los de solo efecto (`import './x.css'`); no los `import type` ni `export type`
const IMPORTS = /(?:^|[;\n])\s*(?:import|export)\s+(?!type\s)(?:[^'"`;]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g

function resolver(desde: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? join(RENDERER, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(desde), spec) : null
  if (!base) return null
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (/\.(ts|tsx)$/.test(c) && existsSync(c)) return c
  return null
}

/** La primera cadena desde la entrada hasta un import de Node, o null si no hay ninguna. */
function cadenaANode(entrada: string): string[] | null {
  const vistos = new Set<string>()
  const pila: { fichero: string; camino: string[] }[] = [{ fichero: join(RENDERER, entrada), camino: [] }]
  while (pila.length) {
    const { fichero, camino } = pila.pop()!
    if (vistos.has(fichero)) continue
    vistos.add(fichero)
    const aqui = [...camino, relative(SRC, fichero)]
    const codigo = readFileSync(fichero, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    for (const m of codigo.matchAll(IMPORTS)) {
      const spec = m[1] ?? m[2]
      if (NODE.test(spec)) return [...aqui, spec]
      const siguiente = resolver(fichero, spec)
      if (siguiente && !vistos.has(siguiente)) pila.push({ fichero: siguiente, camino: aqui })
    }
  }
  return null
}

describe('la ventana no importa módulos de Node', () => {
  for (const entrada of ENTRADAS) {
    it(`${entrada} no llega a Node por ningún camino`, () => {
      const cadena = cadenaANode(entrada)
      expect(cadena && cadena.join('\n  → '), 'esta cadena lleva la ventana a Node (importa solo tipos del proceso principal, o saca lo puro a un módulo sin Node)').toBeNull()
    })
  }
  it('el recorrido de verdad encuentra una cadena cuando la hay', () => {
    // la prueba no sirve si nunca puede fallar: desde el proceso principal sí se llega a Node
    expect(cadenaANode('../main/taller/curva-coste.ts')).not.toBeNull()
  })
})
