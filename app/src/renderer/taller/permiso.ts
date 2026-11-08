// Las opciones de un permiso con una sola verdad para toda la app: el motor manda las suyas en su orden y en su idioma
// («Yes, and bypass permissions» podía acabar siendo el botón principal en Hoy). Aquí se ordenan por lo que hacen, se
// nombran en español y solo «permitir una vez» se rellena; el nombre del motor queda como pista.
const PERMISO: Record<string, string> = { allow_once: 'Permitir', allow_always: 'Permitir siempre', reject_once: 'Rechazar', reject_always: 'Rechazar siempre' }
const ORDEN = ['allow_once', 'allow_always', 'reject_once', 'reject_always']
const orden = (tipo: string) => ORDEN.indexOf(tipo) + 1 || 9

export type OpcionPermiso = { id: string; etiqueta: string; pista: string; tipo: string; principal: boolean; rechaza: boolean; siempre: boolean }
export function opcionesDePermiso(opciones: { id: string; nombre: string; tipo: string }[]): OpcionPermiso[] {
  return [...opciones].sort((a, b) => orden(a.tipo) - orden(b.tipo)).map((o) => ({
    id: o.id, tipo: o.tipo, etiqueta: PERMISO[o.tipo] ?? o.nombre, pista: o.nombre,
    principal: o.tipo === 'allow_once', rechaza: o.tipo.startsWith('reject'), siempre: o.tipo.endsWith('_always'),
  }))
}
