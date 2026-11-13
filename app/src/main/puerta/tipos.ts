// Los tipos de window.daimon.puerta, solo tipos: la ventana los importa con `import type` (bridge.ts) sin traerse Node.
import type { AplicarFuera, PoliticaPuerta } from './politica'
import type { TareaFuera } from './nucleo'
import type { Instrucciones, Programa } from './instrucciones'

/** Un programa con llave, como lo ve la ventana: sin la huella de su token. */
export type ClienteVisible = { id: string; nombre: string; creado: number; usado?: number }
export type EstadoPuerta = Omit<PoliticaPuerta, 'clientes'> & {
  clientes: ClienteVisible[]
  /** Si el servidor escucha ahora (encendida y con el puerto abierto). */
  escuchando: boolean
  url: string | null
  error?: string
  /** Las tareas pedidas desde fuera, con quién las pidió (la más nueva primero). */
  tareas: TareaFuera[]
  programas: { id: Programa; nombre: string }[]
}
type Fallo = { ok: false; error: string }
export type ApiPuerta = {
  estado(): Promise<EstadoPuerta>
  ajustar(cambios: Partial<{ encendida: boolean; puerto: number; carpetas: string[]; aplicar: AplicarFuera; esfuerzoMax: PoliticaPuerta['esfuerzoMax']; maxALaVez: number }>): Promise<{ ok: true; estado: EstadoPuerta } | Fallo>
  clientes(): Promise<ClienteVisible[]>
  /** El token sale una sola vez: enséñalo y no lo guardes. */
  nuevoCliente(nombre: string): Promise<{ ok: true; cliente: ClienteVisible; token: string } | Fallo>
  quitarCliente(id: string): Promise<{ ok: true } | Fallo>
  instrucciones(programa: Programa, token?: string): Promise<{ ok: true; instrucciones: Instrucciones } | Fallo>
  conectar(programa: Programa): Promise<{ ok: true; fichero: string; cliente: ClienteVisible } | Fallo>
  onCambio(fn: (e: EstadoPuerta) => void): () => void
}
export type { TareaFuera, Instrucciones, Programa, AplicarFuera }
