// esme-acp, Fase 0 (docs/superpowers/specs/2026-10-25-esme-agente-acp-design.md): la traducción entre lo que un editor
// dice por ACP y la puerta del Taller (daimon/taller_cola.py). Pura y sin red. El adaptador de verdad (Fase 1) la usará,
// y no se construye sin la aprobación del creador: es una puerta hacia fuera.
import type { ContentBlock, StopReason } from '@agentclientprotocol/sdk'

// Los mismos topes y los mismos mensajes que la cola: lo que el cerebro rechazaría se dice antes, y con sus palabras.
export const MIN_TEXTO = 20
export const MAX_TEXTO = 20_000
export const MAX_TITULO = 120

export type Encargo = { texto: string; titulo: string; origen: string }
export type EstadoEncargo = 'pendiente' | 'aceptado' | 'rechazado' | 'caducado'

const CORTO = `Con más detalle: mínimo ${MIN_TEXTO} caracteres.`
const LARGO = `Encargo de más: hasta ${MAX_TEXTO} caracteres (es el tope del Taller).`

const origenDe = (editor?: string) => {
  const limpio = (editor ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30)
  return limpio ? `acp:${limpio}` : 'acp'
}

/** Lo que un bloque que no es la orden aporta como contexto. `compacto` cita los recursos por su ruta en vez de copiarlos. */
function contexto(b: ContentBlock, compacto: boolean): string | null {
  switch (b.type) {
    case 'text': return null
    case 'resource_link': return `Fichero: ${b.name} (${b.uri})`
    case 'resource': {
      const r = b.resource
      if (!('text' in r)) return `Un recurso binario adjunto (${r.uri}), que la puerta del Taller aún no lleva`
      return compacto ? `Fichero ${r.uri} (su contenido no cabe en la puerta: ábrelo en el proyecto)` : `Contenido de ${r.uri}:\n${r.text}`
    }
    case 'image': return 'Una imagen adjunta, que la puerta del Taller aún no lleva'
    case 'audio': return 'Un audio adjunto, que la puerta del Taller aún no lleva'
    default: return null
  }
}

/** El prompt de un editor hecho encargo para la puerta del Taller. La orden son los bloques de texto; el resto es contexto,
 *  y nada se pierde en silencio. El mínimo se mide sobre la orden: el contexto no convierte un «hazlo» en un encargo. */
export function encargoDesdePrompt(prompt: ContentBlock[], o: { editor?: string; cwd?: string } = {}): { ok: true; encargo: Encargo } | { ok: false; error: string } {
  const orden = prompt.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n\n').trim()
  if (orden.length < MIN_TEXTO) return { ok: false, error: CORTO }
  if (orden.length > MAX_TEXTO) return { ok: false, error: LARGO }
  const proyecto = o.cwd ? [`En el proyecto abierto en el editor: ${o.cwd}`] : []
  const componer = (compacto: boolean) =>
    [orden, ...prompt.map((b) => contexto(b, compacto)).filter((x): x is string => x !== null), ...proyecto].join('\n\n')
  let texto = componer(false)
  if (texto.length > MAX_TEXTO) texto = componer(true)   // si un recurso no cabe, se cita en vez de tirar el encargo
  if (texto.length > MAX_TEXTO) return { ok: false, error: LARGO }
  const titulo = (orden.split('\n').find((l) => l.trim()) ?? '').trim().slice(0, MAX_TITULO)
  return { ok: true, encargo: { texto, titulo, origen: origenDe(o.editor) } }
}

/** Lo que el editor muestra en cada momento de la vida del encargo, y si el turno de ACP termina y cómo. El turno solo
 *  sigue abierto mientras espera tu decisión: lo demás lo cierra, con trabajo (aceptado) o sin él. */
export function actualizacionDeEncargo(e: { estado: EstadoEncargo } | { error: string }): { texto: string; fin?: StopReason } {
  if ('error' in e) return { texto: `La puerta de Esme no lo aceptó: ${e.error}`, fin: 'refusal' }
  switch (e.estado) {
    case 'pendiente': return { texto: 'Encargo enviado a Esme. Espera tu aprobación en la app: nada se hace sin ti.' }
    case 'aceptado': return { texto: 'Aceptado: Esme lo está haciendo en su Taller; síguelo en la app.', fin: 'end_turn' }
    case 'rechazado': return { texto: 'No lo aprobaste en la app: no se hizo nada.', fin: 'refusal' }
    case 'caducado': return { texto: 'Nadie lo aprobó en 24 horas y caducó: no se hizo nada.', fin: 'end_turn' }
  }
}
