import { describe, expect, it } from 'vitest'
import { candidatosDe, caidosDe, elegibles, elegir, elegirVarios, fallosDe, historial, puedenHacer, salidaDe, semillado, type Candidato, noListos } from './eleccion'

const opcionModelo = (ids: string[], actual = ids[0]) => ({ id: 'model', nombre: 'Model', actual, valores: ids.map((id) => ({ id, nombre: `opencode/${id.split('/')[1]} Nombre` })) })
const motores = [{ id: 'opencode', nombre: 'OpenCode', instalado: true }, { id: 'cline', nombre: 'Cline', instalado: true }, { id: 'gemini', nombre: 'Gemini CLI', instalado: false }]

describe('candidatosDe', () => {
  it('un candidato por modelo de cada motor instalado que respondió, sin los modelos caídos', () => {
    const cs = candidatosDe(motores, { opencode: [opcionModelo(['opencode/a-free', 'opencode/b-free', 'opencode/c-pro'])], cline: [] }, ['opencode/b-free'])
    expect(cs.map((c) => c.modelo)).toEqual(['opencode/a-free', 'opencode/c-pro'])
    expect(cs.map((c) => c.gratis)).toEqual([true, false])
    expect(cs[0]).toMatchObject({ motor: 'opencode', motorNombre: 'OpenCode', modeloNombre: 'opencode/a-free Nombre' })
  })
})

const c = (modelo: string, gratis = true): Candidato => ({ motor: 'opencode', motorNombre: 'OpenCode', modelo, modeloNombre: `${modelo} N`, gratis })

describe('elegir', () => {
  it('aprende: el modelo que aplicas gana casi siempre al que descartas', () => {
    const vs = [...Array(6)].map(() => ({ motor: 'opencode', modelo: 'bueno N', exito: true })).concat([...Array(6)].map(() => ({ motor: 'opencode', modelo: 'malo', exito: false })))
    const azar = semillado(7)
    let buenos = 0
    for (let i = 0; i < 200; i++) if (elegir([c('bueno'), c('malo')], vs, { azar })!.modelo === 'bueno') buenos++
    expect(buenos).toBeGreaterThan(185)
  })
  it('explica por qué: con historial lo cuenta; sin historial, dice que lo prueba', () => {
    const vs = [{ motor: 'opencode', modelo: 'a', exito: true }, { motor: 'opencode', modelo: 'a', exito: false }]
    expect(elegir([c('a')], vs, { azar: semillado(1) })).toMatchObject({ aciertos: 1, total: 2, motivo: 'Acertó 1 de 2 veces' })
    expect(elegir([c('nuevo')], [], { azar: semillado(1) })).toMatchObject({ total: 0, motivo: 'Aún sin historial: Esme lo prueba' })
  })
  it('a igualdad, prefiere lo gratis', () => {
    const azar = semillado(3)
    let gratis = 0
    for (let i = 0; i < 200; i++) if (elegir([c('pago', false), c('libre')], [], { azar, preferirGratis: true })!.gratis) gratis++
    expect(gratis).toBeGreaterThan(110)
  })
  it('sin candidatos, nada', () => expect(elegir([], [], {})).toBeNull())
})

describe('elegirVarios', () => {
  it('elige n distintos para la arena', () => {
    const r = elegirVarios([c('a'), c('b'), c('c'), c('d')], [], 3, { azar: semillado(5) })
    expect(r).toHaveLength(3)
    expect(new Set(r.map((x) => x.modelo)).size).toBe(3)
    expect(elegirVarios([c('a')], [], 3, {})).toHaveLength(1)
  })
})

describe('elegibles', () => {
  it('en automático: los gratis, y los demás solo si ya te sirvieron alguna vez', () => {
    const vs = [{ motor: 'opencode', modelo: 'pago-bueno', exito: true }, { motor: 'opencode', modelo: 'local-malo', exito: false }]
    const r = elegibles([c('libre-free'), c('pago-bueno', false), c('local-malo', false), c('nunca', false)], vs)
    expect(r.map((x) => x.modelo)).toEqual(['libre-free', 'pago-bueno'])
  })
})

