import { describe, expect, it } from 'vitest'
import { cuentaDeClaude, type UsoClaude } from './claude-uso'

const u = (input: number, lectura: number, escritura: number, salida = 10): UsoClaude =>
  ({ input_tokens: input, cache_read_input_tokens: lectura, cache_creation_input_tokens: escritura, output_tokens: salida })

// Tres turnos de una tarea que crece: cada uno relee más que el anterior (justo donde adivinar fallaba).
const TURNOS = [
  [u(5, 0, 20_000), u(3, 20_000, 1_000)],                     // turno 1: dos llamadas
  [u(4, 21_000, 2_000), u(2, 23_000, 500), u(1, 23_500, 300)], // turno 2: tres
  [u(6, 23_800, 4_000)],                                       // turno 3: una
]
const suma = (us: UsoClaude[]): UsoClaude => us.reduce((a, b) => ({
  input_tokens: a.input_tokens! + b.input_tokens!, output_tokens: a.output_tokens! + b.output_tokens!,
  cache_read_input_tokens: a.cache_read_input_tokens! + b.cache_read_input_tokens!,
  cache_creation_input_tokens: a.cache_creation_input_tokens! + b.cache_creation_input_tokens! }), u(0, 0, 0, 0))
const ESPERADO = TURNOS.map((t) => { const s = suma(t)
  return { entrada: s.input_tokens, salida: s.output_tokens, cacheLectura: s.cache_read_input_tokens, cacheEscritura: s.cache_creation_input_tokens } })

/** Juega los turnos: cada llamada sale en dos líneas con el mismo id, y el `result` habla en el idioma dado. */
function jugar(idioma: 'turno' | 'acumulado', c = cuentaDeClaude(), desde = 0, prefijo = 'm') {
  let hasta: UsoClaude[] = []
  return TURNOS.slice(desde).map((llamadas, i) => {
    llamadas.forEach((x, j) => { c.llamada(`${prefijo}${i}-${j}`, x, false); c.llamada(`${prefijo}${i}-${j}`, x, false) })
    hasta = [...hasta, ...llamadas]
    return c.cierre(idioma === 'turno' ? suma(llamadas) : suma(hasta))
  })
}

