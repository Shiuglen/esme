// Lo que OpenRouter dice de tu clave (GET /api/v1/key): su tope, lo gastado y las peticiones gratis. Sin red: el fetch
// es de mentira y las respuestas copian la forma de su documentación (openrouter.ai/docs/api-reference/limits).
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alDiaOpenRouter, deOpenRouter, leerOpenRouter, OPENROUTER } from './openrouter'
import { RegistroVentanas } from './registro'

const AHORA = Date.UTC(2026, 10, 12, 22, 0, 0)   // jueves
const respuesta = (data: Record<string, unknown>) => ({
  data: {
    label: 'etiqueta-abc...xyz', limit: null, limit_reset: null, limit_remaining: null, include_byok_in_limit: false,
    budgets: [], effective_budget: null, usage: 12.5, usage_daily: 0.42, usage_weekly: 3.1, usage_monthly: 7.25,
    byok_usage: 0, is_free_tier: false, free_model_daily_requests: { used: 3, limit: 1000, remaining: 997 }, ...data,
  },
})
const presupuesto = (b: Record<string, unknown>) => ({ scope: 'key_limit', guardrail_id: null, budget_id: null, limit_usd: 20, spend_usd: 5, remaining_usd: 15, reset_interval: 'monthly', resets_at: '2026-12-01T00:00:00Z', include_byok: false, ...b })

describe('lo que OpenRouter dice de tu clave', () => {
  it('lo gastado hoy, esta semana y este mes, en dólares', () => {
    const l = deOpenRouter(respuesta({}), AHORA)!
    expect(l).toMatchObject({ fuente: 'OpenRouter', leido: AHORA, gasto: { dia: 0.42, semana: 3.1, mes: 7.25 } })
    // sin tope ni plan gratis no hay ventana que medir: se paga por uso
    expect(l.ventanas).toEqual([])
  })
  it('el tope que manda (effective_budget): lo gastado de él, cuándo se renueva y si ya corta', () => {
    expect(deOpenRouter(respuesta({ effective_budget: presupuesto({}) }), AHORA)!.ventanas).toEqual([
      { clase: 'mes', usado: 25, renueva: Date.UTC(2026, 11, 1), agotada: false, de: 20, unidad: 'usd' },
    ])
    const diario = deOpenRouter(respuesta({ effective_budget: presupuesto({ reset_interval: 'daily', spend_usd: 2, limit_usd: 2, remaining_usd: 0, resets_at: '2026-11-13T00:00:00Z' }) }), AHORA)!
    expect(diario.ventanas).toEqual([{ clase: 'dia', usado: 100, renueva: Date.UTC(2026, 10, 13), agotada: true, de: 2, unidad: 'usd' }])
    // un tope que no se renueva es un límite: corta y no vuelve solo
    expect(deOpenRouter(respuesta({ effective_budget: presupuesto({ reset_interval: null, resets_at: null }) }), AHORA)!.ventanas)
      .toEqual([{ clase: 'limite', usado: 25, renueva: null, agotada: false, de: 20, unidad: 'usd' }])
    expect(deOpenRouter(respuesta({ effective_budget: presupuesto({ reset_interval: 'weekly', resets_at: '2026-11-16T00:00:00Z' }) }), AHORA)!.ventanas[0].clase).toBe('semana')
    // lo gastado manda; si falta lo que queda, se deduce de lo gastado, no al revés
    expect(deOpenRouter(respuesta({ effective_budget: presupuesto({ remaining_usd: undefined }) }), AHORA)!.ventanas[0]).toMatchObject({ usado: 25, agotada: false })
  })
  it('sin effective_budget, el tope de la clave: la renovación se calcula en UTC, como la cuenta OpenRouter', () => {
    const tope = (limit_reset: string | null) => deOpenRouter(respuesta({ limit: 20, limit_remaining: 5, limit_reset }), AHORA)!.ventanas[0]
    expect(tope('monthly')).toEqual({ clase: 'mes', usado: 75, renueva: Date.UTC(2026, 11, 1), agotada: false, de: 20, unidad: 'usd' })
    expect(tope('weekly')).toEqual({ clase: 'semana', usado: 75, renueva: Date.UTC(2026, 10, 16), agotada: false, de: 20, unidad: 'usd' })
    expect(tope('daily')).toEqual({ clase: 'dia', usado: 75, renueva: Date.UTC(2026, 10, 13), agotada: false, de: 20, unidad: 'usd' })
    expect(tope(null)).toEqual({ clase: 'limite', usado: 75, renueva: null, agotada: false, de: 20, unidad: 'usd' })
    expect(deOpenRouter(respuesta({ limit: 20, limit_remaining: 0, limit_reset: null }), AHORA)!.ventanas[0].agotada).toBe(true)
  })
  it('a quien no ha pagado nunca, las peticiones gratis de hoy, contadas', () => {
    const l = deOpenRouter(respuesta({ is_free_tier: true, free_model_daily_requests: { used: 13, limit: 50, remaining: 37 } }), AHORA)!
    expect(l.ventanas).toEqual([{ clase: 'gratis', usado: 26, renueva: Date.UTC(2026, 10, 13), agotada: false, de: 50 }])
    const sinNada = deOpenRouter(respuesta({ is_free_tier: true, free_model_daily_requests: { used: 50, limit: 50, remaining: 0 } }), AHORA)!
    expect(sinNada.ventanas[0].agotada).toBe(true)
    // quien ya pagó tiene mil al día: no es lo que le aprieta, no se enseña
    expect(deOpenRouter(respuesta({}), AHORA)!.ventanas.some((v) => v.clase === 'gratis')).toBe(false)
  })
  it('nunca guarda la etiqueta (es tu clave recortada) ni nada que no sean cifras y horas', () => {
    const l = deOpenRouter(respuesta({ effective_budget: presupuesto({}) }), AHORA)
    expect(JSON.stringify(l)).not.toMatch(/etiqueta|abc|label/)
  })
  it('lo que no tiene forma de respuesta no es una lectura', () => {
    for (const malo of [null, 'hola', {}, { data: null }, { data: [] }, { data: { usage_daily: 'mucho' } }]) expect(deOpenRouter(malo, AHORA)).toBeNull()
    // cifras raras se descartan: nada negativo ni infinito
    expect(deOpenRouter(respuesta({ usage_daily: -1 }), AHORA)!.gasto?.dia).toBeUndefined()
  })
})

