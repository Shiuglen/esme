// Lo que Ajustes › Cuenta dice con palabras: el estado de las actualizaciones, cuánto hace que se miró y qué es cada
// canal. Puro, para probarlo sin ventana.
import type { Canal, EstadoActualizar } from '../lib/faro'

export type AccionActualizar = { tipo: 'buscar' | 'descargar' | 'instalar'; texto: string; desactivada?: boolean }
export type VistaActualizar = { titulo: string; detalle: string | null; accion: AccionActualizar | null; progreso: number | null; tono: 'normal' | 'atencion' | 'peligro' }

const plural = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`

export function hace(ms: number | null, ahora: number): string {
  if (ms === null) return 'aún no'
  const s = Math.max(0, ahora - ms) / 1000
  if (s < 45) return 'ahora mismo'
  if (s < 3600) return `hace ${plural(Math.max(1, Math.round(s / 60)), 'minuto', 'minutos')}`
  if (s < 86_400) return `hace ${plural(Math.round(s / 3600), 'hora', 'horas')}`
  return `hace ${plural(Math.floor(s / 86_400), 'día', 'días')}`
}

const CANALES: Record<Canal, { nombre: string; pista: string }> = {
  estable: { nombre: 'Estable', pista: 'Lo ya probado.' },
  beta: { nombre: 'Beta', pista: 'Lo nuevo antes que nadie, con algún tropiezo.' },
  dev: { nombre: 'Dev', pista: 'Cada compilación del equipo de Esme.' },
}
export const nombreCanal = (c: Canal) => CANALES[c] ?? { nombre: c, pista: '' }

export function vistaActualizar(e: EstadoActualizar, ahora: number): VistaActualizar {
  const v = (titulo: string, detalle: string | null, accion: AccionActualizar | null = null, tono: VistaActualizar['tono'] = 'normal', progreso: number | null = null): VistaActualizar =>
    ({ titulo, detalle, accion, progreso, tono })
  switch (e.estado) {
    case 'sin-llave': return v(`Tienes la ${e.actual}`, 'Esta compilación no lleva la llave de las versiones: se actualiza a mano.')
    case 'sin-faro': return v(`Tienes la ${e.actual}`, 'Sin Faro no hay de dónde recibir versiones.')
    case 'al-dia': return v(`Estás al día: ${e.actual}`, e.nota ?? (e.comprobado === null ? 'Aún no se ha comprobado.' : `Se comprobó ${hace(e.comprobado, ahora)}.`), { tipo: 'buscar', texto: 'Buscar ahora' })
    case 'buscando': return v('Buscando versiones…', null)
    case 'disponible': return e.instalable
      ? v(`Hay una versión nueva: ${e.version}`, null, { tipo: 'descargar', texto: 'Descargar' }, 'atencion')
      : v(`Hay una versión nueva: ${e.version}`, 'Esta Esme corre desde el código: se actualiza con git, no desde aquí.', { tipo: 'descargar', texto: 'Descargar', desactivada: true }, 'atencion')
    case 'descargando': return v(`Descargando ${e.version}…`, null, null, 'normal', e.porcentaje)
    case 'lista': return e.taller > 0
      ? v(`La ${e.version} está lista`, `Tu equipo tiene ${plural(e.taller, 'tarea', 'tareas')} trabajando: reinicia cuando ${e.taller === 1 ? 'termine' : 'terminen'}.`, { tipo: 'instalar', texto: 'Reiniciar e instalar', desactivada: true }, 'atencion')
      : v(`La ${e.version} está lista`, 'Se instala al reiniciar Esme; nada se reinicia sin que lo pidas.', { tipo: 'instalar', texto: 'Reiniciar e instalar' }, 'atencion')
    case 'error': return v('No se pudo actualizar', e.motivo, { tipo: 'buscar', texto: 'Reintentar' }, 'peligro')
  }
}
