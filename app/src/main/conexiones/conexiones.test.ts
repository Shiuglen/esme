import { describe, expect, it } from 'vitest'
import { FICHAS, fichaDeClave, puertaDeMotor } from './fichas'
import { alDia, deClaude, deCodex, fundir, laQueAprieta, lecturaValida, vueltaDeCorte, type Lectura } from './ventanas'
import { componer, paraEmpezar, resumen, type Hechos } from './componer'

const H = 3600_000
const AHORA = Date.UTC(2026, 10, 12, 12, 0, 0)

describe('las fichas de conexión', () => {
  it('cada puerta dice qué permite el proveedor, con su fuente y el día en que se leyó', () => {
    for (const f of FICHAS) for (const p of f.puertas) {
      expect(p.dice.length, `${f.id}/${p.via}`).toBeGreaterThan(20)
      expect(p.fuente, `${f.id}/${p.via}`).toMatch(/^https:\/\//)
      expect(p.leido, `${f.id}/${p.via}`).toMatch(/^2026-\d\d-\d\d$/)
    }
  })
  it('un programa abre una sola puerta: no hay dos proveedores que reclamen el mismo', () => {
    const vistos = new Map<string, string>()
    for (const f of FICHAS) for (const p of f.puertas) for (const m of p.motores ?? []) {
      expect(vistos.get(m), m).toBeUndefined()
      vistos.set(m, f.id)
    }
    expect(new Set(FICHAS.map((f) => f.id)).size).toBe(FICHAS.length)
  })
  it('una puerta de programa abierta nombra el programa que Esme lanza, y una de clave, su proveedor', () => {
    for (const f of FICHAS) for (const p of f.puertas) {
      if (p.via === 'programa' && p.estado === 'abierta') expect(p.motores?.length, f.id).toBeGreaterThan(0)
      if (p.via === 'clave') expect(p.clave, f.id).toBeTruthy()
      // lo que el proveedor no permite no puede traer un programa que lo haga igualmente
      if (p.estado === 'cerrada') expect(p.motores, f.id).toBeUndefined()
    }
  })
  it('ninguna puerta cerrada se usa: el inicio de sesión de Claude y el de Gemini no se ofrecen', () => {
    const inicio = (id: string) => FICHAS.find((f) => f.id === id)!.puertas.find((p) => p.via === 'inicio')!
    expect(inicio('claude').estado).toBe('cerrada')
    expect(inicio('gemini').estado).toBe('cerrada')
    expect(inicio('grok').estado).toBe('cerrada')
    // OpenAI sí lo ofrece, con condiciones: está pendiente, no cerrada
    expect(inicio('chatgpt').estado).toBe('pendiente')
  })
  it('sabe de quién es cada programa y cada clave', () => {
    expect(puertaDeMotor('codex')?.ficha.id).toBe('chatgpt')
    expect(puertaDeMotor('codex-acp')?.ficha.id).toBe('chatgpt')
    expect(puertaDeMotor('grok-build')?.ficha.nombre).toBe('Grok')
    expect(puertaDeMotor('claude-code')?.puerta.forma).toBe('suscripcion')
    expect(puertaDeMotor('opencode')).toBeNull()
    expect(fichaDeClave('anthropic')?.id).toBe('claude')
    expect(fichaDeClave('openrouter')).toBeNull()
  })
})

describe('lo que queda de tu plan', () => {
  it('lee el aviso de límite de Claude Code: estado, renovación en segundos y fracción gastada', () => {
    const l = deClaude({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 1794502800, utilization: 0.91, rateLimitType: 'five_hour' } }, AHORA)
    expect(l).toEqual({ ventanas: [{ clase: '5h', usado: 91, renueva: 1794502800_000, agotada: false }], leido: AHORA, fuente: 'Claude Code' })
  })
  it('un rechazo es una ventana agotada, aunque no diga cuánto llevas', () => {
    const l = deClaude({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1794502800 } }, AHORA)!
    expect(l.ventanas[0]).toMatchObject({ clase: 'limite', usado: 100, agotada: true })
  })
  it('sin fracción no inventa un porcentaje, y lo que no es un aviso de límite no es nada', () => {
    expect(deClaude({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: 1794502800 } }, AHORA)!.ventanas[0].usado).toBeNull()
    expect(deClaude({ type: 'assistant', message: {} }, AHORA)).toBeNull()
    expect(deClaude({ type: 'rate_limit_event', rate_limit_info: { status: 'raro' } }, AHORA)).toBeNull()
    expect(deClaude('rate_limit_event', AHORA)).toBeNull()
  })
  // La línea que dio Claude Code 2.1.319 con una cuenta de verdad el 12-nov-2026: además de la ventana que nombra, trae
  // las dos juntas en `unifiedWindows`, cada una con su fracción gastada y su hora.
  const REAL = { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: 1794487200, rateLimitType: 'five_hour', overageStatus: 'rejected', overageDisabledReason: 'org_level_disabled', isUsingOverage: false,
    unifiedWindows: { five_hour: { utilization: 0.39, resetsAt: 1794487200, status: 'allowed' }, seven_day: { utilization: 0.18, resetsAt: 1794682800, status: 'allowed' } } } }
  it('Claude Code de verdad: las dos ventanas llegan en cada aviso, con lo gastado y su hora', () => {
    expect(deClaude(REAL, AHORA)!.ventanas).toEqual([
      { clase: '5h', usado: 39, renueva: 1794487200_000, agotada: false },
      { clase: 'semana', usado: 18, renueva: 1794682800_000, agotada: false },
    ])
  })
  it('si el aviso corta la ventana que nombra, esa sale agotada aunque su copia aún diga que se puede', () => {
    const cortada = { ...REAL, rate_limit_info: { ...REAL.rate_limit_info, status: 'rejected', unifiedWindows: { ...REAL.rate_limit_info.unifiedWindows, five_hour: { utilization: 0.99, resetsAt: 1794487200, status: 'allowed_warning' } } } }
    const v = deClaude(cortada, AHORA)!.ventanas
    expect(v[0]).toEqual({ clase: '5h', usado: 100, renueva: 1794487200_000, agotada: true })
    expect(v[1]).toMatchObject({ clase: 'semana', usado: 18, agotada: false })
    // y si el aviso que corta no trae la hora, vale la de su copia: sin ella no se sabría cuándo vuelve
    const sinHora = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: 1, resetsAt: 1794487200, status: 'allowed_warning' } } } }
    expect(deClaude(sinHora, AHORA)!.ventanas).toEqual([{ clase: '5h', usado: 100, renueva: 1794487200_000, agotada: true }])
  })
  it('dos ventanas de la misma clase (la semana y la semana de un modelo): queda la que más aprieta', () => {
    const l = deClaude({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'seven_day_opus',
      unifiedWindows: { seven_day: { utilization: 0.2, resetsAt: 1794682800, status: 'allowed' }, seven_day_opus: { utilization: 0.85, resetsAt: 1794682800, status: 'allowed_warning' } } } }, AHORA)!
    expect(l.ventanas).toEqual([{ clase: 'semana', usado: 85, renueva: 1794682800_000, agotada: false }])
  })
  it('una ventana rara dentro de las juntas no rompe la lectura de las demás', () => {
    const l = deClaude({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: 'roto', seven_day: { utilization: 0.5, status: 'allowed' }, otra: { status: 'desconocido' } } } }, AHORA)!
    expect(l.ventanas).toEqual([{ clase: 'semana', usado: 50, renueva: null, agotada: false }])
  })
  // El uso extra de Claude («extra usage») se paga aparte del plan. El aviso dice si lo está gastando y, si no, si está
  // activado para cuando el plan se acabe. Una cuenta con extra usage cerrado devuelve `rejected` (`org_level_disabled`).
  it('el uso extra: gastándolo, activado para cuando se acabe el plan, o cerrado', () => {
    const con = (cambios: Record<string, unknown>) => deClaude({ ...REAL, rate_limit_info: { ...REAL.rate_limit_info, ...cambios } }, AHORA)!.extra
    expect(deClaude(REAL, AHORA)!.extra).toBe('cerrado')
    expect(con({ overageStatus: 'allowed', isUsingOverage: true })).toBe('gastando')
    expect(con({ overageStatus: 'allowed' })).toBe('activado')
    expect(con({ overageStatus: 'allowed_warning' })).toBe('activado')
    // sin esos campos no se sabe, y no se dice
    expect('extra' in deClaude({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.2 } }, AHORA)!).toBe(false)
  })
  it('gastar uso extra solo dura mientras el plan está acabado: al renovarse la ventana, vuelve a estar solo activado', () => {
    const l = { fuente: 'Claude Code', leido: AHORA, extra: 'gastando' as const, ventanas: [{ clase: '5h' as const, usado: 100, renueva: AHORA + 3600_000, agotada: false }] }
    expect(alDia(l, AHORA + 60_000).extra).toBe('gastando')
    expect(alDia(l, AHORA + 2 * 3600_000).extra).toBe('activado')
  })
  it('lo gastado es una fracción: pasarse del tope es 100 %, y solo un número grande se toma como porcentaje ya hecho', () => {
    const con = (utilization: number) => deClaude({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', rateLimitType: 'five_hour', utilization } }, AHORA)!.ventanas[0].usado
    expect(con(0.39)).toBe(39)
    expect(con(1)).toBe(100)
    expect(con(1.04)).toBe(100)
    expect(con(91)).toBe(91)
  })
  it('lee las dos ventanas de Codex por su duración', () => {
    const l = deCodex({ primary: { used_percent: 62.5, window_minutes: 300, resets_at: 1794502800 }, secondary: { used_percent: 100, window_minutes: 10080, resets_at: 1794900000 }, plan_type: 'plus' }, AHORA)!
    expect(l.ventanas).toEqual([
      { clase: '5h', usado: 62.5, renueva: 1794502800_000, agotada: false },
      { clase: 'semana', usado: 100, renueva: 1794900000_000, agotada: true },
    ])
    expect(l.plan).toBe('plus')
    expect(l.fuente).toBe('Codex')
    expect(deCodex({ primary: null, secondary: null }, AHORA)).toBeNull()
    expect(deCodex(null, AHORA)).toBeNull()
  })
  it('una ventana que ya se renovó deja de decir lo que llevabas', () => {
    const vieja: Lectura = { ventanas: [{ clase: '5h', usado: 100, renueva: AHORA - 1, agotada: true }, { clase: 'semana', usado: 40, renueva: AHORA + 48 * H, agotada: false }], leido: AHORA - 6 * H, fuente: 'Codex' }
    const hoy = alDia(vieja, AHORA)
    expect(hoy.ventanas[0]).toEqual({ clase: '5h', usado: null, renueva: null, agotada: false })
    expect(hoy.ventanas[1].usado).toBe(40)
  })
  it('al juntar lecturas gana la más reciente de cada clase, llegue en el orden que llegue', () => {
    const a: Lectura = { ventanas: [{ clase: '5h', usado: 10, renueva: null, agotada: false }, { clase: 'semana', usado: 30, renueva: null, agotada: false }], leido: 100, fuente: 'Codex', plan: 'pro' }
    const b: Lectura = { ventanas: [{ clase: '5h', usado: 55, renueva: null, agotada: false }], leido: 200, fuente: 'Codex' }
    for (const junta of [fundir(a, b), fundir(b, a)]) {
      expect(junta.leido).toBe(200)
      expect(junta.ventanas.find((v) => v.clase === '5h')!.usado).toBe(55)
      expect(junta.ventanas.find((v) => v.clase === 'semana')!.usado).toBe(30)
      expect(junta.plan).toBe('pro')
    }
    expect(fundir(undefined, b)).toBe(b)
    // el uso extra: manda el de la lectura más nueva; si esa no lo dice (Codex no lo cuenta), queda el que se sabía
    expect(fundir({ ...a, extra: 'gastando' }, { ...b, extra: 'activado' }).extra).toBe('activado')
    expect(fundir({ ...a, extra: 'gastando' }, b).extra).toBe('gastando')
  })
  it('la ventana que aprieta es la agotada y, si no, la más gastada', () => {
    const v = (clase: '5h' | 'semana', usado: number | null, agotada = false) => ({ clase, usado, renueva: null, agotada })
    expect(laQueAprieta({ ventanas: [v('5h', 20), v('semana', 80)], leido: 1, fuente: 'x' })!.clase).toBe('semana')
    expect(laQueAprieta({ ventanas: [v('5h', null, true), v('semana', 80)], leido: 1, fuente: 'x' })!.clase).toBe('5h')
    expect(laQueAprieta(undefined)).toBeNull()
  })
  it('de disco solo acepta lo que tiene forma de lectura', () => {
    expect(lecturaValida({ ventanas: [{ clase: '5h', usado: 250, renueva: 5, agotada: 'sí' }, { clase: 'otra', usado: 1 }], leido: 9, fuente: 'Codex' }))
      .toEqual({ ventanas: [{ clase: '5h', usado: 100, renueva: 5, agotada: false }], leido: 9, fuente: 'Codex' })
    expect(lecturaValida({ ventanas: [], fuente: 'x' })).toBeNull()
    expect(lecturaValida({ ventanas: [], leido: 9, fuente: 'Claude Code', extra: 'gastando' })!.extra).toBe('gastando')
    expect('extra' in lecturaValida({ ventanas: [], leido: 9, fuente: 'Claude Code', extra: 'todo' })!).toBe(false)
    expect(lecturaValida('x')).toBeNull()
  })
  it('lo gastado con una clave y las peticiones gratis también se guardan, con su forma', () => {
    const l = { ventanas: [{ clase: 'gratis', usado: 26, renueva: 5, agotada: false, de: 50 }], leido: 9, fuente: 'OpenRouter', gasto: { dia: 0.42, mes: 7.25 } }
    expect(lecturaValida(l)).toEqual(l)
    expect(lecturaValida({ ...l, gasto: { dia: -1, mes: 'mucho' } })!.gasto).toBeUndefined()
    expect(lecturaValida({ ...l, ventanas: [{ clase: 'gratis', usado: 26, renueva: 5, agotada: false, de: -3 }] })!.ventanas[0].de).toBeUndefined()
  })
  it('lo gastado se cuenta por días UTC: el de ayer ya no dice nada de hoy; al fundir, queda el más nuevo', () => {
    const l: Lectura = { ventanas: [], leido: Date.UTC(2026, 10, 12, 23, 0), fuente: 'OpenRouter', gasto: { dia: 0.42, mes: 7 } }
    expect(alDia(l, Date.UTC(2026, 10, 12, 23, 59)).gasto).toEqual({ dia: 0.42, mes: 7 })
    expect(alDia(l, Date.UTC(2026, 10, 13, 0, 1)).gasto).toBeUndefined()
    expect(fundir(l, { ventanas: [], leido: l.leido + 1, fuente: 'OpenRouter', gasto: { dia: 0.5 } }).gasto).toEqual({ dia: 0.5 })
    expect(fundir(l, { ventanas: [], leido: l.leido + 1, fuente: 'OpenRouter' }).gasto).toEqual({ dia: 0.42, mes: 7 })
  })
})

