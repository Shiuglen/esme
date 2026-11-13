// El razonamiento de un nivel, puesto en cada llamada de la IA propia (13-nov-2026). Si el proveedor lo rechaza (un 400
// o un 422 que habla de razonamiento, esfuerzo o pensamiento), se repite la misma llamada sin él y ese modelo no lo vuelve
// a recibir mientras Esme esté abierta: subir el nivel nunca puede romper una tarea que sin él funcionaba.
import { APICallError, wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from 'ai'
import type { Traduccion } from './proveedores'

type ModeloV4 = Parameters<typeof wrapLanguageModel>[0]['model']
type Params = Parameters<NonNullable<LanguageModelMiddleware['transformParams']>>[0]['params']

/** Los modelos («proveedor/modelo») que rechazaron el razonamiento en esta sesión de Esme. */
const rechazan = new Set<string>()
export const olvidarRechazos = (): void => rechazan.clear()
export const rechazaEsfuerzo = (clave: string): boolean => rechazan.has(clave)

const PALABRAS = /reason|effort|think|budget/i
export function rechazoDeEsfuerzo(e: unknown): boolean {
  if (!APICallError.isInstance(e)) return false
  if (e.statusCode !== 400 && e.statusCode !== 422) return false
  return PALABRAS.test(`${e.message} ${e.responseBody ?? ''}`)
}

function conRazonamiento(p: Params, t: Traduccion): Params {
  const opciones = { ...(p.providerOptions ?? {}) }
  for (const [k, v] of Object.entries(t.providerOptions ?? {})) opciones[k] = { ...(opciones[k] ?? {}), ...v } as never
  return { ...p, ...(t.reasoning && p.reasoning === undefined ? { reasoning: t.reasoning } : {}), ...(t.providerOptions ? { providerOptions: opciones } : {}) }
}

function sinRazonamiento(p: Params, t: Traduccion): Params {
  const { reasoning: _quitado, ...resto } = p
  if (!t.providerOptions || !p.providerOptions) return resto
  const opciones = { ...p.providerOptions }
  for (const [k, v] of Object.entries(t.providerOptions)) {
    const propias = { ...(opciones[k] ?? {}) } as Record<string, unknown>
    for (const clave of Object.keys(v)) delete propias[clave]
    opciones[k] = propias as never
  }
  return { ...resto, providerOptions: opciones }
}

/** El modelo con el razonamiento del nivel. Sin nada que mandar, el mismo modelo, sin envoltorio. */
export function conEsfuerzo(modelo: LanguageModel, t: Traduccion, clave: string): LanguageModel {
  if ((!t.reasoning && !t.providerOptions) || typeof modelo !== 'object' || modelo === null) return modelo
  const base = modelo as ModeloV4
  return wrapLanguageModel({
    model: base,
    middleware: {
      transformParams: async ({ params }) => (rechazan.has(clave) ? params : conRazonamiento(params, t)),
      wrapGenerate: async ({ doGenerate, params, model }) => {
        try { return await doGenerate() } catch (e) {
          if (rechazan.has(clave) || !rechazoDeEsfuerzo(e)) throw e
          rechazan.add(clave)
          return model.doGenerate(sinRazonamiento(params, t))
        }
      },
      wrapStream: async ({ doStream, params, model }) => {
        try { return await doStream() } catch (e) {
          if (rechazan.has(clave) || !rechazoDeEsfuerzo(e)) throw e
          rechazan.add(clave)
          return model.doStream(sinRazonamiento(params, t))
        }
      },
    },
  }) as LanguageModel
}