describe('preguntarle a OpenRouter por tu clave', () => {
  const finge = (status: number, cuerpo: unknown) => {
    const vistas: { url: string; auth: string | undefined }[] = []
    const f = (async (url: string, init?: RequestInit) => {
      vistas.push({ url, auth: (init?.headers as Record<string, string> | undefined)?.Authorization })
      return new Response(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status })
    }) as unknown as typeof fetch
    return { f, vistas }
  }
  it('pregunta por la clave misma, con la clave, y lee la respuesta', async () => {
    const { f, vistas } = finge(200, respuesta({}))
    const l = await leerOpenRouter('clave-de-prueba', f, AHORA)
    expect(vistas).toEqual([{ url: 'https://openrouter.ai/api/v1/key', auth: 'Bearer clave-de-prueba' }])
    expect(l?.gasto).toEqual({ dia: 0.42, semana: 3.1, mes: 7.25 })
  })
  it('si no contesta bien, no hay lectura (ni se inventa ni lanza)', async () => {
    expect(await leerOpenRouter('k', finge(401, { error: 'no' }).f, AHORA)).toBeNull()
    expect(await leerOpenRouter('k', finge(200, 'no es json').f, AHORA)).toBeNull()
    const caida = (async () => { throw new Error('sin red') }) as unknown as typeof fetch
    expect(await leerOpenRouter('k', caida, AHORA)).toBeNull()
  })
})

describe('tener al día lo que OpenRouter dice de tu clave', () => {
  const registro = () => new RegistroVentanas(join(mkdtempSync(join(tmpdir(), 'esme-or-')), 'conexiones.json'))
  const contador = (status = 200) => {
    let veces = 0
    const f = (async () => { veces++; await new Promise((r) => setTimeout(r, 5)); return new Response(JSON.stringify(respuesta({})), { status }) }) as unknown as typeof fetch
    return { f, veces: () => veces }
  }
  it('pregunta si lo guardado es viejo, lo guarda donde lo busca el Taller y, si es reciente, no vuelve a preguntar', async () => {
    const r = registro(), c = contador()
    const l = await alDiaOpenRouter(r, () => 'k', 60_000, AHORA, 1000, c.f)
    expect(l?.gasto?.dia).toBe(0.42)
    expect(r.leer()[OPENROUTER]?.leido).toBe(AHORA)
    await alDiaOpenRouter(r, () => 'k', 60_000, AHORA + 30_000, 1000, c.f)
    expect(c.veces()).toBe(1)
    await alDiaOpenRouter(r, () => 'k', 60_000, AHORA + 61_000, 1000, c.f)
    expect(c.veces()).toBe(2)
  })
  it('sin clave no pregunta; si a la vez lo piden el panel y el Taller, una sola pregunta; si falla, queda lo que había', async () => {
    const r = registro(), c = contador()
    expect(await alDiaOpenRouter(r, () => undefined, 0, AHORA, 1000, c.f)).toBeUndefined()
    expect(c.veces()).toBe(0)
    await Promise.all([alDiaOpenRouter(r, () => 'k', 0, AHORA, 1000, c.f), alDiaOpenRouter(r, () => 'k', 0, AHORA, 1000, c.f)])
    expect(c.veces()).toBe(1)
    const mal = contador(500)
    expect((await alDiaOpenRouter(r, () => 'k', 0, AHORA + 1, 1000, mal.f))?.leido).toBe(AHORA)
  })
})