describe('los que sí pueden (tras una negativa)', () => {
  it('fuera el par que se negó y los caídos; lo que queda llega con su motivo, y elige el creador', () => {
    const opciones = { opencode: [opcionModelo(['opencode/negado-free', 'opencode/otro-free'])], cline: [opcionModelo(['cline/a-free'])] }
    const r = puedenHacer({ motores, opciones, caidos: ['opencode/otro-free'], veredictos: [], sin: { motor: 'opencode', modelo: 'opencode/negado-free' } })
    expect(r.map((x) => x.modelo)).toEqual(['cline/a-free'])
    expect(r[0].motivo).toContain('sin historial')
  })
  it('con lo aprendido: el modelo que tú aprobaste va primero y lo dice con sus números', () => {
    const opciones = { opencode: [opcionModelo(['opencode/negado-free', 'opencode/bueno-free'])], cline: [opcionModelo(['cline/a-free'])] }
    const vs = [...Array(4)].map(() => ({ motor: 'opencode', modelo: 'opencode/bueno-free', exito: true }))
    const r = puedenHacer({ motores, opciones, caidos: [], veredictos: vs, sin: { motor: 'opencode', modelo: 'opencode/negado-free' }, azar: semillado(11) })
    expect(r[0].modelo).toBe('opencode/bueno-free')
    expect(r[0].motivo).toContain('Acertó 4 de 4')
  })
})

describe('qué es gratis: una sola verdad con el Taller (gratis.ts)', () => {
  it('lo que el catálogo marca como gratis aunque su nombre no lo diga (Esme, motor propio) también es gratis para Automático', () => {
    const cs = candidatosDe([{ id: 'esme', nombre: 'Esme', instalado: true }], { esme: [opcionModelo(['openrouter/qwen/qwen3-coder:free', 'cerebras/llama3.1-8b#gratis', 'google/gemini-2.5-flash'])] }, [])
    expect(cs.map((c) => [c.modelo, c.gratis])).toEqual([['openrouter/qwen/qwen3-coder:free', true], ['cerebras/llama3.1-8b#gratis', true], ['google/gemini-2.5-flash', false]])
  })
})

describe('quién puede seguir: nunca uno que no está listo', () => {
  it('fuera los motores que no están listos (sin sesión, sin cuota): la misma verdad que Automático', () => {
    const opciones = { opencode: [opcionModelo(['opencode/negado-free', 'opencode/otro-free'])], cline: [opcionModelo(['cline/a-free'])] }
    const r = puedenHacer({ motores, opciones, caidos: [], veredictos: [], sin: { motor: 'opencode', modelo: 'opencode/negado-free' }, fuera: ['cline'] })
    expect(r.map((x) => x.modelo)).toEqual(['opencode/otro-free'])
  })
})

describe('cómo sigue una tarea en error', () => {
  const t = (error: string, extra: object = {}) => ({ motor: 'opencode', modelo: 'opencode/m-free', motorNombre: 'OpenCode', estado: 'error', error, ...extra }) as never
  const listos = new Map([['gemini', 'Inicia sesión en Gemini CLI']])
  it('tras una negativa, otro modelo desde cero: fuera solo el par que se negó y los que no están listos', () => {
    expect(salidaDe(t('OpenCode se negó a hacer el encargo'), listos)).toEqual({ como: 'reencarnar', sin: { motor: 'opencode', modelo: 'opencode/m-free' }, fuera: ['gemini'] })
  })
  it('tras la cuota o la cuenta, otro MOTOR con lo hecho: se agotó la cuenta entera, así que el suyo queda fuera', () => {
    expect(salidaDe(t('Internal error: Free usage limit reached. Subscribe to OpenCode Go'), listos)).toEqual({ como: 'relevar', sin: { motor: 'opencode', modelo: 'opencode/m-free' }, fuera: ['gemini', 'opencode'] })
    expect(salidaDe(t('Authentication required'), listos)?.como).toBe('relevar')
  })
  it('si el relevo ya siguió, no se ofrece otro: no se duplica el trabajo', () => {
    expect(salidaDe(t('Internal error: Free usage limit reached. Subscribe to OpenCode Go', { relevoA: 'otra' }), listos)).toBeNull()
  })
  it('lo demás no se elige aquí: la red, el ritmo, un fallo cualquiera, o una tarea que no está en error', () => {
    expect(salidaDe(t('getaddrinfo ETIMEOUT opencode.ai'), listos)).toBeNull()
    expect(salidaDe(t('Rate limit exceeded'), listos)).toBeNull()
    expect(salidaDe(t('se rompió el motor'), listos)).toBeNull()
    expect(salidaDe(t('Internal error: Free usage limit reached', { estado: 'lista' }), listos)).toBeNull()
  })
})

