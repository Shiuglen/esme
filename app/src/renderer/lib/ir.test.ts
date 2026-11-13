import { afterEach, describe, expect, it, vi } from 'vitest'
import { irA, tomarPestana } from './ir'

describe('ir a un sitio', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it('avisa a la app y guarda la pestaña pedida para quien la tome, una sola vez', () => {
    const vistos: unknown[] = []
    vi.stubGlobal('dispatchEvent', (e: CustomEvent) => { vistos.push(e.detail); return true })
    irA({ seccion: 'ajustes', pestana: 'cuenta' })
    expect(vistos).toEqual([{ seccion: 'ajustes', pestana: 'cuenta' }])
    expect(tomarPestana('memoria')).toBeNull()
    expect(tomarPestana('ajustes')).toBe('cuenta')
    expect(tomarPestana('ajustes')).toBeNull()
  })
  it('ir sin pestaña olvida una pedida antes', () => {
    vi.stubGlobal('dispatchEvent', () => true)
    irA({ seccion: 'ajustes', pestana: 'cuenta' })
    irA({ seccion: 'ajustes' })
    expect(tomarPestana('ajustes')).toBeNull()
  })
})
