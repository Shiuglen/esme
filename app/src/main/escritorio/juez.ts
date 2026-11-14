// El juez de la pantalla: una IA con visión de OTRA empresa (la eligen `elegirJuez` de medios/matriz.ts) mira la
// captura final y dice si el objetivo se cumple. Contesta JSON con un esquema zod de tres salidas: se cumple, no, o no
// se sabe. Lo que no se entiende es «no se sabe», nunca un «sí» por omisión. No lanza: un fallo de red tampoco es un sí.
import { generateText, type LanguageModel } from 'ai'
import { z } from 'zod'
import type { Veredicto } from './tipos'

export const ESQUEMA_JUICIO = z.object({
  veredicto: z.enum(['se-cumple', 'no', 'no-se-sabe']),
  porque: z.string().default(''),
})

export const SISTEMA_JUEZ_PANTALLA = 'Eres un revisor estricto. Otra IA ha manejado un ordenador para cumplir un objetivo; tú no lo hiciste. '
  + 'Mirando solo la captura de la pantalla, di si el objetivo se cumple. Ante la duda, «no-se-sabe». Para el texto, compara letra a letra.'

export const promptJuezPantalla = (objetivo: string) =>
  `El objetivo: «${objetivo}»\n\nContesta solo con JSON: {"veredicto":"se-cumple"|"no"|"no-se-sabe","porque":"lo que ves que lo demuestra"}`

/** Saca el JSON de la respuesta (aunque venga con ```json o con texto alrededor) y lo valida. */
export function leerJuicio(texto: string): { veredicto: Veredicto; porque: string } | null {
  const sinValla = texto.replace(/```(?:json)?/g, '')
  const ini = sinValla.indexOf('{'), fin = sinValla.lastIndexOf('}')
  if (ini < 0 || fin <= ini) return null
  try {
    const r = ESQUEMA_JUICIO.safeParse(JSON.parse(sinValla.slice(ini, fin + 1)))
    return r.success ? r.data : null
  } catch { return null }
}

export type JuezPantalla = { modelo: LanguageModel; nombre: string }
export type JuicioPantalla = { veredicto: Veredicto; porque: string; fichas: { entrada: number; salida: number } }

export async function juzgarPantalla(d: { juez: JuezPantalla; png: Uint8Array; objetivo: string; abortSignal?: AbortSignal }): Promise<JuicioPantalla> {
  try {
    const r = await generateText({
      model: d.juez.modelo, system: SISTEMA_JUEZ_PANTALLA, maxOutputTokens: 400, maxRetries: 1, abortSignal: d.abortSignal,
      messages: [{ role: 'user', content: [{ type: 'text', text: promptJuezPantalla(d.objetivo) }, { type: 'file', data: d.png, mediaType: 'image/png' }] }],
    })
    const fichas = { entrada: r.usage.inputTokens ?? 0, salida: r.usage.outputTokens ?? 0 }
    const j = leerJuicio(r.text)
    return j ? { ...j, fichas } : { veredicto: 'no-se-sabe', porque: 'el juez contestó algo que no es un veredicto', fichas }
  } catch (e) {
    return { veredicto: 'no-se-sabe', porque: `el juez no contestó (${e instanceof Error ? e.message : String(e)})`, fichas: { entrada: 0, salida: 0 } }
  }
}
