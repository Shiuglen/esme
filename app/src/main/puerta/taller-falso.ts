// Un Taller falso para las pruebas de la puerta: tareas en memoria, cambios que se emiten como el de verdad y lo que
// hace cada acción, apuntado. Solo lo importan las pruebas.
import type { TallerPuerta, VistaTarea } from './nucleo'

export type TallerFalso = TallerPuerta & {
  tareas: Map<string, VistaTarea>
  hechos: string[]
  /** Cambiar una tarea a mano (como si trabajara) y avisar a quien oye. */
  mover(id: string, cambio: Partial<VistaTarea>): void
  oyentes(): number
}

export function tallerFalso(o: { ahora?: () => number; diff?: string } = {}): TallerFalso {
  const tareas = new Map<string, VistaTarea>()
  const oyentes = new Set<(canal: string, dato: unknown) => void>()
  const hechos: string[] = []
  let n = 0
  const ahora = o.ahora ?? (() => 1_000)
  const emitir = (t: VistaTarea) => { for (const f of [...oyentes]) f('cambio', { ...t }) }
  const mover = (id: string, cambio: Partial<VistaTarea>) => {
    const t = tareas.get(id); if (!t) throw new Error('no existe ' + id)
    const nueva = { ...t, ...cambio }
    tareas.set(id, nueva); emitir(nueva)
  }
  return {
    tareas, hechos, mover, oyentes: () => oyentes.size,
    lista: () => [...tareas.values()].map((t) => ({ ...t })),
    async encargar(p) {
      const id = `t${String(++n).padStart(6, '0')}`
      hechos.push(`encargar ${id} ${p.carpeta ?? 'nueva'} ${p.esfuerzo ?? '-'} ${p.origen}`)
      tareas.set(id, { id, titulo: p.texto.slice(0, 40), estado: 'trabajando', carpeta: p.carpeta, inicio: ahora(), motorNombre: 'Claude', modelo: 'haiku',
        cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, origen: p.origen, ...(p.esfuerzo ? { esfuerzo: p.esfuerzo } : {}) })
      return { id }
    },
    async aplicar(id) {
      hechos.push(`aplicar ${id}`)
      const t = tareas.get(id)!
      mover(id, { aplicada: { cuando: ahora(), modo: 'carpeta', ficheros: t.cambios?.ficheros ?? 0 } })
      return { ok: true, ficheros: t.cambios?.ficheros ?? 0 }
    },
    async deshacer(id) {
      hechos.push(`deshacer ${id}`)
      const t = tareas.get(id)!
      if (!t.aplicada) return { ok: false, error: 'No hay nada que deshacer.' }
      mover(id, { aplicada: undefined })
      return { ok: true }
    },
    async parar(id) { hechos.push(`parar ${id}`); mover(id, { estado: 'parada', fin: ahora() }) },
    async diff(id) { hechos.push(`diff ${id}`); return { texto: o.diff ?? 'diff --git a/x b/x\n+hola\n', truncado: false } },
    oir(fn) { oyentes.add(fn); return () => { oyentes.delete(fn) } },
  }
}

/** Dejar una tarea terminada con su recibo y sus cambios, como la deja el Taller de verdad. */
export const terminada = (ficheros = 2): Partial<VistaTarea> => ({
  estado: 'lista', fin: 61_000, trabajoMs: 60_000,
  cambios: { ficheros, mas: 10, menos: 3, lista: Array.from({ length: ficheros }, (_, i) => ({ ruta: `src/f${i}.ts`, mas: 5, menos: 1, binario: false })) },
  recibo: { estado: 'verificado', frase: 'Su última comprobación pasó: «npm test».', prueba: 'npm test' },
  uso: { entrada: 1200, salida: 300, pensamiento: 0, coste: { cantidad: 0.012, moneda: 'USD' } },
})