describe('qué motores no están listos (aprendido de lo que pasó)', () => {
  const t = (motor: string, inicio: number, estado: string, error?: string) => ({ id: `${motor}${inicio}`, motor, motorNombre: motor, inicio, estado, error }) as never
  it('si su último intento falló por la sesión o porque no existe, no está listo y se dice por qué', () => {
    const r = noListos([
      t('qwen', 1, 'lista'), t('qwen', 2, 'error', 'Authentication required: please log in'),
      t('pi', 1, 'error', "data: { code: 'ENOENT' }"),
      t('opencode', 1, 'error', 'Authentication required'), t('opencode', 2, 'lista'),
      t('cline', 1, 'error', 'Rate limit exceeded'),
      t('mudo', 1, 'error', 'El motor dejó de responder (40 min sin señales).'),
    ])
    expect(r.get('qwen')).toBe('Inicia sesión en Qwen') // el proveedor, no el programa (nombre-ia.ts)
    expect(r.get('pi')).toBe('No se encuentra en este equipo')
    expect(r.get('mudo')).toBe('Se quedó mudo la última vez')
    expect(r.has('opencode')).toBe(false) // volvió a funcionar
    expect(r.has('cline')).toBe(false)    // un límite es pasajero, no es «no listo»
  })
})

describe('los modelos que el motor rechazó', () => {
  const tarea = (modelo: string, inicio: number, error?: string) => ({
    inicio, error, opciones: [{ id: 'model', nombre: 'Model', actual: modelo, valores: [] }],
  }) as never

  it('un modelo retirado o caído no se vuelve a proponer', () => {
    expect(caidosDe([
      tarea('opencode/exo-free', 1, 'Internal error: Model exo-free has been deprecated.'),
      tarea('opencode/otro', 2),
    ])).toEqual(['opencode/exo-free'])
  })

  it('un límite pasajero no lo tira: sólo lo que no se va a arreglar', () => {
    expect(caidosDe([tarea('opencode/x', 1, 'Rate limit exceeded')])).toEqual([])
  })

  it('si el modelo vuelve a funcionar, vuelve a estar disponible', () => {
    expect(caidosDe([
      tarea('opencode/exo-free', 1, 'Internal error: Model exo-free has been deprecated.'),
      tarea('opencode/exo-free', 2),   // después funcionó
    ])).toEqual([])
  })

  it('manda el último intento, no el primero', () => {
    expect(caidosDe([
      tarea('opencode/x', 1),
      tarea('opencode/x', 2, 'Internal error: Model x has been deprecated.'),
    ])).toEqual(['opencode/x'])
  })
})

describe('el router aprende de los fallos que ya sabemos', () => {
  const tarea = (parcial: Partial<Parameters<typeof fallosDe>[0][number]>) => ({
    id: 't1', motor: 'opencode', modelo: 'opencode/Exo Free', estado: 'error', error: 'Internal error', inicio: 1, ...parcial,
  }) as Parameters<typeof fallosDe>[0][number]

  it('cada tarea que acabó en error es un fallo de su modelo, aunque nadie lo etiquete', () => {
    const f = fallosDe([tarea({}), tarea({ id: 't2', modelo: 'opencode/Buen Free', estado: 'lista' })])
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ motor: 'opencode', modelo: 'opencode/Exo Free', exito: false, error: 'Internal error', tarea: 't1' })
  })

  it('los fallos que no dicen qué modelo falló son del motor, no del modelo', () => {
    expect(fallosDe([tarea({ modelo: null })])).toEqual([])
  })

  it('el modelo que falla se elige menos: el router lo relega', () => {
    const candidatos = [c('roto'), c('sano')]
    const fallos = fallosDe([...Array(4)].map((_, i) => tarea({ id: `t${i}`, modelo: 'roto N', error: 'Internal error', inicio: i })))
    const azar = semillado(11)
    let sanas = 0
    for (let i = 0; i < 300; i++) if (elegir(candidatos, historial([], fallos), { azar })!.modelo === 'sano') sanas++
    expect(sanas).toBeGreaterThan(235)
  })

  it('lo dice con palabras: por qué no lo elige', () => {
    const fallos = fallosDe([tarea({ id: 't1', modelo: 'roto N', error: 'Internal error: Model exo-free has been deprecated.' })])
    const e = elegir([c('roto')], historial([], fallos), { azar: semillado(1) })!
    expect(e.fallos).toBe(1)
    expect(e.motivo).toBe('Acertó 0 de 1 veces · 1 acabó en error: Internal error: Model exo-free has been deprecated.')
  })

  it('una tarea fallida que además descartaste cuenta una vez, no dos', () => {
    const f = fallosDe([tarea({ id: 't1', modelo: 'roto N' })])
    const v = [{ motor: 'opencode', modelo: 'roto N', exito: false, tarea: 't1' }]
    expect(historial(v, f)).toHaveLength(1)
    expect(historial([{ motor: 'opencode', modelo: 'roto N', exito: false }], f)).toHaveLength(2)
  })
})

