// El vigía de bucles del motor propio (de Qwen Code, Gemini CLI, Goose y Roo; prácticas): avisa antes —el aviso recupera la
// mayoría de los atascos sin gastar el turno— y para después. Lo que hace Esme al parar es suyo: como tiene otros modelos,
// no se queda atascada con el mismo (sesion.ts). Puro: la lista de llamadas del turno entra, el veredicto sale.
export type Llamada = { herramienta: string; entrada: unknown; error?: boolean }
export type Veredicto = { tipo: 'nada' } | { tipo: 'aviso' | 'parar'; motivo: string }

const NADA: Veredicto = { tipo: 'nada' }
// Las mismas claves en otro orden son la misma llamada.
const canonico = (x: unknown) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : v))
const firma = (l: Llamada) => `${l.herramienta}|${canonico(l.entrada)}`
const umbral = (n: number, aviso: number, parar: number, motivo: string): Veredicto =>
  (n >= parar ? { tipo: 'parar', motivo } : n >= aviso ? { tipo: 'aviso', motivo } : NADA)

/** Cuántas al final son iguales a la última, según `igual`. */
function racha(ls: Llamada[], igual: (a: Llamada, b: Llamada) => boolean): number {
  let n = 0
  for (let i = ls.length - 1; i >= 0 && igual(ls[i], ls[ls.length - 1]); i--) n++
  return n
}

function misma(ls: Llamada[]): Veredicto {
  const n = racha(ls, (a, b) => firma(a) === firma(b))
  return n ? umbral(n, 3, 5, `repites la misma llamada (${ls[ls.length - 1].herramienta}) ${n} veces seguidas`) : NADA
}

/** Un ciclo de 2 a 5 llamadas que se repite seguido al final (A-B-A-B…). */
function ciclo(ls: Llamada[]): Veredicto {
  const f = ls.map(firma)
  for (let k = 2; k <= 5; k++) {
    if (f.length < 2 * k) continue
    const bloque = f.slice(-k)
    if (new Set(bloque).size === 1) continue   // eso es la misma llamada, no un ciclo
    let vueltas = 1
    while (f.length >= (vueltas + 1) * k && f.slice(f.length - (vueltas + 1) * k, f.length - vueltas * k).every((x, i) => x === bloque[i])) vueltas++
    const v = umbral(vueltas, 3, 5, `repites el mismo ciclo de ${k} llamadas (${ls.slice(-k).map((l) => l.herramienta).join(' → ')}) ${vueltas} veces`)
    if (v.tipo !== 'nada') return v
  }
  return NADA
}

const SOLO_MIRAR = /^\s*(git\s+(status|diff|log|show|branch)|ls|pwd|cat|head|tail|tree|wc)\b/
const CAMBIA = new Set(['escribir', 'editar'])

/** Órdenes de solo mirar desde el último cambio: dar vueltas sin avanzar. */
function mirar(ls: Llamada[]): Veredicto {
  let n = 0
  for (let i = ls.length - 1; i >= 0 && !CAMBIA.has(ls[i].herramienta); i--) {
    const orden = (ls[i].entrada as { orden?: unknown } | null)?.orden
    if (ls[i].herramienta === 'ejecutar' && typeof orden === 'string' && SOLO_MIRAR.test(orden)) n++
  }
  return umbral(n, 6, 8, `llevas ${n} órdenes de solo mirar (git status, ls…) sin cambiar nada`)
}

function fallos(ls: Llamada[]): Veredicto {
  if (!ls[ls.length - 1]?.error) return NADA
  const n = racha(ls, (a, b) => !!a.error && a.herramienta === b.herramienta)
  return umbral(n, 2, 3, `la herramienta ${ls[ls.length - 1].herramienta} ha fallado ${n} veces seguidas`)
}

/** El veredicto más grave de todas las reglas (a igual gravedad, el de la primera). */
export function vigilarBucle(ls: Llamada[]): Veredicto {
  const vs = [misma(ls), ciclo(ls), mirar(ls), fallos(ls)]
  return vs.find((v) => v.tipo === 'parar') ?? vs.find((v) => v.tipo === 'aviso') ?? NADA
}

type Parte = { type?: unknown; toolCallId?: unknown; toolName?: unknown; input?: unknown }
/** Las llamadas del turno, de los pasos que el AI SDK ya cerró (`prepareStep` los recibe): es lo que pasó de verdad, sin
 *  depender de que el flujo se haya leído ya. Un `tool-error` marca la llamada a la que pertenece. */
export function llamadasDePasos(steps: readonly { content: readonly unknown[] }[]): Llamada[] {
  const ls: Llamada[] = []
  const porId = new Map<unknown, Llamada>()
  for (const s of steps) for (const p of s.content as Parte[]) {
    if (p.type === 'tool-call') { const l: Llamada = { herramienta: String(p.toolName), entrada: p.input }; ls.push(l); porId.set(p.toolCallId, l) }
    else if (p.type === 'tool-error') { const l = porId.get(p.toolCallId); if (l) l.error = true }
  }
  return ls
}
