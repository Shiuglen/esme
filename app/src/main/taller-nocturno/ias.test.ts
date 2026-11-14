import { describe, expect, it } from 'vitest'
import type { ModeloCatalogo, ProveedorCatalogo } from '../catalogo/modelsdev'
import { modeloDeId } from '../motor-propio/modelos'
import { iasDeNoche } from './ias'

const modelo = (id: string, x: Partial<ModeloCatalogo> = {}): ModeloCatalogo => ({ id, nombre: id, proveedor: 'p', contexto: 1000, salida: 0,
  coste: { entrada: 1, salida: 2 }, herramientas: true, razonamiento: false, modalidades: ['text'], pesosAbiertos: false, gratis: false, ...x })
const proveedor = (id: string, modelos: ModeloCatalogo[]): ProveedorCatalogo => ({ id, nombre: id.toUpperCase(), env: [], modelos })

describe('iasDeNoche', () => {
  const catalogo = [
    proveedor('openrouter', [modelo('qwen/qwen3-coder:free', { coste: { entrada: 0, salida: 0 } }), modelo('anthropic/claude-opus'), modelo('meta/llama', { gratis: true, contexto: 9000 }),
      modelo('qwen/sin-herramientas:free', { herramientas: false })]),
    proveedor('anthropic', [modelo('claude-haiku')]),
    proveedor('llamacpp', [modelo('qwen3.6-35b-a3b', { coste: { entrada: 0, salida: 0 }, contexto: 500 })]),
    proveedor('ollama', [modelo('qwen3')]),
  ]
  const conexiones = [{ id: 'openrouter', local: false, conectada: true }, { id: 'anthropic', local: false, conectada: true },
    { id: 'llamacpp', local: true, conectada: true }, { id: 'ollama', local: true, conectada: false }]

  it('solo lo gratis y lo de tu ordenador que esté conectado ahora; nada de pago, nada sin herramientas', () => {
    expect(iasDeNoche(catalogo, conexiones).map((i) => i.id)).toEqual(['llamacpp/qwen3.6-35b-a3b#gratis', 'openrouter/meta/llama#gratis', 'openrouter/qwen/qwen3-coder:free'])
  })
  it('lo de tu ordenador va primero (no tiene cuota) y se dice de dónde es cada una', () => {
    const [local, , gratis] = iasDeNoche(catalogo, conexiones)
    expect(local).toEqual({ id: 'llamacpp/qwen3.6-35b-a3b#gratis', nombre: 'qwen3.6-35b-a3b · LLAMACPP (en tu ordenador)', local: true })
    expect(gratis).toMatchObject({ nombre: 'qwen/qwen3-coder:free · OPENROUTER (gratis)', local: false })
  })
  it('la marca de gratis no llega al proveedor', () => {
    expect(modeloDeId('openrouter/meta/llama#gratis')).toEqual({ proveedor: 'openrouter', modelo: 'meta/llama' })
  })
  it('sin conexiones, ninguna', () => {
    expect(iasDeNoche(catalogo, [])).toEqual([])
  })
})
