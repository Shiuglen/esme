import { describe, expect, it } from 'vitest'
import type { TareaBanco } from '../banco/banco'
import { BASE, type Variante } from './archivo'
import type { Corrida } from './juzgar'
import { CALIBRAR, CRIBA, MAX_FALLOS, MAX_INTENTOS, OLVIDO_MS, ordenDeTareas, unaNoche, type Dependencias } from './noche'

const tarea = (id: string, grupo: 'vista' | 'apartada'): TareaBanco => ({
  id, commit: 'a'.repeat(40), fecha: '2026-11-13', titulo: id, encargo: id, tipo: 'arreglar', lenguaje: 'ts', grupo,
  pruebas: ['app/src/x.test.ts'], f2p: ['x'], total: 1, sesion: null, tamano: { lineas: 10, ficheros: 1 },
})
const TAREAS = [...Array.from({ length: 10 }, (_, i) => tarea(`v${i}`, 'vista')), ...Array.from({ length: 5 }, (_, i) => tarea(`a${i}`, 'apartada'))]
const IA = 'openrouter/qwen:free'

/** Una noche de prueba: `rinde(variante, tarea)` dice qué da cada corrida. Guarda lo que se guardó y lo que se activó. */
function montar(rinde: (v: Variante, t: TareaBanco) => Partial<Corrida>, x: Partial<Dependencias> = {}) {
  const guardadas: Variante[] = [], activadas: string[] = [], corridas: string[] = []
  let reloj = 1_000
  const d: Dependencias = {
    archivo: [], tareas: TAREAS, ia: IA, huellaBase: 'h-base', semilla: 1, tope: { corridas: 100 },
    proponer: async () => ({ cambios: { 'escalera.umbral': 0.25 }, huella: 'h-1', frase: 'Empieza por Haiku más a menudo' }),
    correr: async (v, t) => { corridas.push(`${v.id}:${t.id}`); return { tarea: t.id, grupo: t.grupo, pasa: true, fichas: 1000, usd: 0, ms: 10, tocoPruebas: false, ia: IA, ...rinde(v, t) } },
    activar: async (v) => { activadas.push(v.id) },
    guardar: (v) => { guardadas.push(v) },
    ahora: () => reloj++,
    ...x,
  }
  return { d, guardadas, activadas, corridas }
}
const ultima = (gs: Variante[], id: string) => [...gs].reverse().find((v) => v.id === id)!

describe('ordenDeTareas', () => {
  it('criba de vistas, luego las apartadas y al final el resto de vistas; siempre igual para la misma retadora', () => {
    const { orden, tramos } = ordenDeTareas('v1', TAREAS)
    expect(tramos).toEqual([{ hasta: CRIBA, etapa: 'criba' }, { hasta: CRIBA + 5, etapa: 'apartada' }, { hasta: 15, etapa: 'todo' }])
    expect(orden.slice(0, CRIBA).every((t) => t.grupo === 'vista')).toBe(true)
    expect(orden.slice(CRIBA, CRIBA + 5).every((t) => t.grupo === 'apartada')).toBe(true)
    expect(orden.slice(CRIBA + 5).every((t) => t.grupo === 'vista')).toBe(true)
    expect(new Set(orden.map((t) => t.id)).size).toBe(15)
    expect(ordenDeTareas('v1', TAREAS).orden.map((t) => t.id)).toEqual(orden.map((t) => t.id))
    expect(ordenDeTareas('v2', TAREAS).orden.map((t) => t.id)).not.toEqual(orden.map((t) => t.id))
  })
})

