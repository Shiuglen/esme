// Lo que la ventana ve de la organización (window.daimon.empresa). Solo tipos: bridge.ts los importa con `import type`.
import type { Entrada } from './auditoria'

export type EstadoEmpresa = {
  /** null: sin organización (Esme sola, todo permitido). */
  organizacion: { id: string; nombre: string } | null
  version: number | null
  /** La huella de la llave de la organización: la que su administrador puede decir en voz alta para comprobarla. */
  huella: string | null
  /** La puso tu organización en el sistema (/etc/esme, ProgramData, /Library): no se cambia ni se quita desde Esme. */
  gestionada: boolean
  sePuedeQuitar: boolean
  /** Las reglas en frases cortas, para enseñarlas tal cual. */
  reglas: string[]
  /** Algo que la persona tiene que saber (una política que no cuadra y por eso no deja empezar nada). */
  aviso: string | null
  registro: { entradas: number; cabeza: { n: number; h: string } | null }
}
export type GastoEmpresa = {
  dia: number; mes: number
  topes: { dia?: number; mes?: number; tarea?: number; aviso: number; alLlegar: 'avisar' | 'bloquear' } | null
  estado: 'ok' | 'aviso' | 'tope'
  frase: string | null
}
export type EntradaAuditoria = Entrada
export type VerificacionAuditoria =
  | { ok: true; entradas: number; cabeza: { n: number; h: string } | null; desde: number }
  | { ok: false; linea: number; motivo: string; entradas: number; fichero?: string }
export type ResultadoEmpresa<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string }

export type PuenteEmpresa = {
  estado(): Promise<EstadoEmpresa>
  /** Verifica la firma y la versión, y la guarda. `huella`: la que dio la organización (la primera vez, obliga). */
  cargarPolitica(texto: string, huella?: string): Promise<ResultadoEmpresa<{ estado: EstadoEmpresa }>>
  quitar(): Promise<ResultadoEmpresa<{ estado: EstadoEmpresa }>>
  gasto(): Promise<GastoEmpresa>
  auditoria(o?: { desde?: number; hasta?: number }): Promise<EntradaAuditoria[]>
  verificarAuditoria(): Promise<VerificacionAuditoria>
  /** Sin ruta, Esme pregunta dónde guardarlo. Nunca pisa un fichero que ya existe. */
  exportar(formato: 'jsonl' | 'csv', ruta?: string): Promise<ResultadoEmpresa<{ ruta: string; entradas: number }>>
}