describe('cuentaDeClaude: el turno, hable el result en el idioma que hable', () => {
  it('si el result trae solo el turno, cada turno sale entero aunque el contador suba', () => {
    const c = cuentaDeClaude(); c.abrir(false)
    const r = jugar('turno', c)
    expect(r.map(({ entrada, salida, cacheLectura, cacheEscritura }) => ({ entrada, salida, cacheLectura, cacheEscritura }))).toEqual(ESPERADO)
    expect(r.every((x) => x.modo === 'turno')).toBe(true)
  })

  it('si el result trae el acumulado del proceso, sale lo mismo: la diferencia con el anterior', () => {
    const c = cuentaDeClaude(); c.abrir(false)
    const r = jugar('acumulado', c)
    expect(r.map(({ entrada, salida, cacheLectura, cacheEscritura }) => ({ entrada, salida, cacheLectura, cacheEscritura }))).toEqual(ESPERADO)
  })

  it('las líneas de una misma llamada cuentan una vez: las llamadas del turno y la base de la tarea', () => {
    const c = cuentaDeClaude(); c.abrir(false)
    const r = jugar('turno', c)
    expect(r.map((x) => x.llamadas)).toEqual([2, 3, 1])
    expect(r.map((x) => x.base)).toEqual([20_005, undefined, undefined])   // la primera llamada: 5 + 0 + 20.000
  })

  it('al reabrir el proceso el acumulado empieza de cero y cada turno sigue saliendo entero', () => {
    const c = cuentaDeClaude(); c.abrir(false)
    jugar('acumulado', c)   // un proceso largo antes
    c.abrir(true)           // se cortó y se reabre con --resume: su acumulado vuelve a cero
    const r = jugar('acumulado', c, 0, 'n')
    expect(r.map((x) => x.cacheLectura)).toEqual(ESPERADO.map((x) => x.cacheLectura))
    expect(r.map((x) => x.entrada)).toEqual(ESPERADO.map((x) => x.entrada))
  })

  it('una tarea que se abre reanudando no tiene base: su primera llamada ya lleva conversación', () => {
    const c = cuentaDeClaude(); c.abrir(true)
    expect(jugar('turno', c)[0].base).toBeUndefined()
  })

  it('los subagentes no cuentan como llamadas de la tarea, vayan o no dentro del result, en los dos idiomas', () => {
    for (const idioma of ['turno', 'acumulado'] as const) for (const dentro of [true, false]) {
      const c = cuentaDeClaude(); c.abrir(false)
      const primera = u(5, 7_000, 20_000)
      c.llamada('a', primera, false); c.cierre(primera)
      const propia = u(4, 20_000, 1_000), sub = u(9, 0, 50_000)
      c.llamada('b', propia, false); c.llamada('s', sub, true)
      const suyo = dentro ? suma([propia, sub]) : propia
      const r = c.cierre(idioma === 'turno' ? suyo : suma([primera, suyo]))
      expect(r.llamadas).toBe(1)
      expect(r.cacheLectura).toBe(20_000)   // el turno entero, ni más ni menos
    }
  })

  it('si el binario no da el uso por llamada, pasa el result tal cual y no declara idioma', () => {
    const c = cuentaDeClaude(); c.abrir(false)
    expect(c.cierre({ input_tokens: 10, output_tokens: 3, cache_read_input_tokens: 5 })).toEqual({ entrada: 10, salida: 3, cacheLectura: 5 })
  })

  it('un motor que no cuenta su caché no la inventa', () => {
    const c = cuentaDeClaude(); c.abrir(false)
    c.llamada('a', { input_tokens: 100, output_tokens: 5 }, false)
    const r = c.cierre({ input_tokens: 100, output_tokens: 5 })
    expect(r).toEqual({ entrada: 100, salida: 5, modo: 'turno', llamadas: 1, base: 100, contexto: 100 })   // ni caché ni cuánto vive
  })
})

describe('cuentaDeClaude: lo que el relevo por contexto necesita', () => {
  const u = (leida: number, escrita: number, unaHora = 0): UsoClaude => ({ input_tokens: 5, output_tokens: 10, cache_read_input_tokens: leida,
    cache_creation_input_tokens: escrita, ...(unaHora ? { cache_creation: { ephemeral_1h_input_tokens: unaHora } } : {}) })

  it('el contexto es lo que leyó la ÚLTIMA llamada propia del turno: la conversación tal como está', () => {
    const c = cuentaDeClaude(); c.abrir(false)
    c.llamada('a', u(0, 20_000), false)
    c.llamada('b', u(20_000, 3_000), false)
    c.llamada('s', u(0, 900_000), true)   // un subagente lee lo suyo: no es la conversación de la tarea
    const r = c.cierre(u(20_000, 23_000))
    expect(r.contexto).toBe(5 + 20_000 + 3_000)
    expect(r.cacheMin).toBe(5)
  })

  it('un turno sin llamadas propias conserva el contexto del anterior: la conversación no ha cambiado', () => {
    const c = cuentaDeClaude(); c.abrir(false)
    c.llamada('a', u(0, 50_000), false)
    expect(c.cierre(u(0, 50_000)).contexto).toBe(50_005)
    c.llamada('s', u(0, 10), true)
    expect(c.cierre(u(0, 50_010)).contexto).toBe(50_005)
  })

  it('si escribe en la caché de una hora, lo dice: la tarea no está fría a los diez minutos', () => {
    const c = cuentaDeClaude(); c.abrir(false)
    c.llamada('a', u(0, 20_000, 20_000), false)
    expect(c.cierre(u(0, 20_000)).cacheMin).toBe(60)
    // y lo sigue diciendo aunque el turno siguiente no escriba nada a una hora
    c.llamada('b', u(20_000, 0), false)
    expect(c.cierre(u(20_000, 20_000)).cacheMin).toBe(60)
  })
})