describe('unaNoche', () => {
  it('una variante que ahorra de verdad, también en lo apartado, se promueve y se activa', async () => {
    const m = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }))
    const r = await unaNoche(m.d)
    expect(r.resultado).toBe('promovida')
    expect(m.activadas).toHaveLength(1)
    expect(ultima(m.guardadas, r.variante!).estado).toBe('promovida')
    expect(r.frase).toBe('Esta noche me he mejorado: empieza por Haiku más a menudo. En tus tareas apartadas comprueba lo mismo (5 de 5) con un 40 % menos de gasto. Si no te convence, se deshace con un gesto.')
    expect(r.corridas).toBe(30)
    // lo guardado dice contra qué configuración de serie se probó y cuándo se corrió cada tarea
    expect(ultima(m.guardadas, r.variante!).base).toBe('h-base')
    expect(m.guardadas.flatMap((v) => v.corridas).every((c) => typeof c.cuando === 'number')).toBe(true)
  })
  it('si pierde en la criba se descarta ahí y no gasta más corridas', async () => {
    const m = montar((v, t) => ({ pasa: v.id === BASE || t.id === 'nunca' }))
    const r = await unaNoche(m.d)
    expect(r.resultado).toBe('descartada')
    expect(r.corridas).toBe(CRIBA * 2)
    expect(m.activadas).toEqual([])
  })
  it('pasa la criba y pierde en lo apartado: descartada ahí, sin correr el resto', async () => {
    const m = montar((v, t) => ({ fichas: v.id === BASE ? 1000 : 600, pasa: v.id === BASE || t.grupo === 'vista' }))
    const r = await unaNoche(m.d)
    expect(r.resultado).toBe('descartada')
    expect(r.frase).toBe('Esta noche probé un cambio (empieza por Haiku más a menudo) y no me lo quedo: en tus tareas apartadas comprueba menos (0 de 5 frente a 5).')
    expect(r.corridas).toBe((CRIBA + 5) * 2)
    expect(m.activadas).toEqual([])
  })
  it('gana en lo apartado y no en las demás: descartada, nunca activada', async () => {
    const m = montar((v, t) => ({ fichas: v.id !== BASE && t.grupo === 'apartada' ? 600 : 1000 }))
    const r = await unaNoche(m.d)
    expect(r.resultado).toBe('descartada')
    expect(r.frase).toMatch(/gana en tus tareas apartadas, pero en las demás no ahorra/)
    expect(r.corridas).toBe(30)
    expect(m.activadas).toEqual([])
  })
  it('con el tope de la noche se guarda lo hecho y la noche siguiente sigue con la misma retadora, sin repetir', async () => {
    const m1 = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { tope: { corridas: 8 } })
    const r1 = await unaNoche(m1.d)
    expect(r1).toMatchObject({ resultado: 'a-medias', pausa: 'tope', corridas: 8, pendientes: 22 })
    const archivo = [...new Map(m1.guardadas.map((v) => [v.id, v])).values()]
    const m2 = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo, semilla: 99, proponer: async () => { throw new Error('no debería proponer') } })
    const r2 = await unaNoche(m2.d)
    expect(r2.resultado).toBe('promovida')
    expect(r2.variante).toBe(r1.variante)
    expect(m1.corridas.length + m2.corridas.length).toBe(30)
    expect(new Set([...m1.corridas, ...m2.corridas]).size).toBe(30)
  })
  it('si una corrida costó dinero, la noche para y lo dice', async () => {
    const m = montar((v, t) => ({ usd: t.id === 'v0' || t.id === 'v1' || t.id === 'v2' ? 0.01 : 0 }))
    const r = await unaNoche(m.d)
    expect(r.resultado).toBe('gasto')
    expect(r.frase).toBe('Paré esta noche: una tarea costó 0,0100 $ y de noche no gasto tu dinero.')
  })
  it('lo que ya se probó no se vuelve a probar', async () => {
    const ya: Variante = { v: 1, id: 'vieja', padre: BASE, cambios: {}, huella: 'h-1', frase: 'Lo mismo', creada: 1, corridas: [], estado: 'descartada' }
    const m = montar(() => ({}), { archivo: [ya] })
    expect((await unaNoche(m.d)).resultado).toBe('repetida')
    expect(m.corridas).toEqual([])
  })
  it('la que manda reutiliza lo que ya corrió con la misma IA', async () => {
    const base: Variante = { v: 1, id: BASE, padre: null, cambios: {}, huella: 'h-base', frase: '', creada: 0, estado: 'probada',
      corridas: TAREAS.map((t) => ({ tarea: t.id, grupo: t.grupo, pasa: true, fichas: 1000, usd: 0, ms: 1, tocoPruebas: false, ia: IA })) }
    const m = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo: [base] })
    await unaNoche(m.d)
    expect(m.corridas.every((c) => !c.startsWith(`${BASE}:`))).toBe(true)
  })
  it('solo juzga con lo corrido por la IA de esta noche: lo de otra IA ni suma ni resta', async () => {
    const con = (pasa: boolean) => TAREAS.map((t) => ({ tarea: t.id, grupo: t.grupo, pasa, fichas: 1000, usd: 0, ms: 1, tocoPruebas: false, ia: 'otra/ia:free' }))
    const base: Variante = { v: 1, id: BASE, padre: null, cambios: {}, huella: 'h-base', frase: '', creada: 0, estado: 'probada', corridas: con(true) }
    const aMedias: Variante = { v: 1, id: 'v-otra', padre: BASE, cambios: {}, huella: 'h-x', frase: 'Algo', creada: 1, estado: 'nueva', corridas: con(false) }
    const m = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo: [base, aMedias] })
    const r = await unaNoche(m.d)
    expect(r).toMatchObject({ resultado: 'promovida', variante: 'v-otra', corridas: 30 })
  })
  it('para cuando se le pide (la persona volvió)', async () => {
    let n = 0
    const m = montar(() => ({}), { parar: () => ++n > 3 })
    expect(await unaNoche(m.d)).toMatchObject({ resultado: 'a-medias', pausa: 'parada', corridas: 3 })
  })
  it('lo que dice al parar depende de dónde se quedó: midiendo a la que manda, o sin empezar', async () => {
    const midiendo = montar(() => ({ pasa: false }), { tope: { corridas: 3 } })
    expect((await unaNoche(midiendo.d)).frase).toBe('Esta noche medí en 3 de tus tareas cómo trabajo ahora, antes de probar un cambio (empieza por Haiku más a menudo); sigo la próxima.')
    const nada = montar(() => ({}), { parar: () => true })
    expect(await unaNoche(nada.d)).toMatchObject({ pausa: 'parada', corridas: 0, frase: 'Esta noche no llegué a empezar a probar un cambio (empieza por Haiku más a menudo); sigo la próxima.' })
  })
  it('si el tope y la persona llegan a la vez, manda el tope: esa noche ya no da más', async () => {
    const m = montar(() => ({}), { tope: { corridas: 2 }, parar: () => m.corridas.length >= 2 })
    expect(await unaNoche(m.d)).toMatchObject({ resultado: 'a-medias', pausa: 'tope', corridas: 2 })
  })
  it('si la IA gratis se queda sin sitio, la noche para ahí y la siguiente repite esa tarea', async () => {
    let n = 0
    const m1 = montar(() => (++n === 5 ? { corte: true, error: 'Rate limit exceeded: free-models-per-day' } : {}))
    const r1 = await unaNoche(m1.d)
    expect(r1).toMatchObject({ resultado: 'a-medias', pausa: 'corte', corridas: 5, frase: 'Esta noche la IA gratis se quedó sin sitio tras 5 tareas; sigo la próxima.' })
    const archivo = [...new Map(m1.guardadas.map((v) => [v.id, v])).values()]
    const m2 = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo })
    await unaNoche(m2.d)
    expect(m2.corridas[0]).toBe(m1.corridas[4])   // la que se cortó, lo primero
    expect(m2.corridas).not.toContain(m1.corridas[0])
  })
  it('quedarse sin sitio no es un intento fallido: la misma tarea cortada noche tras noche se sigue repitiendo', async () => {
    let archivo: Variante[] = [], primera = ''
    for (let noche = 0; noche < MAX_INTENTOS + 2; noche++) {
      const m = montar(() => ({ corte: true, error: '429 Too Many Requests' }), { archivo })
      expect(await unaNoche(m.d)).toMatchObject({ resultado: 'a-medias', corridas: 1 })
      primera ||= m.corridas[0]
      expect(m.corridas).toEqual([primera])
      archivo = [...new Map([...archivo, ...m.guardadas].map((v) => [v.id, v])).values()]
    }
    const m = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo })
    expect((await unaNoche(m.d)).resultado).toBe('promovida')
    expect(m.corridas[0]).toBe(primera)
  })
  it('si lo que falla es la red o la sesión, lo dice con su motivo; y si la cortó la persona al volver, no culpa a la IA', async () => {
    const red = montar(() => ({ corte: true, error: 'fetch failed' }))
    expect(await unaNoche(red.d)).toMatchObject({ pausa: 'corte', frase: 'Esta noche no pude seguir con la IA gratis tras 1 tarea (fetch failed); sigo la próxima.' })
    let n = 0
    const vuelve = montar(() => (++n === 3 ? { corte: true, error: 'se paró a mitad' } : {}), { parar: () => n >= 3 })
    const r = await unaNoche(vuelve.d)
    expect(r).toMatchObject({ resultado: 'a-medias', pausa: 'parada', corridas: 3 })
    expect(r.frase).toMatch(/^Esta noche probé en 1 de tus tareas un cambio \(.*\); sigo la próxima\.$/)
  })
  it(`con una IA que no aprueba ninguna tarea no se reta: la que manda corre ${CALIBRAR}, se dice que no hay vara y la retadora espera a otra IA`, async () => {
    const floja = montar(() => ({ pasa: false }))
    const r1 = await unaNoche(floja.d)
    expect(r1).toMatchObject({ resultado: 'sin-vara', corridas: CALIBRAR })
    expect(r1.frase).toBe(`Con la IA gratis de esta noche no compruebo ninguna de tus tareas (0 de ${CALIBRAR}), así que no puedo saber si un cambio me mejora. Para mejorarme de noche necesito una IA más capaz.`)
    expect(floja.corridas.every((c) => c.startsWith(`${BASE}:`))).toBe(true)
    expect(floja.activadas).toEqual([])
    const archivo = [...new Map(floja.guardadas.map((v) => [v.id, v])).values()]
    expect(archivo.find((v) => v.id === r1.variante)).toMatchObject({ estado: 'nueva', corridas: [] })   // ni descartada ni gastada
    // «0 de 12» puede ser mala suerte: la noche siguiente mide las que faltan (aquí, 3), y con todas medidas ya no gasta más
    const otra = montar(() => ({ pasa: false }), { archivo })
    const r2 = await unaNoche(otra.d)
    expect(r2).toMatchObject({ resultado: 'sin-vara', corridas: TAREAS.length - CALIBRAR })
    expect(r2.frase).toMatch(new RegExp(`\\(0 de ${TAREAS.length}\\)`))
    expect(otra.corridas.some((c) => floja.corridas.includes(c))).toBe(false)
    const todo = [...new Map([...archivo, ...otra.guardadas].map((v) => [v.id, v])).values()]
    expect(await unaNoche(montar(() => ({ pasa: false }), { archivo: todo }).d)).toMatchObject({ resultado: 'sin-vara', corridas: 0 })
    // y si en esas que faltaban pasa una, el reto empieza esa misma noche
    const suerte = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo })
    expect(await unaNoche(suerte.d)).toMatchObject({ resultado: 'promovida', variante: r1.variante })
    // con otra IA que sí aprueba, sigue con la misma retadora
    const MEJOR = 'local/qwen3-coder'
    const buena = montar((v) => ({ ia: MEJOR, fichas: v.id === BASE ? 1000 : 600 }), { archivo, ia: MEJOR })
    expect(await unaNoche(buena.d)).toMatchObject({ resultado: 'promovida', variante: r1.variante, corridas: 30 })
  })
  it('en cuanto la que manda aprueba una, empieza el reto: lo corrido para medirla no se repite', async () => {
    const orden = ordenDeTareas('v-reta', TAREAS).orden.map((t) => t.id)
    const reta: Variante = { v: 1, id: 'v-reta', padre: BASE, cambios: { 'escalera.umbral': 0.25 }, huella: 'h-1', base: 'h-base', frase: 'Empieza por Haiku más a menudo', creada: 1, corridas: [], estado: 'nueva' }
    const m = montar((v, t) => ({ fichas: v.id === BASE ? 1000 : 600, pasa: v.id !== BASE || orden.indexOf(t.id) >= 3 }), { archivo: [reta] })
    const r = await unaNoche(m.d)
    expect(m.corridas.slice(0, 5)).toEqual([`${BASE}:${orden[0]}`, `${BASE}:${orden[1]}`, `${BASE}:${orden[2]}`, `${BASE}:${orden[3]}`, `v-reta:${orden[0]}`])
    expect(r).toMatchObject({ resultado: 'promovida', corridas: 30 })
    expect(new Set(m.corridas).size).toBe(30)
  })
  it('si la máquina no pudo correr ninguna con esa IA, tampoco hay vara, y se dice así', async () => {
    const rotas = TAREAS.flatMap((t) => [1, 2].map((): Corrida => ({ tarea: t.id, grupo: t.grupo, pasa: false, fichas: 0, usd: 0, ms: 1, tocoPruebas: false, ia: IA, error: 'no arrancó', cuando: 900 })))
    const base: Variante = { v: 1, id: BASE, padre: null, cambios: {}, huella: 'h-base', base: 'h-base', frase: 'La configuración de serie', creada: 1, corridas: rotas, estado: 'probada' }
    const m = montar(() => ({}), { archivo: [base] })
    expect(await unaNoche(m.d)).toMatchObject({ resultado: 'sin-vara', corridas: 0, frase: 'Con la IA gratis de esta noche no pude correr ninguna de tus tareas, así que no hay con qué medir un cambio.' })
  })
  it(`${MAX_FALLOS} tareas seguidas sin poder correr: la noche para, que algo está roto`, async () => {
    const m = montar(() => ({ error: 'no hay python' }))
    const r = await unaNoche(m.d)
    expect(r).toMatchObject({ resultado: 'a-medias', pausa: 'fallos', corridas: MAX_FALLOS })
    expect(r.frase).toMatch(/3 tareas seguidas no pudieron correr \(no hay python\)/)
  })
  it('fallos sueltos no paran la noche: solo cuentan los seguidos', async () => {
    const m = montar((v, t) => (v.id !== BASE && ['v1', 'v6', 'v8'].includes(t.id) ? { error: 'no arrancó' } : { fichas: v.id === BASE ? 1000 : 600 }))
    expect((await unaNoche(m.d)).resultado).toBe('promovida')
  })
  it('si por fallos de la máquina aún no se puede juzgar, repite esas tareas la noche siguiente en vez de descartar', async () => {
    const rinde = (v: Variante, t: TareaBanco) => (v.id !== BASE && ['a0', 'a2', 'a4'].includes(t.id) ? { error: 'no arrancó' } : { fichas: v.id === BASE ? 1000 : 600 })
    const m1 = montar(rinde)
    const r1 = await unaNoche(m1.d)
    expect(r1).toMatchObject({ resultado: 'a-medias', pausa: 'repetir', corridas: (CRIBA + 5) * 2 })
    expect(r1.frase).toMatch(/algunas tareas no pudieron correr; las repito la próxima/)
    const archivo = [...new Map(m1.guardadas.map((v) => [v.id, v])).values()]
    const m2 = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo })
    expect((await unaNoche(m2.d)).resultado).toBe('promovida')
    expect(m2.corridas.slice(0, 3).map((c) => c.split(':')[1])).toEqual(['a0', 'a2', 'a4'])
  })
  it(`lo que la máquina no puede correr se intenta ${MAX_INTENTOS} veces; sin con qué juzgar, la retadora se descarta y no bloquea; a la semana se vuelve a probar`, async () => {
    const rotas = new Set(['a0', 'a1', 'a2'])
    const rinde = (v: Variante, t: TareaBanco) => (rotas.has(t.id) ? { error: 'no arrancó' } : { fichas: v.id === BASE ? 1000 : 600 })
    let archivo: Variante[] = [], todas: string[] = [], ultimo = { resultado: 'a-medias' } as Awaited<ReturnType<typeof unaNoche>>
    for (let noche = 0; noche < 8 && ultimo.resultado === 'a-medias'; noche++) {
      const m = montar(rinde, { archivo, ...(noche ? { proponer: async () => { throw new Error('no debería proponer') } } : {}) })
      ultimo = await unaNoche(m.d)
      archivo = [...new Map([...archivo, ...m.guardadas].map((v) => [v.id, v])).values()]
      todas = [...todas, ...m.corridas]
    }
    expect(ultimo.resultado).toBe('descartada')
    expect(ultimo.frase).toMatch(/no se pudo medir: demasiadas tareas no pudieron correr/)
    for (const t of rotas) expect(todas.filter((c) => c.endsWith(`:${t}`))).toHaveLength(MAX_INTENTOS * 2)   // las dos, dos veces
    // la siguiente retadora no vuelve a intentar con la de ahora lo que acaba de fallar… hasta que pasa una semana
    const otra = { proponer: async () => ({ cambios: { 'escalera.umbral': 0.3 }, huella: 'h-2', frase: 'Otra cosa' }) }
    const pronto = montar(rinde, { archivo, ...otra })
    await unaNoche(pronto.d)
    const deLaBaseRotas = (cs: string[]) => cs.filter((c) => c.startsWith(`${BASE}:`) && rotas.has(c.split(':')[1]))
    expect(deLaBaseRotas(pronto.corridas)).toEqual([])
    let reloj = 10_000 + OLVIDO_MS
    const luego = montar(rinde, { archivo, ...otra, ahora: () => reloj++ })
    await unaNoche(luego.d)
    expect(deLaBaseRotas(luego.corridas).length).toBeGreaterThan(0)
  })
  it('lo probado contra otra configuración de serie no cuenta: la de serie se mide de nuevo y lo a medias no se sigue', async () => {
    const corridas = TAREAS.map((t) => ({ tarea: t.id, grupo: t.grupo, pasa: true, fichas: 1000, usd: 0, ms: 1, tocoPruebas: false, ia: IA }))
    const vieja: Variante = { v: 1, id: BASE, padre: null, cambios: {}, huella: 'h-vieja', base: 'h-vieja', frase: '', creada: 0, estado: 'probada', corridas }
    const aMedias: Variante = { v: 1, id: 'v-vieja', padre: BASE, cambios: {}, huella: 'h-x', base: 'h-vieja', frase: 'De antes', creada: 1, estado: 'nueva', corridas: [] }
    const m = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo: [vieja, aMedias] })
    const r = await unaNoche(m.d)
    expect(r.variante).not.toBe('v-vieja')
    expect(m.guardadas[0]).toMatchObject({ id: BASE, huella: 'h-base', corridas: [] })
    expect(m.corridas.filter((c) => c.startsWith(`${BASE}:`))).toHaveLength(15)
  })
})
