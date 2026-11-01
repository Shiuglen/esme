// La puerta de Proyectos en la ventana (main/ipc-proyectos.ts). Solo en la app de escritorio: los proyectos lanzan tareas
// del Taller, que vive en el proceso principal.
import type { Respuesta, ResumenProyecto, VistaProyecto, Pedido, PedidoCrear } from '../../main/proyectos/canales'
import type { PlantillaProyecto } from '../../main/proyectos/plantillas'

export type ApiProyectos = {
  lista(): Promise<Respuesta<{ proyectos: ResumenProyecto[]; ajenos: Array<{ id: string; motivo: string }> }>>
  ver(id: string): Promise<Respuesta<{ vista: VistaProyecto }>>
  plantillas(): Promise<Respuesta<{ plantillas: PlantillaProyecto[]; rechazadas: Array<{ id: string; motivos: string[] }> }>>
  crear(p: Partial<PedidoCrear> & { plantilla: string }): Promise<Respuesta<{ id: string; vista: VistaProyecto }>>
  pedir(id: string, pedido: Pedido): Promise<Respuesta<{ vista: VistaProyecto }>>
  decir(id: string, hilo: string, texto: string): Promise<Respuesta<{ vista: VistaProyecto; entregado: boolean; aviso?: string }>>
  parar(id: string, hilo: string): Promise<Respuesta<{ vista: VistaProyecto }>>
  reintentar(id: string, hilo: string): Promise<Respuesta<{ vista: VistaProyecto }>>
  traer(id: string, hilo: string): Promise<Respuesta<{ vista: VistaProyecto }>>
  onCambio(fn: (x: { id: string; vista: VistaProyecto }) => void): () => void
  /** La coordinadora empieza o acaba de pensar en un proyecto. */
  onPensando(fn: (x: { id: string; pensando: boolean }) => void): () => void
}

const SOLO = { ok: false as const, error: 'Proyectos solo está en la app de escritorio.' }
const api = (): ApiProyectos | null => (typeof window !== 'undefined' && window.daimon?.proyectos) || null

/** Proyectos desde la ventana: en el navegador contesta que no está, en vez de romper. */
export const proyectos: ApiProyectos = {
  lista: async () => api()?.lista() ?? SOLO,
  ver: async (id) => api()?.ver(id) ?? SOLO,
  plantillas: async () => api()?.plantillas() ?? SOLO,
  crear: async (p) => api()?.crear(p) ?? SOLO,
  pedir: async (id, pedido) => api()?.pedir(id, pedido) ?? SOLO,
  decir: async (id, hilo, texto) => api()?.decir(id, hilo, texto) ?? SOLO,
  parar: async (id, hilo) => api()?.parar(id, hilo) ?? SOLO,
  reintentar: async (id, hilo) => api()?.reintentar(id, hilo) ?? SOLO,
  traer: async (id, hilo) => api()?.traer(id, hilo) ?? SOLO,
  onCambio: (fn) => api()?.onCambio(fn) ?? (() => {}),
  onPensando: (fn) => api()?.onPensando(fn) ?? (() => {}),
}