describe('el panel', () => {
  const hechos = (h: Partial<Hechos> = {}): Hechos => ({ motores: [], claves: [], sesion: {}, lecturas: {}, tropiezos: {}, buenas: {}, ahora: AHORA, sinSalidaMs: 6 * H, ...h })
  const de = (h: Hechos, id: string) => componer(h).find((t) => t.id === id)!

  it('sin nada conectado, cada proveedor sale por conectar y en el orden de las fichas', () => {
    const t = componer(hechos())
    expect(t.map((x) => x.id)).toEqual(FICHAS.map((f) => f.id))
    expect(t.every((x) => !x.conectada)).toBe(true)
    expect(de(hechos(), 'claude').conexiones[0]).toMatchObject({ via: 'programa', estado: 'sin-conectar', con: 'claude-code' })
  })
  it('un programa instalado no es una conexión lista: hasta que haya una prueba, sale sin comprobar', () => {
    const h = hechos({ motores: [{ id: 'gemini', instalado: true }] })
    expect(de(h, 'gemini').conexiones[0].estado).toBe('sin-comprobar')
    expect(de(hechos({ ...h, buenas: { gemini: AHORA - H } }), 'gemini').conexiones[0].estado).toBe('lista')
  })
  it('Claude dice él mismo si hay sesión: dentro es lista, fuera pide entrar', () => {
    const motores = [{ id: 'claude-code', instalado: true }]
    expect(de(hechos({ motores, sesion: { 'claude-code': true } }), 'claude').conexiones[0].estado).toBe('lista')
    expect(de(hechos({ motores, sesion: { 'claude-code': false } }), 'claude').conexiones[0].estado).toBe('entrar')
    expect(de(hechos({ motores, sesion: { 'claude-code': null } }), 'claude').conexiones[0].estado).toBe('sin-comprobar')
  })
  it('una clave que se paga por uso lleva lo que su proveedor dice de ella: leerla ya prueba que vale, y su tope agotado corta', () => {
    const claves = [{ id: 'openrouter', nombre: 'OpenRouter', guardada: true, estado: 'sin-comprobar' as const }]
    const tope = (agotada: boolean) => ({ 'clave:openrouter': { ventanas: [{ clase: 'dia' as const, usado: agotada ? 100 : 40, renueva: AHORA + 2 * H, agotada }], leido: AHORA - 60_000, fuente: 'OpenRouter', gasto: { dia: 0.42 } } })
    expect(de(hechos({ claves }), 'clave:openrouter').conexiones[0].estado).toBe('sin-comprobar')
    const lista = de(hechos({ claves, lecturas: tope(false) }), 'clave:openrouter').conexiones[0]
    expect(lista).toMatchObject({ via: 'clave', estado: 'lista', lectura: { fuente: 'OpenRouter', gasto: { dia: 0.42 } } })
    expect(de(hechos({ claves, lecturas: tope(true) }), 'clave:openrouter').conexiones[0]).toMatchObject({ estado: 'sin-cuota', hasta: AHORA + 2 * H })
    // la clave rechazada sigue rechazada: una lectura vieja no la arregla
    expect(de(hechos({ claves: [{ ...claves[0], estado: 'rechazada' }], lecturas: tope(false) }), 'clave:openrouter').conexiones[0].estado).toBe('rechazada')
    // y una lectura de su programa no se cuela en la clave del mismo proveedor
    const anthropic = [{ id: 'anthropic', nombre: 'Anthropic', guardada: true, estado: 'comprobada' as const }]
    const plan = { claude: { ventanas: [{ clase: '5h' as const, usado: 100, renueva: AHORA + H, agotada: true }], leido: AHORA, fuente: 'Claude Code' } }
    expect(de(hechos({ claves: anthropic, lecturas: plan }), 'claude').conexiones.find((c) => c.via === 'clave')).toMatchObject({ estado: 'lista' })
    expect(de(hechos({ claves: anthropic, lecturas: plan }), 'claude').conexiones.find((c) => c.via === 'clave')!.lectura).toBeUndefined()
  })
  it('una ventana agotada deja la conexión sin cuota hasta su renovación, y al renovarse vuelve sola', () => {
    const lecturas = { chatgpt: { ventanas: [{ clase: '5h' as const, usado: 100, renueva: AHORA + 2 * H, agotada: true }], leido: AHORA - H, fuente: 'Codex' } }
    const h = hechos({ motores: [{ id: 'codex', instalado: true }], lecturas })
    expect(de(h, 'chatgpt').conexiones[0]).toMatchObject({ estado: 'sin-cuota', hasta: AHORA + 2 * H, con: 'codex' })
    expect(de({ ...h, ahora: AHORA + 3 * H }, 'chatgpt').conexiones[0].estado).toBe('lista')
  })
  it('un corte por cuota dura hasta que vuelve la ventana que lo causó, si el programa lo dijo al cortar', () => {
    const motores = [{ id: 'claude-code', instalado: true }], sesion = { 'claude-code': true }
    const tropiezos = { 'claude-code': { cuando: AHORA - 3 * H, motivo: 'cuota' as const } }
    const lecturas = { claude: { ventanas: [{ clase: '5h' as const, usado: 100, renueva: AHORA - H, agotada: true }], leido: AHORA - 3 * H - 30_000, fuente: 'Claude Code' } }
    // su ventana volvió hace una hora: ya no sale sin cuota (antes, hasta cumplir las 6 h del supuesto)
    expect(de(hechos({ motores, sesion, tropiezos, lecturas }), 'claude').conexiones[0].estado).toBe('lista')
    // sin esa lectura, el supuesto de siempre
    expect(de(hechos({ motores, sesion, tropiezos }), 'claude').conexiones[0]).toMatchObject({ estado: 'sin-cuota', hasta: AHORA + 3 * H })
    // y una lectura posterior al corte, con sitio, manda: el programa ya trabajó después
    const despues = { claude: { ventanas: [{ clase: '5h' as const, usado: 20, renueva: AHORA + 2 * H, agotada: false }], leido: AHORA - H, fuente: 'Claude Code' } }
    expect(de(hechos({ motores, sesion, tropiezos, lecturas: despues }), 'claude').conexiones[0].estado).toBe('lista')
  })
  it('un tropiezo de cuota reciente la deja sin cuota; uno viejo, o uno seguido de una tarea buena, no', () => {
    const motores = [{ id: 'gemini', instalado: true }]
    const tropiezo = (hace: number) => ({ gemini: { cuando: AHORA - hace, motivo: 'cuota' as const } })
    expect(de(hechos({ motores, tropiezos: tropiezo(H) }), 'gemini').conexiones[0]).toMatchObject({ estado: 'sin-cuota', hasta: AHORA + 5 * H })
    expect(de(hechos({ motores, tropiezos: tropiezo(7 * H), buenas: { gemini: AHORA - 9 * H } }), 'gemini').conexiones[0].estado).toBe('lista')
    expect(de(hechos({ motores, tropiezos: tropiezo(H), buenas: { gemini: AHORA - 60_000 } }), 'gemini').conexiones[0].estado).toBe('lista')
  })
  it('un tropiezo de sesión pide entrar, salvo que el programa diga que ya estás dentro', () => {
    const motores = [{ id: 'claude-code', instalado: true }, { id: 'qwen', instalado: true }]
    const tropiezos = { qwen: { cuando: AHORA - H, motivo: 'sesion' as const }, 'claude-code': { cuando: AHORA - H, motivo: 'sesion' as const } }
    const h = hechos({ motores, tropiezos, sesion: { 'claude-code': true } })
    expect(de(h, 'qwen').conexiones[0].estado).toBe('entrar')
    expect(de(h, 'claude').conexiones[0].estado).toBe('lista')
  })
  it('una clave vale lo que dijo su proveedor, y la tarjeta junta suscripción y clave', () => {
    const claves = [{ id: 'anthropic', nombre: 'Anthropic (Claude)', guardada: true, estado: 'comprobada' as const }, { id: 'openrouter', nombre: 'OpenRouter', guardada: true, estado: 'rechazada' as const }, { id: 'groq', nombre: 'Groq', guardada: false }]
    const t = componer(hechos({ claves }))
    const claude = t.find((x) => x.id === 'claude')!
    expect(claude.conexiones.map((c) => [c.via, c.estado])).toEqual([['clave', 'lista'], ['programa', 'sin-conectar']])
    expect(t.find((x) => x.id === 'clave:openrouter')!.conexiones[0].estado).toBe('rechazada')
    expect(t.find((x) => x.id === 'clave:groq')!.conectada).toBe(false)
    // lo conectado va delante, y lo que puede trabajar, antes que lo que no
    expect(t.slice(0, 2).map((x) => x.id)).toEqual(['claude', 'clave:openrouter'])
  })
  it('una puerta pendiente o cerrada no cuenta como conexión', () => {
    expect(de(hechos(), 'zai').conexiones).toEqual([])
    expect(de(hechos(), 'chatgpt').conexiones.every((c) => c.via !== ('inicio' as string))).toBe(true)
  })
  it('el resumen dice cuántas pueden trabajar y quién sigue cuando una se agota', () => {
    const lecturas = { claude: { ventanas: [{ clase: '5h' as const, usado: 100, renueva: AHORA + H, agotada: true }], leido: AHORA, fuente: 'Claude Code' } }
    const h = hechos({ motores: [{ id: 'claude-code', instalado: true }, { id: 'codex', instalado: true }], lecturas, sesion: { 'claude-code': true }, buenas: { codex: AHORA - H } })
    expect(resumen(componer(h))).toEqual({ listas: 1, conectadas: 2, agotadas: ['Claude'], sigue: 'ChatGPT' })
    expect(resumen(componer(hechos()))).toEqual({ listas: 0, conectadas: 0, agotadas: [], sigue: null })
  })
})

