// «Tenerlos todos»: cuando algo es difícil de verdad, Esme no piensa con un solo modelo. Pregunta a la vez a otros —de
// otros proveedores primero, para que las opiniones sean independientes—, recibe lo que dice cada uno, firmado, y decide
// ella (la mezcla de agentes: varios proponen, uno agrega). Solo gratis, como toda la cascada (gratis.ts); uno que falla o
// tarda no tumba la consulta; los tokens se cuentan.
import type { LanguageModel } from 'ai'
import { GRATIS } from '../taller/gratis'

export type Generar = (o: { model: LanguageModel; system: string; prompt: string; maxOutputTokens: number; abortSignal: AbortSignal }) =>
  PromiseLike<{ text: string; usage?: { inputTokens?: number; outputTokens?: number } }>
type Modelo = { id: string; nombre: string }
export type Vista = { id: string; nombre: string; estado: 'respondio' | 'fallo' | 'tarde'; texto: string }

const MS = 90_000
const MAX_SALIDA = 900
const SISTEMA = 'Te consulta otra IA que trabaja en una tarea y quiere una segunda opinión independiente. '
  + 'Responde en español, breve y concreto: tu respuesta y por qué. Si no lo sabes, dilo; no inventes.'
const proveedor = (id: string) => id.split('/')[0]
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** A quién consultar: los gratis que no son el que ya piensa; primero uno por cada proveedor distinto, luego los demás. */
export function elegirConsultados(valores: Modelo[], actual: string, max = 3): Modelo[] {
  const gratis = valores.filter((v) => v.id !== actual && GRATIS.test(v.id))
  const out: Modelo[] = []
  const proveedores = new Set([proveedor(actual)])
  for (const v of gratis) if (out.length < max && !proveedores.has(proveedor(v.id))) { out.push(v); proveedores.add(proveedor(v.id)) }
  for (const v of gratis) if (out.length < max && !out.includes(v)) out.push(v)
  return out
}

export async function consultarModelos(o: { pregunta: string; contexto?: string; consultados: Modelo[]; hacerModelo(id: string): LanguageModel; generar: Generar; ms?: number }):
    Promise<{ texto: string; vistas: Vista[]; uso: { entrada: number; salida: number } }> {
  const uso = { entrada: 0, salida: 0 }
  if (!o.consultados.length) return { texto: 'No hay otros modelos con los que consultar ahora: hacen falta modelos gratis de tus proveedores.', vistas: [], uso }
  const ms = o.ms ?? MS
  const prompt = o.contexto ? `${o.pregunta}\n\nContexto:\n${o.contexto}` : o.pregunta
  const vistas = await Promise.all(o.consultados.map(async (m): Promise<Vista> => {
    const ac = new AbortController()
    let tarde = false
    const reloj = setTimeout(() => { tarde = true; ac.abort() }, ms)
    try {
      const r = await o.generar({ model: o.hacerModelo(m.id), system: SISTEMA, prompt, maxOutputTokens: MAX_SALIDA, abortSignal: ac.signal })
      uso.entrada += r.usage?.inputTokens ?? 0
      uso.salida += r.usage?.outputTokens ?? 0
      return { id: m.id, nombre: m.nombre, estado: 'respondio', texto: r.text.trim() }
    } catch (e) {
      return tarde ? { id: m.id, nombre: m.nombre, estado: 'tarde', texto: `no respondió a tiempo (${Math.round(ms / 1000)} s)` }
        : { id: m.id, nombre: m.nombre, estado: 'fallo', texto: mensajeDe(e) }
    } finally { clearTimeout(reloj) }
  }))
  const cuerpo = vistas.map((v) => `— ${v.nombre}: ${v.estado === 'respondio' ? v.texto : v.estado === 'tarde' ? v.texto : `falló (${v.texto})`}`).join('\n\n')
  return { texto: `Lo que dicen otros modelos (decides tú):\n\n${cuerpo}`, vistas, uso }
}
