// Tests del registro de uso, el presupuesto y la previsión de cuotas.
import { describe, it, expect } from 'vitest'
import { mkdtempSync, appendFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { costeDe, nombresDe, personaDe, pesoDe, PESOS, RegistroUso, evaluarPresupuesto, preverCuota, type Consumo } from './registro'

const precio = { coste: { entrada: 3, salida: 15, cacheLectura: 0.3, cacheEscritura: 3.75 } }
const base: Consumo = { ts: 0, proveedor: 'anthropic', modelo: 'sonnet', entrada: 1_000_000, salida: 100_000, origen: 'chat' }
const arch = () => join(mkdtempSync(join(tmpdir(), 'uso-')), 'uso.jsonl')

describe('costeDe', () => {
  it('sin caché', () => expect(costeDe(base, precio)).toBeCloseTo(3 + 1.5))
  it('con caché', () => expect(costeDe({ ...base, cacheLectura: 1_000_000, cacheEscritura: 1_000_000 }, precio)).toBeCloseTo(4.5 + 0.3 + 3.75))
  it('si falta el coste de caché cuenta como entrada', () => {
    const p = { coste: { entrada: 2, salida: 10 } }
    expect(costeDe({ ...base, entrada: 0, salida: 0, cacheLectura: 1_000_000, cacheEscritura: 500_000 }, p)).toBeCloseTo(3)
  })
  it('sin modelo o con datos raros: 0, nunca NaN', () => {
    expect(costeDe(base)).toBe(0)
    expect(costeDe({ ...base, entrada: NaN, salida: undefined as never }, precio)).toBe(0)
  })
  it('el coste directo del motor manda sobre el catálogo, y sin USD honesto es 0', () => {
    expect(costeDe({ ...base, costeDirecto: { cantidad: 0.02, moneda: 'USD' } }, precio)).toBeCloseTo(0.02)
    expect(costeDe({ ...base, costeDirecto: { cantidad: 5, moneda: 'EUR' } }, precio)).toBe(0)
    expect(costeDe({ ...base, costeDirecto: { cantidad: NaN, moneda: 'USD' } }, precio)).toBe(0)
  })
})

describe('RegistroUso', () => {
  it('anota y lee, ignorando líneas corruptas y la última a medio escribir', () => {
    const a = arch(), r = new RegistroUso(a)
    r.anotar({ ...base, ts: 10 }); r.anotar({ ...base, ts: 20 })
    appendFileSync(a, 'esto no es json\n')
    appendFileSync(a, '{"ts":30,"proveedor":"x"')   // corte de luz, sin salto de línea
    expect(r.leer().map(c => c.ts)).toEqual([10, 20])
    r.anotar({ ...base, ts: 40 })                   // sigue pudiendo anotar tras una línea rota
    expect(new RegistroUso(a).leer().map(c => c.ts)).toEqual([10, 20, 40])
    expect(r.leer(15, 30).map(c => c.ts)).toEqual([20])
  })
  it('archivo inexistente: lista vacía', () => expect(new RegistroUso(arch()).leer()).toEqual([]))
  it('resumen agrupado por modelo y por día, con precio desconocido a 0', () => {
    const r = new RegistroUso(arch())
    const d1 = new Date(2026, 9, 1, 10).getTime(), d2 = new Date(2026, 9, 2, 23).getTime()
    r.anotar({ ...base, ts: d1 })
    r.anotar({ ...base, ts: d2, entrada: 0, salida: 1_000_000, ahorradosMemoria: 500 })
    r.anotar({ ...base, ts: d2, proveedor: 'raro', modelo: 'x', entrada: 10, salida: 10, ahorradosMemoria: 100 })
    const res = r.resumen({ desde: 0, hasta: Date.now(), precio: (p, m) => (p === 'anthropic' && m === 'sonnet' ? precio : undefined) })
    expect(res.costeUSD).toBeCloseTo(4.5 + 15)
    expect(res.tokens).toBe(1_100_000 + 1_000_000 + 20)
    expect(res.ahorradosMemoria).toBe(600)
    expect(res.porModelo[0]).toMatchObject({ proveedor: 'anthropic', modelo: 'sonnet', llamadas: 2 })
    expect(res.porModelo[0].costeUSD).toBeCloseTo(19.5)
    expect(res.porModelo[1]).toMatchObject({ proveedor: 'raro', costeUSD: 0, llamadas: 1 })
    expect(res.porDia.map(d => d.dia)).toEqual(['2026-10-01', '2026-10-02'])
    expect(res.porDia[0].costeUSD).toBeCloseTo(4.5)
    expect(Number.isNaN(res.costeUSD)).toBe(false)
  })
  it('las historias del Taller: cada tarea una fila con titulo, motor, turnos y orden del último turno', () => {
    const r = new RegistroUso(arch())
    const temprano = new Date(2026, 9, 1, 10).getTime(), tarde = new Date(2026, 9, 1, 12).getTime()
    r.anotar({ ts: temprano, proveedor: 'qwen-code', modelo: 'poolside/laguna-s-2.1:free', entrada: 1000, salida: 100, origen: 'taller', tarea: 'aaa11111', titulo: 'primer cuento' })
    r.anotar({ ts: tarde, proveedor: 'qwen-code', modelo: 'poolside/laguna-s-2.1:free', entrada: 2000, salida: 50, origen: 'arena', tarea: 'bbb22222', titulo: 'duelo' })
    r.anotar({ ts: tarde, proveedor: 'qwen-code', modelo: 'poolside/laguna-s-2.1:free', entrada: 500, salida: 25, origen: 'arena', tarea: 'bbb22222', titulo: 'duelo' })
    r.anotar({ ts: tarde, proveedor: 'anthropic', modelo: 'sonnet', entrada: 10, salida: 5, origen: 'chat' })   // el chat no entra a historias
    const res = r.resumen({ desde: 0, hasta: Date.now(), precio: () => undefined })
    expect(res.costeUSD).toBe(0)
    expect(res.tokens).toBe(1000 + 100 + 2000 + 50 + 500 + 25 + 15)
    expect(res.porTarea.map(h => h.tarea)).toEqual(['bbb22222', 'aaa11111'])   // el último turno manda
    expect(res.porTarea[0]).toMatchObject({ titulo: 'duelo', motor: 'qwen-code', turnos: 2, tokens: 2575, modelo: 'poolside/laguna-s-2.1:free' })
    expect(res.porTarea[1]).toMatchObject({ titulo: 'primer cuento', motor: 'qwen-code', turnos: 1, tokens: 1100 })
  })
})

describe('pesoDe: todo en fichas de entrada nuevas', () => {
  // Las mismas cifras por la fórmula de scripts/gasto_sesiones.py (peso()): 100·1 + 200·1,25 + 1000·0,1 + 10·5 = 500.
  const c: Consumo = { ...base, entrada: 100, salida: 10, cacheLectura: 1_000, cacheEscritura: 200 }
  it('sin precio usa los multiplicadores de Anthropic, los del script', () => {
    expect(PESOS).toEqual({ fresca: 1, escrita: 1.25, releida: 0.1, salida: 5 })
    expect(pesoDe(c)).toEqual({ total: 500, releer: 100, nuevo: 100, cache: 250, respuesta: 50 })
  })
  it('con el precio de Anthropic da lo mismo: los multiplicadores salen de ahí', () => {
    const p = pesoDe(c, precio)
    expect(p.total).toBeCloseTo(500); expect(p.releer).toBeCloseTo(100)
  })
  it('con otro proveedor pesan sus precios, no los de Anthropic', () => {
    // salida a 8 veces la entrada y releer a la mitad: 100 + 200·1 + 1000·0,5 + 10·8 = 880
    const p = pesoDe(c, { coste: { entrada: 1.25, salida: 10, cacheLectura: 0.625 } })
    expect(p.total).toBeCloseTo(880); expect(p.releer).toBeCloseTo(500); expect(p.respuesta).toBeCloseTo(80); expect(p.cache).toBeCloseTo(200)
  })
  it('un modelo gratis (precio 0) o cifras raras: los multiplicadores por defecto, nunca NaN', () => {
    expect(pesoDe(c, { coste: { entrada: 0, salida: 0 } })).toMatchObject({ total: 500, releer: 100 })
    expect(pesoDe({ ...base, entrada: NaN, salida: undefined as never, cacheLectura: -5 })).toEqual({ total: 0, releer: 0, nuevo: 0, cache: 0, respuesta: 0 })
  })
})

describe('resumen: el peso por tarea y por proveedor, y qué parte fue releer', () => {
  const t0 = new Date(2026, 10, 12, 10).getTime()
  const tarea = (x: Partial<Consumo>): Consumo => ({ ts: t0, proveedor: 'claude-code', modelo: 'claude-opus-5-5', entrada: 100, salida: 10, origen: 'taller', tarea: 'aaa11111', titulo: 'arregla el botón', ...x })
  it('cada tarea lleva su peso y lo releído; el total y los proveedores, también', () => {
    const r = new RegistroUso(arch())
    r.anotar(tarea({ cacheLectura: 1_000, cacheEscritura: 200 }))                       // 500, de ellos 100 releer
    r.anotar(tarea({ ts: t0 + 1, entrada: 0, salida: 0, cacheLectura: 9_000 }))         // 900, todo releer
    r.anotar({ ts: t0 + 2, proveedor: 'acp:claude-code', modelo: 'Claude Code', entrada: 100, salida: 0, cacheLectura: 1_000, origen: 'chat' })   // 200, 100 releer
    r.anotar({ ts: t0 + 3, proveedor: 'openrouter', modelo: 'x', entrada: 1_000, salida: 100, origen: 'chat' })                               // 1500, sin dato de caché
    const res = r.resumen({ desde: 0, hasta: t0 + 10, precio: () => undefined, nombres: { api: (id) => (id === 'openrouter' ? 'OpenRouter' : undefined) } })
    expect(res.porTarea[0]).toMatchObject({ tarea: 'aaa11111', proveedor: 'Claude · tu suscripción', peso: 1_400, releer: 1_000, conCache: true })
    expect(res).toMatchObject({ peso: 3_100, releer: 1_100, nuevo: 1_200, cache: 250, respuesta: 550 })   // las cuatro partes suman el peso
    // turno a turno: lo releído de la tarea crece, y se ve
    expect(res.porTarea[0].porTurno).toEqual([{ releer: 100, nuevo: 100, cache: 250, respuesta: 50 }, { releer: 900, nuevo: 0, cache: 0, respuesta: 0 }])
    // el chat con el mismo motor cuenta en el mismo proveedor; ordenados por peso
    expect(res.porProveedor).toEqual([
      { proveedor: 'claude', nombre: 'Claude · tu suscripción', corto: 'Claude', llamadas: 3, tokens: 11_410, costeUSD: 0, peso: 1_600, releer: 1_100, nuevo: 200, cache: 250, respuesta: 50, conCache: true },
      { proveedor: 'clave:openrouter', nombre: 'OpenRouter · tu clave', corto: 'OpenRouter', llamadas: 1, tokens: 1_100, costeUSD: 0, peso: 1_500, releer: 0, nuevo: 1_000, cache: 0, respuesta: 500, conCache: false },
    ])
  })
  it('cada tarea suma sus llamadas al modelo y lo releído en fichas, y guarda la base de su primera llamada', () => {
    const r = new RegistroUso(arch())
    r.anotar(tarea({ cacheLectura: 1_000, llamadas: 4, base: 61_384 }))
    r.anotar(tarea({ ts: t0 + 1, cacheLectura: 9_000, llamadas: 6 }))
    r.anotar(tarea({ ts: t0 + 2, tarea: 'bbb22222' }))   // un motor que no da ni llamadas ni base
    const res = r.resumen({ desde: 0, hasta: t0 + 10, precio: () => undefined })
    expect(res.porTarea.find((x) => x.tarea === 'aaa11111')).toMatchObject({ llamadas: 10, releidas: 10_000, base: 61_384 })
    const sin = res.porTarea.find((x) => x.tarea === 'bbb22222')!
    expect(sin).toMatchObject({ llamadas: 0, releidas: 0 }); expect(sin.base).toBeUndefined()
  })

  it('cada consumo es de un proveedor como lo ve la persona, nunca del CLI que Esme lanzó', () => {
    const nombres = { api: (id: string) => ({ openrouter: 'OpenRouter' })[id], motor: (id: string) => ({ opencode: 'OpenCode' })[id] }
    // Claude llega por el binario oficial, por el adaptador y por el chat con el agente: es un solo proveedor
    const claude = { id: 'claude', nombre: 'Claude', forma: 'suscripcion' }
    expect(personaDe({ proveedor: 'claude-code', modelo: 'claude-opus-5-5', origen: 'taller' })).toEqual(claude)
    expect(personaDe({ proveedor: 'claude', modelo: 'default', origen: 'arena' })).toEqual(claude)
    expect(personaDe({ proveedor: 'acp:claude-code', modelo: 'Claude Code', origen: 'chat' })).toEqual(claude)
    // el motor propio dice de quién es la clave en su modelo; el chat con esa clave es el mismo proveedor
    const openrouter = { id: 'clave:openrouter', nombre: 'OpenRouter', forma: 'clave' }
    expect(personaDe({ proveedor: 'esme', modelo: 'Qwen3 Coder (gratis) · OpenRouter', origen: 'taller' }, nombres)).toEqual(openrouter)
    expect(personaDe({ proveedor: 'openrouter', modelo: 'qwen/qwen3-coder:free', origen: 'chat' }, nombres)).toEqual(openrouter)
    expect(personaDe({ proveedor: 'esme', modelo: 'sin proveedor en el nombre', origen: 'taller' }, nombres)).toMatchObject({ id: 'claves', nombre: 'Tus claves' })
    // un agente con su propia configuración sale con su nombre, no con su id; en el chat, el nombre va donde el modelo
    expect(personaDe({ proveedor: 'opencode', modelo: 'big-pickle', origen: 'taller' }, nombres)).toEqual({ id: 'agente:opencode', nombre: 'OpenCode', forma: 'agente' })
    expect(personaDe({ proveedor: 'acp:goose', modelo: 'Goose', origen: 'chat' })).toEqual({ id: 'agente:goose', nombre: 'Goose', forma: 'agente' })
    // en el Taller ese hueco lleva el modelo de verdad: no sirve de nombre
    expect(personaDe({ proveedor: 'mi-agente', modelo: 'big-pickle', origen: 'taller' }).nombre).toBe('mi-agente')
    // sin nombre que dar, el id antes que inventar
    expect(personaDe({ proveedor: 'groq', modelo: 'x', origen: 'router' })).toEqual({ id: 'clave:groq', nombre: 'groq', forma: 'clave' })
  })

  it('los nombres salen del catálogo, que es como el motor propio firma sus modelos; un modelo local no tiene clave', () => {
    const nombres = nombresDe({ catalogo: [{ id: 'anthropic', nombre: 'Anthropic' }, { id: 'togetherai', nombre: 'Together AI' }],
      claves: [{ id: 'anthropic', label: 'Anthropic (Claude)' }, { id: 'groq', label: 'Groq' }, { id: 'llamacpp', label: 'llama.cpp (local)', needsKey: false }],
      motores: [{ id: 'opencode', nombre: 'OpenCode' }] })
    // el chat con tu clave de Anthropic y el Taller con el motor propio sobre esa clave: un solo proveedor
    const anthropic = { id: 'clave:anthropic', nombre: 'Anthropic', forma: 'clave' }
    expect(personaDe({ proveedor: 'anthropic', modelo: 'claude-sonnet-5-5', origen: 'chat' }, nombres)).toEqual(anthropic)
    expect(personaDe({ proveedor: 'esme', modelo: 'Claude Sonnet 5.5 · Anthropic', origen: 'taller' }, nombres)).toEqual(anthropic)
    // se juntan por el nombre, que es lo único que el motor propio deja escrito, aunque el id de la API sea otro
    expect(personaDe({ proveedor: 'togetherai', modelo: 'x', origen: 'chat' }, nombres).id)
      .toBe(personaDe({ proveedor: 'esme', modelo: 'Llama 4 · Together AI', origen: 'taller' }, nombres).id)
    // lo que el catálogo no trae, con el nombre de casa
    expect(personaDe({ proveedor: 'groq', modelo: 'x', origen: 'chat' }, nombres).nombre).toBe('Groq')
    // un modelo local no dice «tu clave»: no la hay
    const local = personaDe({ proveedor: 'llamacpp', modelo: 'ling', origen: 'chat' }, nombres)
    expect(local).toEqual({ id: 'agente:llamacpp', nombre: 'llama.cpp (local)', forma: 'agente' })
    expect(nombres.motor!('opencode')).toBe('OpenCode')
    expect(nombres.motor!('nadie')).toBeUndefined()
  })

  it('por proveedor suma lo que llegó por motores distintos del mismo proveedor', () => {
    const r = new RegistroUso(arch())
    r.anotar(tarea({}))                                                          // Claude por el binario oficial
    r.anotar(tarea({ ts: t0 + 1, proveedor: 'claude', tarea: 'bbb22222' }))        // y por el adaptador
    r.anotar(tarea({ ts: t0 + 2, proveedor: 'esme', modelo: 'Qwen3 Coder (gratis) · OpenRouter', tarea: 'ccc33333' }))
    r.anotar({ ts: t0 + 3, proveedor: 'openrouter', modelo: 'x', entrada: 100, salida: 10, origen: 'chat' })
    const res = r.resumen({ desde: 0, hasta: t0 + 10, precio: () => undefined, nombres: { api: () => 'OpenRouter' } })
    expect(res.porProveedor.map((p) => [p.nombre, p.llamadas])).toEqual([['Claude · tu suscripción', 2], ['OpenRouter · tu clave', 2]])
    expect(res.porTarea.find((x) => x.tarea === 'ccc33333')).toMatchObject({ proveedor: 'OpenRouter · tu clave', corto: 'OpenRouter', motor: 'esme' })
    expect(res.porModelo.map((m) => m.de).sort()).toEqual(['Claude', 'Claude', 'OpenRouter', 'OpenRouter'])
  })

  it('de una tarea muy larga viajan a la ventana solo los últimos 60 turnos, pero cuenta todos', () => {
    const r = new RegistroUso(arch())
    for (let i = 0; i < 75; i++) r.anotar(tarea({ ts: t0 + i, cacheLectura: i }))
    const h = r.resumen({ desde: 0, hasta: t0 + 100, precio: () => undefined }).porTarea[0]
    expect(h.turnos).toBe(75); expect(h.porTurno).toHaveLength(60)
    expect(h.porTurno[0].releer).toBeCloseTo(1.5); expect(h.porTurno[59].releer).toBeCloseTo(7.4)   // del turno 16 al 75
  })
  it('una tarea cuyo motor no cuenta la caché queda «sin dato», no en 0 % de relectura', () => {
    const r = new RegistroUso(arch())
    r.anotar(tarea({ proveedor: 'qwen-code' }))
    const res = r.resumen({ desde: 0, hasta: t0 + 10, precio: () => undefined })
    expect(res.porTarea[0]).toMatchObject({ peso: 150, releer: 0, conCache: false })
  })
})

describe('evaluarPresupuesto', () => {
  const p = { diarioUSD: 10, mensualUSD: 100, avisos: [0.5, 0.8, 1] }
  it('ok', () => expect(evaluarPresupuesto(1, 10, p)).toEqual({ estado: 'ok' }))
  it('aviso al 80 %', () => expect(evaluarPresupuesto(8, 10, p)).toEqual({ estado: 'aviso', umbral: 0.8, cual: 'diario' }))
  it('límite al llegar al 100 %', () => expect(evaluarPresupuesto(10, 10, p)).toEqual({ estado: 'limite', umbral: 1, cual: 'diario' }))
  it('mensual manda si su umbral es mayor', () => expect(evaluarPresupuesto(1, 95, p)).toEqual({ estado: 'aviso', umbral: 0.8, cual: 'mensual' }))
  it('límite mensual', () => expect(evaluarPresupuesto(1, 120, p).estado).toBe('limite'))
  it('sin topes configurados: ok', () => expect(evaluarPresupuesto(999, 999, { avisos: [0.5] })).toEqual({ estado: 'ok' }))
})

describe('preverCuota', () => {
  const H = 3600e3
  it('se agota antes del reinicio', () => {
    const r = preverCuota([{ ts: 0, restante: 1 }, { ts: H, restante: 0.8 }, { ts: 2 * H, restante: 0.6 }], 20 * H)
    expect(r.ritmoPorHora).toBeCloseTo(0.2)
    expect(r.agotaEn).toBeCloseTo(5 * H)
    expect(r.llegaAlReinicio).toBe(false)
  })
  it('llega al reinicio', () => {
    const r = preverCuota([{ ts: 0, restante: 1 }, { ts: H, restante: 0.99 }], 5 * H)
    expect(r.agotaEn).toBeGreaterThan(5 * H)
    expect(r.llegaAlReinicio).toBe(true)
  })
  it('ordena las muestras por ts', () => {
    const r = preverCuota([{ ts: 2 * H, restante: 0.6 }, { ts: 0, restante: 1 }, { ts: H, restante: 0.8 }])
    expect(r.ritmoPorHora).toBeCloseTo(0.2)
  })
  it('una sola muestra o ninguna', () => {
    expect(preverCuota([{ ts: 0, restante: 0.5 }], H)).toEqual({ ritmoPorHora: 0, agotaEn: undefined, llegaAlReinicio: true })
    expect(preverCuota([]).llegaAlReinicio).toBe(true)
  })
  it('ritmo no positivo (recarga) o ts iguales: sin agotamiento', () => {
    expect(preverCuota([{ ts: 0, restante: 0.5 }, { ts: H, restante: 0.9 }]).agotaEn).toBeUndefined()
    const r = preverCuota([{ ts: 5, restante: 0.5 }, { ts: 5, restante: 0.4 }])
    expect(r.llegaAlReinicio).toBe(true); expect(Number.isNaN(r.ritmoPorHora)).toBe(false)
  })
  it('agotaEn sin reinicio conocido: llegaAlReinicio false', () => {
    expect(preverCuota([{ ts: 0, restante: 1 }, { ts: H, restante: 0.5 }]).llegaAlReinicio).toBe(false)
  })
})