describe('para empezar (la bienvenida)', () => {
  const hechos = (h: Partial<Hechos> = {}): Hechos => ({ motores: [], claves: [], sesion: {}, lecturas: {}, tropiezos: {}, buenas: {}, ahora: AHORA, sinSalidaMs: 6 * H, ...h })
  const clave = (id: string, guardada = false) => ({ id, nombre: id, guardada, estado: guardada ? 'comprobada' as const : null })
  it('enseña primero lo que más gente paga y la clave que da modelos gratis, no los diecitantos proveedores', () => {
    const t = componer(hechos({ claves: [clave('openrouter'), clave('deepseek'), clave('groq')] }))
    expect(paraEmpezar(t).map((x) => x.id)).toEqual(['claude', 'chatgpt', 'gemini', 'grok', 'copilot', 'clave:openrouter'])
  })
  it('lo ya conectado no se ofrece otra vez', () => {
    const t = componer(hechos({ motores: [{ id: 'claude-code', instalado: true }], claves: [clave('openrouter', true)] }))
    expect(paraEmpezar(t).map((x) => x.id)).toEqual(['chatgpt', 'gemini', 'grok', 'copilot'])
  })
  it('si de esas no queda ninguna, sale todo lo que falta', () => {
    const t = componer(hechos({ motores: ['claude-code', 'codex', 'gemini', 'grok-build', 'copilot'].map((id) => ({ id, instalado: true })) }))
    const ids = paraEmpezar(t).map((x) => x.id)
    expect(ids).toContain('qwen')
    expect(ids).not.toContain('claude')
    expect(ids).toEqual(t.filter((x) => !x.conectada).map((x) => x.id))
  })
})

