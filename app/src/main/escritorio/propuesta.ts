// Lo que propone la IA en cada paso, con cualquier modelo con visión: se le da la captura (y el árbol de
// accesibilidad, si lo hay) y contesta con UNA acción en JSON. Vale el formato neutral, el de Anthropic y el de
// OpenAI (acciones.ts los traduce): así sirve también el modelo que no trae herramienta de ordenador.
//
// Cada paso es una llamada sin historia de imágenes: solo la captura de ahora y las últimas líneas de lo hecho. Pesa
// una imagen por paso, no todas las anteriores.
import { generateText, type LanguageModel } from 'ai'
import { leerAccionCualquiera } from './acciones'
import type { AccionEscritorio, Tamano } from './tipos'

export type Propuesta =
  | { tipo: 'accion'; accion: AccionEscritorio }
  | { tipo: 'hecho'; porque: string }
  | { tipo: 'rendirse'; porque: string }
export type EstadoPaso = {
  objetivo: string
  png: Uint8Array
  captura: Tamano
  historial: string[]
  paso: number
  maxPasos: number
  arbol?: string
  zoom?: Uint8Array                 // la zona que pidió ver, a su resolución (las coordenadas siguen siendo las de la captura)
}
export type Fichas = { entrada: number; salida: number }
export type RespuestaPaso = { propuesta: Propuesta; fichas: Fichas } | { propuesta: null; error: string; fichas: Fichas }
export type Proponedor = (e: EstadoPaso, señal?: AbortSignal) => Promise<RespuestaPaso>

export const SISTEMA_ESCRITORIO = [
  'Manejas un escritorio Linux aislado (otra pantalla, sin las sesiones de la persona) para cumplir un objetivo.',
  'Cada vez ves la captura de ahora y contestas con UNA acción, solo JSON:',
  '{"accion":{"op":"clic","x":120,"y":40}}  ops: captura (zona [x1,y1,x2,y2] para ampliar), mover, clic (boton izquierdo|derecho|central, veces 2 o 3, con "shift"), '
    + 'arrastrar (desde {x,y} hasta x,y), escribir (texto), tecla (teclas "Return", "ctrl+s"), desplazar (hacia arriba|abajo|izquierda|derecha, cantidad), esperar (ms), abrir (programa, args).',
  'Las coordenadas son píxeles de la imagen que ves. Si hay árbol de accesibilidad, puedes usar {"op":"clic","ref":"e3"}.',
  'Cuando el objetivo se vea cumplido en la captura: {"hecho":"lo que se ve que lo demuestra"}. Si no puedes: {"rendirse":"por qué"}.',
  'No escribas contraseñas ni claves: pídeselas a la persona rindiéndote.',
].join('\n')

export function promptPaso(e: EstadoPaso): string {
  return [
    `Objetivo: ${e.objetivo}`,
    `Paso ${e.paso} de ${e.maxPasos}. La captura mide ${e.captura.ancho}×${e.captura.alto}.`,
    e.historial.length ? `Lo hecho (✓ hecho, · no cambió nada, ✗ falló):\n${e.historial.join('\n')}` : 'Aún no has hecho nada.',
    ...(e.arbol ? [`Árbol de accesibilidad (ref, rol, nombre, @centro en la captura):\n${e.arbol}`] : []),
    ...(e.zoom ? ['La segunda imagen es la zona que pediste ampliar; las coordenadas siguen siendo las de la primera.'] : []),
  ].join('\n\n')
}

/** Saca la propuesta de la respuesta (aunque venga con ```json o con texto alrededor). */
export function leerPropuesta(texto: string): { ok: true; propuesta: Propuesta } | { ok: false; error: string } {
  const sinValla = texto.replace(/```(?:json)?/g, '')
  const ini = sinValla.indexOf('{'), fin = sinValla.lastIndexOf('}')
  if (ini < 0 || fin <= ini) return { ok: false, error: 'no contestaste con JSON' }
  let o: Record<string, unknown>
  try { o = JSON.parse(sinValla.slice(ini, fin + 1)) } catch { return { ok: false, error: 'el JSON no se entiende' } }
  if (!o || typeof o !== 'object') return { ok: false, error: 'el JSON no es un objeto' }
  if (typeof o.hecho === 'string' || o.hecho === true) return { ok: true, propuesta: { tipo: 'hecho', porque: typeof o.hecho === 'string' ? o.hecho : '' } }
  if (typeof o.rendirse === 'string' || o.rendirse === true) return { ok: true, propuesta: { tipo: 'rendirse', porque: typeof o.rendirse === 'string' ? o.rendirse : '' } }
  const r = leerAccionCualquiera(o.accion ?? o)
  return r.ok ? { ok: true, propuesta: { tipo: 'accion', accion: r.valor } } : { ok: false, error: r.error }
}

/** Un proponedor con un modelo con visión de cualquier proveedor. No lanza por una respuesta rara: la devuelve como
 *  error para que el bucle se lo diga en el paso siguiente. Sí lanza si se corta la señal o falla la red. */
export function proponerConModelo(modelo: LanguageModel, o: { maxOutputTokens?: number } = {}): Proponedor {
  return async (e, señal) => {
    const r = await generateText({
      model: modelo, system: SISTEMA_ESCRITORIO, maxOutputTokens: o.maxOutputTokens ?? 400, maxRetries: 1, abortSignal: señal,
      messages: [{ role: 'user', content: [
        { type: 'text', text: promptPaso(e) },
        { type: 'file', data: e.png, mediaType: 'image/png' },
        ...(e.zoom ? [{ type: 'file' as const, data: e.zoom, mediaType: 'image/png' }] : []),
      ] }],
    })
    const fichas = { entrada: r.usage.inputTokens ?? 0, salida: r.usage.outputTokens ?? 0 }
    const p = leerPropuesta(r.text)
    return p.ok ? { propuesta: p.propuesta, fichas } : { propuesta: null, error: p.error, fichas }
  }
}
