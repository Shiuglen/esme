// El juez de una imagen: una IA con visión de OTRA empresa mira la imagen contra la lista sacada de lo pedido y dice,
// punto por punto, si se cumple. Contesta en JSON con un esquema zod; si se salta un punto obligatorio, o contesta algo
// que no se entiende, no hay veredicto («sin-pruebas»), nunca un «sí» por omisión.
import { generateText, type LanguageModel } from 'ai'
import { z } from 'zod'
import type { Punto } from './lista'

export const ESQUEMA_VEREDICTO = z.object({
  puntos: z.array(z.object({
    id: z.number().int().optional(),
    punto: z.string().min(1),
    cumple: z.boolean(),
    porque: z.string().default(''),
  })).min(1),
})
export type Veredicto = z.infer<typeof ESQUEMA_VEREDICTO>

export const SISTEMA_JUEZ = 'Eres un revisor estricto de imágenes. No generaste esta imagen: tu trabajo es decir si cumple lo pedido, '
  + 'punto por punto, mirando solo la imagen. Ante la duda, no cumple. Para el texto, compara letra a letra. Para las cantidades, cuenta.'

/** Lo que se le pide al juez: los puntos obligatorios con su id, y que añada (sin id) lo demás que se pueda mirar. */
export function promptJuez(pedido: string, obligatorios: readonly Punto[]): string {
  return [
    `Lo que se pidió: «${pedido}»`,
    obligatorios.length
      ? `Puntos obligatorios (contesta TODOS, con su id):\n${obligatorios.map((p) => `${p.id}. ${p.punto}`).join('\n')}`
      : 'No hay puntos obligatorios: saca tú la lista.',
    'Añade, sin id, hasta 6 puntos más que se puedan comprobar mirando la imagen (objetos, posición, estilo pedido).',
    'Contesta solo con JSON: {"puntos":[{"id":1,"punto":"…","cumple":true,"porque":"…"}]}',
  ].join('\n\n')
}

/** Saca el JSON de la respuesta (aunque venga con ```json o con texto alrededor) y lo valida. */
export function leerVeredicto(texto: string): Veredicto | null {
  const sinValla = texto.replace(/```(?:json)?/g, '')
  const ini = sinValla.indexOf('{'), fin = sinValla.lastIndexOf('}')
  if (ini < 0 || fin <= ini) return null
  try {
    const r = ESQUEMA_VEREDICTO.safeParse(JSON.parse(sinValla.slice(ini, fin + 1)))
    return r.success ? r.data : null
  } catch { return null }
}

export type Juicio =
  | { ok: true; cumple: boolean; fallan: { punto: string; porque: string }[]; total: number; fichas: { entrada: number; salida: number } }
  | { ok: false; error: string; fichas: { entrada: number; salida: number } }

/** Pasa el veredicto a un juicio: cumple solo si contestó TODOS los obligatorios y todos los puntos se cumplen. */
export function juzgar(v: Veredicto | null, obligatorios: readonly Punto[], fichas = { entrada: 0, salida: 0 }): Juicio {
  if (!v) return { ok: false, error: 'el juez contestó algo que no es la lista pedida', fichas }
  const faltan = obligatorios.filter((p) => !v.puntos.some((x) => x.id === p.id))
  if (faltan.length) return { ok: false, error: `el juez se saltó ${faltan.length === 1 ? 'un punto obligatorio' : `${faltan.length} puntos obligatorios`} (${faltan.map((p) => p.punto).join(' ')})`, fichas }
  const fallan = v.puntos.filter((x) => !x.cumple).map((x) => ({ punto: x.punto, porque: x.porque }))
  return { ok: true, cumple: fallan.length === 0, fallan, total: v.puntos.length, fichas }
}

/** Llama al juez con la imagen. No lanza: un fallo de red es un juicio sin veredicto. */
/** `imagen` puede ser varias: los fotogramas de un vídeo se juzgan juntos (lo pedido no tiene que estar en cada uno). */
export async function juzgarImagen(d: { modelo: LanguageModel; imagen: Uint8Array | Uint8Array[]; mediaType: string; pedido: string; obligatorios: readonly Punto[]; abortSignal?: AbortSignal }): Promise<Juicio> {
  try {
    const r = await generateText({
      model: d.modelo, system: SISTEMA_JUEZ, maxOutputTokens: 1_500, maxRetries: 1, abortSignal: d.abortSignal,
      messages: [{ role: 'user', content: [{ type: 'text', text: promptJuez(d.pedido, d.obligatorios) }, ...(Array.isArray(d.imagen) ? d.imagen : [d.imagen]).map((data) => ({ type: 'file' as const, data, mediaType: d.mediaType }))] }],
    })
    const fichas = { entrada: r.usage.inputTokens ?? 0, salida: r.usage.outputTokens ?? 0 }
    return juzgar(leerVeredicto(r.text), d.obligatorios, fichas)
  } catch (e) {
    return { ok: false, error: `el juez no contestó (${e instanceof Error ? e.message : String(e)})`, fichas: { entrada: 0, salida: 0 } }
  }
}