describe('una sola verdad sobre los errores (main/taller/fallos.ts)', () => {
  const t = (motor: string, fin: number, estado: string, error?: string) => ({ id: `${motor}${fin}`, motor, motorNombre: motor, inicio: fin - 1, fin, estado, error }) as never
  const H = 3600_000, ahora = 100 * H
  it('el que se quedó sin cuota no está listo durante 6 h, como en el relevo; luego vuelve', () => {
    const r = noListos([t('opencode', ahora - H, 'error', 'Internal error: Free usage limit reached. Subscribe to OpenCode Go'),
      t('claude', ahora - 7 * H, 'error', 'The Claude account has no available quota.')], ahora)
    expect(r.get('opencode')).toBe('opencode se quedó sin cuota')
    expect(r.has('claude')).toBe(false)   // hace 7 h: su cuota pudo renovarse
  })
  it('fallosDe no castiga la CALIDAD de un modelo por cuota, sesión, ritmo o red; un «Internal error» sí cuenta', () => {
    const tf = (id: string, error: string) => ({ id, motor: 'opencode', modelo: 'opencode/M', estado: 'error', error, inicio: 1 }) as Parameters<typeof fallosDe>[0][number]
    const f = fallosDe([tf('a', 'Internal error: Free usage limit reached. Subscribe to OpenCode Go'), tf('b', 'Please run /login'),
      tf('c', 'Internal error: Rate limit exceeded.'), tf('d', 'getaddrinfo ETIMEOUT opencode.ai'), tf('e', 'Internal error')])
    expect(f.map((x) => x.tarea)).toEqual(['e'])
  })
})

// 8-nov (decidido con operador): la suscripción de Claude ya está pagada; su coste de más es cero. Con Claude Code dentro,
// Automático eligió un modelo gratis de OpenCode y la primera impresión la dio un modelo al azar.
describe('la suscripción va por delante de lo gratis', () => {
  const conClaude = [{ id: 'claude-code', nombre: 'Claude Code', instalado: true }, { id: 'opencode', nombre: 'OpenCode', instalado: true }]
  const opciones = {
    'claude-code': [{ id: 'model', nombre: 'Modelo', actual: 'default', valores: [{ id: 'default', nombre: 'El de tu plan' }, { id: 'haiku', nombre: 'Haiku' }] }],
    opencode: [opcionModelo(['opencode/a-free', 'opencode/b-free'])],
  }

  it('los modelos de Claude Code cuentan como suscripción y Esme puede elegirlos sola', () => {
    const cs = candidatosDe(conClaude, opciones, [])
    expect(cs.filter((x) => x.suscripcion).map((x) => x.modelo)).toEqual(['default', 'haiku'])
    expect(elegibles(cs, []).map((x) => x.modelo)).toContain('default')
  })

  it('sin historial, Automático elige «el de tu plan» y no un modelo gratis, tire lo que tire el azar', () => {
    const cs = elegibles(candidatosDe(conClaude, opciones, []), [])
    for (let semilla = 1; semilla <= 40; semilla++) expect(elegir(cs, [], { azar: semillado(semilla) })).toMatchObject({ motor: 'claude-code', modelo: 'default' })
  })

  it('si la suscripción falla más de lo que acierta, deja de ir primero: lo aprendido manda', () => {
    const cs = elegibles(candidatosDe(conClaude, opciones, []), [])
    const malos = [...Array(5)].map(() => ({ motor: 'claude-code', modelo: 'default', exito: false, error: 'Internal error' }))
    const veces = [...Array(40)].filter((_, i) => elegir(cs, malos, { azar: semillado(i + 1) })?.modelo === 'default').length
    expect(veces).toBeLessThan(20)
  })
})