describe('hasta cuándo dura un corte por cuota', () => {
  const corte = AHORA - H
  const leida = (ventanas: Lectura['ventanas'], leido = corte - 30_000): Lectura => ({ ventanas, leido, fuente: 'Claude Code' })
  const cinco = (renueva: number | null, agotada = true) => ({ clase: '5h' as const, usado: agotada ? 100 : 80, renueva, agotada })
  it('si el programa dijo al cortar qué ventana se agotó y cuándo vuelve, hasta entonces', () => {
    expect(vueltaDeCorte(corte, leida([cinco(corte + 2 * H)]), 6 * H)).toBe(corte + 2 * H)
    // el aviso puede quedar apuntado un poco después del corte
    expect(vueltaDeCorte(corte, leida([cinco(corte + 2 * H)], corte + 2 * 60_000), 6 * H)).toBe(corte + 2 * H)
    // la semana tarda más que el supuesto: no se vuelve a probar a las 6 h para cortarse otra vez
    expect(vueltaDeCorte(corte, leida([cinco(corte + H), { clase: 'semana', usado: 100, renueva: corte + 50 * H, agotada: true }]), 6 * H)).toBe(corte + 50 * H)
  })
  it('sin lectura de ese momento, o sin hora de vuelta, el supuesto de siempre', () => {
    expect(vueltaDeCorte(corte, undefined, 6 * H)).toBe(corte + 6 * H)
    expect(vueltaDeCorte(corte, leida([cinco(corte + 2 * H)], corte - 3 * H), 6 * H)).toBe(corte + 6 * H)
    expect(vueltaDeCorte(corte, leida([cinco(corte + 2 * H)], corte + 3 * H), 6 * H)).toBe(corte + 6 * H)
    expect(vueltaDeCorte(corte, leida([cinco(null)]), 6 * H)).toBe(corte + 6 * H)
    // si de una de las agotadas no se sabe cuándo vuelve, tampoco se sabe cuándo acaba el corte
    expect(vueltaDeCorte(corte, leida([cinco(corte + H), { clase: 'semana', usado: 100, renueva: null, agotada: true }]), 6 * H)).toBe(corte + 6 * H)
    // si al cortar no dijo que nada se agotara, la lectura no explica el corte
    expect(vueltaDeCorte(corte, leida([cinco(corte + 2 * H, false)]), 6 * H)).toBe(corte + 6 * H)
  })
})
