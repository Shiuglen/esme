// Dónde viven las fichas medidas de los servidores MCP: un JSON en la carpeta de Esme, escrito a un temporal y
// renombrado, y nunca en cada llamada (se junta lo de un segundo en una escritura). Si no se puede escribir, calla:
// medir nunca rompe una conversación. Solo números y huellas (ficha.ts), nada que haya que cifrar.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { medidaValida, type Medida } from './ficha'

export type AlmacenMedidas = { leer(slug: string): Medida | undefined; guardar(slug: string, m: Medida): void; borrar(slug: string): void; volcar(): void }

export function almacenEnMemoria(): AlmacenMedidas {
  const m = new Map<string, Medida>()
  return { leer: (s) => m.get(s), guardar: (s, x) => void m.set(s, x), borrar: (s) => void m.delete(s), volcar: () => {} }
}

export function almacenEnFichero(ruta: string, esperaMs = 1000): AlmacenMedidas {
  let todo: Record<string, Medida> | null = null
  let reloj: ReturnType<typeof setTimeout> | undefined
  const cargar = () => {
    if (todo) return todo
    todo = {}
    try {
      const j = JSON.parse(readFileSync(ruta, 'utf8')) as Record<string, unknown>
      for (const [s, x] of Object.entries(j && typeof j === 'object' ? j : {})) { const m = medidaValida(x); if (m) todo[s] = m }
    } catch { /* primera vez o roto: se empieza de cero */ }
    return todo
  }
  const volcar = () => {
    clearTimeout(reloj); reloj = undefined
    if (!todo) return
    try { mkdirSync(dirname(ruta), { recursive: true }); writeFileSync(`${ruta}.tmp`, JSON.stringify(todo), { mode: 0o600 }); renameSync(`${ruta}.tmp`, ruta) } catch { /* medir no rompe nada */ }
  }
  const pronto = () => { if (!reloj) { reloj = setTimeout(volcar, esperaMs); reloj.unref?.() } }
  return {
    leer: (s) => cargar()[s],
    guardar: (s, m) => { cargar()[s] = m; pronto() },
    borrar: (s) => { delete cargar()[s]; pronto() },
    volcar,
  }
}
