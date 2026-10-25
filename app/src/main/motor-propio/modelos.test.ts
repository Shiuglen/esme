import { describe, expect, it } from 'vitest'
import type { ProveedorCatalogo } from '../catalogo/modelsdev'
import { gratisDeOtroProveedor } from '../taller/gratis'
import { modeloDeId, modelosParaEsme } from './modelos'

const modelo = (id: string, o: { herramientas?: boolean; gratis?: boolean; contexto?: number } = {}) => ({ id, nombre: id.split('/').pop()!, proveedor: '', contexto: o.contexto ?? 128_000, salida: 8000,
  coste: { entrada: o.gratis ? 0 : 1, salida: o.gratis ? 0 : 2 }, herramientas: o.herramientas ?? true, razonamiento: false, modalidades: ['text'], pesosAbiertos: true, gratis: o.gratis ?? false })
const CATALOGO: ProveedorCatalogo[] = [
  { id: 'openrouter', nombre: 'OpenRouter', env: [], modelos: [modelo('qwen/qwen3-coder:free', { gratis: true }), modelo('anthropic/claude-x'), modelo('meta/sin-herramientas:free', { gratis: true, herramientas: false })] },
  { id: 'cerebras', nombre: 'Cerebras', env: [], modelos: [modelo('llama3.1-8b', { gratis: true, contexto: 32_000 })] },
  { id: 'google', nombre: 'Google', env: [], modelos: [modelo('gemini-2.5-flash', { contexto: 1_000_000 })] },
  { id: 'mistral', nombre: 'Mistral', env: [], modelos: [modelo('codestral')] },
]

describe('los modelos con los que Esme trabaja', () => {
  const lista = modelosParaEsme(CATALOGO, (p) => p !== 'mistral')   // de Mistral no tienes clave
  it('solo los que admiten herramientas, de proveedores que puedes usar; lo gratis primero; ids «proveedor/modelo»', () => {
    expect(lista.map((m) => m.id)).toEqual(['openrouter/qwen/qwen3-coder:free', 'cerebras/llama3.1-8b#gratis', 'google/gemini-2.5-flash', 'openrouter/anthropic/claude-x'])
    expect(lista[1].nombre).toBe('llama3.1-8b (gratis) · Cerebras')
  })
  it('el id se vuelve proveedor y modelo de verdad (sin la marca de gratis)', () => {
    expect(modeloDeId('openrouter/qwen/qwen3-coder:free')).toEqual({ proveedor: 'openrouter', modelo: 'qwen/qwen3-coder:free' })
    expect(modeloDeId('cerebras/llama3.1-8b#gratis')).toEqual({ proveedor: 'cerebras', modelo: 'llama3.1-8b' })
  })
  it('una sola verdad con el Taller: si se agota la cuenta de OpenRouter, su regla salta al gratis de OTRO proveedor que marca el catálogo', () => {
    const opciones = [{ id: 'model', nombre: 'Modelo', actual: 'openrouter/qwen/qwen3-coder:free', valores: lista }]
    expect(gratisDeOtroProveedor(opciones, new Set(['openrouter/qwen/qwen3-coder:free']))).toBe('cerebras/llama3.1-8b#gratis')
  })
})
