import { describe, expect, it } from 'vitest'
import { LOCAL, MODELOS_MEDIOS, disponibles, elegir, elegirJuez, elegirOido, empresaDe, estimar, matriz, type ModeloMedio } from './matriz'

const m = (proveedor: string, modelo: string, tipo: ModeloMedio['tipo'], usd: number | null, por: 'imagen' | 'minuto' | 'segundo' = 'imagen'): ModeloMedio =>
  ({ proveedor, modelo, tipo, nombre: modelo, precio: usd === null ? null : { usd, por } })

describe('la matriz', () => {
  it('solo enseña lo de los proveedores conectados', () => {
    const x = matriz(['google'])
    expect(x.imagen.every((y) => y.proveedor === 'google')).toBe(true)
    expect(x.video.length).toBeGreaterThan(0)
    expect(matriz(['openai']).video).toEqual([])
    expect(matriz(['anthropic']).imagen).toEqual([])
    expect(disponibles([LOCAL]).map((y) => y.tipo).sort()).toEqual(['transcripcion', 'voz'])
  })
  it('cada modelo de la tabla tiene tipo conocido y precio positivo o desconocido', () => {
    for (const x of MODELOS_MEDIOS) {
      expect(['imagen', 'voz', 'transcripcion', 'video']).toContain(x.tipo)
      if (x.precio) expect(x.precio.usd).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('el precio antes de gastar', () => {
  it('por imagen, por minuto (desde las letras o los segundos) y por segundo', () => {
    expect(estimar(m('a', 'x', 'imagen', 0.04), { imagenes: 3 })).toBeCloseTo(0.12)
    expect(estimar(m('a', 'x', 'voz', 0.015, 'minuto'), { letras: 1800 })).toBeCloseTo(0.03)
    expect(estimar(m('a', 'x', 'transcripcion', 0.006, 'minuto'), { segundos: 30 })).toBeCloseTo(0.003)
    expect(estimar(m('a', 'x', 'video', 0.15, 'segundo'), { segundos: 8 })).toBeCloseTo(1.2)
    expect(estimar(m('a', 'x', 'imagen', null), { imagenes: 1 })).toBeNull()
  })
})

describe('la elección neutral', () => {
  const ops = [m('google', 'g', 'imagen', 0.039), m('openai', 'caro', 'imagen', 0.042), m('openai', 'barato', 'imagen', 0.011), m('rara', 'sin-precio', 'imagen', null)]
  it('sin preferencia, la más barata que lo hace, y lo sin precio al final', () => {
    expect(elegir('imagen', ops)).toMatchObject({ ok: true, modelo: { modelo: 'barato' } })
    expect(elegir('imagen', [ops[3], ops[0]])).toMatchObject({ ok: true, modelo: { modelo: 'g' } })
  })
  it('lo que eliges manda, aunque sea más caro', () => {
    expect(elegir('imagen', ops, { proveedor: 'google' })).toMatchObject({ ok: true, modelo: { modelo: 'g' } })
    expect(elegir('imagen', ops, { modelo: 'caro' })).toMatchObject({ ok: true, modelo: { modelo: 'caro' } })
    expect(elegir('imagen', ops, { proveedor: 'xai' })).toMatchObject({ ok: false })
  })
  it('evita lo que se le dice y explica qué conectar si no hay nada', () => {
    expect(elegir('imagen', ops, { evitar: ['openai'] })).toMatchObject({ ok: true, modelo: { modelo: 'g' } })
    const r = elegir('video', ops)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/Google/)
  })
})

describe('quién comprueba', () => {
  const oidos = [m('openai', 'w', 'transcripcion', 0.006, 'minuto'), m(LOCAL, 'l', 'transcripcion', 0, 'minuto'), m('google', 't', 'transcripcion', null)]
  it('la voz la vuelve a oír otro proveedor, el más barato', () => {
    expect(elegirOido({ proveedor: 'openai' }, oidos)).toEqual({ modelo: oidos[1], otroProveedor: true })
    expect(elegirOido({ proveedor: LOCAL }, oidos)).toEqual({ modelo: oidos[0], otroProveedor: true })
  })
  it('si solo hay el mismo proveedor, otro modelo suyo, y se dice; sin oído, nadie', () => {
    expect(elegirOido({ proveedor: 'openai' }, [oidos[0]])).toEqual({ modelo: oidos[0], otroProveedor: false })
    expect(elegirOido({ proveedor: 'openai' }, [])).toBeNull()
  })
  it('la empresa sale del modelo aunque llegue por un intermediario', () => {
    expect(empresaDe('openrouter/openai/gpt-4o')).toBe('openai')
    expect(empresaDe('anthropic/claude-sonnet-4')).toBe('anthropic')
  })
  it('el juez de una imagen es de otra empresa y ve imágenes', () => {
    const modelos = [{ id: 'openai/gpt-4o' }, { id: 'openrouter/openai/gpt-4o-mini' }, { id: 'deepseek/deepseek-chat' }, { id: 'anthropic/claude-haiku' }, { id: 'groq/llama' }]
    const ve = (id: string) => (id.includes('deepseek') ? false : id.includes('claude') ? true : undefined)
    expect(elegirJuez(modelos, 'openai', ve)).toEqual({ id: 'anthropic/claude-haiku' })
    expect(elegirJuez(modelos.slice(0, 3), 'openai', ve)).toBeNull()
    expect(elegirJuez([{ id: 'groq/llama' }], 'openai', ve)).toEqual({ id: 'groq/llama' })   // no se sabe: vale si no hay otra
  })
})
