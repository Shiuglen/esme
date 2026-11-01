// Un Taller de mentira para las pruebas de proyectos: guarda lo que se le pide y deja mover sus tareas a mano.
import type { PuertoTaller } from '../director'
import type { TareaVista } from '../hilo-de-tareas'

export class TallerFalso implements PuertoTaller {
  tareas = new Map<string, TareaVista>()
  lanzadas: Array<{ id: string; motor?: string; carpeta: string | null; texto: string; titulo: string; parche?: string }> = []
  parches = new Map<string, string>()
  textos = new Map<string, string>()
  paradas: string[] = []
  aplicadas: string[] = []
  dichos: Array<[string, string]> = []
  falla: string | null = null
  /** Cómo nace cada tarea (un Taller rápido puede acabarla antes de contestar). */
  nace: Partial<TareaVista> = {}
  async lanzar(p: { motor?: string; carpeta: string | null; texto: string; titulo: string; parche?: string }) {
    if (this.falla) return { error: this.falla }
    const id = `t${this.lanzadas.length + 1}`
    this.lanzadas.push({ id, ...p })
    this.tareas.set(id, { id, estado: 'preparando', cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, ...this.nace })
    return { id }
  }
  tarea(id: string) { return this.tareas.get(id) }
  async parche(id: string) { return this.parches.get(id) ?? '' }
  async ultimoTexto(id: string) { return this.textos.get(id) ?? '' }
  async parar(id: string) { this.paradas.push(id); this.mover(id, { estado: 'parada' }) }
  async aplicar(id: string) { this.aplicadas.push(id); this.mover(id, { aplicada: { cuando: 1, modo: 'carpeta', ficheros: 1 } }); return { ok: true as const } }
  async decir(id: string, texto: string) { this.dichos.push([id, texto]); return id === 'roto' ? { ok: false as const, error: 'el motor no contesta' } : { ok: true as const } }
  mover(id: string, x: Partial<TareaVista>) { const t = this.tareas.get(id)!; this.tareas.set(id, { ...t, ...x }); return this.tareas.get(id)! }
}
